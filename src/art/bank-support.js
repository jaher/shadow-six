// Carry a crawl over the crown of a slipway. A line through the toes and
// neck pitches the chest up when the heels pass over an unsupported edge.
import { Vector3, Quaternion, Matrix4, MathUtils } from 'three';
import { visitSkin } from './characters/skin-min.js';
import { twoBoneIKPole, handQuat } from './characters/commandos_a/ca_ik.js';
import { bedY, bedSamples } from './swim-bed.js';

const hips = new Vector3(),
  neck = new Vector3(),
  side = new Vector3();
const root = new Vector3(),
  elbow = new Vector3(),
  wrist = new Vector3(),
  foot = new Vector3();
const id = new Matrix4(),
  parent = new Quaternion(),
  pivot = new Quaternion();
// Five-centimetre strips from -1.20 to +1.20 m about the pelvis. The
// balance point on this suit is two strips ahead of the hip sockets.
const envelope = new Float64Array(49);
const smooth = MathUtils.smoothstep;
const floor = (w, x, z) => bedY(w, x, z, w.terrain.surfaceAt(x, z));

function turn(bone, a) {
  bone.parent.getWorldQuaternion(parent);
  pivot.setFromAxisAngle(side, a).multiply(parent).premultiply(parent.invert());
  bone.quaternion.premultiply(pivot);
  bone.updateWorldMatrix(false, true);
}

function tilt() {
  // Project the lowest points into a side view, then rock forward until
  // the ground reaction would shift ahead of the belt. The last scan
  // uses the actual rotated skin against the paving.
  let a = 0,
    b = .33;
  for (let j = 0; j < 8; j++) {
    const slope = (a + b) * .5;
    let height = Infinity,
      at = 0;
    for (let i = 0; i < envelope.length; i++) {
      const d = envelope[i] - slope * i * .05;
      if (d < height) {
        height = d;
        at = i;
      }
    }
    if (at > 26) b = slope;
    else a = slope;
  }
  return a;
}

const regions = new WeakMap();
function groups(mesh) {
  let table = regions.get(mesh.geometry);
  if (table) return table;
  const index = mesh.geometry.attributes.skinIndex;
  const shell = bedSamples(mesh),
    coarse = new Set(shell.hull);
  const samples = shell.all.filter((i) => coarse.has(i) || mesh.skeleton.bones[index.getX(i)].name.startsWith('thigh'));
  const kind = Uint8Array.from(samples, (i) => {
    const n = mesh.skeleton.bones[index.getX(i)].name;
    if (/^(thigh|calf|foot|ball)_/.test(n)) return n.endsWith('_l') ? 1 : 2;
    if (!n.endsWith('_l')) return 0;
    if (/^(hand|thumb|index|middle|ring|pinky)_/.test(n)) return 3;
    return n === 'lowerarm_l' ? 4 : 0;
  });
  table = { list: samples, kind };
  regions.set(mesh.geometry, table);
  return table;
}

// Swing the loaded knee outside the descending elbow. The heel trails
// the knee, then tips off the rounded lip before the chest comes down.
const aim = new Vector3(),
  source = new Vector3(),
  dest = new Quaternion();
function guide(bone, child, forward, up, across, weight, guard) {
  const e = child.matrixWorld.elements,
    p = bone.matrixWorld.elements;
  source.set(e[12] - p[12], e[13] - p[13], e[14] - p[14]).normalize();
  aim.set(across * side.x - forward * side.z, up, forward * side.x + across * side.z).normalize();
  guard?.touch(bone);
  bone.parent.getWorldQuaternion(parent);
  pivot.setFromUnitVectors(source, aim).multiply(parent).premultiply(parent.invert());
  dest.multiplyQuaternions(pivot, bone.quaternion);
  bone.quaternion.slerp(dest, weight);
  bone.updateWorldMatrix(false, true);
}
function lowerKnee(B, yaw, t, w, guard) {
  const a = smooth(t, .11, .33) * (1 - smooth(t, .7, .86)) * w;
  if (a <= 0) return;
  side.set(Math.cos(yaw), 0, -Math.sin(yaw));
  const angle = .1 + 1.32 * smooth(t, .13, .61) + 1.42 * smooth(t, .53, .88);
  const end = smooth(t, .49, .8);
  const slope = .24 + .51 * smooth(t, .18, .48) - .42 * smooth(t, .59, .81);
  const radius = Math.sqrt(1 - slope * slope);
  guide(B.thigh_l, B.calf_l, radius * Math.cos(angle), -slope, radius * Math.sin(angle), a, guard);
  const leg = B.foot_l.position.length();
  // Clear the setts by the height of the turned ankle on the way down.
  const up = MathUtils.clamp((.14 - B.calf_l.matrixWorld.elements[13]) / leg, -.94, .1);
  const r = Math.sqrt(1 - up * up);
  const swing = .17 - .59 * smooth(t, .22, .46) + .35 * end;
  guide(B.calf_l, B.foot_l, -r * Math.cos(swing), up, r * Math.sin(swing), a, guard);
  guide(B.foot_l, B.ball_l, .86 - 1.62 * smooth(t, .3, .65), -.73, .2 + .37 * end, a, guard);
}

