/**
 * The Spy's hands-on actions, drawn (abilities/spy-actions.js; user 2026-10-07: "The animation of the spy grabbing
 * clothes or injecting poison should be as realistic as possible"). Visual only: a post pass over the skeletons after
 * every model's own update (Game.render → spyActionsFrame, after the knife pass), through each model's BoneGuard
 * (pose-blend.js), so the mixer takes over again cleanly the frame the pass stops. Everything is a function of the sim
 * record and the interpolated sim time, plus the garment cloths stepped on that clock: deterministic stepping draws the
 * same frames.
 *
 *  INJECTION, FROM BEHIND  the step in to chest-on-back contact (leg IK, lead foot then trail foot) while her right hand
 *    takes the syringe out of her inside breast pocket; her left palm clamps over his mouth and nose and pulls his head
 *    back onto her left shoulder (his throat's right side bared), her right fist brings the needle round to the side of
 *    his neck — the point at the carotid, driven in 12 mm — and her thumb presses the plunger home; he stiffens (back
 *    arched, head jerked), grabs at her forearms, kicks and shakes, goes limp; her arms go under his armpits and she
 *    lowers him — knees giving, sitting, laid back (key poses built on his own skeleton, blended in world space) — onto
 *    his back as she steps back and goes down on one knee behind his head; she lets go, stands, and puts the syringe
 *    back in her pocket. He ends exactly in the pose the mixer shows of his corpse (the 'dead' clip at the sim's corpse
 *    spot), so the settle ragdoll takes over as for any man who fell on his back. Let go early (a move order after the
 *    kill): he slumps into the death clip at once.
 *  INJECTION, FROM THE FRONT  her left hand on his collar, the needle into the left side of his neck at a forearm's
 *    length; he clutches her wrist, struggles, goes limp and crumples while she holds his collar with both hands, then
 *    she lets him go and the death clip (the fall back) takes over from the crumple.
 *  UNIFORM FROM A CLOTHESLINE  both hands to the near corners of the tunic and the trousers (each garment's Verlet cloth
 *    pinned to the palm from then on), the pegs popping one after the other, the two rolled up under her left arm, the
 *    officer's cap lifted off its peg and handed to her left hand; the side-shuffle behind the shirt / the towel (ducking
 *    under the line if that is the other side); then the dressing: her own cap off (the outfit's own headgear mesh as a
 *    loose prop) and into the bundle, the officer's cap from her left hand onto her head (seated exactly where the
 *    disguise's cap sits, which then shows), the tunic out of the bundle by its collar (a cloth hanging from her hand),
 *    shaken out and swung round her back, her arms into the sleeves — the outfit changes there (the sim's swap) — the
 *    buttons, a tug at the hem, a touch to the visor.
 *  UNIFORM FROM THE KIT (U)  the bundle from behind her right hip under her left arm, the cap off it into her left
 *    hand, then the same dressing.
 *
 * Measurements for tests and tools: injectMetrics() (needle point to the carotid point, palm to the mouth, chest-to-back
 * gap, the plunger), dressMetrics() (hands to the garments, which garments are still on the line, the props).
 * @module art/spy-actions
 */
import * as THREE_REF from 'three';
import { Vector3, Quaternion, Matrix4, Object3D } from 'three';
import { samplePose, clipPose, capturePose, mixPose } from './pose-blend.js';
import { headingToRotY, lerpAngle } from '../core/math.js';
import { realBody, contactMarks, setWQ, turn, setPelvisWorld, snap, writeBlend, limbIK, frameOf, legsTo, feetOf, alignHand,
  palmNormal, handQ, at, wp, wq, faceDir, finish } from './knife-kill.js';
import { clearBrims, slideRifle, shareTurn, seatLimb } from './spy-clearance.js';
import { faceSupport, neckContact } from './neck-contact.js';
import { setSyringeFill, TIP_Z } from './syringe-prop.js';
import { fittingTurn } from '../render/eye-uniform.js';
import { makeGarment as makeGarmentRef, makeOfficerCap as makeOfficerCapProp, LAUNDRY } from './clothesline.js';
import { DRESS } from '../abilities/spy-actions.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
const ramp = (t, a, b) => smooth((t - a) / Math.max(1e-6, b - a));
const bump = (t, a, b) => { const x = clamp((t - a) / Math.max(1e-6, b - a), 0, 1); return Math.sin(Math.PI * x); };
const BASE_UMW = Object3D.prototype.updateMatrixWorld;
const upd = (o) => BASE_UMW.call(o, true);
const bonesOf = (m) => m?.real?.inner?.bones || null;
const lerpRot = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;
const _sv = new Vector3();

/** Visual timeline constants (s, relative to the record's own times). */
export const SA = Object.freeze({
  aIn: 0.12,         // the overlay blends in over the pre-action pose
  aOut: 0.3,         // …and out after the action
  pocket: [0.0, 0.07, 0.11],  // right hand to the breast pocket, the syringe out, the hand away
  vEndBehind: 1.25,  // victim drawn this long after the hit at most (behind: on his back by then)
  vEndFront: 0.95,
});

// ------------------------------------------------------------------ the pass

/**
 * Pose every Spy action under way (Game.render, after the knife pass).
 * @param {object} world @param {number} [alpha] sim interpolation of this frame @param {number} [simDt]
 */
export function spyActionsFrame(world, alpha = 1, simDt = 1 / 60) {
  const list = world?.spyActs;
  if (!list?.length) return;
  const now = world.time - (1 - clamp(alpha, 0, 1)) * simDt;
  for (let i = list.length - 1; i >= 0; i--) {
    const rec = list[i];
    // A replacement order can evict the previous record between
    // renders. Release its clothes before looking up the next set.
    const last = wardrobe.get(rec.a);
    if (last && last !== rec) endRecord(last);
    let keep = false;
    try { keep = rec.kind === 'inject' ? injectFrame(world, rec, now) : dressFrame(world, rec, now); } catch (e) { console.warn('[spy-actions]', e?.stack || e); }
    if (!keep) { try { endRecord(rec); } catch { /* best effort */ } list.splice(i, 1); }
  }
}

// Rewind discards every action, including a uniform already off the line.
// Put its meshes back on their original parents before the next draw.
export function releaseSpyActions(world) {
  const list = world?.spyActs;
  while (list?.length) {
    const rec = list.pop();
    if (rec.mode === 'line') rec.taken = null;
    endRecord(rec);
  }
}

const wardrobe = new WeakMap();
function endRecord(rec) {
  if (wardrobe.get(rec.a) === rec) wardrobe.delete(rec.a);
  const v = rec.vis;
  if (!v) return;
  if (v.pressure) v.pressure.w = 0;
  for (const o of v.objects || []) { o.removeFromParent(); o.traverse?.((q) => { if (q.isMesh && q.userData.ownGeo) q.geometry.dispose(); }); }
  v.objects = [];
  if (rec.kind === 'dress') dressCleanup(rec);
}

// ------------------------------------------------------------------ shared pieces

/** Overlay weight of the attacker / the dresser: in from the start, out after `end` or a quick blend once she walks off. */
function overlayW(rec, t, end, enter = SA.aIn) {
  const vis = rec.vis, a = rec.a;
  if (vis.walkAt == null && (rec.cancelled != null || (t > end && (a.path || a._moving)))) vis.walkAt = Math.max(t, rec.cancelled ?? 0);
  return ramp(t, 0, enter) * (1 - ramp(t, end, end + SA.aOut)) * (vis.walkAt != null ? 1 - ramp(t, vis.walkAt, vis.walkAt + 0.15) : 1);
}

/**
 * The pose she was shown in before the action (the action clip's first frame jumps), captured once — after getting up
 * by the line (rec.afterStand) the pose of the moment, not the one she walked up in lying down.
 */
function pose0Of(m, vis, rec = null) {
  if (vis.pose0 === undefined) { vis.pose0 = (!rec?.afterStand && m._preKnife) || capturePose(m); m._preKnife = null; }
  return vis.pose0;
}

/** Flex the four fingers of hand s by k (0 open … 1 a fist round a 15 mm bar) and the thumb by kt (about the palm). */
function curl(m, B, s, k, kt = 0) {
  if (Math.abs(k) <= 1e-3 && kt <= 1e-3) return;
  const n = palmNormal(B, s);
  for (const f of ['index', 'middle', 'ring', 'pinky']) {
    const amt = [1.15, 1.45, 1.05];
    for (let j = 1; j <= 3; j++) {
      const b = B[`${f}_0${j}_${s}`], nx = B[`${f}_0${j + 1}_${s}`] || B[`${f}_0${j}_leaf_${s}`];
      if (!b || !nx) continue;
      const d = wp(nx).sub(wp(b)).normalize();
      const ax = new Vector3().crossVectors(d, n);
      if (ax.lengthSq() < 1e-8) continue;
      turn(m, b, ax.normalize(), amt[j - 1] * k);
    }
  }
  if (kt > 1e-3) {
    const t1 = B['thumb_01_' + s], t2 = B['thumb_02_' + s];
    if (t1 && t2) {
      const d = wp(t2).sub(wp(t1)).normalize(), ax = new Vector3().crossVectors(d, n);
      if (ax.lengthSq() > 1e-8) { turn(m, t1, ax.normalize(), 0.5 * kt); turn(m, t2, ax, 0.6 * kt); }
    }
  }
}

// Art-space targets in millimetres, relative to the glass barrel. Keep
// the index behind the flange and space the other fingers around the
// cylinder. Each link swings about its own pivot and keeps its length.
const BARREL_FIT = {
  index: [[32, -13, -37], [12, -25, -37], [-23, -4, -30]],
  middle: [[21, -8, -14], [-2, -23, -11], [-36, 0, -14]],
  ring: [[24, -16, 7], [-4, -28, 7], [-29, -6, 3]],
  pinky: [[30, 9, 22], [16, -21, 24], [-19, -22, 26]],
};
function closeGrip(m, B, barrel, k) {
  if (k <= .001) return;
  const pivot = new Vector3(), from = new Vector3(), to = new Vector3();
  const rotation = new Quaternion(), weight = new Quaternion();
  for (const finger in BARREL_FIT) {
    const row = BARREL_FIT[finger];
    for (let j = 1; j <= 3; j++) {
      const joint = B[finger + '_0' + j + '_r'], next = B[finger + (j === 3 ? '_04_leaf_r' : '_0' + (j + 1) + '_r')];
      if (!joint || !next) break;
      wp(joint, pivot);
      wp(next, from).sub(pivot).normalize();
      to.fromArray(row[j - 1]).multiplyScalar(.001).applyMatrix4(barrel.matrixWorld).sub(pivot).normalize();
      rotation.setFromUnitVectors(from, to);
      setWQ(m, joint, weight.identity().slerp(rotation, k).multiply(wq(joint)));
    }
  }
}

// Move pronation out of the narrow band between the cuff and palm.
// A rotation about the line between joints leaves both centres still.
// Counter-rotate the child so the wrist socket and barrel keep their
// solved orientation. Let the upper sleeve share part of the turn.
function sleeveRoll(m, B, k) {
  if (!k) return;
  const { upperarm_r: upper, lowerarm_r: elbow, hand_r: wrist } = B;
  const q = wrist.quaternion, axis = wrist.position.clone().normalize();
  const along = axis.x * q.x + axis.y * q.y + axis.z * q.z;
  const twist = 2 * Math.atan2(q.w < 0 ? -along : along, Math.abs(q.w));
  function share(parent, child, amount) {
    const spin = new Quaternion().setFromAxisAngle(child.position.clone().normalize(), twist * k * amount);
    m._guard?.touch(parent);
    m._guard?.touch(child);
    parent.quaternion.multiply(spin);
    child.quaternion.premultiply(spin.invert());
  }
  share(elbow, wrist, .61);
  share(upper, elbow, .22);
  upper.updateMatrixWorld(true);
}

/**
 * The syringe's transform in the right hand's local frame: a fist grip — the barrel across the palm from the index side
 * to the little finger's (tilted toward the knuckles), the needle out of the little finger's side, the finger flange over the
 * index finger, the plunger and its disc above the thumb. Cached per character.
 */
const GRIP = new Map();
function syringeGrip(m, B) {
  const id = m.characterId;
  if (GRIP.has(id)) return GRIP.get(id);
  const h = B.hand_r, hp = wp(h), hq = wq(h), inv = hq.clone().invert();
  const mid = wp(B.middle_01_r), idx = wp(B.index_01_r || B.hand_r), pky = wp(B.pinky_01_r || B.hand_r);
  const fwd = mid.clone().sub(hp).normalize(), lat = pky.clone().sub(idx).normalize(), n = palmNormal(B, 'r');
  const d = lat.clone().addScaledVector(fwd, .41).normalize();                 // the needle's way: out past the little finger
  const x = fwd.clone().addScaledVector(d, -fwd.dot(d)).normalize();            // the flange wings along the fingers
  const y = new Vector3().crossVectors(d, x);
  const q = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, d));
  const grip = hp.clone().lerp(mid, .69).addScaledVector(n, .025).addScaledVector(d, .024); // the barrel in the fist
  const out = { p: grip.sub(hp).applyQuaternion(inv), q: inv.clone().multiply(q) };
  GRIP.set(id, out);
  return out;
}
/** Hold the runtime's syringe in the fist (its local transform under hand_r), its plunger at `fill`, shown or not. */
function holdSyringe(m, B, show, fill) {
  const w = m.real.inner.weapon;
  if (!w || !/syringe/.test(w.name)) return null;
  const g = syringeGrip(m, B);
  if (w.parent !== B.hand_r) B.hand_r.add(w);
  w.position.copy(g.p); w.quaternion.copy(g.q); w.scale.set(1, 1, 1);
  w.visible = !!show;
  setSyringeFill(w, fill);
  w.updateMatrixWorld(true);
  return w;
}
/** Her right thumb on the plunger's disc (pressing along the barrel): two-bone IK of the thumb, its last joint aimed. */
function thumbOnDisc(m, B, w, k) {
  const a = B.thumb_01_r, b = B.thumb_02_r, c = B.thumb_03_r, leaf = B.thumb_04_leaf_r, disc = w?.getObjectByName('syringe_thumb');
  if (!a || !b || !c || !leaf || !disc || k <= 1e-3) return;
  w.updateMatrixWorld(true);
  // Roll the pad across the moving disc. The leaf sits beyond the
  // fleshy tip, and pointing the last bone back at the cap folds it
  // over the proximal joint. Offsets are in the tool's local frame.
  const q = wq(w), fill = w.userData.fill;
  const aim = new Vector3(-.229 + .587 * fill, .323 - .405 * fill, .706).normalize().applyQuaternion(q);
  const roll = new Vector3(.010 + .00944 * fill, .0064 + .00136 * fill, 0).applyQuaternion(q);
  const joint = wp(disc).add(roll).addScaledVector(aim, -.0275 - .0062 * fill);
  const pole = wp(a).add(new Vector3(-.756, .183, -.598).applyQuaternion(q));
  limbIK(m, a, b, c, joint, pole, k);
  const from = wp(leaf).sub(wp(c)).normalize();
  setWQ(m, c, new Quaternion().setFromUnitVectors(from, from.clone().lerp(aim, k).normalize()).multiply(wq(c)));
}

/** Needle point and axis (world) for the hand's current pose, and the hand-local offsets to aim it. */
function needleFrame(m, B) {
  const g = syringeGrip(m, B), hq = wq(B.hand_r), hp = wp(B.hand_r);
  const ax = new Vector3(0, 0, 1).applyQuaternion(g.q);                           // hand-local needle axis
  const tipL = g.p.clone().add(ax.clone().multiplyScalar(TIP_Z));                 // hand-local needle point
  return { ax, tipL, tip: tipL.clone().applyQuaternion(hq).add(hp), dir: ax.clone().applyQuaternion(hq) };
}

/** World rotation of the right hand that points the needle along `d` with the palm facing `n`, and the wrist position. */
function aimNeedle(m, B, tip, d, n) {
  const NF = needleFrame(m, B);
  const palmL = palmNormal(B, 'r').applyQuaternion(wq(B.hand_r).invert());
  const q = alignHand(NF.ax, palmL, d, n);
  return { q, wrist: tip.clone().sub(NF.tipL.clone().applyQuaternion(q)) };
}

// ------------------------------------------------------------------ injection

