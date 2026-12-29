/**
 * Contact knife kill, drawn (abilities/knife-contact.js; user 2026-10-02: "When killing someone from behind it should
 * look like you are stabbing the front neck from behind. When stabbing from the front it should look as if there is no
 * distance"). Visual only: a post pass over both skeletons after every model's own update (Game.render →
 * knifeKillFrame), the victim first, then the attacker's hands on the victim's bones as posed this frame, then the
 * victim's hands on the attacker's forearms. Every write goes through the model's BoneGuard (pose-blend.js), so the
 * mixer takes over again cleanly the frame the pass stops. Everything is a function of the sim record and the
 * interpolated sim time: deterministic stepping draws the same frames.
 *
 *  FROM BEHIND  the step in (leg IK: lead foot, then trail foot) to chest-on-back contact (a deep pack keeps him a
 *               little further back, leaning over it); left palm over the victim's mouth pulls the head back, the
 *               knife comes round his right side, its tip drawn across the FRONT of the throat at the hit frame; the
 *               victim raises his hands to the forearms and sags down as his knees give. He is let
 *               go, drops to his knees and pitches forward onto his face, ending exactly in the pose the mixer shows
 *               of his corpse (die_prone at the prone corpse spot the sim chose), so the settle ragdoll takes over
 *               as for any man who died lying on his belly.
 *  FROM THE FRONT  the step in to chest-to-chest; left hand on the victim's right collar, the blade driven in under
 *               his ribs at zero distance. He braces against both arms, folds sideways and the death clip
 *               (a crumple, then the fall back) takes over from the doubled-over pose.
 *
 * Contact geometry comes from the bodies themselves (per character, from the skinned LOD0 mesh in its idle pose):
 * the mouth and throat surface points (Head / neck_01 frames), the chest front and the back (pack included) at chest
 * height. `pairMetrics()` measures what tests and tools report: torso (spine_03) distance, the surface gap, the left
 * palm to the mouth, the knife tip to the throat / belly.
 * @module art/knife-kill
 */
import { Vector3, Vector4, Quaternion, Matrix4, Object3D } from 'three';
import { twoBoneIKPole } from './characters/commandos_a/ca_ik.js';
import { plantKnifeWeapon } from './fallen-weapon.js';
import { contactIdle } from './characters/rest-fingers.js';
import { strikeStep } from './characters/standing-rest.js';
import { samplePose, capturePose, mixPose } from './pose-blend.js';
import { stepAt } from '../abilities/knife-contact.js';
import { headingToRotY, lerpAngle } from '../core/math.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
const ramp = (t, a, b) => smooth((t - a) / Math.max(1e-6, b - a));
const BASE_UMW = Object3D.prototype.updateMatrixWorld;
const upd = (o) => BASE_UMW.call(o, true);

/** Victim / attacker timelines (s). Hit = the kill event (plan.close + 0.3); End = the action's end (close + 0.6). */
export const KK = Object.freeze({
  aOut: 0.3,          // attacker: blend back to his own clip after the action ends
  behindEnd: 1.08,    // victim from behind: on the ground in his corpse pose this long after the hit
  frontEnd: 0.66,     // victim from the front: the death clip has him (blend-out done) this long after the hit
  lift: 0.09,         // step: foot lift (m)
});

/** Bones of a body pose in hierarchy order (fingers left to the mixer). */
const ORDER = ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'Head', 'clavicle_l', 'upperarm_l', 'lowerarm_l', 'hand_l',
  'clavicle_r', 'upperarm_r', 'lowerarm_r', 'hand_r', 'thigh_l', 'calf_l', 'foot_l', 'ball_l', 'thigh_r', 'calf_r', 'foot_r', 'ball_r'];

const _v = new Vector3(), _w = new Vector3(), _q = new Quaternion(), _q2 = new Quaternion(), _m = new Matrix4();
const wp = (o, out = new Vector3()) => o.getWorldPosition(out);
const wq = (o, out = new Quaternion()) => o.getWorldQuaternion(out);

const bonesOf = (m) => m?.real?.inner?.bones || null;
/** A real character with a full UAL body ready. */
export function realBody(m) {
  const B = bonesOf(m);
  return !!(m && !m.fallback && m.real && B && B.pelvis && B.Head && B.neck_01 && B.hand_l && B.hand_r && B.foot_l && B.foot_r && B.calf_l && B.calf_r);
}

function setWQ(m, b, q) {
  if (!b) return;
  m._guard?.touch(b);
  b.quaternion.copy(wq(b.parent, _q2).invert().multiply(q));
  b.updateMatrixWorld(true);
}
/** Rotate bone b by `angle` about the WORLD axis `axis` (its children follow). */
function turn(m, b, axis, angle) {
  if (!b || Math.abs(angle) < 1e-6) return;
  m._guard?.touch(b);
  const pq = wq(b.parent, _q2);
  _v.copy(axis).applyQuaternion(pq.clone().invert()).normalize();
  b.quaternion.premultiply(_q.setFromAxisAngle(_v, angle));
  b.updateMatrixWorld(true);
}
function setPelvisWorld(m, B, p) {
  m._guard?.touch(B.pelvis);
  B.pelvis.parent.updateWorldMatrix(true, false);
  B.pelvis.position.copy(B.pelvis.parent.worldToLocal(p.clone()));
  B.pelvis.updateMatrixWorld(true);
}

/** World snapshot of a body pose: per bone world rotation, pelvis world position. */
function snap(B) {
  const q = new Map();
  for (const n of ORDER) if (B[n]) q.set(n, wq(B[n]));
  return { q, p: wp(B.pelvis) };
}
/** Write the world-space blend of snapshots A → Z (weight w) top-down. */
function writeBlend(m, B, A, Z, w) {
  for (const n of ORDER) {
    const b = B[n]; if (!b) continue;
    const qa = A.q.get(n), qz = Z.q.get(n);
    if (!qa || !qz) continue;
    if (n === 'pelvis') setPelvisWorld(m, B, A.p.clone().lerp(Z.p, w));
    setWQ(m, b, qa.clone().slerp(qz, w));
  }
}

/** Two-bone IK of a limb with weight w (slerp from the pose before). endQ: world rotation of the end bone, or null. */
function limbIK(m, a, b, c, target, pole, w, endQ = null) {
  if (!a || !b || !c || w <= 1e-3) return 0;
  for (const o of [a, b, c]) m._guard?.touch(o);
  const q0 = a.quaternion.clone(), q1 = b.quaternion.clone(), q2 = c.quaternion.clone();
  const err = twoBoneIKPole(a, b, c, target, pole, endQ);
  if (w < 0.999) {
    a.quaternion.copy(q0.slerp(a.quaternion, w)); b.quaternion.copy(q1.slerp(b.quaternion, w)); c.quaternion.copy(q2.slerp(c.quaternion, w));
    a.updateMatrixWorld(true);
  }
  return err;
}

/** Frame of a model's root: forward / left / up world unit vectors. */
function frameOf(root) {
  const q = wq(root);
  return { f: new Vector3(0, 0, 1).applyQuaternion(q).setY(0).normalize(), l: new Vector3(1, 0, 0).applyQuaternion(q).setY(0).normalize(), u: new Vector3(0, 1, 0) };
}

// ------------------------------------------------------------------ contact landmarks (per character, from its mesh)

