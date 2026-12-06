/**
 * Coplanar separation for the Paris (m15) GLBs, offline (tools/art/bake-paris-coplanar.mjs; z-fighting fix, user 12-05:
 * "Fix z fighting across all missions", "No two coplanar surfaces with different texture").
 *
 * The Blender-made Paris models are boxes (a trim strip, a sill, a plinth, a pier cap: 12 triangles welded by position)
 * laid against each other; where two of them share a plane and overlap, the depth buffer cannot order them. Here every
 * box ("piece": one mesh's triangles joined by shared vertex positions; two boxes laid one into the other are split, see
 * splitDoubled) is a rigid unit:
 *  - contacts: same-facing triangles of two different pieces (normals within 4°) whose planes come within T (0.8 mm) of
 *    each other over their overlap — measured at the overlap's own corners, in a frame centred on the model (the city
 *    blocks are in world coordinates, 300-600 m from the origin: never a plane constant n·p);
 *  - each contact keeps the side the player sees on master (the face lying in front on average there; a true tie:
 *    the smaller piece in front, as a sill on its ledge) and the smaller piece moves, WHOLE, along the contact normal:
 *    in front by S (2 mm) past the other face's nearest point, or behind it by S (then 4, then 8 mm);
 *  - a move is taken only if it brings the piece within T of no other face (else the other piece moves, else a bigger
 *    step) and stays within CAP (12 mm); the whole model is scanned again after each round (a moved box can meet a
 *    third face) until nothing changes.
 * The result: one translation per moved piece (a plan entry per triangle, the same offset for all of a piece's
 * triangles), never a corner on its own, never more than CAP.
 * @module tools/art/paris-coplanar-core
 */
import * as THREE from 'three';

export const SEP = { T: 0.0008, S: 0.002, CAP: 0.012, cos: Math.cos((4 * Math.PI) / 180), minArea: 1e-6, cell: 1.0 };

/**
 * A model's triangles in its root frame, re-centred: {n, pos (Float64 t*9), nrm (t*3), lo/hi (t*3), mesh, piece, loc
 * (index of the triangle's first corner in its mesh's index / position order), meshes [{o, key}], pieces [{mesh, tris,
 * area}], centre}. `planMeshes` gives the plan's mesh order / keys (art/coplanar-baked.js).
 */
