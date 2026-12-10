/**
 * Depth precedence of the hard surfaces (z-fighting; users: "Fix z fighting across all missions", "No two coplanar
 * surfaces with different texture"). Every pavement material draws with polygonOffset -2/-2 at the same LIFT over the
 * same ground, so where a mission lays two hard surfaces over each other — a road through a paved dock (M13 setts over
 * belgian), two roads crossing at a junction (Paris belgian × asphalt, M17/M19 belgian × belgian), an inlay in a court
 * (M12) — their depths tied and the two textures interleaved in stripes that crawled with every camera move.
 *
 * The order is explicit: a road lies over an area it crosses (a road runs through the square, M13's quay line through
 * its dock), and among roads (areas) the later one lies over the earlier one it overlaps (a junction, an area inlaid
 * in a court). `layerDepths` rasterizes the footprints (carriageway + kerbs + sidewalks of a road; an area's polygon)
 * on a 0.5 m grid and gives each surface a DEPTH level — 0 for most, a few steps for one under others. A surface at
 * depth d draws `d × DEPTH_STEP` polygonOffset units FARTHER (pavement + its kerbs alike, so a road's own parts keep
 * their relation): the top surface keeps exactly the depth it had, so whatever lies on it (decals, rails, markings,
 * props) is unchanged, and the one under it loses every tie.
 * DEPTH_STEP 32 units = 32 × 699 m / 2^24 ≈ 1.3 mm of depth: 4.4× the modelled depth noise of the ground at zoom 1
 * (0.30 mm, tools/art/zfight-core depthModel; 17× what this GPU measures, 0.08 mm), 7× at zoom 2, 2.3× at the farthest
 * zoom 0.5 — and a few steps are still a sliver of the -2 factor's own pull (60 mm at zoom 1), so a surface pushed down
 * shows the feet of what stands on it a fraction of a pixel lower at most. Where surfaces lie only millimetres apart
 * (M15: a kerbed road's gutter sinks 2 mm under the district setts, a shell crater's floor comes within 4 mm of them)
 * a push is bounded by that gap and the step shrinks (24, 16, 12 units) until every tie is broken within the bounds.
 * @module art/pavement/precedence
 */
import { pointInPolygon } from '../../world/roads.js';

/** polygonOffset units per depth level, the largest first (see the module note and `layerPlan`). */
export const DEPTH_STEP = 32;
export const DEPTH_STEPS = [32, 24, 16, 12];
/** Height (m) one polygonOffset unit stands for at the game camera: 699 m / 2^24 of depth, seen down at 40°. */
export const UNIT_HEIGHT = 699 / 2 ** 24 / Math.sin((40 * Math.PI) / 180);
/** What a push must leave of a real height difference (m): ~15 units, over the ground's modelled depth noise at zoom 1. */
const MARGIN = 0.001;

/** The cells (sorted keys) each footprint covers: an area by scanlines (cell centres inside its polygon, `pad`: one cell
 * more), a road by its samples (every half cell across: a strip narrower than a cell still marks its cells). */
function footprints(shapes, cell) {
  const key = (i, j) => (i + 16384) * 32768 + (j + 16384);
  return shapes.map((s) => {
    const out = [];
    if (s.points) {
      const P = s.points, zs = P.map((p) => p[1]);
      for (let j = Math.floor(Math.min(...zs) / cell); j <= Math.floor(Math.max(...zs) / cell); j++) {
        const z = (j + 0.5) * cell, xs = [];
        for (let k = 0; k < P.length; k++) {
          const [ax, az] = P[k], [bx, bz] = P[(k + 1) % P.length];
          if ((az <= z) !== (bz <= z)) xs.push(ax + ((z - az) / (bz - az)) * (bx - ax));
        }
        xs.sort((a, b) => a - b);
        for (let k = 0; k + 1 < xs.length; k += 2) for (let i = Math.ceil(xs[k] / cell - 0.5); (i + 0.5) * cell <= xs[k + 1]; i++) out.push(key(i, j));
      }
      // (`pad`: what reaches past the polygon — an area's grid runs a cell out under the shader's edge cut, a quay's coping
      // juts 0.12 m out over the next surface — so two areas side by side take levels of their own)
      if (s.pad) { const n0 = out.length; for (let q = 0; q < n0; q++) { const k = out[q], i = Math.floor(k / 32768), j = k - i * 32768; for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) out.push((i + di) * 32768 + j + dj); } }
    } else {
      const h = cell / 2, m = Math.max(1, Math.ceil((s.t1 - s.t0) / h));
      for (const p of s.line) for (let k = 0; k <= m; k++) { const t = s.t0 + ((s.t1 - s.t0) * k) / m; out.push(key(Math.floor((p.x - p.tz * t) / cell), Math.floor((p.z + p.tx * t) / cell))); }
    }
    return Int32Array.from(new Set(out)).sort();
  });
}