/** Carotid point on the side of his neck (world): the neck's side surface below the jaw, `side` +1 his left / -1 his right. */
function carotid(VB, VM, side) {
  const neck = wp(VB.neck_01), head = wp(VB.Head), th = at(VB, 'neck_01', VM.throat);
  const hf = VM.neckFwd.clone().applyQuaternion(wq(VB.neck_01)).normalize();
  const up = head.clone().sub(neck).normalize();
  const lat = new Vector3().crossVectors(up, hf).normalize();                    // his left (up × forward)
  // halfway between the throat's front and the neck's axis, out to the side of the neck (≈ 5 cm), at the jaw's angle
  const c = neck.clone().lerp(head, 0.5).lerp(th, 0.3);
  return { p: c.addScaledVector(lat, side * 0.052), out: lat.clone().multiplyScalar(side), hf, up };
}

function injectFrame(world, rec, now) {
  const a = rec.a, v = rec.v, am = a?.model, vm = v?.model, T = rec.T;
  const t = now - rec.t0;
  if (t < 0) return true;
  if (rec.missed) return false;
  const behind = rec.side === 'behind';
  const vEnd = T.hit + (behind ? SA.vEndBehind : SA.vEndFront);
  // the kill did not happen as drawn (she was shot before the hit, another bullet got him first)
  if ((a.alive === false && t < T.hit) || (v.alive === false && (v.killer !== a || v.deathCause !== 'injection'))) return false;
  rec.vis ||= {};
  if (rec.vis.pressure) rec.vis.pressure.w = 0;
  const aOn = t <= T.dur + SA.aOut + 0.25 && a.alive !== false && !a.removed && !(rec.vis.walkAt != null && t > rec.vis.walkAt + 0.2);
  const vOn = t <= vEnd && !v.removed && !v._rd && !v.bodyPose && v.state !== 'carried' && !v.carriedBy && (t < T.hit + 0.1 || v.alive === false);
  if (!aOn && !vOn) return false;
  if (!realBody(am) || !realBody(vm)) return t <= Math.max(vEnd, T.dur + SA.aOut + 0.25);
  const VB = bonesOf(vm), AB = bonesOf(am);
  const VM = contactMarks(vm), AM = contactMarks(am);
  if (!VM || !AM) return false;
  const sling = vOn ? victimInject(world, rec, vm, VB, VM, t) : undefined;
  if (aOn) attackerInject(world, rec, am, AB, AM, vm, VB, VM, t);
  else holdSyringe(am, AB, false, 1);
  if (vOn) victimHandsInject(rec, vm, VB, am, AB, t);
  if (vOn && aOn && behind) shareTurn(rec, vm, VB, am, AB, t);
  if (vOn) finish(vm);
  // Keep the sling pinned to the final shoulder pose.
  if (sling != null) vm.real.inner.portrait?.updateSling?.(sling);
  if (aOn) finish(am);
  rec.vis.last = t;
  return true;
}

/** Displayed heading of the victim at t (a frontal one turns to face her during the step). */
function victimHeading(rec, t) {
  const P = rec.plan;
  if (rec.side !== 'front') return P.v.h;
  return lerpAngle(P.v.h, P.vh, ramp(t, 0, Math.max(0.08, rec.T.close)));
}

/** World snapshot of the 'dead' clip pose with the root at `spot` (his corpse as the mixer will show it), cached. */
function deadSnap(m, B, rec, spot, y) {
  if (rec.vis.dead) return rec.vis.dead;
  const root = m.root, keepP = root.position.clone(), keepR = root.rotation.y, keep = capturePose(m);
  root.position.set(spot.x, y, spot.z); root.rotation.y = headingToRotY(spot.h);
  const dead = clipPose(m, 'dead', 0);
  if (dead) { for (const [k, q] of dead.q) if (B[k]) B[k].quaternion.copy(q); if (dead.pelvis) B.pelvis.position.copy(dead.pelvis); }
  upd(root);
  const S = snap(B);
  for (const [k, q] of keep.q) if (B[k]) B[k].quaternion.copy(q);
  if (keep.pelvis) B.pelvis.position.copy(keep.pelvis);
  root.position.copy(keepP); root.rotation.y = keepR; upd(root);
  return (rec.vis.dead = S);
}

const ARM = ['clavicle_l', 'upperarm_l', 'lowerarm_l', 'hand_l', 'clavicle_r', 'upperarm_r', 'lowerarm_r', 'hand_r'];
const LEGS = ['thigh_l', 'calf_l', 'foot_l', 'ball_l', 'thigh_r', 'calf_r', 'foot_r', 'ball_r'];
/** Lowering from behind (s after the hit) and its keys along it: sagging into a squat, sitting, laid back. */
const LOWER = [0.32, 0.92], LOWER_K = [0.38, 0.72];

/**
 * World-space key poses of the lowering, built once on his own skeleton (then put back): `sag` — his knees given
 * (hips 0.42 m lower, a little back, feet where they stood), leaning back against her, head lolling, upper arms raised by
 * her arms under his armpits; `sit` — on the ground, his torso raised 45° off his corpse pose about the hips, legs out,
 * chin on his chest, arms as in the sag; `dead` — his corpse pose.
 */
function lowerKeys(m, B, rec, F, gy) {
  if (rec.vis.keys) return rec.vis.keys;
  const P = rec.plan, root = m.root, keep = capturePose(m), keepP = root.position.clone(), keepR = root.rotation.y;
  const put = (pose) => { if (!pose) return; for (const [k, q] of pose.q) if (B[k]) B[k].quaternion.copy(q); if (pose.pelvis) B.pelvis.position.copy(pose.pelvis); upd(root); };
  const dead = deadSnap(m, B, rec, P.lie, gy(P.lie.x, P.lie.z));
  // sag: from his idle at where he stood
  root.position.set(P.v.x, gy(P.v.x, P.v.z), P.v.z); root.rotation.y = headingToRotY(P.v.h); upd(root);
  put(rearIdle(m));
  const back = F.l.clone(), feet = feetOf(B);
  setPelvisWorld(m, B, wp(B.pelvis).addScaledVector(F.u, -0.42).addScaledVector(F.f, -0.07));
  legsTo(m, B, F, feet);
  turn(m, B.spine_01, back, -0.14); turn(m, B.spine_02, back, -0.1); turn(m, B.spine_03, back, -0.06);
  turn(m, B.neck_01, back, 0.38); turn(m, B.Head, back, 0.24); turn(m, B.Head, F.f, 0.18);
  turn(m, B.upperarm_l, F.f, 0.3); turn(m, B.upperarm_r, F.f, -0.3);   // lifted a little by her arms under his
  turn(m, B.lowerarm_l, back, 0.35); turn(m, B.lowerarm_r, back, 0.35);
  const sag = snap(B);
  // sit: his corpse pose with the torso raised about the hips, the legs left lying out, a slight bend at the knees
  root.position.set(P.lie.x, gy(P.lie.x, P.lie.z), P.lie.z); root.rotation.y = headingToRotY(P.lie.h); upd(root);
  put(clipPose(m, 'dead', 0));
  const legs = LEGS.map((n) => [n, B[n] ? wq(B[n]) : null]);
  const pivot = wp(B.thigh_l).lerp(wp(B.thigh_r), 0.5);
  const R = new Quaternion().setFromAxisAngle(F.l, 0.8);               // + about his left axis: head up, toward his feet
  setPelvisWorld(m, B, wp(B.pelvis).sub(pivot).applyQuaternion(R).add(pivot).addScaledVector(F.u, 0.03));
  setWQ(m, B.pelvis, R.clone().multiply(wq(B.pelvis)));
  for (const [n, q] of legs) if (q) setWQ(m, B[n], q);
  turn(m, B.thigh_l, F.l, -0.18); turn(m, B.thigh_r, F.l, -0.22); turn(m, B.calf_l, F.l, 0.3); turn(m, B.calf_r, F.l, 0.36);
  turn(m, B.neck_01, F.l, 0.45); turn(m, B.Head, F.l, 0.3); turn(m, B.Head, F.f, -0.12);
  const sit = snap(B);
  for (const n of ARM) sit.q.set(n, sag.q.get(n).clone());             // her arms still under his
  for (const [k, q] of keep.q) if (B[k]) B[k].quaternion.copy(q);
  if (keep.pelvis) B.pelvis.position.copy(keep.pelvis);
  root.position.copy(keepP); root.rotation.y = keepR; upd(root);
  return (rec.vis.keys = { sag, sit, dead });
}

function victimInject(world, rec, m, B, M, t) {
  const P = rec.plan, T = rec.T, H = T.hit, c = T.close, N = T.needle, root = m.root, body = m._body?.();
  const behind = rec.side === 'behind';
  const L = t >= H ? snap(B) : null;               // the mixer's pose as the sim placed him (the death clip at his corpse spot)
  const simPos = root.position.clone(), simRotY = root.rotation.y;
  const gun = m.real.inner.weapon, gunW = gun?.visible !== false ? gun?.matrixWorld.clone() : null;
  if (gun && gunW && (!rec.vis.gunRel || t < c - 0.16)) {
    rec.vis.gunRel = B.spine_03.matrixWorld.clone().invert().multiply(gunW);
    rec.vis.slung = m.real.inner.slingSeat > .5;
  }
  const gy = (x, z) => (world.groundY ? world.groundY(x, z) + (rec.v.y || 0) : simPos.y);
  // drawn where he was held (the lowering is written in world space: his hips go straight down where he stood)
  const down = behind ? ramp(t, H + LOWER[0], H + LOWER[1]) : 0;
  root.position.set(P.v.x, gy(P.v.x, P.v.z), P.v.z);
  root.rotation.y = headingToRotY(victimHeading(rec, t));
  const out = behind ? 0 : ramp(t, H + 0.3, H + 0.55);   // front: into the death clip (the fall back)
  if (!behind && t >= H) { root.position.lerp(simPos, ramp(t, H + 0.3, H + 0.9)); root.rotation.y = lerpRot(root.rotation.y, simRotY, out); }
  upd(root);
  if (body && body !== root && (body.position.lengthSq() > 0 || body.quaternion.w < 1 - 1e-9)) { m._guard?.touch(body); body.position.set(0, 0, 0); body.quaternion.identity(); upd(root); }
  const F = frameOf(root);
  const idle = behind ? rearIdle(m) : clipPose(m, 'idle');
  const free = behind && m.real.inner.clipAlias?.idle === 'idle_hands_back';
  const wb = t >= H ? 1 : free ? ramp(t, 0, .2) : ramp(t, c - 0.16, c - 0.02);
  if (idle && wb > 1e-3) mixPose(m, idle, wb, m._guard);
  upd(root);
  const g = ramp(t, c - 0.06, c + 0.1);
  const back = F.l.clone();                        // + about his left axis = pitch forward
  const stiff = ramp(t, N, N + 0.07) * (1 - ramp(t, H + 0.12, H + 0.3));
  const struggle = ramp(t, N + 0.04, N + 0.12) * (1 - ramp(t, H + 0.12, H + 0.32));
  const limp = ramp(t, H + 0.18, H + 0.36);
  const sh = (f, ph) => Math.sin((t * f + ph) * Math.PI * 2);
  if (behind) {
    if (down < 1) {
      // held: his head pulled back by the palm over his mouth, tilted to his left (the right side of his neck bared);
      // the needle: he stiffens (back arched, shoulders up, head jerked), shakes and kicks, then hangs limp in her arms
      const feet = feetOf(B);
      if (struggle > 0) {   // a kick forward with the right foot, then a smaller one with the left
        const k1 = bump(t, N + 0.1, N + 0.34) * struggle, k2 = bump(t, H - 0.04, H + 0.18) * struggle;
        feet.r.p.addScaledVector(F.f, 0.12 * k1).addScaledVector(F.u, 0.1 * k1);
        feet.l.p.addScaledVector(F.f, 0.07 * k2).addScaledVector(F.u, 0.06 * k2);
      }
      const p0 = wp(B.pelvis);
      // A taller guard bends his knees as he is held. Reuse the
      // original foot anchors, and blend out as the seated fall starts.
      const give = clamp(wp(B.neck_01).y - root.position.y - 1.47, 0, .085) *
        ramp(t, N - .24, N - .065) * (1 - ramp(t, H + .26, H + .48));
      setPelvisWorld(m, B, p0.addScaledVector(F.u, 0.015 * stiff - 0.07 * limp - give).addScaledVector(F.f, -0.03 * limp));
      legsTo(m, B, F, feet);
      const pull = g * (1 - limp * 0.5);
      const arch = -0.08 * stiff + 0.02 * struggle * sh(6.5, 0.1);
      turn(m, B.spine_02, back, arch * 0.6 + 0.03 * limp);
      turn(m, B.spine_03, back, arch + 0.04 * limp);
      turn(m, B.spine_03, F.u, 0.06 * struggle * sh(5.2, 0.3));
      turn(m, B.clavicle_l, F.f, 0.12 * stiff); turn(m, B.clavicle_r, F.f, -0.12 * stiff);
      turn(m, B.neck_01, back, -0.2 * pull - 0.06 * stiff + 0.25 * limp);
      turn(m, B.Head, back, -0.22 * pull - 0.08 * stiff + 0.2 * limp);
      turn(m, B.neck_01, F.f, -0.07 * pull + 0.05 * struggle * sh(7.3, 0.6));
      turn(m, B.Head, F.f, -0.1 * pull + 0.07 * limp);
      turn(m, B.Head, F.u, 0.12 * pull);                         // face turned a little to his left: his right neck bared
      // her arms under his armpits from the limp on: his upper arms pushed up and out
      const ha = ramp(t, H + 0.24, H + 0.42);
      turn(m, B.upperarm_l, F.f, 0.3 * ha); turn(m, B.upperarm_r, F.f, -0.3 * ha);
    }
    if (down > 0) {
      // lowered: his knees give and he sags into a squat against her, sits on the ground leaning back in her arms (his
      // legs sliding out), and is laid back — ending exactly in his corpse pose (the 'dead' clip at the corpse spot)
      const K = lowerKeys(m, B, rec, F, gy);
      const held = snap(B);
      const u = down;
      if (u < LOWER_K[0]) writeBlend(m, B, held, K.sag, smooth(u / LOWER_K[0]));
      else if (u < LOWER_K[1]) writeBlend(m, B, K.sag, K.sit, smooth((u - LOWER_K[0]) / (LOWER_K[1] - LOWER_K[0])));
      else writeBlend(m, B, K.sit, K.dead, smooth((u - LOWER_K[1]) / (1 - LOWER_K[1])));
    }
    // the mixer's corpse at the end (the die clip has him on the ground by now), before the settle ragdoll takes him;
    // let go early (she was ordered away): he slumps into it at once
    const drop = rec.cancelled != null ? ramp(t, rec.cancelled, rec.cancelled + 0.35) : 0;
    const e2 = Math.max(ramp(t, H + 1.02, H + 1.18), drop);
    if (L && e2 > 0) writeBlend(m, B, snap(B), L, e2);
  } else {
    const feet = feetOf(B);
    const p0 = wp(B.pelvis);
    setPelvisWorld(m, B, p0.addScaledVector(F.u, 0.01 * stiff - 0.12 * limp).addScaledVector(F.f, -0.04 * limp));
    legsTo(m, B, F, feet);
    const fwd = F.l.clone();
    turn(m, B.spine_02, fwd, -0.05 * g + 0.04 * stiff + 0.1 * limp);
    turn(m, B.spine_03, fwd, -0.04 * g - 0.06 * stiff + 0.08 * limp);
    turn(m, B.spine_03, F.u, 0.05 * struggle * sh(5.6, 0.2));
    turn(m, B.clavicle_l, F.f, 0.1 * stiff); turn(m, B.clavicle_r, F.f, -0.1 * stiff);
    turn(m, B.neck_01, fwd, -0.06 * g - 0.08 * stiff + 0.22 * limp);
    turn(m, B.Head, fwd, -0.05 * g - 0.1 * stiff + 0.25 * limp);
    // The left hand draws his collar first. Give a little with that
    // pull so the underside of the jaw clears the neck at first contact.
    const brace = .075 * g * (1 - stiff) * (1 - ramp(t, H, H + .12));
    turn(m, B.Head, F.u, -(brace + .35 * stiff) * (1 - limp) + .06 * struggle * sh(6.1, .4));
    if (L && out > 0) writeBlend(m, B, snap(B), L, out);
  }
  const rel = rec.vis.gunRel;
  if (gun && gunW && rel && gun.parent) {
    upd(root);
    const Wc = B.spine_03.matrixWorld.clone().multiply(rel);
    if (behind && rec.vis.slung) slideRifle(Wc, F, t, H);
    const k = t < H ? 0 : behind ? ramp(t, H + 0.42, H + 0.7) : out;   // slips off his shoulder as he sinks
    const Wt = k > 0 ? blendM(Wc, gunW, k) : Wc;
    gun.parent.updateWorldMatrix(true, false);
    Wt.premultiply(gun.parent.matrixWorld.clone().invert()).decompose(gun.position, gun.quaternion, gun.scale);
    gun.updateMatrixWorld(true);
    return 1 - k;
  }
}
function blendM(A, Z, k) {
  const pa = new Vector3(), qa = new Quaternion(), sa = new Vector3(), pz = new Vector3(), qz = new Quaternion(), sz = new Vector3();
  A.decompose(pa, qa, sa); Z.decompose(pz, qz, sz);
  return new Matrix4().compose(pa.lerp(pz, k), qa.slerp(qz, k), sa.lerp(sz, k));
}

