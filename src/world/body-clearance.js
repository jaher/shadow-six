/**
 * Body clearance against solid obstacles (docs/clipping-audit.md "characters vs vehicles and solid props").
 *
 * A man is not a point. Standing he is a disc of BODY.stand.r around his position. Prone (crawling, downed, lying
 * dead) he is a capsule along his heading: the pelvis sits on the unit position, the hands and muzzle reach
 * BODY.prone.front ahead and the toes BODY.prone.back behind (docs/crawl-animation.md §3). Units path on the 0.5 m
 * NavGrid by their centre, so without this a crawler's legs or head slid under a parked truck or into a crate and a
 * moving vehicle could roll over a prone man and leave him alive under the chassis.
 *
 * Obstacles (all as oriented rects {x, z, h, hl, hw} or discs {x, z, r}; `src` = the entity, when it is one):
 *  - vehicle hulls: land vehicles and visible trains, wrecks included (isSolidHull);
 *  - movers: standing fuel drums (discs) and BCD pushables (wagon / fuel tank rects, rolling or at rest);
 *  - static solids (world.bodySolids, setStaticSolids): crates, drums stacks, fuel tanks, rocks, carts, furniture,
 *    plane / boat / train-car props — the min-area rect of each visual at body height (map-builder registers them).
 * Walls, fences, buildings and the rest of the nav grid keep their own rules (grid block + rule (e) visual nav).
 *
 * Pure geometry + world queries; no three.js.
 * @module world/body-clearance
 */

import { hypot2 } from '../core/math.js';

/**
 * Body shapes (m). `front`/`back`: capsule extent ahead / behind the unit position, `r`: capsule radius; `arms`: a
 * second capsule across the body, `at` m behind the unit position, reaching `half` m to each side.
 */
/** No static solid near: one shared, frozen empty list (staticNear; its callers only read it). */
const NO_SOLIDS = Object.freeze([]);
export const BODY = {
  stand: { front: 0.3, back: 0.3, r: 0.3 },
  // front: the weapon held out ahead of the face when he stops (crawl-animation.md §4.1); back: the dragging toe of the
  // straight leg, measured 1.0-1.06 m behind the unit position in the stroke (clip-2: 0.92 let it into a wagon's side)
  prone: { front: 1.3, back: 1.05, r: 0.3 },
  // a man lying dead on his back (the settled death pose: art 'dead' clip, physics/ragdoll LIE.supine): he fell
  // backwards, so his heels are 0.65 m ahead of where he stood, his head 1.25 m behind it, and his hands flung out
  // past the head, 1.45 m behind it and up to 0.7 m to each side (a man who died crawling lies like a crawler)
  dead: { front: 0.65, back: 1.25, r: 0.3, arms: { at: 1.45, half: 0.7, r: 0.15 } },
};
/** Top (m over the ground under it) of the height band a static solid's plan is measured in (map-builder stampBodySolids). */
export const SOLID_BAND_TOP = 1.6;
/** Clearance kept at a stop / after lying down (m). */
export const STOP_MARGIN = 0.1;
/** Clearance the step guard keeps while moving / turning (m). */
export const MOVE_MARGIN = 0.05;
/** Half the diagonal of a 0.5 m cell: any point of a free cell is at least (inflation) from a hull. */
const CELL_SLACK = 0.354;

const PRONE_STANCES = new Set(['crawl', 'downed', 'prone', 'dead_prone']);

/** Shape of a stance ('crawl' / 'downed' / 'prone' / 'dead_prone' lie on the belly, 'dead' on the back). */
export function bodyShape(stance) {
  return stance === 'dead' ? BODY.dead : PRONE_STANCES.has(stance) ? BODY.prone : BODY.stand;
}

/** Corpse stance of a man who died in stance `st` (a crawler dies on his belly, anyone else falls on his back). */
export const deadStance = (st) => (st === 'crawl' || st === 'prone' ? 'dead_prone' : 'dead');

/** Segment ends + radius of the body capsule at (x, z) facing `heading`. */
export function bodyCapsule(x, z, heading, stance) {
  const S = bodyShape(stance);
  const c = Math.cos(heading), s = Math.sin(heading);
  const a = S.front - S.r, b = S.back - S.r;
  return { ax: x + c * a, az: z + s * a, bx: x - c * b, bz: z - s * b, r: S.r };
}

