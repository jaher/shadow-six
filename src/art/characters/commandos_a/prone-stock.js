// The authored prone clips carry the gun by the forward swivel. Keep
// their barrel direction, lean and recoil. Fit both hands, the butt
// and the right eye to the issued gun, with each elbow still braced.
import { Euler, Matrix4, Quaternion, Vector3, MathUtils } from 'three';
import { BoneGuard } from '../../pose-blend.js';
import { wpos, wquat, setWorldQuat, rotWorld, twoBoneIKPole, handQuat } from './ca_ik.js';
import { sightLine, stockFor } from './shoulder-rig.js';

const V = (...v) => new Vector3(...v);
const X = V(1, 0, 0), Y = V(0, 1, 0), Z = V(0, 0, 1);
const Q = () => new Quaternion();
const it = (v, q) => v.clone().applyQuaternion(q);
const presets = {
  driver: {
    look: [.371, -.38, .621], stem: [-.642, .8, .42], arch: -.194, relief: 6, grip: 222,
    right: [1.037, .712], left: [.14, -.667],
  },
  sniper: {
    look: [-.049, -.336, .43], stem: [-.424, .8, .472], arch: -.148, relief: 23, grip: 151,
    right: [.49, .735], left: [-.256, -.613],
  },
  marine: {
    look: [.245, -.25, .43], stem: [-.627, .8, .598], arch: -.24, relief: 0, grip: 146,
    right: [.65, .533], left: [-.024, -.39],
  },
  marine_diver: {
    look: [.096, -.30, .43], stem: [-.941, .8, .66], arch: -.076, relief: 17, grip: 138,
    right: [.65, .56], left: [-.009, -.787],
  },
};
presets.driver_burns = presets.driver;
const bones = ['spine_01', 'spine_02', 'spine_03', 'clavicle_l', 'clavicle_r', 'neck_01', 'Head',
  'upperarm_r', 'lowerarm_r', 'hand_r', 'upperarm_l', 'lowerarm_l', 'hand_l'];

function stockOrigin(h, fit, stock, bore) {
  const b = h.bones, bind = h._shoulder;
  const head = Q().setFromEuler(new Euler(...fit.look, 'YXZ')).premultiply(bore);
  const neck = wquat(b.spine_03).multiply(bind.back).slerp(head, .61);
  const from = it(bind.stem, neck).normalize();
  const to = V(...fit.stem).normalize().applyQuaternion(bore);
  const swing = Q().setFromUnitVectors(from, to);
  setWorldQuat(b.neck_01, swing.multiply(neck).multiply(bind.neck));
  setWorldQuat(b.Head, head.multiply(bind.head));
  const eye = h._eyeInHead.clone().applyMatrix4(b.Head.matrixWorld);
  return eye.sub(V(0, stock.sight[0], stock.sight[1] - fit.relief * .001).applyQuaternion(bore));
}

// Intersect the shoulder and wrist spheres with the plane of the
// authored elbow. Their circles meet at two points. Pick the outer
// one on each side so the forearms support the weight of the rifle.
function brace(b, side, up, elbow, wrist, q) {
  const arm = b['upperarm_' + side], fore = b['lowerarm_' + side], hand = b['hand_' + side];
  const s = wpos(arm), f = wpos(fore), e = wpos(hand);
  const dh = elbow.sub(s).dot(up), height = wrist.clone().sub(s).dot(up);
  const r2 = Math.max(0, s.distanceToSquared(f) - dh * dh);
  const t2 = Math.max(0, f.distanceToSquared(e) - (height - dh) ** 2);
  const along = wrist.clone().sub(s).addScaledVector(up, -height);
  const d = Math.max(.0001, along.length());
  along.normalize();
  const a = (r2 + d * d - t2) / (2 * d);
  const outward = Math.sqrt(Math.max(1e-8, r2 - a * a));
  const pole = s.addScaledVector(up, dh).addScaledVector(along, a);
  pole.addScaledVector(along.cross(up), side === 'r' ? outward : -outward);
  twoBoneIKPole(arm, fore, hand, wrist, pole, q);
}

// Wrist relative to the forward grip. The Thompson's pistol grip sits
// behind the muzzle, with a wide drum just behind the curling fingers.
function carryWrist(h, rifle) {
  if (h._driverRig) return V(-.101, -.022, .187);
  return V(-.034, -.066, rifle ? .391 : .246);
}

