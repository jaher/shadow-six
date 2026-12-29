// Commands, shot timing and the bore direction belong to the game. The
// No. 4 and harpoon models have very different stocks. Solve each shoulder
// pocket and cheek weld from the armature in the current animation frame.
import { Vector3, Quaternion, Matrix4, Euler, MathUtils } from 'three';
import { wpos, wquat, setWorldQuat, rotWorld, twoBoneIKPole, handQuat } from './ca_ik.js';

const vec = (...args) => new Vector3(...args);
const { clamp, degToRad, radToDeg, smoothstep } = MathUtils;
const X = vec(1, 0, 0), Y = vec(0, 1, 0), Z = vec(0, 0, 1);
const identity = new Quaternion();

// Wrist and palm landmarks in mm, shared with the close finger poses.
// The near scope has its axis 95 mm above the trigger, 10 mm above
// the smaller tactical scope. The socket on the GLB stays put.
export const STOCK = {
  no4_sniper: {
    trigger: [-54, -16, -91], forearm: [54, -57, -77], support: 339, sight: [.095, -.198],
    blade: 25, depth: .128, lift: -.008, room: .134, yaw: -12, roll: 22,
  },
  thompson: {
    trigger: [-43, -55, -90], forearm: [74, -68, -99], support: 240, sight: [.080, -.221],
    blade: 11, depth: .130, lift: .017, room: .109, yaw: -20, roll: 34,
  },
  harpoon_gun: {
    trigger: [-36, -42, -82], forearm: [48, -47, -77], support: 305, sight: [.103, -.096],
    blade: 21, depth: .131, lift: .023, room: .137, yaw: -14, roll: 20,
  },
};

// Only the Driver has a measured Thompson draw. Keep the generic
// placement for other characters holding an unfamiliar weapon.
export function stockFor(h) {
  if (h.weaponName === 'thompson' && !h._driverRig) return null;
  return STOCK[h.weaponName];
}

export function shoulderLandmarks(sk, eye) {
  const inverse = name => sk.boneInverses[sk.bones.findIndex(b => b.name === name)];
  const basis = name => new Quaternion().setFromRotationMatrix(inverse(name)).normalize();
  const joint = name => vec().setFromMatrixPosition(inverse(name).clone().invert());
  const axis = side => {
    const elbow = joint('lowerarm_' + side);
    const arm = elbow.clone().sub(joint('upperarm_' + side));
    const bend = arm.cross(joint('hand_' + side).sub(elbow)).normalize();
    return [bend.clone().applyQuaternion(basis('upperarm_' + side)),
      bend.applyQuaternion(basis('lowerarm_' + side))];
  };
  return {
    hinge: { l: axis('l'), r: axis('r') },
    head: basis('Head').invert(), neck: basis('neck_01').invert(), back: basis('spine_03'),
    eye: eye.clone().sub(joint('Head')),
    stem: joint('Head').sub(joint('neck_01')),
  };
}

// The two-bone solve positions the elbow but leaves both sleeves free to
// spin around their own axes. Align the bind-pose hinge on each side of
// that joint with the actual plane of the arm. Cancel each twist at the
// next joint so the wrist position and pressure grip stay exactly put.
function twist(axis, from, to) {
  const sin = vec().crossVectors(from, to).dot(axis);
  return new Quaternion().setFromAxisAngle(axis, Math.atan2(sin, from.dot(to)));
}

export function hingeArms(h) {
  for (const side of ['r', 'l']) {
    const b = h.bones;
    const arm = b['upperarm_' + side], fore = b['lowerarm_' + side], hand = b['hand_' + side];
    const [a, f] = h._shoulder.hinge[side];
    const u = fore.position.clone().normalize(), v = hand.position.clone().normalize();
    const n = vec().crossVectors(u, v.clone().applyQuaternion(fore.quaternion));
    if (n.lengthSq() < 1e-6) continue;
    const up = twist(u, a, n);
    n.applyQuaternion(fore.quaternion.clone().invert());
    const low = twist(v, f, n);
    arm.quaternion.multiply(up);
    fore.quaternion.premultiply(up.invert()).multiply(low);
    hand.quaternion.premultiply(low.invert());
    arm.updateMatrixWorld(true);
  }
}