const MARKS = new Map();
// A character can clasp both hands behind him in his signature idle.
// Measure his back in the same unencumbered stance used during contact.
function neutral(m) {
  const clip = m.real.inner.clip?.('idle');
  return contactIdle(clip, samplePose(clip));
}
/**
 * Queue (engine/idle-warm.js: the walkthrough's still screens) the contact landmarks of every body in `units` — one
 * task per character: the measure walks a skinned mesh's every vertex (~10 ms), the first knife kill's frame otherwise.
 * A pure cache fill (the skeleton is put back).
 */
export function queueContactMarks(units, idleWarm) {
  const seen = new Set();
  for (const u of units) {
    const m = u?.model, id = m?.characterId;
    if (!id || seen.has(id) || MARKS.has(id) || !realBody(m)) continue;
    seen.add(id);
    idleWarm.add(`contact marks ${id}`, () => { if (!u.removed && u.model === m) contactMarks(m); });
  }
}
// Read one fixed pose. Cache a skin matrix per joint instead of
// recomputing it for each weight of every vertex of both men on
// the frame he first draws his knife. Preserve morph evaluation.
function poseReader(mesh) {
  const { geometry, skeleton, bindMatrix, bindMatrixInverse } = mesh;
  if (geometry.morphAttributes.position?.length || !skeleton) {
    return (i, v) => mesh.getVertexPosition(i, v);
  }
  const { position, skinIndex, skinWeight } = geometry.attributes;
  const matrices = skeleton.bones.map((b, i) => new Matrix4().multiplyMatrices(b.matrixWorld, skeleton.boneInverses[i]));
  const point = new Vector4(), projected = new Vector4();
  return (i, v) => {
    point.set(position.getX(i), position.getY(i), position.getZ(i), 1).applyMatrix4(bindMatrix);
    v.set(0, 0, 0);
    for (let j = 0; j < 4; j++) {
      const w = skinWeight.getComponent(i, j);
      if (w !== 0) v.addScaledVector(projected.copy(point).applyMatrix4(matrices[skinIndex.getComponent(i, j)]), w);
    }
    return v.applyMatrix4(bindMatrixInverse);
  };
}

/**
 * Contact landmarks of a character, measured once on its skinned LOD0 mesh in the idle pose (the skeleton is put back):
 * mouth / chin (Head frame), throat (neck_01 frame), and root-local depths of the chest front and the back (pack
 * included) at chest height, the belly front. @returns {object|null}
 */
export function contactMarks(m) {
  const id = m?.characterId;
  if (!id || !realBody(m)) return null;
  if (MARKS.has(id)) return MARKS.get(id);
  const B = bonesOf(m), root = m.root, inner = m.real.inner;
  let mesh = null;
  inner.object?.traverse((o) => { if (o.isSkinnedMesh && /^LOD0$/.test(o.name)) mesh = o; });
  if (!mesh) inner.object?.traverse((o) => { if (!mesh && o.isSkinnedMesh && /^LOD\d$/.test(o.name)) mesh = o; });
  if (!mesh) return null;
  const keep = capturePose(m), body = m._body?.();
  const bq = body?.quaternion.clone(), bp = body?.position.clone();
  if (body && body !== root) { body.quaternion.identity(); body.position.set(0, 0, 0); }
  const idle = neutral(m);
  if (idle) { for (const [k, q] of idle.q) if (B[k]) B[k].quaternion.copy(q); if (idle.pelvis) B.pelvis.position.copy(idle.pelvis); }
  upd(root);
  const L = (n) => root.worldToLocal(wp(B[n]));
  const head = L('Head'), neck = L('neck_01'), s3 = L('spine_03'), s2 = L('spine_02');
  // The neutral pose stays fixed during this measurement. Do the
  // same two transforms without inverting the root for every vertex.
  const local = root.matrixWorld.clone().invert();
  const sample = poseReader(mesh);
  const pos = mesh.geometry.attributes.position, v = new Vector3();
  let mouth = null, chin = null, throat = null, chestZ = -1, backZ = 1, bellyZ = -1, chestP = null, backP = null;
  for (let i = 0; i < pos.count; i++) {
    sample(i, v).applyMatrix4(mesh.matrixWorld).applyMatrix4(local);
    const mid = Math.abs(v.x - head.x) < 0.022;
    if (mid && v.y > head.y - 0.065 && v.y < head.y - 0.035 && (!mouth || v.z > mouth.z)) mouth = v.clone();
    if (mid && v.y > head.y - 0.1 && v.y < head.y - 0.075 && (!chin || v.z > chin.z)) chin = v.clone();
    if (Math.abs(v.x - neck.x) < 0.02 && v.y > neck.y - 0.06 && v.y < neck.y - 0.015 && (!throat || v.z > throat.z)) throat = v.clone();
    if (Math.abs(v.x - s3.x) < 0.15 && v.y > s3.y + 0.02 && v.y < s3.y + 0.3) {
      if (v.z > chestZ) { chestZ = v.z; chestP = v.clone(); }
      if (v.z < backZ) { backZ = v.z; backP = v.clone(); }
    }
    if (Math.abs(v.x - s2.x) < 0.1 && v.y > s2.y - 0.02 && v.y < s2.y + 0.1) bellyZ = Math.max(bellyZ, v.z);
  }
  const toBone = (p, n) => (p ? B[n].worldToLocal(root.localToWorld(p.clone())) : null);
  const fwdW = new Vector3(0, 0, 1).applyQuaternion(wq(root));
  const dirIn = (n) => fwdW.clone().applyQuaternion(wq(B[n]).invert()).normalize();   // his forward, in a bone's frame
  const out = {
    mouth: toBone(mouth || head.clone().add(new Vector3(0, -0.05, 0.1)), 'Head'),
    chin: toBone(chin || head.clone().add(new Vector3(0, -0.08, 0.09)), 'Head'),
    throat: toBone(throat || neck.clone().add(new Vector3(0, -0.03, 0.075)), 'neck_01'),
    face: dirIn('Head'), neckFwd: dirIn('neck_01'),
    chestPt: toBone(chestP || new Vector3(s3.x, s3.y + 0.15, 0.17), 'spine_03'), backPt: toBone(backP || new Vector3(s3.x, s3.y + 0.15, -0.2), 'spine_03'),
    belly: toBone(new Vector3(s2.x, s2.y + 0.07, bellyZ), 'spine_02'),
    chestZ, backZ, bellyZ, s3y: s3.y, s2y: s2.y, headY: head.y,
    arm: wp(B.upperarm_l).distanceTo(wp(B.lowerarm_l)) + wp(B.lowerarm_l).distanceTo(wp(B.hand_l)),
  };
  // put the skeleton back as it was
  for (const [k, q] of keep.q) if (B[k]) B[k].quaternion.copy(q);
  if (keep.pelvis) B.pelvis.position.copy(keep.pelvis);
  if (body && body !== root) { body.quaternion.copy(bq); body.position.copy(bp); }
  upd(root);
  MARKS.set(id, out);
  return out;
}
const at = (B, n, local) => B[n].localToWorld(local.clone());

// ------------------------------------------------------------------ the pass

/**
 * Pose every contact knife kill under way (Game.render, after every model's update and the transport pass).
 * @param {object} world @param {number} [alpha] sim interpolation of this frame @param {number} [simDt]
 */
export function knifeKillFrame(world, alpha = 1, simDt = 1 / 60) {
  const list = world?.knifeKills;
  if (!list?.length) return;
  const now = world.time - (1 - clamp(alpha, 0, 1)) * simDt;
  for (let i = list.length - 1; i >= 0; i--) {
    let keep = false;
    try { keep = pairFrame(world, list[i], now); } catch (e) { console.warn('[knife-kill]', e?.stack || e); }
    if (!keep) list.splice(i, 1);
  }
}

