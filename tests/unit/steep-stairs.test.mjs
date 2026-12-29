import { Group, Vector3 } from 'three';
import { assert, near, test } from './lib.mjs';
import { withActors } from './actor-fixture.mjs';
import { BoneGuard } from '../../src/art/pose-blend.js';
import { stairGait } from '../../src/art/stair-gait.js';
import { steepFlight, steepStep } from '../../src/art/steep-stairs.js';
import { seedKey } from '../../src/core/mission-ids.js';
import { flightWorld, levelAt, lineAt, linkFlight, StairField } from '../../src/world/stairs.js';

function flight(tread, angle = 0) {
  const run = 12 * tread;
  const link = { walk: 'stairs', id: 0, a: { x: 0, z: 0, y: 0 },
    b: { x: run * Math.sin(angle), z: run * Math.cos(angle), y: 2.4 } };
  const f = linkFlight(link, { risers: 12 });
  f.solid = true;
  return f;
}

test('Steep stairs only take narrow solid links and always leave one stationary support', () => {
  const other = flight(.26);
  assert.ok(!steepFlight({ ...other, kind: 'stone' }));
  assert.ok(!steepFlight({ ...other, solid: false }));
  assert.ok(!steepFlight({ ...other, slope: .4 }));
  assert.ok(!steepFlight(flight(.39)));
  for (const tread of [.21, .26, .345]) {
    const f = flight(tread);
    assert.ok(steepFlight(f));
    const feet = [{}, {}];
    for (let i = -150; i <= 1350; ++i) {
      for (let side = 0; side < 2; ++side) {
        const p = feet[side], { s, y } = p;
        steepStep(f, i * tread / 100, side, p);
        if (i > -150) {
          assert.ok(Math.abs(p.s - s) < .014, 'continuous stride');
          assert.ok(Math.abs(p.y - y) < .013, 'continuous height');
        }
        if (!p.lift) near(p.y, levelAt(f, p.s));
        if (i === 0) near(p.y, f.levels[1]);
      }
      assert.ok(!feet[0].lift || !feet[1].lift);
    }
  }
});

// Exercise the skinned soles, including a non-uniformly scaled sentry.
// Walk backwards onto the flight while the upper body turns through pi.
function replay(h, f, hz, direction) {
  const root = new Group(), body = new Group(), guard = new BoneGuard();
  root.add(body); body.add(h.object);
  const stairs = new StairField([f]);
  const unit = { world: { stairs, grid: { flights: stairs } }, stance: 'stand', pathIndex: 0, path: [{ link: f.link }] };
  const m = { root, unit, real: { inner: h }, _body: () => body, _rootMatrix: () => root.updateMatrixWorld(true), anim: 'walk', clip: 'walk' };
  const mesh = h.parts.LOD0, verts = mesh.geometry.attributes.position;
  const soles = [];
  for (let i = 0; i < verts.count; ++i) if (verts.getY(i) < .14) soles.push(i);
  const p = new Vector3(), b = h.bones, dt = 1 / hz;
  h.setAnim('walk', { speed: 1.53, fade: 0 });
  function pose(time) {
    guard.restore();
    h.update(time);
    const active = stairGait(m, time, guard);
    root.updateMatrixWorld(true);
    return active;
  }
  const feet = [b.foot_l, b.foot_r], previous = [new Vector3(), new Vector3()];
  for (let i = -5; i <= hz; ++i) {
    const t = Math.max(i, 0) * dt, s = t * 1.53;
    const { x, z } = flightWorld(f, s);
    const y = lineAt(f, s) * Math.min(1, s / .12);
    Object.assign(unit, { x, y, z });
    root.position.set(x, y, z);
    root.rotation.y = Math.atan2(f.ux, f.uz) + direction * Math.PI * (1 - t);
    assert.ok(pose(dt));
    near(root.position.y, y);
    near(unit.y, y);
    let gap = Infinity;
    for (const j of soles) {
      mesh.getVertexPosition(j, p).applyMatrix4(mesh.matrixWorld);
      gap = Math.min(gap, p.y - levelAt(f, (p.x - f.ox) * f.ux + (p.z - f.oz) * f.uz));
    }
    assert.ok(gap >= -.001 && gap < .021, 'a skinned sole must stay on a tread without crossing the riser');
    const pelvis = b.pelvis.getWorldPosition(p).y;
    for (const knee of [b.calf_l, b.calf_r]) assert.ok(knee.getWorldPosition(p).y < pelvis - .04);
    feet.forEach((foot, k) => {
      foot.getWorldPosition(p);
      if (i > -5) assert.ok(previous[k].distanceTo(p) < 10 * dt, 'no one-frame release');
      previous[k].copy(p);
    });
    if (i % 4 === 0) {
      assert.ok(pose(0));
      feet.forEach((foot, k) => near(foot.getWorldPosition(p).distanceTo(previous[k]), 0));
    }
  }
  for (const stance of ['crouch', 'crawl']) {
    unit.stance = stance;
    assert.equal(pose(dt), false);
    assert.equal(guard.size, 0);
  }
  unit.stance = 'stand';
  for (const clip of ['prone_idle', 'crouch_walk', 'go_prone', 'get_up']) {
    m.clip = clip;
    assert.equal(pose(dt), false);
    assert.equal(guard.size, 0);
  }
  m.clip = 'walk';
  m._pg = { active: true };
  body.position.y = .013;
  assert.equal(pose(dt), false);
  near(body.position.y, .013);
  body.remove(h.object);
}

test('Steep return keeps real soles grounded through left and right turns, pauses and stance changes', withActors(async actor => {
  const guard = await actor('rifleman_v30', seedKey('m21'), 'e67');
  for (const hz of [20, 30, 60]) replay(guard, flight(.26, Math.PI), hz, -1);
  replay(await actor('greenberet'), flight(.21, .63), 30, 1);
}));
