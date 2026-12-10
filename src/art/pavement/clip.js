/**
 * Hard surfaces cut away under the surface laid over them (z-fighting; users: "Fix z fighting across all missions",
 * "No two coplanar surfaces with different texture"). The depth order (precedence.js) makes the upper surface win a
 * tie, but where the two lie within a step of each other — a junction over a hill, a gutter sinking under the setts
 * beside it, a shell crater's floor — a depth offset only moves the tie. So the surface that must not show is not
 * drawn there: every pavement vertex carries `aPvCut` and the pavement shader discards below 0 (pavement-glsl.js;
 * the geometry declares it, tools/art/zfight clips the same). For a surface S under a clipper O:
 *   cut = max(K (S − O − δ), m − sdO)     (K 100: a millimetre of height weighs as 10 cm of distance)
 * S − O: how far S lies above O there (heights over the pavement's lift, O as drawn: its gutter interpolated between
 * its lateral samples, its craters), sdO: how deep inside O's footprint. S is dropped where it is not at least δ above
 * O, m inside O's edge (S runs on m under O's edge, so the two always overlap a little: never a crack; that strip is the
 * depth order's). Two cases:
 *   - a tie (one height: a junction, two areas, a road through a square): the lower of the depth order under the upper,
 *     δ 5 mm (where the upper's gutter sinks well below, the lower still shows in it, as before);
 *   - a crossing (a shell crater sinking a road to the district setts under it: M15's quai rive gauche): inside the
 *     crater the road is dropped where it is not δ above the setts (δ: the depth order's push between them + 0.8 mm).
 * @module art/pavement/clip
 */
import { pointInPolygon, polygonEdgeDistance } from '../../world/roads.js';
import { craterDamage, endSlide, foldFree, LIFT } from './road-mesh.js';
import { UNIT_HEIGHT } from './precedence.js';

// (K: the cut is interpolated across each triangle — the height term scaled to the distance term's size, so where the
// distance decides (a tie's edge) the cut line lies on it, not drawn towards the inner vertex by a tiny height term)
const K = 100, DELTA_TIE = 0.005, DELTA_CROSS = 0.0008, M_HARD = 0.05, M_RAGGED = 0.45, CROSS_REACH = 0.006;
const crater = (cr, x, z) => (cr?.length ? Math.min(craterDamage(cr, x, z), 0.8) * 0.03 : 0);

/** The rendered gutter dip across a ribbon (ribbonGeometries' lateral samples, linear between them). */
function gutterAt(s) {
  if (!s.gutter) return () => 0;
  const ts = [], n = Math.max(1, Math.ceil((s.t1 - s.t0) / 0.5));
  for (let k = 0; k <= n; k++) ts.push(s.t0 + ((s.t1 - s.t0) * k) / n);
  for (const g of [-(s.hw - s.gutter), s.hw - s.gutter]) if (g > s.t0 && g < s.t1 && !ts.some((t) => Math.abs(t - g) < 0.05)) ts.push(g);
  ts.sort((a, b) => a - b);
  const dip = (t) => (Math.abs(t) > s.hw - s.gutter ? -0.03 * Math.min(1, (Math.abs(t) - (s.hw - s.gutter)) / s.gutter + 0.3) : 0);
  const v = ts.map(dip);
  return (t) => {
    if (t <= ts[0]) return v[0];
    for (let k = 1; k < ts.length; k++) if (t <= ts[k]) return v[k - 1] + ((v[k] - v[k - 1]) * (t - ts[k - 1])) / (ts[k] - ts[k - 1]);
    return v[v.length - 1];
  };
}

/**
 * A footprint exactly as drawn: `at(x, z)` → {sd: signed distance inside (> 0), rel: the top's height over the ground +
 * LIFT} or null well outside; `box` [x0, z0, x1, z1]. An area: its grid's own edge distance, interpolated across its
 * triangles as the shader's cut sees it (at a convex corner the drawn edge runs inside the polygon). A ribbon: the strip
 * its offset rows lay (foldFree, its joined ends), the lateral distance to its edges and the end rows' distance.
 */
