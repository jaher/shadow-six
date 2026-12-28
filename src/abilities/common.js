/**
 * Shared helpers for ability definitions (owned by ABILITIES): timed ActionTasks, role checks,
 * target resolution from a clicked point, ability events.
 * @module abilities/common
 */

import { CONFIG } from '../config.js';
import { ownerHeight } from '../world/placement.js';
import { bodyGap, clearPose, hasObstacles, deadStance, STOP_MARGIN } from '../world/body-clearance.js';
import { wrapAngle } from '../core/math.js';

/**
 * A timed ActionTask: runs `steps` (sorted by `at`, seconds from start) once each, then 'done' at `dur`.
 * A step returning false aborts with 'failed'.
 * @param {object} o
 * @param {number} o.dur total seconds
 * @param {{at:number, fn:() => (boolean|void)}[]} [o.steps]
 * @param {(dt:number, t:number) => (string|void)} [o.tick] per-step hook; may return 'failed'/'done'
 * @param {() => void} [o.onCancel]
 * @param {() => void} [o.onEnd] after done/failed (not after cancel)
 * @param {boolean} [o.interruptible=true]
 * @param {number} [o.t0=0] elapsed time to start from (save/load resume: steps already past are not re-run)
 * @param {() => object} [o.save] extra data a save keeps to resume this task (`def.resume`)
 * @param {[string, number, number][]} [o.phases] named phases [[name, t0, t1], …] (s from the start; actionClock)
 * @param {boolean} [o.present] a sequence worth watching to its end (the walkthrough director / AUTO: actionClock)
 */
export function timedTask({ dur, steps = [], tick = null, onCancel = null, onEnd = null, interruptible = true, t0 = 0, save = null, phases = null, present = false }) {
  let t = t0;
  const list = [...steps].sort((a, b) => a.at - b.at);
  let k = 0;
  while (t0 > 0 && k < list.length && list[k].at <= t0 + 1e-9) k++; // already run before the save
  let finished = false;
  const end = (r) => {
    if (!finished) { finished = true; onEnd?.(r); }
    return r;
  };
  return {
    interruptible,
    get t() { return t; },
    dur,
    phases,
    present,
    get phase() { return phaseOf(phases, t); },
    saveData: save,
    update(dt) {
      if (finished) return 'done';
      t += dt;
      while (k < list.length && t >= list[k].at - 1e-9) {
        const r = list[k++].fn();
        if (r === false) return end('failed');
      }
      const tr = tick?.(dt, t);
      if (tr === 'failed' || tr === 'done') return end(tr);
      return t >= dur - 1e-9 && k >= list.length ? end('done') : 'running';
    },
    cancel() {
      if (!finished) { finished = true; onCancel?.(); }
    },
  };
}

/** Name of the phase at `t` in [[name, t0, t1], …] (the last one once past its end), null without phases. */
export function phaseOf(phases, t) {
  if (!phases?.length) return null;
  for (let i = 0; i < phases.length; i++) if (t < phases[i][2] - 1e-9) return phases[i][0];
  return phases[phases.length - 1][0];
}

/**
 * What a commando is doing, for the walkthrough director and AUTO (debug/walkthrough*.js, debug/auto-pace.js): the
 * action's id, elapsed / total / remaining seconds of sim time, its current phase and whether it is a sequence worth
 * watching to its end (`present`: the raft inflated or packed, the uniform taken off a line and put on). null when idle.
 * Tasks without a known length report dur / left null. No allocation: one object per unit, refreshed in place.
 * @returns {{id:string, t:number, dur:number|null, left:number|null, phase:string|null, present:boolean}|null}
 */
export function actionClock(u) {
  const a = u?.currentAction;
  if (!a) return null;
  const o = (u._actionClock ||= { id: null, t: 0, dur: null, left: null, phase: null, present: false });
  o.id = u.currentActionId ?? null;
  o.t = Number.isFinite(a.t) ? a.t : 0;
  o.dur = Number.isFinite(a.dur) ? a.dur : null;
  o.left = o.dur != null ? Math.max(0, o.dur - o.t) : null;
  o.phase = a.phase ?? null;
  o.present = !!a.present;
  return o;
}

