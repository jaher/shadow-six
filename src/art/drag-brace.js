/**
 * Two-person ground tow. The grab starts on the near shin or over a side-on pack. Once raised, the
 * load hangs from the outer sleeves. Keep the carrier low enough to reach those surfaces as he steps
 * backwards. Runs after the loaded man's gait and sway, before the final world-matrix refresh.
 */
import { Matrix4, Quaternion, Vector3 } from 'three';
import { handQuat, setWorldQuat, twoBoneIKPole } from './characters/commandos_a/ca_ik.js';
import { skinnedMinY, visitSkin } from './characters/skin-min.js';
import { dominantJoint } from './body-kit.js';
import { GAIT } from './carry-gait.js';
import { spreadFingers } from './raft-grip.js';
import { seatBoots } from './transport-pose.js';

const v = () => new Vector3();
const origin = v(), forward = v(), left = v(), up = new Vector3(0, 1, 0);
const target = v(), guide = v(), pole = v(), point = v(), palm = v(), fingers = v();
const yaw = new Quaternion(), q = new Quaternion(), rotation = new Quaternion();
const clamp = (t, a, b) => Math.max(a, Math.min(b, t));
function ramp(t, a, b) {
  const x = clamp((t - a) / (b - a), 0, 1);
  return x * x * (3 - 2 * x);
}
const pulse = (t, a, b, c, d) => ramp(t, a, b) * (1 - ramp(t, c, d));
function local(out, x, y, z) {
  out.copy(origin).addScaledVector(left, x).addScaledVector(forward, z);
  out.y += y;
  return out;
}

const bootFrame = new WeakMap();
function step(bones, skeleton, side, sign, gait, weight, stride, ground, guard, release, brace, stepBack, rise) {
  const hip = bones['thigh_' + side], knee = bones['calf_' + side], ankle = bones['foot_' + side];
  guard?.touch(hip); guard?.touch(knee); guard?.touch(ankle);
  ankle.getWorldPosition(target);
  if (brace) target.addScaledVector(forward, -.142 * brace);
  const width = sign * point.subVectors(target, origin).dot(left);
  target.addScaledVector(left, sign * Math.max(0, .328 - width) * weight);

  // First half planted, second half recovering. Advance the sole exactly as far as the root retreats
  // during stance. In idle the left foot leads. The heel and toe both share the authored boot angle.
  let bind = bootFrame.get(ankle);
  if (!bind) {
    const frame = skeleton.boneInverses[skeleton.bones.indexOf(ankle)].clone().invert();
    bind = new Quaternion().setFromRotationMatrix(new Matrix4().extractRotation(frame)).normalize();
    bootFrame.set(ankle, bind);
  }
  const l = side === 'l', speed = ramp(gait?.v || 0, 0, .5);
  const phase = ((gait?.phase || 0) + (l ? 0 : .5)) % 1;
  const travel = GAIT.drag.cycle * (phase - .25 - ramp(phase, .5, 1));
  const lift = phase > .5 ? Math.sin(phase * 2 * Math.PI) ** 2 : 0;
  local(point, sign * .318, .078 * (1 + speed * lift), -.198 + speed * travel + .17 * sign * (1 - speed));
  // Take one short step under the weight. Leave the opposite boot
  // planted until this one comes down, then recover the trailing foot.
  const settle = release ? ramp(release, l ? .344 : .644, l ? .622 : .922) : 0;
  if (settle) {
    point.lerp(local(guide, l ? .242 : -.209, .08, l ? .194 : -.275), settle);
    point.y += .063 * Math.sin(Math.PI * settle);
  }
  if (ground) point.y += clamp(ground(point.x, point.z) - origin.y, -.18, .18);
  target.lerp(point, stride);
  if (stepBack) target.addScaledVector(forward, stepBack);
  if (rise) target.y += rise;
  rotation.setFromAxisAngle(up, .31 * sign).multiply(yaw).multiply(bind);
  ankle.getWorldQuaternion(q).slerp(rotation, stride);

  // Bend the knees on the outside of the carried forearms. The trailing knee is still low at pickup.
  local(point, l ? .85 : -.59, l ? -.135 : .04, l ? .333 : .18);
  point.lerp(local(guide, l ? .86 : -.708, l ? -.012 : .15, .31), stride);
  knee.getWorldPosition(pole).lerp(point, weight);
  twoBoneIKPole(hip, knee, ankle, target, pole, q);
}