function carryStock(h, rifle, guard) {
  const w = h.weapon, b = h.bones, diver = h.info.id === 'marine_diver';
  const world = wquat(h.object);
  const cant = h._driverRig ? [.016, .826, 3.086]
    : rifle ? [.091, 1.013, 1.866] : diver ? [.182, .852, 1.517] : [.003, .911, 1.731];
  if (!diver && !h._driverRig) {
    // Bring the long barrel forward as the arm drops beside the hip.
    const reach = wpos(b.hand_r).sub(wpos(b.pelvis)).dot(it(Z, world));
    cant[1] -= (rifle ? .74 : .38) * (1 - MathUtils.smoothstep(reach, -.05, .36));
  }
  const look = Q().setFromEuler(new Euler(...cant, 'YXZ')).premultiply(world);
  const wrist = wpos(b.hand_r), carry = carryWrist(h, rifle);
  if (!rifle) {
    const elbow = wpos(b.lowerarm_r);
    for (const bone of [b.upperarm_r, b.lowerarm_r, b.hand_r]) guard.touch(bone);
    const delta = h._driverRig ? V(-.025, .042, 0) : diver ? V(-.047, .017, .027) : V(-.023, .023, -.015);
    const goal = wrist.add(delta.applyQuaternion(world));
    twoBoneIKPole(b.upperarm_r, b.lowerarm_r, b.hand_r, goal, elbow);
    wrist.copy(wpos(b.hand_r));
  }
  const grip = wrist.sub(carry.applyQuaternion(look));
  const transform = new Matrix4().compose(grip, look, V(1, 1, 1));
  transform.premultiply(w.parent.matrixWorld.clone().invert()).decompose(w.position, w.quaternion, w.scale);
  w.updateMatrixWorld(true);
}

export function restStock(h) {
  const fit = presets[h.info?.id], stock = stockFor(h);
  if (!fit || !stock || !h._shoulder || !h.weapon?.visible) return;
  const b = h.bones, w = h.weapon;
  if (h._wKey === 'pg:r') carryStock(h, h.weaponName === 'no4_sniper', h._proneGuard || (h._proneGuard = new BoneGuard()));
  let weight = 0;
  for (const [a, clip] of h._acts) {
    if ((clip === 'prone_aim' || clip === 'prone_shoot' || clip === 'prone_shoot_smg') && a.enabled && a.isScheduled()) weight += a.getEffectiveWeight();
  }
  h.braceWeight = Math.min(1, weight);
  if (!(weight > .001)) return;
  const entering = h._wKey === 'pg:l';
  const home = entering ? null : w.matrixWorld.clone();
  const guard = h._proneGuard || (h._proneGuard = new BoneGuard());
  const seen = h._restPose || (h._restPose = {});
  for (const name of bones) {
    guard.touch(b[name]);
    (seen[name] || (seen[name] = Q())).copy(b[name].quaternion);
  }
  const up = it(Y, wquat(h.object));
  const bore = wquat(h.object);
  if (entering) {
    const turned = wquat(w);
    const error = bore.angleTo(turned);
    // The support hand rolls through its final degrees just before it
    // takes the weight. Attenuate that roll while preserving recoil.
    const settled = MathUtils.smoothstep(weight, .64, 1) / (1 + (error / .065) ** 2);
    bore.slerp(turned, settled);
  }
  const x = it(X, bore);
  if (h.scopeRise) {
    // Hinge around the horizontal cross-axis. Using the tilted
    // shoulder as the hinge yaws the bore on a side slope. Keep
    // the chest raised when shooting down, clear of the parapet.
    const forward = it(Z, bore);
    const across = V(forward.z, 0, -forward.x).normalize();
    const a = MathUtils.clamp(h.scopeRise - Math.asin(forward.y), -.23, 1);
    const rise = -a * MathUtils.smoothstep(Math.abs(a), .03, .09);
    const arch = rise > 0 ? -rise * .75 : rise;
    const turn = Q().setFromAxisAngle(across, arch / 3);
    for (const spine of [b.spine_01, b.spine_02, b.spine_03]) rotWorld(spine, turn);
    bore.premultiply(turn.setFromAxisAngle(across, rise));
    x.copy(X).applyQuaternion(bore);
  }
  const y = it(Y, bore), z = it(Z, bore);
  const L = wpos(b.lowerarm_l), R = wpos(b.lowerarm_r);
  rotWorld(b.spine_03, Q().setFromAxisAngle(x, fit.arch));
  for (const [side, angles] of [['r', fit.right], ['l', fit.left]]) {
    rotWorld(b['clavicle_' + side], Q().setFromAxisAngle(z, angles[0]));
    rotWorld(b['clavicle_' + side], Q().setFromAxisAngle(y, angles[1]));
  }
  let origin = stockOrigin(h, fit, stock, bore);
  const level = entering && h.scopeMark ? bore.clone() : null;
  if (entering && sightLine(h, origin, bore)) {
    origin = stockOrigin(h, fit, stock, bore);
    // The cheek rotates with the stock and shifts its pivot. Correct
    // this small parallax once more, especially on short downhill shots.
    if (level) {
      sightLine(h, origin, bore.copy(level));
      origin = stockOrigin(h, fit, stock, bore);
    }
    x.copy(X).applyQuaternion(bore);
    y.copy(Y).applyQuaternion(bore);
    z.copy(Z).applyQuaternion(bore);
  }
  const pose = new Matrix4().compose(origin, bore, V(1, 1, 1));
  const trigger = V(...stock.trigger).multiplyScalar(.001).applyMatrix4(pose);
  const grip = V(...stock.forearm).addScaledVector(Z, fit.grip).multiplyScalar(.001).applyMatrix4(pose);
  const rq = handQuat(b, 'r', 1, z.clone().multiplyScalar(.55).addScaledVector(y, -.8), x);
  const lq = handQuat(b, 'l', 1, z.clone().multiplyScalar(.7).addScaledVector(x, -.7), y);
  if (h._driverRig) {
    // Lower the wide sleeve cuffs beside the drum while the support
    // hand closes on the Thompson's short vertical grip.
    L.addScaledVector(up, -.031);
    R.addScaledVector(up, -.014);
  }
  brace(b, 'r', up, R, trigger, rq);
  brace(b, 'l', up, L, grip, lq);
  if (weight < 1) {
    // UnitModel already eases the Driver out of the prone pose over a
    // short rise. A second full smoothstep snaps the chin up halfway.
    let u = MathUtils.smoothstep(weight, 0, 1);
    if (h._driverRig && h._clipName === 'get_up') u = MathUtils.lerp(weight, u, .113);
    for (const name of bones) b[name].quaternion.slerp(seen[name], 1 - u);
    b.spine_01.updateMatrixWorld(true);
  }
  if (entering) h.foreEndSlide = (fit.grip - stock.support) * .001;
  (home || pose).premultiply(w.parent.matrixWorld.clone().invert()).decompose(w.position, w.quaternion, w.scale);
  w.updateMatrixWorld(true);
}

