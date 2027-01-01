/**
 * Map builder — owned by MISSIONS (schema-driven building; visuals are ART's placeholder props).
 * Builds a mission's static world from its normalized def (design-spec §7.3):
 *   1. base terrain + `terrain[]` features (rect | poly | path | circle)
 *   2. every structure via art/props.js `buildProp` (mesh + footprints), with schema-level footprint
 *      shaping: `points` polygons for area props (cliffs), `segments` for linear props with gaps, `ring`
 *      MG sandbag rings, rect footprints for round props given `w × d`, `deck:true` (dam crest → bridge)
 *   3. grid passes terrain → shore rim (`shoreShallowWidth`, deep water within that distance of land →
 *      SHALLOW) → bridge → block → elevation (`walkways`, watchtower decks: raised walkable surfaces)
 *   4. meshes + interactables (explosive targets, doors/gates, switches, ladders, pickups, extraction)
 *   5. off-grid links (`climbLinks`, `ladders`; endpoints snapped onto a walkable cell at their height)
 *   6. mission registries on the world: `world.zones` (+ `world.alarm.zones`), `world.barracks`,
 *      `world.jails`, `world.ladders`, `world.triplines`, `world.markers`
 * Units and vehicles are spawned by the Game, not here.
 * @module world/map-builder
 */

import * as THREE from 'three';
import { terrainCode, LINK, T, B, MAX_STEP } from './grid.js';
import { CONFIG } from '../config.js';
import { pointInPolygon } from '../core/math.js';
import { normalizeMission } from '../missions/schema.js';
import { buildProp, prepareProp, LINEAR_PROPS } from '../art/props.js';
import { clearPreparedCliffs } from '../art/rock-scarp.js';
import { edgeStructureRuns, edgeLineExtensions, edgeBuildingRows } from './edge-extend.js';
import { buildEdgeBuildings, edgeBuildingFlatLines } from '../art/edge-buildings.js';
import { extendPath } from './apron-field.js';
import { cellWetAt } from './veg-shore.js';
import { buildTerrainG, canBuildRealTerrain, TREE_TYPES, coverPropsWithSnow, setPropSnow, wireTrailRecords, buildMaskedWater } from '../art/terrain.js';
import { buildWaterAsync, raisedWaterMasks, gameplayWaterLevel, WATER_LEVEL } from '../art/water.js';
import { buildWalkDeck, WALK_SHIFT, dressingMaterial } from '../art/dressing.js';
import { buildDamStairs, stairTopAt } from '../art/dam-stairs.js';
import { gameplayGeometry } from '../engine/gameplay-geometry.js';
import { drapeOnGround } from '../art/kit-terrain.js';
import { StairField, damFlights, platformFlight, linkFlight, flightLocal, lineAt } from './stairs.js';
import { createDamWater, createDamWaterG, hasDamWater, loadDamPoolTextures } from '../render/dam-water.js';
import { buildMissionWire } from '../art/wire-obstacles.js';
import { railBeds } from '../missions/rail-clearance.js';
import * as WaterModule from '../art/water/index.js';
import { buildExtraProp, isExtraProp, isPlatformProp } from '../art/props-extra.js';
import { installSetpieces } from '../missions/setpieces.js';
import { Interactable, createInteractable, createPickup, createExtraction, spawnMissionInteractables } from '../entities/interactables.js';
import { tickBuildings, buildingLog, libraryHinted } from '../art/building-props.js';
import { wireFuelHooks } from '../art/fuel-hooks.js';
import { buildSwitchStation } from '../art/switch-station.js';
import { hasStation, stationLayout, stampStation } from './switch-station.js';
import { isFuelStructure } from '../art/fuel-tanks.js';
import { createWindFx } from '../render/wind-fx.js';
import { createAmbientLife } from '../render/ambient-life.js';
import { normalizeRoadNetwork, paintRoadGrid, RoadIndex, expandFurniture, FURNITURE_BLOCK, SURFACES } from './roads.js';
import { stampRails } from '../art/rail-finish.js';
import { buildPavement } from '../art/pavement/index.js';
import { setAntiTilingQuality } from '../art/anti-tiling.js';
import { buildFurniture } from '../art/furniture/index.js';
import { createStreetLights } from '../render/street-lights.js';
import { resolveLighting } from '../engine/lighting.js';
import { createBuildingBatch, holdLodAttach } from '../art/building-library.js';
import { resolvePlacementG, wantsShape, placeCat, RULES } from './placement.js';
import { convexHull } from './placement-geom.js';
import { boulderRowNavParts, polySolidCells, polySolidRects } from '../art/boulder-row.js';
import { isProcRuin, procRuinNavParts, procSolids } from '../art/ruin-tower.js';
import { gateLayout } from './breakables.js';
import { categoryOf } from '../debug/clip-rules.js';
import { setStaticSolids, removeStaticSolids, minAreaRect, SOLID_BAND_TOP } from './body-clearance.js';
import { rockFacesOf } from './rock-faces.js';
import { planHull, planCells, finestMeshes, measureTop, lowSurfaces, overheadCells, dataKey, SNOW_WADE,
  planHullG, planCellsG, deckFieldG, lowSurfacesG, overheadCellsG, standingCellsG } from './placement-visual.js';
import { mountWinterRailDisplay } from '../art/terrain/track-approach.js';
import { due, runSync, runSliced, nextTask } from '../engine/slice.js';
import { applyLibraryNav, libraryDoorPoints, wireLibraryDoors, libraryDecksG, calibrateDeck, calibrateDeckG, libraryWaterObstacles } from './map-library.js';
import '../entities/bcd-interactables.js'; // registers the BCD mechanics' interactable kinds (docs/bcd-plan.md §1.10)

/** Grid owner ids for structures start here (entity ids stay far below). */
export const STRUCTURE_OWNER_BASE = 100000;

/** Write one footprint into the grid layer(s) it declares. `pass` = 'terrain' | 'bridge' | 'block'. */
export function applyFootprint(grid, fp, pass, owner = 0) {
  let layer, value;
  if (pass === 'terrain') { if (fp.terrain == null) return; layer = 'terrain'; value = fp.terrain; }
  else if (pass === 'bridge') { if (!fp.bridge) return; layer = 'bridge'; value = 1; }
  else { if (!fp.block) return; layer = 'block'; value = fp.block; }
  const own = pass === 'terrain' ? undefined : owner;
  switch (fp.shape) {
    case 'rect': grid.fillOrientedRect(fp.x, fp.z, fp.w, fp.d, fp.rot ?? 0, layer, value, own); break;
    case 'circle': grid.fillCircle(fp.x, fp.z, fp.r, layer, value, own); break;
    case 'poly': grid.fillPoly(fp.points, layer, value, own); break;
    case 'line': grid.fillLine(fp.points, fp.width, layer, value, own); break;
    default: console.warn('[map-builder] unknown footprint shape', fp.shape);
  }
}

/** Apply a mission `terrain[]` entry ({type:'rect'|'poly'|'path'|'circle', terrain, ...}). rect x,z = NW corner. */
function applyTerrainFeature(grid, t) {
  const code = terrainCode(t.terrain);
  if (t.type === 'rect') grid.fillRect(t.x, t.z, t.w, t.d, 'terrain', code);
  else if (t.type === 'poly') grid.fillPoly(t.points, 'terrain', code);
  else if (t.type === 'path') grid.fillLine(t.points, t.widths ?? t.width ?? 3, 'terrain', code); // widths: per point
  else if (t.type === 'circle') grid.fillCircle(t.x, t.z, t.r, 'terrain', code);
}

const pts2 = (points) => points.map((p) => (Array.isArray(p) ? p : [p.x, p.z]));
/** Polygon centroid (vertex average — good enough to place a placeholder mesh). */
function centroid(points) {
  const p = pts2(points);
  return [p.reduce((s, q) => s + q[0], 0) / p.length, p.reduce((s, q) => s + q[1], 0) / p.length];
}

/**
 * Points of an MG sandbag ring: a 270° arc of radius r around (x, z), open behind the gunner (the
 * opening faces away from `rot`, the covered direction). Used as a `line` footprint.
 */
export function ringPoints(x, z, r, rot = 0, arcDeg = 270, n = 12) {
  const arc = (arcDeg * Math.PI) / 180, out = [];
  for (let k = 0; k <= n; k++) {
    const a = rot - arc / 2 + (arc * k) / n;
    out.push([x + Math.cos(a) * r, z + Math.sin(a) * r]);
  }
  return out;
}

/**
 * Build one structure def: calls buildProp and applies the schema-level footprint shaping.
 * @returns {{object3d: THREE.Object3D, footprints: object[], interactables?: object[]}}
 */
/** A mission structure that is an explosive fuel drum (§3.6 `barrel` class) → spawned as a Barrel entity. */
export function isExplosiveBarrel(s) {
  return !!s && s.type === 'barrels' && s.explosive === 'barrel';
}

export function buildStructure(s, ctx) {
  const r = buildStructureCore(s, ctx);
  // wall walks get a plank deck on posts, stopping at the wall's inner face (units never stand in the air);
  // a rock massif (`cliff`) is its own walking surface: its broken top carries the units, no deck
  // (a fuel deck block, M8, models its own grating deck: no plank deck over it, docs/fuel-tanks.md §5.2)
  if (s.walkways?.length && s.type !== 'cliff' && ctx.library !== false && !ctx.navOnly && r.object3d && !ownDeck(r.object3d)) {
    const strips = walkwayStrips(s);
    if (strips.length) {
      const deck = buildWalkDeck(strips); // world coords → into the structure's frame
      r.object3d.updateMatrixWorld(true);
      deck.applyMatrix4(r.object3d.matrixWorld.clone().invert());
      r.object3d.add(deck);
    }
  }
  return r;
}

/** buildStructure's heavy builds ahead, as a sliced job (art/props.js prepareProp: its params as buildStructureCore's). */
function* prepareStructuresG(list, ctx) {
  clearPreparedCliffs();
  for (const s of list) {
    if (s.type !== 'cliff' || isExplosiveBarrel(s)) continue;
    const { type, segments, visualRuns, placementDropped, visualWalkways, ...params } = s;
    if (segments || visualRuns) continue;
    if (Array.isArray(params.points) && params.points.length >= 3 && params.x == null) [params.x, params.z] = centroid(pts2(params.points));
    yield* prepareProp(type, params.deck ? { ...params, h: params.deckY ?? 0.6 } : params, ctx);
  }
}

/** Does a structure visual (library model) carry its own walkable deck (fuel tank farm grating)? */
function ownDeck(o) {
  let own = false;
  // (M16: the corner block's W part carries its stone terrace and the E part its iron balcony = walkway B)
  o.traverse((n) => { if (/^(fuel_tank_farm|townhouse_corner_w)/.test(n.userData?.libraryAsset || '')) own = true; });
  return own;
}

/** Deck strips of a structure's `walkways` with the wall band (its runs ± half width) cut out. */
export function walkwayStrips(s) {
  const runs = (s.segments || (s.points ? [s.points] : [])).map(pts2), hw = (s.width ?? 0.5) / 2 + 0.03, out = [];
  for (const w of s.visualWalkways || s.walkways || []) {
    const p = pts2(w.points), W = w.width ?? 1.2;
    for (let k = 0; k + 1 < p.length; k++) {
      const [ax, az] = p[k], [bx, bz] = p[k + 1], L = Math.hypot(bx - ax, bz - az);
      if (L < 1e-6) continue;
      const nx = -(bz - az) / L, nz = (bx - ax) / L, mx = (ax + bx) / 2, mz = (az + bz) / 2;
      // across offset of the nearest wall segment (walks run along their wall)
      let best = null;
      for (const run of runs) for (let q = 0; q + 1 < run.length; q++) {
        const [cx, cz] = run[q], [dx, dz] = run[q + 1], l2 = (dx - cx) ** 2 + (dz - cz) ** 2 || 1;
        const t = Math.max(0, Math.min(1, ((mx - cx) * (dx - cx) + (mz - cz) * (dz - cz)) / l2));
        const fx = cx + (dx - cx) * t, fz = cz + (dz - cz) * t, dist = Math.hypot(fx - mx, fz - mz);
        if (!best || dist < best.dist) best = { dist, off: (fx - mx) * nx + (fz - mz) * nz };
      }
      let lo = -W / 2, hi = W / 2;
      if (best && best.dist < W / 2 + hw) {
        // the palisade steps WALK_SHIFT away from the walk (dressing buildWall): the deck meets its rails
        const toward = Math.sign(-best.off) || 1, inner = hw - WALK_SHIFT + 0.07;
        const b0 = best.off - (toward < 0 ? inner : hw), b1 = best.off + (toward > 0 ? inner : hw);
        if (hi - b1 >= b0 - lo) lo = Math.max(lo, b1); else hi = Math.min(hi, b0);
      }
      if (hi - lo >= 0.3) out.push({ ax, az, bx, bz, off: (lo + hi) / 2, width: hi - lo, y: w.y });
    }
  }
  return out;
}

function buildStructureCore(s, ctx) {
  const { type, segments, visualRuns, placementDropped, visualWalkways, ...params } = s;
  // placement rules (world/placement.js): the visual run is cut / chained, the nav footprint keeps the authored line
  if (visualRuns && LINEAR_PROPS.includes(type)) {
    const nav = buildStructureCore({ ...params, type, ...(segments ? { segments } : {}) }, { ...ctx, library: false, navOnly: true });
    const group = new THREE.Group();
    group.name = `prop:${type}${params.id ? ':' + params.id : ''}`;
    for (const run of visualRuns) group.add(buildProp(type, { ...params, points: run }, ctx).object3d);
    return { object3d: group, footprints: nav.footprints, interactables: nav.interactables || [] };
  }
  // linear prop with gaps: one buildProp per segment, merged
  if (segments && LINEAR_PROPS.includes(type)) {
    const group = new THREE.Group();
    const footprints = [];
    for (const seg of segments) {
      const r = buildProp(type, { ...params, points: seg }, ctx);
      group.add(r.object3d);
      footprints.push(...r.footprints);
    }
    return { object3d: group, footprints, interactables: [] };
  }
  // area prop given as a polygon (cliffs, irregular ruins): mesh at the centroid, poly footprint
  const poly = !LINEAR_PROPS.includes(type) && Array.isArray(params.points) && params.points.length >= 3 ? pts2(params.points) : null;
  if (poly && params.x == null) [params.x, params.z] = centroid(poly);
  // walkable decks (dam crest) sit at ground level on this flat map: the placeholder mesh is the deck slab,
  // the structure's real height stays in the def (`h`) for FX/collapse
  // §7.7 types (villa, rail_bridge, lock_gate, v2_rocket …): placeholder builders in art/props-extra.js
  const r = (isExtraProp(type) ? buildExtraProp : buildProp)(type, params.deck ? { ...params, h: params.deckY ?? 0.6 } : params, ctx);
  let fps = r.footprints;
  const blockOf = (list) => list.find((f) => f.block)?.block ?? null;
  if (poly) {
    const block = params.block ?? blockOf(fps) ?? B.HIGH;
    fps = [...fps.filter((f) => !f.block), { shape: 'poly', points: poly, block }];
  } else if (params.ring) {
    const block = params.block ?? blockOf(fps) ?? B.LOW;
    fps = [...fps.filter((f) => !f.block), { shape: 'line', points: ringPoints(params.x, params.z, params.ring.r, params.rot ?? 0, params.ring.arc ?? 270), width: params.ring.width ?? 0.8, block }];
  } else if (params.w != null && params.d != null && fps.length && fps.every((f) => f.shape === 'circle')) {
    // round catalogue prop (rocks, …) given an explicit w × d: oriented rect footprint
    fps = fps.map((f) => ({ ...f, shape: 'rect', x: params.x, z: params.z, w: params.w, d: params.d, rot: params.rot ?? 0 }));
  }
  // `navParts` ({x, z, w, d, block} rects or {points, block} polygons in the structure's frame, before `rot`): the
  // drawn model's own walls and low parts as the gameplay footprints, in place of the w × d block — what a wall hides
  // and stops is where it is drawn, in the browser and in the grid-only builds alike (M7's brick ruins: the shell walls
  // B.HIGH, breach and rubble B.LOW; a boulder row's rocks, art/boulder-row.js: each boulder's body-height outline
  // B.LOW, its section at a guard's eye height B.HIGH)
  const navParts = Array.isArray(params.navParts) ? params.navParts : Array.isArray(params.boulders) ? boulderRowNavParts(params)
    : isProcRuin({ type, ...params }) ? procRuinNavParts(params) : null;
  if (navParts) {
    const rot = params.rot ?? 0, c = Math.cos(rot), s = Math.sin(rot), x0 = params.x ?? 0, z0 = params.z ?? 0;
    const at = ([u, v]) => [x0 + u * c - v * s, z0 + u * s + v * c];
    fps = [...fps.filter((f) => !f.block), ...navParts.map((p) => (p.points ? { shape: 'poly', points: p.points.map(at), block: p.block }
      : { shape: 'rect', x: x0 + p.x * c - p.z * s, z: z0 + p.x * s + p.z * c, w: p.w, d: p.d, rot, block: p.block }))];
  }
  // thin blocking rects (gates, barriers) must stay ≥ 2 cells thick at any rotation, or diagonal ones leak
  fps = fps.map((f) => (f.block && f.shape === 'rect' && Math.min(f.w, f.d) < 2 * ctx.grid.cell
    ? (f.w < f.d ? { ...f, w: 2 * ctx.grid.cell } : { ...f, d: 2 * ctx.grid.cell }) : f));
  if (params.deck) {
    // walkable deck (dam crest): blocking footprints become bridge cells
    fps = fps.map((f) => (f.block ? { ...f, block: undefined, bridge: 1 } : f));
  }
  return { ...r, footprints: fps };
}

/**
 * Run the placement rules (world/placement.js) over a mission's first-pass build. Browser: solids use their visual
 * plan hulls (library sidecar meshes, dressing); grid-only: the data footprints.
 * @returns {ReturnType<typeof resolvePlacement> & {changed: Set<number>}}
 */
export function placeStructures(mission, first, o = {}) { return runSync(placeStructuresG(mission, first, o)); }

/** placeStructures() as a sliced job (engine/slice.js): the shapes measured, then the rules run, pausing in between. */
export function* placeStructuresG(mission, first, { grid, meshes = false, realTerrain = false } = {}) {
  const hulls = new Map();
  function* shapeOfG(def, k, band) {
    const r = first[k];
    if (!r?.object3d || TREE_TYPES.includes(def.type)) return null;
    const key = `${k}:${band}`;
    if (!hulls.has(key)) {
      if (band === 'low') hulls.set(key, yield* planCellsG(r.object3d, { maxY: 1.8, cell: 0.25 }));
      else if (band.startsWith('body')) hulls.set(key, yield* planCellsG(r.object3d, { minY: 0.3, maxY: +band.split(':')[1] || 1.8, cell: 0.25, fit: true }));
      else { const h = yield* planHullG(r.object3d); hulls.set(key, h ? [h] : null); }
    }
    return hulls.get(key);
  }
  const shapeOf = meshes ? (def, k, band) => runSync(shapeOfG(def, k, band)) : null;
  // the shapes the rules ask for first (placement structureRecords: every structure's low, tall and body shapes, in
  // that order), measured here a slice at a time; the rules then find them made (later `body:<h>` asks measure then)
  if (meshes) for (const [k, def] of (mission.structures || []).entries()) {
    if (!wantsShape(def)) continue;
    for (const band of ['low', 'tall', 'body']) yield* shapeOfG(def, k, band);
  }
  const W = grid.width, D = grid.depth;
  const wet = (x, z) => { const t = grid.terrainAt?.(x, z); return t === T.WATER || t === T.SHALLOW; };
  const isFree = (x, z, cat, pt) => x > 0.5 && z > 0.5 && x < W - 0.5 && z < D - 0.5 && (!wet(x, z) || wet(pt.x, pt.z));
  // trees and bushes keep off the water (world/veg-shore.js; the drawn shore follows these cells within ~a cell)
  const wetAt = cellWetAt(grid, RULES.shore + 0.5);
  const res = yield* resolvePlacementG(mission.structures || [], { shapeOf, isFree, wetAt, vehicles: mission.vehicles, terrain: mission.terrain, items: mission.items, interactables: mission.interactables,
    links: { climbLinks: mission.climbLinks, ladders: mission.ladders } });
  const changed = new Set();
  res.structures.forEach((d, k) => {
    const o = (mission.structures || [])[k];
    if (d.visualRuns || d.visualWalkways || d.x !== o.x || d.z !== o.z) changed.add(k);
  });
  return { ...res, changed };
}

/**
 * Walk-only footprints (`navOnly: true`, e.g. a stair's open hand rail): their cells are nav blocks (grid.navStamp)
 * that stop walkers and vehicles but neither sight nor cover nor the physics statics.
 */
export function stampNavFootprints(world, built) {
  const grid = world.grid;
  let scratch = null;
  for (const b of built) {
    const fps = (b.footprints || []).filter((f) => f.navOnly);
    if (!fps.length) continue;
    scratch ||= new grid.constructor(grid.width, grid.depth, grid.cell);
    scratch.block.fill(0);
    for (const fp of fps) applyFootprint(scratch, { ...fp, block: B.HIGH }, 'block', 0);
    const cells = [];
    for (let k = 0; k < grid.size; k++) if (scratch.block[k] && !grid.elev[k]) cells.push(k);
    grid.navStamp(`navfp:${b.owner}`, cells);
  }
}

/**
 * Boom barrier in a wider wall opening (mission gate def `gap: [lo, hi]`, local metres along the gate line): nav-only
 * blocks (grid.navStamp, never cleared by raising the boom, no physics statics) over the pivot side (S gate post, pivot
 * post, counterweight), the fork rest post and the far gate post. The rest of [w/2, hi] is the pedestrian footway.
 */
export function stampBarrierGaps(world, built) {
  const grid = world.grid, c = grid.cell;
  for (const b of built) {
    const d = b.def;
    if (b.type !== 'gate' || !Array.isArray(d.gap)) continue;
    const w = d.w ?? 4, rot = d.rot ?? 0, tx = Math.cos(rot), tz = Math.sin(rot), cells = new Set();
    // the fork rest and the far post keep the body clearance (placement rule e, RULES.bodyNav) on the footway's side:
    // a walker's swinging arm passes them instead of brushing them (clip-2, M2 seed 11)
    const fw = gateLayout(d)?.footway, m = RULES.bodyNav;
    const rest = Math.max(w / 2 + 0.3, fw ? fw[0] + m : 0), far = Math.min(d.gap[1] - 0.32, fw ? fw[1] - m : Infinity);
    const rects = [[d.gap[0] - 0.1, -w / 2, 0.55], [w / 2 + 0.02, rest, 0.2 + (fw ? m : 0)], [far, d.gap[1] + 0.1, 0.55]];
    for (const [u0, u1, hv] of rects) {
      const R = Math.max(Math.abs(u0), Math.abs(u1)) + hv + c;
      const i0 = Math.max(0, Math.floor((d.x - R) / c)), i1 = Math.min(grid.cols - 1, Math.floor((d.x + R) / c));
      const j0 = Math.max(0, Math.floor((d.z - R) / c)), j1 = Math.min(grid.rows - 1, Math.floor((d.z + R) / c));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const px = (i + 0.5) * c - d.x, pz = (j + 0.5) * c - d.z, u = px * tx + pz * tz, v = -px * tz + pz * tx;
        if (u >= u0 && u <= u1 && Math.abs(v) <= hv) cells.add(j * grid.cols + i);
      }
    }
    grid.navStamp(`barrier:${b.owner}`, [...cells]);
  }
}

/**
 * Rule (e) body clearance (m): a cell is blocked when a visual comes this close to its centre, so a walker on the
 * nearest free cell centre keeps its shoulders and boots out of the post, curb or log end beside it (decks too:
 * their ends keep their way on through keepDeckAccess).
 */
export const VIS_NAV_MARGIN = RULES.bodyNav;

/** Placement categories whose visuals block walking beyond their footprints (rule e). */
const VIS_NAV_CATS = new Set(['building', 'tower', 'tent', 'ruins', 'prop', 'rocks', 'rocks_big', 'vehicle', 'emplacement', 'pole', 'sandbags', 'cliff']);

/**
 * Rule (e) nav clearance vs meshes: every cell whose centre lies under (or within VIS_NAV_MARGIN of) a
 * structure's visual at body height (0.3–1.8 m, enclosed interiors filled) and is still walkable ground becomes a
 * nav-only block (grid.navBlock: sight and cover unchanged). Door approaches, link / ladder ends keep a 0.9 m free disc. Cleared when the
 * structure is destroyed.
 * @returns {{cells: number, structures: number}}
 */
/** The mission's points whose ways the nav stamps keep open: spawns, posts, pickups, devices, exits, navKeep. @returns {number[][]} */
/** Both ends of every stair / ramp on the grid (grid.addRamp: top a, foot b), [x, z] each. */
export const rampEnds = (grid) => (grid.ramps || []).filter((r) => !r.viewOnly).flatMap((r) => [[r.ax, r.az], [r.bx, r.bz]]);

export function missionWayPoints(mission, interactables = []) {
  const out = [];
  const add = (x, z) => { if (Number.isFinite(x) && Number.isFinite(z)) out.push([x, z]); };
  for (const u of [...(mission.commandos || []), ...(mission.enemies || [])]) if (!u.vehicle && !u.elevated) add(u.x, u.z);
  for (const it of [...(mission.items || []), ...interactables]) {
    add(it.x, it.z);
    if (it.params?.stand) add(it.params.stand.x, it.params.stand.z); // where a switch station's operator stands
  }
  for (const z of [mission.extraction, mission.rendezvous]) if (z) add(z.x, z.z);
  // the places a mission names to keep reachable (`navKeep`: M7's U-boat charge spots over the pier and a gangway whose
  // hand rails the stamps had closed, and a dead-end pocket its plan uses, the W wedge)
  for (const p of mission.navKeep || []) if (Array.isArray(p)) add(p[0], p[1]);
  return out;
}

