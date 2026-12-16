/**
 * Vehicles, water craft, planes, trains/trams and fixed-gun emplacements — owned by VEHICLES
 * (docs/ARCHITECTURE.md "Vehicles & emplacements", design-spec §3.2, §3.6, §3.7, §4.2 OCLU, §7.7).
 *
 * - Registry: `VEHICLE_TYPES` (+ `registerVehicleType`) holds every BEL type (M1–M21, §7.7). Missions
 *   spawn by type name; the legacy names of the foundation (`tank`, `armoredcar`, `fuel_truck`, `car`,
 *   `plane`, `halftrack`) are aliases.
 * - Operators (§3.7): land → Driver (spawn `operators` overrides, e.g. the Spy in M17), water craft →
 *   Marine (`diver`), planes → McRae, fixed guns → Driver. Passengers fill the remaining seats (§3.2).
 * - Driving (§3.7 + 2026-10-07 car steering, entities/vehicle-maneuver.js): a land hull never pivots on the spot.
 *   `driveTo` turns toward the point on its turning circle (`def.turnRadius`) — a multi-point turn, forward and
 *   reverse, where there is no room — then drives a straight line at slow/fast speed and stops at the first blocking
 *   cell (checked every tick ahead of the nose, so other vehicles stop it too). Every planned pose is the whole
 *   footprint's. Scripted routes are planned leg by leg round what is in the way. Boats / planes keep the old rule.
 * - Run-over (§3.7 ATROPELLO): at fast speed anyone on foot in the front sensor box dies silently;
 *   at slow speed enemies step aside. Trains kill in their own box and stop for vehicles on the track.
 * - Damage (§3.7 .IMPACTOS, §3.6): bullets count hits vs the type's budget (tanks immune, tanker explodes
 *   from one), explosions per class (grenade / bomb / shell / vehicle / barrel). Wrecks burn 20 s then stay
 *   as B.HIGH obstacles.
 * - Tainted (§3.7, §4.3): an enemy who sees a commando board marks it; see ai/vehicle-ai.js.
 * - Enemy crews are lightweight records (`vehicle.crew`); the vehicle itself is the viewer (it carries a
 *   `vision` from its profile) and ai/vehicle-ai.js drives patrols / standby / firing.
 * @module entities/vehicle
 */

import { turretArc, clampTraverse, liftAt, ownerHeight } from '../world/placement.js';
import * as THREE from 'three';
import { Entity } from './entity.js';
import { CONFIG, KILL } from '../config.js';
import { createVehicleModel, VEHICLE_MODELS } from '../art/vehicles.js';
import { createLibraryVehicleModel, seatSide, vehicleArtContext } from '../art/vehicle-model.js';
import { createKitVehicleModel } from '../art/kit-vehicles.js';
import { createCrewFigures } from '../art/vehicle-crew.js';
import { angleTo, turnTowardsAngle, angleDiff, headingToRotY, hypot2 } from '../core/math.js';
import { runoutGeometry, runoutState, runoutPose, needsGhost, railExtent } from './rail-runout.js';
import { B, T, MAX_STEP } from '../world/grid.js';
import { hullRect, isSolidHull, bodyShape, bodyGap, bodyRectGap, bodyReach } from '../world/body-clearance.js';
import { makeVision } from './enemy.js';
import { Projectile, explode, hitBarrel } from './projectile.js';
import { createVehicleBrain } from '../ai/vehicle-ai.js';
import { arcStep, planManeuverGen, planReachGen, pursuitLegs, headingError, drain } from './vehicle-maneuver.js';
import { canSee as perceptionCanSee } from '../ai/perception.js';
import { inContact, ramGate, applyRamResponse, bumpGate } from '../world/breakables.js';
import { gameplayGeometry } from '../engine/gameplay-geometry.js';

/** Minimum spacing (m) between units stepping out of a hull: per-seat exit offset / occupied-spot test. */
const EXIT_SPACING = 0.9;

const DEG = Math.PI / 180;
/** Furthest (m) a driven hull backs up on its own to make room to turn in place (§3.7 + placement rule d). */
const MAX_BACKUP = 3;
/**
 * A drive order must move the hull at least this far (m) to be taken (§3.7 forbidden cursor) — and a click closer than
 * this to the hull's centre is where it already is: the order is done, it stops there (never "can't get there in a
 * straight line" for a click on the spot the boat has just reached; the M3 film's raft crossing).
 */
const DRIVE_MIN = 0.5;
/** Car-steered hulls (vehicle-maneuver.js): outline margin of a planned pose (m; the move itself is tested with the
 *  smaller MOVE_MARGIN, so a hull following its plan never stops on a sample the plan skipped), maneuver speeds forward / reverse (m/s),
 *  acceleration (m/s²), pause at a change of gear (s), sideways grip in bends (m/s², caps the speed on an arc). */
/** Backing down a scripted leg (`reverse` route points): at most 4.5 m/s, the driver looking over his shoulder. */
const REV_CRUISE = 4.5;
/** Lorry cabs with a bench seat: whoever takes the wheel may get in by the nearer cab door and slide across. */
const BENCH_CABS = new Set(['truck', 'opel_blitz_tanker']);
const POSE_MARGIN = 0.15, MOVE_MARGIN = 0.05, MAN_FWD = 2.6, MAN_REV = 1.8, MAN_ACC = 2.2, GEAR_PAUSE = 0.45, LAT_ACC = 2.6;

/**
 * Who may operate each vehicle kind by default (§3.7). Entries name a commando role, or a guest's
 * id (§3.5 guests are `role:'guest'` commandos identified by `guestId`/tag): McRae, the M10 guest,
 * is the only one who can fly the Ju 52.
 */
export const DEFAULT_OPERATORS = Object.freeze({
  land: ['driver'], boat: ['diver'], plane: ['mcrae'], emplacement: ['driver'], rail: [],
});

/** Does operator list `ops` name `unit` — by role, or (a §3.5 guest) by its guestId / tag? */
export function operatorMatches(ops, unit) {
  if (!unit || !ops) return false;
  if (ops.includes(unit.role)) return true;
  if (unit.role !== 'guest') return false;
  return (unit.guestId != null && ops.includes(unit.guestId)) || (unit.tag != null && ops.includes(unit.tag));
}

/**
 * Vehicle type registry. Fields:
 *  kind: 'land'|'boat'|'plane'|'emplacement'|'rail'; model: art/vehicles.js key (missing → local box);
 *  speed: CONFIG.vehicles speed key ({slow, fast, turn}); hits: bullets to destroy (null = n/a, 0 = immune);
 *  armor: 'none' | 'light' (grenades destroy) | 'heavy' (only bombs and shells); weapons: CONFIG.weapons keys
 *  (first = primary; 'torpedo' = mini-sub tubes); size: [length, width] m (run-over box, occluder, wreck; land vehicles
 *  match the library models' real dimensions — art/vehicle-model.js fits oversize boat / plane / gun visuals instead);
 *  occludes: stamps grid.dynamicBlock (§4.2 OCLU); runover: kills in the front box at fast speed;
 *  tanker: any hit explodes it (§3.6); raft: deflates instead of being destroyed by bullets (§4.3);
 *  fastOnly: single speed (motorcycle); vision: profile when crewed (tank / sdkfz); legacy aliases via `alias`;
 *  seated: open boat whose men sit low on the floor / thwarts — seen in both bands like any open boat's crew, but
 *  their line of sight is a low target's (low cover hides them, §4.2; ai/perception.canSee);
 *  enclosed: a boat whose men sit under a hatch (the mini-sub) — every other boat is OPEN: its men are seen (§4.2);
 *  turnRadius (land): tightest turn of the hull centre, m (entities/vehicle-maneuver.js: wheeled hulls never pivot on
 *  the spot — Opel Blitz ~14 m turning circle, Kübelwagen ~10 m; tracked hulls turn about a braked track);
 *  unmannable: no commando may ever man it (§3.4: the 210 mm mortar and the M21 anti-tank gun [guide]) — a
 *  mission can also set `unmannable: true` on any spawn.
 */
export const VEHICLE_TYPES = {
  // --- water craft (Marine) ---
  raft: { kind: 'boat', model: 'raft', speed: 'raft', hits: null, size: [2.6, 1.3], occludes: false, raft: true, seated: true },
  rowboat: { kind: 'boat', model: 'raft', speed: 'boat', hits: 30, size: [3.6, 1.5], occludes: false, seated: true },
  patrolboat: { kind: 'boat', model: 'patrolboat', speed: 'boat', hits: 60, size: [8, 2.6], occludes: true, weapons: ['mg'], vision: 'mg' },
  minisub: { kind: 'boat', model: 'raft', speed: 'boat', hits: 30, size: [6, 1.4], occludes: false, weapons: ['torpedo'], torpedoes: 2, enclosed: true },
  // --- land (Driver) ---
  truck: { kind: 'land', model: 'truck', speed: 'truck', hits: 30, size: [6.3, 2.4], occludes: true, runover: true, grenadeDestructible: true, turnRadius: 5.6 },
  opel_blitz: { alias: 'truck' },
  opel_blitz_tanker: { kind: 'land', model: 'fuel_truck', speed: 'truck', hits: 1, size: [6.3, 2.4], occludes: true, runover: true, tanker: true, turnRadius: 5.6 },
  fuel_truck: { alias: 'opel_blitz_tanker' },
  kubelwagen: { kind: 'land', model: 'car', speed: 'car', hits: 20, size: [3.8, 1.6], occludes: true, runover: true, turnRadius: 5.0 },
  willys: { kind: 'land', model: 'car', speed: 'car', hits: 30, size: [3.4, 1.6], occludes: true, runover: true, turnRadius: 5.2 },
  horch: { kind: 'land', model: 'car', speed: 'car', hits: 30, size: [4.9, 1.9], occludes: true, runover: true, turnRadius: 6.0 },
  citroen15: { kind: 'land', model: 'car', speed: 'car', hits: 60, size: [4.8, 1.9], occludes: true, runover: true, turnRadius: 6.0 },
  van: { kind: 'land', model: 'truck', speed: 'car', hits: 60, size: [5, 2.1], occludes: true, runover: true, turnRadius: 6.0 },
  car: { kind: 'land', model: 'car', speed: 'car', hits: 60, size: [4.8, 1.9], occludes: true, runover: true, turnRadius: 6.0 },
  motorcycle: { kind: 'land', model: 'motorcycle', speed: 'motorcycle', hits: 20, size: [2.3, 1.7], occludes: false, runover: true, fastOnly: true, turnRadius: 2.6 },
  panzer2: { kind: 'land', model: 'tank', speed: 'tank', hits: 1000, armor: 'light', size: [5, 2.8], occludes: true, runover: true, weapons: ['cannon', 'tankMg'], vision: 'tank', turret: true, turnRadius: 1.5 },
  panzer3: { kind: 'land', model: 'tank', speed: 'tank', hits: 0, armor: 'heavy', size: [5.5, 2.9], occludes: true, runover: true, weapons: ['cannon', 'tankMg'], vision: 'tank', turret: true, turnRadius: 1.6 },
  panzer4: { kind: 'land', model: 'tank', speed: 'tank', hits: 0, armor: 'heavy', size: [6.6, 2.9], occludes: true, runover: true, weapons: ['cannon', 'tankMg'], vision: 'tank', turret: true, turnRadius: 1.7 },
  tank: { alias: 'panzer2' },
  sdkfz: { kind: 'land', model: 'armoredcar', speed: 'halftrack', hits: 500, armor: 'light', size: [5.9, 2.2], occludes: true, runover: true, weapons: ['tankMg'], vision: 'sdkfz', turret: true, turnRadius: 6.5 },
  armoredcar: { alias: 'sdkfz' },
  halftrack: { alias: 'sdkfz' },
  // --- planes (McRae) ---
  autogyro: { kind: 'plane', model: 'plane', speed: 'plane', hits: 30, size: [5, 5], occludes: false },
  ju52: { kind: 'plane', model: 'plane', speed: 'plane', hits: 30, size: [10, 12], occludes: true },
  ju87: { kind: 'plane', model: 'plane', speed: 'plane', hits: 30, size: [8, 11], occludes: true },
  plane: { alias: 'ju52' },
  // --- rail (scheduled, not steerable) ---
  train: { kind: 'rail', model: 'train', speed: 'rail', hits: 0, armor: 'heavy', size: [30, 3.4], occludes: true, rail: true },
  tram: { kind: 'rail', model: 'tram', speed: 'rail', hits: 0, armor: 'heavy', size: [10, 2.6], occludes: true, rail: true },
  // --- fixed guns (one operator; Ctrl+click) ---
  mgNest: { kind: 'emplacement', model: 'mgNest', speed: null, hits: null, size: [2, 2], occludes: false, weapons: ['mg'], vision: 'mg' },
  cannon: { kind: 'emplacement', model: 'cannon', speed: null, hits: null, size: [3, 2], occludes: false, weapons: ['cannon'], vision: 'cannon' },
  // §3.4 / §5 artillery gunner: enemy-only guns, never manned by a commando [guide]
  mortar210: { kind: 'emplacement', model: 'cannon', speed: null, hits: null, size: [3, 3], occludes: false, weapons: ['cannon'], vision: 'cannon', unmannable: true },
  atgunM21: { kind: 'emplacement', model: 'cannon', speed: null, hits: null, size: [3, 2], occludes: false, weapons: ['cannon'], vision: 'cannon', unmannable: true },
  mortar: { alias: 'mortar210' },
  atgun: { alias: 'atgunM21' },
};

/** Legacy export name (foundation stub) — same object. */
export const VEHICLE_DEFAULTS = VEHICLE_TYPES;

/**
 * Register (or replace) a vehicle type — backwards-compatible catalogue extension (§7.7).
 * @param {string} type @param {object} def see VEHICLE_TYPES
 */
export function registerVehicleType(type, def) {
  VEHICLE_TYPES[type] = { ...def };
  return VEHICLE_TYPES[type];
}

/** Follow aliases to the canonical type name. */
export function canonicalType(type) {
  let t = type, n = 0;
  while (VEHICLE_TYPES[t]?.alias && n++ < 8) t = VEHICLE_TYPES[t].alias;
  return VEHICLE_TYPES[t] ? t : 'truck';
}

/** Resolved per-type definition (registry + CONFIG.vehicles numbers; runtime units m/s, rad/s). */
export function vehicleDef(type) {
  const canon = canonicalType(type);
  const base = VEHICLE_TYPES[canon];
  const V = CONFIG.vehicles;
  const sp = (base.speed && V[base.speed]) || { slow: 0, fast: 0, turn: 0 };
  const seats = V.seats?.[type] ?? V.seats?.[canon] ?? base.seats ?? V.capacity[type] ?? V.capacity[base.kind] ?? 1;
  return {
    weapons: [], armor: 'none', ...base,
    type: canon,
    slow: base.fastOnly ? sp.fast : sp.slow, fast: sp.fast, speed: sp.fast, turn: sp.turn * DEG,
    seats,
    weapon: base.weapons?.[0] ?? null, weapon2: base.weapons?.[1] ?? null,
    boat: base.kind === 'boat',
    operators: DEFAULT_OPERATORS[base.kind] || [],
  };
}

/**
 * Emplacement gun shapes (no ART model yet): sandbag pit ring, carriage, barrel on an elevating
 * cradle. `len`/`r` barrel, `elev` deg, `pit` ring radius, `shield` gun shield, `trail` split trails.
 * mortar210 is the 21 cm Mörser 18 of BEL M7/M8 — a long, steeply raised barrel readable at 1x.
 */
const GUN_SHAPES = {
  mortar210: { len: 5.2, r: 0.17, elev: 30, pit: 2.1, carriage: [1.5, 0.8, 3.2], shield: false, trail: 2.8 },
  cannon: { len: 3.0, r: 0.09, elev: 6, pit: 1.6, carriage: [1.1, 0.55, 1.6], shield: true, trail: 1.8 },
  atgunM21: { len: 2.6, r: 0.07, elev: 3, pit: 1.5, carriage: [1.0, 0.5, 1.4], shield: true, trail: 1.6 },
  mgNest: { len: 1.0, r: 0.035, elev: 2, pit: 1.0, carriage: [0.25, 0.5, 0.25], shield: false, trail: 0 },
};

/** Emplacement placeholder: pit + gun; turret = the traversing gun group (barrel along +z). */
function gunModel(type, def) {
  type = canonicalType(type);
  const S = GUN_SHAPES[type] || GUN_SHAPES.cannon;
  const [l, w] = def.size;
  const root = new THREE.Group();
  root.name = `vehicle:${type}`;
  const bagMat = new THREE.MeshStandardMaterial({ color: 0x8a7a5a, roughness: 0.95 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x4a5048, roughness: 0.6, metalness: 0.3 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x24262a, roughness: 0.5, metalness: 0.4 });
  const add = (parent, geo, mat, x, y, z) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; parent.add(m); return m;
  };
  // sandbag ring, open at the back (−z) for the crew
  const n = Math.max(8, Math.round(S.pit * 7)), bagH = S.pit > 1.2 ? 0.75 : 0.55;
  const bagGeo = new THREE.BoxGeometry((2 * Math.PI * S.pit) / n * 0.95, bagH, 0.45);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    if (Math.abs(Math.cos(a) + 1) < 0.35) continue; // gap at the rear
    const b = add(root, bagGeo, bagMat, Math.sin(a) * S.pit, bagH / 2, Math.cos(a) * S.pit);
    b.rotation.y = a;
  }
  const turret = new THREE.Group();
  root.add(turret);
  const [cw, ch, cl] = S.carriage;
  add(turret, new THREE.BoxGeometry(cw, ch, cl), steel, 0, ch / 2 + 0.15, 0);
  if (S.trail) { // split trails running back from the carriage
    for (const sx of [-1, 1]) {
      const t = add(turret, new THREE.BoxGeometry(0.16, 0.14, S.trail), steel, sx * cw * 0.35, 0.12, -S.trail / 2);
      t.rotation.y = sx * 0.18;
    }
  }
  if (type !== 'mgNest') { // road wheels / pedestal
    const wheel = new THREE.CylinderGeometry(ch * 0.9, ch * 0.9, 0.18, 14);
    for (const sx of [-1, 1]) add(turret, wheel, dark, sx * (cw / 2 + 0.1), ch * 0.9, 0).rotation.z = Math.PI / 2;
  }
  const cradle = new THREE.Group(); // elevating mass, pivots at the trunnions
  cradle.position.y = ch + 0.25;
  cradle.rotation.x = -S.elev * Math.PI / 180;
  turret.add(cradle);
  add(cradle, new THREE.BoxGeometry(S.r * 4.2, S.r * 3.4, S.len * 0.35), steel, 0, 0, S.len * 0.05);
  const barrel = add(cradle, new THREE.CylinderGeometry(S.r, S.r * 1.25, S.len, 12), dark, 0, 0, S.len / 2 - S.len * 0.1);
  barrel.rotation.x = Math.PI / 2;
  add(cradle, new THREE.CylinderGeometry(S.r * 1.35, S.r * 1.35, S.len * 0.06, 12), dark, 0, 0, S.len * 0.9 - S.len * 0.03)
    .rotation.x = Math.PI / 2; // muzzle band
  if (S.shield) add(turret, new THREE.BoxGeometry(cw * 1.6, 1.0, 0.05), steel, 0, ch + 0.45, cl * 0.25);
  const mats = [bagMat, steel, dark], base = mats.map((m) => m.color.getHex());
  return {
    root, turret, dims: { w, l, h: 1.0 },
    // barrel reach from the pivot and trunnion height (world/placement.js turretArc, placement rule d)
    gun: { len: S.len * 0.9, h: ch + 0.25 },
    update() {},
    // local = world turret heading − hull heading; rotation.y turns the other way (as boxModel)
    setTurretHeading(r) { turret.rotation.y = -r; },
    setGunLift(a) { cradle.rotation.x = -S.elev * Math.PI / 180 - (Number.isFinite(a) ? a : 0); },
    setDestroyed(on) { mats.forEach((m, i) => m.color.setHex(on ? 0x1d1a17 : base[i])); if (on) cradle.rotation.x = 0.12; },
    dispose() { root.traverse((o) => { o.geometry?.dispose(); }); mats.forEach((m) => m.dispose()); },
  };
}

