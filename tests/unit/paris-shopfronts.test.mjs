import { readFileSync } from 'node:fs';
import { Box3, Group, Matrix4, Mesh, MeshStandardMaterial, Raycaster, Vector3 } from 'three';
import { test, assert, near } from './lib.mjs';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { GLTFLoader } from '../../src/engine/glb-gzip.js';
import { gameplayGeometry } from '../../src/engine/gameplay-geometry.js';
import { modelTriangles, scanContacts } from '../../tools/art/paris-coplanar-core.mjs';
import { planMeshes } from '../../src/art/coplanar-baked.js';
import { parisGLBGeometry, applyParisCoplanarPlan, mergeParisOverlay } from '../../src/art/m15-paris.js';
import { fitParisAwnings } from '../../src/art/paris-awning.js';
import { fitParisWindows } from '../../src/art/paris-windows.js';
import { fitShopfronts } from '../../src/art/paris-shopfronts.js';

async function city(file) {
  const base = new URL('../../assets/models/buildings/paris/', import.meta.url);
  const loader = new GLTFLoader();
  loader.register(() => ({ name: 'no-textures', loadTexture: () => Promise.resolve(null) }));
  const { scene } = await new Promise((ok, fail) => loader.parse(readGlbArrayBuffer(new URL(file, base)), '', ok, fail));
  scene.traverse(m => { if (m.isMesh) parisGLBGeometry(m, file, m.material.name); });
  const plan = JSON.parse(readFileSync(new URL('coplanar/' + file + '.json', base), 'utf8'));
  await applyParisCoplanarPlan(scene, file, plan);
  await fitParisAwnings(scene, file);
  await fitParisWindows(scene, file);
  return scene;
}

