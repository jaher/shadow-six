/**
 * BEL Mission 16 (the original game's Mission 15) "The End of the Butcher": mission-local glue (docs/missions/m16.md §8.6, §10, §11, §14).
 * Owned by MISSIONS. Everything here is per-mission; the engine is not touched.
 *
 *  - The general's flight (dossier §8.6, §14 E1/E2). The stock `general` script runs to the NEAREST staff car at
 *    ANY heard noise. M16 needs: (a) only a real alarm (RINT), a shot or an explosion (noise level >= 2, never an
 *    "accident") starts him running; (b) `cars` is a PRIORITY list: the yard car first, reached THROUGH the house
 *    (garden door -> 5 s inside -> main door -> the yard), which needs the HQ standing and the yard car intact;
 *    otherwise the curb car through the garden gate; (c) GENERAL_ESCAPED fires only when he actually reaches the
 *    car (the stock run fires wherever a stopped runner stands after 0.5 s, see scripts/m17.js). The brain is
 *    parked in ALARM_RUN with `goal.fired` set (its own run is then inert) and m16Tick steers him.
 *  - The HQ demolition point (dossier §5.1, §14 E3/E6): `hq` is bomb-only for the engine; a `barrel`/`bomb` class
 *    blast within HQ_REACH of the corner of its service range by the yard gate destroys it here. An accident blast
 *    (the tram hitting the tanker) destroys it SILENTLY: an `accident` explosion event (FX only), no noise, so no alarm
 *    (the stock destroy() is always noisy). The S wing and the service range go with it (ruinWing, look only).
 *  - The drive-off: the van, once everyone is aboard after o1 + o2, path-finds to the NW road instead of the
 *    engine's straight [exit, leave] run (it starts in the cemetery, behind a fence).
 *  - The sunken stairs (dossier §4.2: "a body left on S1 below y −1.5 is hidden from the street, the parapet occludes
 *    it" [K][P]). The flat build has the stair flights at street level, so a body on their lower half is taken out
 *    of sight here instead (`hiddenBody`, as a body under a barrel): the canal's stairs hide the dead as they did.
 * @module missions/scripts/m16
 */

import { CONFIG } from '../../config.js';

/**
 * The HQ's demolition point and its reach: the NE corner of its N block by the yard gate — since 2026-10-29 (the house
 * set back from the tram street so the rails show) the corner of its one-storey service range there, on the same spot:
 * a lorry of fuel blowing up against the range (coach house, motor pool) takes the house behind it. 7.5 m, a little
 * past the barrel damage ring (6.75): in the real game the block's mesh clearance (map-builder rule e) and the tram
 * standing at the line's east end keep a lorry's centre ~7 m from the corner at best, so at 6.75 a fuel tanker parked
 * against both — where the departing tram hits it — fell just short (the data-footprint nav lets it 6 m in).
 */
export const HQ_POINT = { x: 72.4, z: 49.2 };
export const HQ_REACH = 7.5;
/** The general's doors: the garden door (W face) and the main door (E face, onto the car yard). */
export const GARDEN_DOOR = { x: 54.3, z: 59.8 };
export const MAIN_DOOR = { x: 71.7, z: 58.5 };
/** Seconds he takes to cross the house (about 17 m at a run, stairs and corridors). */
export const HOUSE_TIME = 5;
/** Car priority (dossier §8.6, §13 #12). */
export const CAR_PRIORITY = ['car_yard', 'car_curb'];
/** He has "reached his car" within this distance of its hull. */
export const ARRIVE = 1.5;
/** The garden (inside its wall) for the "which side of the house is he on" test. */
export const GARDEN = [[45, 39], [58, 42.5], [59.1, 45.6], [53.4, 66.8], [48.7, 66.7], [47.3, 72], [36, 69.5]];
export const GENERAL = 'schleper';
/** The cemetery (inside its railing): the van's berth. */
export const CEMETERY = [[46.83, 0], [81, 0], [81, 31], [51, 23.7], [47.3, 22.8], [41.2, 21]];
const DT = 0.05;

// ---------------------------------------------------------------- geometry

export function inPoly(poly, x, z) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** Distance from (x, z) to a vehicle's hull rectangle (0 inside). */
export function hullDistance(v, x, z) {
  const dx = x - v.x, dz = z - v.z, c = Math.cos(v.heading || 0), s = Math.sin(v.heading || 0);
  const sz = v.def?.size || [4.5, 1.8];
  const ax = Math.max(0, Math.abs(dx * c + dz * s) - sz[0] / 2), sx = Math.max(0, Math.abs(-dx * s + dz * c) - sz[1] / 2);
  return Math.hypot(ax, sx);
}