/**
 * Ground-level cells of a `noWalk` polygon: cell centre inside, not a deck (bridge) cell, not raised (a stair's treads,
 * a roof: elev > 0.3) and not on or beside a ramp's run (`keepRamp` m, default 0.25), so the walks above and beside
 * the area stay open. With a named walking level, block that floor alone (M21's
 * parapets). The streets below and sight lines stay intact. @returns {number[]} cell indices
 */
export function noWalkCells(grid, area) {
  const pts = area?.points;
  if (!Array.isArray(pts) || pts.length < 3) return [];
  const m = area.keepRamp ?? 0.25, c = grid.cell;
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const [x, z] of pts) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); }
  const out = [];
  for (let j = Math.max(0, Math.floor(z0 / c)); j <= Math.min(grid.rows - 1, Math.floor(z1 / c)); j++) {
    for (let i = Math.max(0, Math.floor(x0 / c)); i <= Math.min(grid.cols - 1, Math.floor(x1 / c)); i++) {
      const x = (i + 0.5) * c, z = (j + 0.5) * c, k = grid.idx(i, j);
      if (!pointInPolygon(x, z, pts) || grid.bridge[k]) continue;
      if (area.level == null ? grid.elev[k] > 0.3 : Math.abs(grid.elev[k] - area.level) > 0.05) continue;
      if (grid.ramps && grid.nearRamp(x, z, m)) continue;
      out.push(k);
    }
  }
  return out;
}

/**
 * Stamp every `noWalk` area (normalized mission) as a nav-only block (`nowalk:<id>`: isWalkable false for walkers,
 * swimmers, divers and boats; sight unchanged) and publish the union as `grid.noWalk` (Uint8Array, 1 = no-walk; null
 * when there is none): a body coming to rest there is moved out (physics/feedback.js).
 * @returns {number} cells stamped
 */
export function stampNoWalk(grid, areas) {
  grid.noWalk = null;
  let n = 0;
  for (const [k, a] of (areas || []).entries()) {
    const cells = noWalkCells(grid, a);
    if (!cells.length) continue;
    grid.navStamp(`nowalk:${a.id ?? k}`, cells);
    grid.noWalk ||= new Uint8Array(grid.size);
    for (const c of cells) grid.noWalk[c] = 1;
    n += cells.length;
  }
  return n;
}

// A no-walk strip on a roof is a barrier at that level. The clearance
// passes project several storeys onto a single connectivity map. Including
// the parapet in that map can cause them to open a way through the ground
// floor below. Omit just those counts while fitting margins. The real grid
// stays blocked throughout, including across yields and later re-stamps.
function clearanceBlocks(grid) {
  let counts;
  if (grid.noWalk) for (const [key, cells] of grid._navStamps) {
    if (!key.startsWith('nowalk:')) continue;
    for (const k of cells) if (grid.elev[k] > 0.3) {
      counts ??= grid.navBlock.slice();
      counts[k]--;
    }
  }
  return counts ?? grid.navBlock;
}

function clearancePieces(grid) {
  const navBlock = clearanceBlocks(grid);
  return walkPiecesG(navBlock === grid.navBlock ? grid : Object.assign(Object.create(grid), { navBlock }));
}

/** Keep radius (m) around a climb / ladder end: its own cell stays open, the wall beside it still blocks. */
const LINK_KEEP_R = 0.4;
/** Keep radius (m) around a real door's approach point (its cell; the steps beside it keep their clearance). */
const DOOR_KEEP_R = 0.5;
/**
 * Points the visual nav rules keep open: door approaches, garrison doors (a 0.9 m disc), climb / ladder ends
 * (LINK_KEEP_R). @returns {number[][]} [x, z, r?]
 */
export function navKeepPoints(world, built) {
  const keep = [];
  // the assets' real doors: their approach cell (the way out of it is kept by keepWays); a layout's guessed door
  // side keeps the 0.9 m doorway disc
  for (const [, p] of world.structureDoors || []) keep.push([p[0], p[1], DOOR_KEEP_R]);
  for (const b of built) {
    // (`doorWay: false`: a shut house whose door is only drawn — its porch / steps stay out of the walk; M1 house_s)
    if (b.def.doorWay !== false) for (const d of b.library?.doors || []) if (d.approach) keep.push([d.approach.x, d.approach.z, DOOR_KEEP_R]);
    // (the asset's real door when there is one: structureDoors above; else the layout's door side or explicit [x, z])
    if ((b.def.enterable || b.def.garrison) && !world.structureDoors?.has?.(b.def.id)) {
      if (Array.isArray(b.def.door) && b.def.door.length >= 2) keep.push([b.def.door[0], b.def.door[1], DOOR_KEEP_R]);
      else { const p = doorPoint(b.def); keep.push([p.x, p.z]); }
    }
  }
  // link ends: the end's own spot (the climber's / ladder user's body), not the 0.9 m doorway disc
  for (const l of world.grid.links || []) { keep.push([l.a.x, l.a.z, LINK_KEEP_R]); keep.push([l.b.x, l.b.z, LINK_KEEP_R]); }
  // a mission's own kept ground (`navKeep`: [[x, z, r], …]): a way its play needs that a mesh's body clearance would
  // squeeze shut (M8: the lane between the Gatling pit's ring and the supply track's side)
  for (const p of world.mission?.navKeep || []) keep.push([p[0], p[1], p[2] ?? DOOR_KEEP_R]);
  return keep;
}

/** Head room (m) a walker needs under eaves, porch roofs and lintels (a standing figure is ~1.8 m). */
export const HEAD_ROOM = 1.9;
/** Probes: `on` re-tests every head room stamp's cells exactly, nothing kept (stampHeadroom); `mismatch`: stamps that differed. */
export const headroomCheck = { on: false, stamps: 0, mismatch: 0 };

/**
 * Rule (e) head room: open cells under an overhang (grid.overLo: eaves, porch roofs, a tower cabin) lower than
 * HEAD_ROOM above the walking surface there (terrain + steps / skirts: world.groundY) are nav-blocked, so a walker
 * does not stand with his head in the roof. The cells holding a door approach or a link end stay open. Recomputed
 * when a structure is destroyed (its overhang goes).
 * @returns {{cells: number, off: Function|null}}
 */
export function stampHeadroom(world, built) {
  const grid = world.grid;
  if (!grid.overLo) return { cells: 0, off: null };
  const keep = new Set(navKeepPoints(world, built).map(([x, z]) => { const c = grid.worldToCell(x, z); return grid.inBounds(c.i, c.j) ? grid.idx(c.i, c.j) : -1; }));
  // the overhang cells (overLo finite: grid.overCells, kept by overStamp): a re-stamp walks those ~2 000 cells, not the
  // whole grid (M3: 78 736 cells, ~1 ms of the bunker blast's tick). Visiting order is free: the stamp is a set
  const overCells = () => {
    if (grid.overCells) return grid.overCells;
    const all = [];
    for (let k = 0; k < grid.overLo.length; k++) if (grid.overLo[k] !== Infinity) all.push(k);
    return all;
  };
  // (the ground under each overhang cell — its bounds, and the ground itself where they leave the cell open — kept from
  // one stamp in play to the next for a cell with no bridge cell within a stride: there the deck-aware ground reads
  // nothing but what the map built (the terrain, the low surfaces) and the cell's own elevation, kept with it — no deck,
  // no movable span, no other grid layer. A cell by a bridge / deck is asked again every time; nothing is kept from the
  // map build's own stamp, made before the terrain's relief is in (M9: eaves 1.93 m over ground read 0 then, 0.035 in
  // play). M21's HQ blast: ~7 000 cells, 3-4 ms of its tick)
  // (kept per world, not per call: a re-stamp of the visual nav — restampStandingG, M21's gatehouses on their art — makes
  // a second head room stamp with its own listener, and each blast runs both; the second used to start cold, its
  // ground asked again for all ~3 500 cells, ~4 ms of the HQ blast's tick)
  const H = _headroomOf(world, keep);
  const reach = Math.ceil(STRIDE_R / grid.cell);
  const bridgeNear = (i, j) => {
    for (let jj = Math.max(0, j - reach); jj <= Math.min(grid.rows - 1, j + reach); jj++) {
      for (let ii = Math.max(0, i - reach); ii <= Math.min(grid.cols - 1, i + reach); ii++) if (grid.bridge[jj * grid.cols + ii]) return true;
    }
    return false;
  };
  // One cell's test against this ground (H.memo, made anew for another ground function): 0 no overhang, 3 left open (a
  // keep cell, blocked, open water), 1 head room enough, 2 stamped. Bounds of that ground first — world.groundYBounds,
  // the deck-aware ground's: a cell whose ground is surely within HEAD_ROOM of its overhang is stamped, one whose ground
  // cannot come that close is open, both without the feet ring's ~33 look-ups; the rest asks the ground itself. The same
  // cells as the exact test everywhere. `keepAll` off (the map build's own stamp): nothing kept in the memo.
  const tester = (keepAll) => {
    const gy = typeof world.groundY === 'function' ? world.groundY : null, b = [0, 0];
    const gyB = gy && typeof world.groundYBounds === 'function' && world.groundYBounds.of === gy ? world.groundYBounds : null;
    if (!H.memo || H.memo.gy !== gy || H.memo.gyB !== gyB) H.memo = { gy, gyB, at: new Map() };
    const at = H.memo.at;
    // (a cell with a bridge cell within a stride: its ground reads the decks and the bridge layer too — kept while the
    // bridge layer stands as it was, NavGrid.bridgeVer, and no movable surface (world.surfaces: a ferry, a flatcar) is in
    // the world; else asked again every time)
    const still = !world.surfaces?.length, bv = grid.bridgeVer;
    const test = (k, lo, bl, te, el, nearK) => {
      // (open water is swum or rowed, never walked: a lock gate's beam over an open channel — M13's south gate, latched
      // open — must not shut it to divers and boats once a blast re-stamps the head room)
      if (lo === Infinity) return 0;
      if (keep.has(k) || bl !== B.NONE || te === T.WATER) return 3;
      const i = k % grid.cols, j = (k / grid.cols) | 0;
      let e = at.get(k);
      // (an entry made while the cell had a bridge near holds for it only then: e[4], the bridge layer's version then, -1 off one)
      if (!e || e[3] !== el || (nearK !== 0 ? !(still && e[4] === bv) : e[4] !== -1)) {
        e = [NaN, NaN, NaN, el, nearK !== 0 ? bv : -1];
        if (!keepAll || (nearK !== 0 && !still)) at.delete(k); else at.set(k, e);
      }
      if (gyB) {
        if (Number.isNaN(e[0])) { const c = grid.cellCenter(i, j); gyB.call(world, c.x, c.z, b); e[0] = b[0]; e[1] = b[1]; }
        if (lo - Math.max(el, e[0]) < HEAD_ROOM) return 2;
        if (lo - Math.max(el, e[1]) >= HEAD_ROOM) return 1;
      }
      if (Number.isNaN(e[2])) { const c = grid.cellCenter(i, j); e[2] = gy ? gy.call(world, c.x, c.z) : 0; }
      return lo - Math.max(el, e[2]) < HEAD_ROOM ? 2 : 1;
    };
    return { gy, gyB, b, test, still, bv };
  };
  // (a bridge cell within a stride of overhang cell k: asked again only when the bridge layer has changed — bridgeVer)
  const nearOf = (S, k) => {
    if (S.nearAt[k] !== grid.bridgeVer) { S.near[k] = bridgeNear(k % grid.cols, (k / grid.cols) | 0) ? 1 : 0; S.nearAt[k] = grid.bridgeVer; }
    return S.near[k];
  };
  const stamp = (keepAll = true) => {
    const { gy, gyB, b, test, still: noSurf } = tester(keepAll), last = H.last;
    // (the stamp another listener of the same world made just now — the same keep cells, no cell of the grid written
    // since its own nav stamp (only bumps of no rows: NavGrid.dirtyRowsSince) — holds these very cells: the test reads
    // the overhang, block, terrain and height layers and the ground, and a nav stamp writes none of them. Its listener
    // ran first in the same event)
    const still = last && H.shared && last.play && last.memo === H.memo && !headroomCheck.on
      ? (last.ver === grid.version ? true : ((d) => !!d && d.j0 > d.j1)(grid.dirtyRowsSince?.(last.ver))) : false;
    if (still) {
      grid.navStampSame('headroom');
      H.last = { ver: grid.version, out: last.out, memo: H.memo, play: true, listVer: last.listVer };
      return last.out.size;
    }
    // (each cell's inputs as its last in-play test read them — its overhang, block, terrain and height — and what it
    // found: a cell whose inputs are the same and that had and has no bridge cell within a stride (its ground then reads
    // nothing that changes) finds the same again, without the ground's memo nor its look-ups — the cells a blast leaves
    // alone, ~3 900 of M21's. A stamp of the map build's own (keepAll off) keeps nothing, and forgets what was kept.
    // The overhang cells walked as a typed list (made again when an overhead stamp may have changed them: overVer) and
    // the cells found written to a typed buffer: this runs a few times a mission, in a blast's tick, as cold code)
    const S = _headroomSnap(H, grid, keepAll);
    if (!S.list || S.listVer !== grid.overVer) { S.list = Int32Array.from(overCells()); S.listVer = grid.overVer; S.outBuf = new Int32Array(S.list.length); }
    const list = S.list, outBuf = S.outBuf, near = S.near, nearAt = S.nearAt, bv = grid.bridgeVer, cols = grid.cols;
    const { lo: sLo, el: sEl, bt: sBt, res: sRes, gen: sGen, bvAt: sBv } = S, gen = S.id;
    const overLo = grid.overLo, block = grid.block, terrain = grid.terrain, elev = grid.elev;
    let n = 0, changed = false;
    for (let q = 0; q < list.length; q++) {
      const k = list[q];
      // (a bridge cell within a stride: asked again only when the bridge layer has changed — NavGrid.bridgeVer)
      if (nearAt[k] !== bv) { near[k] = bridgeNear(k % cols, (k / cols) | 0) ? 1 : 0; nearAt[k] = bv; }
      const nearK = near[k], lo = overLo[k], bl = block[k], te = terrain[k], el = elev[k], bt = bl | (te << 8);
      // (a cell by a bridge: the same while the bridge layer is, with no movable surface in the world — tester)
      if (keepAll && sGen[k] === gen && (nearK === 0 || (noSurf && sBv[k] === bv)) && sLo[k] === lo && sEl[k] === el && sBt[k] === bt) { if (sRes[k] === 2) outBuf[n++] = k; continue; }
      const res = test(k, lo, bl, te, el, nearK);
      if (res === 2) outBuf[n++] = k;
      if ((res === 2) !== (sRes[k] === 2)) changed = true;
      if (keepAll) { sGen[k] = nearK === 0 || noSurf ? gen : 0; sBv[k] = bv; sLo[k] = lo; sEl[k] = el; sBt[k] = bt; sRes[k] = res; }
    }
    // (no cell found otherwise than the last stamp in play over the same overhang cells: its very cells)
    if (keepAll && !changed && last && last.play && last.listVer === S.listVer && last.memo === H.memo && !headroomCheck.on) {
      grid.navStampSame('headroom');
      H.last = { ver: grid.version, out: last.out, memo: H.memo, play: true, listVer: S.listVer };
      return last.out.size;
    }
    const out = new Set(outBuf.subarray(0, n));
    if (headroomCheck.on) {
      // (a cross-check, probes: the cells the same tests stamp with nothing kept — bounds, then the ground itself)
      headroomCheck.stamps++;
      let same = true;
      for (const k of overCells()) {
        const lo = grid.overLo[k];
        if (lo === Infinity || keep.has(k) || grid.block[k] !== B.NONE || grid.terrain[k] === T.WATER) continue;
        const c = grid.cellCenter(k % grid.cols, (k / grid.cols) | 0);
        let hit = null;
        if (gyB) {
          gyB.call(world, c.x, c.z, b);
          if (lo - Math.max(grid.elev[k], b[0]) < HEAD_ROOM) hit = true;
          else if (lo - Math.max(grid.elev[k], b[1]) >= HEAD_ROOM) hit = false;
        }
        if (hit === null) hit = lo - Math.max(grid.elev[k], gy ? gy.call(world, c.x, c.z) : 0) < HEAD_ROOM;
        if (hit !== out.has(k)) same = false;
      }
      if (!same) headroomCheck.mismatch++;
    }
    grid.navStamp('headroom', out);
    H.last = { ver: grid.version, out, memo: H.memo, play: keepAll, listVer: S.listVer };
    return out.size;
  };
  const cells = stamp(false);
  const off = world.events?.on?.('structure:destroyed', () => stamp());
  // (the kept ground filled on a still screen — warmHeadroom, engine/idle-warm.js — a few ms at a time: every cell a
  // re-stamp asks, and the ones under a structure that can be destroyed, whose cells a blast opens — M21's HQ: ~570 of
  // them, ~3 ms of its tick. A cache fill only)
  let warmList = null, warmAt = 0, snapAt = 0, owners = null;
  _headroomWarm.set(world, (ms) => {
    const gy = typeof world.groundY === 'function' ? world.groundY : null, b = [0, 0];
    const gyB = gy && typeof world.groundYBounds === 'function' && world.groundYBounds.of === gy ? world.groundYBounds : null;
    if (!H.memo || H.memo.gy !== gy || H.memo.gyB !== gyB) { H.memo = { gy, gyB, at: new Map() }; warmList = null; }
    const memo = H.memo;
    if (!warmList) {
      warmList = [...overCells()]; warmAt = 0; snapAt = 0; owners = new Set();
      for (const it of world.interactables || []) if (it.owner && !it.destroyed) owners.add(it.owner);
    }
    const t0 = performance.now();
    while (warmAt < warmList.length) {
      const k = warmList[warmAt++];
      if (grid.overLo[k] === Infinity || keep.has(k) || grid.terrain[k] === T.WATER || (grid.block[k] !== B.NONE && !owners.has(grid.owner[k]))) continue;
      const i = k % grid.cols, j = (k / grid.cols) | 0, el = grid.elev[k], e0 = memo.at.get(k);
      if ((e0 && e0[3] === el && e0[4] === -1 && !Number.isNaN(e0[2])) || bridgeNear(i, j)) continue;
      const c = grid.cellCenter(i, j), e = [NaN, NaN, gy ? gy.call(world, c.x, c.z) : 0, el, -1]; // (-1: made off a bridge: tester)
      if (gyB) { gyB.call(world, c.x, c.z, b); e[0] = b[0]; e[1] = b[1]; }
      memo.at.set(k, e);
      if ((warmAt & 63) === 0 && performance.now() - t0 >= ms) return false;
    }
    // then each overhang cell's test as a stamp in play would make it now, recorded (the snapshot stamp() reads: see
    // there) — the first blast's stamp then tests only the cells it changed
    const { test, still: noSurf, bv } = tester(true), S = _headroomSnap(H, grid, true), gen = S.id;
    while (snapAt < warmList.length) {
      const k = warmList[snapAt++], nearK = nearOf(S, k), lo = grid.overLo[k], bl = grid.block[k], te = grid.terrain[k], el = grid.elev[k];
      const res = test(k, lo, bl, te, el, nearK);
      S.gen[k] = nearK === 0 || noSurf ? gen : 0; S.bvAt[k] = bv; S.lo[k] = lo; S.el[k] = el; S.bt[k] = bl | (te << 8); S.res[k] = res;
      if ((snapAt & 63) === 0 && performance.now() - t0 >= ms) return false;
    }
    return true;
  });
  return { cells, off: typeof off === 'function' ? off : null };
}
const _headroomWarm = new WeakMap();
/**
 * stampHeadroom's state kept per world across its calls: `memo` (the ground under each overhang cell, see there) and
 * `last` (the last stamp: grid version after its nav stamp, its cells). `shared`: every call so far keeps the same
 * cells open (navKeepPoints), so one call's stamp is another's.
 */
const _headroomState = new WeakMap();
/** stampHeadroom's per-cell record of its last in-play tests (see there), on H; `keepAll` off forgets it. */
function _headroomSnap(H, grid, keepAll) {
  const N = grid.size;
  let S = H.snap;
  if (!S || S.n !== N) {
    S = H.snap = { n: N, id: 1, lo: new Float32Array(N), el: new Float32Array(N), bt: new Uint16Array(N), res: new Uint8Array(N), gen: new Uint32Array(N),
      bvAt: new Int32Array(N).fill(-1), near: new Uint8Array(N), nearAt: new Int32Array(N).fill(-1), memo: null };
  }
  // (a new ground memo — another ground function — or a build-time stamp: nothing recorded holds)
  if (!keepAll || S.memo !== H.memo) { S.id++; S.memo = H.memo; }
  return S;
}
function _headroomOf(world, keep) {
  let H = _headroomState.get(world);
  if (!H) { _headroomState.set(world, (H = { memo: null, last: null, keep, shared: true })); return H; }
  if (H.shared && (H.keep.size !== keep.size || [...keep].some((k) => !H.keep.has(k)))) H.shared = false;
  return H;
}
/** Fill the head room stamp's kept ground (stampHeadroom) for ~`ms`: on a still screen. @returns {boolean} all filled */
export function warmHeadroom(world, ms = 4) { return _headroomWarm.get(world)?.(ms) ?? true; }

export function stampVisualNav(world, built, points = []) { return runSync(stampVisualNavG(world, built, points)); }