export function footprintModel(s) {
  if (s.points) {
    const P = s.points, xs = P.map((p) => p[0]), zs = P.map((p) => p[1]), step = 0.5;
    const x0 = Math.floor((Math.min(...xs) - step) / step) * step, z0 = Math.floor((Math.min(...zs) - step) / step) * step;
    const nx = Math.ceil((Math.max(...xs) - x0) / step) + 2, nz = Math.ceil((Math.max(...zs) - z0) / step) + 2; // (areaGeometry's lattice)
    const sd = new Float32Array(nx * nz).fill(NaN);
    const at0 = (i, j) => {
      const k = j * nx + i;
      if (Number.isNaN(sd[k])) { const x = x0 + i * step, z = z0 + j * step, e = polygonEdgeDistance(x, z, P).d; sd[k] = pointInPolygon(x, z, P) ? e : -e; }
      return sd[k];
    };
    return {
      box: [x0, z0, x0 + (nx - 1) * step, z0 + (nz - 1) * step],
      at(x, z) {
        const fx = (x - x0) / step, fz = (z - z0) / step, i = Math.floor(fx), j = Math.floor(fz);
        if (i < 0 || j < 0 || i >= nx - 1 || j >= nz - 1) return null;
        const a = at0(i, j), b = at0(i + 1, j), c = at0(i, j + 1), d = at0(i + 1, j + 1), u = fx - i, v = fz - j;
        // (areaGeometry's two triangles a-c-b / b-c-d; a cell with every corner past -5 cm is not laid at all)
        const e = Math.max(a, b, c, d) < -0.05 ? Math.min(a, b, c, d) : u + v <= 1 ? a + u * (b - a) + v * (c - a) : d + (1 - u) * (c - d) + (1 - v) * (b - d);
        return { sd: e, rel: (s.raise ?? 0) - crater(s.craters, x, z) };
      },
    };
  }
  const L = s.line, n = L.length, E = s.ends, gut = gutterAt(s), C = 4, cells = new Map();
  const XZ = foldFree(L, [s.t0, s.t1], E && (E[0] || E[1]) ? (i, c) => endSlide(E, i, n, [s.t0, s.t1][c]) : null);
  const Lx = (i) => XZ[i * 4], Lz = (i) => XZ[i * 4 + 1], Rx = (i) => XZ[i * 4 + 2], Rz = (i) => XZ[i * 4 + 3];
  let bx0 = Infinity, bz0 = Infinity, bx1 = -Infinity, bz1 = -Infinity;
  for (let i = 0; i + 1 < n; i++) {
    const qx = [Lx(i), Lx(i + 1), Rx(i), Rx(i + 1)], qz = [Lz(i), Lz(i + 1), Rz(i), Rz(i + 1)];
    const a0 = Math.min(...qx) - 1, a1 = Math.max(...qx) + 1, c0 = Math.min(...qz) - 1, c1 = Math.max(...qz) + 1;
    bx0 = Math.min(bx0, a0); bz0 = Math.min(bz0, c0); bx1 = Math.max(bx1, a1); bz1 = Math.max(bz1, c1);
    for (let gx = Math.floor(a0 / C); gx <= Math.floor(a1 / C); gx++) for (let gz = Math.floor(c0 / C); gz <= Math.floor(c1 / C); gz++) {
      const k = gx * 65536 + gz; let l = cells.get(k); if (!l) cells.set(k, (l = [])); l.push(i);
    }
  }
  const segD = (x, z, ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1e-12))); return Math.hypot(x - ax - dx * t, z - az - dz * t); };
  // barycentric weights of (x, z) in a triangle, or null outside
  const bary = (x, z, ax, az, bx, bz, cx, cz) => {
    const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(d) < 1e-12) return null;
    const w0 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d, w1 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d, w2 = 1 - w0 - w1;
    return w0 >= -1e-9 && w1 >= -1e-9 && w2 >= -1e-9 ? [w0, w1, w2] : null;
  };
  return {
    box: [bx0, bz0, bx1, bz1],
    at(x, z) {
      const l = cells.get(Math.floor(x / C) * 65536 + Math.floor(z / C));
      if (!l) return null;
      let out = Infinity;
      for (const i of l) {
        // the strip's two triangles between rows i and i + 1 (ribbonGeometries: L_i R_i L_i+1 / R_i R_i+1 L_i+1)
        let t = null, w = bary(x, z, Lx(i), Lz(i), Rx(i), Rz(i), Lx(i + 1), Lz(i + 1));
        if (w) t = w[0] * s.t0 + w[1] * s.t1 + w[2] * s.t0;
        else if ((w = bary(x, z, Rx(i), Rz(i), Rx(i + 1), Rz(i + 1), Lx(i + 1), Lz(i + 1)))) t = w[0] * s.t1 + w[1] * s.t1 + w[2] * s.t0;
        if (t !== null) {
          let sd = Math.min(t - s.t0, s.t1 - t);
          if (i === 0) sd = Math.min(sd, segD(x, z, Lx(0), Lz(0), Rx(0), Rz(0)));
          if (i === n - 2) sd = Math.min(sd, segD(x, z, Lx(n - 1), Lz(n - 1), Rx(n - 1), Rz(n - 1)));
          return { sd, rel: (s.raise ?? 0) + gut(t) - crater(s.craters, x, z) };
        }
        out = Math.min(out, segD(x, z, Lx(i), Lz(i), Lx(i + 1), Lz(i + 1)), segD(x, z, Rx(i), Rz(i), Rx(i + 1), Rz(i + 1)),
          i === 0 ? segD(x, z, Lx(0), Lz(0), Rx(0), Rz(0)) : Infinity, i === n - 2 ? segD(x, z, Lx(n - 1), Lz(n - 1), Rx(n - 1), Rz(n - 1)) : Infinity);
      }
      return Number.isFinite(out) ? { sd: -out, rel: s.raise ?? 0 } : null;
    },
  };
}