/** One frame of one kill. @returns {boolean} still under way */
function pairFrame(world, rec, now) {
  const a = rec.a, v = rec.v, am = a?.model, vm = v?.model;
  const t = now - rec.t0;
  if (t < 0) return true;
  const vEnd = rec.hit + (rec.side === 'behind' ? KK.behindEnd : KK.frontEnd);
  // the kill did not happen as drawn (the attacker fell before the hit, someone else's bullet got the victim first):
  // both go back to their own clips
  if ((a.alive === false && t < rec.hit) || (v.alive === false && (v.killer !== a || v.deathCause !== 'knife'))) return false;
  const aOn = t <= rec.dur + KK.aOut + 0.25 && a.alive !== false && !a.removed;
  const vOn = t <= vEnd && !v.removed && !v._rd && !v.bodyPose && v.state !== 'carried' && !v.carriedBy && (t < rec.hit + 0.1 || v.alive === false);
  if (!aOn && !vOn) return false;
  if (!realBody(am) || !realBody(vm)) return t <= Math.max(vEnd, rec.dur + KK.aOut + 0.25);
  const VB = bonesOf(vm), AB = bonesOf(am);
  const VM = contactMarks(vm), AM = contactMarks(am);
  if (!VM || !AM) return false;
  rec.vis ||= {};
  if (vOn) victimBody(world, rec, vm, VB, VM, AM, t);
  if (aOn) attacker(world, rec, am, AB, AM, vm, VB, VM, t);
  if (vOn) victimHands(rec, vm, VB, am, AB, t);
  if (vOn) finish(vm);
  if (aOn) finish(am);
  rec.vis.last = t;
  return true;
}

function finish(m) {
  const root = m.root;
  upd(root);
  m._mw?.copy(root.matrix); m._mwValid = true;
}

// ------------------------------------------------------------------ victim

/** Displayed heading of the victim at t (a frontal kill: he turns to face the attacker during the step). */
function victimHeading(rec, t) {
  const P = rec.plan;
  if (rec.side !== 'front') return P.v.h;
  return lerpAngle(P.v.h, P.vh, ramp(t, 0, Math.max(0.08, rec.close)));
}

function victimBody(world, rec, m, B, M, AM, t) {
  const P = rec.plan, H = rec.hit, root = m.root, body = m._body?.();
  const behind = rec.side === 'behind';
  // the mixer's pose as the sim placed him (after the hit: the corpse clip at the corpse spot): the end of the fall
  const L = t >= H ? snap(B) : null;
  const simPos = root.position.clone(), simRotY = root.rotation.y;
  // his rifle: slung on his back by the runtime (from the mixer's chest) until the grab, then carried with his chest as
  // posed here; at the end it goes where the runtime lays it (beside his corpse)
  const gun = m.real.inner.weapon, gunW = gun?.visible !== false ? gun?.matrixWorld.clone() : null;
  if (gun && gunW && (!rec.vis.gunRel || t < rec.close - 0.16)) {
    rec.vis.gunRel = B.spine_03.matrixWorld.clone().invert().multiply(gunW);
  }
  // he is drawn where he was held (the sim moved a pitched-forward corpse ahead at the hit)
  const out = behind ? 0 : ramp(t, H + 0.28, H + KK.frontEnd - 0.04);
  root.position.set(P.v.x, world.groundY ? world.groundY(P.v.x, P.v.z) + (rec.v.y || 0) : simPos.y, P.v.z);
  if (!behind && t >= H) root.position.lerp(simPos, out);
  root.rotation.y = headingToRotY(victimHeading(rec, t));
  if (!behind && t >= H) root.rotation.y = lerpRot(root.rotation.y, simRotY, out);
  upd(root);
  if (body && body !== root && (body.position.lengthSq() > 0 || body.quaternion.w < 1 - 1e-9)) {   // prone-ground's tilt / lag
    m._guard?.touch(body); body.position.set(0, 0, 0); body.quaternion.identity(); upd(root);
  }
  const F = frameOf(root);
  // standing base: his idle (from the grab on); before it, his own clip
  const idle = neutral(m);
  const wb = t >= H ? 1 : ramp(t, rec.close - 0.16, rec.close - 0.02);
  if (idle && wb > 1e-3) mixPose(m, idle, wb, m._guard);
  upd(root);
  const g = ramp(t, rec.close - 0.06, rec.close + 0.1);                 // grabbed
  if (behind) victimBehind(world, rec, m, B, M, AM, F, t, g, L);
  else victimFront(world, rec, m, B, M, F, t, g, L, out);
  const rel = rec.vis.gunRel;
  if (gun && gunW && rel && gun.parent) {
    upd(root);
    const Wc = B.spine_03.matrixWorld.clone().multiply(rel);
    const slip = releaseGun(Wc, F, B, M, root, t, rec, world, m.real.inner.weaponName);

    const k = ramp(t, H + 0.55, H + (behind ? KK.behindEnd : KK.frontEnd));
    const Wt = k > 0 ? blendM(Wc, gunW, k) : Wc;
    if (t >= H) plantKnifeWeapon(m, Wt, t - H);
    gun.parent.updateWorldMatrix(true, false);
    Wt.premultiply(gun.parent.matrixWorld.clone().invert()).decompose(gun.position, gun.quaternion, gun.scale);
    gun.updateMatrixWorld(true);
    m.real.inner.portrait?.updateSling?.(1 - slip);
  }
}
// Let the stock slip off the shoulder before the long barrel rolls
// down alongside the fallen guard. Keep the two motions separate,
// particularly for a close-range grab with almost no step-in time.
function releaseGun(Wc, F, B, M, root, t, rec, world, weapon) {
  const behind = rec.side === 'behind';
  const start = behind ? 0 : rec.close * 0.21;
  // A longer step in gives the butt time to pass behind the elbow.
  // Spend that time sliding it off the shoulder in a shallower arc.
  const room = behind ? ramp(rec.close, 0.11, 0.21) : 0;
  const clear = behind ? 0.23 * rec.close + 0.115 + 0.045 * room : rec.close + 0.062;
  const slip = ramp(t, start, clear);
  const rotate = ramp(t, clear * 0.66, clear + 0.39);
  const loose = ramp(t, clear, clear + 0.46);
  const slide = ramp(t, clear * 0.5, clear + 0.29);
  const axis = F.u.clone().addScaledVector(F.l, -0.26).addScaledVector(F.f, 0.14).normalize();
  const across = F.f.clone().cross(axis).normalize();
  const upright = new Matrix4().makeBasis(across, axis.clone().cross(across), axis);
  const landing = F.f.clone().addScaledVector(F.l, behind ? -0.14 : -0.19).normalize();
  const x = F.l.clone().negate().cross(landing).normalize();
  const down = new Matrix4().makeBasis(x, landing.clone().cross(x), landing);
  const p = wp(B.pelvis)
    .addScaledVector(F.l, -0.51)
    .addScaledVector(F.f, behind ? -0.18 : -0.26);
  const height = root.position.y + M.s3y - 0.07;
  const ground = root.position.clone().addScaledVector(F.l, behind ? -0.68 : -0.84).addScaledVector(F.f, behind ? 0.38 : -0.32);
  p.lerp(ground, slide);
  const floor = world.groundY ? world.groundY(p.x, p.z) + (rec.v.y || 0) : root.position.y;
  p.y = height + (floor + 0.05 - height) * loose;
  const falling = blendM(upright, down, rotate).setPosition(p);
  Wc.copy(blendM(Wc, falling, slip));
  const arc = 4 * slip * (1 - slip);
  Wc.setPosition(p.setFromMatrixPosition(Wc).addScaledVector(F.f, -(0.06 + 0.033 * room) * arc)
    .addScaledVector(F.u, 0.05 * arc));
  slipGun(Wc, F, 0.55 * slip + 0.45 * rotate, room);
  if (behind && weapon === 'mp40') {
    const palm = ramp(t, 0, 0.052) * (1 - ramp(t, 0.066, 0.16));
    // Keep the MP40 magazine outboard until it has passed the wrist.
    Wc.multiply(new Matrix4().makeRotationZ(-1.25 * palm));
  }
  return slip;
}

