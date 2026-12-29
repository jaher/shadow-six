import { readFileSync } from 'node:fs';
import { Matrix4, Raycaster, Vector3 } from 'three';
import { test, assert, near } from './lib.mjs';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { GLTFLoader } from '../../src/engine/glb-gzip.js';
import { gameplayGeometry } from '../../src/engine/gameplay-geometry.js';
import { applyParisCoplanarPlan, parisGLBGeometry } from '../../src/art/m15-paris.js';
import { fitParisReveals } from '../../src/art/paris-reveals.js';

const base = new URL('../../assets/models/buildings/paris/', import.meta.url);
async function load(zone) {
  const file = (zone.startsWith('haussmann_') ? zone : 'paris_ilots_' + zone) + '.glb';
  const loader = new GLTFLoader();
  loader.register(() => ({ name: 'no-textures', loadTexture: () => Promise.resolve(null) }));
  const { scene } = await new Promise((ok, fail) => loader.parse(readGlbArrayBuffer(new URL(file, base)), '', ok, fail));
  scene.traverse(m => {
    if (!m.isMesh) return;
    parisGLBGeometry(m, file, m.material.name);
    m.material.name = 'paris:' + m.material.name;
  });
  const plan = JSON.parse(readFileSync(new URL('coplanar/' + file + '.json', base), 'utf8'));
  await applyParisCoplanarPlan(scene, file, plan);
  return { scene, file };
}

// Counts exclude skylights, lamps and shop doors. A subset of the cubes in
// each street file are interleaved with lanterns and retain their six faces.
test('Paris casements fit rotated, standalone and skyline openings and share the authored blockers', async () => {
  for (const [zone, count, trimmed, limit] of [
    ['west', 3965, 3913, 26], ['central', 3971, 3906, 21], ['east', 3929, 3860, 18],
    ['apron_e', 4497, 4497, 21], ['haussmann_kommandantur', 103, 103, 1],
  ]) {
    const { scene, file } = await load(zone);
    const before = new Map();
    scene.traverse(m => {
      if (!m.isMesh) return;
      const g = m.geometry;
      if (/^paris:glass_(dark|warm|dormer)$/.test(m.material.name)) {
        // Arbitrary sentinel IDs in UVs must have no bearing on aperture fitting.
        const uv = g.attributes.uv;
        uv.setXY(0, -2, -3);
        before.set(m, { g, uv: uv.array.slice(), index: g.index.array.slice() });
      } else before.set(m, { g });
    });
    await fitParisReveals(scene, file);
    let removed = 0, added = 0, instances = 0, draws = 0;
    const materials = new Set(), matrix = new Matrix4(), pos = new Vector3();
    scene.traverse(m => {
      if (!m.isMesh) return;
      const old = before.get(m), g = m.geometry;
      if (old) {
        if (!old.index) { assert.equal(g, old.g); return; }
        assert.equal(gameplayGeometry(g), gameplayGeometry(old.g));
        assert.deepEqual(old.g.index.array, old.index);
        assert.equal(g.attributes.position, old.g.attributes.position);
        assert.equal(g.attributes.uv, old.g.attributes.uv);
        assert.deepEqual(g.attributes.uv.array, old.uv);
        removed += (old.index.length - g.index.count) / 3;
        return;
      }
      assert.ok(m.isInstancedMesh && m.userData.clip === false && m.receiveShadow);
      assert.equal(m.name, 'paris:casement');
      const clone = m.clone();
      assert.equal(clone.geometry, g);
      assert.equal(clone.instanceMatrix, m.instanceMatrix);
      assert.equal(clone.count, m.count);
      assert.ok(clone.boundingBox.equals(m.boundingBox));
      assert.ok(clone.boundingSphere.equals(m.boundingSphere));
      materials.add(m.material);
      instances += m.count;
      added += g.index.count / 3 * m.count;
      draws++;
      for (let i = 0; i < m.count; i++) {
        m.getMatrixAt(i, matrix);
        pos.setFromMatrixPosition(matrix);
        assert.ok(matrix.determinant() > 0);
        assert.ok(m.boundingBox.containsPoint(pos) && m.boundingSphere.containsPoint(pos));
        if (zone.startsWith('haussmann_')) {
          const v = matrix.elements;
          assert.ok(pos.x * v[8] + pos.z * v[10] > 0);
        } else if (pos.y < 2) near(pos.y, 1.1, .01);
      }
    });
    assert.equal(instances, count);
    assert.equal(removed, trimmed * 10);
    assert.equal(materials.size, 1);
    assert.ok(draws <= limit);
    assert.equal(added, (zone.startsWith('apron_') ? 8 : 24) * count);
    assert.ok(added - removed <= 15 * count);
  }
});

test('Paris balcony reveals meet all four real rail ends, the glass and the recessed ground wall', async () => {
  const { scene, file } = await load('west');
  await fitParisReveals(scene, file);
  scene.updateMatrixWorld(true);
  const sample = new Vector3(103.837, 4.732, 161.705), medieval = new Vector3(90.278, 1.100, 233.227);
  let upper, ground, back;
  const m = new Matrix4(), v = new Vector3();
  scene.traverse(o => {
    if (!o.isInstancedMesh) return;
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, m);
      v.setFromMatrixPosition(m);
      if (v.distanceTo(sample) < .002) upper = m.clone();
      if (v.distanceTo(medieval) < .002) {
        ground = m.clone();
        back = o.geometry.boundingBox.min.z;
      }
    }
  });
  assert.ok(upper && ground);
  function cast(frame, x, y, ox = x, oy = y) {
    const start = new Vector3(ox, oy, .355).applyMatrix4(frame);
    const dir = new Vector3(x, y, 0).applyMatrix4(frame).sub(start).normalize();
    const inv = frame.clone().invert();
    return new Raycaster(start, dir, 0, 1).intersectObject(scene).map(hit => ({
      mat: hit.object.material.name, depth: hit.point.applyMatrix4(inv).z,
    }));
  }
  const pane = cast(upper, .21, -.1)[0];
  assert.equal(pane.mat, 'paris:glass_dark');
  near(pane.depth, 0, .0001);
  for (const [x, y] of [[.474, .185], [-.474, .185], [0, -.47], [0, .47]]) {
    const [rim, bar] = cast(upper, x, y);
    assert.equal(rim.mat, 'paris:casement');
    assert.equal(bar.mat, 'paris:stone_trim');
    assert.ok(rim.depth > bar.depth + .02 && bar.depth > .025);
  }
  const sill = cast(upper, .15, -.55)[0];
  assert.equal(sill.mat, 'paris:casement');
  near(sill.depth, .109, .002);
  for (const [x, y] of [[.53, .1], [-.53, .1], [.15, .53], [.15, -.53]]) {
    const [side] = cast(upper, x, y, 0, 0);
    assert.equal(side.mat, 'paris:casement');
    assert.ok(side.depth > .035 && side.depth < .07);
  }
  const [glass, wall] = cast(ground, .156, .217);
  assert.equal(glass.mat, 'paris:glass_dark');
  assert.equal(wall.mat, 'paris:stone_dark');
  near(wall.depth, -.41, .004);
  assert.ok(back < wall.depth - .015);
});
