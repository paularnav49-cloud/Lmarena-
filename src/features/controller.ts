import { COYOTE_MS, JUMP_BUFFER_MS, consumeJump, createJump, createJumpInput, stepJump, worldHeight, type JumpInput, type JumpState } from './jump';

// Batch 16 section C: one controller that owns vertical motion. The DOM button, the keyboard and any
// future input all feed the same queue, and the render loop is the only writer of the height. This is
// what makes "the button exists but nothing jumps" impossible to reintroduce: the button cannot move
// the player directly, and the loop cannot ignore a press that is still inside the buffer window.

export interface Vertical {
  jump: JumpState;
  input: JumpInput;
  /** World height of the character's feet above the surface under it. */
  y: number;
  /** Surface height under the character, in world units. */
  groundY: number;
}

export function createVertical(now = 0, groundY = 0): Vertical {
  return { jump: createJump(), input: createJumpInput(now), y: worldHeight(createJump(), groundY), groundY };
}

/** Queue a press. Safe to call from pointerdown and click: the queue only remembers the last press. */
export function pressJump(vertical: Vertical, now: number): Vertical {
  return { ...vertical, input: { ...vertical.input, requestedAt: now } };
}

export interface VerticalStep {
  vertical: Vertical;
  tookOff: boolean;
  landed: boolean;
}

/**
 * Advance vertical motion for one frame and return the new world-space foot height. `grounded` is
 * derived from the physics state, never from the input, so a press can never create a mid-air jump.
 */
export function stepVertical(vertical: Vertical, now: number, dt: number, groundY: number, groundedOverride?: boolean): VerticalStep {
  const grounded = groundedOverride ?? !vertical.jump.airborne;
  const consumed = consumeJump(vertical.input, vertical.jump, now, grounded);
  const jump = stepJump(consumed.jump, dt);
  const landed = vertical.jump.airborne && !jump.airborne;
  return {
    vertical: {
      jump,
      input: consumed.input,
      groundY,
      y: worldHeight(jump, groundY)
    },
    tookOff: consumed.jumped,
    landed
  };
}

/** True while the character is off the ground, used by the animation and the HUD. */
export const isAirborne = (vertical: Vertical): boolean => vertical.jump.airborne;

export const jumpBudget = (): { bufferMs: number; coyoteMs: number } => ({ bufferMs: JUMP_BUFFER_MS, coyoteMs: COYOTE_MS });

/* ------------------------------------------------------------------ DOM wiring */

interface PressTarget {
  addEventListener(type: string, listener: (event: { preventDefault?: () => void }) => void): void;
  removeEventListener(type: string, listener: (event: { preventDefault?: () => void }) => void): void;
}

/**
 * Bind the on-screen Jump control. Both `pointerdown` and `click` are accepted because a device may
 * synthesise either first; two events inside the same tap are collapsed into one press.
 */
export function bindJumpButton(target: PressTarget, press: (now: number) => void, now: () => number = () => (typeof performance === 'undefined' ? Date.now() : performance.now())): () => void {
  let last = -Infinity;
  const handle = (event: { preventDefault?: () => void }): void => {
    event.preventDefault?.();
    const stamp = now();
    if (stamp - last < 90) return;
    last = stamp;
    press(stamp);
  };
  target.addEventListener('pointerdown', handle);
  target.addEventListener('click', handle);
  return () => {
    target.removeEventListener('pointerdown', handle);
    target.removeEventListener('click', handle);
  };
}