/** Placeholder model for types the ART catalogue does not have yet (train, tram, mgNest, cannon). */
function boxModel(type, def) {
  if (def.kind === 'emplacement') return gunModel(type, def);
  const [l, w] = def.size;
  const h = def.kind === 'emplacement' ? 1.0 : def.kind === 'rail' ? 3.2 : 1.6;
  const root = new THREE.Group();
  root.name = `vehicle:${type}`;
  const mat = new THREE.MeshStandardMaterial({ color: def.kind === 'emplacement' ? 0x8a7a5a : 0x3c4038, roughness: 0.9 });
  const hull = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), mat);
  hull.position.y = h / 2;
  hull.castShadow = hull.receiveShadow = true;
  root.add(hull);
  let turret = null, gunPivot = null;
  if (def.kind === 'emplacement') {
    turret = new THREE.Group();
    turret.position.y = h;
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, type === 'cannon' ? 2.4 : 1.2, 8), new THREE.MeshStandardMaterial({ color: 0x222222 }));
    barrel.rotation.x = Math.PI / 2;
    barrel.position.z = type === 'cannon' ? 1.2 : 0.6;
    gunPivot = new THREE.Group(); gunPivot.name = 'gunPivot'; // elevation (placement rule d: lift over walls)
    gunPivot.add(barrel);
    turret.add(gunPivot);
    root.add(turret);
  }
  return {
    root, turret, dims: { w, l, h },
    gun: turret ? { len: type === 'cannon' ? 2.4 : 1.2, h } : null,
    update() {},
    // local = world turret heading − hull heading; rotation.y turns the other way (headingToRotY = π/2 − h)
    setTurretHeading(r) { if (turret) turret.rotation.y = -r; },
    setGunLift(a) { if (gunPivot) gunPivot.rotation.x = -(Number.isFinite(a) ? a : 0); },
    setDestroyed(on) { mat.color.setHex(on ? 0x1d1a17 : 0x3c4038); },
    dispose() { root.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); }); },
  };
}

/** Model through the ART modules: the realistic vehicle library (art/vehicle-model.js, once prepareVehicleArt ran), else
 *  the art/vehicles.js placeholders, else the local placeholder box (types the library has no model for: van, atgunM21 …). */
function modelFor(type, def, spawn = {}) {
  const real = createLibraryVehicleModel(type, def, spawn);
  if (real) return real;
  const kit = createKitVehicleModel(type, def, spawn, vehicleArtContext().theater); // placeholder-art pass (art/kit-vehicles.js)
  if (kit) return kit;
  if (VEHICLE_MODELS[def.model]) return createVehicleModel(def.model);
  if (VEHICLE_MODELS[type]) return createVehicleModel(type);
  return boxModel(type, def);
}

/**
 * Visual-only models of the vehicles a mission brings on later — its scripted escape vehicle (§7.6 `extraction.spawnAt`:
 * M3's truck drives in once the dam is down) — built at load so the GPU warm-up draws them (programs, textures, the
 * canvas cover's attributes on the shared library geometry) and the vehicle's first appearance costs nothing. They are
 * not entities: nothing in the simulation sees them, the real spawn builds its own model as ever. Kept (out of the
 * scene) until the mission unloads (art/vehicle-model.js releaseVehicles), so what they compiled stays.
 * @param {object} def mission definition @returns {object[]} models ({root, …})
 */
export function laterVehicleModels(def) {
  const ex = def?.extraction, out = [];
  if (!ex?.spawnAt || ex.vehicleId == null || (def.vehicles || []).some((v) => v?.id === ex.vehicleId)) return out;
  const type = ex.vehicleType || 'truck', D = vehicleDef(type);
  if (ex.seats != null) D.seats = ex.seats;
  const m = modelFor(type, D, { id: ex.vehicleId, vehicleType: type, x: ex.spawnAt.x, z: ex.spawnAt.z, heading: ex.spawnAt.heading ?? 0 });
  if (m?.root) { m.root.position.set(ex.spawnAt.x, 0, ex.spawnAt.z); out.push(m); }
  return out;
}

/** Enemy → commando visibility through the AI perception API. */
function canSeeUnit(viewer, unit, world) {
  return perceptionCanSee(viewer, unit, world) !== 'none';
}

/**
 * The highest point of a mesh's triangles that are more than a sliver across (4 cm or more in x or z): a whip aerial —
 * a column of triangles a few millimetres wide — is no part of the hull a gallery or an arch must clear (it bends).
 * (M21's Panzer III measured 3.53 m by its aerial and 2.66 m by its turret hatch: it stuck under the inner gate's raised
 * portcullis, 3.2 m up, the only way out of the N court.) An instanced or skinned mesh counts by its bounding box.
 */
const _sa = new THREE.Vector3(), _sb = new THREE.Vector3(), _sc = new THREE.Vector3();
/** Every node of a vehicle's model but the figures drawn on it (crew, riders: art/vehicle-crew.js `vehicleFigure`). */
function eachHullNode(o, fn) {
  if (o.userData?.vehicleFigure) return;
  fn(o);
  for (const c of o.children) eachHullNode(c, fn);
}
const _hb = new THREE.Box3();
/** Box3.setFromObject(o) (three's expandByObject, not precise) over the model without its figures (eachHullNode). */
function hullBox(o, b) {
  eachHullNode(o, (n) => {
    n.updateWorldMatrix(false, false);
    const g = gameplayGeometry(n.geometry); // (the authored geometry: a visual nudge moves no hull, engine/gameplay-geometry.js)
    if (g === undefined) return;
    if (n.boundingBox !== undefined) { if (n.boundingBox === null) n.computeBoundingBox(); _hb.copy(n.boundingBox); }
    else { if (g.boundingBox === null) g.computeBoundingBox(); _hb.copy(g.boundingBox); }
    b.union(_hb.applyMatrix4(n.matrixWorld));
  });
  return b;
}
function solidTop(n) {
  const g = gameplayGeometry(n.geometry), P = g?.attributes?.position;
  if (!P || n.isInstancedMesh || n.isSkinnedMesh) { const bb = new THREE.Box3().setFromObject(n); return bb.isEmpty() ? -Infinity : bb.max.y; }
  const I = g.index, cnt = I ? I.count : P.count, m = n.matrixWorld;
  let top = -Infinity;
  for (let t = 0; t + 2 < cnt; t += 3) {
    _sa.fromBufferAttribute(P, I ? I.getX(t) : t).applyMatrix4(m);
    _sb.fromBufferAttribute(P, I ? I.getX(t + 1) : t + 1).applyMatrix4(m);
    _sc.fromBufferAttribute(P, I ? I.getX(t + 2) : t + 2).applyMatrix4(m);
    const hi = Math.max(_sa.y, _sb.y, _sc.y);
    if (hi <= top) continue;
    const ex = Math.max(_sa.x, _sb.x, _sc.x) - Math.min(_sa.x, _sb.x, _sc.x), ez = Math.max(_sa.z, _sb.z, _sc.z) - Math.min(_sa.z, _sb.z, _sc.z);
    if (ex >= 0.04 || ez >= 0.04) top = hi;
  }
  return top;
}

export class Vehicle extends Entity {
  /**
   * @param {{vehicleType?:string, x:number, z:number, heading?:number, id?:string, driveable?:boolean,
   *   crew?:any[], model?:object, operators?:string[], route?:object, behavior?:string, giro?:number,
   *   track?:{x:number,z:number}[], schedule?:{period?:number, speed?:number, delay?:number}, used?:boolean}} spawn
   */
  constructor(spawn = {}) {
    super({ kind: 'vehicle', x: spawn.x ?? 0, z: spawn.z ?? 0, heading: spawn.heading ?? 0, tag: spawn.id ?? null });
    this.vehicleType = spawn.vehicleType || 'truck';
    const D = vehicleDef(this.vehicleType);
    if (spawn.operators) D.operators = [...spawn.operators];
    if (spawn.seats != null) D.seats = spawn.seats; // mission override (M3 evac_truck seats: 6)
    if (spawn.unmannable != null) D.unmannable = !!spawn.unmannable; // §3.4 per-spawn "never manned" flag
    if (Array.isArray(spawn.weapons)) { // per-spawn armament (M4's Panzer II: hull MG only, Kildread "armed like the SdKfz")
      D.weapons = [...spawn.weapons]; D.weapon = D.weapons[0] ?? null; D.weapon2 = D.weapons[1] ?? null;
    }
    if (spawn.boardAny) D.boardAny = true; // scripted escape boat (BEL exit vehicle, M4): anyone boards it from the bank
    this.def = D;
    this.spawn = spawn;
    /** 'land' | 'boat' | 'plane' | 'emplacement' | 'rail' */
    this.vehicleKind = D.kind;
    this.maxSpeed = D.slow;
    this.hp = spawn.hp ?? 100; // legacy pool (objectives/tests); destruction follows hits/explosion rules
    this.maxHp = this.hp;
    this.driveable = spawn.driveable !== false && D.kind !== 'rail';
    this.crewSpawn = spawn.crew || [];
    /** Enemy crew records {soldierType, alive, ref} (§4.1 `crew`/`truckDriver`/`officer`). `ref` is the
     *  entry's id: when it names a mission Enemy (e.g. crew: ['e17']) the record is LINKED to that
     *  soldier — it dies with him (killing the gunner silences the gun, §3.4) and he dies with the hull. */
    this.crew = this.crewSpawn.map((c) => (typeof c === 'string'
      ? { soldierType: c, alive: true, ref: c }
      : { soldierType: c.soldierType || 'crew', alive: true, ref: c.id ?? null, post: c.post || null }));
    /** A rider's post (schema folds `vehicle:`-carrying enemy spawns into crew records, §7.5 pboat e17
     *  "sweep 60, giro 180, facing travel") shapes the vehicle's own cone and gun traverse. */
    const crewPost = spawn.post ? null : this.crew.find((c) => c.post)?.post || null;
    this.faction = this.crew.length ? 'enemy' : 'neutral';
    this.occupants = [];
    this.driver = null;
    this.speed = 0;
    this.fast = false;
    this.path = null;
    this.pathIndex = 0;
    this.destroyed = false;
    this.tainted = false;
    this.taintedBy = null;
    /** Bullet hits taken (§3.7 .IMPACTOS) vs def.hits. */
    this.hits = 0;
    /** Straight-line drive goal (§3.7) or null. */
    this.goal = null;
    /** Weapon state: turret heading (world rad), cooldowns (s), queued volley. */
    this.turretHeading = this.heading;
    this.weaponCd = {};
    this.volley = null;
    this.torpedoes = D.torpedoes ?? 0;
    /** Emplacement traverse limit (§4.1 `giro`, deg total) around the post heading, or null = free. */
    this.giro = spawn.giro ?? crewPost?.giro ?? null;
    this.postHeading = this.heading;
    /** Raft suspicion (§4.3): on-site rafts nobody has used yet are not suspicious. */
    this.used = !!spawn.used;
    this.raftHits = 0;
    this.wreckT = 0;
    this.burning = false;
    // Enemy-crewed armour sees with its own cone (§4.2 tank / sdkfz / mg). Player-drivable Panzer II is bullet-immune.
    this.vision = this.crew.length && D.vision ? makeVision(D.vision, crewPost ? { ...spawn, post: crewPost } : spawn) : null;
    this.sweepActive = !!this.vision;
    this.headOffset = 0;
    this.bulletImmune = D.hits === 0 || (D.type === 'panzer2' && !this.crew.length && this.driveable)
      || CONFIG.vehicles.bulletImmune.includes(D.type);
    this.model = spawn.model || modelFor(this.vehicleType, D, spawn);
    this.object3d = this.model.root;
    this.waitT = 0;
    if (D.rail) this._initRail(spawn);
    // (set later — driving, routes, boarding, blasts, the hull's measures — declared here, undefined until then as when
    // absent: one hidden-class shape per vehicle class; a field first added in play threw away the optimised code)
    this._turretKeep = undefined; this._hdSize = undefined; this._halfDiag = undefined; this.blastRock = undefined;
    this.blastFlip = undefined; this._arcKey = undefined; this._arc = undefined; this._arcVer = -1; this._arcY0 = undefined; this._arcJ0 = 0; this._arcJ1 = -1; this._arcI0 = 0; this._arcI1 = -1; this._boarders = undefined;
    this.seats = undefined; this.reversing = undefined; this.steerK = undefined; this._planMemo = undefined;
    this._skipHulls = undefined; this._blocker = undefined; this.blockedT = undefined; this.passedExit = undefined;
    this.proxy = undefined; this.offMapOK = undefined; this._routeJob = undefined; this._routeFail = undefined;
    this._hullH = undefined; this.wreckBaked = undefined; this.deployedBy = undefined; this.drivenOff = undefined;
    this._rocked = undefined;
    this.brain = createVehicleBrain(this, spawn);
  }

  get isBoat() { return !!this.def.boat; }

  /**
   * An open boat (raft, rowboat, the patrol / escape boat's deck): the men aboard are in plain view, so enemies see
   * them like men on land (§4.2 band table: only a building or a CLOSED vehicle hides a commando). The mini-sub is
   * enclosed; land vehicles keep hiding their occupants (perception.targetClass).
   */
  get isOpenBoat() { return !!this.def.boat && !this.def.enclosed && !this.destroyed; }

  /** Per-frame visuals: enemy crew figures on open vehicles (art/vehicle-crew.js; built on the first frame). */
  renderUpdate(dt) {
    this.model.frame?.(); // (seat holders after this frame's ticks)
    if (this._crewFig === undefined && this.model.isReady !== false) this._crewFig = this.world ? createCrewFigures(this) : undefined;
    this._crewFig?.update(dt);
    const ro = this._runout;
    if (ro?.ghostModel && ro.ghostOn) { ro.ghostModel.update?.(dt, ro.ghostView); ro.ghostModel.frame?.(); } // the run-out twin's wheels, smoke
  }

  /** Render pose; a 'once' train's run-in / run-out past the map edge between its passes (entities/rail-runout.js). */
  syncTransform(alpha = 1) {
    if (!this._runout) return super.syncTransform(alpha);
    this._runoutFrame(alpha);
  }

  // ---------------------------------------------------------------- operators & passengers

  /** Seats (operator included). */
  get capacity() { return this.def.seats; }

  /** The commando operating it (driver / gunner), or null. Alias of `driver`. */
  get operator() { return this.driver; }

  /** The mission Enemy a crew record is linked to (its `ref` names one), or null. */
  linkedCrew(c) {
    const u = c?.ref != null ? this.world?.byId(c.ref) : null;
    return u && u !== this && u.kind === 'enemy' ? u : null;
  }

  /** Enemy crew still alive. */
  get crewed() {
    if (this.destroyed) return false;
    for (const c of this.crew) {
      const u = this.linkedCrew(c);
      if (u && u.alive === false) c.alive = false; // the linked soldier died → his seat is empty
    }
    if (this.crew.some((c) => c.alive)) return true;
    // `spawn.gunner`: id of an Enemy entity manning this gun / driving (dies → the post can be taken, §3.4).
    // An enemy spawn's `emplacement: '<vehicle id>'` names the same link from the soldier's side.
    const gid = this.spawn.gunner ?? this._emplacementGunnerId();
    const g = gid != null ? this.world?.byId(gid) : null;
    return !!(g && g.alive);
  }

  /**
   * The living mission Enemy manning this vehicle as a linked soldier (`spawn.gunner`, an enemy spawn's
   * `emplacement: <id>`, or a crew record naming him), or null. When one mans an emplacement his own
   * (drawn) cone is the gun's only detection geometry (§4.2 'logic = display', §10.2).
   */
  get gunnerEnemy() {
    if (this.destroyed || !this.world) return null;
    const gid = this.spawn.gunner ?? this._emplacementGunnerId();
    const g = gid != null ? this.world.byId(gid) : null;
    if (g && g.kind === 'enemy' && g.alive !== false) return g;
    for (const c of this.crew) {
      const u = this.linkedCrew(c);
      if (u && u.alive !== false) return u;
    }
    return null;
  }

  /** Id of the mission Enemy whose spawn says `emplacement: <this vehicle's id>` (cached once found), or null. */
  _emplacementGunnerId() {
    if (this._empGunner !== undefined) return this._empGunner;
    const tag = this.tag, w = this.world;
    if (tag == null || !w?.enemies) return null;
    const e = w.enemies.find((u) => u.spawn?.emplacement === tag && u.spawn.id != null);
    if (!e) return null; // not cached: the soldier may be spawned after the gun
    return (this._empGunner = e.spawn.id);
  }

  /** May `unit` operate (drive / row / fly / man) this vehicle? (§3.7 operator table) */
  canOperate(unit) {
    if (this.def.unmannable) return false; // §3.4: the 210 mm mortar / M21 anti-tank gun are never manned
    return !!unit && unit.faction === 'player' && operatorMatches(this.def.operators, unit) && this.driveable;
  }

  /**
   * Can `unit` get in? Capacity, state, crew, emplacement and boat rules (§3.2, §3.7).
   * @returns {true|string} reason when not
   */
  canEnter(unit) {
    if (this.destroyed) return 'destroyed';
    if (!unit || !unit.alive) return 'dead';
    if (this.occupants.includes(unit)) return 'already inside';
    if (this.crewed) return 'enemy crew aboard';
    if (this.def.type === 'train') return 'cannot board a train';
    if (this.def.rail && this.speed > 0) return 'it is moving';
    if (this.occupants.length >= this.capacity) return 'full';
    if (this.def.unmannable && unit.faction !== 'enemy') return 'this gun can never be manned';
    const op = this.canOperate(unit);
    if (this.def.kind === 'emplacement' && !op) return 'only the Driver can man this gun';
    // §3.4 raft/boats: the Marine boards first; others board while the boat sits in shallow water.
    if (this.isBoat && !this.driver && !op && !this.def.boardAny) return 'the Marine must board first';
    if (this.isBoat && !op && this.world && !this._nearShallowOrBank()) return 'the boat must be in shallow water';
    return true;
  }

  /** Boat within reach of shallow water or the bank (boarding / leaving, §3.2). */
  _nearShallowOrBank() {
    const g = this.world.grid;
    const r = Math.max(this.def.size[0], this.def.size[1]) / 2 + 1;
    for (let a = 0; a < 16; a++) {
      for (const f of [0, 0.6, 1]) {
        const x = this.x + Math.cos((a / 16) * 2 * Math.PI) * r * f, z = this.z + Math.sin((a / 16) * 2 * Math.PI) * r * f;
        const { i, j } = g.worldToCell(x, z);
        if (!g.inBounds(i, j)) continue;
        const k = g.idx(i, j);
        if (g.terrain[k] === T.SHALLOW || g.isWalkable(i, j) || g.bridge[k]) return true;
      }
    }
    return false;
  }

  /**
   * Put a unit inside (hidden from enemies, §4.2). The first capable commando becomes the operator.
   * Enemies who see the commando board mark the vehicle tainted (§3.7, §4.3).
   * @returns {boolean}
   */
  /**
   * The seat an occupant sits in (doors, exit side, seated figure): the one he was given when he got in — the Driver
   * the driver's seat, a passenger the seat whose door he walked to — else his place in the list.
   */
  seatOf(unit) {
    const s = this.seats?.get(unit);
    return s != null ? s : this.occupants.indexOf(unit);
  }

  /** Free seats (no occupant in them), lowest first. */
  freeSeats() {
    const taken = new Set(this.occupants.map((u) => this.seatOf(u)));
    const out = [];
    for (let k = 0; k < this.capacity; k++) if (!taken.has(k)) out.push(k);
    return out;
  }

