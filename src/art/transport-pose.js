/**
 * How a transported man is drawn (docs/bodies-design.md §C.2, §C.3, §C.10). Visual only: the gameplay position stays
 * the kinematic one of Commando._placeDragged / _updateCarried.
 *
 * Every transition (lift, grab, drag ⇄ shoulder, put down, release) is a PAIRED CLIP: the transporter plays his clip
 * (art/body-clips.js) and the load follows a root track authored in the transporter's frame, sharing its timing:
 * keyed pelvis positions (x = his left, y = up, z = forward, metres from his feet) and body orientations (Euler
 * degrees, order YXZ, in his frame), plus the load's skeleton pose as a weighted blend of static poses (the pose he
 * had when the hands took him, 'dead', 'carried', 'being_dragged'). End keys are live placements measured on the
 * transporter's sockets (the pelvis on his right trapezius; the chest at his hands), so a transition always lands
 * exactly on the hold that follows. Positions follow a Catmull-Rom curve through the keys; orientations slerp key to
 * key, so the body is never flipped through an upside-down in-between.
 *
 *   transportState(u)             pure: {carrier, kind, from, to, k, spot?} while u is lifted / carried / put down
 *   transportClip(st)             the load's mixer clip for a phase
 *   TRACKS                        the authored keys per transition kind (tests may inspect them)
 * @module art/transport-pose
 */
import { bodyVertexList } from './body-kit.js';
import { skinnedMinY } from './characters/skin-min.js';
import { Vector3, Quaternion, Euler, Matrix4 } from 'three';
import { wpos, twoBoneIKPole } from './characters/commandos_a/ca_ik.js';
import { proneClear } from '../world/placement.js';
import { sweepClear } from '../world/body-clearance.js';
import { CONFIG } from '../config.js';
import { walkingGround } from './pavement/footing.js';
import { restOnGround } from './corpse-ground.js';
import { clipPose, capturePose, writePose } from './pose-blend.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (k) => { const x = clamp(k, 0, 1); return x * x * (3 - 2 * x); };

/**
 * Transport phase of `u` (pure).
 * @returns {{carrier:object, kind:string, from:string, to:string, k:number, spot?:{x:number,z:number}, yaw?:number}|null}
 *   kind: 'lift' | 'grab' | 'toShoulder' | 'toDrag' | 'putDown' | 'release' | 'hold'
 */
export function transportState(u) {
  if (!u) return null;
  if (u.state === 'carried' && u.carriedBy) {
    const c = u.carriedBy, mode = c.carryMode === 'drag' ? 'drag' : 'shoulder', tr = c.carryTransition;
    if (tr && tr.dur > 0) {
      const k = clamp(tr.t / tr.dur, 0, 1);
      if (tr.kind === 'toShoulder') return { carrier: c, kind: 'toShoulder', from: 'drag', to: 'shoulder', k };
      if (tr.kind === 'toDrag') return { carrier: c, kind: 'toDrag', from: 'shoulder', to: 'drag', k };
      if (tr.kind === 'putDown') {
        const spot = tr.spot || (mode === 'drag' ? { x: u.x, z: u.z } : { x: c.x + Math.cos(c.heading) * 0.6, z: c.z + Math.sin(c.heading) * 0.6 });
        return { carrier: c, kind: mode === 'drag' ? 'release' : 'putDown', from: mode, to: 'lie', k, spot };
      }
    }
    return { carrier: c, kind: 'hold', from: mode, to: mode, k: 1 };
  }
  const L = u.pendingLift;
  if (L && L.by && L.dur > 0 && u.state !== 'carried') {
    const k = clamp(L.t / L.dur, 0, 1);
    return { carrier: L.by, kind: L.mode === 'drag' ? 'grab' : 'lift', from: 'lie', to: L.mode === 'drag' ? 'drag' : 'shoulder', k };
  }
  return null;
}

/** Mixer clip of the load for a phase: the target hold once past halfway ('shoulder' → carried, 'drag' → being_dragged). */
export function transportClip(st) {
  const p = st.k >= 0.5 ? st.to : st.from;
  return p === 'shoulder' ? 'shoulder' : p === 'drag' ? 'drag' : null;
}

/**
 * Authored paired tracks. `at`: 'from' | 'to' (live placements) or {p:[x, y, z] pelvis in the transporter's frame,
 * e:[x, y, z] degrees}; `pose`: weights of cap (the pose when the hands took him), dead, carried, dragged.
 * Timings match the transporter's clips in art/body-clips.js.
 */
export const TRACKS = {
  // squat at his hips, pull him round and in, haul him upright against the chest, tip him over the right shoulder
  // (belly on the shoulder, head down the back, legs in front), stand (1.0 s)
  lift: [
    { k: 0, at: 'from', pose: { cap: 1 } },
    { k: 0.152, at: 'from', pose: { cap: 1 } },
    { k: 0.4, at: { p: [0, 0.185, 0.692], e: [0, 90, 0], near: [90, -90] }, pose: { dead: 1 } },
    { k: 0.64, at: { p: [-0.1, 0.78, 0.36], e: [85, 180, 0] }, pose: { dead: 0.25, idle: 0.4, carried: 0.35, arms: 3 } },
    { k: 1, at: 'to', pose: { carried: 1 } },
  ],
  // kneel at his head, hook the armpits, haul the torso up (1.0 s)
  grab: [
    { k: 0, at: 'from', pose: { cap: 1 } },
    { k: 0.204, at: 'from', pose: { cap: 1 } },
    { k: 0.742, at: { p: [0, 0.13, 0.95], e: [0, 0, 0] }, pose: { dead: 1 } },
    { k: 1, at: 'to', pose: { dragged: 1 } },
  ],
  // haul him upright by the armpits, turn him round to face me, tip him over the shoulder (1.0 s)
  toShoulder: [
    { k: 0, at: 'from', pose: { dragged: 1 } },
    { k: 0.3, at: { p: [0, 0.62, 0.42], e: [85, 0, 0] }, pose: { dragged: 0.4, dead: 0.6, arms: 1.5 } },
    { k: 0.48, at: { p: [-0.05, 0.72, 0.38], e: [85, 90, 0] }, pose: { dead: 0.3, idle: 0.5, carried: 0.2, arms: 3 } },
    { k: 0.64, at: { p: [-0.1, 0.82, 0.36], e: [85, 180, 0] }, pose: { dead: 0.25, idle: 0.4, carried: 0.35, arms: 3 } },
    { k: 1, at: 'to', pose: { carried: 1 } },
  ],
  // slide him off the shoulder upright in front of me, turn him round, lower him onto his back by the collar (0.8 s)
  toDrag: [
    { k: 0, at: 'from', pose: { carried: 1 } },
    { k: 0.34, at: { p: [-0.1, 0.82, 0.36], e: [85, 180, 0] }, pose: { dead: 0.25, idle: 0.4, carried: 0.35, arms: 3 } },
    { k: 0.5, at: { p: [-0.05, 0.72, 0.38], e: [85, 90, 0] }, pose: { dead: 0.3, idle: 0.5, dragged: 0.2, arms: 3 } },
    { k: 0.68, at: { p: [0, 0.60, 0.42], e: [85, 0, 0] }, pose: { dragged: 0.4, dead: 0.6, arms: 1.5 } },
    { k: 1, at: 'to', pose: { dragged: 1 } },
  ],
  // kneel, he slides off the shoulder upright in front of me and is laid down on his back (0.8 s)
  putDown: [
    { k: 0, at: 'from', pose: { carried: 1 } },
    { k: 0.4, at: { p: [-0.08, 0.75, 0.38], e: [85, 180, 0] }, pose: { carried: 0.35, idle: 0.4, dead: 0.25, arms: 3 } },
    { k: 0.8, at: 'to', pose: { dead: 1 } },
    { k: 1, at: 'to', pose: { dead: 1 } },
  ],
  // lower the shoulders to the ground and let go (0.6 s)
  release: [
    { k: 0, at: 'from', pose: { dragged: 1 } },
    { k: 0.8, at: 'to', pose: { dead: 1 } },
    { k: 1, at: 'to', pose: { dead: 1 } },
  ],
};

// ------------------------------------------------------------------ placements

const _a = new Vector3(), _b = new Vector3(), _c = new Vector3(), _p = new Vector3();
const _q = new Quaternion(), _qr = new Quaternion(), _e = new Euler(0, 0, 0, 'YXZ');
const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0);
/** Hold tuning (visual; tests may tweak it): the dragged torso pitch, pelvis lift and chest reach; the shoulder tilt. */
export const DRAG_POSE = { pitch: (35 * Math.PI) / 180, lift: 0.14, reach: 0.5 };
export const CARRY_POSE = { tilt: -0.45, up: 0.1, neck: 0.35 };

function socket(real, n) { return real?.getSocket?.(n) || null; }

/** Body-local position of bone `n` for the pose currently on the skeleton (independent of the body placement). */
export function localOf(model, n, out) {
  const body = model._body(), b = socket(model.real, n);
  if (!b) return null;
  body.updateMatrixWorld(true);
  return body.worldToLocal(b.getWorldPosition(out));
}

/** Body-local rotation of bone `n` for the pose currently on the skeleton. */
export function localRot(model, n, out) {
  const body = model._body(), b = socket(model.real, n);
  if (!b) return null;
  body.updateMatrixWorld(true);
  return out.copy(body.getWorldQuaternion(_qe).invert()).multiply(b.getWorldQuaternion(_qe2)).normalize();
}
const _qe = new Quaternion(), _qe2 = new Quaternion();