// A guard with hands clasped behind his back first separates them.
// Keep the kit's own free stance through the sag instead of reclasping.
function rearIdle(m) {
  const h = m.real.inner;
  return h.clipAlias?.idle === 'idle_hands_back' ? samplePose(h.clip('idle')) : clipPose(m, 'idle');
}

// Solve in the guard's clavicle frame. The model has separate height and
// width scales. Decomposing the sheared world transform at the elbow used
// to kick the wrist away from the sleeve as soon as he turned.
function braceArm(vm, B, s, palm, fingers, normal, pole, w) {
  const a = B['upperarm_' + s], b = B['lowerarm_' + s], c = B['hand_' + s];
  const frame = a.parent.matrixWorld, inv = frame.clone().invert();
  const middle = B['middle_01_' + s], index = B['index_01_' + s], little = B['pinky_01_' + s];
  if (!middle || !index || !little) return;
  const finger = middle.position, knuckles = index.position.clone().sub(little.position);
  const axis = new Vector3().crossVectors(finger, knuckles).normalize().multiplyScalar(s === 'l' ? 1 : -1);
  const q = alignHand(finger, axis, fingers.transformDirection(inv), normal.transformDirection(frame.clone().transpose()));
  const offset = finger.clone().multiplyScalar(.55).addScaledVector(axis, .012).applyQuaternion(q);
  const wrist = palm.applyMatrix4(inv).sub(a.position).sub(offset);
  seatLimb(vm, a, b, c, wrist, pole.applyMatrix4(inv).sub(a.position), q, w);
}

// Spawn variation scales the skeleton across the shoulders independently
// of its height. A broad grip wraps farther around the same sleeve.
function gripBreadth(vm) {
  const scale = vm.real.inner.object?.scale;
  return scale ? ramp(scale.x - scale.y, .008, .069) : 0;
}

/** His hands brace the outsides of the two sleeves. */
function victimHandsInject(rec, vm, VB, am, AB, t) {
  const T = rec.T, H = T.hit, N = T.needle, behind = rec.side === 'behind';
  // Approached head-on, the near hand meets her raised forearm while
  // the other braces the collar arm. The idle palm points at his feet.
  // Retain its relation to the forearm during the lift, never its world
  // orientation. Let the two hands go at slightly different times.
  if (!behind) {
    const F = frameOf(vm.root);
    // Use the actual shoulder levels, including uneven terrain. When
    // the guard reaches up, lead with the palm instead of the knuckles.
    const high = clamp(.62 + 12 * (wp(AB.upperarm_l).y - wp(VB.upperarm_r).y), 0, 1);
    const breadth = gripBreadth(vm), load = breadth * (1 - high);
    for (const s of ['l', 'r']) {
      const left = s === 'l', side = left ? 1 : -1;
      const w = ramp(t, N - (left ? .135 : .165), N + .105) *
        (1 - ramp(t, H + (left ? .02 : .005), H + (left ? .335 : .35)));
      if (w <= .001) continue;
      const ea = wp(AB[left ? 'lowerarm_r' : 'lowerarm_l']);
      const wa = wp(AB[left ? 'hand_r' : 'hand_l']);
      const ua = VB['upperarm_' + s], la = VB['lowerarm_' + s], ha = VB['hand_' + s];
      const axis = wa.clone().sub(ea).normalize();
      const outside = F.l.clone().multiplyScalar(left ? .7 : -.84).addScaledVector(F.f, -.76)
        .projectOnPlane(axis).normalize();
      // Some dress uniforms carry a folded fist. Bring a short span
      // closer to the cloth, leaving room for the reaching fingertips.
      const tip = VB['index_03_' + s];
      const span = tip ? wp(tip).distanceTo(wp(ha)) : .15;
      const inset = clamp((.145 - span) * .48, 0, left ? .021 : .017);
      const radius = (left ? .111 + .005 * high : .103 + .020 * high) - inset
        + load * (left ? .005 : .006);
      const knuckle = wp(VB['middle_01_' + s]).distanceTo(wp(ha));
      const open = clamp((knuckle - .110) * 17, 0, .052);
      const palm = ea.lerp(wa, left ? .574 - .30 * open : .52).addScaledVector(outside, radius + .08 * 4 * w * (1 - w));
      const finger = F.u.clone().addScaledVector(F.l, left ? -.48 : .06).addScaledVector(F.f, left ? .60 - open : .98);
      // Let the fingers skim along the sleeve instead of aiming into it.
      const tangent = left ? .33 + .08 * high + .04 * breadth + .095 * load : .24 + .033 * high;
      finger.addScaledVector(outside, -finger.dot(outside) * tangent);
      const pose = handQ(VB, s, finger, outside.clone().negate());
      const wrist = palm.sub(pose.off.applyQuaternion(pose.q));
      const pole = wp(ua).addScaledVector(F.l, .18 * side).addScaledVector(F.u, -.54).addScaledVector(F.f, -.20);
      // Lead with the elbow and open the palm once the sleeve is
      // reachable. When the hands start folded the wrist's local
      // target may still cross a half turn on the first reach.
      const roll = left ? 1 : ramp(w, .15, .68);
      const from = roll < 1 ? ha.quaternion.clone() : null;
      limbIK(vm, ua, la, ha, wrist, pole, w, pose.q);
      if (from) ha.quaternion.slerp(from, 1 - roll);
      turn(vm, ua, F.u, side * (left ? .75 : .57) * 4 * w * (1 - w));
      curl(vm, VB, s, left ? -.05 * w : 0, .03 * w);
      const spread = left ? .19 * breadth : .345 * load;
      const base = VB['thumb_01_' + s], end = VB['thumb_03_' + s];
      if (spread > 0 && base && end) {
        turn(vm, base, wp(end).sub(wp(base)).cross(outside).normalize(), spread * w);
      }
    }
    return;
  }
  if (t < N - .20 || t >= H + .58) return;
  const F = frameOf(vm.root);
  // Turn the guarded shoulders under the sleeves. Taller wearers
  // meet the elbow earlier so let the near shoulder give a little.
  const drop = wp(VB.upperarm_l).y - wp(AB.upperarm_l).y;
  const shoulder = ramp(t, N - .20, N - .034) * (1 - ramp(t, H + .13, H + .34));
  turn(vm, VB.clavicle_l, F.f, -clamp(.095 + 3.6 * drop, .03, .41) * shoulder);
  turn(vm, VB.clavicle_l, F.u, -clamp(.125 + 2.1 * drop, .035, .38) * shoulder);
  turn(vm, VB.clavicle_r, F.f, .1 * shoulder);
  turn(vm, VB.clavicle_r, F.u, -clamp(.42 - 1.6 * drop, .42, .54) * shoulder * (.6 + .4 * ramp(t, N - .03, N + .087)));
  const scale = vm.real.inner.object?.scale;
  const broad = scale ? clamp((scale.x - scale.y) * 9, -.35, .7) : 0;
  for (const s of ['l', 'r']) {
    const left = s === 'l';
    const w = ramp(t, N - (left ? .19 : .15), N + (left ? .096 : .105)) *
      (1 - ramp(t, H + (left ? .005 : .002), H + (left ? .306 : .275)));
    if (w <= .001) continue;
    const ua = VB['upperarm_' + s], ha = VB['hand_' + s];
    const a = wp(AB['lowerarm_' + s]), b = wp(AB['hand_' + s]);
    // The withdrawing hand returns to the pocket. Release toward his
    // chest before the forearm rolls under the shoulder.
    if (!left && t > H + .02) {
      const off = ramp(t, H + .02, H + .125);
      a.lerp(wp(ua).addScaledVector(F.l, -.13).addScaledVector(F.u, -.13), off);
      b.lerp(wp(ua).addScaledVector(F.l, -.045).addScaledVector(F.u, .045).addScaledVector(F.f, .17), off);
    }
    const axis = b.clone().sub(a).normalize();
    const outside = F.f.clone().multiplyScalar(left ? 1 : 2).addScaledVector(F.l, left ? .63 : -1)
      .addScaledVector(F.u, left ? .22 : .02).projectOnPlane(axis).normalize();
    const tip = VB['index_03_' + s];
    const reach = tip ? clamp(wp(tip).distanceTo(wp(ha)) - .16, -.008, .008) : 0;
    const gap = left ? .079 + clamp(.056 * drop - .0025, -.006, .0035) + .56 * reach + .009 * broad
      : .073 + .2 * reach + .005 * broad;
    const palm = a.lerp(b, left ? .64 : .62).addScaledVector(outside, gap + .11 * w * (1 - w));
    const fingers = F.u.clone().addScaledVector(F.l, left ? -.21 : -.79).addScaledVector(F.f, left ? .255 : .1);
    const pole = wp(ua).addScaledVector(F.l, left ? .172 : -.025).addScaledVector(F.u, -.54).addScaledVector(F.f, left ? .015 : .5);
    braceArm(vm, VB, s, palm, fingers, outside.negate(), pole, w);
    curl(vm, VB, s, (left ? .065 : .06) * w, .14 * w);
  }
  // Give her hands room beneath the upper arms before the sag pose.
  const lift = ramp(t, H + .135, H + .31) * (1 - ramp(t, H + .36, H + .58));
  if (lift > 0) {
    turn(vm, VB.upperarm_r, F.l, -.16 * lift);
    turn(vm, VB.upperarm_r, F.f, -.55 * lift);
    turn(vm, VB.upperarm_l, F.l, -.21 * lift);
    turn(vm, VB.upperarm_l, F.f, .42 * lift);
  }
}

