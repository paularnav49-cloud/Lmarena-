import './styles/main.css';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { scheduledReminderNotifications } from './data/reminders';
import type { AppState, HabitCategory, HabitDifficulty, HabitDraft, HabitIcon, HabitSchedule, Route, Weekday } from './types';
import { Store } from './app/store';
import { navigate, routeFromHash, routeNames, routes } from './app/router';
import { defaultState, createHabit } from './data/state';
import { activeHabitCount, archiveHabit, completeHabit, deleteHabit, hasCompletion, isScheduled, MAX_ACTIVE_HABITS, normalizeSchedule, normalizeTitle, oneTimeDate, restoreHabit, restoreHabitError, undoCompletion, validateHabitDraft } from './data/habits';
import { localDate, formatDate, monthCursor, moveMonth, validDate, validMonth } from './data/dates';
import { rewardFeedback } from './data/rewards';
import { ATOMIC_KEY } from './data/storage';
import { shopItem } from './data/shop';
import { islandDefinition, purchaseIsland, renameActiveIsland, selectIsland } from './data/islands';
import { purchaseError, purchaseItem, PURCHASE_GUARD_MS } from './data/purchases';
import { availableTile, movePlacement, placementAt, placementError, placementFor, placeItem, pointToTile, removePlacement, reservedTile } from './data/island';
import { makeId } from './data/ids';
import { icon } from './components/icons';
import { asset, escapeHtml } from './components/ui';
import { calendarMarkup } from './components/calendar';
import { closeModal, openModal, toast } from './components/modal';
import { homeScreen } from './features/home';
import { defaultIslandView, islandScreen } from './features/island';
import { worldOverlayScreen, cropPicker, barrierDialog, defaultWorldView, type WorldViewState } from './features/world';
import { worldAction, afterHabitCompletion, type WorldCommand } from './world/actions';
import { advanceWorld, createTickLoop } from './world/runtime';
import { mountWorldControls } from './world/controls';
import { nearestInteractable } from './world/interaction';
import { barrierEncounter } from './world/barriers';
import { habitsScreen, habitForm, type HabitFilter } from './features/habits';
import { shopScreen, shopPreview, type ShopFilter } from './features/shop';
import { progressScreen, habitHistoryContent, moveWeek } from './features/progress';
import { settingsScreen, profileForm, islandForm, backupContent } from './features/settings';
import { onboardingContent } from './features/onboarding';
import { rewardHistoryContent } from './features/rewards';

const store = new Store();
const native = Capacitor.isNativePlatform();
let route = routeFromHash(window.location.hash);
let habitFilter: HabitFilter = 'today';
let categoryFilter = 'all';
let historyFilter = 'all';
let shopFilter: ShopFilter = 'All';
let weekEnd = localDate();
let onboardingStep = 0;
let installPrompt: (Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> }) | null = null;
let suppressOnboarding = false;
let offlineReady = native;
let currentDay = localDate();
let islandView = defaultIslandView();
let worldView: WorldViewState = defaultWorldView();
let unmountWorldControls: (() => void) | null = null;
let worldMoving = false;
let worldSilentCommit = false;
let worldOverlayOpen = false;
let barrierPromptFor = '';
let calendarCursor = monthCursor();
const purchaseTaps = new Map<string, number>();
let pointerDrag: { id: string; x: number; y: number; moved: boolean } | null = null;
const viewPointers = new Map<number, { x:number; y:number }>();
let viewGesture: { moved:boolean; distance:number; zoom:number; midpoint:{x:number;y:number}; panX:number; panY:number; last:{x:number;y:number} } | null = null;
let suppressIslandClick = 0;

const app = document.querySelector<HTMLDivElement>('#app')!;
let reminderSyncTimer = 0;
let reminderSyncChain: Promise<void> = Promise.resolve();

function queueReminderSync(): void {
  window.clearTimeout(reminderSyncTimer);
  reminderSyncTimer = window.setTimeout(() => {
    reminderSyncChain = reminderSyncChain.then(syncLocalReminders).catch(error => {
      console.error('Local reminder sync failed', error);
      if (store.get().preferences.remindersEnabled) toast('Could not update reminders. Check notification permission in Android Settings.');
    });
  }, 250);
}

async function syncLocalReminders(): Promise<void> {
  if (!native) return;
  const pending = await LocalNotifications.getPending();
  if (pending.notifications.length) await LocalNotifications.cancel({ notifications: pending.notifications.map(({ id }) => ({ id })) });
  const state = store.get();
  if (!state.preferences.remindersEnabled) return;
  const permission = await LocalNotifications.checkPermissions();
  if (permission.display !== 'granted') return;
  await LocalNotifications.createChannel({ id: 'habit-reminders', name: 'Habit reminders', description: 'Optional local reminders for scheduled habits', importance: 3, visibility: 1 });
  const notifications = scheduledReminderNotifications(state);
  if (notifications.length) await LocalNotifications.schedule({ notifications });
}

async function enableLocalReminders(): Promise<void> {
  if (!native) { toast('Scheduled notifications are available in the installed Android app.'); return; }
  try {
    let status = await LocalNotifications.checkPermissions();
    if (status.display !== 'granted') status = await LocalNotifications.requestPermissions();
    if (status.display !== 'granted') { toast('Notification permission was not granted. You can enable it in Android Settings.'); return; }
    store.update(state => ({ ...state, preferences: { ...state.preferences, remindersEnabled: true } }));
    toast('Habit reminders enabled. You can change or turn them off in Settings.');
  } catch (error) {
    console.error('Notification permission request failed', error);
    toast('Could not enable notifications. Check Android Settings and try again.');
  }
}

function shell(): string {
  return `<a href="#main-content" class="skip-link">Skip to content</a><header class="app-header"><div class="header-inner"><a class="brand" href="#home" aria-label="HabitIsland home"><img src="${asset('./icons/icon.svg')}" alt="" width="42" height="42" /><span><strong>Habit<span>Island</span></strong><small>Grow your habits. Build your world.</small></span></a><div class="header-actions"><span class="offline-badge"><span></span> ${native ? 'ON-DEVICE' : 'LOCAL & PRIVATE'}</span><button type="button" class="header-avatar" data-action="go-settings" aria-label="Open settings" title="Settings">${icon('sprout', 22)}</button></div></div></header><main id="main-content" class="main-content" tabindex="-1"></main><nav class="bottom-nav" aria-label="Main navigation"><div class="bottom-nav__inner">${routes.map(value => `<a href="#${value}" class="nav-item ${route === value ? 'is-active' : ''}" data-route="${value}" ${route === value ? 'aria-current="page"' : ''}>${icon(value, 23)}<span>${value === 'island' ? 'Island' : routeNames[value]}</span></a>`).join('')}</div></nav>`;
}