// Transfer the weight to the support hand and slide the right wrist
// back along the fore-end. The gun's hand-bone parent is changing, so
// use the pose that will actually be drawn in the shared hand-over.
function passStock(h, shown, phase) {
  const fit = presets[h.info.id], stock = stockFor(h);
  const b = h.bones, rifle = h.weaponName === 'no4_sniper';
  const pose = h.object.matrixWorld.clone().multiply(shown);
  const guard = h._proneGuard || (h._proneGuard = new BoneGuard());
  const hand = carryWrist(h, rifle);
  const end = V(...stock.trigger).multiplyScalar(.001);
  const close = MathUtils.smoothstep(phase, .625, .945);
  const start = hand.z;
  h.handShift = phase * (end.z - start);
  // The left hand takes the weight just behind the swivel. Keep
  // the carrying fist forward until the other fingertips clear.
  const carry = rifle && !h._lowKnee;
  if (carry) {
    h.handShift *= .17 + .83 * MathUtils.smoothstep(phase, .48, .62);
  }
  hand.lerp(end, close);
  hand.z = start + h.handShift;
  h.foreEndSlide = (fit.grip - stock.support) * .001;
  const lift = 4 * phase * (1 - phase);
  hand.x -= .041 * 4 * close * (1 - close);
  hand.y -= .035 * 4 * close * (1 - close);
  if (!rifle) {
    hand.x -= .024 * lift;
    hand.y -= .018 * lift;
  }
  const rising = h._clipName === 'get_up';
  if (rifle || rising) {
    hand.x -= .012 * lift;
    hand.y -= .008 * lift;
  }
  const closeIn = carry && !rising;
  const begin = closeIn ? .14 : .60;
  if (rifle && phase > begin) {
    // Interrupting a crawl can leave the shoulder further behind the
    // breech. Slide the gun back with the hand before the elbow locks.
    const pull = wpos(b.upperarm_r).applyMatrix4(pose.clone().invert()).sub(hand);
    const extra = Math.min((closeIn ? .26 : .14) * lift, pull.length() - .47);
    if (extra > 0) {
      pull.setLength(extra * MathUtils.smoothstep(phase, begin, closeIn ? .37 : .76));
      const shift = new Matrix4().makeTranslation(pull);
      pose.multiply(shift);
      shown.multiply(shift);
    }
  }
  const support = V(...stock.forearm).addScaledVector(Z, fit.grip).multiplyScalar(.001);
  support.x += (h._driverRig ? .031 : .012) * lift;
  for (const s of ['r', 'l']) {
    const arm = b['upperarm_' + s], fore = b['lowerarm_' + s], wrist = b['hand_' + s];
    for (const bone of [arm, fore, wrist]) guard.touch(bone);
    const target = (s === 'r' ? hand : support).applyMatrix4(pose);
    const aim = s === 'r' ? target : wpos(wrist).lerp(target, MathUtils.smoothstep(phase, .10, .63));
    const pole = wpos(fore).addScaledVector(it(X, wquat(h.object)), (s === 'r' ? -.28 : .19) * lift);
    if (s === 'r' && (rifle || rising)) {
      const q = Q().setFromRotationMatrix(pose);
      pole.addScaledVector(V(-.14, -.16, 0).applyQuaternion(q), lift);
    }
    if (h._lowKnee && s === 'r') {
      // Guide the right elbow outside the heel, then return it to
      // the authored pole as the trigger hand closes.
      const out = V(-.58, -.22, .04).applyQuaternion(Q().setFromRotationMatrix(pose));
      pole.addScaledVector(out, MathUtils.smoothstep(phase, .62, .91) * (1 - MathUtils.smoothstep(phase, .96, 1)));
    }
    twoBoneIKPole(arm, fore, wrist, aim, pole);
  }
  h.stockPhase = phase;
}

