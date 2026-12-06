/**
 * Winding repair of shipped GLBs (faces audit stage 2, lane 3; user: "look at scenery from multiple angles and check
 * there are no missing surfaces or we see triangles from the back and see through objects"). Library for
 * tools/art/glb-winding.mjs and tests/unit/glb-winding.test.mjs.
 *
 * READ: a plain GLB (gltfpack 1.3: KHR_mesh_quantization + EXT_meshopt_compression, or a plain Blender export) is
 * parsed and its bufferViews decoded with meshoptimizer — twice for the filtered ones: the filtered values (what the
 * game reads) and the raw encoded values (what the codec stores: octahedral x / y / scale / w).
 *
 * ANALYSE, per primitive, in the asset's own frame (node transforms applied): vertices welded on their raw quantized
 * position; triangles joined across manifold edges (exactly two triangles) into PATCHES and oriented consistently
 * (breadth-first, relative orientation o = ±1 per triangle).
 *  - a CLOSED patch (every edge manifold, orientable, a real volume): the orientation whose signed volume is positive
 *    is the outward one; the triangles wound against it are INVERTED (a mirrored kit leaf: all of them; one wrong face
 *    of a box: those). Not flipped when the patch is a cavity (most of it inside another closed shell of the asset)
 *    or when the game camera sees it from the front more than from behind (an inward-facing shell meant so).
 *  - an OPEN patch (sheets, strips, ribbons): the game camera decides — the asset is rasterised on its own (orthographic,
 *    pitch 25 / 40 / 60, 12 yaws, a z-buffer over every opaque triangle of the file, the ground at the asset's foot)
 *    and the triangles that are the nearest surface are counted front / back. A patch (or one orientation class of
 *    it) seen from behind ≥ `openRatio` times as much as from the front, over `openMinPx`, is inverted.
 * Materials skipped (never changed): double-sided, alpha-blended or alpha-tested ones, and any whose name matches
 * `skipMat` (snow — frozen —, glass, cloth: other lanes).
 *
 * FIX (look-preserving): every inverted triangle has its 2nd and 3rd index swapped (the same corners, the opposite
 * winding); its vertices' normals are negated where they agreed with the wrong winding (Blender derives them from it),
 * and their tangents' handedness with them (the same bitangent: the texture lies as before). Nothing else changes: the
 * other bufferViews keep their bytes; a changed one is re-encoded with the same codec mode and filter (meshoptimizer
 * re-encodes gltfpack's streams byte for byte; an octahedral normal is negated in its encoded form, exactly); the
 * buffer is re-laid out in the same order and alignment, the JSON keeps every other value. A vertex shared by a
 * flipped and a kept triangle whose normal would have to change is reported and its triangles left alone.
 * VERIFY: the written file decoded again equals the original on every accessor except those swaps and negations.
 * @module tools/art/glb-winding-core
 */
// decoding: three's own meshopt decoder (vendored: the unit suite runs without node_modules); encoding: the meshoptimizer
// devDependency, loaded when a file is written (tools only)
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RECORD, authoredIndex } from '../../src/art/gameplay-winding.js';

export { RECORD, authoredIndex };

let MeshoptEncoder = null, encLoad = null;
/** Decoder ready; with `{ encoder: true }` the encoder too (null when meshoptimizer is not installed). */
export async function init({ encoder = false } = {}) {
  await MeshoptDecoder.ready;
  if (encoder) {
    encLoad ??= import('meshoptimizer').then(async (m) => { await m.MeshoptEncoder.ready; MeshoptEncoder = m.MeshoptEncoder; }, () => {});
    await encLoad;
  }
  return { encoder: !!MeshoptEncoder };
}
export const ready = init({ encoder: true });
/** The meshoptimizer encoder, when loaded (tests). */
export const encoder = () => MeshoptEncoder;

const COMP = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const NCOMP = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

/** Parse a plain GLB (Buffer). @returns {{json: object, bin: Buffer}} */
export function parseGlb(buf) {
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error('not a GLB');
  const jl = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jl).toString('utf8'));
  const o = 20 + jl;
  const bin = o < buf.length ? buf.subarray(o + 8, o + 8 + buf.readUInt32LE(o)) : Buffer.alloc(0);
  return { json, bin };
}

/** Write a plain GLB from json + bin (JSON padded with spaces, BIN with zeros, to 4 bytes). */
export function writeGlb(json, bin) {
  let js = Buffer.from(JSON.stringify(json), 'utf8');
  if (js.length % 4) js = Buffer.concat([js, Buffer.alloc(4 - (js.length % 4), 0x20)]);
  let b = bin;
  if (b.length % 4) b = Buffer.concat([b, Buffer.alloc(4 - (b.length % 4), 0)]);
  const head = Buffer.alloc(12), jh = Buffer.alloc(8), bh = Buffer.alloc(8);
  head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + js.length + 8 + b.length, 8);
  jh.writeUInt32LE(js.length, 0); jh.writeUInt32LE(0x4e4f534a, 4);
  bh.writeUInt32LE(b.length, 0); bh.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([head, jh, js, bh, b]);
}

/** A parsed GLB with lazily decoded bufferViews. */
export class Doc {
  constructor(buf) {
    const { json, bin } = parseGlb(buf);
    this.json = json; this.bin = bin;
    this.cache = new Map(); // `${i}:${raw}` -> Uint8Array
  }

  /** Decoded bytes of bufferView i (`raw`: the meshopt filter not applied — the codec's own values). */
  view(i, raw = false) {
    const key = `${i}:${raw ? 1 : 0}`;
    if (this.cache.has(key)) return this.cache.get(key);
    const bv = this.json.bufferViews[i];
    const e = bv.extensions?.EXT_meshopt_compression;
    let out;
    if (e) {
      const src = this.bin.subarray(e.byteOffset || 0, (e.byteOffset || 0) + e.byteLength);
      out = new Uint8Array(e.count * e.byteStride);
      MeshoptDecoder.decodeGltfBuffer(out, e.count, e.byteStride, src, e.mode, raw ? undefined : e.filter);
    } else {
      if ((bv.buffer ?? 0) !== 0) throw new Error(`bufferView ${i}: external buffer`);
      out = new Uint8Array(this.bin.buffer, this.bin.byteOffset + (bv.byteOffset || 0), bv.byteLength).slice();
    }
    this.cache.set(key, out);
    return out;
  }

  /** Accessor i as { get(e, c) → value (normalized → float), count, n, view, offset, stride, Ctor, bv }. */
  accessor(i, raw = false) {
    const a = this.json.accessors[i];
    const bv = this.json.bufferViews[a.bufferView];
    const Ctor = COMP[a.componentType], n = NCOMP[a.type], cs = Ctor.BYTES_PER_ELEMENT;
    const stride = bv.byteStride || bv.extensions?.EXT_meshopt_compression?.byteStride || n * cs;
    const bytes = this.view(a.bufferView, raw);
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const off = a.byteOffset || 0;
    const rd = { 5120: (p) => dv.getInt8(p), 5121: (p) => dv.getUint8(p), 5122: (p) => dv.getInt16(p, true), 5123: (p) => dv.getUint16(p, true), 5125: (p) => dv.getUint32(p, true), 5126: (p) => dv.getFloat32(p, true) }[a.componentType];
    const norm = a.normalized ? { 5120: (v) => Math.max(v / 127, -1), 5121: (v) => v / 255, 5122: (v) => Math.max(v / 32767, -1), 5123: (v) => v / 65535 }[a.componentType] : null;
    return {
      count: a.count, n, bytes, off, stride, cs, bv: a.bufferView, Ctor, componentType: a.componentType,
      get: (e, c) => { const v = rd(off + e * stride + c * cs); return norm ? norm(v) : v; },
      rawGet: (e, c) => rd(off + e * stride + c * cs),
    };
  }
}

// ------------------------------------------------------------------ 4x4 matrices (column-major, as glTF)
const I4 = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
function mul(a, b) {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; }
  return o;
}
function trs(n) {
  if (n.matrix) return n.matrix.slice();
  const [tx, ty, tz] = n.translation || [0, 0, 0], [x, y, z, w] = n.rotation || [0, 0, 0, 1], [sx, sy, sz] = n.scale || [1, 1, 1];
  const xx = x * x, yy = y * y, zz = z * z, xy = x * y, xz = x * z, yz = y * z, wx = w * x, wy = w * y, wz = w * z;
  return [
    (1 - 2 * (yy + zz)) * sx, 2 * (xy + wz) * sx, 2 * (xz - wy) * sx, 0,
    2 * (xy - wz) * sy, (1 - 2 * (xx + zz)) * sy, 2 * (yz + wx) * sy, 0,
    2 * (xz + wy) * sz, 2 * (yz - wx) * sz, (1 - 2 * (xx + yy)) * sz, 0,
    tx, ty, tz, 1,
  ];
}
const det3 = (m) => m[0] * (m[5] * m[10] - m[9] * m[6]) - m[4] * (m[1] * m[10] - m[9] * m[2]) + m[8] * (m[1] * m[6] - m[5] * m[2]);

/** Every mesh primitive drawn by the default scene, with its world matrix. */
export function primitives(doc) {
  const J = doc.json, out = [];
  const scene = J.scenes?.[J.scene ?? 0];
  const roots = scene ? scene.nodes : J.nodes.map((_, i) => i).filter((i) => !J.nodes.some((n) => n.children?.includes(i)));
  const visit = (ni, M) => {
    const n = J.nodes[ni], W = mul(M, trs(n));
    if (n.mesh != null) {
      J.meshes[n.mesh].primitives.forEach((p, pi) => {
        const mat = p.material != null ? J.materials[p.material] : { name: '(none)' };
        out.push({ node: ni, mesh: n.mesh, prim: pi, p, M: W, det: det3(W), mat, matName: mat.name || `#${p.material}` });
      });
    }
    for (const c of n.children || []) visit(c, W);
  };
  for (const r of roots) visit(r, I4());
  return out;
}

const xf = (M, x, y, z) => [M[0] * x + M[4] * y + M[8] * z + M[12], M[1] * x + M[5] * y + M[9] * z + M[13], M[2] * x + M[6] * y + M[10] * z + M[14]];

