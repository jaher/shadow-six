#!/usr/bin/env node
// LIGHTS OUT r16 (verify-r10 minor: "the stone prop is a low-poly octagonal blob"): replace the 'stone' mesh in weapons_b.glb with a
// smooth, slightly irregular pebble (subdivided icosphere, 35 x 39 x 29 mm like the old one, low-frequency lumps), its UVs
// laid inside the largest UV triangle of the old stone's own atlas islands (uniform pebble stone colour, never another
// prop's texels); everything else in the file is copied untouched. Writes an uncompressed GLB (meshopt + gzip after):
//   node tools/characters/guests/smooth_stone.mjs assets/characters/weapons/weapons_b.glb /tmp/w.glb
//   cp /tmp/w.glb assets/characters/weapons/weapons_b.glb
//   node tools/perf/glb_meshopt.mjs assets/characters/weapons/weapons_b.glb && node tools/perf/glb_gzip.mjs assets/characters/weapons/weapons_b.glb
// (weapons_b's other props, their atlas and sockets are byte-for-byte the same data; rebuilding the whole prop set from
// tools/characters/commandos_b/pipeline/blender/build_weapons.py would re-bake every weapon's atlas)
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
await MeshoptDecoder.ready;
const [src, dst] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const buf = readFileSync(src);
const doc = await io.readBinary(buf[0] === 0x1f ? gunzipSync(buf) : buf);
const root = doc.getRoot();
for (const e of root.listExtensionsUsed()) if (e.extensionName === 'EXT_meshopt_compression') e.dispose();
const node = root.listNodes().find((n) => n.getName() === 'stone');
const prim = node.getMesh().listPrimitives()[0];
const P = prim.getAttribute('POSITION'), U = prim.getAttribute('TEXCOORD_0'), I = prim.getIndices();
// old extents (the pebble's size and centre)
const mn = [1, 1, 1], mx = [-1, -1, -1], q = [0, 0, 0];
for (let i = 0; i < P.getCount(); i++) { P.getElement(i, q); for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], q[k]); mx[k] = Math.max(mx[k], q[k]); } }
const C = mn.map((v, k) => (v + mx[k]) / 2), R = mn.map((v, k) => (mx[k] - v) / 2);
// the largest old UV triangle (area in UV space)
let best = null, ba = -1;
const a = [0, 0], b = [0, 0], c = [0, 0];
for (let t = 0; t < I.getCount(); t += 3) {
  U.getElement(I.getScalar(t), a); U.getElement(I.getScalar(t + 1), b); U.getElement(I.getScalar(t + 2), c);
  const ar = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2;
  if (ar > ba) { ba = ar; best = [a.slice(), b.slice(), c.slice()]; }
}
const cen = [(best[0][0] + best[1][0] + best[2][0]) / 3, (best[0][1] + best[1][1] + best[2][1]) / 3];
// icosphere, subdivided twice (162 verts, 320 tris: smooth at a 35 mm pebble's size)
const t0 = (1 + Math.sqrt(5)) / 2;
let V = [[-1, t0, 0], [1, t0, 0], [-1, -t0, 0], [1, -t0, 0], [0, -1, t0], [0, 1, t0], [0, -1, -t0], [0, 1, -t0], [t0, 0, -1], [t0, 0, 1], [-t0, 0, -1], [-t0, 0, 1]]
  .map((v) => { const l = Math.hypot(...v); return v.map((x) => x / l); });
let F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
  [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
for (let s = 0; s < 2; s++) {
  const cache = new Map(), nf = [];
  const mid = (i, j) => { const k = i < j ? `${i}_${j}` : `${j}_${i}`; if (cache.has(k)) return cache.get(k);
    const m = V[i].map((x, d) => (x + V[j][d]) / 2); const l = Math.hypot(...m); V.push(m.map((x) => x / l)); cache.set(k, V.length - 1); return V.length - 1; };
  for (const [i, j, k] of F) { const ab = mid(i, j), bc = mid(j, k), ca = mid(k, i); nf.push([i, ab, ca], [j, bc, ab], [k, ca, bc], [ab, bc, ca]); }
  F = nf;
}
// a pebble: ellipsoid of the old extents, a flatter underside, low-frequency lumps (seeded sines: deterministic)
const lump = (d) => 0.06 * Math.sin(2.1 * d[0] + 1.3 * d[1] + 0.7) * Math.cos(1.7 * d[2] - 0.4 * d[0] + 0.2)
  + 0.035 * Math.sin(3.3 * d[1] - 2.2 * d[2] + 1.1) + 0.02 * Math.cos(4.1 * d[0] + 3.7 * d[2] - 0.5);
const pos = [];
for (const d of V) {
  const r = 1 + lump(d) - 0.08 * Math.max(0, -d[2]) ** 2;
  pos.push([C[0] + R[0] * d[0] * r, C[1] + R[1] * d[1] * r, C[2] + R[2] * d[2] * r]);
}
// smooth vertex normals from the faces
const nrm = V.map(() => [0, 0, 0]);
for (const [i, j, k] of F) {
  const e1 = pos[j].map((x, d) => x - pos[i][d]), e2 = pos[k].map((x, d) => x - pos[i][d]);
  const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
  for (const v of [i, j, k]) for (let d = 0; d < 3; d++) nrm[v][d] += n[d];
}
for (const n of nrm) { const l = Math.hypot(...n) || 1; for (let d = 0; d < 3; d++) n[d] /= l; }
// winding: outward (check one face)
{ const [i, j, k] = F[0]; const e1 = pos[j].map((x, d) => x - pos[i][d]), e2 = pos[k].map((x, d) => x - pos[i][d]);
  const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
  const o = pos[i].map((x, d) => x - C[d]); if (n[0] * o[0] + n[1] * o[1] + n[2] * o[2] < 0) F = F.map(([i, j, k]) => [i, k, j]); }
// UVs: a small patch around the centroid of the largest old UV triangle (40 % of its inradius-ish size), by direction
const sz = Math.sqrt(ba) * 0.25;
const uvs = V.map((d) => [cen[0] + sz * 0.5 * d[0], cen[1] + sz * 0.5 * (d[1] * 0.7 + d[2] * 0.3)]);
const f32 = (arr) => new Float32Array(arr.flat());
P.setArray(f32(pos));
prim.getAttribute('NORMAL').setArray(f32(nrm));
U.setArray(f32(uvs));
I.setArray(new Uint16Array(F.flat()));
await io.write(dst, doc);
console.log(`stone: ${V.length} verts, ${F.length} tris (was ${P.getCount()}), extents ${R.map((r) => (2000 * r).toFixed(1)).join(' x ')} mm, uv patch at ${cen.map((v) => v.toFixed(3))} size ${sz.toFixed(4)}`);