/**
 * The lower halves of the two stair flights (the W stairs S1 go down to the S, the E stairs S2 to the W): a body lying
 * there is below the parapets in the real, sunken canal (dossier §4.2).
 */
export const S1_LOW = [[26, 100.9], [31, 101.5], [31, 104], [26, 103.5]];
export const S2_LOW = [[50.2, 106.3], [51.9, 107.3], [48.0, 122.3], [46.6, 121.8]];
export const onLowerStairs = (x, z) => inPoly(S1_LOW, x, z) || inPoly(S2_LOW, x, z);

/**
 * A body on the lower stairs is out of sight from the street; lifted off them it is in sight again (only the bodies
 * this rule hid: one under a barrel or buried in rubble stays hidden). After a load a hidden body lying there is the
 * rule's again.
 */
export function stairsHideBodies(w) {
  for (const e of w.enemies || []) {
    if (e.alive !== false || e.removed) continue;
    const low = !e.carriedBy && e.state !== 'carried' && onLowerStairs(e.x, e.z);
    if (low) {
      if (!e.hiddenBody) { e.hiddenBody = true; e.m16Stairs = true; } else if (e.m16Stairs === undefined) e.m16Stairs = !e.hiddenUnderBarrel;
    } else if (e.m16Stairs) { e.hiddenBody = false; e.m16Stairs = false; }
  }
}

const hqStanding = (w) => { const h = w.byId?.('hq'); return !!h && !h.destroyed; };
const usableCar = (w, id) => { const v = w.byId?.(id); return v && !v.destroyed && !v.removed ? v : null; };

/**
 * The car he runs for from (x, z) (dossier §8.6): the first of CAR_PRIORITY that is intact and reachable.
 * From the garden the yard car is reached only through the house (HQ standing); the curb car by the gate.
 * @returns {{car: any, viaHouse: boolean}|null}
 */
export function chooseCar(w, x, z) {
  const fromGarden = inPoly(GARDEN, x, z);
  for (const id of CAR_PRIORITY) {
    const v = usableCar(w, id);
    if (!v) continue;
    if (id === 'car_yard' && fromGarden) {
      if (hqStanding(w)) return { car: v, viaHouse: true };
      continue; // the house is burning: the yard route is cut
    }
    return { car: v, viaHouse: false };
  }
  return null;
}

// ---------------------------------------------------------------- the flight

function setVisible(e, on) { if (e.object3d) e.object3d.visible = on; e.m16Inside = !on; }

function park(b, e) {
  // the stock ALARM_RUN with an already-fired goal does nothing: m16Tick steers him
  if (b.state !== 'ALARM_RUN') b._set?.('ALARM_RUN', 'run');
  b.goal = { x: e.x, z: e.z, fired: true, speed: CONFIG.ai.chaseSpeed, event: 'GENERAL_ESCAPED', route: null };
}

function plan(w, e, st) {
  const pick = chooseCar(w, e.x, e.z);
  st.car = pick?.car?.tag ?? pick?.car?.id ?? null;
  st.phase = !pick ? 'stranded' : pick.viaHouse ? 'toDoor' : 'toCar';
  st.repath = 0;
}

/** Start his run (patched in for the brain's `_scriptAlarm`: RINT via onAlarm, or a real noise via hear). */
export function startFlight(w, e) {
  const b = e?.brain;
  if (!b || !e.alive || b._m16?.active) return;
  b._m16 = { active: true, phase: 'stranded', car: null, t: 0, repath: 0 };
  e.stop?.(); // drop the garden walk at once
  park(b, e);
  b._look?.(0);
  plan(w, e, b._m16);
  w.events?.emit('message', { text: 'Schleper is running for his car!', kind: 'warn' });
}

/** Patch the general's brain once (again after a quick load: brains are rebuilt). */
function patch(w, e) {
  const b = e.brain;
  if (!b || b._m16Patched) return;
  b._m16Patched = true;
  const hear = b.hear.bind(b);
  // §14 E2: footsteps, engines and the tram do not frighten him; a shot, a blast or the alarm do
  b.hear = (n) => { if ((n?.level ?? 1) < 2 || (n?.kind === 'explosion' && n.accident)) return; hear(n); };
  b._scriptAlarm = () => startFlight(w, e);
  if (b.state === 'ALARM_RUN' && !b._m16) startFlight(w, e); // restored mid-run
}

