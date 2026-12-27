/** AUTO's longer time-lapse still sees each order and every live event. */
import { test, assert } from './lib.mjs';
import { Walkthrough } from '../../src/debug/walkthrough.js';
import { paceTarget, AUTO_PACE } from '../../src/debug/auto-pace.js';

function makeWalk() {
  const world = { time: 0, tick: 0, commandos: [], enemies: [], objectives: [] };
  const game = { world, state: 'playing' };
  const sol = { id: 'm21', stages: [], orders: { rows: [
    [0, 'wait', 'patrol'], [40, 'wait', null], [40, 'wait', 'patrol'],
    [5600, 'checkpoint', 'Q1'], [5700, 'order', 'spy', { type: 'stop' }],
  ] } };
  const r = new Walkthrough(game, sol, null, { intro: false, speed: 'auto' });
  r.usingOrders = true;
  r._onWait('patrol');
  r._syncBar = r._skipTag = () => {};
  return r;
}

test('a known long gap can use spare ticks while the frame, a fuse, trap or action still caps the rate', () => {
  const limits = { skip: 100, clearFor: 240 };
  assert.equal(paceTarget({}, limits).rate, AUTO_PACE.scheduledMax);
  assert.equal(paceTarget({}, { ...limits, skip: 12 }).rate, 12);
  assert.equal(paceTarget({}, { ...limits, clearFor: 25 }).rate, AUTO_PACE.skipMax);
  assert.equal(paceTarget({}, { skip: 100 }).rate, AUTO_PACE.skipMax);
  assert.equal(paceTarget({ fuse: 0.1 }, limits).rate, AUTO_PACE.blast);
  assert.equal(paceTarget({ trapEta: 0 }, limits).rate, 1);
  assert.equal(paceTarget({ action: { id: 'knife', eta: 0, rate: 1 } }, limits).rate, 1);
});

test('the predicted interval stops at a checkpoint and only applies in scheduled AUTO', () => {
  const r = makeWalk();
  assert.equal(r._scheduledLead(), 5600 / 60);
  r.ticks = 5600;
  assert.equal(r._scheduledLead(), 100 / 60);
  r.auto = false; assert.equal(r._scheduledLead(), 0);
  r.auto = true; r.usingOrders = false; assert.equal(r._scheduledLead(), 0);
});

test('a patrol recheck in the same tick preserves AUTO, a real end stops it before the next tick', () => {
  const r = makeWalk();
  r._startSkip();
  let stops = 0;
  r._endSkip = () => { r._skip = null; stops++; };
  r._ready = () => true;
  r._tick = () => { r.ticks++; };
  r._onWait(null);
  r._onWait('patrol');
  r._step();
  assert.equal(stops, 0);
  assert.equal(r._skip.label, 'patrol');
  r._onWait(null);
  r._tick = () => assert.equal(stops, 1);
  r._step();
  assert.equal(r._skip, null);
});
