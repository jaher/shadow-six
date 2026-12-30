/**
 * Shoulder carry. Make room for the inner leg between the carrier's
 * shoulder and his working hand. Run after the pendulum, before the
 * two hands take their targets from the knees.
 */
import { Quaternion, Vector3 } from 'three';

const left = new Vector3(), forward = new Vector3(), origin = new Vector3();
const a = new Vector3(), b = new Vector3();
const q = new Quaternion(), roll = new Quaternion(), parent = new Quaternion();

function ramp(k, lo, hi) {
  const t = Math.max(0, Math.min(1, (k - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
}

function turn(bone, flex, spread, guard) {
  if (!flex && !spread) return;
  guard?.touch(bone);
  bone.parent.getWorldQuaternion(parent);
  q.setFromAxisAngle(left, -flex);
  if (spread) q.multiply(roll.setFromAxisAngle(forward, -spread));
  q.multiply(parent).premultiply(parent.invert());
  bone.quaternion.premultiply(q).normalize();
  bone.updateMatrixWorld(true);
}

export function shoulderLegs(load, st, guard) {
  const w = st.kind === 'hold' ? +(st.from === 'shoulder')
    : st.kind === 'lift' ? ramp(st.k, .725, .865)
    : st.kind === 'toShoulder' ? ramp(st.k, .72, .92)
    : st.from === 'shoulder' ? 1 - ramp(st.k, .12, .28) : 0;
  if (!w && !(st.kind === 'putDown' && st.k < .325)) return;
  const B = load.real.inner.bones, carrier = st.carrier?.model, root = carrier?.root;
  const neck = carrier?.real?.inner?.bones?.neck_01;
  if (!root || !neck || !B?.thigh_r || !B.calf_r || !B.foot_r || !B.thigh_l || !B.calf_l) return;
  root.getWorldQuaternion(q);
  left.set(1, 0, 0).applyQuaternion(q);
  forward.set(0, 0, 1).applyQuaternion(q);
  root.getWorldPosition(origin);

  // Rest the hip on the outside of the shoulder, clear of the
  // cheek. As the turn takes the weight off the shoulder this goes
  // slack before the carrier extends either arm to lower him.
  const side = neck.getWorldPosition(a).sub(B.thigh_r.getWorldPosition(b)).dot(left);
  const seat = .108 * (1 - ramp(side, .09, .27)) * w;
  if (seat) {
    const body = load._body();
    a.set(-1, .8, -.15).multiplyScalar(seat).applyQuaternion(q);
    body.position.add(a.applyQuaternion(load.root.getWorldQuaternion(parent).invert()));
  }

  // The outside leg has room for a full swing. Ease the inner leg
  // forward as the boot swings back into the carrier's stride. Keep
  // some bend in the knee and move the heel with it.
  const ankle = B.foot_r.getWorldPosition(a).sub(origin).dot(forward);
  const knee = B.calf_r.getWorldPosition(b).sub(origin).dot(forward);
  const short = Math.max(.10 - ankle, (.156 - knee) * 1.65);
  const flex = .19 + Math.min(.58, (Math.hypot(short, .045) + short) * .74);
  // A moving carrier can plant the rear knee farther forward. Let
  // the inner boot pass outside it before he finishes the turn.
  const brace = st.kind === 'putDown' && carrier.real.inner.bones.calf_r;
  const clearance = brace ? ramp(brace.getWorldPosition(a).sub(origin).dot(forward), .065, .18)
    * ramp(st.k, .10, .18) * (1 - ramp(st.k, .235, .325)) : 0;
  turn(B.thigh_r, flex * w, .15 * w + .218 * clearance, guard);
  turn(B.calf_r, .18 * w, 0, guard);
  turn(B.thigh_l, .05 * w, .09 * w, guard);
  turn(B.calf_l, .09 * w, 0, guard);
}