  /**
   * The seat `unit` would take now: the driver's seat (0) for the operator, or for the first man in when nobody
   * in the team could drive it (someone takes the wheel); anyone else the free seat whose door is nearest
   * him, the driver's seat last. `skip`: seats already promised to men on their way.
   */
  seatFor(unit, skip = []) {
    const free = this.freeSeats().filter((k) => !skip.includes(k));
    if (!free.length) return this.occupants.length;
    // boats, guns, planes keep their own order; an enemy crewman takes the first seat (the lorry driver at the wheel)
    if (this.isBoat || this.def.kind !== 'land' || !this.world || !Number.isFinite(unit?.x) || unit.faction !== 'player') return free[0];
    if (free.includes(0) && !this.driver && this.canOperate(unit)) return 0;
    // (a team with a Driver keeps the wheel for him: the others take the passenger seats)
    const drivers = [...this.occupants, ...(this.world.commandos || [])].some((u) => u !== unit && u.alive !== false && this.canOperate(u));
    if (free.includes(0) && !skip.includes(0) && !this.occupants.length && !drivers) return 0;
    const pass = free.filter((k) => k !== 0);
    if (!pass.length) return free[0];
    let best = pass[0], bd = Infinity;
    for (const k of pass) {
      const p = this._doorSpot(k), q = this._exitPoint(undefined, undefined, false, unit, k);
      // a door that opens onto a wall / cliff (no standing room by it) is the last choice
      const shut = !q || hypot2(q.x - p.x, q.z - p.z) > 1.2 ? 100 : 0;
      const d = hypot2(p.x - unit.x, p.z - unit.z) + shut;
      if (d < bd - 1e-6) { bd = d; best = k; }
    }
    return best;
  }

  /**
   * The door `unit` gets into seat `seat` by: its own, but whoever takes the wheel of a lorry climbs in by whichever
   * cab door is clearly nearer him and slides across the bench.
   */
  doorFor(unit, seat) {
    if (seat !== 0 || this.isBoat || this.def.kind !== 'land' || !Number.isFinite(unit?.x)) return seat;
    if (!BENCH_CABS.has(this.def.type)) return seat; // separate front seats (cars): the driver walks round to his door
    const s1 = seatSide(this.vehicleType, this.def.kind, 1);
    if (!s1 || s1.back || s1.row !== 0 || this.capacity < 2 || this.occupants.some((u) => this.seatOf(u) === 1)) return seat;
    const a = this._doorSpot(0), b = this._doorSpot(1), g = this.world?.grid;
    // a door that opens against a wall / the rock (no room to stand beyond its swing) counts as 3 m further away
    const room = (p, k) => {
      if (!g) return 0;
      const ss = seatSide(this.vehicleType, this.def.kind, k), side = this.heading + (ss ? ss.side : 1) * Math.PI / 2;
      return g.walkableAt(p.x + Math.cos(side) * 0.8, p.z + Math.sin(side) * 0.8) && g.walkableAt(p.x, p.z) ? 0 : 3;
    };
    const da = hypot2(a.x - unit.x, a.z - unit.z) + room(a, 0), db = hypot2(b.x - unit.x, b.z - unit.z) + room(b, 1);
    return db < da - 0.5 ? 1 : 0;
  }

  /** Where seat `k`'s door is, outside the hull (no walkability test: a quick distance probe). */
  _doorSpot(k) {
    const ss = seatSide(this.vehicleType, this.def.kind, k), [len, wid] = this.def.size;
    const side = this.heading + (ss ? ss.side : 1) * Math.PI / 2, out = ss?.back ? 0.5 : wid / 2 + 1;
    const along = ss ? (ss.back ? -(len / 2 + 1) : -ss.row * EXIT_SPACING) : 0;
    return { x: this.x + Math.cos(side) * out + Math.cos(this.heading) * along, z: this.z + Math.sin(side) * out + Math.sin(this.heading) * along };
  }

  enter(unit, seat = null, door = null) {
    const enemyCrew = unit?.faction === 'enemy' && !this.destroyed && this.occupants.length < this.capacity;
    if (!enemyCrew && this.canEnter(unit) !== true) return false;
    if (unit.faction === 'player') this._checkTaint(unit);
    // where he got in from (visual only: art/boat-crew.js draws him stepping / hoisting himself in from there)
    if (Number.isFinite(unit.x)) unit.boardFrom = { x: unit.x, z: unit.z, t: this.world?.time ?? 0, swim: unit.stance === 'swim' || unit.stance === 'dive', door };
    const free = this.freeSeats();
    const k = seat != null && free.includes(seat) ? seat : this.isBoat ? free[0] : this.seatFor(unit);
    this.occupants.push(unit);
    (this.seats || (this.seats = new Map())).set(unit, k ?? this.occupants.length - 1);
    if (!this.driver && this.canOperate(unit)) this.driver = unit;
    this.model.boarding?.(door ?? this.seatOf(unit), 'enter'); // that seat's door / hatch opens and closes
    unit.stop?.();
    unit.state = 'inVehicle';
    unit.vehicle = this;
    if (unit.object3d) unit.object3d.visible = false;
    if (unit.faction === 'player') this.used = true;
    this.world?.events.emit('vehicle:enter', { vehicle: this, unit });
    return true;
  }

  /** §4.3: every living enemy who sees `unit` right now taints the vehicle. */
  _checkTaint(unit) {
    const w = this.world;
    if (!w || this.tainted || !w.enemies) return;
    // (only a man who reacts to commandos: an officer, the general, a lorry driver draw a cone but take no notice —
    // archetypes `reacts: false`, as ai/director _onBoard)
    const seer = w.enemies.find((e) => e.alive && e.vision && e.brain?.reacts?.() !== false && canSeeUnit(e, unit, w));
    if (seer) this.taint(seer);
  }

  /** Mark tainted (§3.7): every enemy who sees it attacks it until destroyed, even when empty. */
  taint(by = null) {
    if (this.tainted || this.destroyed) return;
    this.tainted = true;
    this.taintedBy = by;
    this.world?.events.emit('vehicle:tainted', { vehicle: this, by });
    if (by) {
      by.target = this;
      this.world?.emitNoise?.(by.x, by.z, CONFIG.stealth.noise.alarmShout?.radius ?? 18, 'alarmShout', by);
    }
  }

  /**
   * Let a unit out onto a walkable cell within CONFIG.vehicles.exitRadius (§3.7). Boats: only near
   * shallow water or the bank, except the Marine in diving gear who may leave in deep water (§3.2).
   * @param {object} unit @param {number} [x] @param {number} [z] preferred point
   * @param {{force?: boolean}} [o] force: destroyed vehicle / scripted (skips the boat rule)
   * @returns {boolean}
   */
  exit(unit, x, z, o = {}) {
    if (this.occupants.indexOf(unit) < 0) return false;
    const k = this.seatOf(unit);
    const w = this.world;
    let p = null;
    if (w) {
      const diver = unit.role === 'diver' && (unit.stance === 'dive' || unit.diving || unit.canSwim);
      if (this.isBoat && !o.force && !this.destroyed && !this._nearShallowOrBank() && !diver) return false;
      // a scripted exit of an enemy rider (mission scripts: `exit(e, x, z, {force})`) steps out through his seat's
      // door like everyone else, then walks to the point (the lorry driver of M4 heads for his errand)
      const doorFirst = unit.faction !== 'player' && x != null && !this.isBoat && !this.destroyed && this.def.kind === 'land';
      p = this._exitPoint(doorFirst ? undefined : x, doorFirst ? undefined : z, diver && this.isBoat, unit, k);
      if (doorFirst && p) o = { ...o, walkTo: { x, z } };
      if (!p && !o.force && !this.destroyed) return false;
    }
    this.occupants.splice(this.occupants.indexOf(unit), 1);
    this.seats?.delete(unit);
    if (!this.destroyed) this.model.boarding?.(k, 'exit');
    if (this.driver === unit) this.driver = this.occupants.find((u) => this.canOperate(u)) || null;
    if (!this.driver) this._halt();
    p = p || { x: this.x, z: this.z };
    unit.state = 'active';
    unit.vehicle = null;
    unit.setPosition?.(p.x, p.z, this.heading);
    // he stands on the ground at the door: a hull parked on a raised level (a plateau, a ridge: M11) lets him out at that
    // height — his own update sets y only once he moves, and a man left at y 0 up there would be judged by the roof
    // rule as standing below (unseen by the guards up there, seen by those down below; a wrong rifle sight line)
    const g = w?.grid;
    if (g && !(this.isBoat && (unit.stance === 'swim' || unit.stance === 'dive'))) unit.y = g.surfaceY ? g.surfaceY(p.x, p.z) : g.elevAt(p.x, p.z);
    if (unit.object3d) unit.object3d.visible = true;
    if (o.walkTo && hypot2(o.walkTo.x - p.x, o.walkTo.z - p.z) > 0.6) unit.moveTo?.(o.walkTo.x, o.walkTo.z);
    w?.events.emit('vehicle:exit', { vehicle: this, unit });
    return true;
  }

  /**
   * Walkable (or, for a swimmer, water) cell within exitRadius of the hull, nearest the preferred point.
   * Per-seat exit: with no preferred point each seat steps out at its own spot along the side, and cells
   * already taken by another standing unit are skipped (units never stack on one point), unless nothing
   * else is free.
   */
  _exitPoint(px, pz, swim = false, unit = null, seat = 0) {
    const g = this.world.grid;
    const R = CONFIG.vehicles.exitRadius + Math.max(...this.def.size) / 2;
    // the seat's door side (art/vehicle-model.js seatSide: LHD driver left, R75 sidecar right, tailgate / rear doors)
    const ss = seatSide(this.vehicleType, this.def.kind, seat);
    const side = this.heading + (ss ? ss.side : 1) * Math.PI / 2;
    const [len, wid] = this.def.size;
    const out = ss?.back ? 0.5 : wid / 2 + 1;
    const along = px == null ? (ss ? (ss.back ? -(len / 2 + 1) : -ss.row * EXIT_SPACING) : (seat % 2 ? 1 : -1) * Math.ceil(seat / 2) * EXIT_SPACING) : 0;
    const want = {
      x: px ?? this.x + Math.cos(side) * out + Math.cos(this.heading) * along,
      z: pz ?? this.z + Math.sin(side) * out + Math.sin(this.heading) * along,
    };
    const others = [];
    for (const list of [this.world.commandos, this.world.enemies]) {
      for (const u of list || []) {
        if (u === unit || u.removed || u.vehicle || u.state === 'inVehicle') continue;
        if (Number.isFinite(u.x) && hypot2(u.x - this.x, u.z - this.z) <= R + EXIT_SPACING) others.push(u);
      }
    }
    const taken = (x, z) => others.some((u) => hypot2(u.x - x, u.z - z) < EXIT_SPACING);
    let best = null, bd = Infinity, bestAny = null, bdAny = Infinity;
    const step = g.cell;
    for (let dx = -R; dx <= R; dx += step) {
      for (let dz = -R; dz <= R; dz += step) {
        const x = this.x + dx, z = this.z + dz;
        if (dx * dx + dz * dz > R * R) continue;
        if (this._inHull(x, z, 0.3)) continue;
        const { i, j } = g.worldToCell(x, z);
        if (!g.inBounds(i, j) || !g.isWalkable(i, j, { swim })) continue;
        if (this.world.vehicles.some((v) => v !== this && !v.removed && !v.hiddenRail && v._inHull(x, z, 0.3))) continue;
        const d = hypot2(x - want.x, z - want.z);
        const pt = g.cellCenter ? g.cellCenter(i, j) : { x, z };
        if (d < bdAny) { bdAny = d; bestAny = pt; }
        if (d < bd && !taken(pt.x, pt.z)) { bd = d; best = pt; }
      }
    }
    return best || bestAny;
  }

  /** Signed depth of (x, z) inside this hull's rectangle at pose (hx, hz, h): > 0 inside, < 0 the distance outside. */
  _rectDepth(x, z, hx = this.x, hz = this.z, h = this.heading) {
    const dx = x - hx, dz = z - hz, c = Math.cos(h), s = Math.sin(h);
    const a = Math.abs(dx * c + dz * s) - this.def.size[0] / 2, b = Math.abs(-dx * s + dz * c) - this.def.size[1] / 2;
    return a <= 0 && b <= 0 ? -Math.max(a, b) : -hypot2(Math.max(0, a), Math.max(0, b));
  }

  /** How deep this hull at pose (x, z, h) and hull `v` overlap (> 0), or minus their gap. */
  _hullDepth(v, x, z, h) {
    let d = -Infinity;
    for (const [px, pz] of this._outline(x, z, h, 0)) d = Math.max(d, v._rectDepth(px, pz));
    for (const [px, pz] of v._outline(v.x, v.z, v.heading, 0)) d = Math.max(d, this._rectDepth(px, pz, x, z, h));
    return d;
  }

  /**
   * `_hullDepth(v, x, z, h) > T` for one other hull `v` that stands still (a plan's snapshot of it), asked at many poses
   * of this hull: (x, z, h, cos h, sin h) → bool. The same depths in the same order — v's outline, heading and half sizes
   * worked out once, this hull's outline placed from its own frame with _outline's arithmetic, each point's depth as
   * _rectDepth works it out — without allocating, and decided as soon as it is: the running maximum is final once it
   * is over T, and a pose whose rectangle lies more than 0.25 m (+1e-6) from v's along an axis of either is no deeper
   * than minus that (every outline point is at least as far outside the other rectangle; T ≥ -0.25 in every caller).
   * A route search's pose tests (M13's tank shut in by the truck: 60 % of ~200 searches' time) — the same answers.
   */
  _hullDepthAt(v, T) {
    const OL = this._outline(0, 0, 0, 0), VO = v._outline(v.x, v.z, v.heading, 0);
    const vx = v.x, vz = v.z, vc = Math.cos(v.heading), vs = Math.sin(v.heading), vL = v.def.size[0] / 2, vW = v.def.size[1] / 2;
    const L = this.def.size[0] / 2, Wd = this.def.size[1] / 2, GAP = 0.25 + 1e-6;
    return (x, z, h, c, s) => {
      // (separated along an axis of either rectangle by more than 0.25 m: every depth is under -0.25 ≤ T)
      const ox = x - vx, oz = z - vz, cc = Math.abs(c * vc + s * vs), sc = Math.abs(-s * vc + c * vs);
      if (Math.abs(ox * vc + oz * vs) - (L * cc + Wd * sc + vL) > GAP) return false;
      if (Math.abs(-ox * vs + oz * vc) - (L * sc + Wd * cc + vW) > GAP) return false;
      if (Math.abs(ox * c + oz * s) - (vL * cc + vW * sc + L) > GAP) return false;
      if (Math.abs(-ox * s + oz * c) - (vL * sc + vW * cc + Wd) > GAP) return false;
      let d = -Infinity;
      for (let n = 0; n < OL.length; n++) {
        const u = OL[n][0], q = OL[n][1];
        const dx = x + c * u - s * q - vx, dz = z + s * u + c * q - vz;
        const a = Math.abs(dx * vc + dz * vs) - vL, b = Math.abs(-dx * vs + dz * vc) - vW;
        d = Math.max(d, a <= 0 && b <= 0 ? -Math.max(a, b) : -hypot2(Math.max(0, a), Math.max(0, b)));
        if (d > T) return true;
      }
      for (let n = 0; n < VO.length; n++) {
        const dx = VO[n][0] - x, dz = VO[n][1] - z;
        const a = Math.abs(dx * c + dz * s) - L, b = Math.abs(-dx * s + dz * c) - Wd;
        d = Math.max(d, a <= 0 && b <= 0 ? -Math.max(a, b) : -hypot2(Math.max(0, a), Math.max(0, b)));
        if (d > T) return true;
      }
      return d > T;
    };
  }

  /** Point inside this hull's oriented rectangle (+margin)? */
  _inHull(x, z, margin = 0, hx = this.x, hz = this.z, h = this.heading) {
    const dx = x - hx, dz = z - hz;
    // (beyond the hull's circumscribed circle: outside, whatever the heading — the planners ask this of every hull for
    // thousands of points)
    const sz = this.def.size;
    if (this._hdSize !== sz) { this._hdSize = sz; this._halfDiag = hypot2(sz[0], sz[1]) / 2; }
    const R = this._halfDiag + margin;
    if (dx > R || dx < -R || dz > R || dz < -R) return false;
    const c = Math.cos(h), s = Math.sin(h);
    const along = dx * c + dz * s, across = -dx * s + dz * c;
    return Math.abs(along) <= this.def.size[0] / 2 + margin && Math.abs(across) <= this.def.size[1] / 2 + margin;
  }

  // ---------------------------------------------------------------- driving (§3.7: no pathfinding)

  /** Can this hull's kind occupy the cell at (x, z)? Static layers only (+ other vehicles). */
  passableAt(x, z) {
    const w = this.world;
    const g = w.grid;
    const { i, j } = g.worldToCell(x, z);
    // scripted escape vehicles (§7.6 evac_truck) enter from / leave past the map edge
    if (!g.inBounds(i, j)) return !!this.offMapOK;
    const k = g.idx(i, j);
    const t = g.terrain[k];
    if (this.isBoat) {
      if (!(t === T.WATER || t === T.SHALLOW)) return false;
      if (g.block[k] === B.HIGH && !g.bridge[k]) return false;
      if (g.boatBlock && g.boatBlock[k]) return false; // BCD: a lowered drawbridge span (entities/bcd-interactables.js)
    } else {
      if (g.block[k] !== B.NONE && !this._rammable(x, z)) return false;
      // what the visuals occupy (steps, woodpiles, tower legs; placement rule e) — in a `hullDrawn` mission not the
      // walkers' clearance round them (grid.hullBlocked)
      if (g.navBlock?.[k] && (!g.hullDrawn || g.hullBlocked(k))) return false;
      // eaves, porch roofs, balconies lower than the hull + turret (placement rule e overhead clearance)
      if (g.overLo && g.overLo[k] < Infinity && g.overLo[k] < this._groundAt(x, z) + this.hullHeight() + 0.1) return false;
      if (t === T.WATER && !g.bridge[k]) return false;
      if (g.elev && g.elev[k] > 0.3) return false;
    }
    if (this._skipHulls) return true; // (a plan tests other hulls on its own)
    for (const v of w.vehicles) {
      if (v === this || v.removed || v.hiddenRail || (v.destroyed && v.wreckBaked)) continue;
      if (v._inHull(x, z, 0.1)) return false;
    }
    return true;
  }

  /** Ground height under (x, z) (the visual ground when the terrain provides one, else 0). */
  _groundAt(x, z) {
    const w = this.world, gy = w?.groundY;
    return typeof gy === 'function' ? gy.call(w, x, z) : 0;
  }

  /**
   * Height of the hull + turret / cab / canvas above its ground (m: the model's bounds — in a `hullDrawn` mission its
   * solid top, no aerial; fallback 2.4). The crew and rider figures drawn on it (art/vehicle-crew.js: built and posed
   * frame by frame, none in a run that draws nothing) are no part of it: with them a drawn run measured M4's
   * motorcycle with its riders' heads (1.79 m, not 1.09) and drove otherwise under the gatehouses than the tested run.
   */
  hullHeight() {
    if (this._hullH != null) return this._hullH;
    const o = this.object3d;
    let h = this.def.height ?? 2.4, meshes = 0;
    if (o) {
      o.updateMatrixWorld(true);
      if (this.world?.grid?.hullDrawn) {
        // (a `hullDrawn` mission: the top of what is more than a sliver across — solidTop, not a whip aerial's tip.
        // Elsewhere the model's bounds, as the routes were tuned on: M11's half-tracks, 2.29 m by their hulls and 3.74 m
        // by their aerials, took other ways under the tunnels and stuck)
        let top = -Infinity;
        eachHullNode(o, (n) => { if (n.isMesh) { meshes++; top = Math.max(top, solidTop(n)); } });
        if (meshes && top > -Infinity) h = Math.max(0.5, top - o.position.y);
      } else {
        eachHullNode(o, (n) => { if (n.isMesh) meshes++; });
        const b = hullBox(o, new THREE.Box3());
        if (meshes && !b.isEmpty()) h = Math.max(0.5, b.max.y - o.position.y);
      }
    }
    if (meshes) this._hullH = h; // a model still loading (truck GLB) is measured again later
    return h;
  }

