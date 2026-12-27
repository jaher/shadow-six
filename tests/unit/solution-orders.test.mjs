/** The scheduled replay may skip planning work, never simulation ticks or player controls. */
import { readFileSync, readdirSync } from 'node:fs';
import { test, assert } from './lib.mjs';
import { virtualClock } from './virtual-clock.mjs';
import { makeSim, guard } from './abilsim.mjs';
import { makeDriver, PLAN_SLICE_MS, SolutionAborted } from '../../tools/solutions/driver.mjs';
import { orderSource } from '../../tools/solutions/record-orders.mjs';
import { SolutionReplay } from '../../src/debug/solution-replay.js';
import { catalogFromFiles } from '../../src/debug/solutions.js';
import { Walkthrough } from '../../src/debug/walkthrough.js';
import { gameplayFingerprint } from '../../src/debug/gameplay-fingerprint.js';
import { matchesOrders, playOrders, startKey } from '../../src/debug/solution-orders.js';

const sim = () => makeSim({
  id: 'm00', size: [16, 16], commandos: [{ role: 'sniper', x: 8, z: 5 }], enemies: [guard('post', 5, 5, 0)],
}, { brains: false });

function setup(s, opts = {}) {
  return makeDriver(s.world, { quiet: true, log() {}, step: () => s.step(), ...opts });
}

test('a chapter caption stays readable while every tick advances, intro and manual pauses still freeze', () => {
  const clock = virtualClock();
  try {
    const { world } = sim(), game = { world, state: 'playing' };
    const sol = { id: 'm00', stages: [{ id: 'A', title: 'Opening' }] };
    let menu = false;
    const r = new Walkthrough(game, sol, null, { intro: false, speed: 1, isFrozen: () => menu });
    r.chapterId = 'A';
    r.wt.chapters[0].say = 'A long chapter caption. '.repeat(8);
    r._chapterCard();
    assert.equal(r._held(), true);
    assert.equal(r._stillScreen(), false);
    assert.equal(r._animScale(), 1);
    let ticks = 0;
    const frame = () => {
      if (game.state === 'playing' && !r.isFrozen()) r.pacer.frame(1 / 30, clock.now());
      while (r._ready()) { r.pacer.take(); ticks++; }
      clock.spin(1000 / 30);
    };
    for (let i = 1; i <= 120; i++) { frame(); assert.equal(ticks, 2 * i); }
    assert.equal(r._held(), true, 'four seconds into a 5.2 s caption');
    menu = true; frame(); menu = false;
    r._introOn = true; frame(); assert.equal(r._animScale(), 0); r._introOn = false;
    r.pacer.paused = true; frame(); r.pacer.paused = false;
    game.state = 'paused'; frame(); game.state = 'playing';
    assert.equal(ticks, 240);
    frame(); assert.equal(ticks, 242);
  } finally { clock.restore(); }
});

test('the input schedule is only eligible at its exact fresh start, across art presets', () => {
  const { world: w } = sim();
  const dt = 1 / 60, record = { id: 'm00', dt, key: startKey(w) };
  assert.equal(matchesOrders(w, dt, record), false, 'a meshless simulation must plan for its own geometry');
  w.game = { mapHandle: {} };
  assert.equal(matchesOrders(w, dt, record), true);
  w.house.physicsTier = 'low';
  assert.equal(matchesOrders(w, dt, record), true);
  assert.equal(matchesOrders(w, dt, null), false);
  assert.equal(matchesOrders(w, 1 / 30, record), false);
  assert.equal(matchesOrders(w, dt, { ...record, id: 'e08' }), false);
  w.tick = 10; assert.equal(matchesOrders(w, dt, record), false); w.tick = 0;
  w.grid.block[4] ^= 1; assert.equal(matchesOrders(w, dt, record), false); w.grid.block[4] ^= 1;
  w.house.runningNoise = !w.house.runningNoise;
  assert.equal(matchesOrders(w, dt, record), false);
  w.house.runningNoise = !w.house.runningNoise;
  w.bodySolids = { list: [{ owner: 'gate', R: { x: 5, z: 8, r: 2 }, gone: false }] };
  assert.equal(matchesOrders(w, dt, record), false);
  w.bodySolids = null;
  w.enemies[0].x++;
  assert.equal(matchesOrders(w, dt, record), false);
});

test('M03 browser roundoff may share orders but moving a hull or a spawn invalidates them', () => {
  const { world: w } = sim();
  const R = { x: 9, z: 97.57208502292636, h: 0.5, hl: 1.5, hw: 0.7, top: 1.3, y0: 0 };
  w.bodySolids = { list: [{ owner: 100036, R, gone: false }] };
  const key = startKey(w), exact = gameplayFingerprint(w).fields.bodySolids;
  R.z = 97.57208502292633;
  assert.equal(startKey(w), key);
  assert.equal(R.z, 97.57208502292633);
  assert.notEqual(gameplayFingerprint(w).fields.bodySolids, exact, 'the diagnostic print remains exact');
  R.top += 0.00001;
  assert.notEqual(startKey(w), key);
  R.top = 1.3;
  w.commandos[0].x += 0.001;
  assert.notEqual(startKey(w), key);
});