/** Every two footprints that share a cell, as [a, b] (a < b). */
export function overlapPairs(shapes, o = {}) {
  const cells = o.cells ?? footprints(shapes, o.cell ?? 1), out = [];
  for (let a = 0; a < shapes.length; a++) for (let b = a + 1; b < shapes.length; b++) {
    const A = cells[a], B = cells[b];
    if (!A.length || !B.length || A[A.length - 1] < B[0] || B[B.length - 1] < A[0]) continue;
    for (let i = 0, j = 0; i < A.length && j < B.length;) {
      if (A[i] === B[j]) { out.push([a, b]); break; }
      if (A[i] < B[j]) i++; else j++;
    }
  }
  return out;
}

/**
 * Depth level of each footprint (0 = drawn as before; d = d steps farther) and the step. Two surfaces laid at one
 * height (their tops within `tol`) that overlap tie: they get different levels — the higher one (by more than half a
 * millimetre) over the lower, else a road over an area it crosses, else the later road (area) over the earlier one.
 * Levels are dealt greedily in that order (each the smallest level free of its neighbours'), so a surface under many
 * others sits only a few steps down (Paris: 3, not the 8 of a plain chain).
 * A push must never undo a real height difference: wherever one surface lies above another — a road 28 mm over a
 * district's setts, but only 4 mm in a shell crater (dip 24 mm) and 2 mm UNDER them in its gutter (dip 30 mm); any
 * surface over the terrain — the one above is pushed farther by less than that difference minus a margin (M15: pushing
 * the crater road past the setts hid its scorch and ringed the crater with flicker; pushing the setts past the gutter
 * striped the kerbs). Those are hard bounds; when they leave no free level the tie is kept (as before) and counted.
 * The step is the largest of DEPTH_STEPS that keeps every tie broken (else the one keeping fewest).
 * @param {({points:number[][], raise?:number, pad?:boolean, dips?:number[]}|{line:{x:number,z:number,tx:number,tz:number}[], t0:number, t1:number, raise?:number, dips?:number[]})[]} shapes
 *   areas (`points`; `pad`: something juts out of it, one cell more) and roads (`line`, lateral extent t0..t1), each
 *   group in list order; `raise`: the top's height over the pavement's lift; `dips`: how far parts of it sink below
 *   that (a gutter, a crater's floor)
 * @param {{cell?:number, tol?:number, lift?:number, steps?:number[]}} [o] `lift`: the pavement's height over the terrain
 * @returns {{depth:Int32Array, step:number, ties:number, conflicts:number, pairs:number[][], cells:Int32Array[], rank:Int32Array}}
 *   (pairs: every two footprints sharing a cell; cells: each one's cells; rank: its place in the order)
 */
