/**
 * Vision cones — owned by AI (design-spec §4.2 Display, §10.2). The drawn cone IS the detection geometry:
 * the fan is perception.coneAt(enemy) (apex, head heading, ±halfFov, near(θ) = far(θ)/2, far(θ)) cut ray by ray by
 * grid.sightRay — the same height sight line (eye → a target's top, every crossed cell's sightTop: surfaces, low cover,
 * structures by their height, vehicles), roof and deck-edge rules (perception.levelHides) that perception.canSee
 * applies with grid.sightLine. A ray is no longer one length: it is a list of spans — the stretches where a STANDING
 * man is seen (a bump, a drift or a low wall below the eye no longer cuts the cone; a pocket of dead ground behind a
 * rise or under a wall walk is left out), each tagged `near` (dark band: a crawler is seen there too) or `far` (the
 * light shade: the far band, and the hint inside the near band where only a crawler is hidden — behind low cover).
 * Rays: ≥ 96 across the aperture (≤ 0.75° apart), then adaptive refinement: an interval is split while its two rays
 * disagree (span count or kind, an end jumping > 0.5 m) or its mid ray's span ends lie more than
 * CONFIG.stealth.coneRayTol from the chords of its neighbours (tests/unit/cone-fidelity.test.mjs, cone-height.test.mjs
 * sample thousands of points against coneRegions and against VisionCone.drawnAt).
 * Cost: VisionCone builds the SECTOR the head sweeps through once per post (a walker's every MOVE_EPS walked; the
 * dynamic occluders are versioned by content) and each frame only moves the cone shader's uniforms (window, near, far).
 * Under VisionCones a rebuild is spread over frames (CONFIG.stealth.coneBudgetMs a frame, round robin over the shown
 * cones, the old sector riding along meanwhile) and a walking walker's sector is built coarse; the settled cone (he
 * stands still) is the exact one. A turning head's sector reaches TURN_LEAD further the way it turns and the next one is
 * built once half that lead is used; while a rebuild is in flight the window never leaves the shown sector — it waits at
 * its edge, at most TURN_LAG behind his head (then the rebuild finishes at once): a cone is never drawn with a slice
 * missing (they blinked at the missions' openings, user 2026-11-08).
 *
 * Look: 50% interior alpha, filtered edges, BEL palette green (#02BC6F near / #07675A far) or desert orange
 * (#D26E02 / #6B4C01) from mission.coneColors; ground layer (Renderer.decalScene: depth-tested, so trees,
 * roofs and tall props draw over it), DRAPED over the drawn ground (grid elev + world.groundY relief, sliced every
 * 1 m) so the terrain's undulation never hides it (user 2026-10-11). No colour change by alert level unless
 * CONFIG.stealth.alertTint. VisionCones shows ONE cone at a time (CONFIG.stealth.multiCone), brightens the spotter's
 * cone to 75% for 1 s (§4.2 "automatically illuminated") and draws the red 0.6 m probe ring (setProbe(x, z)).
 * @module render/vision-cone
 */

import * as THREE from 'three';
import { ownerHeight } from '../world/placement.js';
import { registerSector, windowGLSL } from './cone-pass.js';
import { CONFIG } from '../config.js';
import { coneAt, headTheta, ellipseFar, probe as probeCone, postOwner, levelHides, targetHeight, lowCoverMode } from '../ai/perception.js';

const Y = 0.07;
/** Rebuild thresholds: 2 cm / ~0.06°. */
const EPS_POS = 0.02, EPS_ANG = 0.001;
const DEG = Math.PI / 180, TAU = Math.PI * 2;
/** Span kinds: NEAR = a crawler is seen too (dark band); FAR = only a standing man (light shade). */
const NEAR = 0, FAR = 1;

/** Legacy export (alertTint colours by alertLevel 0/1/2). */
export const CONE_COLORS = [0x02bc6f, 0xe0c030, 0xe04030];

/** Near/far colours (hex numbers) of a palette name ('green' | 'desert'). */
export function paletteColors(name = 'green') {
  const p = CONFIG.stealth.coneColors[name] || CONFIG.stealth.coneColors.green;
  return { near: new THREE.Color(p.near).getHex(), far: new THREE.Color(p.far).getHex() };
}

/** Intersect sorted disjoint interval lists. */
function intersect(a, b) {
  const out = [];
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    const lo = Math.max(a[i][0], b[j][0]), hi = Math.min(a[i][1], b[j][1]);
    if (hi > lo) out.push([lo, hi]);
    if (a[i][1] < b[j][1]) i++; else j++;
  }
  return out;
}

/** Sorted disjoint intervals `a` minus `b`. */
function subtract(a, b) {
  const out = [];
  for (const [lo0, hi] of a) {
    let lo = lo0;
    for (const [b0, b1] of b) {
      if (b1 <= lo || b0 >= hi) continue;
      if (b0 > lo) out.push([lo, b0]);
      lo = Math.max(lo, b1);
      if (lo >= hi) break;
    }
    if (hi > lo) out.push([lo, hi]);
  }
  return out;
}

/**
 * Classified spans of one ray from the standing / low visibility intervals: NEAR where both a standing and a low man
 * are seen inside the near band, FAR where only a standing man is (near band behind low cover, or the far band).
 * @returns {{r0: number, r1: number, k: number}[]} sorted by r0
 */
export function raySpans(stand, low, near, far) {
  const S = intersect(stand, [[0, far]]);
  const nearIv = intersect(intersect(S, low), [[0, near]]);
  const out = [];
  for (const [r0, r1] of nearIv) out.push({ r0, r1, k: NEAR });
  for (const [r0, r1] of subtract(S, nearIv)) out.push({ r0, r1, k: FAR });
  return out.sort((p, q) => p.r0 - q.r0);
}

/**
 * The cone fan of a viewer: angles (rad, ascending), per-ray spans ({r0, r1, k}: k 0 near / 1 far) and `dists` (where
 * a standing man is first hidden along each ray — the reach of the first span from the apex; legacy / chord tests).
 * @param {object} enemy viewer (coneAt input; its `world` gives the structure heights and the mission's rules)
 * @param {object|null} grid NavGrid (sightRay; a grid with only castRay: one span cut there) or null (no occlusion)
 * @param {{t?: number, rays?: number, tol?: number, maxRays?: number, world?: object}} [o]
 * @returns {{cone: object, angles: number[], dists: number[], spans: {r0: number, r1: number, k: number}[][]}|null}
 */
export function coneFan(enemy, grid, o = {}) {
  const it = coneFanSteps(enemy, grid, o);
  let r = it.next();
  while (!r.done) r = it.next();
  return r.value;
}

/**
 * coneFan in steps (a generator: yields after each base ray's interval, returns the fan) so VisionCones can spread a
 * rebuild over frames. `o.step` (rad): the base ray spacing of a sector (default 0.75°); `o.cornerTol` (m): how fine
 * an occluder corner is split at the far edge (default 0.02) — coarser for a walker's cone while he walks.
 */