/** Geometry of one primitive in the asset frame: P (Float64 xyz), N (vertex normals, raw frame), tris (Uint32), weld ids. */
export function primGeometry(doc, pr) {
  const p = pr.p;
  if ((p.mode ?? 4) !== 4) return null;
  const A = doc.accessor(p.attributes.POSITION);
  const nv = A.count, P = new Float64Array(nv * 3), wid = new Int32Array(nv);
  const keys = new Map();
  for (let i = 0; i < nv; i++) {
    const x = A.get(i, 0), y = A.get(i, 1), z = A.get(i, 2);
    const w = xf(pr.M, x, y, z);
    P[i * 3] = w[0]; P[i * 3 + 1] = w[1]; P[i * 3 + 2] = w[2];
    const k = `${A.rawGet(i, 0)},${A.rawGet(i, 1)},${A.rawGet(i, 2)}`;
    let id = keys.get(k);
    if (id === undefined) keys.set(k, id = keys.size);
    wid[i] = id;
  }
  let tris;
  if (p.indices != null) {
    const I = doc.accessor(p.indices);
    tris = new Uint32Array(I.count);
    for (let i = 0; i < I.count; i++) tris[i] = I.get(i, 0);
  } else { tris = new Uint32Array(nv); for (let i = 0; i < nv; i++) tris[i] = i; }
  let N = null;
  if (p.attributes.NORMAL != null) {
    const B = doc.accessor(p.attributes.NORMAL);
    N = new Float64Array(nv * 3);
    // normal matrix ~ M for uniform scale (gltfpack: uniform); rotation part applied, length irrelevant (dot signs)
    for (let i = 0; i < nv; i++) {
      const x = B.get(i, 0), y = B.get(i, 1), z = B.get(i, 2), M = pr.M;
      N[i * 3] = M[0] * x + M[4] * y + M[8] * z; N[i * 3 + 1] = M[1] * x + M[5] * y + M[9] * z; N[i * 3 + 2] = M[2] * x + M[6] * y + M[10] * z;
    }
  }
  return { P, N, tris, wid, nw: keys.size, nv, sgn: pr.det < 0 ? -1 : 1 };
}

/** Face normal (unnormalised, × the node's handedness) of triangle t. */
function faceN(g, t, out) {
  const a = g.tris[t * 3] * 3, b = g.tris[t * 3 + 1] * 3, c = g.tris[t * 3 + 2] * 3, P = g.P;
  const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
  const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
  out[0] = (uy * vz - uz * vy) * g.sgn; out[1] = (uz * vx - ux * vz) * g.sgn; out[2] = (ux * vy - uy * vx) * g.sgn;
  return out;
}

/**
 * Patches of one primitive: triangles joined over manifold edges, oriented consistently.
 * @returns {{patch: Int32Array, o: Int8Array, patches: object[]}} per triangle its patch and relative orientation;
 *   per patch {tris: number[], closed, orientable, vol (signed, relative orientation +1), area, min, max}
 */
export function patches(g) {
  const nt = g.tris.length / 3, W = g.wid;
  const edges = new Map();
  const degenerate = new Uint8Array(nt);
  for (let t = 0; t < nt; t++) {
    const a = W[g.tris[t * 3]], b = W[g.tris[t * 3 + 1]], c = W[g.tris[t * 3 + 2]];
    if (a === b || b === c || a === c) { degenerate[t] = 1; continue; }
    for (const [u, v] of [[a, b], [b, c], [c, a]]) {
      const k = u < v ? u * 4294967296 + v : v * 4294967296 + u;
      let e = edges.get(k);
      if (!e) edges.set(k, e = []);
      e.push(u < v ? t + 1 : -(t + 1)); // sign: direction along (min → max)
    }
  }
  const patch = new Int32Array(nt).fill(-1), o = new Int8Array(nt);
  const out = [];
  const nb = (t) => {
    const a = W[g.tris[t * 3]], b = W[g.tris[t * 3 + 1]], c = W[g.tris[t * 3 + 2]], r = [];
    for (const [u, v] of [[a, b], [b, c], [c, a]]) {
      const k = u < v ? u * 4294967296 + v : v * 4294967296 + u, e = edges.get(k);
      r.push(e);
    }
    return r;
  };
  const fn = [0, 0, 0];
  for (let s = 0; s < nt; s++) {
    if (patch[s] >= 0 || degenerate[s]) continue;
    const id = out.length, P = { id, tris: [], closed: true, orientable: true, vol: 0, area: 0, min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
    out.push(P);
    patch[s] = id; o[s] = 1;
    const q = [s];
    while (q.length) {
      const t = q.pop();
      P.tris.push(t);
      for (const e of nb(t)) {
        if (e.length !== 2) { P.closed = false; continue; }
        const [x, y] = e, ta = Math.abs(x) - 1, tb = Math.abs(y) - 1;
        const other = ta === t ? tb : ta, mine = ta === t ? x : y, theirs = ta === t ? y : x;
        // consistent when the two triangles run the shared edge in opposite directions
        const rel = Math.sign(mine) !== Math.sign(theirs) ? 1 : -1;
        const want = o[t] * rel;
        if (patch[other] < 0) { patch[other] = id; o[other] = want; q.push(other); } else if (o[other] !== want) P.orientable = false;
      }
    }
    for (const t of P.tris) {
      const a = g.tris[t * 3] * 3, b = g.tris[t * 3 + 1] * 3, c = g.tris[t * 3 + 2] * 3, X = g.P;
      const v = (X[a] * (X[b + 1] * X[c + 2] - X[b + 2] * X[c + 1]) - X[a + 1] * (X[b] * X[c + 2] - X[b + 2] * X[c]) + X[a + 2] * (X[b] * X[c + 1] - X[b + 1] * X[c])) / 6;
      P.vol += o[t] * v * g.sgn;
      faceN(g, t, fn);
      P.area += Math.hypot(fn[0], fn[1], fn[2]) / 2;
      for (const k of [a, b, c]) for (let d = 0; d < 3; d++) { P.min[d] = Math.min(P.min[d], X[k + d]); P.max[d] = Math.max(P.max[d], X[k + d]); }
    }
  }
  return { patch, o, patches: out, degenerate, nb };
}

/** Is point p inside the closed patch (ray parity along +x with a slight tilt)? */
function insidePatch(g, P, p) {
  let n = 0;
  const d = [1, 0.000123, 0.000357];
  for (const t of P.tris) {
    const a = g.tris[t * 3] * 3, b = g.tris[t * 3 + 1] * 3, c = g.tris[t * 3 + 2] * 3, X = g.P;
    // Möller–Trumbore
    const e1 = [X[b] - X[a], X[b + 1] - X[a + 1], X[b + 2] - X[a + 2]], e2 = [X[c] - X[a], X[c + 1] - X[a + 1], X[c + 2] - X[a + 2]];
    const h = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
    const det = e1[0] * h[0] + e1[1] * h[1] + e1[2] * h[2];
    if (Math.abs(det) < 1e-14) continue;
    const f = 1 / det, s = [p[0] - X[a], p[1] - X[a + 1], p[2] - X[a + 2]];
    const u = f * (s[0] * h[0] + s[1] * h[1] + s[2] * h[2]);
    if (u < 0 || u > 1) continue;
    const qv = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]];
    const v = f * (d[0] * qv[0] + d[1] * qv[1] + d[2] * qv[2]);
    if (v < 0 || u + v > 1) continue;
    if (f * (e2[0] * qv[0] + e2[1] * qv[1] + e2[2] * qv[2]) > 0) n++;
  }
  return n % 2 === 1;
}

// ------------------------------------------------------------------ game-camera rasteriser (one asset alone)
/**
 * Rasterise every opaque triangle of the asset from the game camera's directions; per triangle of the listed
 * primitives count the pixels where it is the nearest surface, seen from the front (F) or from behind (B).
 * @param {object[]} geos [{g, occl: boolean, count: boolean}]
 * @returns {{F: Int32Array[], B: Int32Array[], views: number}}
 */
export function cameraCounts(geos, o = {}) {
  const pitches = o.pitches || [25, 40, 60], yaws = o.yaws || Array.from({ length: 12 }, (_, i) => 15 + i * 30);

  let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const { g } of geos) for (let i = 0; i < g.nv; i++) for (let d = 0; d < 3; d++) { const v = g.P[i * 3 + d]; if (v < mn[d]) mn[d] = v; if (v > mx[d]) mx[d] = v; }
  // (`fine`: ≤ 3 cm a pixel — a big asset's thin parts, a truss bridge's girders, are not lost between pixels; ≤ 2400 px)
  const ext0 = Math.hypot(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]);
  const res = o.res || (o.fine ? Math.round(Math.min(2400, Math.max(640, ext0 / 0.03))) : 640);
  const groundY = Math.max(o.groundY ?? mn[1], mn[1]); // (a building: its grade, y = 0 — what lies under it the terrain hides)
  const ctr = [(mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, (mn[2] + mx[2]) / 2];
  const rad = Math.hypot(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]) / 2 || 1;
  const px = Math.max((2 * rad) / res, o.minPx || 0.004), R = Math.ceil((2 * rad) / px) + 2;
  const F = geos.map(({ g }) => new Int32Array(g.tris.length / 3)), B = geos.map(({ g }) => new Int32Array(g.tris.length / 3));
  const zb = new Float32Array(R * R), ib = new Int32Array(R * R), gb = new Int32Array(R * R), fb = new Uint8Array(R * R);
  const fn = [0, 0, 0];
  for (const pitch of pitches) for (const yaw of yaws) {
    const pr = (pitch * Math.PI) / 180, yr = (yaw * Math.PI) / 180;
    // view direction (camera → scene): looking down at `pitch`, heading `yaw`
    const d = [Math.cos(pr) * Math.sin(yr), -Math.sin(pr), Math.cos(pr) * Math.cos(yr)];
    const r = [Math.cos(yr), 0, -Math.sin(yr)]; // right
    const u = [d[1] * r[2] - d[2] * r[1], d[2] * r[0] - d[0] * r[2], d[0] * r[1] - d[1] * r[0]]; // up = d × r
    // ground plane depth per pixel: point = ctr + sx*r + sy*u + t*d, y = groundY
    for (let j = 0; j < R; j++) {
      for (let i = 0; i < R; i++) {
        const sx = (i + 0.5) * px - rad - px, sy = (j + 0.5) * px - rad - px;
        const y0 = ctr[1] + sx * r[1] + sy * u[1];
        const t = (groundY - y0) / d[1];
        zb[j * R + i] = t; ib[j * R + i] = -1; gb[j * R + i] = -1; fb[j * R + i] = 1;
      }
    }
    geos.forEach(({ g, occl }, gi) => {
      if (!occl) return;
      const nt = g.tris.length / 3, P = g.P;
      const sx = new Float64Array(g.nv), sy = new Float64Array(g.nv), sz = new Float64Array(g.nv);
      for (let v = 0; v < g.nv; v++) {
        const x = P[v * 3] - ctr[0], y = P[v * 3 + 1] - ctr[1], z = P[v * 3 + 2] - ctr[2];
        sx[v] = (x * r[0] + y * r[1] + z * r[2] + rad + px) / px - 0.5;
        sy[v] = (x * u[0] + y * u[1] + z * u[2] + rad + px) / px - 0.5;
        sz[v] = x * d[0] + y * d[1] + z * d[2];
      }
      for (let t = 0; t < nt; t++) {
        const a = g.tris[t * 3], b = g.tris[t * 3 + 1], c = g.tris[t * 3 + 2];
        const ax = sx[a], ay = sy[a], bx = sx[b], by = sy[b], cx = sx[c], cy = sy[c];
        const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
        if (Math.abs(area) < 1e-12) continue;
        faceN(g, t, fn);
        const front = fn[0] * d[0] + fn[1] * d[1] + fn[2] * d[2] < 0 ? 1 : 0;
        const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx))), x1 = Math.min(R - 1, Math.floor(Math.max(ax, bx, cx)));
        const y0 = Math.max(0, Math.ceil(Math.min(ay, by, cy))), y1 = Math.min(R - 1, Math.floor(Math.max(ay, by, cy)));
        if (x0 > x1 || y0 > y1) continue;
        const ia = 1 / area;
        for (let y = y0; y <= y1; y++) {
          for (let x = x0; x <= x1; x++) {
            const w0 = ((bx - x) * (cy - y) - (by - y) * (cx - x)) * ia;
            const w1 = ((cx - x) * (ay - y) - (cy - y) * (ax - x)) * ia;
            const w2 = 1 - w0 - w1;
            if (w0 < 0 || w1 < 0 || w2 < 0) continue;
            const z = w0 * sz[a] + w1 * sz[b] + w2 * sz[c];
            const k = y * R + x;
            // (a face and its reversed twin at one depth: the one facing the camera is what the game draws)
            if (z < zb[k] - 1e-5 || (front && !fb[k] && z < zb[k] + 1e-5)) { zb[k] = z; ib[k] = t; gb[k] = gi; fb[k] = front; }
          }
        }
      }
    });
    for (let k = 0; k < R * R; k++) {
      const gi = gb[k];
      if (gi < 0 || !geos[gi].count) continue;
      // facing the camera: normal against the view direction (the world-space face normal decides)
      if (fb[k]) F[gi][ib[k]]++; else B[gi][ib[k]]++;
    }
  }
  return { F, B, views: pitches.length * yaws.length, px };
}

