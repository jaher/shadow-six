/**
 * LIGHTS OUT mission 8 "Lights Out": the bluff's ground as a lived-in place (verify round 1, finding 12 — "a uniform lawn,
 * lanes of one width, every edge ruled"): the bluff's sod as a finely cut polygon with vertex colours (broad patches of
 * drier and damper grass, a worn halo along every way and desire line, a dark damp foot along the walls), the gravel
 * ways as ribbons that wander in width with ragged verges, the lorry ways' two worn ruts and their crown, and the
 * desire lines the school's men have trodden across the grass between its doors (bare earth down the middle, thinned
 * grass either side). Visual only: the sim reads none of it.
 *
 * Every surface keeps the heights the round before gave it (the sod 1.5 cm over the bluff; each way at its own height
 * a centimetre or more over the sod and over each other; a desire line 9 mm over the sod): no two of them share a
 * plane. A way is one ribbon (its bends mitred), not overlapping segments.
 * @module art/e08-ground
 */
import * as THREE from 'three';

/** Deterministic value noise in [0, 1] (smooth, tileless) and its 3-octave sum. */
const h2 = (i, j, s) => { const v = Math.sin(i * 127.1 + j * 311.7 + s * 74.7) * 43758.5453; return v - Math.floor(v); };
export function vnoise(x, z, s = 0) {
  const i = Math.floor(x), j = Math.floor(z), fx = x - i, fz = z - j, ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = h2(i, j, s), b = h2(i + 1, j, s), c = h2(i, j + 1, s), d = h2(i + 1, j + 1, s);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}
export const fbm = (x, z, s = 0) => (vnoise(x, z, s) * 0.55 + vnoise(x * 2.03, z * 2.03, s + 7) * 0.3 + vnoise(x * 4.1, z * 4.1, s + 13) * 0.15);
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Distance from (x, z) to a polyline [[x, z], …]. */
export function distToLine(x, z, pts) {
  let best = Infinity;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)), px = ax + dx * t - x, pz = az + dz * t - z;
    best = Math.min(best, Math.hypot(px, pz));
  }
  return best;
}

/**
 * A flat polygon ([x, z] points) at height y cut into triangles no longer than `maxLen(x, z)` m on a side (longest-edge
 * bisection: the outline exact), UVs in world metres / tile, a vertex colour from `color(x, z)` (a THREE.Color, the
 * texture's multiplier).
 */