// Reuse the sole sampler in a frame whose Y axis is the common normal of sleeve and curled fingers.
// Build the two patches on the near mesh once. Using a stable reference through LOD changes matters
// here: the simplified fingertips can be more than a centimetre inside the close ones.
const patches = new WeakMap(), plane = new Matrix4(), normal = v();
function contactSets(mesh) {
  let lists = patches.get(mesh.geometry);
  if (!lists) {
    // Only the joints that actually touch cloth. Identifying every belt item by welding
    // both full-resolution bodies delayed the first reach by a frame or more.
    const { skinIndex, skinWeight } = mesh.geometry.attributes;
    const tags = mesh.skeleton.bones.map(({ name }) => {
      if (/^calf_[lr]$/.test(name)) return 'shin' + name.at(-1);
      if (/^upperarm_[lr]$/.test(name)) return 'arm' + name.at(-1);
      if (/^(hand|index|thumb|ring|middle|pinky)_.*[lr]$/.test(name)) return 'hand' + name.at(-1);
    });
    lists = { shinl: [], shinr: [], arml: [], armr: [], handl: [], handr: [] };
    for (let i = 0; i < skinIndex.count; i++) {
      const tag = tags[dominantJoint(skinIndex, skinWeight, i)];
      if (tag) lists[tag].push(i);
    }
    patches.set(mesh.geometry, lists);
  }
  return lists;
}
function boundary(mesh, key, sign) {
  const lists = contactSets(mesh);
  if (!lists[key].length) return NaN;
  plane.set(1, 0, 0, 0, sign * normal.x, sign * normal.y, sign * normal.z, 0, 0, 0, 1, 0, 0, 0, 0, 1);
  return skinnedMinY(mesh, { list: lists[key], frame: plane, compact: true });
}

function tilt(bone, axis, angle, guard) {
  if (!bone || !angle) return;
  guard?.touch(bone);
  q.setFromAxisAngle(axis, angle).multiply(bone.getWorldQuaternion(rotation));
  setWorldQuat(bone, q);
}

function takeShin(load, side, sign, k) {
  const start = load._tp?.cap?.feet?.[side];
  if (start) {
    const bones = load.real.inner.bones;
    const shin = ramp(k, .184, .366);
    bones['foot_' + start.leg].getWorldPosition(point);
    point.lerp(bones['calf_' + start.leg].getWorldPosition(guide), .285 + .396 * shin);
    point.addScaledVector(left, sign * .031).addScaledVector(forward, -.061);
    point.y += .239 + .044 * shin + (sign < 0 ? .023 + .017 * shin : 0);
    target.lerp(point, start.amt * pulse(k, .048, .17, .235, .456));
    // At a side approach the back, pack and sling pass under the right hand.
    target.y += (1 - start.amt) * (sign > 0 ? .026 : .107) * pulse(k, .114, .295, .433, .582);
    target.addScaledVector(forward, -.091 * (1 - start.amt) * pulse(k, .14, .286, .394, .603));
  }
  // A limp guard lies flatter than a teammate on his elbows. Follow
  // the shin up onto the thigh before reaching over the raised torso.
  const effort = load.unit?.downed ? 0 : start?.amt || 0;
  target.y += .155 * pulse(k, .235, .477, .574, .723);
  target.y -= .032 * effort * pulse(k, .115, .184, .26, .31);
  if (sign > 0) {
    const t = effort * pulse(k, .277, .382, .487, .619);
    target.addScaledVector(forward, .088 * t);
    target.y -= .099 * t;
  }
}