// Respect an already turned chest. Applying a fixed second turn to an
// authored aiming pose sent the butt through to the opposite clavicle.
function shoulders(h, stock, bore) {
  const b = h.bones;
  const left = wpos(b.upperarm_l).sub(wpos(b.upperarm_r)).normalize();
  const look = left.clone().cross(wpos(b.neck_01).sub(wpos(b.spine_03))).normalize();
  const up = look.clone().cross(left);
  const frame = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(left, up, look));
  const cant = new Quaternion().setFromEuler(new Euler(.4, -degToRad(stock.blade), 0, 'YXZ'));
  const delta = bore.clone().multiply(cant).multiply(frame.invert());
  const angle = delta.angleTo(identity);
  h.blade = radToDeg(angle);
  // Leave about two degrees of natural breathing and recoil. A soft
  // limit keeps the first derivative continuous as the chest settles.
  const third = identity.clone().slerp(delta, (1 - .035 / Math.hypot(.035, angle)) / 3);
  for (const bone of [b.spine_01, b.spine_02, b.spine_03]) rotWorld(bone, third);
}

function cheek(h, stock, bore) {
  const { bones: b, weapon: w, _shoulder: bind } = h;
  const target = w.localToWorld(vec(0, ...stock.sight));
  const span = target.clone().sub(wpos(b.neck_01));
  const yaw = bore.clone().multiply(new Quaternion().setFromAxisAngle(Y, degToRad(stock.yaw)));
  const roll = new Quaternion().setFromAxisAngle(Z, degToRad(stock.roll));

  // Choose the forward-facing pitch that reaches the sight without
  // shortening the neck. In the yaw frame |k − Rx(pitch)e|² = |stem|².
  // Expanding the dot product gives a cos(pitch) + b sin(pitch) = d.
  const e = bind.eye.clone().applyQuaternion(roll);
  const k = span.clone().applyQuaternion(yaw.clone().invert());
  const a = e.y * k.y + e.z * k.z, b1 = e.y * k.z - e.z * k.y;
  const d = (e.lengthSq() + k.lengthSq() - bind.stem.lengthSq()) * .5 - e.x * k.x;
  const pitch = Math.atan2(b1, a) + Math.acos(clamp(d / Math.max(.00001, Math.hypot(a, b1)), -1, 1));
  const face = yaw.multiply(new Quaternion().setFromAxisAngle(X, clamp(pitch, -.12, .56))).multiply(roll);

  // Share twist with the chest, then swing the stem towards the solved
  // head pivot. Twisting only the Head joint pinched the underside of the jaw.
  const aim = span.sub(bind.eye.clone().applyQuaternion(face)).normalize();
  const neck = wquat(b.spine_03).multiply(bind.back).slerp(face, .56);
  const axis = bind.stem.clone().normalize().applyQuaternion(neck);
  const swing = new Quaternion().setFromUnitVectors(axis, aim);
  setWorldQuat(b.neck_01, swing.multiply(neck).multiply(bind.neck));
  setWorldQuat(b.Head, face.multiply(bind.head));
  const pupil = h._eyeInHead.clone().applyMatrix4(b.Head.matrixWorld);
  h.eyeErr = pupil.distanceTo(target);
  const scope = w.userData.sockets.scope;
  if (scope) h.eyeToSight = pupil.distanceTo(w.localToWorld(vec(0, scope.position.y, scope.position.z - .14)));
}


// The optical axis sits above the bore. Account for parallax at the
// actual target range and keep the last correction through recoil.
export function sightLine(h, origin, bore) {
  if (h.weaponName !== 'no4_sniper') return false;
  if (h.scopeMark) {
    const local = h.scopeMark.clone().sub(origin).applyQuaternion(bore.clone().invert());
    const yaw = Math.atan2(local.x, local.z);
    const pitch = Math.atan2(local.y - .028, Math.hypot(local.x, local.z));
    const stable = 1 - smoothstep(Math.abs(yaw), .045, .145);
    const turn = h.scopeTurn ||= new Quaternion();
    turn.setFromEuler(new Euler(-clamp(pitch, -.07, .07) * stable, yaw * stable, 0, 'YXZ'));
  }
  if (!h.scopeTurn) return false;
  bore.multiply(h.scopeTurn);
  return true;
}