export function groundPoly(points, y, mat, { tile = 4.5, maxLen = () => 2, color = null } = {}) {
  const shape = new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, -z)));
  const base = new THREE.ShapeGeometry(shape).toNonIndexed();
  const P = base.attributes.position, tris = [];
  for (let i = 0; i < P.count; i += 3) tris.push([[P.getX(i), -P.getY(i)], [P.getX(i + 1), -P.getY(i + 1)], [P.getX(i + 2), -P.getY(i + 2)]]);
  const out = [];
  // (bisect the longest edge while it is over the limit at its midpoint; a stack, not recursion: thousands of splits)
  while (tris.length) {
    const t = tris.pop();
    let k = 0, L = -1;
    for (let e = 0; e < 3; e++) { const a = t[e], b = t[(e + 1) % 3], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l > L) { L = l; k = e; } }
    const a = t[k], b = t[(k + 1) % 3], c = t[(k + 2) % 3], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if (L <= maxLen(m[0], m[1])) { out.push(t); continue; }
    tris.push([a, m, c], [m, b, c]);
  }
  const pos = new Float32Array(out.length * 9), uv = new Float32Array(out.length * 6), col = color ? new Float32Array(out.length * 9) : null;
  const cache = new Map(), colorAt = (x, z) => { const key = `${x.toFixed(3)},${z.toFixed(3)}`; let c = cache.get(key); if (!c) cache.set(key, c = color(x, z)); return c; };
  let p = 0, q = 0;
  for (const t of out) {
    // (ShapeGeometry winds its triangles to face +z in shape space; mapped (x, y) → (x, -y) they face up, as flatPoly's)
    for (const v of t) {
      pos[p] = v[0]; pos[p + 1] = y; pos[p + 2] = v[1];
      if (col) { const c = colorAt(v[0], v[1]); col[p] = c.r; col[p + 1] = c.g; col[p + 2] = c.b; }
      uv[q] = v[0] / tile; uv[q + 1] = v[1] / tile;
      p += 3; q += 2;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (col) geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const nrm = new Float32Array(pos.length); for (let i = 1; i < nrm.length; i += 3) nrm[i] = 1;
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true; mesh.castShadow = false;
  return mesh;
}

/**
 * A worn ribbon along `pts` ([[x, z], …]) at height y: `width` m on average, wandering ±`wander` of it along the way, its
 * two edges ragged (`rag` m), stations every `step` m, its bends mitred; vertex colours across it from `profile(v, s)` (v
 * −1..1 across — beyond ±1 the verge —, s the distance along), times a mottle. UVs in world metres / tile.
 */
export function wornRibbon(pts, y, width, mat, { seed = 1, wander = 0.12, rag = 0.3, step = 1.2, tile = 2.5, across = [-1.22, -1, -0.55, -0.25, 0, 0.25, 0.55, 1, 1.22], profile = () => 1, tint = new THREE.Color(1, 1, 1) } = {}) {
  // stations: resampled every `step` m along the polyline, each with its point, its mitred normal and its distance
  const S = [];
  let run = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L / step));
    for (let k = i === 0 ? 0 : 1; k <= n; k++) S.push({ x: ax + ((bx - ax) * k) / n, z: az + ((bz - az) * k) / n, s: run + (L * k) / n, i, k, n });
    run += L;
  }
  const dir = (i) => { const [ax, az] = pts[i], [bx, bz] = pts[i + 1], L = Math.hypot(bx - ax, bz - az) || 1; return [(bx - ax) / L, (bz - az) / L]; };
  for (const st of S) {
    let [dx, dz] = dir(Math.min(st.i, pts.length - 2)), scale = 1;
    if (st.k === st.n && st.i + 1 < pts.length - 1) { // a bend: the mitre of the two segments' directions
      const [ex, ez] = dir(st.i + 1), mx = dx + ex, mz = dz + ez, ml = Math.hypot(mx, mz) || 1;
      scale = Math.min(2.2, 2 / ml); dx = mx / ml; dz = mz / ml;
    }
    st.nx = -dz * scale; st.nz = dx * scale;
  }
  const ncols = across.length, pos = [], uv = [], col = [], idx = [];
  for (const [r, st] of S.entries()) {
    const hw = (width / 2) * (1 + wander * (fbm(st.s / 9, 0.37, seed) * 2 - 1));
    for (const [c, v] of across.entries()) {
      // (the outer columns ragged: a verge that comes and goes)
      const edge = Math.abs(v) >= 1 ? (fbm(st.s / 2.2, v * 3.1, seed + 3) * 2 - 1) * rag + (Math.abs(v) > 1 ? 0.15 : 0) : 0;
      const off = v * hw + Math.sign(v) * edge, x = st.x + st.nx * off, z = st.z + st.nz * off;
      pos.push(x, y, z); uv.push(x / tile, z / tile);
      const m = profile(v, st.s) * (0.9 + 0.18 * vnoise(x * 0.9, z * 0.9, seed + 11));
      col.push(m * tint.r, m * tint.g, m * tint.b);
      if (r > 0 && c > 0) { const a = (r - 1) * ncols + (c - 1), b = a + 1, d = r * ncols + (c - 1), e = d + 1; idx.push(a, d, b, b, d, e); }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  // (wound to face up whichever way the line runs)
  const n = new THREE.Vector3(), P = geo.attributes.position;
  if (idx.length) {
    const A = new THREE.Vector3().fromBufferAttribute(P, idx[0]), B = new THREE.Vector3().fromBufferAttribute(P, idx[1]), C = new THREE.Vector3().fromBufferAttribute(P, idx[2]);
    n.crossVectors(B.sub(A), C.sub(A));
    if (n.y < 0) for (let k = 0; k < idx.length; k += 3) [idx[k + 1], idx[k + 2]] = [idx[k + 2], idx[k + 1]];
    geo.setIndex(idx);
  }
  const nrm = new Float32Array(P.count * 3); for (let i = 1; i < nrm.length; i += 3) nrm[i] = 1;
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true; mesh.castShadow = false;
  return mesh;
}

/** A vertex-coloured clone of a ground material (its textures shared). */
const VC = new Map();
export function vcMat(base) {
  let m = VC.get(base);
  if (!m) { m = base.clone(); m.vertexColors = true; m.name = `${base.name || 'ground'}:vc`; VC.set(base, m); }
  return m;
}

/** A way's cross profile: the verge darker and greener, the shoulders, two worn ruts (`ruts`), a paler crown. */
export const wayProfile = (ruts) => (v) => {
  const a = Math.abs(v);
  if (a > 1.01) return 0.62;
  if (a > 0.9) return 0.8;
  if (ruts && a > 0.42 && a < 0.68) return 0.74;
  return a < 0.3 ? 1.06 : 0.96;
};

/**
 * The bluff's sod colour at (x, z) (a multiplier on the sod texture): broad patches of drier, yellower grass and damper,
 * darker grass; worn and browned within `halo` m of the ways and desire lines (`lines`: [{pts, w, halo, k}]); damp and
 * dark along the walls (`walls`: boxes [[x0, z0], …, [x1, z1]] as the layout's).
 */
export function sodColor(lines, walls) {
  const DRY = new THREE.Color(1.1, 1.0, 0.72), DAMP = new THREE.Color(0.74, 0.82, 0.74), WORN = new THREE.Color(1.02, 0.86, 0.62);
  return (x, z) => {
    const n1 = fbm(x / 22, z / 22, 3), n2 = vnoise(x / 4.5, z / 4.5, 5), c = new THREE.Color(1, 1, 1).multiplyScalar(0.8 + 0.3 * n1 + 0.1 * n2);
    c.lerp(DRY, 0.7 * sm(0.5, 0.76, fbm(x / 15 + 9, z / 15 - 4, 8)));
    c.lerp(DAMP, 0.6 * sm(0.58, 0.82, fbm(x / 12 - 6, z / 12 + 2, 9)));
    let wear = 0;
    for (const L of lines) {
      const d = distToLine(x, z, L.pts) - L.w / 2 + (n2 - 0.5) * 0.6;
      if (d < L.halo) wear = Math.max(wear, (L.k ?? 1) * (1 - sm(0, L.halo, d)));
    }
    c.lerp(WORN, 0.75 * wear);
    for (const W of walls) {
      const [[x0, z0], , [x1, z1]] = W, dx = Math.max(x0 - x, 0, x - x1), dz = Math.max(z0 - z, 0, z - z1), d = Math.hypot(dx, dz);
      if (d < 1.6) c.multiplyScalar(0.8 + 0.2 * sm(0.15, 1.6, d));
    }
    return c;
  };
}
