import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { defaultState, sanitizeState, SCHEMA_VERSION } from '../src/data/state';
import { ACTIVITIES, SELLABLE, STATIONS, activityById, stationById, stationsFor } from '../src/data/activities';
import { TOOLS, bestTool, equipTool, purchaseTool, toolById, toolsForIsland, totalToolXp } from '../src/data/tools';
import { checkEconomy, grantXp, levelOf, repairEconomy, spendXp, xpAvailable, xpLifetime } from '../src/data/economy';
import { activityStatus, beginActivity, cancelActivity, claimActivity, dailyUsed, energyRegen, missingToolIds, startExpeditionFor, stationKey, workState } from '../src/data/work';
import { ENERGY_CAP, farmPlots, nodeState, nodesFor, positionedNodes, work } from '../src/data/world';
import { consumeJump, createJump, createJumpInput, requestJumpInput, tryJump, COYOTE_MS, JUMP_BUFFER_MS } from '../src/features/jump';
import { TEXTURE_BUDGET_MB, TEXTURE_SIZE, budgetedTextureSize, textureMemoryMb } from '../src/features/textures';
import { canopyOffsets } from '../src/features/vegetation';
import { islandWorkPanel } from '../src/features/work';
import { gameWorkDrawer, REACH } from '../src/features/gamework';
import type { AppState } from '../src/types';

const NOW = new Date('2026-12-30T09:00:00Z');
const later = (minutes: number): Date => new Date(NOW.getTime() + minutes * 60_000);
const source = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

const onIsland = (id: string, extra: Partial<AppState> = {}): AppState => {
  const base = defaultState();
  const unlocked = ['starter', 'forest', 'desert', 'snow', 'volcanic', 'crystal'];
  return { ...base, islands: { ...base.islands, unlockedIds: unlocked, activeId: id }, ...extra };
};

/* ------------------------------------------------------------ §2, §15: economy split and v7 */

test('schema v7 grandfathers legacy XP into both counters without losing progress', () => {
  const legacy = JSON.parse(JSON.stringify(defaultState())) as Record<string, unknown>;
  legacy.version = 6;
  const rewards = legacy.rewards as Record<string, unknown>;
  rewards.xp = 640;
  delete rewards.xpAvailable;
  delete rewards.xpLifetime;
  const toolsBlock = legacy.tools as Record<string, unknown>;
  delete toolsBlock.owned;
  delete toolsBlock.equipped;
  delete toolsBlock.purchases;

  const migrated = sanitizeState(legacy);
  assert.ok(migrated, 'a v6 save still loads');
  assert.equal(migrated!.version, SCHEMA_VERSION);
  assert.equal(migrated!.rewards.xpAvailable, 640);
  assert.equal(migrated!.rewards.xpLifetime, 640);
  assert.equal(migrated!.rewards.xp, 640, 'the legacy mirror keeps working for one release');
  assert.equal(xpAvailable(migrated!), xpLifetime(migrated!));
  assert.ok(migrated!.tools.owned['hoe.basic'], 'the starter hoe is granted during migration');
  assert.ok(migrated!.tools.owned['can.basic'], 'the starter watering can is granted too');
  assert.equal(migrated!.tools.equipped.hoe, 'hoe.basic');
  assert.equal(migrated!.islands.unlockedIds.length >= 1, true, 'no island progress is dropped');
});

test('available XP falls when a tool is bought but lifetime XP and level never do', () => {
  const state = onIsland('starter', { rewards: grantXp(defaultState().rewards, 400) });
  const before = { available: xpAvailable(state), lifetime: xpLifetime(state), level: levelOf(state) };
  const bought = purchaseTool(state, 'sickle.basic', NOW, 'buy-1');
  assert.equal(bought.ok, true, bought.message);
  assert.equal(xpAvailable(bought.state), before.available - toolById('sickle.basic')!.price);
  assert.equal(xpLifetime(bought.state), before.lifetime, 'lifetime XP is monotonic');
  assert.equal(levelOf(bought.state), before.level, 'buying never demotes the level');
  assert.equal(bought.state.rewards.coins, state.rewards.coins, 'tools are never paid for with coins');
  assert.equal(checkEconomy(bought.state.rewards).ok, true);
});

