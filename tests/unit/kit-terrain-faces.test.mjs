/**
 * Faces audit stage 2 (terrain lane): the crater kit and the mission ramps face up at the game camera
 * (art/kit-terrain.js). The old crater lathe ran centre → rim and the ramp track was wound so that both faced DOWN
 * (culled: the bowls and tracks were not drawn at all). Also: the crater's floor at grade, its lip irregular, its fading
 * skirt never flush on the ground, the drape. Fix round 1: one surface — the ground the units stand on (the terrain
 * handle's groundY + art/crater-shape.js craterReliefField) is the profile the kit draws; the kit adds nothing to measure.
 */
import * as THREE from 'three';
import { test, assert } from './lib.mjs';
import { buildCraterKit, drapeOnGround, terrainRamp, wornRampTop, CRATER_FLOOR, CRATER_SKIRT_LIFT } from '../../src/art/kit-terrain.js';
import { craterReliefField } from '../../src/art/crater-shape.js';
import { gameplayGeometry } from '../../src/engine/gameplay-geometry.js';

/** Normal y (unnormalised) of triangle t of a geometry (indexed or not). */
function triNy(geo, t) {
  const P = geo.attributes.position, I = geo.index, i0 = I ? I.getX(3 * t) : 3 * t, i1 = I ? I.getX(3 * t + 1) : 3 * t + 1, i2 = I ? I.getX(3 * t + 2) : 3 * t + 2;
  const ux = P.getX(i1) - P.getX(i0), uz = P.getZ(i1) - P.getZ(i0), vx = P.getX(i2) - P.getX(i0), vz = P.getZ(i2) - P.getZ(i0);
  return uz * vx - ux * vz;
}
const tris = (g) => (g.index ? g.index.count : g.attributes.position.count) / 3;
const parts = (kit) => ({ body: kit.children.find((m) => m.name === 'kit:crater' && m.material.vertexColors), skirt: kit.children.find((m) => m.name === 'kit:crater_skirt') });
const CRATERS = [[{ id: 'crater_1', r: 3.5 }, 'temperate'], [{ id: 'crater_3', r: 5 }, 'desert'], [{ id: 'crater_se', r: 1.4 }, 'temperate'], [{ id: 'pit_se', r: 4, variant: 'crater_rocky' }, 'desert']];

test('crater kit: the heightfield and its skirt face up (the old lathe faced down: culled at the game camera)', () => {
  for (const [p, th] of CRATERS) {
    const { body, skirt } = parts(buildCraterKit(p, th));
    const n = body.geometry.userData.craterSheet;
    assert.ok(n > 500, `${p.id}: a sheet of ${n} triangles`);
    for (let t = 0; t < n; t++) assert.ok(triNy(body.geometry, t) > 0, `${p.id}: body triangle ${t} faces up`);
    for (let t = 0; t < tris(skirt.geometry); t++) assert.ok(triNy(skirt.geometry, t) > 0, `${p.id}: skirt triangle ${t} faces up`);
    if (th === 'desert' && !p.variant) {
      const stones = buildCraterKit(p, th).children.filter((m) => m.name === 'kit:crater' && m.material.name === 'dressing:rockOchre');
      assert.ok(stones.length === 1 && tris(stones[0].geometry) > 200, `${p.id}: the desert's stones (ochre rock)`);
    } else assert.ok(tris(body.geometry) > n + 200, `${p.id}: clods merged into the body (${tris(body.geometry) - n} triangles)`);
  }
});