// Small offsets behind the coat and around the elbow (millimetres
// along the guard's axes, rotation in local milliradians).
const swing = [
  [   0,    0,    0,    0,    0,    0],
  [ -68,  210,   56, -168, -258, -160],
  [  29,   99,  102, -318, -148, -373],
  [  74,  -69,  206, -182,   28, -282],
  [  60,  -57,  116, -128,  176, -224],
  [   1,    5,   62,  -39,  203, -122],
  [   0,    0,    0,    0,    0,    0],
];
function slipGun(gun, F, fraction, room) {
  const k = fraction * (swing.length - 1), i = Math.min(Math.floor(k), swing.length - 2);
  const a = swing[Math.max(i - 1, 0)], b = swing[i], c = swing[i + 1], d = swing[Math.min(swing.length - 1, i + 2)];
  const t = k - i, s = t * t, r = s * t;
  const key = j => 0.001 * (b[j] + 0.5 * (c[j] - a[j]) * t +
    (a[j] - 2.5 * b[j] + 2 * c[j] - 0.5 * d[j]) * s + 0.5 * (3 * (b[j] - c[j]) + d[j] - a[j]) * r);
  const offset = new Vector3().setFromMatrixPosition(gun)
    .addScaledVector(F.f, key(0)).addScaledVector(F.u, key(1) * (1 - room * 0.55)).addScaledVector(F.l, -key(2));
  const spin = new Vector3(key(3), key(4), key(5)).multiplyScalar(1 - room * 0.35);
  const angle = spin.length();
  if (angle) gun.multiply(new Matrix4().makeRotationAxis(spin.normalize(), angle));
  gun.setPosition(offset);
}

function blendM(A, Z, k) {
  const pa = new Vector3(), qa = new Quaternion(), sa = new Vector3(), pz = new Vector3(), qz = new Quaternion(), sz = new Vector3();
  A.decompose(pa, qa, sa); Z.decompose(pz, qz, sz);
  return new Matrix4().compose(pa.lerp(pz, k), qa.slerp(qz, k), sa.lerp(sz, k));
}
const lerpRot = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;

/** Planted-feet leg IK with the pelvis moved to `pel` (world), knees bending forward. */
function legsTo(m, B, F, feet, lead = 0.12) {
  for (const s of ['l', 'r']) {
    const th = B['thigh_' + s], ca = B['calf_' + s], fo = B['foot_' + s];
    const f = feet[s];
    const pole = wp(ca).addScaledVector(F.f, 0.6).addScaledVector(F.l, s === 'l' ? lead : -0.12);
    limbIK(m, th, ca, fo, f.p, pole, 1, f.q);
  }
}
const feetOf = (B) => ({ l: { p: wp(B.foot_l), q: wq(B.foot_l) }, r: { p: wp(B.foot_r), q: wq(B.foot_r) } });

function victimBehind(world, rec, m, B, M, AM, F, t, g, L) {
  const H = rec.hit, E = rec.dur;
  const s = ramp(t, H + 0.02, H + 0.3);         // cut: knees give, he sags back against him
  const k = ramp(t, H + 0.26, H + 0.6);          // let go: down onto his knees
  const fu = clamp((t - H - 0.52) / 0.38, 0, 1); // pitches forward onto his face (accelerating)
  const f = fu * fu;
  const e = ramp(t, H + 0.78, H + KK.behindEnd); // into his corpse pose (the mixer's)
  const rel = ramp(t, E - 0.04, E + 0.16);       // the attacker lets go
  const back = F.l.clone();                       // + about his left axis = pitch forward / down
  const feet = feetOf(B);
  // Match shoulder heights by bending the victim's knees for a shorter
  // attacker. The Marine can get his forearm around a tall guard this way.
  const duck = clamp(0.175 + M.s3y - AM.s3y, 0, 0.221) * ramp(t, rec.close - 0.205, rec.close + 0.015);
  if (s > 0 || k > 0 || duck > 0) {
    const p0 = wp(B.pelvis), thigh = wp(B.thigh_l).distanceTo(wp(B.calf_l)), shin = wp(B.calf_l).distanceTo(wp(B.foot_l));
    const mid = feet.l.p.clone().lerp(feet.r.p, 0.5);
    const sag = p0.clone().addScaledVector(F.u, -0.15 * s - duck).addScaledVector(F.f, 0.042 * s);
    // Tuck both feet to a common line under the heels. In the staggered
    // idle stance one knee would pivot below ground and kick the attacker.
    const end = mid.clone().addScaledVector(F.f, 0.217);
    for (const side of ['l', 'r']) {
      const foot = end.clone().addScaledVector(F.l, side === 'l' ? 0.105 : -0.105).addScaledVector(F.u, 0.085);
      feet[side].p.lerp(foot, k);
    }
    const kneel = end.clone().addScaledVector(F.f, shin * 0.86).addScaledVector(F.u, thigh * 0.97 + 0.035);
    setPelvisWorld(m, B, sag.lerp(kneel, k));
    // the feet go onto their toes as the shins come down (plantar flexion about his left axis)
    if (k > 0) for (const sd of ['l', 'r']) feet[sd].q = new Quaternion().setFromAxisAngle(back, 1.05 * k).multiply(feet[sd].q);
    legsTo(m, B, F, feet);
  }
  // torso: arched back while the head is pulled back; slumps after the cut, folds forward on his knees
  turn(m, B.spine_01, F.f, -0.12 * ramp(t, rec.close - 0.20, rec.close - 0.01) * (1 - rel));
  const arch = -0.07 * g * (1 - rel), slump = 0.05 * s + 0.16 * k;
  turn(m, B.spine_01, back, slump * 0.5);
  turn(m, B.spine_02, back, arch + slump * 0.7);
  turn(m, B.spine_03, back, arch + slump * 0.6);
  const pull = g * (1 - rel);                   // head pulled back by the hand over his mouth
  const loll = ramp(t, E - 0.02, E + 0.25);     // released: the head drops
  turn(m, B.neck_01, back, -0.22 * pull + 0.35 * loll);
  turn(m, B.Head, back, -0.26 * pull + 0.3 * loll);
  // Keep the brim inside the crook of the left elbow during the pull.
  turn(m, B.neck_01, F.f, 0.01 * pull);
  turn(m, B.Head, F.f, 0.03 * pull);
  // the fall: everything above the knees rotates forward about the knee line (toward where his corpse will lie: ahead,
  // or a clear diagonal), the shins stay on the ground
  if (f > 0) {
    const fh = rec.plan.fall ?? rec.plan.v.h, fl = new Vector3(Math.sin(fh), 0, -Math.cos(fh));
    const kl = wp(B.calf_l), kr = wp(B.calf_r), pivot = kl.clone().lerp(kr, 0.5);
    const keep = ['calf_l', 'foot_l', 'calf_r', 'foot_r'].map((n) => [n, wq(B[n])]);
    const R = new Quaternion().setFromAxisAngle(fl, f * 1.27);
    const pp = wp(B.pelvis).sub(pivot).applyQuaternion(R).add(pivot);
    setPelvisWorld(m, B, pp);
    setWQ(m, B.pelvis, R.clone().multiply(wq(B.pelvis)));
    for (const [n, q] of keep) setWQ(m, B[n], q);
    // the arms keep hanging toward the ground ahead of him (hands out to break the fall), not swung back with the torso
    for (const sd of ['l', 'r']) turn(m, B['upperarm_' + sd], fl, -0.75 * f);
  }
  if (L && e > 0) writeBlend(m, B, snap(B), L, e);
}