  /** §3.7 ramming: at fast speed, barriers and light gates (interactables flagged light/barrier) give way. */
  _rammable(x, z) {
    if (!this.fast || !this.world?.interactables) return false;
    const it = this.world.interactables.find((o) => !o.destroyed && (o.barrier || o.light || o.interactKind === 'barrier')
      && hypot2(o.x - x, o.z - z) < (o.radius || 1.5) + 1);
    return !!it;
  }

  /**
   * A closed gate / boom barrier at (x, z) (its own grid cells, still blocked)? Routes probe the hull centre only, so
   * a route vehicle also checks its bumper against shut gates: the lorry waits with its nose at the level-crossing
   * boom (M4), not through it with its cab over the rails (real-length models would stop the train).
   */
  _closedGateAt(x, z) {
    const w = this.world, g = w?.grid;
    if (!g || this.isBoat || !w.interactables) return false;
    const { i, j } = g.worldToCell(x, z);
    if (!g.inBounds(i, j)) return false;
    const k = g.idx(i, j), own = g.owner?.[k];
    if (!own || g.block[k] === B.NONE) return false;
    return w.interactables.some((o) => o.owner === own && !o.destroyed && o.open === false && (o.barrier || o.interactKind === 'door'))
      && !this._rammable(x, z);
  }

  /** Nose probe points of the hull placed at (x, z) facing h. */
  _nosePoints(x, z, h, strict = true) {
    const [l, wd] = this.def.size;
    const c = Math.cos(h), s = Math.sin(h);
    const nx = x + c * (l / 2), nz = z + s * (l / 2);
    if (!strict) return [[x, z]];
    const px = -s * (wd / 2 + 0.05), pz = c * (wd / 2 + 0.05); // the full hull width (+5 cm): mirrors and wings clear walls
    // across the width at ≤ 0.4 m (under a grid cell): a lone post or a tree trunk never slips between two samples
    const pts = [[nx, nz]], n = Math.max(1, Math.ceil((wd + 0.1) / 2 / 0.4));
    for (let k = 1; k <= n; k++) { const f = k / n; pts.push([nx + px * f, nz + pz * f], [nx - px * f, nz - pz * f]); }
    return pts;
  }

  /**
   * Distance the vehicle can drive straight toward (x, z) before its nose meets a blocking cell (§3.7
   * forbidden cursor when ~0). Assumes it has turned to face the point first.
   * @returns {number} metres (0 = can't move that way)
   */
  straightReach(x, z, ox = this.x, oz = this.z, need = Infinity) {
    if (!this.world || !this.def.fast) return 0;
    const d = hypot2(x - ox, z - oz);
    if (d < 1e-3) return 0;
    const h = angleTo(ox, oz, x, z);
    const st = CONFIG.vehicles.probeStep;
    const c = Math.cos(h), s = Math.sin(h);
    let reach = 0;
    // (`need`: the caller only asks whether it gets that far — it stops probing there)
    for (let t = st; t <= d + 1e-6 && reach < need; t += st) {
      const ok = this._nosePoints(ox + c * t, oz + s * t, h).every(([px, pz]) => this.passableAt(px, pz));
      if (!ok) break;
      reach = t;
    }
    return Math.min(reach, d);
  }

  /** Outline of the hull at (x, z) facing h (+5 cm), sampled ≤ 0.4 m apart (placement rule d: turning in place). */
  _outline(x, z, h, m = 0.05) {
    const [l, wd] = this.def.size, c = Math.cos(h), s = Math.sin(h), a = l / 2 + m, b = wd / 2 + m, pts = [];
    const na = Math.max(1, Math.ceil((2 * a) / 0.4)), nb = Math.max(1, Math.ceil((2 * b) / 0.4));
    const at = (u, v) => pts.push([x + c * u - s * v, z + s * u + c * v]);
    for (let k = 0; k <= na; k++) { const u = -a + (2 * a * k) / na; at(u, -b); at(u, b); }
    for (let k = 1; k < nb; k++) { const v = -b + (2 * b * k) / nb; at(-a, v); at(a, v); }
    return pts;
  }

  /**
   * Placement rule (d) for hulls: can it turn in place at (x, z) from h0 to h1 (the short way) without its corners
   * sweeping into a blocking cell (a wall, a building's eaves, another hull)? Cells the hull already overlaps at h0
   * (a parked spawn) don't count.
   */
  _turnClear(x, z, h0, h1) {
    const g = this.world.grid, cellOf = ([px, pz]) => { const { i, j } = g.worldToCell(px, pz); return g.inBounds(i, j) ? g.idx(i, j) : -1; };
    const y0 = x === this.x && z === this.z ? this.y || 0 : g.elevAt(x, z) || 0;
    const free = ([px, pz]) => this._sweepFree(px, pz, x, z, y0);
    const had = new Set(this._outline(x, z, h0).filter((p) => !free(p)).map(cellOf));
    const d = angleDiff(h0, h1), n = Math.max(1, Math.ceil(Math.abs(d) / (4 * DEG)));
    for (let k = 1; k <= n; k++) {
      for (const p of this._outline(x, z, h0 + (d * k) / n)) if (!free(p) && !had.has(cellOf(p))) return false;
    }
    return true;
  }

  /**
   * Can a hull corner swing over (x, z)? Only what stands there counts (a wall, a post, eaves, a raised walk above the
   * hull's floor, another hull): unlike driving onto it, open water or a lower bank under an overhanging corner is no
   * obstacle, nor is the rest of a ramp the hull stands on (no step up > MAX_STEP between its centre (ox, oz) at y0
   * and the point).
   */
  _sweepFree(x, z, ox = this.x, oz = this.z, y0 = this.y || 0) {
    if (this.isBoat) return this.passableAt(x, z);
    const w = this.world, g = w.grid, { i, j } = g.worldToCell(x, z);
    if (!g.inBounds(i, j)) return !!this.offMapOK;
    const k = g.idx(i, j);
    if (g.block[k] !== B.NONE && !g.bridge[k] && !this._rammable(x, z)) return false;
    if (g.navBlock?.[k] && (!g.hullDrawn || g.hullBlocked(k))) return false;
    if (g.overLo && g.overLo[k] < Infinity && g.overLo[k] < this._groundAt(x, z) + this.hullHeight() + 0.1) return false;
    if (g.elev && g.elev[k] > y0 + 0.3) {
      // higher than the hull's floor: the rest of a ramp it stands on (no step up on the way out from its centre),
      // or a ledge / raised walk the corner would swing into
      const L = hypot2(x - ox, z - oz), n = Math.max(1, Math.ceil(L / 0.25));
      let prev = g.elevAt(ox, oz) || 0;
      for (let q = 1; q <= n; q++) {
        const e = g.elevAt(ox + ((x - ox) * q) / n, oz + ((z - oz) * q) / n) || 0;
        if (e - prev > MAX_STEP + 1e-3) return false; // (a stair-stepped ramp: no step higher than a walker takes)
        prev = e;
      }
    }
    if (this._skipHulls) return true;
    for (const v of w.vehicles) {
      if (v === this || v.removed || v.hiddenRail || (v.destroyed && v.wreckBaked)) continue;
      if (v._inHull(x, z, 0.1)) return false;
    }
    return true;
  }

  // ---------------------------------------------------------------- car-like steering (entities/vehicle-maneuver.js)

  /** Land hull steered like a car (arcs no tighter than def.turnRadius, multi-point turns, never a pivot on the spot)? */
  get arcDrive() { return this.def.kind === 'land' && !this.def.rail && this.def.turnRadius > 0; }

  /** Wheel-contact probes along the centreline of the hull placed at (x, z, h): front axle, centre, rear axle. */
  _wheelPoints(x, z, h) {
    const a = this.def.size[0] * 0.32, c = Math.cos(h), s = Math.sin(h);
    return [[x + c * a, z + s * a], [x, z], [x - c * a, z - s * a]];
  }

  /**
   * Grid cells the hull already overlaps at pose (x, z, h) that a pose test would refuse (a parked spawn touching a
   * wall or eaves): ignored by _poseFree so the hull can still pull away. @returns {Set<number>}
   */
  _hadCells(x = this.x, z = this.z, h = this.heading, margin = POSE_MARGIN) {
    const g = this.world.grid, had = new Set(), y0 = this.y || 0;
    const cell = (px, pz) => { const { i, j } = g.worldToCell(px, pz); return g.inBounds(i, j) ? g.idx(i, j) : -1; };
    this._skipHulls = true; // static cells only: another hull is never driven through
    try {
      for (const [px, pz] of this._outline(x, z, h, margin)) if (!this._sweepFree(px, pz, x, z, y0)) had.add(cell(px, pz));
      for (const [px, pz] of this._wheelPoints(x, z, h)) if (!this.passableAt(px, pz)) had.add(cell(px, pz));
    } finally { this._skipHulls = false; }
    return had;
  }

  /**
   * Can the whole hull stand at pose (x, z, h)? Its outline (+POSE_MARGIN) clears everything standing there — cliffs,
   * rocks, walls, posts, eaves lower than the hull, other hulls (_sweepFree) — and its wheels stand on drivable ground
   * (passableAt: no water, no ledge). Cells in `had` (overlapped where the drive began) don't count.
   */
  _poseFree(x, z, h, had = null, margin = POSE_MARGIN) {
    const g = this.world.grid, y0 = this.y || 0;
    const ok = (px, pz, f) => {
      if (f.call(this, px, pz, x, z, y0)) return true;
      if (!had?.size) return false;
      const { i, j } = g.worldToCell(px, pz);
      return had.has(g.inBounds(i, j) ? g.idx(i, j) : -1);
    };
    for (const [px, pz] of this._wheelPoints(x, z, h)) if (!ok(px, pz, this.passableAt)) return false;
    for (const [px, pz] of this._outline(x, z, h, margin)) if (!ok(px, pz, this._sweepFree)) return false;
    return true;
  }

  /**
   * Two route hulls holding each other up (two tanks out of one shed, nose to flank): the later one in the world's
   * list gives way — it backs off up to 4 m along its heading and waits a moment — and the other drives on.
   * @returns {boolean} true when it is giving way
   */
  _yield(q, m, g) {
    const w = this.world;
    const other = w.vehicles.find((v) => v !== this && !v.removed && !v.hiddenRail && !(v.destroyed && v.wreckBaked)
      && this._outline(q.x, q.z, q.h, MOVE_MARGIN).some(([px, pz]) => v._inHull(px, pz, 0.1)));
    this._blocker = other || null;
    if (!other || !(other.blockedT > 0.5) || other._blocker !== this || w.vehicles.indexOf(this) < w.vehicles.indexOf(other)) return false;
    if (g.yielded > 2) return false;
    const leg = m.legs[m.i], back = -(leg?.dir || 1), c = Math.cos(this.heading) * back, s = Math.sin(this.heading) * back;
    const free = this._planFree(this._hadCells());
    let len = 0;
    while (len < 4 && free(this.x + c * (len + 0.25), this.z + s * (len + 0.25), this.heading)) len += 0.25;
    if (len < 0.5) return false;
    g.yielded = (g.yielded || 0) + 1;
    g.man = this._maneuver({ legs: [{ dir: back, k: 0, len }], had: [] });
    g.dropped = true; // then plan the leg again from there
    this.waitT = 0;
    this.blockedT = 0;
    this._yieldWait = 2.5;
    return true;
  }

  /** Is the hull at pose (x, z, h) clear of what moves or shuts: other hulls, shut gates / doors / booms? */
  _dynFree(x, z, h, had = null) {
    const w = this.world, g = w.grid;
    const others = w.vehicles.filter((v) => v !== this && !v.removed && !v.hiddenRail && !(v.destroyed && v.wreckBaked)
      && hypot2(v.x - x, v.z - z) < (Math.hypot(...v.def.size) + Math.hypot(...this.def.size)) / 2 + 1);
    const gates = w.interactables?.some((o) => o.open === false && !o.destroyed);
    if (!others.length && !gates) return true;
    // other hulls: kept 0.1 m clear; one it already touches (two tanks met nose to flank): it may move along it or away,
    // never deeper into it
    for (const v of others) {
      const dq = this._hullDepth(v, x, z, h);
      if (dq > -0.1 && dq > this._hullDepth(v, this.x, this.z, this.heading) - 1e-6) return false;
    }
    if (!gates) return true;
    for (const [px, pz] of this._outline(x, z, h, MOVE_MARGIN)) {
      if (!gates) continue;
      const { i, j } = g.worldToCell(px, pz);
      if (!g.inBounds(i, j)) continue;
      const k = g.idx(i, j);
      if (had?.has(k) || g.block[k] === B.NONE || !g.owner?.[k]) continue;
      if (w.interactables.some((o) => o.owner === g.owner[k] && !o.destroyed && o.open === false && (o.barrier || o.interactKind === 'door' || o.gate)) && !this._rammable(px, pz)) return false;
    }
    return true;
  }

  /** What stops the hull at pose (x, z, h): 'gate' (a shut gate / door / boom), 'vehicle' (another hull) or 'static'. */
  _blockedBy(x, z, h, had = null) {
    const w = this.world, g = w.grid;
    let why = 'static';
    for (const [px, pz] of [...this._wheelPoints(x, z, h), ...this._outline(x, z, h, MOVE_MARGIN)]) {
      const { i, j } = g.worldToCell(px, pz);
      const k = g.inBounds(i, j) ? g.idx(i, j) : -1;
      if (k >= 0 && had?.has(k)) continue;
      if (w.vehicles.some((v) => v !== this && !v.removed && !v.hiddenRail && !(v.destroyed && v.wreckBaked) && v._inHull(px, pz, 0.1))) { why = 'vehicle'; continue; }
      if (k >= 0 && g.block[k] !== B.NONE && g.owner?.[k] && w.interactables?.some((o) => o.owner === g.owner[k] && !o.destroyed && o.open === false && (o.barrier || o.interactKind === 'door' || o.gate))) return 'gate';
    }
    return why;
  }

  /**
   * Fast pose test for planning (thousands of poses per plan): _poseFree's rules with the static part of each grid
   * cell's answer cached for this one plan. `gatesOpen`: a shut gate / door / boom counts as open (a route waits at it
   * instead of planning around it).
   */
  _planFree(had, { gatesOpen = false, men = false, noHulls = false, margin = POSE_MARGIN } = {}) {
    const w = this.world, g = w.grid, y0 = this.y || 0, self = this;
    // men on foot nearby are obstacles too when a route plans round one who stays in its way (a sentry on his post)
    const crowd = men && isSolidHull(this) ? w.entitiesInRadius(this.x, this.z, 45, (u) => (u.kind === 'commando' || u.kind === 'enemy') && u.alive
      && !u.vehicle && u.state !== 'inVehicle' && u.state !== 'carried' && !u.underwater && !((u.y || 0) > 1.5) && u.stance !== 'swim' && u.stance !== 'dive') : [];
    const reachR = hypot2(this.def.size[0], this.def.size[1]) / 2 + 1.5;
    // a man already close to the hull: it may not come closer to him than it is now, but it may pull away
    const R0 = crowd.length ? hullRect(this, this.x, this.z, this.heading) : null;
    const clear = crowd.map((u) => Math.max(0.07, Math.min(0.3, bodyRectGap(u.x, u.z, u.heading, u.stance, R0) - 0.01)));
    const W = new Int8Array(g.size), O = new Int8Array(g.size);
    // (the other hulls as they stand now: a plan sliced over ticks reads the world it started in, the same plan)
    const others = noHulls ? [] : w.vehicles.filter((v) => v !== this && !v.removed && !v.hiddenRail && !(v.destroyed && v.wreckBaked))
      .map((v) => Object.create(v, { x: { value: v.x }, z: { value: v.z }, heading: { value: v.heading } }));
    // other hulls: kept 0.25 m clear, or — one this hull already touches — at least not driven deeper into
    const d0 = others.map((v) => this._hullDepth(v, this.x, this.z, this.heading));
    const near = others.map((v) => (Math.hypot(...v.def.size) + Math.hypot(...this.def.size)) / 2 + 0.5);
    // (`dq > -0.25 && dq > d0 - 1e-6` is `dq > max(-0.25, d0 - 1e-6)`: asked of _hullDepthAt, the same depths without
    // allocating, decided as soon as they can be)
    const deep = others.map((v, n) => this._hullDepthAt(v, Math.max(-0.25, d0[n] - 1e-6)));
    const hullHit = (x, z, h) => {
      let c = 0, s = 0, trig = false;
      for (let n = 0; n < others.length; n++) {
        const v = others[n];
        if (Math.abs(v.x - x) > near[n] || Math.abs(v.z - z) > near[n]) continue;
        if (!trig) { c = Math.cos(h); s = Math.sin(h); trig = true; }
        if (deep[n](x, z, h, c, s)) return true;
      }
      return false;
    };
    const statOnly = (f) => { this._skipHulls = true; try { return f(); } finally { this._skipHulls = false; } };
    const gateCell = (k) => {
      const own = g.owner?.[k];
      return !!own && !!w.interactables?.some((o) => o.owner === own && !o.destroyed && (o.barrier || o.interactKind === 'door' || o.gate));
    };
    // (another hull is cached by the cell too: the plan margin covers a cell it only partly covers)
    // (the probes' cells without allocating, the cells the hull already overlaps as one flag array: a route search
    // tests millions of probe points — the same answers as worldToCell / inBounds / had.has, in the same order)
    const cs = g.cell, cols = g.cols, rows = g.rows, elev = g.elev, offOK = !!this.offMapOK || !!had?.has(-1);
    const H = new Int8Array(g.size);
    if (had) for (const k of had) if (k >= 0 && k < g.size) H[k] = 1;
    // (a hull the player's man drives is not driven into a fire: its burning cells, world/fires.js — those it already
    // stands on excepted, so it can drive out)
    const fire = g.fireCells && this.driver?.faction === 'player' ? g.fire : null;
    const sweep = (px, pz, x, z) => { this._skipHulls = true; try { return self._sweepFree(px, pz, x, z, y0); } finally { this._skipHulls = false; } };
    const wheel = (px, pz) => {
      const i = Math.floor(px / cs), j = Math.floor(pz / cs);
      if (i < 0 || j < 0 || i >= cols || j >= rows) return offOK; // (a route starting past the map edge)
      const k = j * cols + i;
      if (H[k]) return true;
      if (fire && fire[k]) return false;
      let s = W[k];
      if (!s) s = W[k] = statOnly(() => self.passableAt(px, pz)) || (gatesOpen && g.block[k] !== B.NONE && gateCell(k)) ? 1 : 2;
      return s === 1;
    };
    const rim = (px, pz, x, z) => {
      const i = Math.floor(px / cs), j = Math.floor(pz / cs);
      if (i < 0 || j < 0 || i >= cols || j >= rows) return offOK;
      const k = j * cols + i;
      if (H[k]) return true;
      if (fire && fire[k]) return false;
      if (elev && elev[k] > y0 + 0.3) return sweep(px, pz, x, z); // ramp / ledge: depends on the centre
      let s = O[k];
      if (!s) s = O[k] = sweep(px, pz, x, z) || (gatesOpen && g.block[k] !== B.NONE && gateCell(k)) ? 1 : 2;
      return s === 1;
    };
    // the outline / wheel probes in the hull's own frame, placed per pose without allocating (thousands of poses)
    const OL = this._outline(0, 0, 0, margin), WP = this._wheelPoints(0, 0, 0);
    return (x, z, h) => {
      const c = Math.cos(h), sn = Math.sin(h);
      for (let n = 0; n < WP.length; n++) { const u = WP[n][0], q = WP[n][1]; if (!wheel(x + c * u - sn * q, z + sn * u + c * q)) return false; }
      for (let n = 0; n < OL.length; n++) { const u = OL[n][0], q = OL[n][1]; if (!rim(x + c * u - sn * q, z + sn * u + c * q, x, z)) return false; }
      if (others.length && hullHit(x, z, h)) return false;
      if (crowd.length) {
        let R = null;
        for (let n = 0; n < crowd.length; n++) {
          const u = crowd[n];
          if (Math.abs(u.x - x) > reachR || Math.abs(u.z - z) > reachR) continue;
          R ||= hullRect(this, x, z, h);
          if (bodyRectGap(u.x, u.z, u.heading, u.stance, R) < clear[n]) return false; // (a crawler's knees and toes too)
        }
      }
      return true;
    };
  }

