/**
 * Z-fighting detector core (tools/art/zfight-core.mjs, CLI tools/art/zfight.mjs). User: "Make sure there is no
 * z-fighting in the geometry". Tiny synthetic scenes with negative controls:
 *   two coplanar overlapping quads → flagged (a); the same quads a resolvable distance apart → not flagged;
 *   a ground disc flush on a sloped terrain patch → flagged (c); the same with polygonOffset, with polygonOffset +
 *   depthWrite:false + renderOrder, or lifted → not flagged; depthWrite:false + renderOrder alone still fights the
 *   terrain (the decal is depth-TESTED against it) → flagged; doubled faces in one geometry → flagged (b);
 *   two coplanar ground layers → flagged (d), the same pair drawn depthWrite:false in renderOrder → not flagged;
 *   the image rules: a speckle cluster stays, a one-pixel intersection line goes;
 *   texture identity (user: "No two coplanar surfaces with different texture"): one material + the same UVs → same
 *   texture (excluded), and so are two material objects with an equal look; other maps, UVs, shader uniforms or shader
 *   attributes → different; --compare: added / removed pairs by mission + sides + position (identical runs: none);
 *   the confirmation plan: the default camera first, then zoom 2 from at most 3 yaws, zoom 4 only on request.
 */
import * as THREE from 'three';
import { test, assert } from './lib.mjs';
import {
  depthModel, collectSurfaces, gatherTriangles, buildBVH, coplanarScan, coplanarFindings, terrainHeight, terrainScan,
  terrainFindings, makeVisibility, materialState, canFight, pairBand, flickerClusters, unexplainedInto, matchAllow, namesOf,
  pairTexture, sameTexture, materialLook, comparePairs, countedPairs, pairIdentity, confirmPasses,
} from '../../tools/art/zfight-core.mjs';

// the game camera (engine/camera.js): ortho, near 1, far 700, 24-bit depth, yaw 15 / pitch 40, zoom 1 and 2
const model = () => depthModel({ near: 1, far: 700, depthFormat: 'd24', zMax: 300, zooms: [1, 2], yaws: [15, 0, 45] });

function quad(w, d, mat, { x = 0, y = 0, z = 0, flipDiag = false, rot = 0, name = 'quad' } = {}) {
  const g = new THREE.PlaneGeometry(w, d, 1, 1).rotateX(-Math.PI / 2);
  if (flipDiag) g.setIndex([0, 2, 3, 0, 3, 1]); // the other diagonal: different triangles, same plane
  const m = new THREE.Mesh(g, mat);
  m.position.set(x, y, z); m.rotation.y = rot; m.name = name;
  return m;
}

/** Run the geometric kinds a / b / d on a scene: findings list. */
function scanScene(scene) {
  const M = model();
  const recs = collectSurfaces(scene);
  const surf = recs.filter((r) => r.cls === 'surface');
  const T = gatherTriangles(surf);
  const B = buildBVH(T);
  const terr = recs.filter((r) => r.cls === 'terrain');
  let TB = null, TT = null;
  if (terr.length) { TT = gatherTriangles(terr); TB = buildBVH(TT); }
  const vis = makeVisibility(B, T, TB, M);
  const raw = coplanarScan(T, B, M, { minPx: 0.05 });
  const out = coplanarFindings(T, raw, M, vis).filter((f) => f.visible && f.px >= 1);
  if (TB) {
    const H = terrainHeight(TB);
    // (d: a coplanar pair lying on the terrain)
    for (const f of out) { const h = H(f.point.x, f.point.z); if (h != null && Math.abs(f.point.y - h) < 0.1) f.kind = 'd'; }
    const samples = terrainScan(T, H, TT.mats[0], M, {});
    out.push(...terrainFindings(T, samples, M, vis).filter((f) => f.visible && f.px >= 1));
  }
  return out;
}

/** A sloped terrain patch (named like the game's terrain mesh) and its height function. */
function slopedTerrain() {
  const g = new THREE.PlaneGeometry(20, 20, 20, 20).rotateX(-Math.PI / 2);
  const P = g.attributes.position;
  const hy = (x, z) => 0.12 * x + 0.05 * z + 2;
  for (let i = 0; i < P.count; i++) P.setY(i, hy(P.getX(i), P.getZ(i)));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ name: 'terrain' }));
  m.name = 'terrainB';
  return { mesh: m, hy };
}