function victimFront(world, rec, m, B, M, F, t, g, L, out) {
  const H = rec.hit;
  const d = ramp(t, H - 0.04, H + 0.12);  // the blade in: he doubles over
  const fwd = F.l.clone();
  const feet = feetOf(B);
  if (d > 0) {
    const p0 = wp(B.pelvis);
    setPelvisWorld(m, B, p0.addScaledVector(F.u, -0.13 * d).addScaledVector(F.f, -0.235 * d));
    legsTo(m, B, F, feet);
  }
  // Offset the two heads before they meet. Let the knees and hips give
  // on impact and fold diagonally, leaving room for the attacker's head.
  const evade = ramp(t, rec.close - 0.19, rec.close - 0.015);
  turn(m, B.spine_01, F.f, -(0.27 + 0.18 * d) * evade);
  turn(m, B.neck_01, F.f, -0.10 * evade);
  const flinch = 0.005 * g;
  turn(m, B.spine_01, fwd, flinch + 0.1 * d);
  turn(m, B.spine_02, fwd, flinch + 0.1 * d);
  turn(m, B.spine_03, fwd, 0.08 * d);
  turn(m, B.neck_01, fwd, 0.095 * g + 0.02 * d);
  turn(m, B.Head, fwd, 0.065 * g + 0.10 * d);
  // pushed off the blade: the death clip (a crumple, then the fall back) takes over from here
  if (L && out > 0) writeBlend(m, B, snap(B), L, out);
}

/** The victim's hands on the attacker's forearms (after the attacker is posed). */
function victimHands(rec, vm, VB, am, AB, t) {
  const H = rec.hit, c = rec.close;
  const behind = rec.side === 'behind';
  const w = behind ? ramp(t, c - 0.06, c + 0.2) * (1 - ramp(t, H + 0.06, H + 0.36))
    : ramp(t, c + 0.015, c + 0.235) * (1 - ramp(t, H + 0.08, H + 0.23));
  if (w <= 1e-3) return;
  const F = frameOf(vm.root);
  const fore = (s, k) => wp(AB['lowerarm_' + s]).lerp(wp(AB['hand_' + s]), k);
  // Each hand braces against the nearest forearm. Project the grip
  // direction across that forearm and put the palm on the outer surface.
  for (const s of ['l', 'r']) {
    const left = s === 'l', side = left ? 1 : -1;
    const arm = behind ? s : (left ? 'r' : 'l');
    const centre = fore(arm, behind ? (left ? 0.55 : 0.6) : (left ? 0.13 : 0.6));
    const axis = fore(arm, 1).sub(fore(arm, 0)).normalize();
    const surface = F.l.clone().multiplyScalar(side * (behind ? 0.8 : 0.72)).addScaledVector(F.u, behind ? -0.25 : 0.35)
      .addScaledVector(F.f, behind ? 0.56 : -0.92).projectOnPlane(axis).normalize();
    const palm = handQ(VB, s, F.u.clone().addScaledVector(F.f, 0.16), surface.clone().negate());
    const wrist = centre.addScaledVector(surface, behind ? 0.11 : (left ? 0.148 : 0.14)).sub(palm.off.applyQuaternion(palm.q));
    const ua = VB['upperarm_' + s], la = VB['lowerarm_' + s], ha = VB['hand_' + s];
    const pole = wp(ua).addScaledVector(F.l, 0.52 * side).addScaledVector(F.u, -0.46).addScaledVector(F.f, !behind && !left ? -0.2 : 0.19);
    if (behind) {
      limbIK(vm, ua, la, ha, wrist, pole, w, palm.q);
    } else {
      // Hands rise close to the chest before reaching over the knife arm.
      const lift = ramp(w, 0.05, 0.72), reach = ramp(w, 0.33, 1);
      const p = wp(ha), aim = p.clone().lerp(wrist, reach);
      aim.y = p.y + (wrist.y - p.y) * lift;
      aim.addScaledVector(F.f, -0.11 * 4 * w * (1 - w));
      if (left && t > H) aim.addScaledVector(F.l, 0.077 * 4 * w * (1 - w));
      limbIK(vm, ua, la, ha, aim, pole, ramp(w, 0, 0.35), wq(ha).slerp(palm.q, lift));
    }
  }
}

// ------------------------------------------------------------------ attacker

/** Hand world rotation putting hand-local axis `ax` along world `d` and hand-local `bx` toward world `n`. */
function alignHand(ax, bx, d, n) {
  const basis = (z, y) => {
    const Z = z.clone().normalize(), Y = y.clone().addScaledVector(Z, -y.dot(Z));
    if (Y.lengthSq() < 1e-8) Y.set(0, 1, 0).addScaledVector(Z, -Z.y);
    Y.normalize();
    const X = new Vector3().crossVectors(Y, Z);
    return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(X, Y, Z));
  };
  return basis(d, n).multiply(basis(ax, bx).invert());
}