/** The flung-out arms of a body shape that has them (a corpse on his back), as a capsule across it, or null. */
export function armsCapsule(x, z, heading, stance) {
  const A = bodyShape(stance).arms;
  if (!A) return null;
  const c = Math.cos(heading), s = Math.sin(heading), mx = x - c * A.at, mz = z - s * A.at, l = A.half - A.r;
  return { ax: mx - s * l, az: mz + c * l, bx: mx + s * l, bz: mz - c * l, r: A.r };
}

/**
 * Oriented hull rectangle of a vehicle (the larger of def.size and the model's measured dims).
 * @returns {{x:number, z:number, h:number, hl:number, hw:number}}
 */
export function hullRect(v, x = v.x, z = v.z, h = v.heading, world = v.world) {
  const [l, w] = v.def.size;
  const d = v.model?.dims;
  const len = Math.max(l, d?.l || 0);
  // Aircraft wings sit above head height; keep the fuselage/cockpit solid at human body height without turning open air
  // around the wingtips into an invisible wall (boarding approaches the cabin door beside the fuselage).
  const wid = v.def.kind === 'plane'
    ? Math.min(w, v.vehicleType === 'autogyro' ? 2.4 : 3.2)
    : Math.max(w, d?.w || 0);
  const y0 = v.y || (world?.grid?.elevAt ? world.grid.elevAt(x, z) : 0);
  return { x, z, h, hl: len / 2, hw: wid / 2, y0, top: 2.4 };
}

/** Signed distance from a point to an oriented rect or a disc {x, z, r} (negative inside). */
export function rectSDF(px, pz, R) {
  if (R.r != null) return hypot2(px - R.x, pz - R.z) - R.r;
  const c = Math.cos(R.h), s = Math.sin(R.h), dx = px - R.x, dz = pz - R.z;
  const a = Math.abs(dx * c + dz * s) - R.hl, b = Math.abs(-dx * s + dz * c) - R.hw;
  return hypot2(Math.max(a, 0), Math.max(b, 0)) + Math.min(Math.max(a, b), 0);
}

function segPointDist(ax, az, bx, bz, px, pz) {
  const ux = bx - ax, uz = bz - az, L2 = ux * ux + uz * uz;
  const t = L2 > 1e-12 ? Math.max(0, Math.min(1, ((px - ax) * ux + (pz - az) * uz) / L2)) : 0;
  return hypot2(ax + ux * t - px, az + uz * t - pz);
}

/**
 * Gap between a capsule and an oriented rect or a disc (m): > 0 clear, < 0 penetration depth. Exact for a disc; for a
 * rect exact to ~2 cm (the segment is sampled every 5 cm; the rect corners are tested against the segment exactly).
 */
export function capsuleRectGap(C, R) {
  if (R.r != null) return segPointDist(C.ax, C.az, C.bx, C.bz, R.x, R.z) - R.r - C.r;
  const len = hypot2(C.bx - C.ax, C.bz - C.az);
  const n = Math.max(1, Math.ceil(len / 0.05));
  let d = Infinity;
  for (let k = 0; k <= n; k++) {
    const t = k / n;
    d = Math.min(d, rectSDF(C.ax + (C.bx - C.ax) * t, C.az + (C.bz - C.az) * t, R));
  }
  if (d > 0) {
    const c = Math.cos(R.h), s = Math.sin(R.h);
    for (const [u, v] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const px = R.x + c * u * R.hl - s * v * R.hw, pz = R.z + s * u * R.hl + c * v * R.hw;
      d = Math.min(d, segPointDist(C.ax, C.az, C.bx, C.bz, px, pz));
    }
  }
  return d - C.r;
}

/** Bounding radius of an obstacle about its centre. */
function obsRadius(R) {
  return R.r != null ? R.r : hypot2(R.hl, R.hw);
}

/** Is this vehicle a solid hull men can't lie or stand under (land vehicles, visible trains, their wrecks)? */
export function isSolidHull(v) {
  if (!v || v.removed || v.hiddenRail || !v.def) return false;
  if (v.vehicleType === 'cable_car') return false; // hanging aerial gondola beside platform, not a ground hull
  const k = v.def.kind;
  return k === 'land' || k === 'rail' || (k === 'plane' && !v.airborne && !v.flying);
}

/**
 * Fuel drums standing on the ground (not carried, not blown up): disc radius (m). The drum measures 0.32 m in radius at its rims;
 * the rest keeps a standing man's swinging arms and port-arms rifle (up to ~0.45 m out of his centre, past the 0.3 m
 * body) out of it while he runs past or turns beside it (clip-2: M2 `e12` turning on the spot by `bar4`, 0.053 m).
 */
