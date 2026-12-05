/**
 * A rock top as one heightfield sheet over its rim (cliffs lane r2). The rim ring (xz + y, in order) is triangulated
 * (earcut), interior points are added one at a time and every edge is flipped to the constrained Delaunay triangulation
 * of the lot: no sliver triangles. (r1 handed the interior points to earcut as single-point holes: it joined far rim
 * points in long thin fans, and the rolling height on them drew ruled grooves, barcode streaks and terraces across the
 * tops — the verify of art/cliffs-r1.) The points are a jittered grid, fine within a few metres of the rim (where the
 * top falls away into the face) and coarse inside and past the map edge.
 *
 * Steep triangles (a top's fall into a notch) take their texture from the side (the axis their normal faces most) in
 * place of the top's plan projection, which smeared down them: steepUV.
 * @module art/rock-cap
 */
import * as THREE from 'three';
import { rng } from './dressing.js';
import { due } from '../engine/slice.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/**
 * Distance from a point to a closed ring of [x, z] (its segments bucketed on a grid), capped at `cap` m.
 * @param {number[][]} ring @param {number} [cap] @returns {(x: number, z: number) => number}
 */
export function rimDistance(ring, cap = 6, ys = null) {
  const n = ring.length, cs = Math.max(1, cap / 2);
  let x0 = Infinity, z0 = Infinity;
  for (const [x, z] of ring) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); }
  x0 -= cap + cs; z0 -= cap + cs;
  const cells = new Map();
  const key = (i, j) => i * 65536 + j;
  for (let k = 0; k < n; k++) {
    const [ax, az] = ring[k], [bx, bz] = ring[(k + 1) % n];
    const i0 = Math.floor((Math.min(ax, bx) - x0) / cs), i1 = Math.floor((Math.max(ax, bx) - x0) / cs);
    const j0 = Math.floor((Math.min(az, bz) - z0) / cs), j1 = Math.floor((Math.max(az, bz) - z0) / cs);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const q = key(i, j); let l = cells.get(q); if (!l) cells.set(q, l = []); l.push(k); }
  }
  const R = Math.ceil(cap / cs), seen = new Int32Array(n).fill(-1);
  let stamp = 0;
  const at = (x, z) => {
    const ci = Math.floor((x - x0) / cs), cj = Math.floor((z - z0) / cs);
    let d2 = cap * cap;
    at.y = NaN;
    stamp++;
    for (let i = ci - R; i <= ci + R; i++) for (let j = cj - R; j <= cj + R; j++) {
      const l = cells.get(key(i, j));
      if (!l) continue;
      for (const k of l) {
        if (seen[k] === stamp) continue;
        seen[k] = stamp;
        const [ax, az] = ring[k], [bx, bz] = ring[(k + 1) % n], dx = bx - ax, dz = bz - az;
        const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
        const ex = ax + dx * t - x, ez = az + dz * t - z, e2 = ex * ex + ez * ez;
        if (e2 < d2) { d2 = e2; if (ys) at.y = ys[k] + (ys[(k + 1) % n] - ys[k]) * t; }
      }
    }
    return Math.sqrt(d2);
  };
  at.near = (x, z) => cells.has(key(Math.floor((x - x0) / cs), Math.floor((z - z0) / cs)));
  at.cell = cs;
  return at;
}

/**
 * The cap sheet, as a sliced job (engine/slice.js: `yield` where its time is up). See the module's note.
 * @param {number[][]} rim0 the rim, [x, y, z] in ring order
 * @param {(x: number, z: number, dRim: number) => number} heightAt an interior point's height (dRim: its distance to the
 *   rim, capped at 6 m)
 * @param {{seed?: number, near?: number, far?: number, off?: number, band?: number, coarse?: (x: number, z: number) => boolean,
 *   keep?: (x: number, z: number) => boolean}} [o] grid steps: `near` within `band` m of the rim, `far` beyond, `off`
 *   where `coarse(x, z)` (past the map edge)
 * @returns {Generator<undefined, {pos: number[], idx: number[]}>} rim vertices first, in ring order; every triangle up
 */