  /**
   * The player's drive toward (x, z) for a car-steered hull: the multi-point turn (possibly none) that leaves it facing
   * the point with a clear straight line ahead, or null (no way within the leg budget → forbidden cursor). Memoised for
   * the cursor, which asks every frame. `men`: men on foot count as obstacles too (replanning round a teammate who
   * stands on the turning arc — a commando does not step aside for his own car).
   */
  _planDrive(x, z, { men = false } = {}) { return drain(this.planDriveGen(x, z, { men })); }

  /**
   * _planDrive as a generator, sliced with `pause` (vehicle-maneuver searchPlan): it fills the same memo, so a drive
   * order given right after (the same point, pose and speed) takes its plan at once. A planner that hands the frame back
   * between slices without ticking (tools/solutions/driver.mjs) gets the very plan the order would have made.
   */
  * planDriveGen(x, z, { men = false, pause = null } = {}) {
    const fv = this.world?.grid?.fireCells && this.driver?.faction === 'player' ? this.world.grid.fireVersion : 0; // (what burns: world/fires.js)
    const key = `${x.toFixed(2)},${z.toFixed(2)}|${this.x.toFixed(3)},${this.z.toFixed(3)},${this.heading.toFixed(4)}|${this.fast ? 1 : 0}|${men ? 1 : 0}${fv ? `|f${fv}` : ''}`;
    const memo = this._planMemo || (this._planMemo = new Map());
    if (memo.has(key)) return memo.get(key);
    let had = this._hadCells(), out = yield* this._planDriveSearch(x, z, had, { men, pause });
    // a hull parked tight — its plan margin already touching what stands round it on both sides, as the straight drive's
    // nose probes let it into a slot that margin calls blocked (the motorcycle stopped between M4's pier shed and the
    // woodpile) — would never be planned out again: it plans its way out at the clearance it moves with (MOVE_MARGIN)
    if (!out && had.size) {
      had = this._hadCells(this.x, this.z, this.heading, MOVE_MARGIN);
      out = yield* this._planDriveSearch(x, z, had, { men, pause, margin: MOVE_MARGIN });
    }
    if (memo.size > 24) memo.clear();
    memo.set(key, out);
    return out;
  }

  /** planDriveGen's search with the plan margin `margin` (the cells in `had` overlapped where it stands don't count). */
  * _planDriveSearch(x, z, had, { men = false, pause = null, margin = POSE_MARGIN } = {}) {
    const tol = CONFIG.vehicles.alignDeg * DEG, T = { x, z }, d0 = hypot2(x - this.x, z - this.z);
    const free0 = this._planFree(had, { men, margin }), free = pause?.charge ? (px, pz, h) => { pause.charge(); return free0(px, pz, h); } : free0;
    const plan = yield* planManeuverGen({ x: this.x, z: this.z, h: this.heading }, {
      pause,
      R: this.def.turnRadius, target: T, tol,
      free,
      // facing it with a clear line, and that line brings it nearer than it is now (not back up only to hit the same wall)
      goal: (p) => {
        if (Math.abs(headingError(p, T)) > tol || hypot2(x - p.x, z - p.z) <= 0.5) return false;
        // (only whether the line gets far enough: r ≥ 0.5 and d − r < d0 − 0.5 — the probe stops once it does)
        const d = hypot2(x - p.x, z - p.z), need = Math.max(0.5, d - d0 + 0.5 + 1e-6);
        const r = this.straightReach(x, z, p.x, p.z, need);
        return r >= 0.5 && d - r < d0 - 0.5;
      },
      maxRev: Math.max(4, this.def.size[0] * 1.2), maxNodes: 2500, // (an unreachable click gives up in ~0.2 s)
    });
    return plan ? { legs: plan.legs, had: [...had] } : null;
  }

  /** Maneuver state carried in `goal.man` (plain data: saved and restored with the goal). */
  _maneuver(plan, cruise = false) {
    if (!plan?.legs.length) return null;
    const legs = plan.legs.map((l) => ({ ...l, done: 0 }));
    // a route plan (cruise) drives its last run at route speed and rolls on into the next leg; shunting runs before
    // the last change of gear go at maneuvering speed
    let run = legs.length - 1;
    while (run > 0 && legs[run - 1].dir === legs[run].dir) run--;
    return { legs, i: 0, pause: 0, had: [...(plan.had || [])], blockedT: 0, cruise: cruise ? run : -1, replans: plan.replans || 0 };
  }

  /**
   * One step of a multi-point turn: the current leg's arc, forward or in reverse, easing in and out; a short pause at
   * each change of gear. Something new in the way (a man, another hull) holds it; after 1.5 s the plan is dropped and
   * the caller plans again from where the hull stands.
   * @returns {boolean} true while the maneuver is still running
   */
  _stepManeuver(dt, g) {
    const m = g.man, leg = m?.legs[m.i];
    if (!leg) { if (g) g.man = null; return false; }
    if (m.pause > 0) { m.pause -= dt; this.speed = 0; this.steerK = leg.k; this.reversing = leg.dir < 0; return true; } // the wheel turns over
    const cruise = m.cruise >= 0 && m.i >= m.cruise && (leg.dir > 0 || g.reverse);
    const legMax = (l) => (cruise ? Math.min(this.maxSpeed || this.def.slow, l.dir < 0 ? REV_CRUISE : Infinity, Math.abs(l.k) > 1e-6 ? Math.sqrt(LAT_ACC / Math.abs(l.k)) : Infinity)
      : Math.min(this.maxSpeed || this.def.slow, l.dir > 0 ? MAN_FWD : MAN_REV));
    // brake for the end of the run in this gear (a change of lock alone happens on the move; a route plan rolls on)
    // and ahead of a tighter bend coming up
    const rollOn = cruise && m.rollOn !== false;
    let vmax = legMax(leg), rem = rollOn ? Infinity : leg.len - leg.done, ahead = leg.len - leg.done;
    for (let j = m.i + 1; j < m.legs.length && m.legs[j].dir === leg.dir; j++) {
      if (!rollOn) rem += m.legs[j].len;
      if (ahead < 12) vmax = Math.min(vmax, Math.sqrt(legMax(m.legs[j]) ** 2 + 2 * MAN_ACC * ahead));
      ahead += m.legs[j].len;
    }
    const was = this.speed;
    const acc = cruise ? Math.max(MAN_ACC, (this.maxSpeed || 3) * 2) : MAN_ACC;
    this.speed = this.speed > vmax ? Math.max(vmax, this.speed - 6 * dt)
      : Math.max(0.3, Math.min(vmax, Math.sqrt(2 * (cruise ? 3.5 : MAN_ACC) * rem), this.speed + acc * dt));
    const ds = Math.min(leg.len - leg.done, this.speed * dt);
    const q = arcStep(this.x, this.z, this.heading, leg.dir * ds, leg.k);
    this.reversing = leg.dir < 0;
    this.steerK = leg.k;
    const had = m.hadSet || (m.hadSet = new Set(m.had));
    // the plan already cleared the ground (cliffs, walls, eaves, ramps): on the move only what comes and goes is checked
    let blocked = !this._dynFree(q.x, q.z, q.h, had), wait = 1.5;
    this._blocker = null;
    if (blocked && !g.strict) {
      // a route: at a shut gate it waits for it to open; for another hull it waits a while before going round
      const why = this._blockedBy(q.x, q.z, q.h, had);
      wait = why === 'gate' ? Infinity : why === 'vehicle' ? 4 : 1;
      if (why === 'vehicle' && this._yield(q, m, g)) return true;
    }
    if (!blocked) {
      const under = this._bodiesUnder(q.x, q.z, q.h);
      if (under.length) {
        if (this._lethal()) for (const u of under) this._runoverKill(u);
        else if (this._stepAside(under, q.x, q.z, q.h).length) { blocked = true; wait = g.strict ? 1.5 : 3; g.menInWay = true; }
      }
    }
    if (blocked) {
      this.speed = 0;
      this.blockedT = (this.blockedT || 0) + dt;
      if ((m.blockedT += dt) > wait) { g.man = null; g.replans = Math.max(g.replans || 0, m.replans || 0) + 1; g.dropped = true; } // replanned from here by the caller
      return true;
    }
    this.blockedT = 0;
    m.blockedT = 0;
    if (was === 0 && m.i === 0 && leg.done === 0) this.world?.events.emit('vehicle:move', { vehicle: this, speed: this.speed, reverse: leg.dir < 0 });
    this.x = q.x; this.z = q.z; this.heading = q.h;
    if (leg.dir > 0) this._breakBarriers();
    leg.done += ds;
    if (leg.done >= leg.len - 1e-6) {
      m.i++;
      const next = m.legs[m.i];
      if (next && next.dir !== leg.dir) { // stop, change gear (the wheel turns over meanwhile)
        this.speed = 0;
        m.pause = GEAR_PAUSE;
        this.world?.events.emit('vehicle:gear', { vehicle: this, reverse: next.dir < 0 });
      } else if (!next) {
        g.man = null; this.reversing = false;
        if (this._yieldWait) { this.waitT = this._yieldWait; this._yieldWait = 0; this.speed = 0; } // gave way: a moment's pause
      }
    }
    return true;
  }

  /**
   * How far (m) the hull first backs up (> 0) or pulls forward (< 0) before it can turn toward (x, z) without
   * sweeping into anything: 0 = turn where it stands, null = not within MAX_BACKUP either way (backing up preferred
   * at equal distance: the way it came in is known to be clear).
   */
  turnPlan(x, z) {
    if (!this.world || this.isBoat) return 0;
    const st = CONFIG.vehicles.probeStep, open = { 1: true, [-1]: true };
    for (let b = 0; b <= MAX_BACKUP + 1e-6; b += st) {
      for (const sg of b > 0 ? [1, -1] : [1]) {
        if (!open[sg]) continue;
        const dir = sg > 0 ? this.heading + Math.PI : this.heading, c = Math.cos(dir), s = Math.sin(dir);
        const ox = this.x + c * b, oz = this.z + s * b;
        if (b > 0 && !this._nosePoints(ox, oz, dir).every(([px, pz]) => this.passableAt(px, pz))) { open[sg] = false; continue; }
        const want = angleTo(ox, oz, x, z);
        if (Math.abs(angleDiff(this.heading, want)) <= CONFIG.vehicles.alignDeg * DEG || this._turnClear(ox, oz, this.heading, want)) return sg * b;
      }
      if (!open[1] && !open[-1]) return null;
    }
    return null;
  }

  /** Can the operator's straight-line click at (x, z) move the vehicle at all? (cursor feedback) */
  canDriveTo(x, z) {
    if (!this.driveable || this.destroyed || this.vehicleKind === 'emplacement') return false;
    if (this.world?.driveRules?.some((r) => r(this, x, z) === false)) return false; // MISSIONS rules (M20 no rowing upstream)
    if (this._there(x, z)) return true; // already there: the order is done (driveTo stops it)
    if (this.arcDrive && this.world) return !!this._planDrive(x, z); // car-steered: a multi-point turn, then the straight line
    const b = this.turnPlan(x, z);
    if (b == null) return false;
    const c = Math.cos(this.heading + Math.PI), s = Math.sin(this.heading + Math.PI); // (b < 0: pulled forward)
    return this.straightReach(x, z, this.x + c * b, this.z + s * b) >= DRIVE_MIN;
  }

  /** Is (x, z) where the hull already is (closer than DRIVE_MIN to its centre)? */
  _there(x, z) { return hypot2(x - this.x, z - this.z) < DRIVE_MIN; }

  /**
   * §3.7 drive: turn in place toward (x, z), then drive in a STRAIGHT line at slow (click) or fast
   * (double-click) speed; the vehicle stops at the first blocking cell. Motorcycles have one speed.
   * @returns {boolean} false when the vehicle can't move that way
   */
  driveTo(x, z, fast = false) {
    if (!this.world || this.destroyed || !this.def.fast || this.vehicleKind === 'emplacement' || this.def.rail) return false;
    // §3.7 ramming: reachability is judged at the ordered speed (a fast order goes through barriers)
    const wasFast = this.fast;
    this.fast = !!fast || !!this.def.fastOnly;
    if (!this.canDriveTo(x, z)) { this.fast = wasFast; return false; }
    if (this._there(x, z)) { this._halt(); return true; } // a click on the spot it has reached: it stops there
    this.maxSpeed = this.fast ? this.def.fast : this.def.slow;
    this.path = null;
    this.goal = this.arcDrive ? { x, z, strict: true, man: this._maneuver(this._planDrive(x, z)) }
      : { x, z, strict: true, back: this.turnPlan(x, z) || 0 };
    return true;
  }

  /**
   * Follow a scripted route of straight segments (AI patrols / exits; no A*). Each waypoint may carry
   * `wait` (s), or `reverse` (that leg is driven backwards: a lorry backing down a dead end to its pickup).
   * @param {{x:number,z:number,wait?:number,reverse?:boolean}[]} pts @param {{fast?:boolean, speed?:number, reverse?:boolean}} [o]
   */
  followPath(pts, o = {}) {
    if (!pts?.length || this.destroyed) return false;
    this.fast = !!o.fast;
    this.maxSpeed = o.speed ?? (this.fast ? this.def.fast : this.def.slow);
    this.path = pts.map((p) => ({ ...p, ...(o.reverse ? { reverse: true } : null) }));
    this.pathIndex = 0;
    this.goal = { ...this.path[0], strict: false };
    return true;
  }

  /** Legacy (placeholder API): land vehicles path over land (A*), boats straight over water. */
  moveTo(x, z) {
    if (!this.world || this.destroyed || !this.def.fast) return false;
    const path = this.isBoat ? (this.straightReach(x, z) >= hypot2(x - this.x, z - this.z) - 0.5 ? [{ x, z }] : null)
      : this.world.findPath(this.x, this.z, x, z, { swim: false });
    if (!path) return false;
    return this.followPath(path, { fast: true });
  }

  /** Stop now (keeps the route cleared). */
  stop() { this._halt(); }

  _halt() {
    const was = this.speed > 0 || !!this.goal;
    this.path = null;
    this.goal = null;
    this.speed = 0;
    this.reversing = false;
    this.steerK = 0;
    if (was && this.world) this.world.events.emit('vehicle:stop', { vehicle: this });
  }

  /**
   * Order from a commando inside (commando.issue hook): 'move' → driveTo (run = double-click = fast);
   * 'stop' → halt. Only the operator steers; passengers' orders are refused.
   * @returns {boolean}
   */
  handleOrder(unit, order) {
    if (!order) return false;
    if (order.type === 'stop') { if (unit === this.driver) this._halt(); return true; }
    if (order.type !== 'move') return false;
    const w = this.world;
    const say = (text) => { w?.events.emit('message', { text: `${unit.nickname || unit.role}: ${text}`, kind: 'warn', unit }); return false; };
    if (unit !== this.driver) return say(this.driver ? 'only the operator steers.' : `I can't drive this.`);
    if (this.vehicleKind === 'emplacement') return say('the gun is fixed.');
    if (!this.driveTo(order.x, order.z, !!order.run)) {
      w?.events.emit('ui:cursor', { cursor: 'forbidden', x: order.x, z: order.z });
      return say(`can't get there in a straight line.`);
    }
    return true;
  }

  // ---------------------------------------------------------------- per-step update

  update(dt) {
    if (this._pendingOccupants) this._relinkOccupants();
    if (this.destroyed) {
      this._updateWreck(dt);
      this.model.update?.(dt, this);
      return;
    }
    this.brain?.update(dt);
    if (this.def.rail) this._updateRail(dt);
    else if (this.goal) this._updateDrive(dt);
    if (this.speed > 0.05 && this.def.runover) this._runover();
    this._updateWeapons(dt);
    for (const u of this.occupants) { u.x = this.x; u.z = this.z; u.heading = this.heading; u.snap?.(); }
    // placement rule (d): the barrel never swings through a wall — closed arcs are skipped, low ones lift it
    const arc = this.gunArc();
    // (every angle closed — the housing under an overhang: the turret stays where it is, barrel level)
    if (arc && !arc.some((v) => v !== Infinity)) { this.turretHeading = this._turretKeep ?? this.turretHeading; this.model.setGunLift?.(0); }
    else if (arc) { this.turretHeading = clampTraverse(arc, this.turretHeading); this.model.setGunLift?.(liftAt(arc, this.turretHeading)); }
    this._turretKeep = this.turretHeading;
    this.model.setTurretHeading?.(this.turretHeading - this.heading);
    // a 'once' train between its passes: its drawn consist runs in / out past the map edge (visual only)
    this.model.update?.(dt, this.def.rail ? this._runoutTick() : this);
  }

  /** One step of the straight-line drive / scripted route (§3.7). */
  _updateDrive(dt) {
    if (this.arcDrive) return this._updateArcDrive(dt);
    if (this.waitT > 0) { this.waitT -= dt; this.speed = 0; return; }
    const g = this.goal;
    const d = hypot2(g.x - this.x, g.z - this.z);
    if (d < (g.strict ? 0.3 : 0.8)) return this._nextWaypoint();
    // player driving with no room to turn: back up first (turnPlan), slow, the rear probed like a nose
    // (back < 0: no room behind either, it pulls forward first)
    if (g.strict && g.back) {
      const bh = this.heading + (g.back > 0 ? Math.PI : 0), mv = Math.min(Math.abs(g.back), this.def.slow * dt);
      const bx = this.x + Math.cos(bh) * mv, bz = this.z + Math.sin(bh) * mv;
      if (!this._nosePoints(bx, bz, bh).every(([px, pz]) => this.passableAt(px, pz))) { this._halt(); return; }
      this.x = bx; this.z = bz; g.back -= Math.sign(g.back) * mv; this.speed = 0;
      if (Math.abs(g.back) < 1e-6) g.back = 0;
      return;
    }
    const want = angleTo(this.x, this.z, g.x, g.z);
    const diff = Math.abs(angleDiff(this.heading, want));
    const h0 = this.heading;
    const turned = turnTowardsAngle(this.heading, want, this.def.turn * dt);
    // Player driving: turn in place first (its corners never sweep into a wall or the eaves: rule d), then a straight
    // line. Routes (AI) turn while rolling.
    if (g.strict && diff > CONFIG.vehicles.alignDeg * DEG && !this.isBoat && !this._turnClear(this.x, this.z, this.heading, turned)) { this._halt(); return; }
    this.heading = turned;
    // turning in place / in a bend never swings the hull over a man on the ground (body clearance)
    if (this.heading !== h0 && !this._lethal() && this._stepAside(this._bodiesUnder(this.x, this.z, this.heading), this.x, this.z, this.heading).length) {
      this.heading = h0;
      return this._bodyBlocked(g, dt);
    }
    if (g.strict && diff > CONFIG.vehicles.alignDeg * DEG) { this.speed = 0; return; }
    if (!g.strict && diff > Math.PI / 3) { this.speed = 0; return; } // routes: sharp bends / reversals turn in place
    const was = this.speed;
    // routes: slow down in bends so the turning circle (v / turn rate) still reaches the waypoint
    const target = g.strict ? this.maxSpeed
      : Math.min(this.maxSpeed * Math.max(0.25, Math.cos(Math.min(diff, Math.PI / 2))), diff > 0.2 ? Math.max(0.8, this.def.turn * d * 0.5) : Infinity);
    // after a gate smash the vehicle claws its speed back slowly (world/breakables.js applyRamResponse)
    const acc = this.ramDrag > 0 ? ((this.ramDrag = Math.max(0, this.ramDrag - dt)), 0.12) : 1;
    this.speed = Math.min(target, this.speed + this.maxSpeed * 2 * acc * dt);
    const step = Math.min(d, this.speed * dt);
    const h = g.strict ? want : this.heading;
    const nx = this.x + Math.cos(h) * step, nz = this.z + Math.sin(h) * step;
    const ahead = CONFIG.vehicles.probeStep;
    const clear = this._nosePoints(nx + Math.cos(h) * ahead, nz + Math.sin(h) * ahead, h, g.strict).every(([px, pz]) => this.passableAt(px, pz))
      && (g.strict || !this._closedGateAt(nx + Math.cos(h) * (this.def.size[0] / 2 + ahead), nz + Math.sin(h) * (this.def.size[0] / 2 + ahead)));
    if (!clear) {
      if (g.strict) { if (this.speed > 0.5) bumpGate(this); this._halt(); return; } // §3.7 stops at the first blocking cell (a closed gate there bows: §3.7 addendum)
      this.speed = 0; // routes wait until the way is clear (e.g. a vehicle parked on the road)
      this.blockedT = (this.blockedT || 0) + dt;
      return;
    }
    // a man's body (a crawler's legs, a prone head) in the hull's way: at run-over speed he is run over (§3.7),
    // otherwise the vehicle stops short of him — it never rolls over him and leaves him alive under the chassis
    const under = this._bodiesUnder(nx, nz, h);
    if (under.length) {
      if (this._lethal()) for (const u of under) this._runoverKill(u);
      else if (this._stepAside(under, nx, nz, h).length) return this._bodyBlocked(g, dt);
    }
    this.blockedT = 0;
    if (g.strict) this.heading = want;
    this.x = nx;
    this.z = nz;
    this._breakBarriers();
    if (was === 0 && this.speed > 0) this.world?.events.emit('vehicle:move', { vehicle: this, speed: this.maxSpeed });
  }