function letGo(k, sign, wounded) {
  // Do not chase a rolling shoulder through the carrier's own face. Stay outside the chest.
  guide.sub(origin);
  const t = ramp(k, .043, .312);
  guide.addScaledVector(left, sign * Math.max(0, .229 - sign * guide.dot(left)) * t);
  guide.addScaledVector(forward, -Math.max(0, guide.dot(forward) - .638) * t);
  guide.y -= Math.max(0, guide.y - .57) * t;
  guide.add(origin);
  const clear = wounded ? ramp(k, .06, .223) : 0;
  target.lerp(guide, (1 - ramp(k, .433, .656)) * (1 - clear));
  if (wounded) {
    // A living man rolls onto his front. Clear the upper sleeve before the pack comes over.
    const rise = pulse(k, 0, .118, .18, .365);
    target.y += .078 * rise + .077 * pulse(k, .406, .595, .68, .822);
    target.addScaledVector(forward, -.19 * pulse(k, .013, .154, .217, .41) - .14 * clear * (1 - ramp(k, .35, .58)));
    target.addScaledVector(left, sign * (.043 * rise + .032 * clear));
  } else if (sign < 0) {
    target.y += .027 * pulse(k, .24, .37, .436, .55);
  }
}

// A grip on a twisting coat has no single support plane. Bin the underside
// of the fingers into 15 mm squares in the palm frame, then find the nearest
// supporting fabric. A rounded contact patch lets the fingers curl either
// side of a seam instead of being propped up by the highest point of the pack.
const along = v(), across = v();
const cells = new Uint16Array(28 * 28), tips = new Float32Array(cells.length * 3);
let count, top;
function finger(x, y, z) {
  const i = Math.floor(x * 65 + 14), j = Math.floor(z * 65 + 14);
  if (i < 0 || i >= 28 || j < 0 || j >= 28) return;
  const index = i + j * 28;
  let n = cells[index];
  if (!n) {
    count += 3;
    n = cells[index] = count;
  } else if (tips[n - 2] < y) return;
  tips[n - 3] = x;
  tips[n - 2] = y;
  tips[n - 1] = z;
}
function cover(x, y, z) {
  if (x * x + z * z > .054 || y < top - .16 || y > .36) return;
  for (let j = 0; j < count; j += 3) {
    const a = x - tips[j], b = z - tips[j + 2];
    const delta = y - tips[j + 1] - 6 * (a * a + b * b);
    if (delta > top) top = delta;
  }
}
function restGrip(c, g, side) {
  count = 0;
  top = -.4;
  cells.fill(0);
  c.bones['middle_01_' + side].getWorldPosition(fingers);
  across.crossVectors(normal, forward).normalize();
  along.crossVectors(across, normal);
  plane.makeBasis(across, normal, along).setPosition(fingers).invert();
  const mesh = c.parts.LOD0;
  visitSkin(mesh, plane, contactSets(mesh)['hand' + side], finger);
  visitSkin(g.parts.LOD0, plane, null, cover);
  if (g._kit) for (const item of g._kit.extras) {
    if (item.visible && item.name.startsWith('Pack ')) visitSkin(item, plane, null, cover);
  }
  return top;
}

// Reach past the knee with the left arm. The right hand has to travel
// around the rolling boot first if starting at the feet.
function reachOver(k, l, foot) {
  const reach = pulse(k, .065 + .2 * foot, .19 + .19 * foot, .446, .638);
  target.addScaledVector(forward, (.093 - .085 * foot) * reach);
  target.y -= (foot ? .02 : .03) * pulse(k, .232, .35, .43, .608);
  if (l) {
    target.addScaledVector(left, -.1 * (1 - foot) * pulse(k, .075, .176, .355, .526));
    target.y += (1 - foot) * .045 * pulse(k, .08, .162, .235, .31);
  } else {
    target.addScaledVector(left, -.063 * foot * pulse(k, .19, .31, .36, .419));
    target.y += foot * (.09 * pulse(k, .198, .353, .388, .46) + .055 * pulse(k, .405, .507, .538, .592));
  }
}