// The last key of a grab still has the old lying root. When lowering
// from a shoulder it even has the carrier's XZ. Aim the visual key at
// the first clear tow position without starting a trail or moving a unit.
function dragEnd(u, st, p) {
  const c = st.carrier;
  if (!u || !c?.dragHands || !c._dragSpotOk) return;
  let x = u.x, z = u.z, y = u.y, heading;
  if (st.kind === 'grab' || st.kind === 'toDrag') {
    const h = c.dragHands(), D = CONFIG.bodies.drag;
    // _startDrag keeps a clear existing spot, otherwise tries straight
    // ahead. Leave blocked cases to its search and keep the old key.
    const keep = st.kind === 'grab' && c._dragSpotOk(x, z);
    const dx = x - h.x, dz = z - h.z, d = Math.hypot(dx, dz);
    const along = keep && d > 1e-4;
    x = h.x + (D.offset - D.reach) * (along ? dx / d : Math.cos(c.heading));
    z = h.z + (D.offset - D.reach) * (along ? dz / d : Math.sin(c.heading));
    if (!c._dragSpotOk(x, z)) return;
    heading = Math.atan2(z - h.z, x - h.x);
    y = c.world?.grid?.elevAt(x, z) ?? c.y;
  } else {
    // On the commit tick the interpolated root can still be 1.2 m
    // above the floor. A normal tow moves under 4 cm per sim tick.
    if (st.kind !== 'hold' || !(Math.abs(x - u.prevX) + Math.abs(z - u.prevZ) + Math.abs(y - u.prevY) > .08)) return;
  }
  const w = u.world, ground = walkingGround(w);
  p.set(x, (y || 0) + (ground?.call(w, x, z) ?? 0) + DRAG_POSE.lift, z);
  return heading;
}

/**
 * World pelvis position + PELVIS orientation of a live end placement ('shoulder' | 'drag' | 'lie') into `o` ({p, q}).
 * Tracks interpolate the pelvis frame itself (not the body group), so a pose whose pelvis bone is turned round
 * (the 'carried' fold) never fights the root rotation mid-way.
 */
function endPlacement(model, st, place, o, rig) {
  const c = st.carrier, cm = c?.model, root = model.root;
  if (place === 'shoulder') {
    const ua = socket(cm?.real, 'upperarm_r'), nk = socket(cm?.real, 'neck_01') || socket(cm?.real, 'head');
    if (!ua || !nk || !cm?.root) return false;
    cm.root.getWorldQuaternion(_q);
    o.q.copy(_q).multiply(_qr.setFromAxisAngle(Y, Math.PI)).multiply(_qr.setFromAxisAngle(X, CARRY_POSE.tilt));
    ua.getWorldPosition(o.p); nk.getWorldPosition(_a); o.p.lerp(_a, CARRY_POSE.neck); o.p.y += CARRY_POSE.up;
    // Seat the weight on the outside of the shoulder. A thigh through
    // the cheek in the live hold would invalidate either transfer.
    o.p.add(_a.set(-.116, 0, -.105).applyQuaternion(_q));
    o.q.multiply(rig.rp.carried);
    return true;
  }
  if (place === 'drag') {
    // on his back with his own (eased) yaw, torso raised about the pelvis, the chest pulled towards the hands
    // A lower crouch needs a shallower pitch to keep both heads apart.
    const brow = cm?.root && socket(cm.real, 'Head');
    const low = brow ? smooth((.92 - (brow.getWorldPosition(_a).y - cm.root.position.y)) / .08) : 0;
    root.getWorldQuaternion(_q);
    // in a transition the ground level is the transporter's: lowered from the shoulder (toDrag) the load's own y is
    // still the carry height (1.2 m), which lifted the drag end key — he rose 1.2 m and snapped down at its end
    const ly = st.kind === 'hold' || !c ? 0 : (c.y || 0) - (model.unit?.y || 0);
    o.p.set(root.position.x, root.position.y + ly + DRAG_POSE.lift, root.position.z);
    const aim = dragEnd(model.unit, st, o.p);
    o.p.y += rig.seat || 0;
    const now = model.unit?.world?.time;
    // The gameplay yaw eases to the tow line after commit. At a feet-first
    // pickup it can still point *into* the dragger when his hands take
    // hold. Meet the link immediately, then yield to the trailing yaw.
    if (Number.isFinite(aim)) {
      _q.setFromAxisAngle(Y, Math.PI / 2 - aim);
      rig.tGrab = now;
    } else if (now >= rig.tGrab && now - rig.tGrab < .88 && st.from === 'drag') {
      const h = c?.dragHands?.(), u = model.unit;
      if (h) {
        const yaw = Math.atan2(u.z - h.z, u.x - h.x);
        _q.slerp(_qr.setFromAxisAngle(Y, Math.PI / 2 - yaw), smooth((.88 - (now - rig.tGrab)) / .68));
      }
    }
    o.q.copy(_q).multiply(_qr.setFromAxisAngle(X, DRAG_POSE.pitch - .175 * low));
    const hl = socket(cm?.real, 'hand_l'), hr = socket(cm?.real, 'hand_r');
    const pel = rig.pelDrag, ch = rig.chestDrag;
    if (cm?.real?.inner?.parts?.LOD0 && pel && rig.collar && hl && hr) {
      // Match the load to the carrier's rendered shoulders. Let the tow line
      // swing him a little on turns. sin(relative yaw) keeps the correction
      // bounded and continuous, including on an abrupt reversal.
      const heading = cm.root.getWorldQuaternion(_qr);
      const slip = 2 * (_q.y * heading.w - _q.w * heading.y) * (_q.w * heading.w + _q.y * heading.y);
      _q.setFromAxisAngle(Y, .061 * slip).premultiply(heading);
      // The logical tow can swing uphill of the rendered seat. Sample
      // the slope where the hips actually go. On a bank the chest must
      // turn about the hips or the two helmets meet on the inside turn.
      const world = c.world, surface = walkingGround(world);
      const level = (st.kind === 'hold' ? model.unit?.y : c.y) || 0;
      const pitch = DRAG_POSE.pitch - .055 - .093 * low;
      _a.set(-.006, 0, .454 + .017 * low).applyQuaternion(heading).add(cm.root.getWorldPosition(_b));
      o.q.copy(_q).multiply(_qe.setFromAxisAngle(X, pitch));
      _c.copy(rig.collar).sub(pel).applyQuaternion(o.q).add(o.p).sub(_a).setY(0);
      if (surface) {
        const h = surface.call(world, o.p.x - _c.x, o.p.z - _c.z);
        const rise = level + h - _b.y;
        if (Math.abs(rise) > .012) {
          // A 63 cm hip-to-head lever converts vertical travel to pitch.
          // On the high side, reach a little farther with the shoulders too.
          const change = clamp((rise - .012 * Math.sign(rise)) * 1.59, -.218, .325);
          _a.addScaledVector(_b.set(0, 0, 1).applyQuaternion(heading), .50 * Math.max(change, 0));
          o.q.copy(_q).multiply(_qe.setFromAxisAngle(X, pitch - change));
          _c.copy(rig.collar).sub(pel).applyQuaternion(o.q).add(o.p).sub(_a).setY(0);
        }
      }
      // Constrain the visual offset too. If the inside of the turn is
      // blocked, stay as close as possible to the clear simulation link.
      for (let t = 1; t > 0; t -= .25) {
        if (c?._dragSpotOk && !c._dragSpotOk(o.p.x - t * _c.x, o.p.z - t * _c.z)) continue;
        o.p.addScaledVector(_c, -t);
        if (surface) o.p.y = level + surface.call(world, o.p.x, o.p.z) + DRAG_POSE.lift + (rig.seat || 0);
        break;
      }
    } else if (hl && hr && pel && ch) {
      _c.copy(ch).sub(pel).applyQuaternion(o.q).add(o.p); // chest if the pelvis sits at o.p
      hl.getWorldPosition(_a); hr.getWorldPosition(_b); _a.lerp(_b, 0.5);
      const dx = _a.x - _c.x, dz = _a.z - _c.z, d = Math.hypot(dx, dz), s = d > DRAG_POSE.reach ? DRAG_POSE.reach / d : 1;
      o.p.x += dx * s * 0.6; o.p.z += dz * s * 0.6;
      if (low) o.p.add(_a.set(-.055 * low, 0, 0).applyQuaternion(cm.root.getWorldQuaternion(_qr)));
    }
    o.q.multiply(rig.rp.dragged);
    return true;
  }
  // lie: where the hands took him (captured), or the put-down spot, stretched away from the transporter
  if (st.to !== 'lie' || st.kind === 'lift' || st.kind === 'grab') {
    if (!rig.cap) return false;
    o.p.copy(rig.cap.pel); o.q.copy(rig.cap.qPel);
    return true;
  }
  const spot = st.spot || { x: root.position.x, z: root.position.z };
  const gy = c?.world?.groundY ? c.world.groundY(spot.x, spot.z) + (c.y || 0) : root.position.y;
  // the spot's own heading when the drop turned him (abilities/common dropSpot: no room lying the natural way)
  if (spot.heading != null) o.q.setFromAxisAngle(Y, Math.PI / 2 - spot.heading);
  else if (st.kind === 'release') root.getWorldQuaternion(o.q);
  else { cm?.root?.getWorldQuaternion(_q); o.q.copy(_q).multiply(_qr.setFromAxisAngle(Y, Math.PI)); }
  o.p.set(spot.x, gy, spot.z);
  // Match the clip and its *own* bind-space pelvis through the last
  // key. Blending through a dead man's supine pose rolls a living
  // casualty onto his back and then through another half-turn at rest.
  if (model.unit?.downed && rig.pelDown) {
    o.q.multiply(_qr.setFromAxisAngle(Y, landingTurn(model, st)));
    o.p.add(_a.copy(rig.pelDown).applyQuaternion(o.q));
    o.q.multiply(rig.rp.down);
    return true;
  }
  if (rig.pelDead) o.p.add(_a.copy(rig.pelDead).applyQuaternion(o.q));
  o.q.multiply(rig.rp.dead);
  return true;
}

