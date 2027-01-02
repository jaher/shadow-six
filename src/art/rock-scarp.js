/**
 * Natural rock faces for the non-snow theatres (cliffs lane r1, user 2026-12-04: "There are very unrealistic cliffs on
 * some levels, fix those too"; art rule: irregular over smooth — no flat extruded walls, no polygonal scarps).
 *
 * One relief model for every rock face the maps draw from a mission outline:
 *  - joint blocks: the face split along its run into blocks 1.2–3.5 m wide (wider on a tall face), each set back on
 *    its own and leaning a little, an open vertical joint between neighbours (the shadow lines a jointed sandstone or
 *    granite face reads by);
 *  - beds: courses 0.35–1.2 m thick with their own hardness, the soft ones weathered back in a rounded notch, the hard
 *    ones standing proud as ledges; their partings wander and dip a little (never ruler-straight);
 *  - gullies every 9–20 m: a V/U channel cut back into the face, deepest high up, with a fan of fallen stone at its
 *    foot;
 *  - buttresses: a broad 10–40 m undulation of the whole face, so a long straight run of the outline does not read as
 *    one plane;
 *  - fine roughness on all of it.
 * What gameplay measures stays put: a face never comes forward of where it may stand within `footSafe` m of its foot
 * (a man walking at the foot never meets rock that was not there), and a walkable top keeps its outline and height
 * exactly (its rim only ever stands forward of the line, as a broken caprock lip).
 *
 * terrainScarp (the mission scripts' raised levels and rock spits: M8 plateau, M10 shelf, M11 levels / rocks, M14 ridge
 * / spits) replaces kit-terrain.js terrainPrism's extruded walls with such a face, a walkable top at exactly `h`, a
 * broken rim lip, a scree apron and fallen blocks at the foot. dressing.js buildCliff draws its massif's face with the
 * same relief (rockReliefAt) on the maps without snow. Snow theatres keep the old meshes untouched (snow is frozen).
 *
 * r2 (verify of r1: tops terraced and smeared, long load tasks): the strata live on the face only; a top is the legacy
 * top's gentle rolling sheet in the massif's own rock and material (art/rock-cap.js: constrained Delaunay over the rim,
 * no slivers; a steep triangle textured from the side), the banked sand at a scarp's foot is the map's own ground. The
 * heavy builds are sliced jobs (engine/slice.js): the massifs built ahead in the map build (prepareNaturalCliffG), the
 * scarps a slice at a time in the missions' visuals (terrainScarpG); the face program is linked on its own tasks
 * before the first warm-up frame (game.js _warmRockFaces).
 * @module art/rock-scarp
 */
import * as THREE from 'three';
import { dressingMaterial, fbm, rng, seedOf, boulderGeometry } from './dressing.js';
import { antiTile } from './anti-tiling.js';
import { scopedMemo } from '../engine/scoped-assets.js';
import { setGameplayGeometry } from '../engine/gameplay-geometry.js';
import { runSync, due } from '../engine/slice.js';
import { capSheetG, steepUV } from './rock-cap.js';
import { desertSurface } from './terrain/desert.js';

const HAS_DOM = typeof document !== 'undefined';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** An empty stand-in geometry (what gameplay measures of a purely decorative mesh: nothing). */
export function emptyGameplay() {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(0), 3));
  g.setIndex([]);
  return g;
}

/**
 * The relief of a face `L` m long (its run, arc length s) and `H` m tall.
 * @param {number} seed @param {number} L @param {number} H
 * @param {{k?: number, gullies?: boolean, closed?: boolean}} [o] k: scale (default from H)
 * @returns {{at: (s: number, y: number) => {d: number, crack: number, bed: number, tone: number}, rimLip: (s: number) => number, blocks: number[], gullies: object[], beds: object[], k: number}}
 */
export function rockRelief(seed, L, H, o = {}) {
  const R = rng(seed >>> 0 || 1);
  const k = o.k ?? clamp(H / 4, 0.35, 2.2), kb = Math.sqrt(k), blockK = o.blockK ?? 1;
  // beds up the face
  const beds = [];
  for (let y = -1.6; y < H + 1.5;) {
    const t = (0.35 + R() * 0.85) * Math.min(1.4, kb);
    beds.push({ y0: y, t, hard: R(), tone: R() - 0.5 });
    y += t;
  }
  // bed packages (1–3 up the face, split at partings): the joints of one package are its own, offset from the next
  // one's, but for the master joints that run through the whole face
  const cuts = [];
  if (H > 2.6) { const n = H > 7 ? 2 : 1; for (let i = 0; i < n; i++) { const yy = H * ((i + 1) / (n + 1)) + (R() - 0.5) * 0.25 * H; const b = beds.reduce((m, q) => (Math.abs(q.y0 - yy) < Math.abs(m - yy) ? q.y0 : m), beds[0].y0); if (b > 0.8 && b < H - 0.8 && !cuts.includes(b)) cuts.push(b); } }
  cuts.sort((a, b) => a - b);
  const master = [];
  for (let s = (3 + R() * 9) * kb; s < L - 2;) { master.push(s); s += (7 + R() * 14) * kb * blockK; }
  const packs = [];
  for (let pi = 0; pi <= cuts.length; pi++) {
    const y0 = pi === 0 ? -Infinity : cuts[pi - 1], y1 = pi === cuts.length ? Infinity : cuts[pi];
    const bl = [0];
    let mi = 0;
    for (let s = 0; s < L;) {
      let w = (1.5 + R() * 3.4) * kb * (R() < 0.18 ? 1.7 : 1) * blockK;
      // snap to a master joint passing within the block
      while (mi < master.length && master[mi] <= s) mi++;
      if (mi < master.length && master[mi] < s + w * 1.3) { w = master[mi] - s; mi++; }
      s = Math.min(L, s + Math.max(0.6 * kb, w));
      if (L - s < 0.8 * kb) s = L;
      bl.push(s);
    }
    const n = bl.length;
    packs.push({ y0, y1, blocks: bl,
      set: Array.from({ length: n }, () => -(R() ** 1.3) * 0.5 * kb),
      fwd: Array.from({ length: n }, () => (R() - 0.35) * 0.7 * kb),   // the upper face's own offset (a caprock nose or a bay)
      lean: Array.from({ length: n }, () => (R() - 0.5) * 0.3 * kb),
      jd: bl.map((b) => (master.some((m) => Math.abs(m - b) < 1e-6) ? 0.75 + 0.25 * R() : 0.12 + 0.4 * R() ** 1.5)),   // how open each joint is (the master joints wide)
      tone: Array.from({ length: n }, () => R() - 0.5),
      lip: Array.from({ length: n }, () => R()),
      drop: Array.from({ length: n }, () => R()) });
  }
  const top = packs[packs.length - 1];
  const dip = (R() - 0.5) * 0.025;
  // gullies
  const gullies = [];
  if (o.gullies !== false && L > 12) {
    for (let s = (4 + R() * 8) * kb; s < L - 3;) {
      gullies.push({ s, w: (1.4 + R() * 1.8) * kb, d: (0.45 + R() * 0.65) * kb, top: 0.45 + R() * 0.45 });
      s += (9 + R() * 11) * kb;
    }
  }
  const sd = seed & 0xffff, bedK = o.bedK ?? 1, jw = 0.14 * kb;
  // noise along a closed run is read on a circle of the run's length (no seam where the run closes on itself: a step
  // there drew a black slit down the whole face)
  const RC = L / (2 * Math.PI);
  const nAt = (s, f, y, z0, sd2, oct) => (o.closed ? fbm(RC * Math.cos(s / RC) * f + z0, y, RC * Math.sin(s / RC) * f, sd2, oct) : fbm(s * f + z0, y, z0, sd2, oct));
  const dipAt = (s) => (o.closed ? dip * RC * Math.sin(s / RC) : dip * s);
  const idxOf = (arr, v, key) => { let a = 0, b = arr.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if ((key ? arr[m][key] : arr[m]) <= v) a = m; else b = m; } return a; };
  const packOf = (y) => { for (let i = 0; i < packs.length; i++) if (y < packs[i].y1) return packs[i]; return top; };
  const wrapDist = (a, b) => { const d = Math.abs(a - b); return o.closed ? Math.min(d, L - d) : d; };
  function at(s, y) {
    const warp = 0.13 * nAt(s, 0.11, 0.3, 1.7, sd + 3, 2) * kb + dipAt(s);
    const P = packOf(y + warp), bl = P.blocks;
    const bi = idxOf(bl, s), s0 = bl[bi], s1 = bl[bi + 1] ?? L;
    const into = Math.min(s - s0, s1 - s);
    // the parting wanders, dips, and steps a few cm at each joint
    const yw = y + warp + 0.05 * P.tone[bi];
    const bj = idxOf(beds, yw, 'y0'), bed = beds[bj], tb = clamp((yw - bed.y0) / bed.t, 0, 1);
    // block set-back and lean (y relative to the face height)
    let d = P.set[bi] + P.lean[bi] * (y / Math.max(1, H) - 0.5) + P.fwd[bi] * sstep(0.45 * H, 0.75 * H, y);
    // the open joint (a V notch), each as open as its own
    let crack = 0;
    // (its width comes and goes up the face, and it wanders a few cm: no ruler-straight slit down the whole face)
    const near = into === s - s0 ? bi : bi + 1;
    const jo = (P.jd[near] ?? 0.5) * (0.35 + 0.65 * sstep(-0.35, 0.35, fbm(y * 0.45, near * 1.7, 0.3, sd + 29, 2)));
    const intoW = Math.max(0, into + 0.05 * kb * fbm(y * 0.9, near * 2.3, 1.1, sd + 31, 2));
    if (intoW < jw && near > 0 && near < bl.length - 1) { crack = 0.8 * (1 - intoW / jw) * jo; d -= 0.36 * kb * jo * (1 - intoW / jw) ** 1.5; }
    // bedding: a soft bed weathers back in a rounded notch, a hard one stands proud with a squared nose
    const soft = 1 - bed.hard;
    d -= (0.08 + 0.34 * soft * soft) * kb * bedK * Math.sin(Math.PI * tb) ** (0.6 + soft);
    d += 0.07 * bed.hard * kb * bedK * sstep(0.55, 0.9, tb);
    // the bed partings themselves: a thin dark groove
    const part = Math.min(tb, 1 - tb) * bed.t;
    if (part < 0.05) { d -= 0.05 * kb * bedK * (1 - part / 0.05); crack = Math.max(crack, 0.6 * bedK * (1 - part / 0.05)); }
    // buttresses: the broad undulation of the face
    d += 0.42 * kb * nAt(s, 0.045, 0.7, 3.1, sd + 11, 3);
    // gullies
    let gully = 0;
    for (const g of gullies) {
      const u = wrapDist(s, g.s) / (g.w / 2);
      if (u >= 1) continue;
      const prof = (1 - u * u) ** 0.8, hy = clamp(y / Math.max(1, H), 0, 1);
      gully = Math.max(gully, prof * (g.top + (1 - g.top) * hy));
      d -= g.d * prof * (g.top + (1 - g.top) * hy);
    }
    // fine roughness
    d += 0.06 * kb * nAt(s, 1.3, y * 1.3, 0.5, sd + 17, 2);
    return { d, crack, bed: bj, tone: 0.55 * bed.tone + 0.45 * P.tone[bi], gully, hard: bed.hard, bi };
  }
  /** The rim's lip forward of the outline (≥ 0): a broken caprock edge, block by block. */
  function rimLip(s) {
    const bl = top.blocks, bi = idxOf(bl, s), into = Math.min(s - bl[bi], (bl[bi + 1] ?? L) - s);
    return 0.05 + 0.55 * kb * top.lip[bi] ** 1.2 * sstep(0, 0.3 * kb, into) + 0.12 * kb * Math.max(0, nAt(s, 0.3, 2.2, 0.4, sd + 23, 2));
  }
  /** How far the rim's outer edge falls below the top (m): broken, block by block, deepest at the joints and gullies. */
  function crestDrop(s) {
    const bl = top.blocks, bi = idxOf(bl, s), into = Math.min(s - bl[bi], (bl[bi + 1] ?? L) - s);
    let g = 0;
    for (const q of gullies) { const u = wrapDist(s, q.s) / (q.w / 2); if (u < 1) g = Math.max(g, (1 - u * u) * q.top); }
    return 0.06 + 0.32 * kb * top.drop[bi] ** 1.6 + 0.25 * kb * (1 - sstep(0, 0.35 * kb, into)) * (top.jd[into === s - bl[bi] ? bi : bi + 1] ?? 0.5) + 0.35 * kb * g;
  }
  const blocks = [...new Set(packs.flatMap((q) => q.blocks))].sort((a, b) => a - b);
  return { at, rimLip, crestDrop, blocks, master, gullies, beds, k, jw, noise: nAt };
}

// ------------------------------------------------------------------ materials

const MATS = new Map();
/**
 * The rock face material: the dressing set's maps with a vertex colour layer (beds, recess shade, varnish, dust) and
 * the strata kept level (anti-tiling with no rotation: the rock_cliff texture's beds stay horizontal).
 */
export function scarpMaterial(set = 'rockOchre', theater) {
  if (theater === 'desert' && set === 'rockOchre') return desertSurface('face');
  const base = dressingMaterial(set);
  const key = `${set}|${HAS_DOM ? base.uuid : 'node'}`;
  return scopedMemo('rock:scarp-mat', MATS, key, () => {
    const m = new THREE.MeshStandardMaterial({
      color: base.color.clone(), map: base.map ?? null, normalMap: base.normalMap ?? null,
      normalScale: base.normalScale ? base.normalScale.clone() : new THREE.Vector2(1, 1),
      roughnessMap: base.roughnessMap ?? null, metalnessMap: base.metalnessMap ?? null, aoMap: base.aoMap ?? null, aoMapIntensity: base.aoMapIntensity ?? 1,
      roughness: base.roughness ?? 1, metalness: base.metalness ?? 0, vertexColors: true,
      // (double-sided: where a bend or a thin tongue still folds the relief over, the fold is drawn as rock, never as a
      // see-through slit — faces audit; the geometry is relaxed first so these are slivers)
      side: THREE.DoubleSide,
    });
    if (HAS_DOM && base.map) antiTile(m, { kind: 'shift', rot: 0, grime: 0.35 });
    m.name = `dressing:${set}~scarp`;
    m.userData.dressing = true;
    return m;
  }, { free: (m) => m.dispose() });
}

/**
 * The scarps' banked sand (kit:scarp_drift) drawn in the map's own ground material (art/terrain/terrain.js, the terrain
 * mesh's: position-driven — its splat, ripples and trails by world x / z, the shading by the drift's own normals — so it
 * is the very sand of the ground it rises out of, one program; as E07's drifts, art/e07-dressing.js). Until the terrain
 * is up (or without one: tests, grid-only maps) the dressing sand (driftMaterial) stays.
 */
export function groundOnDrifts(world, root) {
  const apply = () => {
    const m = world?.terrain?.terrain?.mesh?.material;
    if (!m || Array.isArray(m)) return false;
    root.traverse((o) => {
      if (!o.isMesh || o.name !== 'kit:scarp_drift') return;
      o.material = m;
      const N = o.geometry.attributes.normal;   // (no normal flat in the ground's own reading: as e07's groundSafeNormals)
      for (let i = 0; i < N.count; i++) { const x = N.getX(i), y = N.getY(i), z = N.getZ(i); if (y * y + z * z < 0.0144) { const l = Math.hypot(x, 0.12, z); N.setXYZ(i, x / l, 0.12 / l, z / l); } }
      N.needsUpdate = true;
    });
    return true;
  };
  if (!apply()) world?.terrain?.ready?.then?.(() => apply(), () => {});
}

const CAPS = new Map();
/**
 * A massif's top: its own rock as master drew its tops (the dressing set, anti-tiling with rotation), drawn from both
 * sides — a notch of the rim under the rolling top stands a few triangles steeper than the game camera's 40°, whose
 * far side it sees past the rim (faces audit r2: a see-through sliver at M14's spit tip). One program, linked on its
 * own tasks before the first warm-up frame with the faces' (game.js _warmRockFaces).
 */
