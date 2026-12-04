/**
 * The solution planner's `o.spread` (tools/solutions/sneak.mjs, opt-in per plan, added for LIGHTS OUT e08): a cell is
 * seen when its centre or a point `spread` m along either axis from it is — the game keeps a man off a wall or a drop
 * by half a metre, so a move ordered to a centre on a cell's corner ends that far on. On e08's bluff the Gestapo chief
 * ge5, standing at the court door looking west, sees past a corner whose shadow ends a few centimetres north of the
 * cells' centres along z 64.5: a wait planned at (35.5, 64.5) stood the Sapper at (35.51, 64.95), in his sight.
 * Run with the unit suite: node tests/unit/run.mjs sneak-spread
 */
import { test, assert } from './lib.mjs';
import { planSneak, dummyAt } from '../../tools/solutions/sneak.mjs';
import { headlessDriver } from '../../tools/solutions/headless.mjs';
import { canSee, coneAt, pointInCone } from '../../src/ai/perception.js';
import '../../src/abilities/index.js';

/** e08 (Easy) with ge5 alone, standing still at the court door facing west (no beat, no sweep): a post. */
async function courtDoor() {
  const D = await headlessDriver('e08', { quiet: true, difficulty: 'easy' }), w = D.world;
  for (const e of [...w.enemies]) if (e.tag !== 'ge5') w.remove(e);
  const e = w.enemies.find((x) => x.tag === 'ge5');
  e.x = 47.83; e.z = 62.31; e.heading = Math.PI; e.route = null; e.path = null;
  e.sweepActive = false; e.headOffset = 0; e.headCarry = 0;
  const s = D.c('sapper');
  s.x = 31.5; s.z = 64.5; s.y = w.grid.elevAt(31.5, 64.5); s.path = null;
  return { D, w, e };
}
const sees = (w, e, x, z) => { const d = dummyAt(w, 'walk', x, z), cone = coneAt(e, w.time); return !!pointInCone(cone, d.x, d.z) && canSee(e, d, w, { cone }) !== 'none'; };

test('spread: a cell whose centre lies in a corner\'s shadow but whose edge does not is seen with spread, not without', async () => {
  const { D, w, e } = await courtDoor();
  // (the knife edge itself: the centre hidden, half a metre north of it in his sight — where the game stands a man
  // sent to the centre, the 0.5 m cell south of it being the drop the bluff's walk keeps him off)
  assert.equal(sees(w, e, 35.5, 64.5), false, 'ge5 does not see the cell centre (35.5, 64.5)');
  assert.equal(sees(w, e, 35.5, 65.0), true, 'ge5 sees (35.5, 65.0), half a metre north of it');
  const o = { mode: 'walk', role: 'sapper', horizon: 20, hold: 2, box: 6 };
  const off = planSneak(D, 35.5, 64.5, o);
  assert.ok(off, 'without spread: a plan to wait there (its centre unseen)');
  off.ctx.release();
  assert.equal(planSneak(D, 35.5, 64.5, { ...o, spread: 0.5 }), null, 'with spread 0.5: no plan to wait there');
});

test('spread: a cell deep in the shadow is still planned with spread (negative control)', async () => {
  const { D, w, e } = await courtDoor();
  for (const [x, z] of [[33.5, 64.5], [34, 64.5], [33, 64.5], [33.5, 65], [33.5, 64]]) assert.equal(sees(w, e, x, z), false, `ge5 does not see (${x}, ${z})`);
  const p = planSneak(D, 33.5, 64.5, { mode: 'walk', role: 'sapper', horizon: 20, hold: 2, box: 6, spread: 0.5 });
  assert.ok(p, 'with spread 0.5: a plan to wait at (33.5, 64.5), its centre and its four points unseen');
  p.ctx.release();
});