export function* coneFanSteps(enemy, grid, o = {}) {
  // (`o.apex` {x, z}: the fan cast from there instead — VisionCone's walker cone, built where he is about to be)
  const cone0 = coneAt(enemy, o.t);
  if (!cone0) return null;
  const cone = o.apex ? { ...cone0, x: o.apex.x, z: o.apex.z } : cone0;
  const S = CONFIG.stealth;
  const world = o.world || enemy.world || null;
  // `o.sector` {a0, a1}: the fan over that absolute angle range instead of the head's window, out to the profile's
  // longest reach with the near/far split left to the cone shader (VisionCone: kind NEAR = a crawler is seen there)
  const sec = o.sector || null;
  const fov = sec ? sec.a1 - sec.a0 : cone.halfFov * 2;
  const base = Math.max(o.rays ?? S.coneRays, Math.ceil(fov / (0.75 * DEG)));
  const tol = o.tol ?? S.coneRayTol;
  const cornerTol = o.cornerTol ?? 0.02;
  const maxRays = o.maxRays ?? S.coneMaxRays;
  const heights = [targetHeight(false), targetHeight(true)];
  const sightOpts = {
    eyeY: cone.y, viewerY: cone.vy, lowOf: [false, true], lowCover: lowCoverMode(cone), heightOf: world?.structures ? ownerHeight(world) : null, ownHull: enemy.ownHull, ownOwner: world ? postOwner(enemy, world) : 0,
    hide: (k, ty, n) => levelHides(cone, ty, n === 1, world),
    pastEdge: !!o.pastEdge, // the drawn cone runs on past the playable frontier over the apron (detection never asks sightRay)
  };
  const reachMax0 = Math.max(cone.far, enemy.vision?.far ?? enemy.vision?.range ?? cone.far);
  const nearCut = sec ? reachMax0 : cone.near, farCut = sec ? reachMax0 : cone.far;
  const one = (d) => raySpans([[0, d]], [[0, d]], nearCut, farCut);
  // `o.cache` (VisionCone): a ray's raw sight intervals depend on its absolute angle, the apex and the eye, not on the
  // head — a sentry sweeping on his post re-reads them frame after frame (cast out to the profile's longest reach, cut
  // to this frame's elliptical far / near by raySpans)
  const reachMax = reachMax0;
  let memo = null;
  if (o.cache && grid?.sightRay) {
    const key = `${grid.version}|${grid.dynamicVersion || 0}|${cone.x}|${cone.z}|${cone.vy}|${cone.y}|${reachMax}|${cone.overlooks}|${cone.elevated}|${world?.mission?.rules?.roofRule}|${enemy.ownHull ? JSON.stringify(enemy.ownHull) : ''}`;
    // (kept only once the apex has stayed put for a rebuild — a sentry on his post: a walker's apex moves at every
    // rebuild, so a memo of his rays lived just long enough to reach the old generation and then went all at once:
    // the vision cones were the largest source of the major GC pauses in video mode)
    if (o.cache.key !== key) { o.cache.key = key; o.cache.map = null; }
    else if (!o.cache.map || o.cache.map.size > 20000) o.cache.map = new Map();
    memo = o.cache.map;
  }
  const raw = (a) => {
    let r = memo?.get(a);
    if (!r) { r = grid.sightRay(cone.x, cone.z, a, reachMax, heights, sightOpts); memo?.set(a, r); }
    return r;
  };
  const cast = grid?.sightRay
    ? (a) => { const [st, lo] = raw(a); return raySpans(st, lo, nearCut, farCut); }
    : grid?.castRay ? (a) => one(grid.castRay(cone.x, cone.z, a, farCut, { viewerElevated: cone.elevated, viewerY: cone.vy, ownHull: enemy.ownHull }))
      : () => one(farCut);
  const reach = (sp) => { let d = 0; for (const s of sp) { if (s.r0 > d + 1e-9) break; d = Math.max(d, s.r1); } return d; };
  const a0 = sec ? sec.a0 : cone.heading - cone.halfFov;
  const angles = [], spans = [];
  let count = base + 1;
  const MIN_DA = 2e-5;
  // chord error of the mid ray's end `m` against the segment from end `a` (ray aa) to end `b` (ray ab), XZ from the apex
  const err = (aa, da, ab, db, am, dm) => {
    const x0 = Math.cos(aa) * da, z0 = Math.sin(aa) * da, x1 = Math.cos(ab) * db, z1 = Math.sin(ab) * db;
    const xm = Math.cos(am) * dm, zm = Math.sin(am) * dm;
    const ex = x1 - x0, ez = z1 - z0, L2 = ex * ex + ez * ez;
    let u = L2 > 0 ? ((xm - x0) * ex + (zm - z0) * ez) / L2 : 0;
    u = Math.max(0, Math.min(1, u));
    return Math.hypot(xm - (x0 + ex * u), zm - (z0 + ez * u));
  };
  const same = (A, B) => A.length === B.length && A.every((s, i) => s.k === B[i].k);
  const refine = (aa, A, ab, B, depth) => {
    if (ab - aa < MIN_DA || count >= maxRays || depth > 24) return;
    const am = (aa + ab) / 2, M = cast(am);
    let split = !same(A, B) || !same(A, M);
    if (!split) {
      // a span end jumping across the interval (an occluder corner / shadow edge): split until the two rays are within
      // 2 cm of each other at their far end (angle ± ε); a curved / slanted end: split while off the chord
      for (let i = 0; i < A.length && !split; i++) {
        for (const f of ['r0', 'r1']) {
          const ea = A[i][f], eb = B[i][f], em = M[i][f];
          if ((Math.abs(ea - eb) > 0.5 && (ab - aa) * Math.max(ea, eb) > cornerTol) || err(aa, ea, ab, eb, am, em) > tol) { split = true; break; }
        }
      }
    }
    // an occluder corner (the reach from the apex jumps) is split down to 2 cm at the far edge, as it always was; any other
    // disagreement (a pocket, the light hint behind low cover) to coneRayTol
    if (!split || (ab - aa) * farCut <= (Math.abs(reach(A) - reach(B)) > 0.5 ? cornerTol : tol)) return;
    count++;
    refine(aa, A, am, M, depth + 1);
    angles.push(am); spans.push(M);
    refine(am, M, ab, B, depth + 1);
  };
  // base rays on a fixed angular grid (fov / base apart, multiples of it) between the two edge rays: the same absolute
  // angles frame after frame (the cache above), whatever the head's sweep
  const step = sec ? (o.step ?? 0.75 * DEG) : fov / base, a1 = a0 + fov; // (a sector: one fixed global grid, so rebuilt sectors share rays)
  const grid0 = [];
  for (let q = Math.floor(a0 / step) + 1; q * step < a1 - 1e-9; q++) if (q * step > a0 + 1e-9) grid0.push(q * step);
  grid0.push(a1);
  let pa = a0, ps = cast(a0);
  angles.push(pa); spans.push(ps);
  for (const a of grid0) {
    const sp = cast(a);
    refine(pa, ps, a, sp, 0);
    angles.push(a); spans.push(sp);
    pa = a; ps = sp;
    yield;
  }
  return { cone, angles, spans, dists: spans.map(reach) };
}

/**
 * Pair the spans of two neighbouring rays into quads: spans of the same kind that overlap. A one-to-one pair keeps
 * each ray's own ends (a slanted wall face stays slanted); a span overlapping several on the other ray is cut to each
 * overlap. Calls quad(r0a, r1a, r0b, r1b, kind).
 */
function pairSpans(A, B, quad) {
  for (let i = 0; i < A.length; i++) {
    const a = A[i];
    const hits = [];
    for (let j = 0; j < B.length; j++) { const b = B[j]; if (b.k === a.k && b.r1 > a.r0 && b.r0 < a.r1) hits.push(j); }
    for (const j of hits) {
      const b = B[j];
      let back = 0;
      for (const c of A) if (c.k === b.k && c.r1 > b.r0 && c.r0 < b.r1) back++;
      if (hits.length === 1 && back === 1) quad(a.r0, a.r1, b.r0, b.r1, a.k);
      else { const lo = Math.max(a.r0, b.r0), hi = Math.min(a.r1, b.r1); quad(lo, hi, lo, hi, a.k); }
    }
  }
}

/**
 * The drawn regions of a fan in world XZ as quads ([[x, z] × 4], unsliced): `stand` = everywhere a standing man is
 * seen (both kinds), `low` = where a crawler is seen too (the dark near kind). Used by tests (point-in-region).
 * @returns {{stand: number[][][], low: number[][][]}}
 */
export function coneRegions(fan) {
  const { cone, angles, spans } = fan;
  const stand = [], low = [];
  const P = (a, r) => [cone.x + Math.cos(a) * r, cone.z + Math.sin(a) * r];
  for (let k = 0; k + 1 < angles.length; k++) {
    const aa = angles[k], ab = angles[k + 1];
    pairSpans(spans[k], spans[k + 1], (r0a, r1a, r0b, r1b, kind) => {
      const q = [P(aa, r0a), P(aa, r1a), P(ab, r1b), P(ab, r0b)];
      stand.push(q);
      if (kind === NEAR) low.push(q);
    });
  }
  return { stand, low };
}

/** Is (x, z) inside any of the quads? */
export function inRegion(quads, x, z) {
  for (const q of quads) {
    let c = false;
    for (let i = 0, j = q.length - 1; i < q.length; j = i++) {
      const [xi, zi] = q[i], [xj, zj] = q[j];
      if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
    }
    if (c) return true;
  }
  return false;
}

/** Radial slice length (m) of the draped mesh: short enough for the ground relief (drift ridges, dune ripples). */
const SLICE = 1.0;

/** Ground-height lattice spacing (m) and tile size (lattice steps) of groundSampler. */
const GH_STEP = 1.0, GH_TILE = 32;
/**
 * Inside a shell crater (world.terrain.craterRelief.circles: sub-metre relief, a 0.3–0.4 m lip over ~1 m) the lattice is
 * GH_FINE and the cone is sliced every SLICE_FINE: on the 1 m lattice the lip stood up to 0.3 m over the cone, which the
 * crater drawn over it then hid in patches (faces audit fix round 1). Each fine lattice point takes the highest ground
 * within GH_ENV of it (7 samples): the cone's chords over a crest never dip more than ~4 cm under it (its Y lift is
 * 7 cm), at worst floating ~0.13 m over the steep inner wall of a small crater.
 */
const GH_FINE = 0.25, SLICE_FINE = 0.3, GH_ENV = 0.2;
const ENV_OFFS = [[0, 0], ...Array.from({ length: 6 }, (_, k) => [Math.cos((k * Math.PI) / 3) * GH_ENV, Math.sin((k * Math.PI) / 3) * GH_ENV])];
const groundCache = new WeakMap();
/** The crater circles ({x, z, R}) of the world's ground (art/crater-shape.js), or null. */
function fineCircles(world) {
  const c = world?.terrain?.craterRelief?.circles;
  return c?.length ? c : null;
}
/** Does the segment (ax, az) → (bx, bz) pass within one of the circles? */
function segNearCircles(C, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
  for (let i = 0; i < C.length; i++) {
    const c = C[i], t = L2 > 0 ? Math.max(0, Math.min(1, ((c.x - ax) * dx + (c.z - az) * dz) / L2)) : 0;
    const px = ax + dx * t - c.x, pz = az + dz * t - c.z;
    if (px * px + pz * pz < (c.R + 0.5) * (c.R + 0.5)) return true;
  }
  return false;
}