// The carrier kneels in the space behind the drop spot. In open ground
// turn the load across the knees *before* lowering it, head to the
// carrier's left. A wounded buddy finishes face-down, hence the opposite
// turn to a supine guard. Test both ends and the turn once per spot.
// Leave narrow doorways, steps and obstructed landings in their authored
// direction. This is a render bearing only, never a new simulation pose.
export const LANDING_REACH = .162;
export function landingTurn(model, st) {
  const u = model.unit, drop = u?.carryDrop;
  if (st ? st.kind !== 'putDown' : drop?.how !== 'gentle' || drop.mode !== 'shoulder') return 0;
  const key = st ? st.spot : drop;
  if (!key) return 0;
  const rig = rigOf(model);
  if (rig.landing?.key === key) return rig.landing.turn;
  const spot = st ? key : u, h = spot.heading ?? (st?.carrier?.heading || 0) + Math.PI;
  const world = u.world, grid = world?.grid, down = u.downed;
  const offset = down ? 0 : LANDING_REACH;
  const x = spot.x - offset * Math.cos(h), z = spot.z - offset * Math.sin(h);
  let turn = down ? -Math.PI / 2 : 1.445;
  if (grid?.block) {
    const bearing = h - turn, level = (st ? st.carrier.y : u.y) || 0;
    if (!proneClear(grid, x, z, bearing) || !proneClear(grid, x, z, bearing + Math.PI) ||
        !sweepClear(world, x, z, h, bearing, 'downed', .02, u, level)) turn = 0;
  }
  rig.landing = { key, turn };
  return turn;
}

/** World placement of an authored key in the transporter's frame (orientation as the 'dead' pose's body). */
function keyPlacement(model, st, at, o, rig) {
  const cr = st.carrier?.model?.root;
  if (!cr) return false;
  cr.updateMatrixWorld(true);
  o.p.set(at.p[0], at.p[1], at.p[2]);
  cr.localToWorld(o.p);
  cr.getWorldQuaternion(o.q);
  const D = Math.PI / 180;
  let yaw = at.e[1];
  if (at.near && rig.cap) { // the side nearest to how he lies (he is rolled, not spun round)
    _a.set(0, 0, 1).applyQuaternion(_qe.copy(rig.cap.qPel).multiply(_qe2.copy(rig.rp.dead).invert()));
    _b.set(0, 0, 1).applyQuaternion(o.q);
    const rel = Math.atan2(_a.x, _a.z) - Math.atan2(_b.x, _b.z);
    let best = 1e9;
    for (const c of at.near) { const d = Math.abs(Math.atan2(Math.sin(rel - c * D), Math.cos(rel - c * D))); if (d < best) { best = d; yaw = c; } }
  }
  // The loaded boots pass around opposite sides of the planted knee.
  if (st.kind === 'lift' && at.near) rig.liftSide = yaw < 0 ? -1 : 1;
  if (model.unit?.downed && rig.pelDown && st.kind === 'putDown') {
    _e.set(-59 * D, Math.PI + landingTurn(model, st), 0, 'YXZ');
    o.q.multiply(_q.setFromEuler(_e)).multiply(rig.rp.down);
    return true;
  }
  // Keep the pack rolled outwards. The flat key buries the stock
  // below the paving and traps the muzzle under the reaching arm.
  const slung = at.near && st.kind === 'lift' && rig.cap?.rifle;
  _e.set((slung ? 8 : at.e[0]) * D, yaw * D, (slung ? 55 : at.e[2]) * D, 'YXZ');
  o.q.multiply(_q.setFromEuler(_e)).multiply(rig.rp.dead);
  return true;
}

// ------------------------------------------------------------------ evaluation

const ARMS = /^(clavicle|upperarm|lowerarm|hand)_[lr]$/i;
const mk = () => ({ p: new Vector3(), q: new Quaternion() });
const _qb = new Quaternion(), _qp = new Quaternion(), _pl = new Vector3();
const KP = [mk(), mk(), mk(), mk()];

/** Per-model transport state (captured start pose, cached static poses, measured offsets). */
export function rigOf(model) { return model._tp || (model._tp = { cap: null, poses: null }); }

function poses(model, rig) {
  if (!rig.poses) {
    rig.poses = { dead: clipPose(model, 'dead', 1, true), carried: clipPose(model, 'carried', 0), dragged: clipPose(model, 'being_dragged', 0),
      idle: clipPose(model, 'idle', 0) };
    rig.poses.idle ||= rig.poses.dead;
    if (model.unit?.downed) rig.poses.down = clipPose(model, 'downed_idle', 0);
    // limp arms hanging from the shoulders while he is held upright (the arm bones of the standing pose)
    rig.poses.arms = { q: new Map([...rig.poses.idle.q].filter(([n]) => ARMS.test(n))), pelvis: null };
    rig.poses.carried ||= rig.poses.dead; rig.poses.dragged ||= rig.poses.dead;
  }
  return rig.poses;
}

/** Capture how and where the body lies right now (start of a lift / grab; call before the mixer update). */
export function captureStart(model) {
  const rig = rigOf(model), body = model._body(), pel = socket(model.real, 'pelvis');
  model.root.updateMatrixWorld(true);
  rig.cap = { pose: capturePose(model), pel: pel ? pel.getWorldPosition(new Vector3()) : model.root.position.clone(),
    qPel: pel ? pel.getWorldQuaternion(new Quaternion()) : body.getWorldQuaternion(new Quaternion()) };
  // Cache arm bearings in the fallen man's horizontal frame. The near
  // wrist needn't be on the same side as his shoulder after a fall.
  const B = model.real?.inner?.bones;
  if (B?.pelvis && B.spine_03) {
    const f = wpos(B.pelvis).sub(wpos(B.spine_03)).setY(0).normalize();
    const arms = rig.cap.arms = {};
    if (model.clip === 'dead_prone' && B.upperarm_l && B.upperarm_r &&
      wpos(B.upperarm_l).sub(wpos(B.upperarm_r)).dot(f.clone().cross(Y)) > .2) arms.faceDown = true;
    arms.supine = !model.unit?.alive && model.clip === 'dead' && B.upperarm_l && B.upperarm_r &&
      wpos(B.upperarm_l).sub(wpos(B.upperarm_r)).dot(f.clone().cross(Y)) < -.16;
    // Test the toe path of the carrier's lead boot in the standing
    // frame. Keep this bearing fixed as the ankles roll out of its way.
    const lift = model.unit?.pendingLift;
    const root = lift?.by?.model?.root;
    // A feet-first approach begins with the nearer shin. Match hands by
    // lateral position before the roll. Re-sorting mid-turn swaps wrists.
    if (lift?.mode === 'drag' && root && B.foot_l && B.foot_r) {
      const feet = rig.cap.feet = {};
      const extra = arms.supine ? shortGrab(lift.by, model.unit) : 0;
      if (arms.supine && B.Head) arms.far = smooth((root.worldToLocal(wpos(B.Head)).z + extra - .82) / .59);
      const l = root.worldToLocal(wpos(B.foot_l)), r = root.worldToLocal(wpos(B.foot_r));
      l.z += extra; r.z += extra;
      for (const side of ['l', 'r']) {
        const leg = (side === 'l') === (l.x > r.x) ? 'l' : 'r';
        const p = leg === 'l' ? l : r;
        feet[side] = { leg, amt: smooth((.83 - Math.hypot(p.x, p.z)) / .21) };
      }
    }
    if (lift?.mode === 'shoulder' && root) {
      let near = 0;
      for (const joint of [B.foot_l, B.foot_r, B.ball_l, B.ball_r]) {
        if (!joint) continue;
        const p = root.worldToLocal(wpos(joint));
        const d = Math.hypot(p.x - .31, p.z - .33, Math.max(0, Math.abs(p.y - .1) - .14));
        near = Math.max(near, smooth((.31 - d) / .16));
      }
      if (near > 0) {
        const world = lift.by.world, surface = walkingGround(world);
        let rise = 0;
        if (surface) {
          const a = root.localToWorld(new Vector3(.31, 0, .18));
          const b = root.localToWorld(new Vector3(.242, 0, .014));
          rise = surface.call(world, b.x, b.z) - surface.call(world, a.x, a.z);
        }
        // Do not retarget across a riser or over a ledge.
        if (Math.abs(rise) < .09) rig.cap.step = { near: near * smooth((.09 - Math.abs(rise)) / .04), rise };
      }
    }
    for (const s of ['l', 'r']) {
      for (const [key, end] of [['upperarm_', 'lowerarm_'], ['lowerarm_', 'hand_'], ['hand_', 'middle_01_']]) {
        const joint = B[key + s], tip = B[end + s];
        if (!joint || !tip) continue;
        const v = wpos(tip).sub(wpos(joint)).normalize();
        arms[key + s] = { yaw: Math.atan2(v.x * f.z - v.z * f.x, v.dot(f)), y: v.y };
      }
    }
  }
  return rig.cap;
}

