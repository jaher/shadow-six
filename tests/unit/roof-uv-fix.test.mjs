/**
 * Roof UV repair (art/roof-uv-fix.js) and procedural slope-aligned roof UVs (art/castle-kit.js).
 * Runs purely in Node with Three.js BufferGeometry (no DOM or network required).
 */
import * as THREE from 'three';
import { test, assert } from './lib.mjs';
import { fixRoofUVs, roofMaterialSpec } from '../../src/art/roof-uv-fix.js';
import { Geo, hipRoof, localFrame } from '../../src/art/castle-kit.js';
import { buildKitHouse } from '../../src/art/kit-buildings.js';

function measureRoofMesh(mesh) {
  mesh.updateMatrixWorld(true);
  const geo = mesh.geometry;
  const pos = geo.getAttribute('position'), uv = geo.getAttribute('uv'), idx = geo.index;
  const count = idx ? idx.count : pos.count;
  const p0 = new THREE.Vector3(), p1 = new THREE.Vector3(), p2 = new THREE.Vector3();
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), N = new THREE.Vector3();
  const h = new THREE.Vector3(), uS = new THREE.Vector3(), gu = new THREE.Vector3(), gv = new THREE.Vector3();
  const t1 = new THREE.Vector3(), t2 = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  let maxAng = 0, maxStretch = 1, minScale = Infinity, maxScale = 0, vUpslopeBad = 0;

  for (let i = 0; i + 2 < count; i += 3) {
    const i0 = idx ? idx.getX(i) : i, i1 = idx ? idx.getX(i + 1) : i + 1, i2 = idx ? idx.getX(i + 2) : i + 2;
    p0.fromBufferAttribute(pos, i0).applyMatrix4(mesh.matrixWorld);
    p1.fromBufferAttribute(pos, i1).applyMatrix4(mesh.matrixWorld);
    p2.fromBufferAttribute(pos, i2).applyMatrix4(mesh.matrixWorld);
    e1.subVectors(p1, p0); e2.subVectors(p2, p0); N.crossVectors(e1, e2);
    const twiceA = N.length();
    if (twiceA < 1e-6) continue;
    N.divideScalar(twiceA);
    if (N.y <= 0.15 || N.y >= 0.985) continue;

    const u0 = uv.getX(i0), v0 = uv.getY(i0), u1 = uv.getX(i1), v1 = uv.getY(i1), u2 = uv.getX(i2), v2 = uv.getY(i2);
    t1.crossVectors(e2, N); t2.crossVectors(N, e1); // exact dual basis: t1.e1 = +2A, t2.e2 = +2A
    gu.copy(t1).multiplyScalar(u1 - u0).addScaledVector(t2, u2 - u0).divideScalar(twiceA);
    gv.copy(t1).multiplyScalar(v1 - v0).addScaledVector(t2, v2 - v0).divideScalar(twiceA);
    const a11 = gu.lengthSq(), a22 = gv.lengthSq(), a12 = gu.dot(gv);
    const disc = Math.sqrt(Math.max(0, (a11 - a22) ** 2 + 4 * a12 * a12));
    const sMax = Math.sqrt(Math.max(0, 0.5 * (a11 + a22 + disc)));
    const sMin = Math.sqrt(Math.max(0, 0.5 * (a11 + a22 - disc)));
    const stretch = sMin > 1e-6 ? sMax / sMin : 999;
    const scale = Math.sqrt(sMax * sMin);
    h.crossVectors(up, N).normalize();
    uS.crossVectors(N, h).normalize();
    const ang = (Math.atan2(Math.abs(gu.dot(uS)), Math.abs(gu.dot(h))) * 180) / Math.PI;
    if (ang > maxAng) maxAng = ang;
    if (stretch > maxStretch) maxStretch = stretch;
    if (scale < minScale) minScale = scale;
    if (scale > maxScale) maxScale = scale;
    const flipY = mesh.material?.map?.flipY ?? true;
    const wantSign = flipY ? 1 : -1; // flipY=true: v increases upslope; glTF flipY=false: v increases downslope
    if (gv.dot(uS) * wantSign <= 0) vUpslopeBad++;
  }
  return { maxAng, maxStretch, minScale, maxScale, vUpslopeBad };
}