/** stampVisualNav() as a sliced job (engine/slice.js). */
export function* stampVisualNavG(world, built, points = []) {
  const grid = world.grid, keep = navKeepPoints(world, built), lanes = new Set();
  // (a stair's graded run and the step onto it at either end stay open: its hand rails are walk-only footprints; and
  // the way onto its foot straight on, between the stringers' ends: 0.9 m out — a cell centre in front of the first
  // step is further out than the 0.3 m round the run, which left only the step-on beside the rail's foot post, M2 plat_sw)
  const footLane = (x, z) => grid.ramps.some((r) => {
    if (r.viewOnly) return false;
    const px = x - r.ax, pz = z - r.az, t = px * r.ux + pz * r.uz;
    return t >= r.len && t <= r.len + 0.9 && Math.abs(px * r.uz - pz * r.ux) <= r.w / 2 - 0.15;
  });
  const free = (x, z) => keep.some(([kx, kz, r = 0.9]) => Math.hypot(kx - x, kz - z) < r) || !!(grid.ramps && (grid.nearRamp(x, z, 0.3) || footLane(x, z)));
  // Authored unit spawn and patrol waypoints must not be closed by the m > 0 clearance ring (actual geometry at m = 0 still blocks)
  const spawnPts = [];
  for (const list of [world.mission?.commandos, world.mission?.enemies, world.mission?.guests]) {
    for (const u of list || []) {
      if (Number.isFinite(u?.x) && Number.isFinite(u?.z)) spawnPts.push([u.x, u.z]);
      for (const p of u?.route?.points || []) if (Number.isFinite(p?.x) && Number.isFinite(p?.z)) spawnPts.push([p.x, p.z]);
    }
  }
  const spawnFree = (x, z) => spawnPts.some(([sx, sz]) => Math.hypot(sx - x, sz - z) < 0.45);
  let cells = 0, n = 0;
  // the ways to keep: walkable pieces before the stamps, and the points they join. In a `deckWays` mission the measured
  // decks' railings (buildMap's `deck:` stamps) are such stamps too: the pieces are labelled without them, and where they
  // cut a way they give way like the drawn ones (M4: the pier stair's two flights and the pier deck meet inside each
  // other's railings, and the boat could not be reached from the plateau)
  const decks = grid.deckWays !== true ? [] : [...(grid._navStamps || [])].filter(([key]) => key.startsWith('deck:')).map(([key, set]) => ({ key, levels: [new Set(set), new Set()] }));
  for (const st of decks) grid.navStamp(st.key, []);
  const labels0 = yield* clearancePieces(grid), stamps = [];
  for (const st of decks) { grid.navStamp(st.key, st.levels[0]); stamps.push(st); }
  // (door approaches of the assets' real doors and link ends; a layout's guessed door side is no way point)
  const realDoors = [...(world.structureDoors?.values?.() || [])];
  for (const b of built) if (b.def.doorWay !== false) for (const d of b.library?.doors || []) if (d.approach) realDoors.push([d.approach.x, d.approach.z]);
  // (a stair's ends too: its foot must not be closed off by the rails and stringers beside it)
  const linkEnds = [...(grid.links || []).flatMap((l) => [[l.a.x, l.a.z], [l.b.x, l.b.z]]), ...rampEnds(grid)];
  const ways = groundWays(grid, built, [...realDoors, ...linkEnds, ...points]).map(([x, z]) => { const c = grid.worldToCell(x, z); return [c.i, c.j]; });
  for (const b of built) {
    if (due()) yield;
    if (!b.object3d || TREE_TYPES.includes(b.type) || b.def.clip === false) continue;
    const cat = placeCat(b.def), deck = cat === 'bridge' || cat === 'pier';
    // walls: what the dressing adds around the nav line (end caps, buttresses, plank roofs, walk posts)
    if (LINEAR_PROPS.includes(b.type) && cat !== 'wall') continue;
    if (!VIS_NAV_CATS.has(cat) && !deck && cat !== 'wall') continue;
    // bridges / dams / piers: their walkable deck is nav already; what stands OFF the deck at body height (a
    // dam's arch, a parapet's end on the bank, a lift bridge's counterweight) blocks like any visual. Each deck end
    // (a cluster of landings: deck cells next to dry land) keeps its way on: when the stamp would close every
    // landing of an end, that end's lanes (1.5 m straight out of each landing) stay free.
    const pairs = [];
    if (deck) {
      const D = b.def, R = Math.ceil(2 * Math.max(D.w ?? 0, D.d ?? 0) / grid.cell) + 8, ci = grid.worldToCell(D.x ?? 0, D.z ?? 0);
      for (let j = Math.max(0, ci.j - R); j <= Math.min(grid.rows - 1, ci.j + R); j++) for (let i = Math.max(0, ci.i - R); i <= Math.min(grid.cols - 1, ci.i + R); i++) {
        if (!grid.bridge[grid.idx(i, j)]) continue;
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const ii = i + di, jj = j + dj;
          if (!grid.inBounds(ii, jj)) continue;
          const kk = grid.idx(ii, jj);
          // a landing is where the deck meets dry land (a shallow toe ledge along a dam's face is no way on)
          if (grid.bridge[kk] || grid.block[kk] !== B.NONE || grid.terrain[kk] === T.WATER || grid.terrain[kk] === T.SHALLOW) continue;
          const lane = [];
          for (let t = 1; t <= 3; t++) if (grid.inBounds(i + di * t, j + dj * t)) lane.push(grid.idx(i + di * t, j + dj * t));
          pairs.push({ i, j, lane });
          for (const k of lane) lanes.add(k);
        }
      }
    }
    // Lifted structures standing on a raised plateau/summit/terrace (baseY > 0.5) slice relative to their baseY and
    // stamp cells at that same elevation; ground structures (baseY <= 0.5) keep the exact ground-only rule (elev === 0)
    // so bridges, ramps and raised walks above them are never touched.
    const baseY = b.object3d ? Math.round((b.object3d.position.y || 0) * 100) / 100 : 0;
    const lifted = baseY > 0.5;
    const elevMismatch = (k) => (lifted ? Math.abs(grid.elev[k] - baseY) > 0.6 : grid.elev[k] > 0);
    // (snow drifts against the walls lower than SNOW_WADE are walked over: neither a body part nor a low part;
    // a lifted walkable deck like M5's top_deck keeps its plank deck at +0.38 open and blocks props/railings >= +0.6)
    const rects = yield* planCellsG(b.object3d, { minY: deck && lifted ? 0.6 : 0.3, maxY: 1.8, groundY: baseY, cell: 0.25, close: deck || cat === 'wall' ? 0 : 3, wade: SNOW_WADE });
    if (!rects) continue;
    // low parts (0.12–0.3 m: a ramp's side, a step's face, a plinth, a kerb): the ground beside them keeps the body
    // clearance too (a boot at the end of a stride would kick their face), but not their own tops (walked on)
    const lowRects = (deck && lifted) ? [] : ((yield* planCellsG(b.object3d, { minY: 0.12, maxY: 0.3, groundY: baseY, cell: 0.25, close: 0, wade: SNOW_WADE })) || []);
    const tops = lowRects.length ? yield* lowSurfacesG(b.object3d, { maxY: 0.6, groundY: baseY, cell: 0.25, flat: 0.8 }) : null;
    const onTop = (x, z) => (tops.get(`${Math.floor(x / 0.25)},${Math.floor(z / 0.25)}`) ?? baseY) >= baseY + 0.08;
    const deckTops = deck ? yield* lowSurfacesG(b.object3d, { maxY: 2.5, groundY: baseY, cell: 0.25, flat: 0.8 }) : null;
    // (measured now, a slice at a time, for stampAt below: the pier's waterline band and the deck's cover band)
    if (cat === 'pier' && !lifted) yield* planCellsG(b.object3d, { minY: -0.6, maxY: 0.6, cell: 0.25, close: 0 });
    if (deck && pairs.length) yield* planCellsG(b.object3d, { minY: 0.6, maxY: 1.8, groundY: baseY, cell: 0.25, close: 0 });
    const lowAt = (m) => {
      const out = new Set();
      for (const r of lowRects) {
        const x0 = r[0][0] - m, z0 = r[0][1] - m, x1 = r[2][0] + m, z1 = r[2][1] + m;
        const c0 = grid.worldToCell(x0, z0), c1 = grid.worldToCell(x1, z1);
        for (let j = Math.max(0, c0.j); j <= Math.min(grid.rows - 1, c1.j); j++) for (let i = Math.max(0, c0.i); i <= Math.min(grid.cols - 1, c1.i); i++) {
          const c = grid.cellCenter(i, j), k = grid.idx(i, j);
          if (c.x < x0 || c.x > x1 || c.z < z0 || c.z > z1) continue;
          // (not in a wade: a boot under the water line kicks no step face anyone sees — the M3 toe ledge stays open)
          if (grid.block[k] !== B.NONE || grid.bridge[k] || elevMismatch(k) || grid.terrain[k] === T.WATER || grid.terrain[k] === T.SHALLOW || free(c.x, c.z) || (lifted && m > 0 && spawnFree(c.x, c.z)) || onTop(c.x, c.z)) continue;
          out.add(k);
        }
      }
      return out;
    };
    const stampAt = (m, withCover = true) => {
      const out = new Set();
      for (const r of rects) {
        const x0 = r[0][0] - m, z0 = r[0][1] - m, x1 = r[2][0] + m, z1 = r[2][1] + m;
        const c0 = grid.worldToCell(x0, z0), c1 = grid.worldToCell(x1, z1);
        for (let j = Math.max(0, c0.j); j <= Math.min(grid.rows - 1, c1.j); j++) for (let i = Math.max(0, c0.i); i <= Math.min(grid.cols - 1, c1.i); i++) {
          const c = grid.cellCenter(i, j), k = grid.idx(i, j);
          if (c.x < x0 || c.x > x1 || c.z < z0 || c.z > z1) continue;
          if (grid.block[k] !== B.NONE || grid.bridge[k] || elevMismatch(k) || grid.terrain[k] === T.WATER || free(c.x, c.z) || (lifted && m > 0 && spawnFree(c.x, c.z))) continue;
          out.add(k);
        }
      }
      // piers (dead ends into the water): swimmers keep the body clearance off the deck edge and the piles too (what
      // stands at the waterline, -0.6..0.6 m); a bridge's piles are left alone (the channel under it stays open)
      if (cat === 'pier' && !lifted) {
        const mw = m + 0.4; // a swimmer lies along his heading: his head and fins reach further than a walker's boots
        for (const r of planCells(b.object3d, { minY: -0.6, maxY: 0.6, cell: 0.25, close: 0 }) || []) {
          const x0 = r[0][0] - mw, z0 = r[0][1] - mw, x1 = r[2][0] + mw, z1 = r[2][1] + mw;
          const c0 = grid.worldToCell(x0, z0), c1 = grid.worldToCell(x1, z1);
          for (let j = Math.max(0, c0.j); j <= Math.min(grid.rows - 1, c1.j); j++) for (let i = Math.max(0, c0.i); i <= Math.min(grid.cols - 1, c1.i); i++) {
            const c = grid.cellCenter(i, j), k = grid.idx(i, j);
            if (c.x < x0 || c.x > x1 || c.z < z0 || c.z > z1) continue;
            if (grid.block[k] === B.NONE && !grid.bridge[k] && (grid.terrain[k] === T.WATER || grid.terrain[k] === T.SHALLOW) && !free(c.x, c.z)) out.add(k);
          }
        }
      }
      if (pairs.length) keepDeckAccess(pairs, out);
      // on a deck (a dam crest, a low bridge, or a lifted timber deck like M5 top_deck): parapets, crates, lamp posts
      // and end blocks standing over deck cells (0.6-1.8 m above baseY) block the cells whose centre they cover
      if (withCover && deck && pairs.length) for (const k of deckCover(grid, b.object3d, pairs, out, free, m, baseY)) out.add(k);
      // …and its open edges: a deck cell whose surface drops more than a step within the body clearance (a boot
      // over the edge of a pier on the bank, of a raised crest) — not its landings, flush with the ground
      // (not for hulls — withCover 'hull': a deck's own edges are its railings and the water beside it, and the tops a
      // deck's surface is read from take in its rail and post tops: M21's SW bridge closed a cell inside its rail's end)
      if (withCover && withCover !== 'hull' && deckTops) for (const k of deckEdges(grid, b.owner, deckTops, m, free, typeof world.groundY === 'function' ? (x, z) => world.groundY(x, z) : null)) out.add(k);
      return out;
    };
    // a deck keeps its way across (end to end over the deck and dry ground) and its ends: the full body clearance
    // where there is room, else half of it, else only what stands right there, else none
    const before = deck && pairs.length ? deckCrossing(grid, b.def, pairs, null) : null;
    const levels = [];
    for (const [m, cover] of [[VIS_NAV_MARGIN, true], [VIS_NAV_MARGIN / 2, true], [0, true], [VIS_NAV_MARGIN, false], [VIS_NAV_MARGIN / 2, false], [0, false]]) {
      if (!deck && !cover) break;
      if (levels.length && !cover) break; // (covers found: done)
      if (due()) yield;
      const o = stampAt(m, cover);
      if (before && !deckCrossingKept(before, deckCrossing(grid, b.def, pairs, o))) continue;
      levels.push(o);
    }
    // (a deck's way points: the landing nearest its axis at each end, the way on; side landings are no way)
    if (deck && pairs.length) for (const p of deckEndPoints(grid, b.def, pairs)) ways.push([p.i, p.j]);
    if (lowRects.length) {
      // (soft: the first to give way when a way is cut, down to none)
      const low = [lowAt(VIS_NAV_MARGIN), lowAt(VIS_NAV_MARGIN / 2), new Set()].filter((o, q, all) => q === all.length - 1 || o.size);
      if (low[0].size && (!before || deckCrossingKept(before, deckCrossing(grid, b.def, pairs, new Set([...low[0], ...(levels[0] || [])]))))) {
        const key = `low:${b.owner}`;
        stamps.push({ key, levels: low, soft: true });
        grid.navStamp(key, low[0]);
        cells += low[0].size;
      }
    }
    if (!levels.length || !levels[0].size) continue;
    const key = `vis:${b.owner}`;
    // (none: the last resort when what stands there cuts a way). `core`: what is drawn there, without the walkers'
    // clearance — the hulls' stamp (grid.hullBlock), whatever margin the walkers' crossing of a deck kept
    stamps.push({ key, owner: b.owner, levels: [...levels, new Set()], core: stampAt(0, deck ? 'hull' : true) });
    grid.navStamp(key, levels[0]);
    cells += levels[0].size; n++;
  }
  // …and every way that was open between the mission's points (spawns, posts, pickups, devices, exits, doors, link
  // ends, deck landings) stays open: stamps around a cut are relaxed (half margin, then what stands right there, then
  // none) until it is open again
  if (due()) yield;
  const relaxed = yield* keepWaysG(grid, labels0, ways, stamps);
  if (relaxed) cells = stamps.reduce((a, st) => a + stampCells(st).size, 0);
  // the drawn footprints for hulls (grid.hullBlock, hullBlocked): what is drawn, without the walkers' ring round it —
  // and where a way had to be opened through it for the walkers, only what still stands there for them
  for (const st of stamps) if (st.core) { const fin = stampCells(st); grid.hullStamp(`hull:${st.owner}`, [...st.core].filter((k) => fin.has(k))); }
  const relaxedN = stamps.filter((st) => st.lv?.size && !st.soft).length;
  // (a standing wreck keeps them: `standing`, entities/interactables.js wreckStands)
  const off = world.events?.on?.('structure:destroyed', (e) => { if (e?.owner != null && !e.standing) { grid.navStamp(`vis:${e.owner}`, []); grid.navStamp(`low:${e.owner}`, []); grid.hullStamp(`hull:${e.owner}`, []); } });
  return { cells, structures: n, lanes, relaxed: relaxedN, off: typeof off === 'function' ? off : null };
}

/**
 * Rule (e) ways: the mission points a structure's raised roof hides from the ground. A structure with `roofWays: false`
 * (the M3 dam bunker: a walkable roof reached only by its climb link and its `entry` path, never by walking up the
 * berm) owns the raised level round its centre (the cells a step from one another over MAX_STEP above the ground):
 * the points standing on it (its crew's post, the charge target, the door's approach, the link's roof end) are no ways
 * keepWays must hold the visual nav stamps open for. walkPieces labels a cell by 4-connection and no elevation, so
 * they all counted as ground points the berm's ring was cutting off, and 13 rounds of relaxing opened the ring round
 * the whole mound (M3 seed 11: e32 ran into the berm, 0.6 m deep). The link's ground end stays a way.
 * @param {number[][]} ways [x, z] points @returns {number[][]} the points that are on the ground
 */
export function groundWays(grid, built, ways) {
  const roofs = built.filter((b) => b.def?.roofWays === false && Number.isFinite(b.def.x) && Number.isFinite(b.def.z));
  if (!roofs.length) return ways;
  const cols = grid.cols, roof = new Set();
  for (const b of roofs) {
    const c = grid.worldToCell(b.def.x, b.def.z);
    if (!grid.inBounds(c.i, c.j) || !(grid.elev[grid.idx(c.i, c.j)] > MAX_STEP)) continue;
    const st = [grid.idx(c.i, c.j)];
    roof.add(st[0]);
    while (st.length) {
      const k = st.pop(), i = k % cols;
      for (const nb of [i > 0 ? k - 1 : -1, i < cols - 1 ? k + 1 : -1, k - cols, k + cols]) {
        if (nb < 0 || nb >= grid.size || roof.has(nb) || !(grid.elev[nb] > MAX_STEP) || !grid.canStep(k, nb)) continue;
        roof.add(nb);
        st.push(nb);
      }
    }
  }
  return ways.filter(([x, z]) => { const c = grid.worldToCell(x, z); return !(grid.inBounds(c.i, c.j) && roof.has(grid.idx(c.i, c.j))); });
}

/** Walkable pieces of the grid for a walker (4-connected = 8-connected without corner cutting): label per cell, 0 = closed. */
export function walkPieces(grid) { return runSync(walkPiecesG(grid)); }

/** walkPieces() as a sliced job (engine/slice.js): pauses between grid rows. */
export function* walkPiecesG(grid) {
  const lab = new Int32Array(grid.cols * grid.rows);
  let n = 0;
  for (let j0 = 0; j0 < grid.rows; j0++) for (let i0 = 0; i0 < grid.cols; i0++) {
    if (i0 === 0 && (j0 & 7) === 7 && due()) yield;
    const k0 = j0 * grid.cols + i0;
    if (lab[k0] || !grid.isWalkable(i0, j0)) continue;
    const id = ++n, st = [k0];
    lab[k0] = id;
    let pops = 0;
    while (st.length) {
      if ((++pops & 4095) === 0 && due()) yield;
      const k = st.pop(), i = k % grid.cols, j = (k / grid.cols) | 0;
      if (i > 0 && !lab[k - 1] && grid.isWalkable(i - 1, j)) { lab[k - 1] = id; st.push(k - 1); }
      if (i < grid.cols - 1 && !lab[k + 1] && grid.isWalkable(i + 1, j)) { lab[k + 1] = id; st.push(k + 1); }
      if (j > 0 && !lab[k - grid.cols] && grid.isWalkable(i, j - 1)) { lab[k - grid.cols] = id; st.push(k - grid.cols); }
      if (j < grid.rows - 1 && !lab[k + grid.cols] && grid.isWalkable(i, j + 1)) { lab[k + grid.cols] = id; st.push(k + grid.cols); }
    }
  }
  return lab;
}

/**
 * Rule (e) ways: points ([i, j] cells) that were in one walkable piece (labels0) and are still open must still be in
 * one piece after the stamps. Where a way was cut, the stamps' cells within 1 m of the cut-off piece (the smaller
 * side) step down a level (stamps[].levels: nested cell sets from the full margin down to none; `soft` ones, low parts,
 * first) and the check runs again: gameplay ways come before clearance, only where they need it.
 * @returns {number} stamp steps taken
 */
/** A keepWays stamp's cells now: each cell of its first level while it is still in the level it stepped down to. */
export function stampCells(st) {
  const out = new Set();
  for (const k of st.levels[0]) { const l = st.lv?.get(k) ?? 0; if (st.levels[l].has(k)) out.add(k); }
  return out;
}

export function keepWays(grid, labels0, ways, stamps) { return runSync(keepWaysG(grid, labels0, ways, stamps)); }

/** keepWays() as a sliced job (engine/slice.js). */
export function* keepWaysG(grid, labels0, ways, stamps) {
  let steps = 0;
  // (a `deckWays` mission may take more rounds: M4's pier stair is the last of its many cuts to be reached)
  for (let round = 0, rounds = grid.deckWays === true ? 32 : 16; round < rounds; round++) {
    const lab = yield* clearancePieces(grid), rep = new Map(), cut = [];
    for (const [i, j] of ways) {
      if (!grid.inBounds(i, j)) continue;
      const k = grid.idx(i, j), a = labels0[k], b = lab[k];
      if (!a || !b) continue;
      if (!rep.has(a)) rep.set(a, { b, i, j });
      else if (rep.get(a).b !== b) cut.push([rep.get(a), { i, j }]);
    }
    if (!cut.length) return steps;
    // the stamps give way where they make the cut: their cells with both sides of a cut within 1.5 m (else, for a
    // wider barrier, those within 1 m of the cut-off piece, the smaller side) step down a level; the rest of each
    // stamp keeps its clearance
    const size = new Map();
    for (const v of lab) if (v) size.set(v, (size.get(v) || 0) + 1);
    const sides = cut.map(([p, q]) => [lab[grid.idx(p.i, p.j)], lab[grid.idx(q.i, q.j)]]);
    const pocket = new Set(sides.map(([a, b]) => (size.get(a) <= size.get(b) ? a : b)));
    const near = (k, R, test) => {
      const i = k % grid.cols, j = (k / grid.cols) | 0, seen = new Set();
      for (let dj = -R; dj <= R; dj++) for (let di = -R; di <= R; di++) if (grid.inBounds(i + di, j + dj)) { const v = lab[grid.idx(i + di, j + dj)]; if (v) seen.add(v); }
      return test(seen);
    };
    const between = (k) => near(k, 3, (seen) => sides.some(([a, b]) => seen.has(a) && seen.has(b)));
    const rim = (k) => near(k, 2, (seen) => [...seen].some((v) => pocket.has(v)));
    let hems = between;
    // (open water is no walker's way; in a `deckWays` mission a deck over it is: a pier's, a bridge's, a gangway's)
    const wet = (k) => grid.terrain[k] === T.WATER && !(grid.deckWays && grid.bridge[k]);
    if (!stamps.some((st) => [...stampCells(st)].some((k) => !wet(k) && between(k)))) hems = rim;
    let moved = 0;
    for (const soft of [true, false]) { // low parts give way first
      for (const st of stamps) {
        if (!!st.soft !== soft) continue;
        if (due()) yield;
        st.lv ??= new Map();
        const cur = stampCells(st), last = st.levels.length - 1;
        let changed = false;
        for (const k of cur) {
          const l = st.lv.get(k) ?? 0;
          if (l >= last || wet(k) || !hems(k)) continue; // (deep water: no walker's way)
          st.lv.set(k, l + 1); changed = true;
        }
        if (!changed) continue;
        grid.navStamp(st.key, stampCells(st));
        moved++; steps++;
      }
      if (moved) break;
    }
    if (!moved) return steps;
  }
  return steps;
}

/**
 * A deck's way across (stampVisualNav): its landings ({i, j} deck cells next to dry land) near each end of its long
 * axis (`def` x, z, rot, w: the outer 2 m), labelled by piece of deck + dry ground (4-connected, within 12 m of the
 * deck; wading along a dam's toe ledge or a ford does not count), with `extra` cells blocked on top of the grid's.
 * @returns {{a: number, b: number, linked: boolean}} open landings at each end, and whether the ends are joined
 */
export function deckCrossing(grid, def, pairs, extra = null) {
  const c = Math.cos(def.rot ?? 0), s = Math.sin(def.rot ?? 0), half = (def.w ?? 0) / 2;
  const u = (p) => { const q = grid.cellCenter(p.i, p.j); return (q.x - (def.x ?? 0)) * c + (q.z - (def.z ?? 0)) * s; };
  const A = pairs.filter((p) => u(p) < -half + 2), B = pairs.filter((p) => u(p) > half - 2);
  let i0 = Infinity, j0 = Infinity, i1 = -Infinity, j1 = -Infinity;
  for (const p of pairs) { i0 = Math.min(i0, p.i); j0 = Math.min(j0, p.j); i1 = Math.max(i1, p.i); j1 = Math.max(j1, p.j); }
  const pad = Math.ceil(12 / grid.cell);
  i0 = Math.max(0, i0 - pad); j0 = Math.max(0, j0 - pad); i1 = Math.min(grid.cols - 1, i1 + pad); j1 = Math.min(grid.rows - 1, j1 + pad);
  const open = (i, j) => {
    if (i < i0 || i > i1 || j < j0 || j > j1 || !grid.isWalkable(i, j)) return false;
    const k = grid.idx(i, j);
    if (extra && extra.has(k)) return false;
    return grid.bridge[k] || (grid.terrain[k] !== T.WATER && grid.terrain[k] !== T.SHALLOW);
  };
  const openA = A.filter((p) => open(p.i, p.j)), openB = B.filter((p) => open(p.i, p.j));
  let linked = false;
  if (openA.length && openB.length) {
    const seen = new Set(), st = [];
    for (const p of openA) { const k = grid.idx(p.i, p.j); if (!seen.has(k)) { seen.add(k); st.push([p.i, p.j]); } }
    const goal = new Set(openB.map((p) => grid.idx(p.i, p.j)));
    while (st.length && !linked) {
      const [i, j] = st.pop();
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ii = i + di, jj = j + dj;
        if (!open(ii, jj)) continue;
        const k = grid.idx(ii, jj);
        if (seen.has(k)) continue;
        if (goal.has(k)) { linked = true; break; }
        seen.add(k); st.push([ii, jj]);
      }
    }
  }
  return { a: openA.length, b: openB.length, linked };
}

/** The landing nearest the deck's axis at each end of it (outer 4 m; none at a pier's head over the water). @returns {object[]} */
export function deckEndPoints(grid, def, pairs) {
  const c = Math.cos(def.rot ?? 0), s = Math.sin(def.rot ?? 0), half = (def.w ?? 0) / 2, out = [];
  const uv = (p) => { const q = grid.cellCenter(p.i, p.j), dx = q.x - (def.x ?? 0), dz = q.z - (def.z ?? 0); return [dx * c + dz * s, -dx * s + dz * c]; };
  for (const side of [-1, 1]) {
    let best = null, bv = Infinity;
    for (const p of pairs) { const [u, v] = uv(p); if (u * side > half - 4 && Math.abs(v) < bv) { bv = Math.abs(v); best = p; } }
    if (best) out.push(best);
  }
  return out;
}

/** Does a stamp keep a deck's way across (deckCrossing before / after)? Each end keeps a landing, a crossing stays one. */
export function deckCrossingKept(before, after) {
  return (!before.a || after.a > 0) && (!before.b || after.b > 0) && (!before.linked || after.linked);
}

/** Landings grouped into deck ends (landings within 2 cells of each other). @returns {object[][]} */
export function deckEnds(pairs) {
  const end = pairs.map((_, k) => k);
  const root = (k) => { while (end[k] !== k) k = end[k] = end[end[k]]; return k; };
  for (let a = 0; a < pairs.length; a++) for (let b = a + 1; b < pairs.length; b++) {
    if (Math.abs(pairs[a].i - pairs[b].i) <= 2 && Math.abs(pairs[a].j - pairs[b].j) <= 2) end[root(a)] = root(b);
  }
  const ends = new Map();
  for (let k = 0; k < pairs.length; k++) { const r = root(k); if (!ends.has(r)) ends.set(r, []); ends.get(r).push(pairs[k]); }
  return [...ends.values()];
}

/**
 * Deck ends stay reachable (stampVisualNav): landings ({i, j} deck cell, `lane` land cells straight out) are grouped
 * into ends (landings within 2 cells of each other); an end whose every first lane cell is in `out` gets all its
 * lanes back.
 */
export function keepDeckAccess(pairs, out) {
  let reopened = 0;
  for (const list of deckEnds(pairs)) {
    if (list.some((p) => p.lane.length && !out.has(p.lane[0]))) continue;
    for (const p of list) for (const k of p.lane) if (out.delete(k)) reopened++;
  }
  return reopened;
}

/**
 * Open edges of a deck (stampVisualNav): its bridge cells (grid.owner `owner`) whose walking surface (`tops`: the
 * deck visual's flat surfaces by 0.25 m cell) drops more than STEP_EDGE within `m` + 0.1 m of the cell centre, to
 * the ground (`ground`: the terrain height) or the water, or to a lower part. Landings flush with the ground are not
 * edges.
 * @returns {number[]}
 */
const STEP_EDGE = 0.15;
export function deckEdges(grid, owner, tops, m, free = () => false, ground = null) {
  const out = [], r = m + 0.1, q = 0.25;
  const top = (x, z) => tops.get(`${Math.floor(x / q)},${Math.floor(z / q)}`);
  for (let k = 0; k < grid.bridge.length; k++) {
    if (!grid.bridge[k] || grid.owner?.[k] !== owner || grid.navBlock[k]) continue;
    const c = grid.cellCenter(k % grid.cols, (k / grid.cols) | 0), t = top(c.x, c.z);
    if (t === undefined || free(c.x, c.z)) continue;
    for (let a = 0; a < 8; a++) {
      const x = c.x + Math.cos(a * Math.PI / 4) * r, z = c.z + Math.sin(a * Math.PI / 4) * r;
      const s = top(x, z), i = Math.floor(x / grid.cell), j = Math.floor(z / grid.cell);
      const lower = s ?? Math.max(grid.inBounds(i, j) ? grid.elev[grid.idx(i, j)] : 0, ground ? ground(x, z) ?? 0 : 0);
      if (t - lower > STEP_EDGE) { out.push(k); break; }
    }
  }
  return out;
}