export function layerPlan(shapes, o = {}) {
  const n = shapes.length, steps = o.steps ?? DEPTH_STEPS;
  if (n < 1) return { depth: new Int32Array(0), step: steps[0], ties: 0, conflicts: 0, pairs: [], cells: [], rank: new Int32Array(0) };
  const tol = o.tol ?? 0.01, lift = o.lift ?? 0.035, raise = (i) => shapes[i].raise ?? 0, dips = (i) => shapes[i].dips ?? [0];
  const cells = footprints(shapes, o.cell ?? 1), pairs = n < 2 ? [] : overlapPairs(shapes, { cells });
  const near = shapes.map(() => []), bounds = shapes.map(() => []);
  for (const [a, b] of pairs) {
    if (Math.abs(raise(a) - raise(b)) <= tol) { near[a].push(b); near[b].push(a); }
    // every plateau where one lies clearly above the other (u's top or dip against v's top: a dip can sink u under v):
    // x above y by g — x's push past y stays under g - MARGIN
    for (const [u, v] of [[a, b], [b, a]]) for (const p of dips(u)) {
      const g = raise(u) - p - raise(v), [x, y] = g > 0 ? [u, v] : [v, u];
      if (Math.abs(g) > MARGIN / 2) { bounds[x].push([y, Math.abs(g), 1]); bounds[y].push([x, Math.abs(g), -1]); }
    }
  }
  const terrain = shapes.map((s, i) => Math.min(...dips(i).map((p) => lift + raise(i) - p).filter((c) => c > MARGIN / 2)));
  const isRoad = (i) => !shapes[i].points;
  const r4 = (i) => Math.round(raise(i) * 2000);
  const order = [...shapes.keys()].sort((a, b) => r4(b) - r4(a) || isRoad(b) - isRoad(a) || b - a);
  const rank = new Int32Array(n); order.forEach((i, k) => { rank[i] = k; });
  const plan = (step) => {
    const h = step * UNIT_HEIGHT, kOf = (g) => Math.floor((g - MARGIN) / h - 1e-9); // largest level difference a gap allows
    const depth = new Int32Array(n), done = new Uint8Array(n);
    let ties = 0, conflicts = 0;
    for (const i of order) {
      let lo = 0, hi = Number.isFinite(terrain[i]) ? Math.max(0, kOf(terrain[i])) : Infinity;
      for (const [u, g, sgn] of bounds[i]) {
        if (!done[u]) continue;
        const k = Math.max(0, kOf(g));
        if (sgn > 0) hi = Math.min(hi, depth[u] + k); // i above u: i pushed past u by k levels at most
        else lo = Math.max(lo, depth[u] - k);         // u above i: u pushed past i by k levels at most
      }
      const taken = new Set(), above = near[i].filter((u) => done[u]);
      for (const u of above) taken.add(depth[u]);
      const floor = Math.max(lo, ...above.filter((u) => r4(u) > r4(i) || (r4(u) === r4(i) && isRoad(u) && !isRoad(i))).map((u) => depth[u] + 1));
      const free = (d0) => { let d = d0; while (d <= hi && taken.has(d)) d++; return d <= hi ? d : -1; };
      let d = free(floor);
      if (d < 0) d = free(lo);
      if (d < 0) { if (lo <= hi) { d = lo; ties++; } else { d = hi; conflicts++; } }
      depth[i] = d; done[i] = 1;
    }
    return { depth, step, ties, conflicts, pairs, cells, rank };
  };
  let best = null;
  for (const step of steps) {
    const p = plan(step);
    if (!p.ties && !p.conflicts) return p;
    if (!best || p.conflicts < best.conflicts || (p.conflicts === best.conflicts && p.ties < best.ties)) best = p;
  }
  return best;
}

/** `layerPlan`'s levels alone. */
export function layerDepths(shapes, o = {}) { return layerPlan(shapes, o).depth; }

/**
 * A copy of `m0` drawn `d` precedence steps farther (polygonOffset units + d × DEPTH_STEP, its factor kept): same
 * program, own GL state. clone() drops an instance's own shader patch (the scene's prop snow, the anti-tiling's
 * re-patch of a clone is not the source's chain): the copy keeps the source's very onBeforeCompile and cache key, so it
 * renders exactly as its source. The caller caches it.
 */
export function fartherMaterial(m0, d, step = DEPTH_STEP) {
  const m = m0.clone();
  for (const k of ['onBeforeCompile', 'customProgramCacheKey']) if (Object.prototype.hasOwnProperty.call(m0, k)) m[k] = m0[k];
  m.polygonOffset = true;
  m.polygonOffsetFactor = m0.polygonOffset ? m0.polygonOffsetFactor : 0;
  m.polygonOffsetUnits = (m0.polygonOffset ? m0.polygonOffsetUnits : 0) + step * d;
  m.userData = { ...m0.userData, depth: d };
  return m;
}