const DRUM_R = 0.42;

/**
 * Solid movers among the world's interactables: standing fuel drums (discs) and BCD pushables (rects, rolling or at
 * rest). Cached per interactables array length; the shapes are read live (they move).
 */
function moverEntities(world) {
  const list = world?.interactables;
  if (!list?.length) return NO_SOLIDS;
  const c = world._bodyMovers;
  if (c && c.list === list && c.n === list.length) return c.out;
  const out = list.filter((it) => it.interactKind === 'barrel' || it.interactKind === 'pushable');
  world._bodyMovers = { list, n: list.length, out };
  return out;
}

/** Obstacle shape of a mover now, or null (carried, exploded, destroyed, gone). */
export function moverShape(it, world = it?.world) {
  if (!it || it.removed) return null;
  if (it.interactKind === 'barrel') {
    if (it.exploded || it.carriedBy || it.alive === false) return null;
    const y0 = it.y || (world?.grid?.elevAt ? world.grid.elevAt(it.x, it.z) : 0);
    return { x: it.x, z: it.z, r: DRUM_R, y0, top: 1.6, src: it };
  }
  if (it.interactKind === 'pushable') {
    if (it.destroyed || !it.size) return null;
    const y0 = it.y || (world?.grid?.elevAt ? world.grid.elevAt(it.x, it.z) : 0);
    return { x: it.x, z: it.z, h: it.heading ?? 0, hl: it.size[0] / 2, hw: it.size[1] / 2, y0, top: 1.8, src: it };
  }
  return null;
}

/**
 * Every dynamic obstacle now (vehicle hulls + movers), skipping `ignore` (an entity or an array of them); with
 * `near` {x, z, reach} only those within `reach` m of their shape (cheap prefilter before any shape is built).
 */
export function dynamicObstacles(world, ignore = null, near = null) {
  return dynamicInto(world, ignore, !!near, near ? near.x : 0, near ? near.z : 0, near ? near.reach : 0, null) || [];
}

/** hypot2(dx, dz) > lim, the squared distance deciding every case not within 1e-9 of the edge (those: the exact
 *  hypot test) — the same answer, without a hypot per obstacle per query (as staticInto). */
function beyond(dx, dz, lim) {
  const d2 = dx * dx + dz * dz, l2 = lim * lim;
  if (d2 > l2 * (1 + 1e-9) + 1e-12) return true;
  if (d2 < l2 * (1 - 1e-9)) return false;
  return hypot2(dx, dz) > lim;
}

/** dynamicObstacles pushed onto `out` (null: an array made at the first one; null back when none) — the same shapes
 *  in the same order, without its closures (asked for every man's body every step). */
function dynamicInto(world, ignore, hasNear, nx, nz, reach, out) {
  const ignArr = Array.isArray(ignore);
  const vs = world?.vehicles;
  if (vs) {
    for (let i = 0; i < vs.length; i++) {
      const v = vs[i];
      if (!isSolidHull(v) || v === ignore || (ignArr && ignore.includes(v))) continue;
      if (hasNear) {
        const d = v.model?.dims;
        if (beyond(v.x - nx, v.z - nz, hypot2(Math.max(v.def.size[0], d?.l || 0), Math.max(v.def.size[1], d?.w || 0)) / 2 + reach)) continue;
      }
      const R = hullRect(v, v.x, v.z, v.heading, world); R.src = v; (out ||= []).push(R);
    }
  }
  const ms = moverEntities(world);
  for (let i = 0; i < ms.length; i++) {
    const it = ms[i];
    if (it === ignore || (ignArr && ignore.includes(it))) continue;
    if (hasNear && beyond(it.x - nx, it.z - nz, (it.size ? hypot2(it.size[0], it.size[1]) / 2 : DRUM_R) + reach)) continue;
    const R = moverShape(it, world);
    if (R) (out ||= []).push(R);
  }
  return out;
}

const BUCKET = 4;

/**
 * Register the static solid obstacles of a map (replaces any previous set): [{owner, R}] with R a rect or disc.
 * `owner` (grid structure owner) lets removeStaticSolids drop one when its structure is destroyed.
 */