  /**
   * One step of a car-steered drive (arcDrive). The player's order: the planned multi-point turn (goal.man), then the
   * straight line, the heading easing onto it no faster than the turning circle allows. A route: arcs through the
   * waypoints (pure pursuit, the bend begun early enough that the turning circle joins the next leg), slowing in
   * bends; a waypoint behind or inside the turning circle gets a multi-point turn. Every pose is the whole hull's.
   */
  _updateArcDrive(dt) {
    if (this.waitT > 0) { this.waitT -= dt; this.speed = 0; return; }
    const g = this.goal;
    if (g.man && this._stepManeuver(dt, g)) return;
    if (!g.strict && g.dropped && !g.man) { g.dropped = false; g.planned = false; } // dropped while stuck: plan again from here
    const d = hypot2(g.x - this.x, g.z - this.z);
    if (g.strict && d < 0.3) { this.reversing = false; this.steerK = 0; return this._nextWaypoint(); }
    return g.strict ? this._arcStraight(dt, g, d) : this._arcRoute(dt, g, d);
  }

  /** The player's straight line after the turn (§3.7: stops at the first blocking cell). */
  _arcStraight(dt, g, d) {
    const R = this.def.turnRadius, want = angleTo(this.x, this.z, g.x, g.z);
    if (Math.abs(angleDiff(this.heading, want)) > CONFIG.vehicles.alignDeg * DEG * 2.5 && this.speed < 0.05) {
      // pushed off the line (a man in the way of the turn, a replanned turn): turn again from here — round the men
      // who held it up; no way round them (or held up again and again): the order ends where it stands (§3.7)
      if ((g.replans || 0) > 3) return this._halt();
      // (sliced like a route plan, _arcRoute: the hull stands while it plans, a budget of pose tests a tick)
      let job = this._driveJob;
      if (!job || job.g !== g) job = this._driveJob = { g, it: this.planDriveGen(g.x, g.z, { men: !!g.menInWay, pause: routePause(this.world) }) };
      const r = job.it.next();
      if (!r.done) { this.speed = 0; return; }
      this._driveJob = null;
      g.man = this._maneuver(r.value);
      if (!g.man) this._halt();
      return;
    }
    this.reversing = false;
    const was = this.speed;
    const acc = this.ramDrag > 0 ? ((this.ramDrag = Math.max(0, this.ramDrag - dt)), 0.12) : 1;
    this.speed = Math.min(this.maxSpeed, this.speed + this.maxSpeed * 2 * acc * dt);
    const step = Math.min(d, this.speed * dt);
    const h = turnTowardsAngle(this.heading, want, step / R);
    this.steerK = step > 1e-6 ? angleDiff(this.heading, h) / step : 0;
    const nx = this.x + Math.cos(h) * step, nz = this.z + Math.sin(h) * step, ahead = CONFIG.vehicles.probeStep;
    if (!this._nosePoints(nx + Math.cos(h) * ahead, nz + Math.sin(h) * ahead, h).every(([px, pz]) => this.passableAt(px, pz))) {
      if (this.speed > 0.5) bumpGate(this);
      this._halt();
      return;
    }
    const under = this._bodiesUnder(nx, nz, h);
    if (under.length) {
      if (this._lethal()) for (const u of under) this._runoverKill(u);
      else if (this._stepAside(under, nx, nz, h).length) return this._bodyBlocked(g, dt);
    }
    this.blockedT = 0;
    this.heading = h; this.x = nx; this.z = nz;
    this._breakBarriers();
    if (was === 0 && this.speed > 0) this.world?.events.emit('vehicle:move', { vehicle: this, speed: this.maxSpeed });
  }

  /** Cells the hull overlapped where this route leg began (a parked spawn by a wall), cached per goal. */
  _goalHad(g) {
    const m = this._hadMemo || (this._hadMemo = new WeakMap());
    if (!m.has(g)) m.set(g, this._hadCells());
    return m.get(g);
  }

  /**
   * Plan the route leg to point `g` with the hull's real footprint and turning circle: the pursuit arc when it is clear,
   * else a way round what is in the way, or a multi-point turn when the point lies behind (vehicle-maneuver.js).
   * Shut gates count as open (the hull waits at them). `reach`: how close it must come (a corner is cut by the
   * turning circle).
   */
  _planRoute(g, reach = 0.75) { return drain(this._planRouteGen(g, reach)); }

  /** _planRoute as a generator, sliced with `pause` (see _arcRoute). */
  * _planRouteGen(g, reach = 0.75, pause = null) {
    // a route leg that finds no way from this very pose even with every other hull out of the way finds none again
    // while the map (grid version) and the gates stay as they are: no new search (its turn / reach search, ~150 ms,
    // every 3 s of a hull stuck for good: M11's N half-track at the fallen tunnel, the team's half-track driving about
    // near its goal). Men on foot can move off: a plan round them is always searched.
    const key = g.menInWay ? null : this._routeFailKey(g, reach);
    if (key && this._routeFail === key) return null;
    const plan = yield* this._planRouteSearchGen(g, reach, { pause });
    // (failed: would it with the other hulls gone? if not, it stays failed until the map changes)
    if (plan || !key) { this._routeFail = null; return plan; }
    const short = g.short; // (the probe leaves the leg as the real search left it)
    this._routeFail = (yield* this._planRouteSearchGen(g, reach, { noHulls: true, pause })) ? null : key;
    if (short === undefined) delete g.short; else g.short = short;
    return plan;
  }

  /** What a route plan from here depends on but the other hulls (see _planRoute): the pose, the leg, the map, the gates. */
  _routeFailKey(g, reach) {
    const w = this.world, r = (v, q = 100) => Math.round(v * q);
    let gates = 0;
    for (const o of w.interactables || []) if (o.destroyed && (o.barrier || o.interactKind === 'door' || o.gate)) gates++;
    const fv = w.grid.fireCells && this.driver?.faction === 'player' ? w.grid.fireVersion : 0; // (what burns: world/fires.js)
    return `${r(this.x)},${r(this.z)},${r(this.heading, 1000)}|${r(g.x)},${r(g.z)},${r(reach)},${g.reverse ? 1 : 0}|${w.grid.version}|${gates}${fv ? `|f${fv}` : ''}`;
  }

  _planRouteSearch(g, reach = 0.75, opts = {}) { return drain(this._planRouteSearchGen(g, reach, opts)); }

  * _planRouteSearchGen(g, reach = 0.75, { noHulls = false, pause = null } = {}) {
    const had = this._hadCells(), R = this.def.turnRadius, tol = 5 * DEG;
    const free0 = this._planFree(had, { gatesOpen: true, men: !!g.menInWay, noHulls }), maxRev = Math.max(5, this.def.size[0] * 1.4);
    const free = pause?.charge ? (x, z, h) => { pause.charge(); return free0(x, z, h); } : free0; // (a sliced search pays per pose)
    if (g.reverse) {
      // backing down to the point: the pursuit line in the hull's reversed frame (its tail leads)
      const back = pursuitLegs({ x: this.x, z: this.z, h: this.heading + Math.PI }, { x: g.x, z: g.z }, { R, reach, free: (x, z, h) => free(x, z, h - Math.PI) });
      if (back) return { legs: back.legs.map((l) => ({ dir: -1, k: -l.k, len: l.len })), had: [...had], replans: g.replans || 0 };
    }
    let start = { x: this.x, z: this.z, h: this.heading }, pre = null, T = { x: g.x, z: g.z };
    // a route point laid for the hull centre too close to a wall (the end of a patrol): the driver stops short of it
    const bh = angleTo(this.x, this.z, T.x, T.z), fits = (x, z) => [0, 1, -1, 2, -2, 3, -3, 4].some((k) => free(x, z, bh + (k * Math.PI) / 8));
    if (!fits(T.x, T.z)) {
      // the nearest spot round it where the hull fits (any heading), short of it along the way first
      let best = null;
      for (let r = 0.5; r <= 6 && !best; r += 0.5) {
        for (let a = 0; a < 16; a++) {
          const th = bh + Math.PI + (a % 2 ? 1 : -1) * Math.ceil(a / 2) * (Math.PI / 8), x = T.x + Math.cos(th) * r, z = T.z + Math.sin(th) * r;
          if (fits(x, z)) { best = { x, z }; break; }
        }
      }
      if (best) { T = best; g.short = { ...best }; }
    }
    // the point behind or inside the turning circle: turn round first (a multi-point turn), then drive to it
    if (Math.abs(headingError(start, T)) > Math.PI / 2 || Math.abs(2 * Math.sin(headingError(start, T)) / Math.max(0.1, hypot2(T.x - start.x, T.z - start.z))) > 1 / R) {
      pre = yield* planManeuverGen(start, {
        R, target: T, tol, free, maxRev, maxNodes: 6000, pause,
        goal: (p) => {
          if (Math.abs(headingError(p, T)) > tol) return false;
          const run = Math.min(3, hypot2(T.x - p.x, T.z - p.z) - reach), c = Math.cos(p.h), s = Math.sin(p.h);
          for (let t = 0.5; t <= run + 1e-6; t += 0.5) if (!free(p.x + c * t, p.z + s * t, p.h)) return false;
          return true;
        },
      });
      if (pre) start = pre.end;
    }
    const rest = hypot2(T.x - start.x, T.z - start.z) <= reach ? { legs: [] } : yield* planReachGen(start, {
      R, target: T, reach, free, maxRev, maxNodes: 6000, revCost: 3, gearCost: 6, pause,
      h: (p) => Math.max(0, hypot2(T.x - p.x, T.z - p.z) - reach) + Math.max(0, Math.abs(headingError(p, T)) - Math.PI / 3) * R * 0.5,
    });
    if (!rest) return null;
    return { legs: [...(pre?.legs || []), ...rest.legs], had: [...had], replans: g.replans || 0 };
  }

  /** A route leg (AI patrols, scripted escape vehicles): planned once, then driven; replanned when it gets stuck. */
  _arcRoute(dt, g, d) {
    const R = this.def.turnRadius;
    // a corner is taken on the turning circle: the leg ends where the arc into the next one begins
    const cur = this.path?.[this.pathIndex], next = this.path?.[this.pathIndex + 1];
    let reach = g.reach ?? 0.75;
    if (g.reach == null && next && !(cur?.wait > 0)) {
      const th = Math.abs(angleDiff(angleTo(this.x, this.z, g.x, g.z), angleTo(g.x, g.z, next.x, next.z)));
      if (th < 2.4) reach = Math.max(reach, Math.min(R * Math.tan(th / 2), 0.5 * hypot2(next.x - g.x, next.z - g.z)) + 0.3);
    }
    if (d <= reach + 0.05 || (g.short && hypot2(g.short.x - this.x, g.short.z - this.z) <= Math.max(0.8, reach + 0.05))) return this._nextWaypoint();
    if (!g.planned && (g.replans || 0) < 4) {
      // the search runs sliced: at most the world's per-tick planning budget (routeBudget) of pose tests a tick, the
      // hull standing still till its plan is ready (a lorry turning in a cramped lane plans for ~100 ms: never in one
      // frame). A count, not a clock: the same ticks on every machine, headless or drawn.
      let job = this._routeJob;
      if (!job || job.g !== g) {
        g.reach = reach; // (fixed for this leg: the plan ends there)
        job = this._routeJob = { g, it: this._planRouteGen(g, reach, routePause(this.world)) };
      }
      const r = job.it.next();
      if (!r.done) { this.speed = 0; this.reversing = false; return; }
      this._routeJob = null;
      g.planned = true;
      const plan = r.value;
      if (plan && !plan.legs.length) return this._nextWaypoint(); // already as close as it gets
      g.man = this._maneuver(plan, true);
      // it rolls on into the next leg, but brakes to a stop at the end of the route or at a halt
      if (g.man) { g.man.rollOn = !!next && !(cur?.wait > 0); return; }
    }
    // no plan (nothing found yet): wait where it stands, try again every few seconds
    this.speed = 0;
    this.reversing = false;
    this.blockedT = (this.blockedT || 0) + dt;
    if (this.blockedT > 3) { this.blockedT = 0; g.planned = false; g.replans = (g.replans || 0) + 1; if (g.replans >= 4) g.replans = 0; }
  }

  /** Advance a scripted route (followPath) or finish the drive. */
  _nextWaypoint() {
    if (!this.path) { this._halt(); return; }
    const cur = this.path[this.pathIndex];
    if (cur?.wait > 0) { this.waitT = cur.wait; this.speed = 0; }
    this.pathIndex++;
    if (this.pathIndex >= this.path.length) {
      const done = this.path;
      this.path = null;
      this.goal = null;
      this.speed = 0;
      this.world?.events.emit('vehicle:stop', { vehicle: this });
      this.brain?.onRouteEnd?.(done);
      return;
    }
    const p = this.path[this.pathIndex];
    this.goal = { x: p.x, z: p.z, strict: false, ...(p.reverse ? { reverse: true } : null) };
  }

  /** §3.7 ramming: barriers and light gates in the nose break at fast speed. */
  _breakBarriers() {
    if (!this.fast || !this.world?.interactables) return;
    const [nx, nz] = this._nosePoints(this.x, this.z, this.heading)[0];
    for (const o of this.world.interactables) {
      if (o.destroyed || !(o.barrier || o.light || o.interactKind === 'barrier')) continue;
      if (o.ramBreak) { // gate smash (world/breakables.js): contact at the gate plane, outcome from J = m·v
        if (o.open || !inContact(this, o)) continue;
        const r = ramGate(this, o);
        if (r.outcome !== 'hold') o.ramBreak(this);
        applyRamResponse(this, o, r);
        if (r.outcome === 'hold') return;
        continue;
      }
      if (hypot2(o.x - nx, o.z - nz) > (o.radius || 1.5) + 0.5) continue;
      if (o.destroy) o.destroy(this, 'ram'); else o.takeDamage?.(KILL, this, 'ram');
      o.destroyed = true;
      this.world.events.emit('structure:destroyed', { id: o.tag ?? o.id, type: o.interactKind || 'barrier', owner: this });
    }
  }

  // ---------------------------------------------------------------- run-over (§3.7 ATROPELLO) and trains

  /** Units on foot inside an oriented box [from..to] ahead of (x, z, h), ±half across. */
  _unitsInBox(from, to, half, x = this.x, z = this.z, h = this.heading) {
    const w = this.world;
    if (!w) return [];
    const c = Math.cos(h), s = Math.sin(h);
    const r = Math.max(Math.abs(from), Math.abs(to)) + half;
    return w.entitiesInRadius(x, z, r, (u) => (u.kind === 'commando' || u.kind === 'enemy') && u.alive
      && !u.vehicle && u.state !== 'inVehicle' && !u.underwater && !((u.y || 0) > 1.5)).filter((u) => {
      const dx = u.x - x, dz = u.z - z;
      const along = dx * c + dz * s, across = -dx * s + dz * c;
      return along >= from && along <= to && Math.abs(across) <= half;
    });
  }

  /**
   * §3.7: at fast speed (actual speed ≥ CONFIG.vehicles.runoverSpeedFrac × def.fast) anyone on foot in the front sensor box (1.8–5.4 m ahead, ±1.35 m) dies silently,
   * friends included. At slow speed enemies step aside, turn and shoot (a commando driver taints it).
   */
  _runover() {
    const [from, to, half] = CONFIG.vehicles.runoverBox;
    const dir = this.reversing ? Math.PI : 0;
    // The kill needs the vehicle actually travelling at fast speed, not just a fast order: a truck
    // still accelerating from standstill applies the slow-speed rule.
    const lethal = this.fast && this.speed >= (this.def.fast || 0) * CONFIG.vehicles.runoverSpeedFrac;
    for (const u of this._unitsInBox(from, to, half, this.x, this.z, this.heading + dir)) {
      if (lethal) {
        u.die?.('runover', this.driver || this);
        this.world.events.emit('vehicle:runover', { vehicle: this, victim: u });
      } else if (u.kind === 'enemy') {
        if (u.stepAside && this.world.time < u.stepAside.until && u.path) continue; // already on his way out
        const side = this.heading + Math.PI / 2;
        const sgn = (-(u.x - this.x) * Math.sin(this.heading) + (u.z - this.z) * Math.cos(this.heading)) >= 0 ? 1 : -1;
        const D = CONFIG.vehicles.runoverDodge;
        const nx = u.x + Math.cos(side) * D * sgn, nz = u.z + Math.sin(side) * D * sgn, g = this.world.grid;
        // he runs there (straight, over walkable ground), then turns to face it — never a jump
        const hd = angleTo(nx, nz, this.x, this.z);
        if (u.state === 'active' && g.walkableAt(nx, nz) && g.walkableLine(u.x, u.z, nx, nz)
          && u.walkStraight?.(nx, nz, { run: true, onArrive: () => { u.heading = hd; } })) u.stepAside = { by: this, until: this.world.time + 2.5 };
        else u.heading = angleTo(u.x, u.z, this.x, this.z);
        // (a man out cold or cuffed reports nothing; under BCD neither does one who takes no notice — the dozing lorry
        // driver, as boarding: _checkTaint)
        if (this.driver && this.driver.faction === 'player' && !u.ko && !(this.world?.rules?.id === 'BCD' && u.brain?.reacts?.() === false)) this.taint(u);
      }
    }
  }

  /** At run-over speed now (§3.7: a fast order AND the actual speed ≥ runoverSpeedFrac × fast)? */
  _lethal() {
    return !!this.def.runover && this.fast && this.speed >= (this.def.fast || 0) * CONFIG.vehicles.runoverSpeedFrac;
  }

  _runoverKill(u) {
    if (!u.alive) return;
    u.die?.(this.def.rail ? 'train' : 'runover', this.driver || this);
    this.world.events.emit('vehicle:runover', { vehicle: this, victim: u });
  }