function render(preserve = false): void {
  const active = document.activeElement as HTMLElement | null;
  const focusKey = active?.dataset.focus;
  const main = app.querySelector<HTMLElement>('#main-content');
  if (!main) return;
  const state = store.get();
  const screens: Record<Route, () => string> = {
    home: () => homeScreen(state), island: () => islandScreen(state, islandView), habits: () => habitsScreen(state, habitFilter, categoryFilter),
    shop: () => shopScreen(shopFilter, state), progress: () => progressScreen(state, weekEnd, historyFilter),
    settings: () => settingsScreen(state, store.persistent, native, offlineReady, Boolean(installPrompt))
  };
  main.innerHTML = `${!store.persistent ? `<div class="storage-warning" role="status">${icon('info', 20)}<span>Storage is unavailable. Changes may be lost when you close the app.</span></div>` : ''}${screens[route]()}`;
  main.dataset.route = route;
  document.body.dataset.motion = state.preferences.motion;
  document.documentElement.dataset.theme = state.preferences.theme ?? 'system';
  document.title = `${routeNames[route]} · HabitIsland`;
  app.querySelectorAll<HTMLAnchorElement>('.nav-item').forEach(link => {
    const activeRoute = link.dataset.route === route;
    link.classList.toggle('is-active', activeRoute);
    if (activeRoute) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current');
  });
  if (preserve && focusKey) app.querySelector<HTMLElement>(`[data-focus="${CSS.escape(focusKey)}"]`)?.focus({ preventScroll: true });
  renderWorldOverlay(state);
  mountWorld();
  maybePromptBarrier();
}

// The immersive world is an overlay, not a tab: it opens from the Island tab's "View Island" button
// and takes over the screen in landscape, then returns exactly where the player was.
function renderWorldOverlay(state: AppState): void {
  const existing = document.getElementById('world-overlay');
  if (!worldOverlayOpen) {
    existing?.remove();
    document.body.classList.remove('world-mode');
    return;
  }
  document.body.classList.add('world-mode');
  // Keep the "Manage world" drawer and its scroll position across live re-renders.
  const sheetOpen = existing?.querySelector('.world-overlay__sheet')?.hasAttribute('open') ?? false;
  const sheetScroll = existing?.querySelector<HTMLElement>('.world-overlay__panels')?.scrollTop ?? 0;
  const markup = worldOverlayScreen(state, worldView, worldMoving);
  if (existing) existing.outerHTML = markup; else document.body.insertAdjacentHTML('beforeend', markup);
  const sheet = document.querySelector<HTMLDetailsElement>('.world-overlay__sheet');
  if (sheet && sheetOpen) sheet.open = true;
  const panels = document.querySelector<HTMLElement>('.world-overlay__panels');
  if (panels && sheetScroll) panels.scrollTop = sheetScroll;
}

function openWorldOverlay(): void {
  worldOverlayOpen = true;
  if (route !== 'island') { navigate('island'); return; }
  render();
  // Best effort: real landscape on Android, CSS rotation is the guaranteed fallback.
  const root = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => Promise<void> };
  try {
    const request = root.requestFullscreen?.() ?? root.webkitRequestFullscreen?.();
    Promise.resolve(request).catch(() => undefined);
  } catch { /* fullscreen is optional */ }
  try {
    const orientation = screen.orientation as ScreenOrientation & { lock?: (mode: string) => Promise<void> };
    orientation?.lock?.('landscape').catch(() => undefined);
  } catch { /* orientation lock is optional */ }
}

function closeWorldOverlay(): void {
  worldOverlayOpen = false;
  if (document.fullscreenElement) { document.exitFullscreen?.().catch(() => undefined); }
  try { screen.orientation?.unlock?.(); } catch { /* not supported */ }
  worldView = { ...worldView, placingInstanceId: '' };
  render();
}

// One dialog per approach: the flag only clears when the player steps away from that barrier.
function maybePromptBarrier(): void {
  if (!worldOverlayOpen) { barrierPromptFor = ''; return; }
  const encounter = barrierEncounter(store.get());
  if (!encounter) { barrierPromptFor = ''; return; }
  if (barrierPromptFor === encounter.id || document.querySelector('dialog.modal')) return;
  barrierPromptFor = encounter.id;
  openModal(barrierDialog(store.get(), encounter.destinationId), { label: 'Locked island' });
}

function changeRoute(): void {
  route = routeFromHash(window.location.hash);
  if (worldOverlayOpen && route !== 'island') closeWorldOverlay();
  render(); window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
}

function checkDay(): void {
  const now = localDate();
  if (now !== currentDay) { if (weekEnd === currentDay) weekEnd = now; currentDay = now; render(); refreshCalendar(calendarCursor); }
}

function showOnboarding(step = 0): void {
  onboardingStep = step;
  openModal(onboardingContent(step, store.get()), { wide: true, label: 'Welcome to HabitIsland', onClose: () => { if (!store.get().profile.onboarded) finishOnboarding(true); } });
}

function finishOnboarding(skip = false): void {
  const field = document.querySelector<HTMLInputElement>('#onboarding-name');
  const name = field?.value.trim().slice(0, 32) ?? store.get().profile.name;
  store.update(state => ({ ...state, profile: { ...state.profile, name, onboarded: true } }));
  suppressOnboarding = true; closeModal(); if (!skip) toast('Welcome to your little world!');
}

function refreshCalendar(cursor = calendarCursor, selected?: string, focusAction = '', focusDate = ''): void {
  const container = document.querySelector<HTMLElement>('#habit-calendar'); if (!container) return;
  if (!validMonth(cursor)) cursor = monthCursor();
  calendarCursor = cursor; container.dataset.cursor = cursor;
  const date = selected ?? document.querySelector<HTMLInputElement>('#habit-once-date')?.value ?? '';
  container.innerHTML = calendarMarkup(cursor, date, localDate());
  if (focusAction) requestAnimationFrame(() => { const target = focusDate ? container.querySelector<HTMLElement>(`[data-date="${CSS.escape(focusDate)}"]`) : container.querySelector<HTMLElement>(`[data-action="${CSS.escape(focusAction)}"]`); if (target && !(target as HTMLButtonElement).disabled) target.focus({ preventScroll: true }); });
}

function showHabitForm(id = '', suggestion?: Partial<HabitDraft>, errors: Record<string, string> = {}, draft?: HabitDraft): void {
  const habit = store.get().habits.find(item => item.id === id);
  const current = document.querySelector<HTMLElement>('#habit-calendar')?.dataset.cursor;
  const selected = draft ? oneTimeDate(draft.schedule) : habit ? oneTimeDate(habit.schedule) : '';
  calendarCursor = current && validMonth(current) ? current : monthCursor(selected || localDate());
  if (!id && activeHabitCount(store.get().habits) >= MAX_ACTIVE_HABITS && !errors.limit) errors = { ...errors, limit: 'You can have up to 20 active habits. Archive one to free a slot.' };
  openModal(habitForm(habit, suggestion, errors, draft, store.get().rewards.config), { label: habit ? 'Edit habit' : 'Add a habit' });
  refreshCalendar(calendarCursor, selected || document.querySelector<HTMLInputElement>('#habit-once-date')?.value || '');
}