export function modelTriangles(root, planMeshes) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const list = planMeshes(root);
  const box = new THREE.Box3(), v = new THREE.Vector3();
  const mats = list.map(({ o }) => new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
  list.forEach(({ o }, mi) => { const P = o.geometry.getAttribute('position'); for (let i = 0; i < P.count; i++) box.expandByPoint(v.fromBufferAttribute(P, i).applyMatrix4(mats[mi])); });
  const C = box.getCenter(new THREE.Vector3());
  let n = 0;
  for (const { o } of list) { const g = o.geometry; n += (g.index ? g.index.count : g.getAttribute('position').count) / 3; }
  const pos = new Float64Array(n * 9), nrm = new Float64Array(n * 3), lo = new Float64Array(n * 3), hi = new Float64Array(n * 3);
  const mesh = new Int32Array(n), piece = new Int32Array(n), loc = new Int32Array(n), area = new Float64Array(n);
  const pieces = [];
  let t = 0;
  list.forEach(({ o }, mi) => {
    const g = o.geometry, P = g.getAttribute('position'), I = g.index, nt = (I ? I.count : P.count) / 3;
    // vertices welded by position (0.1 mm) → pieces (union-find over the triangles' corners)
    const wp = new Float64Array(P.count * 3);
    for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(mats[mi]).sub(C); wp[i * 3] = v.x; wp[i * 3 + 1] = v.y; wp[i * 3 + 2] = v.z; }
    const par = new Int32Array(P.count).map((_, i) => i);
    const find = (x) => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
    const unite = (a, b) => { a = find(a); b = find(b); if (a !== b) par[a] = b; };
    const key = new Map(), pk = new Int32Array(P.count);
    for (let i = 0; i < P.count; i++) {
      const k = `${Math.round(wp[i * 3] * 1e4)},${Math.round(wp[i * 3 + 1] * 1e4)},${Math.round(wp[i * 3 + 2] * 1e4)}`;
      const j = key.get(k); if (j === undefined) { key.set(k, i); pk[i] = i; } else { unite(i, j); pk[i] = j; }
    }
    for (let k = 0; k < nt; k++) { const a = I ? I.getX(k * 3) : k * 3; unite(a, I ? I.getX(k * 3 + 1) : k * 3 + 1); unite(a, I ? I.getX(k * 3 + 2) : k * 3 + 2); }
    const pid = new Map(), t0 = t, p0 = pieces.length;
    for (let k = 0; k < nt; k++, t++) {
      const c = [0, 1, 2].map((q) => (I ? I.getX(k * 3 + q) : k * 3 + q));
      for (let q = 0; q < 3; q++) for (let s = 0; s < 3; s++) pos[t * 9 + q * 3 + s] = wp[c[q] * 3 + s];
      const ax = pos[t * 9 + 3] - pos[t * 9], ay = pos[t * 9 + 4] - pos[t * 9 + 1], az = pos[t * 9 + 5] - pos[t * 9 + 2];
      const bx = pos[t * 9 + 6] - pos[t * 9], by = pos[t * 9 + 7] - pos[t * 9 + 1], bz = pos[t * 9 + 8] - pos[t * 9 + 2];
      let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
      const l = Math.hypot(nx, ny, nz);
      area[t] = l / 2;
      if (l > 0) { nx /= l; ny /= l; nz /= l; }
      nrm[t * 3] = nx; nrm[t * 3 + 1] = ny; nrm[t * 3 + 2] = nz;
      for (let s = 0; s < 3; s++) { lo[t * 3 + s] = Math.min(pos[t * 9 + s], pos[t * 9 + 3 + s], pos[t * 9 + 6 + s]); hi[t * 3 + s] = Math.max(pos[t * 9 + s], pos[t * 9 + 3 + s], pos[t * 9 + 6 + s]); }
      mesh[t] = mi; loc[t] = k * 3;
      const r = find(c[0]);
      let p = pid.get(r);
      if (p === undefined) { p = pieces.length; pid.set(r, p); pieces.push({ mesh: mi, tris: [], area: 0 }); }
      piece[t] = p; pieces[p].tris.push(t); pieces[p].area += area[t];
    }
    splitDoubled({ pos, nrm }, pieces, p0, piece, area, (tt) => [0, 1, 2].map((q) => (I ? I.getX((tt - t0) * 3 + q) : (tt - t0) * 3 + q)), pk, P.count);
  });
  return { n, pos, nrm, lo, hi, mesh, piece, loc, area, meshes: list, pieces, centre: C };
}

/**
 * Pieces welded by position can be two boxes laid one into the other (a short post in a tall one, a doubled sill: they
 * share their footprint's corners, often their very vertices) — their coplanar faces then overlap inside one piece,
 * where no piece move can part them. Such a piece (its faces overlapping each other) is split into its boxes: its
 * triangles joined along the edges exactly two of them share (a box's own edges, a quad's diagonal) unless those two
 * lie on each other (two open-bottomed boxes' sides share their bottom edge) — not along an edge of three or more
 * (where the boxes meet). Kept whole when the split does not part an overlap. The first box keeps the piece's number,
 * the others take new ones. (Boxes split so can share vertices: the runtime gives a moved box copies of those.)
 */
