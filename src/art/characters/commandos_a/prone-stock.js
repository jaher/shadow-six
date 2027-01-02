// The authored prone clips carry the gun by the forward swivel. Keep
// their barrel direction, lean and recoil. Fit both hands, the butt
// and the right eye to the issued gun, with each elbow still braced.
import { Euler, Matrix4, Quaternion, Vector3, MathUtils } from 'three';
import { BoneGuard } from '../../pose-blend.js';
import { receiveStock, wpos, wquat, setWorldQuat, rotWorld, twoBoneIKPole, handQuat } from './ca_ik.js';
import { hingeArms, sightLine, stockFor } from './shoulder-rig.js';

const V = (...v) => new Vector3(...v);
const X = V(1, 0, 0), Y = V(0, 1, 0), Z = V(0, 0, 1);
const Q = () => new Quaternion();
const it = (v, q) => v.clone().applyQuaternion(q);
const presets = {
  driver: {
    look: [.371, -.38, .621], stem: [-.642, .8, .42], arch: -.194, relief: 6, grip: 240,
    right: [1.037, .712], left: [.14, -.667],
  },
  sniper: {
    look: [-.049, -.336, .43], stem: [-.424, .8, .472], arch: -.148, relief: 23, grip: 204, swivel: 151,
    right: [.49, .66], left: [-.256, -.613],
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

// Rotate the stock and the palm about the same forward swivel. The
// small pitch keeps the muzzle off the ground as the rifle turns.
function closeCarry(t) {
  return Q().setFromEuler(new Euler(-.17 * t, -.82 * t, -.095 * t, 'YXZ'));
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
  if (rifle) {
    // The pulling hand grazes the collar at the short end of a stride.
    // Yaw around the grounded elbow, moving the wrist and gun together.
    const off = wrist.clone().sub(wpos(b.neck_01));
    const lateral = -off.dot(it(X, world));
    const step = off.dot(it(Z, world));
    const swing = .095 * (1 - MathUtils.smoothstep(lateral, .132, .225))
      * (1 - MathUtils.smoothstep(Math.abs(step + .054), .046, .21));
    if (swing > .0001) {
      guard.touch(b.lowerarm_r);
      rotWorld(b.lowerarm_r, Q().setFromAxisAngle(it(Y, world), -swing));
      wrist.copy(wpos(b.hand_r));
    }
    // Make room for a passing squadmate without moving the planted elbow.
    // Use the actual mixer weight through a stride or an interrupted draw.
    h.stockTuck = 0;
    if (h.guardStock) {
      for (const [act, clip] of h._acts) {
        if (clip === 'crawl_idle' && act.enabled && act.isScheduled())
          h.stockTuck = h.guardStock * act.getEffectiveWeight();
      }
    }
    if (h.stockTuck) {
      guard.touch(b.lowerarm_r);
      guard.touch(b.hand_r);
      const turn = closeCarry(h.stockTuck).premultiply(world).multiply(world.clone().invert());
      const palm = wquat(b.hand_r).premultiply(turn);
      rotWorld(b.lowerarm_r, Q().setFromAxisAngle(it(X, world), -.26 * h.stockTuck));
      setWorldQuat(b.hand_r, palm);
      wrist.copy(wpos(b.hand_r));
      look.premultiply(turn);
    }
  } else {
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
  if (h._wKey === 'pg:r') {
    const guard = h._proneGuard || (h._proneGuard = new BoneGuard());
    const rifle = h.weaponName === 'no4_sniper';
    carryStock(h, rifle, guard);
    if (rifle) freePalm(h, guard);
  }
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
  // Use the same palm frame on the trigger as on the handover.
  // The generic wrist rolled through a half turn as a moving crawl
  // blended into aim, flipping the far hand across the receiver.
  const rq = h.weaponName === 'no4_sniper' ? bore.clone().multiply(triggerHold)
    : handQuat(b, 'r', 1, z.clone().multiplyScalar(.55).addScaledVector(y, -.8), x);
  const lq = handQuat(b, 'l', 1, z.clone().multiplyScalar(.7).addScaledVector(x, -.7), y);
  if (h._driverRig) {
    // Lower the wide sleeve cuffs beside the drum while the support
    // hand closes on the Thompson's short vertical grip.
    L.addScaledVector(up, -.031);
    R.addScaledVector(up, -.014);
  }
  brace(b, 'r', up, R, trigger, rq);
  brace(b, 'l', up, L, grip, lq);
  if (h.weaponName === 'no4_sniper') hingeArms(h);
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

// Directions of the two pressure fits, expressed in the rifle's frame.
// Between them the game changes hand parents. Following the unrelated
// authored wrist turns at that point snaps the palm onto its back.
const forwardHold = Q().set(.357, -.335, -.498, .715).normalize();
const triggerHold = Q().set(.043, -.582, -.761, .285).normalize();
// Relax the forward fist toward an open palm facing the fore-end.
const leftReady = Q().set(.262, .312, .575, .710).normalize();
// Keep the turn to the fore-end in one hemisphere as the body rises.
// At the old 180-degree crossing the loose wrist flipped in one frame.
const leftRise = leftReady.clone().multiply(Q().setFromAxisAngle(Y, .125));
const releaseAxes = new Matrix4();

// The No. 4 is carried crosswise during the crawl. Open the free fist
// and roll it over the muzzle as the opposite elbow pulls back. Pivot
// around the planted elbow, leaving the right wrist and sling untouched.
function freePalm(h, guard, bore = h.weapon.matrixWorld, amount = 1) {
  const b = h.bones;
  const world = wquat(h.object), up = it(Y, world);
  const floor = wpos(h.object).dot(up);
  const elbow = wpos(b.lowerarm_l), wrist = wpos(b.hand_l), tip = wpos(b.middle_03_l);
  // A flexed wrist was cutting through the tunic on the pull stroke.
  // Turn the forearm out only while the hand is low and tucked inward.
  const drift = wrist.clone().sub(elbow).dot(it(X, world));
  const sweep = .60 * amount * (1 - MathUtils.smoothstep(drift, -.226, -.078))
    * (1 - MathUtils.smoothstep(wrist.dot(up) - floor, .135, .240));
  const rotate = Q().setFromAxisAngle(up, sweep);
  wrist.sub(elbow).applyQuaternion(rotate).add(elbow);
  tip.sub(elbow).applyQuaternion(rotate).add(elbow);
  const centre = wrist.clone().lerp(tip, .62);
  // Test against the barrel plus a 60 mm buffer past its muzzle.
  const start = V(0, 0, .38).applyMatrix4(bore);
  const axis = V(0, 0, .89).applyMatrix4(bore).sub(start);
  centre.sub(start);
  const d = centre.addScaledVector(axis, -MathUtils.clamp(centre.dot(axis) / Math.max(1e-6, axis.lengthSq()), 0, 1)).length();
  const rise = .234 * (1 - MathUtils.smoothstep(d, .068, .205));
  // Convert fingertip and wrist clearance to an angle around the
  // elbow using this armature's 42 cm and 26 cm lever arms.
  const lay = Math.max((floor + .067 - tip.dot(up)) / .42, (floor + .065 - wrist.dot(up)) / .26);
  const arc = amount * Math.min(.44, Math.max(lay, rise));
  if (arc + sweep > .0001) {
    const pitch = wrist.sub(elbow).cross(up);
    if (pitch.lengthSq() < 1e-8) return;
    guard.touch(b.lowerarm_l);
    rotWorld(b.lowerarm_l, Q().setFromAxisAngle(pitch.normalize(), arc).multiply(rotate));
  }
}

function releasePalm(h, guard, pose, phase) {
  const amount = MathUtils.smoothstep(phase, .515, .655) * (1 - MathUtils.smoothstep(phase, .884, .995));
  const receiving = MathUtils.smoothstep(phase, .09, .295) * (1 - MathUtils.smoothstep(phase, .53, .679));
  // Open the free thumb before the fore-end arrives. Under the first
  // knuckle it otherwise folds into the heel on the crawl stroke.
  const liftThumb = .23 * MathUtils.smoothstep(phase, .028, .096) *
    (1 - MathUtils.smoothstep(phase, .123, .205));
  const rising = h._clipName === 'get_up';
  const free = rising && MathUtils.smoothstep(phase, .003, .077) *
    (1 - MathUtils.smoothstep(phase, .66, .836));
  if (!amount && !receiving && !free && !liftThumb) return;
  if (!h._freeDigits) {
    const sk = h.parts.LOD0.skeleton;
    const bind = b => sk.boneInverses[sk.bones.indexOf(b)];
    h._freeDigits = [];
    for (const b of sk.bones) {
      if (!/^(thumb|index|middle|ring|pinky)_0[123]_[rl]$/.test(b.name)) continue;
      const local = bind(b.parent).clone().multiply(bind(b).clone().invert());
      h._freeDigits.push({ bone: b, rest: Q().setFromRotationMatrix(releaseAxes.extractRotation(local)).normalize(),
        support: b.name.endsWith('_l'), loosen: b.name === 'index_01_r' ? 1 : .78 });
    }
  }
  for (const { bone, rest, loosen, support } of h._freeDigits) {
    let w = support ? receiving * .817 : amount * loosen;
    if (liftThumb && support && bone.name.startsWith('thumb_')) w += liftThumb;
    if (!w) continue;
    guard.touch(bone);
    bone.quaternion.slerp(rest, w);
  }
  if (receiving || free) {
    const wrist = h.bones.hand_l;
    const q = Q().setFromRotationMatrix(releaseAxes.extractRotation(pose)).normalize().multiply(rising ? leftRise : leftReady);
    setWorldQuat(wrist, wquat(wrist).slerp(q, receiving * .4));
    if (free) {
      // Keep the middle knuckle in line with the forearm as the heel
      // of the hand unloads. Roll the sleeve with it while in contact.
      const forearm = h.bones.lowerarm_l;
      const palm = wpos(wrist);
      const hand = wpos(h.bones.middle_01_l).sub(palm).normalize();
      const axis = palm.sub(wpos(forearm)).normalize();
      const swing = Q().setFromUnitVectors(hand, axis);
      const line = Q().slerp(swing, .61 * free);
      const target = wquat(wrist).premultiply(line);
      const pull = MathUtils.smoothstep(phase, .09, .215) * (1 - MathUtils.smoothstep(phase, .268, .546));
      if (pull) {
        // Unwind the supporting palm with the radius. Start the
        // roll under load so the hand never flips when it lets go.
        target.premultiply(Q().setFromAxisAngle(hand.applyQuaternion(line), -.5 * pull));
        rotWorld(forearm, Q().setFromAxisAngle(axis, -1.30 * pull));
      }
      setWorldQuat(wrist, target);
    }
  }
  if (!amount) return;
  const wrist = h.bones.hand_r;
  const roll = forwardHold.clone().slerp(triggerHold, MathUtils.smoothstep(phase, .54, .755));
  const q = Q().setFromRotationMatrix(releaseAxes.extractRotation(pose)).normalize().multiply(roll);
  setWorldQuat(wrist, wquat(wrist).slerp(q, amount));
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
    // Keep the carrying hand on the wood in front of the swivel
    // until the other hand is ready. Open before sliding back.
    h.handShift *= .17 * MathUtils.smoothstep(phase, .46, .545) + .83 * MathUtils.smoothstep(phase, .48, .675);
  }
  hand.lerp(end, close);
  hand.z = start + h.handShift;
  // Receive the No. 4 behind the swivel, then let the arm unfold
  // into the same forward position as its fitted fingers.
  const receive = fit.swivel ?? fit.grip;
  h.foreEndSlide = (receive - stock.support) * .001;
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
  // Roll onto the right shoulder to let the left cuff clear the
  // cheek. Spread the whole movement over the handover, including
  // its slow ends. A shorter roll sends the head up in one frame.
  if (carry) {
    const arch = Math.pow(Math.max(0, lift), .72);
    if (arch) {
      const gaze = wquat(b.Head);
      const world = wquat(h.object);
      guard.touch(b.spine_03);
      rotWorld(b.spine_03, Q().setFromAxisAngle(it(X, world), (rising ? -.72 : -.615) * arch));
      rotWorld(b.spine_03, Q().setFromAxisAngle(it(Z, world), (rising ? .585 : .437) * arch));
      guard.touch(b.neck_01);
      const tuck = rising ? .24 * MathUtils.smoothstep(phase, .48, .66) : .59;
      rotWorld(b.neck_01, Q().setFromAxisAngle(it(X, world), -tuck * arch));
      // Keep looking ahead while the shoulder drops. Passing the
      // chest rotation into the gaze produces a sharp head snap.
      guard.touch(b.Head);
      setWorldQuat(b.Head, gaze);
    }
  }
  const follow = carry && rising ? MathUtils.smoothstep(phase, .276, .446) *
    (1 - MathUtils.smoothstep(phase, .59, .73)) : 0;
  const begin = closeIn ? .012 : follow ? .276 : .60;
  if (rifle && phase > begin) {
    // Interrupting a crawl can leave the shoulder further behind the
    // breech. Slide the gun back with the hand before the elbow locks.
    const pull = wpos(b.upperarm_r).applyMatrix4(pose.clone().invert()).sub(hand);
    const extra = Math.min((closeIn ? .26 : .14) * lift, pull.length() - .47);
    if (extra > 0) {
      pull.setLength(extra * Math.max(follow, MathUtils.smoothstep(phase, closeIn ? .012 : .60, closeIn ? .18 : .76)));
      const shift = new Matrix4().makeTranslation(pull);
      pose.multiply(shift);
      shown.multiply(shift);
    }
  }
  if (closeIn) {
    // A moving crawl can put the support wrist almost at the cheek
    // as it passes the trigger cuff. Carry the rifle clear of the
    // head along a reach measured from the moving right shoulder.
    const reach = MathUtils.smoothstep(phase, .11, .38) *
      (1 - MathUtils.smoothstep(phase, .525, .76));
    if (reach) {
      const world = wquat(h.object);
      const target = it(V(.083, .119, .504), world).add(wpos(b.upperarm_r));
      const delta = target.sub(hand.clone().applyMatrix4(pose));
      const shift = delta.applyQuaternion(world.invert()).multiplyScalar(.94 * reach);
      shown.premultiply(new Matrix4().makeTranslation(shift));
      pose.copy(h.object.matrixWorld).multiply(shown);
    }
  }
  if (carry && rising && phase > .26 && phase < .77) {
    const peel = MathUtils.smoothstep(phase, .26, .44) * (1 - MathUtils.smoothstep(phase, .55, .77));
    // On rising, turn the wood with the carrying hand while the
    // other wrist peels away. Keep the stock outboard of the cheek.
    const turn = Q().setFromAxisAngle(Y, -.228 * peel);
    const shift = V(-.023, 0, .012).multiplyScalar(peel);
    shift.add(hand).sub(hand.clone().applyQuaternion(turn));
    shown.multiply(new Matrix4().makeRotationFromQuaternion(turn).setPosition(shift));
    pose.copy(h.object.matrixWorld).multiply(shown);
  }
  // Once the other hand has the weight, pass below the sling swivel.
  // Do this after the shoulder solve so the rifle's path stays unchanged.
  if (carry) {
    const handle = MathUtils.smoothstep(phase, .54, .72) * (1 - MathUtils.smoothstep(phase, .824, .956));
    hand.x -= .024 * handle;
    hand.y -= .045 * handle;
  }
  const support = V(...stock.forearm).addScaledVector(Z, receive).multiplyScalar(.001);
  support.x += (h._driverRig ? .031 : .012) * lift;
  if (closeIn && phase > .61) {
    // On an interrupted crawl the support shoulder can trail the gun
    // by the length of a hand. Take up excess reach with the clavicle
    // and a shorter forward arc. Leave enough room for the butt to
    // pass the opposite sleeve before settling into its pocket.
    const arm = wpos(b.upperarm_l), elbow = wpos(b.lowerarm_l);
    const span = arm.distanceTo(elbow) + elbow.distanceTo(wpos(b.hand_l));
    const excess = arm.distanceTo(support.clone().applyMatrix4(pose)) - span - .042;
    if (excess > 0) {
      const arc = .79 * lift * phase ** 8;
      const reach = Math.min(arc, excess) * (1 - MathUtils.smoothstep(phase, .963, 1));
      guard.touch(b.clavicle_l);
      rotWorld(b.clavicle_l, Q().setFromAxisAngle(it(Y, wquat(h.object)), -2.85 * reach));
      shown.elements[14] -= Math.min(.049, reach);
      pose.copy(h.object.matrixWorld).multiply(shown);
    }
  }
  if (fit.swivel && phase > .50) {
    // The shoulder can lag the stock at the end of a crawl. Use
    // only the spare reach so the butt stays clear of the jacket.
    const arm = wpos(b.upperarm_l), elbow = wpos(b.lowerarm_l);
    const span = arm.distanceTo(elbow) + elbow.distanceTo(wpos(b.hand_l));
    const spare = span - arm.distanceTo(support.clone().applyMatrix4(pose)) - .025;
    const reach = Math.min(Math.max(0, spare), (fit.grip - receive) * .001)
      * MathUtils.smoothstep(phase, .50, .93);
    support.z += reach;
    h.foreEndSlide += reach;
  }
  // Reach sooner with the opening palm. On a direct rise the rifle
  // moves away quickly while the hand is still passing the other wrist.
  // Release the last span of that reach into the rise.
  // Keep steering around the muzzle while a moving crawl blends out.
  // Dropping the previous correction on frame one interrupts the stroke.
  if (closeIn && phase < .33) freePalm(h, guard, pose, 1 - MathUtils.smoothstep(phase, .24, .33));
  const liftIn = MathUtils.smoothstep(phase, carry ? .058 : .10, carry ? .622 : .63);
  const delay = carry && rising ? .148 * MathUtils.smoothstep(phase, .04, .245)
    * (1 - MathUtils.smoothstep(phase, .247, .379)) : 0;
  for (const s of ['r', 'l']) {
    const arm = b['upperarm_' + s], fore = b['lowerarm_' + s], wrist = b['hand_' + s];
    for (const bone of [arm, fore, wrist]) guard.touch(bone);
    const target = (s === 'r' ? hand : support).applyMatrix4(pose);
    const aim = s === 'r' ? target : wpos(wrist).lerp(target, liftIn + delay);
    const pole = wpos(fore).addScaledVector(it(X, wquat(h.object)), (s === 'r' ? -.28 : .19) * lift);
    if (s === 'l' && closeIn) {
      const arc = MathUtils.smoothstep(phase, .11, .34) * (1 - MathUtils.smoothstep(phase, .55, .77));
      const world = wquat(h.object);
      pole.addScaledVector(it(Z, world), .18 * arc);
      // Approach below the carrying hand, including when a crawl
      // starts the transfer with the palm trailing the shoulder.
      const under = MathUtils.smoothstep(phase, .153, .301) * (1 - MathUtils.smoothstep(phase, .344, .445));
      if (under) {
        aim.addScaledVector(it(X, world), .019 * under);
        aim.addScaledVector(it(Y, Q().setFromRotationMatrix(pose).normalize()), -.084 * under);
      }
    }
    if (s === 'l' && carry && rising) {
      // Let the elbow lead the open palm away from the chest. In the
      // direct rise the shoulder has started to lift while the right
      // hand is still carrying the rifle across the body.
      const reach = MathUtils.smoothstep(phase, .012, .272) * (1 - MathUtils.smoothstep(phase, .358, .631));
      const clear = MathUtils.smoothstep(phase, .185, .308) * (1 - MathUtils.smoothstep(phase, .365, .565));
      const world = wquat(h.object);
      // Leave the opposite cuff before relaxing the left wrist.
      const out = .087 + .007 * (1 - MathUtils.smoothstep(phase, .256, .315));
      aim.addScaledVector(V(out, -.101, .053).applyQuaternion(world), clear);
      pole.addScaledVector(it(Z, world), .38 * reach);
    }
    if (s === 'l' && carry) {
      // Lead with the elbow as the palm slides along the wood. The
      // wrist otherwise has to fold back across the end of the cuff.
      const across = MathUtils.smoothstep(phase, .23, .392) *
        (1 - MathUtils.smoothstep(phase, .49, .615));
      pole.addScaledVector(it(Y, wquat(h.object)), .325 * across);
      if (closeIn) {
        // Turn the elbow about the shoulder-to-wrist line so the
        // fingertips need not fold sideways to get around the swivel.
        const root = wpos(arm);
        pole.sub(root).applyAxisAngle(aim.clone().sub(root).normalize(), .56 * lift).add(root);
      }
    }
    if (s === 'r' && (rifle || rising)) {
      const q = Q().setFromRotationMatrix(pose);
      pole.addScaledVector(V(-.14, -.16, 0).applyQuaternion(q), lift);
      if (carry && rising) {
        // Bring the carrying elbow in under the wrist before the left
        // hand lets go, so the opposite thumb clears this sleeve.
        const tuck = MathUtils.smoothstep(phase, .26, .44) *
          (1 - MathUtils.smoothstep(phase, .54, .715));
        pole.addScaledVector(it(X, wquat(h.object)), .242 * tuck);
      }
    }
    if (h._lowKnee && s === 'r') {
      // Guide the right elbow outside the heel, then return it to
      // the authored pole as the trigger hand closes.
      const out = V(-.58, -.22, .04).applyQuaternion(Q().setFromRotationMatrix(pose));
      pole.addScaledVector(out, MathUtils.smoothstep(phase, .62, .91) * (1 - MathUtils.smoothstep(phase, .96, 1)));
    }
    // Aim can interrupt the drop before the right elbow reaches
    // the ground. Keep its last pole and palm roll in actor space
    // until the fore-end clears the shoulder.
    let last;
    if (s === 'r' && carry && h._ho?.interrupted && h._carryIn) {
      const f = 1 - MathUtils.smoothstep(phase, 0, .364);
      if (f) {
        const { elbow, roll, remaining } = h._carryIn;
        pole.lerp(elbow.clone().applyMatrix4(h.object.matrixWorld), f);
        const root = wquat(h.object);
        last = wquat(wrist).slerp(root.clone().multiply(roll), Math.min(1, f / remaining));
        roll.copy(root.invert()).multiply(last);
        h._carryIn.remaining = f;
      }
    }
    twoBoneIKPole(arm, fore, wrist, aim, pole, last);
  }
  if (carry) releasePalm(h, guard, pose, phase);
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
    // Slide inside the sleeve on the way in. Release the butt forward
    // before the elbow rolls over. The cover pose keeps its wider swing.
    const proneRifle = rifle && !h._lowKnee;
    const release = Math.sqrt(lift) * p ** 16;
    m[12] -= (proneRifle ? .025 : .125) * release;
    if (proneRifle) {
      // Free the butt before it passes the cheek. Rotate around the
      // swivel so the carrying hand needn't lunge further out to the side.
      if (h.stockTuck) {
        const pivot = carryWrist(h, true).applyMatrix4(shown);
        const undo = closeCarry(h.stockTuck * lift * (1 - p)).invert();
        const delta = pivot.clone().sub(pivot.applyQuaternion(undo));
        shown.premultiply(new Matrix4().makeRotationFromQuaternion(undo).setPosition(delta));
      }
      if (direction > 0) m[12] += .065 * lift * p ** 8;
      else m[14] += .225 * release * p ** 64;
    }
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
  if (h.weaponName === 'harpoon_gun') {
    // Pass above and forward of the shoulder. Taking the stock wide
    // around the hip puts the wrist behind the extended elbow.
    m[12] -= .25 * lift;
    m[13] += .21 * lift;
    m[14] += .105 * lift;
  } else {
    m[12] -= .39 * lift;
    m[14] -= .135 * lift;
  }
  if (rifle && h._wKey === 'pg:r') {
    // As his torso drops, carry the fore-end forward. Trailing the
    // shoulder here leaves the knuckles pointing back at the elbow.
    const turn = lift * step(t, 0, .61);
    m[13] += .09 * turn;
    m[14] += .252 * turn;
  }
  if (!rifle) {
    const roll = step(grasp, .065, .83) * (1 - step(t, .05, .76));
    // The harpoon already presents its round fore-end to the hand.
    // Rolling as for the Thompson puts the tube through the forearm.
    if (h.weaponName !== 'harpoon_gun') {
      shown.multiply(new Matrix4().makeRotationZ((h.info.id === 'driver_burns' ? -3.22 : -2.87) * roll));
    }
    back += .096 * grasp * (1 - step(grasp, .5, .88));
    const away = roll * step(grasp, .64, 1);
    m[12] -= .06 * away;
    // The unladen Driver has a shallower seat and a hip bag.
    m[14] -= (h.info.id === 'driver_burns' ? .18 : .095) * away;
  }
  // Leave the thumb and middle fingertips room as the wrist turns
  // around the upper outside corner of the Sniper's canvas pack.
  const edge = rifle ? .025 * step(grasp, .46, .76) * (1 - step(grasp, .88, 1)) : 0;
  const shift = V(-edge, 0, -back).applyQuaternion(wquat(h.bones.spine_03)).applyQuaternion(wquat(h.object).invert());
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
  // When the rifle settles back against the pack the opening thumb
  // passes just in front of the barrel. Leave clearance on release.
  const back = rifle && h._wKey === 'std' ? -.145 : -.171;
  const fan = rifle ? 1 - step(hold, .67, .935) : 0;
  const reach = V(-.121 - .063 * fan, 0, MathUtils.lerp(back, -.19, fan));
  goal.addScaledVector(it(reach, world), 4 * hold * (1 - hold));
  const out = rifle ? V(-.58, -.19, -.11)
    : h.weaponName === 'harpoon_gun' ? V(-.36, -.24, h._wKey === 'pg:r' ? -.24 : .11) : V(-.55, -.16, -.09);
  const pole = f.lerp(a.add(out.applyQuaternion(world)), Math.sqrt(grasp) * (1 - step(t, .11, .82)));

  if (rifle && h._wKey === 'pg:r') {
    // Hold the elbow out until the stock clears the chest. The source
    // animation plants it inboard before the wrist has turned over.
    const yaw = 4 * t * (1 - t) * step(t, .15, .555);
    pole.addScaledVector(it(V(-.25, .04, -.34), world), yaw);
  }
  // Steer the palm itself as well as the detailed knuckles. The
  // tactical mesh has no finger shader and can otherwise cross the bag.
  const frame = Q().setFromRotationMatrix(shown).premultiply(world);
  if (swivel) frame.multiply(Q().setFromRotationMatrix(swivel));
  const along = rifle ? V(.31, .19, .94) : V(.75, -.14, .66);
  const axis = wpos(b.middle_01_r).sub(w).normalize();
  const aligned = Q().setFromUnitVectors(axis, along.applyQuaternion(frame).normalize()).multiply(wquat(hand));
  const turn = !rifle && h._wKey === 'std' ? .4 : .86;
  const close = rifle ? step(hold, .14, .705) : step(hold, .54, .93);
  const angle = turn * close * (1 - step(t, .02, .56));
  twoBoneIKPole(arm, elbow, hand, goal, pole, wquat(hand).slerp(aligned, angle));
  // Stay with the swivel until the elbow has passed the hip. Earlier
  // the source wrist and stock are almost a half-turn apart, so a
  // blend can change direction mid-flight on the tactical skeleton.
  if (rifle) {
    receiveStock(b, frame, hold, 1 - step(t, .55, 1), true);
    // Turn the heel of the palm under the fore-end as the elbow
    // comes forward. Pivot at the swivel so the grip stays seated.
    const tuck = step(t, .12, .71) * (1 - step(t, .82, 1));
    if (h._wKey === 'pg:r' && tuck) {
      const across = it(V(1, -1, 0).normalize(), frame);
      rotWorld(hand, Q().setFromAxisAngle(across, .67 * tuck));
    }
  }
  if (rifle && h._wKey === 'pg:r') {
    const hold = h._carryIn || (h._carryIn = { elbow: V(), roll: Q() });
    h.object.worldToLocal(elbow.getWorldPosition(hold.elbow));
    hold.remaining = 1;
    hold.roll.copy(world).invert().multiply(wquat(hand));
  }
  h.swivelGrip = swivel;
  h.handShift = 0;
  h.stockPhase = 0;
}

// Let the muzzle move away from the outstretched left hand while the
// driver drags the receiver through the return half of a stride.
export function driverRoll(h, frame) {
  const wrist = h.object.worldToLocal(wpos(h.bones.hand_r));
  const pull = 1 - MathUtils.smoothstep(wrist.z, .8, .915);
  return frame.setFromEuler(new Euler(.014 + .05 * pull, 1.36 - .025 * pull, -1.75 - .18 * pull, 'YXZ'));
}

// Lay the Thompson on its side, indexed on the forward grip. Apply
// this after weaponHandover has saved its path. Changing the source
// roll there makes the drum take the other arc through the sleeve.
export function levelDriver(h) {
  const w = h.weapon, guard = h._proneGuard;
  if (!guard || h.weaponName !== 'thompson' || !w?.visible) return;
  if (h._wKey !== 'pg:r' && !(h._wKey === 'pg:l' && h.stockPhase != null)) return;
  const step = MathUtils.smoothstep;
  let k = 0;
  for (const [a, clip] of h._acts) {
    if (a.enabled && a.isScheduled() && /^(crawl|crawl_idle|prone_turn_[lr])$/.test(clip)) k += a.getEffectiveWeight();
  }
  k = step(k, .24, 1);
  if (h.stockPhase != null) {
    if (h._ho.pick) k *= step(h._ho.t, .33, .39);
    else if (!h._lowKnee && h._clipName !== 'get_up') {
      // The slide starts quadratically. Let the carry roll unwind at
      // a steady rate while the fore-end changes hands.
      k = Math.max(0, 1 - Math.sqrt(h.stockPhase) / .75) ** 2;
    }
  }
  if (!k) return;

  const b = h.bones, world = wquat(h.object);
  const grip = carryWrist(h, false);
  if (h.stockPhase != null) grip.z += h.handShift;
  const frame = wquat(w), point = wpos(w).add(it(grip, frame));
  const to = driverRoll(h, Q()).premultiply(world);
  const turn = frame.slerp(to, k);
  // Let the forearm rise under the rolled stock. Allow extra height
  // for the drum during the turn, following the actual wrist travel.
  const hand = wpos(b.hand_r), elbow = wpos(b.lowerarm_r);
  const rise = it(Y, world).multiplyScalar(k * (.059 + .19 * (1 - k)));
  const stride = 1 - step(h.object.worldToLocal(hand.clone()).z, .8, .91);
  rise.addScaledVector(it(X, world), -.046 * stride * k);
  for (const part of [b.upperarm_r, b.lowerarm_r, b.hand_r, w]) guard.touch(part);
  twoBoneIKPole(b.upperarm_r, b.lowerarm_r, b.hand_r, hand.clone().add(rise), elbow);
  const centre = point.sub(it(grip, turn)).add(wpos(b.hand_r).sub(hand));
  const transform = new Matrix4().compose(centre, turn, V(1, 1, 1));
  transform.premultiply(w.parent.matrixWorld.clone().invert()).decompose(w.position, w.quaternion, w.scale);
  w.updateMatrixWorld(true);
}
