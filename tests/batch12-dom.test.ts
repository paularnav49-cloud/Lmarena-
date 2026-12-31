import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultState } from '../src/data/state';
import { plantCrop, farmPlots, work } from '../src/data/world';
import { wireGameWork } from '../src/features/gamework';
import { beginActivity } from '../src/data/work';
import type { AppState } from '../src/types';

// A deliberately small DOM stand-in: enough to exercise the in-world drawer wiring (querySelector,
// datasets, delegated clicks, Escape handling) without shipping a browser into the test run.

type Handler = (event: unknown) => void;

class FakeElement {
  dataset: Record<string, string> = {};
  attrs: Record<string, string> = {};
  textContent = '';
  disabled = false;
  innerHTML = '';
  listeners = new Map<string, Handler[]>();
  closestResult: FakeElement | null = null;
  parent: FakeElement | null = null;

  addEventListener(type: string, handler: Handler): void {
    const list = this.listeners.get(type) ?? [];
    list.push(handler);
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, handler: Handler): void {
    this.listeners.set(type, (this.listeners.get(type) ?? []).filter(entry => entry !== handler));
  }

  dispatch(type: string, event: unknown): void {
    for (const handler of this.listeners.get(type) ?? []) handler(event);
  }

  closest(): FakeElement | null { return this.closestResult ?? this; }

  querySelector(): FakeElement | null { return null; }

  querySelectorAll(): FakeElement[] { return []; }

  setAttribute(name: string, value: string): void { this.attrs[name] = value; }

  scrollIntoView(): void { /* no-op */ }
}

class FakeRoot extends FakeElement {
  map = new Map<string, FakeElement>();

  register(selector: string, element: FakeElement): FakeElement {
    this.map.set(selector, element);
    element.parent = this;
    return element;
  }

  querySelector(selector: string): FakeElement | null { return this.map.get(selector) ?? null; }

  override closest(): FakeElement | null { return null; }

  contains(element: unknown): boolean { return element instanceof FakeElement; }
}

interface Harness {
  root: FakeRoot;
  drawer: FakeElement;
  body: FakeElement;
  prompt: FakeElement;
  promptText: FakeElement;
  promptButton: FakeElement;
  toast: FakeElement;
  api: ReturnType<typeof wireGameWork>;
  state: () => AppState;
  opens: boolean[];
  keydown: (event: unknown) => void;
  click(dataset: Record<string, string>): void;
}

function harness(initial: AppState): Harness {
  const root = new FakeRoot();
  const drawer = root.register('.game-work', new FakeElement());
  const body = root.register('[data-work-body]', new FakeElement());
  const prompt = root.register('.game-prompt', new FakeElement());
  const promptText = root.register('.game-prompt__text', new FakeElement());
  const promptButton = root.register('.game-prompt__button', new FakeElement());
  const toast = root.register('.game-toast', new FakeElement());
  drawer.dataset.open = 'false';
  prompt.dataset.open = 'false';
  toast.dataset.open = 'false';

  let state = initial;
  const opens: boolean[] = [];
  const clock = { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout };
  (globalThis as unknown as { window: typeof clock }).window = clock;
  let keydown: (event: unknown) => void = () => {};
  (globalThis as unknown as { document: unknown }).document = {
    addEventListener: (type: string, handler: Handler) => { if (type === 'keydown') keydown = handler; },
    removeEventListener: () => { keydown = () => {}; }
  };

  const api = wireGameWork(root as unknown as HTMLElement, {
    getState: () => state,
    apply: fn => { state = fn(state); },
    onOpenChange: open => { opens.push(open); }
  });

  const click = (dataset: Record<string, string>): void => {
    const button = new FakeElement();
    Object.assign(button.dataset, dataset);
    button.closestResult = button;
    drawer.dispatch('click', { target: button, preventDefault: () => {}, stopPropagation: () => {} });
  };

  const keydownSafe = (event: unknown): void => keydown({ preventDefault: () => {}, stopPropagation: () => {}, ...(event as object) });
  return { root, drawer, body, prompt, promptText, promptButton, toast, api, state: () => state, opens, keydown: keydownSafe, click };
}

test('the drawer opens and closes inside the running game without touching the page', () => {
  const app = harness(defaultState());
  assert.equal(app.api.isOpen(), false);

  app.api.open();
  assert.equal(app.drawer.dataset.open, 'true');
  assert.equal(app.drawer.attrs['aria-hidden'], 'false');
  assert.ok(app.body.innerHTML.includes('Farmland'), 'opening renders the island stations into the drawer');
  assert.deepEqual(app.opens, [true]);

  app.api.close();
  assert.equal(app.drawer.dataset.open, 'false');
  assert.deepEqual(app.opens, [true, false]);

  app.api.open();
  app.keydown({ key: 'Escape' });
  assert.equal(app.api.isOpen(), false, 'Escape closes the drawer instead of leaving the island');
});

