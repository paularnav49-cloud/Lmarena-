// Batch 12 · Sections 4, 5, 8, 18: DOM binding for the world screen.
// Movement is rendered directly into the SVG every animation frame and only committed to the save at a
// low, fixed rate, so a low-end phone never re-renders the whole screen 60 times a second.
import type { AppState } from '../types';
import { beginPointer, createInputRouter, endPointer, joystickVector, movePointer, keyboardVector, keysFor, movementIntent, emptyKeyboard, type KeyboardInput } from './input';
import { orbit, zoom, wrapYaw } from './camera';
import { stepWorld, facingFor, setCamera, type MoveIntent } from './movement';
import { unproject } from './render';
import { nearestInteractable } from './interaction';

export interface WorldControlsOptions {
  getState: () => AppState;
  commit: (state: AppState) => void;
  rerender: () => void;
  interact: () => void;
  placeAt?: (x: number, z: number) => void;
  isPlacing?: () => boolean;
}

const COMMIT_INTERVAL_MS = 500;

export function mountWorldControls(options: WorldControlsOptions): () => void {
  const canvas = document.querySelector<SVGSVGElement>('#world-canvas');
  const joystick = document.querySelector<HTMLElement>('#world-joystick');
  const knob = document.querySelector<HTMLElement>('#world-joystick-knob');
  if (!canvas || !joystick) return () => undefined;

  const router = createInputRouter();
  let keys: KeyboardInput = emptyKeyboard();
  let frame = 0;
  let lastCommit = 0;
  let lastFrameTime = 0;
  let interactAt = 0;
  let lastTap = { time: 0, x: 0, y: 0 };
  let running = true;
  let pendingCamera: { yaw: number; pitch: number; distance: number } | null = null;

  const cameraGroup = () => document.querySelector<SVGGElement>('#world-camera');
  const playerGroup = () => document.querySelector<SVGGElement>('#world-player');

  function applyKnob(x: number, y: number): void {
    if (knob) knob.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  }

  function refreshHudLabel(): void {
    const status = document.querySelector<HTMLElement>('#world-status');
    const state = options.getState();
    if (!status) return;
    const nearest = nearestInteractable(state);
    status.textContent = nearest ? `${nearest.label} · ${nearest.promptText(state)}` : '';
  }

  function tick(time: number): void {
    if (!running) return;
    const dt = lastFrameTime ? Math.min(0.1, (time - lastFrameTime) / 1000) : 0;
    lastFrameTime = time;
    const state = options.getState();
    const joystickInput = joystickVector(router);
    const intent = movementIntent(joystickInput, keyboardVector(keys));
    if (intent.magnitude > 0 && dt > 0) {
      const moving: MoveIntent = { x: intent.x, y: intent.y, magnitude: intent.magnitude };
      const result = stepWorld(state, moving, dt, false, new Date());
      const node = playerGroup();
      const camera = cameraGroup();
      const scale = Number(camera?.dataset.scale ?? '1.7');
      const offsetX = Number(camera?.dataset.offsetX ?? '0');
      const offsetY = Number(camera?.dataset.offsetY ?? '0');
      if (node && result.moved) {
        const yaw = state.world.camera.yaw;
        const rad = (wrapYaw(yaw) * Math.PI) / 180;
        const px = result.state.world.player.position.x;
        const pz = result.state.world.player.position.z;
        const rx = px * Math.cos(rad) - pz * Math.sin(rad);
        const rz = px * Math.sin(rad) + pz * Math.cos(rad);
        const screenX = (rx - rz) * 0.62 * scale;
        const screenY = (rx + rz) * 0.36 * scale;
        node.setAttribute('transform', `translate(${screenX.toFixed(2)} ${screenY.toFixed(2)})`);
        node.dataset.x = px.toFixed(2);
        node.dataset.z = pz.toFixed(2);
        const character = node.querySelector<SVGGElement>('.world-character');
        if (character) {
          character.dataset.state = 'walk';
          character.dataset.facing = String(Math.round(facingFor(moving, state.world.camera)));
          const legs = character.querySelectorAll('line');
          legs.forEach((leg, index) => {
            if (index > 1) return;
            const swing = Math.sin(time / 130 + (index ? Math.PI : 0)) * 18;
            const x = Number(leg.getAttribute('x1'));
            const y = Number(leg.getAttribute('y1'));
            const length = Number(leg.getAttribute('y2')) - y;
            leg.setAttribute('x2', String(x + Math.sin((swing * Math.PI) / 180) * length));
            leg.setAttribute('y2', String(y + Math.cos((swing * Math.PI) / 180) * length));
          });
        }
        void offsetX; void offsetY;
      }
      if (result.islandChanged || result.portalUsed) {
        options.commit(result.state);
        options.rerender();
        return;
      }
      if (time - lastCommit > COMMIT_INTERVAL_MS) {
        lastCommit = time;
        options.commit(result.state);
      }
    } else if (dt > 0) {
      const character = playerGroup()?.querySelector<SVGGElement>('.world-character');
      if (character && character.dataset.state !== 'idle') character.dataset.state = 'idle';
    }
    if (pendingCamera) {
      options.commit(setCamera(options.getState(), pendingCamera));
      pendingCamera = null;
    }
    frame = requestAnimationFrame(tick);
  }

  function pointerRole(event: PointerEvent, element: Element | null): { joystickZone: boolean; cameraZone: boolean } {
    return {
      // A floating joystick is allowed in the lower-left thumb area only, so taps elsewhere stay taps.
      joystickZone: Boolean(element?.closest('#world-joystick')) ||
        (event.pointerType === 'touch' && event.clientX < window.innerWidth * 0.42 && event.clientY > window.innerHeight * 0.55),
      cameraZone: Boolean(element?.closest('#world-canvas')) || Boolean(element?.closest('#world-canvas-wrap'))
    };
  }

  function onPointerDown(event: PointerEvent): void {
    const element = event.target instanceof Element ? event.target : null;
    const zone = pointerRole(event, element);
    beginPointer(router, event.pointerId, event.clientX, event.clientY, zone);
    if (router.joystickPointer === event.pointerId) applyKnob(0, 0);
    canvas?.setPointerCapture?.(event.pointerId);
  }

  function onPointerMove(event: PointerEvent): void {
    const pointer = router.pointers.get(event.pointerId);
    if (!pointer) return;
    const delta = movePointer(router, event.pointerId, event.clientX, event.clientY);
    if (pointer.role === 'joystick') {
      const vector = joystickVector(router);
      const magnitude = Math.min(1, Math.hypot(router.joystickPosition.x - router.joystickOrigin.x, router.joystickPosition.y - router.joystickOrigin.y) / 62);
      applyKnob(vector.x * 26 * magnitude, vector.y * 26 * magnitude);
    } else if (pointer.role === 'camera') {
      const camera = options.getState().world.camera;
      const next = orbit(camera, delta.dx * 0.35, -delta.dy * 0.22);
      if (delta.pinchDelta) {
        const zoomed = zoom(next, 1 + delta.pinchDelta / 220);
        pendingCamera = { ...zoomed };
      } else if (delta.dx || delta.dy) {
        pendingCamera = { ...next };
      }
    }
  }

  function onPointerUp(event: PointerEvent): void {
    const result = endPointer(router, event.pointerId);
    if (result.role === 'joystick') {
      applyKnob(0, 0);
      // Settle the walk: refresh the HUD and save the final position once the thumb lifts.
      options.rerender();
    }
    if (!result.wasTap) return;
    const camera = cameraGroup();
    if (!camera) return;
    const rect = canvas!.getBoundingClientRect();
    const scale = Number(camera.dataset.scale ?? '1.7');
    const point = unproject(
      ((event.clientX - rect.left) / (rect.width || 1)) * 720,
      ((event.clientY - rect.top) / (rect.height || 1)) * 540,
      Number(camera.dataset.offsetX ?? '0'),
      Number(camera.dataset.offsetY ?? '0'),
      options.getState().world.camera.yaw,
      scale
    );
    if (options.isPlacing?.()) { options.placeAt?.(point.x, point.z); return; }
    // Double-tap on the world is the alternative to the HUD button (Spec 8: double-tap interaction).
    const nowMs = performance.now();
    const doubleTap = nowMs - lastTap.time < 320 && Math.hypot(event.clientX - lastTap.x, event.clientY - lastTap.y) < 40;
    lastTap = { time: nowMs, x: event.clientX, y: event.clientY };
    if (doubleTap) { options.interact(); return; }
    // Tap-to-use: if an interactable is close to the tapped ground point, use it.
    const state = options.getState();
    const target = nearestInteractable(state, 6);
    if (target && Math.hypot(target.x - point.x, target.z - point.z) < 5) options.interact();
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
    keys = keysFor(event.code, true, keys);
    if (event.code === 'KeyE' || event.code === 'Space') { event.preventDefault(); interactAt = performance.now(); options.interact(); }
  }
  function onKeyUp(event: KeyboardEvent): void {
    const before = keys;
    keys = keysFor(event.code, false, keys);
    if (before !== keys && keyboardVector(keys).magnitude === 0) options.rerender();
  }

  joystick?.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerUp);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  document.addEventListener('visibilitychange', () => { lastFrameTime = 0; });
  refreshHudLabel();
  frame = requestAnimationFrame(tick);

  return () => {
    running = false;
    cancelAnimationFrame(frame);
    joystick?.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointerdown', onPointerDown);
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerUp);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    void interactAt;
  };
}
