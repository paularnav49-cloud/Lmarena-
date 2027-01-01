import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import * as THREE from 'three';
import type { AppState } from '../src/types';
import { defaultState } from '../src/data/state';

/**
 * Batch 17 regression harness for the real scene.
 *
 * The previous batch shipped a `startGame3d` that threw a TDZ `ReferenceError` while attaching the
 * held tool, before the first frame — the app showed the HUD over an empty navy canvas. Unit tests on
 * the data modules could not see that, so this test builds the actual scene in jsdom with a renderer
 * that never touches WebGL. It proves the setup runs, the shop/guide/work area exist, the tool is in
 * the hand and frames are produced; a crash here fails the suite loudly instead of reaching a phone.
 */

class FakeRenderer {
  domElement: HTMLCanvasElement;
  shadowMap = { enabled: false, type: 0, autoUpdate: true };
  toneMapping = 0;
  toneMappingExposure = 1;
  outputColorSpace = '';
  frames = 0;
  size = { width: 0, height: 0 };
  constructor(canvas: HTMLCanvasElement) {
    this.domElement = canvas;
    this.shadowMap.enabled = false;
  }
  setSize(width: number, height: number) { this.size = { width, height }; }
  setPixelRatio() {}
  setClearColor() {}
  clear() {}
  render() { this.frames += 1; }
  dispose() {}
}

interface Harness { state: AppState; dom: JSDOM; cleanup: () => void; }

export function installDom(): Harness {
  const dom = new JSDOM('<!doctype html><html><body><div id="host"></div></body></html>', { pretendToBeVisual: true, url: 'https://localhost/' });
  const { window } = dom;
  const g = globalThis as Record<string, unknown>;
  const define = (key: string, value: unknown) => Object.defineProperty(g, key, { value, configurable: true, writable: true });
  define('window', window);
  define('document', window.document);
  define('navigator', window.navigator);
  define('HTMLElement', window.HTMLElement);
  define('Element', window.Element);
  define('Node', window.Node);
  define('MouseEvent', window.MouseEvent);
  define('Event', window.Event);
  define('localStorage', window.localStorage);
  define('devicePixelRatio', 1);
  define('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  define('requestAnimationFrame', window.requestAnimationFrame.bind(window));
  define('cancelAnimationFrame', window.cancelAnimationFrame.bind(window));
  (window as unknown as { ResizeObserver: unknown }).ResizeObserver = g.ResizeObserver;

  // Canvas 2D: the procedural textures paint into a canvas; jsdom has no rasteriser, so every call
  // is a recorded no-op and gradients/image data are shaped like the real objects.
  const gradient = { addColorStop() {} };
  const context2d = (canvas: HTMLCanvasElement) => new Proxy({}, {
    get(_target, property: string) {
      if (property === 'canvas') return canvas;
      if (property === 'createLinearGradient' || property === 'createRadialGradient' || property === 'createConicGradient') return () => gradient;
      if (property === 'createPattern') return () => ({});
      if (property === 'createImageData') return (w: number, h: number) => ({ data: new Uint8ClampedArray(Math.max(4, w * h * 4)), width: w, height: h });
      if (property === 'getImageData') return (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(Math.max(4, w * h * 4)), width: w, height: h });
      if (property === 'measureText') return () => ({ width: 10 });
      if (property === 'getTransform') return () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
      if (property === 'getLineDash') return () => [];
      return () => undefined;
    },
    set() { return true; }
  });
  (window.HTMLCanvasElement.prototype as unknown as { getContext: (kind: string) => unknown }).getContext = function (this: HTMLCanvasElement, kind: string) {
    if (kind !== '2d') return null;
    const holder = this as unknown as { __context?: unknown };
    holder.__context = holder.__context ?? context2d(this);
    return holder.__context;
  };

  window.localStorage.setItem('habitisland-graphics', 'low');
  return {
    state: defaultState(),
    dom,
    cleanup: () => { window.close(); }
  };
}

const heights = new Map<string, number>();