export function capMaterial(set = 'rock') {
  const base = dressingMaterial(set);
  const key = `${set}|${HAS_DOM ? base.uuid : 'node'}`;
  return scopedMemo('rock:cap-mat', CAPS, key, () => {
    const m = base.clone();   // (anti-tiling survives the clone: art/anti-tiling.js)
    delete m.userData.snowCover;   // (clone drops addSnowCover's onBeforeCompile while copying userData: let coverPropsWithSnow re-patch)
    m.side = THREE.DoubleSide;
    m.vertexColors = true;
    m.name = `dressing:${set}~cap`;
    m.userData.dressing = true;
    return m;
  }, { free: (m) => m.dispose() });
}

const DRIFTS = new Map(), TOPS = new Map();
/**
 * Walkable plateau top material: warms desert sand to harmonize with the terrain shader's golden floor tone
 * (plain `dressingMaterial('sand')` read as a flat pinkish-grey cutout against the desert floor).
 */
export function scarpTopMaterial(set = 'sand', theater = 'desert') {
  if (theater === 'desert' && set === 'sand') return desertSurface('pan');
  const base = dressingMaterial(set);
  const key = `${set}|${theater}|${HAS_DOM ? base.uuid : 'node'}`;
  return scopedMemo('rock:top-mat', TOPS, key, () => {
    const m = base.clone();
    delete m.userData.snowCover;
    m.vertexColors = true;
    m.name = `dressing:${set}~top`;
    m.userData.dressing = true;
    return m;
  }, { free: (m) => m.dispose() });
}
/**
 * The sand banked at a scarp's foot: the top's sand set, warmed and lightened to the ground's own tone at the foot (the
 * top's set drawn as is read as pale grey patches on the warm ground — verify r1). A clone: the same program.
 */
export function driftMaterial(set = 'sand') {
  const base = dressingMaterial(set);
  const key = `${set}|${HAS_DOM ? base.uuid : 'node'}`;
  return scopedMemo('rock:drift-mat', DRIFTS, key, () => {
    const m = base.clone();   // (anti-tiling survives the clone: art/anti-tiling.js)
    delete m.userData.snowCover;
    m.color.multiply(new THREE.Color(1.16, 1.14, 1.08));
    m.name = `dressing:${set}~drift`;
    m.userData.dressing = true;
    return m;
  }, { free: (m) => m.dispose() });
}

/** Theatre palette for the vertex colours: [rock base, varnish, dust (foot)] in linear-ish multipliers. */
export const SCARP_LOOKS = {
  desert: { base: [1.68, 1.42, 1.08], varnish: [0.55, 0.45, 0.37], dust: [1.62, 1.45, 1.18], bed: 0.28, varn: 0.4, bedK: 1, blockK: 1, cap: [1.08, 1.02, 0.95] },
  coast: { base: [0.98, 0.98, 0.97], varnish: [0.55, 0.57, 0.52], dust: [0.92, 0.9, 0.82], bed: 0.08, varn: 0.25, bedK: 0.45, blockK: 1.3, cap: [0.94, 0.94, 0.92] },
  temperate: { base: [0.97, 0.98, 0.96], varnish: [0.5, 0.54, 0.46], dust: [0.86, 0.86, 0.76], bed: 0.12, varn: 0.3, bedK: 0.8, blockK: 1.1, cap: [0.94, 0.94, 0.90] },
  snow: { base: [0.94, 0.96, 1.0], varnish: [0.46, 0.49, 0.55], dust: [1.14, 1.18, 1.24], bed: 0.14, varn: 0.26, bedK: 0.65, blockK: 1.25, cap: [0.96, 0.98, 1.02] },
};
export const lookOf = (theater) => SCARP_LOOKS[theater] || SCARP_LOOKS.temperate;

/** Vertex colour of a face point (relief sample r, height y over the foot, face height H). */
export function faceColour(look, r, y, H, s, seed, out, rel = null) {
  const sd = seed & 0xffff, n = rel ? rel.noise : (q, f, yy, z0, s2, oct) => fbm(q * f, yy, z0, s2, oct);
  let v = 1 + look.bed * r.tone + 0.07 * n(s, 0.6, y * 0.9, 1.1, sd + 41, 2);
  // shade in the recesses, joints and gullies (cheap ambient occlusion)
  v *= 1 - 0.38 * clamp(-r.d * 0.9, 0, 0.8) - 0.28 * r.crack - 0.15 * r.gully;
  // desert varnish / weathering streaks running down from just under the rim, in narrow bands
  const band = Math.max(0, n(s, 0.9, 0.2, 3.3, sd + 43, 3));
  const fromTop = clamp((H - y) / Math.max(1.5, H * 0.8), 0, 1);
  const crestEase = 0.35 + 0.65 * sstep(0, 0.45, H - y);   // (sunlit crest avoids a harsh black ink seam along the rim)
  const varn = look.varn * sstep(0.08, 0.42, band) * (1 - fromTop) ** 0.7 * (0.6 + 0.4 * r.hard) * crestEase;
  // dust / sand blown up the foot
  const dust = (1 - sstep(0.05, 0.75, y)) * 0.85;
  for (let c = 0; c < 3; c++) {
    let x = look.base[c] * v;
    x = x * (1 - varn) + x * look.varnish[c] * varn;
    x = x * (1 - dust) + look.dust[c] * dust * Math.max(0.75, v);
    out[c] = clamp(x, 0, 1.4);
  }
  return out;
}

// ------------------------------------------------------------------ outline helpers

/** Signed area (x, z) of a closed polygon. */
function area2(poly) { let a = 0; for (let i = 0; i < poly.length; i++) { const [ax, az] = poly[i], [bx, bz] = poly[(i + 1) % poly.length]; a += ax * bz - bx * az; } return a; }

/**
 * Resample a closed CCW polygon every ~`step` m with its convex corners rounded (radius ≤ `r`, never more than a third
 * of either edge): stations {x, z, nx, nz (outward), s (arc), on (the original outline's point it stands for)}.
 * A rounded convex corner sits inside the outline by at most r(1/sin(θ/2) − 1); concave corners stay sharp (rounding
 * one would bring the face forward of the outline at its foot).
 */
export function stationsOf(poly, step = 0.5, r = 0.9, maxInset = Infinity, stepOf = null) {
  const n = poly.length, pts = [];
  const E = poly.map((p, i) => { const q = poly[(i + 1) % n], L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1e-6; return { L, ux: (q[0] - p[0]) / L, uz: (q[1] - p[1]) / L }; });
  // per corner: the cut back along each edge
  const cut = poly.map((p, i) => {
    const a = E[(i - 1 + n) % n], b = E[i];
    const cross = a.ux * b.uz - a.uz * b.ux; // > 0: a left turn = a convex corner of a CCW (area2 > 0) outline
    const cos = clamp(a.ux * b.ux + a.uz * b.uz, -1, 1), th = Math.acos(cos); // turning angle
    if (th < 0.08) return 0;
    if (cross <= 0) return 0;
    const alpha = Math.PI - th, k = 1 / Math.sin(alpha / 2) - 1;   // a radius-r round sits r·k inside the corner
    const rr = Math.min(r, a.L / 3, b.L / 3, k > 1e-6 ? maxInset / k : Infinity);
    return rr * Math.tan(th / 2);
  });
  for (let i = 0; i < n; i++) {
    const p = poly[i], e = E[i], c0 = Math.min(cut[i], e.L / 2.2), c1 = Math.min(cut[(i + 1) % n], e.L / 2.2);
    // the corner arc at p (from the previous edge's end-cut to this edge's start-cut)
    if (cut[i] > 0) {
      const a = E[(i - 1 + n) % n], pc = Math.min(cut[i], a.L / 2.2);
      const A = [p[0] - a.ux * pc, p[1] - a.uz * pc], B = [p[0] + e.ux * c0, p[1] + e.uz * c0];
      const m = Math.max(2, Math.ceil(((pc + c0) * 0.8) / step));
      for (let k = 1; k < m; k++) { // quadratic Bézier A → p → B
        const t = k / m, u = 1 - t;
        pts.push({ x: u * u * A[0] + 2 * u * t * p[0] + t * t * B[0], z: u * u * A[1] + 2 * u * t * p[1] + t * t * B[1], corner: i });
      }
    }
    const L = e.L - c0 - c1, m = Math.max(1, Math.round(L / (stepOf ? stepOf(i) : step)));
    for (let k = 0; k <= m - (cut[(i + 1) % n] > 0 ? 0 : 1); k++) {
      const t = c0 + (L * k) / m;
      pts.push({ x: p[0] + e.ux * t, z: p[1] + e.uz * t, edge: i, t: t / e.L });
    }
  }
  // drop near-duplicates
  const out = [];
  for (const q of pts) { const l = out[out.length - 1]; if (!l || Math.hypot(q.x - l.x, q.z - l.z) > step * 0.3) out.push(q); }
  if (out.length > 2 && Math.hypot(out[0].x - out[out.length - 1].x, out[0].z - out[out.length - 1].z) < step * 0.3) out.pop();
  const N = out.length;
  let s = 0;
  for (let i = 0; i < N; i++) {
    const a = out[(i - 1 + N) % N], b = out[(i + 1) % N], l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    out[i].nx = (b.z - a.z) / l; out[i].nz = -(b.x - a.x) / l;   // outward for CCW (area2 > 0)
    out[i].s = s;
    s += Math.hypot(out[(i + 1) % N].x - out[i].x, out[(i + 1) % N].z - out[i].z);
  }
  out.L = s;
  return out;
}

/**
 * Stations with extra ones at the given run positions (a joint's floor and lips, so every open joint is drawn, not only
 * those a regular station happens to fall in). Positions and normals interpolate along the run.
 */
export function refineStations(st, at) {
  const N = st.length, L = st.L, add = [];
  for (const s0 of at) {
    const s = ((s0 % L) + L) % L;
    let a = 0, b = N - 1;
    while (b - a > 1) { const m = (a + b) >> 1; if (st[m].s <= s) a = m; else b = m; }
    if (st[b].s <= s) a = b;
    const q = st[a], r = st[(a + 1) % N], len = (a + 1 < N ? r.s : L) - q.s;
    if (len <= 1e-6) continue;
    const t = (s - q.s) / len;
    if (t < 0.12 || t > 0.88) continue; // a station is there already
    const nx = q.nx + (r.nx - q.nx) * t, nz = q.nz + (r.nz - q.nz) * t, l = Math.hypot(nx, nz) || 1;
    add.push({ x: q.x + (r.x - q.x) * t, z: q.z + (r.z - q.z) * t, nx: nx / l, nz: nz / l, s, joint: true });
  }
  const out = [...st, ...add].sort((p, q) => p.s - q.s);
  out.L = L;
  return out;
}