export function mountStock(h, stock, bore, gl0, zMin) {
  const { weapon: w, bones: b } = h;
  const s = w.userData.sockets;
  const axis = wquat(h.object), up = Y.clone().applyQuaternion(axis);
  const forward = Z.clone().applyQuaternion(axis), left = X.clone().applyQuaternion(axis);
  const x = X.clone().applyQuaternion(bore), y = Y.clone().applyQuaternion(bore), z = Z.clone().applyQuaternion(bore);
  shoulders(h, stock, bore);
  const rifle = stock === STOCK.no4_sniper;
  // Let the support shoulder follow the fore-end forward. Leave room
  // to tuck the elbow below the stock without a straight-arm lock.
  if (rifle) rotWorld(b.clavicle_l, new Quaternion().setFromAxisAngle(y, -.435));
  else if (stock === STOCK.thompson) rotWorld(b.clavicle_l, new Quaternion().setFromAxisAngle(y, -.49));
  const pocket = wpos(b.upperarm_r).lerp(wpos(b.clavicle_r), .09)
    .addScaledVector(z, stock.depth).addScaledVector(y, stock.lift - .005);
  if (h._driverRig) {
    // The SMG recoil compresses the coat below the pocket. Carry the
    // butt with that motion over the mixer's attack and release.
    for (const [action, clip] of h._acts) {
      const padding = clip === 'shoot' ? .009 : clip === 'reload' && h.info.id === 'driver_burns' ? .004 : 0;
      if (padding && action.enabled && action.isScheduled()) {
        pocket.addScaledVector(z, padding * action.getEffectiveWeight());
      }
    }
  }
  // Allow the shooting shoulder to recoil without driving the receiver
  // into the neck or hood. Positive x is the soldier's left.
  const span = wpos(b.neck_01).sub(pocket);
  const room = span.dot(x);
  pocket.addScaledVector(x, .8 * (room - stock.room));
  if (stock === STOCK.no4_sniper) {
    // The 40 mm butt plate bears on the high seam of the field jacket.
    // Carry it out as the ribs roll under the gun in a reload, and back
    // in as the clavicle lifts. Calibrated on the skinned shoulder seam.
    const ribs = span.setFromMatrixPosition(b.spine_02.matrixWorld).sub(pocket).dot(x);
    const rise = span.setFromMatrixPosition(b.clavicle_r.matrixWorld).sub(pocket).dot(y);
    pocket.addScaledVector(x, clamp(.5 * ribs - .38 * rise - .090, -.012, .007));
  }
  h.buttLift = stock.lift;
  const scale = w.scale.x || 1;
  const origin = pocket.clone().sub(s.butt.position.clone().multiplyScalar(scale).applyQuaternion(bore));

  if (sightLine(h, origin, bore)) {
    x.copy(X).applyQuaternion(bore);
    y.copy(Y).applyQuaternion(bore);
    z.copy(Z).applyQuaternion(bore);
    origin.copy(pocket).sub(s.butt.position.clone().multiplyScalar(scale).applyQuaternion(bore));
  }

  // Project a sphere of radius arm length onto the fore-end. The elbow
  // reserve prevents a straight-arm lock. A continuous
  // solution also removes the old ten-millimetre jumps between holds.
  const wrist = vec(...stock.forearm).multiplyScalar(.001);
  const shoulder = wpos(b.upperarm_l), elbow = wpos(b.lowerarm_l);
  const radius = (shoulder.distanceTo(elbow) + elbow.distanceTo(wpos(b.hand_l)) - (rifle ? .063 : .015)) / scale;
  const p = shoulder.sub(origin).applyQuaternion(bore.clone().invert()).divideScalar(scale).sub(wrist);
  const reach = p.z + Math.sqrt(Math.max(0, radius * radius - p.x * p.x - p.y * p.y));
  h.gripZ = clamp(reach, zMin, gl0.z);
  wrist.z += h.gripZ;
  h.foreEndSlide = h.gripZ - stock.support * .001;
  s.grip_l.position.set(gl0.x, gl0.y, h.gripZ);
  if (w.parent !== b.spine_03) b.spine_03.add(w);
  const pose = new Matrix4().compose(origin, bore, vec(scale, scale, scale));
  pose.premultiply(b.spine_03.matrixWorld.clone().invert()).decompose(w.position, w.quaternion, w.scale);
  w.updateMatrixWorld(true);
  cheek(h, stock, bore);

  const rq = handQuat(b, 'r', 1, z.clone().multiplyScalar(.55).addScaledVector(y, -.8), x);
  const rp = pocket.clone().addScaledVector(left, -.45).addScaledVector(up, rifle ? -.145 : -.3).addScaledVector(forward, -.1);
  const trigger = w.localToWorld(vec(...stock.trigger).multiplyScalar(.001));
  h.ikErrR = twoBoneIKPole(b.upperarm_r, b.lowerarm_r, b.hand_r, trigger, rp, rq);
  const grip = w.localToWorld(vec(gl0.x, gl0.y - .012, h.gripZ));
  const lq = handQuat(b, 'l', 1, z.clone().multiplyScalar(.7).addScaledVector(x, -.7), y);
  const lp = rifle ? grip.clone().addScaledVector(y, -.65).addScaledVector(x, -.095).addScaledVector(z, -.14) :
    (h._aimClip || h._animName) === 'kneel_shoot' ? wpos(b.calf_l).addScaledVector(up, -.3) :
    grip.clone().addScaledVector(up, -.6).addScaledVector(left, .25).addScaledVector(forward, -.25);
  h.ikError = twoBoneIKPole(b.upperarm_l, b.lowerarm_l, b.hand_l, w.localToWorld(wrist), lp, lq);
  if (rifle) hingeArms(h);
  h._gripLW = grip;
  h._twoHand = true;
}