// Each hand seeks purchase on the exposed sleeve, belt or leg. Blend
// between the three instead of switching targets halfway through a roll.
const a0 = v(), a1 = v(), centre = v();
function reachToRoll(g, upper, sign, k, foot) {
  const amount = pulse(k, .084 + foot * .21, .218 + foot * .14, sign > 0 ? .463 : .556, .66);
  if (!amount) return;
  upper.getWorldPosition(guide);
  guide.addScaledVector(forward, .27);
  guide.y = origin.y + .18;
  centre.set(0, 0, 0);
  let sum = 0;
  function reach(a, b) {
    a.getWorldPosition(a0);
    b.getWorldPosition(a1).sub(a0);
    const u = clamp(point.subVectors(guide, a0).dot(a1) / Math.max(.001, a1.lengthSq()), 0, 1);
    a0.addScaledVector(a1, u);
    const w = 1 / (.044 + guide.distanceToSquared(a0)) ** 2;
    centre.addScaledVector(a0, w);
    sum += w;
  }
  reach(g.pelvis, g.spine_03);
  for (const s of ['l', 'r']) {
    reach(g['upperarm_' + s], g['lowerarm_' + s]);
    reach(g['lowerarm_' + s], g['hand_' + s]);
    reach(g['thigh_' + s], g['calf_' + s]);
    reach(g['calf_' + s], g['foot_' + s]);
  }
  centre.multiplyScalar(1 / sum).sub(origin);
  // Follow the outer sleeve around the helmet. Reaching straight
  // across the crown jams the wrist up under the carrier's own peak.
  (g.Head || g.spine_03).getWorldPosition(point).sub(origin);
  const edge = pulse(sign * point.dot(left), -.18, .012, .255, .519);
  const x = clamp(centre.dot(left) * sign, .172 + .103 * edge, .53);
  const z = clamp(centre.dot(forward) - .105, .26, .76);
  target.lerp(local(point, x * sign, .332, z), amount);
}

// Transfer from shin or belt to the sleeve. Preserve some elbow flex
// through the reach, especially at the crest of the turn.
function bearOnCoat(c, g, side, k, foot, upper, elbow, wrist, supine) {
  const l = side === 'l';
  const bear = pulse(k, .075 + (l ? .14 : .255) * foot, .189 + (l ? .125 : .22) * foot, .68, .775);
  if (!bear) return;
  normal.copy(forward).multiplyScalar(-.56 + (supine ? .48 * pulse(k, .084, .218, l ? .45 : .556, .66) : 0)).setY(1).normalize();
  const push = restGrip(c, g, side) + .012 + .013 * pulse(k, .262, .32, .45, .509)
    + (supine ? .047 * pulse(k, .06, .14, .17, .208) - .005 * pulse(k, .242, .29, .416, .493) : 0);
  const reach = (supine ? .28 : .216) * (1 - foot * (1 - ramp(k, .289, .38)));
  // Give the outside wrist a head start on the returning hand. If
  // the two gloves only meet at the top, projection alone pops the
  // carrier's hand off the belt in a single tick.
  wrist.getWorldPosition(target);
  const gather = !l ? 0 : supine ? .5 * pulse(k, .491, .55, .563, .618) : pulse(k, .44, .527, .535, .595);
  const high = (origin.y + .441 + .226 * gather - target.y) / normal.y;
  const press = gather ? Math.max(push, high) : push;
  target.addScaledVector(normal, bear * clamp(press, -reach, .23));
  const shoulder = upper.getWorldPosition(point), mid = elbow.getWorldPosition(palm);
  const length = shoulder.distanceTo(mid) + mid.distanceTo(wrist.getWorldPosition(fingers));
  const slack = (.035 - .027 * pulse(k, .6, .668, .70, .755)) * bear;
  target.sub(shoulder).clampLength(0, length * (1 - slack)).add(shoulder);
  twoBoneIKPole(upper, elbow, wrist, target, pole);
}

