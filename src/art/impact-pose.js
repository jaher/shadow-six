/**
 * Short directional response on top of the displayed pose. The animation,
 * injury, ragdoll hand-off and the settled gameplay footprint keep their
 * clocks. BoneGuard restores all four joints before the next mixer tick.
 */
import { MathUtils, Quaternion, Vector3 } from 'three';

const { clamp, smoothstep } = MathUtils;
const axis = new Vector3(), chest = new Vector3(), lever = new Vector3();
const parent = new Quaternion(), turn = new Quaternion();

/** Measure once, on the posed surface the round actually reached. */
export function takeImpulse(model, point, direction, at) {
  const b = model.real?.inner?.bones;
  if (!b?.spine_03 || !b.Head || model.dog || model._rdLast?.live ||
      !Number.isFinite(at) || direction.lengthSq() < 1e-8) return;
  const s = model._impulse ||= { axis: new Vector3() };
  s.at = at;
  b.spine_03.getWorldPosition(chest);
  // The neck gets a direct impulse only when the contact is nearer the
  // head than the ribcage. This also works for a horizontal or seated man.
  b.Head.getWorldPosition(lever);
  s.high = smoothstep(point.distanceTo(chest) - point.distanceTo(lever), -.09, .10);
  s.axis.crossVectors(lever.sub(chest).normalize(), direction).normalize();
  s.twist = clamp(lever.subVectors(point, chest).cross(direction).y * 4, -1, 1);
}

function bend(m, bone, tilt, twist = 0) {
  if (!bone?.parent) return;
  axis.copy(m._impulse.axis).multiplyScalar(tilt);
  axis.y += twist;
  const amount = axis.length();
  if (amount < 1e-7) return;
  bone.parent.getWorldQuaternion(parent);
  axis.multiplyScalar(1 / amount).applyQuaternion(parent.invert());
  m._guard.touch(bone);
  bone.quaternion.premultiply(turn.setFromAxisAngle(axis, amount));
}

function pulse(t) {
  return smoothstep(t, 0, .066) * (1 - smoothstep(t, .066, .235));
}

/** Play once at the elapsed visual age, not once for each frame. */
export function impactPose(m, unit) {
  const s = m._impulse;
  const t = unit.world?.fx?.time - s.at;
  if (!(t >= 0 && t < .28) || m._rdLast?.live || unit.vehicle || unit.carriedBy ||
      unit.hiddenBody || unit.bodyPose || unit._rd) {
    m._impulse = null;
    return false;
  }
  if (!t) return false;
  const b = m.real.inner.bones;
  const strength = unit.isLow ? .42 : unit.alive ? .66 : 1;
  const first = strength * pulse(t);
  const follow = strength * pulse(t - .037);
  const body = (1 - s.high) * first + s.high * .54 * follow;
  // The nearer shoulder gives way first. The head lags the chest, then
  // catches up. A helmet hit reverses that order.
  bend(m, b.spine_02, .045 * body);
  bend(m, b.spine_03, .067 * body, .103 * body * s.twist);
  const head = (1 - s.high) * (.11 * follow - .15 * first) + s.high * .19 * first;
  bend(m, b.neck_01, head * .42);
  bend(m, b.Head, head * .58, s.high * .12 * first * s.twist);
  return true;
}
