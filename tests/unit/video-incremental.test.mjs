/**
 * Debug Mode "Video" incremental playback (perf-great): reusing the loaded mission in place via
 * `Game.prototype.resetMissionInPlace` and `DebugMode.prototype._prepareForPlayback` instead of tearing down and
 * reloading the whole mission on every Video / Replay click.
 */
import { test, assert } from './lib.mjs';
import { Game } from '../../src/game.js';
import { DebugMode } from '../../src/debug/debug-mode.js';
import { World } from '../../src/world/world.js';
import { Entity } from '../../src/entities/entity.js';
import { Commando } from '../../src/entities/commando.js';
import { Enemy } from '../../src/entities/enemy.js';
import { snapshot } from '../../src/save.js';
import { installSetpieces } from '../../src/missions/setpieces.js';

function makeMinimalGame(missionId = 'm01') {
  Entity.nextId = 1;
  const def = {
    id: missionId,
    size: [40, 40],
    cameraStart: { x: 10, z: 10, zoom: 1.5 },
    objectives: [{ id: 'obj1', text: 'Test', done: false }],
    setpieces: [],
    triggers: [{ on: 'custom:ping', do: [] }],
  };
  const world = new World(def);
  const gb = new Commando({ role: 'greenberet', x: 8, z: 9, heading: 0.5 });
  const en = new Enemy({ soldierType: 'rifleman', x: 20, z: 22, heading: -1.0 });
  world.add(gb);
  world.add(en);
  installSetpieces(world, def, { meshes: false });

  let fxResets = 0, droppedLate = 0, camResets = 0, selected = null, emittedReset = 0;
  world.fx = { reset() { fxResets++; } };
  const events = {
    emit(name) { if (name === 'mission:reset') emittedReset++; },
    dropLate() { droppedLate++; },
  };
  const game = Object.create(Game.prototype);
  Object.assign(game, {
    world,
    missionDef: def,
    events,
    state: 'playing',
    difficulty: 'normal',
    _queue: [],
    accumulator: 0,
    pendingEnd: null,
    _endFlags: {},
    playerPaused: false,
    cameraRig: { active: { setZoom() {}, centerOn() {}, getState: () => null }, reset() { camResets++; }, setBounds() {}, setApron() {}, getState: () => null },
    input: { reset() {}, select(list) { selected = list; } },
    debug: { defOptionsSig: () => 'false|mission|mission' },
    _t0SubsLen: world._subs.length,
    _t0BelLen: world._belSubs.length,
    _t0Difficulty: 'normal',
    _t0DebugSig: 'false|mission|mission',
    _t0SnapJson: null,
  });
  world._irreversibleVisual = false;
  world._dirtyT0 = false;
  game._t0WorldKeys = new Set(Object.keys(world));
  game._t0SnapJson = JSON.stringify(snapshot(game));
  return { game, world, gb, en, counters: () => ({ fxResets, droppedLate, camResets, selected, emittedReset }) };
}

test('resetMissionInPlace: fast-path at tick 0 keeps world intact and resets view/selection; tick-0 orders force full restore', () => {
  const { game, world, gb, counters } = makeMinimalGame();
  const ok = game.resetMissionInPlace();
  assert.equal(ok, true);
  assert.equal(game.world, world);
  assert.equal(world.tick, 0);
  let c = counters();
  assert.equal(c.fxResets, 0, 'pristine tick-0 fast path skips full fx/world restore');
  assert.equal(c.droppedLate, 1);
  assert.equal(c.camResets, 1);
  assert.deepEqual(c.selected, [gb]);

  // A tick-0 stance/order mutation (e.g. aborted replay or paused order at tick 0) marks _dirtyT0 and restores cleanly
  gb.setStance('crawl');
  assert.equal(world._dirtyT0, true);
  assert.equal(gb.stance, 'crawl');
  assert.equal(game.resetMissionInPlace(), true);
  assert.equal(gb.stance, 'stand', 'tick-0 stance mutation reverted by full restore');
  assert.equal(world._dirtyT0, false);
  c = counters();
  assert.equal(c.fxResets, 1, 'dirty tick-0 ran full restore');
});