test('water is a timed interaction: the drawer starts it and a separate claim resolves it once', () => {
  const base = defaultState();
  const plot = farmPlots(base)[0];
  const planted = plantCrop(base, plot.id, 'wheat', new Date('2026-12-30T09:00:00Z'));
  const app = harness(planted);

  app.api.open();
  app.click({ action: 'work-water', id: 'water', target: plot.id });

  // Selecting the activity must not pay anything: it only records an interaction.
  assert.equal(app.state().world.work.farm.find(entry => entry.id === plot.id)?.wateredAt, undefined, 'a tap never completes work');
  assert.equal(app.state().world.work.work.inProgress?.activityId, 'water');
  assert.equal(app.state().world.work.work.inProgress?.targetKey, plot.id);

  // A finished interaction resolves through the single claim gateway.
  const started = beginActivity(planted, 'water', plot.id, {}, new Date(Date.now() - 5000)).state;
  const claimApp = harness(started);
  claimApp.api.open();
  claimApp.click({ action: 'work-claim', id: 'water', target: plot.id });

  assert.ok(claimApp.state().world.work.farm.find(entry => entry.id === plot.id)?.wateredAt, 'claiming watered the plot on the shared state');
  assert.match(claimApp.toast.textContent, /Watered/i);
  assert.equal(claimApp.toast.dataset.open, 'true');
  assert.match(claimApp.body.innerHTML, /Wheat/, 'the drawer re-renders from the new state');

  // Claiming the same interaction twice cannot pay twice.
  const again = claimApp.state();
  claimApp.click({ action: 'work-claim', id: 'water', target: plot.id });
  assert.equal(claimApp.state(), again, 'a repeat claim changes nothing');
});

test('walking up to a crop offers the action as a prompt, not a page', () => {
  const base = defaultState();
  const plot = farmPlots(base)[0];
  const planted = plantCrop(base, plot.id, 'wheat', new Date('2026-12-30T09:00:00Z'));
  const app = harness(planted);
  const spot = { x: (plot.x - 3.5) * 1.25, z: (plot.y - 3.5) * 1.25 };

  app.api.player(spot.x, spot.z);
  assert.equal(app.prompt.dataset.open, 'true');
  assert.match(app.promptText.textContent, /Water the plot/);
  assert.equal(app.promptButton.textContent, 'Do it');

  app.api.player(spot.x + 9, spot.z + 9);
  assert.equal(app.prompt.dataset.open, 'false', 'the prompt disappears out of reach');

  app.api.player(spot.x, spot.z);
  app.prompt.dataset.open = 'true';
  const button = new FakeElement();
  button.dataset.gameAction = 'work-prompt';
  button.closestResult = button;
  app.prompt.dispatch('click', { target: button, preventDefault: () => {}, stopPropagation: () => {} });
  assert.equal(app.state().world.work.work.inProgress?.activityId, 'water', 'the prompt begins the interaction');
  assert.equal(app.state().world.work.farm.find(entry => entry.id === plot.id)?.wateredAt, undefined, 'the prompt alone pays nothing');
});

test('double-tapping a node claims once and the game keeps running', () => {
  const forest = { ...defaultState(), islands: { ...defaultState().islands, unlockedIds: ['starter', 'forest'], activeId: 'forest', layouts: { starter: [], forest: [] }, names: { starter: 'Home', forest: 'Forest' } } };
  const ready = beginActivity(forest, 'branches', 'forest:branch-1', {}, new Date(Date.now() - 10_000)).state;
  assert.ok(ready.world.work.work.inProgress, 'the branch pile interaction started without any tool');
  const app = harness(ready);
  app.api.interact('forest:branch-1');
  const branches = work(app.state()).resources.branch;
  assert.ok(branches > 0, 'the finished interaction pays its branches');
  assert.match(app.toast.textContent, /branch/i);
  app.api.interact('forest:branch-1');
  assert.equal(work(app.state()).resources.branch, branches, 'a second tap cannot double-collect a resting node');
  assert.match(app.toast.textContent, /resting|just claimed/i);
});

test('the drawer stops listening when the viewer closes', () => {
  const app = harness(defaultState());
  app.api.open();
  assert.equal(app.drawer.listeners.get('click')?.length, 1);
  app.api.destroy();
  assert.equal(app.drawer.listeners.get('click')?.length, 0, 'no listener survives the closed game');
  assert.equal(app.api.isOpen(), false);
});