/** Point in polygon (even-odd), [x, z] vertices. */
export function inPoly(x, z, pts) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, zi] = pts[i], [xj, zj] = pts[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

/** How far a ray from a station straight in (−n) runs inside the polygon before it leaves it (m, capped at 50). */
function rayThickness(q, poly) {
  const ox = q.x - q.nx * 0.01, oz = q.z - q.nz * 0.01, dx = -q.nx, dz = -q.nz;
  let best = 50;
  for (let i = 0; i < poly.length; i++) {
    const [ax, az] = poly[i], [bx, bz] = poly[(i + 1) % poly.length], ex = bx - ax, ez = bz - az;
    const den = dx * ez - dz * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((ax - ox) * ez - (az - oz) * ex) / den, u = ((ax - ox) * dz - (az - oz) * dx) / den;
    if (t > 0.02 && u >= 0 && u <= 1) best = Math.min(best, t);
  }
  return best;
}

/** CCW (area2 > 0) copy of a polygon of [x, z]. */
export function ccw(poly) { const p = poly.map((q) => (Array.isArray(q) ? [q[0], q[1]] : [q.x, q.z])); return area2(p) < 0 ? p.reverse() : p; }

// ------------------------------------------------------------------ the scarp

/**
 * A raised level or rock spit drawn as a natural rock scarp (the terrainPrism replacement), world coordinates.
 * @param {number[][]} points outline (world [x, z]) @param {number} h top height over y0
 * @param {{y0?: number, top?: string, side?: string, theater?: string, walkable?: boolean, id?: string,
 *   plumb?: number[][], footSafe?: number, tile?: number, talus?: boolean}} [o]
 *   walkable (default true): the top is a level men walk on (flat at h, the rim never inside the outline);
 *   plumb: [[x, z, r, retainedRelief?], …] the face stands plumb on the outline within r of these points (ramp heads, portals, stairs);
 *   footSafe: the height under which the face never comes forward of the outline (default 2.0 m)
 * @returns {THREE.Group}
 */
export function terrainScarp(points, h, o = {}) { return runSync(terrainScarpG(points, h, o)); }

/** terrainScarp as a sliced job (engine/slice.js: M11's levels and rocks, a slice at a time — verify r1: 230 ms in one task). */
export function* terrainScarpG(points, h, o = {}) {
  const y0 = o.y0 ?? 0, walkable = o.walkable !== false, theater = o.theater || 'desert', look = lookOf(theater);
  const poly = ccw(points);
  const seed = seedOf(o.id ?? `scarp:${poly.length}:${poly[0][0]},${poly[0][1]}:${h}`);
  // (a walkable top's convex corners round off no more than 25 cm inside its outline: its cap stays on rock)
  // (the sampling follows the relief's own scale: a 12 m rock wall's beds and blocks are bigger than a 4 m scarp's)
  const res = clamp(Math.sqrt(clamp(h / 4, 0.35, 2.2)), 0.8, 1.35);
  // (an edge on the map's boundary — `map`: [W, D] — faces the apron: seen only far off, at a coarser step, no stone)
  const onEdge = (i) => { if (!o.map) return false; const [ax, az] = poly[i], [bx, bz] = poly[(i + 1) % poly.length], [W, D] = o.map, e = 0.05;
    return (ax <= e && bx <= e) || (az <= e && bz <= e) || (ax >= W - e && bx >= W - e) || (az >= D - e && bz >= D - e); };
  const st0 = stationsOf(poly, 0.45 * res, walkable ? 0.7 : 1.4, walkable ? 0.25 : Infinity, (i) => (onEdge(i) ? 1.3 : 0.45 * res));
  const L = st0.L, H = h;
  const rel = rockRelief(seed, L, H, { closed: true, gullies: L > 14, bedK: look.bedK, blockK: look.blockK });
  if (due()) yield;
  // a station on each joint's floor and lips
  const st = refineStations(st0, [...rel.blocks.slice(1, -1), ...rel.master.flatMap((b) => [b - rel.jw * 0.98, b + rel.jw * 0.98])]);
  const N = st.length;
  const footSafe = o.footSafe ?? 2.0;
  const plumb = (o.plumb || []).map(([x, z, r, relief = 0]) => [x, z, r ?? 2.5, relief]);
  const plumbK = (x, z) => {
    let k = 1;
    for (const [px, pz, r, relief] of plumb) {
      const t = sstep(r * .6, r, Math.hypot(x - px, z - pz));
      k = Math.min(k, relief + (1 - relief) * t);
    }
    return k;
  };
  // neighbouring levels / rocks (`neighbours`: [{poly, top}], tops over y0): where one lies against a station the face's
  // foot is that level's top (a man walks there), and a face its neighbour covers to the top is buried (plumb, no lip)
  const nb = (o.neighbours || []).filter((q) => q?.poly?.length >= 3).map((q) => ({ poly: ccw(q.poly), top: q.top }));
  const footY = st.map((q) => { const px = q.x + q.nx * 0.3, pz = q.z + q.nz * 0.3; let f = 0; for (const n of nb) if (n.top > f && inPoly(px, pz, n.poly)) f = n.top; return f; });
  const buried = footY.map((f) => f >= H - 0.08);
  // the rock's thickness behind each station (a thin quarry wall must not be cut through from both sides)
  const thick = st.map((q) => rayThickness(q, poly));
  // fade the relief out over 1.5 m towards a buried stretch (no step where the free face meets it)
  const freeK = new Float32Array(N).fill(1);
  const bs = st.filter((_, i) => buried[i]).map((q) => q.s);
  if (bs.length) for (let i = 0; i < N; i++) {
    if (buried[i]) { freeK[i] = 0; continue; }
    let m = Infinity;
    for (const b of bs) { const d = Math.abs(st[i].s - b); m = Math.min(m, d, L - d); }
    freeK[i] = sstep(0, 1.5, m);
  }
  // (a face on the map's boundary — seen from the map's edge, looking out — keeps most of its relief: r1 stood it plumb, a
  // flat ruled wall that read as cut stone blocks, verify r1; the thickness clamp below keeps a thin wall's faces apart)
  const offEdge = new Float32Array(N).fill(1);
  if (o.map) { let e = -1; for (let i = 0; i < 2 * N; i++) { const q = st[i % N]; if (q.edge !== undefined) e = q.edge; else if (q.corner !== undefined) e = -1; if (i >= N && e >= 0 && onEdge(e)) offEdge[i % N] = 0.75; } }
  const pk = st.map((q, i) => plumbK(q.x, q.z) * freeK[i] * offEdge[i]);
  // where stone and sand may lie at the foot: not on a neighbouring level, not off the map
  const out = (q) => !!o.map && (q.x + q.nx * 0.5 < 0 || q.z + q.nz * 0.5 < 0 || q.x + q.nx * 0.5 > o.map[0] || q.z + q.nz * 0.5 > o.map[1]);
  const footK = pk.map((k, i) => (footY[i] > 0.05 || out(st[i]) ? 0 : k));
  // rows: denser near the foot and the rim
  const ys = [];
  const yb = -0.7;
  for (let y = yb; y < H - 0.2; y += y < 0.6 ? 0.3 : 0.42 * res) ys.push(y);   // (under H − 0.12: the rows stay in order)
  ys.push(H - 0.12, H);
  const rows = ys.length;
  const pos = new Float32Array((N + 1) * rows * 3), col = new Float32Array((N + 1) * rows * 3), uv = new Float32Array((N + 1) * rows * 2);
  const baseXZ = new Float32Array((N + 1) * rows * 2), disp = new Float32Array((N + 1) * rows), nrmC = new Float32Array(N * 2);
  for (let i = 0; i < N; i++) { nrmC[i * 2] = st[i].nx; nrmC[i * 2 + 1] = st[i].nz; }
  const tile = o.tile ?? (theater === 'desert' ? 4 : 4.2), cc = [0, 0, 0];
  const rim = new Float32Array(N), drop = new Float32Array(N), rimMin = new Float32Array(N);   // the rim lip (forward of the outline, ≥ 0) and its fall
  for (let i = 0; i < N; i++) {
    rim[i] = walkable ? rel.rimLip(st[i].s) * pk[i] : 0;
    // a rounded corner's rim reaches out past the outline's sharp corner (the level's top never overhangs the rock)
    if (walkable && st[i].corner !== undefined) {
      const q = st[i]; let dm = Infinity;
      for (let e = 0; e < poly.length; e++) { const [ax, az] = poly[e], [bx, bz] = poly[(e + 1) % poly.length], dx = bx - ax, dz = bz - az, t = clamp(((q.x - ax) * dx + (q.z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1); dm = Math.min(dm, Math.hypot(ax + dx * t - q.x, az + dz * t - q.z)); }
      const k0 = Math.hypot(poly[q.corner][0] - q.x, poly[q.corner][1] - q.z);   // to the sharp corner itself
      rimMin[i] = Math.min(k0, dm * 2.5) + 0.06;
      rim[i] = Math.max(rim[i], rimMin[i]);
    }
    drop[i] = walkable && !buried[i] ? Math.min(0.9, rel.crestDrop(st[i].s)) * (0.25 + 0.75 * pk[i]) * sstep(0, 0.5, freeK[i]) : 0;
  }
  // gentle 1-pass neighbor blend along free rims so single-station block edges do not poke up as sharp triangular teeth
  if (walkable && N > 4) {
    const r0 = rim.slice(), d0 = drop.slice();
    for (let i = 0; i < N; i++) {
      if (buried[i]) continue;
      const a = (i - 1 + N) % N, b = (i + 1) % N;
      rim[i] = Math.max(rimMin[i], 0.18 * r0[a] + 0.64 * r0[i] + 0.18 * r0[b]);
      drop[i] = 0.18 * d0[a] + 0.64 * d0[i] + 0.18 * d0[b];
    }
  }
  for (let r = 0; r < rows; r++) {
    for (let i = 0; i <= N; i++) {
      const q = st[i % N], s = i === N ? L : q.s, f = footY[i % N];
      // the column's rows stretched to its own crest (H − drop)
      const ht = H - drop[i % N], y = r === rows - 1 ? ht : yb + ((ys[r] - yb) * (ht - yb)) / (H - yb);
      const R0 = rel.at(q.s, y);
      let d = R0.d;
      // the foot (the ground, or a neighbouring level's top): never forward of the outline within footSafe of it, plumb
      // under it (no slit at a level's edge); above, free (the brows and buttresses stand out)
      const outMax = 0.04 + 0.75 * rel.k * sstep(f + footSafe, f + footSafe + 0.8, y);
      if (d > outMax) d = outMax;
      if (f > 0) d *= sstep(f + 0.05, f + 0.6, y);
      // (a thin wall — a 1 m quarry wall — keeps a solid core: its two faces' relief shrinks with its thickness)
      d = Math.max(d * clamp(thick[i % N] / 3, 0.35, 1), -0.3 * thick[i % N]);
      // a walkable top: the face rises into the rim lip over its last ~0.6 m (a caprock bed), the lip itself at the top
      if (walkable) {
        const tr = sstep(ht - 0.75, ht - 0.1, y);
        d = d * (1 - tr) + rim[i % N] * tr;
        if (r === rows - 1) d = rim[i % N];
      }
      d *= pk[i % N];
      // a level's face buried in a neighbour as tall (a plateau against its quarry wall) steps 6 cm back behind the
      // neighbour's plumb face: two plumb faces on one line z-fought along the strip their tops leave between them
      if (buried[i % N] && walkable && r < rows - 1) d = -0.06;   // (its rim stays on the line: no lip folding back)
      const yy = y;
      const k = (r * (N + 1) + i) * 3;
      pos[k] = q.x + q.nx * d; pos[k + 1] = y0 + yy; pos[k + 2] = q.z + q.nz * d;
      baseXZ[(r * (N + 1) + i) * 2] = q.x; baseXZ[(r * (N + 1) + i) * 2 + 1] = q.z; disp[r * (N + 1) + i] = d;
      faceColour(look, { ...R0, d }, Math.max(0, yy), H, q.s, seed, cc, rel);
      // Feather topsoil / blown sand into the upper strata just under a walkable crest so the rock-to-ground transition
      // reads as wind-eroded caprock rather than a hard two-tone seam
      if (walkable && !buried[i % N] && H >= 1.2) {
        const spillN = 0.55 + 0.45 * clamp(0.5 + 0.65 * fbm(q.s * 0.55, 1.7, 2.9, (seed & 0xffff) + 73, 2), 0, 1);
        const topDust = sstep(ht - 0.85 * spillN, ht, yy) * 0.48 * pk[i % N];
        if (topDust > 0.001) {
          for (let c = 0; c < 3; c++) cc[c] = clamp(cc[c] * (1 - topDust) + look.dust[c] * 0.92 * topDust, 0, 1.4);
        }
      }
      col[k] = cc[0]; col[k + 1] = cc[1]; col[k + 2] = cc[2];
      const kk = (r * (N + 1) + i) * 2;
      uv[kk] = s / tile; uv[kk + 1] = (yy + 0.35 * fbm(q.s * 0.05, 0.1, 0.9, seed + 7, 2)) / tile;
    }
    if (due()) yield;
  }
  relaxColumns(pos, baseXZ, disp, nrmC, rows, N, (i) => { const q = st[i], n = st[(i + 1) % N], dx = n.x - q.x, dz = n.z - q.z, l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l]; });
  plumbFoot(pos, rows, N + 1, y0);
  const idx = [];
  const W = N + 1;
  for (let r = 0; r < rows - 1; r++) for (let i = 0; i < N; i++) {
    const a = r * W + i, b = a + 1, c = a + W, d2 = c + 1;
    idx.push(a, b, d2, a, d2, c);
  }
  const face = new THREE.BufferGeometry();
  face.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  face.setAttribute('color', new THREE.BufferAttribute(col, 3));
  face.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  face.setIndex(idx);
  face.computeVertexNormals();
  fixWinding(face, st);
  // two draws, as the prism's two groups: the rock (face, a spit's rolling top, fallen stone) and the top's own ground
  // (a level's top, its rim shoulder, the sand banked at the foot)
  // (past the map edge — `map` — the top's inner points are coarse: seen far off only)
  const coarse = o.map ? (x, z) => x < -3 || z < -3 || x > o.map[0] + 3 || z > o.map[1] + 3 : null;
  if (due()) yield;
  const top = yield* topGeometryG(poly, st, pos, rows, N, y0, H, walkable, seed, tile, look, thick, !!o.flatTop, coarse);
  if (due()) yield;
  const rock = [face], ground = [];
  if (walkable) ground.push(top);
  if (walkable) {
    const lip = lipGeometry(st, pos, rows, N, y0, H, rim, look, seed, tile);
    // Smoothly blend normals along the shared rim seam between the eroded lip outer row and the rock face top row
    const lipN = lip.attributes.normal, faceN = face.attributes.normal;
    const lipRows = 5;
    for (let i = 0; i <= N; i++) {
      if (buried[i % N] || pk[i % N] < 0.25) continue;
      const li = i * lipRows + (lipRows - 1);
      const fi = (rows - 1) * W + i;
      const ax = lipN.getX(li) * 0.52 + faceN.getX(fi) * 0.48;
      const ay = lipN.getY(li) * 0.52 + faceN.getY(fi) * 0.48;
      const az = lipN.getZ(li) * 0.52 + faceN.getZ(fi) * 0.48;
      const al = Math.hypot(ax, ay, az) || 1;
      const nx = ax / al, ny = ay / al, nz = az / al;
      lipN.setXYZ(li, nx, ny, nz);
      faceN.setXYZ(fi, nx, ny, nz);
      // Softly feather one row down the rock face too so specular/sunlight rolls smoothly across the crest
      if (rows >= 3) {
        const fi2 = (rows - 2) * W + i;
        const bx = faceN.getX(fi2) * 0.76 + nx * 0.24, by = faceN.getY(fi2) * 0.76 + ny * 0.24, bz = faceN.getZ(fi2) * 0.76 + nz * 0.24;
        const bl = Math.hypot(bx, by, bz) || 1;
        faceN.setXYZ(fi2, bx / bl, by / bl, bz / bl);
      }
    }
    lipN.needsUpdate = true;
    faceN.needsUpdate = true;
    ground.push(lip);
    // Scattered weathered caprock spall stones tucked onto the sloped outer crest lip (merged into rock: 0 extra draws)
    if (o.talus !== false && H >= 1.5) {
      const spall = crestSpallGeometry(st, pos, rows, N, y0, H, buried, pk, seed, o.keepOff || null, look);
      if (spall) rock.push(spall);
    }
  } else {
    // Non-walkable mesa / rock spit: weld rim normals by 3D position between face top row and cap rim
    const capP = top.attributes.position, capN = top.attributes.normal, faceP = face.attributes.position, faceN = face.attributes.normal;
    if (capP && capN) {
      const rKey = (x, y, z) => `${Math.round(x * 200)},${Math.round(y * 200)},${Math.round(z * 200)}`;
      const rimMap = new Map();
      for (let i = 0; i < N; i++) {
        const fi = (rows - 1) * W + i;
        rimMap.set(rKey(faceP.getX(fi), faceP.getY(fi), faceP.getZ(fi)), i);
      }
      for (let j = 0; j < capP.count; j++) {
        const i = rimMap.get(rKey(capP.getX(j), capP.getY(j), capP.getZ(j)));
        if (i === undefined) continue;
        const fi = (rows - 1) * W + i;
        const ax = capN.getX(j) * 0.52 + faceN.getX(fi) * 0.48;
        const ay = capN.getY(j) * 0.52 + faceN.getY(fi) * 0.48;
        const az = capN.getZ(j) * 0.52 + faceN.getZ(fi) * 0.48;
        const al = Math.hypot(ax, ay, az) || 1;
        const nx = ax / al, ny = ay / al, nz = az / al;
        capN.setXYZ(j, nx, ny, nz);
        faceN.setXYZ(fi, nx, ny, nz);
        if (i === 0) faceN.setXYZ((rows - 1) * W + N, nx, ny, nz);
      }
      capN.needsUpdate = true;
      faceN.needsUpdate = true;
    }
  }
  let drift = null;
  if (o.drifts ?? theater === 'desert') {
    drift = driftGeometry(st, pos, rows, N, rel, footK, y0, seed, o.keepOff || null);
    if (due()) yield;
  }
  if (o.talus !== false) {
    const tal = talusGeometry(st, rel, footK, y0, H, seed, o.keepOff || null, look);
    if (tal) rock.push(tal);
    if (due()) yield;
  }
  const grp = new THREE.Group();
  grp.name = 'kit:terrain_scarp';
  if (o.keepParts) grp.userData.parts = { face, top };   // (tests)
  const rm = new THREE.Mesh(joinGeos(rock), scarpMaterial(o.side || 'rockOchre', theater));
  rm.name = 'kit:scarp_rock'; rm.castShadow = true; rm.receiveShadow = true;
  grp.add(rm);
  if (!walkable) {
    const cm = new THREE.Mesh(top, theater === 'desert' ? desertSurface('cap') : topMaterial(o.top || o.side || 'rockOchre'));
    cm.name = 'kit:scarp_cap'; cm.castShadow = true; cm.receiveShadow = true;
    grp.add(cm);
  }
  if (ground.length) {
    const gm = new THREE.Mesh(joinGeos(ground), scarpTopMaterial(o.top || 'sand', theater));
    gm.name = 'kit:scarp_top'; gm.castShadow = true; gm.receiveShadow = true;
    grp.add(gm);
  }
  if (drift) {   // (the ground's sand at the foot, in its own tone: art/rock-scarp.js driftMaterial)
    const dm = new THREE.Mesh(drift, driftMaterial(o.driftSet || 'sand'));
    dm.name = 'kit:scarp_drift'; dm.castShadow = false; dm.receiveShadow = true;
    grp.add(dm);
  }
  grp.traverse((m) => { if (m.isMesh) setGameplayGeometry(m.geometry, emptyGameplay()); });
  return grp;
}

/**
 * Untangle a face grid (rows × (N + 1) columns, flat xyz array): where the relief, displaced along converging normals at
 * a bend, carried a column past its neighbour (the quad between them turned over: a back face, a see-through strip),
 * both points meet at their middle, a little apart along the run. `tan(i)`: the run's direction [x, z] at column i.
 * The closing column N repeats column 0.
 */
function untangleRows(pos, rows, N, tan) {
  const W = N + 1;
  for (let r = 0; r < rows; r++) {
    for (let pass = 0; pass < 4; pass++) {
      let moved = 0;
      for (let i = 0; i < N; i++) {
        const a = (r * W + i) * 3, b = (r * W + i + 1) * 3, [tx, tz] = tan(i);
        const dx = pos[b] - pos[a], dz = pos[b + 2] - pos[a + 2], along = dx * tx + dz * tz;
        if (along > 0.02) continue;
        const mx = (pos[a] + pos[b]) / 2, mz = (pos[a + 2] + pos[b + 2]) / 2;
        pos[a] = mx - tx * 0.012; pos[a + 2] = mz - tz * 0.012; pos[b] = mx + tx * 0.012; pos[b + 2] = mz + tz * 0.012;
        if (i === 0) { const c = (r * W + N) * 3; pos[c] = pos[a]; pos[c + 2] = pos[a + 2]; }
        if (i + 1 === N) { const c = (r * W) * 3; pos[c] = pos[b]; pos[c + 2] = pos[b + 2]; }
        moved++;
      }
      if (!moved) break;
    }
  }
}

/**
 * Keep a face grid from turning over (rows × (N + 1) columns; column N repeats column 0): every vertex is its base point
 * plus `disp` along its column's normal `nrm`; where, in any row, a column's point would pass its neighbour along the
 * run (displaced along converging normals at a bend), both columns' displacement is scaled down — the whole column, all
 * rows alike, so the face stays one sheet (pulling single points together left thin twisted slivers: back faces).
 * Writes x, z into `pos`.
 */
function relaxColumns(pos, base, disp, nrm, rows, N, tan) {
  const W = N + 1, f = new Float32Array(N).fill(1);
  const X = (r, i) => base[(r * W + i) * 2] + nrm[(i % N) * 2] * disp[r * W + i] * f[i % N];
  const Z = (r, i) => base[(r * W + i) * 2 + 1] + nrm[(i % N) * 2 + 1] * disp[r * W + i] * f[i % N];
  for (let it = 0; it < 12; it++) {
    let bad = 0;
    for (let i = 0; i < N; i++) {
      const [tx, tz] = tan(i);
      for (let r = 0; r < rows; r++) {
        const along = (X(r, i + 1) - X(r, i)) * tx + (Z(r, i + 1) - Z(r, i)) * tz;
        if (along > 0.03) continue;
        f[i] *= 0.7; f[(i + 1) % N] *= 0.7; f[(i - 1 + N) % N] *= 0.9; f[(i + 2) % N] *= 0.9; bad++;
        break;
      }
    }
    if (!bad) break;
  }
  for (let r = 0; r < rows; r++) for (let i = 0; i <= N; i++) { const k = (r * W + i) * 3; pos[k] = X(r, i); pos[k + 2] = Z(r, i); }
}

/**
 * A rim that is a simple polygon: where the face's top row crosses itself (a tongue's tip, a tight bend), its points
 * are pulled back towards their base points on the outline (`base`: [x, z] per point) until no two of its edges cross —
 * the cap over a crossed rim overlapped itself (a z-fight inside the top). Returns the blend used (1 = as it was).
 * Moves `rim` (and calls `moved(i, x, z)` for every point it moved).
 */
function simplifyRim(rim, base, moved) {
  const n = rim.length;
  const crosses = () => {
    // (a coarse grid of the segments: only neighbours in a cell are tested)
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, , z] of rim) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    const cs = Math.max(1, Math.max(x1 - x0, z1 - z0) / 64), cells = new Map(), bad = new Set();
    for (let i = 0; i < n; i++) {
      const a = rim[i], b = rim[(i + 1) % n];
      const ci0 = Math.floor((Math.min(a[0], b[0]) - x0) / cs), ci1 = Math.floor((Math.max(a[0], b[0]) - x0) / cs);
      const cj0 = Math.floor((Math.min(a[2], b[2]) - z0) / cs), cj1 = Math.floor((Math.max(a[2], b[2]) - z0) / cs);
      for (let ci = ci0; ci <= ci1; ci++) for (let cj = cj0; cj <= cj1; cj++) {
        const key = ci * 4096 + cj; let list = cells.get(key); if (!list) cells.set(key, list = []);
        for (const j of list) {
          if (Math.abs(i - j) <= 1 || (i === n - 1 && j === 0) || (j === n - 1 && i === 0)) continue;
          if (segX([a[0], a[2]], [b[0], b[2]], [rim[j][0], rim[j][2]], [rim[(j + 1) % n][0], rim[(j + 1) % n][2]])) { bad.add(i); bad.add((i + 1) % n); bad.add(j); bad.add((j + 1) % n); }
        }
        list.push(i);
      }
    }
    return bad;
  };
  let bad = crosses(), alpha = 1;
  const orig = rim.map((q) => [q[0], q[2]]);
  for (let it = 0; it < 6 && bad.size; it++) {
    alpha *= 0.6;
    // pull the crossing points and their neighbours (±3) back towards the outline
    const set = new Set();
    for (const i of bad) for (let k = -3; k <= 3; k++) set.add((i + k + n) % n);
    for (const i of set) {
      const x = base[i][0] + (orig[i][0] - base[i][0]) * alpha, z = base[i][1] + (orig[i][1] - base[i][1]) * alpha;
      rim[i][0] = x; rim[i][2] = z; moved(i, x, z);
    }
    bad = crosses();
  }
  return alpha;
}