/** A disc draped on the terrain at its own vertices (its triangles are not the terrain's). */
function disc(hy, mat, { r = 1.5, x = 1.3, z = -0.7, lift = 0 } = {}) {
  const g = new THREE.CircleGeometry(r, 20).rotateX(-Math.PI / 2);
  const P = g.attributes.position;
  for (let i = 0; i < P.count; i++) P.setY(i, hy(P.getX(i) + x, P.getZ(i) + z) + lift);
  const m = new THREE.Mesh(g, mat);
  m.position.set(x, 0, z); m.name = 'threshing_floor';
  return m;
}

const std = (name, o = {}) => new THREE.MeshStandardMaterial({ name, ...o });

test('depth model: game camera numbers (ortho 1–700 m, 24-bit)', () => {
  const M = model();
  assert.ok(Math.abs(M.qDepth - 699 / 2 ** 24) < 1e-12, 'one 24-bit step over 699 m');
  const g = [0, 1, 0], f = M.frames[0];
  const e1 = M.eps(g, f, M.zooms[0]), e2 = M.eps(g, f, M.zooms[1]);
  assert.ok(e1 > 5e-5 && e1 < 2e-3, `ground noise at zoom 1 in a sane range: ${e1}`);
  assert.ok(e2 < e1, 'closer zoom: smaller depth slope per pixel, less noise');
  // polygonOffset -1/-2 on the ground pulls ~1 slope-pixel: centimetres at zoom 1
  const pull = M.pull({ po: [-1, -2] }, M.slope(g, f, M.zooms[0]));
  assert.ok(pull > 0.02 && pull < 0.04, `pull ${pull}`);
});

test('draw order: depthWrite:false drawn first never fights; transparent after opaque', () => {
  const op = materialState(std('o')), dec = materialState(new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
  assert.equal(canFight(op, dec), true, 'a decal drawn after an opaque surface is depth-tested against it');
  const d1 = { ...dec, ro: 1 }, d2 = { ...dec, ro: 2 };
  assert.equal(canFight(d1, d2), false, 'two depthWrite:false layers in renderOrder: the later one always draws over');
  const o1 = { ...op, ro: 0 }, o2 = { ...materialState(std('p')), dw: false, tr: false, ro: -1 };
  assert.equal(canFight(o1, o2), false, 'drawn first without writing depth');
});

test('a: two coplanar overlapping quads of two meshes → flagged', () => {
  const s = new THREE.Scene();
  s.add(quad(4, 3, std('roof_a'), { x: 0, y: 3, z: 0, name: 'slab_a' }));
  s.add(quad(4, 3, std('roof_b'), { x: 1.5, y: 3, z: 0.5, flipDiag: true, name: 'slab_b' }));
  const f = scanScene(s);
  assert.equal(f.length, 1, JSON.stringify(f));
  assert.equal(f[0].kind, 'a');
  assert.ok(f[0].area > 4 && f[0].px > 1000, `overlap ${f[0].area} m², ${f[0].px} px²`);
  assert.ok([f[0].a.item, f[0].b.item].sort().join() === 'slab_a,slab_b', 'names both meshes');
});

test('a (negative): the same quads 5 mm apart, and 1.5 mm apart → not flagged', () => {
  for (const dy of [0.005, 0.0015]) {
    const s = new THREE.Scene();
    s.add(quad(4, 3, std('roof_a'), { y: 3, name: 'slab_a' }));
    s.add(quad(4, 3, std('roof_b'), { x: 1.5, y: 3 + dy, z: 0.5, flipDiag: true, name: 'slab_b' }));
    const f = scanScene(s);
    assert.equal(f.length, 0, `${dy} m apart: ${JSON.stringify(f)}`);
  }
});

test('a: a crossing at 0.05° fights in a band along the line; at 10° it is only an edge', () => {
  for (const [deg, want] of [[0.05, 1], [10, 0]]) {
    const s = new THREE.Scene();
    s.add(quad(6, 6, std('a'), { y: 1, name: 'floor' }));
    const q = quad(6, 6, std('b'), { y: 1, name: 'tilted' });
    q.rotation.z = (deg * Math.PI) / 180;
    s.add(q);
    const f = scanScene(s);
    assert.equal(f.length, want, `${deg}°: ${JSON.stringify(f.map((x) => [x.kind, x.px]))}`);
  }
});

test('a: hidden under another slab (not seen from the camera) → not flagged', () => {
  const s = new THREE.Scene();
  s.add(quad(2, 2, std('a'), { y: 1, name: 'lower_a' }));
  s.add(quad(2, 2, std('b'), { y: 1, x: 0.4, flipDiag: true, name: 'lower_b' }));
  const lid = new THREE.Mesh(new THREE.BoxGeometry(60, 0.2, 60), std('lid')); lid.position.y = 1.5; lid.name = 'lid';
  s.add(lid);
  assert.equal(scanScene(s).length, 0);
});

test('b: doubled faces in one geometry → flagged', () => {
  const a = new THREE.PlaneGeometry(2, 2, 1, 1).rotateX(-Math.PI / 2).toNonIndexed();
  const b = new THREE.PlaneGeometry(2, 2, 1, 1).rotateX(-Math.PI / 2);
  b.setIndex([0, 2, 3, 0, 3, 1]);
  const b2 = b.toNonIndexed();
  const P = new Float32Array([...a.attributes.position.array, ...b2.attributes.position.array]);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3));
  const m = new THREE.Mesh(g, std('plaster')); m.name = 'kit_merged'; m.position.y = 0.4;
  const s = new THREE.Scene(); s.add(m);
  const f = scanScene(s);
  assert.equal(f.length, 1, JSON.stringify(f));
  assert.equal(f[0].kind, 'b');
  assert.equal(f[0].a.item, 'kit_merged');
});