/**
 * Deck cells (grid.bridge, walking level below 0.3 m) whose centre lies within `maxM` of the deck's own visual at
 * 0.6-1.8 m (parapets, lamp posts, end blocks the measured deck field missed). The caller keeps the deck's way across
 * (stampVisualNav: deckCrossing).
 * @returns {number[]} cell indices
 */
export function deckCover(grid, root, pairs, out, free = () => false, maxM = VIS_NAV_MARGIN, baseY = 0) {
  const rects = planCells(root, { minY: 0.6, maxY: 1.8, groundY: baseY, cell: 0.25, close: 0 });
  if (!rects?.length) return [];
  const lifted = baseY > 0.5;
  const coverAt = (m) => {
    const cover = new Set();
    for (const r of rects) {
      const c0 = grid.worldToCell(r[0][0] - m, r[0][1] - m), c1 = grid.worldToCell(r[2][0] + m, r[2][1] + m);
      for (let j = Math.max(0, c0.j); j <= Math.min(grid.rows - 1, c1.j); j++) for (let i = Math.max(0, c0.i); i <= Math.min(grid.cols - 1, c1.i); i++) {
        const c = grid.cellCenter(i, j), k = grid.idx(i, j);
        // the body clearance as off the deck: a cell whose centre is within m of a post or a railing
        if (c.x < r[0][0] - m - 1e-6 || c.x > r[2][0] + m + 1e-6 || c.z < r[0][1] - m - 1e-6 || c.z > r[2][1] + m + 1e-6) continue;
        if (!grid.bridge[k] || (lifted ? Math.abs(grid.elev[k] - baseY) > 0.6 : grid.elev[k] >= 0.3) || grid.navBlock[k] || free(c.x, c.z)) continue;
        cover.add(k);
      }
    }
    return cover;
  };
  // (the deck's way across is checked by the caller, stampVisualNav: deckCrossing)
  return [...coverAt(maxM)];
}

/** Placement categories whose base the terrain levels (rule b seating). */
const FLAT_CATS = new Set(['building', 'tent', 'tower', 'ruins', 'prop', 'sandbags', 'emplacement', 'pole']);

/**
 * Rule (b) seating: the ground under a prop's / building's visual base (below 0.6 m, one cell around) is levelled
 * by the terrain (grid.flatExtra → buildFlatMask), so a well, a crate or a lift on a slope neither hangs over a
 * dip nor sinks into a bump; footprint cells alone miss the part of the visual that overhangs them. Interactable
 * props (pickups, drums, devices) included. Structures with an authored `y` keep their ground.
 * @returns {number} cells levelled
 */
export function stampFlatBase(world, built, extra = []) { return runSync(stampFlatBaseG(world, built, extra)); }

/** stampFlatBase() as a sliced job (engine/slice.js). */
export function* stampFlatBaseG(world, built, extra = []) {
  const grid = world.grid, roots = [];
  for (const b of built) {
    // a ballasted track with `flatBed` (M20's mine railway over the undulating coal mud) lies on a levelled bed too
    if (b.object3d && b.type === 'rail_track' && b.def.flatBed && b.def.y == null) { roots.push(b.object3d); continue; }
    if (!b.object3d || TREE_TYPES.includes(b.type) || LINEAR_PROPS.includes(b.type) || b.def.clip === false || b.def.y != null) continue;
    if (FLAT_CATS.has(placeCat(b.def))) roots.push(b.object3d);
  }
  for (const e of extra) if (e?.object3d && !e.float) roots.push(e.object3d);
  if (!roots.length) return 0;
  const flat = grid.flatExtra || (grid.flatExtra = new Uint8Array(grid.cols * grid.rows)), c = grid.cell;
  let n = 0;
  for (const r of roots) {
    const rects = yield* planCellsG(r, { maxY: 0.6, cell: 0.25, close: 0 });
    for (const q of rects || []) {
      const c0 = grid.worldToCell(q[0][0] - c, q[0][1] - c), c1 = grid.worldToCell(q[2][0] + c, q[2][1] + c);
      for (let j = Math.max(0, c0.j); j <= Math.min(grid.rows - 1, c1.j); j++) for (let i = Math.max(0, c0.i); i <= Math.min(grid.cols - 1, c1.i); i++) {
        const k = grid.idx(i, j);
        if (!flat[k]) { flat[k] = 1; n++; }
      }
    }
  }
  return n;
}

/**
 * Rules (d/e) overhead clearance: what structure visuals put above body height over OPEN cells (eaves, porch and
 * lean-to roofs, balconies, a tower's cabin) → grid.overStamp. Vehicles taller than the lowest point there don't
 * drive in (Vehicle.passableAt) and gun arcs treat it as an obstacle at its height (placement.turretArc). Trees
 * (soft canopies) and decks (boats pass under bridges) are left out. Cleared when the structure is destroyed.
 * @returns {{cells: number, structures: number, off: Function|null}}
 */
export function stampOverhead(world, built) { return runSync(stampOverheadG(world, built)); }

/** stampOverhead() as a sliced job (engine/slice.js). */
export function* stampOverheadG(world, built) {
  const grid = world.grid, bounds = [0, 0, grid.width, grid.depth];
  let cells = 0, n = 0;
  for (const b of built) {
    if (due()) yield;
    if (!b.object3d || TREE_TYPES.includes(b.type) || b.def.clip === false || b.type === 'cliff') continue;
    const cat = placeCat(b.def);
    if (cat === 'bridge' || cat === 'pier' || cat === 'flag') continue;
    // a gate's leaves swing (and it may start open, the leaves still closed at build time): its passage is no
    // overhang (M20 gate_s: the closed leaves' tops read as a 1.8 m beam the base lorry never drove under). Its visual top
    // over its own footprint still counts for gun arcs (below)
    const swings = b.def.type === 'gate';
    const baseY = b.object3d ? Math.round((b.object3d.position.y || 0) * 100) / 100 : 0;
    const lifted = baseY > 0.5;
    const raw = swings ? new Map() : yield* overheadCellsG(b.object3d, { minY: 1.8, maxY: 12, groundY: baseY, cell: grid.cell, bounds });
    const out = new Map();
    for (const [key, r] of raw) {
      const [i, j] = key.split(',').map(Number);
      if (!grid.inBounds(i, j)) continue;
      const k = grid.idx(i, j);
      if (grid.block[k] !== B.NONE || (lifted ? Math.abs(grid.elev[k] - baseY) > 0.6 : grid.elev[k] > 0.3)) continue; // footprints and raised decks: their own rules
      out.set(k, [+r[0].toFixed(2), +r[1].toFixed(2)]);
    }
    // footprint cells: the visual's real top there (a rock or a palisade taller than its data `h`) for gun arcs
    for (const [key, r] of yield* overheadCellsG(b.object3d, { minY: 0.2, maxY: 30, groundY: baseY, cell: grid.cell, bounds })) {
      const [i, j] = key.split(',').map(Number);
      if (!grid.inBounds(i, j)) continue;
      const k = grid.idx(i, j);
      if (grid.block[k] === B.NONE) continue;
      if (!grid.blockTop) grid.blockTop = new Float32Array(grid.cols * grid.rows);
      if (r[1] > grid.blockTop[k]) grid.blockTop[k] = r[1];
    }
    if (!out.size) continue;
    grid.overStamp(`over:${b.owner}`, out);
    cells += out.size; n++;
  }
  const off = world.events?.on?.('structure:destroyed', (e) => { if (e?.owner != null && !e.standing) grid.overStamp(`over:${e.owner}`, new Map()); });
  return { cells, structures: n, off: typeof off === 'function' ? off : null };
}

/**
 * Rule (d) tree branches: the vegetation system's bark (merged per chunk, built asynchronously) above body height
 * over open cells → a soft overhead stamp (grid.softLo): gun barrels and turret housings keep out of low boughs,
 * hulls and walkers brush through them. Re-stamped whenever called (quality changes regenerate the trees).
 * @returns {number} cells stamped
 */
export function stampTreeBranches(world, root, trees = null) { return runSync(stampTreeBranchesG(world, root, trees)); }

/** stampTreeBranches() as a sliced job (engine/slice.js). */
export function* stampTreeBranchesG(world, root, trees = null) {
  const grid = world.grid, out = new Map();
  if (!grid || !root) return 0;
  // visual-only vegetation (farmland hedges and orchards, forest understorey: art/terrain/bocage.js, forest-fill.js)
  // never changes gameplay: its branches do not stamp gun-arc cells unless a mission tree's crown is there too
  const vis = (trees || []).filter((t) => t.visual), solid = (trees || []).filter((t) => !t.visual);
  const under = (list, x, z) => list.some((t) => Math.abs(t.x - x) < 9 && Math.hypot(t.x - x, t.z - z) < (t.crownRadius ?? 4) + 0.75);
  const raw = new Map(), bark = [];
  root.traverse((n) => { if (n.isMesh && !n.isInstancedMesh && n.name === 'vegBark') bark.push(n); });
  for (const n of bark) yield* overheadCellsG(n, { minY: 1.2, maxY: 6, cell: grid.cell }, raw);
  for (const [key, r] of raw) {
    const [i, j] = key.split(',').map(Number);
    if (!grid.inBounds(i, j)) continue;
    const k = grid.idx(i, j);
    if (grid.block[k] !== B.NONE) continue; // the trunk's own footprint
    if (vis.length) { const c = grid.cellCenter(i, j); if (under(vis, c.x, c.z) && !under(solid, c.x, c.z)) continue; }
    out.set(k, [+r[0].toFixed(2), +r[1].toFixed(2)]);
  }
  grid.overStamp('over:trees', out, true);
  return out.size;
}

/**
 * Rule (e) bodies: every structure's standing parts (0.15–1.2 m above the local walking surface: ground, deck or
 * wall walk) → grid.solidStamp at quarter-cell resolution. A dying unit's body turns / slides clear of them
 * (placement fallHeading / settleBody) even where the nav grid has no block: palisade stakes beside a wall walk,
 * a bridge railing. Cleared when the structure is destroyed.
 * @returns {{cells: number, off: Function|null}}
 */
/** A step a crawler does not lie across (m over the ground): the prone body's thickness. */
export const CRAWL_STEP = 0.25;
/** …when its side is a riser: this much lower a sample (0.2 m) away. A berm or a ramp rising slower is crawled up. */
const CRAWL_RISER = 0.2;
/**
 * Rule (e) crawlers: the edges of low walkable surfaces of the visuals — a step's side, a porch's edge, a plinth — that
 * stand at least CRAWL_STEP over the ground and drop as a riser (CRAWL_RISER within a 0.2 m sample) on ground cells
 * (not a deck, not a raised walk) the visual nav stamps leave open (a door's steps: their way is kept) → grid.crawlStep.
 * A man on his feet steps up onto it; a crawler's body would lie
 * into its side (the prone body follows the ground's slope under it, not a 0.6 m stair), so his path keeps his body
 * clear of it like a solid (world/body-clearance.js avoidMask `prone`). Slopes (a bunker's berm) are crawled over;
 * snow drifts are no steps (SNOW_WADE: waded through). Found by the clipping audit (M1 seed 11): with the drifts walked
 * over, a crawler along house_s's front lay across the side of its door steps.
 * @returns {{cells: number, off: Function|null}}
 */
export function stampCrawlSteps(world, built, groundAt = null) { return runSync(stampCrawlStepsG(world, built, groundAt)); }

/** stampCrawlSteps() as a sliced job (engine/slice.js). */
export function* stampCrawlStepsG(world, built, groundAt = null) {
  const grid = world.grid, SURF = 0.2, gAt = (x, z) => (groundAt ? groundAt(x, z) : 0), per = new Map();
  for (const b of built) {
    if (due()) yield;
    if (!b.object3d || TREE_TYPES.includes(b.type) || LINEAR_PROPS.includes(b.type) || b.def.clip === false) continue;
    const cat = placeCat(b.def);
    if (cat === 'bridge' || cat === 'pier') continue; // decks: their own landings
    const surf = yield* lowSurfacesG(b.object3d, { maxY: 0.8, cell: SURF, wade: SNOW_WADE }), cells = new Set();
    for (const [key, y] of surf) {
      const c = key.indexOf(','), si = +key.slice(0, c), sj = +key.slice(c + 1), x = (si + 0.5) * SURF, z = (sj + 0.5) * SURF;
      if (y - gAt(x, z) < CRAWL_STEP) continue;
      // (a riser: a neighbouring sample — or the ground where there is none — that much lower)
      const riser = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([di, dj]) => y - (surf.get(`${si + di},${sj + dj}`) ?? gAt(x + di * SURF, z + dj * SURF)) >= CRAWL_RISER);
      if (!riser) continue;
      const i = Math.floor(x / grid.cell), j = Math.floor(z / grid.cell);
      if (!grid.inBounds(i, j)) continue;
      const k = grid.idx(i, j);
      // (only where the visual nav stamps leave the ground open beside it — a door's steps, kept open for its way —
      // a plinth along a wall is inside the wall's own clearance already)
      if (grid.bridge[k] || grid.elev[k] > 0.05 || grid.block[k] !== B.NONE || grid.navBlock[k]) continue;
      cells.add(k);
    }
    if (cells.size) per.set(b.owner, cells);
  }
  // (a fresh array on every change: the crawlers' avoid masks are cached per array)
  const union = () => {
    let out = null;
    for (const cells of per.values()) for (const k of cells) (out ||= new Uint8Array(grid.cols * grid.rows))[k] = 1;
    grid.crawlStep = out;
    return out;
  };
  // (the count for the build's log only: not summed again over the whole grid inside a blast's tick)
  const first = union(), n = first ? first.reduce((a, v) => a + v, 0) : 0;
  // a destroyed structure's steps go with it (its ruin, like its visual nav stamps, stamps none)
  const off = world.events?.on?.('structure:destroyed', (e) => { if (e?.owner != null && !e.standing && per.delete(e.owner)) union(); });
  return { cells: n, off: typeof off === 'function' ? off : null };
}

export function stampStanding(world, built) { return runSync(stampStandingG(world, built)); }

/** stampStanding() as a sliced job (engine/slice.js). */
export function* stampStandingG(world, built) {
  const grid = world.grid, h = grid.cell / 2, cache = new Map();
  let maxElev = 0;
  for (let k = 0; k < grid.elev.length; k++) if (grid.elev[k] > maxElev) maxElev = grid.elev[k];
  const gy = typeof world.groundY === 'function' ? world.groundY : null;
  const surf = (x, z) => {
    const key = Math.floor(x / h) * 100003 + Math.floor(z / h);
    let v = cache.get(key);
    if (v === undefined) {
      const i = Math.floor(x / grid.cell), j = Math.floor(z / grid.cell);
      const e = grid.inBounds(i, j) ? grid.elev[grid.idx(i, j)] : 0;
      v = Math.max(e, gy ? gy.call(world, x, z) : 0);
      cache.set(key, v);
    }
    return v;
  };
  // identity of `surf` for the session memo: the elevation grid + the ground sampled every 2 m
  const surfKey = dataKey((hs) => {
    hs.num(grid.cell); hs.num(grid.cols); hs.num(grid.rows); hs.floats(grid.elev);
    if (gy) for (let z = 0.5; z < grid.depth; z += 2) for (let x = 0.5; x < grid.width; x += 2) hs.num(gy.call(world, x, z));
  });
  let cells = 0;
  for (const b of built) {
    if (!b.object3d || TREE_TYPES.includes(b.type) || b.def.clip === false || b.type === 'road' || b.type === 'river') continue;
    if (due()) yield;
    const set = yield* standingCellsG(b.object3d, surf, { lo: 0.15, hi: 1.2, cell: h, maxY: maxElev + 2, surfKey, wade: SNOW_WADE });
    if (!set.size) continue;
    grid.solidStamp(`solid:${b.owner}`, set);
    cells += set.size;
  }
  const off = world.events?.on?.('structure:destroyed', (e) => { if (e?.owner != null && !e.standing) grid.solidStamp(`solid:${e.owner}`, []); });
  return { cells, off: typeof off === 'function' ? off : null };
}

/**
 * Rule (e) on raised walks (wall walks, tower and MG-post decks: cells with elev > 0.3): a walk cell whose centre is
 * within VIS_NAV_MARGIN of a standing part (grid.solid: stakes, a parapet, a railing rising 0.15–1.2 m above the walk)
 * is nav-blocked, so a defender keeps his body out of the stakes. A raised piece is only narrowed while it stays in one
 * piece with all its keep points (ladder / climb ends, door approaches, unit posts), which stay open: where the full
 * margin would split it, half of it, else only the cells the stakes stand in.
 * @param {number[][]} keep [x, z] points
 * @returns {number} cells blocked
 */
export function stampWalkClearance(world, keep = []) {
  const grid = world.grid, q = grid.cell / 2, Q = grid.cols * 2;
  if (!grid.solid) return 0;
  const blocks = clearanceBlocks(grid);
  // (raised decks too — a dam crest, a high bridge: deckCover only sees decks at ground level; not a stair's graded
  // cells, whose hand rails are walk-only footprints already and whose diagonal run a cell less would cut)
  const onRamp = (k) => !!grid.ramps && grid.nearRamp((k % grid.cols + 0.5) * grid.cell, (((k / grid.cols) | 0) + 0.5) * grid.cell, 0);
  const raised = (k) => grid.elev[k] > 0.3 && grid.block[k] === B.NONE && !blocks[k] && !onRamp(k);
  const keepK = new Set(keep.map(([x, z]) => { const c = grid.worldToCell(x, z); return grid.inBounds(c.i, c.j) ? grid.idx(c.i, c.j) : -1; }));
  const near = (k, m) => {
    const i = k % grid.cols, j = (k / grid.cols) | 0, c = grid.cellCenter(i, j);
    for (let qj = Math.floor((c.z - m) / q); qj <= Math.floor((c.z + m) / q); qj++) for (let qi = Math.floor((c.x - m) / q); qi <= Math.floor((c.x + m) / q); qi++) {
      if (qi < 0 || qj < 0 || qi >= Q || qj >= grid.rows * 2 || !grid.solid[qj * Q + qi]) continue;
      const dx = Math.max(qi * q - c.x, 0, c.x - (qi + 1) * q), dz = Math.max(qj * q - c.z, 0, c.z - (qj + 1) * q);
      if (Math.hypot(dx, dz) <= m) return true;
    }
    return false;
  };
  const comp = (seed, ok) => { // 4-connected piece of cells passing ok()
    const set = new Set([seed]), st = [seed];
    while (st.length) {
      const k = st.pop(), i = k % grid.cols, j = (k / grid.cols) | 0;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (!grid.inBounds(i + di, j + dj)) continue;
        const kk = grid.idx(i + di, j + dj);
        if (!set.has(kk) && ok(kk)) { set.add(kk); st.push(kk); }
      }
    }
    return set;
  };
  const out = new Set(), seen = new Set();
  for (let k = 0; k < grid.elev.length; k++) {
    if (seen.has(k) || !raised(k)) continue;
    const piece = comp(k, raised);
    for (const kk of piece) seen.add(kk);
    // its ways off (a stair's foot, a ramp onto the ground beside it: a walkable neighbour outside the piece within a
    // step) are kept like the keep points: a stair between railings never closes
    const exits = new Set();
    for (const kk of piece) {
      const i = kk % grid.cols, j = (kk / grid.cols) | 0;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (!grid.inBounds(i + di, j + dj)) continue;
        const nb = grid.idx(i + di, j + dj);
        if (!piece.has(nb) && grid.block[nb] === B.NONE && !blocks[nb] && Math.abs(grid.elev[nb] - grid.elev[kk]) <= MAX_STEP) { exits.add(kk); break; }
      }
    }
    const keeps = (kk) => keepK.has(kk) || exits.has(kk);
    // the full body clearance where the walk is wide enough, else less (a narrow walk still loses the cells its
    // stakes stand in), else nothing: the walk never splits
    for (const m of [VIS_NAV_MARGIN, VIS_NAV_MARGIN / 2, 0]) {
      const shut = new Set([...piece].filter((kk) => !keeps(kk) && near(kk, m)));
      if (!shut.size) break;
      if (shut.size === piece.size) continue;
      const rest = [...piece].filter((kk) => !shut.has(kk)), must = rest.filter(keeps);
      const left = comp(must[0] ?? rest[0], (kk) => piece.has(kk) && !shut.has(kk));
      if (left.size !== rest.length) continue; // it would split the walk
      for (const kk of shut) out.add(kk);
      break;
    }
  }
  if (out.size) grid.navStamp('walk:clear', out);
  return out.size;
}

/**
 * How far (m) a man's limbs reach past his body shape (world/body-clearance.js BODY) beside a thin tall post (gate posts):
 * a runner's arms and rifle at chest height, a crawler's drawn-up knee.
 */
const ARM_REACH = 0.2;

/** Audit categories whose visuals are solid bodies men never cross (world/body-clearance.js static solids). */
const BODY_SOLID_CATS = new Set(['prop', 'rocks', 'vehicle', 'emplacement', 'sandbags']);
/** …of those, the ones kept as their real (non-convex) outline: a sandbag line may bend round a gun pit. */
const BODY_SOLID_OUTLINE = new Set(['sandbags']);

/**
 * Body clearance (world/body-clearance.js): every solid prop's visual at body height (0.15–1.6 m over the ground
 * under it: crates, fuel tanks, carts, rocks, wrecked planes…) → one oriented rect (min-area rect of its plan hull)
 * the whole body of a man — a crawler's head and legs too — keeps clear of; sandbag lines → one rect per bag (their
 * instanced meshes) plus the row rectangles (0.25 m, in their own frame) of any plain mesh, up to 1.2 m, so the pit
 * behind a bent line stays open. Re-run when library meshes load; a destroyed structure's rects are dropped.
 * @returns {{count: number, off: Function|null}}
 */
export function stampBodySolids(world, built, groundAt = null) { return runSync(stampBodySolidsG(world, built, groundAt)); }

/** stampBodySolids() as a sliced job (engine/slice.js). */
export function* stampBodySolidsG(world, built, groundAt = null, only = null) {
  const list = [];
  for (const b of built) {
    if (due()) yield;
    if (only && !only.has(b.owner)) continue; // (`only`: these structures measured again, see below)
    if (!b.object3d || TREE_TYPES.includes(b.type) || LINEAR_PROPS.includes(b.type) || b.def.clip === false) continue;
    // (`solidOutline`: a structure of another category kept as a body solid by its real outline — M3's ruined tower
    // and wall at the start, which men lie and crawl right along)
    if ((!BODY_SOLID_CATS.has(categoryOf(b.type, b.def)) && !b.def.solidOutline) || isPlatformProp(b.type)) continue; // a platform is walked on (nav + climb links)
    if (world.bodySolidsGone?.has(b.owner)) continue;
    const baseY = b.object3d && Math.abs(b.object3d.position.y || 0) > 0.5 ? b.object3d.position.y : null;
    const gy = baseY != null ? baseY : (groundAt ? groundAt(b.def.x ?? 0, b.def.z ?? 0) : 0);
    // (`top`: its height over the ground, for a shouldered rifle: placement.weaponRoom)
    const top = new THREE.Box3().setFromObject(b.object3d).max.y - gy;
    // (`solidOutline` / a boulder row: its real outline too — the men standing in the hollows between its rocks)
    if (BODY_SOLID_OUTLINE.has(categoryOf(b.type, b.def)) || b.def.solidOutline || Array.isArray(b.def.boulders)) {
      for (const R of instanceRects(b.object3d, 0.15, 1.2, gy)) list.push({ owner: b.owner, R: { ...R, top, y0: gy } });
      for (const q of (yield* planCellsG(b.object3d, { minY: 0.15, maxY: 1.2, groundY: gy, cell: 0.25, close: 0, fit: true, wade: SNOW_WADE })) || []) {
        const [p0, p1, , p3] = q, hl = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) / 2, hw = Math.hypot(p3[0] - p0[0], p3[1] - p0[1]) / 2;
        if (hl > 0.01 && hw > 0.01) list.push({ owner: b.owner, R: { x: (q[0][0] + q[2][0]) / 2, z: (q[0][1] + q[2][1]) / 2, h: Math.atan2(p1[1] - p0[1], p1[0] - p0[0]), hl, hw, top, y0: gy } });
      }
      continue;
    }
    const hull = yield* planHullG(b.object3d, { minY: 0.15, maxY: SOLID_BAND_TOP, groundY: gy, wade: SNOW_WADE }); // (not the drift round its foot)
    const R = hull && minAreaRect(hull);
    // (`y0`: the ground it stands on — a deck over it is walked above its body, avoidMask)
    if (R) list.push({ owner: b.owner, R: { ...R, top, y0: gy } });
  }
  // `only` (a set of structure owners): their rects measured again in place of their old ones, every other solid kept
  // as it is (handle.restampBodySolidsG: the static vehicles once their library models are in)
  if (only) {
    const fresh = new Map(), merged = [], done = new Set();
    for (const o of list) { if (!fresh.has(o.owner)) fresh.set(o.owner, []); fresh.get(o.owner).push(o); }
    for (const o of world.bodySolids?.list || []) {
      if (o.gone) continue;
      if (!only.has(o.owner)) { merged.push({ owner: o.owner, R: o.R }); continue; }
      if (!done.has(o.owner)) { done.add(o.owner); merged.push(...(fresh.get(o.owner) || [])); }
    }
    for (const [owner, l] of fresh) if (!done.has(owner)) merged.push(...l); // (its placeholder had none)
    setStaticSolids(world, merged);
    return { count: merged.length, off: null };
  }
  // a gate's fixed posts (world/breakables.js gateLayout: a boom barrier's pivot post, fork rest and log gate posts beside
  // its footway) are solid bodies too: a man standing or aiming in the footway keeps his body off them (clip-2, M2)
  for (const b of built) {
    if (b.type !== 'gate' || b.def.clip === false) continue; // (the posts stand on when the gate is smashed: own owner key)
    const d = b.def, L = gateLayout(d);
    if (!L?.pieces) continue;
    const rot = d.rot ?? 0, tx = Math.cos(rot), tz = Math.sin(rot);
    // (a boom's fork rest holds the pole's tip, which reaches a little past it: the rest's solid covers the tip)
    const tip = L.kind === 'boom' ? Math.max(...L.pieces.filter((p) => p.kind === 'pole').map((p) => p.c[0] + p.h[0])) : null;
    for (const p of L.pieces) {
      if (p.kind !== 'post' || !(p.h[0] > 0.01 && p.h[2] > 0.01)) continue;
      let u0 = p.c[0] - p.h[0], u1 = p.c[0] + p.h[0], top = p.c[1] + p.h[1];
      if (p.id === 'post1' && tip != null) { u1 = Math.max(u1, tip); top = Math.max(top, L.pivot[1] + 0.07); }
      // (+ ARM_REACH: a post up to a man's hips or higher, where his swinging hands, arms and rifle reach past his body)
      const u = (u0 + u1) / 2, v = p.c[2], m = top > 0.9 ? ARM_REACH : 0;
      const px = (d.x ?? 0) + u * tx - v * tz, pz = (d.z ?? 0) + u * tz + v * tx;
      list.push({ owner: `${b.owner}:posts`, R: { x: px, z: pz, h: rot, hl: (u1 - u0) / 2 + m, hw: p.h[2] + m, top, y0: groundAt ? groundAt(px, pz) : 0 } });
    }
  }
  // switch stations (world/switch-station.js): the kiosk and its operating housing
  for (const st of world.switchStations || []) if (st.L?.solid) {
    const R = st.L.solid;
    list.push({ owner: `station:${st.sw?.tag ?? st.sw?.id}`, R: { ...R, y0: R.y0 ?? (groundAt ? groundAt(R.x, R.z) : 0) } });
  }
  setStaticSolids(world, list);
  if (world._bodySolidsOff) return { count: list.length, off: null };
  const gone = world.bodySolidsGone || (world.bodySolidsGone = new Set());
  // (a standing wreck keeps its solid: men keep their bodies off the burnt shell as off the building)
  const off = world.events?.on?.('structure:destroyed', (e) => { if (e?.owner != null && !e.standing) { gone.add(e.owner); removeStaticSolids(world, e.owner); } });
  world._bodySolidsOff = typeof off === 'function' ? off : () => {};
  return { count: list.length, off: world._bodySolidsOff };
}