function attacker(world, rec, m, B, M, vm, VB, VM, t) {
  const P = rec.plan, root = m.root, c = rec.close, H = rec.hit, E = rec.dur;
  const behind = rec.side === 'behind';
  const vis = rec.vis;
  // The turning soldier's far boot and helmet swing across the path of
  // a short side approach. Give the turn its room before the final step.
  // Use the same checked arc and contact time as the simulation.
  const bearing = behind ? Math.atan2(P.v.z-P.from.z, P.v.x-P.from.x) : P.vh;
  const delta = Math.atan2(Math.sin(bearing-P.v.h),Math.cos(bearing-P.v.h));
  const across = ramp(Math.abs(delta), 0.24, behind ? 0.94 : 1.32);
  const phase = Math.min(1,t/c);
  const advance = t * (1 - across * (behind ? -0.4 : 0.86) * (1-phase));
  if (across && t < c) {
    const place = stepAt(P,advance);
    root.position.x += (place.x-root.position.x)*across;
    root.position.z += (place.z-root.position.z)*across;
    root.rotation.y = lerpRot(root.rotation.y, headingToRotY(place.h), across);
    upd(root);
  }
  // weight of the whole overlay over his own clip: in at the start, out after the action (quicker once he walks off:
  // his feet leave their contact stance)
  if (t > E && vis.walkAt == null && (rec.a.path || rec.a._moving)) vis.walkAt = t;
  const W = ramp(t, 0, Math.min(0.14, c * 0.65)) * (1 - ramp(t, E, E + KK.aOut)) * (vis.walkAt != null ? 1 - ramp(t, vis.walkAt, vis.walkAt + 0.1) : 1);
  const vF = frameOf(vm.root);
  // a deep pack on the victim's back (or webbing on either chest) keeps him a little further off than the sim's
  // contact distance: drawn back along the line, leaning over it
  const coat = /greatcoat|general_coat/.test(vm.real.inner.info?.outfit || '');
  const need = behind ? -VM.backZ + M.chestZ + 0.005 + 0.5 * clamp(0.57 - M.arm, 0, 0.05)
    : VM.chestZ + M.chestZ - (coat ? 0.04 : 0.05);
  const extra = clamp(need - P.dist, -0.08, 0.3);
  const wOff = ramp(t, 0, Math.max(0.06, c)) * (1 - ramp(t, E + 0.05, E + KK.aOut + 0.25)) * (vis.walkAt != null ? 1 - ramp(t, vis.walkAt, vis.walkAt + 0.3) : 1);
  const dir = new Vector3(P.to.x - P.v.x, 0, P.to.z - P.v.z).normalize();
  if (Math.abs(extra) > 1e-3 && wOff > 0) { root.position.addScaledVector(dir, extra * wOff); upd(root); }
  if (!vis.feet0) {   // the step starts from the pose he was shown in before the action (the stab clip's first frame jumps)
    vis.pose0 = m._preKnife || null; m._preKnife = null;
    if (vis.pose0) { const keep = capturePose(m); mixPose(m, vis.pose0, 1); upd(root); vis.feet0 = feetOf(B); mixPose(m, keep, 1); upd(root); }
    else vis.feet0 = feetOf(B);
  }
  if (W <= 1e-3) {
    if (t < E && vis.pose0) mixPose(m, vis.pose0, 1, m._guard);
    return;
  }
  const F = frameOf(root);
  const fwd = F.l.clone();              // + about his left axis = lean forward
  // feet: where the clip put them at the start of the step, and where the idle stance puts them at the contact spot
  const pre = capturePose(m);
  const idle = neutral(m);
  if (idle) {
    mixPose(m, idle, 1, m._guard);
    strikeStep(m.real.inner.clip('idle'), B);
  }
  upd(root);
  // the idle stance at the contact spot (the step's end), carried over from where the root is drawn now
  const fin = new Vector3(P.to.x, 0, P.to.z).addScaledVector(dir, extra);
  fin.y = world.groundY ? world.groundY(fin.x, fin.z) + (rec.a.y || 0) : root.position.y;
  const qFin = new Quaternion().setFromAxisAngle(F.u, headingToRotY(P.to.h));
  const Tcur = root.matrixWorld.clone(), D = new Matrix4().compose(fin, qFin, new Vector3(1, 1, 1)).multiply(Tcur.clone().invert());
  const qD = qFin.clone().multiply(wq(root).invert());
  const feetEnd = feetOf(B);
  for (const sd of ['l', 'r']) { feetEnd[sd].p.applyMatrix4(D); feetEnd[sd].q.premultiply(qD); }
  // step targets: lead foot first, then the trail foot (lifted on an arc); after it, planted at the contact stance
  // Keep the lead knee outside the other man's stance. Use the final
  // heading even while the step is arcing around him.
  const left = new Vector3(1, 0, 0).applyQuaternion(qFin), forward = new Vector3(0, 0, 1).applyQuaternion(qFin);
  feetEnd.l.p.addScaledVector(left, behind ? 0.17 : 0.125).addScaledVector(forward, behind ? -0.21 : -0.19);
  if (!behind) feetEnd.r.p.addScaledVector(forward, -0.285).addScaledVector(left, 0.165);
  if (world.groundY) for (const sd of ['l', 'r']) feetEnd[sd].p.y += world.groundY(feetEnd[sd].p.x, feetEnd[sd].p.z) - (fin.y - (rec.a.y || 0));
  const step = Math.hypot(P.to.x - P.from.x, P.to.z - P.from.z) + Math.abs(extra) > 0.08;
  const feet = { l: { ...feetEnd.l }, r: { ...feetEnd.r } };
  if (step && t < c + 0.08) {
    const kL = smooth(advance / Math.max(0.05, c * 0.68)), kR = ramp(advance, c * 0.3, c + 0.05);
    for (const [sd, k] of [['l', kL], ['r', kR]]) {
      const a0 = vis.feet0[sd], a1 = feetEnd[sd];
      const p = a0.p.clone().lerp(a1.p, k).addScaledVector(F.u, KK.lift * Math.sin(Math.PI * clamp(k, 0, 1)));
      feet[sd] = { p, q: a0.q.clone().slerp(a1.q, k) };
    }
  }
  // the attacker's own crouch / lean
  const sagFollow = behind ? ramp(t, H + 0.02, H + 0.3) * (1 - ramp(t, E - 0.02, E + 0.2)) : 0;
  // a taller man (or one standing uphill) bends his knees to the victim's height: his shoulders a hand's breadth over
  // the victim's mouth (behind) / collar (front)
  const vRef = behind ? at(VB, 'Head', VM.mouth).y : wp(VB.upperarm_r).y;
  const tall = clamp(wp(B.upperarm_l).y - vRef - (behind ? 0.03 : 0.08), 0, 0.14) * ramp(t, c - 0.2, c + 0.05);
  const drop = 0.035 * ramp(t, c - 0.1, c + 0.05) + tall + 0.08 * sagFollow;
  const meet = ramp(t, c - 0.18, c - 0.02);
  const pel = wp(B.pelvis).addScaledVector(F.u, -drop);
  if (!behind) {
    // A winter coat carries its belt kit outside the wool. Keep space
    // during the wind-up and close it as the guard rocks back.
    const room = coat ? 0.04 * (1 - ramp(t, H - 0.095, H)) : 0;
    pel.addScaledVector(F.f, -(0.015 + room) * meet).addScaledVector(F.l, 0.05 * meet);
  }
  if (behind && t < c) {
    const point = new Vector3(root.position.x - P.v.x, 0, root.position.z - P.v.z).normalize();
    // As the feet leave the narrower ready stance, hold the hips back
    // until the lead knee has cleared the stock on the guard's shoulder.
    pel.addScaledVector(point, (0.265 + 0.03 * across) * Math.sin(Math.PI * phase));
  }
  setPelvisWorld(m, B, pel);
  rec.vis.drop = drop;
  // ---- hand targets on the victim's body as posed this frame
  const vRight = vF.l.clone().negate();
  const wl = ramp(t, Math.max(c - 0.2, 0), c + (behind ? 0.10 : 0.06)) * (1 - ramp(t, E - 0.02, E + 0.2));
  const wr = ramp(t, Math.max(c - 0.22, behind ? 0.002 : 0), c + (behind ? 0.145 : 0.03)) * (1 - ramp(t, E - 0.02, E + 0.22));
  const T = {};
  if (wl > 1e-3) {
    if (behind) {   // left palm over his mouth and chin, flat on his face, fingers across to his right
      const mouth = at(VB, 'Head', VM.mouth).lerp(at(VB, 'Head', VM.chin), 0.3);
      const hf = faceDir(VB, VM);
      // Cup the jaw from below the brim, clearing the cheek before
      // lifting the wrist away from the shoulder as he starts to fall.
      const reach = 1 - ramp(t, c - 0.08, c + 0.072) + ramp(t, H + 0.005, E + 0.015);
      const target = mouth.addScaledVector(vF.l, 0.335 * reach).addScaledVector(hf, 0.037 + 0.06 * Math.sin(Math.PI * reach))
        .addScaledVector(F.u, (-0.13 + 0.09 * ramp(t, H + 0.215, H + 0.31)) * reach);
      // Dip the elbow once the wrist is inside the brim. Lift it
      // again as the jaw clears, before the guard's shoulders fall.
      const bend = ramp(t, c + 0.08, H) * (1 - ramp(t, H + 0.075, H + 0.165));
      T.l = { target, fDir: vRight.clone().addScaledVector(F.u, 0.43), nDir: hf.clone().negate(), pole: [1, -0.3 - 0.14 * bend, -0.03] };
    } else {        // left hand on his right collar, fingers over the shoulder
      const col = wp(VB.clavicle_r || VB.upperarm_r).lerp(wp(VB.upperarm_r), 0.96)
        .addScaledVector(F.u, 0.042).addScaledVector(vF.f, 0.142).addScaledVector(F.l, 0.085);
      const reach = 1 - ramp(t, c - 0.08, c + 0.02);
      T.l = { target: col.addScaledVector(F.f, -0.18 * reach), fDir: F.u.clone().addScaledVector(F.f, 0.4), nDir: F.f.clone(), pole: [0.4, -0.5, -0.15] };
    }
    T.l.q = handQ(B, 'l', T.l.fDir, T.l.nDir);
    T.l.wrist = T.l.target.clone().sub(T.l.q.off.clone().applyQuaternion(T.l.q.q));
  }
  const knife = m.real.inner.weapon, tipS = knife?.visible !== false ? knife?.userData?.sockets?.tip : null, gripS = knife?.userData?.sockets?.grip_r;
  if (wr > 1e-3 && tipS) {
    const hq = wq(B.hand_r), hp = wp(B.hand_r), inv = hq.clone().invert();
    const tipOff = wp(tipS).sub(hp).applyQuaternion(inv);
    const blade = wp(tipS).sub(gripS ? wp(gripS) : hp);
    const length = blade.length(), ax = blade.applyQuaternion(inv).normalize();
    let tip, d, pole;
    if (behind) {
      const th = at(VB, 'neck_01', VM.throat);
      const hf = VM.neckFwd.clone().applyQuaternion(wq(VB.neck_01)).setY(0).normalize();
      // round his right side to the front of his neck: the tip set at the front of the throat, driven in at the hit
      // (into the front of the neck, angled in toward the spine), then drawn across it to his left
      const u = ramp(t, c - 0.04, H - 0.1), inn = ramp(t, H - 0.08, H), past = ramp(t, H + 0.01, H + 0.14);
      d = vF.l.clone().addScaledVector(hf, -0.13).addScaledVector(F.u, -0.129).normalize();
      tip = th.clone().addScaledVector(d, -0.06 * (1 - inn) + 0.012 * inn).addScaledVector(vRight, 0.14 * (1 - u)).addScaledVector(hf, 0.08 * (1 - u))
        .addScaledVector(vF.l, -0.025 * past).addScaledVector(F.u, 0.030).addScaledVector(hf, 0.003);
      // Lift the point over a raised collar when the guard buckles.
      tip.addScaledVector(F.u, 0.030 * ramp(t, H, H + 0.068) * (1 - ramp(t, H + 0.12, H + 0.22)));
      // Turn the point out around the grip before lowering the elbow.
      // A vertical withdrawal would drag the knife down through the kit.
      const withdraw = ramp(t, H + 0.045, H + 0.21);
      tip.addScaledVector(d, -length);
      d.applyAxisAngle(F.u, -1.15 * withdraw);
      tip.addScaledVector(d, length).addScaledVector(hf, 0.042 * withdraw).addScaledVector(vRight, 0.13 * withdraw);
      pole = [-0.55, -0.3, -0.1];
    } else {
      // a low thrust in under his ribs from the attacker's right hip: the fist beside the bellies, the blade angled
      // forward, up and in to the middle (the tip in at his belly front, a little to his left)
      const belly = bellyTarget(VB, VM, vF);
      const wind = ramp(t, c - 0.12, H - 0.16) * (1 - ramp(t, H - 0.12, H - 0.01)), inn = ramp(t, H - 0.05, H);
      d = F.f.clone().multiplyScalar(0.55).addScaledVector(F.u, 0.4).addScaledVector(F.l, 0.75).normalize();
      tip = belly.clone().addScaledVector(d, -0.2 * wind + 0.035 * inn - 0.03 * (1 - inn) * (1 - wind)).addScaledVector(F.u, -0.03 * (1 - inn));
      tip.addScaledVector(F.u, -0.016 * ramp(t, H, H + 0.046));
      tip.addScaledVector(d, -0.065 * ramp(t, H + 0.13, H + 0.27));
      pole = [-0.4, -0.45, -0.3];
    }
    // The grip runs from the little finger to the index finger.
    // Use the elbow side of the forearm to pick the wrist roll about
    // the blade. The old palm normal folded the wrist back on itself.
    const heel = tipOff.clone().addScaledVector(ax, -length);
    const grip = tip.clone().addScaledVector(d, -length);
    const elbow = wp(B.upperarm_r).addScaledVector(F.f, 0.06).addScaledVector(F.l, -0.18).addScaledVector(F.u, -0.20);
    const q = alignHand(ax, heel, d, grip.clone().sub(elbow));
    const reserve = grip.clone().addScaledVector(d, -0.055);
    T.r = { tip, q, pole, reserve, wrist: tip.clone().sub(tipOff.clone().applyQuaternion(q)), tipS };
  }
  // ---- lean (and turn the shoulders) until both hands reach their targets
  const reachLen = 0.97 * M.arm;
  const short = () => Math.max(T.l ? wp(B.upperarm_l).distanceTo(T.l.wrist) - reachLen : 0, T.r ? wp(B.upperarm_r).distanceTo(behind ? T.r.reserve : T.r.wrist) - reachLen : 0);
  const spineLean = (x) => { turn(m, B.spine_01, fwd, x * 0.3); turn(m, B.spine_02, fwd, x * 0.35); turn(m, B.spine_03, fwd, x * 0.35); };
  // Stagger the heads laterally and lead with the shoulders. Reaching
  // entirely by pitching the spine forced the skull through the helmet.
  let lean = behind ? (0.07 + extra * 0.6) * meet : 0.02 * meet;
  const reachScale = ramp(M.arm, 0.525, 0.60);
  turn(m, B.spine_01, F.f, (behind ? 0.10 + 0.08 * reachScale : -0.22) * meet);
  spineLean(lean);
  const hug = (behind ? 1.45 : 0.7) * Math.max(wl, wr);
  turn(m, B.clavicle_l, F.u, (behind ? -0.42 : -0.3) * hug);
  turn(m, B.clavicle_r, F.u, (behind ? 0.47 : 0.3) * hug);
  // (the reach lean comes in with the hands, never ahead of them)
  let more = 0;
  for (let it = 0; it < 3 && (T.l || T.r); it++) {
    const over = short();
    if (over <= 0.004) break;
    const dm = clamp(over / 0.5, 0, (behind ? 0.20 + 0.033 * (1 - reachScale) : 0.04) - lean - more);
    if (dm <= 1e-3) break;
    spineLean(dm); more += dm;
  }
  const wReach = Math.max(T.l ? wl : 0, T.r ? wr : 0);
  if (more > 0 && wReach < 0.999) spineLean(-more * (1 - wReach));
  lean += more * wReach;
  rec.vis.lean = lean; rec.vis.short = short();
  if (!behind) {
    turn(m, B.spine_03, F.u, 0.14 * ramp(t, H - 0.2, H)); // right shoulder into the thrust
    // face to face: his head past the victim's, over the victim's right shoulder (to his own left)
    const hb = ramp(t, c - 0.1, c + 0.05) * (1 - ramp(t, E - 0.02, E + 0.2));
    turn(m, B.neck_01, F.f, -0.16 * hb); turn(m, B.Head, F.f, -0.12 * hb); turn(m, B.Head, F.u, 0.3 * hb);
  }
  if (behind) {   // his head beside the victim's (the victim's head pulled back onto his left shoulder): to his right
    const hb = ramp(t, c - 0.1, c + 0.05) * (1 - ramp(t, E - 0.02, E + 0.2));
    turn(m, B.neck_01, F.f, 0.24 * hb); turn(m, B.Head, F.f, 0.18 * hb); turn(m, B.Head, F.u, -0.35 * hb);
    turn(m, B.neck_01, fwd, -0.12 * hb);
  }
  legsTo(m, B, F, feet, behind ? 0.12 : 0.56);
  const poleAt = (s, p) => wp(B['upperarm_' + s]).addScaledVector(F.l, p[0]).addScaledVector(F.u, p[1]).addScaledVector(F.f, p[2]);
  // Solve a curved path for each wrist before IK. Blending only the
  // final bone rotations swept hands through the guard as the pose faded.
  const reach = (s, target, w, q) => {
    const a = B['upperarm_' + s], b = B['lowerarm_' + s], hand = B['hand_' + s];
    const side = s === 'l' ? 1 : -1, arc = 4 * w * (1 - w);
    const aim = wp(hand).lerp(target.wrist, w);
    if (behind) {
      const shoulder = wp(a);
      const lift = ramp(w, 0, 0.54) * (1 - ramp(w, 0.52, 0.9));
      aim.y += (Math.max(target.wrist.y, shoulder.y + 0.11) - aim.y) * lift;
      aim.addScaledVector(F.l, side * arc * 0.21);
      // Keep enough bend to pass the elbow around the helmet.
      if (s === 'l') aim.sub(shoulder).clampLength(0, M.arm * (0.858 + 0.03 * reachScale)).add(shoulder);
    } else {
      aim.addScaledVector(F.l, side * arc * (s === 'l' ? 0.14 : 0.055)).addScaledVector(F.f, -0.14 * arc);
    }
    limbIK(m, a, b, hand, aim, poleAt(s, target.pole), ramp(w, 0, behind ? 0.15 : 0.3), wq(hand).slerp(q, w));
  };
  if (T.l) reach('l', T.l, wl, T.l.q.q);
  if (T.r) {
    reach('r', T.r, wr, T.r.q);
    rec.vis.tipErr = wp(T.r.tipS).distanceTo(T.r.tip);
  }
  // blend the whole overlay over his own clip (in at the start, from the last pose shown before the action: the stab
  // clip's first frame jumps; out after the action)
  const src = t < E && vis.pose0 ? vis.pose0 : pre;
  if (W < 0.999 && src) mixPose(m, src, 1 - W, m._guard);
}