export function* capSheetG(rim0, heightAt, o = {}) {
  // (rim points closer than 3 cm in plan to the last one kept are dropped: stacked crests drew vertical slivers; and
  // points on the straight line between their neighbours: earcut stood slivers on them — doubled faces, r1)
  let rim = [];
  for (const q of rim0) { const l = rim[rim.length - 1]; if (!l || Math.hypot(q[0] - l[0], q[2] - l[2]) > 0.03) rim.push(q); }
  while (rim.length > 3 && Math.hypot(rim[0][0] - rim[rim.length - 1][0], rim[0][2] - rim[rim.length - 1][2]) <= 0.03) rim.pop();
  for (let pass = 0; pass < 2 && rim.length > 8; pass++) {
    const keep = [];
    for (let i = 0; i < rim.length; i++) {
      const a = keep.length ? keep[keep.length - 1] : rim[rim.length - 1], b = rim[i], c = rim[(i + 1) % rim.length];
      const dx = c[0] - a[0], dz = c[2] - a[2], L = Math.hypot(dx, dz) || 1;
      const off = Math.abs((b[0] - a[0]) * dz - (b[2] - a[2]) * dx) / L, t = ((b[0] - a[0]) * dx + (b[2] - a[2]) * dz) / (L * L);
      if (off < 0.012 && t > 0 && t < 1) continue;
      keep.push(b);
    }
    if (keep.length >= 3) rim = keep;
  }
  const n = rim.length;
  const X = [], Z = [];
  for (const [x, , z] of rim) { X.push(x); Z.push(z); }
  const ring2 = rim.map(([x, , z]) => [x, z]);
  // 1. the rim alone (earcut), every triangle counter-clockwise in (x, z)
  const orient = (a, b, c) => (X[b] - X[a]) * (Z[c] - Z[a]) - (Z[b] - Z[a]) * (X[c] - X[a]);
  const tv = [], tn = [];
  const tris0 = THREE.ShapeUtils.triangulateShape(ring2.map(([x, z]) => new THREE.Vector2(x, z)), []);
  const dir = new Map();
  for (const [a, b, c] of tris0) {
    const t = tv.length / 3;
    if (orient(a, b, c) >= 0) tv.push(a, b, c); else tv.push(a, c, b);
    tn.push(-1, -1, -1);
    for (let e = 0; e < 3; e++) dir.set(tv[t * 3 + e] * 1048576 + tv[t * 3 + (e + 1) % 3], t * 3 + e);
  }
  for (let t = 0; t < tv.length / 3; t++) for (let e = 0; e < 3; e++) {
    const q = dir.get(tv[t * 3 + (e + 1) % 3] * 1048576 + tv[t * 3 + e]);
    if (q !== undefined) tn[t * 3 + e] = Math.floor(q / 3);
  }
  if (due()) yield;
  const inCircle = (a, b, c, d) => {
    const adx = X[a] - X[d], ady = Z[a] - Z[d], bdx = X[b] - X[d], bdy = Z[b] - Z[d], cdx = X[c] - X[d], cdy = Z[c] - Z[d];
    return (adx * adx + ady * ady) * (bdx * cdy - cdx * bdy) + (bdx * bdx + bdy * bdy) * (cdx * ady - adx * cdy) + (cdx * cdx + cdy * cdy) * (adx * bdy - bdx * ady);
  };
  // the neighbour `u` of triangle `t`: its edge running from `p` to `q` now points to `w`
  const repoint = (u, p, q, w) => { if (u < 0) return; for (let k = 0; k < 3; k++) if (tv[u * 3 + k] === p && tv[u * 3 + (k + 1) % 3] === q) { tn[u * 3 + k] = w; return; } };
  const stack = [];
  let flips = 0;
  const legalize = () => {
    while (stack.length) {
      const i = stack.pop(), t = stack.pop(), u = tn[t * 3 + i];
      if (u < 0) continue;
      const a = tv[t * 3 + i], b = tv[t * 3 + (i + 1) % 3], c = tv[t * 3 + (i + 2) % 3];
      let j = -1;
      for (let k = 0; k < 3; k++) if (tv[u * 3 + k] === b && tv[u * 3 + (k + 1) % 3] === a) j = k;
      if (j < 0) continue;
      const d = tv[u * 3 + (j + 2) % 3];
      if (!(inCircle(a, b, c, d) > 1e-10) || orient(c, a, d) <= 1e-9 || orient(d, b, c) <= 1e-9) continue;
      if (++flips > 200000) { stack.length = 0; return; }   // (never: a guard against a cycle on cocircular points)
      const nCA = tn[t * 3 + (i + 2) % 3], nBC = tn[t * 3 + (i + 1) % 3], nAD = tn[u * 3 + (j + 1) % 3], nDB = tn[u * 3 + (j + 2) % 3];
      tv[t * 3] = c; tv[t * 3 + 1] = a; tv[t * 3 + 2] = d; tn[t * 3] = nCA; tn[t * 3 + 1] = nAD; tn[t * 3 + 2] = u;
      tv[u * 3] = d; tv[u * 3 + 1] = b; tv[u * 3 + 2] = c; tn[u * 3] = nDB; tn[u * 3 + 1] = nBC; tn[u * 3 + 2] = t;
      repoint(nAD, d, a, t); repoint(nBC, c, b, u);
      stack.push(t, 0, t, 1, u, 0, u, 1);
    }
  };
  // (the rim's own triangulation made Delaunay first: walks through it stay short)
  for (let t = 0; t < tv.length / 3; t++) for (let e = 0; e < 3; e++) if (tn[t * 3 + e] > t) stack.push(t, e);
  legalize();
  if (due()) yield;
  // 2. the interior points: a jittered grid (no pattern in the facets) — fine near the rim, coarse inside / off the map
  const near = o.near ?? 0.9, far = Math.max(near, o.far ?? 2.0), offS = Math.max(far, o.off ?? 5), band = o.band ?? 3;
  const coarse = o.coarse || null, keepPt = o.keep || (() => true);
  const dist = rimDistance(ring2, 6, rim.map((q) => q[1]));
  const R = rng(((o.seed ?? 1) >>> 0) || 1);
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < n; i++) { x0 = Math.min(x0, X[i]); x1 = Math.max(x1, X[i]); z0 = Math.min(z0, Z[i]); z1 = Math.max(z1, Z[i]); }
  const pts = [];
  const spans = (z) => {   // the rim's crossings of the line at z, in pairs (inside between each pair)
    const xs = [];
    for (let k = 0; k < n; k++) {
      const ax = X[k], az = Z[k], bx = X[(k + 1) % n], bz = Z[(k + 1) % n];
      if ((az > z) !== (bz > z)) xs.push(ax + ((z - az) * (bx - ax)) / (bz - az));
    }
    return xs.sort((p, q) => p - q);
  };
  for (const [step, kind] of [[near, 0], [far, 1], [offS, 2]]) {
    if (kind === 2 && !coarse) continue;
    for (let z = z0 + step * 0.5; z < z1; z += step) {
      const xs = spans(z);
      for (let s = 0; s + 1 < xs.length; s += 2) {
        for (let x = x0 + step * (Math.ceil((xs[s] - x0) / step - 0.5) + 0.5); x < xs[s + 1]; x += step) {
          const jx = x + (R() - 0.5) * step * 0.6, jz = z + (R() - 0.5) * step * 0.6;
          const off = !!coarse && coarse(jx, jz);
          if ((kind === 2) !== off) continue;
          if (kind === 0 && !dist.near(jx, jz) && !nearCell(dist, jx, jz)) continue;   // (far from the rim: the coarse grid)
          const d = dist(jx, jz);
          if (d < step * 0.5 || (kind === 0 && d >= band) || (kind === 1 && d < band)) continue;
          if (!keepPt(jx, jz)) continue;
          pts.push(jx, jz, d, dist.y);
        }
      }
      if (due()) yield;
    }
  }
  // 3. each point into the triangle it falls in (a walk from the last one; a scan when a concave rim blocks the walk),
  // then the edges around it flipped until Delaunay
  const inside = (t, p) => orient(tv[t * 3], tv[t * 3 + 1], p) > 1e-9 && orient(tv[t * 3 + 1], tv[t * 3 + 2], p) > 1e-9 && orient(tv[t * 3 + 2], tv[t * 3], p) > 1e-9;
  const locate = (p, start) => {
    let t = start;
    for (let step = 0, lim = 64 + 4 * Math.sqrt(tv.length / 3); step < lim && t >= 0; step++) {
      let next = -2;
      for (let k0 = 0; k0 < 3; k0++) {
        const e = (k0 + step) % 3;
        if (orient(tv[t * 3 + e], tv[t * 3 + (e + 1) % 3], p) < 0) { next = tn[t * 3 + e]; break; }
      }
      if (next === -2) return inside(t, p) ? t : -1;
      t = next;
    }
    for (let u = 0; u < tv.length / 3; u++) if (inside(u, p)) return u;
    return -1;
  };
  const kept = [];
  let last = 0;
  for (let q = 0; q < pts.length; q += 4) {
    const p = X.length;
    X.push(pts[q]); Z.push(pts[q + 1]);
    const t = locate(p, last);
    if (t < 0) { X.pop(); Z.pop(); continue; }
    const a = tv[t * 3], b = tv[t * 3 + 1], c = tv[t * 3 + 2], nAB = tn[t * 3], nBC = tn[t * 3 + 1], nCA = tn[t * 3 + 2];
    const t1 = tv.length / 3, t2 = t1 + 1;
    tv[t * 3] = a; tv[t * 3 + 1] = b; tv[t * 3 + 2] = p; tn[t * 3] = nAB; tn[t * 3 + 1] = t1; tn[t * 3 + 2] = t2;
    tv.push(b, c, p, c, a, p); tn.push(nBC, t2, t, nCA, t, t1);
    repoint(nBC, c, b, t1); repoint(nCA, a, c, t2);
    stack.push(t, 0, t1, 0, t2, 0);
    legalize();
    kept.push(q);
    last = t2;
    if (due()) yield;
  }
  const pos = [];
  for (const [x, y, z] of rim) pos.push(x, y, z);
  // (no steeper than `slope` from the rim beside it, whatever the height wants: a rim notched by a gully under a point
  // that kept the rolling top's height stood a triangle past 60°, whose far side the game camera at 40° saw past the
  // rim — M14's spit tip, faces audit r2; what steepness the rim's own notches leave is drawn from both sides:
  // art/rock-scarp.js capMaterial)
  const slope = o.slope ?? 0.85;
  for (const q of kept) {
    let y = heightAt(pts[q], pts[q + 1], pts[q + 2]);
    const ry = pts[q + 3];
    if (Number.isFinite(ry)) y = Math.max(ry - slope * pts[q + 2], Math.min(ry + slope * pts[q + 2], y));
    pos.push(pts[q], y, pts[q + 1]);
  }
  // every triangle up (counter-clockwise in x-z is down-facing in three's winding)
  const idx = [];
  for (let t = 0; t < tv.length / 3; t++) idx.push(tv[t * 3], tv[t * 3 + 2], tv[t * 3 + 1]);
  return { pos, idx };
}

