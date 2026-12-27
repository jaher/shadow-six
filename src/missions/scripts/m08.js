/**
 * BEL Mission 8 "Pyrotechnics": mission-local helpers (docs/missions/m08.md §4, §6, §10, §13). Owned by MISSIONS.
 *
 *  - The 4 m plateau is raised with `walkways` strips, one per grid row (map-builder has no area `elev`, D1).
 *    The row sweep is shared with M5 (scripts/m05.js plateauWalkways); here the holes are the ruined walls,
 *    the gun-pit parapet and the rim wire, given as thin rectangles so those cells keep their block.
 *  - rampWalkways(): a sloped road as a chain of short strips stepping ≤ 0.4 m (the grid's MAX_STEP is 0.6 m, D2).
 *  - m08Script(spec): runtime glue installed as `mission.script`:
 *      · the team starts prone (crawl stance) in the start yard;
 *      · plateau props, drums and vehicles are lifted to y 4; the plateau and the ramps get a mesh, the dry
 *        wadis a sunken bed (the placeholder cliff meshes are hidden).
 * @module missions/scripts/m08
 */

import * as THREE from 'three';
import { ruinedYard } from '../../art/terrain/hardpan.js';
import { terrainRamp, terrainBed, RAMP_TONES } from '../../art/kit-terrain.js';
import { terrainScarp, rampGuards, groundOnDrifts } from '../../art/rock-scarp.js';
import { rectPoly, plateauWalkways } from './m05.js';

export const PLATEAU_Y = 4;
export const TANK_DECK_Y = 4.5;
export const ROOF_Y = 4.5;

/** Thin rectangles (as {poly}) covering every segment of a polyline wall of `width` m (+0.2 m margin). */
export function segmentHoles(points, width = 0.8) {
  const out = [];
  for (let k = 0; k + 1 < points.length; k++) {
    const [ax, az] = points[k], [bx, bz] = points[k + 1];
    const len = Math.hypot(bx - ax, bz - az);
    out.push({ poly: rectPoly((ax + bx) / 2, (az + bz) / 2, len + width + 0.4, width + 0.4, Math.atan2(bz - az, bx - ax)) });
  }
  return out;
}

/** The plateau as walkway strips at PLATEAU_Y minus the holes. */
export function plateauStrips(poly, holes) {
  return plateauWalkways(poly, holes, PLATEAU_Y);
}

/**
 * A ramp from `a` [x, z, y] to `b` [x, z, y] as `steps` straight strips of `width` m, each at the mean height of
 * its stretch (Δy per step = |ya − yb| / steps, keep it ≤ 0.45 m). Strips overlap 0.3 m so no cell is skipped.
 * @returns {{points:number[][], width:number, y:number}[]}
 */
export function rampWalkways(a, b, width, steps) {
  const [ax, az, ay] = a, [bx, bz, by] = b;
  const len = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / len, uz = (bz - az) / len;
  const out = [];
  for (let k = 0; k < steps; k++) {
    const t0 = k / steps, t1 = (k + 1) / steps;
    const s0 = Math.max(0, t0 * len - 0.15), s1 = Math.min(len, t1 * len + 0.15);
    const y = +(ay + (by - ay) * ((k + 0.5) / steps)).toFixed(3);
    out.push({ points: [[+(ax + ux * s0).toFixed(2), +(az + uz * s0).toFixed(2)], [+(ax + ux * s1).toFixed(2), +(az + uz * s1).toFixed(2)]], width, y });
  }
  return out;
}

// ------------------------------------------------------------------ visuals (browser only)

/** Old flat colours of the prisms → [top, side] texture sets (art/dressing.js). */
const PRISM_SETS = { 0x7d6a4c: ['sand', 'rockOchre'], default: ['sand', 'rockOchre'] }; // art pass: an eroded rock face, not ashlar

function prism(points, h, top, side, ramps = [], map = null) {
  // cliffs lane r1: a natural rock scarp (art/rock-scarp.js: jointed beds, gullies, broken rim, fallen stone) in place of
  // the extruded prism; the top is the same outline at the same height (the walk surface), the face never forward of it
  const T = PRISM_SETS[top] || PRISM_SETS.default;
  const { plumb, keepOff } = rampGuards(ramps);
  return terrainScarp(points, h, { top: T[0], side: T[1], theater: 'desert', id: 'm08:plateau', plumb, keepOff, map });
}