function attackerInject(world, rec, m, B, M, vm, VB, VM, t) {
  const P = rec.plan, T = rec.T, root = m.root, c = T.close, N = T.needle, H = T.hit, E = T.dur;
  const behind = rec.side === 'behind', vis = rec.vis;
  // Let the hands rise during the step instead of doubling their
  // rotation through the abrupt first frame of the syringe clip.
  const W = overlayW(rec, t, E, .19);
  const vF = frameOf(vm.root);
  // chest on his back (a deep pack keeps her a little further back, leaning over it), as the knife
  const need = behind ? (-VM.backZ) + M.chestZ + 0.005 : P.dist;
  const extra = clamp(need - P.dist, -0.08, 0.3);
  const wOff = ramp(t, 0, Math.max(0.06, c)) * (1 - ramp(t, E, E + SA.aOut)) * (vis.walkAt != null ? 1 - ramp(t, vis.walkAt, vis.walkAt + 0.3) : 1);
  const dir = new Vector3(P.to.x - P.v.x, 0, P.to.z - P.v.z).normalize();
  if (Math.abs(extra) > 1e-3 && wOff > 0) { root.position.addScaledVector(dir, extra * wOff); upd(root); }
  const pose0 = pose0Of(m, vis);
  if (!vis.feet0) {
    if (pose0) { const keep = capturePose(m); mixPose(m, pose0, 1); upd(root); vis.feet0 = feetOf(B); mixPose(m, keep, 1); upd(root); } else vis.feet0 = feetOf(B);
  }
  if (W <= 1e-3) { holdSyringe(m, B, false, 1); return; }
  const F = frameOf(root);
  const fwd = F.l.clone();
  const pre = capturePose(m);
  // base: the idle stance; behind, down on one knee behind his head while she lowers him (kneel_shoot's legs), up again
  // after; front, a bend at the knees as he crumples in her hands
  const idle = clipPose(m, 'idle', 0), kneel = lowerBody(clipPose(m, 'kneel_shoot', 0.3)), crouch = lowerBody(clipPose(m, 'crouch_idle', 0.5));
  if (idle) mixPose(m, idle, 1, m._guard);
  const cw = behind ? ramp(t, H + 0.34, H + 0.78) * (1 - ramp(t, H + 0.98, H + 1.22)) : 0.3 * ramp(t, H + 0.08, H + 0.4) * (1 - ramp(t, H + 0.45, H + 0.8));
  const low = behind ? kneel : crouch;
  if (low && cw > 1e-3) mixPose(m, low, cw, m._guard);
  upd(root);
  // feet: the step in (lead foot, then trail foot) to the contact stance; behind, the step back (right, then left) to the
  // crouch behind his head
  const stanceAt = (spot, extraD, pose) => {
    const keep = capturePose(m);
    if (pose) { mixPose(m, pose, 1); upd(root); }
    const fin = new Vector3(spot.x, 0, spot.z).addScaledVector(dir, extraD);
    fin.y = world.groundY ? world.groundY(fin.x, fin.z) + (rec.a.y || 0) : root.position.y;
    const qFin = new Quaternion().setFromAxisAngle(F.u, headingToRotY(spot.h));
    const D = new Matrix4().compose(fin, qFin, new Vector3(1, 1, 1)).multiply(root.matrixWorld.clone().invert());
    const qD = qFin.clone().multiply(wq(root).invert());
    const fe = feetOf(B);
    for (const sd of ['l', 'r']) { fe[sd].p.applyMatrix4(D); fe[sd].q.premultiply(qD); }
    if (world.groundY) for (const sd of ['l', 'r']) fe[sd].p.y += world.groundY(fe[sd].p.x, fe[sd].p.z) - (fin.y - (rec.a.y || 0));
    mixPose(m, keep, 1); upd(root);
    return fe;
  };
  vis.feetA ||= stanceAt(P.to, extra, idle);
  if (P.back && !vis.feetB) {
    vis.feetB = stanceAt(P.back, 0, kneel || idle); vis.feetC = stanceAt(P.back, 0, idle);
    vis.feetB.r.p.lerp(vis.feetC.r.p, 0.35);   // a shorter kneel than the rifleman's: the knee down just behind her
  }
  const feet = { l: { ...vis.feetA.l }, r: { ...vis.feetA.r } };
  const step = Math.hypot(P.to.x - P.from.x, P.to.z - P.from.z) + Math.abs(extra) > 0.08;
  const arc = (a0, a1, k, lift) => ({ p: a0.p.clone().lerp(a1.p, k).addScaledVector(F.u, lift * Math.sin(Math.PI * clamp(k, 0, 1))), q: a0.q.clone().slerp(a1.q, k) });
  if (step && t < c + 0.08) {
    const kL = smooth(t / Math.max(0.05, c * 0.68)), kR = ramp(t, c * 0.3, c + 0.05);
    feet.l = arc(vis.feet0.l, vis.feetA.l, kL, 0.09); feet.r = arc(vis.feet0.r, vis.feetA.r, kR, 0.09);
  }
  if (P.back && t > H + 0.3) {   // back: the right foot (down onto the knee), then the left; up again: the right foot in
    const b0 = H + 0.3;
    feet.r = arc(vis.feetA.r, vis.feetB.r, ramp(t, b0 + 0.04, b0 + 0.32), 0.07);
    feet.l = arc(vis.feetA.l, vis.feetB.l, ramp(t, b0 + 0.24, b0 + 0.5), 0.07);
    if (t > H + 1.0) feet.r = arc(vis.feetB.r, vis.feetC.r, ramp(t, H + 1.0, H + 1.18), 0.06);
    if (t > H + 1.1) feet.l = arc(vis.feetB.l, vis.feetC.l, ramp(t, H + 1.1, H + 1.26), 0.06);
  }
  // her body: a little lower at contact (a taller man bends his knees to the victim's height), crouched while lowering
  const vRef = behind ? at(VB, 'Head', VM.mouth).y : wp(VB.upperarm_r).y;
  const tall = clamp(wp(B.upperarm_l).y - vRef - (behind ? 0.03 : 0.1), 0, 0.14) * ramp(t, c - 0.2, c + 0.05) * (1 - cw);
  const drop = 0.03 * ramp(t, c - 0.1, c + 0.05) * (1 - cw) + tall;
  setPelvisWorld(m, B, wp(B.pelvis).addScaledVector(F.u, -drop));
  // ---- hand targets on his body as posed this frame
  const vRight = vF.l.clone().negate();
  const T_ = {};
  // left hand: behind, the palm over his mouth and nose (as the knife), then under his left armpit; front: his collar
  const lead = ramp(t, 0, Math.max(.242, c + .06));
  const lower = ramp(t, H + .22, H + .36);
  const wMouth = lead * (1 - lower);
  const wPitL = behind ? lower * (1 - ramp(t, H + .76, H + .98)) : 0;
  const wCollarL = behind ? 0 : lead * (1 - ramp(t, H + .215, H + .625));
  if (behind && wMouth > 1e-3) {
    const mouth = at(VB, 'Head', VM.mouth), chin = at(VB, 'Head', VM.chin);
    const hf = faceDir(VB, VM), reach = 1 - ramp(t, c - 0.08, c + 0.02);
    const depth = faceSupport(vis, vm.real.inner, mouth, hf);
    const projection = mouth.clone().sub(chin).dot(hf);
    const tgt = mouth.lerp(chin, .36).addScaledVector(hf, depth + .36 * projection).addScaledVector(vF.l, 0.2 * reach).addScaledVector(hf, 0.1 * reach);
    T_.l = { target: tgt, fDir: vRight.clone().addScaledVector(F.u, .29).addScaledVector(F.f, .25), nDir: hf.clone().negate().addScaledVector(F.u, .19), pole: [0.55, -0.35, -0.1], w: wMouth };
  }
  const TF = torsoFrame(VB);
  if (wPitL > 1e-3) {   // under his left armpit, the palm flat on his chest
    const pl = { target: armpit(VB, TF, 'l'), fDir: TF.l.clone().negate().addScaledVector(TF.u, -0.5), nDir: TF.f.clone().negate(), pole: [0.65, -0.45, -0.25], w: wPitL };
    T_.l = T_.l ? mixT(T_.l, pl, wPitL / Math.max(1e-6, wPitL + T_.l.w)) : pl;
  }
  if (wCollarL > 1e-3) {
    // Cup the outer shoulder. On service dress the applied facing
    // covers a cut-back tunic. Otherwise allow for the measured
    // depth of the padded collar in the neutral pose.
    const facing = vm.real.inner.parts?.LOD0?.getObjectByName?.('Shirt facing');
    const depth = VM.throat.dot(VM.neckFwd);
    const seam = .162 + (facing ? .017 : (.018 + .005 * gripBreadth(vm)) * ramp(depth, .086, .094));
    const col = wp(VB.clavicle_r || VB.upperarm_r).lerp(wp(VB.upperarm_r), .5)
      .addScaledVector(vRight, .081).addScaledVector(vF.f, seam);
    const reach = 1 - ramp(t, c - 0.08, c + 0.02);
    T_.l = { target: col.addScaledVector(F.f, -.18 * reach),
      fDir: F.u.clone().addScaledVector(F.f, .4).addScaledVector(F.l, .05),
      nDir: F.f.clone().addScaledVector(F.l, -.92), pole: [.27, -.5, -.15], w: wCollarL };
  }
  if (T_.l) { T_.l.q = handQ(B, 'l', T_.l.fDir, T_.l.nDir); T_.l.wrist = T_.l.target.clone().sub(T_.l.q.off.clone().applyQuaternion(T_.l.q.q)); }
  // right hand: the syringe out of her breast pocket, the needle into his neck, the thumb on the plunger; then under his
  // right armpit (behind) / on his left collar (front); the syringe back in the pocket at the end
  const pocket = at(B, 'spine_03', M.chestPt).addScaledVector(F.l, 0.075).addScaledVector(F.u, 0.03).addScaledVector(F.f, -0.015);
  const shown = t >= SA.pocket[1] && t < (behind ? H + 1.13 : H + 0.7);
  const press = ramp(t, N + 0.02, H - 0.03);
  const side = behind ? -1 : 1;                                      // his right side (behind) / his left (front)
  const C = carotid(VB, VM, side);
  const inn = ramp(t, N - 0.06, N), outN = ramp(t, H + 0.04, H + 0.14);
  // Crossfade directly between targets. A valley between the two
  // weights used to pull the arm back to idle, then up again.
  const draw = ramp(t, SA.pocket[1], N - .05);
  const lowerR = ramp(t, H + .13, H + (behind ? .35 : .32));
  const wNeedle = draw * (1 - lowerR);
  const wPocket1 = 1 - draw;
  const stow = H + (behind ? .81 : .35), done = H + (behind ? 1.24 : .8);
  const wPocket2 = ramp(t, stow, stow + (behind ? .17 : .12)) * (1 - ramp(t, done - .13, done + .06));
  const wPitR = behind ? lowerR * (1 - ramp(t, H + .8, H + .94)) : 0;
  const wCollarR = behind ? 0 : lowerR * (1 - ramp(t, H + .325, H + .62));
  const cands = [];
  if (wNeedle > 1e-3) {
    // the needle comes in from outside the neck (out along the side and back), in 12 mm at N, out after the hit
    const D = C.out.clone().negate().addScaledVector(C.hf, behind ? 0.25 : 0.15).addScaledVector(C.up, -0.2).normalize();
    const away = 1 - inn + outN;
    const skin = neckContact(vis, vm.real.inner, C, D, behind);
    // Keep the same skin triangle. Turn the wrist about the contact to
    // clear the helmet and the collar, carrying the barrel with it.
    const prior = D.clone();
    // Under a crew headset, approach lower so the ring and little
    // fingers clear the earcup. The entry point and depth stay fixed.
    const phones = vm.real.inner.info?.headgear?.extras?.includes('headphones(on cap)');
    D.addScaledVector(F.u.clone().projectOnPlane(prior).normalize(), behind ? .23 : phones ? .275 : .115)
      .addScaledVector(F.u.clone().cross(prior).normalize(), behind ? .35 : -.415).normalize();
    const spot = vm.real.inner.portrait?.contactSpot?.value;
    if (spot && skin) {
      vis.pressure = spot;
      spot.set(skin.x, skin.y, skin.z, ramp(t, N - .012, N + .042) * (1 - ramp(t, H + .03, H + .11)));
    }
    const tip = (skin || C.p).clone().addScaledVector(D, 0.012 * (1 - outN) - 0.07 * away).addScaledVector(F.f, behind ? -0.05 * (1 - ramp(t, SA.pocket[2], N - 0.06)) : 0);
    const palmTo = behind ? vF.f.clone().negate().addScaledVector(F.u, 0.3) : F.u.clone().addScaledVector(F.l, 0.4);
    palmTo.applyQuaternion(new Quaternion().setFromUnitVectors(prior, D)).applyAxisAngle(D, behind ? .30 : -.735);
    const aim = aimNeedle(m, B, tip, D, palmTo);
    cands.push({ w: wNeedle, wrist: aim.wrist, q: aim.q, pole: behind ? [-.6, -.9, 0] : [-.58, -.88, -.28], tip });
  }
  if (wPitR > 1e-3) {   // under his right armpit, the fist (the syringe in it) on his chest
    const pit = armpit(VB, TF, 'r');
    const q = handQ(B, 'r', TF.l.clone().addScaledVector(TF.u, -0.5), TF.f.clone().negate());
    cands.push({ w: wPitR, wrist: pit.clone().sub(q.off.clone().applyQuaternion(q.q)), q: q.q, pole: [-0.65, -0.45, -0.25] });
  }
  if (wCollarR > 1e-3) {
    const col = wp(VB.clavicle_l || VB.upperarm_l).lerp(wp(VB.upperarm_l), 0.5).addScaledVector(vF.u, 0.05).addScaledVector(vF.f, 0.06);
    const q = handQ(B, 'r', F.u.clone().addScaledVector(F.f, 0.4), F.f.clone());
    cands.push({ w: wCollarR, wrist: col.clone().sub(q.off.clone().applyQuaternion(q.q)), q: q.q, pole: [-0.45, -0.5, -0.15] });
  }
  for (const [wk, k] of [[wPocket1, 0], [wPocket2, 1]]) {
    if (wk <= 1e-3) continue;
    const q = handQ(B, 'r', F.u.clone().negate().addScaledVector(F.l, 0.5), F.f.clone().negate());
    cands.push({ w: wk, wrist: pocket.clone().sub(q.off.clone().applyQuaternion(q.q)), q: q.q, pole: [-0.45, -0.55, -0.1] });
  }
  if (cands.length) {
    let tw = 0; const wr = new Vector3(); let q = null, pole = null;
    for (const cd of cands) {
      const k = cd.w / (tw + cd.w); tw += cd.w;
      wr.lerp(cd.wrist, tw === cd.w ? 1 : k); q = q ? q.slerp(cd.q, k) : cd.q.clone(); pole = pole ? pole.map((v, i) => v + (cd.pole[i] - v) * k) : cd.pole.slice();
    }
    T_.r = { wrist: wr, q, pole, w: Math.min(1, tw), tip: cands.find((cd) => cd.tip)?.tip || null };
  }
  // ---- lean (and shoulders forward round him) until both hands reach
  const reachLen = 0.97 * M.arm;
  const short = () => Math.max(T_.l ? T_.l.w * (wp(B.upperarm_l).distanceTo(T_.l.wrist) - reachLen) : 0, T_.r ? T_.r.w * (wp(B.upperarm_r).distanceTo(T_.r.wrist) - reachLen) : 0);
  const spineLean = (x) => { turn(m, B.spine_01, fwd, x * 0.3); turn(m, B.spine_02, fwd, x * 0.35); turn(m, B.spine_03, fwd, x * 0.35); };
  let lean = behind ? (0.05 + extra * 0.6) * ramp(t, 0, c + 0.05) * (1 - cw) : 0.05 * ramp(t, 0, c + 0.05) + 0.25 * cw;
  spineLean(lean);
  const hug = behind ? Math.max(wMouth, wNeedle, wPitL, wPitR) : 0.4 * Math.max(wCollarL, wNeedle);
  turn(m, B.clavicle_l, F.u, -0.28 * hug); turn(m, B.clavicle_r, F.u, 0.28 * hug);
  let more = 0;
  for (let it = 0; it < 3 && (T_.l || T_.r); it++) {
    const over = short();
    if (over <= 0.004) break;
    const dm = clamp(over / 0.5, 0, 0.6 - lean - more);
    if (dm <= 1e-3) break;
    spineLean(dm); more += dm;
  }
  const wReach = Math.max(T_.l ? T_.l.w : 0, T_.r ? T_.r.w : 0);
  if (more > 0 && wReach < 0.999) spineLean(-more * (1 - wReach));
  vis.lean = lean + more * wReach; vis.short = short();
  // her head: behind his left ear (his right side, where the needle goes, left clear), her eyes on the needle; looking
  // down at him as she lowers him
  const hb = behind ? ramp(t, c - 0.1, c + 0.05) * (1 - ramp(t, H + 0.25, H + 0.45)) : 0;
  turn(m, B.neck_01, F.f, -0.2 * hb); turn(m, B.Head, F.f, -0.12 * hb); turn(m, B.Head, F.u, -0.28 * hb);
  const look = behind ? ramp(t, H + 0.3, H + 0.6) * (1 - ramp(t, H + 0.95, H + 1.2)) : ramp(t, N - 0.15, N) * (1 - ramp(t, H + 0.5, H + 0.8));
  turn(m, B.neck_01, fwd, 0.25 * look); turn(m, B.Head, fwd, 0.2 * look);
  legsTo(m, B, F, feet);
  const poleAt = (s, p) => wp(B['upperarm_' + s]).addScaledVector(F.l, p[0]).addScaledVector(F.u, p[1]).addScaledVector(F.f, p[2]);
  if (behind && wMouth > .001) {
    // Lead with her left shoulder so the elbow can wrap over his
    // instead of locking straight across his upper arm.
    const rise = clamp(wp(VB.upperarm_l).y - wp(B.upperarm_l).y, 0, .26);
    const high = Math.max(0, rise - .105);
    turn(m, B.clavicle_l, F.u, -(.25 + .7 * rise - 1.65 * high) * wMouth);
    turn(m, B.clavicle_l, F.f, (.45 + .9 * rise - .55 * high) * wMouth);
    const over = [.95, .04 + 2.8 * rise, -.04];
    T_.l.pole = T_.l.pole.map((x, i) => x + (over[i] - x) * wMouth);
  }
  if (T_.l) {
    const { upperarm_l: upper, lowerarm_l: elbow, hand_l: hand } = B;
    const { wrist, pole, w, q } = T_.l;
    const goal = poleAt('l', pole);
    if (t < N && w < .999) {
      // Start from the elbow's own plane. Interpolating all three
      // local twists can swing the hand half a turn on broad chests.
      limbIK(m, upper, elbow, hand, wp(hand).lerp(wrist, w), wp(elbow).lerp(goal, w),
        ramp(w, 0, .26), wq(hand).slerp(q.q, w));
    } else limbIK(m, upper, elbow, hand, wrist, goal, w, q.q);
  }
  if (T_.r) limbIK(m, B.upperarm_r, B.lowerarm_r, B.hand_r, T_.r.wrist, poleAt('r', T_.r.pole), T_.r.w, T_.r.q);
  // Outside the hold the hands should roll with their forearms, not
  // stay vertical as the elbow passes under the falling shoulder.
  function alignWrist(s) {
    const hand = B['hand_' + s], middle = B['middle_01_' + s];
    if (!middle) return;
    const wrist = wp(hand), arm = wrist.clone().sub(wp(B['lowerarm_' + s]));
    const finger = wp(middle).sub(wrist);
    const bend = finger.angleTo(arm);
    if (bend > .82) turn(m, hand, finger.cross(arm).normalize(), (bend - .82) * ramp(bend, .82, .95));
  }
  alignWrist('l'); alignWrist('r');
  // fingers: a fist round the syringe, the palm over his mouth, hands spread on his chest
  curl(m, B, 'r', shown ? 0.92 : 0.25 * wPitR, 0);
  curl(m, B, 'l', -0.35 * wMouth + 0.3 * Math.max(wPitL, wCollarL));   // flat over his mouth, spread on his chest
  if (behind && wMouth) {
    turn(m, B.thumb_01_l, F.l, .4 * wMouth);
    turn(m, B.thumb_01_l, F.u, .26 * wMouth);
    turn(m, B.thumb_01_l, F.f, .11 * wMouth);
  }
  sleeveRoll(m, B, ramp(t, .07, .14) * (1 - lowerR));
  const sy = holdSyringe(m, B, shown, 1 - press);
  if (sy) thumbOnDisc(m, B, sy, ramp(t, SA.pocket[2], N - 0.05) * (1 - ramp(t, H + 0.1, H + 0.25)));   // the thumb on the plunger
  if (sy && shown) {
    const release = ramp(t, H + (behind ? .97 : .56), H + (behind ? 1.13 : .70));
    closeGrip(m, B, sy, ramp(t, .07, .14) * (1 - release));
  }
  if (sy && T_.r?.tip) vis.tipErr = wp(sy.getObjectByName('syringe_tip')).distanceTo(T_.r.tip);
  // blend the overlay over her own clip (in from the last pose shown before the action, out after it)
  const src = t < E && pose0 ? pose0 : pre;
  if (W < 0.999 && src) { mixPose(m, src, 1 - W, m._guard); upd(root); }
  clearBrims(m, B, F, vm.root, rec, t);
  // Route the glass only once the torso, gaze and covering hand have
  // settled. Solving against the pre-blend pocket pose sweeps the shaft
  // through both coats. Neither arc runs during the seated press.
  const fade = vis.walkAt == null ? 1 : 1 - ramp(t, vis.walkAt, vis.walkAt + .15);
  const rise = ramp(t, .01, .115) * (1 - ramp(t, .14, N - .042));
  const pull = fade * (behind
    ? ramp(t, H + .07, H + .22) * (1 - ramp(t, H + .73, H + .95))
    : ramp(t, H + .105, H + .205) * (1 - ramp(t, H + .38, H + .49)));
  const tuck = fade * ramp(t, stow, stow + .16) * (1 - ramp(t, done - .12, done + .01));
  const leave = fade * ramp(t, done - .10, done - .02) * (1 - ramp(t, done - .02, done + .08));
  if (rise + pull + tuck + leave > 1e-5) {
    // Behind him, draw outside his sleeve, then lead with the elbow as
    // she kneels. Lift over his cap on the return to her breast pocket.
    const lift = behind ? fade * ramp(t, H + .71, H + .875) * (1 - ramp(t, H + .875, H + .96)) : 0;
    const left = behind ? -.41 * rise - .264 * pull : -.21 * rise - .042 * pull;
    const front = behind ? -.085 * rise + .085 * tuck : -.045 * rise - .155 * pull + .055 * tuck;
    const { upperarm_r: upper, lowerarm_r: elbow, hand_r: hand } = B;
    const goal = wp(hand).addScaledVector(F.l, left + .07 * lift - .095 * leave)
      .addScaledVector(F.f, front + .125 * leave + .03 * lift).addScaledVector(F.u, behind ? .184 * (pull + lift) : 0);
    const pole = wp(elbow).addScaledVector(F.l, .5 * left - (behind ? .17 * rise : 0) - .075 * lift)
      .addScaledVector(F.f, .5 * front - (behind ? .11 * rise : 0)).addScaledVector(F.u, behind ? .06 * rise : 0);
    const grip = wq(hand);
    if (behind) turn(m, B.clavicle_r, F.u, -.325 * rise);
    limbIK(m, upper, elbow, hand, goal, pole, 1, grip);
    alignWrist('r');
  }
}