export function holdsStock(h) {
  return !!(h._shoulder && stockFor(h) && presets[h.info?.id]);
}

// Clear the shoulder before swinging the stock outward. The short
// harpoon has a vertical magazine that needs extra room at the elbow.
// Apply the same curve in reverse on the way back onto the ground.
export function guideStock(h, shown, e, direction, pickup, grasp) {
  const m = shown.elements, lift = 4 * e * (1 - e);
  const rifle = h.weaponName === 'no4_sniper';
  const p = direction > 0 ? e : 1 - e;
  if (direction < 0 && h._lowKnee < 0) {
    // Over-cover shots return from a raised shoulder. Make room beside
    // the chest, without the 27 cm arc over the ground of a prone shot.
    m[12] -= (.076 + .083 * p) * lift + .084 * Math.sqrt(lift) * p ** 14;
    m[13] -= .11 * lift;
    m[14] += (.04 + .245 * p ** 8) * lift;
  } else if (direction) {
    m[12] += (rifle ? -.165 + .083 * p ** 3 + .2 * lift * p : -.18) * lift;
    m[13] += (rifle ? .086 + .086 * p ** 3 + .175 * lift : .087 + .12 * lift) * lift;
    m[14] += (rifle ? .083 + .895 * p ** 8 : .072 + .53 * p ** 8) * lift;
    // Detach the butt from the cheek first. The hand-out starts
    // immediately even if the next command interrupts a stance blend.
    m[12] -= .125 * Math.sqrt(lift) * p ** 16;
    // A direct rise has the elbow under the shoulder much sooner
    // than moving back into a crawl. Clear the stock over the wrist.
    if (h._lowKnee > 0) m[14] -= .33 * lift * MathUtils.smoothstep(p, .72, .92);
    if (h._clipName === 'get_up') m[14] += (rifle ? .447 : .4) * p * p * lift;
  } else if (pickup) {
    unclip(h, shown, rifle, pickup > 0 ? e : 1 - e, grasp, lift);
  } else if (!rifle) {
    m[12] -= (h._driverRig ? .409 : .294) * lift;
    m[14] -= (h._driverRig ? .235 : .26) * lift;
  }
  // During the short blend between holds, a muzzle or sight can dip
  // below the ground, even when both end poses clear it.
  const pos = h.weapon.geometry?.attributes.position;
  if (pos) {
    let bottom = Infinity;
    for (let i = 0; i < pos.count; ++i) {
      const y = pos.getX(i) * m[1] + pos.getY(i) * m[5] + pos.getZ(i) * m[9] + m[13];
      bottom = Math.min(bottom, y);
    }
    m[13] += Math.max(0, .001 - bottom);
  }
  if (direction) passStock(h, shown, p);
  else if (pickup) gripSwivel(h, shown, rifle, pickup > 0 ? e : 1 - e, grasp);
}