/** Is a cell around (x, z) one with rim segments in it? (the fine grid's band: the 3 × 3 cells about the point) */
function nearCell(dist, x, z) {
  const c = dist.cell;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if ((i || j) && dist.near(x + i * c, z + j * c)) return true;
  return false;
}

/**
 * Steep triangles (normal's y under `minNy`) of an indexed geometry with plan uvs (x / tile, z / tile) take a side
 * projection instead — (z, y) or (x, y) by the horizontal axis their normal faces most — on vertices of their own
 * (normals kept). The plan projection smeared the texture down them (verify of art/cliffs-r1).
 * @param {THREE.BufferGeometry} g @param {number} tile metres a texture repeat @param {number} [minNy]
 * @param {number[]} [offset] the plan uvs' offset (u, v)
 * @returns {number} triangles re-projected
 */
export function steepUV(g, tile, minNy = 0.7, offset = [0, 0]) {
  const P = g.attributes.position, Nm = g.attributes.normal, UV = g.attributes.uv, I = g.index?.array;
  if (!P || !UV || !I) return 0;
  const steep = [];
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2];
    const ux = P.getX(b) - P.getX(a), uy = P.getY(b) - P.getY(a), uz = P.getZ(b) - P.getZ(a);
    const vx = P.getX(c) - P.getX(a), vy = P.getY(c) - P.getY(a), vz = P.getZ(c) - P.getZ(a);
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, L = Math.hypot(nx, ny, nz);
    if (L > 1e-12 && Math.abs(ny) / L < minNy) steep.push(t, Math.abs(nx) > Math.abs(nz) ? 1 : 0);
  }
  if (!steep.length) return 0;
  const n0 = P.count, nAdd = (steep.length / 2) * 3;
  const pos = new Float32Array((n0 + nAdd) * 3), nrm = new Float32Array((n0 + nAdd) * 3), uv = new Float32Array((n0 + nAdd) * 2);
  pos.set(P.array.subarray(0, n0 * 3)); uv.set(UV.array.subarray(0, n0 * 2));
  if (Nm) nrm.set(Nm.array.subarray(0, n0 * 3));
  const extra = {};
  for (const [k, A] of Object.entries(g.attributes)) {
    if (k === 'position' || k === 'normal' || k === 'uv') continue;
    const arr = new A.array.constructor((n0 + nAdd) * A.itemSize); arr.set(A.array.subarray(0, n0 * A.itemSize)); extra[k] = [arr, A.itemSize];
  }
  const idx = Array.from(I);
  let v = n0;
  for (let s = 0; s < steep.length; s += 2) {
    const t = steep[s], xAxis = steep[s + 1];
    for (let k = 0; k < 3; k++) {
      const src = I[t + k];
      pos[v * 3] = P.getX(src); pos[v * 3 + 1] = P.getY(src); pos[v * 3 + 2] = P.getZ(src);
      if (Nm) { nrm[v * 3] = Nm.getX(src); nrm[v * 3 + 1] = Nm.getY(src); nrm[v * 3 + 2] = Nm.getZ(src); }
      uv[v * 2] = (xAxis ? P.getZ(src) : P.getX(src)) / tile + offset[0];
      uv[v * 2 + 1] = P.getY(src) / tile + offset[1];
      for (const [arr, size] of Object.values(extra)) for (let c = 0; c < size; c++) arr[v * size + c] = arr[src * size + c];
      idx[t + k] = v++;
    }
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (Nm) g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  for (const [k, [arr, size]] of Object.entries(extra)) g.setAttribute(k, new THREE.BufferAttribute(arr, size));
  g.setIndex(idx);
  return steep.length / 2;
}