/** His torso's frame as posed now (world): forward out of his chest, left, up along his spine. */
function torsoFrame(VB) {
  const u = wp(VB.neck_01).sub(wp(VB.spine_02)).normalize();
  const l = wp(VB.upperarm_l).sub(wp(VB.upperarm_r)).normalize();
  const f = new Vector3().crossVectors(l, u).normalize();
  return { f, l: new Vector3().crossVectors(u, f).normalize(), u };
}
/** Where her hand goes under his armpit from behind: on the front of his chest below the shoulder, toward the middle. */
function armpit(VB, TF, s) {
  return wp(VB['upperarm_' + s]).addScaledVector(TF.f, 0.07).addScaledVector(TF.u, -0.09).addScaledVector(TF.l, s === 'l' ? -0.05 : 0.05);
}

const LOWER_BODY = new Set(['pelvis', 'thigh_l', 'calf_l', 'foot_l', 'ball_l', 'thigh_r', 'calf_r', 'foot_r', 'ball_r']);
/** The hips and legs of a clip pose (a kneel / a crouch under her own upper body). */
function lowerBody(pose) {
  if (!pose) return null;
  if (pose._lower) return pose._lower;
  const q = new Map();
  for (const [k, v] of pose.q) if (LOWER_BODY.has(k)) q.set(k, v);
  return (pose._lower = { q, pelvis: pose.pelvis });
}

/** Weighted mix of two hand targets (target point, finger / palm directions). */
function mixT(A, Z, k) {
  return { target: A.target.clone().lerp(Z.target, k), fDir: A.fDir.clone().lerp(Z.fDir, k).normalize(), nDir: A.nDir.clone().lerp(Z.nDir, k).normalize(),
    pole: A.pole.map((v, i) => v + (Z.pole[i] - v) * k), w: Math.min(1, A.w + Z.w) };
}

/**
 * Contact metrics of an injection as drawn now: needle point to the carotid point, the needle depth, the left palm to
 * his mouth (behind), the chest-to-back gap (behind) / root distance (front), the plunger (1 full … 0 pressed).
 */
export function injectMetrics(a, v) {
  const am = a?.model, vm = v?.model;
  if (!realBody(am) || !realBody(vm)) return null;
  const AB = bonesOf(am), VB = bonesOf(vm), AM = contactMarks(am), VM = contactMarks(vm);
  const rec = (a.world?.spyActs || []).find((r) => r.kind === 'inject' && r.a === a) || null;
  const side = rec?.side === 'front' ? 1 : -1;
  const C = carotid(VB, VM, side);
  const w = am.real.inner.weapon, tipO = w && /syringe/.test(w.name) ? w.getObjectByName('syringe_tip') : null;
  const tip = tipO && w.visible !== false ? wp(tipO) : null;
  // The skeleton mark seeds the surface search. The old measurement
  // missed the exposed neck above a high collar by as much as 42 mm.
  // Keep that reading separately and measure along the actual barrel.
  const skin = rec?.vis?.contact?.point ?? C.p;
  const axis = tip && tip.clone().sub(wp(w)).normalize();
  const palm = wp(AB.hand_l).lerp(wp(AB.middle_01_l || AB.hand_l), 0.55);
  const mouth = at(VB, 'Head', VM.mouth);
  const vr = vm.root, ar = am.root;
  const line = new Vector3(ar.position.x - vr.position.x, 0, ar.position.z - vr.position.z);
  const dist = line.length(); line.normalize();
  const vF = frameOf(vr);
  const behindSide = line.dot(vF.f) < 0;
  const vSurf = at(VB, 'spine_03', behindSide ? VM.backPt : VM.chestPt), aSurf = at(AB, 'spine_03', AM.chestPt);
  return {
    side: rec?.side ?? null, tipCarotid: tip ? tip.distanceTo(skin) : null, depth: tip ? tip.clone().sub(skin).dot(axis) : null,
    tipSeed: tip ? tip.distanceTo(C.p) : null,
    palmMouth: palm.distanceTo(mouth), gap: aSurf.clone().sub(vSurf).dot(line), root: dist, fill: w?.userData?.fill ?? null,
    thumbDisc: tip && (AB.thumb_04_leaf_r || AB.thumb_03_r) ? wp(AB.thumb_04_leaf_r || AB.thumb_03_r).distanceTo(wp(w.getObjectByName('syringe_thumb'))) : null,
    // the barrel in her fist: the curled middle finger's middle joint to the barrel's axis
    gripFinger: tip && AB.middle_02_r ? wp(AB.middle_02_r).sub(wp(w)).cross(new Vector3(0, 0, 1).applyQuaternion(wq(w))).length() : null,
    shown: !!(w && w.visible !== false && /syringe/.test(w.name)),
  };
}

// ------------------------------------------------------------------ uniform

/**
 * Visual beats of the clothesline take (s from the action start) and of the dressing (s from its start, the sim's d0);
 * the sim's own marks (take, swap, end) come from abilities/spy-actions.js DRESS.
 */
export const VD = Object.freeze({
  // (user 2026-10-14 "animate better how the spy grabs the clothes": one garment at a time, slow enough to read at 1x)
  look: [0, 0.3],          // settling in front of the tunic, she looks up at it
  reach: [0.2, 0.55], grab: 0.55,   // both hands up to its shoulder pegs
  pegs: [0.6, 0.66, 0.72], // unpegged: her left corner, the middle (the top edge sags between her hands), her right
  lift: [0.7, 1.0],        // up off the pegs and the line, then down in front of her chest
  drape: [1.0, 1.4],       // laid folded over her left forearm (its middle on the arm, the halves hanging)
  // the side-step to the trousers (abilities/spy-actions.js DRESS.sideStep 1.4–1.9): the cap off its peg on the way
  capReach: [1.35, 1.6], capGrab: 1.6, capToL: [1.6, 1.85], capHand: 1.85,
  // the trousers, her right hand: the near corner, pulled down off the line (the pegs pop one after the other)
  tReach: [1.85, 2.1], tGrab: 2.1, tPegs: [2.16, 2.26, 2.36], tPull: [2.1, 2.42], tDrape: [2.42, 2.72],
  kitBack: [0, 0.12], kitOut: 0.11, kitTuck: [0.12, 0.26], kitCap: [0.2, 0.32],
});
/** The line springing up and swaying as a garment leaves it: amplitude (m), frequency (Hz), decay (s), lift (m). */
export const SWAY = Object.freeze({ amp: 0.03, hz: 2.2, decay: 0.55, lift: 0.014 });
// U has the same sequence with a shorter opening and no step to cover.
// In either case bring the coat on at the simulation's swap, then seat
// the new cap once the last button is fastened.
export const VDK = Object.freeze({
  flat: [.04,.145], flatToBundle: [.145,.332],
  tunicReach: [.332,.396], shake: [.396,.508], swingR: [.508,.64], sleeveL: [.6,.74], swap:.74, sleeveR:[.74,.82],
  shrug:[.78,.89], buttons:[.82,.966], capReach:[.966,1.034], capUp:[1.034,1.166], hem:[1.166,1.25], end:1.26,
});
export const VDL = Object.freeze({
  flat: [0.05, 0.2], flatToBundle: [0.2, 0.4],
  tunicReach: [0.4, 0.46], shake: [0.46, 0.56], swingR: [0.56, 0.7], sleeveL: [0.64, 0.8], swap: 0.8, sleeveR: [0.8, 0.9],
  shrug: [0.84, 0.96], buttons: [0.9, 1.1], capReach: [1.1, 1.2], capUp: [1.2, 1.34], hem: [1.34, 1.44], end: 1.48,
});

/** Head-frame data of a character, measured once in its idle pose: up / forward in the Head frame, and where its
 *  disguise cap sits (band centre, width) — the procedural officer's cap is put on exactly there. */
const HEADS = new Map();
function headInfo(m) {
  const id = m.characterId;
  if (HEADS.has(id)) return HEADS.get(id);
  const B = bonesOf(m), root = m.root, inner = m.real.inner;
  const keep = capturePose(m), idle = clipPose(m, 'idle', 0);
  if (idle) { for (const [k, q] of idle.q) if (B[k]) B[k].quaternion.copy(q); if (idle.pelvis) B.pelvis.position.copy(idle.pelvis); }
  upd(root);
  const hq = wq(B.Head).invert(), rq = wq(root);
  const up = new Vector3(0, 1, 0).applyQuaternion(hq), fwd = new Vector3(0, 0, 1).applyQuaternion(rq).applyQuaternion(hq);
  const out = { up: up.normalize(), fwd: fwd.normalize(), band: up.clone().multiplyScalar(0.1), width: 0.25 };
  const part = inner.parts?.['disguise:headgear'];
  if (part?.isSkinnedMesh) {
    const sk = part.skeleton, hi = sk.bones.indexOf(B.Head);
    if (hi >= 0) {
      const M = sk.boneInverses[hi].clone().multiply(part.bindMatrix);
      const pos = part.geometry.attributes.position, v = new Vector3();
      let lo = Infinity;
      const pts = [];
      for (let k = 0; k < pos.count; k++) { v.fromBufferAttribute(pos, k).applyMatrix4(M); pts.push(v.clone()); const h = v.dot(out.up); lo = Math.min(lo, h); }
      // The lowest points are the tip of the visor. Use the whole
      // silhouette to locate the skull, accounting for the overhang.
      const lat = new Vector3().crossVectors(out.up, out.fwd).normalize();
      const bounds = axis => {
        let a = Infinity, b = -Infinity;
        for (const p of pts) {
          const x = p.dot(axis);
          a = Math.min(a,x);
          b = Math.max(b,x);
        }
        return {mid:(a+b)*.5, size:b-a};
      };
      const w = bounds(lat);
      out.band = out.up.clone().multiplyScalar(lo+.045)
        .addScaledVector(lat,w.mid).addScaledVector(out.fwd,bounds(out.fwd).mid-.021);
      out.width = w.size;
    }
  }
  for (const [k, q] of keep.q) if (B[k]) B[k].quaternion.copy(q);
  if (keep.pelvis) B.pelvis.position.copy(keep.pelvis);
  upd(root);
  HEADS.set(id, out);
  return out;
}
/** World matrix of the procedural officer's cap as worn (art/clothesline.js makeOfficerCap: origin at the band's lower
 *  edge, +y up, +z the visor's way), from the Head bone as posed now. */
function wornCapMatrix(m, B) {
  const I = headInfo(m);
  const y = I.up.clone(), z = I.fwd.clone().addScaledVector(y, -I.fwd.dot(y)).normalize(), x = new Vector3().crossVectors(y, z);
  const s = I.width / 0.27;
  const local = new Matrix4().makeBasis(x, y, z).scale(new Vector3(s, s, s)).setPosition(I.band.clone().addScaledVector(y, -0.004));
  return B.Head.matrixWorld.clone().multiply(local);
}
/** Her own cap as a loose prop: the outfit's headgear mesh re-used unskinned, in the Head frame (exact as worn). */
function headgearProp(m, B, which) {
  const part = m.real.inner.parts?.[which === 'disg' ? 'disguise:headgear' : 'headgear'];
  if (!part?.isSkinnedMesh) return null;
  const sk = part.skeleton, hi = sk.bones.indexOf(B.Head);
  if (hi < 0) return null;
  const g = new Object3D(); g.name = 'spy_cap_' + which;
  const ms = new THREE_REF.Mesh(part.geometry, part.material);
  ms.matrixAutoUpdate = false; ms.matrix.copy(sk.boneInverses[hi].clone().multiply(part.bindMatrix));
  ms.castShadow = true; ms.frustumCulled = false;
  g.add(ms);
  return g;
}

/**
 * Program warm-up objects for a mission with the Spy (Game.loadMission → Game._warmFrame, every pass): the props the
 * take and the dressing show that nothing else draws — her own cap and the disguise cap as loose (unskinned) props in
 * her hand, the officer's cap and the rolled bundle of U — x-rayed with her as she holds them.
 * @returns {{objects: Object3D[], xray: Object3D[], done: () => void}|null}
 */
export function spyWarmObjects(world) {
  const spy = (world?.commandos || []).find((c) => c.role === 'spy' && realBody(c.model));
  if (!spy) return null;
  const m = spy.model, B = bonesOf(m), objects = [];
  for (const which of ['base', 'disg']) { const o = headgearProp(m, B, which); if (o) objects.push(o); }
  const own = [makeOfficerCapProp(), makeGarmentRef('tunic')];   // (their own geometry: disposed after; the caps' is the outfit's)
  objects.push(...own);
  const y = (world.groundY?.(spy.x, spy.z) || 0) + 1.2;
  objects.forEach((o, k) => { o.position.set(spy.x + 0.4 * k, y, spy.z); o.updateMatrixWorld(true); o.traverse((q) => { if (q.isMesh) q.frustumCulled = false; }); });
  return {
    objects, xray: objects,
    done: () => { for (const o of objects) o.removeFromParent(); for (const o of own) o.traverse((q) => { if (q.isMesh) q.geometry.dispose(); }); },
  };
}

/** Place `obj` at world matrix `Wm` under its current parent. */
function setWorld(obj, Wm) {
  obj.parent.updateWorldMatrix(true, false);
  Wm.clone().premultiply(obj.parent.matrixWorld.clone().invert()).decompose(obj.position, obj.quaternion, obj.scale);
  obj.updateMatrixWorld(true);
}
/** Blend two world matrices (position lerp, rotation slerp, scale lerp). */
const lerpM = (A, Z, k) => blendM(A, Z, k);

const palmPt = (B, s) => wp(B['hand_' + s]).lerp(wp(B['middle_01_' + s] || B['hand_' + s]), 0.55);

/** The line's pieces (cloths, cap) as built by art/clothesline.js, with their pegged layout remembered. */
function lineParts(rec) {
  const v = rec.vis;
  if (v.parts !== undefined) return v.parts;
  const o = rec.line?.object3d, uni = o?.getObjectByName?.('clothesline_uniform');
  if (!uni) return (v.parts = null);
  const piece = (n) => {
    const mesh = uni.getObjectByName('laundry_' + n);
    if (!mesh) return null;
    return { mesh, cloth: mesh.userData.cloth || null, pos: mesh.position.clone(), quat: mesh.quaternion.clone(), scale: mesh.scale.clone(), parent: mesh.parent };
  };
  return (v.parts = { uni, tunic: piece('tunic'), trousers: piece('trousers'), cap: piece('cap') });
}
/** Particle index (top row) of a garment's near edge to the point p, and its far edge. */
function nearEdge(pc, p) {
  const { nx } = pc.cloth, P = pc.cloth.x, mw = pc.mesh.matrixWorld;
  const at_ = (i) => new Vector3(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]).applyMatrix4(mw);
  const a = at_(0), b = at_(nx - 1);
  return a.distanceTo(p) <= b.distanceTo(p) ? { k: 0, far: nx - 1 } : { k: nx - 1, far: 0 };
}
/** The rope and its pegs back to their own shape, the laundry left on the line back on it (lineSway). */
function restoreSway(rec) {
  const S = rec.vis?.sway;
  if (!S) return;
  for (const R of [S.rope, S.pegs]) if (R) { R.mesh.geometry.attributes.position.array.set(R.base); R.mesh.geometry.attributes.position.needsUpdate = true; }
  for (const h of S.hang) {
    h.mesh.position.y = h.y0;
    if(h.mesh.userData.cloth) h.mesh.userData.cloth.shelter = 0;
  }
  rec.vis.sway = null;
}

// Release all props to their owner, even after a successful take. The
// simulation hides the uniform group once empty. On interruption the
// same meshes must be ready for a second grab.
function restoreLine(rec) {
  const L = rec.vis?.parts;
  if (!L) return;
  for (const n of ['tunic', 'trousers', 'cap']) {
    const pc = L[n];
    if (!pc) continue;
    if (pc.mesh.parent !== pc.parent) pc.parent.add(pc.mesh);
    pc.mesh.position.copy(pc.pos); pc.mesh.quaternion.copy(pc.quat); pc.mesh.scale.copy(pc.scale); pc.mesh.visible = true;
    if (pc.cloth) { pc.cloth.setPinned(pc.mesh.userData.pegs.map((i) => i)); pc.cloth.reset(); pc.cloth.write(); }
  }
}