/** Body-local pelvis (and chest) of the static poses, measured once per model. */
function measure(model, rig, guard) {
  if (rig.pelDead) return;
  const P = poses(model, rig);
  writePose(model, [{ pose: P.dead, w: 1 }], guard);
  rig.pelDead = localOf(model, 'pelvis', new Vector3());
  rig.rp = { dead: localRot(model, 'pelvis', new Quaternion()) };
  writePose(model, [{ pose: P.dragged, w: 1 }], guard);
  rig.pelDrag = localOf(model, 'pelvis', new Vector3()); rig.chestDrag = localOf(model, 'spine_03', new Vector3());
  if (model.real?.inner?.parts?.LOD0) {
    const left = localOf(model, 'upperarm_l', new Vector3()), right = localOf(model, 'upperarm_r', new Vector3());
    if (left && right) rig.collar = left.lerp(right, .5);
  }
  rig.rp.dragged = localRot(model, 'pelvis', new Quaternion());
  // Measure the seat in the same pitched frame used throughout the
  // drag. The bulkier trousers are up to five centimetres deeper than
  // the common hip offset. Ignore detached pouches and swinging limbs.
  const mesh = model.real.inner?.parts?.LOD1;
  if (mesh && rig.pelDrag) {
    const angle = new Matrix4().makeRotationX(DRAG_POSE.pitch);
    const hip = rig.pelDrag.clone().applyMatrix4(angle);
    const frame = angle.multiply(model._body().matrixWorld.clone().invert());
    const joints = mesh.geometry.attributes.skinIndex, bones = mesh.skeleton.bones;
    const list = bodyVertexList(mesh).filter(i => bones[joints.getX(i)]?.name === 'pelvis');
    rig.seat = clamp(hip.y - skinnedMinY(mesh, { list, frame }) + .004 - DRAG_POSE.lift, 0, .075);
  }
  if (P.down) {
    writePose(model, [{ pose: P.down, w: 1 }], guard);
    rig.pelDown = localOf(model, 'pelvis', new Vector3());
    rig.rp.down = localRot(model, 'pelvis', new Quaternion());
  }
  writePose(model, [{ pose: P.carried, w: 1 }], guard);
  rig.rp.carried = localRot(model, 'pelvis', new Quaternion());
}

function place(model, st, key, o, rig) {
  if (key.at === 'from') return endPlacement(model, st, st.from, o, rig);
  if (key.at === 'to') return endPlacement(model, st, st.to, o, rig);
  return keyPlacement(model, st, key.at, o, rig);
}

/**
 * Put the body group so that its pelvis lands on world `P` with world orientation `Q` (the body group's own, or the
 * pelvis bone's when `rp` = the pelvis' body-local rotation is given).
 */
export function setBody(model, P, Q, pelLocal, rp = null) {
  const root = model.root, body = model._body();
  _qb.copy(Q);
  if (rp) _qb.multiply(_qe.copy(rp).invert());
  root.getWorldQuaternion(_qr).invert();
  Q = _qb.normalize();
  body.quaternion.copy(_qr).multiply(Q);
  _p.copy(pelLocal).applyQuaternion(Q);
  body.position.copy(P).sub(_p).sub(root.position).applyQuaternion(_qr);
}

/**
 * Sweep the load round the outside of the carrier's right shoulder.
 * The original pelvis track takes a shortcut through his face and belt.
 * The two turning clips have different timing. Use their own beats for
 * elbow clearance and a common drag-to-shoulder parameter for the arc.
 * These corrections move only the drawn group and bones.
 */
function shoulderPass(model, st, guard) {
  const cr = st.carrier?.model?.root;
  if (!cr) return;
  const k = st.k;
  const hump = (a, b, c, d) => smooth((k - a) / (b - a)) * smooth((d - k) / (d - c));
  cr.getWorldQuaternion(_qr);
  _qe.copy(_qr).invert();
  function move(x, y, z) {
    _a.set(x, y, z).applyQuaternion(_qr);
    model._body().position.add(_a.applyQuaternion(model.root.getWorldQuaternion(_qe2).invert()));
  }
  function swing(side, x, z, y = 0, lower = false) {
    if (Math.abs(x) + Math.abs(y) + Math.abs(z) < 1e-4) return;
    const arm = socket(model.real, (lower ? 'lowerarm_' : 'upperarm_') + side);
    if (!arm) return;
    guard?.touch(arm);
    const s = side === 'l' ? 1 : -1;
    _q.setFromEuler(_e.set(x, s * y, s * z, 'XYZ')).premultiply(_qr).multiply(_qe);
    rotWorld(arm, _q);
  }

  if (st.kind === 'lift' || st.kind === 'grab') {
    const feet = st.kind === 'grab' && model._tp.cap?.feet;
    const pull = feet ? .036 - .166 * Math.max(feet.l.amt, feet.r.amt) : -.13;
    move(0, 0, pull * hump(.27, .345, .49, .58));
    const far = feet && model._tp.cap.arms?.far;
    if (far) move(0, 0, -.21 * far * hump(.195, .29, .425, .58));
    if (st.kind === 'grab') move(0, 0, .172 * hump(.514, .653, .784, .925));
  }
  if (st.kind === 'release') {
    // Let the low arm clear the bent knee before resting the trunk. Make
    // space for the helmet as the carrier bends. A wounded teammate rolls
    // the pack over sooner to finish prone.
    swing('r', 0, .25 * hump(.16, .31, .45, .61), -.62 * smooth((k - .64) / .19));
    const roll = hump(.13, .35, .43, .59);
    const room = model.unit?.downed ? .306 * hump(.024, .241, .383, .76) : .583 * hump(.063, .438, .505, .778);
    move(-.013 * roll, model.unit?.alive === false ? .058 * smooth(k / .6) : 0, .026 * roll + room);
    return;
  }
  const lift = st.kind === 'lift', drop = st.kind === 'putDown';
  if (lift && model._tp.cap?.rifle) {
    // Lead with the hips and keep the rifle outside the kneeling leg.
    const spy = st.carrier.role === 'spy';
    move((spy ? -.093 : -.07) * hump(.19, .296, .38, .52), .1 * hump(.24, .365, .415, .55),
      (spy ? .22 : .215) * hump(.146, .28, .415, .525));
  }
  if (drop && model.unit?.downed && landingTurn(model, st)) {
    // Clear the beret on the way off the shoulder, then clear the knees.
    const rise = hump(.062, .19, .23, .387);
    move(-.19 * rise, .088 * rise, .29 * hump(.135, .335, .579, .786));
  }
  if (st.kind === 'toShoulder') {
    const w = hump(.035, .17, .315, .45);
    swing('l', .30 * w, 1.12 * w);
    swing('l', -.25 * w, -.70 * w, 0, true);
    swing('r', .64 * hump(.09, .16, .25, .36), .56 * hump(.04, .14, .175, .31)
      + .25 * hump(.12, .21, .37, .45) - .12 * hump(.73, .79, .81, .88));
  } else if (st.kind === 'toDrag') {
    const w = hump(.55, .65, .785, .865);
    swing('l', .25 * w + .22 * hump(.39, .48, .54, .68), .55 * w);
    swing('r', .45 * w - .16 * hump(.32, .425, .47, .56), .44 * w);
    swing('l', -.16 * w, -.46 * w, 0, true);
    swing('r', -.16 * w, -.46 * w, 0, true);
  } else if (lift) {
    // The captured pose can lie on either side. Raise only a wrist
    // actually close to the kneeling carrier.
    const w = hump(.185, .277, .313, .39);
    if (w > 0) {
      for (const side of ['l', 'r']) {
        const arm = socket(model.real, 'upperarm_' + side), wrist = socket(model.real, 'hand_' + side);
        if (!arm || !wrist) continue;
        arm.getWorldPosition(_a); wrist.getWorldPosition(_b);
        const near = smooth((.61 - _b.distanceTo(cr.getWorldPosition(_c))) / .24);
        _c.subVectors(_b, _a).cross(Y);
        if (near > 0 && _c.lengthSq() > 1e-4) {
          guard?.touch(arm);
          rotWorld(arm, _q.setFromAxisAngle(_c.normalize(), .53 * w * near));
        }
      }
    }
    const turn = hump(.45, .565, .615, .7);
    swing('r', -.36 * turn, -.11 * turn - .26 * hump(.71, .77, .81, .9));
  } else if (!drop) return;

  // Thread the left elbow past the chest. Lift the waist before the
  // roll over the shoulder so the sling and thigh clear the head.
  const swap = !lift && !drop, q = lift || st.kind === 'toShoulder' ? k : 1 - k;
  const near = swap ? smooth(q / .125) * smooth(((st.kind === 'toShoulder' ? .412 : .44) - q) / .17) : 0;
  const start = swap ? smooth((q - .185) / .17) : lift ? smooth((q - .36) / .21) : smooth((q - .25) / .16);
  const turn = start * smooth((.86 - q) / .15);
  const side = smooth((q - .72) / .105) * smooth((.965 - q) / .08);
  const haul = smooth((q - .59) / .17) * smooth((.973 - q) / .13);
  const up = lift ? hump(.21,.354,.422,.57) : drop ? hump(.4, .57, .65, .74) : 0;
  const width = swap ? .295 + .081 * hump(.28, .37, .49, .565) - .095 * smooth((q - .49) / .13) : .294;
  const arc = swap ? smooth((q - .065) / .08) * smooth((.34 - q) / .08) : 0;
  if (swap) swing('l', .76 * smooth((q - .32) / .08) * smooth((.555 - q) / .086), 0);
  // Let the forearms trail the turn as the folded and standing
  // shoulders exchange roles.
  const weight = smooth((q - .625) / .145) * smooth((1 - q) / .13);
  swing('l', 0, .30 * weight);
  swing('r', 0, .122 * weight);
  swing('l', 0, .16 * weight, 0, true);
  swing('r', 0, .16 * weight, 0, true);
  if (swap) {
    const roll = smooth((q - .12) / .21) * smooth((.83 - q) / .21);
    const outward = smooth((q - .055) / .21) * smooth((.62 - q) / .34);
    // Relax the neck and spine around the belt grip. The head takes
    // the outside of the turn before folding over the shoulder.
    function relax(n, x, z) {
      const joint = socket(model.real, n);
      if (!joint) return;
      guard?.touch(joint);
      _q.setFromEuler(_e.set(x, 0, z, 'XYZ')).premultiply(_qr).multiply(_qe);
      rotWorld(joint, _q);
    }
    relax('spine_01', -.28 * roll, .20 * outward);
    relax('spine_03', -.25 * roll, .21 * outward);
    relax('neck_01', -.2 * roll, .27 * outward);
    swing('l', .48 * roll, -.36 * outward);
    swing('r', .48 * roll, .4 * outward);
    const trail = smooth((q - .19) / .12) * smooth((.56 - q) / .1);
    if (trail) {
      const arm = socket(model.real, 'upperarm_l'), elbow = socket(model.real, 'lowerarm_l');
      _a.set(.10, -.68, .55).applyQuaternion(_qr);
      steer(arm, elbow, _a, .86 * trail, guard);
      _a.set(.2, -.7, .34).applyQuaternion(cr.getWorldQuaternion(_qr));
      steer(elbow, socket(model.real, 'hand_l'), _a, .82 * trail, guard);
      cr.getWorldQuaternion(_qr);
    }
  }
  move(-.191 * near - (width - .118 * near) * turn - .214 * side,
    .297 * haul + .07 * up, .198 * near + .077 * arc + .266 * turn * (1 - .68 * near));
}

