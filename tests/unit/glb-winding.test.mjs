/**
 * Winding repair of the shipped GLBs (tools/art/glb-winding-core.mjs; faces audit stage 2 lane 3, user 2026-12-04:
 * "look at scenery from multiple angles and check there are no missing surfaces or we see triangles from the back and
 * see through objects"): the exact normal negation in meshopt's octahedral encoding, a flip written and read back
 * with nothing else changed, and the kit-leaf assets shipped with every closed part facing outward.
 */
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, assert } from './lib.mjs';
import { readGlb } from '../../tools/glb-io.mjs';
import * as W from '../../tools/art/glb-winding-core.mjs';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const asset = (p) => join(ROOT, 'assets/models', p);

/** meshopt decodeFilterOct for one int8 4-vector, in float32 as the C code (the reference when no encoder is installed). */
function octRef(x0, y0, z0) {
  const f = Math.fround;
  let x = f(x0), y = f(y0);
  const z = f(f(f(z0) - Math.abs(x)) - Math.abs(y));
  const t = z >= 0 ? 0 : z;
  x = f(x + (x >= 0 ? t : -t)); y = f(y + (y >= 0 ? t : -t));
  const l = f(Math.sqrt(f(f(f(x * x) + f(y * y)) + f(z * z)))), s = f(127 / l);
  const r = (v) => Math.trunc(f(f(v * s) + (v >= 0 ? 0.5 : -0.5)));
  return [r(x), r(y), r(z)];
}

test('glb-winding: an octahedral normal is negated exactly in its encoded form (meshopt decodeFilterOct)', async () => {
  const { encoder } = await W.init({ encoder: true }); // (the unit suite runs without node_modules: the reference then)
  for (const one of [127, 63, 31]) {
    const raw = [], neg = [];
    for (let x = -one; x <= one; x += 3) for (let y = -one; y <= one; y += 5) {
      raw.push(x, y, one, 0);
      const [a, b] = W.octNegate(x, y, one);
      neg.push(a, b, one, 0);
    }
    const n = raw.length / 4;
    const dec = (arr) => {
      if (!encoder) { const out = []; for (let i = 0; i < n; i++) out.push(...octRef(arr[i * 4], arr[i * 4 + 1], arr[i * 4 + 2]), 0); return out; }
      const src = W.encoder().encodeGltfBuffer(new Uint8Array(Int8Array.from(arr).buffer), n, 4, 'ATTRIBUTES');
      const out = new Uint8Array(n * 4);
      MeshoptDecoder.decodeGltfBuffer(out, n, 4, src, 'ATTRIBUTES', 'OCTAHEDRAL');
      return new Int8Array(out.buffer);
    };
    const A = dec(raw), B = dec(neg);
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) assert.equal(B[i * 4 + c], 0 - A[i * 4 + c] || 0, `one ${one}: element ${i} component ${c}`);
  }
});

test('glb-winding: a leaf turned inside out is found, and turning it back changes nothing else', async () => {
  const { encoder } = await W.init({ encoder: true });
  const plain = readGlb(asset('buildings/desert/house_flat_white_c.glb'));
  const doc = new W.Doc(plain);
  assert.equal(W.analyse(doc, { groundY: -0.03 }).flips.size, 0, 'the shipped asset: nothing inside out');
  if (!encoder) return; // (writing a GLB needs the meshoptimizer devDependency: the tool's own runs verify every file)
  // turn one closed part of a painted-wood primitive (a shutter leaf) inside out
  const prs = W.primitives(doc);
  const pi = prs.findIndex((p) => /^kit:wood_paint/.test(p.matName));
  const g = W.primGeometry(doc, prs[pi]), P = W.patches(g);
  const leaf = P.patches.find((q) => q.closed && q.orientable && q.tris.length >= 12);
  const key = `${prs[pi].mesh}:${prs[pi].prim}`;
  const bad = W.applyFixes(doc, new Map([[key, new Set(leaf.tris)]]));
  const badDoc = new W.Doc(bad.glb);
  const d1 = W.diffDocs(doc, badDoc);
  assert.equal(d1.swapped, leaf.tris.length, 'the leaf turned');
  assert.deepEqual(d1.other, [], 'nothing else changed');
  const found = W.analyse(badDoc, { groundY: -0.03 });
  assert.deepEqual([...found.flips.keys()], [key], 'found in its primitive');
  assert.deepEqual([...found.flips.get(key)].sort((a, b) => a - b), leaf.tris.slice().sort((a, b) => a - b), 'exactly the leaf');
  const back = new W.Doc(W.applyFixes(badDoc, found.flips).glb);
  const d2 = W.diffDocs(doc, back);
  assert.equal(d2.swapped + d2.negN + d2.negW, 0, 'the original winding, normals and tangents again');
  assert.deepEqual(d2.other, [], 'nothing else changed');
});