/**
 * Decide the inverted triangles of a file.
 * @returns {{prims: object[], flips: Map<number, Set<number>>}} per primitive index (in primitives(doc) order) the
 *   triangle numbers to flip, and a report
 */
export function analyse(doc, opts = {}) {
  const skipMat = opts.skipMat ?? /snow|glass|canvas|hessian|burlap|tarp|tent|curtain|net|frond|decal/i;
  const openMinPx = opts.openMinPx ?? 40, openClean = opts.openClean ?? 0.03;
  const prs = primitives(doc);
  const geos = prs.map((pr) => {
    const g = primGeometry(doc, pr);
    const m = pr.mat;
    const blend = m.alphaMode === 'BLEND', mask = m.alphaMode === 'MASK';
    const skip = !g || !!m.doubleSided || blend || mask || skipMat.test(pr.matName);
    return { pr, g, occl: !!g && !blend && !mask, count: !!g && !skip, skip, why: !g ? 'not triangles' : m.doubleSided ? 'double-sided' : blend ? 'blend' : mask ? 'mask' : skip ? 'skipMat' : '' };
  });
  const live = geos.filter((x) => x.g);
  const cam = opts.camera === false ? null : cameraCounts(live.map((x) => ({ g: x.g, occl: x.occl, count: x.count })), opts);
  const report = [], flips = new Map(), closes = new Map();
  // closed outward shells of the whole file (cavity test)
  const shells = [];
  const pa = live.map((x) => patches(x.g));
  live.forEach((x, li) => { for (const P of pa[li].patches) if (P.closed && P.orientable) shells.push({ g: x.g, P, li }); });
  // a primitive the lane gave twins (its record counts fewer triangles than it draws) is done: a twin set apart may
  // leave a sliver of its original's back at a grazing view, and a second pass must not twin or turn it again
  const done = (pr) => { const rec = pr.p.extras?.[RECORD]; return !!rec && doc.json.accessors[pr.p.indices].count / 3 > rec.tris; };
  live.forEach((x, li) => {
    if (!x.count || done(x.pr)) return;
    const { g } = x, { patch, o, patches: ps, nb } = pa[li];
    const F = cam?.F[li], B = cam?.B[li];
    const flip = new Set(), close = new Set();
    const rows = [];
    for (const P of ps) {
      let f1 = 0, b1 = 0, f2 = 0, b2 = 0;
      for (const t of P.tris) { if (o[t] > 0) { f1 += F?.[t] || 0; b1 += B?.[t] || 0; } else { f2 += F?.[t] || 0; b2 += B?.[t] || 0; } }
      const ext = Math.max(P.max[0] - P.min[0], P.max[1] - P.min[1], P.max[2] - P.min[2]);
      let verdict = null, set = null, kind = '';
      if (P.closed && P.orientable && Math.abs(P.vol) > 1e-3 * Math.pow(P.area, 1.5) && Math.abs(P.vol) > 1e-9) {
        kind = 'closed';
        const bad = P.vol > 0 ? -1 : 1; // triangles with o === bad are wound inward
        set = P.tris.filter((t) => o[t] === bad);
        if (set.length) {
          // seen as it is: front px of the kept part + back px of the inverted part vs the opposite
          const fNow = f1 + f2; // (front px as it is)
          const bNow = b1 + b2;
          const fAfter = bad > 0 ? f2 + b1 : f1 + b2, bAfter = bad > 0 ? b2 + f1 : b1 + f2;
          // a cavity: the patch lies inside another closed shell of the asset
          const smp = set.slice(0, 7).map((t) => { const a = g.tris[t * 3] * 3, b = g.tris[t * 3 + 1] * 3, c = g.tris[t * 3 + 2] * 3; return [0, 1, 2].map((d) => (g.P[a + d] + g.P[b + d] + g.P[c + d]) / 3); });
          let cavity = false;
          for (const s of shells) {
            if (s.P === P) continue;
            const Q = s.P;
            if (P.min.some((v, d) => v < Q.min[d] - 1e-4) || P.max.some((v, d) => v > Q.max[d] + 1e-4)) continue;
            if (smp.filter((p) => insidePatch(s.g, Q, p)).length > smp.length * 0.7) { cavity = true; break; }
          }
          if (cavity) verdict = 'keep:cavity';
          else if (fNow > 2 * bNow && fNow > openMinPx && fAfter < fNow) verdict = 'keep:seen-front';
          else verdict = 'flip';
          rows.push({ patch: P.id, kind, tris: P.tris.length, n: set.length, ext: +ext.toFixed(3), vol: +P.vol.toFixed(5), fNow, bNow, fAfter, bAfter, verdict });
        }
      } else {
        kind = P.closed ? (P.orientable ? 'flat-closed' : 'non-orientable') : 'open';
        if (!F) continue;
        const fNow = f1 + f2, bNow = b1 + b2;
        let after = null; // the flipped class, if any
        let fAfter = fNow, bAfter = bNow;
        if (P.orientable) {
          // options: flip the o=-1 class (keep +1) or flip the o=+1 class
          const optA = { set: P.tris.filter((t) => o[t] < 0), f: f1 + b2, b: b1 + f2 }, optB = { set: P.tris.filter((t) => o[t] > 0), f: b1 + f2, b: f1 + b2 };
          const best = optA.f >= optB.f ? optA : optB;
          // a clean flip: the other side is (almost) never seen afterwards
          if (best.set.length && best.b <= Math.max(openMinPx, openClean * best.f) && best.f - fNow > openMinPx) {
            verdict = 'flip'; set = best.set; after = new Set(best.set); fAfter = best.f; bAfter = best.b;
            for (const t of set) flip.add(t);
          }
        }
        // still seen from behind (a sheet seen from both sides, a band open inside): the triangles seen from behind
        // and their edge neighbours get a reversed twin — the missing face
        const remB = (t) => (after?.has(t) ? F[t] : B[t]);
        const seeds = P.tris.filter((t) => remB(t) > 0);
        const rb = seeds.reduce((sum, t) => sum + remB(t), 0);
        if (rb > openMinPx) {
          const tw = new Set(seeds);
          for (const t of seeds) for (const e of nb(t)) if (e) for (const q of e) { const u = Math.abs(q) - 1; if (patch[u] === P.id) tw.add(u); }
          for (const t of tw) close.add(t);
          rows.push({ patch: P.id, kind, tris: P.tris.length, n: tw.size, ext: +ext.toFixed(3), fNow: fAfter, bNow: rb, fAfter: fAfter + rb, bAfter: 0, verdict: 'close' });
        }
        if (verdict) rows.push({ patch: P.id, kind, tris: P.tris.length, n: set.length, ext: +ext.toFixed(3), fNow, bNow, fAfter, bAfter, verdict });
        continue;
      }
      if (verdict === 'flip') for (const t of set) flip.add(t);
      if (verdict === 'close') for (const t of set) close.add(t);
    }
    const key = `${x.pr.mesh}:${x.pr.prim}`;
    // a mesh drawn by several nodes (wheels): one geometry — the union of its instances' verdicts
    if (flip.size) { const u = flips.get(key) || new Set(); for (const t of flip) u.add(t); flips.set(key, u); }
    if (close.size) { const u = closes.get(key) || new Set(); for (const t of close) u.add(t); closes.set(key, u); }
    if (rows.length) report.push({ prim: prs.indexOf(x.pr), key, mesh: x.pr.mesh, p: x.pr.prim, mat: x.pr.matName, tris: g.tris.length / 3, rows });
  });
  for (const [k, c] of closes) { const f = flips.get(k); if (f) for (const t of f) c.delete(t); if (!c.size) closes.delete(k); }
  const held = guardChanges(live, pa, flips, closes, opts);
  const skipped = geos.filter((x) => x.skip).map((x) => ({ prim: prs.indexOf(x.pr), mat: x.pr.matName, why: x.why }));
  return { prims: prs, flips, closes, report, skipped, px: cam?.px, held };
}