const down = new Vector3(0, -1, 0),
  turnHand = new Quaternion();
const fingers = ['thumb', 'index', 'middle', 'ring', 'pinky'];
function openPalm(B, guard, t) {
  const a = Math.min(1, t * 1.13);
  for (let i = 0; i < 5; i++) {
    const hand = fingers[i];
    for (let j = 1; j <= 3; j++) {
      const knuckle = B[hand + '_0' + j + '_l'];
      const next = B[hand + (j === 3 ? '_04_leaf_l' : '_0' + (j + 1) + '_l')];
      const outward = i ? .06 + .078 * i : -.75;
      const bend = i ? -.155 + .088 * (j - 1) : -.29 + .16 * (j - 1);
      guide(knuckle, next, 1, bend, outward, a, guard);
    }
  }
}

function brace(B, t, yaw, guard, w, weight, h) {
  const s = weight * smooth(t, .09, .47) * (1 - smooth(t, .45, .76));
  if (t <= .07 || t >= .88) return;
  side.set(Math.cos(yaw), 0, -Math.sin(yaw));
  guard?.touch(B.spine_01);
  guard?.touch(B.neck_01);
  turn(B.spine_01, .742 * s);
  turn(B.neck_01, -.36 * s);
  if (h.weapon?.parent === B.hand_r) {
    // The elbow stays low on push-off. Unwind part of the forward
    // lean at the wrist so the harpoon points along the ground.
    guard?.touch(B.hand_r);
    const carry = weight * smooth(t, .31, .53) * (1 - smooth(t, .65, .86));
    turn(B.hand_r, -.105 * carry - (h._clipName === 'get_up' ? .55 * s : 0));
  }

  // Fold the chest into the planted arms. Keep the gun on the wrist
  // while his shoulder comes over it.
  const load = weight * smooth(t, .48, .66) * (1 - smooth(t, .66, .847));
  if (load > 0) {
    elbow.setFromMatrixPosition(B.lowerarm_r.matrixWorld);
    wrist.setFromMatrixPosition(B.hand_r.matrixWorld);
    B.hand_r.getWorldQuaternion(turnHand);
    turn(B.spine_01, .18 * load);
    turn(B.neck_01, -.1 * load);
    guard?.touch(B.upperarm_r);
    guard?.touch(B.lowerarm_r);
    guard?.touch(B.hand_r);
    wrist.y += load * .022;
    twoBoneIKPole(B.upperarm_r, B.lowerarm_r, B.hand_r, wrist, elbow, turnHand);
  }

  const hold = weight * smooth(t, .07, .46) * (1 - smooth(t, .715, .88));
  elbow.setFromMatrixPosition(B.lowerarm_l.matrixWorld);
  wrist.setFromMatrixPosition(B.hand_l.matrixWorld);
  const landing = aim.setFromMatrixPosition(h.object.matrixWorld).addScaledVector(side, .21);
  landing.x -= .48 * side.z;
  landing.z += .48 * side.x;
  landing.y = floor(w, landing.x, landing.z) + .046;
  wrist.lerp(landing, hold);
  elbow.addScaledVector(side, .16 * hold);
  source.set(-side.z, -.061, side.x).addScaledVector(side, .28);
  B.hand_l.getWorldQuaternion(turnHand).slerp(handQuat(B, 'l', 1, source, down), hold);
  guard?.touch(B.upperarm_l);
  guard?.touch(B.lowerarm_l);
  guard?.touch(B.hand_l);
  twoBoneIKPole(B.upperarm_l, B.lowerarm_l, B.hand_l, wrist, elbow, turnHand);
  openPalm(B, guard, hold);
}