test('c: a disc flush on a sloped terrain patch → flagged', () => {
  const { mesh, hy } = slopedTerrain();
  const s = new THREE.Scene(); s.add(mesh); s.add(disc(hy, std('floor_stone')));
  const f = scanScene(s);
  assert.equal(f.length, 1, JSON.stringify(f));
  assert.equal(f[0].kind, 'c');
  assert.ok(f[0].px > 1000, `${f[0].px} px²`);
  assert.ok(f[0].fix.liftMm > 0 && f[0].fix.polygonOffsetFactor <= -1, JSON.stringify(f[0].fix));
});

test('c (negative): with polygonOffset, polygonOffset + depthWrite:false + renderOrder, or a 3 cm lift → not flagged', () => {
  const { hy } = slopedTerrain();
  const cases = {
    polygonOffset: () => disc(hy, std('floor', { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 })),
    'polygonOffset+depthWrite:false+renderOrder': () => {
      const d = disc(hy, new THREE.MeshStandardMaterial({ name: 'decal', transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }));
      d.renderOrder = 1;
      return d;
    },
    lift: () => disc(hy, std('floor'), { lift: 0.03 }),
  };
  for (const [k, mk] of Object.entries(cases)) {
    const s = new THREE.Scene(); s.add(slopedTerrain().mesh); s.add(mk());
    const f = scanScene(s);
    assert.equal(f.length, 0, `${k}: ${JSON.stringify(f)}`);
  }
});