/**
 * Changes left out of the fix, whole patches at a time (a patch is never half turned):
 *  - `noUp` (an asset drawn on a snow map: tools/art/glb-winding-snow.json): any change to a roof part (`snowRoof`:
 *    roofs, thatch, shingles, corrugated sheets) or within ROOF_NEAR of one (e06 house_halftimber_c's dark dormer
 *    lining poking through the slates: its twin showed as a black plate), and any other change that would leave a
 *    triangle facing up
 *    (y > 0.25). The props' snow is drawn by normal (art/terrain.js coverPropsWithSnow): a roof part that faced away
 *    and was never drawn reads as a dark plate on the snow roof (e06 house_halftimber_c's loose roof tile, even where
 *    the turned triangle stands steep) — the snow look is frozen (user 2026-11-12 "Every time you change something
 *    about snow you mess up").
 *  - `coplanarGuard` (an asset the load does not part: tools/art/glb-winding.mjs): a change that would make a face lie
 *    in one plane (≤ 1 mm, art/coplanar-nudge.js NUDGE.coplanar) with a same-facing face of ANOTHER material it overlaps (user 2026-12-05 "No two coplanar surfaces with different texture"): a girder plate turned
 *    up flush with the deck planks, a twin flush with a decal.
 * Returns what was held: [{key, why, tris}].
 */
function guardChanges(live, pa, flips, closes, opts) {
  const held = [];
  const keyOf = (x) => `${x.pr.mesh}:${x.pr.prim}`;
  const byKey = new Map(live.map((x, li) => [keyOf(x), li]));
  const fn = [0, 0, 0];
  const nrm = (g, t, rev) => { faceN(g, t, fn); const l = Math.hypot(fn[0], fn[1], fn[2]) || 1; const s = rev ? -1 : 1; return [s * fn[0] / l, s * fn[1] / l, s * fn[2] / l]; };
  const dropPatch = (key, t, why) => {
    const li = byKey.get(key), { patch, patches: ps } = pa[li], P = ps[patch[t]];
    const f = flips.get(key), c = closes.get(key);
    let n = 0;
    for (const u of P ? P.tris : [t]) { if (f?.delete(u)) n++; if (c?.delete(u)) n++; }
    if (f && !f.size) flips.delete(key); if (c && !c.size) closes.delete(key);
    if (n) held.push({ key, why, tris: n });
    return n;
  };
  // 1. snow maps: no roof part changed at all, nor anything within ROOF_NEAR of a roof (a dormer's dark lining poking
  // through the slates, a gable board), nothing else turned (or twinned) to face up
  if (opts.noUp) {
    const roof = opts.snowRoof ?? /roof|thatch|shingle|corrugat/i;
    const roofTris = [];
    live.forEach((x, li) => { if (roof.test(x.pr.matName)) for (let t = 0; t < x.g.tris.length / 3; t++) roofTris.push([li, t]); });
    const RG = new Map(), cellOf = (x, y, z) => `${Math.floor(x)},${Math.floor(y)},${Math.floor(z)}`;
    for (const [li, t] of roofTris) {
      const g = live[li].g, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      for (let k = 0; k < 3; k++) { const v = g.tris[t * 3 + k] * 3; for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], g.P[v + c] - ROOF_NEAR); hi[c] = Math.max(hi[c], g.P[v + c] + ROOF_NEAR); } }
      for (let x = Math.floor(lo[0]); x <= Math.floor(hi[0]); x++) for (let y = Math.floor(lo[1]); y <= Math.floor(hi[1]); y++) for (let z = Math.floor(lo[2]); z <= Math.floor(hi[2]); z++) {
        const k = `${x},${y},${z}`; let l = RG.get(k); if (!l) RG.set(k, l = []); l.push([li, t]);
      }
    }
    const nearRoof = (g, t) => {
      for (let k = 0; k < 4; k++) {
        const P = [0, 1, 2].map((c) => (k < 3 ? g.P[g.tris[t * 3 + k] * 3 + c] : (g.P[g.tris[t * 3] * 3 + c] + g.P[g.tris[t * 3 + 1] * 3 + c] + g.P[g.tris[t * 3 + 2] * 3 + c]) / 3));
        for (const [li, u] of RG.get(cellOf(...P)) || []) {
          const h = live[li].g, T = [0, 1, 2].map((q) => { const v = h.tris[u * 3 + q] * 3; return [h.P[v], h.P[v + 1], h.P[v + 2]]; });
          if (pointTriDist(P, T) <= ROOF_NEAR) return true;
        }
      }
      return false;
    };
    for (const [key, set] of [...flips, ...closes].map(([k, s]) => [k, [...s]])) {
      const li = byKey.get(key); if (li === undefined) continue;
      const isRoof = roof.test(live[li].pr.matName);
      for (const t of set) if ((flips.get(key)?.has(t) || closes.get(key)?.has(t)) && (isRoof || nearRoof(live[li].g, t))) dropPatch(key, t, 'snow map: roof');
    }
    for (const [key, set] of [...flips, ...closes].map(([k, s]) => [k, [...s]])) {
      const li = byKey.get(key); if (li === undefined) continue;
      const g = live[li].g;
      for (const t of set) {
        const twin = closes.get(key)?.has(t), turned = flips.get(key)?.has(t);
        if (!twin && !turned) continue;
        if (nrm(g, t, true)[1] > 0.25) dropPatch(key, t, 'snow map: would face up');
      }
    }
  }
  // 2. no new coplanar pair with another material (repeat: a patch held back can uncover another pair). Candidates by
  // space (a 1 m grid of the faces' boxes): two faces a little off parallel — quantised corners, a crossing at a
  // shallow angle — have plane offsets far apart and still meet; the overlap's own separation decides (coplanarOverlap)
  for (let pass = 0; opts.coplanarGuard && pass < 4; pass++) {
    const faces = []; // the drawn faces after the change: { li, t, twin, n }
    live.forEach((x, li) => {
      const key = keyOf(x), f = flips.get(key), c = closes.get(key), nt = x.g.tris.length / 3;
      for (let t = 0; t < nt; t++) {
        faces.push({ li, t, twin: false, changed: !!f?.has(t), n: nrm(x.g, t, !!f?.has(t)) });
        if (c?.has(t)) faces.push({ li, t, twin: true, changed: true, n: nrm(x.g, t, true) });
      }
    });
    const G = new Map(), CELL = 1;
    const box = (r, pad) => {
      const g = live[r.li].g, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      for (let k = 0; k < 3; k++) { const v = g.tris[r.t * 3 + k] * 3; for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], g.P[v + c] - pad); hi[c] = Math.max(hi[c], g.P[v + c] + pad); } }
      return [lo.map((x) => Math.floor(x / CELL)), hi.map((x) => Math.floor(x / CELL))];
    };
    const cells = (r, pad, fn) => { const [a, b] = box(r, pad); for (let x = a[0]; x <= b[0]; x++) for (let y = a[1]; y <= b[1]; y++) for (let z = a[2]; z <= b[2]; z++) fn(`${x},${y},${z}`); };
    faces.forEach((r, i) => cells(r, 0, (k) => { let l = G.get(k); if (!l) G.set(k, l = []); l.push(i); }));
    let dropped = 0;
    for (const r of faces) {
      if (!r.changed) continue;
      const key = keyOf(live[r.li]);
      if (r.twin ? !closes.get(key)?.has(r.t) : !flips.get(key)?.has(r.t)) continue; // (held this pass already)
      const mat = live[r.li].pr.matName;
      // how far behind its plane the changed face may end (a twin: up to TWIN_LEVELS levels, applyFixes separateTwins)
      const back = r.twin ? TWIN_LEVELS * TWIN_GAP : 0, seen = new Set();
      let hit = false;
      cells(r, 2 * TWIN_LEVELS * TWIN_GAP + 0.002, (k) => {
        if (hit) return;
        for (const j of G.get(k) || []) {
          if (seen.has(j)) continue;
          seen.add(j);
          const q = faces[j];
          if (q.li === r.li || live[q.li].pr.matName === mat) continue;
          if (r.n[0] * q.n[0] + r.n[1] * q.n[1] + r.n[2] * q.n[2] < 0.999) continue;
          if (q.twin && !closes.get(keyOf(live[q.li]))?.has(q.t)) continue; // (a twin held back this pass)
          // (two twins of a pair already flush in master — both may move: either may end behind its plane)
          if (coplanarOverlap(live[r.li].g, r.t, live[q.li].g, q.t, r.n, back, q.twin ? TWIN_LEVELS * TWIN_GAP : 0) > 1e-5) { hit = true; return; }
        }
      });
      if (hit) dropped += dropPatch(key, r.t, 'coplanar with another material');
    }
    if (!dropped) break;
  }
  return held;
}

/**
 * Overlap area (m²) of two near-parallel triangles where they lie within 1 mm of each other (Sutherland–Hodgman in the
 * projection along n's main axis; the separation of their two planes at the overlap's corners — linear over it — tells
 * whether they meet there): 0 when they overlap nowhere or stay more than 1 mm apart over the whole overlap. `back`:
 * the first (a twin) may also end up to that far behind its own plane, `backB` the second.
 */
function coplanarOverlap(ga, ta, gb, tb, n, back = 0, backB = 0) {
  const ax = Math.abs(n[0]) > Math.abs(n[1]) ? (Math.abs(n[0]) > Math.abs(n[2]) ? 0 : 2) : (Math.abs(n[1]) > Math.abs(n[2]) ? 1 : 2);
  const iu = (ax + 1) % 3, iv = (ax + 2) % 3;
  const tri = (g, t) => [0, 1, 2].map((k) => { const v = g.tris[t * 3 + k] * 3; return [g.P[v], g.P[v + 1], g.P[v + 2]]; });
  const A3 = tri(ga, ta), B3 = tri(gb, tb);
  // each triangle's plane as a height along `ax` over (u, v) (signs along n: + is in front of the first)
  const plane = (T) => {
    const e1 = [0, 1, 2].map((c) => T[1][c] - T[0][c]), e2 = [0, 1, 2].map((c) => T[2][c] - T[0][c]);
    const m = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    if (Math.abs(m[ax]) < 1e-12) return null;
    const d = m[0] * T[0][0] + m[1] * T[0][1] + m[2] * T[0][2];
    return (u, v) => (d - m[iu] * u - m[iv] * v) / m[ax];
  };
  const ha = plane(A3), hb = plane(B3);
  if (!ha || !hb) return 0;
  const area = (P) => { let s = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; s += p[0] * q[1] - q[0] * p[1]; } return s / 2; };
  let poly = A3.map((p) => [p[iu], p[iv]]); const cl = B3.map((p) => [p[iu], p[iv]]);
  if (area(poly) < 0) poly.reverse(); if (area(cl) < 0) cl.reverse();
  for (let i = 0; i < 3 && poly.length; i++) {
    const A = cl[i], B = cl[(i + 1) % 3], side = (p) => (B[0] - A[0]) * (p[1] - A[1]) - (B[1] - A[1]) * (p[0] - A[0]), out = [];
    for (let m = 0; m < poly.length; m++) {
      const p = poly[m], q = poly[(m + 1) % poly.length], sp = side(p), sq = side(q);
      if (sp >= 0) out.push(p);
      if ((sp >= 0) !== (sq >= 0)) { const k = sp / (sp - sq); out.push([p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k]); }
    }
    poly = out;
  }
  if (poly.length < 3) return 0;
  // separation (first − second) along n at the overlap's corners: a linear function — its range over the polygon
  const sg = Math.sign(n[ax]) || 1, c = Math.abs(n[ax]);
  const seps = poly.map(([u, v]) => (ha(u, v) - hb(u, v)) * sg * c);
  const lo = Math.min(...seps), hi = Math.max(...seps);
  // (a twin `back` behind: its separation drops by up to `back` — it fights where the plane's was in [-1 mm, back + 1 mm])
  if (hi < -backB - 0.001 || lo > back + 0.001) return 0;
  return Math.abs(area(poly)) / Math.max(c, 1e-6);
}