function dressCleanup(rec) {
  const v = rec.vis;
  if (!v) return;
  restoreSway(rec);
  if (rec.mode === 'line') restoreLine(rec);
  for (const k of ['bundle', 'flat', 'tunic', 'kitCap']) {
    const o = v[k];
    if (!o || (k === 'tunic' && v.tunicReused)) continue;
    o.removeFromParent();
    // The loose flat cap is a view of the actor's own skinned mesh.
    if (k !== 'flat') o.traverse(q => { if (q.isMesh) q.geometry.dispose(); });
    v[k] = null;
  }
  const inner = rec.a?.model?.real?.inner;
  if (inner?.showHeadgear && v.hg !== undefined && v.hg !== null) inner.showHeadgear(null);
}

/** Step a standalone garment cloth on the sim clock (gravity only, in its mesh frame). */
function stepCloth(cloth, mesh, dt) {
  if (!(dt > 0)) return;
  const e = mesh.matrixWorld.elements, g = [0, 0, 0];
  for (let c = 0; c < 3; c++) { const ax = e[c * 4], ay = e[c * 4 + 1], az = e[c * 4 + 2], s2 = ax * ax + ay * ay + az * az || 1; g[c] = (-9.81 * ay) / s2; }
  cloth.advance(dt, [0, 0, 0], g, 0);
}

function dressFrame(world, rec, now) {
  const a = rec.a, am = a?.model, T = rec.T;
  const t = now - rec.t0;
  if (t < 0) return true;
  rec.vis ||= {};
  const vis = rec.vis;
  const dt = vis.now != null ? Math.max(0, now - vis.now) : 0;
  vis.now = now;
  const end = rec.abort != null ? Math.min(T.dur, rec.abort + 0.25) : T.dur;
  const on = t <= end + SA.aOut + 0.25 && a.alive !== false && !a.removed && !(vis.walkAt != null && t > vis.walkAt + 0.25);
  if (!on) return false;
  if (!realBody(am)) return true;
  const B = bonesOf(am), M = contactMarks(am);
  if (!M) return false;
  wardrobe.set(a, rec);
  dressPose(world, rec, am, B, M, t, dt, end);
  finish(am);
  return true;
}

// The cap, collar and buttons are consecutive contacts. Blend the palm
// and its orientation between them, never back to the idle wrist between
// beats. The same targets drive the cloth pins and the hand-held props.
function fitCoat(targets, B, F, P, D, hold, chest, V, m, vis) {
  const hand = (s, keys, pole) => {
    let i = 1;
    while (i < keys.length - 1 && D > keys[i][0]) i++;
    const a = keys[i-1], b = keys[i];
    const k = ramp(D, a[0], b[0]);
    const palm = a[1].clone().lerp(b[1], k);
    // Sweep round the temple to take the old peak off. A straight
    // lift from the bundle would put the palm across both eyes.
    if (s === 'r' && i === 1) palm.addScaledVector(F.l,-.089*Math.sin(k*Math.PI));
    if (s === 'r' && i === 2) palm.addScaledVector(F.u,.092*Math.sin(k*Math.PI));
    const from = handQ(B, s, a[2], a[3]), to = handQ(B, s, b[2], b[3]);
    const q = from.q.slerp(to.q, k);
    targets[s] = { wrist: palm.sub(from.off.applyQuaternion(q)), q, pole, w: 1 - ramp(D, V.hem[1], V.end+.18) };
  };
  const dir = (f, l, u) => F.f.clone().multiplyScalar(f).addScaledVector(F.l, l).addScaledVector(F.u, u).normalize();
  const up = F.u, inwards = dir(-1,0,0), edge = dir(0,1,-.3);
  const cap = wp(B.Head).addScaledVector(up,.103).addScaledVector(F.f,.085);
  const cradle = P(.266,-.137,1.244);
  const first = chest.clone().addScaledVector(F.f,.048).addScaledVector(up,.105);
  const last = first.clone().addScaledVector(up,-.25);
  const seat = Math.min(V.capUp[1]-.022,V.end);
  const k = ramp(D, V.capReach[1], seat);
  const from = capSeat(F,capSupport(F,hold,vis.side),vis.side);
  const to = wornCapMatrix(m,B);
  const lift = lerpM(from, to, k);
  const center = new Vector3().setFromMatrixPosition(lift);
  center.addScaledVector(F.f,.096*Math.sin(k*Math.PI));
  vis.lift = lift.setPosition(center);
  const radius = .1395 + (.155*to.getMaxScaleOnAxis()-.1395)*k;
  const band = center.clone().addScaledVector(F.l,-radius).addScaledVector(up,.033);
  hand('r', [
    [0, cradle, dir(.35,0,1), dir(1,.3,0)],
    [V.flat[1], cap.clone().addScaledVector(F.l,-.092), dir(0,1,.35), inwards],
    [(V.flat[1]+V.flatToBundle[1])/2, P(.225,-.292,1.524), edge, inwards],
    [V.flatToBundle[1], P(.235,.088,1.214), edge, dir(0,0,-1)],
    [V.tunicReach[1], P(.218,.024,1.226), edge, dir(0,0,-1)],
    [V.shake[1], P(.266,-.285,1.429), up, F.l],
    [V.swingR[1], P(-.138,-.397,1.33), up, inwards],
    [V.sleeveR[0], P(-.142,-.33,1.113), dir(-.6,0,-1), F.l],
    [V.sleeveR[1], P(.18,-.21,1.15), dir(1,.25,0), F.l],
    [V.buttons[0]+.075, first, edge, inwards],
    [V.buttons[1]-.027, last, edge, inwards],
    [V.capReach[1]-.060, P(.26,-.215,1.16), up, F.l],
    [V.capReach[1], band, up, F.l],
    [seat, band, up, F.l],
    [V.end, P(.14,-.274,.946), dir(1,.35,0), F.l]
  ], [-.53,-.45 + .29*bump(D,.67,.97),-.5 - .4*bump(D,.64,.96)]);
  // Keep the cap clear of the jacket as the left elbow slips in.
  const open = dir(1,-.6,0);
  hand('l', [
    [V.tunicReach[1], hold, open, up],
    [V.shake[1], P(.346,.165,1.019), open, up],
    [V.sleeveL[1], P(.24,.235,1.01), open, up],
    [V.buttons[0], P(.34,.21,1.126), open, up],
    [V.buttons[1]-.055, P(.36,.094,1.126), open, up],
    [V.capReach[1], hold, open, up],
    [V.hem[1], P(.17,.13,.87), dir(0,0,-1), inwards]
  ], [.6,-.22,.12]);
}

// Keep the same point of the cap's band under the fingers as it
// rotates. Select the rim on the right of the Spy on either approach.
function capSeat(F, seat, side=1) {
  return new Matrix4().makeBasis(F.l,F.u,F.f)
    .multiply(new Matrix4().makeRotationY(side>0 ? -2.39 : -.67))
    .multiply(new Matrix4().makeRotationX(side<0 ? -.4 : -.43)).setPosition(seat);
}
function capSupport(F, palm,side=1) {
  return palm.clone().addScaledVector(F.u,side<0 ? .080:.057)
    .addScaledVector(F.l,side<0 ? -.04 : -.044).addScaledVector(F.f,side<0 ? .052 : .035);
}
function capGrip(side) {
  return new Vector3(side*.158,side<0 ? -.023:.017,0);
}

function dressPose(world, rec, m, B, M, t, dt, end) {
  const vis = rec.vis, T = rec.T, root = m.root, line = rec.mode === 'line';
  const W = overlayW(rec, t, end);
  const pose0 = pose0Of(m, vis, rec);
  const D = t - T.d0;                                   // dressing clock
  const dressing = D >= 0 && rec.abort == null;
  const L = line ? lineParts(rec) : null;
  const F = frameOf(root), fwd = F.l.clone();
  const P = (f, l, u) => root.position.clone().addScaledVector(F.f, f).addScaledVector(F.l, l).addScaledVector(F.u, u);
  if (!vis.feet0) {
    if (pose0) { const keep = capturePose(m); mixPose(m, pose0, 1); upd(root); vis.feet0 = feetOf(B); mixPose(m, keep, 1); upd(root); } else vis.feet0 = feetOf(B);
  }
  const pre = capturePose(m);
  const idle = clipPose(m, 'idle', 0);
  if (idle) mixPose(m, idle, 1, m._guard);
  upd(root);
  // ---- feet: settle into the take spot (from the pose shown before), the step behind the laundry (right foot, left)
  const feetHere = feetOf(B);
  const feet = { l: { ...feetHere.l }, r: { ...feetHere.r } };
  const arc = (a0, a1, k, lift) => ({ p: a0.p.clone().lerp(a1.p, k).addScaledVector(F.u, lift * Math.sin(Math.PI * clamp(k, 0, 1))), q: a0.q.clone().slerp(a1.q, k) });
  if (line && t < 0.3) { feet.l = arc(vis.feet0.l, feetHere.l, ramp(t, 0, 0.16), 0.06); feet.r = arc(vis.feet0.r, feetHere.r, ramp(t, 0.06, 0.26), 0.06); }
  // the side-step along the line from the tunic to the trousers: a side-shuffle (the leading foot, the trailing one)
  const SS = DRESS.sideStep, tb = rec.plan?.take?.b;
  if (line && tb && rec.abort == null && t >= SS[0] - 0.02 && t < SS[1] + 0.06) {
    if (!vis.sideFeet) vis.sideFeet = feetOf(B);
    const s0 = SS[0], d = SS[1] - SS[0], mv = _sv.set(tb.x - rec.plan.take.x, 0, tb.z - rec.plan.take.z);
    const lead = mv.dot(F.l) >= 0 ? 'l' : 'r', trail = lead === 'l' ? 'r' : 'l';
    const mid = { p: vis.sideFeet[lead].p.clone().lerp(feetHere[lead].p, 0.55), q: vis.sideFeet[lead].q.clone().slerp(feetHere[lead].q, 0.55) };
    feet[lead] = t < s0 + d * 0.5 ? arc(vis.sideFeet[lead], mid, ramp(t, s0, s0 + d * 0.4), 0.07) : arc(mid, feetHere[lead], ramp(t, s0 + d * 0.62, SS[1] + 0.04), 0.06);
    feet[trail] = arc(vis.sideFeet[trail], feetHere[trail], ramp(t, s0 + d * 0.3, s0 + d * 0.78), 0.07);
  }
  if (line && rec.plan?.cover && T.step > 0 && rec.abort == null) {
    if (!vis.stepFeet && t >= T.take - 0.02) vis.stepFeet = feetOf(B);            // where the feet were as she set off
    if (vis.stepFeet && t < T.take + T.step + 0.05) {
      const s0 = T.take, s1 = T.take + T.step, o = rec.plan.take.b || rec.plan.take;
      // a side-shuffle: the leading foot half way, the trailing foot all the way, the leading foot home
      const d = s1 - s0, mv = new Vector3(rec.plan.cover.x - o.x, 0, rec.plan.cover.z - o.z);
      const lead = mv.dot(F.l) >= 0 ? 'l' : 'r', trail = lead === 'l' ? 'r' : 'l';
      const mid = { p: vis.stepFeet[lead].p.clone().lerp(feetHere[lead].p, 0.55), q: vis.stepFeet[lead].q.clone().slerp(feetHere[lead].q, 0.55) };
      feet[lead] = t < s0 + d * 0.5 ? arc(vis.stepFeet[lead], mid, ramp(t, s0, s0 + d * 0.38), 0.08) : arc(mid, feetHere[lead], ramp(t, s0 + d * 0.66, s1 + 0.04), 0.07);
      feet[trail] = arc(vis.stepFeet[trail], feetHere[trail], ramp(t, s0 + d * 0.3, s0 + d * 0.74), 0.08);
      if (rec.plan.cover.duck) {   // under the line: knees bent, head down
        const dk = bump(t, s0, s1);
        setPelvisWorld(m, B, wp(B.pelvis).addScaledVector(F.u, -0.3 * dk));
        turn(m, B.spine_01, fwd, 0.35 * dk); turn(m, B.spine_02, fwd, 0.25 * dk); turn(m, B.neck_01, fwd, 0.2 * dk);
      }
    }
  }
  const twist = fittingTurn(rec, t);
  if (twist) {
    turn(m, B.pelvis, F.u, twist*.25);
    turn(m, B.spine_01, F.u, twist*.25);
    turn(m, B.spine_02, F.u, twist*.25);
    turn(m, B.spine_03, F.u, twist*.25);
    F.f.applyAxisAngle(F.u, twist);
    F.l.applyAxisAngle(F.u, twist);
    fwd.copy(F.l);
  }
  // ---- hand targets: world palm points, finger / palm directions, elbow pole offsets [left, up, forward]
  const H = {};
  const add = (s, w, p, f, n, pole) => { if (w > 1e-3) (H[s] ||= []).push({ w, p, f: f.clone().normalize(), n: n.clone().normalize(), pole }); };
  const head = wp(B.Head), chestF = at(B, 'spine_03', M.chestPt);
  // her left forearm across her waist carrying the garments (line), or the bundle under her arm (U)
  // Tuck the bundle in as she passes the hanging trousers. Her
  // free hand still has room to clear their three pegs.
  const tuck = line ? ramp(t,1.54,1.82)*(1-ramp(t,2.48,2.83)) : 0;
  // Drop the supporting wrist while the waistband passes over the
  // peak. Let the reaching arm return to the side before changing.
  const dip = line ? ramp(t,2.25,2.46)*(1-ramp(t,2.59,2.73)) : 0;
  const lHold = P(.37-.121*tuck+.067*dip,.124*tuck-.073*dip,1.135-.122*dip);
  const bundleAt = () => wp(B.lowerarm_l).lerp(wp(B.hand_l), 0.5).addScaledVector(F.u, 0.06);
  if (line && L && !vis.tk) vis.tk = takeSetup(rec, L, world);
  const K = vis.tk;
  if (line && L && K) {
    const UP = F.u, palmIn = (s) => (s === 'l' ? F.l.clone().negate() : F.l.clone());
    // (1) the tunic: both hands up to its shoulder pegs, unpegged, lifted off the line and down to her chest, laid over
    //     her left forearm
    if (K.tunic) for (const s of ['l', 'r']) {
      const k = K.tunic[s], c = clothPt(L.tunic, k, new Vector3());
      const reachP = c.addScaledVector(UP, -0.035).addScaledVector(F.f, -0.03);
      // Approach the outside peg along the shirt, rather than
      // sweeping the knuckles through the cap hanging beside it.
      if (k === Math.max(K.tunic.l, K.tunic.r)) {
        const detour = 1-ramp(t,.455,VD.grab);
        reachP.addScaledVector(F.l, (s === 'r' ? .082 : -.134)*detour);
      }
      if (t >= VD.grab) K.grabP[s] ||= reachP.clone();
      const w = ramp(t, VD.reach[0], VD.reach[1]) * (s === 'l' ? 1 - ramp(t, VD.drape[0], VD.drape[0] + 0.2) : 1 - ramp(t, VD.drape[0] + 0.2, VD.drape[1]));
      let p = reachP;
      if (t >= VD.grab) {
        const pegT = VD.pegs[s === K.tunic.first ? 0 : 2];
        const chest = P(.324, s === 'l' ? .154 : -.18, s === 'l' ? 1.24 : 1.34);
        p = K.grabP[s].clone().addScaledVector(UP, -.061 * bump(t,pegT-.017,pegT+.18) + .045 * bump(t,pegT+.13,pegT+.31))
          .addScaledVector(F.f, -.067*ramp(t,pegT,pegT+.14)).lerp(chest, ramp(t,pegT+.105,VD.lift[1]));
        if (s === 'r') p.lerp(lHold.clone().addScaledVector(UP, 0.14).addScaledVector(F.l, -0.06), ramp(t, VD.drape[0], VD.drape[0] + 0.25));
      }
      const gk = ramp(t, VD.grab - 0.05, VD.grab + 0.1);
      add(s, w, p, UP.clone().addScaledVector(F.f, 0.25 + 0.35 * gk), F.f.clone().addScaledVector(palmIn(s), 0.2), s === 'l' ? [0.4, -0.5, -0.2] : [-0.4, -0.5, -0.2]);
    }
    // (2) the cap off its peg with the right hand on the side-step, into her left hand over the garments
    const cap = L.cap?.mesh;
    if (cap) {
      if (!vis.onLine) {
        cap.updateWorldMatrix(true,false);
        vis.onLine = cap.matrixWorld.clone();
        vis.side = new Vector3().setFromMatrixColumn(vis.onLine,0).dot(F.l)>0 ? -1 : 1;
      }
      const w = ramp(t,VD.capReach[0],VD.capGrab)*(1-ramp(t,VD.capHand,VD.capHand+.11));
      if (w > 0) {
        const k = ramp(t,VD.capGrab,VD.capHand);
        const pose = lerpM(vis.onLine,capSeat(F,capSupport(F,lHold,vis.side),vis.side),k);
        const p = capGrip(vis.side).applyMatrix4(pose);
        p.addScaledVector(UP,.055*bump(t, VD.capGrab,VD.capGrab+.154));
        const along = new Vector3(0,1,0).transformDirection(pose);
        const inward = new Vector3(-vis.side,0,0).transformDirection(pose);
        add('r',w,p,along,inward,[-.4,-.5,-.2]);
        vis.turn = pose;
      }
    }
    // (3) the trousers: her right hand to the near corner, pulled down and toward her (the pegs pop one by one), laid
    //     over her forearm on the tunic
    if (K.trousers) {
      const k = K.trousers.k, c = clothPt(L.trousers, k, new Vector3());
      const reachP = c.addScaledVector(UP, -0.035).addScaledVector(F.f, -0.03);
      reachP.addScaledVector(F.f,-.029);
      if (t >= VD.tGrab) K.tGrabP ||= reachP.clone();
      const w = ramp(t, VD.tReach[0], VD.tReach[1]);
      let p = reachP;
      if (t >= VD.tGrab) {
        const pulled = P(.274,-.188,1.346);
        p = K.tGrabP.clone().lerp(pulled, ramp(t, VD.tPull[0] + 0.04, VD.tPull[1]))
          .lerp(P(.12,.212,1.197),ramp(t,VD.tDrape[0]-.05,VD.tDrape[0]+.174))
          .lerp(P(.266,-.137,1.244),ramp(t,VD.tDrape[0]+.174,VD.tDrape[0]+.38));
        p.addScaledVector(F.u,.156*bump(t,2.602,2.796));
      }
      add('r', w, p, UP.clone().addScaledVector(F.f, 0.35), F.f.clone().addScaledVector(F.l, 0.3), [-0.4, -0.5, -0.2]);
    }
  } else if (!line) {
    const p = P(.012,-.23,.84).lerp(P(.266,-.137,1.244),ramp(t,0,.297));
    add('r', ramp(t,0,.10),p,F.u.clone().addScaledVector(F.f,.35),F.f.clone().addScaledVector(F.l,.3),[-.45,-.45,-.18]);
  }
  const wHold = line ? ramp(t, VD.drape[0], VD.drape[0] + .2) : ramp(t,.042,VD.kitCap[1]-.04);
  const cradle = lHold.clone();
  if (!line) cradle.lerp(P(.13,.14,.893), 1-ramp(t,.07,VD.kitCap[1]-.04));
  add('l', wHold, cradle, F.f.clone().addScaledVector(F.l, -.6), F.u, [.6,-.22,.12]);
  const V = line ? VDL : VDK;
  if (dressing) {
    const sg = bump(D, V.shrug[0], V.shrug[1]);
    turn(m, B.clavicle_l, F.f, -0.18 * sg); turn(m, B.clavicle_r, F.f, 0.18 * sg);
  } else if (rec.abort != null && t >= rec.abort) {
    // watched: a pat of the right hand on the bundle (it goes in her kit with the cap)
    add('r', bump(t, rec.abort - 0.02, rec.abort + 0.22), bundleAt().addScaledVector(F.f, 0.08), F.u.clone().negate(), F.l, [-0.4, -0.4, -0.2]);
  }
  // ---- solve: lean as needed, legs to the feet, arms to the targets, eyes on the work
  const T_ = {};
  for (const s of ['l', 'r']) {
    const list = H[s];
    if (!list?.length) continue;
    let tw = 0; const p = new Vector3(), f = new Vector3(), n = new Vector3(), pole = [0, 0, 0];
    for (const e of list) {
      tw += e.w; const k = e.w / tw;
      p.lerp(e.p, k); f.lerp(e.f, k); n.lerp(e.n, k); for (let i = 0; i < 3; i++) pole[i] += (e.pole[i] - pole[i]) * k;
    }
    const q = handQ(B, s, f.normalize(), n.normalize());
    T_[s] = { wrist: p.clone().sub(q.off.clone().applyQuaternion(q.q)), q: q.q, pole, w: Math.min(1, tw) };
  }
  if (rec.abort == null && t >= (line ? VD.tDrape[1] + .08 : .297)) {
    fitCoat(T_, B, F, P, D, lHold, chestF, V, m, vis);
  }
  const reachLen = 0.97 * M.arm;
  const short = () => Math.max(T_.l ? T_.l.w * (wp(B.upperarm_l).distanceTo(T_.l.wrist) - reachLen) : 0, T_.r ? T_.r.w * (wp(B.upperarm_r).distanceTo(T_.r.wrist) - reachLen) : 0);
  const spineLean = (x) => { turn(m, B.spine_01, fwd, x * 0.3); turn(m, B.spine_02, fwd, x * 0.35); turn(m, B.spine_03, fwd, x * 0.35); };
  let more = 0;
  for (let it = 0; it < 3 && (T_.l || T_.r); it++) {
    const over = short();
    if (over <= 0.004) break;
    const dm = clamp(over / 0.5, 0, 0.45 - more);
    if (dm <= 1e-3) break;
    spineLean(dm); more += dm;
  }
  vis.short = short();
  const ahead = P(1, 0, 1.45);
  const look = !dressing
    ? (line ? lookTake(rec, t, P, ahead) : path(t, [[0.05, P(0.4, -0.15, 1.1)], [VD.kitCap[1], P(0.35, 0.12, 1.0)], [T.d0, ahead]]))
    : path(D, [[0, ahead], [V.flat[0], P(.4,.1,1.15)], [V.flat[1], P(.6,0,1.4)], [V.shake[1], P(.45,-.25,1.35)],
      [V.sleeveR[1], P(.5,0,1.3)], [V.buttons[0]+.04, P(.25,0,.95)], [V.capReach[1], P(.6,-.1,1.65)],
      [V.capUp[1], P(.8,0,1.55)], [V.hem[1], P(.3,0,.85)], [V.end, ahead]]);
  lookAt(m, B, F, look, 0.7);
  legsTo(m, B, twist ? frameOf(root) : F, feet);
  const poleAt = (s, p) => wp(B['upperarm_' + s]).addScaledVector(F.l, p[0]).addScaledVector(F.u, p[1]).addScaledVector(F.f, p[2]);
  for (const s of ['l', 'r']) {
    const target = T_[s];
    if(!target) continue;
    const upper=B['upperarm_'+s], elbow=B['lowerarm_'+s], wrist=B['hand_'+s], finger=B['middle_01_'+s];
    const pole=poleAt(s,target.pole);
    limbIK(m,upper,elbow,wrist,target.wrist,pole,target.w,target.q);
    if(!finger) continue;
    // Carry the peg with the palm. When a pull folds the wrist back
    // past its working range, let the elbow share the turn instead.
    const palm = palmPt(B,s);
    for (let i=0; i<2; i++) {
      const joint=wp(wrist), axis=joint.clone().sub(wp(elbow)).normalize();
      const tip=wp(finger).sub(joint).normalize();
      const turnBy = tip.angleTo(axis) - .91;
      if(turnBy < .002) break;
      const axisQ = new Quaternion().setFromAxisAngle(tip.cross(axis).normalize(),turnBy);
      const aim = joint.sub(palm).applyQuaternion(axisQ).add(palm);
      limbIK(m,upper,elbow,wrist,aim,pole,1,axisQ.multiply(wq(wrist)));
    }
  }
  const brim = line ? ramp(t,VD.capReach[0],VD.capGrab)*(1-ramp(t,VD.capHand,VD.capHand+.12)) : 0;
  // Let the fingers open as the sleeve takes the load. The cap is
  // supported from below, not pinched throughout the walk to cover.
  const jacket = line ? ramp(t,.426,VD.grab+.05)*(1-ramp(t,VD.drape[0]-.02,VD.drape[0]+.19)) : 0;
  const grip = jacket+(line ? ramp(t,VD.tGrab-.11,VD.tGrab+.04)*(1-ramp(t,VD.tDrape[0]-.02,VD.tDrape[1])) : 0);
  const buttons = dressing ? ramp(D,0,V.flat[1])*(1-ramp(D,V.capUp[0],V.capUp[1])) : 0;
  if (T_.r) {
    const close = T_.r.w * (.206+.153*grip+.126*buttons-.093*brim);
    curl(m, B, 'r',close, .6*close);
  }
  if (T_.l) {
    const close = T_.l.w * (.152+.197*jacket+.087*buttons);
    curl(m, B, 'l',close,.57*close);
  }
  vis.targets = T_;
  const src = t < end && pose0 ? pose0 : pre;
  if (W < 0.999 && src) mixPose(m, src, 1 - W, m._guard);
  upd(root);
  // ---- props, with the hands where they are drawn this frame
  dressProps(rec, m, B, F, t, D, dt, { L, line, dressing });
}