function grasp(carrier, load, side, sign, st, weight, contact, spread, guard, roll) {
  const { k, kind } = st, grab = kind === 'grab', drop = kind === 'release';
  const c = carrier.real.inner, g = load.real.inner, bones = c.bones;
  const upper = bones['upperarm_' + side], elbow = bones['lowerarm_' + side], wrist = bones['hand_' + side];
  guard?.touch(upper); guard?.touch(elbow); guard?.touch(wrist);
  local(target, sign * .259, drop ? .516 : .489, drop ? .64 : .681);
  if (grab) takeShin(load, side, sign, k);

  const foot = load._tp?.cap?.feet?.[side];
  const amount = foot?.amt || 0;
  if (roll) reachOver(k, side === 'l', amount);
  if (roll && load._tp.cap.arms.supine) reachToRoll(g.bones, upper, sign, k, amount);

  // Start with the palm length and a thumb-in hook over the shoulder. Close the final gap against
  // the posed sleeve below. Both passes rotate the bones without changing segment lengths.
  const length = wrist.getWorldPosition(palm).distanceTo(bones['middle_01_' + side].getWorldPosition(fingers));
  const size = .54 * (length - .125), l = side === 'l';
  const open = drop ? ramp(k, .088, .612) : grab ? 1 - ramp(k, .756, .954) : 0;
  g.bones['upperarm_' + side].getWorldPosition(guide);
  guide.addScaledVector(left, sign * (.123 + size + .018 * open)).addScaledVector(forward, -.046);
  guide.y += (l ? .130 : .137) + size + .033 * open;
  if (drop) letGo(k, sign, load.unit?.downed);
  else target.lerp(guide, grab ? ramp(k, .616, .774) : 1);
  target.lerp(wrist.getWorldPosition(point), 1 - weight);

  if (roll) {
    const seat = pulse(k, .563, .664, .71, .77);
    target.y -= .07 * seat;
    target.addScaledVector(forward, .027 * seat);
    if (l) {
      target.addScaledVector(left, .045 * (1 - ramp(k, 0, .066)));
      target.addScaledVector(forward, -.082 * pulse(k, .425, .52, .557, .602));
    }
  }
  const reach = drop ? pulse(k, .713, .815, .828, .974) : grab ? pulse(k, .001, .059, .063, .176) : 0;
  target.addScaledVector(forward, reach * .167).addScaledVector(left, reach * sign * .049);
  const bend = grab ? pulse(k, .312, .663, .793, .947) : drop ? pulse(k, .175, .455, .53, .80) : 0;
  const start = grab ? 1 - ramp(k, .225, .39) : 0;
  local(point, l ? .437 + .031 * bend : -.731, .68 + .155 * bend, -.1 + .566 * (bend + start));
  elbow.getWorldPosition(pole).lerp(point, weight);
  if (grab) {
    const flare = roll ? .169 * pulse(k, .407, .592, .694, .762) : 0;
    if (roll && !l && load._tp.cap.arms.supine)
      target.addScaledVector(left, -.05 * pulse(k, .016, .06, .08, .13));
    pole.addScaledVector(left, sign * (.091 * (1 - ramp(k, .071, .142)) + flare));
  }
  twoBoneIKPole(upper, elbow, wrist, target, pole);
  palm.copy(left).multiplyScalar(-sign).setY(-.45);
  fingers.copy(forward).addScaledVector(left, sign * .012).setY(-1.03);
  const grip = handQuat(bones, side, sign, fingers, palm);
  setWorldQuat(wrist, wrist.getWorldQuaternion(q).slerp(grip, weight));

  if (roll && load._tp.cap.arms.supine) {
    const press = pulse(k, .072, .199, .474, .63);
    spreadFingers(carrier, bones, side, pulse(k, .035, .12, .565, .75), fingers, palm, .15 * press, .59);
  }
  if (grab && !contact && !load.unit?.downed) {
    const pull = amount * pulse(k, roll ? .063 : .104, roll ? .116 : .176, l ? .303 : .259, l ? .398 : .315);
    if (pull) {
      // A shin rolling towards the palm is an inclined cylinder. Close
      // along its normal. A vertical reach would push into the boot.
      g.bones['foot_' + foot.leg].getWorldPosition(guide);
      g.bones['calf_' + foot.leg].getWorldPosition(point).sub(guide).normalize();
      normal.copy(up).projectOnPlane(point).normalize();
      const space = boundary(c.parts.LOD0, 'hand' + side, 1) + boundary(g.parts.LOD0, 'shin' + foot.leg, -1);
      if (normal.y > .62 && Number.isFinite(space)) {
        const move = roll ? clamp(space - .009, -.188, .138) : clamp(space - .006, 0, .138);
        wrist.getWorldPosition(target).addScaledVector(normal, -pull * move);
        twoBoneIKPole(upper, elbow, wrist, target, pole);
      }
    }
  }
  if (roll) bearOnCoat(c, g, side, k, amount, upper, elbow, wrist, load._tp.cap.arms.supine);
  if (!contact) return;
  // The contact plane turns with the sleeve. Use its slope close to the
  // shoulder so a flared cuff near the elbow cannot push the hand away.
  normal.copy(left).multiplyScalar(sign).addScaledVector(forward, -.15 - spread * .036)
    .setY(l ? .84 + .072 * spread : .51 + .30 * spread).normalize();
  const gap = boundary(c.parts.LOD0, 'hand' + side, 1) + boundary(g.parts.LOD0, 'arm' + side, -1);
  if (!Number.isFinite(gap)) return;
  // Shader displacement adds a rolled sleeve to the Beret. Other uniforms need only the fabric loft.
  const loft = g.info?.id === 'greenberet' ? .019 : l ? .006 : roll ? .008 : .004;
  // A sleeve rolling under the hand needs to push it clear before
  // the full weight transfers. Ease in more slowly when reaching down.
  const force = roll && gap < 0 ? ramp(contact, 0, .61) : contact;
  wrist.getWorldPosition(target).addScaledVector(normal, force * clamp(loft - gap, -.048, roll ? .1 : .058));
  twoBoneIKPole(upper, elbow, wrist, target, pole);
}