test('recorded inputs use the live target and preserve command order, clock and wait cues', async () => {
  const s = sim(), w = s.world, u = s.cmd('sniper'), cues = [], calls = [];
  const D = setup(s, {
    onWait: (label) => cues.push([w.tick, label]),
    onOrder: (_, unit, o, m) => cues.push([w.tick, unit.role, o.type, !!m?.quiet]),
    onCheckpoint: (cp) => cues.push([w.tick, cp.name]),
  });
  const live = s.get('post');
  const data = { ticks: 148, rows: [
    [0, 'stage', 'A', 'Lookout'], [0, 'wait', 'patrol'], [123, 'wait', null],
    [123, 'order', 'sniper', { type: 'ability', id: 'sniper', target: 'post' }],
    [123, 'order', 'sniper', { type: 'stop' }, 1], [124, 'checkpoint', 'A1 done'],
    [126, 'issued', 'sniper', { type: 'stance', stance: 'stand' }],
    [139, 'refused', 'sniper', { type: 'ability', id: 'knife', target: { x: 2, z: 1 } }],
  ] };
  u.issue = (o) => { calls.push([w.tick, o]); return o.id !== 'knife'; };
  await playOrders(D, data, (id) => cues.push([w.tick, id]));
  assert.equal(calls[0][1].target, live);
  assert.deepEqual(calls.map(([n]) => n), [123, 123, 126, 139]);
  assert.deepEqual(cues, [[0, 'A'], [0, 'patrol'], [123, null], [123, 'sniper', 'ability', false],
    [123, 'sniper', 'stop', true], [124, 'A1 done']]);
  assert.equal(w.tick, 148);
  assert.equal(D.exposures()[0].ticks, 148, 'the deliberately visible man is counted on every live tick');
  assert.equal(data.rows[3][3].target, 'post', 'the following run will resolve its own enemy');
  D.dispose();
});

test('stopping during a recorded wait cannot send the next order or its cues', async () => {
  const s = sim(), w = s.world;
  const D = setup(s, { aborted: () => w.tick >= 7 });
  const data = { ticks: 73, rows: [[13, 'checkpoint', 'A1'], [13, 'order', 'sniper', { type: 'stop' }]] };
  await assert.rejects(playOrders(D, data), SolutionAborted);
  assert.equal(w.tick, 7);
  assert.equal(D.checkpoints.length, 0);
  D.dispose();
});

test('a remaining plan resumed within the same frame gets its full new slice', async () => {
  const clock = virtualClock();
  try {
    const s = sim();
    let grants = 0;
    const D = setup(s, { frame: () => 1, pause: async () => { grants++; } });
    function* work() {
      for (let i = 0; i < 1000; i++) { clock.spin(PLAN_SLICE_MS / 200); yield; }
      return 'ready';
    }
    assert.equal(await D.runSliced(work()), 'ready');
    assert.equal(grants, 4);
    assert.equal(s.world.tick, 0, 'the search sees a single instant');
    D.dispose();
  } finally { clock.restore(); }
});

test('every supplied solution schedule is fresh, chronological and complete', async () => {
  const dir = new URL('../../tools/solutions/orders/', import.meta.url);
  const known = new Set(['stage', 'order', 'wait', 'checkpoint', 'watchIdleRafts', 'watchCrewedRafts', 'skip', 'stop', 'issued', 'refused']);
  const files = readdirSync(dir).filter((f) => f.endsWith('.mjs')).sort();
  const routes = catalogFromFiles(readdirSync(new URL('../', dir)));
  assert.deepEqual(files, routes.map(({ id }) => id + '.mjs'), 'each supplied solution must have exactly one schedule');
  for (const f of files) {
    const url = new URL(f, dir);
    const { default: data } = await import(url.href);
    const { id, dt, key, ticks, rows } = data;
    assert.equal(f, id + '.mjs');
    assert.equal(dt, 1 / 60, id);
    assert.match(key, /^[0-9a-f]{16}$/);
    assert.ok(Number.isSafeInteger(ticks) && ticks > 0, id);
    let t = 0;
    const types = new Set();
    for (const [at, kind] of rows) {
      assert.ok(Number.isSafeInteger(at) && t <= at && at <= ticks, id);
      assert.ok(known.has(kind), id + ' unknown ' + kind);
      types.add(kind);
      t = at;
    }
    for (const k of ['stage', 'order', 'checkpoint']) assert.ok(types.has(k), id + ' missing ' + k);
    assert.ok(readFileSync(url, 'utf8') === orderSource(data),
      id + ' route changed. Verify and regenerate with node tools/solutions/record-orders.mjs ' + id);
  }
});

test('a real patrol wait counts down in mission time without skipping ticks or changing speed', () => {
  const { world } = sim(), game = { world, state: 'playing' };
  const sol = { orders: { rows: [
    [0, 'order'], [51, 'wait'], [24000, 'checkpoint'], [61200, 'order'], [61300, 'order'],
  ] } };
  const r = new SolutionReplay(game, sol, { speed: 2 });
  r._onWait('patrol gap');
  assert.equal(r._waitClock(), '', 'no forecast without matching inputs');
  r.usingOrders = true;
  assert.equal(r._waitClock(), '17:00');
  r.ticks = 60900;
  assert.equal(r._waitClock(), '0:05');
  game.state = 'paused';
  assert.equal(r._waitClock(), '');
  game.state = 'playing';
  world.commandos[0]._moving = true;
  assert.equal(r._waitClock(), '');
  world.commandos[0]._moving = false;
  r.ticks = 61199;
  assert.equal(r._waitClock(), '0:01');
  r.ticks = 61200;
  assert.equal(r._waitClock(), '', 'no flicker for the next short wait');
  assert.equal(world.tick, 0);
  assert.equal(r.pacer.speed, 2);
});

test('a missing target, changed refusal or unavailable escape cannot fabricate success', async () => {
  const s = sim(), D = setup(s);
  const play = (...event) => playOrders(D, { ticks: 60, rows: [[0, ...event]] });
  await assert.rejects(play('order', 'sniper', { type: 'ability', id: 'sniper', target: 'absent' }), /missing solution target/);
  await assert.rejects(play('refused', 'sniper', { type: 'stop' }), /solution order changed/);
  await assert.rejects(play('skip'), /escape not available/);
  assert.equal(s.world.tick, 0);
  D.dispose();
});