export function setStaticSolids(world, list) {
  const S = { list: [], buckets: new Map(), version: ((world.bodySolids?.version) || 0) + 1, masks: new Map() };
  for (const o of list || []) if (o?.R) { const r = { owner: o.owner ?? null, R: o.R, gone: true }; r.gone = false; S.list.push(r); } // (gone changes: a structure's destroy)
  S.version++; S.version--; // (and the version: from the start)
  S.list.forEach((o, k) => {
    const r = obsRadius(o.R);
    for (let bj = Math.floor((o.R.z - r) / BUCKET); bj <= Math.floor((o.R.z + r) / BUCKET); bj++) {
      for (let bi = Math.floor((o.R.x - r) / BUCKET); bi <= Math.floor((o.R.x + r) / BUCKET); bi++) {
        const key = bi * 65536 + bj;
        if (!S.buckets.has(key)) S.buckets.set(key, []);
        S.buckets.get(key).push(k);
      }
    }
  });
  world.bodySolids = S;
  return S.list.length;
}

/** Drop the static solids of a structure owner (destroyed). */
export function removeStaticSolids(world, owner) {
  const S = world?.bodySolids;
  if (!S || owner == null) return 0;
  let n = 0;
  for (const o of S.list) if (o.owner === owner && !o.gone) { o.gone = true; n++; }
  if (n) { S.version++; S.masks.clear(); }
  return n;
}

/** Static solids within `reach` m of (x, z) (bucket lookup + circle prefilter). */
export function staticNear(world, x, z, reach) {
  return staticInto(world, x, z, reach, null) || NO_SOLIDS;
}

/** staticNear pushed onto `out` (null: an array made at the first one; null back when none). */
function staticInto(world, x, z, reach, out) {
  const S = world?.bodySolids;
  if (!S?.list.length) return out;
  // (a list only once something is near — one shared, frozen empty list otherwise: asked for every man every tick)
  const q = (S.query = (S.query || 0) + 1);
  for (let bj = Math.floor((z - reach) / BUCKET); bj <= Math.floor((z + reach) / BUCKET); bj++) {
    for (let bi = Math.floor((x - reach) / BUCKET); bi <= Math.floor((x + reach) / BUCKET); bi++) {
      const list = S.buckets.get(bi * 65536 + bj);
      if (!list) continue;
      for (const k of list) {
        const o = S.list[k];
        if (o.q === q) continue;
        o.q = q;
        if (o.gone) continue;
        // (Math.hypot allocates in V8: the squared distance decides every case not within 1e-9 of the edge; those, the
        // exact hypot test as before — the same answer every time)
        const R = o.R;
        if (o.rad === undefined || o.rr !== R.r || o.rhl !== R.hl || o.rhw !== R.hw) { o.rad = obsRadius(R); o.rr = R.r; o.rhl = R.hl; o.rhw = R.hw; } // (its radius, kept while its shape is)
        const dx = x - R.x, dz = z - R.z, d2 = dx * dx + dz * dz, lim = o.rad + reach, l2 = lim * lim;
        if (d2 > l2 * (1 + 1e-9) + 1e-12) continue;
        if (!(d2 < l2 * (1 - 1e-9)) && hypot2(dx, dz) > lim) continue;
        (out ||= []).push(o.R);
      }
    }
  }
  return out;
}

/** Any solid obstacle on this map at all (vehicle hulls, movers, static solids)? */
export function hasObstacles(world) {
  if (world?.bodySolids?.list.length) return true;
  if ((world?.vehicles || []).some((v) => isSolidHull(v))) return true;
  return moverEntities(world).some((it) => moverShape(it));
}

/** Solid obstacles (hulls, movers, static solids) near (x, z) within `reach` m of their shape. */
export function hullsNear(world, x, z, reach, ignore = null) {
  // (callers only read it: a shared, frozen empty list when nothing is near)
  return staticInto(world, x, z, reach, dynamicInto(world, ignore, true, x, z, reach, null)) || NO_SOLIDS;
}

/** Does a unit standing at elevation `uy` vertically overlap obstacle `R`? */
function sameBand(uy, R) {
  if (R.y0 == null) return true;
  const over = R.y0 + Math.max(SOLID_BAND_TOP, (R.top ?? 0) - 1.2);
  return uy < over && uy + 1.5 > R.y0;
}