/**
 * The drawn ground height under a cone vertex: world.groundY (terrain relief + paved raises: roads.raiseAt is a
 * lookup per call, far too slow for tens of thousands of cone vertices a frame) sampled on a 1 m lattice, each lattice
 * point once, the first time a cone reaches it (a whole tile at once was 1000 groundY calls, a 10-30 ms hitch), then
 * read back bilinearly. The terrain is static for a mission (cached per world and groundY function).
 * @returns {((x: number, z: number) => number)|null}
 */
export function groundSampler(world) {
  const gy = typeof world?.coneGroundY === 'function' ? world.coneGroundY
    : (typeof world?.lyingY === 'function' ? world.lyingY
      : (typeof world?.groundY === 'function' ? world.groundY : null));
  if (!gy) return null;
  let c = groundCache.get(world);
  if (!c || c.gy !== gy) { c = { gy, tiles: new Map(), fine: new Map() }; groundCache.set(world, c); }
  if (c.fn) return c.fn;
  const n = GH_TILE + 1;
  const grid = world?.grid || null;
  const bridge = grid?.bridge || null;
  const onBridge = bridge ? (x, z) => {
    const i = Math.floor(x / grid.cell), j = Math.floor(z / grid.cell);
    return grid.inBounds(i, j) && bridge[grid.idx(i, j)] !== 0;
  } : null;
  /** A bilinear read of `gy` on a lattice `step` m apart, each lattice point sampled once (tiles of GH_TILE steps). */
  const lattice = (tiles, step, env = false, direct = null, fineFn = null) => {
    const span = GH_TILE * step;
    const tile = (ti, tj) => {
      const key = ti * 65536 + tj;
      let t = tiles.get(key);
      if (!t) { t = new Float32Array(n * n).fill(NaN); tiles.set(key, t); }
      return t;
    };
    const at = (t, ti, tj, i, j) => {
      const q = j * n + i;
      let v = t[q];
      if (v !== v) { // (NaN: not sampled yet)
        const x = ti * span + i * step, z = tj * span + j * step;
        const v0 = gy.call(world, x, z) || 0;
        v = v0;
        if (env) for (let e = 1; e < ENV_OFFS.length; e++) {
          const ve = gy.call(world, x + ENV_OFFS[e][0], z + ENV_OFFS[e][1]) || 0;
          // step-safe envelope: lift over smooth convex crests/ridges/craters without bleeding a sharp kerb/deck step outward
          if (ve > v && ve - v0 <= 0.18) v = ve;
        }
        t[q] = v;
      }
      return v;
    };
    return (x, z) => {
      if (direct && onBridge && onBridge(x, z)) return direct(x, z);
      const ti = Math.floor(x / span), tj = Math.floor(z / span);
      const t = tile(ti, tj);
      const fx = (x - ti * span) / step, fz = (z - tj * span) / step;
      const i = Math.min(GH_TILE - 1, Math.floor(fx)), j = Math.min(GH_TILE - 1, Math.floor(fz)), u = fx - i, v = fz - j;
      const a = at(t, ti, tj, i, j), b = at(t, ti, tj, i + 1, j), cc = at(t, ti, tj, i, j + 1), d = at(t, ti, tj, i + 1, j + 1);
      if (direct) {
        const lo = Math.min(a, b, cc, d), hi = Math.max(a, b, cc, d);
        if (hi - lo > 0.22) return direct(x, z); // sharp step (bridge/pier/deck/kerb/cliff): exact, zero bilinear smearing
        if (fineFn && hi - lo > 0.08) return fineFn(x, z); // convex ridge / snowbank / road crown: fine envelope lattice
      }
      return (a * (1 - u) + b * u) * (1 - v) + (cc * (1 - u) + d * u) * v;
    };
  };
  const direct = (x, z) => gy.call(world, x, z) || 0;
  const fine = lattice(c.fine, GH_FINE, true);
  const coarse = lattice(c.tiles, GH_STEP, false, direct, fine);
  const C = fineCircles(world);
  if (!C) return (c.fn = coarse);
  // (a point within a crater's circle, or a lattice step of it: the fine lattice — the coarse one's cells there reach
  // into the relief — else the coarse one)
  return (c.fn = (x, z) => {
    for (let i = 0; i < C.length; i++) {
      const q = C[i], dx = x - q.x, dz = z - q.z, R = q.R + GH_STEP * 1.5;
      if (dx * dx + dz * dz < R * R) return fine(x, z);
    }
    return coarse(x, z);
  });
}

/** Room for `more` position floats in a vertex buffer {a: positions, l: lowVis, n: floats used}. */
function grow(o, more) {
  if (o.n + more <= o.a.length) return;
  const na = new Float32Array(Math.max(o.a.length * 2, o.n + more)), nl = new Float32Array(na.length / 3);
  na.set(o.a.subarray(0, o.n)); nl.set(o.l.subarray(0, o.n / 3));
  o.a = na; o.l = nl;
}

/** ms clock for the cones' frame budget. */
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** A growable non-indexed triangle geometry: positions + `lowVis` (1 where a crawler is seen too). */
function triGeometry() {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3 * 1024), 3));
  g.setAttribute('lowVis', new THREE.BufferAttribute(new Float32Array(1024), 1));
  g.setDrawRange(0, 0);
  return g;
}

/** A walker's cone is rebuilt once he has walked this far (m); in between it rides along with him (render only).
 * The ride-along is a pure translation, so it cannot reproduce the parallax of an occluder's shadow: past a near
 * post or wall corner the drawn shadow edge sits off by the ride distance times the range ratio, which reads as
 * uncoloured patches inside the cone (and paint outside it) — hence the small epsilon, and update()'s rule that
 * a rebuild the frame budget has starved past this distance finishes at once instead of riding any farther. */
const MOVE_EPS = 0.15;
/** How far ahead of a walker (m, along his last step) his coarse sector is cast: just under MOVE_EPS (update()). */
const LEAD_EPS = 0.9 * MOVE_EPS;
/**
 * A walker's cone while he walks (render only; VisionCones' budgeted rebuilds): base rays 1.5° apart, edges to 0.25 m,
 * occluder corners to 0.15 m, the drape sliced every 2 m. Once he stands still the exact sector is built (the settled
 * cone is perception's, tests/unit/cone-height). */
const COARSE = { step: 1.5 * DEG, tol: 0.25, cornerTol: 0.15 };
const SLICE_COARSE = 2.0;
/** Extra angle (rad) a sector keeps either side of the head's whole sweep. */
const SECTOR_MARGIN = 10 * DEG;
/** A turning head's next sector reaches this much further the way it turns (rad): it turns on inside it while the
 *  following rebuild is spread over frames. */
const TURN_LEAD = 30 * DEG;
/** While a turning head's rebuild is spread over frames the drawn window waits at the sector's edge (the cone lags his
 *  head, whole — as a walker's rides along); past this lag (rad) the rebuild finishes at once. */
const TURN_LAG = 10 * DEG;
/** An angle wrapped into (−π, π]. */
const wrapPi = (a) => a - TAU * Math.round(a / TAU);

/**
 * The cone shader (MeshBasicMaterial + onBeforeCompile): the mesh holds the SECTOR the head sweeps through, out to the
 * profile's longest reach, already cut by occlusion (grid.sightRay spans); each frame only the uniforms move — the
 * head's window (apex, heading ± halfFov), this frame's near / far (elliptical) — and the fragment keeps exactly
 * perception's pointInCone: the near (dark) mesh where a crawler is seen too (lowVis) inside the near band, the far
 * (light) mesh everywhere else a standing man is seen. `kind` 0 near, 1 far.
 */