/**
 * Oriented plan rects (body-clearance obstacles) of every instance of the instanced meshes under `root` that reaches
 * into the height band [minY, maxY] over `gy` (one per sandbag of a dressing line; planCells skips instanced meshes).
 */
function instanceRects(root, minY, maxY, gy) {
  const out = [], im = new THREE.Matrix4(), m = new THREE.Matrix4(), v = new THREE.Vector3();
  root.updateMatrixWorld(true);
  root.traverse((n) => {
    if (!n.isInstancedMesh || !n.visible || n.userData?.clip === false || !n.geometry) return;
    const shape = gameplayGeometry(n.geometry);
    if (!shape.boundingBox) shape.computeBoundingBox();
    const bb = shape.boundingBox;
    for (let q = 0; q < n.count; q++) {
      n.getMatrixAt(q, im); m.multiplyMatrices(n.matrixWorld, im);
      const pts = [];
      let y0 = Infinity, y1 = -Infinity;
      for (const x of [bb.min.x, bb.max.x]) for (const y of [bb.min.y, bb.max.y]) for (const z of [bb.min.z, bb.max.z]) {
        v.set(x, y, z).applyMatrix4(m);
        pts.push([v.x, v.z]); y0 = Math.min(y0, v.y - gy); y1 = Math.max(y1, v.y - gy);
      }
      if (y1 < minY || y0 > maxY) continue;
      const R = minAreaRect(convexHull(pts));
      if (R) out.push(R);
    }
  });
  return out;
}

/** Measured floor height of a watchtower deck (median of 5 raycasts around its centre), or undefined. */
export function deckSurface(b) {
  const d = b.def, y0 = d.deckY ?? d.h ?? 5.5, meshes = finestMeshes(b.object3d);
  const ys = [[0, 0], [0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]]
    .map(([u, v]) => measureTop(b.object3d, (d.x ?? 0) + u, (d.z ?? 0) + v, y0 - 0.6, y0 + 0.8, meshes)).filter((v) => v != null).sort((p, q) => p - q);
  return ys.length ? +ys[ys.length >> 1].toFixed(3) : undefined;
}

/**
 * Feet footprint for the low-surface ground height (placement rule e): centre + two rings (0.1 m, FOOT_R) at full
 * height, + 8 points a stride (STRIDE_R) out that count STRIDE_DROP lower — stepping off a deck end, a plinth or a
 * kerb the body comes down in two steps, so the trailing boot does not swing through the step's face.
 */
const FOOT_R = 0.18, STRIDE_R = 0.36, STRIDE_DROP = 0.12;
/** Highest deck / span edge (m above the ground) the feet ring steps onto; higher is a roof or a deck overhead. */
const STEP_MAX = 0.45;
/**
 * Stride drop for a step `s` m high: the full drop for a step of STEP_FULL or more, less for a low lip (a 3 cm board
 * end, a kerb), so the leading toe clears a lip lower than the drop instead of sliding into its face.
 */
const STEP_FULL = 0.25;
const lipDrop = (s, drop) => drop * Math.min(1, Math.max(0, s) / STEP_FULL);
const ring = (r, drop) => Array.from({ length: 8 }, (_, k) => [Math.cos(k * Math.PI / 4) * r, Math.sin(k * Math.PI / 4) * r, drop]);
// (a half-stride ring between: the leading boot reaches the step face before the body is a full stride from it)
// (the soles: 8 points at 0.1 m and at FOOT_R at full height, so a stair's next step in front of the shins counts)
const FOOT_OFFS = [[0, 0, 0], ...ring(0.1, 0), ...ring(FOOT_R + 0.02, 0),
  ...ring((FOOT_R + STRIDE_R) / 2, STRIDE_DROP / 2), ...ring(STRIDE_R, STRIDE_DROP)];

/** World direction toward the mission's sun (engine/renderer.js setSun: compass north = −Z, east = +X), or null. */
function sunDirOf(theater, lighting) {
  try {
    const L = resolveLighting(theater, lighting), az = ((L.sunAzimuth ?? 135) * Math.PI) / 180, el = ((L.sunElevation ?? 40) * Math.PI) / 180;
    return [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)];
  } catch { return null; }
}

/** Is (x, z) on a bridge cell of the nav grid? */
function onBridgeCell(grid, x, z) {
  const i = Math.floor(x / grid.cell), j = Math.floor(z / grid.cell);
  return i >= 0 && j >= 0 && i < grid.cols && j < grid.rows && grid.bridge[j * grid.cols + i] === 1;
}

/** Library assets repeated ≥ this many times as static scenery are drawn instanced. */
export const INSTANCE_MIN = 3;

/**
 * Static repeats of one library asset (no flag, not destructible/enterable/gate, no door wiring) → one
 * InstancedMesh per mesh and LOD (building-library createBuildingBatch), fitted with each structure's matrix.
 * @returns {Promise[]} batch handles
 */
export function batchLibraryRepeats(libBuilt, parent, log = [], roofSnow = false) {
  const groups = new Map(), own = new Map();
  for (const b of libBuilt) {
    const d = b.def;
    if (d.flag || d.destructible || d.enterable || d.garrison || b.type === 'gate' || d.nav === true) continue;
    // (a per-structure change to the model's own meshes — materials or parts hidden, baked AO off, a snow twin — is
    // drawn by its own copy: the batch draws the template, and its stamps were measured on the changed copy; M4's
    // floating landing stage, one of four jetties, without the jetty's shore abutment)
    const by = d.hideMats || d.hideParts || d.dropAo || d.keepSnowOn ? own : groups;
    if (!by.has(b.library.asset)) by.set(b.library.asset, []);
    by.get(b.library.asset).push(b);
  }
  // …and the water still sees them as a batch: the water's bed capture leaves instanced meshes out (art/water
  // _captureKey), so the copies of a repeat the batch would have drawn whole stay out of it too (no foam ring round
  // one jetty of four; the others too when too few are left to batch)
  for (const [asset, list] of own) {
    const rest = groups.get(asset) ?? [];
    if (list.length + rest.length < INSTANCE_MIN) continue;
    for (const b of rest.length < INSTANCE_MIN ? list.concat(rest) : list) b.library.object3d.userData.waterIgnore = true;
  }
  const out = [];
  for (const [asset, list] of groups) {
    if (list.length < INSTANCE_MIN) continue;
    // The asset has already been resolved and measured. Passing a theater
    // here would let the batch substitute another model for that footprint.
    const placements = list.map((b) => ({ matrix: b.library.matrix, roofSnow }));
    // (a ruined model's dressing — art/ruin-dress.js, visual only — is the copy's own: it stays, moved under `parent`
    // where it stood)
    for (const b of list) {
      const keep = [];
      b.library.object3d.traverse((o) => { if (o.userData?.ruinDress) keep.push(o); });
      for (const o of keep) parent.attach(o);
    }
    for (const b of list) { b.library.dispose(); b.batched = true; } // the batch draws them (their nav stamps stay)
    out.push(createBuildingBatch(asset, placements).then((h) => { parent.add(h.object3d); return h; }).catch((e) => { console.warn('[map-builder] batch', asset, e); return null; }));
    log.push(`instanced ${asset} ×${list.length}`);
  }
  return out;
}

/**
 * Shore pass (§7.3 `shoreShallowWidth`): deep-water cells within `width` metres of a land cell become
 * SHALLOW (wadeable). Map edges are not land. Chamfer distance transform over the grid (O(cells)).
 * @returns {number} cells converted
 */
export function applyShoreShallows(grid, width) {
  if (!(width > 0)) return 0;
  const { cols, rows, terrain } = grid;
  const INF = 1e9, D1 = 1, D2 = Math.SQRT2;
  const dist = new Float32Array(cols * rows);
  for (let k = 0; k < dist.length; k++) dist[k] = terrain[k] === T.WATER ? INF : 0;
  const relax = (k, i, j, di, dj, w) => {
    const ii = i + di, jj = j + dj;
    if (ii < 0 || jj < 0 || ii >= cols || jj >= rows) return;
    const v = dist[jj * cols + ii] + w;
    if (v < dist[k]) dist[k] = v;
  };
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const k = j * cols + i;
    if (!dist[k]) continue;
    relax(k, i, j, -1, 0, D1); relax(k, i, j, 0, -1, D1); relax(k, i, j, -1, -1, D2); relax(k, i, j, 1, -1, D2);
  }
  for (let j = rows - 1; j >= 0; j--) for (let i = cols - 1; i >= 0; i--) {
    const k = j * cols + i;
    if (!dist[k]) continue;
    relax(k, i, j, 1, 0, D1); relax(k, i, j, 0, 1, D1); relax(k, i, j, 1, 1, D2); relax(k, i, j, -1, 1, D2);
  }
  const lim = width / grid.cell;
  let n = 0;
  for (let k = 0; k < dist.length; k++) if (terrain[k] === T.WATER && dist[k] <= lim) { terrain[k] = T.SHALLOW; n++; }
  return n;
}

/** Structure types whose `walkways` raise natural ground, not a built floor (grid.naturalElev). */
const NATURAL_LEVELS = new Set(['cliff', 'road']);

/**
 * Elevation pass (§10.2 raised walkable areas): writes `grid.elev` and clears the block on
 *  - `walkways: [{id?, points, width?, y}]` of any structure (wall walks: a raised strip over the wall line)
 *  - watchtower decks (`deckY` or `h`): the footprint becomes a raised deck, reachable only by links
 * Raised cells are not connected to the ground (|Δelev| > MAX_STEP) and block ground-level sight.
 * @returns {number} cells raised
 */
export function applyElevation(grid, built) {
  let n = 0;
  const scratch = new grid.constructor(grid.width, grid.depth, grid.cell);
  // a wall / fence / wire line standing on a raised plateau or ramp (walkways of ANOTHER structure: M10 wire belt on
  // the shelf, M11 ridge wall, M12 platform arcades) keeps blocking up there: its cells are raised, not cleared
  const LINES = new Set(['wall', 'fence', 'barbed_wire', 'wire', 'wire_fence', 'palisade', 'sandbag_line', 'railing']);
  const lineOwners = new Set(built.filter((b) => LINES.has(b.type) && (b.def.points || b.def.segments) && !b.def.walkways?.length).map((b) => b.owner));
  const raise = (fp, y, keepLinesOf = null, natural = 0) => {
    scratch.block.fill(0);
    applyFootprint(scratch, { ...fp, block: B.HIGH }, 'block', 0);
    for (let k = 0; k < grid.size; k++) {
      if (!scratch.block[k]) continue;
      grid.naturalElev[k] = natural;
      if (keepLinesOf != null && grid.block[k] && grid.owner[k] !== keepLinesOf && lineOwners.has(grid.owner[k])) { grid.elev[k] = y; n++; continue; }
      grid.elev[k] = y; grid.block[k] = B.NONE; grid.owner[k] = 0; n++;
    }
  };
  for (const b of built) {
    // a cliff's plateau / terrace or a road ramp is raised ground (its terrain code holds); anything else is a built floor
    const natural = NATURAL_LEVELS.has(b.type) ? 1 : 0;
    // a structure that raises a level, or a cliff / rock face of any kind, measures its own height from the ground
    // (grid.blockBase leaves it alone)
    if (b.owner && (natural || b.def.walkways?.length || (b.def.deck && b.def.elev > 0) || b.def.ramps?.length || b.type === 'watchtower'
      || (b.footprints || []).some((fp) => fp.elev > 0))) grid.levelOwners?.add(b.owner);
    for (const w of b.def.walkways || []) raise({ shape: 'line', points: pts2(w.points), width: w.width ?? 1.2 }, w.y, b.owner, natural);
    // a raised deck (dam crest, `deck` + `elev`): its bridge cells stand at `elev`, keeping their owner (removeCrest)
    if (b.def.deck && b.def.elev > 0) {
      // `walkY`: the deck's walking surface (the asset's snow-covered deck stands a little over its lifted origin)
      const y = b.def.walkY ?? b.def.elev;
      for (let k = 0; k < grid.size; k++) if (grid.owner[k] === b.owner && grid.bridge[k]) { grid.elev[k] = y; n++; }
    }
    // `ramps: [{points:[bottom, …, top], width?, y0, y1}]`: stairs whose cells climb linearly along the polyline
    // (`smooth`: a plain ramp, no treads — M3's barn ramp up to the shed's threshing door)
    for (const r of b.def.ramps || []) n += raiseRamp(grid, scratch, pts2(r.points), r.width ?? 1.6, r.y0 ?? 0, r.y1, r.smooth ? smoothProfile(r) : r.landing);
    // walkable roofs / decks declared by a footprint (`elev` m, props-extra flat roofs, rail bridge decks)
    for (const fp of b.footprints || []) if (fp.elev > 0) raise(fp, fp.elev);
    if (b.type === 'watchtower') {
      const d = b.def;
      raise({ shape: 'rect', x: d.x, z: d.z, w: d.w ?? 3, d: d.d ?? 3, rot: d.rot ?? 0 }, b.deckSurfaceY ?? d.deckY ?? d.h ?? 5.5);
    }
  }
  if (n) grid.version++;
  return n;
}

/**
 * A `smooth` ramp's walking line as [[s, y], …], s the arc length from its foot: its points' own heights ([x, z, y]:
 * the M3 barn ramp, measured off its model — a lip at the foot, the slope, the plank deck at its head) or the straight
 * line y0 → y1.
 */
export function smoothProfile(r) {
  const P = pts2(r.points || []), out = [];
  let s = 0;
  P.forEach((p, i) => { if (i) s += Math.hypot(p[0] - P[i - 1][0], p[1] - P[i - 1][1]); out.push([s, p[2]]); });
  return out.length >= 2 && out.every(([, y]) => Number.isFinite(y)) ? out : [[0, r.y0 ?? 0], [s, r.y1]];
}

/**
 * A terrain road ramp's slab line, for the view only (grid.addRamp `viewOnly`): a `road` whose `walkways` are strips
 * stepping up a slope along it (M8's and M10's ramps to the plateau / shelf, M11's switchback legs, M14's sand drift;
 * missions/scripts/m08.js rampWalkways), top → foot, or null. A man lying on one is pitched to its slab
 * (art/stair-gait.js rampGround) instead of lying flat on a strip, his head end in the slope. Its nav and the heights
 * the sim gives men on it stay the strips' (graded earth or sand, no curbs or rails: got on to from any side; the M14
 * solution is timed on them).
 */
function roadRampLine(d) {
  const ws = (d.walkways || []).filter((q) => q.points?.length === 2 && Number.isFinite(q.y));
  if (d.type !== 'road' || ws.length < 3) return null;
  const ys = ws.map((q) => q.y), lo = ws[ys.indexOf(Math.min(...ys))], hi = ws[ys.indexOf(Math.max(...ys))];
  if (Math.max(...ys) - Math.min(...ys) < 0.6) return null;
  // the strips' outer ends: the low strip's end away from the high one, the high strip's end away from the low one
  const mid = (q) => [(q.points[0][0] + q.points[1][0]) / 2, (q.points[0][1] + q.points[1][1]) / 2];
  const far = (q, o) => { const m = mid(o); return q.points.reduce((a, p) => (Math.hypot(p[0] - m[0], p[1] - m[1]) > Math.hypot(a[0] - m[0], a[1] - m[1]) ? p : a)); };
  const pts = [far(lo, hi), far(hi, lo)], L = Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]);
  // its slab's line (art/kit-terrain.js terrainRamp: straight from end to end): the strips' heights at their middles,
  // fitted along it
  const ux = (pts[1][0] - pts[0][0]) / L, uz = (pts[1][1] - pts[0][1]) / L;
  let n = 0, ss = 0, sy = 0, sss = 0, ssy = 0;
  for (const q of ws) { const [mx, mz] = mid(q), t = (mx - pts[0][0]) * ux + (mz - pts[0][1]) * uz; n++; ss += t; sy += q.y; sss += t * t; ssy += t * q.y; }
  const k1 = (n * ssy - ss * sy) / (n * sss - ss * ss || 1), k0 = (sy - k1 * ss) / n;
  return { ax: pts[1][0], az: pts[1][1], ya: k0 + k1 * L, bx: pts[0][0], bz: pts[0][1], yb: k0, w: lo.width ?? d.width ?? 3, viewOnly: true };
}

/** Height of a profile [[s, y], …] (s increasing) at s, clamped to its ends. */
const profileAt = (P, s) => {
  if (s <= P[0][0]) return P[0][1];
  for (let k = 1; k < P.length; k++) if (s <= P[k][0]) return P[k - 1][1] + ((P[k][1] - P[k - 1][1]) * (s - P[k - 1][0])) / (P[k][0] - P[k - 1][0] || 1);
  return P[P.length - 1][1];
};

/**
 * One ramp/stair of `applyElevation`: every cell under the polyline band (width w) gets the top of the stair tread at
 * its arc-length position along the line (art/dam-stairs stairTopAt: y0 at the first point … y1 at the last, the
 * visual treads' own heights), or (`landing` a profile, smoothProfile) the height of a smooth ramp's line; block
 * cleared, owner 0.
 */
function raiseRamp(grid, scratch, pts, w, y0, y1, landing) {
  scratch.block.fill(0);
  applyFootprint(scratch, { shape: 'line', points: pts, width: w, block: B.HIGH }, 'block', 0);
  const segs = [];
  let total = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], L = Math.hypot(bx - ax, bz - az);
    segs.push({ ax, az, bx, bz, L, s0: total }); total += L;
  }
  if (!(total > 0)) return 0;
  let n = 0;
  for (let k = 0; k < grid.size; k++) {
    if (!scratch.block[k]) continue;
    const x = (k % grid.cols + 0.5) * grid.cell, z = (Math.floor(k / grid.cols) + 0.5) * grid.cell;
    let best = Infinity, s = 0;
    for (const g of segs) {
      const t = g.L ? Math.max(0, Math.min(1, ((x - g.ax) * (g.bx - g.ax) + (z - g.az) * (g.bz - g.az)) / (g.L * g.L))) : 0;
      const d = Math.hypot(g.ax + (g.bx - g.ax) * t - x, g.az + (g.bz - g.az) * t - z);
      if (d < best) { best = d; s = g.s0 + t * g.L; }
    }
    const y = Array.isArray(landing) ? profileAt(landing, s) : stairTopAt(s, total, y0, y1, landing);
    grid.elev[k] = Math.max(grid.elev[k], y); grid.block[k] = B.NONE; grid.owner[k] = 0; n++;
  }
  return n;
}

/**
 * Every stair flight of the map (world/stairs.js): structures' `ramps` (dam stairs), access platform stairs (their
 * `ramp` footprint's `stairs`), `ladders[]` links of kind 'stairs'.
 * @returns {StairField}
 */
export function buildStairField(built, grid, links = []) {
  const flights = [];
  for (const b of built) {
    for (const r of b.def?.ramps || []) if (!r.smooth) flights.push(...damFlights(r));
    for (const f of b.footprints || []) if (f.ramp?.stairs) flights.push(platformFlight(f.ramp, b.def?.id ?? null));
  }
  // stair links: laid out from the mission's own ends (where the flight's mesh stands; the link's are snapped)
  for (const l of grid.links || []) {
    if (l.walk !== 'stairs') continue;
    const d = links.find((r) => r.link === l)?.def;
    const ends = d ? { a: { x: d.x, z: d.z, y: d.y ?? 0 }, b: { x: d.top[0], z: d.top[1], y: d.top[2] ?? 0 } } : {};
    // (`width` / `risers`: a drawn stair that is not castle-kit's 1.8 m flight of 0.2 m steps — M9's barracks stair)
    const f = linkFlight(l, { id: d?.id ?? `link${l.id}`, ...ends, ...(d?.width ? { width: d.width } : null), ...(d?.risers ? { risers: d.risers } : null) });
    if (f && d?.solid) f.solid = true;
    flights.push(f);
  }
  return new StairField(flights);
}

/**
 * A solid flight's masonry (a stair link drawn as stone down to the ground: M21's castle-kit flights, mission
 * `solid`): the floor cells beside its run under it — its width, its cheek walls and a man's body
 * (stair-walk besideLinkFlight's reach) — are no way on foot. The pathfinder took them for open ground and the stair
 * walk then shoved a man there back out for ever (sol/m20: stuck by the W quarter's stairs). Its foot and its top
 * stay open; so do cells at its height (a level beside it, its landing).
 * The floor at its foot's level is closed exactly where the stair walk shoves a man back out — from 0.1 m past its foot
 * to 0.1 m short of its top (besideLinkFlight) — not only where its line has risen half a metre: by the first treads
 * the pathfinder still took the floor beside them for a way (sol/m20-v2: M21's re-seated S_ne1, its foot 0.7 m from the
 * crates by the V2 trailers, left the half-metre beside its first tread as the only way to the court's N end; e53 was
 * sent along it and walked on the spot for the rest of the mission). The link's own end cells stay open.
 * @returns {number} cells stamped
 */
export function stampSolidFlights(grid, field) {
  const cells = [], c = grid.cell, OUT = 0.3 + 0.38; // (stair-walk CHEEK + RAIL_BODY.stand)
  for (const f of field?.flights || []) {
    if (!f.solid || !f.link) continue;
    const reach = f.w / 2 + OUT, b = f.box, ka = f.link.ka, kb = f.link.kb;
    for (let j = Math.floor((b[1] - reach) / c); j <= Math.floor((b[3] + reach) / c); j++) {
      for (let i = Math.floor((b[0] - reach) / c); i <= Math.floor((b[2] + reach) / c); i++) {
        if (!grid.inBounds(i, j)) continue;
        const x = (i + 0.5) * c, z = (j + 0.5) * c, q = flightLocal(f, x, z);
        if (Math.abs(q.v) >= reach) continue;
        const k = grid.idx(i, j), y = grid.elev[k];
        // (the floor its foot stands on, beside its run: as far as the stair walk's shove reaches)
        if (Math.abs(y - f.levels[0]) <= 0.3 && q.s >= 0.1 && q.s <= f.sTop - 0.1 && k !== ka && k !== kb) { cells.push(k); continue; }
        if (q.s < 0.6 || q.s > f.sTop - 0.3) continue;
        if (y > f.levels[0] + 0.3 || y > lineAt(f, q.s) - 0.5) continue; // (a level beside it, its height)
        cells.push(k);
      }
    }
  }
  if (cells.length) grid.navStamp('flight:solid', cells);
  return cells.length;
}

/** Standing point in front of a structure's door (local direction `door` rad from `rot`; default: +90° = south face at rot 0). */
export function doorPoint(def) {
  const rot = def.rot ?? 0;
  const side = def.door ?? Math.PI / 2;
  const across = Math.abs(Math.sin(side)) > 0.5;
  const reach = ((across ? def.d : def.w) ?? (def.r ? def.r * 2 : 4)) / 2 + 1;
  return { x: (def.x ?? 0) + Math.cos(rot + side) * reach, z: (def.z ?? 0) + Math.sin(rot + side) * reach };
}