/**
 * Smallest gap (m) between a body at this pose and any solid obstacle (Infinity when none is near).
 * Elevation-aware: filters obstacles against `y` (defaulting to `world.grid.elevAt(x, z)` when available) so raised
 * plateaus enforce full vehicle/prop body clearance without cross-level false collisions. When `dynamicOnly` is true
 * (used on raised plateaus/hills `y > 1`), only dynamic vehicle hulls and movers are checked so hillside terraces and
 * stairs keep their authored nav grid clearances while plateau vehicles/planes remain 100% solid.
 * @param {object} world @param {number} x @param {number} z @param {number} heading @param {string} stance
 * @param {object|object[]} [ignore] entities to skip (the vehicle he is getting out of, the drum he picks up)
 * @param {number|null} [y] optional unit elevation (m)
 * @param {boolean} [dynamicOnly] when true, check only dynamic hulls/movers (vehicles, planes, barrels, pushables)
 */
export function bodyGap(world, x, z, heading, stance, ignore = null, y = null, dynamicOnly = false) {
  const reach = bodyReachOf(stance) + 0.5;
  const hulls = dynamicOnly
    ? (dynamicInto(world, ignore, true, x, z, reach, null) || NO_SOLIDS)
    : hullsNear(world, x, z, reach, ignore);
  if (!hulls.length) return Infinity;
  const uy = y != null ? y : (world?.grid?.elevAt ? world.grid.elevAt(x, z) : 0);
  const B = bodyParts(x, z, heading, stance);
  let g = Infinity;
  for (const R of hulls) {
    if (!sameBand(uy, R)) continue;
    g = Math.min(g, partsGap(B, R));
  }
  return g;
}

/** bodyReach, memoised by stance (a constant of the stance: asked for every man every step). */
const REACH = new Map();
function bodyReachOf(stance) {
  let r = REACH.get(stance);
  if (r === undefined) REACH.set(stance, (r = bodyReach(stance)));
  return r;
}

/** How far (m) any part of a body in this stance reaches from the unit position. */
export function bodyReach(stance) {
  const S = bodyShape(stance);
  return Math.max(S.front, S.back, S.arms ? hypot2(S.arms.at, S.arms.half) : 0, CRAWL_LIMBS.has(stance) ? LIMB_REACH : 0);
}

/** The whole body at this pose: capsule, flung-out arms (a corpse on his back), a crawler's limb discs. */
function bodyParts(x, z, heading, stance) {
  const limbs = [];
  if (CRAWL_LIMBS.has(stance)) {
    const c = Math.cos(heading), s = Math.sin(heading);
    for (const [a, l, r] of LIMBS) limbs.push([x + c * a - s * l, z + s * a + c * l, r]);
  }
  return { C: bodyCapsule(x, z, heading, stance), A: armsCapsule(x, z, heading, stance), limbs };
}

function partsGap(B, R) {
  let g = Math.min(capsuleRectGap(B.C, R), B.A ? capsuleRectGap(B.A, R) : Infinity);
  for (const [px, pz, r] of B.limbs) g = Math.min(g, (R.r != null ? hypot2(px - R.x, pz - R.z) - R.r : rectSDF(px, pz, R)) - r);
  return g;
}

/**
 * Gap (m) between the whole body at this pose — the capsule, a corpse's flung-out arms and a crawler's limbs (the
 * drawn-up knees, the splayed toes) — and ONE obstacle `R` (an oriented rect or a disc): > 0 clear, < 0 depth. What a
 * moving hull or a pushed wagon checks against the men in its way (Vehicle._bodiesUnder, Pushable._bodyInWay): the
 * same body bodyGap keeps off them, or a slow truck stopped short of a crawler's capsule with his knee under it
 * (clip-2 gave the crawler his limbs).
 */
export function bodyRectGap(x, z, heading, stance, R) {
  return partsGap(bodyParts(x, z, heading, stance), R);
}

/** Stances whose limbs splay out of the body capsule (crawl-animation.md §3: frog-legged low crawl). */
const CRAWL_LIMBS = new Set(['crawl', 'downed']);
/**
 * Limb discs [along (m, + ahead), lateral (m), radius] of a crawler, measured on the crawl stroke (clip-2): the
 * drawn-up knee 0.64 m to his side just behind the hips, the toes of the straight leg up to 1.07 m behind, 0.37 m out.
 */
export const LIMBS = [[-0.15, 0.5, 0.17], [-0.15, -0.5, 0.17], [-0.95, 0.3, 0.17], [-0.95, -0.3, 0.17]];
const LIMB_REACH = Math.max(...LIMBS.map(([a, l, r]) => hypot2(a, l) + r));

/** Gap of a unit's current body (its stance and heading). */
export function unitGap(u, world = u.world) {
  return bodyGap(world, u.x, u.z, u.heading, unitStance(u), u.vehicle || null);
}