/** World position of particle k of a garment's cloth (into `out`). */
function clothPt(pc, k, out) {
  const x = pc.cloth.x;
  pc.mesh.updateWorldMatrix(true, false);
  return out.set(x[k * 3], x[k * 3 + 1], x[k * 3 + 2]).applyMatrix4(pc.mesh.matrixWorld);
}

/**
 * Which corner each hand takes (line take): the tunic's two shoulder corners — the one on her left side to her left
 * hand (and which is unpegged first) — the trousers' corner on her right (her right hand) and the far one.
 */
function takeSetup(rec, L, world) {
  const tk = rec.plan?.take;
  if (!tk) return null;
  const left = new Vector3(Math.sin(tk.h), 0, -Math.cos(tk.h));
  const out = { grabP: {} };
  const ends = (pc) => {
    const nx = pc.cloth.nx, a = clothPt(pc, 0, new Vector3()), b = clothPt(pc, nx - 1, new Vector3());
    return { a: 0, b: nx - 1, la: a.dot(left), lb: b.dot(left) };
  };
  if (L.tunic?.cloth) {
    const e = ends(L.tunic);
    const l = e.la >= e.lb ? e.a : e.b, r = l === e.a ? e.b : e.a;
    out.tunic = { l, r, first: 'l' };
  }
  if (L.trousers?.cloth) {
    const e = ends(L.trousers);
    const k = e.la < e.lb ? e.a : e.b;   // the corner on her right
    out.trousers = { k, far: k === e.a ? e.b : e.a };
  }
  return out;
}

/**
 * One garment off the line (VerletCloth pins, mesh-local): its corners in her palms from `grab` (the other pegs let go
 * at their `release` times), out of the uniform's group into the scene (still wind-ticked), then laid over her left
 * forearm (`drape`): its middle row drawn onto the arm (elbow → wrist, `layer` m above it), the corners let go, the
 * halves hanging. Until the dressing takes the tunic (st.handed).
 */
function garmentFrame(rec, m, B, pc, st, t, o) {
  const cl = pc?.cloth, mesh = pc?.mesh;
  if (!cl || !mesh || st.handed) return;
  if (!st.on) {
    st.on = true; st.mesh = mesh; st.cloth = cl;
    const scene = m.root.parent;
    if (scene && mesh.parent !== scene) scene.attach(mesh);   // (the line's uniform group is hidden at the take)
    mesh.frustumCulled = false;
    mesh.updateMatrixWorld(true);
  }
  const nx = cl.nx, row = Math.floor(cl.ny / 2), mid = [];
  for (let i = 0; i < nx; i++) mid.push(row * nx + i);
  const d0 = o.drape[0], dIn = d0 + 0.25;
  // pins now
  let pins = [...o.corners];
  if (t < d0) {
    for (const [k, at] of o.release) if (t < at && !pins.includes(k)) pins.push(k);
    if (t < o.grab + 1e-3) pins = [...new Set([...pins, ...(mesh.userData.pegs || [])])];
  } else if (t < dIn) pins = [...o.corners, ...mid];
  else pins = mid;
  const key = pins.join(',');
  if (st.pins !== key) {
    if (t >= d0 && !st.mid0) { st.mid0 = mid.map((k) => [cl.x[k * 3], cl.x[k * 3 + 1], cl.x[k * 3 + 2]]); }
    cl.setPinned(pins); st.pins = key;
  }
  mesh.updateMatrixWorld(true);
  // the corners in her palms (until the corners are let go over the arm)
  if (t < dIn) o.corners.forEach((k, j) => {
    // Take the weight on the ball of the hand facing the two fingers.
    const s=o.hands[j], pinch = palmPt(B,s), tip = B['index_03_'+s];
    if (tip) pinch.addScaledVector(wp(tip).sub(pinch).normalize(),.017);
    const lp = mesh.worldToLocal(pinch);
    cl.movePin(k, lp.x, lp.y, lp.z);
    const thumb = B['thumb_04_leaf_'+s] || B['thumb_03_'+s];
    if (tip && thumb && cl.pinch) {
      const end = wp(tip).lerp(wp(thumb),.43);
      cl.pinch(k,mesh.worldToLocal(end).sub(lp),ramp(t,o.grab,o.grab+.081)*(1-ramp(t,d0,dIn)));
    }
  });
  else cl.grips = null;
  // the middle row onto her left forearm
  if (t >= d0 && st.mid0) {
    const e = wp(B.lowerarm_l), h = wp(B.hand_l), up = new Vector3(0, 1, 0);
    const k = ramp(t, d0, dIn);
    cl.foldOnArm?.(mesh.worldToLocal(e.clone()), mesh.worldToLocal(h.clone()), o.layer, k * k);
    for (let i = 0; i < nx; i++) {
      const u = 0.12 + 0.76 * (i / (nx - 1));
      const w = e.clone().lerp(h, u).addScaledVector(up, 0.045 + o.layer + .014*(1-u));
      const lp = mesh.worldToLocal(w), a = st.mid0[i];
      cl.movePin(mid[i], a[0] + (lp.x - a[0]) * k, a[1] + (lp.y - a[1]) * k, a[2] + (lp.z - a[2]) * k);
    }
  }
}

/**
 * The line springing up and swaying as a garment leaves it (the tunic lifted off, the cap, the trousers' last peg): a
 * damped swing of the rope with its pegs and the laundry left on it, plus the lift of the load gone (easing back by
 * the end of the action). Rope / pegs: own copies of their positions (restored by dressCleanup).
 */
function lineSway(rec, t) {
  const v = rec.vis, g = rec.line?.object3d;
  if (!g) return;
  if (!v.sway) {
    const rope = g.getObjectByName('clothesline_rope'), pegs = g.getObjectByName('clothesline_pegs');
    const keep = (mesh) => (mesh ? { mesh, base: Float32Array.from(mesh.geometry.attributes.position.array) } : null);
    const hang = [];
    for (const c of g.children) if (c.isMesh && /^laundry_/.test(c.name)) hang.push({ mesh: c, y0: c.position.y, x: c.geometry.boundingSphere?.center.x ?? 0 });
    v.sway = { rope: keep(rope), pegs: keep(pegs), hang, span: LAUNDRY.span };
  }
  const S = v.sway, span = S.span, end = rec.T.dur;
  const ev = [[VD.lift[0] + 0.08, LAUNDRY.tunic, 1], [VD.capGrab + 0.05, LAUNDRY.cap, 0.35], [VD.tPegs[2], LAUNDRY.trousers, 1]];
  const settle = 1 - ramp(t, end - 0.6, end);
  // Evaluate the impulse once per release, even for finely turned pegs.
  const waves = [];
  for (const [te, xe, a] of ev) {
    const u = t - te;
    if (u < 0) continue;
    const amplitude = SWAY.lift * ramp(u, 0, 0.12) * settle
      + SWAY.amp * Math.exp(-u / SWAY.decay) * Math.sin(TAU_ * SWAY.hz * u);
    waves.push([xe, a * amplitude]);
  }
  const dy = (x) => {
    let y = 0;
    for (let i = 0; i < waves.length; ++i) {
      const xe = waves[i][0];
      const tri = x < xe ? (x + span / 2) / (xe + span / 2) : (span / 2 - x) / (span / 2 - xe);
      y += clamp(tri, 0, 1) * waves[i][1];
    }
    return y;
  };
  for (const R of [S.rope, S.pegs]) {
    if (!R) continue;
    const pa = R.mesh.geometry.attributes.position, b = R.base;
    for (let i = 0; i < pa.count; i++) pa.array[i * 3 + 1] = b[i * 3 + 1] + dy(b[i * 3]);
    pa.needsUpdate = true;
  }
  // Keep the wind-blown shirt on the far side of her forearm while
  // she is in cover. Crossing under the line reverses the pressure.
  const side = rec.plan.cover?.side || rec.plan.take.side;
  for (const h of S.hang) {
    h.mesh.position.y = h.y0 + dy(h.x);
    if (h.mesh.userData.cloth) h.mesh.userData.cloth.shelter = side*ramp(t,rec.T.d0-.26,rec.T.d0);
  }
}
const TAU_ = Math.PI * 2;