/**
 * Pose and place a transported man for phase `st` (paired track, or the live hold). `guard` records direct bone
 * writes (unit-model restores them before the next mixer update). @returns {boolean} placed
 */
export function poseTransported(model, st, guard = null) {
  const rig = rigOf(model), P = poses(model, rig);
  if (!P.dead || !socket(model.real, 'pelvis')) return false;
  measure(model, rig, guard);
  const keys = st.kind === 'hold' ? null : TRACKS[st.kind];
  if (!keys) {
    const pl = localOf(model, 'pelvis', _pl), rp = localRot(model, 'pelvis', _qp);
    if (!pl || !endPlacement(model, st, st.from, KP[1], rig)) return false;
    setBody(model, KP[1].p, KP[1].q, pl, rp);
    return true;
  }
  let i = 0;
  while (i < keys.length - 2 && st.k > keys[i + 1].k) i++;
  const k0 = keys[i], k1 = keys[i + 1];
  const t = clamp((st.k - k0.k) / Math.max(1e-6, k1.k - k0.k), 0, 1);
  // A prone load can turn through almost pi radians in half a second.
  // Ramp up to a steady roll. Keep some speed through the lift keys so
  // he doesn't stop in midair then accelerate over the soldier's face.
  let u = smooth(t);
  if (st.kind === 'grab' && i === 1) {
    u = t <= .2 ? t * t / .32 : t < .8 ? (t - .1) * 1.25 : 1 - (1 - t) ** 2 / .32;
  } else if (st.kind === 'lift') {
    if (i === 1) u = t < .24 ? t * t / .4224 : (t - .12) / .88;
    if (i === 2) u = t;
    if (i === 3) u = t < .7 ? t / .85 : 1 - (1 - t) ** 2 / .51;
  } else if (st.kind === 'toShoulder' || st.kind === 'toDrag') {
    // Preserve velocity through the quarter-turn. Stopping the load
    // on each twist key forces the next lift to catch up in six frames.
    u = i === 0 ? t * t * (2 - t) : i === 3 ? t * (1 + t - t * t) : t;
  }
  // skeleton: blend of the static poses
  const list = [];
  for (const n of new Set([...Object.keys(k0.pose), ...Object.keys(k1.pose)])) {
    const w = (k0.pose[n] || 0) * (1 - u) + (k1.pose[n] || 0) * u;
    const pose = n === 'cap' ? rig.cap?.pose || P.dead
      : n === 'dead' && model.unit?.downed && st.to === 'lie' && P.down ? P.down : P[n];
    if (w > 1e-4 && pose) list.push({ pose, w });
  }
  writePose(model, list, guard);
  const pl = localOf(model, 'pelvis', _pl), rp = localRot(model, 'pelvis', _qp);
  // root: Catmull-Rom through the key pelvis positions, slerp between the key orientations
  const ids = [k0.at === 'to' ? i : Math.max(0, i - 1), i, i + 1, Math.min(keys.length - 1, i + 2)];
  for (let j = 0; j < 4; j++) if (!place(model, st, keys[ids[j]], KP[j], rig)) return false;
  const [A, B, C, D] = KP, u2 = u * u, u3 = u2 * u;
  _a.copy(B.p).multiplyScalar(2)
    .addScaledVector(_b.copy(C.p).sub(A.p), u)
    .addScaledVector(_b.copy(A.p).multiplyScalar(2).addScaledVector(B.p, -5).addScaledVector(C.p, 4).sub(D.p), u2)
    .addScaledVector(_b.copy(B.p).multiplyScalar(3).sub(A.p).addScaledVector(C.p, -3).add(D.p), u3)
    .multiplyScalar(0.5);
  // Both opening keys are the captured pose. Suppress the next key’s
  // negative tangent until the carrier actually starts to roll the load.
  if ((st.kind === 'lift' || st.kind === 'grab') && i === 0) _a.copy(B.p);
  _q.copy(B.q).slerp(C.q, u);
  const rollOver = st.from === 'lie' || (st.kind === 'release' && model.unit?.downed);
  if (rollOver && k0.at === 'from' && k1.at !== 'from' && rig.rp.dead) {
    // Do not pitch the wearer end over end when the rescuing soldier is at
    // his feet. Resolve the in-plane turn separately from rolling to the side.
    _b.set(0, 0, 1).applyQuaternion(_qr.copy(rig.rp.dead).invert());
    _c.copy(_b).applyQuaternion(B.q);
    _b.applyQuaternion(C.q);
    const yaw = Math.atan2(_c.z * _b.x - _c.x * _b.z, _b.x * _c.x + _b.z * _c.z);
    _q.copy(B.q).premultiply(_qr.setFromAxisAngle(Y, yaw)).slerp(C.q, u)
      .premultiply(_qr.setFromAxisAngle(Y, yaw * (u - 1)));
  }
  // A pickup from inside arm's reach steps back to make space. Shift
  // the turn keys into that moving frame, leaving the captured end of
  // the curve alone until the hands have actually taken hold.
  const back = st.kind === 'grab' && st.carrier.model?._grabStep;
  if (back && i > 0) {
    // Sum the Catmull-Rom weights of the two 'from' keys.
    const captured = -.5 * u * (1 - u) ** 2 + (i === 1 ? 1 + u2 * (1.5 * u - 2.5) : 0);
    _b.set(0, 0, 1).applyQuaternion(st.carrier.model.root.getWorldQuaternion(_qr));
    _a.addScaledVector(_b, captured * shortGrab(st.carrier, model.unit) - back);
  }
  setBody(model, _a, _q, pl, rp);
  shoulderPass(model, st, guard);
  if (st.kind === 'lift' && rig.cap?.step) shortStep(st, rig.cap.step);
  if (st.kind === 'grab' || st.kind === 'lift') tuckRoll(model, st, rig.cap?.arms, guard);
  // Settle on the same drawn ground used immediately after release.
  // Living captives have their own authored floor pose.
  if (st.to === 'lie' && model.unit?.alive === false && st.k >= (st.kind === 'putDown' ? .72 : .65)) {
    const ground = model._lyingGround?.();
    if (ground) {
      const writer = guard ? { before: b => guard.touch(b), after() {} } : null;
      restOnGround(model, ground, writer, null, smooth((st.k - .69) / .11), 0);
    }
  }
  return true;
}
// ------------------------------------------------------------------ leg grounding (§C.2 fallback pose)

const _A = new Vector3(), _B = new Vector3(), _C = new Vector3(), _T = new Vector3(), _ax = new Vector3(), _d1 = new Vector3(), _d2 = new Vector3();
const _pq = new Quaternion(), _rq = new Quaternion();

/** Rotate `bone` by the WORLD rotation `q` (its children follow). */
function rotWorld(bone, q) {
  bone.parent.getWorldQuaternion(_pq);
  _rq.copy(_pq).normalize().invert().multiply(q).multiply(_pq);
  bone.quaternion.premultiply(_rq).normalize();
  bone.updateMatrixWorld(true);
}

/**
 * Analytic two-bone IK (hip a → knee b → ankle c) towards world point `t`, keeping the bend plane.
 * @returns {number} remaining distance (m)
 */
export function twoBoneIK(a, b, c, t) {
  a.getWorldPosition(_A); b.getWorldPosition(_B); c.getWorldPosition(_C); _T.copy(t);
  const lab = _B.distanceTo(_A), lcb = _C.distanceTo(_B), lat = clamp(_T.distanceTo(_A), 1e-3, lab + lcb - 1e-3);
  const ang = (u, v) => Math.acos(clamp(u.dot(v) / Math.max(1e-9, u.length() * v.length()), -1, 1));
  const ac_ab0 = ang(_d1.copy(_C).sub(_A), _d2.copy(_B).sub(_A));
  const ba_bc0 = ang(_d1.copy(_A).sub(_B), _d2.copy(_C).sub(_B));
  const ac_ab1 = Math.acos(clamp((lcb * lcb - lab * lab - lat * lat) / (-2 * lab * lat), -1, 1));
  const ba_bc1 = Math.acos(clamp((lat * lat - lab * lab - lcb * lcb) / (-2 * lab * lcb), -1, 1));
  _ax.copy(_d1.copy(_C).sub(_A)).cross(_d2.copy(_B).sub(_A));
  if (_ax.lengthSq() < 1e-12) return _C.distanceTo(_T);
  _ax.normalize();
  rotWorld(a, _q.setFromAxisAngle(_ax, ac_ab1 - ac_ab0));
  rotWorld(b, _q.setFromAxisAngle(_ax, ba_bc1 - ba_bc0));
  c.getWorldPosition(_C);
  _d1.copy(_C).sub(_A); _d2.copy(_T).sub(_A);
  const turn = ang(_d1, _d2);
  if (turn > 1e-5) { _ax.copy(_d1).cross(_d2).normalize(); rotWorld(a, _q.setFromAxisAngle(_ax, turn)); }
  c.getWorldPosition(_C);
  return _C.distanceTo(_T);
}