export function supportCrawl(h, w, slip, guard, yaw) {
  const B = h.bones,
    m = h.parts?.LOD0;
  if (!m?.isSkinnedMesh || !B.neck_01 || !B.hand_l || !w.terrain?.surfaceAt) return;
  const lip = slip.w * (1 - smooth(slip.d * slip.grade, .03, .19));
  if (!lip) return;
  h.object.updateWorldMatrix(true, true);
  m.updateMatrixWorld(true);
  const action = h._clipAct;
  const phase = action ? action.time / action.getClip().duration : 1;
  const t = h._clipName === 'get_up' ? 1 - phase : h._clipName === 'go_prone' ? phase : 1;
  lowerKnee(B, yaw, t, lip, guard);
  brace(B, t, yaw, guard, w, lip, h);
  hips.setFromMatrixPosition(B.pelvis.matrixWorld);
  neck.setFromMatrixPosition(B.neck_01.matrixWorld);
  side.set(neck.z - hips.z, 0, hips.x - neck.x);
  const weight = lip * smooth(t, .45, .68) * smooth(side.length(), .24, .5);
  if (!weight) return;
  side.normalize();
  const { list, kind } = groups(m);
  const along = (x, z, p) => (z - p.z) * side.x - (x - p.x) * side.z;
  envelope.fill(Infinity);
  let gap = Infinity,
    palm = Infinity,
    sleeve = Infinity,
    j = 0;
  visitSkin(m, id, list, (x, y, z) => {
    const part = kind[j++];
    if (y > .29) return;
    const d = y - floor(w, x, z);
    const at = MathUtils.clamp(24 + Math.round(along(x, z, hips) * 20), 0, 48);
    envelope[at] = Math.min(envelope[at], d);
    gap = Math.min(gap, d);
    if (part === 3) palm = Math.min(palm, d);
    if (part === 4) sleeve = Math.min(sleeve, d);
  });
  if (!Number.isFinite(gap)) return;
  root.setFromMatrixPosition(B.upperarm_l.matrixWorld);
  const press = (root.y - floor(w, root.x, root.z) - gap - .265) / .49;
  const a = tilt();
  const space = Math.max(0, Math.min(palm, sleeve + .03) - gap);
  const pitch = weight * Math.min(space * 2, a + MathUtils.clamp(press - a, 0, .084));
  guard?.touch(B.pelvis);
  turn(B.pelvis, pitch);

  const left = root.setFromMatrixPosition(B.thigh_l.matrixWorld);
  const right = neck.setFromMatrixPosition(B.thigh_r.matrixWorld);
  gap = palm = Infinity;
  let fallL = .56,
    fallR = .56;
  j = 0;
  visitSkin(m, id, list, (x, y, z) => {
    const part = kind[j++];
    if (y > .45) return;
    const d = y - floor(w, x, z);
    gap = Math.min(gap, d);
    if (part === 3) palm = Math.min(palm, d);
    if (part !== 1 && part !== 2) return;
    const arm = -along(x, z, part === 1 ? left : right);
    if (arm <= .085) return;
    const max = Math.max(0, d - .004) / arm;
    if (part === 1) fallL = Math.min(fallL, max);
    else fallR = Math.min(fallR, max);
  });
  function drop(thigh, ankle, hip, limit) {
    foot.setFromMatrixPosition(ankle.matrixWorld);
    const y = floor(w, foot.x, foot.z);
    const span = -along(foot.x, foot.z, hip);
    // Stop at toe contact or with the ankle 4 cm under the water (-.10 m).
    const reach = Math.max(0, foot.y - gap - Math.max(y + .17, -.14));
    const v = smooth(span, .3, .65) * smooth(.03 - y, .02, .25);
    if (!v) return;
    guard?.touch(thigh);
    turn(thigh, -weight * v * smooth(t, .58, .84) * Math.min(limit, reach / span));
  }
  drop(B.thigh_l, B.foot_l, left, fallL);
  drop(B.thigh_r, B.foot_r, right, fallR);

  // Load the free hand. The other wrist owns the harpoon.
  const deficit = Math.min(.22, palm - gap);
  if (deficit > .003) {
    const push = weight * smooth(deficit, .003, .035);
    wrist.setFromMatrixPosition(B.hand_l.matrixWorld);
    elbow.setFromMatrixPosition(B.lowerarm_l.matrixWorld);
    wrist.y -= push * deficit;
    elbow.y -= .035 * push;
    guard?.touch(B.upperarm_l);
    guard?.touch(B.lowerarm_l);
    guard?.touch(B.hand_l);
    twoBoneIKPole(B.upperarm_l, B.lowerarm_l, B.hand_l, wrist, elbow);
  }
}