/** Where her eyes are during the take: the tunic, the cap, the trousers, the garments on her arm, then ahead. */
function lookTake(rec, t, P, ahead) {
  return path(t, [[0.05, P(0.45, 0, 1.55)], [VD.lift[0], P(0.45, 0, 1.6)], [VD.drape[0] + 0.1, P(0.35, 0.05, 1.1)], [VD.capReach[0] + 0.05, P(0.45, -0.3, 1.6)],
    [VD.capToL[1], P(0.35, 0.05, 1.1)], [VD.tReach[0] + 0.15, P(0.45, -0.15, 1.6)], [VD.tPull[1], P(0.4, -0.05, 1.3)], [VD.tDrape[1], P(0.32, 0.05, 1.05)],
    [rec.T.take + 0.1, ahead]]);
}

function dressProps(rec, m, B, F, t, D, dt, ctx) {
  const vis = rec.vis, root = m.root, inner = m.real.inner, { L, line, dressing } = ctx;
  const cradled = () => capSeat(F,capSupport(F,palmPt(B,'l'),vis.side),vis.side);
  // the garments: the tunic in both hands, unpegged, laid over her forearm; the trousers in her right hand, pulled off
  // their pegs one after the other, laid on it; the line springing up and swaying each time
  if (line && L && vis.tk) {
    const K = vis.tk;
    if (K.tunic && t >= VD.grab) garmentFrame(rec, m, B, L.tunic, K.tunicSt ||= { kind: 'tunic' }, t, {
      corners: [K.tunic.l, K.tunic.r], hands: ['l', 'r'], grab: VD.grab, release: [[3, VD.pegs[1]]], drape: VD.drape, layer: 0 });
    if (K.trousers && t >= VD.tGrab) garmentFrame(rec, m, B, L.trousers, K.trousersSt ||= { kind: 'trousers' }, t, {
      corners: [K.trousers.k], hands: ['r'], grab: VD.tGrab, release: [[3, VD.tPegs[1]], [K.trousers.far, VD.tPegs[2]]], drape: VD.tDrape, layer: 0.035 });
    lineSway(rec, t);
    const cap = L.cap?.mesh;
    if (cap) {
      if (t >= VD.capGrab && !vis.capInR) { B.hand_r.attach(cap); vis.capInR = true; }
      if (t >= VD.capHand && !vis.capInL) { B.hand_l.attach(cap); vis.capInL = true; }
      if (vis.capInR && !vis.capInR2) {
        if (vis.capInL) setWorld(cap, cradled());
        else {
          const band = capGrip(vis.side).applyMatrix4(vis.turn);
          const position = new Vector3().setFromMatrixPosition(vis.turn)
            .sub(band).add(palmPt(B,'r'));
          setWorld(cap,vis.turn.setPosition(position));
        }
        const legs = L.trousers?.cloth;
        if (legs && (legs.pressure || t < VD.tDrape[0]+.18)) {
          const band = L.trousers.mesh.worldToLocal(wp(cap));
          const push = ramp(t,VD.capGrab,VD.capGrab+.085)*(1-ramp(t,VD.tDrape[0]-.04,VD.tDrape[0]+.18));
          const hand = L.trousers.mesh.worldToLocal(wp(B.hand_r));
          const handWeight = ramp(t, VD.tReach[0],VD.tReach[1]-.08)*(1-ramp(t,VD.tDrape[0]+.022,VD.tDrape[0]+.176));
          legs.shield(band, hand, rec.plan.take.side, push, handWeight);
        }
      }
    }
  } else if (!line) {
    // From inventory, use the same folded garment, pose, hand-off and
    // unfolding as the tunic from the line. Only this copy needs a
    // local cloth tick since it isn't attached to the map's wind list.
    if (t >= VD.kitOut && !vis.bundle) {
      vis.kitCap = makeOfficerCapProp();
      B.hand_l.add(vis.kitCap);
      vis.bundle = makeGarmentRef('tunic');
      root.parent.add(vis.bundle);
      vis.bundle.position.copy(wp(root));
      vis.bundle.quaternion.copy(wq(root));
      vis.bundle.updateMatrixWorld(true);
      vis.fold = { mesh:vis.bundle, cloth:vis.bundle.userData.cloth };
    }
    if (vis.fold && !vis.fold.handed) {
      const {mesh,cloth} = vis.fold;
      garmentFrame(rec, m, B, vis.fold,vis.fold,t,{
        corners:[],grab:0,release:[],hands:[],drape:[-.3,0],layer:0
      });
      if (!vis.fold.settled) {
        cloth.x.set(cloth.fold);
        cloth.px.set(cloth.x);
        cloth.write();
        vis.fold.settled=true;
      }
      stepCloth(cloth,mesh,dt);
    }
    if (vis.kitCap && !vis.capInR2) setWorld(vis.kitCap,cradled());
  }
  const capObj = line ? L?.cap?.mesh : vis.kitCap;
  const V = line ? VDL : VDK;
  if (dressing) {
    // her own cap: off her head into her right hand (the outfit's cap itself, exactly as worn), then into the bundle
    if (D >= V.flat[1] && !vis.flat && D < V.flatToBundle[1]) {
      vis.flat = headgearProp(m, B, 'base');
      if (vis.flat) { B.Head.add(vis.flat); vis.flat.updateMatrixWorld(true); B.hand_r.attach(vis.flat); }
    }
    if (vis.flat) vis.flat.visible = D < V.flatToBundle[1] - 0.01;
    if (capObj) {
      if (D >= V.capReach[1] - 0.01 && !vis.capInR2) { B.hand_r.attach(capObj); vis.capInR2 = true; }
      if (vis.capInR2) {
        const done = ramp(D, V.capUp[1]-.055,V.capUp[1]-.022);
        setWorld(capObj, lerpM(vis.lift, wornCapMatrix(m, B), done));
        capObj.visible = D < V.capUp[1];
      }
    }
    // the tunic: unrolled out of the bundle by its collar, shaken out, swung round her back; it is on at the swap
    if (D >= V.tunicReach[1] && D < V.swap && !vis.tunic) {
      const dr = line ? vis.tk?.tunicSt : vis.fold;
      if (dr?.mesh && dr.on) {   // the tunic taken off her forearm by its collar (the line's own cloth)
        vis.tunic = dr.mesh; vis.tunicReused = true; dr.handed = true;
        const cl = dr.cloth;
        cl.support = 0;
        vis.tc0 = new Vector3(cl.x[3], cl.x[4], cl.x[5]);
        cl.setPinned([1]);
      } else {
        vis.tunic = makeGarmentRef('tunic'); vis.tunic.frustumCulled = false;
        root.parent.add(vis.tunic);
        vis.tunic.quaternion.copy(wq(root));
        const cl = vis.tunic.userData.cloth;
        vis.tc0 = new Vector3(cl.x[3], cl.x[4], cl.x[5]);
        cl.setPinned([1]);
      }
    }
    if (line && vis.tk?.trousersSt?.mesh) vis.tk.trousersSt.mesh.visible = D < V.sleeveL[0] + 0.05;   // (on with the outfit)
    if (vis.tunic) {
      const cl = vis.tunic.userData.cloth, out = vis.tunicReused ? 1 : ramp(D, V.tunicReach[1], V.tunicReach[1] + 0.08);
      vis.tunic.visible = D < V.swap;
      if (vis.tunic.visible) {
        vis.tunicHeld = !vis.tunicReused || D >= V.tunicReach[1] + 0.08;
        if (vis.tunicReused && D < V.tunicReach[1] + 0.08) {   // off her arm: the collar corner drawn to her palm
          vis.tunic.updateMatrixWorld(true);
          const lp = vis.tunic.worldToLocal(palmPt(B, 'r')), k = ramp(D, V.tunicReach[1] - 0.02, V.tunicReach[1] + 0.08);
          cl.movePin(1, vis.tc0.x + (lp.x - vis.tc0.x) * k, vis.tc0.y + (lp.y - vis.tc0.y) * k, vis.tc0.z + (lp.z - vis.tc0.z) * k);
        } else if (out < 1) {   // unrolling: grows from her hand, its collar corner kept in the palm
          const sc = 0.25 + 0.75 * out;
          vis.tunic.scale.setScalar(sc);
          vis.tunic.position.copy(palmPt(B, 'r').sub(vis.tc0.clone().multiplyScalar(sc).applyQuaternion(vis.tunic.quaternion)));
          vis.tunic.updateMatrixWorld(true);
          cl.movePin(1, vis.tc0.x, vis.tc0.y, vis.tc0.z);
        } else {         // then it hangs from her hand and swings with it
          if (vis.tunic.scale.x !== 1) { vis.tunic.scale.setScalar(1); }
          vis.tunic.updateMatrixWorld(true);
          const lp = vis.tunic.worldToLocal(palmPt(B, 'r'));
          cl.movePin(1, lp.x, lp.y, lp.z);
        }
        if (D >= V.sleeveL[0] + 0.06) {   // the far collar corner caught by her left hand behind her shoulder
          if (!vis.tPinned) { cl.setPinned([1, 5]); vis.tPinned = true; }
          const lp = vis.tunic.worldToLocal(palmPt(B, 'l'));
          cl.movePin(5, lp.x, lp.y, lp.z);
        }
        if (!line || !vis.tunicReused) stepCloth(cl, vis.tunic, dt);   // (the line's own cloth: stepped by the wind tick)
      }
    }
  } else if (rec.abort != null && t >= rec.abort) {
    const k = ramp(t, rec.abort, rec.abort + 0.2);
    if (line && k >= 0.9) for (const st of [vis.tk?.tunicSt, vis.tk?.trousersSt]) if (st?.mesh) st.mesh.visible = false;   // (in her kit)
    if (capObj) capObj.visible = k < 0.9;
  }
  // headgear: her own until she lifts it off, none in between, the officer's once it is on (then the outfit's own)
  // (at a line the cap goes on after the swap: no headgear at all from her own cap's lifting to the officer's seating)
  const hg = !dressing ? null : D < V.flat[1] ? null : D < V.capUp[1] ? 'none' : D < V.swap ? 'disg' : null;
  if (hg !== (vis.hg ?? null) && inner.showHeadgear) { inner.showHeadgear(hg); vis.hg = hg; }
}

/** A point along keyed positions [[t, Vector3], …] at time x (eased between keys, held before / after). */
function path(x, keys) {
  if (x <= keys[0][0]) return keys[0][1].clone();
  for (let i = 1; i < keys.length; i++) if (x <= keys[i][0]) return keys[i - 1][1].clone().lerp(keys[i][1], ramp(x, keys[i - 1][0], keys[i][0]));
  return keys[keys.length - 1][1].clone();
}

/** Turn her neck and head toward a world point (weight w; yaw and pitch shared 40 / 60). */
function lookAt(m, B, F, p, w) {
  if (w <= 1e-3) return;
  const h = wp(B.Head), d = p.clone().sub(h);
  const yaw = Math.atan2(d.dot(F.l), d.dot(F.f)), pitch = Math.atan2(-d.dot(F.u), Math.hypot(d.dot(F.l), d.dot(F.f)));
  const y = clamp(yaw, -1, 1) * w, pt = clamp(pitch, -0.5, 0.9) * w;
  turn(m, B.neck_01, F.u, 0.4 * y); turn(m, B.Head, F.u, 0.6 * y);
  turn(m, B.neck_01, F.l, 0.4 * pt); turn(m, B.Head, F.l, 0.6 * pt);
}

/**
 * Dressing metrics as drawn now: which uniform pieces still hang on the line (visible, pegged), each hand to its target,
 * the cap and the bundle props, the headgear shown, disguised.
 */
export function dressMetrics(spy, line) {
  const m = spy?.model;
  const rec = (spy?.world?.spyActs || []).find((r) => r.kind === 'dress' && r.a === spy) || null;
  const uni = line?.object3d?.getObjectByName?.('clothesline_uniform');
  const onLine = {};
  for (const n of ['tunic', 'trousers', 'cap']) {
    const o = uni?.getObjectByName?.('laundry_' + n);
    onLine[n] = !!(o && uni.visible && o.visible && o.parent && (o.parent === uni) && (!o.userData.cloth || o.userData.cloth.pinned == null || o.userData.cloth.pinned.length >= 3));
  }
  const out = { onLine, disguised: !!spy?.disguised, mode: rec?.mode ?? null };
  if (!realBody(m) || !rec?.vis) return out;
  const B = bonesOf(m), v = rec.vis;
  const err = {};
  for (const s of ['l', 'r']) { const T_ = v.targets?.[s]; if (T_ && T_.w > 0.99) err[s] = +wp(B['hand_' + s]).distanceTo(T_.wrist).toFixed(4); }
  out.handErr = err;
  out.bundle = !!(v.bundle && v.bundle.visible);
  out.hg = v.hg ?? null;
  const cap = line ? v.parts?.cap?.mesh : v.kitCap;
  if (cap && cap.visible && cap.parent) {
    out.capParent = cap.parent.name;
    if (cap.parent === B.hand_l || cap.parent === B.hand_r) out.capToPalm = +wp(cap).distanceTo(palmPt(B, cap.parent === B.hand_l ? 'l' : 'r')).toFixed(4);
    const worn = new Vector3().setFromMatrixPosition(wornCapMatrix(m, B));
    out.capToWorn = +wp(cap).distanceTo(worn).toFixed(4);
  }
  // the garments off the line: their held corners to her palms, their middle on her forearm, how high they hang
  const K = v.tk, t = (spy.world?.time ?? 0) - rec.t0;
  if (K && v.parts) {
    const pinnedTo = (pc, k) => !!pc.cloth.pinned && Array.from(pc.cloth.pinned).includes(k);
    for (const [n, st, corners] of [['tunic', K.tunicSt, K.tunic ? [[K.tunic.l, 'l'], [K.tunic.r, 'r']] : []], ['trousers', K.trousersSt, K.trousers ? [[K.trousers.k, 'r']] : []]]) {
      const pc = v.parts[n];
      if (!pc?.cloth || !st?.on || st.handed || !pc.mesh.visible) continue;
      const g = (out.garments ||= {})[n] = { onLine: pc.mesh.parent === v.parts.uni };
      for (const [k, s] of corners) if (pinnedTo(pc, k)) g['corner_' + s] = +clothPt(pc, k, new Vector3()).distanceTo(palmPt(B, s)).toFixed(4);
      const row = Math.floor(pc.cloth.ny / 2) * pc.cloth.nx;
      if (pinnedTo(pc, row)) {   // its middle on her forearm: the row's particles to the forearm segment
        const e = wp(B.lowerarm_l), h = wp(B.hand_l), seg = h.clone().sub(e), l2 = seg.lengthSq();
        let worst = 0;
        for (let i = 0; i < pc.cloth.nx; i++) {
          const q = clothPt(pc, row + i, new Vector3()), u = clamp(q.clone().sub(e).dot(seg) / l2, 0, 1);
          worst = Math.max(worst, q.distanceTo(e.clone().addScaledVector(seg, u)));
        }
        g.forearm = +worst.toFixed(4);
      }
      // highest point of the cloth (world y) against the line's height: off the line = below it
      let top = -Infinity; for (let i = 0; i < pc.cloth.nx; i++) top = Math.max(top, clothPt(pc, i, new Vector3()).y);
      g.top = +top.toFixed(3);
    }
    out.t = +t.toFixed(3);
  }
  if (v.flat && v.flat.visible) {   // her own cap in her hand: its centre to her palm
    const c = new THREE_REF.Box3().setFromObject(v.flat).getCenter(new Vector3());
    out.flatToPalm = +c.distanceTo(palmPt(B, 'r')).toFixed(4);
  }
  if (v.tunic && v.tunic.visible && v.tunicHeld) {   // (once its collar is in her hand: taken off her arm, it is drawn there first)
    const cl = v.tunic.userData.cloth;
    out.tunicCorner = +new Vector3(cl.x[3], cl.x[4], cl.x[5]).applyMatrix4(v.tunic.matrixWorld).distanceTo(palmPt(B, 'r')).toFixed(4);
  }
  return out;
}