function coneMaterial(u, kind) {
  const mat = new THREE.MeshBasicMaterial({
    color: 0xffffff, transparent: true, opacity: CONFIG.stealth.coneAlpha, depthWrite: false, depthTest: true, fog: false,
    side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, toneMapped: false,
    // (a ground-hugging sheet: one pass draws both sides; three's default for transparent double-sided materials — back
    // faces, then front faces — bumped the material version twice per draw: a program re-derivation each, every frame)
    forceSinglePass: true,
  });
  // Two-tier union in the stencil buffer: overlaps never stack WITHIN a tier, and the dark tier wins over the
  // light one wherever both cover a pixel — exactly, not just darker: the near (dark) fragments draw FIRST
  // (renderOrder, below), first-wins at stencil claim 2, so a dark-covered pixel is one dark blend over the
  // ground, identical to a dark-only pixel. The far (light) fragments draw after and pass only where the
  // stencil is still 0 (Equal test against bits 0-1), incrementing the claim as they paint — a light pixel is
  // likewise one light blend, and a light fragment can never touch a dark-claimed or light-claimed pixel.
  // This fallback serves split views, the scope and guards with different
  // alert colours. The main view usually combines both bands in GroundDecalPass.
  mat.stencilWrite = true;
  mat.stencilFail = THREE.KeepStencilOp;
  mat.stencilZFail = THREE.KeepStencilOp;
  if (kind === NEAR) {
    mat.stencilFunc = THREE.NotEqualStencilFunc;
    mat.stencilRef = 2;
    mat.stencilFuncMask = 2;
    mat.stencilZPass = THREE.ReplaceStencilOp;
  } else {
    mat.stencilFunc = THREE.EqualStencilFunc;
    mat.stencilRef = 0;
    mat.stencilFuncMask = 3;
    mat.stencilZPass = THREE.IncrementStencilOp;
  }
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uApex = u.apex; sh.uniforms.uHead = u.head; sh.uniforms.uHalf = u.half;
    sh.uniforms.uNear = u.near; sh.uniforms.uFar = u.far; sh.uniforms.uKind = { value: kind };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float lowVis;\nvarying float vLowVis;\nvarying vec2 vConeXZ;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLowVis = lowVis;\nvConeXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + windowGLSL + '\nuniform float uKind;\nvarying vec2 vConeXZ;')
      .replace('void main() {', `void main() {
  vec2 weight = bands(vConeXZ);
  if (weight.x <= 0.0 || ((uKind < 0.5) != (weight.y >= 0.5))) discard;`)
      .replace('#include <opaque_fragment>', 'diffuseColor.a *= weight.x;\n#include <opaque_fragment>');
  };
  mat.customProgramCacheKey = () => 'vision-cone-sector';
  return mat;
}

/**
 * One enemy's cone: the near (dark) and far (light) kinds of its sector's spans, draped over the drawn ground. The
 * sector (the head's whole sweep at his post, or the window of a walker) is built once per post / every MOVE_EPS
 * walked / when the head leaves it / when the grid changes; in between a frame costs a few uniforms (render cost of
 * a shown cone back near the flat fan's). drawnAt(x, z) answers what the shader draws there (tests).
 */
export class VisionCone {
  /**
   * Accepts `new VisionCone(enemy, world, opts)` or `new VisionCone(opts)`.
   * @param {object} [enemy] @param {object} [world]
   * @param {{palette?: 'green'|'desert', alertTint?: boolean, maxRays?: number}} [opts]
   */
  constructor(enemy = null, world = null, opts = {}) {
    if (enemy && !enemy.vision && !enemy.kind && world == null) { opts = enemy; enemy = null; }
    this.enemy = enemy;
    this.world = world;
    this.opts = opts;
    this.cap = (opts.maxRays ?? CONFIG.stealth.coneMaxRays) + 2;
    this.group = new THREE.Group();
    this.group.name = 'vision-cone';
    this.group.renderOrder = 5;
    this.geo = triGeometry();
    this.nearGeo = this.farGeo = this.geo; // (one geometry, two shaders)
    this._u = { apex: { value: new THREE.Vector2() }, head: { value: 0 }, half: { value: 0 }, near: { value: 0 }, far: { value: 0 } };
    this.nearMesh = new THREE.Mesh(this.geo, coneMaterial(this._u, NEAR));
    this.farMesh = new THREE.Mesh(this.geo, coneMaterial(this._u, FAR));
    this.nearMesh.renderOrder = 5; this.farMesh.renderOrder = 6; // (within the groups' shared order: dark tier first, light only where it left the pixel empty)
    this.nearMesh.frustumCulled = this.farMesh.frustumCulled = false;
    this.group.add(this.farMesh, this.nearMesh);
    this.object3d = this.group;
    this.lift = Y;
    registerSector(this.group, this);
    this.highlight = false;
    this._colorKey = null;
    /** The built sector {x, z, vy, el, gv, a0, a1, reach}, or null. */
    this._sector = null;
    /** The box of the sector's drawn corners (world x / z before the group's ride-along offset), or null (_commit). */
    this._bounds = null;
    this._cone = null;
    /** Number of sector rebuilds and rays of the last one (tests/perf). */
    this.rebuilds = 0;
    this.rayCount = 0;
    /** Last sector fan {cone, angles, spans, dists} (the drawn geometry before the shader's window). */
    this.fan = null;
  }

  /**
   * Refresh for `enemy` (call each frame while shown): this frame's window into the uniforms; the sector rebuilt only
   * when stale. @returns {boolean} rebuilt
   */
  update(enemy = this.enemy, budget = null, first = null) {
    if (!enemy) return false;
    const world = enemy.world || this.world || null;
    const grid = world?.grid || null;
    const cone = coneAt(enemy);
    this.group.visible = !!cone;
    if (!cone) return false;
    this._setColor(enemy);
    this._cone = cone;
    const u = this._u;
    u.apex.value.set(cone.x, cone.z); u.head.value = cone.heading; u.half.value = cone.halfFov; u.near.value = cone.near; u.far.value = cone.far;
    const gv = grid ? grid.version * 1e6 + (grid.dynamicVersion || 0) : -1;
    const reach = Math.max(cone.far, enemy.vision?.far ?? enemy.vision?.range ?? cone.far);
    const inside = (s, a) => { const d = a - (s.a0 + s.a1) / 2; return Math.abs(d - TAU * Math.round(d / TAU)) <= (s.a1 - s.a0) / 2 + 1e-9; };
    const off = (s) => s.gv !== gv || s.vy !== cone.vy || s.el !== cone.elevated || s.reach < reach - 1e-9
      || Math.hypot(cone.x - s.x, cone.z - s.z) > MOVE_EPS || !inside(s, cone.heading - cone.halfFov) || !inside(s, cone.heading + cone.halfFov);
    // back from VisionCones' parked pool: a sector that no longer fits him (he walked on, turned out of it, the grid
    // changed) is built afresh as a first build — never shown riding along from where he stood when it was put away
    if (this._unparked) { this._unparked = false; this._lastX = null; if (this._sector && off(this._sector)) { this._sector = null; this._job = null; } }
    const S = this._sector;
    // walking: the apex moved since the last frame (a budgeted walker's cone is built coarse until he stands still)
    const mdx = this._lastX != null ? cone.x - this._lastX : 0, mdz = this._lastX != null ? cone.z - this._lastZ : 0, md = Math.hypot(mdx, mdz);
    const moving = md > 1e-4;
    this._lastX = cone.x; this._lastZ = cone.z;
    // a walker's coarse sector is cast from LEAD_EPS ahead along his last step: the ride-along error then runs from
    // -LEAD_EPS through 0 to +MOVE_EPS before the next rebuild — the same worst parallax, about half the rebuilds
    // (4×: a walking guard covered MOVE_EPS in 1–2 frames, ~1.2 ms a rebuild, four forced cones ~2.7 ms a frame)
    const lead = moving ? { x: cone.x + (mdx / md) * LEAD_EPS, z: cone.z + (mdz / md) * LEAD_EPS } : null;
    // the head turning (looking round, turning to a noise — in the last half second of game): its next sector reaches
    // TURN_LEAD further that way (a head at rest keeps the plain sector: no extra rays)
    const dh = this._lastHead != null ? wrapPi(cone.heading - this._lastHead) : 0, tNow = world?.time ?? 0;
    this._lastHead = cone.heading;
    if (Math.abs(dh) > 1e-4) { this._turn = Math.sign(dh); this._turnT = tNow; }
    const turn = this._turn && Math.abs(tNow - (this._turnT ?? -1e9)) < 0.5 ? this._turn : 0;
    const stale = !S || off(S) || (S.coarse && !moving); // (settled: the exact sector)
    // a head turning on through a sector built ahead of his turn: once half its lead is used the next one is built
    // (over frames, the shown one in use meanwhile), so it lands before the window reaches the edge — no wait there
    let ahead = false;
    if (!stale && S.turn && turn === S.turn) {
      const dw = wrapPi(cone.heading - (S.a0 + S.a1) / 2), room = (S.a1 - S.a0) / 2 - cone.halfFov;
      ahead = Math.sign(dw) === turn && room - Math.abs(dw) < TURN_LEAD / 2;
    }
    if (!stale && !ahead) { this._job = null; this.group.position.set(cone.x - S.x, 0, cone.z - S.z); return false; }
    if (!S && first) {
      // a first build under VisionCones' `first` budget (the cones video mode shows for a step): spread over the next
      // frames, the cone hidden until its sector lands — a cut to a new step no longer builds them all in one frame.
      // A walker's is built coarse (as his rebuilds are while he walks); the exact one follows once he stands.
      this.group.visible = false;
      if (!this._job) this._job = this._buildSteps(enemy, cone, world, grid, gv, reach, !!(enemy.path || enemy.isMoving));
      while (!first.steps || now() < first.until) { // (at least one step a frame overall)
        first.steps = (first.steps || 0) + 1;
        const r = this._job.next();
        if (r.done) { this._job = null; this._finish(r.value, cone); this.group.visible = true; return true; }
      }
      return false;
    }
    const coarse = !!budget && moving;
    if (!budget || !S) { // unbudgeted (tests, tools) or a cone's first build: at once
      this._job = null;
      const it = this._buildSteps(enemy, cone, world, grid, gv, reach, coarse);
      let r = it.next();
      while (!r.done) r = it.next();
      this._finish(r.value, cone);
      return true;
    }
    // VisionCones' frame budget: the rebuild runs a slice at a time (round robin over the shown cones) while the
    // shown sector rides along with him; it lands a few frames later (perception itself is exact all along)
    this.group.position.set(cone.x - S.x, 0, cone.z - S.z);
    if (Math.hypot(cone.x - S.x, cone.z - S.z) > MOVE_EPS) {
      // starved past the ride-along tolerance (many cones shown, a long coarse build): finish at once, from where
      // he stands now — riding farther would draw the shadows of near occluders metres off (see MOVE_EPS)
      this._job = null;
      const it = this._buildSteps(enemy, cone, world, grid, gv, reach, coarse, coarse ? lead : null, turn);
      let r = it.next();
      while (!r.done) r = it.next();
      this._finish(r.value, cone);
      return true;
    }
    // the head has turned out of the shown sector (a guard looking round, turning to a noise — fast in video mode's AUTO):
    // the window past the sector's edge drew the cone with a slice missing, or none at all, until the rebuild landed a
    // few frames later — behind a head still turning, so the cones blinked (every mission's opening). The window waits
    // at the sector's edge meanwhile (whole, a little behind his head); past TURN_LAG the rebuild finishes at once —
    // coarse, as a walker's is: a head swinging that fast is a cone in motion, and its exact sector follows over frames
    // once it settles (stale: coarse and he stands). (Exact, the at-once sectors of a turn cost 4–17 ms each: M9's
    // opening, four guards' heads swinging out of their title-card sectors at the first tick, drew a 48–57 ms frame.)
    const mid = (S.a0 + S.a1) / 2, room = (S.a1 - S.a0) / 2 - cone.halfFov, dw = wrapPi(cone.heading - mid);
    if (Math.abs(dw) > room) {
      if (Math.abs(dw) - room > TURN_LAG || room < 0) {
        this._job = null;
        const it = this._buildSteps(enemy, cone, world, grid, gv, reach, true, coarse ? lead : null, turn);
        let r = it.next();
        while (!r.done) r = it.next();
        this._finish(r.value, cone);
        return true;
      }
      u.head.value = mid + Math.sign(dw) * room;
    }
    if (!this._job) this._job = this._buildSteps(enemy, cone, world, grid, gv, reach, coarse, coarse ? lead : null, turn);
    while (!budget.steps || now() < budget.until) { // (at least one step a frame overall: a rebuild always gets on)
      budget.steps = (budget.steps || 0) + 1;
      const r = this._job.next();
      if (r.done) { this._job = null; this._finish(r.value, cone); return true; }
    }
    return false;
  }