test('resetMissionInPlace: restores tick > 0 positions, listeners, setpieces, and RNG back to exact tick 0', () => {
  const { game, world, gb, en, counters } = makeMinimalGame();
  const rng0 = world.rng.snapshot;

  // Diverge simulation: tick forward, move units, prime setpieces (adds listeners), consume RNG
  world.tick += 2;
  world.time += 2 / 60;
  world.setpieces.prime();
  assert.equal(world.setpieces.started, true);
  assert.ok(world._subs.length > game._t0SubsLen, 'prime registered trigger listeners');
  gb.x = 25; gb.z = 30;
  en.alive = false;
  world.rng.next();
  world.scriptFail = 'TEST FAIL';
  world.sneakTurns = true;
  world._m19Car = { x: 1 };
  game.pendingEnd = { outcome: 'loss' };

  const ok = game.resetMissionInPlace();
  assert.equal(ok, true);
  assert.equal(world.tick, 0);
  assert.equal(world.time, 0);
  assert.equal(gb.x, 8);
  assert.equal(gb.z, 9);
  assert.equal(en.alive, true);
  assert.equal(world.rng.snapshot, rng0, 'RNG restored to tick 0');
  assert.equal(world.scriptFail, null);
  assert.equal('sneakTurns' in world, false, 'solution-stamped sneakTurns deleted on reset');
  assert.equal('_m19Car' in world, false, 'solution-stamped scratch props deleted on reset');
  assert.equal(game.pendingEnd, null);
  assert.equal(world._subs.length, game._t0SubsLen, 'post-tick-0 listeners unsubscribed');
  assert.equal(world._belSubs.length, game._t0BelLen, 'post-tick-0 belTick listeners trimmed');
  assert.equal(world.setpieces.started, false, 'setpieces ready to re-prime on tick 1');
  const c = counters();
  assert.equal(c.fxResets, 1);
  assert.equal(c.emittedReset, 1);

  // Repeat reset stays fast and deterministic
  world.tick += 1;
  world.time += 1 / 60;
  assert.equal(game.resetMissionInPlace(), true);
  assert.equal(world.tick, 0);
  assert.equal(world.rng.snapshot, rng0);
});

test('resetMissionInPlace: returns false when irreversible visual mutation, difficulty, or debug def-options changed', () => {
  const { game, world } = makeMinimalGame();

  world._irreversibleVisual = true;
  assert.equal(game.resetMissionInPlace(), false, 'destroyed building / cut wire forces warm reload');
  world._irreversibleVisual = false;
  assert.equal(game.resetMissionInPlace(), true);

  game.difficulty = 'hard';
  assert.equal(game.resetMissionInPlace(), false, 'difficulty mismatch forces reload');
  game.difficulty = 'normal';

  game.debug.defOptionsSig = () => 'true|mission|mission';
  assert.equal(game.resetMissionInPlace(), false, 'allCommandos/timeOfDay/weather change forces reload');
  game.debug.defOptionsSig = () => 'false|mission|mission';
  assert.equal(game.resetMissionInPlace(), true);
});

test('DebugMode._prepareForPlayback: reuses loaded mission in place when id matches, falls back to launch otherwise', async () => {
  const { game } = makeMinimalGame('m05');
  let launched = 0, closed = 0, liveApplied = 0, urlSet = 0;
  const dbg = Object.create(DebugMode.prototype);
  Object.assign(dbg, {
    game,
    close() { closed++; },
    _setUrl() { urlSet++; },
    _applyLive() { liveApplied++; },
    async launch() { launched++; return true; },
  });
  Object.defineProperty(dbg, 'currentId', { get: () => game.missionDef?.id || null });

  const okSame = await dbg._prepareForPlayback('m05', { instant: false });
  assert.equal(okSame, true);
  assert.equal(launched, 0, 'same loaded mission skips launch/reload');
  assert.equal(closed, 1);
  assert.equal(urlSet, 1);
  assert.equal(liveApplied, 1);

  const okOther = await dbg._prepareForPlayback('m06', { instant: false });
  assert.equal(okOther, true);
  assert.equal(launched, 1, 'different mission falls back to launch');

  game.world._irreversibleVisual = true;
  const okIrrev = await dbg._prepareForPlayback('m05', { instant: false });
  assert.equal(okIrrev, true);
  assert.equal(launched, 2, 'irreversible visual mutation falls back to launch');
});