test('crater kit: floor at grade, never flush on the ground, an irregular lip, a skirt that fades out', () => {
  for (const [p, th] of CRATERS) {
    const r = p.r, { body, skirt } = parts(buildCraterKit(p, th));
    const G = body.geometry, P = G.attributes.position, I = G.index, n = G.userData.craterSheet;
    const sheet = new Set(); for (let k = 0; k < 3 * n; k++) sheet.add(I.getX(k));
    const crest = new Map(); // per spoke angle: the highest point
    let floorHi = 0;
    for (const i of sheet) {
      const x = P.getX(i), y = P.getY(i), z = P.getZ(i), d = Math.hypot(x, z);
      assert.ok(y >= 0.012, `${p.id}: body vertex ${i} ${y.toFixed(3)} m over the ground (none flush on it)`);
      if (d < 0.3 * r) floorHi = Math.max(floorHi, y);
      if (d > 1e-6) { const a = Math.round(Math.atan2(z, x) * 1000); crest.set(a, Math.max(crest.get(a) ?? 0, y)); }
    }
    assert.ok(floorHi <= CRATER_FLOOR + 0.03, `${p.id}: the floor at grade (highest ${floorHi.toFixed(3)} m)`);
    const hs = [...crest.values()], mean = hs.reduce((s, v) => s + v, 0) / hs.length, sd = Math.sqrt(hs.reduce((s, v) => s + (v - mean) ** 2, 0) / hs.length);
    assert.ok(mean > 0.15 && mean < 0.5, `${p.id}: a thrown-up lip (${mean.toFixed(2)} m)`);
    assert.ok(sd / mean > 0.12, `${p.id}: the lip wanders in height, not a uniform ring (sd/mean ${(sd / mean).toFixed(2)})`);
    const S = skirt.geometry.attributes.position, C = skirt.geometry.attributes.color;
    assert.equal(C.itemSize, 4, `${p.id}: the skirt has vertex alpha`);
    let zero = 0, one = 0;
    for (let i = 0; i < S.count; i++) {
      assert.ok(S.getY(i) >= CRATER_SKIRT_LIFT - 1e-6, `${p.id}: skirt vertex ${i} over the ground`);
      if (C.getW(i) === 0) zero++; if (C.getW(i) >= 0.999) one++;
    }
    assert.ok(zero > 30 && one > 30, `${p.id}: the skirt runs from opaque (${one}) to clear (${zero})`);
    assert.ok(skirt.material.transparent && !skirt.material.depthWrite && skirt.material.polygonOffset, `${p.id}: the skirt blends, offset forward`);
    assert.ok(body.castShadow && !skirt.castShadow, `${p.id}: the body casts (lip, clods), the skirt does not`);
  }
});