function splitDoubled(T, pieces, p0, piece, area, corners, pk, nv) {
  const p1 = pieces.length;
  for (let p = p0; p < p1; p++) {
    const tris = pieces[p].tris;
    if (tris.length < 13 || tris.length > 400) continue;
    const over = new Set(), pairs = [];
    for (let i = 0; i < tris.length; i++) for (let j = i + 1; j < tris.length; j++) {
      const c = contact(T, tris[i], tris[j]);
      if (!c) continue;
      over.add(`${tris[i]}|${tris[j]}`); over.add(`${tris[j]}|${tris[i]}`);
      if (Math.max(Math.abs(c.gmin), Math.abs(c.gmax)) < SEP.T) pairs.push([tris[i], tris[j]]);
    }
    if (!pairs.length) continue;
    const edges = new Map();
    for (const tt of tris) {
      const c = corners(tt);
      for (let q = 0; q < 3; q++) {
        const a = pk[c[q]], b = pk[c[(q + 1) % 3]];
        if (a === b) continue;
        const e = a < b ? a * nv + b : b * nv + a;
        let l = edges.get(e); if (!l) edges.set(e, l = []); l.push(tt);
      }
    }
    const par = new Map(tris.map((tt) => [tt, tt]));
    const find = (x) => { while (par.get(x) !== x) { const g = par.get(par.get(x)); par.set(x, g); x = g; } return x; };
    for (const l of edges.values()) if (l.length === 2 && !over.has(`${l[0]}|${l[1]}`)) { const a = find(l[0]), b = find(l[1]); if (a !== b) par.set(a, b); }
    const sub = new Map();
    for (const tt of tris) { const r = find(tt); let l = sub.get(r); if (!l) sub.set(r, l = []); l.push(tt); }
    if (sub.size < 2 || !pairs.some(([a, b]) => find(a) !== find(b))) continue;
    [...sub.values()].forEach((l, k) => {
      const q = k === 0 ? p : pieces.length;
      if (k) pieces.push({ mesh: pieces[p].mesh, tris: [], area: 0 });
      pieces[q].tris = l; pieces[q].area = l.reduce((s2, tt) => s2 + area[tt], 0);
      for (const tt of l) piece[tt] = q;
    });
  }
}

/** A uniform grid of the triangles' boxes (grown by `pad`), at their current offsets. near(t, f): each triangle whose
 *  cells meet t's (t's box at its piece's current offset, grown by `pad`), once. */
function grid(M, off, pad, cell) {
  const G = new Map(), K = 2048, key = (x, y, z) => ((x + 1024) * K + (y + 1024)) * K + (z + 1024);
  const stamp = new Int32Array(M.n).fill(-1);
  let qid = 0;
  const cellsOf = (t, f) => {
    const o = off[M.piece[t]];
    const ox = o ? o[0] : 0, oy = o ? o[1] : 0, oz = o ? o[2] : 0;
    const x0 = Math.floor((M.lo[t * 3] + ox - pad) / cell), x1 = Math.floor((M.hi[t * 3] + ox + pad) / cell);
    const y0 = Math.floor((M.lo[t * 3 + 1] + oy - pad) / cell), y1 = Math.floor((M.hi[t * 3 + 1] + oy + pad) / cell);
    const z0 = Math.floor((M.lo[t * 3 + 2] + oz - pad) / cell), z1 = Math.floor((M.hi[t * 3 + 2] + oz + pad) / cell);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) f(key(x, y, z));
  };
  for (let t = 0; t < M.n; t++) if (M.area[t] > 1e-9) cellsOf(t, (k) => { let l = G.get(k); if (!l) G.set(k, l = []); l.push(t); });
  return {
    near: (t, f) => {
      const q = qid++;
      cellsOf(t, (k) => { const l = G.get(k); if (l) for (let i = 0; i < l.length; i++) { const u = l[i]; if (stamp[u] !== q) { stamp[u] = q; f(u); } } });
    },
  };
}

/** Cheap pre-test of a pair before contact(): two pieces, same facing, b's corners not all far off a's plane. */
function maybe(M, a, b, oa, ob) {
  if (M.piece[a] === M.piece[b]) return false;
  const nx = M.nrm[a * 3], ny = M.nrm[a * 3 + 1], nz = M.nrm[a * 3 + 2];
  if (nx * M.nrm[b * 3] + ny * M.nrm[b * 3 + 1] + nz * M.nrm[b * 3 + 2] < SEP.cos) return false;
  const ax = M.pos[a * 9] + (oa ? oa[0] : 0), ay = M.pos[a * 9 + 1] + (oa ? oa[1] : 0), az = M.pos[a * 9 + 2] + (oa ? oa[2] : 0);
  const bx = ob ? ob[0] : 0, by = ob ? ob[1] : 0, bz = ob ? ob[2] : 0;
  let lo = Infinity, hi = -Infinity;
  for (let q = 0; q < 3; q++) {
    const h = (M.pos[b * 9 + q * 3] + bx - ax) * nx + (M.pos[b * 9 + q * 3 + 1] + by - ay) * ny + (M.pos[b * 9 + q * 3 + 2] + bz - az) * nz;
    if (h < lo) lo = h; if (h > hi) hi = h;
  }
  const reach = SEP.T + 0.02;
  return !(lo > reach || hi < -reach);
}

