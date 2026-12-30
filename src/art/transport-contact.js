/**
 * Contact and secondary motion of body transport (docs/bodies-design.md §C.2, §C.3, §C.10). Visual only.
 *
 *   carrierContact(cm, lm, st, guard)  the transporter's hands on the load by two-bone IK (elbows bent out and down):
 *                                      a fireman's carry wraps the right arm round the thighs and holds the knees with
 *                                      the left hand; a drag hooks both hands under the armpits. Weighted in and out
 *                                      over each transition so the hands reach, take and let go in step with the clip.
 *   loadSway(lm, st, dt, guard)        the load's limp parts (head, arms, legs over a shoulder) swing with the
 *                                      transporter's gait: a damped pendulum driven by the pelvis acceleration and
 *                                      the vertical bob of each step.
 *   loadGait(lm, st, dt, guard)        the load's legs and arms swing step by step with the transporter's gait
 *                                      (art/carry-gait.js springs): dangling legs swing fore and aft over a shoulder;
 *                                      dragged legs wiggle and their knees bump at each of the dragger's steps (the
 *                                      heels are put back on the ground afterwards by groundDraggedLegs).
 * @module art/transport-contact
 */
import { Vector3, Quaternion } from 'three';
import { handQuat, setWorldQuat, twoBoneIKPole } from './characters/commandos_a/ca_ik.js';
import { GAIT, gaitState, stepGait } from './carry-gait.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ramp = (k, a, b) => { const x = clamp((k - a) / Math.max(1e-6, b - a), 0, 1); return x * x * (3 - 2 * x); };
const sock = (m, n) => m?.real?.getSocket?.(n) || null;
const _a = new Vector3(), _b = new Vector3(), _t = new Vector3(), _pole = new Vector3(), _f = new Vector3(), _l = new Vector3();
const _q = new Quaternion();

/** Weights {legs, arms} of the two holds for a phase (0..1 each). */
export function contactWeights(st) {
  const k = st.k;
  switch (st.kind) {
    case 'hold': return st.from === 'shoulder' ? { legs: 1, arms: 0 } : { legs: 0, arms: 1 };
    case 'lift': return { legs: ramp(k, 0.3, 0.45) * ramp(k, 0.45, 0.8) + 0, arms: 0, reach: ramp(k, 0.2, 0.4) * (1 - ramp(k, 0.45, 0.8)) };
    case 'grab': return { legs: 0, arms: ramp(k, 0.35, 0.6) };
    case 'toShoulder': return { legs: ramp(k, 0.55, 0.9), arms: 1 - ramp(k, 0.4, 0.7) };
    case 'toDrag': return { legs: 1 - ramp(k, 0.2, 0.45), arms: ramp(k, 0.5, 0.85) };
    case 'putDown': return { legs: 1 - ramp(k, 0.55, 0.85), arms: 0 };
    case 'release': return { legs: 0, arms: 1 - ramp(k, 0.55, 0.9) };
    default: return { legs: 0, arms: 0 };
  }
}

// The reach IK moves the wrist onto the leg but by itself keeps the clip's palm
// facing the sky. Follow the forearm in the turn, then take each leg in one hand.
const _hip = new Vector3(), _knee = new Vector3();
const _dir = new Vector3(), _palm = new Vector3(), _aim = new Vector3();
function contactPalm(cm, s, q, hand, elbow, w, collar) {
  const B = cm.real?.inner?.bones;
  if (!B?.['middle_01_' + s] || !B['index_01_' + s] || !B['pinky_01_' + s]) return;
  const sign = s === 'l' ? 1 : -1, grip = ramp(q, .52, .78);
  const amt = q ? w : w * collar;
  if (amt < .001) return;
  hand.getWorldPosition(_dir); elbow.getWorldPosition(_aim);
  _dir.sub(_aim).normalize();
  const left = sign > 0;
  if (left) _aim.copy(_l).negate().addScaledVector(_f, -.099);
  else _aim.copy(_f).addScaledVector(_l, .21);
  _aim.y = left ? -.09 : .15;
  _dir.addScaledVector(_f, .36 * (1 - grip)).lerp(_aim, (left ? .69 : .575) * grip);
  _palm.copy(_l).multiplyScalar(-sign * (left ? 1 - grip : 1)).addScaledVector(_f, left ? -grip : 0);
  if (left && q > .16 && q < .79) {
    // Unroll the palm as the leading leg crosses the belt.
    const hold = ramp(q, .16, .34) * (1 - ramp(q, .67, .79));
    const turn = ramp(q, .42, .69);
    _aim.copy(_l).multiplyScalar(-.72).addScaledVector(_f, .16 + .27 * turn);
    _aim.y = .72 - turn * 1.12;
    _dir.lerp(_aim, .72 * hold);
    _aim.copy(_l).multiplyScalar(-.46).addScaledVector(_f, .46 - 1.35 * turn);
    _aim.y = -.69 + turn * .56;
    _palm.lerp(_aim, hold);
  }
  if (collar) {
    _aim.copy(_l).multiplyScalar(left ? .705 : -.72).addScaledVector(_f, .58);
    _aim.y = left ? -.51 : -.42;
    _dir.lerp(_aim, collar);
    _aim.copy(_l).multiplyScalar(-sign).addScaledVector(_f, .08);
    _aim.y = -.62;
    _palm.lerp(_aim, collar);
  }
  const end = handQuat(B, s, sign, _dir, _palm);
  setWorldQuat(hand, hand.getWorldQuaternion(_q).slerp(end, amt));
}