/** Heel (ankle bone) height above the ground of a dragged man's trailing legs (m). */
export const DRAG_HEEL = 0.08;

/**
 * How much the dragged man's heels are put on the ground in a phase (0..1): fully while dragged, eased in as he is
 * lowered into the drag (grab, toDrag) and out as he is let go or hauled up (release, toShoulder).
 */
export function dragGroundWeight(st) {
  if (!st) return 0;
  if (st.kind === 'hold') return st.from === 'drag' ? 1 : 0;
  const ramp = (a, b) => smooth((st.k - a) / (b - a));
  switch (st.kind) {
    case 'grab': return ramp(0.74, 1);
    case 'toDrag': return ramp(0.68, 1);
    case 'release': return 1 - ramp(0.5, 0.9);
    case 'toShoulder': return 1 - ramp(0, 0.3);
    default: return 0;
  }
}

// Follow the actual roll of the boot. The heel can be clear with the
// toe almost vertical below it. Turn the foot only if the forefoot
// would be under the surface. No mesh sampling during a haul.
function groundToe(R, ft, s, gy, ey, guard, roll = 1) {
  const toe = socket(R, 'ball_' + s);
  if (!toe) return false;
  toe.getWorldPosition(_T);
  const floor = gy(_T.x, _T.z) + ey + .058 - .20 * (1 - roll);
  if (_T.y >= floor) return false;
  ft.getWorldPosition(_F);
  _T.sub(_F);
  _ax.copy(_T).cross(Y);
  if (_ax.lengthSq() < 1e-6) return false;
  const length = _T.length();
  const delta = Math.asin(clamp((floor - _F.y) / length, -1, 1)) - Math.asin(clamp(_T.y / length, -1, 1));
  guard?.touch(ft);
  rotWorld(ft, _q.setFromAxisAngle(_ax.normalize(), Math.min(1.45, delta)));
  return true;
}

// The kneeling and loaded idle clips were authored at different
// heights. Blending the bones alone drives the rear boot through the
// floor before the knee unfolds. Fit the actual tread, preserving the
// angle of the boot (toe-down while kneeling, heel-down when towed).
const bootLists = new WeakMap();
const _soleTarget = new Vector3(), _oldShin = new Quaternion(), _newShin = new Quaternion();

// Keep the boot's world orientation when the shin bends to lift the
// heel. A toe tipped straight down by that bend has no stable roll axis.
function seatAnkle(thigh, calf, foot, target) {
  calf.getWorldQuaternion(_oldShin).normalize();
  twoBoneIK(thigh, calf, foot, target);
  calf.getWorldQuaternion(_newShin);
  foot.quaternion.premultiply(_newShin.normalize().invert().multiply(_oldShin)).normalize();
  foot.updateMatrixWorld(true);
}

function sole(model, side, ground, plant, guard, height = model.unit?.y || 0, settle = 0) {
  const h = model.real?.inner, mesh = h?.parts?.LOD1, B = h?.bones;
  const foot = B?.['foot_' + side], calf = B?.['calf_' + side], thigh = B?.['thigh_' + side];
  if (!foot || !calf || !thigh || !mesh?.skeleton || !mesh.geometry.attributes.skinIndex) return false;
  let lists = bootLists.get(mesh.geometry);
  if (!lists) {
    lists = { l: [], r: [] };
    const joints = mesh.geometry.attributes.skinIndex;
    const sides = mesh.skeleton.bones.map(b => /^(ball|foot)_(l|r)$/.exec(b.name)?.[2]);
    for (let i = 0; i < joints.count; i++) {
      const s = sides[joints.getX(i)];
      if (s) lists[s].push(i);
    }
    bootLists.set(mesh.geometry, lists);
  }
  const list = lists[side];
  if (!list.length) return false;
  foot.getWorldPosition(_soleTarget);
  const low = skinnedMinY(mesh, { list });
  const y = ground.call(model.unit?.world, _soleTarget.x, _soleTarget.z) + height;
  const dy = y + .002 - low;
  // Rotate the whole leg at the hip in its vertical plane. Counter-rotate
  // the boot to keep the current contact edge instead of burying the toe.
  if (settle > 0 && Math.abs(dy) > .001) {
    thigh.getWorldPosition(_H);
    _d1.copy(_soleTarget).sub(_H);
    const length = _d1.length();
    _ax.copy(_d1).cross(Y);
    if (length < .3 || _ax.lengthSq() < .01) return false;
    const a = Math.asin(clamp((_d1.y + dy + .0025) / length, -.994, .994))
      - Math.asin(clamp(_d1.y / length, -1, 1));
    guard?.touch(thigh); guard?.touch(foot);
    _ax.normalize();
    rotWorld(thigh, _q.setFromAxisAngle(_ax, a * settle));
    rotWorld(foot, _q.setFromAxisAngle(_ax, -a * settle));
    return true;
  }
  if (!Number.isFinite(dy) || Math.abs(dy) < .002 || dy > .37 || dy < (plant ? -.084 : 0)) return false;
  for (const b of [thigh, calf, foot]) guard?.touch(b);
  _soleTarget.y += dy;
  seatAnkle(thigh, calf, foot, _soleTarget);
  return true;
}

const planted = new Set(['drag_grab', 'drag_idle', 'carry_idle', 'drag_to_shoulder',
  'shoulder_to_drag', 'lift_to_shoulder', 'put_down', 'drag_release']);

function shortGrab(u, g) {
  return clamp(CONFIG.abilities.hand.reach - .01 - Math.hypot(u.x - g.x, u.z - g.z), 0, .67);
}

// A standing fall places the pelvis about half a metre behind its
// original mark. Make room for the head and outstretched arms before
// planting a knee. Only move the drawing, and never across a wall or lip.
function standClear(model, guard) {
  const u = model.unit, world = u.world, mark = u.pendingTransport;
  const lift = mark?.pendingLift;
  const approach = u.pendingAbility?.def?.id === 'drag';
  model._towRoom = model._towStart = model._grabStep = 0;
  if (!world?.house?.dragBodies || u.vehicle || u._ladder || u._climb || u.carrying || u.stance !== 'stand' ||
      (lift ? lift.mode !== 'drag' : model.anim !== 'idle' && !(approach && model.anim === 'walk'))) return false;
  const B = model.real.inner?.bones;
  if (!B?.pelvis) return false;
  let room = 0, extra = 0, dx, dz, phase;
  for (const g of mark ? [mark] : world.enemies || []) {
    if (g.alive || g.state !== 'dead' || g.hiddenBody || g.carriedBy || g.vehicle ||
        Math.abs(g.y - u.y) > .27 || g.deathTime == null) continue;
    const a = u.x - g.x, b = u.z - g.z, rr = a * a + b * b;
    if (rr >= 3.61 || rr < .01) continue;
    // At mid-grab the load switches to being_dragged. Keep using its
    // captured orientation until both feet finish recovering.
    if (g.model?.clip !== 'dead' && (lift ? !g.model?._tp?.cap?.arms?.supine : g.model?.clip !== 'die')) continue;
    const gap = Math.sqrt(rr);
    // Walking past a body or turning away from it must never warp the
    // walk cycle. Only the man watching the fall gives ground.
    const facing = -(a * Math.cos(u.heading) + b * Math.sin(u.heading)) / gap;
    const watch = lift || approach ? 1 : smooth((facing - .55) / .36) * smooth((gap - .16) / .45);
    if (!watch) continue;
    const along = -(a * Math.cos(g.heading) + b * Math.sin(g.heading)) / gap;
    const t = (world.time - g.deathTime - .406) / .504;
    // The order can finish a short step as the carrier kneels.
    // Let the foot give up that distance rather than kick the helmet.
    const under = shortGrab(u, g);
    const close = clamp(1.271 - gap - under, 0, .1) * (lift ? 1 - smooth((lift.t / lift.dur - .191) / .103) : 1);
    const back = (.34 + (.11 + close) * smooth((along - .69) / .24)) * smooth((1.33 - gap - under + .55 * along) / .39);
    const weight = watch * smooth(t);
    if ((back + under) * weight > room + extra) {
      room = back * weight;
      extra = under * weight;
      dx = a / gap; dz = b / gap; phase = t;
    }
  }
  if (!(room + extra)) return false;
  const shift = lift ? room * (1 - smooth((lift.t / lift.dur - .414) / .32)) : room;
  if (lift && lift.t > lift.dur * .785) return false;
  const ground = walkingGround(world), tx = u.x + (room + extra) * dx, tz = u.z + (room + extra) * dz;
  if (!ground || Math.abs(ground.call(world, tx, tz) - ground.call(world, u.x, u.z)) > .14 ||
      world.grid?.walkableLine?.(u.x, u.z, tx, tz, u.pathQuery?.()) === false) return false;
  const stepBack = lift ? extra * (1 - smooth((lift.t / lift.dur - .471) / .31)) : extra;
  model._grabStep = stepBack;
  model._towRoom = shift;
  model._towStart = room;
  const pelvis = B.pelvis;
  guard.touch(pelvis);
  pelvis.getWorldPosition(_a);
  _a.x += (shift + stepBack) * dx; _a.z += (shift + stepBack) * dz;
  // Step away on the trailing boot first. Sink the hips slightly so
  // the other leg still reaches the ground while it takes the weight.
  const span = !lift && phase < 1 && model.anim === 'idle' ? (room + extra) / smooth(phase) : 0;
  if (span) _a.y -= span * .109 * Math.sin(Math.PI * phase);
  pelvis.position.copy(pelvis.parent.worldToLocal(_a));
  pelvis.updateMatrixWorld(true);
  if (span) {
    for (const s of ['r', 'l']) {
      const hip = B['thigh_' + s], knee = B['calf_' + s], boot = B['foot_' + s];
      if (!hip || !knee || !boot) continue;
      const f = smooth(2 * phase - (s === 'l' ? 1 : 0));
      const step = span * f - room - extra;
      boot.getWorldPosition(_soleTarget);
      _soleTarget.x += step * dx; _soleTarget.z += step * dz;
      _soleTarget.y += .053 * Math.sin(Math.PI * f) * span / .34;
      guard.touch(hip); guard.touch(knee); guard.touch(boot);
      seatAnkle(hip, knee, boot, _soleTarget);
    }
  }
  return true;
}