function confirmDelete(id: string): void {
  const habit = store.get().habits.find(item => item.id === id);
  if (!habit) return;
  const count = store.get().completions.filter(record => record.habitId === id).length;
  openModal(`<div class="form-modal"><span class="modal__symbol color--pink">${icon('trash', 29)}</span><h2>Delete this habit?</h2><p class="muted">“${escapeHtml(habit.title)}” and all ${count} completion record${count === 1 ? '' : 's'} in its history will be permanently removed from this device. Earned XP and coins for those dates are reversed; the reward audit stays. This cannot be undone.</p><p class="field-hint">Prefer to keep history and rewards? Archive it instead.</p><div class="button-row"><button type="button" class="button button--secondary" data-action="close-modal">Keep habit</button><button type="button" class="button button--danger" data-action="confirm-delete" data-id="${escapeHtml(id)}">${icon('trash', 19)}<span>Delete permanently</span></button></div></div>`, { label: 'Delete habit and history' });
}

function showHistory(id: string): void {
  const content = habitHistoryContent(store.get(), id);
  if (content) openModal(content, { label: 'Habit completion history' });
}

function scrollScene(): void { requestAnimationFrame(() => document.querySelector<SVGSVGElement>('#island-canvas')?.scrollIntoView({ block: 'center', behavior: 'instant' as ScrollBehavior })); }

function selectPlacement(id: string): void {
  const placement = store.get().island.layout.find(item => item.id === id);
  if (!placement) return;
  islandView = { inventoryId: '', placementId: id, moving: false, grid: islandView.grid }; render();
}

function placeAt(inventoryId: string, x: number, y: number): void {
  const before = store.get(); const error = placementError(before, inventoryId, x, y);
  if (error) { toast(error); return; }
  store.update(state => placeItem(state, inventoryId, x, y));
  if (store.get() !== before) { const placement = placementFor(store.get(), inventoryId); islandView = { inventoryId: '', placementId: placement?.id ?? '', moving: false, grid: false }; render(); toast('Decoration placed. No XP or coins awarded.'); }
}

function moveAt(id: string, x: number, y: number): void {
  const before = store.get(); const current = before.island.layout.find(item => item.id === id);
  if (!current) return;
  const error = placementError(before, current.inventoryId, x, y, id);
  if (error) { toast(error); return; }
  store.update(state => movePlacement(state, id, x, y));
  if (store.get() !== before) { islandView = { inventoryId: '', placementId: id, moving: false, grid: false }; render(); toast('Decoration moved. No XP or coins awarded.'); }
}

function sceneTile(clientX: number, clientY: number): { x: number; y: number } | null {
  const svg = document.querySelector<SVGSVGElement>('#island-canvas'); if (!svg) return null;
  const matrix = svg.getScreenCTM(); if (!matrix) return null;
  const point = svg.createSVGPoint(); point.x = clientX; point.y = clientY;
  const converted = point.matrixTransform(matrix.inverse()); return pointToTile(converted.x, converted.y);
}

