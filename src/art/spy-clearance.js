/** Leave room for two brims and a rifle between the close-contact poses. */
import { Matrix4, MathUtils, Object3D, Quaternion, Vector3 } from 'three';
import { limbIK, setWQ, turn, wp, wq } from './knife-kill.js';

const { clamp, smoothstep } = MathUtils;

// A slung long gun can slip along the guard's back when the Spy closes
// on him. Swing the barrel toward his free shoulder, about the seat.
// The normal release blend and strap follow this same world transform.
export function slideRifle(matrix, F, t, hit) {
  const k = smoothstep(t, 0, .16) * (1 - smoothstep(t, hit + .42, hit + .7));
  if (!k) return;
  const seat = new Vector3().setFromMatrixPosition(matrix);
  const spin = new Matrix4();
  matrix.premultiply(spin.makeRotationAxis(F.f, .09 * k));
  matrix.premultiply(spin.makeRotationAxis(F.l, .015 * k));
  matrix.setPosition(seat.addScaledVector(F.u, -.098 * k).addScaledVector(F.f, .005 * k));
}

// As the upper back straightens the collar sweeps a circle. In the
// sagittal plane, find the angle at which that clavicle and upper arm
// would be fully extended to the existing elbow. Leave 2 mm of bend.
function pitchLimit(F, pivot, collar, shoulder, elbow) {
  const reach = collar.distanceTo(shoulder) + shoulder.distanceTo(elbow) - .002;
  const x = collar.clone().sub(pivot), y = elbow.clone().sub(pivot);
  const xf = x.dot(F.f), xu = x.dot(F.u), yf = y.dot(F.f), yu = y.dot(F.u);
  const radius = Math.hypot(xf, xu) * Math.hypot(yf, yu);
  if (radius < 1e-8) return 0;
  const cos = ((x.lengthSq() + y.lengthSq() - reach * reach) / 2 - x.dot(F.l) * y.dot(F.l)) / radius;
  const phase = Math.atan2(xf * yu - xu * yf, xu * yu + xf * yf);
  return Math.max(0, phase + Math.acos(clamp(cos, -1, 1)));
}

// Preserve the hand targets in world space. The needle and the covering
// hand must stay on their targets while the Spy draws her chin back.
export function clearBrims(m, B, F, guardRoot, rec, t) {
  const { close, hit, needle = .3 } = rec.T, behind = rec.side === 'behind';
  const out = behind ? smoothstep(t, hit + .21, hit + .39) : smoothstep(t, hit + .38, hit + .66);
  const walk = rec.vis.walkAt;
  const k = smoothstep(t, 0, Math.min(close, .16)) * (1 - out) * (walk == null ? 1 : 1 - smoothstep(t, walk, walk + .15));
  if (k < 1e-4) return;
  const pivot = wp(B.spine_03);
  const gap = guardRoot.position.clone().sub(wp(B.neck_01)).dot(F.f);
  // Behind, her available room depends on his pack and the matched
  // reach pose. In front, catch the extra bow as his knees give way.
  let pitch = k * (behind ? clamp(.325 - gap, 0, .18) * 3.2 : .39 + .08 * smoothstep(t, hit + .11, hit + .30));
  if (pitch > 1e-5) {
    const arms = [];
    for (const side of ['l', 'r']) {
      const c = B['clavicle_' + side], u = B['upperarm_' + side], e = B['lowerarm_' + side];
      const pole = wp(u), target = wp(e);
      pitch = Math.min(pitch, pitchLimit(F, pivot, wp(c), pole, target));
      arms.push({ c, u, e, target, pole, q: wq(e) });
    }
    if (pitch > 1e-5) {
      turn(m, B.spine_03, F.l, -pitch);
      for (const { c, u, e, target, pole, q } of arms) limbIK(m, c, u, e, target, pole, 1, q);
    }
  }
  // Bring the elbow around the near sleeve, then settle into the
  // counter-grip. Rotate about the shoulder–wrist chord so the covering
  // hand stays put. The quilted winter smock needs more clearance.
  if (behind) {
    const bulk = rec.v.model.real.inner.info?.outfit === 'winter_smock';
    const reach = smoothstep(t, .016, .216) * (1 - smoothstep(t, .27, .405));
    const lift = k * (bulk ? .05 + .46 * reach + .13 * smoothstep(t, hit + .03, hit + .19) : .19 * reach);
    if (lift > 1e-5) {
      const wrist = B.hand_l, q = wq(wrist);
      // Start at the collar while the forearm is crossing the sleeve.
      const lead = k * reach * (1 - smoothstep(t, .18, .25));
      turn(m, B.upperarm_l, wp(wrist).sub(wp(B.upperarm_l)).normalize(), lift - .10 * lead);
      turn(m, B.clavicle_l, wp(wrist).sub(wp(B.clavicle_l)).normalize(), .18 * lead);
      setWQ(m, wrist, q);
    }
  }
  const neck = (behind ? .72 : .55) * k;
  turn(m, B.neck_01, F.l, -neck);
  const gaze = behind ? .2 : .29 * smoothstep(t, needle - .15, needle);
  turn(m, B.Head, F.l, neck + pitch - k * gaze);
}