test('Paris shop panels stop beside the openings, pulls meet the door leaf and the existing Marais handle stays single', async () => {
  const brass = new MeshStandardMaterial({ name: 'gold_gilt' });
  for (const [zone, count] of [['west', 147], ['central', 152], ['east', 146], ['apron_e', 0]]) {
    const file = 'paris_ilots_' + zone + '.glb', r = await city(file);
    const before = new Map(), work = new Group(), leaf = new Vector3();
    r.traverse(m => { if (m.isMesh) before.set(m, m.geometry); });
    const bounds = new Box3().setFromObject(r);
    await fitShopfronts(r, file, () => brass, mergeParisOverlay);
    const hardware = r.getObjectByName('paris:shop_hardware');
    assert.equal(hardware?.count ?? 0, count);
    let added = 0, boards = 0, cases = 0, corners = 0;
    for (const [m, original] of before) {
      assert.equal(gameplayGeometry(m.geometry), gameplayGeometry(original));
      const name = m.material.name;
      if (name.startsWith('shop_')) {
        const g = m.geometry, uv = g.attributes.uv;
        // Only plain grain on the backing. The flutes and panels are on separate fitted surfaces.
        for (let i = 0; i < original.attributes.position.count; i++) assert.ok(uv.getY(i) > .59 && uv.getY(i) < .99);
        for (let i = original.attributes.position.count; i < uv.count; i += 4) {
          if (uv.getY(i) > .59) continue;
          near(uv.getY(i), 12 / 512);
          near(uv.getY(i + 2), 292 / 512);
          assert.ok(uv.getX(i) === 8 / 512 || uv.getX(i) === 156 / 512);
        }
        assert.ok(g.index.count / 3 < 9000);
        added += (g.index.count - original.index.count) / 3;
      } else if (name.startsWith('sign_')) {
        const { position: p, uv } = m.geometry.attributes;
        assert.equal(p.count, original.attributes.position.count);
        const trade = ['cafe', 'boucherie', 'boulangerie', 'librairie', 'pharmacie', 'hotel'].indexOf(name.slice(5));
        const a = new Vector3(), b = new Vector3();
        for (let i = 0; i < p.count; i += 6) {
          a.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld);
          b.fromBufferAttribute(p, i + 2).applyMatrix4(m.matrixWorld);
          boards++;
          const w = Math.hypot(b.x - a.x, b.z - a.z);
          const aspect = w / (b.y - a.y);
          assert.ok(aspect > 5.70 && aspect < 13.61);
          for (let j = 0; j < 6; j++) {
            assert.equal(Math.floor(uv.getY(i + j) * 6), trade);
            assert.ok(uv.getX(i + j) > 0 && uv.getX(i + j) < 1);
          }
          assert.ok(uv.getX(i + 1) > uv.getX(i));
          assert.ok(uv.getY(i + 2) < uv.getY(i));
          const old = original.attributes.position;
          const u = new Vector3().fromBufferAttribute(old, i).applyMatrix4(m.matrixWorld);
          const v = new Vector3().fromBufferAttribute(old, i + 1).applyMatrix4(m.matrixWorld);
          const shift = a.clone().lerp(b, .5).sub(u.clone().lerp(v, .5));
          if (Math.abs(shift.dot(v.sub(u).normalize())) > .01) corners++;
          assert.ok(a.y >= 1.985 && b.y - a.y > .239);
          if (a.y < 2.1) assert.ok(b.y <= 2.32);
        }
      } else assert.equal(m.geometry, original);
      if (name === 'glass_shop') cases += m.geometry.attributes.position.count / 6;
      if (name.startsWith('shop_') || name.startsWith('sign_') || name === 'glass_shop' || name === 'wood_oak') work.add(m.clone());
    }
    if (!count) { assert.equal(added, 0); continue; }
    assert.ok(hardware.isInstancedMesh && hardware.userData.clip === false);
    assert.equal(hardware.material, brass);
    assert.equal(boards, count + (zone === 'east' ? 1 : 0));
    assert.equal(corners, { west: 8, central: 10, east: 11 }[zone]);
    assert.equal(cases, { west: 194, central: 171, east: 164 }[zone]);
    // Door fittings are instanced. Budget 24 triangles per mitred sign,
    // 26 per case and sill, and at most 16,500 unique triangles for the
    // remaining shop joinery. Also bound the fully submitted cost.
    assert.ok(added - 24*boards - 26*cases + hardware.geometry.index.count/3 <= 16500);
    assert.ok(added + count * hardware.geometry.index.count / 3 <= 27000);
    // Check the mounted fittings in their actual positions together with the signed walls.
    const M = new Matrix4();
    for (let i = 0; i < count; i++) {
      hardware.getMatrixAt(i, M);
      leaf.setFromMatrixPosition(M);
      assert.ok(bounds.containsPoint(leaf));
      if (zone === 'east') assert.ok(Math.hypot(leaf.x - 434, leaf.z - 72.56) > .25);
      const mounted = new Mesh(hardware.geometry, brass);
      mounted.applyMatrix4(M);
      work.add(mounted);
    }
    assert.equal(scanContacts(modelTriangles(work, planMeshes)).length, 0);

    if (zone === 'west') {
      // Librairie by the spawn, measured from the closed, offset leaf.
      const normal = new Vector3(-.2425, 0, .9701).normalize();
      const beam = (x, y) => {
        const start = new Vector3(106.3736 + normal.z * x, y, 162.4499 - normal.x * x).addScaledVector(normal, .4);
        return new Raycaster(start, normal.clone().negate()).intersectObject(work)[0];
      };
      const pull = beam(-.4425, .893);
      assert.equal(pull.object.material, brass);
      near(.4 - pull.distance, .062, .001);
      assert.equal(beam(0, .245).object.material, brass);
      assert.equal(beam(0, .6).object.material.name, 'shop_navy');
      assert.equal(beam(0, .952).object.material.name, 'shop_navy');
      assert.equal(beam(-2.64, 1.12).object.material.name, 'glass_shop');
    }
  }
});
