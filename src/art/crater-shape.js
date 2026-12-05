/**
 * The shape of a shell / bomb crater (`crater` structures): ONE profile that both the drawn kit (art/kit-terrain.js
 * buildCraterKit: its heightfield sheet, laid on the drawn ground) and the gameplay ground (the terrain handle's
 * `groundY`, art/terrain.js: what feet, lying bodies, the physics heightfield and the vision cones stand on) are made
 * of. Heights are over the terrain: the floor at grade (a hair over it), the inner wall steepening to a thrown-up lip
 * whose crest wanders in radius and height with slumped low notches, the ejecta apron thrown further in a few lobes,
 * falling to the ground at its ragged outer edge.
 *
 * Faces audit, fix round 1: the drawn crater was draped on the terrain while the feet walked on the old (invisible)
 * lathe bowl, flat at the structure's y = 0 — up to 0.4 m apart. Now there is one surface: the kit's sheet vertices are
 * `terrain + relief(x, z)` and the ground the units stand on is `terrain + relief(x, z)` too.
 * Pure (no three.js), deterministic: the same crater id gives the same shape in every load and every preset.
 * @module art/crater-shape
 */
import { rng, seedOf, fbm } from './dressing.js';

/** Floor lift over the drawn ground (the floor is AT grade: a hair over it, never a raised disc). */
export const CRATER_FLOOR = 0.022;
/** The fading edge of the ejecta: never nearer the ground than this (with its polygon offset: no fight with it). */
export const CRATER_SKIRT_LIFT = 0.018;
/** Where the opaque body ends and the fading skirt takes over (fraction of the apron, lip → outer edge). */
export const SKIRT_FROM = 0.4;

const TAU = Math.PI * 2;
export const sst = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** A smooth periodic wobble of the angle `a` in [-1, 1]: integer harmonics with seeded phases (closes round the ring). */
function ringWobble(R, ks) {
  const H = ks.map(([k, w]) => [k, w, R() * TAU]), sum = ks.reduce((s, [, w]) => s + w, 0) || 1;
  return (a) => { let v = 0; for (let i = 0; i < H.length; i++) v += H[i][1] * Math.sin(H[i][0] * a + H[i][2]); return v / sum; };
}
const angD = (a, b) => Math.abs(((a - b) % TAU + Math.PI * 3) % TAU - Math.PI);

/**
 * A crater's shape (local frame: x, z about its centre, unrotated). `R` is the crater's random stream after the shape's
 * draws (the kit's clods carry on from it). Landmarks are fractions of r, per angle `a` (atan2(z, x)).
 * @param {{r?: number, id?: string, x?: number, z?: number}} p
 */
