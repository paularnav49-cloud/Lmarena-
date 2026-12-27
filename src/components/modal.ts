import { icon } from './icons';

let lastFocus: HTMLElement | null = null;
let lastFocusSelector = '';
let closeCallback: (() => void) | null = null;

export function openModal(content: string, options: { wide?: boolean; label?: string; onClose?: () => void } = {}): void {
  const existing = document.querySelector('dialog.modal');
  if (!existing) {
    lastFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const action = lastFocus?.dataset.action;
    const id = lastFocus?.dataset.id;
    lastFocusSelector = action ? `[data-action="${CSS.escape(action)}"]${id ? `[data-id="${CSS.escape(id)}"]` : ''}` : '';
  }
  closeModal(false);
  closeCallback = options.onClose ?? null;
  const dialog = document.createElement('dialog');
  dialog.className = `modal ${options.wide ? 'modal--wide' : ''}`;
  dialog.setAttribute('aria-label', options.label ?? 'HabitIsland dialog');
  dialog.innerHTML = `<button type="button" class="icon-button modal__close" data-action="close-modal" aria-label="Close dialog">${icon('close', 22)}</button>${content}`;
  document.body.append(dialog);
  document.body.classList.add('modal-open');
  if (typeof dialog.showModal === 'function') dialog.showModal();
  else { dialog.setAttribute('open', ''); dialog.classList.add('modal--fallback'); }
  dialog.addEventListener('cancel', event => { event.preventDefault(); closeModal(); });
  dialog.addEventListener('click', event => { if (event.target === dialog) closeModal(); });
  const focus = dialog.querySelector<HTMLElement>('[autofocus], input:not([type="hidden"])');
  if (focus) requestAnimationFrame(() => focus.focus({ preventScroll: true }));
  else { dialog.tabIndex = -1; dialog.focus({ preventScroll: true }); }
}

export function closeModal(restore = true): void {
  const dialog = document.querySelector<HTMLDialogElement>('dialog.modal');
  if (dialog) { if (typeof dialog.close === 'function') dialog.close(); dialog.remove(); }
  document.body.classList.remove('modal-open');
  if (restore) {
    const target = lastFocus?.isConnected ? lastFocus : lastFocusSelector ? document.querySelector<HTMLElement>(lastFocusSelector) : null;
    (target ?? document.querySelector<HTMLElement>('#main-content'))?.focus({ preventScroll: true });
    lastFocus = null;
    lastFocusSelector = '';
    const callback = closeCallback;
    closeCallback = null;
    callback?.();
  }
}

export function toast(message: string): void {
  document.querySelector('.toast')?.remove();
  const element = document.createElement('div');
  element.className = 'toast';
  element.setAttribute('role', 'status');
  element.innerHTML = `${icon('check', 19)}<span></span>`;
  element.querySelector('span')!.textContent = message;
  document.body.append(element);
  window.setTimeout(() => element.remove(), 3200);
}