  /**
   * A man in the way of a non-lethal move: the vehicle waits (blockedT); the player's straight drive gives up
   * (halts) after 1.5 s so a man lying in the way does not leave the order hanging.
   */
  _bodyBlocked(g, dt) {
    this.speed = 0;
    this.blockedT = (this.blockedT || 0) + dt;
    if (g?.strict && this.blockedT > 1.5) { this.blockedT = 0; this._halt(); }
  }

  /**
   * §3.7 slow rule for men the hull would touch: an enemy of the other side on his feet steps aside — he walks
   * (runs) straight to a free spot beside the hull placed at (x, z, h), over walkable ground, and turns to face it (a
   * commando driver taints him); the vehicle waits for him meanwhile. Returns who is still in the way: friends, men
   * lying down, men stepping aside and anyone with no free spot beside the hull — the vehicle stops for them.
   */
  _stepAside(under, x, z, h) {
    if (!under.length) return under;
    const R = hullRect(this, x, z, h), c = Math.cos(h), s = Math.sin(h), w = this.world;
    const side = this.driver?.faction ?? this.faction ?? 'enemy';
    return under.filter((u) => {
      if (u.kind !== 'enemy' || u.stance === 'crawl' || u.stance === 'downed' || u.state !== 'active') return true;
      // a man of the vehicle's own side: the hull plans round him; only one it has waited on for over 3 s (a sentry
      // planted on its route, every replan blocked by him: M6 e14 and the armoured car's turn-round) steps aside
      const own = u.faction === side;
      if (own && !(this.blockedT > 3)) return true;
      if (u.stepAside?.by === this && w.time < u.stepAside.until && u.path) return true; // on his way out
      const dx = u.x - x, dz = u.z - z, along = dx * c + dz * s, lat = -dx * s + dz * c;
      const off = R.hw + bodyShape(u.stance).r + 0.25;
      for (const sg of lat >= 0 ? [1, -1] : [-1, 1]) {
        const px = x + c * along - s * sg * off, pz = z + s * along + c * sg * off;
        if (!w.grid.walkableAt(px, pz) || !w.grid.walkableLine(u.x, u.z, px, pz)) continue;
        const hd = angleTo(px, pz, x, z);
        if (bodyRectGap(px, pz, hd, u.stance, R) < 0.1 || bodyGap(w, px, pz, hd, u.stance, this) < 0.1) continue;
        if (!u.walkStraight?.(px, pz, { run: true, onArrive: () => { u.heading = hd; } })) continue;
        u.stepAside = { by: this, until: w.time + 2.5 };
        // (under BCD a man who takes no notice — the dozing lorry driver — steps aside and reports nothing: _runover)
        if (!own && this.driver && this.driver.faction === 'player' && !(w?.rules?.id === 'BCD' && u.brain?.reacts?.() === false)) this.taint(u);
        return true;
      }
      return true;
    });
  }

  /**
   * Men on foot whose body (world/body-clearance.js: a disc standing; lying down a capsule along the heading and a
   * crawler's knees and toes, bodyRectGap) would be within `margin` of this hull placed at (x, z, h).
   */
  _bodiesUnder(x, z, h, margin = 0.05) {
    const w = this.world;
    if (!w || !isSolidHull(this)) return [];
    const R = hullRect(this, x, z, h);
    const reach = hypot2(R.hl, R.hw) + bodyReach('crawl') + 0.1 + margin;
    return w.entitiesInRadius(x, z, reach, (u) => (u.kind === 'commando' || u.kind === 'enemy') && u.alive
      && !u.vehicle && u.state !== 'inVehicle' && u.state !== 'carried' && !u.underwater && !((u.y || 0) > 1.5)
      && u.stance !== 'swim' && u.stance !== 'dive')
      .filter((u) => bodyRectGap(u.x, u.z, u.heading, u.stance, R) < margin);
  }

  /** Kill box of a rail vehicle (§3.7 [data] train: −31.5..+16 m along, ±3.4 m). */
  get killBox() {
    if (this.def.type === 'train') return CONFIG.vehicles.train.box;
    const [l, w] = this.def.size;
    return [-l / 2, l / 2 + 1, w / 2 + 0.2];
  }

  /**
   * Trains and trams (§3.7, §7.1 M4/M16): follow `spawn.track` (polyline, points may carry `wait`) on a
   * periodic `schedule` {period, speed, delay, mode:'once'|'pingpong'}. 'once' (train): appears, runs the
   * track, disappears, repeats every period. Kills everything on foot in the kill box; stops while a
   * vehicle is on the track ahead (the M4 motorcycle trick).
   */
  _updateRail(dt) {
    const track = this.track;
    if (!track || track.length < 2) return;
    const S = this.schedule;
    if (!this.railRunning) {
      this.railT -= dt;
      if (this.railT > 0) return;
      this.railRunning = true;
      this.hiddenRail = false;
      if (this.object3d) this.object3d.visible = true;
      this.railS = this.railDir > 0 ? 0 : this.trackLen;
      this._placeOnTrack();
      this.world?.events.emit('train:pass', { train: this });
      this.world?.events.emit('vehicle:move', { vehicle: this, speed: S.speed });
    }
    if (this.waitT > 0) { this.waitT -= dt; this.speed = 0; return; }
    const [from, to, half] = this.killBox;
    // A vehicle standing on the track ahead stops the train (§3.7).
    // `harmless` rail types (cable car, mine cart) run overhead / on their own rails: no kill box, never blocked.
    const harmless = !!this.def.harmless;
    const blocker = !harmless && this.world.vehicles.find((v) => v !== this && !v.removed && !v.def.rail && !v.destroyed
      && this._inBoxOf(v.x, v.z, 0, to + 1, half + Math.max(...v.def.size) / 2));
    // §7.1 M16: a tram with `accident` hitting a tanker blows it up as an "accident" (no alarm noise)
    if (blocker && blocker.def.tanker && (this.spawn.accident || this.schedule.accident)) {
      blocker.spawn.accident = true;
      blocker.destroy(this, 'accident');
    } else if (blocker) { if (this.speed > 0) this.world.events.emit('vehicle:stop', { vehicle: this }); this.speed = 0; return; }
    // §7.1 M19 damaged track (MISSIONS set-piece `rail_line`: a grenade on the rails): world.railBlocks [{x,z,r,active}]
    const rb = !harmless && this.world.railBlocks?.find((b) => b.active !== false && this._inBoxOf(b.x, b.z, 0, to + 1 + (b.r ?? 1), half + (b.r ?? 1)));
    if (rb) { if (this.speed > 0) this.world.events.emit('vehicle:stop', { vehicle: this }); this.speed = 0; return; }
    this.speed = S.speed;
    const prevS = this.railS;
    this.railS += this.railDir * S.speed * dt;
    // station stops (track points with `wait`)
    for (const p of this.trackStops) {
      if ((prevS - p.s) * (this.railS - p.s) < 0 || this.railS === p.s) { this.railS = p.s; this.waitT = p.wait; break; }
    }
    const end = this.railDir > 0 ? this.railS >= this.trackLen : this.railS <= 0;
    this.railS = Math.max(0, Math.min(this.trackLen, this.railS));
    this._placeOnTrack();
    for (const u of harmless ? [] : this._unitsInBox(from, to, half)) {
      u.die?.('train', this);
      this.world.events.emit('vehicle:runover', { vehicle: this, victim: u });
    }
    // …and anyone whose body reaches under the hull (a crawler's legs beside the rails) — not under a `harmless`
    // one (M20's mine cart ran over e40, whose beat crosses its rails, and left his body for e11 to find)
    for (const u of harmless ? [] : this._bodiesUnder(this.x, this.z, this.heading, 0)) this._runoverKill(u);
    if (end) {
      if (S.mode === 'pingpong') { this.railDir = -this.railDir; this.waitT = S.endWait ?? 5; return; }
      this.railRunning = false;
      this.hiddenRail = true;
      this.speed = 0;
      if (this.object3d) this.object3d.visible = false;
      this.railT = S.period;
      this.world.events.emit('vehicle:stop', { vehicle: this });
    }
  }

  _inBoxOf(x, z, from, to, half) {
    const c = Math.cos(this.heading), s = Math.sin(this.heading);
    const dx = x - this.x, dz = z - this.z;
    const along = dx * c + dz * s, across = -dx * s + dz * c;
    return along >= from && along <= to && Math.abs(across) <= half;
  }

  /** Set up track geometry (called from the constructor for rail types). */
  _initRail(spawn) {
    this.track = (spawn.track || []).map((p) => (Array.isArray(p) ? { x: p[0], z: p[1], y: p[2] ?? null, wait: 0 } : { x: p.x, z: p.z, y: p.y ?? null, wait: p.wait || 0 }));
    const T0 = CONFIG.vehicles.trainSchedule;
    const sc = spawn.schedule || {};
    this.schedule = { period: sc.period ?? T0.period, speed: sc.speed ?? T0.speed, delay: sc.delay ?? T0.delay,
      mode: sc.mode ?? (this.def.type === 'train' ? 'once' : 'pingpong'), endWait: sc.endWait, accident: !!sc.accident };
    this.segLen = [];
    this.trackLen = 0;
    this.trackStops = [];
    for (let k = 0; k < this.track.length; k++) {
      if (k > 0) {
        const a = this.track[k - 1], b = this.track[k];
        this.segLen.push(hypot2(b.x - a.x, b.z - a.z));
        this.trackLen += this.segLen[k - 1];
      }
      if (this.track[k].wait > 0 && k > 0 && k < this.track.length - 1) this.trackStops.push({ s: this.trackLen, wait: this.track[k].wait });
    }
    this.railDir = 1;
    this.railS = 0;
    this.railT = this.schedule.delay;
    this.railRunning = false;
    // A 'once' train is off-map between passes; a tram is always visible.
    this.hiddenRail = this.schedule.mode === 'once';
    if (this.hiddenRail && this.object3d) this.object3d.visible = false;
    if (this.track.length >= 2) this._placeOnTrack();
    if (this.schedule.mode !== 'once') { this.railT = sc.delay ?? 0; } // pingpong: docked at the start for `delay` s
  }

  _placeOnTrack() {
    let s = this.railS, k = 0;
    while (k < this.segLen.length - 1 && s > this.segLen[k]) { s -= this.segLen[k]; k++; }
    const a = this.track[k], b = this.track[k + 1];
    const f = this.segLen[k] > 0 ? Math.min(1, s / this.segLen[k]) : 0;
    this.x = a.x + (b.x - a.x) * f;
    this.z = a.z + (b.z - a.z) * f;
    if (a.y != null && b.y != null) this.y = a.y + (b.y - a.y) * f; // cable car: height along the cable
    this.heading = angleTo(a.x, a.z, b.x, b.z) + (this.railDir < 0 ? Math.PI : 0);
  }

  // ---------------------------------------------------------------- 'once' train: run-in / run-out (presentation)

  /**
   * Per sim tick, after _updateRail: the drawn state of a 'once' train between its passes (entities/rail-runout.js
   * runoutState, from the sim state alone + the time of its last hide) and what its model is updated as this tick —
   * the entity, or a view of it at its run-in / run-out pose (wheels and rods turning, smoke, lamps). Reads the sim,
   * never writes it. @returns {Vehicle|object} the model's update target
   */
  _runoutTick() {
    const ro = this._runout !== undefined ? this._runout : this._runoutInit();
    if (!ro) return this;
    ro.st = runoutState(this, ro.geo, this.world.time + CONFIG.sim.dt, ro.hideAt, CONFIG.sim.dt); // (world.time steps after the ticks)
    ro.hideAt = ro.st.hideAt;
    if (this.railRunning) return this;
    const show = ro.st.lead ?? (ro.ghost ? null : ro.st.out);
    if (!show) return this;
    const p = runoutPose(ro.geo, this.trackLen, show.s);
    Object.assign(ro.over, { x: p.x, z: p.z, heading: p.heading, speed: show.speed, hiddenRail: false });
    return ro.view;
  }

  /** The run-in / run-out presenter of a 'once' rail vehicle in a world (null cached when it has none). */
  _runoutInit() {
    const w = this.world;
    if (!w) return null; // (not cached: it may join a world later)
    if (!(this.schedule?.mode === 'once' && this.track?.length >= 2 && w.width > 0 && w.depth > 0)) { this._runout = null; return null; }
    const geo = runoutGeometry(this.track, w.width, w.depth, railExtent(this.def));
    const over = {}, ghostOver = {};
    const view = (o) => new Proxy(this, { get: (t, k) => (k in o ? o[k] : Reflect.get(t, k)) });
    this._runout = { geo, ghost: needsGhost(geo, this.schedule), hideAt: null, st: null, over, view: view(over),
      ghostModel: null, ghostOn: false, ghostOver, ghostView: view(ghostOver) };
    return this._runout;
  }

  /**
   * Per frame: the entity's model at its (interpolated) sim pose while it runs, else at its run-in — or its run-out
   * when it has no twin; the twin ("ghost", M4) at the run-out while the entity's model is busy with the next pass.
   */
  _runoutFrame(alpha) {
    const ro = this._runout, o = this.object3d, S = this.schedule, dt = CONFIG.sim.dt;
    const late = (1 - Math.min(1, Math.max(0, alpha))) * dt;
    const { lead, out } = runoutState(this, ro.geo, this.world.time, ro.hideAt, dt, late);
    if (this.railRunning) {
      // (in the tick it appears at the track's start its pre-tick pose is where it was hidden: no streak across the map)
      const jump = hypot2(this.x - this.prevX, this.z - this.prevZ) > Math.max(2, 3 * S.speed * dt);
      super.syncTransform(jump ? 1 : alpha);
      if (o) o.visible = true;
    } else if (o) {
      const show = lead ?? (ro.ghost ? null : out);
      o.visible = !!show;
      if (show) this._runoutPlace(o, show.s);
    }
    if (!ro.ghost) return;
    if (out && !ro.ghostModel) this._runoutGhost(ro);
    const g = ro.ghostModel?.root;
    if (!g) return;
    // the twin takes the run-out over where the entity's model left it: its wheels and rods as they were
    if (out && !ro.ghostOn) ro.ghostModel.visual?.syncMotion?.(this.model.visual);
    ro.ghostOn = !!out;
    g.visible = !!out;
    if (!out) return;
    const p = this._runoutPlace(g, out.s);
    Object.assign(ro.ghostOver, { x: p.x, z: p.z, heading: p.heading, speed: out.speed, hiddenRail: false });
  }

  /** Pose an object (the entity's model root or its twin's) at track parameter `s` past the track's ends. */
  _runoutPlace(obj, s) {
    const p = runoutPose(this._runout.geo, this.trackLen, s), w = this.world;
    // on the map the ground the sim pose stands on; past its edge the drawn rails' level (the apron is levelled under them)
    const inMap = p.x >= 0 && p.x <= w.width && p.z >= 0 && p.z <= w.depth;
    obj.position.set(p.x, (this.y || 0) + (inMap && w.groundY ? w.groundY(p.x, p.z) || 0 : 0), p.z);
    obj.rotation.y = headingToRotY(p.heading);
    return p;
  }

  /** The run-out twin: a second model of this vehicle (same look), in the scene, no entity. */
  _runoutGhost(ro) {
    const w = this.world;
    if (!w?.scene || ro.ghostModel) return;
    const m = modelFor(this.vehicleType, this.def, this.spawn);
    if (!m?.root) return;
    m.root.visible = false;
    m.root.name = `${m.root.name}:runout`;
    w.scene.add(m.root);
    ro.ghostModel = m;
  }

  // ---------------------------------------------------------------- weapons (§3.7 armed vehicles, Ctrl+click)

  /** Who gets the credit / is the shooter for kills: the commando operator, else the vehicle. */
  get shooter() { return this.driver || this; }

  /** Weapon to use against a target at distance d (tank: MG inside the cannon's 13.5 m minimum). */
  weaponFor(d, pref = null) {
    const W = CONFIG.weapons;
    const list = this.def.weapons || [];
    if (pref && list.includes(pref)) return pref;
    for (const id of list) {
      if (id === 'torpedo') return this.torpedoes > 0 ? id : null;
      const w = W[id];
      if (!w) continue;
      if (w.minRange && d < w.minRange) continue;
      if (w.range && d > w.range) continue;
      return id;
    }
    return null;
  }

  /** Traverse limit (giro): may the gun point at heading h? Around the post heading for an emplacement,
   *  around the current heading for a moving mount (boat MG 'facing travel', §7.5). */
  /**
   * Traverse arc of this vehicle's gun over the static scene (world/placement.js turretArc): lift per angle,
   * Infinity where the barrel would pass through a wall / building. Lazy; recomputed when the grid changes or
   * the hull moves. null for guns without a model barrel (no `model.gun`).
   */
  gunArc() {
    const w = this.world, g = this.model?.gun, G = w?.grid;
    if (!G || !g || this.destroyed) return null;
    const key = `${this.x.toFixed(1)}|${this.z.toFixed(1)}|${(this.y || 0).toFixed(1)}`;
    if (this._arcKey === key && this._arcVer === G.version) return this._arc;
    const y0 = Math.max(this.y || 0, this._groundAt(this.x, this.z)); // y: a hull on a ridge / deck (M11)
    // the grid changed since, the hull did not move: the arc reads the cells within its reach only (barrel, rear,
    // housing) and the ground under its pivot — when the grid's dirty-row log shows no write in those rows since
    // (NavGrid.dirtyRowsSince: a blast's stamps across the map, a door elsewhere) and that ground stands, it is the same
    // arc (a blast at M8's depot recomputed both guns' 72 angles by the bridge, ~2-3 ms of its tick) — nor in those rows
    // but beside the reach, its columns (the log's: a write's cells, M14's barrel blast in the guns' rows 40 m off)
    if (this._arcKey === key && this._arcY0 === y0 && this._arcVer >= 0) {
      const d = G.dirtyRowsSince?.(this._arcVer);
      if (d && (d.j1 < this._arcJ0 || d.j0 > this._arcJ1 || d.i1 < this._arcI0 || d.i0 > this._arcI1)) { this._arcVer = G.version; return this._arc; }
    }
    this._arcKey = key; this._arcVer = G.version; this._arcY0 = y0;
    // the hull itself is never in block / navBlock (vehicles stamp the dynamic layer only): nothing to skip
    this._arc = turretArc(G, this.x, this.z, { len: g.len, h: g.h, back: g.back, housing: g.hl ? { hl: g.hl, hw: g.hw, top: g.top } : null, heightOf: ownerHeight(w), y0 });
    // (the rows turretArc reads: within the barrel's reach and its 0.2 m sides, the rear's, or the housing's half
    // diagonal of the pivot; a cell more for the rounding)
    const R = Math.max((g.len ?? 0) + 0.35, (g.back ?? 0) + 0.22, g.hl ? g.hl + (g.hw ?? 0) : 0) + G.cell;
    this._arcJ0 = Math.floor((this.z - R) / G.cell); this._arcJ1 = Math.floor((this.z + R) / G.cell);
    this._arcI0 = Math.floor((this.x - R) / G.cell); this._arcI1 = Math.floor((this.x + R) / G.cell);
    return this._arc;
  }

  canTraverse(h) {
    const arc = this.gunArc();
    if (arc && liftAt(arc, h) === Infinity) return false;
    if (this.giro == null || this.giro >= 360) return true;
    const ref = this.vehicleKind === 'emplacement' ? this.postHeading : this.heading;
    return Math.abs(angleDiff(ref, h)) <= (this.giro * DEG) / 2 + 1e-6;
  }

  /** Visual muzzle {x, y, z} of weapon `id` on the model (VFX flash only; gameplay keeps muzzleToward), or null. */
  _muzzleFx(id) {
    const m = this.model;
    if (!m?.muzzleWorld) return null;
    m.setTurretHeading?.(this.turretHeading - this.heading);
    return m.muzzleWorld(id, this);
  }