  /**
   * A sector rebuild in steps (generator): the fan over the head's whole sweep (+ margin), then its draped mesh into
   * the staging buffer; returns what _finish needs.
   */
  *_buildSteps(enemy, cone, world, grid, gv, reach, coarse, lead = null, turn = 0) {
    // the sector: the head's whole sweep round its centre (body heading + head offset), plus a margin
    // (before the world's first tick — the still world under video mode's title card — a man halted on his beat may
    // start sweeping at that tick: the sector covers his vision's sweep then too, or the cones built on the card were
    // all rebuilt at once in play's first frame, the heads swung out of them: M9's opening, four in one frame)
    const sweeps = enemy.sweepActive || (world?.tick === 0 && !!enemy.vision?.sweep);
    const amp = sweeps ? Math.abs((enemy.sweepAmp ?? enemy.vision?.sweep ?? 0) * (enemy.sweepW ?? 1)) : 0;
    let c = (enemy.heading || 0) + (enemy.headOffset || 0) + (enemy.headCarry || 0);
    c += TAU * Math.round((cone.heading - c) / TAU);
    let a0 = c - cone.halfFov - amp - SECTOR_MARGIN, a1 = c + cone.halfFov + amp + SECTOR_MARGIN;
    a0 = Math.min(a0, cone.heading - cone.halfFov - DEG); a1 = Math.max(a1, cone.heading + cone.halfFov + DEG);
    if (turn > 0) a1 = Math.max(a1, cone.heading + cone.halfFov + TURN_LEAD); else if (turn < 0) a0 = Math.min(a0, cone.heading - cone.halfFov - TURN_LEAD);
    if (a1 - a0 > TAU) { a0 = cone.heading - Math.PI; a1 = a0 + TAU; }
    const fan = yield* coneFanSteps(enemy, grid && (grid.sightRay || grid.castRay) ? grid : null,
      { maxRays: this.cap - 2, world, cache: this._rays || (this._rays = {}), sector: { a0, a1 }, pastEdge: true, ...(coarse ? COARSE : null), apex: lead });
    const buf = this._stage || (this._stage = { a: new Float32Array(3 * 1024), l: new Float32Array(1024), n: 0 });
    buf.n = 0;
    yield* this._meshSteps(fan, world, grid, buf, coarse ? SLICE_COARSE : SLICE);
    return { fan, sector: { x: fan.cone.x, z: fan.cone.z, vy: cone.vy, el: cone.elevated, gv, a0, a1, reach, coarse, turn } };
  }

  /** A finished rebuild: its buffer becomes the shown one. */
  _finish({ fan, sector }, cone) {
    const shown = this._b;
    this._b = this._stage; this._stage = shown || null;
    this._commit();
    this._sector = sector;
    this.group.position.set(cone.x - sector.x, 0, cone.z - sector.z);
    this.fan = fan;
    this.rebuilds++;
    this.rayCount = fan.angles.length;
  }