export function craterShape(p) {
  const r = p.r ?? 3, seed = seedOf(p.id ?? `${p.x},${p.z}`), R = rng(seed), sn = seed & 0xffff;
  const H = Math.min(0.4, 0.22 + 0.04 * r);                       // lip crest: r 1.4 → 0.28 m, 3.5 → 0.36, 5 → 0.4
  // per-angle landmarks (fractions of r): floor edge, crest radius and height, the apron's reach with its throw lobes
  const wF = ringWobble(R, [[2, 1], [3, 0.6], [7, 0.3]]), wC = ringWobble(R, [[2, 1], [5, 0.7], [9, 0.35]]);
  const wH = ringWobble(R, [[1, 0.6], [3, 1], [6, 0.6], [11, 0.3]]), wO = ringWobble(R, [[2, 0.7], [4, 1], [9, 0.4]]);
  const lobes = Array.from({ length: 3 + Math.floor(R() * 3) }, () => [R() * TAU, 0.16 + R() * 0.26, 0.12 + R() * 0.2]);
  const notches = Array.from({ length: 1 + Math.floor(R() * 2) }, () => [R() * TAU, 0.18 + R() * 0.22, 0.4 + R() * 0.3]);
  const lobe = (a) => { let s = 0; for (const [c, w, h] of lobes) s += h * Math.exp(-((angD(a, c) / w) ** 2)); return s; };
  const notch = (a) => { let s = 0; for (const [c, w, d] of notches) s = Math.max(s, d * Math.exp(-((angD(a, c) / w) ** 2))); return s; };
  const floorR = (a) => 0.47 + 0.05 * wF(a), crestR = (a) => 0.86 + 0.05 * wC(a);
  const crestH = (a) => H * Math.max(0.3, (0.88 + 0.3 * wH(a)) * (1 - notch(a)));
  const outerR = (a) => crestR(a) + 0.36 + 0.08 * wO(a) + lobe(a);
  /** Height over the ground at polar (ρ in r, a): the profile plus clod-scale relief; 0 past the apron's edge. */
  const heightAt = (rho, a) => {
    const fR = floorR(a), cR = crestR(a), cH = crestH(a), oR = outerR(a);
    if (rho > oR) return 0;
    let h;
    if (rho <= fR) h = CRATER_FLOOR;
    else if (rho <= cR) { const t = (rho - fR) / (cR - fR); h = CRATER_FLOOR + (cH - CRATER_FLOOR) * (t * t * (1.7 - 0.7 * t)); }
    else { const u = (rho - cR) / (oR - cR); h = cH * (1 - u) ** 1.8; }
    const x = Math.cos(a) * rho * r, z = Math.sin(a) * rho * r;
    // (clod-scale relief: light on the floor and the wall's foot, full on the lip, fading out over the apron — lumps of
    // ~0.6 m and ~1.1 m, what a sheet spaced ~0.3 m draws as it is, so the feet and the drawn ground agree)
    const band = rho <= fR ? 0.3 : rho <= cR ? 0.3 + 0.7 * ((rho - fR) / (cR - fR)) : 1 - sst(0.25, 0.9, (rho - cR) / Math.max(1e-3, oR - cR));
    const n = fbm(x * 1.7, 0.5, z * 1.7, sn, 2) * 0.05 + fbm(x * 0.9, 7.5, z * 0.9, sn + 41, 2) * 0.04;
    // (never nearer the ground than the floor's / the skirt's hair: nothing of it lies flush on the terrain)
    return Math.max(rho <= cR ? 0.014 : CRATER_SKIRT_LIFT, h + n * band * Math.min(1, H / 0.3));
  };
  // the apron's reach (fraction of r) at its furthest: what the relief field indexes by
  let reach = 0;
  for (let k = 0; k < 360; k++) reach = Math.max(reach, outerR((k / 360) * TAU));
  return { r, H, R, sn, seed, lobes, floorR, crestR, crestH, outerR, lobe, notch, heightAt, reach: reach + 0.01 };
}

/**
 * The relief every `crater` structure of a mission adds to the terrain under it (world metres over the terrain at
 * (x, z); 0 off the craters): `at(x, z)`, the circles it covers (`circles`: {x, z, R} — the vision cones' fine ground
 * sampling, render/vision-cone.js), and a cache key. Where two craters overlap the higher relief counts.
 * @param {object[]} structures mission.structures
 * @returns {{at: (x: number, z: number) => number, circles: {x: number, z: number, R: number}[], key: string}|null}
 */
export function craterReliefField(structures) {
  const list = [];
  for (const s of structures || []) {
    if (s?.type !== 'crater' || !Number.isFinite(s.x) || !Number.isFinite(s.z)) continue;
    const sh = craterShape(s), rot = s.rot ?? 0;
    // (the kit's group is rotated by −rot: local +X maps to (cos rot, sin rot) in world (x, z), art/props.js placed())
    list.push({ x: s.x, z: s.z, c: Math.cos(rot), s: Math.sin(rot), sh, R: sh.reach * sh.r });
  }
  if (!list.length) return null;
  const B = 8, buckets = new Map(), key = (i, j) => i * 65536 + j;
  list.forEach((q, k) => {
    for (let i = Math.floor((q.x - q.R) / B); i <= Math.floor((q.x + q.R) / B); i++) {
      for (let j = Math.floor((q.z - q.R) / B); j <= Math.floor((q.z + q.R) / B); j++) {
        const kk = key(i, j);
        if (!buckets.has(kk)) buckets.set(kk, []);
        buckets.get(kk).push(k);
      }
    }
  });
  const at = (x, z) => {
    const b = buckets.get(key(Math.floor(x / B), Math.floor(z / B)));
    if (!b) return 0;
    let best = 0;
    for (let k = 0; k < b.length; k++) {
      const q = list[b[k]], dx = x - q.x, dz = z - q.z;
      if (dx * dx + dz * dz >= q.R * q.R) continue;
      const lx = q.c * dx + q.s * dz, lz = -q.s * dx + q.c * dz, r = q.sh.r;
      const h = q.sh.heightAt(Math.hypot(lx, lz) / r, Math.atan2(lz, lx));
      if (h > best) best = h;
    }
    return best;
  };
  return { at, circles: list.map((q) => ({ x: q.x, z: q.z, R: q.R })), key: list.map((q) => `${q.x},${q.z},${q.sh.r},${q.sh.seed}`).join(';') };
}