test('crater kit: the ground under it is the drawn profile (craterReliefField), and the kit adds nothing to measure', () => {
  for (const [p0, th] of CRATERS) {
    for (const rot of [0, 0.9]) {
      const p = { ...p0, x: 40, z: 60, rot }, kit = buildCraterKit(p, th), { body } = parts(kit);
      for (const m of kit.children) assert.ok(!gameplayGeometry(m.geometry).attributes?.position, `${p.id}: ${m.name} adds nothing to measure`);
      // the sheet's vertices (kit frame → world: the group turns by −rot, art/props.js placed()) against the field
      const F = craterReliefField([{ type: 'crater', ...p }]), G = body.geometry, P = G.attributes.position, I = G.index, n = G.userData.craterSheet;
      const c = Math.cos(-rot), s = Math.sin(-rot), seen = new Set();
      let worst = 0;
      for (let k = 0; k < 3 * n; k++) {
        const i = I.getX(k); if (seen.has(i)) continue; seen.add(i);
        const lx = P.getX(i), lz = P.getZ(i), wx = p.x + lx * c + lz * s, wz = p.z - lx * s + lz * c;
        worst = Math.max(worst, Math.abs(F.at(wx, wz) - P.getY(i)));
      }
      assert.ok(worst < 2e-3, `${p.id} rot ${rot}: the field is the drawn sheet at its vertices (worst ${worst.toFixed(4)} m)`);
      // and between them: the sheet's own triangles (raycast) against the field, inside the apron
      const mesh = new THREE.Mesh(G.clone(), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
      mesh.geometry.setDrawRange(0, 3 * n); mesh.position.set(p.x, 0, p.z); mesh.rotation.y = -rot; mesh.updateMatrixWorld(true);
      const rc = new THREE.Raycaster(), d = [];
      for (let k = 0; k < 400; k++) {
        const a = k * 2.399, f = 0.95 * Math.sqrt((k + 0.5) / 400), x = p.x + Math.cos(a) * f * p.r, z = p.z + Math.sin(a) * f * p.r;
        rc.set(new THREE.Vector3(x, 10, z), new THREE.Vector3(0, -1, 0));
        const h = rc.intersectObject(mesh, false)[0];
        if (h) d.push(Math.abs(h.point.y - F.at(x, z)));
      }
      d.sort((u, v) => u - v);
      assert.ok(d.length > 380 && d[Math.floor(d.length * 0.95)] < 0.03 && d[d.length - 1] < 0.06,
        `${p.id} rot ${rot}: drawn vs ground between the vertices p95 ${d[Math.floor(d.length * 0.95)]?.toFixed(3)}, max ${d[d.length - 1]?.toFixed(3)} m`);
    }
  }
  assert.equal(craterReliefField([{ type: 'road', x: 1, z: 1 }]), null, 'no craters: no relief');
  const F = craterReliefField([{ type: 'crater', id: 'a', x: 10, z: 10, r: 3 }]);
  assert.equal(F.at(30, 10), 0, 'nothing off the crater');
  assert.ok(F.circles.length === 1 && F.circles[0].R > 3 && F.circles[0].R < 3 * 1.9, `its circle (${F.circles[0].R.toFixed(2)} m)`);
});

test('drapeOnGround: every vertex lifted by the ground under it, normals sheared with the slope, once', () => {
  const kit = buildCraterKit({ id: 'd', r: 3 }, 'temperate'), root = new THREE.Group();
  root.position.set(20, 0, 30); root.rotation.y = 0.7; root.add(kit); root.updateMatrixWorld(true);
  const { body } = parts(kit), y0 = Array.from(body.geometry.attributes.position.array).filter((_, i) => i % 3 === 1);
  const ground = (x, z) => 0.1 * (x - 20) + 0.05 * (z - 30) + 1.5;     // a plane: slope 0.1 along x, 0.05 along z
  assert.ok(drapeOnGround(kit, ground) >= 2);
  const P = body.geometry.attributes.position, N = body.geometry.attributes.normal, v = new THREE.Vector3();
  for (let i = 0; i < P.count; i += 37) {
    v.fromBufferAttribute(P, i).applyMatrix4(body.matrixWorld);
    assert.ok(Math.abs(P.getY(i) - y0[i] - ground(v.x, v.z)) < 1e-4, `vertex ${i} lifted by the ground`);
  }
  // the floor's centre normal: the plane's (−0.1, 1, −0.05) normalised, in world space
  const n = new THREE.Vector3().fromBufferAttribute(N, 0).transformDirection(body.matrixWorld), want = new THREE.Vector3(-0.1, 1, -0.05).normalize();
  assert.ok(n.angleTo(want) < 0.05, `the floor's normal follows the ground (${n.toArray().map((q) => q.toFixed(3))})`);
  const before = Array.from(P.array);
  assert.equal(drapeOnGround(kit, ground), 0, 'a draped kit is left alone');
  assert.deepEqual(Array.from(P.array), before);
});

test('terrainRamp faceUp: the track faces up whichever way the ramp runs (the default winding faces down)', () => {
  const dirs = [[[14, 30, 4], [15, 44, 0]], [[66.2, 17.4, 4], [72, 29, 0]], [[73, 49, 2], [67.5, 64, 0]], [[81, 92, 0], [84.7, 98.4, 3]], [[0, 0, 0], [10, 0, 2]], [[10, 0, 0], [0, 0, 2]], [[0, 10, 0], [0, 0, 2]]];
  for (const [a, b] of dirs) {
    for (const top of ['gravel', 'sand', 'cobble']) {
      const kit = terrainRamp(a, b, 4, { top, faceUp: true, wear: { groundAt: () => 0, drift: top === 'sand' } });
      for (const m of kit.children.filter((c) => /^kit:ramp_(top|skirt)$/.test(c.name) || (top === 'cobble' && c === kit.children[0]))) {
        const g = m.geometry;
        for (let t = 0; t < tris(g); t++) assert.ok(triNy(g, t) > 0, `${top} ${a}→${b}: ${m.name} triangle ${t} faces up`);
      }
      const m = kit.children[0], g = m.geometry;
      if (top === 'cobble') assert.equal(tris(g), 2, 'a textured set keeps its slab (e08)');
      else assert.ok(tris(g) > 500 && m.material.name.startsWith('kit:track:sand') && g.attributes.color, `${top}: a worn track in the plateau's sand (${tris(g)} triangles, ${m.material.name})`);
    }
    const old = terrainRamp(a, b, 4, { top: 'gravel' }).children[0].geometry;
    assert.ok(triNy(old, 0) < 0, `${a}→${b}: without faceUp the track is wound face down (as documented)`);
  }
});

test('wornRampTop: the walked width on the slab, ruts 35–45 % darker, a broken outline, a skirt that fades out', () => {
  const a = [14, 30, 4], b = [15, 44, 0], width = 5, len = Math.hypot(1, 14);
  const { top, skirt, stones } = wornRampTop(a, b, width, { groundAt: () => 0 });
  const P = top.attributes.position;
  const ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len, slab = (x, z) => { const s = (x - a[0]) * ux + (z - a[1]) * uz; return a[2] + (b[2] - a[2]) * (s / len) + 0.03; };
  const across = (x, z) => (x - a[0]) * -uz + (z - a[1]) * ux;
  let onSlab = 0, out = 0, worst = 0;
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), z = P.getZ(i), d = across(x, z);
    if (Math.abs(d) <= width / 2 + 1e-6) { onSlab++; worst = Math.max(worst, Math.abs(P.getY(i) - slab(x, z))); } else { out++; assert.ok(P.getY(i) <= slab(x, z) + 1e-6, `spill vertex ${i} sags, never rises`); }
  }
  assert.ok(worst < 1e-4, `the walked width lies on the slab (worst ${worst})`);
  assert.ok(out > 100, `the verges spill over the walls (${out} vertices outside)`);
  // the ruts: dark tyre lines over the top (their core: a dark tone at alpha a → the earth (1 − 0.65 a) as dark)
  const SC = skirt.attributes.color, SP = skirt.attributes.position, dark = [];
  let clear = 0;
  for (let i = 0; i < SC.count; i++) {
    if (SC.getW(i) === 0) clear++;
    if (SC.getW(i) > 0 && SC.getX(i) < 0.5 && Math.abs(SP.getY(i) - slab(SP.getX(i), SP.getZ(i)) - 0.012) < 1e-3) dark.push(SC.getW(i) * 0.65);
  }
  dark.sort((u, v) => u - v);
  const med = dark[dark.length >> 1];
  assert.ok(dark.length > 200 && med > 0.35 && med < 0.45 && dark[Math.floor(dark.length * 0.05)] > 0.3, `the ruts ${(med * 100).toFixed(0)} % darker (5th pct ${(dark[Math.floor(dark.length * 0.05)] * 100).toFixed(0)} %)`);
  assert.ok(clear > 20 && stones && stones.attributes.position.count > 100, `a skirt fading out (${clear} clear) and stones`);
  const d = wornRampTop([81, 92, 0], [84.7, 98.4, 3.4], 4, { drift: true, groundAt: () => 0 }).top.attributes.position;
  let low = Infinity; for (let i = 0; i < d.count; i++) low = Math.min(low, d.getY(i));
  assert.ok(low < 0.1, `the drift's sides run down to the ground (${low.toFixed(2)})`);
});