function steer(b, e, x, z, st) {
  st.repath -= DT;
  if (e.isMoving || st.repath > 0) return;
  st.repath = 1;
  b._go?.(x, z, CONFIG.ai.chaseSpeed);
}

function escape(w, e, car, st) {
  st.phase = 'gone';
  e.stop?.();
  w.alarm?.fireEvent?.('GENERAL_ESCAPED', { zoneId: 'z_town', cause: 'general', x: e.x, z: e.z });
  if (car.canEnter?.(e) === true) car.enter(e);
}

function tickGeneral(w) {
  const e = w.byId?.(GENERAL);
  if (!e || e.removed) return;
  if (!e.alive) { if (e.m16Inside) setVisible(e, true); return; }
  patch(w, e);
  const b = e.brain, st = b?._m16;
  if (!st?.active || st.phase === 'gone') return;
  park(b, e);
  b.pt = 0;
  if (st.phase === 'inside') {
    if (!hqStanding(w)) { setVisible(e, true); e.takeDamage?.(1e5, null, 'explosion'); return; } // caught in the house
    st.t -= DT;
    if (st.t > 0) return;
    const out = usableCar(w, 'car_yard') ? MAIN_DOOR : GARDEN_DOOR;
    e.setPosition?.(out.x, out.z); e.x = out.x; e.z = out.z;
    setVisible(e, true);
    if (out === MAIN_DOOR) { st.phase = 'toCar'; st.car = 'car_yard'; st.repath = 0; } else plan(w, e, st);
    return;
  }
  if (st.phase === 'toDoor') {
    if (!hqStanding(w) || !usableCar(w, 'car_yard')) return plan(w, e, st);
    if (Math.hypot(e.x - GARDEN_DOOR.x, e.z - GARDEN_DOOR.z) <= ARRIVE) {
      e.stop?.(); st.phase = 'inside'; st.t = HOUSE_TIME; setVisible(e, false);
      return;
    }
    return steer(b, e, GARDEN_DOOR.x, GARDEN_DOOR.z, st);
  }
  if (st.phase === 'toCar') {
    const car = usableCar(w, st.car);
    if (!car) return plan(w, e, st);
    if (hullDistance(car, e.x, e.z) <= ARRIVE) return escape(w, e, car, st);
    return steer(b, e, car.x, car.z, st);
  }
  // stranded: both cars gone; he stays put and re-checks now and then
  st.t -= DT;
  if (st.t <= 0) { st.t = 2; plan(w, e, st); if (st.phase === 'stranded') e.stop?.(); }
}

// ---------------------------------------------------------------- the HQ

/** A blast of class `kind` at (x, z) that reaches the demolition point (dossier §5.1). */
export const reachesHQ = (p) => (p?.kind === 'barrel' || p?.kind === 'bomb') && Math.hypot(p.x - HQ_POINT.x, p.z - HQ_POINT.z) <= HQ_REACH;

/** Destroy the HQ: silently after an accident (no noise: no alarm), the stock noisy way otherwise. */
export function destroyHQ(w, p = {}) {
  const hq = w.byId?.('hq');
  if (!hq || hq.destroyed) return false;
  if (p.accident) {
    hq._applyDestroyedState?.();
    if (!hq.destroyed) { hq.destroyed = true; hq.alive = false; }
    // the blast and the fire on the building (render/fx.js, audio) with `accident` set: the alarm ignores it
    // (alarm.js §4.9 exception) and no noise is emitted, so nobody hears it
    w.events?.emit('explosion', { x: hq.x, z: hq.z, radius: Math.max(4, (hq.radius || 0) * 2), kind: 'structure', source: hq, accident: true });
    w.events?.emit('structure:destroyed', { id: 'hq', type: hq.interactKind, owner: hq.owner, accident: true });
    // one message only: the mission trigger on structure:destroyed announces it
  } else hq.destroy?.(p.source ?? null, p.kind || 'explosion');
  ruinWing(w);
  return true;
}

/** The parts that go with the house: the S wing and the service range on the tram street. */
export const HQ_PARTS = ['hq_wing', 'hq_communs'];

/**
 * The S wing and the service range go with the house (look only: their footprints stay). Derived from the serialized
 * `hq.destroyed`, so m16Tick re-applies it after a quick load (idempotent). @returns {boolean} any part ruined now
 */