/** An instantaneous task: runs fn once and finishes (fn false → failed). */
export function instantTask(fn) {
  return timedTask({ dur: 0, steps: [{ at: 0, fn }] });
}

/** Distance between two points/entities. */
export function dist2d(a, b) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/** Emit a message from a commando. */
export function say(world, unit, text, kind = 'warn') {
  world?.events.emit('message', { text: `${unit?.nickname || 'Commando'}: ${text}`, kind, unit });
}

/** Emit a bark (voice cue key, §9.4). */
export function bark(world, unit, line) {
  world?.events.emit('bark', { unit, line });
}

/** Emit ability:start. */
export function abilityStart(world, unit, id, target) {
  world?.events.emit('ability:start', { unit, id, target: target ?? null });
}

/** Emit ability:end. */
export function abilityEnd(world, unit, id, result) {
  world?.events.emit('ability:end', { unit, id, result });
}

/** Living enemy (on foot, not in a vehicle) nearest to (x, z) within r, or null. */
export function enemyNear(world, x, z, r = 1.0, filter = null) {
  let best = null, bd = Infinity;
  for (const e of world.enemies) {
    if (!e.alive || e.state === 'inVehicle') continue;
    if (filter && !filter(e)) continue;
    const d = Math.hypot(e.x - x, e.z - z);
    if (d <= r && d < bd) { best = e; bd = d; }
  }
  return best;
}

/** Body (dead unit, not carried/hidden) nearest to (x, z) within r. */
export function bodyNear(world, x, z, r = 1.2) {
  let best = null, bd = Infinity;
  for (const u of [...world.enemies, ...world.commandos]) {
    if (u.alive || u.removed || u.state === 'carried' || u.hiddenUnderBarrel) continue;
    const d = Math.hypot(u.x - x, u.z - z);
    if (d <= r && d < bd) { best = u; bd = d; }
  }
  return best;
}

/** Interactable nearest to (x, z) within r matching filter. */
export function interactableNear(world, x, z, r = 1.2, filter = null) {
  let best = null, bd = Infinity;
  for (const it of world.interactables) {
    if (it.removed || it.carriedBy) continue;
    if (filter && !filter(it)) continue;
    const d = Math.hypot(it.x - x, it.z - z);
    if (d <= r && d < bd) { best = it; bd = d; }
  }
  return best;
}

/** True when the unit stands on shallow water (not on a bridge). */
export function inShallow(world, u) {
  const g = world.groundAt(u.x, u.z);
  return g.shallow && !g.bridge;
}

/** True when the unit stands in deep water. */
export function inDeep(world, u) {
  const g = world.groundAt(u.x, u.z);
  return g.water && !g.bridge;
}

/**
 * grid.lineOfSight options for a shot from `c` at `to`: heights, plus — when `to` is a vehicle — its own
 * hull as `targetHull`, so an occluding vehicle (truck, tanker) does not hide its own centre.
 */
export function shotLosOpts(c, to, world = null, rifle = false) {
  const o = { viewerY: c.y || 0, targetY: to.y || 0 };
  // an MG gunner on an open platform fires over walls under his line of fire (perception canSee's overWalls)
  if (world && c.vision?.overWalls) o.overWalls = { heightOf: ownerHeight(world), eyeY: (c.y || 0) + 1.4, targetTopY: (to.y || 0) + 1.0 };
  const sz = to.kind === 'vehicle' && to.def?.size;
  if (sz) o.targetHull = { x: to.x, z: to.z, w: sz[0], d: sz[1], heading: to.heading || 0 };
  // `shotThrough` planks (M20's palisade) hide what is behind them from the guards, but a sniper's rifle round
  // goes through them, and so does any bullet at an explosive barrel or tanker (M20: the Sniper shoots the caged
  // dog and the barrels by the rockets through the fence [P][ooc][fd])
  if (world && (rifle || to.interactKind === 'barrel' || (to.kind === 'vehicle' && to.def?.tanker))) {
    const pass = shotThroughOwners(world);
    if (pass.size) o.passOwners = pass;
  }
  return o;
}