  /** Draped triangles of a sector fan into buffer `o` (lowVis 1 on the NEAR kind), in steps: one ray pair a step. */
  *_meshSteps(fan, world, grid, o, sliceLen = SLICE) {
    const gs = groundSampler(world);
    // surfaceY follows graded stair flights and ramps smoothly instead of snapping by 0.5 m grid cells
    const el = grid?.surfaceY ? (x, z) => grid.surfaceY(x, z) : (grid?.elevAt ? (x, z) => grid.elevAt(x, z) : null);
    const slice = gs || el ? sliceLen : Infinity; // (sliced to drape the relief and to cut the risers of raised cells/decks finely)
    const C = gs ? fineCircles(world) : null;          // (finer across a crater: its lip, SLICE_FINE)
    const { angles, spans } = fan, ex = fan.cone.x, ez = fan.cone.z;
    const put = (lv, ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz) => {
      grow(o, 18);
      const a = o.a, l = o.l;
      let n = o.n;
      a[n] = ax; a[n + 1] = ay; a[n + 2] = az; a[n + 3] = bx; a[n + 4] = by; a[n + 5] = bz; a[n + 6] = cx; a[n + 7] = cy; a[n + 8] = cz;
      a[n + 9] = cx; a[n + 10] = cy; a[n + 11] = cz; a[n + 12] = bx; a[n + 13] = by; a[n + 14] = bz; a[n + 15] = dx; a[n + 16] = dy; a[n + 17] = dz;
      const v = n / 3;
      for (let q = 0; q < 6; q++) l[v + q] = lv;
      o.n = n + 18;
    };
    // A quad whose corners (or centre — catches concave balcony/cliff/heap corners) span a height discontinuity > RISER_STEP
    // (cliff, roof parapet, balcony edge, bridge/pier/deck side) is subdivided 2×2 in XZ up to depth 2 (~0.25 m); smooth
    // walkable ramps/stairs and slopes subdivide below RISER_STEP and stay continuous, while vertical riser faces are
    // cleanly omitted so the cone lies flat on each level and never drapes curtains down cliffs, bridge sides, or walls.
    const g = gs || (() => 0);
    const hAt = el ? (x, z) => Y + el(x, z) + g(x, z) : (x, z) => Y + g(x, z);
    const bridge = grid?.bridge || null;
    const onBr = bridge ? (x, z) => {
      const i = Math.floor(x / grid.cell), j = Math.floor(z / grid.cell);
      return grid.inBounds(i, j) && bridge[grid.idx(i, j)] !== 0 ? 1 : 0;
    } : null;
    const RISER_STEP = 0.55, BRIDGE_STEP = 0.25;
    const needsSplit = (ax, az, ya, bx, bz, yb, cx, cz, yc, dx, dz, yd, mx, mz, ym) => {
      const dy = Math.max(ya, yb, yc, yd, ym) - Math.min(ya, yb, yc, yd, ym);
      if (dy > RISER_STEP) return true;
      if (onBr && dy > BRIDGE_STEP) {
        const b0 = onBr(ax, az);
        if (onBr(bx, bz) !== b0 || onBr(cx, cz) !== b0 || onBr(dx, dz) !== b0 || onBr(mx, mz) !== b0) return true;
      }
      return false;
    };
    const riser2D = (lv, ax, az, ya, bx, bz, yb, cx, cz, yc, dx, dz, yd, depth) => {
      const mx = (ax + bx + cx + dx) * 0.25, mz = (az + bz + cz + dz) * 0.25, ym = hAt(mx, mz);
      if (!needsSplit(ax, az, ya, bx, bz, yb, cx, cz, yc, dx, dz, yd, mx, mz, ym)) {
        put(lv, ax, ya, az, bx, yb, bz, cx, yc, cz, dx, yd, dz); return;
      }
      if (depth >= 2) return;
      const abx = (ax + bx) * 0.5, abz = (az + bz) * 0.5, yab = hAt(abx, abz);
      const cdx = (cx + dx) * 0.5, cdz = (cz + dz) * 0.5, ycd = hAt(cdx, cdz);
      const acx = (ax + cx) * 0.5, acz = (az + cz) * 0.5, yac = hAt(acx, acz);
      const bdx = (bx + dx) * 0.5, bdz = (bz + dz) * 0.5, ybd = hAt(bdx, bdz);
      const nd = depth + 1;
      riser2D(lv, ax, az, ya, abx, abz, yab, acx, acz, yac, mx, mz, ym, nd);
      riser2D(lv, abx, abz, yab, bx, bz, yb, mx, mz, ym, bdx, bdz, ybd, nd);
      riser2D(lv, acx, acz, yac, mx, mz, ym, cx, cz, yc, cdx, cdz, ycd, nd);
      riser2D(lv, mx, mz, ym, bdx, bdz, ybd, cdx, cdz, ycd, dx, dz, yd, nd);
    };
    const hasRelief = !!(el || gs);
    for (let r = 0; r + 1 < angles.length; r++) {
      const ca = Math.cos(angles[r]), sa = Math.sin(angles[r]), cb = Math.cos(angles[r + 1]), sb = Math.sin(angles[r + 1]);
      // pairSpans(spans[r], spans[r + 1], quad) and put() written out: the same quads in the same order, the same
      // floats in the buffer — a closure per ray pair and a dozen numbers boxed per quad were the cone rebuilds' garbage
      const SA = spans[r], SB = spans[r + 1];
      for (let i = 0; i < SA.length; i++) {
        const sa0 = SA[i];
        let hits = 0;
        for (let j = 0; j < SB.length; j++) { const b = SB[j]; if (b.k === sa0.k && b.r1 > sa0.r0 && b.r0 < sa0.r1) hits++; }
        for (let j = 0; j < SB.length; j++) {
          const b = SB[j];
          if (!(b.k === sa0.k && b.r1 > sa0.r0 && b.r0 < sa0.r1)) continue;
          let back = 0;
          for (let c = 0; c < SA.length; c++) { const cc = SA[c]; if (cc.k === b.k && cc.r1 > b.r0 && cc.r0 < b.r1) back++; }
          let r0a, r1a, r0b, r1b;
          if (hits === 1 && back === 1) { r0a = sa0.r0; r1a = sa0.r1; r0b = b.r0; r1b = b.r1; } else { const lo = Math.max(sa0.r0, b.r0), hi = Math.min(sa0.r1, b.r1); r0a = lo; r1a = hi; r0b = lo; r1b = hi; }
          const lv = sa0.k === NEAR ? 1 : 0;
          const fineHere = C && (segNearCircles(C, ex + ca * r0a, ez + sa * r0a, ex + ca * r1a, ez + sa * r1a) || segNearCircles(C, ex + cb * r0b, ez + sb * r0b, ex + cb * r1b, ez + sb * r1b));
          // Fixed distances on each shared ray. Dividing both sides of a
          // wedge by its longer side's slice count gave the next wedge a
          // different height profile on the SAME ray (cracks at kerbs).
          const pitch = fineHere ? Math.min(slice, SLICE_FINE) : slice;
          const m = Math.max(1, Math.min(fineHere ? 256 : 64, Math.ceil(Math.max(r1a - r0a, r1b - r0b) / pitch)));
          // corners carried from one slice to the next: each ground height is looked up once
          let Ax = ex + ca * r0a, Az = ez + sa * r0a, Bx = ex + cb * r0b, Bz = ez + sb * r0b;
          let yA = hAt(Ax, Az), yB = hAt(Bx, Bz);
          for (let q = 1; q <= m; q++) {
            const ra = q === m ? r1a : Math.min(r1a, r0a + q * pitch);
            const rb = q === m ? r1b : Math.min(r1b, r0b + q * pitch);
            const Cx = ex + ca * ra, Cz = ez + sa * ra, Dx = ex + cb * rb, Dz = ez + sb * rb;
            const yC = hAt(Cx, Cz), yD = hAt(Dx, Dz);
            if (hasRelief) {
              const mx = (Ax + Bx + Cx + Dx) * 0.25, mz = (Az + Bz + Cz + Dz) * 0.25, yM = hAt(mx, mz);
              if (needsSplit(Ax, Az, yA, Bx, Bz, yB, Cx, Cz, yC, Dx, Dz, yD, mx, mz, yM)) {
                riser2D(lv, Ax, Az, yA, Bx, Bz, yB, Cx, Cz, yC, Dx, Dz, yD, 0);
                Ax = Cx; Az = Cz; Bx = Dx; Bz = Dz; yA = yC; yB = yD;
                continue;
              }
            }
            { // put(lv, A, B, C, D)
              grow(o, 18);
              const a = o.a, l = o.l, n = o.n;
              a[n] = Ax; a[n + 1] = yA; a[n + 2] = Az; a[n + 3] = Bx; a[n + 4] = yB; a[n + 5] = Bz; a[n + 6] = Cx; a[n + 7] = yC; a[n + 8] = Cz;
              a[n + 9] = Cx; a[n + 10] = yC; a[n + 11] = Cz; a[n + 12] = Bx; a[n + 13] = yB; a[n + 14] = Bz; a[n + 15] = Dx; a[n + 16] = yD; a[n + 17] = Dz;
              const v = n / 3;
              for (let w = 0; w < 6; w++) l[v + w] = lv;
              o.n = n + 18;
            }
            Ax = Cx; Az = Cz; Bx = Dx; Bz = Dz; yA = yC; yB = yD;
          }
        }
      }
      yield;
    }
  }

