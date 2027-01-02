// Survey all 42 upper windows on their own radial axes, with the same
// dimensions and positions used in M21. Exercise each skin with one-sided
// rays. An opaque card or a wall left in the glass must fail this test.
import { Raycaster, Vector3 } from 'three';
import { test, assert, near } from './lib.mjs';
import { Geo } from '../../src/art/castle-kit.js';
import { buildKeep, dTower, roundTower, towerPlan } from '../../src/art/m21-castle.js';
import { faced } from '../../src/art/castle-faces.js';
import { gameplayGeometry } from '../../src/engine/gameplay-geometry.js';
import { getMission } from '../../src/missions/index.js';

const map = getMission('m21');
const hq = map.structures.find((s) => s.id === 'hq');
const keep = { kind: 'round', x: 5.9, z: 59.6, r: 2.8, top: hq.baseY + 16.6, face: Math.PI * 0.8, glazed: true };

function windows(tower, inspect) {
  const { r, top, kind, F, u } = tower;
  const half = kind === 'd';
  const shadowReceivers = [];
  const root = tower.glazed
    ? faced(buildKeep, {
        x0: hq.x - hq.w / 2,
        x1: hq.x + hq.w / 2,
        z0: hq.z - hq.d / 2,
        z1: hq.z + hq.d / 2,
        y0: hq.baseY,
        name: 'gallery',
        seed: 'hq',
        shadowReceivers,
      })
    : faced(() => {
        const G = new Geo('ports');
        G.shadowReceivers = shadowReceivers;
        if (half) dTower(G, F, u, r, { top });
        else roundTower(G, tower);
        return G.build('gallery');
      });
  const [x, z] = half ? F.at(u, 2.5) : [tower.x, tower.z];
  const radius = r + (half ? 0.15 : 0.45);
  const axis = half ? Math.atan2(F.n[1], F.n[0]) : tower.face;
  const count = half ? 3 : 6;
  assert.equal(shadowReceivers.length, tower.glazed ? 2 : 1, 'each drawn gallery and the donjon register once');
  for (let i = 0; i < count; i++) {
    const a = axis + (i - (count - 1) / 2) * (half ? 0.7 : 0.62);
    const outward = new Vector3(Math.cos(a), 0, Math.sin(a));
    const side = new Vector3(outward.z, 0, -outward.x);
    const origin = new Vector3(x, top + 0.675, z).addScaledVector(outward, radius);
    assert.ok(shadowReceivers.some((b) => b.containsPoint(origin)), 'missed a window in the shadow fit');
    function hit(u, y, inside = false, opaque = false) {
      const start = origin
        .clone()
        .addScaledVector(side, u)
        .addScaledVector(outward, inside ? -1.26 : 0.87);
      start.y += y;
      const ray = new Raycaster(start, outward.clone().multiplyScalar(inside ? 1 : -1), 0, inside ? 1.44 : 2.8);
      const first = ray
        .intersectObject(root)
        .find(
          ({ object: { material: m }, face }) =>
            (!opaque || !m.transparent) && (Array.isArray(m) ? m[face.materialIndex] : m).visible
        );
      if (!first) return null;
      return { name: first.object.name, depth: origin.clone().sub(first.point).dot(outward), mesh: first.object };
    }
    inspect(hit, `${x},${z} (${i})`);
  }
}

test('tower ports • a backed watch floor, working hinged leaves and a closed inner wall at all 36 positions', () => {
  let open = 0,
    covered = 0;
  for (const t of towerPlan(map))
    windows(t, (hit, label) => {
      const rear = hit(0.294, 0.273, true);
      assert.ok(rear?.depth > 0.334 && rear.depth < 0.45, 'wall missing around the rear of the port');
      const outer = hit(-0.275, 0.314);
      assert.equal(outer?.name, 'gallery:dressed');
      const leaf = hit(0.041, 0.27);
      assert.ok(leaf?.depth > 0.4, 'blocked reveal or daylight straight through the tower');
      if (leaf.depth > 1.4) {
        open++;
        assert.equal(leaf.name, 'gallery:rubble');
        assert.equal(hit(0.041, 0.27, true), null, 'expected an unobstructed view out under a raised shutter');
      } else {
        covered++;
        assert.equal(leaf.name, 'gallery:oak');
        assert.ok(hit(0.041, 0.27, true)?.depth > leaf.depth, 'shutter has no back');
      }
      const pin = hit(0.073, 0.526);
      assert.equal(pin?.name, 'gallery:iron', `axle missing at ${label}`);
    });
  assert.equal(open + covered, 36);
  assert.ok(open > 0 && covered > 0);
});

test('keep gallery • all six leaded windows share one double-sided light sheet with a real view behind it', () => {
  let glass;
  windows(keep, (hit) => {
    const outer = hit(0.046, 0.27),
      rear = hit(0.046, 0.27, true);
    assert.equal(outer?.name, 'gallery:roundels');
    near(outer.depth, 0.22, 0.0001);
    near(rear.depth, 0.22, 0.0001);
    if (glass) assert.equal(glass, outer.mesh);
    glass = outer.mesh;
    // Inside the last two bays the hall roof and gable used to pass straight through the room.
    for (const u of [-0.102, 0, 0.102])
      assert.equal(hit(u, 0.27, false, true)?.name, 'gallery:canvas', 'clear view to stair curtain');
    assert.equal(hit(0.164, 0.275)?.name, 'gallery:oak');
    assert.equal(hit(0.059, 0.205)?.name, 'gallery:iron', 'saddle bar in front of the glass');
  });
  assert.ok(glass.material.transparent && glass.material.forceSinglePass && glass.material.depthWrite);
  assert.equal(glass.castShadow, false);
  assert.equal(glass.geometry.attributes.position.count, 6 * 6);
  assert.equal(gameplayGeometry(glass.geometry).attributes.position.count, 0);
});