async function handleAction(target: HTMLElement): Promise<void> {
  const action = target.dataset.action;
  if (!action) return;
  if (action === 'go-habits') { closeModal(); habitFilter = 'all'; categoryFilter = 'all'; navigate('habits'); if (route === 'habits') render(); return; }
  if (action.startsWith('go-')) { if (document.querySelector('dialog.modal')) closeModal(); navigate(action.slice(3) as Route); return; }
  switch (action) {
    case 'close-modal': closeModal(); break;
    case 'show-guide': showOnboarding(); break;
    case 'onboarding-next': showOnboarding(Math.min(onboardingStep + 1, 2)); break;
    case 'onboarding-back': showOnboarding(Math.max(onboardingStep - 1, 0)); break;
    case 'onboarding-skip': finishOnboarding(true); break;
    case 'onboarding-finish': finishOnboarding(); break;
    case 'add-habit': showHabitForm(); break;
    case 'edit-habit': showHabitForm(target.dataset.id); break;
    case 'suggest-habit': showHabitForm('', { title: target.dataset.title ?? '', icon: target.dataset.icon as HabitIcon, category: target.dataset.category as HabitCategory }); break;
    case 'toggle-habit': {
      const id = target.dataset.id ?? ''; const date = localDate();
      const habit = store.get().habits.find(item => item.id === id);
      if (!habit || habit.status !== 'active') break;
      const before = store.get(); const wasDone = hasCompletion(before, id, date);
      if (!wasDone && !isScheduled(habit, date, before)) { toast('This habit is not scheduled today.'); break; }
      store.update(state => {
        if (wasDone) return undoCompletion(state, id, date);
        const completed = completeHabit(state, id, date);
        // Genuine completion only: world crops and energy react, the coin ledger does not change again.
        return completed === state ? state : afterHabitCompletion(completed, id, date);
      });
      if (store.get() !== before) toast(rewardFeedback(before, store.get(), date, wasDone ? 'undo' : 'complete')); break;
    }
    case 'habit-filter': habitFilter = (target.dataset.filter ?? 'all') as HabitFilter; render(); break;
    case 'shop-filter': shopFilter = (target.dataset.filter ?? 'All') as ShopFilter; render(); break;
    case 'shop-preview': { const item = shopItem(target.dataset.id ?? ''); if (item) openModal(shopPreview(item, store.get()), { label: item.name }); break; }
    case 'shop-buy': {
      const id = target.dataset.id ?? ''; const item = shopItem(id); if (!item) break;
      const last = purchaseTaps.get(id); if (last !== undefined && performance.now() - last < PURCHASE_GUARD_MS) { toast('That purchase was just recorded. Wait a moment before buying another.'); break; }
      const requestId = makeId(); const error = purchaseError(store.get(), id, new Date(), requestId); if (error) { toast(error); break; }
      const before = store.get(); store.update(state => purchaseItem(state, id, new Date(), requestId));
      if (store.get() !== before) {
        purchaseTaps.set(id, performance.now()); toast(`${item.name} purchased for ${item.price} coins. Place it on Island.`);
        if (document.querySelector('dialog .shop-preview-actions')) openModal(shopPreview(item, store.get()), { label: item.name });
      } break;
    }
    case 'rename-island': openModal(islandForm(store.get().island.name), { label: 'Rename your island' }); break;
    case 'island-select-world': { const id = target.dataset.id ?? ''; const before = store.get(); store.update(state => selectIsland(state, id)); if (store.get() !== before) { islandView = defaultIslandView(); toast(`Now visiting ${islandDefinition(id)?.name ?? 'your island'}. Its layout is saved separately.`); } break; }
    case 'island-unlock': { const id = target.dataset.id ?? ''; const island = islandDefinition(id); if (!island || store.get().islands.unlockedIds.includes(id)) break; const coins = store.get().rewards.coins; if (coins < island.price) { openModal(`<div class="form-modal"><span class="modal__symbol color--yellow">${icon('coins', 29)}</span><h2>Keep growing toward ${escapeHtml(island.name)}</h2><p class="muted">It costs ${island.price.toLocaleString()} coins. You have ${coins.toLocaleString()}, so you need ${(island.price-coins).toLocaleString()} more. Earn coins by completing scheduled habits.</p><div class="button-row"><button class="button button--primary" data-action="close-modal">Got it</button></div></div>`, {label:`${island.name} price`}); break; } openModal(`<div class="form-modal"><span class="modal__symbol color--blue">${icon('island',29)}</span><h2>Unlock ${escapeHtml(island.name)}?</h2><p class="muted">${escapeHtml(island.description)} This costs ${island.price.toLocaleString()} coins. Your other island and its decorations stay saved.</p><div class="info-box">${icon('coins',21)}<p><strong>${island.price.toLocaleString()} coins</strong> · ${ (coins-island.price).toLocaleString()} coins remain</p></div><div class="button-row"><button class="button button--secondary" data-action="close-modal">Not now</button><button class="button button--primary" data-action="island-unlock-confirm" data-id="${island.id}">Unlock island</button></div></div>`, {label:`Confirm ${island.name} unlock`}); break; }
    case 'island-unlock-confirm': { const id = target.dataset.id ?? ''; const island = islandDefinition(id); const before = store.get(); store.update(state => purchaseIsland(state, id)); if (store.get() !== before && island) { closeModal(); toast(`${island.name} unlocked. Switch to it whenever you like.`); } else toast('This island could not be unlocked. Check your coins.'); break; }
    case 'island-zoom-in': islandView = {...islandView, zoom: Math.min(2.4,(islandView.zoom??1)*1.2)}; render(); break;
    case 'island-zoom-out': islandView = {...islandView, zoom: Math.max(0.8,(islandView.zoom??1)/1.2)}; render(); break;
    case 'island-zoom-reset': islandView = {...islandView, zoom:1, panX:0, panY:0}; render(); break;
    case 'edit-profile': openModal(profileForm(store.get().profile.name), { label: 'Edit your name' }); break;
    case 'delete-habit': confirmDelete(target.dataset.id ?? ''); break;
    case 'confirm-delete': {
      const id = target.dataset.id ?? ''; const before = store.get(); store.update(state => deleteHabit(state, id)); if (historyFilter === id) historyFilter = 'all'; closeModal(); toast(store.get() !== before ? rewardFeedback(before, store.get(), localDate(), 'deletion') : 'Habit not found.'); break;
    }
    case 'archive-habit': {
      const id = target.dataset.id ?? ''; const before = store.get(); store.update(state => archiveHabit(state, id)); closeModal(); toast(store.get() !== before ? 'Habit archived. Its history is kept.' : 'Habit not found or already archived.'); break;
    }
    case 'restore-habit': {
      const id = target.dataset.id ?? ''; const error = restoreHabitError(store.get(), id); if (error) { toast(error); break; }
      const before = store.get(); store.update(state => restoreHabit(state, id)); closeModal(); toast(store.get() !== before ? 'Habit restored with its history.' : 'Habit is already active.'); break;
    }
    case 'habit-history': showHistory(target.dataset.id ?? ''); break;
    case 'undo-history': {
      const id = target.dataset.id ?? ''; const date = target.dataset.date ?? ''; const before = store.get();
      store.update(state => undoCompletion(state, id, date)); showHistory(id); if (store.get() !== before) toast(rewardFeedback(before, store.get(), date, 'undo')); break;
    }
    case 'calendar-prev': refreshCalendar(moveMonth(calendarCursor, -1), undefined, 'calendar-prev'); break;
    case 'calendar-next': refreshCalendar(moveMonth(calendarCursor, 1), undefined, 'calendar-next'); break;
    case 'calendar-today': refreshCalendar(monthCursor(localDate()), undefined, 'calendar-today'); break;
    case 'calendar-date': {
      const date = target.dataset.date ?? ''; if (!validDate(date) || date <= localDate()) break;
      const field = document.querySelector<HTMLInputElement>('#habit-once-date'); if (field) { field.value = date; field.removeAttribute('aria-invalid'); field.removeAttribute('aria-describedby'); }
      document.querySelector('#error-onceDate')?.remove(); refreshCalendar(monthCursor(date), date, 'calendar-date', date); break;
    }
    case 'island-grid': {
      const visible = islandView.grid || Boolean(islandView.inventoryId) || islandView.moving;
      islandView = { ...islandView, grid: !visible, inventoryId: visible ? '' : islandView.inventoryId, moving: visible ? false : islandView.moving }; render(); break;
    }
    case 'island-place': {
      const id = target.dataset.inventoryId ?? target.dataset.id ?? ''; const placement = placementFor(store.get(), id);
      if (placement) { selectPlacement(placement.id); break; }
      if (!store.get().inventory.some(entry => entry.id === id)) { toast('You do not own this decoration.'); break; }
      islandView = { inventoryId: id, placementId: '', moving: false, grid: true }; render(); scrollScene(); break;
    }
    case 'island-select': if (performance.now() >= suppressIslandClick) selectPlacement(target.dataset.id ?? ''); break;
    case 'island-move': {
      const id = target.dataset.id ?? ''; if (!store.get().island.layout.some(item => item.id === id)) break;
      islandView = { inventoryId: '', placementId: id, moving: true, grid: true }; render(); scrollScene(); break;
    }
    case 'island-remove': {
      const id = target.dataset.id ?? ''; const before = store.get(); store.update(state => removePlacement(state, id));
      if (store.get() !== before) { islandView = defaultIslandView(); render(); toast('Returned to inventory. No coins spent.'); } break;
    }
    case 'island-cancel': islandView = defaultIslandView(); render(); break;
    case 'island-tile': {
      const x = Number(target.dataset.x); const y = Number(target.dataset.y);
      if (target.dataset.disabled === 'true') { if (reservedTile(x, y, store.get().islands.activeId)) toast('That tile is reserved for starter scenery.'); else { const occupied = placementAt(store.get(), x, y); if (occupied) selectPlacement(occupied.id); } break; }
      if (islandView.inventoryId) { placeAt(islandView.inventoryId, x, y); break; }
      if (islandView.placementId) { moveAt(islandView.placementId, x, y); break; }
      toast('Choose an owned decoration and tap Place first.'); break;
    }
    case 'world-open': openWorldOverlay(); break;
    case 'world-close': closeWorldOverlay(); break;
    case 'world-interact': {
      const target = nearestInteractable(store.get());
      if (!target) { toast('Walk closer to a field, tree or station first.'); break; }
      if (target.action === 'world-plant' && target.payload.plotId) { openModal(cropPicker(target.payload.plotId), { label: 'Plant a seed' }); break; }
      if (target.action === 'world-gather') { runWorldCommand({ type: 'gather', nodeId: target.payload.nodeId }); break; }
      if (target.action === 'world-fish') { runWorldCommand({ type: 'fish', holeId: target.payload.holeId }); break; }
      if (target.action === 'world-dig') { runWorldCommand({ type: 'dig', siteId: target.payload.siteId }); break; }
      if (target.action === 'world-water') { runWorldCommand({ type: 'water', plotId: target.payload.plotId }); break; }
      if (target.action === 'world-harvest') { runWorldCommand({ type: 'harvest', plotId: target.payload.plotId }); break; }
      if (target.action === 'world-travel-portal' && target.payload.islandId) { runWorldCommand({ type: 'travel', islandId: target.payload.islandId }); break; }
      const panel = target.action.replace('world-open-', 'world-');
      scrollWorldPanel(target.action === 'world-open-upgrade' ? 'world-inventory' : panel);
      break;
    }
    case 'world-plant': {
      const plotId = target.dataset.plot ?? ''; const crop = (target.dataset.crop ?? 'wheat') as 'wheat' | 'carrot' | 'pumpkin';
      closeModal();
      runWorldCommand({ type: 'plant', plotId, crop });
      break;
    }
    case 'world-water': runWorldCommand({ type: 'water', plotId: target.dataset.plot ?? '' }); break;
    case 'world-harvest': runWorldCommand({ type: 'harvest', plotId: target.dataset.plot ?? '' }); break;
    case 'world-gather': runWorldCommand({ type: 'gather', nodeId: target.dataset.node ?? '' }); break;
    case 'world-fish': runWorldCommand({ type: 'fish', holeId: target.dataset.hole ?? '' }); break;
    case 'world-dig': runWorldCommand({ type: 'dig', siteId: target.dataset.site ?? '' }); break;
    case 'world-trade': runWorldCommand({ type: 'trade', tradeId: target.dataset.id ?? '' }); break;
    case 'world-market-buy': runWorldCommand({ type: 'market-buy', definitionId: target.dataset.id ?? '' }); break;
    case 'world-craft': runWorldCommand({ type: 'craft', recipeId: target.dataset.id ?? '' }); break;
    case 'world-upgrade': runWorldCommand({ type: 'upgrade', instanceId: target.dataset.id ?? '' }); break;
    case 'world-transform': runWorldCommand({ type: 'transform', instanceId: target.dataset.id ?? '', definitionId: target.dataset.def ?? '' }); break;
    case 'world-expedition-start': runWorldCommand({ type: 'expedition-start', expeditionId: target.dataset.id ?? '' }); break;
    case 'world-expedition-claim': runWorldCommand({ type: 'expedition-claim' }); break;
    case 'world-expedition-abandon': runWorldCommand({ type: 'expedition-abandon' }); break;
    case 'world-travel': runWorldCommand({ type: 'travel', islandId: target.dataset.id ?? '' }); break;
    case 'world-remove-item': runWorldCommand({ type: 'remove', instanceId: target.dataset.id ?? '' }); break;
    case 'world-place-item': {
      const instanceId = target.dataset.id ?? '';
      worldView = { ...worldView, placingInstanceId: instanceId, selectedInstanceId: instanceId, moving: false };
      runWorldCommand({ type: 'begin-placement', instanceId });
      scrollWorldPanel('world-canvas-wrap');
      break;
    }
    case 'world-open-inventory': scrollWorldPanel('world-inventory'); break;
    case 'world-open-travel': scrollWorldPanel('world-travel'); break;
    case 'world-open-farm': scrollWorldPanel('world-farm'); break;
    case 'world-open-market': scrollWorldPanel('world-market'); break;
    case 'world-open-craft': scrollWorldPanel('world-craft'); break;
    case 'world-open-transform': scrollWorldPanel('world-transform'); break;
    case 'world-open-upgrade': scrollWorldPanel('world-inventory'); break;
    case 'world-open-expedition': scrollWorldPanel('world-expedition'); break;
    case 'world-dismiss-hint': runWorldCommand({ type: 'dismiss-hint', key: target.dataset.id ?? '' }); break;
    case 'world-toggle-quality': runWorldCommand({ type: 'toggle-quality' }); break;
    case 'world-cancel-placement': {
      const instanceId = worldView.placingInstanceId;
      worldView = { ...worldView, placingInstanceId: '', selectedInstanceId: '' };
      if (instanceId) runWorldCommand({ type: 'cancel-placement', instanceId });
      render();
      break;
    }
    case 'reward-history': openModal(rewardHistoryContent(store.get()), { label: 'Reward history', wide: true }); break;
    case 'toggle-motion': store.update(state => ({ ...state, preferences: { ...state.preferences, motion: state.preferences.motion === 'gentle' ? 'reduced' : 'gentle' } })); break;
    case 'toggle-reminders': if (store.get().preferences.remindersEnabled) { store.update(state => ({...state, preferences:{...state.preferences, remindersEnabled:false}})); toast('Habit reminders turned off.'); } else await enableLocalReminders(); break;
    case 'week-prev': weekEnd = moveWeek(weekEnd, -1); render(); break;
    case 'week-next': weekEnd = moveWeek(weekEnd, 1); render(); break;
    case 'chart-day': {
      const date = target.dataset.date!; const count = store.get().completions.filter(record => record.date === date).length;
      toast(`${formatDate(date)}: ${count} check-in${count === 1 ? '' : 's'}.`); break;
    }
    case 'backup': openModal(backupContent(store.get()), { label: 'Export or restore backup' }); break;
    case 'export-backup': { const data = JSON.stringify({ app: 'HabitIsland', backupVersion: 1, exportedAt: new Date().toISOString(), state: store.get() }, null, 2); const filename = `habitisland-backup-${localDate()}.json`; if (native) { try { const saver = registerPlugin<{ saveJson(options: { filename: string; content: string }): Promise<{ uri: string; saved: boolean }> }>('BackupSaver'); await saver.saveJson({ filename, content: data }); toast('Backup saved. Check the folder you selected, such as Downloads.'); } catch (error) { console.error('Backup file save failed', error); toast('Backup was not saved. Choose a location and try again.'); } } else { const url = URL.createObjectURL(new Blob([data], { type: 'application/json' })); const a = document.createElement('a'); a.href = url; a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); toast('Backup file exported to this device.'); } break; }
    case 'import-backup': document.querySelector<HTMLInputElement>('#backup-file')?.click(); break;
    case 'confirm-restore': { const input = document.querySelector<HTMLInputElement>('#backup-file'); const file = input?.files?.[0]; if (!file) { toast('Choose a backup JSON file first.'); break; } try { const parsed = JSON.parse(await file.text()) as {app?:string;backupVersion?:number;state?:unknown}; const candidate = parsed?.app === 'HabitIsland' && parsed.backupVersion === 1 ? parsed.state : null; if (!candidate || typeof candidate !== 'object' || !([1,2,3,4,5].includes((candidate as {version?:number}).version ?? -1)) || !Array.isArray((candidate as {habits?:unknown}).habits) || ((candidate as {completions?:unknown}).completions !== undefined && !Array.isArray((candidate as {completions?:unknown}).completions))) throw new Error('Unsupported backup'); const { sanitizeState } = await import('./data/state'); const restored = sanitizeState(candidate); if (!restored) throw new Error('Invalid backup data'); openModal(`<div class="form-modal"><h2>Replace current data?</h2><p class="muted">This replaces all local habits, progress, rewards, inventory, island and settings. Current data will not be merged. Your selected backup has been validated.</p><div class="button-row"><button class="button button--secondary" data-action="close-modal">Cancel</button><button class="button button--primary" data-action="apply-restore">Replace with backup</button></div></div>`, {label:'Confirm backup restore'}); (window as any).__restoreCandidate = restored; } catch (error) { console.warn('Backup restore validation failed', error); toast('This backup is corrupted or from an unsupported version. No data was changed.'); } break; }
    case 'apply-restore': { const restored = (window as any).__restoreCandidate; if (!restored) { toast('Backup is no longer available.'); break; } store.update(() => restored); closeModal(); toast(store.persistent ? 'Backup restored successfully.' : 'Restore could not be saved. Existing saved data is retained where possible.'); delete (window as any).__restoreCandidate; break; }
    case 'copy-backup': {
      const field = document.querySelector<HTMLTextAreaElement>('#backup-text'); if (!field) break;
      const fallback = () => { field.focus(); field.select(); try { if (document.execCommand('copy')) toast('Backup copied.'); else toast('Text selected. Long-press to copy.'); } catch { toast('Text selected. Long-press to copy.'); } };
      if (navigator.clipboard?.writeText) navigator.clipboard.writeText(field.value).then(() => toast('Backup copied.')).catch(fallback); else fallback(); break;
    }
    case 'reset-data': openModal(`<div class="form-modal"><span class="modal__symbol color--pink">${icon('reset', 29)}</span><h2>Start fresh?</h2><p class="muted">This removes your habits, completion history, rewards, inventory, purchases, island layout and preferences from this device. Copy a backup first if you want to keep them.</p><div class="button-row"><button type="button" class="button button--secondary" data-action="close-modal">Keep my data</button><button type="button" class="button button--danger" data-action="confirm-reset">${icon('reset', 19)}<span>Reset data</span></button></div></div>`, { label: 'Reset local data' }); break;
    case 'confirm-reset': { const fresh = defaultState(); fresh.profile.onboarded = true; store.update(() => fresh); islandView = defaultIslandView(); closeModal(); navigate('home'); toast('A fresh island is ready.'); break; }
    case 'install-app': if (installPrompt) { void installPrompt.prompt(); void installPrompt.userChoice.then(() => { installPrompt = null; render(); }); } break;
  }
}