const _upper = new Quaternion(), _lower = new Quaternion(), _wrist = new Quaternion();
function reachArm(cm, s, target, pole, w, guard, grip = 0, collar = 0) {
  const ua = sock(cm, 'upperarm_' + s), la = sock(cm, 'lowerarm_' + s), h = sock(cm, 'hand_' + s);
  if (!ua || !la || !h || w <= 1e-3) return false;
  // At full extension the elbow pole stops working. Reserve a small
  // amount of bend while the cap passes under the right forearm. Short
  // arms also need to hook a little farther out on the sleeve.
  if (collar && s === 'r') {
    ua.getWorldPosition(_a); la.getWorldPosition(_b); h.getWorldPosition(_aim);
    const span = _a.distanceTo(_b) + _b.distanceTo(_aim);
    const close = (1 - ramp(span, .52, .57)) * ramp(collar, .03, .45);
    target.addScaledVector(_l, -.015 * close);
    pole.addScaledVector(_l, -.42 * close);
    target.y += .024 * close;
    const passage = close * ramp(grip, .01, .046);
    target.addScaledVector(_f, -.066 * passage);
    const slack = clamp(_a.distanceTo(target) - span + .009 + .027 * close, 0, .105);
    target.y += slack * 1.17 * ramp(collar, .04, .53);
  }
  guard?.touch(ua); guard?.touch(la); guard?.touch(h);
  if (w < 1) { _upper.copy(ua.quaternion); _lower.copy(la.quaternion); _wrist.copy(h.quaternion); }
  twoBoneIKPole(ua, la, h, target, pole);
  if (w < 1) { ua.quaternion.copy(_upper.slerp(ua.quaternion, w)); la.quaternion.copy(_lower.slerp(la.quaternion, w)); h.quaternion.copy(_wrist.slerp(h.quaternion, w)); }
  ua.updateMatrixWorld(true);
  if (grip || collar) contactPalm(cm, s, grip, h, la, w, collar);
  return true;
}

function takeCollar(p, left) {
  p.addScaledVector(_l, left ? .054 : -.039).addScaledVector(_f, left ? -.02 : -.023);
  p.y += left ? .009 : .037;
}

function elbowPole(left, collar, knees = 0) {
  const back = left ? collar : 0;
  _pole.copy(_t).addScaledVector(_l, (left ? 1 : -1) * (.5 - .05 * knees - .29 * back))
    .addScaledVector(_f, -.15 + (left ? .15 : .145) * knees - .25 * back);
  _pole.y -= .45 - (left ? .05 : .11) * knees;
}