/** Where the blade goes in from the front: his belly front (spine_02 frame), a little to his left and up (under the ribs). */
const bellyTarget = (VB, VM, vF) => at(VB, 'spine_02', VM.belly).addScaledVector(vF.l, 0.07).add(new Vector3(0, 0.05, 0));

/** His face direction (world, tilted with his head). */
const faceDir = (B, M) => M.face.clone().applyQuaternion(wq(B.Head)).normalize();

/** Palm normal of hand s (world, out of the palm): fingers × (index → pinky) is the palm side of a UAL left hand and
 *  the back of a right hand (measured on the idle pose: the palms face the thighs). */
function palmNormal(B, s) {
  const h = wp(B['hand_' + s]), f = wp(B['middle_01_' + s] || B['hand_' + s]).sub(h).normalize();
  const side = wp(B['index_01_' + s] || B['hand_' + s]).sub(wp(B['pinky_01_' + s] || B['hand_' + s])).normalize();
  return new Vector3().crossVectors(f, side).normalize().multiplyScalar(s === 'l' ? 1 : -1);
}

/** World rotation of hand s with its fingers along fDir and its palm facing nDir; `off` = wrist → palm centre (hand frame). */
function handQ(B, s, fDir, nDir) {
  const h = B['hand_' + s], inv = wq(h).invert(), hp = wp(h);
  const mid = B['middle_01_' + s] || h;
  const fL = wp(mid).sub(hp).applyQuaternion(inv).normalize();
  const nL = palmNormal(B, s).applyQuaternion(inv);
  const off = wp(mid).sub(hp).multiplyScalar(0.55).applyQuaternion(inv).addScaledVector(nL, 0.012);
  return { q: alignHand(fL, nL, fDir, nDir), off };
}