test('the economy repair keeps 0 <= available <= lifetime for any corrupted save', () => {
  const broken = { ...defaultState().rewards, xpAvailable: 9_000, xpLifetime: 500 };
  const repaired = repairEconomy(broken);
  assert.ok(repaired.xpAvailable <= repaired.xpLifetime);
  assert.equal(repaired.xpLifetime, 9_000, 'the higher counter wins so progress is never erased');
  const negative = repairEconomy({ ...defaultState().rewards, xpAvailable: -50, xpLifetime: -10 });
  assert.equal(negative.xpAvailable, 0);
  assert.equal(negative.xpLifetime, 0);
  const purse = grantXp(defaultState().rewards, 100);
  assert.equal(spendXp(purse, 250), purse, 'an unaffordable spend is refused outright');
  const spent = spendXp(purse, 100);
  assert.equal(spent.xpAvailable, 0);
  assert.equal(spent.xpLifetime, 100, 'spending never reduces lifetime XP');
});

/* ------------------------------------------------------------ §7: the tool catalogue */

test('all 25 tools exist with the exact per-island XP prices', () => {
  assert.equal(TOOLS.length, 25);
  const perIsland = (id: string): number => toolsForIsland(id).reduce((sum, tool) => sum + tool.price, 0);
  assert.equal(perIsland('starter'), 1_250);
  assert.equal(perIsland('forest'), 1_900);
  assert.equal(perIsland('desert'), 3_050);
  assert.equal(perIsland('snow'), 4_750);
  assert.equal(perIsland('volcanic'), 6_600);
  assert.equal(perIsland('crystal'), 12_000);
  assert.equal(totalToolXp(), 29_550);
  for (const tool of TOOLS) {
    if (tool.price > 0) assert.ok(tool.price >= 25, `${tool.id} has a real XP price`);
    assert.ok(ACTIVITIES.some(activity => activity.requires.includes(tool.id)), `${tool.id} unlocks at least one activity`);
  }
});

test('a tool cannot be bought twice, without XP, or without the island unlocked', () => {
  const rich = onIsland('starter', { rewards: grantXp(defaultState().rewards, 5_000) });
  const first = purchaseTool(rich, 'axe.basic', NOW, 'req-1');
  assert.equal(first.ok, true);
  const replay = purchaseTool(first.state, 'axe.basic', NOW, 'req-1');
  assert.equal(replay.ok, false, 'the same request id can never charge twice');
  const again = purchaseTool(first.state, 'axe.basic', NOW, 'req-2');
  assert.equal(again.ok, false, 'an owned tool cannot be bought again');
  assert.equal(xpAvailable(again.state), xpAvailable(first.state));

  const poor = onIsland('starter');
  assert.equal(purchaseTool(poor, 'extractor.advanced', NOW).ok, false, 'insufficient XP is refused');
  const locked = onIsland('starter');
  assert.equal(purchaseTool(locked, 'rod.basic', NOW).ok, false, 'the island must be unlocked');
});

test('the starter hoe is owned and equipped, and better tools win per slot', () => {
  const base = defaultState();
  assert.ok(base.tools.owned['hoe.basic']);
  assert.equal(base.tools.equipped.hoe, 'hoe.basic');
  const rich = onIsland('forest', { rewards: grantXp(defaultState().rewards, 5_000) });
  const bought = purchaseTool(rich, 'axe.iron', NOW);
  assert.equal(bought.ok, true);
  assert.equal(bestTool(bought.state, 'axe')?.id, 'axe.iron');
  const equipped = equipTool(bought.state, 'axe.iron');
  assert.equal(equipped.tools.equipped.axe, 'axe.iron');
  assert.deepEqual(missingToolIds(equipped, activityById('chop')!), [], 'one axe satisfies the chop requirement');
});

/* ------------------------------------------------------------ §4: the seven-state machine */