test('the real game scene builds without throwing and produces frames', async () => {
  const { state, dom } = installDom();
  try {
    const { gameModeScreen } = await import('../src/features/island');
    const { startGame3d } = await import('../src/features/game3d');
    const host = dom.window.document.getElementById('host')!;
    host.innerHTML = gameModeScreen(state);
    const root = host.querySelector<HTMLElement>('.game3d');
    assert.ok(root, 'the game screen markup is mounted');

    let renderer: FakeRenderer | undefined;
    // A thrown ReferenceError here used to leave the phone with an empty navy canvas.
    const handle = startGame3d(state, () => {}, () => {}, undefined, {
      createRenderer: canvas => {
        renderer = new FakeRenderer(canvas);
        return renderer as unknown as THREE.WebGLRenderer;
      }
    });
    assert.ok(handle, 'startGame3d returned a handle instead of crashing');
    const { scene, player } = handle!;

    // The scene really exists, not just the HUD.
    let meshes = 0;
    const workKeys = new Set<string>();
    const pathRibbons: THREE.Mesh[] = [];
    scene.traverse(object => {
      if (object instanceof THREE.Mesh) meshes += 1;
      const key = object.userData.workKey as string | undefined;
      if (key) workKeys.add(key);
      if (object.userData.path) pathRibbons.push(object as THREE.Mesh);
    });
    assert.ok(meshes > 150, `the island scene has real geometry (${meshes} meshes)`);
    // Batch 20 §6: static merging keeps the draw-call count down without removing geometry.
    assert.ok(meshes < 320, `static props are merged into few draw calls (${meshes} meshes)`);
    assert.ok(workKeys.has('shop:starter'), 'the shop building is in the scene');
    assert.ok(workKeys.has('guide:starter'), 'the guide is in the scene');
    assert.ok(workKeys.has('workarea:starter'), 'the work area is in the scene');
    assert.ok(pathRibbons.length >= 6, `paths are drawn (${pathRibbons.length})`);

    // The keeper and the guide are full-sized humanoids, not signs.
    for (const key of ['shop:starter', 'guide:starter']) {
      let found = false;
      scene.traverse(object => {
        if (found || object.userData.workKey !== key) return;
        const box = new THREE.Box3().setFromObject(object);
        const height = box.max.y - box.min.y;
        if (height > 1.6) { heights.set(key, height); found = true; }
      });
      assert.equal(found, true, `${key} stands more than 1.6 m tall`);
    }

    // The equipped starter hoe is attached to the hand.
    const held = player.getObjectByName('held-tool');
    assert.ok(held, 'the hand carries the equipped tool');
    let heldParts = 0;
    held!.traverse(object => { if (object instanceof THREE.Mesh) heldParts += 1; });
    assert.ok(heldParts >= 2, `the held tool is built from real parts (${heldParts})`);

    // Nothing in the scene may sit at a NaN position or carry a NaN bounding sphere: that would make
    // objects silently invisible on device, which is exactly the class of bug that shipped.
    let checked = 0;
    scene.traverse(object => {
      const { x, y, z } = object.position;
      assert.ok(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z), `${object.type} has a finite position`);
      const scale = object.scale;
      assert.ok(Number.isFinite(scale.x) && Number.isFinite(scale.y) && Number.isFinite(scale.z), `${object.type} has a finite scale`);
      if (object instanceof THREE.Mesh) {
        object.geometry.computeBoundingSphere();
        const sphere = object.geometry.boundingSphere;
        assert.ok(sphere && Number.isFinite(sphere.radius), `${object.type} has a finite bounding sphere`);
        checked += 1;
      }
    });
    assert.ok(checked > 150, `checked ${checked} meshes for NaN geometry`);
    // The player stands on the island surface, not floating or sunk.
    assert.ok(Math.abs(player.position.y) < 3, 'the player is standing on the island surface');

    // The loop renders: frames tick up while the game is open.
    await new Promise(resolve => setTimeout(resolve, 200));
    assert.ok((renderer?.frames ?? 0) > 0, 'the render loop draws frames');

    handle!.stop();
    const framesAfterStop = renderer!.frames;
    await new Promise(resolve => setTimeout(resolve, 120));
    assert.equal(renderer!.frames, framesAfterStop, 'stopping the game stops the loop');
  } finally {
    dom.window.close();
  }
});

test('a renderer failure still shows a message instead of an empty screen', async () => {
  const { state, dom } = installDom();
  try {
    const { gameModeScreen } = await import('../src/features/island');
    const { startGame3d } = await import('../src/features/game3d');
    const host = dom.window.document.getElementById('host')!;
    host.innerHTML = gameModeScreen(state);
    const root = host.querySelector<HTMLElement>('.game3d')!;
    const handle = startGame3d(state, () => {}, () => {}, undefined, {
      createRenderer: () => { throw new Error('no webgl here'); }
    });
    assert.equal(handle, undefined);
    assert.match(root.textContent ?? '', /3D graphics are unavailable/);
  } finally {
    dom.window.close();
  }
});