// One path from pack to hand. Two independent arcs used to move the
// Thompson beyond the reach of a fully extended arm. Roll the drum
// around the long axis so the vertical grip faces the incoming palm.
function unclip(h, shown, rifle, t, grasp, lift) {
  const m = shown.elements, step = MathUtils.smoothstep;
  let back = .025 * step(grasp, .55, .99) * (1 - step(t, .08, .28));
  m[12] -= .39 * lift;
  m[14] -= .135 * lift;
  if (!rifle) {
    const roll = step(grasp, .065, .83) * (1 - step(t, .05, .76));
    shown.multiply(new Matrix4().makeRotationZ((h.info.id === 'driver_burns' ? -3.22 : -2.87) * roll));
    back += .096 * grasp * (1 - step(grasp, .5, .88));
    const away = roll * step(grasp, .64, 1);
    m[12] -= .06 * away;
    // The unladen Driver has a shallower seat and a hip bag.
    m[14] -= (h.info.id === 'driver_burns' ? .18 : .095) * away;
  }
  const shift = V(0, 0, -back).applyQuaternion(wquat(h.bones.spine_03)).applyQuaternion(wquat(h.object).invert());
  shown.setPosition(shift.add(V().setFromMatrixPosition(shown)));
}

function gripSwivel(h, shown, rifle, t, grasp) {
  const b = h.bones, arm = b.upperarm_r, elbow = b.lowerarm_r, hand = b.hand_r;
  const guard = h._proneGuard || (h._proneGuard = new BoneGuard());
  for (const bone of [arm, elbow, hand]) guard.touch(bone);

  const root = h.object.matrixWorld, world = wquat(h.object), step = MathUtils.smoothstep;
  const swivel = rifle ? new Matrix4().makeRotationZ(-1.64 * (1 - step(t, .08, .55))) : null;
  const grip = carryWrist(h, rifle);
  if (swivel) grip.applyMatrix4(swivel);
  grip.applyMatrix4(shown);

  // During a shortened bend the shoulder can be further behind. Allow
  // the gun to come inboard but never undo the ground clearance.
  const a = wpos(arm), f = wpos(elbow), w = wpos(hand);
  const max = a.distanceTo(f) + f.distanceTo(w) - .001;
  const delta = grip.clone().sub(a.clone().applyMatrix4(root.clone().invert()));
  if (delta.length() > max) {
    delta.setLength(max - delta.length());
    delta.y = Math.max(0, delta.y);
    shown.setPosition(V().setFromMatrixPosition(shown).add(delta));
    grip.add(delta);
  }
  const hold = h.info.id === 'driver_burns' ? step(grasp, 0, .87) : grasp;
  const goal = w.clone().lerp(grip.applyMatrix4(root), hold);
  goal.addScaledVector(it(V(-.121, 0, -.171), world), 4 * hold * (1 - hold));
  const out = rifle ? V(-.58, -.19, -.11) : V(-.55, -.16, -.09);
  const pole = f.lerp(a.add(out.applyQuaternion(world)), Math.sqrt(grasp) * (1 - step(t, .11, .82)));

  // Steer the palm itself as well as the detailed knuckles. The
  // tactical mesh has no finger shader and can otherwise cross the bag.
  const frame = Q().setFromRotationMatrix(shown).premultiply(world);
  if (swivel) frame.multiply(Q().setFromRotationMatrix(swivel));
  const along = rifle ? V(.31, .19, .94) : V(.75, -.14, .66);
  const axis = wpos(b.middle_01_r).sub(w).normalize();
  const aligned = Q().setFromUnitVectors(axis, along.applyQuaternion(frame).normalize()).multiply(wquat(hand));
  const turn = !rifle && h._wKey === 'std' ? .4 : .86;
  const angle = turn * step(hold, .54, .93) * (1 - step(t, .02, .56));
  twoBoneIKPole(arm, elbow, hand, goal, pole, wquat(hand).slerp(aligned, angle));
  h.swivelGrip = swivel;
  h.handShift = 0;
  h.stockPhase = 0;
}