/**
 * The contact of triangles a and b (pieces at offsets oa, ob): null, or {area, gmin, gmax, gmid} — the gap of b's plane
 * in front of a's (along a's normal) at the corners of their overlap (projected on a's plane) and at its centroid.
 */
export function contact(M, a, b, oa, ob, T = SEP.T) {
  const na = [M.nrm[a * 3], M.nrm[a * 3 + 1], M.nrm[a * 3 + 2]], nb = [M.nrm[b * 3], M.nrm[b * 3 + 1], M.nrm[b * 3 + 2]];
  const dot = na[0] * nb[0] + na[1] * nb[1] + na[2] * nb[2];
  if (dot < SEP.cos) return null;
  const A = [0, 1, 2].map((q) => [0, 1, 2].map((s) => M.pos[a * 9 + q * 3 + s] + (oa ? oa[s] : 0)));
  const B = [0, 1, 2].map((q) => [0, 1, 2].map((s) => M.pos[b * 9 + q * 3 + s] + (ob ? ob[s] : 0)));
  const hOf = (p) => (p[0] - A[0][0]) * na[0] + (p[1] - A[0][1]) * na[1] + (p[2] - A[0][2]) * na[2];
  const hb = B.map(hOf);
  const reach = T + 0.02;   // (a quick reject: b nowhere near a's plane)
  if (Math.min(...hb) > reach || Math.max(...hb) < -reach) return null;
  // 2D frame on a's plane
  let ux = A[1][0] - A[0][0], uy = A[1][1] - A[0][1], uz = A[1][2] - A[0][2];
  const ul = Math.hypot(ux, uy, uz); if (!(ul > 1e-9)) return null;
  ux /= ul; uy /= ul; uz /= ul;
  const vx = na[1] * uz - na[2] * uy, vy = na[2] * ux - na[0] * uz, vz = na[0] * uy - na[1] * ux;
  const to2 = (p) => { const dx = p[0] - A[0][0], dy = p[1] - A[0][1], dz = p[2] - A[0][2]; return [dx * ux + dy * uy + dz * uz, dx * vx + dy * vy + dz * vz]; };
  const a2 = A.map(to2);
  let poly = B.map(to2);
  const ccw = (a2[1][0] - a2[0][0]) * (a2[2][1] - a2[0][1]) - (a2[1][1] - a2[0][1]) * (a2[2][0] - a2[0][0]) > 0 ? 1 : -1;
  for (let i = 0; i < 3 && poly.length >= 3; i++) {
    const p = a2[i], q = a2[(i + 1) % 3], ex = q[0] - p[0], ey = q[1] - p[1];
    const side = (r) => ccw * (ex * (r[1] - p[1]) - ey * (r[0] - p[0]));
    const out = [];
    for (let k = 0; k < poly.length; k++) {
      const r = poly[k], s = poly[(k + 1) % poly.length], sr = side(r), ss = side(s);
      if (sr >= 0) out.push(r);
      if ((sr >= 0) !== (ss >= 0)) { const w = sr / (sr - ss); out.push([r[0] + (s[0] - r[0]) * w, r[1] + (s[1] - r[1]) * w]); }
    }
    poly = out;
  }
  if (poly.length < 3) return null;
  let ar = 0, cx = 0, cy = 0;
  for (let k = 0; k < poly.length; k++) { const p = poly[k], q = poly[(k + 1) % poly.length], c = p[0] * q[1] - q[0] * p[1]; ar += c; cx += (p[0] + q[0]) * c; cy += (p[1] + q[1]) * c; }
  if (Math.abs(ar) / 2 < SEP.minArea) return null;
  cx /= 3 * ar; cy /= 3 * ar;
  // b's plane over a's plane: gap(x, y) along na
  const db = B[0][0] * nb[0] + B[0][1] * nb[1] + B[0][2] * nb[2];
  const gap = (x, y) => {
    const p = [A[0][0] + x * ux + y * vx, A[0][1] + x * uy + y * vy, A[0][2] + x * uz + y * vz];
    return (db - (p[0] * nb[0] + p[1] * nb[1] + p[2] * nb[2])) / dot;
  };
  let gmin = Infinity, gmax = -Infinity;
  for (const p of poly) { const g = gap(p[0], p[1]); if (g < gmin) gmin = g; if (g > gmax) gmax = g; }
  if (gmin > T || gmax < -T) return null;
  return { area: Math.abs(ar) / 2, gmin, gmax, gmid: gap(cx, cy) };
}

