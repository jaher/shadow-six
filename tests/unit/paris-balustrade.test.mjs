import { readFileSync } from 'node:fs';
import { Ray, Vector3 } from 'three';
import { test, assert } from './lib.mjs';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { GLTFLoader } from '../../src/engine/glb-gzip.js';
import { gameplayGeometry } from '../../src/engine/gameplay-geometry.js';
import { parisGLBGeometry, applyParisCoplanarPlan } from '../../src/art/m15-paris.js';
import { fitParisBalustrades } from '../../src/art/paris-balustrade.js';

const base = new URL('../../assets/models/buildings/paris/', import.meta.url);
const loader = new GLTFLoader();
loader.register(() => ({ name: 'no-textures', loadTexture: () => Promise.resolve(null) }));

// Probe the actual triangles left in the GLB, independently of the fitted
// vertices. Bucket vertical probes by XZ so this stays linear in city size.
function seated(mesh, probes, sign) {
  const a = new Vector3(), b = a.clone(), c = a.clone(), hit = a.clone();
  const buckets = new Map();
  for (const p of probes) {
    const key = Math.floor(p.x) * 1024 + Math.floor(p.z);
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(new Ray(p.clone().addScaledVector(new Vector3(0, 1, 0), -.09 * sign), new Vector3(0, sign, 0)));
  }
  const ids = mesh.geometry.index.array, pos = mesh.geometry.attributes.position;
  const touched = new Set();
  for (let i = 0; i < ids.length; i += 3) {
    if (pos.getY(ids[i]) !== pos.getY(ids[i + 1]) || pos.getY(ids[i]) !== pos.getY(ids[i + 2])) continue;
    a.fromBufferAttribute(pos, ids[i]).applyMatrix4(mesh.matrixWorld);
    b.fromBufferAttribute(pos, ids[i + 1]).applyMatrix4(mesh.matrixWorld);
    c.fromBufferAttribute(pos, ids[i + 2]).applyMatrix4(mesh.matrixWorld);
    for (let x = Math.floor(Math.min(a.x, b.x, c.x)); x <= Math.max(a.x, b.x, c.x); x++) {
      for (let z = Math.floor(Math.min(a.z, b.z, c.z)); z <= Math.max(a.z, b.z, c.z); z++) {
        const rays = buckets.get(x * 1024 + z);
        if (!rays) continue;
        for (const ray of rays) {
          if (Math.abs(ray.origin.y - a.y) > .08) continue;
          if (ray.intersectTriangle(a, b, c, false, hit)) touched.add(ray);
        }
      }
    }
  }
  assert.equal(touched.size, probes.length, mesh.name + ' has a floating support');
}

test('Paris street balconies seat their posts in the actual rails and slabs without moving measured solids', async () => {
  // Zone, continuous guards, finished posts, corbels, net triangles.
  let material;
  for (const [zone, balconies, posts, brackets, delta] of [
    ['west', 342, 1495, 706, -1808],
    ['central', 366, 1526, 790, -3388],
    ['east', 234, 1002, 603, -3496],
  ]) {
    const file = 'paris_ilots_' + zone + '.glb';
    const { scene } = await loader.parseAsync(readGlbArrayBuffer(new URL(file, base)), '');
    let iron, stone;
    scene.traverse(m => {
      if (!m.isMesh) return;
      parisGLBGeometry(m, file, m.material.name);
      if (m.material.name === 'iron_wrought') iron = m;
      if (m.material.name === 'stone_trim') stone = m;
      m.material.name = 'paris:' + m.material.name;
    });
    const measured = [iron.geometry, stone.geometry];
    await fitParisBalustrades(scene, file);
    assert.equal(scene.getObjectByName('paris:balustrade'), undefined);
    const plan = JSON.parse(readFileSync(new URL('coplanar/' + file + '.json', base), 'utf8'));
    await applyParisCoplanarPlan(scene, file, plan);
    const old = iron.geometry.index.count, before = stone.geometry.attributes.position.clone();
    const size = scene.children.length;
    await fitParisBalustrades(scene, 'paris_ilots_apron_e.glb');
    assert.equal(scene.children.length, size);
    await fitParisBalustrades(scene, file);
    await fitParisBalustrades(scene, file);
    assert.equal(scene.children.length, size + 1);
    const rail = scene.getObjectByName('paris:balustrade');
    assert.equal(rail.userData.clip, false);
    material ??= rail.material;
    assert.equal(rail.material, material);
    assert.equal(rail.material.transparent, false);
    assert.ok(rail.material.alphaTest > .3 && rail.material.map.generateMipmaps);
    assert.equal(gameplayGeometry(iron.geometry), measured[0]);
    assert.equal(gameplayGeometry(stone.geometry), measured[1]);
    assert.notEqual(iron.geometry.index, measured[0].index);
    assert.notEqual(stone.geometry.attributes.position.array, measured[1].attributes.position.array);
    assert.notEqual(stone.geometry.attributes.normal.array, measured[1].attributes.normal.array);

    const { position: p, normal, uv } = rail.geometry.attributes;
    const point = i => new Vector3().fromBufferAttribute(p, i);
    const feet = [], heads = [];
    let ends = 0, seats = 0;
    for (let i = 0; i < p.count; i += 4) {
      const a = point(i);
      const n = point(i + 1).sub(a).cross(point(i + 2).sub(a)).normalize();
      assert.ok(n.dot(new Vector3().fromBufferAttribute(normal, i)) > .98);
    }
    for (let i = 0; i < p.count;) {
      const a = point(i), b = point(i + 1);
      if (uv.getY(i) === 0) {
        if (uv.getX(i + 2) === 2) { // a 1½-repeat side return
          const ridge = point(i + 6), heel = point(i + 5);
          assert.ok(ridge.distanceTo(a) < .0011);
          assert.ok(heel.distanceTo(point(i + 3)) < .0011);
          assert.ok(point(i + 4).y < heel.y - .013);
          assert.ok(point(i + 9).y < heel.y - .013);
          i += 8;
          seats++;
        }
        i += 4;
        continue;
      }
      if (b.y - a.y > .5) {
        feet.push(a.lerp(point(i + 8), .5));
        heads.push(b.lerp(point(i + 9), .5));
      } else ends++;
      i += 16;
    }
    assert.equal(ends, 2 * balconies);
    // Four triangles per angle, still one draw, original rail budget preserved.
    assert.equal((rail.geometry.index.count + iron.geometry.index.count - old) / 3 - 4 * seats, delta);
    assert.equal(seats, { west: 520, central: 648, east: 468 }[zone]);
    assert.equal(feet.length, posts);
    seated(iron, heads, 1);
    seated(stone, feet, -1);

    const stonePos = stone.geometry.attributes.position;
    let affected = 0;
    for (let i = 0; i < stonePos.count; i++) {
      const dy = (stonePos.getY(i) - before.getY(i)) * stone.scale.y;
      if (dy === 0) continue;
      assert.ok([.04, .02, -.025].some(shift => Math.abs(dy - shift) < .0001));
      affected++;
    }
    assert.equal(affected, brackets * 24);
  }
});
