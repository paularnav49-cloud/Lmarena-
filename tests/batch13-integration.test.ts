import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { defaultState } from '../src/data/state';
import { placeFromInventory, liftPlacement } from '../src/data/inventory';
import { PLAYER_RADIUS } from '../src/features/controls';
import { PLAYER_SPEC } from '../src/features/player';

const source = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const files = readdirSync(new URL('../src/features', import.meta.url)) as string[];

/* ------------------------------------ section 1 and 12: the upgrade lives in the existing viewer */

test('View Island still opens the one landscape viewer and no new tab appeared', () => {
  const island = source('src/features/island.ts');
  const main = source('src/main.ts');
  assert.match(island, /data-action="view-island"/, 'the original button is intact');
  const viewCase = main.split('\n').find(line => line.includes("case 'view-island'")) ?? '';
  assert.match(viewCase, /navigate\('island-viewer'\)/, 'it still routes to the same viewer');
  const router = source('src/app/router.ts');
  assert.match(router, /routes: Route\[\] = \['home', 'island', 'habits', 'shop', 'progress', 'settings'\]/);
  const routeList = router.slice(router.indexOf('routes: Route[] = ['), router.indexOf(']', router.indexOf('routes: Route[] = [')));
  for (const banned of ['world', 'explore', 'game', 'open-world', 'island-viewer']) {
    assert.equal(routeList.includes(`'${banned}'`), false, `no ${banned} tab was added`);
  }
  // Only one 3D viewer entry point exists in the whole app.
  for (const file of files) {
    const text = source(`src/features/${file}`);
    const starts = (text.match(/startGame3d\(/g) ?? []).length;
    if (file === 'game3d.ts') assert.equal(starts, 1, 'startGame3d is declared once');
    else assert.ok(starts <= 1, `${file} does not start a second viewer`);
  }
  const game = source('src/features/game3d.ts');
  assert.equal((game.match(/new THREE\.WebGLRenderer\(/g) ?? []).length, 1, 'one renderer, one canvas');
});

test('the landscape HUD keeps every existing control and gains the quality button', () => {
  const island = source('src/features/island.ts');
  for (const action of ['exit', 'help', 'inventory-toggle', 'camera-reset', 'work-toggle', 'quality']) {
    assert.match(island, new RegExp(`data-game-action="${action}"`), `HUD keeps ${action}`);
  }
  assert.match(island, /profileFor\(loadQuality\(\)\)\.label/, 'the quality button shows the active tier');
  const game = source('src/features/game3d.ts');
  assert.match(game, /a==='quality'/, 'the button is wired');
  assert.match(game, /restart\(\)/, 'changing quality rebuilds the same viewer, not a new screen');
});

test('graphics quality is selectable in Settings without any weather controls', () => {
  const settings = source('src/features/settings.ts');
  assert.match(settings, /data-setting="graphics"/);
  assert.match(settings, /3D graphics quality/);
  assert.doesNotMatch(settings, /data-setting="weather"|data-setting="dayNightAuto"|data-setting="phase"/);
  const main = source('src/main.ts');
  assert.match(main, /dataset\.setting === 'graphics'/);
  assert.match(main, /saveQuality\(/);
});

test('placing, removing and relocating objects still work with the new player size', () => {
  const game = source('src/features/game3d.ts');
  assert.match(game, /placeFromInventory\(s,entry\.id/, 'placement still goes through the shared inventory');
  assert.match(game, /liftPlacement\(s,p\.id\)/, 'removal and relocation still return the object');
  assert.match(game, /PLAYER_RADIUS/, 'collision uses the new shoulder-derived radius');
  assert.match(game, /previewTile/, 'the placement preview is kept');
  assert.ok(PLAYER_RADIUS >= PLAYER_SPEC.shoulderWidth / 2 - 1e-9, 'collision radius matches the shoulders');
  assert.ok(PLAYER_RADIUS < 0.5, 'the player still fits through the island');

  // The world work actions and their reach were not changed by the model swap.
  assert.match(game, /workApiRef\.interact\(key\)/);
  for (const action of ['work-plant', 'work-water', 'work-harvest', 'work-collect', 'work-travel']) {
    assert.match(source('src/features/work.ts'), new RegExp(action), `work action ${action} remains`);
  }
});

test('inventory ownership survives placement with the redesigned character in play', () => {
  const base = defaultState();
  const owned = {
    ...base,
    inventory: [{ id: 'owned:1', itemId: 'pine', purchasedAt: '2026-12-30T09:00:00Z', source: 'shop' as const }]
  };
  const placed = placeFromInventory(owned, 'owned:1', 0, 0);
  assert.equal(placed.inventory.length, 1, 'ownership is never consumed');
  assert.equal(placed.islands.layouts.starter.length, 1);
  const lifted = liftPlacement(placed, placed.islands.layouts.starter[0].id);
  assert.equal(lifted.islands.layouts.starter.length, 0);
  assert.equal(lifted.inventory.length, 1, 'the object returns to the satchel');
});

test('the character is rendered by the same three.js scene as the island, not an overlay', () => {
  const game = source('src/features/game3d.ts');
  assert.match(game, /const rig=buildPlayer\(quality\);const player=rig\.root;scene\.add\(player\)/);
  assert.doesNotMatch(game, /game-character-overlay|<img[^>]*player/i, 'no sprite or image is used for the player');
  assert.match(game, /alignToGround\(rig,playerY/, 'the character is snapped to the terrain every frame');
  assert.match(game, /player\.rotation\.y=yaw/, 'facing follows the camera-relative movement direction');
  assert.match(game, /posePlayer\(rig,motionState,dt\)/, 'the animation rig is posed each frame');
});
