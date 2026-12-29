import { readFileSync } from 'node:fs';
import { DoubleSide, Raycaster, Vector3 } from 'three';
import { test, assert, near } from './lib.mjs';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { GLTFLoader } from '../../src/engine/glb-gzip.js';
import { gameplayGeometry } from '../../src/engine/gameplay-geometry.js';
import { applyParisCoplanarPlan, parisGLBGeometry } from '../../src/art/m15-paris.js';
import { fitParisAwnings, fitParisFrontage } from '../../src/art/paris-awning.js';

async function load(zone) {
  const file = 'paris_ilots_' + zone + '.glb';
  const base = new URL('../../assets/models/buildings/paris/', import.meta.url);
  const loader = new GLTFLoader();
  loader.register(() => ({ name: 'no-textures', loadTexture: () => Promise.resolve(null) }));
  const { scene } = await new Promise((ok, fail) => loader.parse(readGlbArrayBuffer(new URL(file, base)), '', ok, fail));
  const shades = [], letters = [];
  scene.traverse(m => {
    if (!m.isMesh) return;
    const name = m.material.name;
    parisGLBGeometry(m, file, name);
    m.material.name = 'paris:' + name;
    if (name.startsWith('sign_')) letters.push(m);
    if (name.includes('awning')) {
      m.material.side = DoubleSide;
      shades.push(m);
    }
  });
  const plan = JSON.parse(readFileSync(new URL('coplanar/' + file + '.json', base), 'utf8'));
  await applyParisCoplanarPlan(scene, file, plan);
  scene.updateMatrixWorld(true);
  return { scene, shades, letters, file };
}

function point(m, g, i) {
  return new Vector3().fromBufferAttribute(g.attributes.position, g.index ? g.index.getX(i) : i).applyMatrix4(m.matrixWorld);
}

test('Paris canvas clears pedestrians, lamps and turret stonework on real district meshes', async () => {
  for (const [zone, rolls, open, corners] of [
    ['west', 48, 57, 8], ['central', 66, 52, 10], ['east', 56, 52, 11], ['apron_e', 0, 109, 0],
  ]) {
    const { scene, shades, letters, file } = await load(zone);
    const before = new Map();
    scene.traverse(m => {
      if (m.isMesh) before.set(m, { g: m.geometry, material: m.material });
    });
    await fitParisAwnings(scene, file);
    let fitted = 0, extended = 0, wrapped = 0;
    scene.traverse(m => {
      if (!m.isMesh) return;
      const old = before.get(m), g = m.geometry;
      assert.equal(m.material, old.material);
      if (!shades.includes(m)) { assert.equal(g, old.g); return; }
      assert.equal(gameplayGeometry(g), gameplayGeometry(old.g));
      assert.notEqual(g, old.g);
      assert.ok(g.boundingBox && g.boundingSphere);
      const uv = g.attributes.uv;
      let offset = 0;
      for (let i = 0; i < old.g.index.count; i += 24) {
        const a = point(m, old.g, i), b = point(m, old.g, i + 1);
        const normal = new Vector3(b.z - a.z, 0, a.x - b.x).normalize();
        const roll = a.y < 2.1;
        const at = j => point(m, g, offset + j);
        const width = at(1).distanceTo(at(0));
        assert.ok(width >= 1 && width <= a.distanceTo(b) + .001);
        if (m.material.name !== 'paris:cafe_awning') {
          // Eight two-colour repeats per texture and repeat.x = 2.
          const pairs = uv.getX(g.index.getX(offset + 1)) * 16;
          near(pairs, Math.round(width / .286));
        }
        const sections = roll ? 8 : 3;
        for (let j = 0; j < sections; j++) {
          const start = offset + j * 6;
          near(uv.getX(g.index.getX(start + 1)), uv.getX(g.index.getX(start + 2)));
          if (j + 1 < sections) {
            near(uv.getY(g.index.getX(start + 2)), uv.getY(g.index.getX(start + 7)));
            near(at(j * 6 + 2).distanceTo(at(j * 6 + 7)), 0);
          }
        }
        if (roll) {
          const y = a.y < 1.9 ? 2.31 : 2.36;
          near(at(36).y, y - .032, .0001);
          near(at(12).y, y + .030, .0001);
          // The underside seats on the bead. The ends clear lamp shafts.
          near(at(36).sub(a).dot(normal) + .07, .491, .006);
          assert.ok(at(18).sub(a).dot(normal) + .07 < .566);
          wrapped++;
          offset += 84;
        } else {
          const edge = at(17);
          assert.ok(edge.y - .205 >= 1.90 && edge.y - .175 < 2.10);
          assert.ok(at(0).y > at(5).y && at(5).y > edge.y);
          near(at(0).sub(a).dot(normal) + .07, .14, .001);
          if (!zone.startsWith('apron')) assert.ok(at(11).sub(a).dot(normal) + .07 < .565);
          extended++;
          offset += 18;
        }
      }
      assert.equal(offset, g.index.count);
    });
    assert.equal(wrapped, rolls);
    assert.equal(extended, open);
    for (const mesh of letters) {
      for (let i = 0; i < mesh.geometry.attributes.position.count; i += 6) {
        const a = point(mesh, mesh.geometry, i), b = point(mesh, mesh.geometry, i + 1);
        const w = a.distanceTo(b), nx = (a.z - b.z) / w, nz = (b.x - a.x) / w;
        const x = (a.x + b.x) / 2, z = (a.z + b.z) / 2;
        const sign = { mesh, i, nx, nz, x, z, w };
        if (!fitParisFrontage(sign)) continue;
        fitted++;
        assert.ok(sign.w > 1.51 && sign.w < w);
        near((sign.x - x) * nx + (sign.z - z) * nz, 0);
        near(Math.hypot(sign.x - x, sign.z - z) + sign.w / 2, w / 2);
        // The west pharmacy abuts the square tower and only the eastern
        // part of the original sign survives. Reject a cut on the wrong end.
        if (zone === 'west' && mesh.material.name === 'paris:sign_pharmacie' && i === 0) {
          near(sign.x, 112.230, .002);
          near(sign.z, 80.475, .002);
          near(sign.w, 1.936, .002);
        }
      }
    }
    assert.equal(fitted, corners);
  }
});

test('Paris bakery and pharmacy displays remain visible through the full height of the glass', async () => {
  const { scene, shades, file } = await load('west');
  const authored = shades.map(m => m.clone());
  await fitParisAwnings(scene, file);
  // m15-oven, counter, letter-rye and letter-green. Traverse a column through
  // each display, including its upper edge. Count only obstruction by cloth.
  for (const [camera, x, z, before] of [
    [[120.85, 1.41, 156.36], 121.28254, 154.31521, 10],
    [[120.16, .91, 156.5], 121.28254, 154.31521, 7],
    [[119.5243, 1.87456, 157.7929], 121.28254, 154.31521, 10],
    [[69.3663, 1.8736, 201.65226], 69.36852, 207.29769, 9],
  ]) {
    const eye = new Vector3(...camera);
    let blocked = 0;
    for (let j = 0; j < 15; j++) {
      const dir = new Vector3(x, .42 + j * .1, z).sub(eye);
      const ray = new Raycaster(eye, dir.clone().normalize(), 0, dir.length() - .001);
      if (ray.intersectObjects(authored, false).length) blocked++;
      assert.equal(ray.intersectObjects(shades, false).length, 0);
    }
    assert.equal(blocked, before);
  }
});