// ------------------------------------------------------------------ the fix
/** Octahedral-encoded (raw) normal negated exactly (meshopt decodeFilterOct, any bit count: z holds `one`). */
export function octNegate(x, y, one) {
  const z = one - Math.abs(x) - Math.abs(y);
  if (z >= 0) {
    const a = (x > 0 ? -1 : x < 0 ? 1 : 1) * (one - Math.abs(y)), b = (y > 0 ? -1 : y < 0 ? 1 : 1) * (one - Math.abs(x));
    // x == 0: a = +(one - |y|) folds back to 0 (decode: a ≥ 0 → a + t)
    return [x === 0 ? one - Math.abs(y) : a, y === 0 ? one - Math.abs(x) : b];
  }
  // folded: unfold to the vector (vx, vy, z), its negation lies in z > 0
  const vx = x + (x >= 0 ? z : -z), vy = y + (y >= 0 ? z : -z);
  return [-vx, -vy];
}

/**
 * Apply the fixes to the doc (keys `${mesh}:${prim}`): `flips` → the triangles' winding reversed; `closes` → each
 * triangle gets a reversed twin (new vertices copied from its own, normals negated, appended after the primitive's
 * own vertices and indices). Returns { glb: Buffer, stats, dirty }.
 */
/** How far a twin is set apart from an overlapping coplanar twin, a level (m). */
export const TWIN_GAP = 0.0015;
/** On a snow map: a change this close (m) to a roof part is held (guardChanges). */
const ROOF_NEAR = 0.3;
/** Distance from point p to triangle T (three [x, y, z] corners). */
function pointTriDist(p, T) {
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const [a, b, c] = T, ab = sub(b, a), ac = sub(c, a), ap = sub(p, a);
  const d1 = dot(ab, ap), d2 = dot(ac, ap);
  let q;
  if (d1 <= 0 && d2 <= 0) q = a;
  else {
    const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp);
    if (d3 >= 0 && d4 <= d3) q = b;
    else {
      const vc = d1 * d4 - d3 * d2;
      if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); q = [a[0] + ab[0] * v, a[1] + ab[1] * v, a[2] + ab[2] * v]; }
      else {
        const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp);
        if (d6 >= 0 && d5 <= d6) q = c;
        else {
          const vb = d5 * d2 - d1 * d6;
          if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); q = [a[0] + ac[0] * w, a[1] + ac[1] * w, a[2] + ac[2] * w]; }
          else {
            const va = d3 * d6 - d5 * d4;
            if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / ((d4 - d3) + (d5 - d6)); q = [b[0] + (c[0] - b[0]) * w, b[1] + (c[1] - b[1]) * w, b[2] + (c[2] - b[2]) * w]; }
            else { const den = 1 / (va + vb + vc), v = vb * den, w = vc * den; q = [a[0] + ab[0] * v + ac[0] * w, a[1] + ab[1] * v + ac[1] * w, a[2] + ab[2] * v + ac[2] * w]; }
          }
        }
      }
    }
  }
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}
/** The guard's reach behind a twin's plane, in twin levels (a primitive's coplanar twins rarely take more). */
const TWIN_LEVELS = 3;

