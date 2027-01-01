/**
 * Prone bodies on real terrain (docs/crawl-animation.md §4.6 / §6): runs after the character's mixer every frame while
 * a prone clip plays.
 *  - slope: the whole body pitches / rolls to the ground under the chest, hips, feet and both sides (world.groundY)
 *  - contacts: each elbow is re-aimed (upper arm about the shoulder, the forearm keeps its world rotation) and each
 *    ankle moved (two-bone IK, knee plane kept) by the local relief under it, so forearms and legs neither float over
 *    a dip nor sink into a bump
 *  - turning: a prone man cannot pivot on the spot; the displayed heading follows the sim heading at <= 75 deg/s
 *    (112 deg/s while crawling), pivoting about the chest, and `turnDir` tells the caller to play prone_turn_l / _r
 * Pure view-side: the sim position / heading are untouched. Bones the mixer did not rewrite this frame (static clips)
 * are restored first, so corrections never accumulate.
 * @module art/prone-ground
 */
import { Vector3, Quaternion, Euler, MathUtils } from 'three';

export const PRONE_CLIP = /^(crawl|prone_|die_prone$|dead_prone$)/;
const TURN = MathUtils.degToRad(75), PIVOT = 0.3, MAX_TILT = MathUtils.degToRad(24);
const _up = new Vector3(0, 1, 0), _v = new Vector3(), _a = new Vector3(), _b = new Vector3(), _q = new Quaternion(), _q2 = new Quaternion(), _e = new Euler(0, 0, 0, 'YXZ');
const LIMB = ['upperarm_l', 'lowerarm_l', 'upperarm_r', 'lowerarm_r', 'thigh_l', 'calf_l', 'foot_l', 'thigh_r', 'calf_r', 'foot_r'];

function rotKeep(b, q, keep) {
  const saved = keep.map((k) => k.getWorldQuaternion(new Quaternion()));
  const pq = b.parent.getWorldQuaternion(_q2);
  b.quaternion.premultiply(pq.clone().invert().multiply(q).multiply(pq)); b.updateMatrixWorld(true);
  keep.forEach((k, i) => { k.quaternion.copy(k.parent.getWorldQuaternion(_q2).invert().multiply(saved[i])); k.updateMatrixWorld(true); });
}
// A braced rifle is attached to the support wrist. Move its elbow
// around the line to that wrist, rather than moving the sight off
// the eye. Ease the rotation out when the elbow is fully extended.
function elbowAround(B, s, dy) {
  const upper = B['upperarm_' + s], hand = B['hand_' + s];
  const start = upper.getWorldPosition(_a);
  const axis = hand.getWorldPosition(_b).sub(start).normalize();
  const arm = B['lowerarm_' + s].getWorldPosition(_v).sub(start);
  const gain = axis.z * arm.x - axis.x * arm.z;
  const angle = MathUtils.clamp(dy * gain / (gain * gain + .0004), -.4, .4);
  rotKeep(upper, _q.setFromAxisAngle(axis, angle), [hand]);
}
function elbowBy(B, s, dy) {
  const S = B['upperarm_' + s].getWorldPosition(_a), E = B['lowerarm_' + s].getWorldPosition(_b);
  const d0 = E.clone().sub(S).normalize(), d1 = E.clone().add(_v.set(0, dy, 0)).sub(S).normalize();
  rotKeep(B['upperarm_' + s], _q.setFromUnitVectors(d0, d1), [B['lowerarm_' + s]]);
}
function ankleBy(B, s, dy) {
  const a = B['thigh_' + s], b = B['calf_' + s], c = B['foot_' + s];
  const pa = a.getWorldPosition(new Vector3()), pb = b.getWorldPosition(new Vector3()), pc = c.getWorldPosition(new Vector3());
  const t = pc.clone().add(_v.set(0, dy, 0)), l1 = pb.distanceTo(pa), l2 = pc.distanceTo(pb);
  const D = MathUtils.clamp(t.distanceTo(pa), Math.abs(l1 - l2) + 1e-3, l1 + l2 - 1e-3);
  const n = pb.clone().sub(pa).cross(pc.clone().sub(pb)); if (n.lengthSq() < 1e-10) return; n.normalize();
  const u = t.clone().sub(pa).normalize(), cosA = (l1 * l1 + D * D - l2 * l2) / (2 * l1 * D), sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  const k0 = pb.clone().sub(pa); k0.addScaledVector(u, -k0.dot(u));
  const side = new Vector3().crossVectors(n, u).normalize(); if (side.dot(k0) < 0) side.negate();
  const knee = pa.clone().addScaledVector(u, l1 * cosA).addScaledVector(side, l1 * sinA);
  rotKeep(a, _q.setFromUnitVectors(pb.clone().sub(pa).normalize(), knee.sub(pa).normalize()), [c]);
  const pb2 = b.getWorldPosition(new Vector3()), pc2 = c.getWorldPosition(new Vector3());
  rotKeep(b, _q.setFromUnitVectors(pc2.sub(pb2).normalize(), t.sub(pb2).normalize()), [c]);
}

