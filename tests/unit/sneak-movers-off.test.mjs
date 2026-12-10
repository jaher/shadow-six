/**
 * sneak.mjs withoutMovers / moversOff: the planners' look-ahead takes the vehicles that will not stay where they are
 * out of the line-of-sight layer while it looks, and leaves the world exactly as it found it — the dynamic layer as the
 * tick's start stamped it (not restamped where the vehicles have moved since), its signature and dirty flag, and the
 * fires untouched (World.refreshDynamicOccluders also ticks them: a fire caught between two ticks, the every-15th-tick
 * sweep run once more). What a later look in the same moment sees, and the world itself, must not depend on how often a
 * solution looked (M4 jitter round 3).
 * Run with the unit suite: node tests/unit/run.mjs sneak-movers-off
 */
import { test, assert } from './lib.mjs';
import { makeSim } from './abilsim.mjs';
import { withoutMovers, moversOff } from '../../tools/solutions/sneak.mjs';

function setup() {
  const s = makeSim({
    commandos: [{ role: 'greenberet', x: 5, z: 5 }],
    enemies: [],
    vehicles: [{ vehicleType: 'truck', id: 'moving', x: 20, z: 20, heading: 0 }, { vehicleType: 'truck', id: 'parked', x: 40, z: 40, heading: 0 }],
  }, { brains: false });
  const w = s.world, mv = s.get('moving'), pk = s.get('parked');
  s.step(); // (the tick's start stamps both hulls)
  // between two ticks: the moving lorry has been ordered on and has moved since the stamp (as in a tick's updates)
  mv.goal = { x: 50, z: 20 }; mv.speed = 5; mv.x += 3;
  // and a fire due to catch now, not yet stamped (the next tick's start would stamp it)
  w.fires.add({ kind: 'event', shape: { x: 10, z: 30, a: 1.5, b: 1.5, rot: 0, m: 0.3 }, on: 0, off: Infinity });
  return { s, w, g: w.grid, mv, pk };
}
const cellOf = (g, x, z) => { const c = g.worldToCell(x, z); return g.idx(c.i, c.j); };
const state = (g, w) => ({ block: Array.from(g.dynamicBlock), sig: g._dynSig, dirty: g._dynamicDirty, fireCells: g.fireCells, fireVersion: g.fireVersion, stamped: w.fires.list.map((f) => f.stamped) });

test('withoutMovers: inside, the mover\'s hull is off the sight layer and the parked one\'s on it; after, the world as it was', () => {
  const { w, g, mv, pk } = setup();
  const kOld = cellOf(g, mv.x - 3, mv.z), kPk = cellOf(g, pk.x, pk.z);
  assert.ok(g.dynamicBlock[kOld] > 0 && g.dynamicBlock[kPk] > 0, 'the tick stamped both hulls');
  const before = state(g, w);
  let inside = null;
  withoutMovers(w, () => { inside = { old: g.dynamicBlock[kOld], now: g.dynamicBlock[cellOf(g, mv.x, mv.z)], pk: g.dynamicBlock[kPk] }; });
  assert.equal(inside.old, 0, 'the mover is not drawn where the tick stamped it');
  assert.equal(inside.now, 0, 'nor where it has moved to');
  assert.ok(inside.pk > 0, 'the parked lorry still hides what is behind it');
  assert.deepEqual(state(g, w), before, 'the layer, its signature, its dirty flag and the fires as they were');
});

test('moversOff sliced (enter / leave per slice, driver runSliced around): put back after every slice', () => {
  const { w, g } = setup();
  const before = state(g, w), off = moversOff(w);
  assert.ok(off, 'there is a mover');
  for (let k = 0; k < 3; k++) {
    off.enter();
    off.leave();
    assert.deepEqual(state(g, w), before, `slice ${k}: put back`);
  }
  off.leave(); // (a second leave without an enter changes nothing)
  assert.deepEqual(state(g, w), before, 'an extra leave is harmless');
});

test('looking leaves the next tick as it would have been: same layer and fires after a step, looked or not', () => {
  const a = setup(), b = setup();
  for (let k = 0; k < 5; k++) withoutMovers(a.w, () => null);
  a.s.step(); b.s.step();
  assert.deepEqual(state(a.g, a.w), state(b.g, b.w), 'the step after five looks is the step after none');
});