function readDraft(data: FormData): HabitDraft {
  const type = String(data.get('schedule') ?? 'daily');
  const schedule: HabitSchedule = type === 'weekdays' ? { type, days: data.getAll('weekdays').map(value => Number(value) as Weekday) } : type === 'weekly' ? { type, times: Number(data.get('weeklyTarget') ?? 1) } : type === 'once' || type === 'one-time' ? { type: 'once', date: String(data.get('onceDate') ?? '') } : { type: 'daily' };
  return { title: String(data.get('title') ?? ''), icon: String(data.get('emoji') ?? '').trim() || String(data.get('icon') ?? 'leaf'), category: String(data.get('category') ?? 'Personal') as HabitCategory, customCategory: String(data.get('customCategory') ?? ''), description: String(data.get('description') ?? ''), difficulty: String(data.get('difficulty') ?? 'Normal') as HabitDifficulty, schedule };
}

function handleForm(form: HTMLFormElement): void {
  const data = new FormData(form);
  if (form.dataset.form === 'habit') {
    const id = String(data.get('id') ?? ''); const draft = readDraft(data);
    const errors = validateHabitDraft(draft, store.get().habits, id);
    if (Object.keys(errors).length) {
      showHabitForm(id, undefined, errors, draft);
      const field = errors.title ? document.querySelector<HTMLElement>('#habit-title') : errors.icon ? document.querySelector<HTMLElement>('#habit-emoji') : errors.customCategory ? document.querySelector<HTMLElement>('#habit-custom-category') : errors.weekdays ? document.querySelector<HTMLElement>('#schedule-weekdays input') : errors.weeklyTarget ? document.querySelector<HTMLElement>('#habit-weekly-target') : errors.onceDate ? document.querySelector<HTMLElement>('#habit-once-date') : document.querySelector<HTMLElement>('#habit-title');
      field?.focus(); return;
    }
    draft.title = normalizeTitle(draft.title); draft.customCategory = draft.category === 'Custom' ? draft.customCategory.trim() : ''; draft.description = draft.description.trim(); draft.schedule = normalizeSchedule(draft.schedule);
    store.update(state => ({ ...state, habits: id ? state.habits.map(habit => habit.id === id ? { ...habit, ...draft } : habit) : [...state.habits, createHabit(draft.title, draft.icon, draft)] }));
    closeModal(); toast(id ? 'Habit updated.' : 'A new habit is planted!');
  } else if (form.dataset.form === 'history-date') {
    const id = String(data.get('id') ?? ''); const date = String(data.get('date') ?? ''); const state = store.get();
    const habit = state.habits.find(item => item.id === id);
    if (!habit || habit.status !== 'active' || !validDate(date) || date > localDate() || date < habit.createdDate) { toast('Choose today or a past date from the habit’s creation.'); return; }
    if (hasCompletion(state, id, date)) { toast('This date is already recorded.'); return; }
    if (!isScheduled(habit, date, state)) { toast('This date is not scheduled, or the weekly target is already met.'); return; }
    store.update(value => { const completed = completeHabit(value, id, date); return completed === value ? value : afterHabitCompletion(completed, id, date); }); showHistory(id); if (store.get() !== state) toast(rewardFeedback(state, store.get(), date, 'complete'));
  } else if (form.dataset.form === 'profile') {
    const name = String(data.get('name') ?? '').trim().slice(0, 32); store.update(state => ({ ...state, profile: { ...state.profile, name } })); closeModal(); toast('Name saved.');
  } else if (form.dataset.form === 'island') {
    const name = String(data.get('name') ?? '').trim().slice(0, 32); if (!name) { form.querySelector<HTMLInputElement>('[name="name"]')?.focus(); return; } store.update(state => renameActiveIsland(state, name)); closeModal(); toast('Your island has a new name.');
  }
}