/**
 * Who cuts whom. `plan`: layerPlan's {depth, step, pairs, cells}; shapes carry raise, dips, ragged.
 * @returns {Map<number, {model, delta:number, m:number, shared:Set<number>}[]>} clippers per shape index
 */
export function clipPlan(shapes, plan, o = {}) {
  const tol = o.tol ?? 0.01, out = new Map(), models = new Map();
  const model = (i) => { let m = models.get(i); if (!m) models.set(i, (m = footprintModel(shapes[i]))); return m; };
  const raise = (i) => shapes[i].raise ?? 0, dips = (i) => shapes[i].dips ?? [0], lv = plan.depth, rank = plan.rank;
  const push = (a, b) => Math.max(0, lv[a] - lv[b]) * plan.step * UNIT_HEIGHT;
  const shared = (a, b) => {
    const A = plan.cells[a], B = new Set(plan.cells[b]), s = new Set();
    for (const k of A) if (B.has(k)) for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) s.add(k + di * 32768 + dj);
    return s;
  };
  const add = (S, O, delta, craterOnly = false) => {
    let l = out.get(S); if (!l) out.set(S, (l = []));
    l.push({ model: model(O), delta, m: shapes[O].ragged ? M_RAGGED : M_HARD, shared: shared(S, O), craterOnly });
  };
  for (const [a, b] of plan.pairs) {
    if (o.skip?.(a, b)) continue; // (two roads joined end to end: cut on their bisector instead)
    if (Math.abs(raise(a) - raise(b)) <= tol) {
      // a tie: the one the depth order puts under (higher level; equal: later in the order) is cut under the other
      const [U, S] = lv[a] < lv[b] || (lv[a] === lv[b] && rank[a] < rank[b]) ? [a, b] : [b, a];
      add(S, U, DELTA_TIE);
    } else {
      // a crossing: the higher one's shell craters sink to within reach of the lower one — cut inside the craters only
      // (a gutter's last centimetres under the setts stay as they were: cut there, the edge where the setts begin moved
      // under M15's macro ground tone and set it flickering)
      const [U, L] = raise(a) > raise(b) ? [a, b] : [b, a];
      if (shapes[U].craters?.length && dips(U).some((p) => raise(U) - p - raise(L) < CROSS_REACH)) add(U, L, push(U, L) + DELTA_CROSS, true);
    }
  }
  return out;
}

/** Fill a pavement geometry's `aPvCut` from its clippers (none: every vertex kept). */
export function applyCut(geo, Y, clippers, cell = 1) {
  const P = geo.attributes.position, n = P.count, cut = geo.attributes.aPvCut, misc = geo.attributes.aPvMisc;
  if (!clippers?.length || !cut) return 0;
  let dropped = 0;
  for (let i = 0; i < n; i++) {
    const x = P.getX(i), z = P.getZ(i), key = (Math.floor(x / cell) + 16384) * 32768 + (Math.floor(z / cell) + 16384);
    let c = Infinity, rel = null;
    for (const k of clippers) {
      if (!k.shared.has(key) || (k.craterOnly && !(misc && misc.getX(i) > 0))) continue;
      const q = k.model.at(x, z);
      if (!q || k.m - q.sd >= c) continue;
      if (rel === null) rel = P.getY(i) - Y(x, z) - LIFT;
      c = Math.min(c, Math.max(K * (rel - q.rel - k.delta), k.m - q.sd));
    }
    cut.setX(i, Number.isFinite(c) ? c : 1);
    if (c < 0) dropped++;
  }
  cut.needsUpdate = true;
  return dropped;
}