// A fatal hit can place a body clear of a railing before 'shot' is
// delivered. Keep the impact with this one projectile for display only.
// During damage the key is the victim, then the original event. Replay,
// stats, AI and saves continue to observe the unmodified coordinates.
export const shotContacts = new WeakMap();

/** Height above a target's feet a commando's shot must reach (m): a man as perception sees him (chest and head, or a
 * low man's back), a barrel's body, a vehicle above its hull. */
export function shotTargetHeight(to) {
  const T = CONFIG.stealth.sight;
  if (to.interactKind === 'barrel') return 0.8;
  if (to.kind === 'vehicle') return T.stand;
  return to.isLow ? T.low : T.stand;
}

/** A shooter's eye above his feet (m): the Sniper kneeling to fire (`kneel`: §3.4, he counts as standing) at a standing
 * man's sight height, a swimmer at the surface, a man down on his belly, else the standing eye. */
export function shooterEye(c, kneel = false) {
  if (kneel) return CONFIG.stealth.sight.stand;
  if (c.stance === 'swim' || c.stance === 'dive') return 0.3;
  if (c.stance === 'crawl') return 0.5;
  return CONFIG.stealth.eyeHeight;
}

/**
 * A commando's line of fire from `c` to `to` by the §4.2 height sight line — the rule the guards' fire follows
 * (enemy fire hits only whom canSee sees), so a crate low enough for a guard to shoot over is low enough for the
 * commando too: from his eye to the target's height (shotTargetHeight), every crossed cell's top below the line. Low
 * cover between two men hides them from each other when either lies low (the guard's view of a man prone behind
 * sandbags, and that man's pistol shot back over them); from a raised post it is a height. `rifle` (the Sniper's
 * rifle): he kneels to fire (§3.4) — his line from a standing man's sight height, and he counts as standing while he
 * kneels (Unit.isLow), so the guards see him over that cover too; the round goes through `shotThrough` planks. A
 * vehicle never hides itself (targetHull).
 * @returns {boolean}
 */
export function shotSight(world, c, to, rifle = false) {
  const g = world.grid;
  if (!g.sightLine) return g.lineOfSight(c.x, c.z, to.x, to.z, shotLosOpts(c, to, world, rifle));
  const o = shotLosOpts(c, to, world, rifle);
  const kneel = rifle || !!c.kneeling;
  const vy = c.y || 0, ty = to.y || 0, low = to.kind !== 'vehicle' && to.interactKind !== 'barrel' && !!to.isLow;
  const shooterLow = !kneel && (c.stance === 'crawl' || c.stance === 'swim' || c.stance === 'dive');
  return g.sightLine(c.x, c.z, to.x, to.z, {
    eyeY: vy + shooterEye(c, kneel), targetY: ty + shotTargetHeight(to), targetLow: low || shooterLow, viewerY: vy, targetBaseY: ty,
    lowCover: vy >= 1 ? 'height' : 'block', heightOf: ownerHeight(world), targetHull: o.targetHull, passOwners: o.passOwners,
  });
}

/** Grid owner ids of the structures flagged `shotThrough` (cached per world, rebuilt when the map changes). */
export function shotThroughOwners(world) {
  const S = world?.structures;
  if (!S?.values) return new Set();
  if (world._shotThrough?.src === S && world._shotThrough.n === S.size) return world._shotThrough.set;
  const set = new Set();
  for (const s of S.values()) if (s?.def?.shotThrough && s.owner) set.add(s.owner);
  world._shotThrough = { src: S, n: S.size, set };
  return set;
}