export function braceCarrier(model, dt, guard) {
  const u = model.unit;
  if (!u?.alive) return false;
  const room = standClear(model, guard);
  const work = planted.has(model.clip) || room;
  if (work) model._afterBrace = .17;
  else if (model._afterBrace > 0 && model.clip === 'idle') model._afterBrace -= dt;
  else { if (model._afterBrace) model._afterBrace = 0; return false; }
  const ground = walkingGround(u.world);
  if (!ground || u._ladder || u._climb || u.vehicle) return false;
  model.root.updateWorldMatrix(true, true);
  const plant = planted.has(model.clip);
  const l = sole(model, 'l', ground, plant, guard);
  return sole(model, 'r', ground, plant, guard) || l || room;
}

const _H = new Vector3(), _K = new Vector3(), _F = new Vector3();

/**
 * A dragged body's heels follow the ground (§C.2). The hold pose pitches the torso up about the pelvis, which tips the
 * straight legs down into the ground; each leg is swung back up by two-bone IK so the ankle trails at DRAG_HEEL above
 * the terrain, keeping the pose's hip-to-ankle reach (its knee bend, and loadGait's knee bumps) and its sideways
 * swing. A rise in the ground is followed at once (a heel never sinks); a dip is settled into over ~0.4 s (the legs
 * lag behind). `w` < 1 (transitions, dragGroundWeight) blends from the pose towards that; at any `w` (0 included:
 * the rest of a transition) an ankle is never left below the ground (floor: ground + DRAG_HEEL / 2, eased down to the
 * bare ground over w < 0.25 so it meets the lying pose's ankles at w = 0 without a jump).
 * `ey`: the elevation of the level he is on. During a transition that is the TRANSPORTER's (the load's own y is still
 * the shoulder height of 1.2 m above it while he is lowered into a drag: the heels were aimed 1.2 m up in the air).
 */
export function groundDraggedLegs(model, u, dt, guard = null, w = 1, ey = u?.y || 0) {
  const world = u?.world, surface = walkingGround(world);
  if (typeof surface !== 'function' || !(w >= 0)) return false;
  // Pavement and bridge support query the owner for elevation.
  const gy = (x, z) => surface.call(world, x, z);
  w = Math.min(1, w);
  const phase = transportState(u);
  // Maintain a boot sole under the ankle through the turn. Leave a
  // settled lying pose to the ground pass that also seats the arms.
  const plant = phase && (phase.kind === 'toDrag' || phase.kind === 'toShoulder'
    || phase.kind === 'lift' && phase.k > .116 || phase.kind === 'putDown' && phase.k < .72
    || phase.kind === 'grab' && phase.k > .193 || phase.kind === 'release' && phase.k < .64
    || phase.kind === 'hold' && phase.from === 'drag');
  // On a face-down landing, release the toe support into the lying
  // boot fit instead of changing ankle height at the end of the turn.
  const prone = phase?.kind === 'putDown' && u.downed;
  const plantRoll = phase?.kind === 'lift' ? smooth((phase.k - .116) / .145)
    : phase?.kind === 'grab' ? smooth((phase.k - .193) / .14)
    : prone ? smooth((.72 - phase.k) / .12) : 1;
  const brace = phase && (phase.kind === 'toShoulder' ? phase.k <= .55
    : phase.kind === 'toDrag' ? phase.k >= .45
    : phase.kind === 'hold' && phase.from === 'drag');
  const R = model.real, lag = model._legLag || (model._legLag = { l: null, r: null });
  const k = dt > 0 ? Math.min(1, dt / 0.4) : 1, g = (x, z) => gy(x, z) + ey + DRAG_HEEL;
  let did = false;
  for (const s of ['l', 'r']) {
    const th = R.getSocket?.('thigh_' + s), ca = R.getSocket?.('calf_' + s), ft = R.getSocket?.('foot_' + s);
    if (!th || !ca || !ft) continue;
    th.updateMatrixWorld(true);
    if (w === 0) { // the rest of a lift / lower: only an ankle under the snow is lifted onto it (cheap: no IK otherwise)
      lag[s] = null;
      if (phase?.kind === 'lift' && phase.k > .125 && phase.k < .55) {
        const settle = smooth((phase.k - .125) / .05) * smooth((.55 - phase.k) / .13);
        did = sole(model, s, gy, false, guard, ey, settle) || did;
      }
      ft.getWorldPosition(_F);
      const fl = gy(_F.x, _F.z) + ey + (plant ? .09 * plantRoll : 0);
      if (_F.y <= fl - (plant ? 0 : .01)) {
        guard?.touch(th); guard?.touch(ca);
        _T.set(_F.x, fl, _F.z);
        // A straight leg changes its bend plane near the top of the roll.
        // Lead the knee forward there so it cannot pop to the other side.
        if (phase?.kind === 'lift' && phase.carrier?.model?.root && phase.k > .42 && phase.k < .71) {
          guard?.touch(ft);
          th.getWorldPosition(_H);
          const forward = _d1.set(0, 0, 1).applyQuaternion(phase.carrier.model.root.getWorldQuaternion(_qr));
          const pole = ca.getWorldPosition(_K);
          const w = smooth((phase.k - .42) / .15) * smooth((.71 - phase.k) / .05);
          twoBoneIKPole(th, ca, ft, _T, pole.addScaledVector(forward, .29 * w));
        } else if (prone && plant) {
          guard?.touch(ft);
          seatAnkle(th, ca, ft, _T);
        } else twoBoneIK(th, ca, ft, _T);
        did = true;
      }
      if (plant) {
        did = groundToe(R, ft, s, gy, ey, guard, plantRoll) || did;
        // The tread extends about 45 mm beyond the ankle and the ball.
        // Keep both ends on the paving while the boot crosses its edge.
        const toe = prone && socket(R, 'ball_' + s);
        let level = ey;
        if (toe) {
          ft.getWorldPosition(_F);
          toe.getWorldPosition(_T).sub(_F);
          const heel = gy(_F.x - .3 * _T.x, _F.z - .3 * _T.z);
          const front = gy(_F.x + 1.3 * _T.x, _F.z + 1.3 * _T.z);
          level += Math.max(0, Math.max(heel, front) - gy(_F.x, _F.z));
        }
        did = sole(model, s, gy, brace, guard, level) || did;
      }
      continue;
    }
    th.getWorldPosition(_H); ca.getWorldPosition(_K); ft.getWorldPosition(_F);
    const len = _K.distanceTo(_H) + _F.distanceTo(_K);
    const reach = clamp(_F.distanceTo(_H), 0.3 * len, 0.985 * len);
    let hx = _F.x - _H.x, hz = _F.z - _H.z;
    const hl = Math.hypot(hx, hz);
    if (hl < 1e-4) continue;
    hx /= hl; hz /= hl;
    // the heel lands further out along the leg once it is raised: sample the ground there (two passes)
    let ty = g(_F.x, _F.z);
    for (let i = 0; i < 2; i++) {
      const h = Math.sqrt(Math.max(0, reach * reach - (ty - _H.y) ** 2));
      ty = g(_H.x + hx * h, _H.z + hz * h);
    }
    const prev = lag[s];
    lag[s] = prev == null || ty > prev || prev - ty > 0.6 ? ty : prev + (ty - prev) * k;
    ty = lag[s];
    const h = Math.sqrt(Math.max(0, reach * reach - (ty - _H.y) ** 2));
    _T.set(_H.x + hx * h, ty, _H.z + hz * h);
    if (w < 1) {
      _T.lerpVectors(_F, _T, w);
      _T.y = Math.max(_T.y, g(_T.x, _T.z) - DRAG_HEEL * (1 - 0.5 * Math.min(1, w * 4))); // blending: never under the snow
    }
    if (plant) _T.y = Math.max(_T.y, gy(_T.x, _T.z) + ey + .09 + .01 * w);
    if (_T.distanceToSquared(_F) >= 1e-4) {
      guard?.touch(th); guard?.touch(ca);
      twoBoneIK(th, ca, ft, _T);
      did = true;
    }
    if (plant) {
      did = groundToe(R, ft, s, gy, ey, guard, plantRoll) || did;
      did = sole(model, s, gy, brace, guard, ey) || did;
    }
  }
  return did;
}

// Pull the limbs lengthwise as he rolls. All rotations about the
// existing joints. Lifting the whole body by a buried toe made him
// hover on the opposite side of the roll.
function steer(bone, tip, target, weight, guard) {
  if (!bone || !tip || weight <= 0) return;
  const v = wpos(tip).sub(wpos(bone)).normalize();
  _q.setFromUnitVectors(v, target.normalize());
  guard?.touch(bone);
  rotWorld(bone, _qr.identity().slerp(_q, weight));
}