// Movement commits update the save without rebuilding the screen, so the joystick keeps its pointer.
function commitWorldState(state: AppState): void {
  if (state === store.get()) return;
  worldSilentCommit = true;
  store.update(() => state);
}

function mountWorld(): void {
  unmountWorldControls?.();
  unmountWorldControls = null;
  if (!worldOverlayOpen) return;
  worldMoving = false;
  unmountWorldControls = mountWorldControls({
    getState: () => store.get(),
    commit: commitWorldState,
    rerender: () => render(true),
    isPlacing: () => Boolean(worldView.placingInstanceId),
    placeAt: (x, z) => {
      const instanceId = worldView.placingInstanceId;
      if (!instanceId) return;
      worldView = { ...worldView, placingInstanceId: '', selectedInstanceId: instanceId };
      runWorldCommand({ type: 'place', instanceId, x, z });
    },
    interact: () => {
      const target = nearestInteractable(store.get());
      if (!target) { toast('Walk closer to a field, tree or station first.'); return; }
      if (target.action === 'world-plant' && target.payload.plotId) { openModal(cropPicker(target.payload.plotId), { label: 'Plant a seed' }); return; }
      if (target.action === 'world-open-market') return scrollWorldPanel('world-market');
      if (target.action === 'world-open-craft') return scrollWorldPanel('world-craft');
      if (target.action === 'world-open-upgrade') return scrollWorldPanel('world-inventory');
      if (target.action === 'world-open-transform') return scrollWorldPanel('world-transform');
      if (target.action === 'world-open-expedition') return scrollWorldPanel('world-expedition');
      if (target.action === 'world-open-travel') return scrollWorldPanel('world-travel');
      if (target.action === 'world-open-farm') return scrollWorldPanel('world-farm');
      if (target.action === 'world-gather') return runWorldCommand({ type: 'gather', nodeId: target.payload.nodeId });
      if (target.action === 'world-fish') return runWorldCommand({ type: 'fish', holeId: target.payload.holeId });
      if (target.action === 'world-dig') return runWorldCommand({ type: 'dig', siteId: target.payload.siteId });
      if (target.action === 'world-water') return runWorldCommand({ type: 'water', plotId: target.payload.plotId });
      if (target.action === 'world-harvest') return runWorldCommand({ type: 'harvest', plotId: target.payload.plotId });
      if (target.action === 'world-travel-portal' && target.payload.islandId) return runWorldCommand({ type: 'travel', islandId: target.payload.islandId });
    }
  });
}