/**
 * Build the static map for `mission` into `world` (grid, scene meshes, interactables, registries).
 * @param {import('./world.js').World} world
 * @param {object} mission mission definition (docs/ARCHITECTURE.md § Missions + design-spec §7.3)
 * @param {{theater?: string, meshes?: boolean, renderer?: object}} [opts] meshes:false → grid only (fast unit tests);
 *   renderer (engine Renderer) → final splat terrain, grass, trails and seeded unique trees (art/terrain.js)
 * @returns {{propsRoot: THREE.Group, terrain: object|null, structures: Map<string, object>, interactables: Interactable[], links: object[],
 *   ready: Promise<void>, frame: (dt:number, camera?:THREE.Camera) => void, dispose: () => void}}
 */
export function buildMap(world, mission, opts = {}) { return runSync(buildMapGen(world, mission, opts)); }

/**
 * buildMap() as a sliced job (engine/slice.js): Game.loadMission runs it with runSliced, so the loading screen keeps
 * drawing while the map builds. The same build in the same order — it only pauses between (and inside) its steps.
 */
export function* buildMapGen(world, mission, opts = {}) {
  // `opts.gate` (a promise; a sliced build has one): what the map starts loading must not take effect while the map is
  // still being built — a synchronous build finished before any of it could. The terrain's async part (art/terrain/
  // game-adapter.js: heightAt, then apron / vegetation / water), the deck calibration, the body-solid re-stamp and the
  // late visual nav stamps wait for it; the caller opens it where the synchronous build had returned.
  const gate = opts.gate || null;
  // (each gated step starts on its own task: they do not all pile into the one task that opens the gate)
  const after = (p) => (gate ? Promise.all([p, gate]).then(() => nextTask()) : Promise.resolve(p));
  // the steps a synchronous build ran right after it returned (deck calibration, body-solid re-stamp, late nav stamps,
  // all on already-loaded libraries) come before the terrain takes over, as they did: its gate waits for them too
  const early = [];
  const terrainGate = gate ? gate.then(() => Promise.all(early)) : null;
  // what the gameplay world still measures after the build returns (a deck's later calibration tries, the visual
  // stamps of library buildings that were still loading): handle.gameplayReady waits for them, and Game.loadMission for
  // it — never a stamp landing during play (engine/gameplay-inputs.js)
  const lateGameplay = [];
  // (library LODs loaded on demand attach once the gate opens, as they did after a synchronous build)
  if (gate) holdLodAttach(gate);
  mission = normalizeMission(mission); // design-spec §7.3 (idempotent)
  const grid = world.grid;
  // (`hullDrawn`: hulls clear what is drawn, not the walkers' clearance round it — grid.hullBlocked; M21)
  grid.hullDrawn = !!mission.hullDrawn;
  // (`deckWays`: its decks over water, and their measured railings, are ways keepWays holds open — grid.deckWays; M4.
  // 'water': its decks over water only, the measured railings stay as drawn — M7)
  grid.deckWays = mission.deckWays === 'water' ? 'water' : !!mission.deckWays;
  const theater = opts.theater || mission.theater || 'temperate';
  const meshes = opts.meshes !== false;
  // final terrain: tree structures keep their grid footprints (fixed occluders) but are drawn by the vegetation system
  const realTerrain = meshes && canBuildRealTerrain(opts.renderer);
  // 1. base terrain + features
  grid.terrain.fill(terrainCode(mission.baseTerrain || 'ground'));
  // a road that leaves the map is laid on past the edge (as world/apron-field.js carries it over the apron), so its
  // end cap never cuts the carriageway short on the boundary where it crosses at a slant
  const edgeOn = mission.apron?.extend !== false;
  const pastEdge = (P, widths, hw, near) => (edgeOn ? extendPath(P, widths, grid.width, grid.depth, near, hw + 4) : { points: P, widths });
  for (const t of mission.terrain || []) {
    if (t.type !== 'path' || t.terrain !== 'road' || !(t.points?.length > 1)) { applyTerrainFeature(grid, t); continue; }
    const hw = Math.max(...[].concat(t.widths ?? t.width ?? 3)) / 2, e = pastEdge(t.points, t.widths, hw, hw + 2);
    applyTerrainFeature(grid, { ...t, points: e.points, ...(e.widths ? { widths: e.widths } : {}) });
  }
  // 1a. features with `flat: true` (e06's sea and harbour ice): the terrain keeps them level (grid.flatExtra → the
  // flat mask): no undulation under a frozen surface. Visual only; the grid's walking layers are untouched
  for (const t of mission.terrain || []) {
    if (!t?.flat || t.type !== 'poly' || !Array.isArray(t.points)) continue;
    grid.flatExtra ||= new Uint8Array(grid.cols * grid.rows);
    grid.fillPoly(t.points, 'flatExtra', 1);
  }
  // 1b. step 3p road network: roads / pavements → grid codes; one spatial index for surface / raise queries
  const roadNet = normalizeRoadNetwork(mission);
  // (soft roads without street lamps: the lamps are spaced from the road's start)
  for (const r of roadNet.roads) if (!SURFACES[r.surface]?.hard && !r.lamps) r.points = pastEdge(r.points, null, r.width / 2, r.type === 'path' ? r.width / 2 + 2 : 1.5).points;
  paintRoadGrid(grid, roadNet, terrainCode);
  const roads = new RoadIndex(roadNet, grid.width, grid.depth);
  world.roads = roads;

  // 2. build every structure (meshes + footprints)
  // explosive fuel drums (`barrels` + explosive:'barrel') are dynamic Barrel entities (§3.4 carry, §3.6 barrel
  // class), not static props: no footprint (they can be carried away), spawned in step 4
  // (`hidden`: structures the mission script's visuals hide and draw its own way: their rock is never drawn, so it is not
  // dressed as natural rock either — art/rock-scarp.js, cliffs lane r1)
  // (`sunDir`: toward the mission's sun, world — the desert craters bake their light and shade by it, art/kit-terrain.js)
  const ctx = { theater, grid, world, missionId: mission.id, apronWidth: mission.apron?.width ?? CONFIG.apron.width, hidden: new Set(mission.script?.hides || []), sunDir: sunDirOf(theater, mission.lighting) };
  const first = [];
  // (the natural rock massifs built ahead, a slice at a time — art/rock-scarp.js: the E08 bluff was one ~190 ms task —
  // which buildStructure then takes as built)
  yield* prepareStructuresG(mission.structures || [], ctx);
  for (const s of mission.structures || []) { first.push(isExplosiveBarrel(s) ? null : buildStructure(s, ctx)); if (due()) yield; }
  clearPreparedCliffs();
  // terrain of every structure first (rivers, lakes): the placement rules keep scenery out of the water
  first.forEach((r, k) => { if (r) for (const fp of r.footprints) applyFootprint(grid, fp, 'terrain', STRUCTURE_OWNER_BASE + k); });
  applyShoreShallows(grid, mission.shoreShallowWidth);
  // 2b. placement rules (world/placement.js): runs cut at solids, towers off fence lines, scenery out of solids
  const placement = yield* placeStructuresG(mission, first, { grid, meshes, realTerrain });
  if (placement.log.length && meshes) console.info(`[placement] ${mission.id}:\n  ${placement.log.join("\n  ")}`);
  world.placement = placement;
  mission = { ...mission, structures: placement.structures, items: placement.items, interactables: placement.interactables };
  const built = [], drums = [];
  for (const [k, s] of mission.structures.entries()) {
    if (isExplosiveBarrel(s)) { drums.push({ def: s, owner: STRUCTURE_OWNER_BASE + k }); continue; }
    if (s.placementDropped) { first[k]?.library?.dispose(); continue; }
    let r = first[k];
    if (placement.changed.has(k)) { r.library?.dispose(); r = buildStructure(s, ctx); if (due()) yield; }
    built.push({ def: s, type: s.type, owner: STRUCTURE_OWNER_BASE + k, ...r });
  }
  // walkable decks follow the asset's own crest (a dam's arch curves away from the data rect at its ends): nobody
  // walks on air beside it or through its parapet (placement rule e)
  for (const b of built) {
    const crest = b.library?.bridge?.crest;
    if (crest?.length >= 3 && b.footprints.some((f) => f.bridge)) b.footprints = [...b.footprints.filter((f) => !f.bridge), { shape: 'poly', points: crest, bridge: 1 }];
  }
  // 3. grid passes: terrain (above) → shore rim (above) → bridges → blocks → raised surfaces
  for (const pass of ['bridge', 'block']) {
    for (const b of built) for (const fp of b.footprints) applyFootprint(grid, fp, pass, b.owner);
    if (due()) yield;
  }
  // raised decks stand where the visual's floor really is (the fitted asset's planks sit a few cm off deckY)
  if (meshes) for (const b of built) if (b.type === 'watchtower' && b.object3d) b.deckSurfaceY = deckSurface(b);
  // step 3p street furniture: posts block their nav cell (movement only, sight passes: B.FENCE), the Morris column is solid
  const furn = expandFurniture(roadNet);
  for (const it of furn.items) {
    const r = it.block === false ? 0 : (typeof it.block === 'number' ? it.block : FURNITURE_BLOCK[it.kind] ?? 0);
    if (r > 0 && it.x != null) grid.fillCircle(it.x, it.z, Math.max(0.3, r), 'block', it.kind === 'morris_column' ? B.HIGH : B.FENCE);
  }
  applyElevation(grid, built);
  // raised water (terrain features with a `level`, the M3 reservoir held up by its dam): its surface stands metres
  // over the ground level units walk and swim at, so nobody wades or swims in it (nav-only: sight is unchanged)
  const raisedCells = [];
  for (const r of raisedWaterMasks(grid, mission)) for (let k = 0; k < r.mask.length; k++) if (r.mask[k]) raisedCells.push(k);
  if (raisedCells.length) grid.navStamp('raised-water', raisedCells);
  // building-library sidecars (browser): walkable roofs, ladders, climb edges where the mission does not override
  const libLog = buildingLog();
  if (due()) yield;
  const libNav = applyLibraryNav(grid, built, mission, snapToSurface);
  if (libNav.roofs || libNav.ladders || libNav.climbs) libLog.push(`nav: ${libNav.roofs} roofs, ${libNav.ladders} ladders, ${libNav.climbs} climb edges (${libNav.structures.join(', ')})`);
  // measured decks (placement rule e): walking level from the visual; railings / parapets / lamp posts / end blocks
  // over the deck cells are nav-only blocks
  if (due()) yield;
  const decks = yield* libraryDecksG(built.filter((b) => b.library), meshes ? { measureG: (b, poly, rot, top) => deckFieldG(b.object3d, poly, rot, top + 2.5, { pad: 1.5 }) } : {});
  for (const d of decks) {
    if (!d.measured) continue;
    const cells = [];
    const [x0, z0, x1, z1] = [Math.min(...d.poly.map((p) => p[0])), Math.min(...d.poly.map((p) => p[1])), Math.max(...d.poly.map((p) => p[0])), Math.max(...d.poly.map((p) => p[1]))];
    const c0 = grid.worldToCell(x0 - 1.5, z0 - 1.5), c1 = grid.worldToCell(x1 + 1.5, z1 + 1.5);
    for (let j = Math.max(0, c0.j); j <= Math.min(grid.rows - 1, c1.j); j++) for (let i = Math.max(0, c0.i); i <= Math.min(grid.cols - 1, c1.i); i++) {
      const p = grid.cellCenter(i, j), k = grid.idx(i, j);
      if (grid.bridge[k] && d.parapet(p.x, p.z)) cells.push(k);
    }
    if (cells.length) grid.navStamp(`deck:${d.owner}`, cells);
    if (cells.length) libLog.push(`deck ${d.id}: ${cells.length} railing/parapet cells blocked`);
  }
  grid.version++;

  // 4. meshes + interactables
  const propsRoot = new THREE.Group();
  propsRoot.name = 'props';
  const structures = new Map();
  const interactables = [];
  const addIt = (it) => { world.add(it); interactables.push(it); return it; };
  world.switchStations = []; // structure switches' stations (world/switch-station.js; drawn by art/switch-station.js)
  for (const b of built) {
    if (due()) yield;
    let ownedByEntity = false;
    for (const spec of b.interactables || []) {
      const tagged = spec.interactKind === 'explosiveTarget' || spec.interactKind === 'door';
      // library doors/gates animate their own door nodes (map-library wireLibraryDoors): never hide the building
      const obj = tagged && !(spec.interactKind === 'door' && b.library) ? b.object3d : null;
      if (obj) ownedByEntity = true;
      const extra = spec.interactKind === 'explosiveTarget'
        ? { bombOnly: !!(b.def.bombOnly ?? spec.bombOnly), destroyedBy: b.def.destroyedBy ?? null, explosive: b.def.explosive ?? null, carriable: !!b.def.carriable }
        : {};
      const it = addIt(new Interactable({ ...spec, ...extra, structure: b.def, owner: b.owner, object3d: meshes ? obj : null, tag: tagged ? b.def.id ?? null : null }));
      if (spec.interactKind === 'door' && b.def.open) it.setOpen(true); // gates that start open (M3 gate_w)
    }
    // switches carried by a structure (e.g. M3 fence switch on the admin building)
    for (const sw of b.def.switches || []) {
      // `on` = the controlled fence is powered: `powers:true` maps the switch state straight onto
      // world.fencePower (ABILITIES' Interactable switch semantics; `targets` = the ids it controls)
      const targets = sw.targets ?? (sw.controls != null ? [].concat(sw.controls) : []);
      // its switch station (world/switch-station.js): a kiosk at the switch point, its back to the host, the lever on
      // its front; it blocks its cells and the operator works it from the stand spot in front of it
      const L = hasStation(sw) ? stationLayout(sw, b.def) : null;
      if (L) stampStation(grid, L);
      const it = addIt(new Interactable({ interactKind: 'switch', x: sw.x, z: sw.z, id: sw.id, tag: sw.id, on: sw.on ?? true, powers: sw.powers ?? true, controls: sw.controls ?? null, targets, activation: sw.activation ?? 1.0, roles: sw.roles ?? null,
        ...(L ? { stand: L.stand, label: sw.label ?? 'Switch station' } : null) }));
      if (L) {
        const vis = meshes ? buildSwitchStation(L, { name: `switch-station:${sw.id ?? b.owner}` }) : null;
        if (vis) propsRoot.add(vis.group);
        world.switchStations.push({ sw: it, L, vis });
      }
    }
    if (!ownedByEntity && meshes && !(realTerrain && TREE_TYPES.includes(b.type))) propsRoot.add(b.object3d);
    structures.set(b.def.id ?? `${b.type}#${b.owner - STRUCTURE_OWNER_BASE}`, { type: b.type, def: b.def, owner: b.owner, object3d: b.object3d, footprints: b.footprints,
      ...(b.library?.doors?.length ? { doors: b.library.doors } : null) }); // the asset's doors (world coords: a bunker's entrance)
    // crest stairs of a raised dam (`ramps`): their own world-space meshes, outside the structure (they outlive its
    // destruction and stay out of its visual nav stamp)
    // (a `smooth` ramp is part of its building's own model: nav only)
    if (meshes && b.def.ramps?.some((r) => !r.smooth)) propsRoot.add(buildDamStairs(b.def.ramps.filter((r) => !r.smooth)));
  }
  for (const d of drums) {
    if (due()) yield;
    const s = d.def;
    // an explosive process column (M11 quarry tanks: `barrels` + `oil_tanks_vertical`, r 1.75 h 7) bursts like a drum
    // but looks and stands like the fuel family's column: its library model (+ pipe run), a HIGH round footprint, and
    // a wreck left standing when it goes up (docs/fuel-tanks.md §5.4)
    const column = isFuelStructure(s) && s.r != null;
    // (the ladderless column: a barrel entity has no walk-grid ladder link, so a drawn ladder would lead nowhere)
    const colVis = column && meshes && ctx.library !== false ? buildStructure(s.variant === 'oil_tanks_vertical' && !s.asset ? { ...s, asset: 'oil_tank_column' } : s, ctx) : null;
    if (column) grid.fillCircle(s.x, s.z, s.r, 'block', B.HIGH, d.owner);
    // (its model's ladder and roof landing — M11's process tanks: climbable as a fuel structure's are; the burst tank's
    // wreck keeps them)
    if (colVis?.library) applyLibraryNav(grid, [{ ...colVis, def: s, type: s.type, owner: d.owner }], mission, snapToSurface);
    const barrel = addIt(createInteractable({
      interactKind: 'barrel', id: s.id ?? null, x: s.x, z: s.z, variant: s.variant ?? null, hp: s.hp ?? 1,
      carriable: s.carriable !== false && !column, explosive: 'barrel', structure: s, owner: d.owner,
      // (the entity turns its model to its heading every frame, headingToRotY: the heading that keeps the model at the
      // def's `rot`, as built — its pipe run toward the rig, its ladder where its nav link is)
      ...(colVis?.object3d ? { object3d: colVis.object3d, keepWreck: true, heading: Math.PI / 2 + (s.rot ?? 0) } : {}),
    }, { meshes }));
    structures.set(s.id ?? `barrels#${d.owner - STRUCTURE_OWNER_BASE}`, { type: s.type, def: s, owner: d.owner, object3d: barrel.object3d, footprints: [], entity: barrel });
  }
  if (meshes) wireFuelHooks(world);                      // M18 valve wheel / spout pour (art/fuel-hooks.js)
  for (const it of mission.items || []) {
    // §3.4 a uniform declared as a clothesline item is the clothesline device (use, 1.5 s, dressed at once),
    // never a generic Hand pickup
    if (it.itemId === 'uniform' && it.variant === 'clothesline') {
      addIt(createInteractable({ interactKind: 'clothesline', id: it.id ?? null, x: it.x, z: it.z }, { meshes }));
      continue;
    }
    const p = createPickup(it.itemId, it.x, it.z, it.count ?? 1);
    if (it.id) p.tag = it.id;
    if (it.variant) p.params.variant = it.variant;
    // `inside`: it lies in a building with a walk-in (`entry`: M3's station shed), on its floor at `y` — reached only
    // through that entry (abilities/shared.js hand)
    if (it.inside != null) p.params.inside = it.inside;
    // (`visualY`: placed on that floor on purpose — the clip audit's floating check leaves it be)
    if (it.y != null) { p.y = it.y; p.params.visualY = it.y; if (p.object3d) p.object3d.position.y += it.y; }
    addIt(p);
  }
  const ex = mission.extraction;
  if (ex && ex.r != null) {
    const e = addIt(createExtraction(ex.x, ex.z, ex.r));
    if (!world.extraction) world.extraction = e;
  }

  // 5. off-grid pathfinding links (§7.3 climbLinks / ladders → NavGrid.addLink, §10.2); ends snapped
  if (due()) yield;
  const links = addMissionLinks(grid, mission, { snap: true, records: true });
  world.ladders = links.filter((l) => l.kind === LINK.LADDER).map((l) => ({ id: l.def.id ?? `ladder${l.link.id}`, linkId: l.link.id, raised: !!l.def.raised, x: l.link.a.x, z: l.link.a.z, top: l.link.b, def: l.def }));
  world.structureDoors = libraryDoorPoints(built, libLog); // hideout doors at the assets' main doors
  // 5b. ABILITIES interactables: mission.interactables[], enterable-building doors, raised ladders (lowered
  // from the top, driven by world.ladders), fence power
  interactables.push(...spawnMissionInteractables(world, mission, { meshes }));
  if (due()) yield;

  // 5b'. a boom barrier set in a wider wall opening (def.gap): the pivot side and the gate / fork posts stay blocked to
  // walkers whether the boom is up or down; the footway beside the fork rest stays open (pedestrians walk round)
  stampBarrierGaps(world, built);
  stampNavFootprints(world, built);
  for (const b of built) for (const f of b.footprints || []) if (f.ramp) grid.addRamp(f.ramp);   // stairs: sloped walker height
  // a structure's `smooth` ramp (no treads): walkers on it take its sloped line too (grid.surfaceY), its profile when its
  // points carry their heights (the M3 barn ramp: the cells' height and the line a man stands and lies on)
  for (const b of built) for (const r of b.def.ramps || []) {
    if (!r.smooth || !(r.points?.length >= 2)) continue;
    const P = pts2(r.points), [bot, top] = [P[0], P[P.length - 1]], prof = smoothProfile(r), L = prof[prof.length - 1][0];
    grid.addRamp({ ax: top[0], az: top[1], bx: bot[0], bz: bot[1], w: r.width ?? 1.6, ya: prof[prof.length - 1][1], yb: prof[0][1],
      ...(prof.length > 2 ? { prof: prof.map(([s, y]) => [L - s, y]).reverse() } : null) });
  }
  // ramp / stair runs (grid.addRun): got on to only at their foot or head, head-on, never over their sides (user
  // 2026-10-08: "In the video the rapper crosses the slide when crawling, fix to make it work properly"). The
  // structures' `ramps` (the M3 barn ramp: `curb` m of stone each side; the dam stairs: railings) and the access
  // platform stairs. (The terrain road ramps of M8 / M10 / M11 / M14 — graded earth, no curbs — keep their nav: only a
  // man lying on one is pitched to its slab, roadRampLine.)
  for (const b of built) {
    for (const r of b.def.ramps || []) {
      if (!(r.points?.length >= 2)) continue;
      const w = r.width ?? 1.6;
      // (its lane: between the barn ramp's curbs; between a stair's railings — art/dam-stairs.js posts 0.08 m in from its
      // edges, 0.05 m square: the band's cells past them are no stair to walk on, user 2026-10-11)
      const lane = r.curb ? w - 2 * r.curb : !r.smooth ? w - 0.21 : undefined;
      const run = grid.addRun({ id: `${b.def.id ?? b.type}:${r.id ?? 'ramp'}`, pts: pts2(r.points), w, lane, align: true });
      // `walls`: polygons off its band — its side walls' faces and their ends flared out at its foot — nobody walks
      // over (nav-only; the library's visual nav does the same in the browser, from the model)
      if (run && r.walls?.length) {
        const cells = [];
        for (let k = 0; k < grid.size; k++) {
          if (grid.runOf?.[k] || grid.elev[k] > 0.3) continue;
          const x = ((k % grid.cols) + 0.5) * grid.cell, z = (Math.floor(k / grid.cols) + 0.5) * grid.cell;
          if (x < run.box[0] - 2 || x > run.box[2] + 2 || z < run.box[1] - 2 || z > run.box[3] + 2) continue;
          if (r.walls.some((poly) => pointInPolygon(x, z, poly))) cells.push(k);
        }
        grid.navStamp(`run-walls:${run.id}`, cells);
      }
    }
    for (const f of b.footprints || []) {
      const R = f.ramp;
      if (R?.stairs) grid.addRun({ id: `${b.def.id ?? b.type}:stair`, pts: [[R.bx, R.bz], [R.ax, R.az]], w: R.w, align: true });
    }
    const rl = roadRampLine(b.def);
    if (rl) grid.addRamp(rl);
  }
  // 5b''. `noWalk` areas (M3: the foot of the dam's face): nobody walks, wades, swims or is sent there; before the
  // visual nav pass, so its keep-the-ways-open rules never count on them
  if (due()) yield;
  stampNoWalk(grid, mission.noWalk);
  // 5b'''. stair flights (world/stairs.js): the dam stairs, the access platform stairs and the stair links — the sim
  // walks their nosing line (grid.surfaceY), the view puts the feet on their treads (art/stair-gait.js). Attached after
  // every nav stamp above, which knows nothing of them.
  world.stairs = grid.flights = buildStairField(built, grid, links);
  stampSolidFlights(grid, grid.flights);
  mission.script?.navigation?.(grid);
  if (due()) yield;

  // 5c. placement rule (e): what the visuals occupy outside their gameplay footprints blocks walking (browser)
  let visNavOff = null, deckLanes = null;
  if (meshes) {
    const vn = yield* stampVisualNavG(world, built, missionWayPoints(mission, interactables));
    visNavOff = vn.off; deckLanes = vn.lanes;
    if (vn.cells) libLog.push(`visual nav: ${vn.cells} cells blocked (${vn.structures} structures${vn.relaxed ? `, ${vn.relaxed} relaxed to keep ways open` : ''})`);
    const fl = yield* stampFlatBaseG(world, built, [...interactables, ...(world.switchStations || []).map((st) => ({ object3d: st.vis?.group }))]);
    if (fl) libLog.push(`levelled: ${fl} cells under prop bases`);
    const ov = yield* stampOverheadG(world, built);
    if (ov.off) { const a = visNavOff; visNavOff = () => { a?.(); ov.off(); }; }
    if (ov.cells) libLog.push(`overhead: ${ov.cells} cells (${ov.structures} structures)`);
  }

  // 6. mission registries (consumed by AI alarm/brain, abilities, objectives)
  if (due()) yield;
  registerMission(world, mission, structures);
  // 6b. set-piece mechanics + data triggers + alarm-fail scripts (M4-M21, src/missions/setpieces.js)
  world.structures = structures;
  installSetpieces(world, mission, { meshes });
  if (due()) yield;

  // 6c. linear structures (walls, fences, wire, rails) that end on a map edge carry on over the scenery apron instead
  // of stopping on the boundary line; visual only, the nav grid keeps the mission's runs (world/edge-extend.js)
  const edgeRuns = realTerrain && mission.apron?.extend !== false
    ? edgeStructureRuns(mission.structures, grid.width, grid.depth, (mission.apron?.width ?? CONFIG.apron.width) + 12,
      { railReach: true, tracks: (mission.vehicles || []).filter((v) => Array.isArray(v.track) && v.vehicleType !== 'cable_car').map((v) => v.track) }) : [];
  const drapedEdges = [];
  const drapeKit = o => o?.userData?.drape ? o : o?.children?.find(c => c.userData?.drape);
  if (edgeRuns.length) {
    const g = new THREE.Group();
    g.name = 'props:edgeRuns';
    for (const r of edgeRuns) {
      if (due()) yield;
      const { type, segments, visualRuns, placementDropped, visualWalkways, walkways, ...params } = r.def;
      try {
        const o = buildProp(type, { ...params, id: r.id, points: r.points }, ctx).object3d;
        const edgeKit = drapeKit(o);
        if (edgeKit) drapedEdges.push(edgeKit);
        o.userData.edgeRunOf = r.def.id ?? null; // (a mission's art pass that draws a run on itself can find and hide it)
        g.add(o);
      } catch (e) { console.warn('[map-builder] edge run', r.id, e); }
    }
    propsRoot.add(g);
  }
  // 6d. a street of flat-roofed houses ending flush on a map edge (M12 house_e1..e3) carries on as a town past it
  const edgeHouses = realTerrain && mission.apron?.extend !== false
    ? edgeBuildingRows(mission.structures, grid.width, grid.depth, { library: (s) => libraryHinted(s.type, s) }) : [];
  if (edgeHouses.length && meshes) {
    const m = buildEdgeBuildings(edgeHouses);
    if (m) propsRoot.add(m);
  }
  if (due()) yield;
  // 7. ground + water from the finished grid
  let terrain = null, unwire = null, pavedGroundY = null, wire = null;
  if (meshes) {
    // point trees only: a forest AREA (tree type + `points`, e.g. M4/M21 'forest' footprints) has no x/z of its own
    const trees = realTerrain ? built.filter((b) => TREE_TYPES.includes(b.type) && Number.isFinite(b.def?.x) && Number.isFinite(b.def?.z)).map((b) => b.def) : [];
    // forest AREAS are drawn too (art/terrain/forest-fill.js): a seeded wood inside the polygon, footprint unchanged
    const forests = realTerrain ? built.filter((b) => TREE_TYPES.includes(b.type) && Array.isArray(b.def?.points)).map((b) => b.def) : [];
    // real terrain: the water system (src/art/water) owns the surface → buildTerrain returns water: null
    // placeholder ground takes the mission's `groundPalette` (e.g. 'frost', M19 §2.4); real terrain keeps the theater
    terrain = yield* buildTerrainG(grid, realTerrain ? theater : (mission.groundPalette || theater), realTerrain ? { renderer: opts.renderer, mission, trees, forests, ownWater: true, roads, gate: terrainGate || undefined,
      edgeLines: [...edgeRuns.map((r) => ({ points: r.points, hw: (r.def.width ?? 0.5) / 2 + 0.6, rail: r.def.type === 'rail_track' })), ...edgeBuildingFlatLines(edgeHouses)] } : {});
    world.scene?.add(terrain.ground);
    if (terrain.water) world.scene?.add(terrain.water);
    if (due()) yield;
    wire = buildMissionWire(propsRoot, { terrain, theater, mission, world, renderer: opts.renderer, material: dressingMaterial, night: theater === 'night' || !!mission.lighting?.night,
      rails: railBeds(mission) }); // (the drawn tracks: a wire's knife-rest trestles keep their feet off the ballast)
    // the cuttable fences' posts, as drawn: the cutters keep a hole clear of them (abilities/sapper.js planHole)
    world.fencePosts = wire?.posts?.length ? wire.posts : null;
    world.scene?.add(propsRoot);
    if (due()) yield;
    if (realTerrain) {
      // top-facing snow on props (shared uniform: cached materials reused by a later non-snow mission get 0)
      const snowAmt = theater === 'snow' ? 1 : (mission.lighting?.snow ?? 0);
      if (snowAmt > 0) coverPropsWithSnow(propsRoot, snowAmt); else setPropSnow(0);
      world.groundY = terrain.groundY; // entity meshes follow the undulating ground (Entity.syncTransform)
      // step 3p: sidewalks, raised quays and platforms lift the walkers standing on them
      if (roadNet.roads.some((r) => r.kerb) || roadNet.areas.some((a) => a.raise > 0 || a.kerb)) {
        const baseY = terrain.groundY;
        pavedGroundY = (x, z) => baseY(x, z) + roads.raiseAt(x, z);
        world.groundY = pavedGroundY;
      }
      unwire = wireTrailRecords(world.events, terrain);
    }
  }
  world.terrain = terrain;
  world.structures = structures;
  // library buildings: repeats → instanced batches, bridge decks → visual ground height, piers → water obstacles
  const libBuilt = built.filter((b) => b.library);
  // placement rule (e): feet stand on the low surfaces of the visuals (steps, ramps, porch boards, snow skirts)
  const SURF_CELL = 0.2, surf = meshes ? new Map() : null;
  if (surf) {
    for (const b of built) {
      if (!b.object3d || TREE_TYPES.includes(b.type) || LINEAR_PROPS.includes(b.type) || b.def.clip === false) continue;
      yield* lowSurfacesG(b.object3d, { maxY: 0.8, cell: SURF_CELL }, surf); // (up to a door sill: the top step of a porch)
    }
    if (surf.size) libLog.push(`low surfaces: ${surf.size} samples`);
    const cs = yield* stampCrawlStepsG(world, built, terrain?.groundY ? (x, z) => terrain.groundY(x, z) : null);
    if (cs.off) { const a = visNavOff; visNavOff = () => { a?.(); cs.off(); }; }
    if (cs.cells) libLog.push(`crawl steps: ${cs.cells} cells (the sides of steps, porches, plinths: a crawler goes round)`);
  }
  // deck landings: the way on / off a bridge or dam follows its abutment's top (up to 2 m on this flat ground)
  const laneSurf = meshes && deckLanes?.size ? new Map() : null;
  if (laneSurf) for (const b of built) {
    const cat = placeCat(b.def);
    if (b.object3d && (cat === 'bridge' || cat === 'pier')) yield* lowSurfacesG(b.object3d, { maxY: 2.0, cell: SURF_CELL, flat: 0.8 }, laneSurf);
  }
  let deckGroundY = null, lyingGroundY = null, coneGroundY = null, addLowSurfaceSamples = null;
  if (decks.length || surf?.size || laneSurf?.size || world.surfaces?.length) {
    const base = world.groundY;
    const wetAt = (x, z) => { const t = grid.terrainAt?.(x, z); return t === T.WATER || t === T.SHALLOW; };
    // Clamped border test for vision cones (pastEdge rays running onto the off-map coastal/fjord apron inherit the edge's water code)
    const wetAtCone = (x, z) => {
      const i = Math.max(0, Math.min(grid.cols - 1, Math.floor(x / grid.cell)));
      const j = Math.max(0, Math.min(grid.rows - 1, Math.floor(z / grid.cell)));
      const t = grid.terrain[grid.idx(i, j)];
      return t === T.WATER || t === T.SHALLOW;
    };
    // numeric sample keys (the feet ring looks up ~20 samples per call)
    const numKeys = (m) => { if (!m?.size) return null; const o = new Map(); for (const [k, v] of m) { const c = k.indexOf(','); o.set(+k.slice(0, c) * 131072 + +k.slice(c + 1), v); } return o; };
    const surfN = numKeys(surf) || new Map(), laneN = numKeys(laneSurf);
    const onDeckCell = (px, pz) => { const i = Math.floor(px / grid.cell), j = Math.floor(pz / grid.cell); return grid.inBounds(i, j) && grid.bridge[grid.idx(i, j)]; };
    // Max vertical rise a low-surface / landing sample may add above the current elevation tier's floor:
    // prevents lifted-plateau samples (e.g. M5 y=16, M21 y=13, E7 y=30 in surfN) from ever leaking onto e=0 cells.
    const SURF_TIER_MAX = 0.9, LANE_TIER_MAX = 2.1;
    // which 1 m squares (SURF_K × SURF_K sample cells) hold any low-surface sample: the feet ring of a man (or a chunk of
    // debris) out in the open, with no low surface and no deck within a stride, finds none — its answer is the ground
    // itself, without the ring's ~33 look-ups (it runs for every man every frame, and every flying chunk every tick)
    const SURF_K = 5, coarse = new Set();
    // (and the highest sample in each of those squares: groundBelowDeckMax's bound)
    const coarseMax = new Map();
    for (const m of [surf, laneSurf]) if (m) for (const [k, v] of m) {
      const c = k.indexOf(','), q = Math.floor(+k.slice(0, c) / SURF_K) * 1048576 + Math.floor(+k.slice(c + 1) / SURF_K);
      coarse.add(q);
      const was = coarseMax.get(q);
      if (was === undefined || v > was) coarseMax.set(q, v);
    }
    addLowSurfaceSamples = (m) => {
      if (!m?.size) return;
      for (const [k, v] of m) {
        const c = k.indexOf(','), si = +k.slice(0, c), sj = +k.slice(c + 1);
        const nk = si * 131072 + sj;
        const prev = surfN.get(nk);
        if (prev === undefined || v > prev) surfN.set(nk, v);
        const q = Math.floor(si / SURF_K) * 1048576 + Math.floor(sj / SURF_K);
        coarse.add(q);
        const was = coarseMax.get(q);
        if (was === undefined || v > was) coarseMax.set(q, v);
      }
    };
    const ringEmpty = (x, z) => {
      const R = STRIDE_R; // (every sample of FOOT_OFFS lies within ±STRIDE_R of the centre on each axis)
      const ci0 = Math.floor(Math.floor((x - R) / SURF_CELL) / SURF_K), ci1 = Math.floor(Math.floor((x + R) / SURF_CELL) / SURF_K);
      const cj0 = Math.floor(Math.floor((z - R) / SURF_CELL) / SURF_K), cj1 = Math.floor(Math.floor((z + R) / SURF_CELL) / SURF_K);
      for (let ci = ci0; ci <= ci1; ci++) for (let cj = cj0; cj <= cj1; cj++) if (coarse.has(ci * 1048576 + cj)) return false;
      if (decks.length || world.surfaces?.length) { // (a deck / span edge beside him: its cells on the grid's bridge layer)
        const i0 = Math.floor((x - R) / grid.cell), i1 = Math.floor((x + R) / grid.cell), j0 = Math.floor((z - R) / grid.cell), j1 = Math.floor((z + R) / grid.cell);
        for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) if (grid.inBounds(i, j) && grid.bridge[grid.idx(i, j)]) return false;
      }
      return true;
    };
    // over a raised walk (a dam crest, stair treads, a tower deck: grid elev > 0) the grid height already is the
    // surface the feet stand on; the low surfaces / relief below it only count where they rise above it.
    // A library deck lifted onto a raised plateau (d._liftedY > 0, e.g. M5 top_deck) reports heightAt relative to the
    // plateau already, so do not subtract `e` a second time.
    deckGroundY = (x, z) => {
      const e = grid.elevAt(x, z), y = groundBelowDeck(x, z);
      if (e > 0.05 && onBridgeCell(grid, x, z)) {
        for (const d of decks) if (d._liftedY > 0.5 && d.heightAt(x, z) != null) return y;
      }
      return e > 0.05 ? Math.max(0, y - e) : y;
    };
    // a man lying there (art/corpse-ground.js): the surface right under the point — no feet ring stepping up onto a
    // kerb, a plinth or a crate top 0.36 m away, and a low surface only inside its edge (its 0.2 m cells reach past the
    // drawn edge: a corpse put down against a crate stack was lifted 0.3 m towards its top)
    lyingGroundY = (x, z) => {
      const e = grid.elevAt(x, z);
      let g = null, onDeck = false, liftedDeck = false;
      if (onBridgeCell(grid, x, z)) {
        for (const d of decks) { const h = d.heightAt(x, z); if (h != null) { g = h; liftedDeck = d._liftedY > 0.5; break; } }
        if (g == null) for (const q of world.surfaces || []) { const h = q.heightAt(x, z); if (h != null) { g = h; break; } }
        onDeck = g != null;
      }
      if (g == null) g = typeof base === 'function' ? base.call(world, x, z) : 0;
      if (surfN && !liftedDeck) {
        const floorY = onDeck ? g : (e > 0.05 ? e + g : g);
        const maxLift = onDeck ? STEP_MAX : SURF_TIER_MAX;
        const i = Math.floor(x / SURF_CELL), j = Math.floor(z / SURF_CELL), v = surfN.get(i * 131072 + j);
        if (v !== undefined && v > floorY && v - floorY <= maxLift
          && surfN.has((i + 1) * 131072 + j) && surfN.has((i - 1) * 131072 + j) && surfN.has(i * 131072 + j + 1) && surfN.has(i * 131072 + j - 1)) g = v;
      }
      return e > 0.05 && !liftedDeck ? Math.max(0, g - e) : g;
    };
    // Vision-cone drape surface (render/vision-cone.js): exact surface right under (x, z), relative to grid.elevAt —
    // no walkers' 0.36 m feet ring climbing crates/barrels/bollards/walls, no non-walkable prop tops (block !== 0),
    // no cross-elevation sample bleed, no negative road-layer dip (e.g. M15 -0.028 under +0.035 pavement offset),
    // and water cells (including pastEdge off-map coastal apron) clamped to the water surface instead of the seabed.
    const coneBase = pavedGroundY && terrain?.groundY
      ? (x, z) => terrain.groundY(x, z) + Math.max(0, roads.raiseAt(x, z))
      : (typeof base === 'function' ? (x, z) => base.call(world, x, z) : () => 0);
    coneGroundY = (x, z) => {
      const e = grid.elevAt(x, z);
      if (onBridgeCell(grid, x, z)) {
        let dh = null, lifted = false;
        for (const d of decks) { const h = d.heightAt(x, z); if (h != null) { dh = h; lifted = d._liftedY > 0.5; break; } }
        if (dh == null) for (const q of world.surfaces || []) { const h = q.heightAt(x, z); if (h != null) { dh = h; break; } }
        if (dh != null) {
          // Walkable snow caps / plank overlays on deck cells (block === 0 only; never lifts onto crates/barrels/bollards)
          if (surfN && !lifted && grid.blockAt(x, z) === 0) {
            const si = Math.floor(x / SURF_CELL), sj = Math.floor(z / SURF_CELL), v = surfN.get(si * 131072 + sj);
            if (v !== undefined && v > dh && v - dh <= STEP_MAX
              && surfN.has((si + 1) * 131072 + sj) && surfN.has((si - 1) * 131072 + sj) && surfN.has(si * 131072 + sj + 1) && surfN.has(si * 131072 + sj - 1)) dh = v;
          }
          return lifted ? dh : (e > 0.05 ? Math.max(0, dh - e) : dh);
        }
      }
      let g = coneBase(x, z);
      if (e <= 0.05 && wetAtCone(x, z)) {
        const wl = typeof world.waterLevelAt === 'function' ? world.waterLevelAt(x, z) : null;
        const wFloor = wl != null ? wl : WATER_LEVEL;
        if (g < wFloor) g = wFloor;
        return g;
      }
      if ((surfN || laneN) && grid.blockAt(x, z) === 0) {
        const floorY = e > 0.05 ? e + g : g;
        const si = Math.floor(x / SURF_CELL), sj = Math.floor(z / SURF_CELL), key = si * 131072 + sj;
        const onLane = laneN && deckLanes.has(grid.idx(Math.floor(x / grid.cell), Math.floor(z / grid.cell)));
        if (onLane && laneN.has(key)) {
          const v = laneN.get(key);
          if (v > floorY && v - floorY <= LANE_TIER_MAX) return e > 0.05 ? Math.max(0, v - e) : v;
        }
        if (surfN) {
          const v = surfN.get(key);
          if (v !== undefined && v > floorY && v - floorY <= SURF_TIER_MAX
            && surfN.has((si + 1) * 131072 + sj) && surfN.has((si - 1) * 131072 + sj) && surfN.has(si * 131072 + sj + 1) && surfN.has(si * 131072 + sj - 1)) {
            // The same stamp includes the sloping sides of bunker skirts.
            // Follow kerbs, but don't pull the cone up a prop then drop it
            // an entire tier when the next sample exceeds SURF_TIER_MAX.
            // Decks, roads, ramps and actual terrain keep their full relief.
            const skin = Math.min(v, floorY + 0.10);
            return e > 0.05 ? Math.max(0, skin - e) : skin;
          }
        }
      }
      return e > 0.05 ? Math.max(0, g - e) : g;
    };
    const groundBelowDeck = (x, z) => {
      // on a deck (a bridge, a dam crest, a lowered drawbridge span: world.surfaces[i].heightAt → y or null) the
      // feet stand on it, and still step onto a kerb or a sill on it (the ring below)
      let g = null, onDeck = false;
      if (onBridgeCell(grid, x, z)) {
        for (const d of decks) { const h = d.heightAt(x, z); if (h != null) { g = h; break; } }
        if (g == null) for (const s of world.surfaces || []) { const h = s.heightAt(x, z); if (h != null) { g = h; break; } }
        onDeck = g != null;
      }
      if (g == null) g = typeof base === 'function' ? base.call(world, x, z) : 0;
      if (!onDeck && ringEmpty(x, z)) return g; // (nothing within a stride: the ring below would find nothing)
      // the highest low surface under the feet (centre ± FOOT_R): a boot steps up onto a kerb, plinth or snow
      // skirt instead of pushing into its side while the body's centre is still below
      let sy, dry = null;
      const movable = world.surfaces?.length ? world.surfaces : null;
      // (indexed loops, no destructuring iterator: this runs for every man, every frame — the same steps in the same
      // order as `for (const [dx, dz, drop] of FOOT_OFFS)`, without its garbage)
      for (let f = 0; f < FOOT_OFFS.length; f++) {
        const off = FOOT_OFFS[f], dx = off[0], dz = off[1], drop = off[2];
        const px = x + dx, pz = z + dz, key = Math.floor(px / SURF_CELL) * 131072 + Math.floor(pz / SURF_CELL);
        const onLane = laneN && (onDeck || deckLanes.has(grid.idx(Math.floor(px / grid.cell), Math.floor(pz / grid.cell))));
        const v0 = onLane && laneN.has(key) ? laneN.get(key) : surfN ? surfN.get(key) : undefined;
        // (on a deck: only what rises above the deck counts, STEP_MAX at most: not the bank below or a parapet)
        const v = v0 === undefined || (onDeck && (v0 < g || v0 - g > STEP_MAX)) ? undefined : v0 - lipDrop(v0 - g, drop);
        if (v !== undefined && (sy === undefined || v > sy)) sy = v;
        // a deck / span edge beside a dry walker (a drawbridge end, a bridge's side): a step, not a roof overhead
        if (!onDeck && (dx || dz) && (decks.length || movable) && onDeckCell(px, pz)) {
          for (let L = 0; L < 2; L++) {
            const list = L ? movable : decks;
            if (!list) continue;
            for (let q = 0; q < list.length; q++) {
              const h = list[q].heightAt(px, pz);
              if (h == null || h - g > STEP_MAX) continue;
              const hv = h - lipDrop(h - g, drop);
              if (hv > g && (sy === undefined || hv > sy) && (dry ??= !wetAt(x, z))) sy = hv;
            }
          }
        }
      }
      return sy !== undefined && sy > g ? sy : g;
    };
    /**
     * Bounds of groundBelowDeck(x, z) without the feet ring, into `out` ([low, high]): off a deck the answer is the ground
     * itself or a ring sample / deck edge above it (never below the ground), a sample at most the highest one in its 1 m
     * square (a stride's lip drop only lowers it), a deck edge at most STEP_MAX over the ground. On a deck cell: no
     * bounds (−∞, ∞). (The head room stamp asks them first: most cells are decided without the ring's ~33 look-ups.)
     */
    const groundBelowDeckBounds = (x, z, out) => {
      if (onBridgeCell(grid, x, z)) { out[0] = -Infinity; out[1] = Infinity; return out; }
      const g = typeof base === 'function' ? base.call(world, x, z) : 0;
      const R = STRIDE_R; // (the same squares and cells as ringEmpty)
      const ci0 = Math.floor(Math.floor((x - R) / SURF_CELL) / SURF_K), ci1 = Math.floor(Math.floor((x + R) / SURF_CELL) / SURF_K);
      const cj0 = Math.floor(Math.floor((z - R) / SURF_CELL) / SURF_K), cj1 = Math.floor(Math.floor((z + R) / SURF_CELL) / SURF_K);
      let ub = g;
      for (let ci = ci0; ci <= ci1; ci++) for (let cj = cj0; cj <= cj1; cj++) { const v = coarseMax.get(ci * 1048576 + cj); if (v !== undefined && v > ub) ub = v; }
      if (decks.length || world.surfaces?.length) {
        const i0 = Math.floor((x - R) / grid.cell), i1 = Math.floor((x + R) / grid.cell), j0 = Math.floor((z - R) / grid.cell), j1 = Math.floor((z + R) / grid.cell);
        for (let i = i0; i <= i1 && ub < g + STEP_MAX; i++) for (let j = j0; j <= j1; j++) if (grid.inBounds(i, j) && grid.bridge[grid.idx(i, j)]) { ub = Math.max(ub, g + STEP_MAX); break; }
      }
      out[0] = g; out[1] = ub;
      return out;
    };
    /** deckGroundY's bounds (world.groundYBounds while world.groundY is deckGroundY): see groundBelowDeckBounds. */
    const deckGroundYBounds = (x, z, out) => {
      const e = grid.elevAt(x, z);
      groundBelowDeckBounds(x, z, out);
      if (e > 0.05) { out[0] = Math.max(0, out[0] - e); out[1] = Math.max(0, out[1] - e); }
      return out;
    };
    deckGroundYBounds.of = deckGroundY;
    world.groundY = deckGroundY;
    world.groundYBounds = deckGroundYBounds;
    world.lyingY = lyingGroundY;
    world.coneGroundY = coneGroundY;
    // modelled plank / snow-cap height (deck_top is the bare structure): measured once the meshes are in
    if (meshes) {
      for (const d of decks) {
        const b = libBuilt.find((q) => q.library.object3d === d.root);
        // once its meshes are in: library.ready (every LOD that will ever attach has) and, on a sliced build, the gate
        // (the attaches it held); in slices there (engine/slice.js). Measured once: a deck its probes miss then (M4's
        // and M7's piers) has nothing to give later — the free 1 s timer that tried 5 more times during play is gone
        // (it could only ever land mid-game); before play either way (lateGameplay → handle.gameplayReady)
        const cal = after(b?.library.ready).then(() => (gone ? null : !gate ? calibrateDeck(d, THREE) : runSliced(calibrateDeckG(d, THREE)))).then(() => {}, () => {});
        early.push(cal);
        lateGameplay.push(cal);
      }
    }
  }
  // placement rule (e) bodies: standing visuals over any walking surface (after the deck-aware ground is known)
  const stampBodies = function* stampBodies(list = built) {
    if (due()) yield;
    const pieces = yield* clearancePieces(grid), hr = stampHeadroom(world, built);
    // (never at the price of a way between the mission's points: a lane under low eaves stays a lane)
    if (hr.cells) {
      const st = { key: 'headroom', levels: [new Set(grid._navStamps.get('headroom') || []), new Set()], soft: true };
      const ways = groundWays(grid, built, [...(world.structureDoors?.values?.() || []), ...(grid.links || []).flatMap((l) => [[l.a.x, l.a.z], [l.b.x, l.b.z]]), ...rampEnds(grid), ...missionWayPoints(mission, interactables)]);
      if (yield* keepWaysG(grid, pieces, ways.map(([x, z]) => { const c = grid.worldToCell(x, z); return [c.i, c.j]; }), [st])) libLog.push(`head room: ${st.lv.size} cells opened (a way under low eaves)`);
    }
    if (hr.off) { const a = visNavOff; visNavOff = () => { a?.(); hr.off(); }; }
    if (hr.cells) libLog.push(`head room: ${hr.cells} cells under low eaves blocked`);
    if (due()) yield;
    const t0 = performance.now(), st = yield* stampStandingG(world, list);
    if (st.off) { const a = visNavOff; visNavOff = () => { a?.(); st.off(); }; }
    if (st.cells) libLog.push(`standing visuals: ${st.cells} quarter cells (${Math.round(performance.now() - t0)} ms)`);
    const spawns = [...(mission.enemies || []), ...(mission.commandos || [])].filter((u) => u.x != null).map((u) => [u.x, u.z]);
    if (due()) yield;
    const wc = stampWalkClearance(world, [...navKeepPoints(world, built), ...spawns]);
    if (wc) libLog.push(`raised walks: ${wc} cells beside stakes / railings blocked`);
  };
  // the massifs' plumb faces where they meet built work (`abut`, M3's dam stairs): exact, for a rifle held out over a cell
  // that is half rock (world/rock-faces.js)
  world.rockFaces = rockFacesOf(built.map((b) => b.def));
  // (body clearance, below: the ground under each solid; restampBodySolidsG measures again with it)
  const unseatTrack = realTerrain ? mountWinterRailDisplay(world, mission, terrain) : null;
  const solidGround = meshes && terrain?.groundY ? (x, z) => terrain.groundY(x, z) : null;
  if (meshes) {
    yield* stampBodies(wire?.standing ? [...built, wire.standing] : built);
    // body clearance: solid props men never cross (world/body-clearance.js), again once library meshes are in, and
    // once more when the static vehicles' library models are (Game.loadMission → handle.restampBodySolidsG)
    const bs = yield* stampBodySolidsG(world, built, solidGround);
    if (bs.off) { const a = visNavOff; visNavOff = () => { a?.(); bs.off(); }; }
    libLog.push(`body solids: ${bs.count}`);
    if (built.some((b) => b.library && BODY_SOLID_CATS.has(categoryOf(b.type, b.def)))) {
      early.push(after(Promise.all(built.filter((b) => b.library).map((b) => b.library.ready))).then(() => { if (!gone) stampBodySolids(world, built, solidGround); }, () => {}));
    }
  } else {
    // grid only: the procedural solids (a boulder row's rock, a ruined tower's and wall's masonry: art/boulder-row.js,
    // art/ruin-tower.js) at body height from their own shapes, as stampStanding and stampBodySolids measure them on the
    // drawn meshes — a body (a crawler's head, hands and knees) keeps off the solid itself, not just off its cells
    const procs = built.map((b) => (b.owner != null ? { b, S: procSolids(b.def) } : null)).filter((q) => q?.S?.polys.length);
    for (const { b, S } of procs) grid.solidStamp(`solid:${b.owner}`, polySolidCells(S.polys, grid.cell / 2));
    const solids = procs.filter(({ b }) => Array.isArray(b.def.boulders) || b.def.solidOutline);
    if (solids.length) setStaticSolids(world, solids.flatMap(({ b, S }) => polySolidRects(S.polys, S.top).map((R) => ({ owner: b.owner, R }))));
  }
  // repeats → instanced batches, only now: every visual measurement above (low surfaces under the feet, standing
  // visuals, head room) reads the repeats' own meshes, which the batch disposes (clip-2: M3 cabins' porch boards)
  if (due()) yield;
  const batches = meshes ? batchLibraryRepeats(libBuilt, propsRoot, libLog, theater === 'snow') : [];
  world.waterObstacles = libraryWaterObstacles(libBuilt);
  const doors = wireLibraryDoors(world, libBuilt);
  world.buildingLog = libLog;
  if (libLog.length) console.info(`[map-builder] ${mission.id}: ${libBuilt.length} library buildings\n  ${libLog.join('\n  ')}`);
  const libReady = Promise.all([...libBuilt.map((b) => b.library.ready), ...batches]).then(() => undefined);
  // the nav stamps follow the visuals: a library building whose meshes were still loading when the map was built (a
  // slow machine, a preload past its budget) stamped nothing, so every visual stamp is measured again once all are in
  // (no mesh yet, or no finest level of detail yet: the stamps measure LOD0)
  const meshless = meshes ? libBuilt.filter((b) => { if (b.batched) return false; let n = 0, l0 = false; b.object3d?.traverse((o) => { if (o.isMesh) n++; if (o.name === 'lod0') l0 = true; }); return !n || !l0; }) : [];
  if (meshless.length) {
    libLog.push(`${meshless.length} library buildings still loading: visual nav stamps again when they are in`);
    lateGameplay.push(after(libReady).then(() => {
      // (only those: the others keep their stamps; a batched repeat is drawn by its batch, its stamps stay)
      const late = meshless.filter((b) => !b.batched);
      if (gone || !late.length) return;
      for (const b of late) { grid.navStamp(`vis:${b.owner}`, []); grid.navStamp(`low:${b.owner}`, []); grid.hullStamp(`hull:${b.owner}`, []); }
      grid.navStamp('headroom', []); grid.navStamp('walk:clear', []);
      stampVisualNav(world, late, missionWayPoints(mission, interactables));
      stampOverhead(world, late);
      runSync(stampBodies(late));
      grid.version++;
    }, () => {}));
  }
  // 8. water (real terrain only): built once the carved ground is ready — the bed capture renders it from above
  let water = null, fallbackWater = null, gone = false, windFx, life, damWater, lifeReady = false, pavement = null, unbindRails, furniture = null, streetLights = null;
  let damPrepared; // the dam's water built ahead of the first frame (handle.prepareG), which adds it to the scene
  // 7a. ground-hugging kit authored as heights over y = 0 (art/kit-terrain.js craters: `userData.drape`) laid on the
  // finished ground (the terrain's heights are final once it is ready). Visual only: gameplay measures none of the kit
  // (engine/gameplay-geometry.js) — the ground the units stand on already has the crater's relief in it (the terrain
  // handle's groundY + art/crater-shape.js craterReliefField: the very profile drawn here), whenever this runs
  const drapeKitNow = () => {
    if (gone || !realTerrain || typeof terrain?.surfaceAt !== 'function') return;
    for (const edge of drapedEdges) drapeOnGround(edge, (x, z) => terrain.surfaceAt(x, z));
    for (const b of built) {
      const k = drapeKit(b.object3d);
      if (k) drapeOnGround(k, (x, z) => terrain.surfaceAt(x, z));
    }
  };
  // 7b. step 3p pavement meshes on the finished (carved, flattened) ground: hard roads, sidewalks, kerbs, quays
  const buildPavementNow = () => {
    if (gone || !realTerrain || !terrain) return;
    try {
      const inner = terrain.terrain;
      if (theater === 'snow') unbindRails = stampRails(propsRoot,inner,grid);
      pavement = buildPavement(roadNet, {
        heightAt: terrain.heightAt, theater, quality: terrain.quality,
        trail: inner?.trails?.rtDef ? { texture: inner.trails.rtDef.texture, width: grid.width, depth: grid.depth } : null,
        weather: mission.weather?.rain ? { wet: 0.85 } : null,
      });
      pavement.quality = terrain.quality;
      if (pavement.group.children.length) world.scene?.add(pavement.group);
    } catch (e) { console.error('[pavement] build failed', e); pavement = null; }
    try {
      const groundAt = (x, z) => (typeof world.groundY === 'function' ? world.groundY.call(world, x, z) : 0);
      const poles = [...structures.values()].filter((q) => q.type === 'telegraph_pole' && q.def.wireTo !== undefined);
      // telegraph lines that end on a map edge run on over the apron (visual poles + wires, world/edge-extend.js)
      let furnVis = furn;
      if (mission.apron?.extend !== false) {
        const len = (mission.apron?.width ?? CONFIG.apron.width) + 12, lines = [];
        for (const f of roadNet.furniture) {
          if (f.type !== 'telegraph' || !Array.isArray(f.points)) continue;
          for (const e of edgeLineExtensions(f.points, grid.width, grid.depth, len)) {
            // the run's first pole is the line's own end pole: not drawn twice, only its insulators are wired
            for (const l of expandFurniture({ roads: [], furniture: [{ ...f, points: e, block: false }] }).lines) lines.push({ ...l, ghostFirst: true });
          }
        }
        if (lines.length) furnVis = { ...furn, lines: [...furn.lines, ...lines] };
      }
      if (furnVis.items.length || poles.some((q) => q.def.wireTo)) {
        furniture = buildFurniture(furnVis, { groundAt, poles, snow: theater === 'snow' || !!mission.lighting?.snow });
        world.scene?.add(furniture.group);
        if (theater === 'snow' || mission.lighting?.snow) coverPropsWithSnow(furniture.group, theater === 'snow' ? 1 : mission.lighting.snow);
        let night = false;
        try { night = !!resolveLighting(theater, mission.lighting)?.night; } catch { night = theater === 'night'; }
        streetLights = createStreetLights(world.scene, furniture.emitters, { night, preset: terrain.quality, groundAt });
      }
    } catch (e) { console.error('[furniture] build failed', e); furniture = null; }
  };
  // (a slice at a time: art/water.js buildWaterAsync — the same water, its captures read back and its bakes run without
  // one long task)
  const buildWaterNow = async () => {
    if (gone || !realTerrain) return;
    try {
      water = await buildWaterAsync(opts.renderer, world, grid, mission, theater, { module: WaterModule, terrain: terrain?.terrain?.mesh, apron: terrain?.apron, shore: terrain?.shore });
      if (gone) { water?.dispose(); water = null; return; } // (the map went meanwhile)
    } catch (e) {
      console.error('[water] build failed, using the flat placeholder', e);
      water = null;
      fallbackWater = buildMaskedWater(grid, theater, mission);
      if (fallbackWater) world.scene?.add(fallbackWater);
    }
    world.water = water;
  };
  // the trees' branches over open cells (gun arcs): measured on the tree set gameplay uses, the same at every preset
  // (art/terrain/vegetation.js gameplayBranches: 'low' draws fewer, simpler trees — the gun arcs must not change)
  const branchesStamped = Promise.resolve(terrain?.ready).then(async () => {
    if (gone || !meshes || !terrain?.ground) return null;
    // (no trees: the ground, as ever — nothing to measure, an empty stamp)
    const g = (terrain.gameplayBranches ? await terrain.gameplayBranches() : null) ?? { root: terrain.ground, trees: terrain.vegetation?.trees };
    if (gone) { g.dispose?.(); return null; }
    try { return await runSliced(stampTreeBranchesG(world, g.root, g.trees)); } finally { g.dispose?.(); }
  });
  // the water level gameplay reads (the Marine's low decks), from the finished grid — never from the drawn water, which
  // is built later and at no fixed time (art/water.js gameplayWaterLevel)
  world.waterLevelAt = gameplayWaterLevel(world, grid, mission);
  if (!coneGroundY && typeof world.groundY === 'function') {
    const baseCG = pavedGroundY && terrain?.groundY
      ? (x, z) => terrain.groundY(x, z) + Math.max(0, roads.raiseAt(x, z))
      : world.groundY;
    const wetAtCG = (x, z) => {
      const i = Math.max(0, Math.min(grid.cols - 1, Math.floor(x / grid.cell)));
      const j = Math.max(0, Math.min(grid.rows - 1, Math.floor(z / grid.cell)));
      const t = grid.terrain[grid.idx(i, j)];
      return t === T.WATER || t === T.SHALLOW;
    };
    coneGroundY = (x, z) => {
      const e = grid.elevAt(x, z);
      let g = baseCG.call(world, x, z) || 0;
      if (e <= 0.05 && wetAtCG(x, z)) {
        const wl = typeof world.waterLevelAt === 'function' ? world.waterLevelAt(x, z) : null;
        const wFloor = wl != null ? wl : WATER_LEVEL;
        if (g < wFloor) g = wFloor;
      }
      return e > 0.05 ? Math.max(0, g - e) : g;
    };
    world.coneGroundY = coneGroundY;
  }
  const handle = {
    propsRoot, terrain, structures, interactables, links,
    get water() { return water; },
    /**
     * Resolves when what the gameplay world measures on the art is stamped (the trees' branches; the library buildings'
     * stamps are made in the build, on their LOD0 at every preset — those that were still loading again once in; the
     * decks' later calibration tries): Game.loadMission waits for it, however slow the rest — and however slow it is.
     */
    gameplayReady: Promise.all([branchesStamped.catch(() => null), ...lateGameplay]).then(() => undefined),
    /** Resolves when the ground textures, grass, trees and water are built (placeholder / grid-only: at once). */
    ready: Promise.all([branchesStamped.then(drapeKitNow).then(buildPavementNow).then(buildWaterNow).then(() => water?.system.texturesReady), Promise.resolve(terrain?.ready).then(() => terrain?.apronReady), libReady,
      // the dam pool's lace / normal textures (render/dam-water-pool.js): decoded before the first frame draws the pool
      meshes && realTerrain && hasDamWater(structures) ? loadDamPoolTextures() : null]).then(() => { lifeReady = true; }),
    /**
     * Per displayed frame: trails, grass/snow/tree animation, preset follow; water sim + reflections (before render).
     * `draw` false (the view is covered by a menu): the water skips its offscreen passes — the next drawn frame makes
     * them again before it renders, so nothing stale shows.
     */
    frame(dt, camera, draw = true) {
      terrain?.frame?.(dt, camera, world); water?.frame(dt, camera, draw);
      if (pavement && pavement.quality !== terrain?.quality) { pavement.quality = terrain.quality; pavement.setQuality(terrain.quality); }
      setAntiTilingQuality(opts.renderer?.presetName); // kit / building materials: hex tiling on medium and up
      streetLights?.frame(dt, camera); tickBuildings(dt, camera, world.wind ?? null); doors.frame(dt);
      if (windFx === undefined) windFx = opts.meshes === false ? null : createWindFx(world, realTerrain ? opts.renderer : null); // step 4w
      windFx?.frame(dt, camera); wire?.update(dt);
      // step 4f: fish under the water, gulls / crows / ducks (after the water's bed capture: never baked into it)
      if (life === undefined && lifeReady && !gone) life = opts.meshes === false || !realTerrain ? null : createAmbientLife(world, opts.renderer);
      life?.frame(dt, camera);
      world._onVisualFrame?.(dt, camera);
      // water down the M3 dam (render/dam-water.js): built with the life layer, after the water's bed capture
      if (damWater === undefined && lifeReady && !gone) {
        damWater = damPrepared !== undefined ? damPrepared : opts.meshes === false || !realTerrain ? null : createDamWater(world, structures, opts.renderer);
        if (damPrepared !== undefined) damWater?.listen?.(); // (its listener joins here, after the ambient life's: as before)
        damPrepared = undefined;
        if (damWater) world.scene?.add(damWater.group);
      }
      damWater?.frame(dt);
    },
    /**
     * The heavy part of what frame() builds on its first call — the dam's water (render/dam-water.js: ~600 rays through
     * the dam and a flow bake, ~1.7 s on M3) — built now as a sliced job (engine/slice.js; Game.loadMission, before the
     * warm-up frame), under the conditions frame() checks. Nothing joins the scene here: frame() adds it where it always
     * did, after the wind particles and the ambient life it creates first.
     */
    *prepareG() {
      if (damWater !== undefined || damPrepared !== undefined || !lifeReady || gone) return;
      const d = opts.meshes === false || !realTerrain ? null : yield* createDamWaterG(world, structures, opts.renderer, { deferListen: true });
      if (gone) { d?.dispose(); return; }
      damPrepared = d;
    },
    /**
     * The body solids measured again (stampBodySolidsG) on what is drawn now. A prop drawn as a library vehicle
     * (art/static-vehicles.js: M14's parked Opel Blitz, M8's tanker, carts, wagons, wrecks, moored boats) is dressed
     * after the build, its model coming in a few tasks later; the re-stamp above runs when the library buildings are
     * in, which may be before or after it. Game.loadMission calls this at a fixed point, once every static vehicle's
     * model is in, with their owners: their solids are measured again on the drawn models (the rest kept as they are),
     * the same on every load.
     */
    *restampBodySolidsG(owners) {
      if (!meshes || gone || !owners?.size) return 0;
      const list = built.filter((b) => owners.has(b.owner));
      // Stamp exact (m = 0) visual footprint on static vehicle models once their library GLBs load, closing bumper/hull
      // protrusions past the base OBB without adding an inflated clearance ring that narrows adjacent lanes.
      const keep = navKeepPoints(world, built);
      const free = (x, z) => keep.some(([kx, kz, r = 0.9]) => Math.hypot(kx - x, kz - z) < r);
      for (const b of list) {
        if (!b.object3d || b.def.block === 0 || b.def.clip === false || b.def.enterable || b.def.garrison) continue;
        const baseY = Math.round((b.object3d.position.y || 0) * 100) / 100;
        const lifted = baseY > 0.5;
        const elevMismatch = (k) => (lifted ? Math.abs(grid.elev[k] - baseY) > 0.6 : grid.elev[k] > 0);
        const rects = yield* planCellsG(b.object3d, { minY: 0.3, maxY: 1.8, groundY: baseY, cell: 0.25, close: 0 });
        const out = new Set();
        for (const r of rects || []) {
          const x0 = r[0][0], z0 = r[0][1], x1 = r[2][0], z1 = r[2][1];
          const c0 = grid.worldToCell(x0, z0), c1 = grid.worldToCell(x1, z1);
          for (let j = Math.max(0, c0.j); j <= Math.min(grid.rows - 1, c1.j); j++) for (let i = Math.max(0, c0.i); i <= Math.min(grid.cols - 1, c1.i); i++) {
            const c = grid.cellCenter(i, j), k = grid.idx(i, j);
            if (c.x < x0 || c.x > x1 || c.z < z0 || c.z > z1) continue;
            if (grid.block[k] !== B.NONE || grid.bridge[k] || elevMismatch(k) || grid.terrain[k] === T.WATER || free(c.x, c.z)) continue;
            out.add(k);
          }
        }
        grid.navStamp(`vis:${b.owner}`, out);
        grid.hullStamp(`hull:${b.owner}`, out);
      }
      const count = (yield* stampBodySolidsG(world, built, solidGround, owners)).count;
      grid.version++;
      return count;
    },
    /**
     * The standing visuals (placement rule (e): what a body is laid clear of, and the raised walks' clearance beside
     * them) measured again on what a mission's own art drew in place of a structure's placeholder. A mission's visuals
     * (scripts/m21-art.js swapVisual: the castle masonry over the raised levels' placeholder rock) are built as the load
     * ends, after the map's stamps: the hidden rock, bulging a metre past its level, still shoved a body off a screen it
     * lay clear of (M21 e38, into the turret's sight). Game.loadMission calls this with the swapped owners.
     */
    *restampStandingG(owners) {
      if (!meshes || gone || !owners?.size) return 0;
      const list = built.filter((b) => owners.has(b.owner));
      // every rule (e) stamp the build made on their placeholders, made again on the art: what they occupy at body
      // height (the visual nav, step 5c), their overhangs (and the head room under them), their standing visuals, the
      // raised walks' clearance. (M21's SW and SE gatehouses: the kit placeholder's leaves are shut across the arch
      // and its arch roof is low — both gates were closed to walkers in the game while open headless, and Patrol 26
      // went round outside)
      for (const b of list) { grid.navStamp(`vis:${b.owner}`, []); grid.navStamp(`low:${b.owner}`, []); grid.hullStamp(`hull:${b.owner}`, []); grid.overStamp(`over:${b.owner}`, new Map()); }
      const vn = yield* stampVisualNavG(world, list, missionWayPoints(mission, interactables));
      if (vn.off) { const a = visNavOff; visNavOff = () => { a?.(); vn.off(); }; }
      yield* stampOverheadG(world, list);
      // Lifted library decks (e.g. M5 top_deck lifted +16 by script.visuals): mark as plateau-relative (heightAt stays
      // relative to the plateau elevation so deckGroundY / lyingGroundY never double-add or subtract elev)
      for (const d of decks) {
        if (!owners.has(d.owner) || !d.root) continue;
        const by = Math.round((d.root.position.y || 0) * 100) / 100;
        if (by > 0.5) d._liftedY = by;
      }
      // Lifted walkable low surfaces (e.g. M5 top_deck timber planks at y=16.38, lifted porches/steps):
      if (addLowSurfaceSamples) {
        const extraSurf = new Map();
        for (const b of list) {
          if (!b.object3d || TREE_TYPES.includes(b.type) || LINEAR_PROPS.includes(b.type) || b.def.clip === false) continue;
          const by = Math.round((b.object3d.position.y || 0) * 100) / 100;
          if (by > 0.5) yield* lowSurfacesG(b.object3d, { maxY: 0.8, groundY: by, cell: SURF_CELL }, extraSurf);
        }
        addLowSurfaceSamples(extraSurf);
      }
      yield* stampBodySolidsG(world, built, solidGround, owners);
      for (const b of list) grid.solidStamp(`solid:${b.owner}`, []);
      grid.navStamp('walk:clear', []);
      yield* stampBodies(list); // (the head room from every overhang, then the standing visuals and the walk clearance)
      grid.version++;
      return vn.cells;
    },
    get damWater() { return damWater; },
    get windFx() { return windFx; },
    get wire() { return wire; },
    get pavement() { return pavement; },
    get furniture() { return furniture; },
    get streetLights() { return streetLights; },
    get life() { return life; },
    dispose() {
      gone = true;
      visNavOff?.();
      windFx?.dispose(); windFx = null;
      wire?.dispose(); wire = null;
      life?.dispose(); life = null;
      damWater?.dispose(); damWater = null;
      damPrepared?.dispose(); damPrepared = undefined;
      unbindRails?.();
      pavement?.dispose(); pavement = null;
      streetLights?.dispose(); streetLights = null;
      furniture?.dispose(); furniture = null;
      if (world.roads === roads) world.roads = null;
      if (water) { water.dispose(); water = null; if (world.water) world.water = null; }
      if (fallbackWater) { world.scene?.remove(fallbackWater); fallbackWater.geometry.dispose(); fallbackWater.material.dispose(); fallbackWater = null; }
      unseatTrack?.();
      unwire?.();
      doors.dispose();
      for (const b of libBuilt) b.library.dispose(); // this map's library instances only (menu diorama vs mission)
      for (const b of batches) b.then?.((h) => h?.dispose());
      world.waterObstacles = null;
      if (world.groundY === terrain?.groundY || (deckGroundY && world.groundY === deckGroundY) || (pavedGroundY && world.groundY === pavedGroundY)) world.groundY = null;
      if (world.groundYBounds?.of === deckGroundY) world.groundYBounds = null;
      if (lyingGroundY && world.lyingY === lyingGroundY) world.lyingY = null;
      if (coneGroundY && world.coneGroundY === coneGroundY) world.coneGroundY = null;
      world.scene?.remove(propsRoot);
      if (terrain) { world.scene?.remove(terrain.ground); if (terrain.water) world.scene?.remove(terrain.water); terrain.dispose(); }
      propsRoot.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
    },
  };
  return handle;
}