/**
 * A sloped road slab from a → b (x, z, y), `width` wide: a worn track (art/kit-terrain.js wornRampTop) — the mission's
 * road paint runs up both ramps (T4 the W cut, T5 the NE supply track), so the travelled band carries its tone and the
 * ruts run on from the road at the foot; its skirt lies on the drawn ground (`groundAt`).
 */
function rampMesh(a, b, width, color, groundAt = null) {
  return terrainRamp(a, b, width, { top: 'gravel', side: 'rockOchre', faceUp: true, wear: { road: RAMP_TONES.road, foot: RAMP_TONES.ground, groundAt } });
}

/** Plateau prism, ramps and wadi beds; plateau props lifted to PLATEAU_Y; placeholder cliff meshes hidden. */
export function buildPlateauVisuals(world, spec) {
  if (!world.scene || world._m08Visuals) return;
  world._m08Visuals = true;
  const root = new THREE.Group();
  root.name = 'm08:terrain';
  root.add(prism(spec.plateau, PLATEAU_Y - 0.02, 0x7d6a4c, 0x5e4e38, spec.ramps, world.width > 0 ? [world.width, world.depth] : null));
  const ground = (typeof world.terrain?.surfaceAt === 'function' ? (x, z) => world.terrain.surfaceAt(x, z) : null);
  for (const r of spec.ramps || []) root.add(rampMesh(r.a, r.b, r.width, 0x74644a, ground));
  if (spec.ruinEdges) {
    root.add(ruinedYard(spec.ruinEdges, [[14, 30], [14.15, 27.4], [13.65, 24.7], [12.3, 22.96], [10.7, 22.35]], PLATEAU_Y - .02));
  }
  for (const poly of spec.wadis || []) root.add(terrainBed(poly, 0.03, 'gravel'));
  world.scene.add(root);
  groundOnDrifts(world, root);   // (the sand banked at the scarp's foot: the ground's own, art/rock-scarp.js)
  for (const id of spec.hide || []) { const o = world.structures?.get(id)?.object3d; if (o) o.visible = false; }
  for (const id of spec.lift || []) {
    const o = world.structures?.get(id)?.object3d;
    if (o && !o.userData.m08Lifted) { o.userData.m08Lifted = true; o.position.y += PLATEAU_Y; }
  }
}

/** Logical heights: plateau drums and the vehicles parked on the plateau stand at PLATEAU_Y. */
export function liftEntities(world, spec) {
  for (const id of spec.lift || []) {
    const e = world.structures?.get(id)?.entity;
    if (e && !e.carriedBy && !e.exploded && !(e.y > 0)) e.y = PLATEAU_Y;
  }
  for (const id of spec.liftVehicles || []) { const v = world.byId?.(id); if (v && !v.destroyed) v.y = PLATEAU_Y; }
}

/**
 * mission.script(world, director): installed once after the lazy set-piece init. `.visuals`: the plateau meshes alone,
 * built by Game as the load ends (textures resident, programs linked); the script's run finds them built.
 */
export function m08Script(spec) {
  const script = (world) => {
    buildPlateauVisuals(world, spec);
    liftEntities(world, spec);
    // §7 both men start prone in the start yard (only on a fresh start, not after a quick load)
    if ((world.time ?? 0) < 0.5) {
      for (const c of world.commandos || []) {
        const y = world.grid?.elevAt?.(c.x, c.z) ?? 0;
        if (y > 0 && !(c.y > 0)) c.y = y; // spawned on the plateau: stand on it, not inside it
        if (c.stance !== 'stand') continue;
        if (typeof c.setStance === 'function') c.setStance('crawl'); else c.stance = 'crawl';
      }
    }
  };
  script.visuals = (world) => buildPlateauVisuals(world, spec);
  script.hides = spec.hide || []; // the structures its visuals hide (map-builder: their dressing is never drawn, cliffs lane r1)
  return script;
}