/** Body stance class of a unit: lying (crawl / downed / dead on his back / dead on his belly) or upright. */
export function unitStance(u) {
  if (u.alive === false || u.state === 'dead') return deadStance(u.stance);
  return u.stance;
}

function stampObstacle(g, mask, R, pad) {
  const r = obsRadius(R) + pad;
  const c0 = g.worldToCell(R.x - r, R.z - r), c1 = g.worldToCell(R.x + r, R.z + r);
  // (a deck, walkway or landing on it — M8's fuel tanks under their walkway frame, a tank's rim grating — is walked
  // above its body: a click up there plans up the ladder, not to the ground beside it. Not a terrace beside a taller
  // solid: up there only within a metre of its top)
  const over = R.y0 != null && g.elev ? R.y0 + Math.max(SOLID_BAND_TOP, (R.top ?? 0) - 1.2) : Infinity;
  const under = R.y0 != null && g.elev ? R.y0 - 1.5 : -Infinity;
  // (rectSDF(cell centre, R) < pad written out for the cells of the square: cellCenter / rectSDF made an object and
  // boxed a number per cell, for every hull on every avoid mask a plan asks for. The rect's cos / sin are the same
  // numbers per cell; the hypot is compared through its square except within 1e-9 of the edge — the same answers)
  const disc = R.r != null, c = disc ? 0 : Math.cos(R.h), s = disc ? 0 : Math.sin(R.h), cell = g.cell, cols = g.cols, elev = g.elev;
  for (let j = Math.max(0, c0.j); j <= Math.min(g.rows - 1, c1.j); j++) {
    for (let i = Math.max(0, c0.i); i <= Math.min(cols - 1, c1.i); i++) {
      const k = j * cols + i, px = (i + 0.5) * cell, pz = (j + 0.5) * cell;
      let inside;
      if (disc) inside = !beyond(px - R.x, pz - R.z, pad + R.r) && hypot2(px - R.x, pz - R.z) - R.r < pad;
      else {
        const dx = px - R.x, dz = pz - R.z;
        const a = Math.abs(dx * c + dz * s) - R.hl, b = Math.abs(-dx * s + dz * c) - R.hw;
        const ma = Math.max(a, 0), mb = Math.max(b, 0), m2 = Math.min(Math.max(a, b), 0);
        inside = !beyond(ma, mb, pad - m2) && hypot2(ma, mb) + m2 < pad;
      }
      if (inside && !(elev && (elev[k] >= over || elev[k] <= under))) mask[k] = 1;
    }
  }
}

/**
 * Avoid mask for NavGrid paths (grid.isWalkable opts.avoid): 1 on every cell whose centre is closer than
 * `inflate + CELL_SLACK` to a solid obstacle, so every point of a free cell keeps `inflate` from it. The static
 * solids' part is cached per inflation (until one is destroyed); hulls and movers are stamped on a copy.
 * `prone`: a crawler's path — the steps, porches and plinths he does not lie across (grid.crawlStep, map-builder
 * stampCrawlSteps) are solids too.
 * @param {object|object[]} [ignore] entities left out (see bodyGap)
 * @returns {Uint8Array|null} null when the world has no solid obstacles
 */
export function avoidMask(world, inflate, ignore = null, prone = false, dynamicOnly = false) {
  const g = world?.grid;
  if (!g) return null;
  const pad = inflate + CELL_SLACK;
  const dyn = dynamicObstacles(world, ignore);
  if (dynamicOnly) {
    if (!dyn.length) return null;
    const mask = new Uint8Array(g.cols * g.rows);
    let any = false;
    for (const R of dyn) {
      if (R.y0 != null && R.y0 <= 1) continue;
      stampObstacle(g, mask, R, pad);
      any = true;
    }
    return any ? mask : null;
  }
  const base = staticMask(world, inflate, prone);
  if (!dyn.length) return base;
  const mask = base ? base.slice() : new Uint8Array(g.cols * g.rows);
  for (const R of dyn) stampObstacle(g, mask, R, pad);
  return mask;
}

/**
 * The static solids' part of avoidMask (cached per inflation, and for a crawler with the crawl steps), built ahead for
 * every stance's tiers at the mission load (warmAvoidMasks): the first tick's patrol plans found it to build (~2 ms).
 */
export function warmAvoidMasks(world) {
  if (!world?.grid) return;
  for (const st of ['stand', 'crawl']) for (const inf of inflationTiers(st)) { staticMask(world, inf, false); if (st === 'crawl') staticMask(world, inf, true); }
}