export function applyFixes(doc, flips = new Map(), closes = new Map()) {
  if (!MeshoptEncoder) throw new Error('applyFixes: the meshoptimizer encoder is not loaded (await init({ encoder: true }))');
  const prs = primitives(doc);
  const byKey = new Map();
  for (const pr of prs) { const k = `${pr.mesh}:${pr.prim}`; if (!byKey.has(k)) byKey.set(k, pr); }
  const J = JSON.parse(JSON.stringify(doc.json));
  const dirty = new Map(); // bufferView → raw bytes (codec domain); may grow (Uint8Array replaced)
  const raw = (bv) => { if (!dirty.has(bv)) dirty.set(bv, doc.view(bv, true).slice()); return dirty.get(bv); };
  const stats = { tris: 0, verts: 0, shared: 0, sharedTris: 0, closedTris: 0, newVerts: 0 };
  const strideOf = (a) => { const bv = J.bufferViews[a.bufferView]; return bv.byteStride || bv.extensions?.EXT_meshopt_compression?.byteStride || COMP[a.componentType].BYTES_PER_ELEMENT * NCOMP[a.type]; };
  const rw = (B, cs) => {
    const dv = new DataView(B.buffer, B.byteOffset, B.byteLength);
    return [(o) => (cs === 1 ? dv.getInt8(o) : cs === 2 ? dv.getInt16(o, true) : dv.getFloat32(o, true)), (o, v) => (cs === 1 ? dv.setInt8(o, v) : cs === 2 ? dv.setInt16(o, v, true) : dv.setFloat32(o, v, true))];
  };
  /** negate the normal (or the tangent's w) of element v of accessor ai, in the codec domain */
  const negate = (ai, v, isTan) => {
    const a = J.accessors[ai], bv = J.bufferViews[a.bufferView], e = bv.extensions?.EXT_meshopt_compression;
    const filt = e?.filter || 'NONE', st = strideOf(a), cs = COMP[a.componentType].BYTES_PER_ELEMENT;
    const [rd, wr] = rw(raw(a.bufferView), cs), o = (a.byteOffset || 0) + v * st;
    if (isTan) { wr(o + 3 * cs, -rd(o + 3 * cs)); return; } // handedness (octahedral keeps w as stored)
    if (filt === 'OCTAHEDRAL') {
      if (cs !== 1 && cs !== 2) throw new Error('octahedral normals: unexpected component size');
      const [nx, ny] = octNegate(rd(o), rd(o + cs), rd(o + 2 * cs));
      wr(o, nx); wr(o + cs, ny);
    } else if (filt === 'NONE') {
      for (let c = 0; c < 3; c++) { const q = rd(o + c * cs); wr(o + c * cs, cs === 4 ? -q : Math.max(-q, cs === 1 ? -127 : -32767)); }
    } else throw new Error(`normals with filter ${filt}`);
  };
  // a primitive's accessors grow (duplicated vertices, twins): appended after its own elements; later accessors in a view shift
  const grow = (ai, extra) => { // insert `extra` (Uint8Array, whole elements) after accessor ai's elements
    const a = J.accessors[ai], st = strideOf(a), B = raw(a.bufferView);
    const at = (a.byteOffset || 0) + a.count * st;
    const nb = new Uint8Array(B.length + extra.length);
    nb.set(B.subarray(0, at), 0); nb.set(extra, at); nb.set(B.subarray(at), at + extra.length);
    dirty.set(a.bufferView, nb);
    J.accessors.forEach((o, i) => { if (i !== ai && o.bufferView === a.bufferView && (o.byteOffset || 0) >= at) o.byteOffset = (o.byteOffset || 0) + extra.length; });
    a.count += extra.length / st;
  };
  /** append copies of vertices `verts` to the primitive (normals negated, tangent w negated); returns their new ids */
  const dupVerts = (p, verts) => {
    const base = J.accessors[p.attributes.POSITION].count;
    for (const [attr, ai] of Object.entries(p.attributes)) {
      const a = J.accessors[ai], st = strideOf(a), B = raw(a.bufferView);
      const extra = new Uint8Array(verts.length * st);
      verts.forEach((v, i) => extra.set(B.subarray((a.byteOffset || 0) + v * st, (a.byteOffset || 0) + (v + 1) * st), i * st));
      const cnt = a.count;
      if (cnt !== base) throw new Error('attributes of unequal counts');
      grow(ai, extra);
      if (attr === 'NORMAL' || attr === 'TANGENT') for (let i = 0; i < verts.length; i++) negate(ai, cnt + i, attr === 'TANGENT');
    }
    const ia = J.accessors[p.indices];
    if (COMP[ia.componentType].BYTES_PER_ELEMENT === 2 && base + verts.length > 65535) throw new Error('new vertices overflow 16-bit indices');
    return new Map(verts.map((v, i) => [v, base + i]));
  };
  const dups = new Map();
  /**
   * Twins of two sheets lying in one plane and overlapping (the two diagonals of an X brace) would fight where they
   * cross — the fight their originals already have on the front, seen now from behind too. Such twin patches are set
   * apart along their own normal (behind their originals), TWIN_GAP a level, the levels coloured so that no two
   * overlapping coplanar twins share one. Positions in the file's own quantization. (1.5 mm: 30× the depth gap that still
   * flips on this GPU at zoom 1 — zfight.mjs calibration — and small enough that the sliver of the original's back a
   * twin set apart leaves at a silhouette stays under a pixel; 6 mm showed as hairlines along the braces at zoom 2.)
   */
  function separateTwins(p, pr, g, src, map, st) {
    const n = src.length, par = Int32Array.from({ length: n }, (_, i) => i);
    const f = (a) => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
    const owner = new Map();
    src.forEach((q, i) => q.forEach((v) => { const o = owner.get(v); if (o === undefined) owner.set(v, i); else par[f(i)] = f(o); }));
    const groups = new Map();
    for (let i = 0; i < n; i++) { const r = f(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(i); }
    const P = g.P, fn = [0, 0, 0];
    const patches = [...groups.values()].map((list) => {
      const nn = [0, 0, 0], mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
      let px = 0, py = 0, pz = 0, k = 0;
      for (const i of list) {
        const [a, b, c] = src[i];
        const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2];
        const vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2];
        fn[0] = uy * vz - uz * vy; fn[1] = uz * vx - ux * vz; fn[2] = ux * vy - uy * vx;
        nn[0] += fn[0] * g.sgn; nn[1] += fn[1] * g.sgn; nn[2] += fn[2] * g.sgn;
        for (const v of [a, b, c]) for (let d = 0; d < 3; d++) { mn[d] = Math.min(mn[d], P[v * 3 + d]); mx[d] = Math.max(mx[d], P[v * 3 + d]); }
        px += P[a * 3]; py += P[a * 3 + 1]; pz += P[a * 3 + 2]; k++;
      }
      const l = Math.hypot(nn[0], nn[1], nn[2]) || 1;
      const nrm = [nn[0] / l, nn[1] / l, nn[2] / l];
      return { list, n: nrm, d: nrm[0] * px / k + nrm[1] * py / k + nrm[2] * pz / k, mn, mx, flat: l > 0 };
    });
    // coplanar + overlapping (same plane within 1.5 mm, boxes overlapping): an edge of the colouring graph
    const lvl = new Int32Array(patches.length);
    for (let i = 0; i < patches.length; i++) {
      const A = patches[i], used = new Set();
      for (let j = 0; j < i; j++) {
        const B = patches[j], dot = A.n[0] * B.n[0] + A.n[1] * B.n[1] + A.n[2] * B.n[2];
        if (Math.abs(dot) < 0.996) continue;
        if (Math.abs(A.d - Math.sign(dot) * B.d) > 0.0015) continue;
        if ([0, 1, 2].some((d) => A.mn[d] > B.mx[d] + 0.001 || B.mn[d] > A.mx[d] + 0.001)) continue;
        used.add(lvl[j]);
      }
      let L = 0; while (used.has(L)) L++;
      lvl[i] = L;
    }
    if (!lvl.some((L) => L > 0)) return;
    // world offset → the file's position units (the node's linear part inverted)
    const M = pr.M, a = [[M[0], M[4], M[8]], [M[1], M[5], M[9]], [M[2], M[6], M[10]]];
    const det = a[0][0] * (a[1][1] * a[2][2] - a[1][2] * a[2][1]) - a[0][1] * (a[1][0] * a[2][2] - a[1][2] * a[2][0]) + a[0][2] * (a[1][0] * a[2][1] - a[1][1] * a[2][0]);
    const inv = [
      [(a[1][1] * a[2][2] - a[1][2] * a[2][1]) / det, (a[0][2] * a[2][1] - a[0][1] * a[2][2]) / det, (a[0][1] * a[1][2] - a[0][2] * a[1][1]) / det],
      [(a[1][2] * a[2][0] - a[1][0] * a[2][2]) / det, (a[0][0] * a[2][2] - a[0][2] * a[2][0]) / det, (a[0][2] * a[1][0] - a[0][0] * a[1][2]) / det],
      [(a[1][0] * a[2][1] - a[1][1] * a[2][0]) / det, (a[0][1] * a[2][0] - a[0][0] * a[2][1]) / det, (a[0][0] * a[1][1] - a[0][1] * a[1][0]) / det],
    ];
    const pa = J.accessors[p.attributes.POSITION], st0 = strideOf(pa), cs = COMP[pa.componentType].BYTES_PER_ELEMENT;
    const B = raw(pa.bufferView), dv = new DataView(B.buffer, B.byteOffset, B.byteLength);
    const scale = pa.normalized ? { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }[pa.componentType] : 1;
    const lim = { 5120: [-128, 127], 5121: [0, 255], 5122: [-32768, 32767], 5123: [0, 65535], 5126: [-Infinity, Infinity] }[pa.componentType];
    const rd = (o) => ({ 5120: () => dv.getInt8(o), 5121: () => dv.getUint8(o), 5122: () => dv.getInt16(o, true), 5123: () => dv.getUint16(o, true), 5126: () => dv.getFloat32(o, true) })[pa.componentType]();
    const wr = (o, v) => ({ 5120: () => dv.setInt8(o, v), 5121: () => dv.setUint8(o, v), 5122: () => dv.setInt16(o, v, true), 5123: () => dv.setUint16(o, v, true), 5126: () => dv.setFloat32(o, v, true) })[pa.componentType]();
    patches.forEach((A, i) => {
      if (!lvl[i]) return;
      const w = [-A.n[0] * TWIN_GAP * lvl[i], -A.n[1] * TWIN_GAP * lvl[i], -A.n[2] * TWIN_GAP * lvl[i]]; // behind the original: along the twin's normal
      const dl = [0, 1, 2].map((r) => (inv[r][0] * w[0] + inv[r][1] * w[1] + inv[r][2] * w[2]) * scale);
      const dq = pa.componentType === 5126 ? dl : dl.map(Math.round);
      if (dq.every((x) => x === 0)) { const k = [0, 1, 2].reduce((b, c) => (Math.abs(dl[c]) > Math.abs(dl[b]) ? c : b), 0); dq[k] = Math.sign(dl[k]) || 1; } // (at least one quantum)
      const vs = new Set(A.list.flatMap((t) => src[t].map((v) => map.get(v))));
      const nv = [...vs].map((v) => [v, [0, 1, 2].map((c) => rd((pa.byteOffset || 0) + v * st0 + c * cs) + dq[c])]);
      if (nv.some(([, q]) => q.some((x) => x < lim[0] || x > lim[1]))) return; // (out of the quantization range: left in the plane)
      for (const [v, q] of nv) q.forEach((x, c) => {
        wr((pa.byteOffset || 0) + v * st0 + c * cs, x);
        if (pa.min) pa.min[c] = Math.min(pa.min[c], x);
        if (pa.max) pa.max[c] = Math.max(pa.max[c], x);
      });
      st.twinsApart = (st.twinsApart || 0) + A.list.length;
    });
  }
  // ---- flips
  const negated = new Set();
  for (const [key, set] of flips) {
    const pr = byKey.get(key), p = pr.p, g = primGeometry(doc, pr);
    const nt = g.tris.length / 3;
    const fn = [0, 0, 0], agree = new Float64Array(g.nv), usedKeep = new Uint8Array(g.nv), usedFlip = new Uint8Array(g.nv);
    for (let t = 0; t < nt; t++) {
      const fl = set.has(t);
      for (let k = 0; k < 3; k++) { const v = g.tris[t * 3 + k]; if (fl) usedFlip[v] = 1; else usedKeep[v] = 1; }
      if (!fl || !g.N) continue;
      faceN(g, t, fn);
      for (let k = 0; k < 3; k++) { const v = g.tris[t * 3 + k]; agree[v] += (fn[0] * g.N[v * 3] + fn[1] * g.N[v * 3 + 1] + fn[2] * g.N[v * 3 + 2]) * g.sgn; }
    }
    // normals that agreed with the wrong winding turn with it; a vertex a kept triangle shares: its triangles stay
    const negV = new Set();
    for (let v = 0; v < g.nv; v++) if (usedFlip[v] && agree[v] > 0) negV.add(v);
    // a vertex a kept triangle shares (its normal must stay for that one): the flipped triangles get a copy of it
    const bad = new Set([...negV].filter((v) => usedKeep[v]));
    const final = [...set].sort((x, y) => x - y);
    stats.shared += bad.size;
    const used = new Set(); for (const t of final) for (let k = 0; k < 3; k++) used.add(g.tris[t * 3 + k]);
    if (p.indices == null) throw new Error('non-indexed primitive: not supported');
    const ia = J.accessors[p.indices], isz = COMP[ia.componentType].BYTES_PER_ELEMENT, ist = strideOf(ia);
    const ib = raw(ia.bufferView), idv = new DataView(ib.buffer, ib.byteOffset, ib.byteLength);
    const get = (o) => (isz === 2 ? idv.getUint16(o, true) : idv.getUint32(o, true)), put = (o, v) => (isz === 2 ? idv.setUint16(o, v, true) : idv.setUint32(o, v, true));
    for (const t of final) {
      const o1 = (ia.byteOffset || 0) + (t * 3 + 1) * ist, o2 = (ia.byteOffset || 0) + (t * 3 + 2) * ist;
      const x = get(o1), y = get(o2); put(o1, y); put(o2, x);
    }
    stats.tris += final.length;
    if (bad.size) {
      const list = [...bad].sort((x, y) => x - y), map = dupVerts(p, list); // (normals of the copies negated there)
      dups.set(key, list);
      stats.dupVerts = (stats.dupVerts || 0) + list.length;
      const ib2 = raw(ia.bufferView), dv2 = new DataView(ib2.buffer, ib2.byteOffset, ib2.byteLength), ia2 = J.accessors[p.indices];
      for (const t of final) for (let k = 0; k < 3; k++) {
        const o = (ia2.byteOffset || 0) + (t * 3 + k) * ist, v = isz === 2 ? dv2.getUint16(o, true) : dv2.getUint32(o, true);
        if (map.has(v)) (isz === 2 ? dv2.setUint16(o, map.get(v), true) : dv2.setUint32(o, map.get(v), true));
      }
    }
    for (const v of negV) {
      if (!used.has(v) || bad.has(v)) continue;
      for (const [attr, isTan] of [['NORMAL', false], ['TANGENT', true]]) {
        const ai = p.attributes[attr];
        if (ai == null || negated.has(`${ai}:${v}`)) continue;
        negated.add(`${ai}:${v}`);
        negate(ai, v, isTan);
        if (!isTan) stats.verts++;
      }
    }
  }
  // ---- closes: reversed twins appended to the primitive
  for (const [key, set] of closes) {
    const pr = byKey.get(key), p = pr.p, g = primGeometry(doc, pr);
    const tris = [...set].sort((x, y) => x - y);
    // (the source corners as the file has them now: flipped triangles read after their swap)
    const I0 = J.accessors[p.indices], isz = COMP[I0.componentType].BYTES_PER_ELEMENT, ist0 = strideOf(I0);
    const ib0 = raw(I0.bufferView), dv0 = new DataView(ib0.buffer, ib0.byteOffset, ib0.byteLength);
    const corner = (t, k) => { const o = (I0.byteOffset || 0) + (t * 3 + k) * ist0; return isz === 2 ? dv0.getUint16(o, true) : dv0.getUint32(o, true); };
    const src = tris.map((t) => [corner(t, 0), corner(t, 1), corner(t, 2)]);
    const verts = [...new Set(src.flat())].sort((x, y) => x - y);
    const map = dupVerts(p, verts);
    separateTwins(p, pr, g, src, map, stats);
    const extra = new Uint8Array(tris.length * 3 * isz), edv = new DataView(extra.buffer);
    tris.forEach((t, i) => {
      const q = [map.get(src[i][0]), map.get(src[i][2]), map.get(src[i][1])];
      q.forEach((v, k) => (isz === 2 ? edv.setUint16((i * 3 + k) * 2, v, true) : edv.setUint32((i * 3 + k) * 4, v, true)));
    });
    grow(p.indices, extra);
    stats.closedTris += tris.length; stats.newVerts += verts.length;
  }
  // ---- re-encode the dirty views; the fallback buffer's layout and the binary buffer re-laid in the same order
  for (const [i, B] of dirty) {
    const bv = J.bufferViews[i], e = bv.extensions?.EXT_meshopt_compression;
    if (e) { e.count = B.length / e.byteStride; bv.byteLength = B.length; } else bv.byteLength = B.length;
  }
  const align = (n) => (n + 3) & ~3;
  // fallback buffer (meshopt): views keep their order, offsets re-packed only after a view that grew
  const fb = J.bufferViews.map((bv, i) => ({ bv, i })).filter((x) => x.bv.extensions?.EXT_meshopt_compression && (x.bv.buffer ?? 0) !== 0).sort((x, y) => (x.bv.byteOffset || 0) - (y.bv.byteOffset || 0));
  if (fb.length) {
    let cur = 0, shift = 0;
    for (const x of fb) {
      const was = x.bv.byteOffset || 0, at = Math.max(was + shift, align(cur));
      shift = at - was; x.bv.byteOffset = at; cur = at + x.bv.byteLength;
      if (x.bv.byteOffset === 0) delete x.bv.byteOffset;
    }
    const buf = J.buffers[fb[0].bv.buffer];
    buf.byteLength = Math.max(buf.byteLength + shift, cur);
  }
  const regions = [];
  J.bufferViews.forEach((bv, i) => {
    const e = bv.extensions?.EXT_meshopt_compression;
    if (e) regions.push({ i, off: e.byteOffset || 0, len: e.byteLength, ext: e });
    else if ((bv.buffer ?? 0) === 0) regions.push({ i, off: bv.byteOffset || 0, len: bv.byteLength, ext: null, plain: true });
  });
  regions.sort((a, b) => a.off - b.off);
  const parts = [];
  let cur = 0;
  for (const r of regions) {
    let bytes;
    if (dirty.has(r.i)) bytes = r.ext ? Buffer.from(MeshoptEncoder.encodeGltfBuffer(dirty.get(r.i), r.ext.count, r.ext.byteStride, r.ext.mode)) : Buffer.from(dirty.get(r.i));
    else bytes = doc.bin.subarray(r.off, r.off + (r.ext ? r.ext.byteLength : doc.json.bufferViews[r.i].byteLength));
    const at = align(cur);
    if (at > cur) parts.push(Buffer.alloc(at - cur));
    parts.push(bytes);
    if (r.ext) { r.ext.byteOffset = at; r.ext.byteLength = bytes.length; if (!at) delete r.ext.byteOffset; } else { J.bufferViews[r.i].byteOffset = at; J.bufferViews[r.i].byteLength = bytes.length; if (!at) delete J.bufferViews[r.i].byteOffset; }
    cur = at + bytes.length;
  }
  const bin = Buffer.concat(parts);
  J.buffers[0].byteLength = bin.length;
  return { glb: writeGlb(J, bin), stats, dirty: [...dirty.keys()], dups };
}