test('glb-winding: the kit-leaf assets ship with every closed part facing outward (kit_arch.py _place_leaf)', async () => {
  await W.init();
  for (const f of ['buildings/desert/house_domed_ms_a.glb', 'buildings/desert/hq_domed_ms.glb', 'buildings/desert/warehouse_harbour_tunis.glb',
    'buildings/europe/townhouse_fr_stucco.glb', 'buildings/europe/house_belgian_brick_b.glb', 'buildings/military/barracks_concrete_2st.glb', 'buildings/military/villa_hq.glb']) {
    const r = W.analyse(new W.Doc(readGlb(asset(f))), { camera: false });
    const n = [...r.flips.values()].reduce((s, x) => s + x.size, 0);
    assert.equal(n, 0, `${f}: ${n} triangles of closed parts face inward (node tools/art/glb-winding.mjs --fix ${f})`);
  }
});

const parseGlb = async (buf) => {
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const { readGlbArrayBuffer } = await import('../../tools/glb-io.mjs');
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(() => ({ name: 'no-textures', loadTexture: () => Promise.resolve(null) }));
  return new Promise((res, rej) => loader.parse(readGlbArrayBuffer(buf), '', res, rej));
};

test('glb-winding: gameplay measures the authored triangles of a fixed file (art/gameplay-winding.js)', async () => {
  const { encoder } = await W.init({ encoder: true });
  const { registerAuthoredWinding, refreshAuthoredWinding } = await import('../../src/art/gameplay-winding.js');
  const { gameplayGeometry } = await import('../../src/engine/gameplay-geometry.js');
  // a shipped fixed file: every recorded primitive gets the authored index — its triangles where the drawn ones are
  const plain = readGlb(asset('vehicles/naval/minisub_biber_grey.glb'));
  const g = await parseGlb(plain);
  const n = registerAuthoredWinding(g);
  assert.ok(n >= 1, `recorded primitives registered (${n})`);
  let flipped = 0;
  g.scene.traverse((o) => {
    if (!o.isMesh) return;
    const game = gameplayGeometry(o.geometry);
    if (game === o.geometry) return;
    const rec = o.geometry.userData.authoredWinding, D = o.geometry.index.array, G = game.index.array, P = o.geometry.getAttribute('position');
    assert.equal(G.length, rec.tris * 3, 'the authored triangles, no twins');
    const key = (v) => `${P.getX(v)},${P.getY(v)},${P.getZ(v)}`;
    for (let t = 0; t < rec.tris; t++) {
      const d = [0, 1, 2].map((k) => key(D[t * 3 + k])).sort().join('|'), q = [0, 1, 2].map((k) => key(G[t * 3 + k])).sort().join('|');
      assert.equal(q, d, `triangle ${t}: the same corners`);
      const same = [0, 1, 2].some((r) => [0, 1, 2].every((k) => key(G[t * 3 + k]) === key(D[t * 3 + ((k + r) % 3)])));
      if (!same) flipped++;
    }
  });
  assert.ok(flipped > 0, 'the drawn file turned some of them');
  if (!encoder) return;
  // a leaf turned inside out by applyFixes: the record gives gameplay the original index back, corner for corner
  const src = new W.Doc(readGlb(asset('buildings/desert/house_flat_white_c.glb')));
  const prs = W.primitives(src), pi = prs.findIndex((p) => /^kit:wood_paint/.test(p.matName));
  const leaf = W.patches(W.primGeometry(src, prs[pi])).patches.find((q) => q.closed && q.orientable && q.tris.length >= 12);
  const key = `${prs[pi].mesh}:${prs[pi].prim}`;
  const fixed = W.applyFixes(src, new Map([[key, new Set(leaf.tris)]]), new Map([[key, new Set(leaf.tris.slice(0, 2).map((t) => t + 1))]]));
  const rec = W.writeRecords(src, new W.Doc(fixed.glb));
  assert.equal(rec.n, 1, 'one primitive recorded');
  const g2 = await parseGlb(rec.glb);
  registerAuthoredWinding(g2);
  const want = W.indexOf(src, src.json.meshes[prs[pi].mesh].primitives[prs[pi].prim]);
  let seen = 0;
  g2.scene.traverse((o) => {
    if (!o.isMesh || !o.geometry.userData.authoredWinding) return;
    seen++;
    assert.deepEqual([...gameplayGeometry(o.geometry).index.array], [...want], 'the authored index exactly');
    // a load fixup moving triangles in place keeps it (art/coplanar-split.js liftTriangles → refreshAuthoredWinding)
    refreshAuthoredWinding(o.geometry);
    assert.deepEqual([...gameplayGeometry(o.geometry).index.array], [...want], 'kept after a refresh');
  });
  assert.equal(seen, 1, 'the recorded mesh found');
});