/** Every contact between triangles of two different pieces at the offsets `off` (piece → [x, y, z]). */
export function scanContacts(M, off = []) {
  const G = grid(M, off, SEP.T, SEP.cell), out = [];
  for (let a = 0; a < M.n; a++) {
    if (!(M.area[a] > 1e-9)) continue;
    const oa = off[M.piece[a]];
    G.near(a, (b) => {
      if (b <= a) return;
      const ob = off[M.piece[b]];
      if (!maybe(M, a, b, oa, ob)) return;
      const c = contact(M, a, b, oa, ob);
      if (c) out.push({ a, b, ...c });
    });
  }
  return out;
}

/** Contacts of one piece (its triangles at offset `o`) with every other piece at `off`. */
function pieceContacts(M, G, off, p, o) {
  const out = [];
  for (const a of M.pieces[p].tris) {
    G.near(a, (b) => {
      const ob = off[M.piece[b]];
      if (M.piece[b] === p || !maybe(M, a, b, o, ob)) return;
      const c = contact(M, a, b, o, ob);
      if (c) out.push({ a, b, ...c });
    });
  }
  return out;
}

/**
 * Separate the model's contacts (see module doc). Returns {off: piece → [x, y, z] (root frame, metres), stats,
 * left: contacts not resolved}.
 */