/**
 * Compare two docs accessor by accessor (decoded, filtered values) over the original elements; with `closes` (the map
 * applyFixes was given) the appended twins are checked too (each a copy of its source vertex, normal negated, tangent
 * w negated; each twin triangle the reversed source). Returns { swapped, rotated, negN, negW, twins, other: [] }.
 */
export function diffDocs(a, b, closes = new Map(), dups = new Map()) {
  const out = { swapped: 0, rotated: 0, negN: 0, negW: 0, twins: 0, other: [] };
  const Ja = a.json, Jb = b.json;
  const strip = (J) => {
    const c = JSON.parse(JSON.stringify(J));
    c.bufferViews.forEach((bv) => { delete bv.byteOffset; delete bv.byteLength; const e = bv.extensions?.EXT_meshopt_compression; if (e) { delete e.byteOffset; delete e.byteLength; delete e.count; } });
    c.buffers.forEach((x) => delete x.byteLength);
    c.accessors.forEach((x) => { delete x.byteOffset; delete x.count; delete x.min; delete x.max; }); // (bounds: a twin set apart may widen them)
    c.meshes.forEach((m) => m.primitives.forEach((q) => { if (q.extras) { delete q.extras[RECORD]; if (!Object.keys(q.extras).length) delete q.extras; } }));
    return JSON.stringify(c);
  };
  if (strip(Ja) !== strip(Jb)) out.other.push('json differs beyond buffer layout / counts');
  const role = new Map(), canonOf = new Map();
  Ja.meshes.forEach((m, mi) => m.primitives.forEach((p, pi) => {
    if (p.indices != null) role.set(p.indices, 'INDICES');
    for (const [k, v] of Object.entries(p.attributes)) role.set(v, k);
    // an index of the fixed file → the original vertex it stands for (a flipped triangle's copy of a shared vertex)
    const d = dups.get(`${mi}:${pi}`), n0 = Ja.accessors[p.attributes.POSITION].count;
    if (p.indices != null && d) canonOf.set(p.indices, (v) => (v >= n0 && v < n0 + d.length ? d[v - n0] : v));
  }));
  const grown = new Set();
  Ja.accessors.forEach((acc, i) => {
    if (acc.bufferView == null) return;
    const A = a.accessor(i), B = b.accessor(i), r = role.get(i) || 'other';
    if (B.count !== A.count) grown.add(i);
    if (r === 'INDICES') {
      for (let t = 0; t < acc.count; t += 3) {
        const cn = canonOf.get(i) || ((v) => v);
        const x = [A.get(t, 0), A.get(t + 1, 0), A.get(t + 2, 0)], y = [cn(B.get(t, 0)), cn(B.get(t + 1, 0)), cn(B.get(t + 2, 0))];
        if (x[0] === y[0] && x[1] === y[1] && x[2] === y[2]) continue;
        const rot = (q) => [q, [q[1], q[2], q[0]], [q[2], q[0], q[1]]];
        const eq = (p, q) => p[0] === q[0] && p[1] === q[1] && p[2] === q[2];
        if (rot(x).some((q) => eq(q, y))) out.rotated++; // the codec may start a triangle at another corner: same winding
        else if (rot([x[0], x[2], x[1]]).some((q) => eq(q, y))) out.swapped++;
        else out.other.push(`accessor ${i} triangle ${t / 3} changed`);
      }
      return;
    }
    for (let e = 0; e < acc.count; e++) {
      let same = true;
      for (let c = 0; c < A.n; c++) if (A.rawGet(e, c) !== B.rawGet(e, c)) same = false;
      if (same) continue;
      if (r === 'NORMAL' && [0, 1, 2].every((c) => A.rawGet(e, c) === -B.rawGet(e, c) || (A.rawGet(e, c) === -128 && B.rawGet(e, c) === 127))) { out.negN++; continue; }
      if (r === 'TANGENT' && [0, 1, 2].every((c) => A.rawGet(e, c) === B.rawGet(e, c)) && A.rawGet(e, 3) === -B.rawGet(e, 3)) { out.negW++; continue; }
      if (out.other.length < 20) out.other.push(`accessor ${i} (${r}) element ${e} changed`);
    }
  });
  // the twins
  const seen = new Set(), done = new Set();
  for (const pr of primitives(a)) {
    const key = `${pr.mesh}:${pr.prim}`;
    if (done.has(key)) continue;
    done.add(key);
    const set = closes.get(key) || new Set(), p = pr.p, dl = dups.get(key) || [];
    const accs = [p.indices, ...Object.values(p.attributes)];
    if (!set.size && !dl.length) { for (const ai of accs) if (grown.has(ai)) out.other.push(`accessor ${ai} grew without a close`); continue; }
    const tris = [...set].sort((x, y) => x - y), Ia = a.accessor(p.indices), Ib = b.accessor(p.indices);
    const src = (t, k) => Ia.get(t * 3 + k, 0);
    const verts = [...new Set(tris.flatMap((t) => [src(t, 0), src(t, 1), src(t, 2)]))].sort((x, y) => x - y);
    const base = Ja.accessors[p.attributes.POSITION].count + dl.length, map = new Map(verts.map((v, i) => [v, base + i]));
    out.dups = (out.dups || 0) + dl.length;
    if (Ib.count !== Ia.count + tris.length * 3) out.other.push(`${key}: index count`);
    tris.forEach((t, i) => {
      const e = Ia.count + i * 3, y = [Ib.get(e, 0), Ib.get(e + 1, 0), Ib.get(e + 2, 0)], want = [map.get(src(t, 0)), map.get(src(t, 2)), map.get(src(t, 1))];
      const rot = [want, [want[1], want[2], want[0]], [want[2], want[0], want[1]]];
      if (!rot.some((q) => q[0] === y[0] && q[1] === y[1] && q[2] === y[2])) out.other.push(`${key}: twin ${i} wrong`);
      else out.twins++;
    });
    for (const [attr, ai] of Object.entries(p.attributes)) {
      if (seen.has(ai)) continue;
      seen.add(ai);
      const A = a.accessor(ai), B = b.accessor(ai);
      if (B.count !== A.count + dl.length + verts.length) { out.other.push(`${key}: ${attr} count`); continue; }
      [...dl, ...verts].forEach((v, i) => {
        for (let c = 0; c < A.n; c++) {
          const x = A.rawGet(v, c), y = B.rawGet(A.count + i, c);
          const twin = i >= dl.length;
          const ok = attr === 'NORMAL' && c < 3 ? x === -y || (x === -128 && y === 127) : attr === 'TANGENT' && c === 3 ? x === -y : attr === 'POSITION' && twin ? Math.abs(x - y) <= 64 : x === y; // (a twin set apart: a few mm)
          if (!ok && out.other.length < 20) out.other.push(`${key}: ${attr} twin ${i}.${c}`);
        }
      });
    }
  }
  return out;
}


// ------------------------------------------------------------------ what gameplay measures (the authored winding)
/**
 * Gameplay measures the art's triangles (world/placement-visual.js: tops raycast front faces only, solids, overheads;
 * engine/gameplay-geometry.js): a face turned the right way round must not move a nav cell or a deck. Every changed
 * primitive carries in its glTF `extras` the record of the authored (master) triangles — `src/art/gameplay-winding.js`
 * rebuilds that index at load and registers it as the primitive's gameplay geometry:
 *   { tris: authored triangle count (the twins come after), verts: authored vertex count,
 *     flip: [start, count, …] triangles whose 2nd and 3rd corner are swapped back,
 *     rot: [t, r, …] triangles whose corners then start r places on (the codec may start one at another corner),
 *     dup: [v, …] the authored vertex of each copy appended after `verts` }
 */