  /** Hand the buffers to the geometry (attributes re-made when they grew). */
  _commit() {
    const o = this._b, geo = this.geo;
    let pa = geo.attributes.position, la = geo.attributes.lowVis;
    if (pa.array.length < o.a.length) {
      pa = new THREE.BufferAttribute(new Float32Array(o.a.length), 3); geo.setAttribute('position', pa);
      la = new THREE.BufferAttribute(new Float32Array(o.a.length / 3), 1); geo.setAttribute('lowVis', la);
    }
    pa.array.set(o.a.subarray(0, o.n)); la.array.set(o.l.subarray(0, o.n / 3));
    pa.needsUpdate = la.needsUpdate = true;
    geo.setDrawRange(0, o.n / 3);
    // (the bounding sphere three sorts the cone by — it does even with culling off — from the drawn corners only: left
    // null, three recomputed it over the whole grown buffer, padding included, boxing a double per coordinate:
    // megabytes of garbage per rebuild, a cone rebuilt every few frames — the GC pauses of video mode)
    const a = o.a, n = o.n;
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < n; i += 3) {
      const x = a[i], y = a[i + 1], z = a[i + 2];
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z;
    }
    const bs = geo.boundingSphere || (geo.boundingSphere = new THREE.Sphere());
    // (the same corners' box, kept for VisionCones' look at the view: what this sector can show, exactly)
    const bb = this._bounds || (this._bounds = { x0: 0, y0: 0, z0: 0, x1: 0, y1: 0, z1: 0 });
    if (n < 3) { bb.x0 = bb.y0 = bb.z0 = 1; bb.x1 = bb.y1 = bb.z1 = 0; bs.center.set(0, 0, 0); bs.radius = 0; return; }
    bb.x0 = x0; bb.y0 = y0; bb.z0 = z0; bb.x1 = x1; bb.y1 = y1; bb.z1 = z1;
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, cz = (z0 + z1) / 2;
    let r2 = 0;
    for (let i = 0; i < n; i += 3) { const dx = a[i] - cx, dy = a[i + 1] - cy, dz = a[i + 2] - cz, d2 = dx * dx + dy * dy + dz * dz; if (d2 > r2) r2 = d2; }
    bs.center.set(cx, cy, cz); bs.radius = Math.sqrt(r2);
  }

  /**
   * The window the shader was last told to draw (the uniforms of the last update: the head's apex, heading ± halfFov,
   * near / far) — what is on the screen, whatever the guard has done since. Tests: the drawn cone == his cone.
   * @returns {{x:number, z:number, heading:number, halfFov:number, near:number, far:number}}
   */
  drawnWindow() {
    const u = this._u;
    return { x: u.apex.value.x, z: u.apex.value.y, heading: u.head.value, halfFov: u.half.value, near: u.near.value, far: u.far.value };
  }

  /**
   * What the cone shader draws at (x, z) this frame: 'near' (dark: a crawler is seen too), 'far' (light: only a
   * standing man) or null — the sector's triangles (moved with the group) under the head's window and near / far.
   * The JS twin of coneMaterial's fragment test (tests: drawn cone == detection).
   * @returns {'near'|'far'|null}
   */
  drawnAt(x, z) {
    const c = this._cone, o = this._b;
    if (!c || !o) return null;
    const dx = x - c.x, dz = z - c.z, d = Math.hypot(dx, dz);
    let a = Math.atan2(dz, dx) - this._u.head.value; // (the shader's window: his head, or the sector's edge while it waits)
    a -= TAU * Math.floor((a + Math.PI) / TAU);
    if (d > c.far || (d > 1e-4 && Math.abs(a) > c.halfFov)) return null;
    const px = x - this.group.position.x, pz = z - this.group.position.z;
    const A = o.a;
    let hit = -1;
    for (let t = 0; t < o.n; t += 9) {
      const x0 = A[t], z0 = A[t + 2], x1 = A[t + 3], z1 = A[t + 5], x2 = A[t + 6], z2 = A[t + 8];
      // Sub-mm cuts at a tower foot can round all three corners to
      // one point. Such a point would pass every half-plane test below.
      if (x0 === x1 && x1 === x2 && z0 === z1 && z1 === z2) continue;
      const d0 = (px - x1) * (z0 - z1) - (x0 - x1) * (pz - z1), d1 = (px - x2) * (z1 - z2) - (x1 - x2) * (pz - z2), d2 = (px - x0) * (z2 - z0) - (x2 - x0) * (pz - z0);
      if (((d0 < 0) || (d1 < 0) || (d2 < 0)) && ((d0 > 0) || (d1 > 0) || (d2 > 0))) continue;
      hit = Math.max(hit, o.l[t / 3]);
      if (hit >= 1) break;
    }
    if (hit < 0) return null;
    return hit >= 1 && d <= c.near ? 'near' : 'far';
  }

  /** Flat BEL palette (or alertTint colours), 50% alpha; 75% while the spotter highlight is on. */
  _setColor(enemy) {
    const tint = this.opts.alertTint ?? CONFIG.stealth.alertTint;
    const lvl = Math.max(0, Math.min(2, enemy.alertLevel | 0));
    const mission = this.world?.mission ?? enemy.world?.mission;
    const pal = this.opts.palette || mission?.coneColors || 'green';
    const night = mission?.lighting?.lut === 'night';
    const key = `${pal}|${night}|${tint ? lvl : 0}|${this.highlight}`;
    if (key === this._colorKey) return;
    this._colorKey = key;
    const c = paletteColors(pal);
    let near = c.near, far = c.far;
    if (tint && lvl > 0) {
      const t = new THREE.Color(CONFIG.stealth.alertTintColors[lvl]).getHex();
      near = t;
      far = new THREE.Color(t).multiplyScalar(0.55).getHex();
    }
    // Night exposure lifts an unlit decal well above the street. Lower
    // linear radiance on both bands together, preserving hue and opacity.
    const scale = night ? 0.36 : 1;
    this.nearMesh.material.color.setHex(near).multiplyScalar(scale);
    this.farMesh.material.color.setHex(far).multiplyScalar(scale);
    const a = this.highlight ? CONFIG.stealth.spotterHighlight.alpha : CONFIG.stealth.coneAlpha;
    this.nearMesh.material.opacity = this.farMesh.material.opacity = a;
  }

  dispose() {
    this.nearGeo.dispose(); this.farGeo.dispose();
    // the last cone put away keeps its materials until the next one is: three frees a program once no material uses
    // it, and every cone shown after a moment with none (video mode's per-step cones) compiled its two programs again
    const old = KEPT_CONE;
    KEPT_CONE = [this.nearMesh.material, this.farMesh.material];
    if (old) for (const m of old) m.dispose();
    this.group.removeFromParent();
  }
}
let KEPT_CONE = null;

/** VisionCones: the cones kept put away (hidden, built) at most. */
const PARKED_MAX = 8;
/** VisionCones: ms a frame for the first builds of the cones shown only because video mode forces them. */
const FIRST_BUDGET_MS = 3;

const _fr = new THREE.Frustum(), _frM = new THREE.Matrix4(), _box = new THREE.Box3();
/**
 * Metres past the view's edge a cone still counts as in view (VisionCones.update): the sector a cone is about to show is
 * built (or kept built) this far ahead of the screen edge — the camera pans 30 m/s ÷ zoom, 0.5 m a frame at 1× — so a
 * cone scrolling into view is there before its first pixel; also covers an explosion's camera shake (< 1 m).
 */
const VIEW_PAD = 6;
/** The same, for a sector already built: what it shows is its drawn corners' box (only the shake's slack). */
const DRAWN_PAD = 1;
/** Relief slack (m) round the ground samples under a cone that is not built yet: below / above (raised cells, rooftops). */
const RELIEF_LO = 1, RELIEF_HI = 4;
const HALF_PI = Math.PI / 2;

/**
 * The view frustum of `camera` as its pose stands now. (Its world matrices are brought up to date here: Game passes the
 * rig's view camera, set this frame by CameraRig.update — not renderer.camera, the draw-time copy of it, a frame behind.)
 */
function viewFrustum(camera) {
  if (!camera?.projectionMatrix) return null;
  camera.updateMatrixWorld();
  return _fr.setFromProjectionMatrix(_frM.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem, camera.reversedDepth);
}

/** Is the box (x0..x1, y0..y1, z0..z1), `pad` m wider in x and z, in view `fr`? */
function boxInView(fr, x0, y0, z0, x1, y1, z1, pad) {
  _box.min.set(x0 - pad, y0, z0 - pad); _box.max.set(x1 + pad, y1, z1 + pad);
  return fr.intersectsBox(_box);
}

// (scratch of fanInView / fanRelief: no closure or box made per cone per frame)
let _gx0 = 0, _gx1 = 0, _gz0 = 0, _gz1 = 0, _gy0 = 0, _gy1 = 0;
/** Grow the scratch box (_gx0.._gz1) by the point at angle `a`, `r` m from (x, z). */
function growFan(x, z, a, r) {
  const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
  if (px < _gx0) _gx0 = px; if (px > _gx1) _gx1 = px; if (pz < _gz0) _gz0 = pz; if (pz > _gz1) _gz1 = pz;
}
/**
 * Could the circular sector from (x, z) over the absolute angles a0..a1 out to `r` — its exact bounding box (the apex,
 * both edges' ends and every axis extreme the arc passes through), `pad` m wider — and heights lo..hi be in view `fr`?
 */
function fanInView(fr, x, z, a0, a1, r, lo, hi, pad) {
  if (a1 - a0 > TAU) a1 = a0 + TAU;
  _gx0 = _gx1 = x; _gz0 = _gz1 = z;
  growFan(x, z, a0, r); growFan(x, z, a1, r);
  for (let k = Math.ceil(a0 / HALF_PI); k * HALF_PI < a1; k++) growFan(x, z, k * HALF_PI, r);
  return boxInView(fr, _gx0, lo, _gz0, _gx1, hi, _gz1, pad);
}

/** Widen the scratch heights (_gy0, _gy1) by the drawn height of the ground at (x, z): the cone's own (Y + raised cell + terrain). */
function reliefAt(gs, grid, x, z) {
  const y = Y + (grid ? (grid.surfaceY ? grid.surfaceY(x, z) : grid.elevAt(x, z)) : 0) + (gs ? gs(x, z) : 0);
  if (y < _gy0) _gy0 = y; if (y > _gy1) _gy1 = y;
}
/**
 * The heights (m) a fan not built yet can be drawn at: the ground (and raised cells) sampled at its apex and along two
 * arcs, and the guard's own, with RELIEF_LO / RELIEF_HI slack, left in _gy0 / _gy1.
 */
function fanRelief(e, world, a0, a1, r) {
  _gy0 = _gy1 = e.y || 0;
  const gs = groundSampler(world), grid = world?.grid?.elevAt ? world.grid : null;
  if (gs || grid) {
    reliefAt(gs, grid, e.x, e.z);
    for (let q = 0; q <= 4; q++) {
      const a = a0 + ((a1 - a0) * q) / 4, ca = Math.cos(a), sa = Math.sin(a);
      reliefAt(gs, grid, e.x + ca * r * 0.5, e.z + sa * r * 0.5); reliefAt(gs, grid, e.x + ca * r, e.z + sa * r);
    }
  }
  _gy0 -= RELIEF_LO; _gy1 += RELIEF_HI;
}

/**
 * Could cone `c` of `e` show in view `fr`? Either through what is drawn now (its sector's corners, where the group
 * rides) or through what it would draw once refreshed (his cone NOW — worked out here from the guard as he stands: a
 * skipped cone's own copy of it is as old as its last refresh — over its whole reach, VIEW_PAD m ahead of the screen).
 */
function coneInView(fr, e, c) {
  const B = c._bounds, p = c.group.position;
  if (B && B.x0 <= B.x1 && boxInView(fr, B.x0 + p.x, B.y0, B.z0 + p.z, B.x1 + p.x, B.y1, B.z1 + p.z, DRAWN_PAD)) return true;
  const v = e.vision;
  if (!v) return !B;
  const theta = headTheta(e, e.world?.time ?? c.world?.time ?? 0), a = v.far ?? v.range ?? 0;
  const far = v.elliptical ? ellipseFar(a, theta, v.ellipseRatio) : a, r = Math.max(far, a);
  const h = e.heading + theta, hw = v.fov / 2 + SECTOR_MARGIN, a0 = h - hw, a1 = h + hw;
  fanRelief(e, e.world || c.world, a0, a1, r);
  return fanInView(fr, e.x, e.z, a0, a1, r, _gy0, _gy1, VIEW_PAD);
}