export function braceDrag(carrier, load, st, guard) {
  const { kind, k } = st;
  const grab = kind === 'grab', drop = kind === 'release', hold = kind === 'hold' && st.from === 'drag';
  const swap = kind === 'toDrag' || kind === 'toShoulder';
  if (!grab && !drop && !hold && !swap) return false;
  const c = carrier.real?.inner, g = load.real?.inner, skeleton = c?.parts?.LOD1?.skeleton;
  if (!skeleton || !c.parts.LOD0 || !g?.parts?.LOD0 || !c.bones.foot_l || !g.bones.upperarm_r) return false;
  const weight = grab ? ramp(k, 0, .124) : drop ? 1 - ramp(k, .68, .978)
    : swap ? 1 - ramp(kind === 'toDrag' ? 1 - k : k, 0, .154) : 1;
  if (!weight) return !swap;
  carrier.root.getWorldQuaternion(yaw);
  carrier.root.getWorldPosition(origin);
  left.set(1, 0, 0).applyQuaternion(yaw).setY(0).normalize();
  forward.set(0, 0, 1).applyQuaternion(yaw).setY(0).normalize();

  const stride = grab ? ramp(k, .5, .90) : drop ? 1 - ramp(k, .816, .98) : weight;
  const gait = hold ? load._gait?.S : null, ground = carrier._lyingGround?.();
  const room = grab && carrier._towRoom || 0;
  const back = grab && carrier._towStart || 0;
  const approach = grab && carrier._grabStep || 0;
  if (grab) origin.addScaledVector(forward, -room - approach);
  const roll = grab && (load._tp?.cap?.arms?.faceDown || load._tp?.cap?.arms?.supine);
  const brace = roll ? pulse(k, .04, .257, .47, .645) : 0;
  const lead = back ? ramp(k, .493, .67) : 1;
  const trail = back ? ramp(k, .65, .785) : 1;
  const toe = .085 * ramp(approach, 0, .13) * ramp(back, .35, .435) * pulse(k, .005, .086, .23, .35);
  step(c.bones, skeleton, 'l', 1, gait, weight, stride, ground, guard, drop ? k : 0, 0,
    room - back * (1 - lead) - toe, .16 * back * Math.sin(Math.PI * lead));
  step(c.bones, skeleton, 'r', -1, gait, weight, stride, ground, guard, drop ? k : 0, brace,
    room - back * (1 - trail), .12 * back * Math.sin(Math.PI * trail));
  if (ground) seatBoots(carrier, guard);

  if (roll) {
    const press = pulse(k, .035, .198, .46, .55);
    const reach = 1 - .39 * (load._tp.cap.feet?.l?.amt || 0);
    const lean = load._tp.cap.arms.supine ? .151 : 0;
    tilt(c.bones.spine_01, left, (.126 + lean) * press * reach, guard);
    tilt(c.bones.neck_01, left, -(.186 + .8 * lean) * press * reach, guard);
  }
  // Look past the helmet, lead with the trailing shoulder and let the load's chin fall forward.
  const look = grab ? ramp(k, .47, .688) : drop ? 1 - ramp(k, .473, .684) : weight;
  if (roll) {
    const tuck = pulse(k, .709, .797, .833, .959);
    tilt(c.bones.spine_03, forward, .182 * tuck, guard);
    tilt(c.bones.spine_02, left, -.056 * tuck, guard);
  }
  tilt(c.bones.neck_01, left, (roll ? -.357 : -.33) * look, guard);
  tilt(c.bones.neck_01, forward, -.324 * look, guard);
  tilt(c.bones.neck_01, up, .41 * look, guard);
  tilt(c.bones.Head, up, -.37 * look, guard);
  tilt(c.bones.Head, forward, .14 * look, guard);
  const support = roll ? ramp(k, .657, .799) : grab ? ramp(k, .642, .778) : drop ? 1 - ramp(k, .48, .65) : weight;
  tilt(c.bones.clavicle_r, forward, .217 * support, guard);
  tilt(c.bones.clavicle_r, up, .16 * support, guard);
  tilt(g.bones.neck_01, left, .438 * support, load._guard);
  // Release the elbows before he rolls back down.
  const spread = support * (drop ? 1 - ramp(k, .062, .30) : grab ? ramp(k, .72, .906) : 1);
  tilt(g.bones.Head, left, .13 * support + .096 * spread, load._guard);
  tilt(g.bones.Head, forward, -.069 * spread, load._guard);
  // Let the elbows clear the bedroll and the outside pockets as the weight shifts.
  tilt(g.bones.upperarm_l, forward, .139 * spread, load._guard);
  tilt(g.bones.upperarm_r, forward, -.277 * spread, load._guard);
  tilt(g.bones.upperarm_l, up, .089 * support + .155 * spread, load._guard);
  tilt(g.bones.upperarm_r, up, -.032 * support - .20 * spread, load._guard);
  if (support && load.unit?.alive === false && g._kit) {
    for (const item of g._kit.extras) {
      if (item.name === 'Pack mess_tin') tilt(g.bones.upperarm_r, forward, -.088 * support, load._guard);
      if (item.name === 'Pack shovel') tilt(g.bones.upperarm_l, forward, .066 * support, load._guard);
    }
  }
  const contact = drop && load.unit?.downed ? support * (1 - ramp(k, .05, .097)) : support;
  grasp(carrier, load, 'l', 1, st, weight, contact, spread, guard, roll);
  grasp(carrier, load, 'r', -1, st, weight, contact, spread, guard, roll);
  return true;
}