/** Common "can act" gate: alive, not hidden/buried/in vehicle/carried. */
/**
 * §3.3 out-of-range feedback for ranged abilities (they never auto-walk): true when `to` is within
 * `range` metres of c (and in line of sight when `los`), else the reason — so the targeting cursor
 * shows the forbidden overlay and issue() refuses the order.
 * @returns {true|string}
 */
export function inReach(world, c, to, range, los = false, rifle = false) {
  if (!to) return 'Pick a target.';
  if (Math.hypot(to.x - c.x, to.z - c.z) > range) return 'Out of range.';
  if (los && !shotSight(world, c, to, rifle)) return 'No line of sight.';
  return true;
}

export function freeToAct(c) {
  if (!c.alive) return 'Dead.';
  if (c.downed) return "He's down."; // bodies-design §C.6
  if (c.buried) return 'Dig out first (F).'; // before 'hidden': a buried man's state is 'hidden' too
  if (c.state === 'hidden' || c.hidden) return 'Leave the building first.';
  if (c.state === 'inVehicle') return 'Get out first.';
  if (c.state === 'jailed' || c.state === 'captured') return 'Captured.';
  return true;
}

/** Straight line from `c` to (x, z) over walkable cells at his level (≥ 0.3 m from him). */
export function clearFrom(w, c, x, z) {
  if (Math.hypot(x - c.x, z - c.z) < 0.3) return false;
  return w.grid.walkableLine(c.x, c.z, x, z, { elevRef: w.grid.elevAt(c.x, c.z) });
}

/**
 * Where `c` would put his load `it` down (`how` 'gentle' | 'shot' | 'died'): a dragged man where he lies, else ahead
 * of him (along the hit direction when knocked off). Deterministic; used by dropCarried and the put-down visuals.
 */
export function dropSpot(c, how = 'gentle', it = c.carrying, mode = c.carryMode || null) {
  const w = c.world;
  let p;
  if (mode === 'drag' && it.kind !== 'interactable' && (!w || clearFrom(w, c, it.x, it.z))) p = { x: it.x, z: it.z }; // §C.2: he lies where he was dragged
  else {
    // shouldered: at his feet ahead of him; knocked off by a hit (§C.4): along the hit direction, a little further
    const k = how === 'shot' && c._hitDir ? 0.9 : 0.6;
    // a live man (downed buddy) rolls off the right shoulder and lands beside him on his front (the model's fall)
    const a = how === 'shot' && it.alive && it.kind !== 'interactable' && mode !== 'drag' ? c.heading + Math.PI / 2
      : how === 'shot' && c._hitDir ? Math.atan2(c._hitDir.z, c._hitDir.x) : c.heading;
    // a barrel stands at his feet ahead (as before); a man at the first clear bearing round him (never across a wall / fence, off a raised edge, or on top of him)
    for (const da of it.kind === 'interactable' ? [] : [0, 0.6, -0.6, 1.2, -1.2, 1.9, -1.9, Math.PI]) {
      if (p) break;
      const x = c.x + Math.cos(a + da) * k, z = c.z + Math.sin(a + da) * k;
      if (!w || clearFrom(w, c, x, z)) p = { x, z };
    }
    if (!p && w && it.kind !== 'interactable' && mode === 'drag') p = { x: it.x, z: it.z };
    if (!p) p = w?.grid.walkableAt(c.x + Math.cos(a) * k, c.z + Math.sin(a) * k) ? { x: c.x + Math.cos(a) * k, z: c.z + Math.sin(a) * k } : { x: c.x, z: c.z };
  }
  // a man never lies with his legs or head under a vehicle hull or in a crate (world/body-clearance.js), and a body
  // has room for the physics' lying pose (a rock's collider is its nav footprint, larger than the rock; a crate stack's
  // box is wider than the stack: a body laid into one was shoved out by the settle ragdoll — it slid, or thrashed for
  // seconds). Nearest such pose, laid a little aside before being turned (the put-down lays him there directly).
  if (it.kind !== 'interactable' && w) {
    const h = mode === 'drag' ? it.heading ?? c.heading : c.heading + Math.PI, st = it.alive ? 'downed' : deadStance(it.stance);
    const fits = how === 'shot' && mode !== 'drag' ? null : lyingRoom(w, it, c.y || 0); // knocked off a shoulder: the drape ragdoll
    if ((hasObstacles(w) && bodyGap(w, p.x, p.z, h, st) < STOP_MARGIN) || (fits && !fits(p.x, p.z, h))) {
      const cp = clearPose(w, p.x, p.z, h, st, { sweep: false, maxDist: 1.5, fits, shiftFirst: !!fits });
      if (cp) p = { x: cp.x, z: cp.z, heading: cp.heading };
    }
  }
  return p;
}