// The guard gives a little with an oblique catch. Retain a shoulder's
// width of turn on the Spy's side. The rest is shared, so the view
// never has to race the feet all the way round a 70 degree step.
export function catchAngle(plan) {
  const h = Math.atan2(plan.v.z-plan.from.z, plan.v.x-plan.from.x) - plan.to.h;
  const a = Math.atan2(Math.sin(h), Math.cos(h));
  const over = a - .625;
  return .5 * (over + Math.hypot(over, .035)) * smoothstep(a, .43, .74);
}

// Work in parent coordinates. Solving in world space ignores the
// separate width/height of the cast and lifts some boots by 16 mm.
export function seatLimb(vm, a, b, c, goal, pole, q, w) {
  const u = b.position.length(), v = c.position.length();
  const d = clamp(goal.length(), Math.abs(u - v) + .001, u + v - .0001);
  const x = (u * u - v * v + d * d) / (2 * d);
  goal.normalize();
  const bend = pole.projectOnPlane(goal)
    .setLength(Math.sqrt(Math.max(0, u * u - x * x))).addScaledVector(goal, x);
  const aim = (bone, child, dir) => {
    const rot = bone.quaternion.clone().normalize();
    const rest = child.position.clone().normalize().applyQuaternion(rot);
    return new Quaternion().setFromUnitVectors(rest, dir.normalize()).multiply(rot);
  };
  const qa = aim(a, b, bend.clone());
  const qb = aim(b, c, goal.multiplyScalar(d).sub(bend).applyQuaternion(qa.clone().invert()));
  const qc = qa.clone().multiply(qb).invert().multiply(q);
  for (const bone of [a, b, c]) vm._guard?.touch(bone);
  a.quaternion.slerp(qa, w);
  b.quaternion.slerp(qb, w);
  c.quaternion.slerp(qc, w);
  a.updateMatrixWorld(true);
}

// A yaw about the centre of the hold is rigid for both sets of hands,
// the two heads, the tools and the active triangle. Preserve all four
// original footprints, including the moving ones during the step.
export function shareTurn(rec, vm, VB, am, AB, t) {
  const { plan, T, vis } = rec;
  const angle = catchAngle(plan);
  if (!angle) return;
  const free = Math.min(T.hit + .32, (vis.walkAt ?? Infinity) + .15);
  const yaw = angle * smoothstep(t, .044, Math.min(T.close+.066, T.needle-.02))
    * (1 - smoothstep(t, Math.min(T.hit+.042, free-.15), free));
  if (yaw < 1e-5) return;
  const { v, to } = plan;
  const pivot = new Vector3((v.x+to.x)*.5, 0, (v.z+to.z)*.5);
  const swing = new Matrix4().makeRotationY(-yaw);
  swing.setPosition(pivot.clone().applyMatrix4(swing).negate().add(pivot));

  // A single vertical shift keeps both legs of both actors within
  // reach. In the local frame the goal advances along "up" as we
  // lower the hips. Intersect that line with the leg's reach sphere.
  const legs = [];
  let drop = 0;
  function anchor(m, B, side) {
    const a = B['thigh_'+side], b = B['calf_'+side], c = B['foot_'+side];
    const frame = new Matrix4().multiplyMatrices(swing, a.parent.matrixWorld).invert();
    const up = new Vector3().setFromMatrixColumn(frame, 1);
    const foot = frame.clone().multiply(c.matrixWorld);
    const goal = new Vector3().setFromMatrixPosition(foot).sub(a.position);
    const q = new Quaternion().setFromRotationMatrix(foot.extractRotation(foot)).normalize();
    const reach = b.position.length() + c.position.length() - .0001;
    const over = goal.lengthSq() - reach*reach;
    if (over > 0) {
      const h = -goal.dot(up);
      drop = Math.max(drop, (h - Math.sqrt(Math.max(0, h*h - up.lengthSq()*over))) / up.lengthSq());
    }
    // Carry the posed bend rather than picking a new knee pole on
    // either side of the transition.
    const pole = b.position.clone().applyQuaternion(a.quaternion);
    const shin = c.position.clone().applyQuaternion(b.quaternion).applyQuaternion(a.quaternion);
    const axis = shin.add(pole).normalize();
    legs.push({ m, a, b, c, goal, axis, pole, up, q });
  }
  for (const side of ['l','r']) {
    anchor(vm, VB, side);
    anchor(am, AB, side);
  }
  for (const m of [vm,am]) {
    m.root.position.applyMatrix4(swing).y -= drop;
    m.root.rotation.y -= yaw;
    Object3D.prototype.updateMatrixWorld.call(m.root, true);
  }
  for (const { m, a, b, c, goal, axis, pole, up, q } of legs) {
    goal.addScaledVector(up, drop);
    pole.applyQuaternion(new Quaternion().setFromUnitVectors(axis, goal.clone().normalize()));
    seatLimb(m, a, b, c, goal, pole, q, 1);
  }
  const mark = vis.contact?.point;
  if (mark) {
    mark.applyMatrix4(swing).y -= drop;
    if (vis.pressure) vis.pressure.set(mark.x, mark.y, mark.z, vis.pressure.w);
  }
}
