import { Group, Ray, Vector3 } from 'three';
import { test, assert } from './lib.mjs';
import { eachCast } from './actor-fixture.mjs';
import { roundSurface } from '../../src/art/round-surface.js';

// Independent reference via Three's CPU skinning and triangle raycast.
function entry(mesh, p, direction) {
  const ray = new Ray(p.clone().addScaledVector(direction, -1), direction);
  const g = mesh.geometry, ix = g.index;
  const v = Array.from({ length: g.attributes.position.count }, (_, i) =>
    mesh.getVertexPosition(i, new Vector3()).applyMatrix4(mesh.matrixWorld));
  const q = new Vector3();
  let first = Infinity;
  for (let i = 0; i < ix.count; i += 3) {
    if (ray.intersectTriangle(v[ix.getX(i)], v[ix.getX(i + 1)], v[ix.getX(i + 2)], true, q)) {
      first = Math.min(first, ray.origin.distanceTo(q));
    }
  }
  assert.ok(first < 1.35 && first > .45, String(first));
  return ray.at(first, q);
}

test('surface mist finds the first skinned coat triangle along the original shot', async () => {
  // M16 folded arms, M09 summer kit, and the M00 moving patrol.
  const cases = [
    ['m16', 'sentry_v06', 'e6', 'fold_arms', Math.PI / 2, [-.29327, .02941, -.95558]],
    ['m09', 'afrika_v04', 'e1', 'idle', -Math.PI / 2, [-.33043, .01354, -.94373]],
    ['m00', 'rifleman_v11', 'patrol_west', 'walk', Math.PI / 2, [.235, .012, -.972]],
  ];
  await eachCast(cases, async (actor, [mission, name, tag, hold, yaw, dir]) => {
    const h = await actor(name, mission, tag);
    const root = new Group();
    root.add(h.object);
    root.rotation.y = yaw;
    root.position.set(24.5, .00423, 97);
    h.setAnim(hold, { loop: true, fade: 0 });
    const model = { real: { inner: h } };
    const direction = new Vector3(...dir).normalize(), saved = direction.clone();
    for (let i = 0; i < 10; i++) h.update(1 / 30);
    for (const dx of [0, .08]) {
      root.position.x += dx;
      root.updateMatrixWorld(true);
      const point = root.position.clone();
      point.y += 1.40;
      const held = point.clone();
      assert.equal(roundSurface(model, point, new Vector3()), point);
      const expected = entry(h.parts.LOD0, point, direction);
      const found = roundSurface(model, point, direction);
      assert.ok(expected.distanceTo(found) < .0002, name + ' ' + expected.distanceTo(found));
      assert.ok(direction.equals(saved) && held.equals(point));
      const clear = new Vector3(point.x + 1, point.y, point.z);
      assert.equal(roundSurface(model, clear, direction), clear);
    }
  });
});

test('a missing rig or zero-length ray keeps the gameplay point', () => {
  const p = Object.freeze({ x: 3, y: 4, z: 5 });
  const direction = new Vector3(0, 0, -1);
  for (const model of [undefined, {}, { real: { inner: null } }, { real: { inner: { parts: {} } } }]) {
    assert.equal(roundSurface(model, p, direction), p);
    assert.equal(roundSurface(model, p, new Vector3()), p);
  }
});