// Keep one elbow pole and one continuous target from collar to belt
// to the opposite leg. Use the identical endpoints on both live holds.
function changeGrip(cm, lm, q, w, guard) {
  const pelvis = sock(lm, 'pelvis'), tl = sock(lm, 'thigh_l'), tr = sock(lm, 'thigh_r');
  const cl = sock(lm, 'calf_l'), cr = sock(lm, 'calf_r');
  const ul = sock(lm, 'upperarm_l'), ur = sock(lm, 'upperarm_r');
  if (!pelvis || !tl || !tr || !cl || !cr || !ul || !ur) return null;
  const collar = 1 - ramp(q, .01, .145);
  const belt = ramp(q, .16, .345), knees = ramp(q, .53, .76);
  let did = false;
  for (const s of ['l', 'r']) {
    const left = s === 'l';
    (left ? ul : ur).getWorldPosition(_t);
    takeCollar(_t, left);
    _t.addScaledVector(_l, (left ? .074 : -.063) * ramp(q, .015, .15));
    pelvis.getWorldPosition(_a);
    _a.addScaledVector(_l, left ? .202 : -.196).addScaledVector(_f, left ? -.123 : -.10);
    _a.y += left ? -.028 : .053;
    const pivot = ramp(q, .27, .445) * (1 - ramp(q, .515, .63));
    _a.addScaledVector(_l, left ? -.013 + .033 * pivot : .07 * pivot).addScaledVector(_f, left ? -.052 * pivot : .026 * pivot);
    if (left) _a.y += .064 * pivot;
    _t.lerp(_a, belt);
    (left ? tr : tl).getWorldPosition(_hip);
    (left ? cr : cl).getWorldPosition(_knee);
    _a.copy(_hip).lerp(_knee, left ? 1 : .62).addScaledVector(_f, left ? .074 : -.078).addScaledVector(_l, left ? .079 : -.078);
    _t.lerp(_a, knees);
    if (left) {
      const pass = ramp(q, .545, .64) * (1 - ramp(q, .65, .77));
      _t.addScaledVector(_l, .032 * pass).addScaledVector(_f, .048 * pass);
    }
    elbowPole(left, collar, knees);
    did = reachArm(cm, s, _t, _pole, w, guard, q, collar) || did;
  }
  return did;
}

// A prone man can have his boots nearest. As the roll starts, catch
// the near shin, guide the hip round, then take the usual collar grip.
// Read the starting pelvis frame so swinging legs never swap targets.
const _bearing = new Vector3();
function bootSide(lm) {
  const rig = lm._tp;
  if (!rig?.cap?.qPel || !rig?.rp?.dead || !sock(lm, 'pelvis')) return null;
  _q.copy(rig.rp.dead).invert().premultiply(rig.cap.qPel);
  _bearing.set(0, 0, 1).applyQuaternion(_q);
  const facing = _bearing.dot(_f);
  const mirror = _b.set(1, 0, 0).applyQuaternion(_q).dot(_l);
  return ramp(-facing, .43, .85) * Math.sign(mirror);
}

function guideShin(lm, s, k, weight) {
  const left = s === 'l', leg = weight < 0 ? (left ? 'r' : 'l') : s;
  const ankle = sock(lm, 'foot_' + leg), knee = sock(lm, 'calf_' + leg), hip = sock(lm, 'pelvis');
  if (!ankle || !knee || !hip) return;
  ankle.getWorldPosition(_a); knee.getWorldPosition(_b);
  _a.lerp(_b, .2 + .56 * ramp(k, .24, .38));
  _a.y += .131;
  _a.addScaledVector(_l, left ? .032 : -.024).addScaledVector(_f, -.032);
  hip.getWorldPosition(_b);
  _b.addScaledVector(_l, left ? .153 : -.155).addScaledVector(_f, -.156);
  _b.y += .12;
  _a.lerp(_b, ramp(k, left ? .30 : .25, left ? .43 : .385));
  _t.lerp(_a, Math.abs(weight));
}

/**
 * Put the carrier's hands on the load for phase `st`. @returns {boolean} changed the carrier's pose
 */