test('c: a card crossing the terrain (a stem rooted in the ground) or a 6° toe is an intersection; a face within 4° fights in a band', () => {
  const { mesh, hy } = slopedTerrain();
  // a 1 × 1 m card through the terrain at 60° from level (its centre on the ground): within the noise only along the line
  const card = (deg, name) => {
    const g = new THREE.PlaneGeometry(1, 1, 1, 1).rotateX(-Math.PI / 2).rotateZ((deg * Math.PI) / 180);
    const m = new THREE.Mesh(g, std(name, { side: THREE.DoubleSide })); m.position.set(1.3, hy(1.3, -0.7), -0.7); m.name = name;
    return m;
  };
  const s = new THREE.Scene(); s.add(mesh); s.add(card(60, 'sprig'));
  assert.equal(scanScene(s).length, 0, 'a steep crossing: a line, no flush area');
  // a strip 2° off the terrain: flagged, but only its band — far less than the same strip lying flush; 6° (a ballast
  // toe): beyond the 4° that makes two faces near-coplanar for kinds a / b
  const toe = (tilt) => {
    const g = new THREE.PlaneGeometry(2, 1, 8, 4).rotateX(-Math.PI / 2);
    const P = g.attributes.position;
    for (let i = 0; i < P.count; i++) { const x = P.getX(i) + 1.3, z = P.getZ(i) - 0.7; P.setXYZ(i, x, hy(x, z) + Math.tan((tilt * Math.PI) / 180) * (x - 1.3), z); }
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, std('ballast')); m.name = 'toe'; return m;
  };
  const px = (tilt) => { const s2 = new THREE.Scene(); s2.add(slopedTerrain().mesh); s2.add(toe(tilt)); return scanScene(s2).reduce((a, f) => a + f.px, 0); };
  const flush = px(0), shallow = px(2), steep = px(6);
  assert.ok(flush > 1000, `flush strip ${flush} px²`);
  assert.ok(shallow > 0 && shallow < flush / 20, `2° (near-coplanar): its band only (${shallow} px² vs ${flush})`);
  assert.equal(steep, 0, 'a 6° toe crosses the terrain: an intersection, as kinds a / b judge 6°');
});

test('c: depthWrite:false + renderOrder alone does not resolve a decal flush on the terrain → flagged', () => {
  const { mesh, hy } = slopedTerrain();
  const d = disc(hy, new THREE.MeshStandardMaterial({ name: 'decal', transparent: true, depthWrite: false })); d.renderOrder = 1;
  const s = new THREE.Scene(); s.add(mesh); s.add(d);
  const f = scanScene(s);
  assert.equal(f.length, 1);
  assert.equal(f[0].kind, 'c');
});

test('d: two coplanar ground layers → flagged; drawn depthWrite:false in renderOrder → not flagged', () => {
  const { mesh, hy } = slopedTerrain();
  const mk = (mat, x, ro) => { const d = disc(hy, mat, { x, lift: 0.04 }); d.renderOrder = ro; d.name = `patch_${x}`; return d; };
  const s = new THREE.Scene(); s.add(mesh); s.add(mk(std('dirt'), 0, 0)); s.add(mk(std('gravel'), 1.2, 0));
  const f = scanScene(s);
  assert.equal(f.length, 1, JSON.stringify(f));
  assert.equal(f[0].kind, 'd');
  const dec = (n) => new THREE.MeshStandardMaterial({ name: n, transparent: true, depthWrite: false });
  const s2 = new THREE.Scene(); const t2 = slopedTerrain().mesh; s2.add(t2); s2.add(mk(dec('dirt'), 0, 1)); s2.add(mk(dec('gravel'), 1.2, 2));
  assert.equal(scanScene(s2).length, 0);
});