// ------------------------------------------------------------------ measurement (tests / tools)

/**
 * Contact metrics of a kill as drawn now: torso (spine_03) horizontal distance, chest-to-back surface gap (behind) /
 * chest-to-chest gap (front), the attacker's left palm to the victim's mouth, the knife tip to his throat / belly.
 */
export function pairMetrics(a, v) {
  const am = a?.model, vm = v?.model;
  if (!realBody(am) || !realBody(vm)) return null;
  const AB = bonesOf(am), VB = bonesOf(vm), AM = contactMarks(am), VM = contactMarks(vm);
  const s3a = wp(AB.spine_03), s3v = wp(VB.spine_03);
  const hd = (p, q) => Math.hypot(p.x - q.x, p.z - q.z);
  const palm = wp(AB.hand_l).lerp(wp(AB.middle_01_l || AB.hand_l), 0.55);
  const mouth = at(VB, 'Head', VM.mouth), throat = at(VB, 'neck_01', VM.throat);
  const tipS = am.real.inner.weapon?.userData?.sockets?.tip, tip = tipS && am.real.inner.weapon.visible !== false ? wp(tipS) : null;
  const vr = vm.root, ar = am.root;
  const vF = frameOf(vr), aF = frameOf(ar);
  // surface gap along the line between the two roots, at chest height (the bodies as posed now): the attacker's chest
  // to the victim's back (from behind) / chest (from the front); < 0 = pressed in
  const line = new Vector3(ar.position.x - vr.position.x, 0, ar.position.z - vr.position.z);
  const dist = line.length(); line.normalize();
  const behindSide = line.dot(vF.f) < 0;
  const vSurf = at(VB, 'spine_03', behindSide ? VM.backPt : VM.chestPt), aSurf = at(AB, 'spine_03', AM.chestPt);
  const gap = aSurf.clone().sub(vSurf).dot(line);
  const belly = bellyTarget(VB, VM, vF);
  return {
    torso: hd(s3a, s3v), torso3d: s3a.distanceTo(s3v), gap, root: dist,
    palmMouth: palm.distanceTo(mouth), tipThroat: tip ? tip.distanceTo(throat) : null, tipBelly: tip ? tip.distanceTo(belly) : null,
    aFacing: Math.atan2(aF.f.z, aF.f.x), vFacing: Math.atan2(vF.f.z, vF.f.x),
  };
}

/** Pose helpers shared with the Spy's paired actions (art/spy-actions.js). */
export { setWQ, turn, setPelvisWorld, snap, writeBlend, limbIK, frameOf, legsTo, feetOf, alignHand, palmNormal, handQ, at, wp, wq, faceDir, finish, ORDER };