/**
 * A rock top as one heightfield sheet over its rim (art/rock-cap.js capSheetG: constrained Delaunay, no slivers), at once.
 * @returns {{pos: number[], idx: number[]}} (rim vertices first, in ring order)
 */
export function capSheet(rim0, heightAt, o = {}) { return runSync(capSheetG(rim0, heightAt, o)); }

/** Make every face triangle wind outward (its normal along the station's outward normal). */
function fixWinding(g, st) {
  // the grid is built a → b along the run, row up: (b − a) × (c − a) = run × up = outward for CCW stations in x-z
  // (x-z CCW with area2 > 0: run (ux, uz), up (0,1,0): run × up = (−uz, 0, ux)·(−1)… verified by sampling one triangle)
  const P = g.attributes.position, I = g.index.array;
  let dot = 0;
  for (let t = 0; t < Math.min(I.length, 3 * 200); t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2];
    const ax = P.getX(a), ay = P.getY(a), az = P.getZ(a);
    const ux = P.getX(b) - ax, uy = P.getY(b) - ay, uz = P.getZ(b) - az, vx = P.getX(c) - ax, vy = P.getY(c) - ay, vz = P.getZ(c) - az;
    const nx = uy * vz - uz * vy, nz = ux * vy - uy * vx;
    const q = st[(a % (st.length + 1)) % st.length];
    dot += nx * q.nx + nz * q.nz;
  }
  if (dot < 0) {
    for (let t = 0; t < I.length; t += 3) { const x = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = x; }
    g.index.needsUpdate = true;
    g.computeVertexNormals();
  }
}

/** The walkable top's own dressing set (sand, sod …), unchanged from the prism's cap. */
function topMaterial(set) { return dressingMaterial(set); }

/** The top: the outline (flat at y0 + h when walkable, a low rolling cap on a rock spit), up-facing. */
function* topGeometryG(poly, st, pos, rows, N, y0, H, walkable, seed, tile, look, thick = null, flatTop = false, coarse = null) {
  const pts = [], uv = [], idx = [];
  if (walkable) {
    // exactly the outline at h (the prism's cap: what the walkways stand on)
    const tri = THREE.ShapeUtils.triangulateShape(poly.map(([x, z]) => new THREE.Vector2(x, z)), []);
    for (const [x, z] of poly) { pts.push(x, y0 + H, z); uv.push(x / 3, z / 3); }
    for (const [a, b, c] of tri) idx.push(a, b, c);
  } else {
    // one heightfield sheet over the face's top row (Steiner points inside: capSheet), rising gently inwards — a thin
    // wall's top barely (rings of insets crossed at bends and folded: faces audit)
    const top = [];
    for (let i = 0; i < N; i++) { const k = ((rows - 1) * (N + 1) + i) * 3; top.push([pos[k], pos[k + 1], pos[k + 2]]); }
    simplifyRim(top, st.map((q) => [q.x, q.z]), (i, x, z) => {
      for (const j of i === 0 ? [0, N] : [i]) { const k = ((rows - 1) * (N + 1) + j) * 3; pos[k] = x; pos[k + 2] = z; }
    });
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, , z] of top) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    const amp = Math.min(1.3, 0.3 * Math.min(x1 - x0, z1 - z0), 0.4 * H), sd = seed & 0xffff;
    const sheet = yield* capSheetG(top, (X, Z, dR) => {
      if (flatTop) return y0 + H;   // (a rock level with the ground beside it — a quarry wall a road crosses — stays flat)
      const y = y0 + H + amp * sstep(0, 3, dR) * (0.55 + 0.45 * fbm(X * 0.25, 1.3, Z * 0.25, sd + 51, 3)) + 0.12 * Math.min(1, amp) * Math.abs(fbm(X * 0.9, 0.4, Z * 0.9, sd + 52, 2));
      return Math.min(y, y0 + H + 0.85 * dR);
    }, { seed: seed * 17 + 3, coarse });
    // (the prism's own top: its rock set in plan, 3 m a repeat — r2: no vertex colours, the master top's look and program)
    for (let i = 0; i < sheet.pos.length / 3; i++) { pts.push(sheet.pos[i * 3], sheet.pos[i * 3 + 1], sheet.pos[i * 3 + 2]); uv.push(sheet.pos[i * 3] / 3, sheet.pos[i * 3 + 2] / 3); }
    idx.push(...sheet.idx);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  upWind(g);
  g.computeVertexNormals();
  if (!walkable) steepUV(g, 3);   // (a steep fall into a notch: its texture from the side, not smeared down it)
  return g;
}

/**
 * A face's foot goes into the ground plumb: every row under `yFrom` takes the column's position at the first row at or
 * above it (a foot whose rows stepped in or out crossed the ground at 40–55° along a band, a coplanar pair with the
 * terrain: zfight.mjs kind c — user 2026-12-05 "No two coplanar surfaces with different texture"). `pos`: rows × W, xyz.
 */
function plumbFoot(pos, rows, W, y0, yFrom = 0.3) {
  for (let i = 0; i < W; i++) {
    let r0 = -1;
    for (let r = 0; r < rows; r++) if (pos[(r * W + i) * 3 + 1] - y0 >= yFrom) { r0 = r; break; }
    if (r0 <= 0) continue;
    const k0 = (r0 * W + i) * 3;
    for (let r = 0; r < r0; r++) { const k = (r * W + i) * 3; pos[k] = pos[k0]; pos[k + 2] = pos[k0 + 2]; }
  }
}

/**
 * A piece bedded in the ground (a stone, a debris cone): cut at its waterline (`y0 + above`), what is under the line
 * dropped and a plumb skirt hung from the cut 0.6 m down — so what crosses the ground is vertical: a stone's underside
 * or a cone's thin rim crossing the ground at 30–60° made bands of contact with the terrain (zfight.mjs kind c, which
 * samples faces steeper than 0.25 in their normal's y; user 2026-12-05 "No two coplanar surfaces with different
 * texture"). Non-indexed in and out; every attribute but the normal carried over (interpolated on the cut).
 */
function bedOnGround(g0, y0, above = 0.07, depth = 0.6) {
  const g = g0.index ? g0.toNonIndexed() : g0, P = g.attributes.position, h = y0 + above;
  const names = Object.keys(g.attributes).filter((k) => k !== 'normal' && k !== 'position');
  const out = { position: [] };
  for (const k of names) out[k] = [];
  const read = (i) => { const v = { position: [P.getX(i), P.getY(i), P.getZ(i)] }; for (const k of names) { const A = g.attributes[k]; v[k] = []; for (let c = 0; c < A.itemSize; c++) v[k].push(A.array[i * A.itemSize + c]); } return v; };
  const mix = (a, b, t) => { const v = {}; for (const k in a) v[k] = a[k].map((x, c) => x + (b[k][c] - x) * t); v.position[1] = h; return v; };
  const emit = (v) => { for (const k in out) out[k].push(...v[k]); };
  const down = (v) => { const w = {}; for (const k in v) w[k] = v[k].slice(); w.position[1] = y0 - depth; if (w.uv) w.uv[1] -= 0.25; return w; };
  const wall = (p, q, d) => {   // the quad p, q (on the cut) and their feet, facing d (x, z)
    const pd = down(p), qd = down(q);
    const ux = q.position[0] - p.position[0], uz = q.position[2] - p.position[2];   // (p, q, qd): normal ∝ (−uz·(−Δy)…) → sign by test
    const nx = -uz, nz = ux;   // normal of (p, q, q↓) points along (−uz, 0, ux) × sign of the drop: the drop is down
    const flip = nx * d[0] + nz * d[1] > 0;
    if (!flip) { emit(p); emit(q); emit(qd); emit(p); emit(qd); emit(pd); } else { emit(p); emit(qd); emit(q); emit(p); emit(pd); emit(qd); }
  };
  for (let t = 0; t < P.count; t += 3) {
    const v = [read(t), read(t + 1), read(t + 2)];
    const up = v.map((x) => x.position[1] >= h), nUp = up.filter(Boolean).length;
    if (nUp === 3) { v.forEach(emit); continue; }
    if (nUp === 0) continue;
    const [A, B, C] = v.map((x) => x.position);
    const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], vx = C[0] - A[0], vy = C[1] - A[1], vz = C[2] - A[2];
    const d = [uy * vz - uz * vy, ux * vy - uy * vx];   // (the triangle's normal, x and z: the skirt faces the same way)
    const a = nUp === 1 ? up.indexOf(true) : up.indexOf(false), b = (a + 1) % 3, c = (a + 2) % 3;
    const pab = mix(v[a], v[b], (h - v[a].position[1]) / (v[b].position[1] - v[a].position[1]));
    const pac = mix(v[a], v[c], (h - v[a].position[1]) / (v[c].position[1] - v[a].position[1]));
    if (nUp === 1) { emit(v[a]); emit(pab); emit(pac); wall(pab, pac, d); }
    else { emit(pab); emit(v[b]); emit(v[c]); emit(pab); emit(v[c]); emit(pac); wall(pac, pab, d); }
  }
  const r = new THREE.BufferGeometry();
  r.setAttribute('position', new THREE.Float32BufferAttribute(out.position, 3));
  for (const k of names) r.setAttribute(k, new THREE.Float32BufferAttribute(out[k], g.attributes[k].itemSize));
  r.computeVertexNormals();
  return r;
}

/** Wind every triangle of a top up (y of its normal > 0). */
function upWind(g) {
  const P = g.attributes.position, I = g.index.array;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2];
    const ux = P.getX(b) - P.getX(a), uz = P.getZ(b) - P.getZ(a), vx = P.getX(c) - P.getX(a), vz = P.getZ(c) - P.getZ(a);
    if (uz * vx - ux * vz < 0) { I[t + 1] = c; I[t + 2] = b; }
  }
}

/**
 * The rim lip of a walkable top: a 5-row smoothly rounded eroded crest shoulder from the outline (at h) out to the
 * face's broken top row, with unfolded world-scale UVs and vertex-color feathering from top ground/sand into dusty
 * weathered caprock along the outer rim.
 */