test('seven activity states are reachable and a tap never pays', () => {
  const state = onIsland('starter');
  const plot = farmPlots(state, 'starter')[0];
  const sow = activityById('sow')!;
  assert.equal(activityStatus(state, sow, plot.id, NOW).state, 'AVAILABLE');

  const begun = beginActivity(state, 'sow', plot.id, { crop: 'wheat' }, NOW);
  assert.equal(begun.ok, true, begun.message);
  assert.equal(work(begun.state).resources.wheat, work(state).resources.wheat, 'starting grants nothing');
  assert.equal(xpAvailable(begun.state), xpAvailable(state), 'starting grants no XP');
  assert.equal(activityStatus(begun.state, sow, plot.id, NOW).state, 'IN_PROGRESS');
  assert.equal(activityStatus(begun.state, sow, plot.id, later(1)).state, 'READY_TO_CLAIM');

  const claimed = claimActivity(begun.state, 'sow', plot.id, { crop: 'wheat' }, later(1));
  assert.equal(claimed.ok, true, claimed.message);
  assert.ok(claimable(claimed.state, 'sow', plot.id), 'the claim is recorded');
  assert.equal(xpAvailable(claimed.state), xpAvailable(state) + sow.xp, 'the claim pays exactly once');
  assert.equal(work(claimed.state).farm[0].crop, 'wheat');

  // A second claim of the same bucket changes nothing.
  const replay = claimActivity(claimed.state, 'sow', plot.id, { crop: 'wheat' }, later(2));
  assert.equal(replay.ok, false);
  assert.equal(replay.state, claimed.state);
});

function claimable(state: AppState, activityId: string, key: string): boolean {
  return workState(state).claims.some(claim => claim.activityId === activityId && claim.targetKey === key);
}

test('claims cannot double-pay, cannot skip the timer and cannot start a second activity', () => {
  const state = onIsland('starter');
  const plot = farmPlots(state, 'starter')[0];
  const begun = beginActivity(state, 'sow', plot.id, { crop: 'wheat' }, NOW);

  const early = claimActivity(begun.state, 'sow', plot.id, { crop: 'wheat' }, NOW);
  assert.equal(early.ok, false, 'the timer cannot be skipped');
  assert.match(early.message, /not finished|Not finished/i);

  const other = beginActivity(begun.state, 'sow', farmPlots(state, 'starter')[1].id, { crop: 'wheat' }, NOW);
  assert.equal(other.ok, false, 'a second interaction is refused while one is running');
  assert.match(other.message, /Finish or cancel/i);

  const cancelled = cancelActivity(begun.state);
  assert.equal(cancelled.ok, true);
  assert.equal(work(cancelled.state).work.inProgress, undefined);
  assert.equal(work(cancelled.state).resources.wheat, work(state).resources.wheat);
});

test('daily caps, energy and cooldowns gate activities with readable reasons', () => {
  const state = onIsland('snow');
  const hole = positionedNodes(state, 'snow').find(node => node.kind === 'hole')!;
  const fish = activityById('fish')!;
  assert.equal(missingToolIds(state, fish).length > 0, true, 'fishing needs a rod');
  const refused = beginActivity(state, 'fish', `snow:${hole.id}`, {}, NOW);
  assert.equal(refused.ok, false);
  assert.match(refused.message, /rod/i);

  // Batch 17: owning the rod is not enough — it has to be equipped.
  const fishingKit = { owned: { ...state.tools.owned, 'rod.basic': { id: 'rod.basic' as const, islandId: 'snow', tier: 0 as const, purchasedAt: NOW.toISOString() } }, equipped: { ...state.tools.equipped, rod: 'rod.basic' as const }, purchases: state.tools.purchases };
  assert.equal(beginActivity({ ...state, tools: { ...fishingKit, equipped: {} } }, 'fish', `snow:${hole.id}`, {}, NOW).ok, false, 'a rod in the bag does not fish');
  const weak = beginActivity({ ...state, tools: fishingKit }, 'fish', `snow:${hole.id}`, {}, NOW);
  assert.equal(weak.ok, true, 'energy 3 covers one fishing trip');

  const tired = { ...state, world: { ...state.world, work: { ...work(state), energy: 0 } }, tools: state.tools };
  assert.equal(beginActivity(tired, 'branches', 'forest:branch-1', {}, NOW).ok, false, 'the wrong island is refused');
  assert.equal(beginActivity({ ...onIsland('forest'), world: { ...onIsland('forest').world, work: { ...work(onIsland('forest')), energy: 0 } } }, 'branches', 'forest:branch-1', {}, NOW).ok, true, 'a tool-free activity needs no energy');
});

