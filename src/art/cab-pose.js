/** After the driver has finished with the door, fit the seated clip to
 * the actual footboard and steering wheel. Dimensions in vehicle metres,
 * from tools/blender/vehicles/cars_moto/scripts and the vehicle sidecars. */
import { Vector3 } from 'three';
import { curlFingers, fitLegs, gripBar } from './boat-crew.js';

const cabs = [
  // panel floor, steering wheel radius, ankle spacing from centre and reach
  [/^opel_blitz_(?:cargo|tanker)/, .965, .23, .143, .476],
  [/^citroen11/, .43, .20, .135, .557],
  [/^kubelwagen/, .44, .19, .11, .413],
  [/^horch901/, .64, .21, .135, .426],
  [/^willys/, .46, .20, .116, .432],
];

export function controls(model, seatHeight, back = false) {
  const sizes = cabs.find(row => row[0].test(model));
  if (!sizes) return null;
  const [, floor, radius, x, z] = sizes;
  const sole = floor - seatHeight;
  const toe = model.startsWith('opel_blitz_') ? .094 : .06;
  const ankle = sign => [sign * x, sole + .108, z - (back ? .05 : 0), sole + toe];
  return { feet: { l: ankle(1), r: ankle(-1) }, radius };
}

// Keep the hands on the rim through a shallow turn. Slip along the rim on
// a tight lock, rather than winding the driver's elbows across each other.
function handTurn(wheel, steer) {
  const max = Math.abs(wheel.limits_deg?.[1] ?? 540) * (Math.PI/180);
  const turn = steer * max * (wheel.steer_ratio ?? 1);
  return .57 * Math.tanh(turn / .57);
}

export function wheelGrip(wheel, radius, sign, turn) {
  const n = new Vector3(...wheel.axis).normalize();
  const across = new Vector3(1, 0, 0);
  const top = new Vector3().crossVectors(across, n).normalize();
  const a = .24 - sign * turn;
  const radial = across.multiplyScalar(sign * Math.cos(a)).addScaledVector(top, Math.sin(a));
  const point = new Vector3(...wheel.pivot).addScaledVector(radial, radius);
  const tangent = new Vector3().crossVectors(radial, n);
  const palm = radial.multiplyScalar(-.51).addScaledVector(n, -1).normalize();
  return { point, tangent, palm };
}

const legs = /^(thigh|calf|foot)_[lr]$/;
const arms = /^(upperarm|lowerarm|hand|(index|middle|ring|pinky|thumb)_0[123])_[lr]$/;

export function cabPose(m, seat, model) {
  const B = m.real?.inner?.bones, frame = model.visual?.object3d;
  if (!B?.thigh_l || !seat.holder || !frame || seat.dy != null) return null;
  const pos = seat.holder.matrix.elements;
  const setup = controls(model.visual.model, pos[13], pos[14] < 0);
  if (!setup) return null;
  const wheel = seat.anim === 'drive' && B.hand_l && B.hand_r &&
    model.meta?.parts?.find(p => p.kind === 'steering_wheel');

  // The clips shift the spine and hips as the driver breathes. Brace
  // the pelvis against the cushion and shoulders against the seat back.
  // Keep the neck and head animation. Cache the fitted limb rotations
  // independently of vehicle pitch, roll, translation and LOD.
  const pose = [], brace = [];
  for (const [name, bone] of Object.entries(B)) {
    if (name === 'pelvis' || (wheel && /^(spine_|clavicle_)/.test(name))) {
      brace.push({ bone, q: bone.quaternion.clone(), p: bone.position.clone() });
    }
    if (legs.test(name) || (wheel && arms.test(name))) pose.push({ bone, q: bone.quaternion.clone() });
  }
  let last = null;
  return (guard, dt) => {
    let turn = wheel ? handTurn(wheel, model.steering) : 0;
    if (last !== null) {
      // At a change of lock the shaft can turn several times in a
      // second. Limit hand speed and let the rim slip under the palms.
      const step = 3.5 * dt;
      turn = Math.max(last - step, Math.min(last + step, turn));
    }
    for (const slot of brace) {
      guard.touch(slot.bone);
      slot.bone.quaternion.copy(slot.q);
      slot.bone.position.copy(slot.p);
    }
    for (const slot of pose) guard.touch(slot.bone);
    if (last !== null && Math.abs(turn - last) < .0013) {
      for (const slot of pose) slot.bone.quaternion.copy(slot.q);
      return true;
    }
    last = turn;
    fitLegs(m, seat.holder, setup.feet, 1, guard);
    if (wheel) {
      for (const sign of [1, -1]) {
        const { point, tangent, palm } = wheelGrip(wheel, setup.radius, sign, turn);
        const pole = new Vector3(pos[12] + sign * .34, pos[13] - .13, pos[14] - .06);
        const side = sign > 0 ? 'l' : 'r';
        gripBar(B, side, frame.localToWorld(point), tangent.transformDirection(frame.matrixWorld),
          palm.transformDirection(frame.matrixWorld), frame.localToWorld(pole), 1, false);
        // The drive clip already closes the fingers partway.
        curlFingers(B, side, .24, point, tangent);
      }
    }
    for (const slot of pose) slot.q.copy(slot.bone.quaternion);
    return true;
  };
}