function lipGeometry(st, pos, rows, N, y0, H, rim, look, seed, tile) {
  const STEPS = [0, 0.24, 0.50, 0.76, 1.0];
  const R = STEPS.length;
  const sd = (seed & 0xffff) + 91;
  const p = [], uv = [], col = [], idx = [];
  // Outer caprock tint that bridges the bright top ground into the rock face's dusty upper strata
  const edgeTint = [
    clamp(0.76 + 0.06 * (look.dust[0] - 1), 0.64, 0.88),
    clamp(0.70 + 0.06 * (look.dust[1] - 1), 0.58, 0.84),
    clamp(0.62 + 0.06 * (look.dust[2] - 1), 0.52, 0.78),
  ];
  for (let i = 0; i <= N; i++) {
    const q = st[i % N], k = ((rows - 1) * (N + 1) + i) * 3;
    const ex = pos[k], ey = pos[k + 1], ez = pos[k + 2], fall = y0 + H - ey;
    // (on a rounded corner the shoulder's inner edge lies under the top's sharp corner: 4 cm under it, no z-fight)
    const sink = q.corner !== undefined ? 0.04 : 0;
    const spill = clamp(0.5 + 0.6 * fbm(q.s * 0.42, 0.9, 2.1, sd, 2), 0.15, 0.95);
    let pxPrev = q.x, pyPrev = y0 + H - sink, pzPrev = q.z;
    let lAcc = 0, hAcc = 0;
    for (let r = 0; r < R; r++) {
      const u = STEPS[r];
      // Cosine roll-over: horizontal tangent at the plateau top (u=0), curving smoothly down into the cliff face (u=1)
      const curve = 1 - Math.cos(u * Math.PI * 0.5);
      const bump = r > 0 && r < R - 1 ? 0.032 * Math.sin(Math.PI * u) * fbm(q.s * 0.85, u * 2.5, 1.3, sd + 7, 2) * clamp(fall / 0.25, 0, 1) : 0;
      const px = q.x + (ex - q.x) * u;
      const pz = q.z + (ez - q.z) * u;
      const py = r === R - 1 ? ey : (y0 + H - sink * (1 - u)) - fall * curve + bump;
      p.push(px, py, pz);
      if (r > 0) {
        lAcc += Math.hypot(px - pxPrev, py - pyPrev, pz - pzPrev);
        hAcc += Math.hypot(px - pxPrev, pz - pzPrev);
      }
      uv.push((px + q.nx * (lAcc - hAcc)) / 3, (pz + q.nz * (lAcc - hAcc)) / 3);
      // Feather vertex color smoothly from pure top ground [1,1,1] into dusty caprock at the outer edge
      const cf = sstep(0.18, 1.0, u) * (0.55 + 0.45 * (1 - spill));
      col.push(
        1 + (edgeTint[0] - 1) * cf,
        1 + (edgeTint[1] - 1) * cf,
        1 + (edgeTint[2] - 1) * cf,
      );
      pxPrev = px; pyPrev = py; pzPrev = pz;
    }
  }
  const addTri = (u, v, w) => {
    const ax = p[u * 3], ay = p[u * 3 + 1], az = p[u * 3 + 2];
    const bx = p[v * 3] - ax, by = p[v * 3 + 1] - ay, bz = p[v * 3 + 2] - az;
    const cx = p[w * 3] - ax, cy = p[w * 3 + 1] - ay, cz = p[w * 3 + 2] - az;
    const nx = by * cz - bz * cy, ny = bz * cx - bx * cz, nz = bx * cy - by * cx;
    if (nx * nx + ny * ny + nz * nz > 1e-10) idx.push(u, v, w);
  };
  for (let i = 0; i < N; i++) for (let j = 0; j < R - 1; j++) {
    const a = i * R + j, b = a + 1, a2 = a + R, b2 = a2 + 1;
    addTri(a, a2, b2); addTri(a, b2, b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  upWind(g);
  g.computeVertexNormals();
  // buried or plumb rim spans collapse their lip rows: ensure every vertex keeps a unit up-normal (no zero-length normals)
  const Nm = g.attributes.normal;
  for (let i = 0; i < Nm.count; i++) {
    if (Math.hypot(Nm.getX(i), Nm.getY(i), Nm.getZ(i)) < 0.5) Nm.setXYZ(i, 0, 1, 0);
  }
  return g;
}

/**
 * Small weathered caprock spall stones tucked onto the sloped outer crest shoulder of a walkable scarp (strictly
 * outside the walkable outline, clear of ramps/buried joints, well above ground so zero ground-crossing z-fight).
 */
function crestSpallGeometry(st, pos, rows, N, y0, H, buried, pk, seed, keepOff, look) {
  const R = rng((seed * 2246822519) >>> 0);
  const geos = [];
  for (let i = 2; i < N; i += 2) {
    if (buried[i] || pk[i] < 0.9 || R() > 0.34) continue;
    const q = st[i], k = ((rows - 1) * (N + 1) + i) * 3;
    const ex = pos[k], ey = pos[k + 1], ez = pos[k + 2];
    const lipW = Math.hypot(ex - q.x, ez - q.z);
    if (lipW < 0.16) continue;
    const u = 0.55 + 0.42 * R();
    const sx = q.x + (ex - q.x) * u, sz = q.z + (ez - q.z) * u;
    if (keepOff && keepOff(sx, sz)) continue;
    const sy = (y0 + H) * (1 - u) + ey * u - 0.04;
    if (sy - y0 < 0.65) continue;
    const szR = 0.11 + R() * 0.16;
    const ry = szR * (0.34 + R() * 0.22);
    const bg = boulderGeometry(szR, ry, szR * (0.72 + R() * 0.45), Math.floor(R() * 1e9), 1);
    bg.rotateY(R() * 6.28);
    bg.translate(sx, sy, sz);
    geos.push(bg);
  }
  if (!geos.length) return null;
  // Merge directly (no bedOnGround needed: every stone sits well above ground y0 + 0.65)
  let nv = 0;
  const parts = geos.map((g) => { const ng = g.index ? g.toNonIndexed() : g; nv += ng.attributes.position.count; return ng; });
  const P = new Float32Array(nv * 3), Nn = new Float32Array(nv * 3), U = new Float32Array(nv * 2), C = new Float32Array(nv * 3);
  let o = 0;
  for (const ng of parts) {
    P.set(ng.attributes.position.array, o * 3);
    Nn.set(ng.attributes.normal.array, o * 3);
    if (ng.attributes.uv) U.set(ng.attributes.uv.array, o * 2);
    const v = 0.88 + 0.20 * R();
    for (let j = 0; j < ng.attributes.position.count; j++) {
      C[(o + j) * 3] = clamp((look.base[0] * 0.55 + look.dust[0] * 0.45) * v, 0, 1.4);
      C[(o + j) * 3 + 1] = clamp((look.base[1] * 0.55 + look.dust[1] * 0.45) * v, 0, 1.4);
      C[(o + j) * 3 + 2] = clamp((look.base[2] * 0.55 + look.dust[2] * 0.45) * v, 0, 1.4);
    }
    o += ng.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(P, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(Nn, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(U, 2));
  out.setAttribute('color', new THREE.BufferAttribute(C, 3));
  return out;
}

/**
 * Blown sand banked against the foot in patches (desert): a bank from inside the face (buried in it) out 0.4–0.9 m, at
 * most 0.3 m deep at the face (a man at the foot stands in it no deeper than that), its depth wandering along it, its
 * top lumpy — and never lying along the ground: it is at least 9 cm deep to its edge and ends, where it goes straight
 * down 0.6 m (a drift's thin skin on the terrain was two coplanar surfaces, zfight.mjs kind c — user 2026-12-05 "No
 * two coplanar surfaces with different texture"). Drawn in the ground's own material (groundOnDrifts).
 */
function driftGeometry(st, pos, rows, N, rel, pk, y0, seed, keepOff) {
  const R = rng((seed * 1597334677) >>> 0), L = st.L, patches = [], sd = (seed & 0xffff) + 81;
  for (let s = R() * 6; s < L;) { const len = 2.5 + R() * 6; patches.push([s, s + len, 0.12 + R() * 0.18, 1.0 + R() * 1.4]); s += len + 3 + R() * 9; }
  const P = [], U = [], I = [];
  const ACROSS = [-0.35, 0, 0.18, 0.38];   // (then the skirt, straight down from the last)
  const MIN = 0.09, DOWN = 0.6;
  const vert = (x, y, z) => { P.push(x, y, z); U.push(x / 3, z / 3); return P.length / 3 - 1; };
  // a triangle wound to face (dx, dy, dz): the top up, the skirt out from the face, the ends out along the run
  const tri = (a, b, c, dx, dy, dz) => {
    const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2];
    const vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (nx * dx + ny * dy + nz * dz >= 0) I.push(a, b, c); else I.push(a, c, b);
  };
  for (const [a, b, hD, reach] of patches) {
    const cols = [];
    for (let i = 0; i < N; i++) if (st[i].s >= a && st[i].s <= b && pk[i] > 0.95) cols.push(i);
    if (cols.length < 3) continue;
    // a patch must be one run of consecutive stations
    let run = [cols[0]];
    for (let j = 1; j < cols.length; j++) { if (cols[j] !== cols[j - 1] + 1) break; run.push(cols[j]); }
    if (run.length < 3) continue;
    const prof = run.map((i, j) => {
      const q = st[i], t = j / (run.length - 1);
      const env = Math.sin(Math.PI * t) ** 0.6 * clamp(0.7 + 0.55 * fbm(q.s * 0.45, 0.2, 5.1, sd, 2), 0.35, 1.15);
      const far = reach * clamp(0.6 + 0.5 * fbm(q.s * 0.3, 1.7, 2.3, sd + 1, 3), 0.4, 1.1);
      // the face's foot at this station (row nearest y 0)
      let k0 = 0; for (let r = 0; r < rows; r++) { if (pos[(r * (N + 1) + i) * 3 + 1] - y0 >= -0.05) { k0 = (r * (N + 1) + i) * 3; break; } }
      const fx = pos[k0], fz = pos[k0 + 2];
      return ACROSS.map((u) => {
        const lump = u > 0 ? clamp(1 + 0.8 * fbm(q.s * 1.1, u * 3.1, 0.7, sd + 2, 2), 0.35, 1.9) : 1;
        const hh = clamp((u <= 0 ? hD * env : hD * env * (1 - u) ** 1.4) * lump, MIN, 0.3);
        const out = u * far;
        return [fx + q.nx * out, y0 + hh - 0.02, fz + q.nz * out];
      });
    });
    const n = ACROSS.length, base = P.length / 3;
    // the top (columns × profile) and its skirt (a copy of the outer edge, straight down)
    for (const col of prof) { for (const [x, y, z] of col) vert(x, y, z); const [x, , z] = col[n - 1]; vert(x, y0 - DOWN, z); }
    const W = n + 1;
    for (let j = 0; j + 1 < prof.length; j++) {
      const q = st[run[j]];
      for (let c = 0; c + 1 < W; c++) {
        const a0 = base + j * W + c, b0 = a0 + 1, a1 = a0 + W, b1 = a1 + 1, skirt = c === n - 1;
        const d = skirt ? [q.nx, 0, q.nz] : [0, 1, 0];
        tri(a0, a1, b1, ...d); tri(a0, b1, b0, ...d);
      }
    }
    // its two ends: the end profiles, straight down, facing out along the run
    for (const j of [0, prof.length - 1]) {
      const e0 = P.length / 3, o = prof[j === 0 ? 1 : prof.length - 2][1], e = prof[j][1];
      const dx = e[0] - o[0], dz = e[2] - o[2];
      for (const [x, , z] of prof[j]) vert(x, y0 - DOWN, z);
      for (let c = 0; c + 1 < n; c++) { const a0 = base + j * W + c, b0 = a0 + 1, a1 = e0 + c, b1 = a1 + 1; tri(a0, a1, b1, dx, 0, dz); tri(a0, b1, b0, dx, 0, dz); }
    }
  }
  if (!I.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setIndex(I);
  g.computeVertexNormals();
  return g;
}

/**
 * Fallen stone at the foot: blocks and cones in the gullies and recesses (behind the outline: nobody walks there), a
 * thin scree of small stones (≤ 0.18 m) just forward of it. `keepOff`: (x, z) => true where nothing may lie.
 */
function talusGeometry(st, rel, pk, y0, H, seed, keepOff, look) {
  const R = rng((seed ^ 0x5bd1e995) >>> 0), geos = [];
  const N = st.length;
  const add = (x, z, rx, ry, rz, rot, detail = 1) => {
    if (keepOff && keepOff(x, z)) return;
    const g = boulderGeometry(rx, ry, rz, Math.floor(R() * 1e9), detail);
    g.rotateY(rot); g.translate(x, y0 - 0.02, z);
    geos.push(g);
  };
  // stones scattered along the foot: density by the face height, more under gullies
  const step = 0.9;
  for (let s = 0; s < st.L; s += step * (0.6 + R() * 0.8)) {
    const i = Math.min(N - 1, Math.floor((s / st.L) * N));
    const q = st[i];
    if (pk[i] < 0.9) continue;
    const r0 = rel.at(q.s, 0.3);
    const inG = rel.gullies.some((g) => Math.abs(q.s - g.s) < g.w * 0.6);
    const n = inG ? 2 + Math.floor(R() * 3) : R() < 0.3 ? 1 : 0;
    for (let k = 0; k < n; k++) {
      // behind or on the outline: free size (up to the recess); in front: a low scree stone
      const out = (R() ** 1.6) * (inG ? 1.1 : 0.9);
      const recess = Math.min(0, r0.d);
      const back = recess * (0.2 + 0.6 * R());
      const off = out > 0.15 ? out : back;
      const big = off <= 0.02;
      const sz = big ? (0.16 + R() * 0.34) * Math.min(1.4, rel.k) * (inG ? 1.2 : 1) : 0.06 + R() * 0.1;
      const ry = big ? sz * (0.4 + R() * 0.3) : Math.min(0.15, sz * (0.45 + R() * 0.35));
      const along = (R() - 0.5) * 0.8;
      const tx = -q.nz, tz = q.nx;
      add(q.x + q.nx * off + tx * along, q.z + q.nz * off + tz * along, sz, ry, sz * (0.7 + R() * 0.5), R() * 6.3, 0);
    }
  }
  const stones = mergeStones(geos, R, look, y0);
  // a debris cone at each gully's foot: banked against the back of the recess, no more than 15 cm deep where it
  // crosses the outline (a man walking past never wades in it)
  const cones = [];
  for (const g of rel.gullies) {
    let i = 0, best = Infinity;
    for (let j = 0; j < N; j++) { const d = Math.abs(st[j].s - g.s); if (d < best) { best = d; i = j; } }
    const q = st[i];
    if (pk[i] < 0.95 || (keepOff && keepOff(q.x + q.nx * 0.5, q.z + q.nz * 0.5))) continue;
    const D = Math.max(0, -rel.at(q.s, 0.3).d * 0.85);
    if (D < 0.15) continue;
    const Rr = D + 0.4, Hc = Math.min(0.42 * H, 0.15 / (0.4 / Rr) ** 1.3, 1.6);
    cones.push(debrisCone(q.x - q.nx * D, q.z - q.nz * D, q.nx, q.nz, Rr, Math.max(0.2, Math.min(g.w * 0.55, Rr * 1.3)), Hc, y0, R, look));
  }
  const parts = [stones, ...cones].filter(Boolean);
  return parts.length ? joinGeos(parts) : null;
}

/** A half cone of fallen stone from an apex against a face (x, z), spreading out along (nx, nz): reach R, half width W. */
function debrisCone(x, z, nx, nz, Rr, Wd, Hc, y0, R, look) {
  const tx = -nz, tz = nx, RINGS = 5, SEG = 10, pos = [], col = [], uv = [], idx = [];
  for (let j = 0; j <= RINGS; j++) {
    const u = j / RINGS;
    for (let k = 0; k <= SEG; k++) {
      const a = -Math.PI / 2 + (Math.PI * k) / SEG, ca = Math.cos(a), sa = Math.sin(a);
      // angular scree fan: jagged radial ridges & rock-tinted vertex colour grading into foot dust
      const jitter = j === 0 || j === RINGS ? 1 : 0.86 + 0.28 * R();
      const px = x + nx * (Rr * u * ca * jitter - 0.2 * (1 - ca)) + tx * Wd * u * sa * jitter;
      const pz = z + nz * (Rr * u * ca * jitter - 0.2 * (1 - ca)) + tz * Wd * u * sa * jitter;
      const lump = j === 0 || j === RINGS ? 0 : 0.26 * (R() - 0.48) * Hc * (1 - 0.5 * u);
      const y = y0 - 0.05 + Math.max(0, Hc * (1 - u) ** 1.45 + lump) - (j === RINGS ? 0.12 : 0);   // (the edge dives under the ground)
      pos.push(px, y, pz); uv.push(px / 2.2, pz / 2.2);
      const v = 0.78 + 0.26 * R(), dm = sstep(0.15, 0.9, u);
      const cr = look.base[0] * 0.82 * (1 - dm) + look.dust[0] * 0.84 * dm;
      const cg = look.base[1] * 0.82 * (1 - dm) + look.dust[1] * 0.84 * dm;
      const cb = look.base[2] * 0.82 * (1 - dm) + look.dust[2] * 0.84 * dm;
      col.push(clamp(cr * v, 0, 1.4), clamp(cg * v, 0, 1.4), clamp(cb * v, 0, 1.4));
    }
  }
  const W = SEG + 1;
  for (let j = 0; j < RINGS; j++) for (let k = 0; k < SEG; k++) { const a = j * W + k, b = a + 1, c = a + W, d = c + 1; idx.push(a, c, d, a, d, b); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  upWind(g);
  return bedOnGround(g, y0);   // (its thin rim cut at 7 cm and hung plumb into the ground)
}

/**
 * The ramps a scarp meets ({a: [x, z, y], b: [x, z, y], width}): plumb points along their high halves (the face stays on
 * the outline where a ramp lands on the rim) and a keep-off test for the fallen stone (nothing on a ramp or its foot).
 * @returns {{plumb: number[][], keepOff: (x: number, z: number) => boolean}}
 */
export function rampGuards(ramps = [], margin = 0.8) {
  const plumb = [], segs = [];
  for (const r of ramps) {
    if (!r?.a || !r?.b) continue;
    const [ax, az, ay] = r.a, [bx, bz, by] = r.b, w = r.width ?? 3;
    // along the whole ramp (a switchback runs along the face it climbs), widest at its high end
    const L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L / 1.5));
    for (let k = 0; k <= n; k++) { const t = k / n, y = ay + (by - ay) * t; plumb.push([ax + (bx - ax) * t, az + (bz - az) * t, w / 2 + (y > 0.3 ? 0.7 + 0.5 * Math.min(1, y / Math.max(ay, by, 0.01)) : 0.5)]); }
    segs.push([ax, az, bx, bz, w / 2 + margin]);
  }
  const keepOff = (x, z) => segs.some(([ax, az, bx, bz, hw]) => {
    const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1, t = clamp(((x - ax) * dx + (z - az) * dz) / L2, -0.05, 1.05);
    return Math.hypot(ax + dx * t - x, az + dz * t - z) < hw;
  });
  return { plumb, keepOff };
}

// ------------------------------------------------------------------ the massif (dressing.js buildCliff, no snow)

/** Do segments ab and cd cross (proper intersection)? */
function segX(a, b, c, d) {
  const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const d1 = o(c, d, a), d2 = o(c, d, b), d3 = o(a, b, c), d4 = o(a, b, d);
  return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0)) && d1 !== 0 && d2 !== 0 && d3 !== 0 && d4 !== 0;
}

/** Mitred inward offset of a CCW polygon (dressing.js offsetPoly's twin: miter capped at 3 × dist). */
function offsetPoly(poly, dist) {
  const n = poly.length, en = [];
  for (let i = 0; i < n; i++) { const [ax, az] = poly[i], [bx, bz] = poly[(i + 1) % n], l = Math.hypot(bx - ax, bz - az) || 1; en.push([(bz - az) / l, -(bx - ax) / l]); }
  return poly.map(([x, z], i) => {
    const [px, pz] = en[(i - 1 + n) % n], [qx, qz] = en[i];
    let mx = px + qx, mz = pz + qz; const k = 1 + px * qx + pz * qz;
    mx = k > 1e-3 ? mx / k : px; mz = k > 1e-3 ? mz / k : pz;
    const L = Math.hypot(mx, mz); if (L > 3) { mx *= 3 / L; mz *= 3 / L; }
    return [x - mx * dist, z - mz * dist];
  });
}

/**
 * A `cliff` massif on a map without snow: the legacy massif's plan and mass (dressing.js buildCliff: its fracture
 * columns, batter, broken top, abutments, tapers, edge extension) drawn at a finer step with the jointed, bedded relief
 * (rockRelief) in place of its smooth columns and ruler-straight 2.3 m ledges, the rock's strata kept level, the colour
 * layer (beds, recess shade, streaks, dust), and fallen stone at the foot. Gameplay measures the legacy mesh, vertex for
 * vertex (engine/gameplay-geometry.js): within `footSafe` m of the ground the face never stands forward of it.
 * @param {object} p buildCliff's params + theater
 * @param {(p: object) => THREE.Group} legacy dressing.js buildCliff with the legacy path forced
 * @param {(poly: number[][], W: number, D: number, out: number) => number[][]} extend world/edge-extend.js
 */
export function buildNaturalCliff(p, legacy, extend) {
  const sig = cliffSig(p), pre = PREPARED.get(sig);
  if (pre) { PREPARED.delete(sig); return pre; }
  return runSync(naturalCliffG(p, legacy, extend));
}

/**
 * Natural massifs built ahead as sliced jobs (the map build's own pass, world/map-builder.js: the E08 bluff took ~180 ms
 * in one task — verify r1); buildNaturalCliff hands out the one built for the same parameters. Keyed by the parameters
 * (JSON, functions left out); emptied at each map build's pass.
 */
const PREPARED = new Map();
const cliffSig = (p) => JSON.stringify(p, (k, v) => (typeof v === 'function' ? undefined : v));
export function clearPreparedCliffs() { PREPARED.clear(); }
export function* prepareNaturalCliffG(p, legacy, extend) {
  const sig = cliffSig(p);
  if (!PREPARED.has(sig)) PREPARED.set(sig, yield* naturalCliffG(p, legacy, extend));
}

function* naturalCliffG(p, legacy, extend) {
  const old = legacy(p), oldMesh = old.children[0];
  const h = p.h ?? 6, ox = p.x ?? 0, oz = p.z ?? 0, rot = p.rot ?? 0, c = Math.cos(rot), s = Math.sin(rot);
  const own = (p.artPoints || p.points || []).map((q) => (Array.isArray(q) ? q : [q.x, q.z]));
  const raw = p.edge && own.length >= 3 ? extend(own, p.edge.W, p.edge.D, p.edge.out) : own;
  const ownBox = own.length >= 3 ? [Math.max(...own.map((q) => q[0])) - Math.min(...own.map((q) => q[0])), Math.max(...own.map((q) => q[1])) - Math.min(...own.map((q) => q[1]))] : null;
  let poly = raw.length >= 3 ? raw.map(([x, z]) => { const dx = x - ox, dz = z - oz; return [dx * c + dz * s, -dx * s + dz * c]; })
    : [[-(p.w ?? 10) / 2, -(p.d ?? 4) / 2], [(p.w ?? 10) / 2, -(p.d ?? 4) / 2], [(p.w ?? 10) / 2, (p.d ?? 4) / 2], [-(p.w ?? 10) / 2, (p.d ?? 4) / 2]];
  if (area2(poly) < 0) poly = poly.reverse();
  // the finer ring (edgeOf: source edge + fraction, for the mitred insets)
  // (past the map edge, over the apron, a coarser step: seen far off at the edge of a zoomed-out view only)
  const res = clamp(Math.sqrt(clamp(h / 4, 0.35, 2.2)), 0.8, 1.35);   // (sampling at the relief's own scale)
  const STEP = 0.55 * res, ring = [], edgeOf = [];
  const toWorld = (lx, lz) => [ox + lx * c - lz * s, oz + lx * s + lz * c];
  const offMap = (lx, lz) => { if (!p.edge) return false; const [wx, wz] = toWorld(lx, lz); return wx < -3 || wz < -3 || wx > p.edge.W + 3 || wz > p.edge.D + 3; };
  for (let i = 0; i < poly.length; i++) {
    const [ax, az] = poly[i], [bx, bz] = poly[(i + 1) % poly.length], L = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.round(L / (offMap((ax + bx) / 2, (az + bz) / 2) ? 1.5 : STEP)));
    for (let k = 0; k < n; k++) { ring.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n]); edgeOf.push([i, k / n]); }
  }
  const seed = seedOf(p.id ?? 'cliff') & 0xffff;
  const flat = !!(p.flatTop || p.walkways?.length);
  const look = lookOf(p.theater);
  // the relief over the run, then a station on each joint's floor and lips (on the same outline edge: the run's length
  // and every other station's arc are unchanged)
  let arc = 0;
  { const n0 = ring.length; for (let i = 0; i < n0; i++) { const q = ring[i], nq = ring[(i + 1) % n0]; arc += Math.hypot(nq[0] - q[0], nq[1] - q[1]); } }
  const rel = rockRelief(seed * 7919 + 13, arc, h, { closed: true, gullies: arc > 14 && !flat, bedK: look.bedK, blockK: look.blockK });
  if (due()) yield;
  {
    const n0 = ring.length, a0 = []; let acc = 0;
    for (let i = 0; i < n0; i++) { a0.push(acc); const q = ring[i], nq = ring[(i + 1) % n0]; acc += Math.hypot(nq[0] - q[0], nq[1] - q[1]); }
    // (every joint's floor; the lips of the master joints only — the open ones; nothing off the map)
    const want = [...rel.blocks.slice(1, -1), ...rel.master.flatMap((b) => [b - rel.jw * 0.98, b + rel.jw * 0.98])].sort((x, y) => x - y);
    const R2 = [], E2 = [];
    let w = 0;
    for (let i = 0; i < n0; i++) {
      R2.push(ring[i]); E2.push(edgeOf[i]);
      const j = (i + 1) % n0, s0 = a0[i], s1 = i + 1 < n0 ? a0[i + 1] : acc;
      while (w < want.length && want[w] <= s0) w++;
      if (j === 0 || edgeOf[j][0] !== edgeOf[i][0] || offMap(ring[i][0], ring[i][1])) continue;   // (only within one outline edge)
      while (w < want.length && want[w] < s1) {
        const t = (want[w] - s0) / (s1 - s0);
        if (t > 0.12 && t < 0.88) { R2.push([ring[i][0] + (ring[j][0] - ring[i][0]) * t, ring[i][1] + (ring[j][1] - ring[i][1]) * t]); E2.push([edgeOf[i][0], edgeOf[i][1] + (edgeOf[j][1] - edgeOf[i][1]) * t]); }
        w++;
      }
    }
    ring.length = 0; ring.push(...R2); edgeOf.length = 0; edgeOf.push(...E2);
  }
  const N = ring.length;
  const toLocal = ([x, z]) => { const dx = x - ox, dz = z - oz; return [dx * c + dz * s, -dx * s + dz * c]; };
  const abutSegs = (p.abut || []).map(([a, b, set]) => [toLocal(a), toLocal(b), set || 0]);
  const onSeg = ([x, z], [[ax, az], [bx, bz]]) => {
    const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
    return Math.hypot(ax + dx * t - x, az + dz * t - z) < 0.02;
  };
  const abut = ring.map((q) => abutSegs.reduce((m, sg) => (onSeg(q, sg) ? Math.max(m, sg[2]) : m), -1));
  // near an abutment the new relief fades out (the legacy face there is what meets the concrete)
  const abutNear = ring.map((q) => { let m = 1; for (const sg of abutSegs) { const [[ax, az], [bx, bz]] = sg, dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1, t = clamp(((q[0] - ax) * dx + (q[1] - az) * dz) / L2, 0, 1); m = Math.min(m, sstep(0.3, 2.5, Math.hypot(ax + dx * t - q[0], az + dz * t - q[1]))); } return m; });
  const floor = p.taperFloor ?? 2.2;
  const tapers = (p.taper || []).map((q) => ({ at: q.at, r: Math.max(0.5, q.r ?? 6), h: Math.min(h, Math.max(floor + 0.3, q.h ?? floor + 0.5)) }));
  const squeeze = tapers.length && h > floor + 0.3 ? (lx, lz, y) => {
    if (y <= floor) return y;
    const wx = ox + lx * c - lz * s, wz = oz + lx * s + lz * c;
    let top = h;
    for (const q of tapers) { const u = Math.min(1, Math.hypot(wx - q.at[0], wz - q.at[1]) / q.r), k = u * u * (3 - 2 * u); top = Math.min(top, q.h + (h - q.h) * k); }
    return floor + ((y - floor) * (top - floor)) / (h - floor);
  } : (lx, lz, y) => y;
  const nrm = ring.map((_, i) => {
    const [ax, az] = ring[(i - 1 + N) % N], [bx, bz] = ring[(i + 1) % N], l = Math.hypot(bx - ax, bz - az) || 1;
    return [(bz - az) / l, -(bx - ax) / l];
  });
  let arc2 = 0;
  const arcs = ring.map((q, i) => { const a = arc2; const nq = ring[(i + 1) % N]; arc2 += Math.hypot(nq[0] - q[0], nq[1] - q[1]); return a; });
  const thick = ring.map(([x, z], i) => rayThickness({ x, z, nx: nrm[i][0], nz: nrm[i][1] }, poly));
  const pw = ownBox && raw !== own ? ownBox[0] : Math.max(...poly.map((q) => q[0])) - Math.min(...poly.map((q) => q[0]));
  const pd = ownBox && raw !== own ? ownBox[1] : Math.max(...poly.map((q) => q[1])) - Math.min(...poly.map((q) => q[1]));
  // a narrow diagonal cliff (e.g. M4 cliff_hq) has a wide AABB but thin cross-section: cap visual batter by real thickness
  const ownThick = thick.filter((_, i) => !offMap(ring[i][0], ring[i][1])).sort((a, b) => a - b);
  const narrowW = ownThick.length ? ownThick[Math.floor(ownThick.length * 0.25)] : Math.min(pw, pd);
  const legacyBatK = flat ? Math.min(0.3, 0.08 * h) : Math.min(0.3 * h, 0.2 * Math.min(pw, pd));
  const batK = flat ? legacyBatK : Math.min(legacyBatK, 0.18 * narrowW);
  const footSafe = p.footSafe ?? 2.0;
  // the legacy face's displacement at (x, z, y): dressing.js buildCliff's rows (levelsL of them, y −1.5 to h), linear between
  const levelsL = Math.max(5, Math.ceil((h + 1.5) / 1.4));
  const legacyRow = (x, z, yv) => {
    const col = fbm(x * 0.2 + z * 0.07, yv * 0.07, z * 0.2 - x * 0.05, seed, 4), fine = fbm(x * 1.1, yv * 0.9, z * 1.1, seed + 9, 2);
    return 2.1 * col + 0.35 * fine + 0.3 * (Math.round(yv / 2.3) * 2.3 - yv) - legacyBatK * Math.pow(Math.max(0, yv / h), 1.15);
  };
  // (each column's legacy rows once: a column's points are all at one x, z)
  const legRows = new Map();
  const legacyAt = (k, x, z, yv) => {
    const f = clamp(((yv + 1.5) / (h + 1.5)) * levelsL, 0, levelsL - 1e-6), l0 = Math.floor(f), t = f - l0;
    let rowsK = legRows.get(k);
    if (!rowsK) legRows.set(k, rowsK = new Float64Array(levelsL + 1).fill(NaN));
    const row = (l) => { if (Number.isNaN(rowsK[l])) rowsK[l] = legacyRow(x, z, -1.5 + ((h + 1.5) * l) / levelsL); return rowsK[l]; };
    return row(l0) * (1 - t) + row(l0 + 1) * t;
  };
  // rows: −1.5 (buried) to h, every ~0.42 m (denser at the foot)
  const ys = [];
  for (let y = -1.5; y < h - 0.2; y += y < 0.8 ? 0.32 : 0.42 * res) ys.push(y);
  ys.push(h);
  const levels = ys.length - 1;
  const pos = [], uv = [], colr = [], idx = [], top = [], offs = new Map(), cc = [0, 0, 0];
  const baseXZ = [], disp = [], nrmC = new Float32Array(N * 2);
  for (let i = 0; i < N; i++) { nrmC[i * 2] = nrm[i][0]; nrmC[i * 2 + 1] = nrm[i][1]; }
  const tile = 4.5;
  const offAt = (dist) => { const key = Math.round(dist * 1000); let O = offs.get(key); if (!O) offs.set(key, O = offsetPoly(poly, dist)); return O; };
  const foot = [];   // the face at y ≈ 0 (the talus line): [x, z, nx, nz, s, d]
  // (the rows stay under the column's own crest: on a low step whose rolling crest dipped below them the face folded
  // over into the top — a z-fight with it)
  // (never under 35 cm: a low step's crest sinking to the ground lay its top flat on the face and the terrain: z-fight)
  const crestOf = ring.map(([x, z], k) => Math.max(0.35, flat ? h - 0.1 - 0.3 * Math.abs(fbm(x * 0.2, 3.1, z * 0.2, seed + 3, 3)) : h + 0.9 * fbm(x * 0.2, 3.1, z * 0.2, seed + 3, 3) - 0.5 * rel.at(arcs[k], h).gully));
  for (let l = 0; l <= levels; l++) {
    const y = ys[l];
    for (let i = 0; i <= N; i++) {
      const k = i % N, [x, z] = ring[k], [nx, nz] = nrm[k];
      // the legacy terms at this point (its smooth fracture columns carry the massif's plan; its fine / ledge terms go)
      const col = fbm(x * 0.2 + z * 0.07, y * 0.07, z * 0.2 - x * 0.05, seed, 4);
      const fine = fbm(x * 1.1, y * 0.9, z * 1.1, seed + 9, 2);
      const ledge = Math.round(y / 2.3) * 2.3 - y;
      const tt = Math.max(0, y / h);
      const bat = batK * Math.pow(tt, 1.15);
      // (the legacy face as gameplay measured it: its own rows, ~1.4 m apart, with straight faces between them — not the
      // 2.3 m sawtooth sampled finely, whose jumps folded the face over at each ledge)
      const dLeg = l === levels ? Math.max(-0.2, 2.1 * col + 0.35 * fine) - bat : legacyAt(k, x, z, y);
      const R0 = rel.at(arcs[k], y), am = abutNear[k];
      let d = (l === levels ? Math.max(-0.2, 2.1 * col + 0.6 * R0.d) : 2.1 * col + R0.d * am + (1 - am) * (0.35 * fine + 0.3 * ledge)) - bat;
      // a thin tongue is never cut through (its converging faces crossed and the cap folded over at the tip)
      d = Math.max(d, Math.min(dLeg, -0.4 * thick[k]));
      // never forward of the legacy face near the ground (what the nav, the bodies and the walkers were built on), never
      // far behind it either (no slit between a man and the rock he stops at)
      if (y < footSafe + 0.6) {
        const w = sstep(footSafe, footSafe + 0.6, y);
        const lo = Math.min(d, dLeg + 0.04), hi = Math.max(lo, dLeg - 0.75);
        d = (1 - w) * hi + w * d;
      }
      const crestY = crestOf[k];
      // (the column's rows stretched to its own crest, spacing kept: rows squeezed under a low crest made near-flat strips
      // that z-fought with the top)
      // (…from the foot up: under it the rows keep their own heights, the same in every column — a column's foot rows
      // lifted or lowered against its neighbour's slanted the face through the ground, a band of contact with the
      // terrain: zfight.mjs kind c, user 2026-12-05 "No two coplanar surfaces with different texture")
      const fy = Math.min(0.5, 0.5 * crestY);
      const yStretch = y <= fy ? y : fy + ((y - fy) * (crestY - fy)) / (h - fy);
      const yy = l === levels ? crestY
        : Math.min(yStretch + (l > 0 ? 0.12 * fine * Math.min(1, (crestY - yStretch) / 0.3) : 0), crestY - 0.05);
      const O = offAt(bat), [e, t] = edgeOf[k];
      const on = abut[k] >= 0;
      const A = on ? poly[e] : O[e], B = on ? poly[(e + 1) % poly.length] : O[(e + 1) % O.length];
      // Eroded rounded crest shoulder: gently curve the upper ~24% of the cliff face inward before meeting the cap
      // (only on cliffs ≥ 2.5 m tall & thick enough so tiny rocks/spurs never pinch; off at concrete abutments)
      const ttTop = !on && h >= 2.5 && yy > footSafe + 0.7 ? sstep(0.76, 1.0, yy / Math.max(0.5, crestY)) : 0;
      const shoulder = ttTop > 0 ? clamp(0.10 + 0.14 * Math.min(1, h / 6), 0.10, 0.24) * ttTop * ttTop * clamp((thick[k] - 1.5) / 4.5, 0, 1) : 0;
      const dd = on ? Math.min(0, 0.5 * (2.1 * col + 0.35 * fine)) - 0.03 - abut[k] : d + bat - shoulder;
      const bx = A[0] + (B[0] - A[0]) * t, bz = A[1] + (B[1] - A[1]) * t, px = bx + nx * dd, pz = bz + nz * dd;
      baseXZ.push(bx, bz); disp.push(dd);
      const ys2 = squeeze(px, pz, yy);
      pos.push(px, ys2, pz);
      uv.push((i === N ? arc : arcs[k]) / tile, (ys2 + 0.4 * fbm(arcs[k] * 0.05, 0.1, 0.9, seed + 7, 2)) / tile);
      faceColour(look, { ...R0, d: R0.d * am }, Math.max(0, ys2), h, arcs[k], seed, cc, rel);
      // Feather the top ~1.1 m of rock colour smoothly into the cap tone (organic fbm spill down cracks)
      if (!on && crestY > 1.0) {
        const capSpill = clamp(0.5 + 0.65 * fbm(arcs[k] * 0.45, 2.3, 1.7, seed + 71, 2), 0.2, 1.0);
        const cf = sstep(crestY - 1.15 * capSpill, crestY, ys2) * 0.42;
        if (cf > 0.001) {
          for (let c2 = 0; c2 < 3; c2++) cc[c2] = clamp(cc[c2] * (1 - cf) + look.cap[c2] * cf, 0, 1.4);
        }
      }
      colr.push(cc[0], cc[1], cc[2]);
      if (l === levels && i < N) top.push([px, yy, pz]);
      if (i < N && Math.abs(y) < 0.17 && !on && !offMap(px, pz)) foot.push({ x: px, z: pz, nx, nz, s: arcs[k], d: R0.d });
    }
    if (due()) yield;
  }
  const W = N + 1;
  relaxColumns(pos, baseXZ, disp, nrmC, levels + 1, N, (i) => { const q = ring[i], n = ring[(i + 1) % N], dx = n[0] - q[0], dz = n[1] - q[1], l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l]; });
  plumbFoot(pos, levels + 1, W, 0);
  for (let i = 0; i < N; i++) { const q = (levels * W + i) * 3; top[i][0] = pos[q]; top[i][2] = pos[q + 2]; }   // (the rim as untangled)
  for (let l = 0; l < levels; l++) for (let i = 0; i < N; i++) {
    const a = l * W + i, b = a + 1, c2 = a + W, d2 = c2 + 1;
    idx.push(a, d2, b, a, c2, d2);
  }
  // the broken top: one heightfield sheet over the rim (Steiner points inside it, art/rock-scarp.js capSheet), rising
  // into the legacy cap's rolling top within ~2.5 m of the rim, never steeper than ~40° from it (the legacy rings of
  // mitred insets crossed at thin tongues and tight bends and folded: faces audit cause 5)
  const base = pos.length / 3;
  const rimY = (x, z) => Math.max(0.35, flat ? h - 0.1 - 0.3 * Math.abs(fbm(x * 0.2, 3.1, z * 0.2, seed + 3, 3)) : h + 0.9 * fbm(x * 0.2, 3.1, z * 0.2, seed + 3, 3));
  const capY = (x, z, dR) => {
    const k = sstep(0, 2.5, dR), y0r = rimY(x, z) + 0.05;
    const target = flat ? h - 0.06 - 0.14 * Math.abs(fbm(x * 0.3, 7.7, z * 0.3, seed + 5, 3))
      : h + 0.6 + 1.6 * fbm(x * 0.09, 7.7, z * 0.09, seed + 5, 3) + 0.4 * fbm(x * 0.5, 1.3, z * 0.5, seed + 6, 2);
    let y = y0r * (1 - k) + target * k;
    if (!flat) y = clamp(y, y0r, y0r + 0.85 * dR);
    return squeeze(x, z, y);
  };
  simplifyRim(top, ring.map((q) => [q[0], q[1]]), (i, x, z) => {   // (towards the outline itself: its mitred inset may cross at a thin tongue)
    const ysNew = squeeze(x, z, top[i][1]);
    for (const j of i === 0 ? [0, N] : [i]) { const q = (levels * W + j) * 3; pos[q] = x; pos[q + 1] = ysNew; pos[q + 2] = z; }
  });
  // (its inner points fine near the rim and coarse inside — constrained Delaunay, no slivers: art/rock-cap.js — and
  // coarser still past the map edge)
  if (due()) yield;
  const sheet = yield* capSheetG(top.map(([x, y, z]) => [x, squeeze(x, z, y), z]), capY, { seed: seed * 31 + 7, coarse: p.edge ? offMap : null });
  // cap plan UVs at 6 m a repeat (matching the 4.5 m face crispness) + smooth vertex-colour transition across the rim
  const cuv = [], ccol = [];
  const nvCap = sheet.pos.length / 3;
  for (let i = 0; i < nvCap; i++) {
    const cx = sheet.pos[i * 3], cy = sheet.pos[i * 3 + 1], cz = sheet.pos[i * 3 + 2];
    cuv.push(cx / 6 + 0.37, cz / 6 + 0.61);
    const nW = 0.94 + 0.12 * fbm(cx * 0.18, cy * 0.15, cz * 0.18, seed + 61, 3) + 0.05 * fbm(cx * 0.7, 0.5, cz * 0.7, seed + 67, 2);
    if (i < N) {
      // rim vertex: bridge the face's rim shade into the cap's base tone (no harsh two-tone knife seam)
      const q = (levels * W + i) * 3;
      ccol.push(
        clamp(colr[q] * 0.52 + look.cap[0] * nW * 0.48, 0, 1.4),
        clamp(colr[q + 1] * 0.52 + look.cap[1] * nW * 0.48, 0, 1.4),
        clamp(colr[q + 2] * 0.52 + look.cap[2] * nW * 0.48, 0, 1.4),
      );
    } else {
      ccol.push(clamp(look.cap[0] * nW, 0, 1.4), clamp(look.cap[1] * nW, 0, 1.4), clamp(look.cap[2] * nW, 0, 1.4));
    }
  }
  // two meshes: the face (+ the fallen stone) in the cliff's rock, the broken top in the rock-top material; their
  // vertices are apart (the cap's own rim ring: a sharp edge)
  const faceN = base, faceI = idx.length;
  const part = (v0, v1, i0, i1) => {
    const q = new THREE.BufferGeometry();
    q.setAttribute('position', new THREE.Float32BufferAttribute(pos.slice(v0 * 3, v1 * 3), 3));
    q.setAttribute('uv', new THREE.Float32BufferAttribute(uv.slice(v0 * 2, v1 * 2), 2));
    q.setAttribute('color', new THREE.Float32BufferAttribute(colr.slice(v0 * 3, v1 * 3), 3));
    q.setIndex(idx.slice(i0, i1).map((k) => k - v0));
    q.computeVertexNormals();
    return q;
  };
  const gFace = part(0, faceN, 0, faceI);
  const gCap = new THREE.BufferGeometry();
  gCap.setAttribute('position', new THREE.Float32BufferAttribute(sheet.pos, 3));
  gCap.setAttribute('uv', new THREE.Float32BufferAttribute(cuv, 2));
  gCap.setAttribute('color', new THREE.Float32BufferAttribute(ccol, 3));
  gCap.setIndex(sheet.idx);
  gCap.computeVertexNormals();
  if (tapers.length) {
    const P = gCap.attributes.position, Nm = gCap.attributes.normal;
    for (let i = 0; i < Nm.count; i++) {
      if (Nm.getY(i) >= 0.5) continue;
      const lx = P.getX(i), lz = P.getZ(i), wx = ox + lx * c - lz * s, wz = oz + lx * s + lz * c;
      if (!tapers.some((q) => Math.hypot(wx - q.at[0], wz - q.at[1]) < q.r)) continue;
      const nx = 0.3 * Nm.getX(i), nz = 0.3 * Nm.getZ(i), l2 = Math.hypot(nx, 0.9, nz);
      Nm.setXYZ(i, nx / l2, 0.9 / l2, nz / l2);
    }
  }
  // Weld / smooth-blend vertex normals by exact 3D rim position between gFace top row and gCap rim (capSheetG may
  // simplify collinear rim points, so match by position rather than raw index) — keeps concrete abutments sharp
  {
    const fP = gFace.attributes.position, fN = gFace.attributes.normal;
    const cP = gCap.attributes.position, cN = gCap.attributes.normal;
    const rKey = (x, y, z) => `${Math.round(x * 200)},${Math.round(y * 200)},${Math.round(z * 200)}`;
    const rimMap = new Map();
    for (let i = 0; i < N; i++) {
      if (abut[i] >= 0) continue;
      const fi = levels * W + i;
      rimMap.set(rKey(fP.getX(fi), fP.getY(fi), fP.getZ(fi)), i);
    }
    const weldedCols = new Set();
    for (let j = 0; j < cP.count; j++) {
      const i = rimMap.get(rKey(cP.getX(j), cP.getY(j), cP.getZ(j)));
      if (i === undefined) continue;
      const fi = levels * W + i;
      const ax = fN.getX(fi) * 0.45 + cN.getX(j) * 0.55;
      const ay = fN.getY(fi) * 0.45 + cN.getY(j) * 0.55;
      const az = fN.getZ(fi) * 0.45 + cN.getZ(j) * 0.55;
      const al = Math.hypot(ax, ay, az) || 1;
      const nx = ax / al, ny = ay / al, nz = az / al;
      fN.setXYZ(fi, nx, ny, nz);
      cN.setXYZ(j, nx, ny, nz);
      if (i === 0) fN.setXYZ(levels * W + N, nx, ny, nz);
      weldedCols.add(i);
    }
    // Also soften any collinear rim vertex dropped by capSheetG (interpolate its welded neighbours) and row levels - 1
    for (let i = 0; i < N; i++) {
      if (abut[i] >= 0) continue;
      const fi = levels * W + i;
      if (!weldedCols.has(i)) {
        const ax = fN.getX(fi) * 0.45, ay = fN.getY(fi) * 0.45 + 0.55, az = fN.getZ(fi) * 0.45;
        const al = Math.hypot(ax, ay, az) || 1;
        fN.setXYZ(fi, ax / al, ay / al, az / al);
        if (i === 0) fN.setXYZ(levels * W + N, ax / al, ay / al, az / al);
      }
      if (levels >= 2) {
        const fi2 = (levels - 1) * W + i;
        const nx = fN.getX(fi), ny = fN.getY(fi), nz = fN.getZ(fi);
        const bx = fN.getX(fi2) * 0.72 + nx * 0.28, by = fN.getY(fi2) * 0.72 + ny * 0.28, bz = fN.getZ(fi2) * 0.72 + nz * 0.28;
        const bl = Math.hypot(bx, by, bz) || 1;
        fN.setXYZ(fi2, bx / bl, by / bl, bz / bl);
        if (i === 0) fN.setXYZ((levels - 1) * W + N, bx / bl, by / bl, bz / bl);
      }
    }
    fN.needsUpdate = true;
    cN.needsUpdate = true;
  }
  steepUV(gCap, 6, 0.7, [0.37, 0.61]);   // (a steep fall into a notch: textured from the side, not smeared down it)
  // fallen stone at the foot, in the face's draw (decoration: gameplay measures the legacy massif alone, on the face mesh)
  let drawn = gFace;
  if (due()) yield;
  if (p.talus !== false && foot.length > 8) {
    const st = foot; st.L = arc;
    const tal = footStones(st, rel, seed, p.keepOff || null, look);
    if (tal) drawn = joinGeos([gFace, tal]);
  }
  setGameplayGeometry(drawn, oldMesh.geometry);
  setGameplayGeometry(gCap, emptyGameplay());
  const set = p.rockMat || 'rock';
  const m = new THREE.Mesh(drawn, scarpMaterial(set));
  m.castShadow = true; m.receiveShadow = true;
  m.name = 'dressing:cliff';
  const cm = new THREE.Mesh(gCap, capMaterial(set));   // (the legacy massif's own rock, drawn from both sides)
  cm.castShadow = true; cm.receiveShadow = true;
  cm.name = 'dressing:cliff_top';
  const grp = new THREE.Group(); grp.add(m, cm); grp.name = 'dressing:cliff';
  return grp;
}