/**
 * Per-frame prone grounding / turning for one UnitModel. Call after the mixer stepped.
 * @param {object} st persistent state object of the model
 * @param {{root:object, body:object, bones:object, groundY:(x:number,z:number)=>number, prone:boolean, laid?:number, dt:number, moving:boolean,
 *   pivot?:number, done?:Function, maxTilt?:number, stepY?:(x:number,z:number)=>number|null}} o pivot: where along the body the lagging heading turns (PIVOT m ahead: the chest);
 *   maxTilt: pitch limit (rad; MAX_TILT by default, a flight of stairs' slope on one)
 *   done: called once the shown heading has caught up
 * @returns {{turnDir:number, active:boolean}}
 */
export function proneGround(st, o) {
  const { root, body, bones: B } = o;
  const yaw = root.rotation.y;
  // restore bones the mixer left untouched since our last write (static prone clips: dead_prone, idle holds)
  // (st.mem: one record per limb kept with the model, refilled each frame instead of fresh clones)
  if (st.memOn) for (const n of LIMB) { const m = st.mem[n], b = B[n]; if (m && m.on && b && b.quaternion.equals(m.post)) b.quaternion.copy(m.pre); }
  st.memOn = false;
  if (st.visYaw == null || !o.prone) st.visYaw = yaw;
  const held = !o.laid && o.dt === 0;
  let turnDir = held && o.prone ? st.turnDir || 0 : 0;
  if (o.prone && o.dt > 0) {
    let d = yaw - st.visYaw; d = Math.atan2(Math.sin(d), Math.cos(d));
    let rate = TURN * (o.moving ? 1.5 : 1) * o.dt;
    if (o.aimLeft != null) {
      const left = Math.max(o.dt, o.aimLeft - .13);
      rate = Math.max(rate, Math.min(Math.PI * 2.5, Math.abs(d) / left) * o.dt);
    }
    st.visYaw += MathUtils.clamp(d, -rate, rate);
    turnDir = Math.abs(d) > 0.12 ? Math.sign(d) : 0;
  }
  const off = o.prone ? Math.atan2(Math.sin(st.visYaw - yaw), Math.cos(st.visYaw - yaw)) : 0;
  // slope under the body (in the displayed heading's frame)
  st.turnDir = turnDir;
  let pitch = 0, roll = 0;
  if (o.prone && o.groundY) {
    const h = st.visYaw, fx = Math.sin(h), fz = Math.cos(h), lx = Math.cos(h), lz = -Math.sin(h);
    const p = root.position, g = (a, l) => o.groundY(p.x + fx * a + lx * l, p.z + fz * a + lz * l);
    const gc = g(0.45, 0), gf = g(-0.85, 0), gl = g(0, 0.3), gr = g(0, -0.3);
    const mt = o.maxTilt ?? MAX_TILT; // (lying on a flight of stairs: up to its slope)
    pitch = MathUtils.clamp(-Math.atan2(gc - gf, 1.3), -mt, mt);   // head end up = negative x rotation
    roll = MathUtils.clamp(Math.atan2(gl - gr, 0.6), -MAX_TILT, MAX_TILT);
  }
  // A last fraction of roll applied after the wrists are braced is
  // magnified by the scope. Let a turning marksman settle on the bank
  // before firing. Unarmed turns and normal crawling keep their rate.
  const settle = o.braced && o.aimLeft != null ? 1 - MathUtils.smoothstep(o.aimLeft, .12, .30) : 0;
  // An extra draw of a held pose must not spend the whole easing interval.
  // A newly laid casualty still needs to sit flush on the first draw.
  const k = o.dt > 0 ? Math.min(1, o.dt * (8 + 14 * settle)) : held ? 0 : 1;
  st.pitch = st.pitch == null ? pitch : st.pitch + (pitch - st.pitch) * k;
  st.roll = st.roll == null ? roll : st.roll + (roll - st.roll) * k;
  const active = o.prone || Math.abs(st.pitch) > 1e-4 || Math.abs(st.roll) > 1e-4;
  if (!o.prone) { st.pitch *= 1 - k; st.roll *= 1 - k; }
  _e.set(st.pitch, off, st.roll, 'YXZ');   // roll > 0: his left side up (ground higher on the left)
  body.quaternion.setFromEuler(_e);
  // the slope tilt turns the body about the unit origin on the ground (so its ground plane is the fitted plane through
  // the unit, which the relief pass below uses); only the lagging heading pivots about the chest (PIVOT m ahead):
  // body.position = pivot - Ryaw * pivot. (Pivoting the tilt about the chest too sank the body 0.3 * tan(slope)
  // into an uphill slope - review: elbows 1-5 cm, knees 2 cm on the M1 drift.)
  const piv = o.pivot ?? PIVOT;
  _v.set(0, 0, piv).applyAxisAngle(_up, off); body.position.set(0, 0, piv).sub(_v);
  if (o.done && Math.abs(off) < 0.01) o.done();
  if (!o.prone || !o.groundY) return { turnDir, active };
  // local relief under each elbow / ankle vs the fitted plane
  root.updateMatrixWorld(true);
  const mem = (st.mem ||= {});
  for (const n of LIMB) {
    if (B[n]) { const m = (mem[n] ||= { pre: new Quaternion(), post: new Quaternion(), on: false }); m.pre.copy(B[n].quaternion); m.on = true; } else if (mem[n]) mem[n].on = false;
  }
  const base = root.position.y, plane = (w) => {
    const dx = w.x - root.position.x, dz = w.z - root.position.z, h = st.visYaw;
    const along = dx * Math.sin(h) + dz * Math.cos(h), lat = dx * Math.cos(h) - dz * Math.sin(h);
    return base + along * Math.tan(-st.pitch) + lat * Math.tan(st.roll);
  };
  for (const s of ['l', 'r']) {
    if (B['lowerarm_' + s]) { const e = B['lowerarm_' + s].getWorldPosition(_b); const dy = MathUtils.clamp(o.groundY(e.x, e.z) - plane(e), -0.08, 0.08); if (Math.abs(dy) > 0.008) (o.braced ? elbowAround : elbowBy)(B, s, dy); }
    if (B['foot_' + s]) { const f = B['foot_' + s].getWorldPosition(_b); const dy = MathUtils.clamp(o.groundY(f.x, f.z) - plane(f), -0.08, 0.1); if (Math.abs(dy) > 0.008) ankleBy(B, s, dy); }
  }
  // extremity floor: the relief above aims the elbow / ankle against the fitted PLANE, but a limb's end past
  // that joint is never checked — the crawl clip's pointed toes trail below the tread at their own s (m03 W
  // stair: ball centre -0.21 m vs tread, at a spot where the tread meets the nosing line, so the line cannot
  // excuse it), a straight toe / finger chord cuts a nosing corner its floored ends straddle, and at a flight's
  // foot the extrapolated plane dives below the floor the leading hand has already reached (fingertips
  // -0.23 m). The floor is the STEP profile where there is one (o.stepY, a flight — UnitModel._proneGround:
  // its treads sit up to a riser below the line the plane was fitted to, so the line cannot floor a limb that
  // rests on them), else the ground the body is fitted to (terrain / a ramp's own surface line). Where the
  // floor under the fingertip / ball — or the middle of its chord to the hand / foot — is above it, lift the
  // whole limb by the deficit through the same IK (the forearm / foot keep their world rotation, so the end
  // rises with the joint), five passes at most.
  const floorY = o.stepY || o.groundY;
  if (floorY) {
    // worst deficit along the hand / foot -> tip / ball chord, sampled at its quarter points (a riser's corner
    // can stand between any two of them: the stepped floor jumps a full riser there)
    const deficit = (bone, from) => {
      const e = bone.getWorldPosition(_b);
      let dy = 0;
      const g = floorY(e.x, e.z);
      if (g != null) dy = Math.max(dy, g - e.y);
      if (from) {
        const a = from.getWorldPosition(_a);
        for (const u of [0.25, 0.5, 0.75]) { _v.set(a.x + (e.x - a.x) * u, a.y + (e.y - a.y) * u, a.z + (e.z - a.z) * u); const gm = floorY(_v.x, _v.z); if (gm != null) dy = Math.max(dy, gm - _v.y); }
      }
      return dy;
    };
    for (const s of ['l', 'r']) {
      const tip = B['middle_01_' + s] || B['hand_' + s];
      if (tip && B['lowerarm_' + s]) for (let i = 0; i < 5; i++) { const dy = deficit(tip, B['hand_' + s] === tip ? null : B['hand_' + s]); if (dy <= 0.005) break; elbowBy(B, s, Math.min(dy, 0.25)); }
      if (B['ball_' + s] && B['foot_' + s]) for (let i = 0; i < 5; i++) { const dy = deficit(B['ball_' + s], B['foot_' + s]); if (dy <= 0.005) break; ankleBy(B, s, Math.min(dy, 0.25)); }
    }
  }
  for (const n of LIMB) if (B[n]) mem[n].post.copy(B[n].quaternion);
  st.memOn = true;
  return { turnDir, active };
}