export function carrierContact(cm, lm, st, guard = null) {
  const W = contactWeights(st);
  const swap = st.kind === 'toShoulder' || st.kind === 'toDrag';
  const roll = st.kind === 'grab' ? ramp(st.k, 0, .181) * (1 - ramp(st.k, .392, .575)) : 0;
  if (!swap && !(roll > 1e-3 || W.legs > 1e-3 || W.arms > 1e-3 || W.reach > 1e-3)) return false;
  const root = cm.root;
  root.updateMatrixWorld(true);
  _f.set(0, 0, 1).applyQuaternion(root.getWorldQuaternion(_q)).setY(0).normalize(); // his forward
  _l.set(1, 0, 0).applyQuaternion(_q).setY(0).normalize(); // his left
  let did = false;
  if (swap || W.legs > 1e-3) {
    const q = st.kind === 'toShoulder' ? st.k : st.kind === 'toDrag' ? 1 - st.k : 1;
    const grip = changeGrip(cm, lm, q, swap ? 1 : W.legs, guard);
    if (grip !== null) {
      if (swap) return grip;
      did = grip;
    }
  }
  // As the head turns past the nearer wrist, guide the ribs with that
  // hand. Mirror the arc with the starting yaw, leaving the opposite
  // hand available to take the shoulder.
  const feet = st.kind === 'grab' && st.k < .847 ? bootSide(lm) : null;
  const guide = roll * (feet || 0);
  const outside = 1 - Math.abs(feet || 0);
  const sweep = feet == null ? 0 : ramp(st.k, .38 - .31 * outside, .52 - .295 * outside) * (1 - ramp(st.k, .605, .788));
  const lead = feet != null && _bearing.dot(_l) > 0 ? 'r' : 'l';
  if (guide || sweep || W.arms > 1e-3 || W.reach > 1e-3) {
    const hook = st.kind === 'grab' ? ramp(st.k, .568, .855) : st.kind === 'release' ? 1 - ramp(st.k, .08, .58) : W.arms;
    // drag: both hands hooked under the armpits (the upper arm roots of the load); the lift reaches for the waist
    for (const s of ['l', 'r']) {
      const up = sock(lm, W.reach > W.arms ? (s === 'l' ? 'thigh_l' : 'spine_01') : 'upperarm_' + s);
      if (!up) continue;
      up.getWorldPosition(_t);
      if (W.arms && !(W.reach > W.arms)) takeCollar(_t, s === 'l');
      if (guide) guideShin(lm, s, st.k, feet * (1 - ramp(st.k, .392, .575)));
      const side = s === 'l' ? 1 : -1;
      // The outside wrist sweeps around the high collar as the arm falls.
      if (feet != null && (s === 'r' || s === lead)) {
        _t.addScaledVector(_l, side * .155 * ramp(st.k, .61, .67) * (1 - ramp(st.k, .77, .847)));
      }
      if (sweep) {
        sock(lm, 'pelvis').getWorldPosition(_a);
        _b.copy(_a).addScaledVector(_l, side * (s === lead ? .105 : .186)).addScaledVector(_f, s === lead ? -.084 : -.202);
        _b.y += s === lead ? .308 : .148;
        const cut = sweep * (1 - outside);
        _t.lerp(_a, s === lead ? .627 * cut : 0);
        _t.addScaledVector(_l, cut * side * (s === lead ? -.017 : .057));
        _t.y += cut * (s === lead ? .341 : -.033);
        _t.lerp(_b, sweep * outside);
      }
      elbowPole(s === 'l', hook);
      const w = Math.max(W.arms, W.reach || 0, Math.abs(guide), sweep);
      did = reachArm(cm, s, _t, _pole, w, guard, 0, hook) || did;
    }
  }
  return did;
}

// ------------------------------------------------------------------ secondary motion

/** Bones swung by the pendulum and their gains, per hold. */
const SWAY = {
  shoulder: [['neck_01', 0.5, 0.6], ['head', 0.7, 0.8], ['upperarm_l', 1, 0.5], ['upperarm_r', 1, 0.5], ['lowerarm_l', 0.4, 0.3],
    ['lowerarm_r', 0.4, 0.3], ['calf_l', 0.35, 0.25], ['calf_r', 0.35, 0.25]],
  drag: [['neck_01', 0.4, 0.8], ['head', 0.6, 1], ['upperarm_l', 0.3, 0.2], ['upperarm_r', 0.3, 0.2]],
};
const _v = new Vector3(), _acc = new Vector3(), _ax = new Vector3(), _pq = new Quaternion(), _rq = new Quaternion();

// A shoulder pad extends below the light contact hull. Tip only the
// sinking shoulder up off the ground and follow its elbow and wrist
// back down, without lifting the hand or moving the pelvis.
function setHeight(parent, child, y, guard) {
  parent.getWorldPosition(_a);
  child.getWorldPosition(_b);
  if (Math.abs(y - _b.y) < .001) return;
  const d = _b.sub(_a).length();
  _ax.copy(_b).cross(_Y);
  if (_ax.lengthSq() < .0001) return;
  const turn = Math.asin(clamp((y - _a.y) / d, -1, 1)) - Math.asin(clamp(_b.y / d, -1, 1));
  const angle = clamp(turn, -.42, .42);
  _ax.normalize();
  rotW(parent, _ax, angle, guard);
  rotW(child, _ax, -angle, guard);
}