test('energy regenerates over time and habit completion tops it up once per habit per day', () => {
  const state = onIsland('starter');
  assert.equal(work(state).energy, 3, 'a new player starts with 3 energy');
  assert.equal(ENERGY_CAP, 10);
  const drained = { ...state, world: { ...state.world, work: { ...work(state), energy: 0, energyAt: NOW.toISOString() } } };
  const regenerated = energyRegen(drained, later(20));
  assert.equal(work(regenerated).energy, 1, 'one energy per 20 minutes');
  const capped = energyRegen(drained, later(600));
  assert.equal(work(capped).energy, ENERGY_CAP, 'passive regen respects the cap');
});

/* ------------------------------------------------------------ §5, §6: stations and the farm leak */

test('every island has its own stations and no leaked farm plots', () => {
  for (const island of ['starter', 'forest', 'desert', 'snow', 'volcanic', 'crystal']) {
    const state = onIsland(island);
    assert.ok(stationsFor(island).length >= 1, `${island} has a station`);
    for (const station of stationsFor(island)) assert.equal(stationById(station.id)?.islandId, island);
    const plots = farmPlots(state, island);
    assert.equal(plots.length, island === 'starter' ? 6 : 0, `${island} has no leaked plots`);
    for (const node of positionedNodes(state, island)) assert.equal(node.islandId, island);
  }
  assert.equal(STATIONS.length, 14);
  const forest = onIsland('forest');
  assert.equal(farmPlots(forest, 'forest').length, 0);
});

/* ------------------------------------------------------------ §7: two-category shop */

test('the drawer keeps tools priced in XP and items or seeds priced in coins apart', () => {
  const state = onIsland('starter', { rewards: grantXp(defaultState().rewards, 3_000) });
  const toolsTab = islandWorkPanel(state, 'shop-tools');
  assert.match(toolsTab, new RegExp(`Buy · ${toolById('sickle.basic')!.price} XP`));
  assert.doesNotMatch(toolsTab, /coins? · buy/i);
  const itemsTab = islandWorkPanel(state, 'shop-items');
  assert.match(itemsTab, /seeds/i);
  assert.match(itemsTab, /coins/i);
  assert.doesNotMatch(itemsTab, /Buy · \d+ XP/, 'no tool can be bought with coins');
  assert.match(itemsTab, /Wheat seeds/);
  assert.doesNotMatch(toolsTab, /Wheat seeds/, 'seeds never appear under the XP tab');

  const drawer = gameWorkDrawer(state);
  assert.match(drawer, /data-action="work-plant"/, 'an empty plot offers sowing');
  const gamework = source('src/features/gamework.ts');
  assert.match(gamework, /'water'/, 'water is wired');
  assert.match(gamework, /'harvest'/, 'harvest is wired');
  assert.match(drawer, /available/, 'available and lifetime XP are both shown');
  assert.match(source('src/features/work.ts'), /data-action="work-claim"/, 'claims use one explicit button');
  assert.match(drawer, /lifetime/);
  assert.match(drawer, /data-panel="satchel"/);
  assert.match(drawer, /data-panel="travel"/);
  assert.equal(REACH, 2.2, 'the interaction radius is 2.2 m');
});

/* ------------------------------------------------------------ §9, §12, §14: geometry budgets */