function scrollWorldPanel(id: string): void {
  document.getElementById(id)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
}

function runWorldCommand(command: WorldCommand): void {
  const before = store.get();
  const outcome = worldAction(before, command, new Date());
  if (outcome.changed) {
    store.update(() => outcome.state);
    if (outcome.message) toast(outcome.message);
    if (command.type === 'travel') worldView = { ...worldView, selectedInstanceId: '', placingInstanceId: '' };
  } else if (outcome.message) toast(outcome.message);
}

app.innerHTML = shell(); render();
store.subscribe(() => { if (worldSilentCommit) { worldSilentCommit = false; return; } render(true); queueReminderSync(); });
queueReminderSync();
createTickLoop(() => {
  const before = store.get();
  const next = advanceWorld(before, new Date());
  if (next === before) return;
  // While the world screen is open the tick lands silently, so an in-progress joystick drag survives.
  if (worldOverlayOpen) commitWorldState(next); else store.update(() => next);
}).start();
{ const advanced = advanceWorld(store.get(), new Date()); if (advanced !== store.get()) store.update(() => advanced); }
window.addEventListener('keydown', event => { if (event.key === 'Escape' && worldOverlayOpen) closeWorldOverlay(); });
window.addEventListener('popstate', () => { if (worldOverlayOpen) closeWorldOverlay(); });
window.addEventListener('hashchange', changeRoute);
window.addEventListener('habitisland:navigate', changeRoute);
window.addEventListener('online', () => render()); window.addEventListener('offline', () => render());
window.addEventListener('storage', event => { if (event.key === ATOMIC_KEY || event.key === null) store.refresh(); });
window.addEventListener('focus', checkDay); document.addEventListener('visibilitychange', () => { if (!document.hidden) checkDay(); }); window.setInterval(checkDay, 30000);
window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); installPrompt = event as typeof installPrompt; render(); });
window.addEventListener('appinstalled', () => { installPrompt = null; render(); });
document.addEventListener('click', event => {
  const element = event.target instanceof Element ? event.target : null;
  const nav = element?.closest<HTMLAnchorElement>('.nav-item, .brand');
  if (nav) { event.preventDefault(); navigate(nav.dataset.route as Route ?? 'home'); return; }
  if (element?.closest('.skip-link')) { event.preventDefault(); app.querySelector<HTMLElement>('#main-content')?.focus(); return; }
  const target = element?.closest<HTMLElement>('[data-action]'); if (target && !(target.dataset.action === 'toggle-habit' && event.detail > 1)) handleAction(target);
});
document.addEventListener('submit', event => { const form = event.target instanceof HTMLFormElement ? event.target : null; if (form?.dataset.form) { event.preventDefault(); handleForm(form); } });
document.addEventListener('change', event => {
  const target = event.target as HTMLInputElement | HTMLSelectElement;
  if (target.name === 'icon') {
    const emoji = document.querySelector<HTMLInputElement>('#habit-emoji'); if (emoji) emoji.value = '';
    document.querySelectorAll('.icon-choice').forEach(label => label.classList.toggle('is-selected', label.querySelector('input') === target));
  }
  if (target.name === 'category') { const field = document.querySelector<HTMLElement>('#custom-category-field'); if (field) field.hidden = target.value !== 'Custom'; }
  if (target.name === 'schedule') {
    const weekdays = document.querySelector<HTMLElement>('#schedule-weekdays'); const weekly = document.querySelector<HTMLElement>('#schedule-weekly'); const once = document.querySelector<HTMLElement>('#schedule-once');
    if (weekdays) weekdays.hidden = target.value !== 'weekdays'; if (weekly) weekly.hidden = target.value !== 'weekly'; if (once) once.hidden = target.value !== 'once';
    if (target.value === 'once') refreshCalendar(calendarCursor);
  }
  if (target.name === 'calendarMonth') { const cursor = `${calendarCursor.slice(0, 4)}-${String(target.value).padStart(2, '0')}`; calendarCursor = cursor; requestAnimationFrame(() => refreshCalendar(cursor)); }
  if (target.name === 'calendarYear') { const year = Number(target.value); if (Number.isInteger(year) && year >= 1 && year <= 9999) { const cursor = `${String(year).padStart(4, '0')}-${calendarCursor.slice(5)}`; calendarCursor = cursor; requestAnimationFrame(() => refreshCalendar(cursor)); } }
  if (target.name === 'onceDate') { if (validDate(target.value)) { const date = target.value; calendarCursor = monthCursor(date); requestAnimationFrame(() => refreshCalendar(monthCursor(date), date)); } }
  if (target.name === 'categoryFilter') { categoryFilter = target.value; render(); }
  if (target.name === 'historyFilter') { historyFilter = target.value; render(); }
  if (target.dataset.setting === 'theme') store.update(state => ({...state,preferences:{...state.preferences,theme:target.value as 'system'|'light'|'dark'}}));
  if (target.dataset.setting === 'reminderTime' && /^([01]\d|2[0-3]):[0-5]\d$/.test(target.value)) store.update(state => ({...state,preferences:{...state.preferences,reminderTime:target.value}}));
});
document.addEventListener('input', event => {
  const target = event.target;
  if (target instanceof HTMLInputElement && target.name === 'emoji') { const selected = Boolean(target.value.trim()); document.querySelectorAll<HTMLInputElement>('.icon-choice input').forEach(input => { input.checked = !selected && input.value === 'leaf'; input.closest('.icon-choice')?.classList.toggle('is-selected', input.checked); }); }
  if (target instanceof HTMLInputElement && target.name === 'onceDate' && validDate(target.value)) { const date = target.value; calendarCursor = monthCursor(date); requestAnimationFrame(() => refreshCalendar(monthCursor(date), date)); }
});
document.addEventListener('keydown', event => {
  if (event.target instanceof HTMLInputElement && event.target.name === 'calendarYear' && event.key === 'Enter') { event.preventDefault(); event.target.blur(); return; }
  const target = event.target instanceof Element ? event.target.closest<HTMLElement>('.island-tile, .island-decoration') : null;
  if (target && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); handleAction(target); }
});
document.addEventListener('dragstart', event => {
  const target = event.target instanceof Element ? event.target.closest<HTMLElement>('[draggable="true"][data-inventory-id]') : null;
  if (!target || !event.dataTransfer) return;
  const id = target.dataset.inventoryId ?? ''; event.dataTransfer.setData('text/plain', id); event.dataTransfer.effectAllowed = 'move';
  islandView = { inventoryId: id, placementId: '', moving: false, grid: true };
  const svg = document.querySelector<SVGSVGElement>('#island-canvas'); if (svg) svg.dataset.grid = 'true';
});
document.addEventListener('dragover', event => { if (event.target instanceof Element && event.target.closest('#island-canvas')) { event.preventDefault(); if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'; } });
document.addEventListener('drop', event => {
  if (!(event.target instanceof Element) || !event.target.closest('#island-canvas')) return;
  event.preventDefault(); const id = event.dataTransfer?.getData('text/plain') ?? islandView.inventoryId; const tile = sceneTile(event.clientX, event.clientY);
  if (id && tile) placeAt(id, tile.x, tile.y);
});
document.addEventListener('dragend', () => { if (islandView.inventoryId && !placementFor(store.get(), islandView.inventoryId)) { islandView = defaultIslandView(); render(); } });
document.addEventListener('pointercancel', event => { pointerDrag = null; viewPointers.delete(event.pointerId); viewGesture = null; });
function applyIslandViewport(): void {
  const svg = document.querySelector<SVGSVGElement>('#island-canvas'); if (!svg) return;
  const zoom = islandView.zoom ?? 1; const width = 720 / zoom; const height = 540 / zoom;
  svg.setAttribute('viewBox', `${(720-width)/2-(islandView.panX??0)} ${(540-height)/2-(islandView.panY??0)} ${width} ${height}`);
}
function islandPointerPoints(): {x:number;y:number}[] { return [...viewPointers.values()]; }
document.addEventListener('pointerdown', event => {
  const element = event.target instanceof Element ? event.target : null;
  const target = element?.closest<HTMLElement>('[data-drag-placement]');
  if (target) { pointerDrag = { id: target.dataset.dragPlacement ?? '', x: event.clientX, y: event.clientY, moved: false }; return; }
  const svg = element?.closest<SVGSVGElement>('#island-canvas');
  if (svg && !element?.closest('.island-decoration')) {
    viewPointers.set(event.pointerId,{x:event.clientX,y:event.clientY});
    const points=islandPointerPoints(); const midpoint=points.length>1?{x:(points[0].x+points[1].x)/2,y:(points[0].y+points[1].y)/2}:points[0];
    const distance=points.length>1?Math.hypot(points[0].x-points[1].x,points[0].y-points[1].y):0;
    viewGesture={moved:false,distance,zoom:islandView.zoom??1,midpoint,panX:islandView.panX??0,panY:islandView.panY??0,last:{x:event.clientX,y:event.clientY}};
  }
});
document.addEventListener('pointermove', event => {
  if (viewPointers.has(event.pointerId) && viewGesture) {
    const prior=viewPointers.get(event.pointerId)!; viewPointers.set(event.pointerId,{x:event.clientX,y:event.clientY}); const points=islandPointerPoints(); const svg=document.querySelector<SVGSVGElement>('#island-canvas'); const rect=svg?.getBoundingClientRect(); if(!rect) return;
    if(points.length>1 && viewGesture.distance>0){const dist=Math.hypot(points[0].x-points[1].x,points[0].y-points[1].y); islandView.zoom=Math.max(.8,Math.min(2.4,viewGesture.zoom*dist/viewGesture.distance)); const mid={x:(points[0].x+points[1].x)/2,y:(points[0].y+points[1].y)/2}; islandView.panX=viewGesture.panX+(mid.x-viewGesture.midpoint.x)*(720/(rect.width||720))/(islandView.zoom??1); islandView.panY=viewGesture.panY+(mid.y-viewGesture.midpoint.y)*(540/(rect.height||540))/(islandView.zoom??1); if(Math.abs(dist-viewGesture.distance)>4)viewGesture.moved=true;}
    else {const dx=event.clientX-prior.x,dy=event.clientY-prior.y; if(Math.hypot(dx,dy)>3)viewGesture.moved=true; islandView.panX=(islandView.panX??0)+dx*(720/(rect.width||720))/(islandView.zoom??1); islandView.panY=(islandView.panY??0)+dy*(540/(rect.height||540))/(islandView.zoom??1);}
    applyIslandViewport(); return;
  }
  if (!pointerDrag) return;
  if (Math.hypot(event.clientX - pointerDrag.x, event.clientY - pointerDrag.y) > 8) { pointerDrag.moved = true; const svg = document.querySelector<SVGSVGElement>('#island-canvas'); if (svg) svg.dataset.grid = 'true'; }
});
document.addEventListener('pointerup', event => {
  if(viewPointers.has(event.pointerId)){viewPointers.delete(event.pointerId);if(viewPointers.size===0){if(viewGesture?.moved)suppressIslandClick=performance.now()+250;viewGesture=null;}else {const points=islandPointerPoints();viewGesture={moved:true,distance:0,zoom:islandView.zoom??1,midpoint:points[0],panX:islandView.panX??0,panY:islandView.panY??0,last:points[0]};}return;}
  if (!pointerDrag) return; const drag = pointerDrag; pointerDrag = null;
  if (drag.moved) { suppressIslandClick = performance.now() + 350; const tile = sceneTile(event.clientX, event.clientY); if (tile && availableTile(store.get(), tile.x, tile.y, drag.id)) moveAt(drag.id, tile.x, tile.y); else toast('Choose an empty tile on the island.'); }
});
document.addEventListener('wheel',event=>{const svg=event.target instanceof Element?event.target.closest<SVGSVGElement>('#island-canvas'):null;if(!svg)return;event.preventDefault();islandView.zoom=Math.max(.8,Math.min(2.4,(islandView.zoom??1)*Math.exp(-event.deltaY*.001)));applyIslandViewport();},{passive:false});

if (!store.get().profile.onboarded && !suppressOnboarding) window.setTimeout(() => showOnboarding(), 250);
if (store.recovered) toast('Unreadable saved data was recovered to a backup key when possible.');
if (store.migrated) window.setTimeout(() => toast('Your existing habits and history were safely updated.'), 500);
if (!native && 'serviceWorker' in navigator && window.isSecureContext) window.addEventListener('load', () => { void navigator.serviceWorker.register('./sw.js').then(() => navigator.serviceWorker.ready).then(() => { offlineReady = true; render(); }).catch(() => { /* PWA caching may be unavailable in this browser. */ }); });