/**
 * Room test for a body put down (a dead man only: he gets the settle ragdoll; a downed buddy does not), or null when
 * no physics would push him: (x, z, h) → the physics' lying pose there (supine, or prone for a man who died crawling)
 * starts inside no collider.
 */
function lyingRoom(w, it, y) {
  const P = w.physics;
  if (it.alive !== false || !P?.lyingFits || P.isNull || !w.house?.ragdollAllDeaths) return null;
  const prone = it.stance === 'crawl' || it.stance === 'prone';
  return (x, z, h) => P.lyingFits(x, z, y, h, prone);
}

/**
 * Put down whatever `c` carries at his feet (bodies lie down, barrels stand upright). No animation — the
 * `drop` ability wraps this in its 0.8 s task.
 */
export function dropCarried(c, how = 'gentle', spot = null) {
  const it = c.carrying;
  if (!it) return null;
  const mode = c.carryMode || null;
  c.carrying = null;
  c.carryMode = null;
  c.carryTransition = null;
  const w = c.world;
  const p = spot ?? dropSpot(c, how, it, mode);   // (`spot`: fixed when the set-down began — he stepped back since)
  it.carriedBy = null;
  it.x = p.x; it.z = p.z; it.y = c.y || 0;
  // a drum stands as he held it (turned with him: Barrel.carrySpin), where it is at once (no interpolation smear from
  // the carried position: art/barrel-carry.js put it on that spot)
  if (it.interactKind === 'barrel') { it.heading = wrapAngle((c.heading || 0) + (it.carrySpin || 0)); it.carrySpin = 0; it.snap?.(); }
  // a man put down off a shoulder lies stretched away from the carrier (visual: the model / settle ragdoll use it)
  if (it.kind !== 'interactable' && mode !== 'drag' && how === 'gentle' && c.world?.house) it.heading = c.heading + Math.PI;
  // a live man knocked off the shoulder lies on his front as he hung: head towards the carrier's back
  else if (it.kind !== 'interactable' && it.alive && mode !== 'drag' && how === 'shot') it.heading = c.heading + Math.PI;
  if (p.heading != null) it.heading = p.heading; // turned clear of a vehicle hull (dropSpot)
  if (it.kind !== 'interactable') {
    // BCD: a knocked-out man stays down (bcd-plan §1.2); a downed buddy is downed again (bodies-design §C.6)
    it.state = it.alive ? (it.downed ? 'downed' : it._bcdState || 'active') : 'dead';
    it._preCarryState = null;
    it._anim = null;
    it._setAnim?.(it.alive && it.downed ? 'downed_idle' : 'dead');
    // how he left the transport (the physics drop of a body; the fall a downed buddy's model plays)
    const dir = how === 'shot' && c._hitDir ? { x: c._hitDir.x, z: c._hitDir.z } : null;
    it.carryDrop = { how, mode, t: w?.time ?? 0, fromH: mode === 'shoulder' || mode == null ? CONFIG.bodies.dropFallH : 0.3, dir, ch: c.heading };
    w?.events.emit('load:dropped', { carrier: c, load: it, how, mode });
  }
  return it;
}

/** Abilities config shortcut. */
export const A = CONFIG.abilities;
export const W = CONFIG.weapons;