/**
 * Publish the §7.3 mission tables on the world:
 *  - `world.zones` (and `world.alarm.zones` when the alarm was built without them)
 *  - `world.barracks` Map id → {id, x, z, door, pool, alive, squads, jail}  (garrison release, §4.9)
 *  - `world.jails` [{id, x, z, door}]   (§4.10 capture: prisoners are walked to the door)
 *  - `world.triplines`, `world.markers` (demolition markers, e.g. M3 `dam_charge`)
 */
export function registerMission(world, mission, structures) {
  world.zones = mission.zones.map((z) => ({ ...z }));
  if (world.alarm && Array.isArray(world.alarm.zones) && !world.alarm.zones.length && world.zones.length) {
    world.alarm.zones = world.zones.map((z) => ({ onSeen: null, onHeard: null, ...z }));
  }
  const where = (id) => {
    const s = structures.get(id)?.def;
    return s ? { x: s.x ?? 0, z: s.z ?? 0, door: doorPoint(s) } : null;
  };
  world.jails = mission.jails.map((id) => ({ id, ...(where(id) || { x: 0, z: 0, door: null }) }));
  world.barracks = new Map(Object.entries(mission.barracks).map(([id, b]) => [id, {
    id, ...(where(id) || { x: 0, z: 0, door: null }), pool: b.pool, alive: b.pool,
    squads: b.squads.map((s) => ({ ...s, released: false })), jail: mission.jails.includes(id),
  }]));
  world.triplines = mission.triplines.map((t) => ({ ...t, fired: false }));
  world.markers = new Map((mission.markers || []).map((m) => [m.id, { ...m }]));
  // demolition markers (§7.6 M3 `dam_charge`): an explosiveTarget named by a marker (its structure def's
  // `marker`, or a destroy objective's `marker` over it) only falls to a bomb within the marker's `r`
  for (const it of world.interactables || []) {
    if (it.interactKind !== 'explosiveTarget' || it.marker) continue;
    const id = it.params?.structure?.id ?? it.tag;
    const obj = (mission.objectives || []).find((o) => o.marker && (o.targets || []).includes(id));
    const mk = it.params?.structure?.marker ?? obj?.marker ?? null;
    if (mk && world.markers.has(mk)) it.marker = mk;
  }
}

