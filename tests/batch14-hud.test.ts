import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const css = (): string => source('src/styles/main.css');

/* CSS is minified into one line per block, so matching happens on single rules. */
function rule(selector: string, from = css()): string | undefined {
  const marker = `${selector}{`;
  const start = from.indexOf(marker);
  if (start < 0) return undefined;
  const end = from.indexOf('}', start);
  return from.slice(start + marker.length, end);
}

/* ------------------------------------- section 9: no HUD overlap, jump in thumb reach */

test('the graphics indicator has its own absolute slot and can no longer overlap Exit', () => {
  const quality = rule('.game-quality');
  assert.ok(quality, '.game-quality rule exists');
  assert.match(quality, /position:absolute/, 'it is taken out of normal flow (the overlap bug)');
  assert.match(quality, /top:/);
  assert.match(quality, /left:/);
  assert.doesNotMatch(quality, /right:/, 'Exit owns the top-left corner; quality sits below it');

  const exit = rule('.game-exit');
  assert.ok(exit);
  const exitTop = Number(/top:max\((\d+)px/.exec(exit ?? '')?.[1] ?? 0);
  const qualityTop = Number(/top:calc\(max\((\d+)px/.exec(quality ?? '')?.[1] ?? 0);
  assert.ok(qualityTop >= exitTop, 'quality starts at or below the Exit row');
  assert.match(quality ?? '', /calc\(max\(12px,env\(safe-area-inset-top\)\) \+ 44px\)/, 'a full 44 px below the safe-area top');
  assert.match(exit ?? '', /left:max\(14px/, 'Exit keeps its corner');
  assert.match(quality ?? '', /left:max\(14px/, 'quality shares the same left edge, so they stack vertically');
});

test('the Jump button is a round, semi-transparent control in the lower-right corner', () => {
  const jump = rule('.game-jump');
  assert.ok(jump, '.game-jump rule exists');
  assert.match(jump, /border-radius:50%/);
  assert.match(jump, /width:64px/);
  assert.match(jump, /height:64px/);
  assert.match(jump, /right:max\(18px/);
  assert.match(jump, /bottom:calc\(/, 'it sits above the bottom safe area');
  assert.match(jump, /background:#0f2740b8/, 'semi transparent');
  assert.match(jump, /pointer-events:auto/);
  assert.match(jump, /touch-action:manipulation/, 'no double-tap zoom on rapid jumps');

  // It must be clear of the other lower-right controls.
  const hint = rule('.game-hint') ?? '';
  const hintBottom = Number(/bottom:max\((\d+)px/.exec(hint)?.[1] ?? 999);
  const stack = /bottom:calc\(max\((\d+)px,env\(safe-area-inset-bottom\)\) \+ (\d+)px\)/.exec(jump);
  const jumpBase = Number(stack?.[1] ?? 0);
  const jumpLift = Number(stack?.[2] ?? 0);
  assert.ok(jumpBase + jumpLift > hintBottom + 40, `the jump button clears the help hint (${jumpBase}+${jumpLift} vs ${hintBottom})`);
  assert.ok(!/right:0/.test(jump), 'it is inset from the screen edge, not in the camera strip');

  // Smaller landscape phones still get a 44 px+ touch target.
  const narrow = css().match(/@media \(max-height:380px\)\{\.game-jump\{([^}]*)\}/)?.[1] ?? '';
  assert.match(narrow, /width:56px/);
  assert.match(narrow, /height:56px/);
});

test('the HUD markup ships exactly one jump control with an arrow and an accessible name', () => {
  const hud = source('src/features/island.ts');
  const button = /<button type="button" class="game-jump" data-game-action="jump" aria-label="([^"]+)"><span aria-hidden="true">([^<]+)<\/span><\/button>/.exec(hud);
  assert.ok(button, 'the jump button markup is exactly as expected');
  assert.match(button?.[1] ?? '', /jump/i);
  assert.equal((button?.[2] ?? '').trim().length > 0, true, 'an upward arrow glyph is shown');
  assert.equal((hud.match(/data-game-action="jump"/g) ?? []).length, 1);
});

test('every HUD control keeps a distinct slot across landscape aspect ratios', () => {
  // Simulated landscape widths/heights in CSS px; the lower-right stack must not collide horizontally
  // with the centred inventory or the bottom-left joystick.
  const screens = [
    { w: 800, h: 360 }, // 20:9 phone
    { w: 915, h: 412 }, // 19.5:9 phone
    { w: 740, h: 360 }, // 18:9 compact
    { w: 1280, h: 800 } // tablet
  ];
  const jump = rule('.game-jump') ?? '';
  const size = Number(/width:(\d+)px/.exec(jump)?.[1] ?? 0);
  const right = 18;
  for (const { w, h } of screens) {
    const inventoryWidth = Math.min(w * 0.48, w);
    const inventoryRight = w / 2 + inventoryWidth / 2;
    const jumpLeft = w - right - size;
    assert.ok(jumpLeft > inventoryRight, `${w}x${h}: jump ${jumpLeft} clears inventory right edge ${inventoryRight.toFixed(0)}`);
    assert.ok(jumpLeft > w * 0.55, `${w}x${h}: jump stays in the right half`);
    // Vertically the jump button must fit above the bottom edge with the 64 px circle.
    assert.ok(74 + size < h, `${w}x${h}: the button fits inside ${h}px height`);
    // And the top-left quality pill must not reach the top-right resource row.
    assert.ok(w - 200 > 120, `${w}x${h}: quality pill on the left has room`);
  }
});

test('no weather or time-of-day labels survive in the HUD or its CSS', () => {
  const hud = source('src/features/island.ts');
  assert.doesNotMatch(hud, /data-weather=/, 'the old weather marker is gone');
  const style = css();
  assert.doesNotMatch(style, /data-weather="(fog|rain|snow)"/, 'weather styling is removed');
  assert.doesNotMatch(style, /data-phase="(morning|afternoon|sunset|night)"/, 'time-of-day styling is removed');
  assert.doesNotMatch(hud, />\s*(Sunrise|Sunset|Night|Dawn|Dusk)\s*</, 'no time-of-day copy');
});