/**
 * Between ticks (Game.render, after world/pathfinding.js rewarmAreas): once the solids and the crawl steps have held
 * still for `after` calls since they last changed (a blast takes a wreck's or a wall's solid away), one static mask of
 * warmAvoidMasks's the cache lacks, built now — the same mask the next plan would build (M3: ~2 ms of the tick the squad
 * boarded the truck, 24 s after the bunker blast).
 * @returns {boolean} one was built
 */
const _maskStill = new WeakMap();
export function rewarmAvoidMasks(world, after = 30) {
  const g = world?.grid;
  if (!g) return false;
  const S = world.bodySolids;
  let st = _maskStill.get(world);
  if (!st || st.sv !== (S?.version ?? 0) || st.sn !== (S?.list.length ?? 0) || st.cs !== g.crawlStep || st.gv !== g.version) {
    _maskStill.set(world, (st = { sv: S?.version ?? 0, sn: S?.list.length ?? 0, cs: g.crawlStep, gv: g.version, n: 0, done: false }));
  }
  if (st.done || ++st.n < after) return false;
  const dims = `${g.cols}x${g.rows}`;
  for (const stance of ['stand', 'crawl']) {
    for (const inf of inflationTiers(stance)) {
      for (const prone of stance === 'crawl' ? [false, true] : [false]) {
        const baseOk = !S?.list.length || S.masks.has(`${inf}|${dims}`);
        const C = world._crawlStepMasks;
        const stepsOk = !(prone && g.crawlStep) || (C?.src === g.crawlStep && C.m.has(`${inf}|${dims}|${S?.version ?? 0}|${S?.list.length ?? 0}`));
        if (baseOk && stepsOk) continue;
        staticMask(world, inf, prone);
        return true;
      }
    }
  }
  st.done = true;
  return false;
}

/** avoidMask's cached static part (null: no static solids and no crawl steps for it). */
function staticMask(world, inflate, prone) {
  const g = world.grid;
  const pad = inflate + CELL_SLACK;
  const S = world.bodySolids;
  let base = null;
  if (S?.list.length) {
    const key = `${inflate}|${g.cols}x${g.rows}`;
    base = S.masks.get(key);
    if (!base) {
      base = new Uint8Array(g.cols * g.rows);
      for (const o of S.list) if (!o.gone) stampObstacle(g, base, o.R, pad);
      // (a ladder's two ends — a tank's ladder foot a step from its shell — stay in the mask: the search opens them as
      // the ladder's ends only, world/pathfinding.js findPath)
      S.masks.set(key, base);
    }
  }
  if (prone && g.crawlStep) {
    const C = world._crawlStepMasks?.src === g.crawlStep ? world._crawlStepMasks : (world._crawlStepMasks = { src: g.crawlStep, m: new Map() });
    const key = `${inflate}|${g.cols}x${g.rows}|${S?.version ?? 0}|${S?.list.length ?? 0}`; // (the solids' part changes when one goes)
    let steps = C.m.get(key);
    if (!steps) {
      steps = base ? base.slice() : new Uint8Array(g.cols * g.rows);
      const h = g.cell / 2;
      for (let k = 0; k < g.crawlStep.length; k++) {
        if (!g.crawlStep[k]) continue;
        const c = g.cellCenter(k % g.cols, (k / g.cols) | 0);
        stampObstacle(g, steps, { x: c.x, z: c.z, h: 0, hl: h, hw: h }, pad);
      }
      C.m.set(key, steps);
    }
    base = steps;
  }
  return base;
}

/**
 * Inflation tiers (m) for a stance's path query (every point of the path keeps the stop margin): prone tries
 * any-heading room first, then lying parallel.
 */
export function inflationTiers(stance) {
  const S = bodyShape(stance);
  const lat = S.r + STOP_MARGIN;
  const full = Math.max(S.front, S.back) + STOP_MARGIN;
  return full > lat + 1e-6 ? [full, lat] : [lat];
}

/** Does a turn in place from h0 to h1 (shortest way) keep the body ≥ margin from every hull? */
export function sweepClear(world, x, z, h0, h1, stance, margin, ignore = null, y = null, dynamicOnly = false) {
  let d = h1 - h0;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  const n = Math.max(1, Math.ceil(Math.abs(d) / (Math.PI / 36)));
  for (let k = 1; k <= n; k++) if (bodyGap(world, x, z, h0 + (d * k) / n, stance, ignore, y, dynamicOnly) < margin) return false;
  return true;
}