/**
 * Nearest walkable cell centre to (x, z) whose surface height matches `y` (±MAX_STEP-ish 0.6 m), within
 * `maxDist` m; the point itself when it already qualifies; null when none.
 */
export function snapToSurface(grid, x, z, y = 0, maxDist = 2.5) {
  const c = grid.cell, ci = Math.floor(x / c), cj = Math.floor(z / c);
  const ok = (i, j) => grid.inBounds(i, j) && grid.isWalkable(i, j) && Math.abs(grid.elev[grid.idx(i, j)] - y) <= 0.6;
  if (ok(ci, cj)) return { x, z };
  const R = Math.ceil(maxDist / c);
  let best = null, bd = Infinity;
  for (let dj = -R; dj <= R; dj++) for (let di = -R; di <= R; di++) {
    if (!ok(ci + di, cj + dj)) continue;
    const p = grid.cellCenter(ci + di, cj + dj), d = Math.hypot(p.x - x, p.z - z);
    if (d < bd && d <= maxDist) { bd = d; best = p; }
  }
  return best ? { x: best.x, z: best.z } : null;
}

/**
 * Feed a normalized mission's `climbLinks` (GB-only by default) and `ladders` (everyone; `raised`
 * ladders start disabled) into the grid as off-grid links. Link ids: climbLinks 1..n, ladders after.
 * @param {{snap?: boolean, records?: boolean}} [o] snap: move each endpoint onto the nearest walkable
 *   cell at its height (authoring tolerance: wall lines are rasterized); records: return
 *   [{kind, link, def}] instead of the count
 * @returns {number|{kind:string, link:object, def:object}[]} links added
 */
export function addMissionLinks(grid, mission, o = {}) {
  const out = [];
  const end = ([x, z, y]) => {
    const p = o.snap ? snapToSurface(grid, x, z, y ?? 0) || { x, z } : { x, z };
    return { x: p.x, z: p.z, y: y ?? 0 };
  };
  for (const l of mission.climbLinks || []) {
    const link = grid.addLink(LINK.CLIMB, end(l.a), end(l.b), { roles: l.roles ?? ['greenberet'], climbTime: l.climbTime });
    out.push({ kind: LINK.CLIMB, link, def: l });
  }
  for (const l of mission.ladders || []) {
    const walk = l.kind === 'stairs' || l.kind === 'plank' ? l.kind : undefined; // walked, not climbed (world/stairs.js)
    const link = grid.addLink(LINK.LADDER, end([l.x, l.z, l.y ?? 0]), end(l.top), { roles: l.roles ?? null, enabled: !l.raised, walk, heading: l.heading, climbTime: l.climbTime });
    out.push({ kind: LINK.LADDER, link, def: l });
  }
  return o.records ? out : out.length;
}

export default buildMap;