/**
 * Keeps the shown cone(s) in `scene` (Renderer.decalScene). BEL shows ONE cone at a time
 * (CONFIG.stealth.multiCone): turning a cone on (enemy.coneVisible = true, the eye button / click) hides the
 * previously shown one. `?debug=cones` (or `showAll`) shows every cone (Shift+V cheat).
 * Spotter highlight: 'enemy:spotted' (CHALLENGE / COMBAT entry) or 'enemy:noise-turn' (a lure turns a
 * post-holder) makes that enemy's cone the shown one at 75%
 * alpha for 1 s. Probe marker: setProbe(x, z[, enemy]) drops the red 0.6 m ring; the first enemy whose cone (standing
 * test) contains it gets its cone shown and the ring pulses; each marker triggers once; clearProbe().
 */
export class VisionCones {
  constructor(world, scene, opts = {}) {
    this.world = world;
    this.scene = scene;
    this.opts = opts;
    /** @type {Map<any, VisionCone>} the shown cones */
    this.cones = new Map();
    /**
     * Cones put away (hidden, not disposed), most recently first out: a guard shown again soon — video mode cutting back
     * and forth between steps, the player toggling between two guards — gets his built sector (and its ray cache) back
     * instead of a whole build in that frame. At most PARKED_MAX; a dead or removed guard's goes at once.
     * @type {Map<any, VisionCone>}
     */
    this.parked = new Map();
    /** Enemies whose cone is shown, oldest first. */
    this.shown = [];
    let dbg = false;
    try { dbg = typeof location !== 'undefined' && new URLSearchParams(location.search).get('debug') === 'cones'; } catch { dbg = false; }
    this.showAll = opts.showAll ?? dbg;
    /** Extra cones on show (debug video mode: the guards that matter to the step), or null. Drawing only. */
    this.forced = null;
    /** A forced cone's first build is spread over frames (hidden until built); false: at once (the load's warm-up frame). */
    this.deferForced = true;
    this.highlightUntil = new Map();
    this.probe = null;
    const offs = [
      world?.events?.on?.('enemy:spotted', ({ enemy }) => this.spotted(enemy)),
      // a post-holder swung round by a lure: show his cone turning (replay round 3, M3 bunker gunner)
      world?.events?.on?.('enemy:noise-turn', ({ enemy }) => this.spotted(enemy)),
    ].filter(Boolean);
    this._off = offs.length ? () => offs.forEach((f) => f()) : null;
  }

  /** §4.2 spotter highlight: show this enemy's cone at 75% alpha for 1 s. */
  spotted(enemy) {
    if (!enemy || !enemy.vision || !this.world.enemies?.includes?.(enemy)) return; // vehicle sightings: no foot cone
    enemy.coneVisible = true;
    this._promote(enemy);
    this.highlightUntil.set(enemy, (this.world.time ?? 0) + CONFIG.stealth.spotterHighlight.dur);
  }

  _promote(e) {
    const i = this.shown.indexOf(e);
    if (i >= 0) this.shown.splice(i, 1);
    this.shown.push(e);
    const max = Math.max(1, this.opts.multiCone ?? CONFIG.stealth.multiCone);
    while (this.shown.length > max) this.shown.shift().coneVisible = false;
  }

  /**
   * Drop the red probe marker at (x, z) (Shift+click on the ground). `enemy`: the cone the caller already found covering
   * the point and showed (Game.probe) — the marker is then triggered at once, so a later frame never re-shows a cone the
   * player has hidden since (eye tool, click) as a "late" trigger.
   */
  setProbe(x, z, enemy = null) {
    this.clearProbe();
    const r = CONFIG.stealth.probeRing / 2;
    const geo = new THREE.RingGeometry(r - 0.07, r, 32);
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xff2020, transparent: true, opacity: 0.95, depthWrite: false, toneMapped: false }));
    mesh.position.set(x, Y + 0.01, z);
    mesh.renderOrder = 6;
    this.scene?.add(mesh);
    this.probe = { x, z, mesh, triggered: !!enemy, enemy: enemy || null, t0: enemy ? (this.world.time ?? 0) : 0 };
    if (enemy) this._promote(enemy);
    return this.probe;
  }

  clearProbe() {
    if (!this.probe) return;
    this.probe.mesh.geometry.dispose();
    this.probe.mesh.material.dispose();
    this.probe.mesh.removeFromParent();
    this.probe = null;
  }

  _updateProbe() {
    const p = this.probe;
    if (!p) return;
    const now = this.world.time ?? 0;
    if (!p.triggered) {
      const e = probeCone(this.world, p.x, p.z);
      if (e) { p.triggered = true; p.enemy = e; p.t0 = now; e.coneVisible = true; this._promote(e); }
    }
    p.mesh.scale.setScalar(p.triggered ? 1 + 0.3 * Math.abs(Math.sin((now - p.t0) * 5)) : 1);
  }

  /**
   * Per-frame refresh (call from Game.render). `camera` (the frame's one view, as the rig set it this frame; none: every
   * cone): a shown cone that can show nowhere in it — neither its built sector as drawn, nor the cone his guard would
   * draw once refreshed (his cone as he stands now, over its whole reach, VIEW_PAD m beyond the screen's edge) — is left as
   * it is: no sector rebuilt for a cone off the screen (video mode shows the step's guards' cones wherever they walk:
   * M11's yard patrol, four walkers rebuilt every frame or two at 4×, ~1.7 ms a frame, while the camera was on the Sapper
   * elsewhere). A cone that can show is refreshed as ever, in the same call — before the frame draws it.
   */
  update(camera = null) {
    const w = this.world;
    for (const e of w.enemies) if (e.coneVisible && !this.shown.includes(e)) this._promote(e);
    this.shown = this.shown.filter((e) => e.coneVisible && w.enemies.includes(e));
    this._updateProbe();
    const t = w.time ?? 0;
    const shown = [];
    const live = (e) => e.alive !== false && !e.removed && e.state !== 'dead' && !!e.vision && !e.incapacitated;
    for (const e of w.enemies) {
      const own = e.coneVisible || this.showAll; // (the player's cone, a spotter's: built whole at once, as ever)
      const show = (own || !!this.forced?.has(e)) && live(e);
      let cone = this.cones.get(e);
      if (show) {
        if (!cone && (cone = this.parked.get(e))) { this.parked.delete(e); this.cones.set(e, cone); cone._unparked = true; }
        if (!cone) { cone = new VisionCone(e, w, this.opts); this.cones.set(e, cone); this.scene.add(cone.group); }
        cone.highlight = (this.highlightUntil.get(e) ?? -1) > t;
        shown.push([e, cone, !own]);
      } else if (cone) {
        this.cones.delete(e);
        if (live(e)) this._park(e, cone); else cone.dispose();
      }
    }
    // one frame budget (CONFIG.stealth.coneBudgetMs) for the sector rebuilds of the cones already built, taken round
    // robin from a different cone each frame: a rebuild is spread over frames instead of a hitch. A cone's first build
    // is whole, at once — but for a cone shown only because video mode forces it (VisionCones.forced): those share a
    // FIRST_BUDGET_MS budget a frame, each hidden until built (a cut to a step that shows three new guards built their
    // ~10 ms sectors in one frame: the 45 ms frame of M3's walkthrough at t≈905)
    const budget = { until: now() + (this.opts.budgetMs ?? CONFIG.stealth.coneBudgetMs ?? 0.5), steps: 0 };
    const first = { until: now() + (this.opts.firstBudgetMs ?? FIRST_BUDGET_MS), steps: 0 };
    const n = shown.length, r0 = n ? (this._rr = ((this._rr ?? -1) + 1) % n) : 0;
    const fr = camera ? viewFrustum(camera) : null;
    for (let k = 0; k < n; k++) {
      const [e, cone, defer] = shown[(r0 + k) % n];
      if (fr && !coneInView(fr, e, cone)) continue;
      cone.update(e, budget, defer && this.deferForced ? first : null);
    }
    for (const [e, cone] of this.cones) if (!w.enemies.includes(e)) { cone.dispose(); this.cones.delete(e); }
    for (const [e, cone] of this.parked) if (!live(e) || !w.enemies.includes(e)) { cone.dispose(); this.parked.delete(e); }
  }

  /** Put a cone away (hidden, its sector kept: see `parked`); the oldest beyond PARKED_MAX is disposed. */
  _park(e, cone) {
    cone._job = null;
    cone.group.visible = false;
    this.parked.delete(e);
    this.parked.set(e, cone);
    while (this.parked.size > PARKED_MAX) {
      const [old, c] = this.parked.entries().next().value;
      this.parked.delete(old);
      c.dispose();
    }
  }

  dispose() {
    this._off?.();
    this.clearProbe();
    for (const c of this.cones.values()) c.dispose();
    this.cones.clear();
    for (const c of this.parked.values()) c.dispose();
    this.parked.clear();
  }
}

export default VisionCones;