test('pairBand: exact coplanar overlap area and a polygonOffset that resolves it', () => {
  const M = model();
  const t1 = [0, 0, 0, 1, 0, 0, 0, 0, -1], t2 = [0, 0, 0, 1, 0, 0, 0, 0, -1];
  const n = [0, 1, 0];
  const S = materialState(std('a'));
  const r = pairBand(t1, t2, n, S, S, M);
  assert.ok(r && Math.abs(r.area - 0.5) < 1e-9, 'whole triangle fights');
  const P = materialState(std('b', { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
  assert.equal(pairBand(t1, t2, n, S, P, M), null, 'factor -1 pulls the second one clear at every zoom/yaw');
});

test('image rules: a speckle cluster survives the density filter, a one-pixel line does not', () => {
  const w = 64, h = 48, m = new Uint8Array(w * h);
  for (let x = 2; x < 60; x++) m[10 * w + x] = 1; // an intersection line
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let y = 25; y < 40; y++) for (let x = 20; x < 40; x++) if (rnd() < 0.4) m[y * w + x] = 1; // speckle
  const cl = flickerClusters(m, w, h, { r: 3, min: 8, minN: 6 });
  assert.equal(cl.length, 1, JSON.stringify(cl.map((c) => [c.n, c.cx, c.cy])));
  assert.ok(cl[0].cy > 24 && cl[0].cy < 40);
});

test('image rules: a sub-pixel shift of an edge is explained; a flat area flipping colour is not', () => {
  const w = 16, h = 8, base = new Uint8Array(w * h * 3), jit = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = x < 8 ? 40 : 200; for (let c = 0; c < 3; c++) { base[(y * w + x) * 3 + c] = v; jit[(y * w + x) * 3 + c] = x === 8 ? 120 : v; } }
  const m1 = new Uint8Array(w * h);
  assert.equal(unexplainedInto(base, jit, w, h, 8, m1), 0, 'edge moved by half a pixel');
  jit[(4 * w + 3) * 3] = 200; jit[(4 * w + 3) * 3 + 1] = 200;
  const m2 = new Uint8Array(w * h);
  assert.equal(unexplainedInto(base, jit, w, h, 8, m2), 1, 'a dark pixel turning light in a flat dark area');
});

test('allow-list: by item / material with wildcards, near a point', () => {
  const f = { kind: 'c', a: { id: 'props/x', item: 'prop:hut:h1', mesh: 'floor', mat: 'kit:stone' }, b: { id: 'terrain', item: 'terrain' }, point: { x: 10, y: 0, z: 5 } };
  assert.ok(matchAllow([{ mission: 'e01', a: 'prop:hut:*', b: 'terrain', reason: 'r' }], 'e01', f));
  assert.equal(matchAllow([{ mission: 'e01', a: 'prop:hut:*', b: 'terrain' }], 'e01', f), null, 'no reason, no match');
  assert.equal(matchAllow([{ a: 'kit:stone', near: [40, 40], reason: 'r' }], 'e01', f), null, 'elsewhere');
  assert.ok(matchAllow([{ a: 'kit:stone', near: [11, 6], reason: 'r' }], 'e01', f));
});

test('names: the placed item, its named part and the mesh from a scene path', () => {
  const n = namesOf('props/prop:house:st_admin/fit/(-)/building:house_timber_c_snow:st_admin/lod0/main/(-)/mesh_0_2');
  assert.equal(n.item, 'prop:house:st_admin');
  assert.equal(n.part, 'building:house_timber_c_snow:st_admin');
  assert.equal(n.mesh, 'mesh_0_2');
  assert.equal(namesOf('terrain:ground/terrainB/terrainB:chunk').item, 'terrainB');
});

// ------------------------------------------------------------------ texture identity, compare, confirmation plan

/** Coplanar findings of a scene with their texture identity (zfight-core pairTexture / sameTexture). */
function texScan(scene) {
  const M = model();
  const surf = collectSurfaces(scene).filter((r) => r.cls === 'surface');
  const T = gatherTriangles(surf), B = buildBVH(T);
  const raw = coplanarScan(T, B, M, { minPx: 0.05 });
  return coplanarFindings(T, raw, M, null, { tex: (grp) => pairTexture(T, grp, { looks: new Map() }) });
}
const tex256 = () => { const t = new THREE.DataTexture(new Uint8Array(256 * 256 * 4), 256, 256); t.needsUpdate = true; return t; };

test('texture identity: one material, the same UVs at the overlap → same texture (excluded); shifted UVs → different', () => {
  const mat = std('plaster', { map: tex256() });
  const s = new THREE.Scene();
  s.add(quad(4, 4, mat, { y: 1, name: 'a' }));
  s.add(quad(4, 4, mat, { y: 1, flipDiag: true, name: 'b' })); // the same quad, the other diagonal: identical UVs everywhere
  const f = texScan(s);
  assert.equal(f.length, 1, JSON.stringify(f.map((x) => x.kind)));
  assert.ok(f[0].tex.checked > 0 && f[0].tex.sameMat && f[0].tex.uvMax < 1e-6, JSON.stringify(f[0].tex));
  assert.equal(f[0].sameTexture, true, 'same material, same texels: renders identically (negative control)');
  const s2 = new THREE.Scene();
  s2.add(quad(4, 4, mat, { y: 1, name: 'a' }));
  s2.add(quad(4, 4, mat, { y: 1, x: 0.3, flipDiag: true, name: 'b' })); // 0.3 m over 4 m = 0.075 uv: 19 texels
  const g = texScan(s2);
  assert.equal(g.length, 1);
  assert.ok(g[0].tex.uvMax > 0.05, JSON.stringify(g[0].tex));
  assert.equal(g[0].sameTexture, false, 'the same material laid with other UVs: two textures in one plane');
});

test('texture identity: a flat-colour material (no texture) is one texture whatever its UVs; with a map the UVs count', () => {
  const s = new THREE.Scene(), flat = std('iron', { color: 0x1d1e20 });
  s.add(quad(4, 4, flat, { y: 1, name: 'a' }));
  s.add(quad(4, 4, flat, { y: 1, x: 0.3, flipDiag: true, name: 'b' }));
  const f = texScan(s);
  assert.equal(f.length, 1);
  assert.equal(f[0].sameTexture, true, JSON.stringify(f[0].tex));
});

test('texture identity: two material objects with an equal look are one texture; another map, uniform or attribute is not', () => {
  const map = tex256();
  const pair = (ma, mb, patch = null) => {
    const s = new THREE.Scene();
    const a = quad(4, 4, ma, { y: 1, name: 'a' }), b = quad(4, 4, mb, { y: 1, flipDiag: true, name: 'b' });
    if (patch) patch(a, b);
    s.add(a, b);
    const f = texScan(s);
    assert.equal(f.length, 1);
    return f[0];
  };
  assert.equal(pair(std('x', { map, color: 0x808080 }), std('y', { map, color: 0x808080 })).sameTexture, true, 'equal looks (only the names differ)');
  assert.equal(pair(std('x', { map }), std('x', { map: tex256() })).sameTexture, false, 'another image');
  assert.equal(pair(std('x', { map, color: 0x808080 }), std('x', { map, color: 0x807f80 })).sameTexture, false, 'another colour');
  // injected shader code with its own uniforms (the pavement's userData.pavement): compared by value
  const withU = (tint) => { const m = std('pavement:setts'); m.userData.pavement = { uPvTint: { value: new THREE.Color(tint) }, tPvDiff: { value: map } }; return m; };
  assert.equal(pair(withU(0xffffff), withU(0xffffff)).sameTexture, true, 'equal uniforms');
  assert.equal(pair(withU(0xffffff), withU(0xeeeeee)).sameTexture, false, 'another tint uniform: another look');
  // a custom shader attribute (road-space coordinates) that differs at the overlap
  const aPave = (g, k) => { const n = g.attributes.position.count; g.setAttribute('aPave', new THREE.Float32BufferAttribute(new Float32Array(n * 4).map((_, i) => (i % 4 === 0 ? k : 0)), 4)); };
  const m1 = withU(0xffffff);
  assert.equal(pair(m1, m1, (a, b) => { aPave(a.geometry, 0); aPave(b.geometry, 0); }).sameTexture, true, 'the same attribute values');
  const f = pair(m1, m1, (a, b) => { aPave(a.geometry, 0); aPave(b.geometry, 2.5); });
  assert.equal(f.sameTexture, false, 'the road-space coordinate differs: another pattern');
  assert.ok(f.tex.attrDiff.includes('aPave'), JSON.stringify(f.tex));
  assert.ok(materialLook(withU(0xffffff)).includes('uPvTint'), 'the look includes the injected uniforms');
});

test('sameTexture: unknown or unchecked counts as different; a world-projected texture ignores UVs', () => {
  assert.equal(sameTexture(null), false);
  assert.equal(sameTexture({ checked: 0 }), false);
  assert.equal(sameTexture({ checked: 3, sameLook: true, wp: true, uvMax: 0.4, colMax: 0, nrmMaxDeg: 0, attrDiff: [] }), true);
  assert.equal(sameTexture({ checked: 3, sameLook: true, uvMax: 0.002, texel: 1 / 256, colMax: 0, nrmMaxDeg: 0, attrDiff: [] }), true, 'within a texel');
  assert.equal(sameTexture({ checked: 3, sameLook: true, uvMax: 0, texel: 0, colMax: 0, nrmMaxDeg: 5, attrDiff: [] }), false, 'other shading normals');
});

test('compare: added / removed pairs by mission + sides + position; identical runs add none (negative control)', () => {
  const side = (id, mat) => ({ id, item: id, mat });
  const P = (kind, a, b, x, z, extra = {}) => ({ mission: 'm13', kind, a, b, point: { x, y: 0.035, z }, px: 100, ...extra });
  const belg = side('pavement/(-)', 'pavement:belgian'), setts = side('pavement/(-)', 'pavement:setts'), asph = side('pavement/(-)', 'pavement:asphalt');
  const base = [P('d', belg, setts, 37.3, 108.8), P('d', belg, asph, 70.7, 82.2), P('e', belg, setts, 10, 10)];
  const same = comparePairs(base, base.map((p) => ({ ...p })));
  assert.equal(same.added.length, 0); assert.equal(same.removed.length, 0); assert.equal(same.kept, 3);
  // the branch: the first pair 0.4 m off (sides swapped), the second fixed, a new one, the kind e cluster moved 2 m
  const cur = [P('d', setts, belg, 37.7, 108.8), P('a', asph, setts, 5, 5), P('e', setts, belg, 12, 10)];
  const r = comparePairs(base, cur);
  assert.equal(r.kept, 2, JSON.stringify(r));
  assert.deepEqual(r.added.map((p) => p.point.x), [5]);
  assert.deepEqual(r.removed.map((p) => p.point.x), [70.7]);
  // the same pair 2 m off (a tie turned into a thin crossing band): moved, not added
  const mv = comparePairs(base, [P('d', belg, setts, 39.3, 108.8), P('d', belg, asph, 70.7, 82.2), P('e', belg, setts, 10, 10)]);
  assert.equal(mv.added.length, 0); assert.equal(mv.moved.length, 1); assert.equal(mv.moved[0].from.point.x, 37.3); assert.equal(mv.removed.length, 0);
  // another material on one side is another pair
  const r2 = comparePairs(base, [P('d', side('pavement/(-)', 'pavement:quay'), setts, 37.3, 108.8)]);
  assert.equal(r2.added.length, 1);
  assert.ok(pairIdentity('m13', base[0]).startsWith('m13|geo|pavement/(-)[pavement:belgian] × pavement/(-)[pavement:setts]|(37, 0, 109)'), pairIdentity('m13', base[0]));
});

test('compare: the counted pairs of a report (findings + different texture; an old report counts all its latent pairs)', () => {
  const f = (kind, x) => ({ kind, a: { id: 'a', mat: 'm' }, b: { id: 'b', mat: 'n' }, point: { x, y: 0, z: 0 }, px: 9 });
  const now = countedPairs({ mission: 'e05', findings: [f('a', 1), f('e', 2)], diffTex: [f('d', 3)], sameTex: [f('b', 4)], latent: [f('d', 3), f('b', 4)] });
  assert.deepEqual(now.map((p) => [p.bucket, p.point.x]), [['confirmed', 1], ['e', 2], ['diffTex', 3]]);
  const old = countedPairs({ mission: 'e05', findings: [f('a', 1)], latent: [f('d', 3), f('b', 4)] });
  assert.deepEqual(old.map((p) => p.bucket), ['confirmed', 'latent', 'latent']);
});

test('confirmation plan: the default camera first, then zoom 2 from at most 3 yaws (default first); zoom 4 only on request', () => {
  const fs = [{ yaws: [0, 45, 15, 90], box: { min: [0, 0, 0], max: [1, 0, 1] } }, { yaws: [270], box: { min: [0, 0, 0], max: [9, 0, 9] } }];
  const p = confirmPasses(fs, { defYaw: 15, zooms: [1, 2] });
  assert.deepEqual(p.map((x) => `${x.stage}@${x.zoom}/${x.yaw}:${x.members.join('')}`), ['z1@1/15:01', 'z2@2/15:0', 'z2@2/0:0', 'z2@2/45:0', 'z2@2/270:1']);
  assert.ok(!p.some((x) => x.zoom === 4), 'no look closer than the player can zoom');
  const p4 = confirmPasses(fs, { defYaw: 15, zooms: [1, 2], closeZoom: 4 });
  assert.deepEqual(p4.filter((x) => x.stage === 'z4').map((x) => `${x.yaw}:${x.members.join('')}`), ['15:0', '0:0', '45:0'], 'only the spot under 3 m');
});

test('discard: what a mesh\'s shader discards (declared: geometry.userData.discard) is clipped off; undeclared it fights (control)', () => {
  // two coplanar slabs side by side; the first's grid runs 1 m past its edge under its shader's cut (attribute < 0 there)
  const slab = (x0, x1, cutAt, name) => {
    const g = new THREE.BufferGeometry(), P = [], C = [];
    const xs = [x0, x0 + (x1 - x0) / 2, x1];
    for (const z of [0, 3]) for (const x of xs) { P.push(x, 3, z); C.push(cutAt == null ? 1 : cutAt - x); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('aCut', new THREE.Float32BufferAttribute(C, 1));
    g.setIndex([0, 3, 1, 1, 3, 4, 1, 4, 2, 2, 4, 5]);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, std(name)); m.name = name;
    return m;
  };
  const run = (declare, cutAt = 4) => {
    const s = new THREE.Scene(), a = slab(0, 5, cutAt, 'pad'), b = slab(4, 8, null, 'next');
    if (declare) a.geometry.userData.discard = [['aCut', 0]];
    s.add(a, b);
    return scanScene(s);
  };
  assert.equal(run(true).length, 0, 'the part past the cut is never drawn: no pair');
  const ctl = run(false);
  assert.equal(ctl.length, 1, 'undeclared, the 1 m strip under the cut fights (negative control)');
  assert.ok(ctl[0].area > 2.5 && ctl[0].area < 3.5, `strip ${ctl[0].area} m²`);
  const real = run(true, 4.6);
  assert.equal(real.length, 1, 'a real overlap (0.6 m drawn on both) still fights');
  assert.ok(real[0].area > 1.5 && real[0].area < 2.1, `overlap ${real[0].area} m²`);
});

test('discard: the pavement declares its shader\'s edge cut (pvEdge = aPave.z, discarded below 0)', async () => {
  const { PAVE_FRAG_MAIN } = await import('../../src/art/pavement/pavement-glsl.js');
  assert.ok(/float[^;]*pvEdge = vPave\.z/.test(PAVE_FRAG_MAIN) && /if \(pvEdge < 0\.0\) discard;/.test(PAVE_FRAG_MAIN), 'the shader cut');
  const { areaGeometry } = await import('../../src/art/pavement/road-mesh.js');
  const g = areaGeometry({ points: [[0, 0], [4, 0], [4, 3], [0, 3]], raise: 0 }, () => 0);
  assert.deepEqual(g.userData.discard, [['aPave', 2], ['aPvCut', 0]]);
  assert.ok(/if \(vPvCut < 0\.0\) discard;/.test(PAVE_FRAG_MAIN), 'and the cut under a surface laid over it (clip.js)');
});

test('a pair is measured the same whatever else is in the scene (the BVH order does not pick the face it is measured from)', () => {
  const run = (extra) => {
    const s = new THREE.Scene();
    for (let k = 0; k < extra; k++) s.add(quad(1, 1, std(`far${k}`), { x: 40 + k * 3, y: 0, z: 40 }));
    const a = quad(4, 3, std('wall_a'), { x: 0, y: 3, z: 0, name: 'slab_a' }), b = quad(4, 3, std('wall_b'), { x: 1.5, y: 3, z: 0.5, flipDiag: true, name: 'slab_b' });
    b.rotation.x = 0.0004; s.add(a, b);
    return scanScene(s).map((f) => [f.a.item, f.b.item, f.px, f.point.x, f.point.z].join());
  };
  const ref = run(0);
  assert.ok(ref.length >= 1);
  for (const n of [1, 7, 40]) assert.deepEqual(run(n), ref, `${n} other meshes`);
});