  /** Muzzle point: hull edge toward (x, z), so the own hull (stamped as occluder) doesn't block the shot. */
  muzzleToward(x, z) {
    const h = angleTo(this.x, this.z, x, z);
    const r = Math.min(this.def.size[0], this.def.size[1]) / 2 + 0.4;
    const c = Math.cos(h - this.heading), s = Math.sin(h - this.heading);
    const [l, w] = this.def.size;
    const t = Math.min(Math.abs(c) > 1e-6 ? (l / 2) / Math.abs(c) : Infinity, Math.abs(s) > 1e-6 ? (w / 2) / Math.abs(s) : Infinity);
    const d = Math.max(r, t + 0.3);
    return { x: this.x + Math.cos(h) * d, z: this.z + Math.sin(h) * d };
  }

  /**
   * Fire the vehicle / emplacement weapon (Ctrl+click §3.7, AI) at an entity or {x, z}.
   * MG types fire bursts (tankMg: 10 rounds at 10 rounds/s, 0.25 s pause); the cannon a `shell`
   * (reload 1.5 s, minimum 13.5 m); the mini-sub a torpedo straight along its heading.
   * @param {object} target entity or point @param {{weapon?: string}} [o]
   * @returns {boolean} fired (or queued)
   */
  fireAt(target, o = {}) {
    const w = this.world;
    if (!w || this.destroyed || !target || !this.def.weapons?.length) return false;
    if (!this.driver && !this.crewed) return false; // nobody at the gun
    if (target === this || this.occupants.includes(target)) return false;
    const d = hypot2(target.x - this.x, target.z - this.z);
    const id = this.weaponFor(d, o.weapon);
    if (!id) return false;
    const h = angleTo(this.x, this.z, target.x, target.z);
    if (id !== 'torpedo' && !this.canTraverse(h)) return false;
    if ((this.weaponCd[id] || 0) > 0 || (this.volley && id !== 'cannon' && id !== 'torpedo')) return false;
    const W = CONFIG.weapons;
    if (id !== 'torpedo') this.turretHeading = h;
    w.events.emit('vehicle:fire', { vehicle: this, target, weapon: id, muzzle: this._muzzleFx(id) });
    if (id === 'cannon') {
      const m = this.muzzleToward(target.x, target.z);
      w.add(new Projectile('shell', { from: m, to: { x: target.x, z: target.z }, source: this.shooter, vehicle: this }));
      this.weaponCd.cannon = W.cannon.reload;
      w.emitNoise(this.x, this.z, W.cannon.noise, W.cannon.noiseKind, this.shooter);
      return true;
    }
    if (id === 'torpedo') {
      const R = CONFIG.vehicles.torpedo;
      const m = this.muzzleToward(this.x + Math.cos(this.heading) * 10, this.z + Math.sin(this.heading) * 10);
      w.add(new Projectile('torpedo', {
        from: m, to: { x: m.x + Math.cos(this.heading) * R.range, z: m.z + Math.sin(this.heading) * R.range }, source: this.shooter, vehicle: this,
      }));
      this.torpedoes--;
      this.weaponCd.torpedo = 1.0;
      return true;
    }
    const wd = W[id];
    this.volley = { id, target, left: wd.rounds || 1, t: 0, interval: 1 / (wd.roundRate || 20) };
    w.emitNoise(this.x, this.z, wd.noise, wd.noiseKind || 'mg', this.shooter);
    return true;
  }

  /** Cooldowns and burst rounds (hitscan, deterministic hits like every BEL gun §4.1). */
  _updateWeapons(dt) {
    for (const k in this.weaponCd) if (this.weaponCd[k] > 0) this.weaponCd[k] -= dt;
    const v = this.volley;
    if (!v) return;
    v.t -= dt;
    while (v.t <= 0 && v.left > 0) {
      this._fireRound(v.id, v.target);
      v.left--;
      v.t += v.interval;
    }
    if (v.left <= 0) {
      this.volley = null;
      this.weaponCd[v.id] = CONFIG.weapons[v.id].cadence ?? 0.25;
    }
  }

  /** One MG round at the target (entity → hits it if still in range and in LOS; point → first thing there). */
  _fireRound(id, target) {
    const w = this.world;
    const wd = CONFIG.weapons[id];
    let tgt = target;
    if (tgt && tgt.alive === false && tgt.kind !== 'vehicle') tgt = null;
    if (tgt && !('kind' in tgt)) tgt = pointTarget(w, tgt.x, tgt.z, this);
    const aim = tgt || target;
    const m = this.muzzleToward(aim.x, aim.z);
    const d = hypot2(aim.x - this.x, aim.z - this.z);
    let hit = false;
    // the gun looks out from the hull's own height (a hull on a ridge fires down over the rim, M11 quarry);
    // never up: targetY is left out, so raised cells above the hull (a bunker roof, a cliff) still block (M11 D4)
    if (tgt && d <= wd.range + 0.5 && w.grid.lineOfSight(m.x, m.z, ...edgePoint(tgt, m), { dynamic: tgt.kind !== 'vehicle', viewerY: this.y || 0 })) {
      hit = true;
      if (tgt.kind === 'vehicle') tgt.takeDamage(wd.dmg, this.shooter, id);
      else if (tgt.explodeBarrel || tgt.barrel) hitBarrel(w, tgt, this.shooter);
      else tgt.takeDamage?.(wd.dmg, this.shooter, id);
    }
    w.events.emit('shot', { from: m, to: { x: aim.x, z: aim.z }, shooter: this.shooter, target: tgt, hit, weapon: id, muzzle: this._muzzleFx(id) });
    if (!hit) w.events.emit('hit', { x: aim.x, z: aim.z, surface: 'ground', target: null, weapon: id });
  }

  // ---------------------------------------------------------------- damage (§3.7 .IMPACTOS, §3.6)

  /**
   * Damage entry point (world.damageRadius, weapons). Bullet causes count hits against the type's
   * budget; explosion causes go through explosionHit(). Occupants are protected by the hull.
   * @param {number} amount @param {any} source @param {string} cause weapon id / explosion class
   */
  takeDamage(amount, source, cause = 'bullet') {
    if (this.destroyed || this.def.kind === 'rail') return;
    if (EXPLOSION_CAUSES.has(cause)) {
      const cls = cause === 'explosion' ? (amount >= KILL ? 'bomb' : 'grenade') : cause === 'timeBomb' || cause === 'remoteBomb' ? 'bomb' : cause;
      this.explosionHit(cls, source);
      return;
    }
    this.bulletHit(source, cause);
  }

  /** One bullet / MG round (§3.7): tanker explodes, raft deflates after 3, tanks immune, others count hits. */
  bulletHit(source, cause = 'bullet') {
    if (this.destroyed) return;
    const w = this.world;
    const D = this.def;
    w?.events.emit('hit', { x: this.x, z: this.z, surface: D.raft ? 'rubber' : 'metal', target: this, weapon: cause });
    if (D.tanker) { this.destroy(source, cause); return; }
    if (D.raft) {
      if (++this.raftHits >= CONFIG.vehicles.raftHits) this.destroy(source, 'deflated');
      return;
    }
    if (this.bulletImmune || D.hits == null || D.hits === 0) return;
    this.hits++;
    if (this.hits >= D.hits) this.destroy(source, cause);
  }

  /**
   * Explosion of class `cls` reached the hull (§3.6/§3.7): grenade/barrel/vehicle blasts destroy
   * unarmoured and light-armour (Panzer II, SdKfz) vehicles; bombs and shells destroy everything but trains.
   */
  explosionHit(cls, source) {
    if (this.destroyed || this.def.kind === 'rail') return false;
    const heavy = this.def.armor === 'heavy' || CONFIG.vehicles.heavyArmor.includes(this.def.type);
    const strong = cls === 'bomb' || cls === 'shell' || cls === 'torpedo';
    if (heavy && !strong) return false;
    this.destroy(source, cls);
    return true;
  }

  /**
   * Destroy: crew and occupants die, the hull blows up as a `vehicle` explosion (+ `barrel` for the tanker,
   * §3.6); a raft just deflates (occupants dumped). The wreck burns 20 s then stays as a B.HIGH obstacle.
   */
  destroy(source = null, cause = null) {
    if (this.destroyed) return;
    const w = this.world;
    this.destroyed = true;
    this.alive = false;
    this.hp = 0;
    this.path = null;
    this.goal = null;
    this.speed = 0;
    this.volley = null;
    for (const c of this.crew) {
      const u = c.alive ? this.linkedCrew(c) : null;
      c.alive = false;
      if (u && u.alive !== false && u.state !== 'jailed') u.die?.('explosion', source); // linked crew go down with the hull
    }
    const deflate = this.def.raft && cause === 'deflated';
    for (const u of [...this.occupants]) {
      this.exit(u, undefined, undefined, { force: true });
      if (!deflate) u.die?.('explosion', source);
    }
    this.model.setDestroyed?.(true);
    w?.events.emit('vehicle:destroyed', { vehicle: this, source, cause });
    if (!w) return;
    if (deflate || this.def.raft) return;
    const accident = !!this.spawn.accident;
    if (this.def.kind !== 'emplacement') {
      this.burning = true;
      this.wreckT = 0;
      w.events.emit('fire', { x: this.x, z: this.z, on: true });
      explode(w, this.x, this.z, 'vehicle', source, { exclude: this, accident });
      if (this.def.tanker) explode(w, this.x, this.z, 'barrel', source, { exclude: this, accident, silent: true });
    }
  }

  /** Burning wreck (§3.6 fire 100/s within its cells) → then baked into the static grid as B.HIGH. */
  _updateWreck(dt) {
    if (!this.burning || !this.world) return;
    this.wreckT += dt;
    const w = this.world;
    const R = CONFIG.vehicles.wreckFireRadius;
    for (const u of w.entitiesInRadius(this.x, this.z, Math.max(...this.def.size) / 2 + R, (e) => (e.kind === 'commando' || e.kind === 'enemy') && e.alive)) {
      // the men aboard a vehicle passing it are inside its hull: the hull decides, as for a blast (abilities/explosions.js)
      if (u.state === 'inVehicle' || u.vehicle) continue;
      if (this._inHull(u.x, u.z, R - 1)) u.takeDamage?.(CONFIG.weapons.fire.dps * dt, this, 'fire');
    }
    if (this.wreckT >= CONFIG.vehicles.wreckBurn) {
      this.burning = false;
      w.events.emit('fire', { x: this.x, z: this.z, on: false });
      this._bakeWreck();
    }
  }

  _bakeWreck() {
    if (this.wreckBaked || !this.world || this.def.kind === 'boat') return;
    this.wreckBaked = true;
    this.world.grid.fillOrientedRect(this.x, this.z, this.def.size[0], this.def.size[1], this.heading, 'block', B.HIGH, `wreck:${this.id}`);
  }

  /** Stamp the hull into grid.dynamicBlock (§4.2 OCLU); called by World.refreshDynamicOccluders(). */
  stampOccluder(grid) {
    if (!this.def.occludes || this.removed || this.hiddenRail || this.wreckBaked) return;
    grid.stampDynamic(this.x, this.z, this.def.size[0], this.def.size[1], this.heading);
  }

  // ---------------------------------------------------------------- save / load

  serialize() {
    return {
      ...super.serialize(), vehicleType: this.vehicleType, hp: this.hp, hits: this.hits, raftHits: this.raftHits,
      tainted: this.tainted, destroyed: this.destroyed, used: this.used, torpedoes: this.torpedoes,
      wreckT: this.wreckT, burning: this.burning, ...(this.blastFlip ? { blastFlip: { ...this.blastFlip, t0: -1e3 } } : null), passedExit: !!this.passedExit, drivenOff: !!this.drivenOff, crew: this.crew.map((c) => c.alive),
      // a save taken after a load but before the first tick still carries the not-yet-relinked occupants
      occupants: this._pendingOccupants ? [...this._pendingOccupants.ids] : this.occupants.map((u) => u.id),
      seats: this._pendingOccupants ? this._pendingOccupants.seats ?? null : this.occupants.map((u) => this.seatOf(u)),
      driver: this._pendingOccupants ? this._pendingOccupants.driver ?? null : this.driver?.id ?? null,
      rail: this.def.rail ? { s: this.railS, t: this.railT, dir: this.railDir, running: this.railRunning } : null,
      // drive state (§10 a quickload replays identically): the exact leg, waypoint, remaining wait, speed
      drive: {
        path: this.path ? this.path.map((p) => ({ ...p })) : null, pathIndex: this.pathIndex,
        goal: this.goal ? saveGoal(this.goal) : null, waitT: this.waitT, speed: this.speed, fast: this.fast,
        maxSpeed: this.maxSpeed ?? null, blockedT: this.blockedT || 0, ramDrag: this.ramDrag || 0, turretHeading: this.turretHeading,
        weaponCd: { ...this.weaponCd },
      },
      brain: this.brain?.serialize?.() ?? null,
    };
  }

  deserialize(d) {
    super.deserialize(d);
    this.blastFlip = d.blastFlip ? { ...d.blastFlip } : null; // a wreck thrown over stays over (visual, bodies §A.7)
    this.hp = d.hp ?? this.hp;
    this.hits = d.hits ?? 0;
    this.raftHits = d.raftHits ?? 0;
    this.tainted = !!d.tainted;
    this.used = !!d.used;
    this.passedExit = !!d.passedExit; // §8.1 extraction latch (core/objectives)
    this.drivenOff = !!d.drivenOff;
    this.torpedoes = d.torpedoes ?? this.torpedoes;
    if (Array.isArray(d.crew)) d.crew.forEach((a, k) => { if (this.crew[k]) this.crew[k].alive = a; });
    if (d.rail && this.def.rail) {
      Object.assign(this, { railS: d.rail.s, railT: d.rail.t, railDir: d.rail.dir, railRunning: d.rail.running });
      if (this._runout) this._runout.hideAt = null; // (a run-out of another timeline: re-derived while hidden)
      this.hiddenRail = !d.rail.running && this.schedule?.mode === 'once';
      if (this.object3d) this.object3d.visible = !this.hiddenRail;
    }
    if (d.destroyed && !this.destroyed) {
      this.destroyed = true;
      this.alive = false;
      this.model.setDestroyed?.(true);
      this.burning = !!d.burning;
      this.wreckT = d.wreckT ?? 0;
      if (!this.burning && !this.def.raft) this._bakeWreck();
    } else if (!d.destroyed && this.destroyed) {
      this.destroyed = false;
      this.alive = true;
      this.burning = false;
      this.wreckT = 0;
      this.wreckBaked = false;
      this.model?.setDestroyed?.(false);
    }
    this.exited = false;
    if (this._m09Vision) { this.vision = this._m09Vision; delete this._m09Vision; }
    delete this._m09Awake;
    delete this._m05Takeoff;
    delete this._m16Routed;
    delete this._m17Routed;
    delete this._e04Away;
    delete this._m20Out;
    if (d.drive) this._restoreDrive(d.drive);
    else { this.path = null; this.pathIndex = 0; this.goal = null; this.speed = 0; this.waitT = 0; this.reversing = false; this.blockedT = 0; this.ramDrag = 0; }
    if (d.brain) this.brain?.deserialize?.(d.brain, !!d.drive);
    // occupants are re-linked on the next update (the units may be deserialized after the vehicle)
    if (Array.isArray(d.occupants) && d.occupants.length) {
      this._pendingOccupants = { ids: d.occupants, driver: d.driver, seats: Array.isArray(d.seats) ? d.seats : null };
    } else {
      this._pendingOccupants = null;
      this.occupants.length = 0;
      this.driver = null;
    }
  }

  /** Restore the exact scripted-route / drive state saved by serialize() (no re-planning). */
  _restoreDrive(D) {
    this.path = Array.isArray(D.path) ? D.path.map((p) => ({ ...p })) : null;
    this.pathIndex = D.pathIndex ?? 0;
    this.goal = D.goal ? saveGoal(D.goal) : null;
    this.reversing = !!this.goal?.man?.legs?.[this.goal.man.i] && this.goal.man.legs[this.goal.man.i].dir < 0 && this.speed > 0;
    this.waitT = D.waitT ?? 0;
    this.speed = D.speed ?? 0;
    this.fast = !!D.fast;
    if (D.maxSpeed != null) this.maxSpeed = D.maxSpeed;
    this.blockedT = D.blockedT || 0;
    this.ramDrag = D.ramDrag || 0; // gate smash re-acceleration drag (world/breakables.js)
    if (Number.isFinite(D.turretHeading)) this.turretHeading = D.turretHeading;
    if (D.weaponCd) this.weaponCd = { ...D.weaponCd };
  }

  /** Re-attach saved occupants by id (save games). */
  _relinkOccupants() {
    const p = this._pendingOccupants;
    this._pendingOccupants = null;
    if (!p || !this.world) return;
    this.occupants = p.ids.map((id) => this.world.byId(id)).filter(Boolean);
    this.seats = new Map();
    p.ids.forEach((id, n) => { const u = this.world.byId(id); if (u && p.seats?.[n] != null) this.seats.set(u, p.seats[n]); });
    for (const u of this.occupants) {
      u.vehicle = this;
      u.state = 'inVehicle';
      if (u.object3d) u.object3d.visible = false;
    }
    this.driver = this.occupants.find((u) => u.id === p.driver) || this.occupants.find((u) => this.canOperate(u)) || null;
  }
}

/**
 * Pose tests a tick for every hull's sliced route search together (_arcRoute): a route plan that needs more goes on
 * next tick (≈ 3 ms a tick on a calm desktop; a lorry's three-point turn in a cramped lane takes 10–30 k).
 */
export const ROUTE_BUDGET = 4000;

/** The pause of a sliced route search: true once this tick's shared budget is spent; `charge` spends one pose test. */
function routePause(w) {
  const B = () => {
    const b = (w._routeBudget ||= { tick: -1, left: 0 });
    if (b.tick !== w.tick) { b.tick = w.tick; b.left = ROUTE_BUDGET; }
    return b;
  };
  const pause = () => B().left <= 0;
  pause.charge = () => { B().left--; };
  return pause;
}

/** Deep copy of a drive goal (its multi-point turn is plain data; the cached cell set is rebuilt on demand). */
function saveGoal(g) {
  const { man, ...rest } = g;
  if (!man) return { ...rest };
  return { ...rest, man: { legs: man.legs.map((l) => ({ ...l })), i: man.i, pause: man.pause, had: [...man.had], blockedT: man.blockedT || 0, cruise: man.cruise ?? -1, rollOn: man.rollOn, replans: man.replans || 0 } };
}

/** Causes that are explosions (everything else hitting a vehicle is a bullet / MG round). */
const EXPLOSION_CAUSES = new Set(['explosion', 'grenade', 'bomb', 'timeBomb', 'remoteBomb', 'shell', 'vehicle', 'barrel', 'torpedo']);

/** First thing at a clicked point for a round: unit, vehicle hull or barrel within 1 m. */
function pointTarget(world, x, z, self) {
  const near = world.entitiesInRadius(x, z, 8, (e) => e !== self && !e.removed && (
    ((e.kind === 'commando' || e.kind === 'enemy') && e.alive && !e.vehicle && hypot2(e.x - x, e.z - z) < 1)
    || (e.kind === 'vehicle' && !e.destroyed && !e.hiddenRail && e._inHull(x, z, 0.5))
    || ((e.barrel || e.explodeBarrel) && !e.destroyed && hypot2(e.x - x, e.z - z) < 1)));
  near.sort((a, b) => hypot2(a.x - x, a.z - z) - hypot2(b.x - x, b.z - z));
  return near[0] || null;
}

/** Point of `tgt` to trace a shot to from `from` (vehicle: the hull edge facing the shooter). */
function edgePoint(tgt, from) {
  if (tgt.kind !== 'vehicle') return [tgt.x, tgt.z];
  const m = tgt.muzzleToward(from.x, from.z);
  return [m.x, m.z];
}

/** Factory installed as world.vehicleFactory by the Game. */
export function createVehicle(spawn) {
  return new Vehicle(spawn);
}

export default Vehicle;