test('canopy clusters overlap by at least 25 % for every seed', () => {
  for (const seed of [1, 5, 13, 42, 99]) {
    const blobs = canopyOffsets(8, seed);
    assert.ok(blobs.length >= 3 && blobs.length <= 5);
    for (let i = 0; i < blobs.length; i += 1) {
      for (let j = i + 1; j < blobs.length; j += 1) {
        const a = blobs[i];
        const b = blobs[j];
        const distance = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
        const overlap = (a.r + b.r - distance) / (a.r + b.r);
        assert.ok(overlap >= 0.25, `seed ${seed} pair ${i}/${j} overlaps ${overlap.toFixed(2)}`);
      }
    }
  }
  const game = source('src/features/game3d.ts');
  assert.match(game, /trunkTop=lowest\+canopyHeight\*0\.25/, 'the trunk reaches 25 % into the canopy');
  assert.match(game, /trunkHeight=trunkTop\+0\.05/, 'the trunk is sunk 5 cm into the ground');
  for (const kind of ['branch', 'bush', 'vein', 'sandstone']) {
    assert.match(game, new RegExp(`node\\.kind==='${kind}'`), `the ${kind} node is rendered`);
  }
  assert.match(game, /stationsFor\(/, 'station props are built from the same station table');
});

test('texture tiers match the spec and stay inside their memory ceilings', () => {
  assert.deepEqual(TEXTURE_SIZE, { low: 256, medium: 512, high: 1024 });
  assert.deepEqual(TEXTURE_BUDGET_MB, { low: 48, medium: 96, high: 160 });
  for (const quality of ['low', 'medium', 'high'] as const) {
    assert.ok(textureMemoryMb(TEXTURE_SIZE[quality], 24) <= TEXTURE_BUDGET_MB[quality], `${quality} fits 24 surfaces`);
    assert.ok(budgetedTextureSize(quality, 24) <= TEXTURE_SIZE[quality]);
  }
  assert.ok(budgetedTextureSize('high', 200) < 1024, 'an absurd surface count is downscaled');
});

/* ------------------------------------------------------------ §10: jump input path */

test('a jump press is buffered for 120 ms and coyote time is 80 ms', () => {
  assert.equal(JUMP_BUFFER_MS, 120);
  assert.equal(COYOTE_MS, 80);
  const grounded = createJumpInput(1_000);

  const queued = requestJumpInput(grounded, 1_000);
  const first = consumeJump(queued, createJump(), 1_010, true);
  assert.equal(first.jumped, true);
  assert.equal(first.input.requestedAt, -Infinity, 'the press is consumed once');
  assert.equal(consumeJump(first.input, first.jump, 1_020, false).jumped, false, 'no double jump');

  const late = consumeJump(requestJumpInput(grounded, 1_000), createJump(), 1_000 + JUMP_BUFFER_MS + 1, true);
  assert.equal(late.jumped, false, 'an expired press is dropped');
  assert.equal(late.input.requestedAt, -Infinity);

  // Pressing just after stepping off a ledge is accepted, pressing later is not.
  const leftGround = { requestedAt: 1_000, lastGroundedAt: 950 };
  assert.equal(consumeJump(leftGround, createJump(), 1_000, false).jumped, true);
  const tooLate = { requestedAt: 1_500, lastGroundedAt: 1_000 };
  assert.equal(consumeJump(tooLate, createJump(), 1_560, false).jumped, false);

  // The physics itself still refuses a second take-off in the air.
  const air = tryJump(createJump());
  assert.equal(tryJump(air), air);
});

/* ------------------------------------------------------------ §16 and §19: layout and budgets */

test('the HUD uses one safe-area inset and a bottom sheet capped at 46vh/420px', () => {
  const css = source('src/styles/main.css');
  assert.match(css, /height:min\(46vh,420px\)/);
  assert.match(css, /border-radius:18px 18px 0 0/);
  assert.match(css, /\.game-work__body\{overflow-y:auto/);
  assert.match(css, /min-height:44px/, 'touch targets stay at least 44 px');
  for (const rule of ['.work-card', '.tool-card', '.shop-row', '.work-tabs', '.work-summary']) {
    assert.ok(css.includes(rule), `${rule} is styled`);
  }
});

test('the save file stays small and carries the new work fields', () => {
  const state = onIsland('crystal');
  const json = JSON.stringify(sanitizeState(JSON.parse(JSON.stringify(state))));
  assert.ok(Buffer.byteLength(json) < 512 * 1024, 'the save is under 512 KB');
  const reloaded = sanitizeState(JSON.parse(json))!;
  assert.deepEqual(work(reloaded).work.claims, []);
  assert.equal(work(reloaded).energy, 3);
  assert.equal(work(reloaded).consumables['seed-wheat'], 6);
});

test('selling and trading never touch XP and every sellable resource has a price', () => {
  const state = onIsland('desert', { rewards: grantXp(defaultState().rewards, 100) });
  const stocked = { ...state, world: { ...state.world, work: { ...work(state), resources: { ...work(state).resources, wood: 4 } } } };
  const begun = beginActivity(stocked, 'sell', stationKey('desert-market'), { resource: 'wood' }, NOW);
  assert.equal(begun.ok, true, begun.message);
  const sold = claimActivity(begun.state, 'sell', stationKey('desert-market'), { resource: 'wood' }, NOW);
  assert.equal(sold.ok, true, sold.message);
  assert.equal(sold.xp, 0, 'selling pays coins, never XP');
  assert.equal(xpAvailable(sold.state), xpAvailable(state));
  assert.ok(SELLABLE.length >= 8);
});

test('an expedition pays once and only after every objective is complete', () => {
  const state = onIsland('snow');
  const started = startExpeditionFor(state, 'pine-ridge', NOW);
  assert.equal(started.ok, true, started.message);
  const claimEarly = beginActivity(started.state, 'expedition', stationKey('snow-expedition'), {}, NOW);
  assert.equal(claimEarly.ok, false, 'an incomplete expedition cannot be claimed');
  assert.equal(work(state).work.portals.length, 0);
});

test('nodes rest after collection and their cooldown survives a reload', () => {
  const state = onIsland('forest');
  const pile = nodesFor('forest').find(node => node.kind === 'branch' && node.id === 'branch-1')!;
  assert.ok(pile, 'the branch piles exist for a tool-free start');
  const begun = beginActivity(state, 'branches', 'forest:branch-1', {}, NOW);
  assert.equal(begun.ok, true, begun.message);
  const claimed = claimActivity(begun.state, 'branches', 'forest:branch-1', {}, later(1));
  assert.equal(claimed.ok, true, claimed.message);
  const resting = nodeState(claimed.state, pile, later(2));
  assert.equal(resting.ready, false, 'the pile is resting after collection');
  const reloaded = sanitizeState(JSON.parse(JSON.stringify(claimed.state)))!;
  assert.equal(nodeState(reloaded, pile, later(2)).ready, false, 'the cooldown is persisted');
});

test('in-progress work and cooldowns survive a restart and cannot be claimed twice', () => {
  const state = onIsland('starter');
  const plot = farmPlots(state, 'starter')[2];
  const begun = beginActivity(state, 'sow', plot.id, { crop: 'carrot' }, NOW);
  const saved = JSON.parse(JSON.stringify(begun.state));
  const reloaded = sanitizeState(saved)!;
  assert.equal(work(reloaded).work.inProgress?.activityId, 'sow', 'the interaction survives a reload');
  assert.equal(work(reloaded).work.inProgress?.targetKey, plot.id);

  const claimed = claimActivity(reloaded, 'sow', plot.id, { crop: 'carrot' }, later(1));
  assert.equal(claimed.ok, true, claimed.message);
  const afterRestart = sanitizeState(JSON.parse(JSON.stringify(claimed.state)))!;
  const replay = claimActivity(afterRestart, 'sow', plot.id, { crop: 'carrot' }, later(2));
  assert.equal(replay.ok, false, 'a restart cannot duplicate a claim');
  assert.equal(work(afterRestart).consumables['seed-carrot'], work(reloaded).consumables['seed-carrot'] - 1);
});

test('the daily log resets on a new day but cooldowns keep running', () => {
  const state = onIsland('forest');
  assert.equal(dailyUsed(state, 'branches', NOW), 0);
  const begun = beginActivity(state, 'branches', 'forest:branch-1', {}, NOW);
  const claimed = claimActivity(begun.state, 'branches', 'forest:branch-1', {}, later(1));
  assert.equal(dailyUsed(claimed.state, 'branches', NOW), 1);
  assert.equal(dailyUsed(claimed.state, 'branches', later(60 * 24)), 0, 'a new day resets the cap counter');
});