function settleSleeves(lm, guard) {
  const floor = lm._lyingGround?.();
  if (!floor) return;
  for (const s of ['l', 'r']) {
    const clavicle = sock(lm, 'clavicle_' + s), shoulder = sock(lm, 'upperarm_' + s);
    const elbow = sock(lm, 'lowerarm_' + s), hand = sock(lm, 'hand_' + s);
    if (!clavicle || !shoulder || !elbow || !hand) continue;
    shoulder.getWorldPosition(_a);
    const height = floor(_a.x, _a.z) + .076;
    if (height <= _a.y) continue;
    elbow.getWorldPosition(_b); hand.getWorldPosition(_t);
    const y = Math.max(_b.y, floor(_b.x, _b.z) + .049), h = Math.max(_t.y, floor(_t.x, _t.z) + .039);
    setHeight(clavicle, shoulder, height, guard);
    setHeight(shoulder, elbow, y, guard);
    setHeight(elbow, hand, h, guard);
  }
}

/**
 * Limp secondary motion of a transported man. A 2-D pendulum (world tilt about the horizontal axes) and a vertical
 * bounce spring, driven by his pelvis acceleration, add world rotations to his head, arms and dangling legs.
 */
export function loadSway(lm, st, dt, guard = null) {
  if (st?.to === 'lie' && lm.unit?.alive === false && st.k >= .65) settleSleeves(lm, guard);
  const pel = sock(lm, 'pelvis');
  if (!pel || !(dt > 0)) return false;
  const S = lm._sway || (lm._sway = { p: null, v: new Vector3(), tx: 0, tz: 0, wx: 0, wz: 0, b: 0, wb: 0 });
  pel.getWorldPosition(_v);
  if (!S.p) { S.p = _v.clone(); return false; }
  const vx = (_v.x - S.p.x) / dt, vy = (_v.y - S.p.y) / dt, vz = (_v.z - S.p.z) / dt;
  S.p.copy(_v);
  // a teleport (load, a new transport) resets the springs
  if (Math.abs(vx) + Math.abs(vy) + Math.abs(vz) > 12) { S.v.set(0, 0, 0); S.tx = S.tz = S.wx = S.wz = S.b = S.wb = 0; return false; }
  _acc.set((vx - S.v.x) / dt, (vy - S.v.y) / dt, (vz - S.v.z) / dt).clampLength(0, 25);
  S.v.set(vx, vy, vz);
  const om = 7.5, ze = 0.22, h = Math.min(dt, 1 / 30);
  // pendulum: the limbs lag the acceleration (tilt towards -a), bounce with the vertical bob of the steps
  S.wx += (-om * om * S.tx - 2 * ze * om * S.wx - _acc.x * 0.9) * h; S.tx += S.wx * h;
  S.wz += (-om * om * S.tz - 2 * ze * om * S.wz - _acc.z * 0.9) * h; S.tz += S.wz * h;
  S.wb += (-om * om * S.b - 2 * ze * om * S.wb - _acc.y * 0.9) * h; S.b += S.wb * h;
  S.tx = clamp(S.tx, -0.35, 0.35); S.tz = clamp(S.tz, -0.35, 0.35); S.b = clamp(S.b, -0.3, 0.3);
  const mode = st.to === 'drag' || (st.kind === 'hold' && st.from === 'drag') ? 'drag' : st.to === 'lie' || st.from === 'lie' ? null : 'shoulder';
  if (!mode) return false;
  const amt = st.kind === 'hold' ? 1 : ramp(st.k, 0.6, 1);
  if (amt <= 0) return false;
  const tilt = Math.hypot(S.tx, S.tz);
  const body = lm._body();
  _f.set(0, 0, 1).applyQuaternion(body.getWorldQuaternion(_q)); // his (the load's) forward: the nod axis is his left
  _l.set(1, 0, 0).applyQuaternion(_q);
  for (const [n, gT, gB] of SWAY[mode]) {
    const b = sock(lm, n);
    if (!b) continue;
    guard?.touch(b);
    b.parent.getWorldQuaternion(_pq);
    let did = false;
    if (tilt > 1e-4) { // world rotation that swings a hanging part towards (tx, 0, tz)
      _ax.set(S.tz, 0, -S.tx).normalize();
      _q.setFromAxisAngle(_ax, tilt * gT * amt);
      _rq.copy(_pq).invert().multiply(_q).multiply(_pq);
      b.quaternion.premultiply(_rq); did = true;
    }
    if (Math.abs(S.b) > 1e-4) {
      _q.setFromAxisAngle(_l, S.b * gB * amt);
      _rq.copy(_pq).invert().multiply(_q).multiply(_pq);
      b.quaternion.premultiply(_rq); did = true;
    }
    if (did) b.updateMatrixWorld(true);
  }
  return true;
}