/** One indexed geometry from several (position, normal, uv, colour — white where a part has none). */
function joinGeos(list) {
  if (list.length === 1) return list[0];
  let nv = 0, ni = 0;
  for (const g of list) { nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
  const P = new Float32Array(nv * 3), Nn = new Float32Array(nv * 3), U = new Float32Array(nv * 2), C = new Float32Array(nv * 3).fill(1);
  const I = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  let ov = 0, oi = 0;
  for (const g of list) {
    if (!g.attributes.normal) g.computeVertexNormals();
    const n = g.attributes.position.count;
    P.set(g.attributes.position.array, ov * 3); Nn.set(g.attributes.normal.array, ov * 3);
    if (g.attributes.uv) U.set(g.attributes.uv.array, ov * 2);
    if (g.attributes.color) C.set(g.attributes.color.array, ov * 3);
    if (g.index) { const a = g.index.array; for (let i = 0; i < a.length; i++) I[oi + i] = a[i] + ov; oi += a.length; }
    else { for (let i = 0; i < n; i++) I[oi + i] = ov + i; oi += n; }
    ov += n;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(P, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(Nn, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(U, 2));
  out.setAttribute('color', new THREE.BufferAttribute(C, 3));
  out.setIndex(new THREE.BufferAttribute(I, 1));
  out.computeBoundingBox(); out.computeBoundingSphere();
  return out;
}

/** Scree and fallen blocks along a massif's foot line ({x, z, nx, nz, s, d} at y ≈ 0, local frame). */
function footStones(foot, rel, seed, keepOff, look) {
  const R = rng((seed * 2654435761) >>> 0), geos = [];
  const add = (x, z, rx, ry, rz, rot, detail) => {
    if (keepOff && keepOff(x, z)) return;
    const g = boulderGeometry(rx, ry, rz, Math.floor(R() * 1e9), detail);
    g.rotateY(rot); g.translate(x, -0.03, z);
    geos.push(g);
  };
  let acc = 0;
  for (let i = 0; i < foot.length; i++) {
    const q = foot[i], prev = foot[(i - 1 + foot.length) % foot.length];
    acc += Math.hypot(q.x - prev.x, q.z - prev.z);
    if (acc < 0.8) continue;
    acc = R() * 0.4;
    const inG = rel.gullies.some((g) => Math.abs(q.s - g.s) < g.w * 0.6);
    const n = inG ? 3 + Math.floor(R() * 3) : R() < 0.5 ? 1 + (R() < 0.3 ? 1 : 0) : 0;
    for (let k = 0; k < n; k++) {
      const big = R() < (inG ? 0.45 : 0.18);
      // a big block lies against the face (half in it), a scree stone up to ~1.2 m out, low
      const off = big ? -0.15 - R() * 0.3 : 0.05 + (R() ** 1.5) * 1.1;
      const sz = big ? (0.2 + R() * 0.32) * Math.min(1.5, rel.k) : 0.06 + R() * 0.1;
      const ry = big ? sz * (0.4 + R() * 0.3) : Math.min(0.15, sz * (0.45 + R() * 0.35));
      const along = (R() - 0.5) * 0.7, tx = -q.nz, tz = q.nx;
      add(q.x + q.nx * off + tx * along, q.z + q.nz * off + tz * along, sz, ry, sz * (0.7 + R() * 0.5), R() * 6.3, 0);
    }
  }
  return mergeStones(geos, R, look, 0);
}

/** Merge stone geometries (non-indexed, own normals, a grey colour layer). */
function mergeStones(geos, R, look = SCARP_LOOKS.temperate, y0 = 0) {
  if (!geos.length) return null;
  let n = 0;
  // (each stone bedded in the ground: under its waterline its sides go straight down — bedOnGround)
  const parts = geos.map((g) => { const q = bedOnGround(g, y0); n += q.attributes.position.count; return q; });
  const P = new Float32Array(n * 3), Nn = new Float32Array(n * 3), U = new Float32Array(n * 2), C = new Float32Array(n * 3);
  let o = 0;
  for (const q of parts) {
    P.set(q.attributes.position.array, o * 3); Nn.set(q.attributes.normal.array, o * 3);
    if (q.attributes.uv) U.set(q.attributes.uv.array, o * 2);
    const v = 0.82 + 0.26 * R();
    for (let i = 0; i < q.attributes.position.count; i++) { C[(o + i) * 3] = look.base[0] * v; C[(o + i) * 3 + 1] = look.base[1] * v; C[(o + i) * 3 + 2] = look.base[2] * v; }
    o += q.attributes.position.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(Nn, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(U, 2));
  g.setAttribute('color', new THREE.BufferAttribute(C, 3));
  return g;
}

/**
 * Sculpted, battered, stratified rock causeway flanks + flared cliff wing buttresses + talus + foot sand drifts
 * for a ramp climbing a rock scarp (replaces flat vertical `terrainRamp` side planes so the ramp reads as cut from
 * and built into the escarpment). Visual only (`emptyGameplay`); plumb below `y = 0.3 m` (zero ground z-fighting).
 * @param {number[]} a high end [x, z, y] @param {number[]} b low end [x, z, y] @param {number} width
 */
export function scarpRampEmbankment(a, b, width, o = {}) {
  const [hi, lo] = a[2] >= b[2] ? [a, b] : [b, a];
  const [ax, az, ay] = hi, [bx, bz, by] = lo;
  const len = Math.hypot(bx - ax, bz - az) || 1;
  const dx = (bx - ax) / len, dz = (bz - az) / len, nx = -dz, nz = dx;
  const theater = o.theater || 'desert', look = lookOf(theater);
  const headLen = o.headLen ?? 1.15, headY = o.headY ?? ay;
  const batter = o.batter ?? 0.28, flare = o.flare ?? 2.1, cliffZ = o.cliffZ ?? null;
  const seed = seedOf(o.id ?? `ramp-emb:${ax},${az}:${bx},${bz}`);
  const R = rng((seed ^ 0x9e3779b9) >>> 0);
  const yRamp = (s, zz = null) => {
    if (s <= 0) return headY;
    const raw = ay + (by - ay) * (s / len);
    if (cliffZ != null && zz != null) {
      const past = zz - cliffZ;
      if (past <= 0) return headY;
      if (past < 2.2) { const u = sstep(0, 2.2, past); return headY * (1 - u) + raw * u; }
      return raw;
    }
    if (headLen > 0 && s < 1.4) {
      const u = sstep(1.4, 0, s);
      return raw * (1 - 0.35 * u) + headY * (0.35 * u);
    }
    return raw;
  };
  const sStart = -headLen - 0.8;
  // stop the rock flanks where the ramp drops below 0.36 m so the sandy verge/skirt meets the ground with zero z-fight
  const sEnd = Math.max(0.5, len * (1 - 0.36 / Math.max(0.5, ay - by)));
  const cols = Math.max(8, Math.round((sEnd - sStart) / 0.42)) + 1;
  const rows = 16;
  const tile = o.tile ?? (theater === 'desert' ? 4 : 4.2), cc = [0, 0, 0];
  const rockParts = [], stoneGeos = [];
  const driftP = [], driftU = [], driftI = [];
  const vertD = (x, y, z) => { driftP.push(x, y, z); driftU.push(x / 3, z / 3); return driftP.length / 3 - 1; };
  const triD = (i0, i1, i2, ox, oy, oz) => {
    const ux = driftP[i1 * 3] - driftP[i0 * 3], uy = driftP[i1 * 3 + 1] - driftP[i0 * 3 + 1], uz = driftP[i1 * 3 + 2] - driftP[i0 * 3 + 2];
    const vx = driftP[i2 * 3] - driftP[i0 * 3], vy = driftP[i2 * 3 + 1] - driftP[i0 * 3 + 1], vz = driftP[i2 * 3 + 2] - driftP[i0 * 3 + 2];
    const nxx = uy * vz - uz * vy, nyy = uz * vx - ux * vz, nzz = ux * vy - uy * vx;
    if (nxx * ox + nyy * oy + nzz * oz >= 0) driftI.push(i0, i1, i2); else driftI.push(i0, i2, i1);
  };

  for (const sgn of [-1, 1]) {
    const ox = sgn * nx, oz = sgn * nz;   // outward from the ramp flank
    const runLen = sEnd - sStart;
    const rel = rockRelief(seed + (sgn > 0 ? 101 : 307), runLen + 4, Math.max(2, ay), { closed: false, gullies: false, bedK: look.bedK, blockK: look.blockK });
    const pos = new Float32Array(rows * cols * 3), col = new Float32Array(rows * cols * 3), uv = new Float32Array(rows * cols * 2);
    const footPts = [];
    for (let c = 0; c < cols; c++) {
      const u = c / (cols - 1), s = sStart + u * runLen;
      const ex = ax + dx * s + ox * (width / 2), ez = az + dz * s + oz * (width / 2);
      // behind the cliff rim, tuck the embankment top 8 cm under the shelf top so no hairline pokes through the shelf sand
      const buryTop = cliffZ != null ? 0.08 * (1 - sstep(-0.25, 0.2, ez - cliffZ)) : 0;
      const hTop = Math.max(0.36, yRamp(s, ez) - buryTop);
      const dzC = cliffZ != null ? Math.max(0, ez - cliffZ) : 99;
      const wing = cliffZ != null ? flare * (1 - sstep(0, 5.4, dzC)) ** 1.4 : 0;
      const footTuck = sstep(sEnd, sEnd - 1.3, s);   // tucks cleanly into the road verge as height approaches 0.36 m
      for (let r = 0; r < rows; r++) {
        // rows 0..2 sit at y = -0.65, 0.0, 0.30 (plumb ground crossing); rows 3..rows-1 climb smoothly to hTop
        let y;
        if (r === 0) y = -0.65;
        else if (r === 1) y = 0.0;
        else if (r === 2) y = 0.3;
        else { const rt = (r - 2) / (rows - 3); y = 0.3 + rt * (hTop - 0.3); }
        const dropY = Math.max(0, hTop - y);
        const R0 = rel.at(u * runLen, Math.max(0, y));
        const reliefAmp = sstep(0.18, 0.95, dropY) * sstep(0.45, 1.8, hTop) * footTuck;
        const dBase = (0.04 + batter * dropY + wing * sstep(0.0, 1.35, dropY)) * (0.2 + 0.8 * footTuck) - 0.12 * (1 - footTuck);
        const d = Math.max(-0.22, dBase + R0.d * 0.72 * reliefAmp);
        const px = ex + ox * d, pz = ez + oz * d;
        const k = (r * cols + c) * 3;
        pos[k] = px; pos[k + 1] = y; pos[k + 2] = pz;
        faceColour(look, { ...R0, d: R0.d * reliefAmp }, Math.max(0, y), Math.max(1.5, hTop), u * runLen, seed + (sgn > 0 ? 17 : 53), cc, rel);
        col[k] = cc[0]; col[k + 1] = cc[1]; col[k + 2] = cc[2];
        const kk = (r * cols + c) * 2;
        uv[kk] = (u * runLen) / tile;
        uv[kk + 1] = (y + 0.32 * fbm(u * runLen * 0.06, 0.2, 0.7, seed + 11, 2)) / tile;
        if (r === 2) footPts.push({ x: px, z: pz, s, ez, hTop, wing });
      }
    }
    // enforce strictly plumb crossing through the ground band [-0.35, 0.065]
    plumbFoot(pos, rows, cols, 0, 0.3);
    // sync footPts after plumbFoot
    for (let c = 0; c < cols; c++) { const k = (2 * cols + c) * 3; footPts[c].x = pos[k]; footPts[c].z = pos[k + 2]; }
    const idx = [];
    for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols - 1; c++) {
      const a0 = r * cols + c, b0 = a0 + 1, c0 = a0 + cols, d0 = c0 + 1;
      idx.push(a0, b0, d0, a0, d0, c0);
    }
    // verify outward normal winding against (ox, oz)
    let dot = 0;
    for (let t = 0; t < Math.min(idx.length, 300); t += 3) {
      const i0 = idx[t], i1 = idx[t + 1], i2 = idx[t + 2];
      const ux = pos[i1 * 3] - pos[i0 * 3], uy = pos[i1 * 3 + 1] - pos[i0 * 3 + 1], uz = pos[i1 * 3 + 2] - pos[i0 * 3 + 2];
      const vx = pos[i2 * 3] - pos[i0 * 3], vy = pos[i2 * 3 + 1] - pos[i0 * 3 + 1], vz = pos[i2 * 3 + 2] - pos[i0 * 3 + 2];
      dot += (uy * vz - uz * vy) * ox + (ux * vy - uy * vx) * oz;
    }
    if (dot < 0) for (let t = 0; t < idx.length; t += 3) { const tmp = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = tmp; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    rockParts.push(g);

    // bedded talus stones nestled along the wing corner and flank foot (outside cliffZ, clear of road/wire)
    for (let c = 1; c < cols - 2; c += 2) {
      const fp = footPts[c];
      if (cliffZ != null && fp.ez < cliffZ + 0.35) continue;
      const inWing = fp.wing > 0.35;
      if (!inWing && R() > 0.35) continue;
      const nSt = inWing ? 1 + (R() < 0.5 ? 1 : 0) : 1;
      for (let k = 0; k < nSt; k++) {
        const off = (inWing ? 0.05 : 0.1) + R() * (inWing ? 0.55 : 0.35);
        const sx = fp.x + ox * off + (R() - 0.5) * 0.45, sz = fp.z + oz * off + (R() - 0.5) * 0.45;
        if (o.keepOff && o.keepOff(sx, sz)) continue;
        const szR = inWing ? 0.18 + R() * 0.32 : 0.09 + R() * 0.16;
        const ry = szR * (0.42 + R() * 0.28);
        const bg = boulderGeometry(szR, ry, szR * (0.7 + R() * 0.45), Math.floor(R() * 1e9), 1);
        bg.rotateY(R() * 6.28); bg.translate(sx, -0.02, sz);
        stoneGeos.push(bg);
      }
    }

    // wind-blown sand drift bank against the flank foot (especially in the cliff-ramp wing corner)
    if (o.drifts ?? theater === 'desert') {
      const run = footPts.filter((fp) => (cliffZ == null || fp.ez >= cliffZ + 0.25) && fp.hTop >= 1.1);
      if (run.length >= 4) {
        const ACROSS = [-0.35, 0, 0.22, 0.45], MIN = 0.09, DOWN = 0.6;
        const sd = (seed & 0xffff) + (sgn > 0 ? 113 : 211);
        const prof = run.map((fp, j) => {
          const t = j / (run.length - 1), env = Math.sin(Math.PI * t) ** 0.55 * clamp(0.75 + 0.45 * fbm(fp.s * 0.45, 0.2, 5.1, sd, 2), 0.4, 1.15);
          const hD = (0.16 + 0.12 * sstep(0, 1.2, fp.wing)) * env;
          const far = (0.95 + 0.65 * sstep(0, 1.2, fp.wing)) * clamp(0.65 + 0.5 * fbm(fp.s * 0.35, 1.7, 2.3, sd + 1, 3), 0.45, 1.15);
          return ACROSS.map((au) => {
            const lump = au > 0 ? clamp(1 + 0.65 * fbm(fp.s * 1.1, au * 3.1, 0.7, sd + 2, 2), 0.45, 1.7) : 1;
            const hh = clamp((au <= 0 ? hD : hD * (1 - au) ** 1.35) * lump, MIN, 0.3);
            return [fp.x + ox * au * far, hh - 0.02, fp.z + oz * au * far];
          });
        });
        const nA = ACROSS.length, base = driftP.length / 3, Wd = nA + 1;
        for (const colP of prof) { for (const [x, y, z] of colP) vertD(x, y, z); const [x, , z] = colP[nA - 1]; vertD(x, -DOWN, z); }
        for (let j = 0; j + 1 < prof.length; j++) for (let c = 0; c + 1 < Wd; c++) {
          const a0 = base + j * Wd + c, b0 = a0 + 1, a1 = a0 + Wd, b1 = a1 + 1, skirt = c === nA - 1;
          const d = skirt ? [ox, 0, oz] : [0, 1, 0];
          triD(a0, a1, b1, ...d); triD(a0, b1, b0, ...d);
        }
        for (const j of [0, prof.length - 1]) {
          const e0 = driftP.length / 3, prevP = prof[j === 0 ? 1 : prof.length - 2][1], curP = prof[j][1];
          const ex2 = curP[0] - prevP[0], ez2 = curP[2] - prevP[2];
          for (const [x, , z] of prof[j]) vertD(x, -DOWN, z);
          for (let c = 0; c + 1 < nA; c++) { const a0 = base + j * Wd + c, b0 = a0 + 1, a1 = e0 + c, b1 = a1 + 1; triD(a0, a1, b1, ex2, 0, ez2); triD(a0, b1, b0, ex2, 0, ez2); }
        }
      }
    }
  }

  const stones = mergeStones(stoneGeos, R, look, 0);
  if (stones) rockParts.push(stones);
  const grp = new THREE.Group();
  grp.name = 'kit:ramp_embankment';
  const rm = new THREE.Mesh(joinGeos(rockParts), scarpMaterial(o.side || 'rockOchre', theater));
  rm.name = 'kit:scarp_rock'; rm.castShadow = true; rm.receiveShadow = true;
  grp.add(rm);
  if (driftI.length) {
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.Float32BufferAttribute(driftP, 3));
    dg.setAttribute('uv', new THREE.Float32BufferAttribute(driftU, 2));
    dg.setIndex(driftI);
    dg.computeVertexNormals();
    const dm = new THREE.Mesh(dg, driftMaterial(o.driftSet || 'sand'));
    dm.name = 'kit:scarp_drift'; dm.castShadow = false; dm.receiveShadow = true;
    grp.add(dm);
  }
  grp.traverse((m) => { if (m.isMesh) setGameplayGeometry(m.geometry, emptyGameplay()); });
  return grp;
}