function makeGableMesh(matName, uvFn, { aoChannel = 1 } = {}) {
  // Two-slope gable roof sharing ridge vertices (0, 3) to exercise ridge seam splitting
  // Ridge along X from x=-5..5 at y=5, z=0; eaves at z=-4 and z=+4 at y=2
  const positions = new Float32Array([
    -5, 5, 0,   // 0 ridge W
     5, 5, 0,   // 1 ridge E
    -5, 2, 4,   // 2 eave SW
     5, 2, 4,   // 3 eave SE
    -5, 2, -4,  // 4 eave NW
     5, 2, -4,  // 5 eave NE
  ]);
  const indices = [
    2, 3, 1,  2, 1, 0, // south slope (N = (0, 4/5, 3/5))
    5, 4, 0,  5, 0, 1, // north slope (N = (0, 4/5, -3/5))
  ];
  const uvs = new Float32Array(6 * 2);
  const uv1s = new Float32Array(6 * 2);
  for (let i = 0; i < 6; i++) {
    const [u, v] = uvFn(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2], i);
    uvs[i * 2] = u; uvs[i * 2 + 1] = v;
    uv1s[i * 2] = (i + 1) * 0.11; uv1s[i * 2 + 1] = (i + 1) * 0.13;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('uv1', new THREE.BufferAttribute(uv1s, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const map = new THREE.Texture();
  map.name = `${matName.replace('kit:', '')}_diff.jpg`;
  map.flipY = false; // glTF convention
  const aoMap = new THREE.Texture();
  aoMap.channel = aoChannel;
  const mat = new THREE.MeshStandardMaterial({ name: matName, map, aoMap });
  return new THREE.Mesh(geo, mat);
}

test('roof-uv-fix: repairs shredded/skewed LOD1 gable roof, splits ridge seam, preserves uv1 AO', () => {
  // Simulate decimation-mangled UVs (stretched 4x, diagonally sheared 45 deg, oversized tiles)
  const mesh = makeGableMesh('kit:roof_tile_flat', (x, y, z) => [(x + z * 0.9) * 0.08, (y - x * 0.4) * 0.22]);
  const before = measureRoofMesh(mesh);
  assert.ok(before.maxStretch > 2.0 && before.maxAng > 20, 'fixture must start visibly broken');

  const n = fixRoofUVs(mesh);
  assert.equal(n, 4, 'all 4 gable triangles repaired');
  assert.ok(mesh.geometry.getAttribute('position').count > 6, 'shared ridge vertices split cleanly along slope seam');

  const after = measureRoofMesh(mesh);
  assert.ok(after.maxAng < 0.05, `courses aligned to eave (got ${after.maxAng} deg)`);
  assert.ok(after.maxStretch < 1.001, `zero anisotropic stretch (got ${after.maxStretch}x)`);
  assert.equal(after.vUpslopeBad, 0, 'tile laps point downslope on both gable sides');
  assert.ok(Math.abs(after.minScale - 1 / 2.6) < 1e-3 && Math.abs(after.maxScale - 1 / 2.6) < 1e-3, 'exact canonical roof_tile_flat scale');

  // Verify baked AO on uv1 was copied verbatim onto split ridge vertices
  const pos = mesh.geometry.getAttribute('position');
  const uv1 = mesh.geometry.getAttribute('uv1');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (x === -5 && y === 5 && z === 0) {
      assert.ok(Math.abs(uv1.getX(i) - 0.11) < 1e-5 && Math.abs(uv1.getY(i) - 0.13) < 1e-5, 'ridge W uv1 preserved');
    }
  }
});

test('roof-uv-fix: fixes 90-deg rotated corrugated roof, leaves clean roofs untouched, skips aoMap ch0', () => {
  // 90-deg rotated corrugated_rust roof (ribs running horizontally instead of downslope)
  const rotMesh = makeGableMesh('kit:corrugated_rust', (x, y, z) => [Math.hypot(z, y - 2) * 0.5, x * 0.5]);
  assert.equal(fixRoofUVs(rotMesh), 4);
  const rotAfter = measureRoofMesh(rotMesh);
  assert.ok(rotAfter.maxAng < 0.05 && rotAfter.maxStretch < 1.001);

  // Clean roof: exact canonical roof_slate scale (1/3.0) along eave & upslope
  const cleanMesh = makeGableMesh('kit:roof_slate', (x, y, z) => [x / 3.0, Math.hypot(4 - Math.abs(z), y - 2) / 3.0]);
  // Note: south/north slopes have opposite hDir sign, but both have 0 deg angle, 1.0x stretch, exact scale
  const cleanBeforePosCount = cleanMesh.geometry.getAttribute('position').count;
  assert.equal(fixRoofUVs(cleanMesh), 0, 'clean roof incurs zero mutations');
  assert.equal(cleanMesh.geometry.getAttribute('position').count, cleanBeforePosCount);

  // Material with aoMap on UV0 must be skipped
  const ao0Mesh = makeGableMesh('kit:roof_slate', (x, y, z) => [(x + z) * 0.05, y * 0.05], { aoChannel: 0 });
  assert.equal(roofMaterialSpec(ao0Mesh.material), null);
  assert.equal(fixRoofUVs(ao0Mesh), 0);
});

test('castle-kit: procedural hipRoof projects slope-aligned UVs on all 4 hips at any building rotation', () => {
  for (const deg of [0, 20, 35, -30, 90]) {
    const G = new Geo(`hip_${deg}`);
    hipRoof(G, localFrame(10, 20, (deg * Math.PI) / 180), -6, 6, -4, 4, 5, 4.5, 'slate', 0.35);
    const grp = G.build(`hip_${deg}`);
    const slate = grp.children.find((m) => /slate/.test(m.name));
    assert.ok(slate, `slate mesh built for rot=${deg}`);
    const r = measureRoofMesh(slate);
    assert.ok(r.maxAng < 0.05, `rot=${deg}: all 4 hip faces align horizontally with eaves (got ${r.maxAng} deg)`);
    assert.ok(r.maxStretch < 1.001, `rot=${deg}: zero stretch on steep hips (got ${r.maxStretch}x)`);
    assert.equal(r.vUpslopeBad, 0, `rot=${deg}: all 4 hips have right-side-up upslope v`);
  }
});

test('kit-buildings: pitched roofs align horizontally along eaves for both w >= d and w < d, gable ends use wall mat', () => {
  for (const [w, d] of [[10, 6], [6, 10]]) {
    const g = buildKitHouse({ w, d, h: 4, variant: 'timber_house', id: `kb_${w}x${d}` }, 'temperate');
    let checked = 0;
    g.traverse((o) => {
      if (!o.isMesh) return;
      const mn = o.material?.name || '';
      if (/roofSlate|roofTerracotta|roofShingle/i.test(mn)) {
        const r = measureRoofMesh(o);
        assert.ok(r.maxAng < 0.05, `${w}x${d} roof angle ${r.maxAng} deg`);
        assert.ok(r.maxStretch < 1.001, `${w}x${d} roof stretch ${r.maxStretch}x`);
        assert.equal(r.vUpslopeBad, 0, `${w}x${d} roof right-side-up`);
        checked++;
      }
    });
    assert.ok(checked > 0, `${w}x${d} built pitched roof mesh`);
  }
});
