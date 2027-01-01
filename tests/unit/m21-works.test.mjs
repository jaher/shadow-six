import { Box3, Matrix4, Vector3 } from 'three';
import { assert, near, test } from './lib.mjs';
import { getMission } from '../../src/missions/index.js';
import { gameplayGeometry } from '../../src/engine/gameplay-geometry.js';
import { faced } from '../../src/art/castle-faces.js';
import { buildRangeBerm, buildTargetFrame } from '../../src/art/field-guns.js';
import { buildChurch } from '../../src/art/m21-church.js';
import { buildRingTarget } from '../../src/art/m21-castle.js';
import { buildSandbagPoint } from '../../src/art/m21-dressing.js';
import { buildOccupation, MG_NESTS, mgNestGun } from '../../src/art/m21-occupation.js';

const mission = getMission('m21');
const site = (id) => mission.structures.find((p) => p.id === id);
const at = (mesh, i) => {
  const m = new Matrix4();
  mesh.getMatrixAt(i, m);
  return new Vector3().setFromMatrixPosition(m).applyMatrix4(mesh.matrixWorld);
};

test('M21 range, repair heap and lookout keep the exact measured surfaces under the cloth', () => {
  for (const [builder, id, count] of [
    [buildChurch, 'church', 4],
    [buildTargetFrame, 'tgt_3', 4],
    [buildRingTarget, 'tgt_8', 6],
    [buildSandbagPoint, 'rng_sandbags', 13],
    [buildRangeBerm, 'range', 62],
  ]) {
    const options = { ...site(id), seed: id, y0: site(id).baseY, face: Math.PI / 2 };
    const old = builder(options),
      visual = faced(builder, options);
    if (builder === buildSandbagPoint) {
      // stampBodySolidsG uses the full rendered bounds for shoulder clearance.
      const top = g => new Box3().setFromObject(g).max.y;
      assert.equal(top(visual), top(old), 'repair pile rifle clearance');
    }
    let bags = 0;
    visual.traverse((m) => {
      if (!m.isMesh) return;
      if (m.name.startsWith('defence:')) {
        bags += m.count;
        assert.equal(m.userData.clip, false);
        assert.equal(m.userData.surface, false);
        assert.equal(new Set(m.geometry.attributes.twist.array).size, m.count * 4);
      }
      const position = gameplayGeometry(m.geometry).attributes.position;
      if (!old.getObjectByName(m.name)) assert.ok(!position?.count, m.name);
    });
    assert.equal(bags, count, id);
    const stamps = g => g.children.filter(m => m.isMesh && gameplayGeometry(m.geometry).attributes.position?.count)
      .map(m => m.name);
    assert.deepEqual(stamps(visual), stamps(old), id + ' stamp order');
    old.traverse((m) => {
      if (!m.isMesh) return;
      const kept = visual.getObjectByName(m.name);
      assert.ok(kept, m.name);
      assert.deepEqual(
        gameplayGeometry(kept.geometry).attributes.position.array,
        m.geometry.attributes.position.array
      );
    });
  }
});

test('M21 bank butt slopes change sign on all four faces and never bridge a cross wall', () => {
  const berm = site('range');
  const draws = (cuts) => {
    const g = faced(buildRangeBerm, { ...berm, cuts });
    g.updateMatrixWorld(true);
    return g.children.filter((m) => m.name === 'defence:berm');
  };
  const faces = draws([]);
  assert.equal(faces.length, 4);
  for (const mesh of faces) {
    const n = new Vector3(0, 1, 0).transformDirection(mesh.matrixWorld);
    for (let i = 0; i < mesh.count; i++) {
      const p = at(mesh, i);
      const bed = p.addScaledVector(n, -0.5 * mesh.geometry.attributes.form.getW(i));
      const dx = bed.x - berm.x,
        dz = bed.z - berm.z;
      const run = Math.min(berm.w / 2 - Math.abs(dx), berm.d / 2 - Math.abs(dz));
      near(bed.y, berm.h - 0.3 + (run * 0.35) / 0.9);
      assert.ok(dx * n.x + dz * n.z > 0);
    }
  }
  const split = draws([[[120, 61], [120, 90], 0.58]]);
  assert.equal(split.length, 6);
  for (const mesh of split) for (let i = 0; i < mesh.count; i++) assert.ok(Math.abs(at(mesh, i).x - 120) > 0.58);
});

test('M21 curtain posts leave the walking side open, with two visible steel feet on the tested coping', () => {
  const g = buildOccupation(mission);
  g.updateMatrixWorld(true);
  const p = g.getObjectByName('m21art:occupation:blued').geometry.attributes.position;
  for (const n of MG_NESTS) {
    const mesh = g.getObjectByName('defence:' + n.id);
    assert.equal(mesh.count, 32);
    for (let i = 0; i < mesh.count; i++) {
      const { x, y, z } = at(mesh, i);
      const dx = x - n.x,
        dz = z - n.z;
      assert.ok(Math.hypot(dx, dz) < 1 && dx * Math.cos(n.face) + dz * Math.sin(n.face) > -0.43);
      near(y, n.y + ((0.5 + Math.floor(i / 8)) * 0.717) / 4);
    }
    for (const [x, y, z] of mgNestGun(n).feet) {
      let h = Infinity;
      for (let i = 0; i < p.count; i++)
        if (Math.hypot(x - p.getX(i), z - p.getZ(i)) < 0.04) h = Math.min(h, p.getY(i));
      near(h, y, 0.002);
    }
  }
});