/** The record that rebuilds `master` (authored index, `verts` vertices) from `cur` (whose vertices ≥ verts are copies:
 * `dupOf(v)` → authored vertex). Throws when a triangle is not the authored one turned / rotated. */
export function makeRecord(master, verts, cur, dupOf, eqv = (a, b) => a === b) {
  const tris = master.length / 3, flip = [], rot = [];
  const map = (v) => (v >= verts ? dupOf(v) : v);
  let run = -1;
  for (let t = 0; t < tris; t++) {
    const m = [master[t * 3], master[t * 3 + 1], master[t * 3 + 2]], d = [map(cur[t * 3]), map(cur[t * 3 + 1]), map(cur[t * 3 + 2])];
    let found = null;
    for (const f of [0, 1]) {
      const q = f ? [d[0], d[2], d[1]] : d;
      for (let r = 0; r < 3 && !found; r++) if (eqv(q[r], m[0]) && eqv(q[(r + 1) % 3], m[1]) && eqv(q[(r + 2) % 3], m[2])) found = [f, r];
      if (found) break;
    }
    if (!found) throw new Error(`makeRecord: triangle ${t} is not the authored one`);
    if (found[0]) { if (run >= 0 && flip[run] + flip[run + 1] === t) flip[run + 1]++; else { flip.push(t, 1); run = flip.length - 2; } }
    if (found[1]) rot.push(t, found[1]);
  }
  let top = verts - 1; // the highest copy the authored triangles use (the twins' vertices come after)
  for (let i = 0; i < tris * 3; i++) if (cur[i] > top) top = cur[i];
  const rec = { tris, verts };
  if (flip.length) rec.flip = flip;
  if (rot.length) rec.rot = rot;
  if (top >= verts) { rec.dup = []; for (let v = verts; v <= top; v++) rec.dup.push(dupOf(v)); }
  return rec;
}

/** The current index of a primitive (decoded) as a Uint32Array. */
export function indexOf(doc, p) {
  const I = doc.accessor(p.indices), out = new Uint32Array(I.count);
  for (let i = 0; i < I.count; i++) out[i] = I.get(i, 0);
  return out;
}

/**
 * Write (or refresh) the records of `doc` (a fixed file) against `master` (the authored file: same meshes and
 * primitives). Copies appended after the authored vertices are matched to their authored vertex by every attribute but
 * the normal and tangent (which they negate). Returns { glb, n } — only the JSON changes.
 */
export function writeRecords(master, doc) {
  const J = JSON.parse(JSON.stringify(doc.json));
  let n = 0;
  J.meshes.forEach((m, mi) => m.primitives.forEach((p, pi) => {
    const mp = master.json.meshes[mi]?.primitives?.[pi];
    if (!mp || mp.indices == null || p.indices == null) return;
    const mi_ = indexOf(master, mp), ci = indexOf(doc, p);
    const verts = master.json.accessors[mp.attributes.POSITION].count;
    const same = mi_.length === ci.length && mi_.every((v, i) => v === ci[i]);
    if (same) { if (p.extras) { delete p.extras[RECORD]; if (!Object.keys(p.extras).length) delete p.extras; } return; }
    // copies: the authored vertex with the same attributes (normal / tangent w negated)
    const names = Object.keys(p.attributes);
    const acc = Object.fromEntries(names.map((k) => [k, doc.accessor(p.attributes[k])]));
    // (decoded values; a copy's normal and tangent handedness are the authored ones negated)
    const key = (v, copy) => names.map((k) => { const A = acc[k], r = []; for (let c = 0; c < A.n; c++) { const x = A.rawGet(v, c), neg = copy && ((k === 'NORMAL' && c < 3) || (k === 'TANGENT' && c === 3)); r.push(neg ? (0 - x) | 0 : x); } return r.join(','); }).join('|');
    const byKey = new Map();
    for (let v = 0; v < verts; v++) { const k = key(v, false); if (!byKey.has(k)) byKey.set(k, v); }
    const used = new Set(); for (let i = 0; i < mi_.length; i++) used.add(mi_[i]);
    const dupOf = (v) => {
      const k = key(v, true);
      let u = byKey.get(k);
      if (u !== undefined && !used.has(u)) { for (let w = 0; w < verts; w++) if (used.has(w) && key(w, false) === k) { u = w; break; } }
      if (u === undefined) throw new Error(`writeRecords: copy ${v} has no authored vertex`);
      return u;
    };
    // (two authored vertices alike in every attribute are one to gameplay: the same corner)
    const P = master.accessor(mp.attributes.POSITION, true), Q = doc.accessor(p.attributes.POSITION, true);
    const eqv = (a, b) => a === b || (P.rawGet(a, 0) === P.rawGet(b, 0) && P.rawGet(a, 1) === P.rawGet(b, 1) && P.rawGet(a, 2) === P.rawGet(b, 2));
    const rec = makeRecord(mi_, verts, ci, dupOf, eqv);
    // verify: the rebuilt authored index draws the master's triangles, corner for corner (positions in the fixed file)
    const back = authoredIndex(ci, rec);
    const posEq = (a, b) => [0, 1, 2].every((c) => Q.rawGet(a, c) === P.rawGet(b, c));
    if (back.length !== mi_.length || back.some((v, i) => !posEq(v, mi_[i]))) throw new Error('writeRecords: the record does not rebuild the authored triangles');
    p.extras = { ...(p.extras || {}), [RECORD]: rec };
    n++;
  }));
  return { glb: writeGlb(J, doc.bin), n };
}

// ------------------------------------------------------------------ review image (one view, software)
/**
 * One orthographic view of the asset (pitch / yaw as the game camera), shaded by the face normal: what is the nearest
 * surface and from which side. RGB Uint8Array (w × h). `flips` (Map prim → Set tris) are drawn as flipped (`after`) or
 * tinted (`mark`). Back faces seen are red, double-sided / skipped materials blue-grey.
 */
export function reviewImage(doc, o = {}) {
  const prs = primitives(doc), pitch = o.pitch ?? 40, yaw = o.yaw ?? 15, res = o.res ?? 720, flips = o.flips || new Map();
  const geos = prs.map((pr) => ({ pr, g: primGeometry(doc, pr) }));
  let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const { g } of geos) if (g) for (let i = 0; i < g.nv; i++) for (let d = 0; d < 3; d++) { const v = g.P[i * 3 + d]; if (v < mn[d]) mn[d] = v; if (v > mx[d]) mx[d] = v; }
  const ctr = o.center || [(mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, (mn[2] + mx[2]) / 2];
  const rad = o.radius || Math.hypot(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]) / 2;
  const px = (2 * rad) / res, R = res;
  const pr_ = (pitch * Math.PI) / 180, yr = (yaw * Math.PI) / 180;
  const d = [Math.cos(pr_) * Math.sin(yr), -Math.sin(pr_), Math.cos(pr_) * Math.cos(yr)], r = [Math.cos(yr), 0, -Math.sin(yr)];
  const u = [d[1] * r[2] - d[2] * r[1], d[2] * r[0] - d[0] * r[2], d[0] * r[1] - d[1] * r[0]];
  const zb = new Float32Array(R * R).fill(Infinity), col = new Uint8Array(R * R * 3).fill(30);
  const L = [0.45, 0.8, 0.4], fn = [0, 0, 0];
  geos.forEach(({ pr, g }, gi) => {
    if (!g) return;
    const m = pr.mat, blend = m.alphaMode === 'BLEND';
    if (blend) return;
    const fl = flips.get(`${pr.mesh}:${pr.prim}`), cl = o.closes?.get(`${pr.mesh}:${pr.prim}`);
    const P = g.P, nt = g.tris.length / 3;
    const sx = new Float64Array(g.nv), sy = new Float64Array(g.nv), sz = new Float64Array(g.nv);
    for (let v = 0; v < g.nv; v++) {
      const x = P[v * 3] - ctr[0], y = P[v * 3 + 1] - ctr[1], z = P[v * 3 + 2] - ctr[2];
      sx[v] = (x * r[0] + y * r[1] + z * r[2] + rad) / px - 0.5;
      sy[v] = R - 1 - ((x * u[0] + y * u[1] + z * u[2] + rad) / px - 0.5);
      sz[v] = x * d[0] + y * d[1] + z * d[2];
    }
    const two = !!m.doubleSided || m.alphaMode === 'MASK';
    for (let t = 0; t < nt; t++) {
      faceN(g, t, fn);
      const isF = fl?.has(t);
      if (isF && o.after) { fn[0] = -fn[0]; fn[1] = -fn[1]; fn[2] = -fn[2]; }
      const l = Math.hypot(fn[0], fn[1], fn[2]) || 1;
      let front = fn[0] * d[0] + fn[1] * d[1] + fn[2] * d[2] < 0;
      if (o.after && cl?.has(t)) front = true; // its twin shows from behind
      const sh = 0.35 + 0.65 * Math.abs((fn[0] * L[0] + fn[1] * L[1] + fn[2] * L[2]) / l);
      let c;
      if (two) c = [120 * sh, 140 * sh, 165 * sh];
      else if (isF && o.mark) c = [70 * sh, 230 * sh, 90 * sh];
      else if (cl?.has(t) && o.mark) c = [240 * sh, 200 * sh, 40 * sh];
      else if (!front) c = [235, 40 * sh, 40 * sh];
      else c = [200 * sh, 196 * sh, 186 * sh];
      const a = g.tris[t * 3], b = g.tris[t * 3 + 1], cc = g.tris[t * 3 + 2];
      const ax = sx[a], ay = sy[a], bx = sx[b], by = sy[b], cx = sx[cc], cy = sy[cc];
      const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      if (Math.abs(area) < 1e-12) continue;
      const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx))), x1 = Math.min(R - 1, Math.floor(Math.max(ax, bx, cx)));
      const y0 = Math.max(0, Math.ceil(Math.min(ay, by, cy))), y1 = Math.min(R - 1, Math.floor(Math.max(ay, by, cy)));
      const ia = 1 / area;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const w0 = ((bx - x) * (cy - y) - (by - y) * (cx - x)) * ia, w1 = ((cx - x) * (ay - y) - (cy - y) * (ax - x)) * ia, w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        const z = w0 * sz[a] + w1 * sz[b] + w2 * sz[cc], k = y * R + x;
        if (z < zb[k]) { zb[k] = z; col[k * 3] = c[0]; col[k * 3 + 1] = c[1]; col[k * 3 + 2] = c[2]; }
      }
    }
  });
  return { w: R, h: R, rgb: col };
}