/**
 * Nearest pose where the whole body keeps `margin` from every hull: the same spot with the nearest heading that is
 * reachable by turning in place (sweep clear when `sweep`), else the nearest walkable spot (rings to `maxDist`) with
 * the heading closest to the current one. Returns null when nothing is free.
 * `fits(x, z, h)`: an extra test every pose must pass (a body laid down: room for the physics' lying pose);
 * `shiftFirst`: the nearest spot with the SAME heading is tried before any turn (a man put down is laid a little
 * aside rather than swung round).
 * @returns {{x:number, z:number, heading:number, moved:boolean}|null}
 */
export function clearPose(world, x, z, heading, stance, { margin = STOP_MARGIN, ignore = null, sweep = true, maxDist = 2, walkable = null, fits = null, shiftFirst = false, y = null, dynamicOnly = false } = {}) {
  const free = (px, pz, h) => bodyGap(world, px, pz, h, stance, ignore, y, dynamicOnly) >= margin && (!fits || fits(px, pz, h));
  if (free(x, z, heading)) return { x, z, heading, moved: false };
  const DH = Math.PI / 12;
  const order = [];
  for (let k = 1; k <= 12; k++) { order.push(heading + k * DH, heading - k * DH); }
  const ok = walkable || ((px, pz) => world.grid?.walkableAt?.(px, pz) ?? true);
  /** Nearest ring spot (to maxDist) where one of `hs` is free (the heading closest to the current one), or null. */
  const rings = (hs) => {
    for (let r = 0.25; r <= maxDist + 1e-6; r += 0.25) {
      const n = Math.max(8, Math.round((2 * Math.PI * r) / 0.25));
      let best = null;
      for (let k = 0; k < n; k++) {
        const a = (k / n) * 2 * Math.PI, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
        if (!ok(px, pz)) continue;
        for (const h of hs) {
          if (!free(px, pz, h)) continue;
          const dh = Math.abs(Math.atan2(Math.sin(h - heading), Math.cos(h - heading)));
          if (!best || dh < best.dh) best = { x: px, z: pz, heading: h, dh };
          break;
        }
      }
      if (best) return { x: best.x, z: best.z, heading: best.heading, moved: true };
    }
    return null;
  };
  if (shiftFirst) { const p = rings([heading]); if (p) return p; }
  for (const h of order) {
    if (!free(x, z, h)) continue;
    if (sweep && !sweepClear(world, x, z, heading, h, stance, Math.min(margin, MOVE_MARGIN), ignore, y, dynamicOnly)) continue;
    return { x, z, heading: h, moved: false };
  }
  return rings([heading, ...order]);
}

/**
 * Minimum-area oriented rect around a convex polygon [[x, z], …] (rotating calipers over its edges), as an obstacle
 * {x, z, h, hl, hw}. A round outline stays a rect (its corners overhang a disc by ≤ 0.41 r);
 * callers pick a disc themselves when they know the shape is round.
 */
export function minAreaRect(hull) {
  if (!hull?.length) return null;
  if (hull.length < 3) {
    const xs = hull.map((p) => p[0]), zs = hull.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
    return { x: (x0 + x1) / 2, z: (z0 + z1) / 2, h: 0, hl: Math.max(0.05, (x1 - x0) / 2), hw: Math.max(0.05, (z1 - z0) / 2) };
  }
  let best = null;
  for (let k = 0; k < hull.length; k++) {
    const p = hull[k], q = hull[(k + 1) % hull.length];
    const h = Math.atan2(q[1] - p[1], q[0] - p[0]), c = Math.cos(h), s = Math.sin(h);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const [x, z] of hull) {
      const u = x * c + z * s, v = -x * s + z * c;
      if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v;
    }
    const area = (u1 - u0) * (v1 - v0);
    if (!best || area < best.area - 1e-9) {
      const um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
      best = { area, x: um * c - vm * s, z: um * s + vm * c, h, hl: Math.max(0.05, (u1 - u0) / 2), hw: Math.max(0.05, (v1 - v0) / 2) };
    }
  }
  const { area, ...R } = best;
  return R;
}

/** The pushable `u` is pushing right now (its rect moves with him and is no obstacle to him), or null. */
export function pushedBy(world, u) {
  for (const it of moverEntities(world)) if (it.interactKind === 'pushable' && it.pusher === u && it.goal) return it;
  return null;
}