// A face-down turn goes around the elbows. Carry the far elbow over
// the belt with the wrist trailing. Fold the supporting arm out along
// the ground instead of taking the short arc through the neck.
const between = (a, b, t) => a + (b - a) * t;
const during = (k, a, rise, b, fall) => smooth((k - a) / rise) * smooth((b - k) / fall);
function overShoulder(down, k, key, cap, angle, slope, lower) {
  const left = key.endsWith('_l'), upper = key.startsWith('upper');
  const sign = left ? 1 : -1;
  let start = -sign * cap.yaw;
  if (start < -Math.PI / 2) start += 2 * Math.PI;
  let h, heading;
  if (!left) {
    const t = smooth(upper ? (k - .257) / .424 : (k - .187) / .47);
    heading = between(start, 2 * Math.PI + angle - .122 * smooth((.796 - k) / .102), t);
    const give = during(k, .22, .16, .626, .136);
    h = Math.max(slope - (upper ? .364 : .256) * give, between(cap.y, slope, t) - .62 * give);
  } else {
    const t = smooth(upper ? (k - .293) / .34 : (k - .31) / .284);
    heading = between(start, -angle, t) - .072 * during(k, .592, .114, .872, .15);
    h = between(cap.y, lower, t) + (upper ? 1.075 : .76) * during(k, .303, .148, .744, .163);
    h += .062 * during(k, .617, .08, .793, .089);
    if (upper) {
      heading -= .211 * during(k, .398, .133, .635, .093);
    } else {
      heading += .27 * during(k, .28, .125, .603, .11) - .752 * during(k, .36, .137, .63, .097);
      h -= .68 * during(k, .211, .143, .526, .103);
      h -= (.123 + .295 * smooth((k - .502) / .059)) * during(k, .34, .112, .66, .084);
      if (key.startsWith('hand')) h += .06 * during(k, .30, .16, .62, .13);
    }
    h = Math.max(slope, h);
  }
  h = clamp(h, -.94, .948);
  return down.clone().applyAxisAngle(Y, -sign * heading).multiplyScalar(Math.sqrt(1 - h * h)).setY(h);
}

function tuckRoll(model, st, arms, guard) {
  const k = st.k, lift = st.kind === 'lift';
  if (lift ? k <= .135 || k >= .83 : k <= .149 || k >= 1) return;
  const B = model.real.inner?.bones;
  if (!B?.upperarm_l || !B.upperarm_r || !B.pelvis || !B.spine_03) return;
  model.root.updateMatrixWorld(true);
  const shoulders = wpos(B.upperarm_l).sub(wpos(B.upperarm_r)).normalize();
  const feet = wpos(B.pelvis).sub(wpos(B.spine_03)).normalize();
  const front = new Vector3().crossVectors(feet, shoulders).normalize();
  const flat = feet.clone().setY(0).normalize();
  const legs = lift ? smooth((k - .135) / .25) * smooth((.595 - k) / .205)
    : smooth((k - .163) / .338) * smooth((1 - k) / .31);
  const ease = lift ? smooth((k - .154) / .23) : smooth((k - .204) / .391);
  const reach = lift ? smooth((k - .149) / .074) * smooth((.62 - k) / .28)
    : smooth((k - .149) / .083) * smooth((1 - k) / .157);
  const floor = st.carrier.model?.root?.position.y || 0;

  // The spine twists during the grab. Measure the horizontal axis from
  // both shoulders so its bearing stays defined as the chest rolls over.
  const turn = !lift && arms?.faceDown;
  const down = turn && wpos(B.pelvis).sub(wpos(B.upperarm_l).lerp(wpos(B.upperarm_r), .5)).setY(0).normalize();
  // A wounded marksman lies on his elbows. The rifle roll takes the
  // upper hand under the pack and the lower hand through his face if
  // both sweep directly toward the belt. Limit the redirect to this
  // captured posture and keep the carrying and lowering poses intact.
  const slung = lift && model._tp?.cap?.rifle && Math.abs(arms?.lowerarm_r?.yaw) > 2;

  // Rotate in plan and elevation separately. A wrist passing directly
  // below the shoulder has no horizontal heading to project onto the
  // ground, so interpolate the captured bearing instead.
  function lay(key, end, angle, clearance) {
    const bone = B[key], next = B[end], cap = arms?.[key];
    if (!bone || !next || !cap || reach <= 0) return;
    const base = wpos(bone), len = base.distanceTo(wpos(next));
    if (len < 1e-5) return;
    const left = key.endsWith('_l'), upper = key.startsWith('upper');
    if (slung && !left) clearance += .014 * smooth((k - .205) / .072) * smooth((.485 - k) / .09);
    const slope = (floor + clearance - base.y) / len;
    const lower = clamp(slope, -.61, .51);
    if (turn) {
      steer(bone, next, overShoulder(down, k, key, cap, angle, slope, lower), reach, guard);
      return;
    }
    const y = clamp(Math.max(slope, (1 - ease) * cap.y + ease * lower), -.975, .945);
    let a = cap.yaw * (1 - ease) + angle * ease;
    if (arms?.supine && !lift && left) a += (upper ? .236 : .16) * smooth((k - .255) / .21) * smooth((.818 - k) / .10);
    if (slung && !left && upper) a += .15 * smooth((k - .175) / .095) * smooth((.41 - k) / .06);
    if (slung && !left && !upper) {
      // Unwrap over the outside of the shoulder, never across the neck.
      const to = .65 - (cap.yaw < 0 ? 2 * Math.PI : 0);
      a = cap.yaw + (to - cap.yaw) * smooth((k - .221) / .246);
    }
    const v = flat.clone().applyAxisAngle(Y, a).multiplyScalar(Math.sqrt(1 - y * y)).setY(y);
    if (slung && left) {
      const pull = smooth((k - .16) / .073) * smooth((.45 - k) / .062);
      const turn = smooth((k - .18) / .18);
      const wide = upper ? .43 : .52 - .46 * turn;
      v.addScaledVector(shoulders, pull * Math.max(0, wide - v.dot(shoulders)));
      if (!upper) v.addScaledVector(front, -1.25 * pull * (1 - turn));
    }
    steer(bone, next, v, reach, guard);
  }
  for (const s of ['l', 'r']) {
    const sign = s === 'l' ? 1 : -1;
    lay('upperarm_' + s, 'lowerarm_' + s, sign * (.38 + .197 * ease), .092);
    lay('lowerarm_' + s, 'hand_' + s, sign * .24, .083);
    lay('hand_' + s, 'middle_01_' + s, sign * .16, .077);
    steer(B['thigh_' + s], B['calf_' + s], feet.clone().addScaledVector(shoulders, sign * .1).addScaledVector(front, .02), legs * .82, guard);
    steer(B['calf_' + s], B['foot_' + s], feet.clone().addScaledVector(shoulders, sign * .02).addScaledVector(front, -.02), legs * .82, guard);
    // Clear the kneeling carrier’s shin first, then let the legs trail
    // as they pivot over his braced knee. The shoulder takes over next.
    if (lift && st.carrier.model?.root) {
      const sweep = smooth((k - .315) / .19) * smooth((.698 - k) / .14);
      const rise = smooth((k - .475) / .14) * smooth((.828 - k) / .145);
      const thigh = B['thigh_' + s];
      if ((sweep || rise) && thigh) {
        guard?.touch(thigh);
        const lateral = _a.copy(X).applyQuaternion(st.carrier.model.root.getWorldQuaternion(_qr));
        const yaw = model._tp.liftSide < 0 ? .26 : -.77;
        rotWorld(thigh, _q.setFromAxisAngle(Y, yaw * sweep).premultiply(_qe.setFromAxisAngle(lateral, -.48 * rise)));
      }
    }
  }
}

// Settle the heels after the fitted coat and shoulders have rolled
// the torso up. Each boot keeps its original angle to the ground.
export function plantLift(model, k, ground) {
  const settle = smooth((k - .095) / .065) * smooth((.56 - k) / .11);
  if (settle <= 0) return;
  model._body().updateMatrixWorld(true);
  for (const side of ['l', 'r']) sole(model, side, ground, false, model._guard, 0, settle);
}

// Shorten the lead step around a casualty approached boots first.
// Keep the planted ankle clearance and leg lengths, turning only the hip
// and the knee. The normal crouch takes over before the loaded pivot.
function shortStep(st, { near, rise }) {
  const cm = st.carrier.model, k = st.k;
  const pressure = near * smooth(k / .084) * smooth((.407 - k) / .12);
  const B = cm?.real?.inner?.bones;
  if (!pressure || !B?.thigh_l || !B.calf_l || !B.foot_l) return;
  const hip = B.thigh_l, knee = B.calf_l, foot = B.foot_l;
  cm._guard?.touch(hip); cm._guard?.touch(knee); cm._guard?.touch(foot);
  const target = wpos(foot);
  const fwd = _d1.set(0, 0, 1).applyQuaternion(cm.root.getWorldQuaternion(_qr));
  const lateral = _d2.set(1, 0, 0).applyQuaternion(_qr);
  target.addScaledVector(fwd, -.166 * pressure).addScaledVector(lateral, -.068 * pressure);
  target.y += rise * pressure;
  const pole = wpos(knee).addScaledVector(lateral, .5 * pressure * smooth((k - .044) / .18));
  twoBoneIKPole(hip, knee, foot, target, pole);
}

// A belly-down landing can plant the boot toe even while the ankle
// joint is clear. Reuse the same sole samples during release and at rest.
export function seatBoots(model, guard) {
  const ground = model._lyingGround();
  if (!ground) return;
  model.root.updateMatrixWorld(true);
  for (const side of ['l', 'r']) sole(model, side, ground, false, guard, 0);
}