export function separatePieces(M, o = {}) {
  const { S, CAP, T } = SEP;
  const off = [];
  const stats = { rounds: 0, contacts0: 0, moved: 0, left: 0, added: 0 };
  let initial = [];
  const len = (v) => Math.hypot(v[0], v[1], v[2]);
  for (let round = 0; round < (o.rounds ?? 6); round++) {
    const cs = scanContacts(M, off);
    if (round === 0) { stats.contacts0 = cs.length; initial = cs; }
    if (!cs.length) break;
    stats.rounds = round + 1;
    // per piece pair and facing: the contact's extent and which side master shows
    const byPair = new Map();
    for (const c of cs) {
      const pa = M.piece[c.a], pb = M.piece[c.b];
      const k = `${pa}|${pb}|${Math.round(M.nrm[c.a * 3] * 20)},${Math.round(M.nrm[c.a * 3 + 1] * 20)},${Math.round(M.nrm[c.a * 3 + 2] * 20)}`;
      let r = byPair.get(k);
      if (!r) byPair.set(k, r = { pa, pb, n: [M.nrm[c.a * 3], M.nrm[c.a * 3 + 1], M.nrm[c.a * 3 + 2]], area: 0, gmin: Infinity, gmax: -Infinity, gsum: 0 });
      r.area += c.area; r.gmin = Math.min(r.gmin, c.gmin); r.gmax = Math.max(r.gmax, c.gmax); r.gsum += c.gmid * c.area;
    }
    const G = grid(M, off, SEP.T + CAP, SEP.cell);
    let movedThisRound = 0;
    const pairs = [...byPair.values()].sort((p, q) => q.area - p.area);
    for (const r of pairs) {
      const add = (v, n, s) => [(v ? v[0] : 0) + n[0] * s, (v ? v[1] : 0) + n[1] * s, (v ? v[2] : 0) + n[2] * s];
      // still a contact at the current offsets? (an earlier move this round may have parted it)
      const still = [];
      for (const a of M.pieces[r.pa].tris) {
        if (M.nrm[a * 3] * r.n[0] + M.nrm[a * 3 + 1] * r.n[1] + M.nrm[a * 3 + 2] * r.n[2] < 0.99) continue;   // (this facing only)
        G.near(a, (b) => { if (M.piece[b] === r.pb && maybe(M, a, b, off[r.pa], off[r.pb])) { const c = contact(M, a, b, off[r.pa], off[r.pb]); if (c) still.push(c); } });
      }
      if (!still.length) continue;
      let gmin = Infinity, gmax = -Infinity, gs = 0, ga = 0;
      for (const c of still) { gmin = Math.min(gmin, c.gmin); gmax = Math.max(gmax, c.gmax); gs += c.gmid * c.area; ga += c.area; }
      const gmean = gs / ga;   // b in front of a (along a's normal) on average
      // master's side: the one in front on average; a true tie: the smaller piece in front
      const smaller = M.pieces[r.pa].area <= M.pieces[r.pb].area ? r.pa : r.pb;
      const bFront = gmean > 0.0003 ? true : gmean < -0.0003 ? false : smaller === r.pb;
      // candidate moves (piece, signed distance along n), the smaller piece first; then a bigger step
      const cand = [];
      for (const extra of [0, S, 3 * S]) {
        for (const p of smaller === r.pa ? [r.pa, r.pb] : [r.pb, r.pa]) {
          // gap g (b over a) must end >= S (b in front) or <= -S (a in front); moving b by d adds d, moving a subtracts
          let d;
          if (bFront) d = p === r.pb ? (S + extra) - gmin : -((S + extra) - gmin);
          else d = p === r.pb ? -((S + extra) + gmax) : (S + extra) + gmax;
          cand.push([p, d]);
        }
      }
      let done = false;
      // a contact's identity: the other piece and the facing (a move along this contact's normal slides the piece in
      // the planes of its other contacts: those stay as they were, for their own moves)
      const fk = (c, p) => { const q = M.piece[c.a] === p ? M.piece[c.b] : M.piece[c.a]; return `${q}|${Math.round(M.nrm[c.a * 3] * 20)},${Math.round(M.nrm[c.a * 3 + 1] * 20)},${Math.round(M.nrm[c.a * 3 + 2] * 20)}`; };
      for (const [p, d] of cand) {
        const t = add(off[p], r.n, d);
        if (len(t) > CAP) continue;
        // at its new offset the piece must have parted this contact and met nothing it did not touch before
        const other = p === r.pa ? r.pb : r.pa;
        const before = new Set(pieceContacts(M, G, off, p, off[p]).map((c) => fk(c, p)));
        const after = pieceContacts(M, G, off, p, t);
        const bad = after.filter((c) => { const q = M.piece[c.a] === p ? M.piece[c.b] : M.piece[c.a]; const nd = Math.abs(M.nrm[c.a * 3] * r.n[0] + M.nrm[c.a * 3 + 1] * r.n[1] + M.nrm[c.a * 3 + 2] * r.n[2]); return (q === other && nd > 0.99) || !before.has(fk(c, p)); });
        if (o.debug && o.debug(r)) console.log('  cand', p, (d * 1000).toFixed(2), 'mm: bad', bad.length, bad.slice(0, 3).map((c) => `${M.piece[c.a]}|${M.piece[c.b]} g ${(c.gmin * 1000).toFixed(2)}..${(c.gmax * 1000).toFixed(2)} n ${[...M.nrm.slice(c.a * 3, c.a * 3 + 3)].map((x) => x.toFixed(2))}`).join('; '));
        if (bad.length) continue;
        off[p] = t; done = true; movedThisRound++;
        break;
      }
      if (!done) stats.left++;
    }
    if (!movedThisRound) break;
  }
  const left = scanContacts(M, off);
  stats.left = left.length;
  stats.moved = off.filter(Boolean).length;
  // contacts the moves made (a triangle pair that did not touch before): must be none
  // (by piece pair and facing: a box sliding in the plane of a contact it keeps meets that same face with other triangles)
  const ck = (c) => { const pa = M.piece[c.a], pb = M.piece[c.b], f = (t) => `${Math.round(M.nrm[t * 3] * 20)},${Math.round(M.nrm[t * 3 + 1] * 20)},${Math.round(M.nrm[t * 3 + 2] * 20)}`; return pa < pb ? `${pa}|${pb}|${f(c.a)}` : `${pb}|${pa}|${f(c.a)}`; };
  const had = new Set(initial.map(ck));
  const added = left.filter((c) => !had.has(ck(c)));
  stats.added = added.length;
  return { off, stats, left, added };
}