// ------------------------------------------------------------------ step-driven limb swing (carry-legs)

const _Y = new Vector3(0, 1, 0), _k1 = new Vector3(), _k2 = new Vector3(), _k3 = new Vector3(), _n = new Vector3();

/** Rotate bone `b` by the WORLD rotation of `ang` about the world `axis` (children follow). */
function rotW(b, axis, ang, guard) {
  if (!b || Math.abs(ang) < 1e-5) return false;
  guard?.touch(b);
  b.parent.getWorldQuaternion(_pq);
  _q.setFromAxisAngle(axis, ang);
  _rq.copy(_pq).invert().multiply(_q).multiply(_pq);
  b.quaternion.premultiply(_rq);
  b.updateMatrixWorld(true);
  return true;
}

/** Bend the knee (calf about the knee's own hinge axis) by `ang` rad: positive = more flexion. */
function bendKnee(th, ca, ft, ang, fallback, guard) {
  th.getWorldPosition(_k1); ca.getWorldPosition(_k2); ft.getWorldPosition(_k3);
  _n.copy(_k2).sub(_k1).cross(_k3.sub(_k2));
  if (_n.lengthSq() < 1e-8) _n.copy(fallback); else _n.normalize();
  return rotW(ca, _n, ang, guard);
}

/**
 * Step-driven swing of a transported man's limbs, layered on his hold pose (after poseTransported, before the heels
 * are grounded and the transporter's hands are placed). The gait runs off the transporter's gameplay position, so it
 * is still while he stands. @returns {boolean} posed
 */
export function loadGait(lm, st, dt, guard = null) {
  const c = st?.carrier;
  if (!c || !(dt > 0)) return false;
  const mode = st.kind === 'hold' ? st.from : st.to === 'drag' || st.to === 'shoulder' ? st.to : null;
  if (mode !== 'shoulder' && mode !== 'drag') return false;
  const G = lm._gait || (lm._gait = { S: gaitState(), x: c.x, z: c.z, mode });
  if (G.mode !== mode) { G.S = gaitState(); G.mode = mode; }
  const d = Math.hypot(c.x - G.x, c.z - G.z);
  G.x = c.x; G.z = c.z;
  const S = stepGait(G.S, d, dt, GAIT[mode]);
  const amt = st.kind === 'hold' ? 1 : ramp(st.k, 0.7, 1);
  if (amt <= 0) return false;
  const cr = c.model?.root;
  if (cr) { cr.updateMatrixWorld(true); _l.set(1, 0, 0).applyQuaternion(cr.getWorldQuaternion(_q)).setY(0).normalize(); } // his left
  else _l.set(Math.cos(c.heading + Math.PI / 2), 0, Math.sin(c.heading + Math.PI / 2));
  let did = false;
  for (const [s, L, A] of [['l', S.l, S.al], ['r', S.r, S.ar]]) {
    const th = sock(lm, 'thigh_' + s), ca = sock(lm, 'calf_' + s), ft = sock(lm, 'foot_' + s), ua = sock(lm, 'upperarm_' + s);
    if (mode === 'shoulder') {
      // over the shoulder: the thighs are held by his forearm (a little play), the shins and the arms down his back
      // swing fore and aft about his left axis
      did = rotW(th, _l, L.a * 0.3 * amt, guard) || did;
      did = rotW(ca, _l, L.a * 0.9 * amt, guard) || did;
      did = rotW(ua, _l, A.a * amt, guard) || did;
      did = rotW(sock(lm, 'lowerarm_' + s), _l, A.a * 0.5 * amt, guard) || did;
    } else {
      // dragged on his back: the legs wiggle side to side as they trail, the knees bump up at each tug
      did = rotW(th, _Y, L.a * 1.1 * amt, guard) || did;
      if (th && ca && ft) did = bendKnee(th, ca, ft, Math.abs(L.a) * 1.8 * amt, _l, guard) || did;
      did = rotW(ua, _Y, A.a * 0.5 * amt, guard) || did;
    }
  }
  return did;
}