export function ruinWing(w) {
  let any = false;
  const burnt = ruinMaterial(w);
  for (const id of HQ_PARTS) {
    const part = w.structures?.get?.(id)?.object3d;
    if (!part || part.userData.m16Ruined) continue;
    part.userData.m16Ruined = true;
    part.scale.y = 0.35;
    if (burnt) part.traverse?.((o) => { if (o.isMesh) o.material = burnt; });
    any = true;
  }
  return any;
}

/** The material ruinWing puts on the parts: the house's first mesh's (the same burnt material it got from _applyDestroyedState). */
function ruinMaterial(w) {
  let burnt = null;
  w.byId?.('hq')?.object3d?.traverse?.((o) => { if (!burnt && o.isMesh) burnt = o.material; });
  return burnt;
}

/**
 * For the load's program warm-up frame (mission script `warmObjects`): copies of the wing and the service range in the
 * ruin's material, where they stand — ruinWing's look (that material on their own geometries: no tangents, no second uv
 * set on the range) linked its programs in the blast's frame otherwise (two of them, 100-300 ms on a cold shader cache).
 * @returns {{objects: import('three').Object3D[], done: () => void}|null}
 */
export function ruinWarmObjects(w) {
  const burnt = ruinMaterial(w), objects = [];
  if (!burnt) return null;
  for (const id of HQ_PARTS) {
    const part = w.structures?.get?.(id)?.object3d;
    if (!part || part.userData.m16Ruined) continue;
    part.updateMatrixWorld(true);
    const c = part.clone(true);
    c.matrixAutoUpdate = false;
    c.matrix.copy(part.matrixWorld);
    c.traverse((o) => { if (o.isMesh) o.material = burnt; });
    objects.push(c);
  }
  return { objects, done: () => { for (const o of objects) o.removeFromParent(); } };
}

// ---------------------------------------------------------------- the drive-off

/** Replace the engine's straight drive-off by a path-found one to the NW road (once per drive). */
function tickDriveOff(w) {
  const ex = w.mission?.extraction, v = ex && w.byId?.(ex.vehicleId);
  if (!v || v.destroyed || !v.path?.length || !ex.leave) return;
  const last = v.path[v.path.length - 1];
  if (v._m16Routed || Math.hypot(last.x - ex.leave.x, last.z - ex.leave.z) > 0.5) return;
  v._m16Routed = true;
  // from its cemetery berth it takes the street waypoints (a grid path hugs the walls: a 2 m-wide van snags on
  // lamp posts and corners); from anywhere else it path-finds to the exit
  const pts = ex.route && inPoly(CEMETERY, v.x, v.z)
    ? [...ex.route.map(([x, z]) => ({ x, z })), { x: ex.exit.x, z: ex.exit.z }]
    : (w.findPath?.(v.x, v.z, ex.exit.x, ex.exit.z, { swim: false }) || [{ x: ex.exit.x, z: ex.exit.z }]).map((q) => ({ x: q.x, z: q.z }));
  v.followPath([...pts, { x: ex.leave.x, z: ex.leave.z }], { speed: ex.leave.speed });
}

/**
 * The ruin keeps smouldering (render only, via world.fx): a smoke plume and the odd tongue of fire over the
 * N block and the wing every ~1.2 s, so the wrecked HQ reads as a ruin in the overview. Not saved: driven
 * by world.time, so it resumes after a quick load. @returns {number} effects spawned this call
 */
export function smoulderHQ(w) {
  const fx = w.fx;
  if (!fx?.spawn) return 0;
  const t = w.time || 0;
  if (t < (w._m16SmokeT ?? -1)) return 0;
  w._m16SmokeT = t + 1.2;
  const k = (w._m16SmokeN = (w._m16SmokeN || 0) + 1);
  const hq = w.byId?.('hq'), parts = HQ_PARTS.map((id) => w.structures?.get?.(id)?.def);
  const pts = [hq, ...parts].filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.z));
  let n = 0;
  for (const [i, p] of pts.entries()) {
    const jx = Math.sin(k * 2.3 + i) * 3, jz = Math.cos(k * 1.7 + i) * 2;
    fx.spawn('smoke', p.x + jx, p.z + jz, { life: 7 }); n++;
    if ((k + i) % 3 === 0) { fx.spawn('fire', p.x - jz, p.z + jx, { life: 4 }); n++; }
  }
  return n;
}

/** Per-tick mission glue (trigger `tick`, once: false). Idempotent, safe after a quick load. */
export function m16Tick(world) {
  if (world.byId?.('hq')?.destroyed) { ruinWing(world); smoulderHQ(world); } // after a quick load too
  tickGeneral(world);
  tickDriveOff(world);
  stairsHideBodies(world);
}
