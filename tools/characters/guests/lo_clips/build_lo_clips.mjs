#!/usr/bin/env node
// build_lo_clips.mjs - LIGHTS OUT guests' own clips on the UAL rig (CC0 project code), authored with the guests DSL
// (pipeline/web/guest_synth.js poseClip: source frames slerped, pelvis on a spline, limbs IK-solved to planted targets)
// against the SHIPPED base library (assets/characters/anims/base_anims.glb: the same UAL skeleton and rest pose).
//
//   node tools/characters/guests/lo_clips/build_lo_clips.mjs <out.json>
//   GLTF_DEPS=<gltf-transform node_modules> node tools/characters/prone/write_anims.mjs <out.json> \
//     --only=idle_tonino,throw_stone,throw_tonino,idle_grethe,smalltalk,smalltalk_idle,run_lark,walk_lark assets/characters/anims/guest_anims.glb
//
// Character space: +Z forward, +X = the character's LEFT, metres on the UAL rig (pelvis 0.877 m, head bone 1.53 m).
//   idle_tonino     4.0 s loop  weight on the right leg, hands shoved in the shorts' pockets, elbows out, chin up; a glance
//                               over the left shoulder at 2.6 s, a scuff of the left foot at 3.4 s
//   throw_stone     0.95 s      an over-arm street throw on the UAL OverhandThrow frames (verify-r1: the r4 side-arm flick
//                               stayed at waist height and read as nothing from the game camera): weight back while the
//                               left foot steps out and the left arm points, the stone cocked behind and above the head
//                               (0.27 s), the arm whips over the top, release high and forward at 0.41 s (the sim lets the
//                               stone go at THROW_TIME 0.4 s; prop hideAfter 0.44), follow-through onto the front foot with
//                               the head up watching it fly (the source's bowling-deep bend lifted), cocky recovery
//   throw_tonino    0.95 s      r13: the same street throw for his cigarette packs (guestkit alias: Tonino's 'throw')
//   run_lark        loop        Lark's run (both bodies): the six's jog re-synthesised (synth.js resampleLoco) with a
//                               shorter step and a quicker cadence (1.05 m steps vs the six's 1.35), heels kept low, an
//                               upright body and a small arm swing: in a 1943 coat or skirt the six's lunge spread her
//                               feet a metre apart and tented the hem between the knees (verify-r1)
//   walk_lark       loop        Lark's walk (both bodies): the UAL walk re-synthesised at the six's walking speed with a
//                               civilian step (0.75 m at 176/min vs walk_fast's 0.84 m at 158), low foot lift, small arm
//                               swing, feet drawn in to a narrow track, trunk upright (verify-r2: the military stride)
//   idle_grethe     4.5 s loop  upright, feet close, left hand resting on the bag strap at her chest; a slow look right
//   smalltalk       0.6 s       Grethe's step-in: weight onto the front foot, the right hand opens towards him
//   smalltalk_idle  3.0 s loop  the held conversation (UAL talking frames): left hand on the strap, hip out, head tilts
//   crouch_walk_lark loop       r12 (verify-r7 #2): Lark's crouch (both bodies): her civilian walk with the knees together
//                               and pointing ahead, a half bend of the knees, the body bowed forward from the hips, short
//                               quick steps on a narrow track (the UAL duck walk spread her knees under the skirt)
//   crouch_idle_lark 4.5 s loop the same crouch standing (idle_grethe's look round, the hand on the strap)
import { writeFileSync, readFileSync } from 'node:fs';
import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { loadLib } from './ual.mjs';
import { poseClip, overlay, frameAt, applyQ, rotW, setPelvisW, handToPelvis, carriedFrame } from '../pipeline/web/guest_synth.js';
import { loadGuestRig } from './guestrig.mjs';
import { resampleLoco, ik2, makeRig, setWorldQuat } from '../pipeline/web/synth.js';

const out = process.argv[2] || '/tmp/lo_clips.json';
const L = await loadLib('base_anims');
const ual = L.scene;   // poseClip takes the UAL scene (as the old job passed u1.scene)
const C = (n) => { const c = L.clips.get(n); if (!c) throw new Error('no clip ' + n); return c; };
const idle = C('idle'), talk = C('talk'), overhand = C('throw'), jog = C('run');
const I = (t) => [idle, t % idle.duration];
const T = (t) => [talk, t % talk.duration];

// ---------------- r12 helpers: legs without the source's twist (verify-r7 #1)
// The prone source frames (the frog crawl, the prone death) roll each thigh 45-85 deg about its own axis (the hips turned
// out). Ik2 only swings the legs to their new targets, so the twist came along: face down in Lark's narrow skirt the
// outer front of each thigh turned up into the skirt's side panel and the stockings showed through it by 1-2 cm.
// untwistLeg keeps the knee and the ankle where they are and puts the thigh back on its rest rotation relative to the
// pelvis (then the smallest swing onto the knee), the calf likewise relative to the thigh (a hinge); kneeling or lying
// (the shin near level) the foot points back along the shin with its ball just off the ground, standing it keeps its pose
const X = new THREE.Vector3(1, 0, 0);
const wpos = (o) => o.getWorldPosition(new THREE.Vector3());
const wquat = (o) => o.getWorldQuaternion(new THREE.Quaternion());
const REST = (() => { const R0 = makeRig(ual); const q = {}; for (const [b, qq] of R0.rest) q[b.name] = qq.clone(); return q; })();
function swingTo(b, from, to) {
  const p = wpos(b), u = from.clone().sub(p).normalize(), v = to.clone().sub(p).normalize();
  setWorldQuat(b, new THREE.Quaternion().setFromUnitVectors(u, v).multiply(wquat(b)));
}
function untwistLeg(R, s, { ballY = 0.04 } = {}) {
  const B = R.B, th = B['thigh_' + s], ca = B['calf_' + s], ft = B['foot_' + s], ball = B['ball_' + s];
  R.root.updateMatrixWorld(true);
  const knee = wpos(ca), ankle = wpos(ft), fq = wquat(ft);
  th.quaternion.copy(REST[th.name]); th.updateMatrixWorld(true); swingTo(th, wpos(ca), knee);
  ca.quaternion.copy(REST[ca.name]); ca.updateMatrixWorld(true); swingTo(ca, wpos(ft), ankle);
  setWorldQuat(ft, fq);
  if (!ball) return;
  const shin = ankle.clone().sub(knee).normalize();
  const w = THREE.MathUtils.smoothstep(1 - Math.abs(shin.y), 0.55, 0.85);
  if (w <= 0) return;
  ft.quaternion.copy(REST[ft.name]); ft.updateMatrixWorld(true);
  const base = wquat(ft), toe = wpos(ball).sub(wpos(ft)).normalize();
  const ax = new THREE.Vector3().crossVectors(toe, shin);
  if (ax.lengthSq() < 1e-10) return;
  ax.normalize();
  const ang = Math.acos(THREE.MathUtils.clamp(toe.dot(shin), -1, 1));
  let best = null, bestE = Infinity;
  for (let k = 0; k <= 16; k++) {
    const f = 0.4 + 0.6 * k / 16;
    setWorldQuat(ft, new THREE.Quaternion().setFromAxisAngle(ax, ang * f).multiply(base));
    const y = wpos(ball).y, e = Math.abs(y - ballY) + (y < ballY - 0.02 ? 1 : 0);
    if (e < bestE) { bestE = e; best = wquat(ft); }
  }
  setWorldQuat(ft, fq.clone().slerp(best, w));
}
const untwistBoth = (R) => { untwistLeg(R, 'l'); untwistLeg(R, 'r'); R.root.updateMatrixWorld(true); };

// ---------------- Tonino: idle_tonino (fists on his hips, elbows out, weight on the right leg, chin up)
// feet stay where the UAL idle plants them ('src': no knee bow); the weight shift is a small pelvis sway + roll
// r17 (verify-r11 #1b, BLOCKING: "Tonino's hanging forearm passes through the rope belt and the cigarette packs: the rope
// draws over the arm and the waistband lip cuts a notch into the forearm"): r1..r16 shoved his hands "in his pockets" -
// UAL-space targets in front of the thighs, so on his body the forearms ran down through the cord, the packs (front
// right) and the stone pouch (front left). The street kid now stands with his fists on his hips, elbows out: the fists
// on the waist above the cord at its sides (where nothing hangs), the forearms out to the elbows - nowhere near the kit.
// Two passes like Lark's idle: the body keyed on the UAL rig as r16, then both arms solved on his own skeleton
// (guestrig.mjs) onto pelvis-carried points (measured on the game runtime at idle t 0.4: his waist's sides, his pelvis
// turned 13 deg from its bind pose by the UAL idle's hips).
const ti = (t, extra = {}) => ({ t, src: I(t * 0.62), pelDY: -0.004, off: [-0.022, 0, 0], roll: 2.5, spine: [-3, 0, -2], head: [-7, 0, 2],
  foot_l: 'src', foot_r: 'src', ease: 'io', ...extra });
const idleToninoBase = poseClip(ual, 'idle_tonino_base', [
  ti(0),
  ti(1.2, { off: [-0.028, 0, 0], head: [-8, -6, 2] }),
  ti(2.3, { head: [-6, 10, 0] }),
  ti(2.6, { head: [-4, 58, 4], spine: [-3, 16, -2] }),                     // a glance over the left shoulder
  ti(3.05, { head: [-5, 40, 3], spine: [-3, 10, -2] }),
  ti(3.3, { head: [-7, 4, 2] }),
  ti(3.45, { foot_l: [0.19, 0.118, 0.2] }),                                // scuff the left boot forward...
  ti(3.62, { foot_l: [0.19, 0.106, 0.14] }),                               // ...and drag it back
  ti(4.0),
], { loop: true, easeEnds: false, meta: { pose: 'stand', guest: 'tonino' } });
const TR = loadGuestRig('tonino', ual);
// the waist carries the fists (spine_02: the glance over his shoulder turns the waist with the chest, and fists carried by
// the pelvis came off it). Points measured in the game at idle t 0.4 (its pelvis there: TP0, lifted off the ground by
// ground.js footLift) -> this rig's pose at t 0.4 (same clip, no lift: shifted by the pelvis) -> spine_02's carried frame
const TP0 = new THREE.Vector3(-0.0176, 0.8333, -0.0273);
const T04 = (() => { const R = makeRig(TR); applyQ(R, frameAt(TR, idleToninoBase, 0.4)); return { R, pel: wpos(R.B.pelvis), f: carriedFrame(R, TR, 'spine_02') }; })();
const carriedP = (p) => new THREE.Vector3(...p).sub(TP0).add(T04.pel).sub(T04.f.p).applyQuaternion(T04.f.q.clone().invert()).toArray();
const carriedD = (d) => new THREE.Vector3(...d).normalize().applyQuaternion(T04.f.q.clone().invert()).toArray();
// (world at idle t 0.4) the wrists out from the waist's sides at its narrowest, the fist's knuckles on it, the fingers'
// line pointing in and a little down, the palm side of the fist down and back, the elbows out and back
const AK = { lx: 0.207, rx: -0.27, y: 1.0, z: -0.042 };
const AKIMBO = {
  l: { p: carriedP([AK.lx, AK.y, AK.z]), fingers: carriedD([-1, -0.35, 0.05]), palm: carriedD([0, -0.45, -0.9]), elbow: carriedP([0.42, 1.08, -0.16]), bone: 'spine_02' },
  r: { p: carriedP([AK.rx, AK.y, AK.z]), fingers: carriedD([1, -0.35, 0.05]), palm: carriedD([0, -0.45, -0.9]), elbow: carriedP([-0.48, 1.08, -0.18]), bone: 'spine_02' },
};
const idleTonino = overlay(TR, idleToninoBase, 'idle_tonino', (R) => {
  for (const s of ['l', 'r']) handToPelvis(R, TR, s, { ...AKIMBO[s] });
});
idleTonino.userData = { ...idleToninoBase.userData };

// ---------------- Tonino: throw_stone (over-arm street throw on the UAL OverhandThrow frames, release 0.41 s)
// source times (TH): stance 0, wind-up + step 0.08-0.25, the whip over the top 0.26-0.34 (release ~0.34), then a deep
// bowling follow-through (pelvis 0.63 m, head 0.99 m) held to 0.85 and a recovery to 1.33. Re-timed to 0.95 s; the
// follow-through keys lift the pelvis and pitch the spine back so he stays a boy on his feet watching the stone fly.
const TH = (t) => [overhand, t];
const follow = { pelDY: 0.13, spine: [-32, 0, 0], head: [-24, 0, 0] };
const throwStoneKeys = [
  { t: 0, src: TH(0), foot_l: 'src', foot_r: 'src', head: [-4, 0, 0] },
  { t: 0.12, src: TH(0.1), foot_l: 'src', foot_r: 'src', head: [-6, 8, 0] },
  { t: 0.27, src: TH(0.25), foot_l: 'src', foot_r: 'src', head: [-8, 10, 0] },                 // cocked: stone behind and above the head
  { t: 0.33, src: TH(0.29), foot_l: 'src', foot_r: 'src', head: [-8, 4, 0] },                  // the arm comes over the top
  { t: 0.37, src: TH(0.315), foot_l: 'src', foot_r: 'src', head: [-10, 0, 0], spine: [-6, 0, 0] },
  { t: 0.41, src: TH(0.34), foot_l: 'src', foot_r: 'src', pelDY: 0.03, spine: [-10, 0, 0], head: [-16, 0, 0] },   // release, high and forward
  { t: 0.47, src: TH(0.37), foot_l: 'src', foot_r: 'src', pelDY: 0.07, spine: [-18, 0, 0], head: [-22, 0, 0] },
  { t: 0.56, src: TH(0.42), foot_l: 'src', foot_r: 'src', ...follow },                         // follow-through onto the front foot
  { t: 0.68, src: TH(0.62), foot_l: 'src', foot_r: 'src', ...follow, pelDY: 0.14, spine: [-30, 0, 0] },
  { t: 0.82, src: TH(1.1), foot_l: 'src', foot_r: 'src', pelDY: 0.02, spine: [-6, 0, 0], head: [-14, 0, 0] },   // recovery, chin up
  { t: 0.95, src: TH(1.33), foot_l: 'src', foot_r: 'src', head: [-10, 0, 2] },
];
const throwStone = poseClip(ual, 'throw_stone', throwStoneKeys, { meta: { pose: 'stand', guest: 'tonino', release: 0.41 } });
// r13: his cigarette packs go with the same street throw (guestkit GUESTS.tonino.alias.throw; weapons.js cig_pack) -
// the six's UAL throw had his hand open in a claw and its bowling follow-through; the hand closes round the stone or the
// pack at run time (weapons.js solveGrip), so the clip keeps the source's fingers
const throwTonino = poseClip(ual, 'throw_tonino', throwStoneKeys, { meta: { pose: 'stand', guest: 'tonino', release: 0.41 } });

// ---------------- Grethe: run_lark (both bodies; guestkit GUESTS.grethe*.alias.run)
// 1. the six's jog re-synthesised with a shorter step and a quicker cadence (60 v / spm = 1.05 m steps vs run_slow's
//    1.35), small arm swing, heels kept low. 2. the UAL jog's lean (~25°) and bounce (pelvis 0.71-0.94 m) made her
//    crouch even on short steps: per frame the trunk is leaned back toward upright and the pelvis bounce compressed
//    around a higher line, then both legs are re-solved to the SAME planted foot targets (no foot slide, no float).
const runBase = resampleLoco(ual, jog, { name: 'run_lark_base', v: 3.45, spm: 197, duty: 0.38, armScale: 0.6, lift: 0.5, bodyPitch: -9, roll: [0, 0] });
const _V = new THREE.Vector3();
const runLark = overlay(ual, runBase, 'run_lark', (R) => {
  const B = R.B;
  const feet = { l: B.foot_l.getWorldPosition(new THREE.Vector3()), r: B.foot_r.getWorldPosition(new THREE.Vector3()) };
  // the swing foot's kick behind her (past the toe-off line, -0.42 m) is pulled in and kept low: a coat or a skirt
  // does not let the heel fly up and back
  for (const f of Object.values(feet)) if (f.z < -0.42) { const k = f.z + 0.42; f.z = -0.42 + k * 0.4; f.y = 0.1 + (f.y - 0.1) * (1 + Math.max(-0.35, k * 1.4)); }
  const pw = B.pelvis.getWorldPosition(_V.set(0, 0, 0));
  pw.y = 0.845 + (pw.y - 0.80) * 0.45;                  // bounce 0.70-0.90 -> ~0.80-0.89 m
  B.pelvis.position.copy(B.pelvis.parent.worldToLocal(pw.clone())); R.root.updateMatrixWorld(true);
  for (const sd of ['l', 'r']) {
    const knee = B['calf_' + sd].getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0, 0.6));
    ik2(B['thigh_' + sd], B['calf_' + sd], B['foot_' + sd], feet[sd], knee);
  }
});
runLark.userData = { ...runBase.userData, source: `resynth(UAL Jog_Fwd_Loop) + upright overlay`, loco: true };

// ---------------- Grethe: walk_lark (both bodies; guestkit GUESTS.grethe*.alias.walk; verify-r2: both Larks walked
// with the six's long military stride - walk_fast's 0.84 m steps, big arm swing and high knee lift)
// 1. the UAL walk re-synthesised at the six's walking speed (2.2 m/s, so the sim's 2.25 m/s plays it at ~1x) with a
//    civilian woman's shorter, quicker step: 0.75 m at 176 steps/min, more time on both feet, a low foot lift and a
//    small arm swing (the bag hand barely moves). 2. per frame the feet are drawn in toward one line (a narrow track,
//    knees close: a coat or a skirt), the trailing heel kept low, the trunk upright; both legs re-solved to the planted
//    targets (no foot slide).
const walk = C('walk');
const walkBase = resampleLoco(ual, walk, { name: 'walk_lark_base', v: 2.2, spm: 176, duty: 0.62, armScale: 0.5, lift: 0.6, bodyPitch: -2 });
const walkLark = overlay(ual, walkBase, 'walk_lark', (R) => {
  const B = R.B;
  const feet = { l: B.foot_l.getWorldPosition(new THREE.Vector3()), r: B.foot_r.getWorldPosition(new THREE.Vector3()) };
  const pw = B.pelvis.getWorldPosition(new THREE.Vector3());
  for (const f of Object.values(feet)) {
    f.x = pw.x + (f.x - pw.x) * 0.62;                                    // narrow track: feet nearly on one line
    if (f.z < pw.z - 0.30) { const k = f.z - (pw.z - 0.30); f.y = 0.1 + (f.y - 0.1) * Math.max(0.55, 1 + k * 2.5); }   // trailing heel low
  }
  for (const sd of ['l', 'r']) {
    const knee = B['calf_' + sd].getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0, 0.6));
    ik2(B['thigh_' + sd], B['calf_' + sd], B['foot_' + sd], feet[sd], knee);
  }
});
walkLark.userData = { ...walkBase.userData, source: `resynth(UAL Walk_Loop) + narrow-track overlay`, loco: true };

// ---------------- Lark r11 (verify-r6 #1-#3): her own throw, death and crawl (guestkit GUESTS.grethe*.alias). The six's
// clips spread her legs where a 1943 coat or a narrow uniform skirt cannot follow: the UAL throw's bowling lunge (back
// knee 26 cm off the ground, pelvis down to 0.63 m) put her knee through the skirt's front, Death01's squat spreads the
// knees 50 cm apart and lifts the legs in the air, the frog crawl draws a knee up beside the hip. A woman in a skirt
// throws from a short step, falls with her knees together and crawls with her legs together, so the cloth over her legs
// never has to stretch between them (the cloth rig then only drapes).
const LS = { foot_l: [0.13, 0.103, 0.08], foot_r: [-0.115, 0.104, -0.13] };   // her narrow staggered stance (idle_grethe)
const LSTEP = [0.125, 0.103, 0.23];                                             // a short step out with the left foot (15 cm)
// throw_lark (0.95 s, release 0.41 s = THROW_TIME): the UAL OverhandThrow's arm, a short step, the pelvis high (0.85 m
// against the source's 0.63) and the trunk pitched back up out of the source's bowling bend; the back heel lifts at the
// follow-through. Played for her cigarette packs ('throw') and for any 'throw_stone' asked of her.
// r12 (verify-r7 #7: the aux skirt and jacket hips ballooned into a faceted blob at 0.55-0.65 s): the source's pelvis
// pitched 34 deg forward and rolled 25 deg in the follow-through - against it her stepping thigh read as raised 58 deg
// and the skirt rig swung the whole front out. throw_lark_aux (the uniformed Lark, guestkit alias) takes two thirds of
// that tilt out of the pelvis (pitch / roll keys `upright` 1) and gives it to the spine (the trunk ends where it did):
// the hips stay square over a short step, as in a toss from a narrow skirt. The civilian coat keeps the r11 pelvis
// (`upright` 0): its upper body and skirt are separate pieces over a belt, and the lumbar bend opened a see-through gap
// at the back of its waist.
const TL_TILT = { 0.33: [6, 0], 0.41: [18, 5], 0.5: [29, 14], 0.62: [33, 24], 0.8: [17, 0] };   // the source's pelvis pitch, roll (deg)
const throwLarkKeys = (upright) => {
  const f = upright * 2 / 3;
  const tilt = (t, spine) => { const [p, r] = TL_TILT[t] || [0, 0]; return { pitch: -p * f, roll: r * f, spine: [spine[0] + p * f, spine[1], spine[2] - r * f] }; };
  return [
    { t: 0, src: TH(0), pel: [0.004, 0.874, -0.025], ...LS, head: [-3, 0, 0] },
    { t: 0.14, src: TH(0.11), pel: [0.0, 0.868, -0.05], ...LS, spine: [-5, 6, 0], head: [-6, 8, 0] },                 // weight back
    { t: 0.27, src: TH(0.25), pel: [0.0, 0.862, 0.01], foot_l: LSTEP, foot_r: LS.foot_r, spine: [-6, 4, 0], head: [-8, 10, 0] },   // cocked, the step
    { t: 0.33, src: TH(0.29), pel: [0.0, 0.858, 0.045], foot_l: LSTEP, foot_r: LS.foot_r, ...tilt(0.33, [-10, 0, 0]), head: [-8, 4, 0] },
    { t: 0.41, src: TH(0.335), pel: [0.0, 0.854, 0.07], foot_l: LSTEP, foot_r: [-0.115, 0.108, -0.125], ...tilt(0.41, [-20, 0, 0]), head: [-16, 0, 0] },   // release
    { t: 0.5, src: TH(0.37), pel: [0.0, 0.852, 0.08], foot_l: LSTEP, foot_r: [-0.115, 0.12, -0.12], ...tilt(0.5, [-34, 0, 0]), head: [-24, 0, 0] },
    { t: 0.62, src: TH(0.46), pel: [0.0, 0.853, 0.075], foot_l: LSTEP, foot_r: [-0.115, 0.118, -0.12], ...tilt(0.62, [-42, 0, 0]), head: [-26, 0, 0] },   // follow-through
    { t: 0.8, src: TH(1.12), pel: [0.002, 0.868, 0.0], foot_l: [0.128, 0.103, 0.12], foot_r: LS.foot_r, ...tilt(0.8, [-8, 0, 0]), head: [-8, 0, 0] },   // recovery
    { t: 0.95, src: TH(1.33), pel: [0.004, 0.874, -0.025], ...LS, head: [-3, 0, 0] },
  ];
};
const throwLark0 = poseClip(ual, 'throw_lark', throwLarkKeys(0), { meta: { pose: 'stand', guest: 'grethe', release: 0.41 } });
const throwLarkAux0 = poseClip(ual, 'throw_lark_aux', throwLarkKeys(1), { meta: { pose: 'stand', guest: 'grethe_aux', release: 0.41 } });
// r12 (verify-r7 #21) baked a closed grip into these two clips (each finger joint turned about its own hinge, 40/58/36
// deg up to the release at 0.41 s, open by 0.48 s). r13 (verify-r8 #21: the pack lay on the BACK of her hand - the palm's
// normal in weapons.js pointed the wrong way - and the baked fist closed on the air in front of it): the hand closes round
// the prop at run time instead, as far as each finger goes without passing into it (weapons.js solveGrip / applyGrip,
// blended over the clip while the prop shows, open over 70 ms after the release), for every clip that shows a held prop
// (Lark's throws, Tonino's throw_stone and throw_tonino). These clips keep the source throw's own fingers.
const throwLark = throwLark0;
const throwLarkAux = throwLarkAux0;

// die_lark (2.4 s): r11b (verify-r6 #3, and the r11 close-ups: Death01's squat - both thighs level under the skirt, hips
// sinking behind the feet - pushed her knees through the coat and the uniform skirt at 0.6-0.9 s however the cloth was
// driven): the knees give, she drops straight onto them (thighs upright under the skirt, shins back flat on the ground),
// slumps, and falls forward from the knees onto her front; the hips settle and the legs straighten together behind her.
// Every phase is one the skirt rig drapes cleanly - standing, kneeling upright, lying face down. dead_lark holds the end.
// Also played for a death from the run (guestkit: cfg.ownDie - die_run's stumble spreads the knees 70 cm apart).
const die = C('die');
const D = (t) => [die, t];
const KN = (l, r) => ({ knee_l: l, knee_r: r });
const GL = await loadLib('guest_anims');
const dieRun = GL.clips.get('die_run'), deadProne = C('dead_prone');
const DR = (t) => [dieRun, t], DP = [deadProne, 0];
// the knees stay on the ground (joint 6 cm up) at z 0.15 while the hips swing forward over them (|hip - knee| = the
// thigh's 0.40 m: kneeling upright -> 35 -> 60 -> 80 degrees forward, face down); the shins lie back along the ground
const KD = { foot_l: [0.075, 0.075, -0.28], foot_r: [-0.062, 0.075, -0.29] };
const KF = KN([0.075, 0.06, 0.15], [-0.062, 0.06, 0.14]);
const dieLark0 = poseClip(ual, 'die_lark', [
  { t: 0, src: D(0), pel: [0.004, 0.874, -0.025], ...LS, ...KN([0.14, 0.52, 0.6], [-0.12, 0.52, 0.5]), ease: 'io' },
  { t: 0.2, src: D(0.18), pel: [0.01, 0.8, -0.03], ...LS, ...KN([0.06, 0.45, 0.8], [-0.04, 0.45, 0.8]) },              // the hit, knees give
  { t: 0.44, src: I(0.5), pel: [0.005, 0.445, 0.07], ...KD, ...KF, spine: [12, 0, 0], head: [22, 0, 0] },              // down on her knees
  { t: 0.62, src: I(0.6), pel: [0.005, 0.435, 0.08], ...KD, ...KF, spine: [26, 0, 4], head: [30, 4, 0] },              // slumps
  { t: 0.84, src: DR(0.42), pel: [0.005, 0.404, 0.33], ...KD, ...KF },                                                   // tips forward
  { t: 1.02, src: DR(0.6), pel: [0.005, 0.3, 0.465], ...KD, ...KF, hand_l: [0.27, 0.05, 1.0], hand_r: [-0.26, 0.05, 0.98] },   // hands and chest down
  { t: 1.3, src: DP, pel: [0.005, 0.18, 0.525], ...KD, ...KF, hand_l: [0.25, 0.045, 0.66], hand_r: [-0.24, 0.045, 0.74] },                                           // face down, hips settle
  { t: 1.7, src: DP, pel: [0.005, 0.17, 0.53], foot_l: [0.08, 0.072, -0.285], foot_r: [-0.068, 0.072, -0.295], ...KF, hand_l: [0.25, 0.045, 0.66], hand_r: [-0.24, 0.045, 0.74] },
  { t: 2.4, src: DP, pel: [0.005, 0.17, 0.53], foot_l: [0.08, 0.072, -0.285], foot_r: [-0.068, 0.072, -0.295], ...KF, hand_l: [0.25, 0.045, 0.66], hand_r: [-0.24, 0.045, 0.74] },
], { meta: { pose: 'down', guest: 'grethe', next: 'dead_lark' } });
const deadLark0 = poseClip(ual, 'dead_lark', [
  { t: 0, src: DP, pel: [0.005, 0.17, 0.53], foot_l: [0.08, 0.072, -0.285], foot_r: [-0.068, 0.072, -0.295], ...KF, hand_l: [0.25, 0.045, 0.66], hand_r: [-0.24, 0.045, 0.74], ease: 'hold' },
  { t: 0.5, src: DP, pel: [0.005, 0.17, 0.53], foot_l: [0.08, 0.072, -0.285], foot_r: [-0.068, 0.072, -0.295], ...KF, hand_l: [0.25, 0.045, 0.66], hand_r: [-0.24, 0.045, 0.74], ease: 'hold' },
], { loop: true, easeEnds: false, meta: { pose: 'down', guest: 'grethe' } });
// r19 (verify-r13 #1/#8, BLOCKING: the A/B depth test found the skin of Lark's left wrist folding onto itself at die
// 0.9 s, by the watch strap under the cuff): the falls keep each hand's WORLD rotation from their source frames (ik2
// keepEnd) while the arms are re-aimed at the ground, so the hands stood 92-123 deg off the forearm from 0.73 s to the
// end of die_lark, and the left one 118 deg in dead_lark - past any wrist, and past what linear-blend skinning can bend
// without the skin folding over itself (lowerarm and hand triangles turned inside out, the strap 18 mm inside the skin).
// limitWrists turns each hand back toward its rest relation to the forearm until the whole turn (swing and twist) is at
// most WRIST_MAX deg, keeping the direction of the bend: the hands brace palm-forward in the fall and lie on the ground
// beside her, a wrist a person can hold. tools/characters/guests/lo_clips/wristangles.mjs surveys every clip.
const WRIST_MAX = Number(process.env.WRIST_MAX || 50);
const limitWrists = (deg) => (R) => {
  const lim = THREE.MathUtils.degToRad(deg);
  for (const s of ['l', 'r']) {
    const h = R.B['hand_' + s], r0 = REST[h.name];
    const rel = r0.clone().invert().multiply(h.quaternion);
    const ang = 2 * Math.acos(Math.min(1, Math.abs(rel.w)));
    if (ang > lim) h.quaternion.copy(r0.clone().slerp(h.quaternion, lim / ang));
  }
  R.root.updateMatrixWorld(true);
};
// r12 (verify-r7 #1): the same falls with the legs untwisted (no hip roll out of the prone source frames)
const fallFix = (R) => { untwistBoth(R); limitWrists(WRIST_MAX)(R); };
const dieLark = overlay(ual, dieLark0, 'die_lark', fallFix, { wrap: false });
const deadLark = overlay(ual, deadLark0, 'dead_lark', fallFix);

// crawl_lark / crawl_idle_lark (guest prone set, same timing, contacts and ground speed): the arms pull as before; the
// legs stay together and nearly straight behind her (feet 8 cm either side of her midline instead of up to 27 cm, knees
// on the ground), each lower leg lifting a little as its side's arm reaches - a leg-dragging low crawl, no frog kick
const crawlU = GL.clips.get('crawl_unarmed'), crawlIdleU = GL.clips.get('crawl_idle_unarmed');
// the feet keep the straight-legged prone idle's rotation (toes down): the frog stroke turns them out with the knee
const RF = makeRig(ual); applyQ(RF, frameAt(ual, crawlIdleU, 0));
const footQ = { l: RF.B.foot_l.getWorldQuaternion(new THREE.Quaternion()), r: RF.B.foot_r.getWorldQuaternion(new THREE.Quaternion()) };
const legsTogether = (lift) => (R, t) => {
  const B = R.B;
  for (const [s, sg] of [['l', 1], ['r', -1]]) {
    const hip = B['thigh_' + s].getWorldPosition(new THREE.Vector3());
    const l1 = hip.distanceTo(B['calf_' + s].getWorldPosition(new THREE.Vector3()));
    const l2 = B['calf_' + s].getWorldPosition(new THREE.Vector3()).distanceTo(B['foot_' + s].getWorldPosition(new THREE.Vector3()));
    const f0 = B['foot_' + s].getWorldPosition(new THREE.Vector3());
    // how far the source draws this foot up towards the hip (its frog stroke): 0 at rest (z -0.80), 1 drawn up (z -0.47)
    const u = lift ? THREE.MathUtils.clamp((f0.z + 0.8) / 0.33, 0, 1) : 0;
    // the knee lies ON the ground (5.5 cm: the kneecap under the cloth), the thigh straight back from the hip, the legs
    // 16 cm apart; the shin lifts a little as the other arm pulls (5 deg resting on the toes, up to 25 deg)
    const dx = sg * 0.075 - hip.x, dy = 0.055 - hip.y;
    const knee = new THREE.Vector3(sg * 0.075, 0.055, hip.z - Math.sqrt(Math.max(0.01, l1 * l1 - dx * dx - dy * dy)));
    const ph = THREE.MathUtils.degToRad(5 + 20 * u * u);
    const tgt = knee.clone().add(new THREE.Vector3(sg * 0.005, Math.sin(ph) * l2, -Math.cos(ph) * l2));
    ik2(B['thigh_' + s], B['calf_' + s], B['foot_' + s], tgt, knee);
    setWorldQuat(B['foot_' + s], footQ[s]);
    R.root.updateMatrixWorld(true);
    untwistLeg(R, s);   // r12: no hip roll from the frog stroke (verify-r7 #1), the foot pointed back along the shin
  }
};
const crawlLark = overlay(ual, crawlU, 'crawl_lark', legsTogether(true));
crawlLark.userData = { ...GL.meta.crawl_unarmed, source: 'guest crawl_unarmed + legs-together overlay (lo_clips)', guest: 'grethe' };
const crawlIdleLark = overlay(ual, crawlIdleU, 'crawl_idle_lark', legsTogether(false));
crawlIdleLark.userData = { ...GL.meta.crawl_idle_unarmed, source: 'guest crawl_idle_unarmed + legs-together overlay (lo_clips)', guest: 'grethe' };

// ---------------- Grethe: idle_grethe (upright, narrow stance, left hand resting on her handbag at her hip)
// r17 (verify-r11 #1, BLOCKING: "in idle the forearm of the raised arm runs inside the bust and jacket; only the fist pokes
// out of the chest"): the r1..r16 idle held the bag STRAP at her chest (a UAL-space target 7 cm off on her body), the
// elbow back at her side - the forearm crossed her bust inside the coat. Now the courier keeps her hand on the bag itself:
// the palm laid on the flap's upper part toward its front end, the fingers relaxed down over it, the thumb along them,
// the elbow a little bent and out. Two passes: the body, legs and free arm keyed on the UAL rig exactly as r16 (the skirt
// rig and the bag on it respond to the legs: r16's stance keeps the bag steady - re-keyed on her own skeleton the stance
// moved enough to flip the front spokes and pop the bag 3 cm out and back), then the left arm re-solved on Lark's own
// skeleton (guestrig.mjs: the runtime's bones and pelvis mapping) onto the bag, its target carried by the pelvis the bag
// hangs from. One set per outfit (the aux's bag rides 4 cm higher on her narrow skirt: idle_grethe_aux, smalltalk_aux,
// smalltalk_idle_aux, crouch_idle_lark_aux - guestkit AUX_ALIAS).
const LR = loadGuestRig('grethe', ual);
const gi = (t, extra = {}) => ({ t, src: I(t * 0.555), pelDY: 0.004, off: [0.004, 0, 0], spine: [-3, 0, 0], head: [-2, 0, 0],
  foot_l: [0.135, 0.103, 0.09], foot_r: [-0.12, 0.104, -0.13], ease: 'io', ...extra });
const idleBase = poseClip(ual, 'idle_grethe_base', [
  gi(0),
  gi(1.1, { head: [-1, -6, 0] }),
  gi(1.8, { head: [0, -38, -3], spine: [-3, -8, 0] }),                     // a slow look to her right
  gi(2.6, { head: [0, -34, -2], spine: [-3, -7, 0] }),
  gi(3.4, { head: [-2, -4, 0] }),
  gi(4.5),
], { loop: true, easeEnds: false, meta: { pose: 'stand', guest: 'grethe' } });
// ---- smalltalk (step-in) + smalltalk_idle (held conversation on the UAL talking frames)
const sFeet = { foot_l: [0.14, 0.103, 0.16], foot_r: [-0.12, 0.104, -0.12] };
const smalltalkBase = poseClip(ual, 'smalltalk_base', [
  { ...gi(0), ease: 'io' },
  { t: 0.3, src: T(0), pelDY: 0.002, off: [0.01, 0, 0.02], roll: -1.5, spine: [-2, 4, 1], head: [-3, 0, -4], ...sFeet },
  { t: 0.6, src: T(0), pelDY: 0.0, off: [0.02, 0, 0.03], roll: -3, spine: [-2, 6, 2], head: [-3, 0, -6], ...sFeet },
], { meta: { pose: 'stand', guest: 'grethe' } });
const st = (t, extra = {}) => ({ t, src: T(t * (talk.duration / 3.0)), pelDY: 0.0, off: [0.02, 0, 0.03], roll: -3, spine: [-2, 6, 2], head: [-3, 0, -6],
  ...sFeet, ease: 'lin', ...extra });
const smalltalkIdleBase = poseClip(ual, 'smalltalk_idle_base', [
  st(0),
  st(0.75, { head: [-1, 3, -3] }),
  st(1.5, { head: [-4, -2, -7], off: [0.026, 0, 0.03] }),
  st(2.25, { head: [-2, 2, -4] }),
  st(3.0),
], { loop: true, easeEnds: false, meta: { pose: 'stand', guest: 'grethe', lure: true } });
// each bag in her pelvis's carried frame (the pelvis's world turn from its bind pose undone; PCA of the kit_handbag part
// within 16 cm of its clasp, on the game runtime with the r16 stance: centre c, outward face normal n, up the flap h,
// along it l; mean of a 30 fps track, which stays within 2 mm) standing and in the small talk's stance
const BAGS = {
  grethe: {
    idle: { c: [0.2161, -0.0554, 0.0708], n: [0.9461, 0.0984, 0.3081], h: [-0.0745, 0.9931, -0.088], l: [0.315, -0.0602, -0.9471] },
    talk: { c: [0.2184, -0.0514, 0.0724], n: [0.9366, 0.1684, 0.3069], h: [-0.1353, 0.9826, -0.1263], l: [0.323, -0.0767, -0.9433] },
  },
  // r20: re-measured on the r20 runtime (r20 limbclear: her left fingertips 2-4.5 mm inside the bag in the idle, the small
  // talk, the crouch idle and the walk). Her skirt rig no longer turns the front spokes 24 deg out standing still
  // (skirt-rig.js restRelative), so the bag hangs 4.6 cm lower and 1 cm further out than the r17 frames had it. Each frame
  // is the mean from 0.2 s on, moved out along n by the most the bag's face comes toward the hand in the loop (2.3 mm
  // standing, 2.7 mm talking), so the resting hand meets the bag at its nearest and never sinks into it.
  aux: {
    idle: { c: [0.2279, -0.059, 0.0737], n: [0.9518, 0.0232, 0.306], h: [0.0102, 0.9942, -0.107], l: [0.3068, -0.105, -0.946] },
    talk: { c: [0.2358, -0.0567, 0.0762], n: [0.95, 0.0781, 0.3024], h: [-0.0393, 0.9904, -0.1323], l: [0.3097, -0.1137, -0.944] },
  },
};
// the fingers point down the flap, tipped a little off it (FTILT) so their relaxed curl brings the tips back onto the
// leather instead of into it; the hand sits toward the bag's front end, clear of the clasp in the middle of the flap
const FTILT = 0.3;
const unit = (d) => { const L = Math.hypot(...d); return d.map((v) => v / L); };
const fingOf = (B) => unit(B.h.map((v, a) => -v + B.n[a] * FTILT));
const bagHand = (B, up = 0.035, out = 0.026, along = -0.035) => {
  const F = fingOf(B);
  const palm = [0, 1, 2].map((a) => B.c[a] + B.n[a] * 0.03 + B.h[a] * up + B.l[a] * along);   // palm centre on the face
  return [0, 1, 2].map((a) => palm[a] - F[a] * 0.045 + B.n[a] * out);                          // the wrist above it
};
const handOn = (B, up, out, along) => ({ p: bagHand(B, up, out, along), palm: B.n.map((v) => -v), fingers: fingOf(B), elbow: [0.36, 0.24, -0.06], curl: 0.16, thumb: 0.35 });
// the bag hand on a pass-1 clip: settle(t) -> [up, out, along] (a slow shift of the hand on the flap)
const Zf = new THREE.Vector3(0, 0, 1);
const bagOverlay = (src, name, B, { wrap = true, settle = null, blendB = null, rAbd = 0 } = {}) => overlay(LR, src, name, (R, t) => {
  // the free right arm a few degrees out from her side (rAbd): the UAL idle's hanging hand had its fingers 2-3 cm inside
  // the flare of the coat skirt / the aux skirt at her right hip
  const ab = typeof rAbd === 'function' ? rAbd(t) : rAbd;
  if (ab) { rotW(R.B.upperarm_r, Zf, -ab); R.root.updateMatrixWorld(true); }
  const [up, out, along] = settle ? settle(t) : [0.035, 0.026, -0.035];
  let BB = B;
  if (blendB) {   // the small talk's step-in: from the standing bag to the talking one
    const w = blendB(t);
    BB = Object.fromEntries(Object.keys(B[0]).map((k) => [k, B[0][k].map((v, a) => v + (B[1][k][a] - v) * w)]));
    for (const k of ['n', 'h', 'l']) BB[k] = unit(BB[k]);
  }
  handToPelvis(R, LR, 'l', handOn(BB, up, out, along));
}, { wrap });
const bump = (t, t0, t1) => { const u = Math.min(1, Math.max(0, (t - t0) / (t1 - t0))); return Math.sin(Math.PI * u) ** 2; };
function larkIdles(bags, sfx) {
  const idle = bagOverlay(idleBase, 'idle_grethe' + sfx, bags.idle, { rAbd: 6,
    settle: (t) => { const b = bump(t, 2.9, 4.1); return [0.035 + 0.006 * b, 0.026, -0.035 + 0.007 * b]; } });   // the hand settles a little on the flap
  idle.userData = { ...idleBase.userData };
  const smalltalk = bagOverlay(smalltalkBase, 'smalltalk' + sfx, [bags.idle, bags.talk], { wrap: false,
    rAbd: (t) => 6 * (1 - Math.min(1, t / 0.3)),   // from the idle's arm out, into the open-hand gesture
    blendB: (t) => { const u = Math.min(1, t / 0.6); return u * u * (3 - 2 * u); } });
  smalltalk.userData = { ...smalltalkBase.userData, next: 'smalltalk_idle' + sfx };
  const smalltalkIdle = bagOverlay(smalltalkIdleBase, 'smalltalk_idle' + sfx, bags.talk);
  smalltalkIdle.userData = { ...smalltalkIdleBase.userData };
  return { idle, smalltalk, smalltalkIdle };
}
const LK = larkIdles(BAGS.grethe, ''), LKA = larkIdles(BAGS.aux, '_aux');
// the bags in the crouch idle (bowed forward, knees together: the thighs carry the front spokes forward)
const CROUCH_BAGS = {
  grethe: { c: [0.2137, -0.0611, 0.0646], n: [0.9561, 0.003, 0.2927], h: [-0.0109, 0.9995, 0.0253], l: [0.2926, 0.0274, -0.9558] },
  // r20: her own crouch frame (r17-r19 reused the standing one), moved out 1.0 mm as the standing frames are
  aux: { c: [0.2276, -0.0595, 0.0731], n: [0.9518, 0.0298, 0.3052], h: [0, 0.9953, -0.0973], l: [0.3066, -0.0926, -0.9473] },
};
const idleGrethe = LK.idle, smalltalk = LK.smalltalk, smalltalkIdle = LK.smalltalkIdle;

// ---------------- Lark r12 (verify-r7 #2): her own crouch (crouch_walk_lark, crouch_idle_lark; guestkit LARK_ALIAS)
// The UAL crouch is a soldier's duck walk - pelvis 0.47 m, the knees up above the hips and 35 cm apart - which a knee
// skirt or a 1943 coat cannot cover: the coat's skirt collapsed into a flat ring round her knees and the aux skirt opened
// like a lampshade over her stockinged thighs. Lark crouches as a woman in a narrow skirt does: she stoops over bent
// knees that stay together and point ahead, her hips tucked under (the pelvis tipped back as the knees come forward, so
// the thighs hardly turn against it and the skirt stays a tube round them - a squat raises both thighs ~70 deg against
// the pelvis, and no knee skirt can follow that without riding up into a bell), her back rounded forward from the waist,
// head up and eyes ahead, and moves in short quick steps on a narrow track. Built on her own walk and idle so the arms,
// the bag hand and the look round stay hers.
const CR = { drop: 0.05, back: 0.0, pelvis: -12, spine: 16, head: -36, step: 0.42, track: 0.046, lift: 0.22 };
const crouchOver = (moving) => (R) => {
  const B = R.B;
  const pw = wpos(B.pelvis);
  const feet = { l: wpos(B.foot_l), r: wpos(B.foot_r) };
  for (const [s, f] of Object.entries(feet)) {
    const sg = s === 'l' ? 1 : -1;
    f.x = pw.x + sg * CR.track + (f.x - pw.x - sg * CR.track) * 0.3;          // nearly on one line, knees together
    if (moving) { f.z = pw.z + (f.z - pw.z) * CR.step; f.y = 0.1 + (f.y - 0.1) * CR.lift; }   // short, low steps
  }
  pw.y -= CR.drop; pw.z -= CR.back;                      // the hips sink and go back a little to balance the bow
  setPelvisW(R, pw);
  rotW(B.pelvis, X, CR.pelvis);                          // bowed forward from the hips...
  for (const bn of ['spine_01', 'spine_02', 'spine_03']) rotW(B[bn], X, CR.spine);
  rotW(B.Head, X, CR.head);                              // ...head up, eyes ahead
  R.root.updateMatrixWorld(true);
  for (const s of ['l', 'r']) {
    const sg = s === 'l' ? 1 : -1, knee = wpos(B['calf_' + s]);
    const pole = new THREE.Vector3(pw.x + sg * 0.035, knee.y, knee.z + 0.8);   // the knees point ahead, close together
    ik2(B['thigh_' + s], B['calf_' + s], B['foot_' + s], feet[s], pole);
    R.root.updateMatrixWorld(true);
  }
};
const crouchWalkLark = overlay(ual, walkLark, 'crouch_walk_lark', crouchOver(true));
crouchWalkLark.userData = { ...walkLark.userData, groundSpeed: +(walkLark.userData.groundSpeed * CR.step).toFixed(3),
  source: 'walk_lark + crouch overlay (lo_clips r12)', loco: true, guest: 'grethe', pose: 'crouch' };
// r17: the crouch bows her forward from the hips (pass 1 on the UAL rig as r12-r16); the bag hand goes back onto the bag
// in pass 2 (verify-r11 #1: the idle's strap hand had come along, its forearm through her bust)
const crouchIdleBase = overlay(ual, idleBase, 'crouch_idle_lark_base', crouchOver(false));
const crouchIdleLark = bagOverlay(crouchIdleBase, 'crouch_idle_lark', CROUCH_BAGS.grethe);
const crouchIdleLarkAux = bagOverlay(crouchIdleBase, 'crouch_idle_lark_aux', CROUCH_BAGS.aux);
crouchIdleLark.userData = { ...idleGrethe.userData, source: 'idle_grethe + crouch overlay (lo_clips r12)', guest: 'grethe', pose: 'crouch' };
crouchIdleLarkAux.userData = { ...idleGrethe.userData, source: 'idle_grethe_aux + crouch overlay (lo_clips r17)', guest: 'grethe', pose: 'crouch' };

// ---------------- r17: her left hand kept out of her bag (walk, crouch walk, throw)
// The bag hangs on the skirt rig's front-left spokes and swings with her thigh (5-12 cm against the pelvis in the walk);
// the swinging left hand of the walk and the crouch walk, and the throw's left hand at its start and end, went into it
// (lo_clips/limbclear.mjs: 70 mm in the walk). Pass 2 on her own skeleton: the bag's frame each frame (data/
// bag_tracks.json: measured on the game runtime, 30 fps, in the pelvis-carried frame - the legs these clips keep), and
// where the hand's points (wrist, knuckles, finger and thumb tips) would come within `margin` of its outer face over the
// face's extent, the hand is moved out along the face's normal that far (the push smoothed over neighbouring frames, the
// arm re-solved in its own bend plane, the hand's turn kept): the hand brushes past the bag instead of through it.
const BAGTR = JSON.parse(readFileSync(new URL('./data/bag_tracks.json', import.meta.url), 'utf8')).tracks;
const BAG_EXT = { l: 0.118, hLo: -0.115, hHi: 0.06, n: 0.034, back: -0.045 };
function bagAt(track, t) {
  const rows = BAGTR[track], T0 = rows[rows.length - 1][0];
  const tt = Math.min(t, T0);
  let i = 0; while (i < rows.length - 2 && rows[i + 1][0] <= tt) i++;
  const a = rows[i], b = rows[Math.min(rows.length - 1, i + 1)], w = b[0] > a[0] ? Math.min(1, Math.max(0, (tt - a[0]) / (b[0] - a[0]))) : 0;
  const v = a.map((x, k) => x + (b[k] - x) * w);
  return { c: v.slice(1, 4), n: unit(v.slice(4, 7)), h: unit(v.slice(7, 10)), l: unit(v.slice(10, 13)) };
}
const HAND_PTS = ['hand_l', 'middle_01_l', 'index_03_l', 'middle_03_l', 'ring_03_l', 'pinky_03_l', 'thumb_03_l'];
function bagWorld(R, B) {
  const f = carriedFrame(R, LR, 'pelvis');
  const P = (d) => new THREE.Vector3(...d).applyQuaternion(f.q);
  return { C: new THREE.Vector3(...B.c).applyQuaternion(f.q).add(f.p), N: P(B.n), H: P(B.h), L: P(B.l) };
}
function needPush(R, B, margin, rFinger) {
  const W = bagWorld(R, B); let need = 0;
  for (const nm of HAND_PTS) {
    const bn = R.B[nm]; if (!bn) continue;
    const d = wpos(bn).sub(W.C), u = d.dot(W.L), v = d.dot(W.H), z = d.dot(W.N);
    if (Math.abs(u) > BAG_EXT.l + margin || v < BAG_EXT.hLo - margin || v > BAG_EXT.hHi + margin || z < BAG_EXT.back) continue;
    need = Math.max(need, BAG_EXT.n + margin + rFinger - z);
  }
  return need;
}
function keepOutOfBag(src, name, track, { margin = 0.01, rFinger = 0.011, wrap = true, rAbd = 0 } = {}) {
  const dur = src.duration, n = Math.max(2, Math.round(dur * 30) + 1), R = makeRig(LR), raw = [];
  for (let i = 0; i < n; i++) {
    const t = (i / (n - 1)) * dur;
    applyQ(R, frameAt(LR, src, wrap && i === n - 1 ? 0 : t)); R.root.updateMatrixWorld(true);
    raw.push(needPush(R, bagAt(track, t), margin, rFinger));
  }
  const at = (k) => raw[wrap ? ((k % (n - 1)) + (n - 1)) % (n - 1) : Math.max(0, Math.min(n - 1, k))];
  const mx = raw.map((_, k) => Math.max(at(k - 2), at(k - 1), at(k), at(k + 1), at(k + 2)));
  const ax = (k) => mx[wrap ? ((k % (n - 1)) + (n - 1)) % (n - 1) : Math.max(0, Math.min(n - 1, k))];
  const push = mx.map((_, k) => (ax(k - 2) + 2 * ax(k - 1) + 3 * ax(k) + 2 * ax(k + 1) + ax(k + 2)) / 9);
  const pk = Math.max(...raw);
  const out = overlay(LR, src, name, (R2, t) => {
    // the swinging right arm a few degrees out (rAbd): its hand went 2-4 cm into the skirt's flare at her right hip
    if (rAbd) { rotW(R2.B.upperarm_r, Zf, -rAbd); R2.root.updateMatrixWorld(true); }
    const x = (t / dur) * (n - 1), i0 = Math.min(n - 2, Math.floor(x)), p = push[i0] + (push[i0 + 1] - push[i0]) * (x - i0);
    if (p <= 1e-4) return;
    const B = bagAt(track, t), W = bagWorld(R2, B);
    const sh = wpos(R2.B.upperarm_l), el = wpos(R2.B.lowerarm_l), wr = wpos(R2.B.hand_l);
    const pole = el.clone().add(el.clone().sub(sh.clone().lerp(wr, 0.5)).normalize().multiplyScalar(0.3));
    ik2(R2.B.upperarm_l, R2.B.lowerarm_l, R2.B.hand_l, wr.clone().addScaledVector(W.N, p), pole);
    R2.root.updateMatrixWorld(true);
  }, { wrap });
  out.userData = { ...(src.userData || {}) };
  console.log(`bag keep-out ${name}: peak push ${(pk * 1000).toFixed(1)} mm`);
  return out;
}
// r20: the aux's walk and crouch walk. On the r20 runtime her bag hangs 4.6 cm lower (her skirt rig no longer turns the
// front spokes out standing) and its swing is not periodic in the clip (the skirt rig solves each frame from where the
// last left it: four successive loops differ by up to 4 cm, the bag turning as well as moving). One push along one
// loop's normal left the hand 2-7 mm inside another loop's bag (r20 limbclear: the pinky at walk 0.064). Here the wrist
// is moved by a vector, per frame, in the pelvis's carried frame: the arm re-solved, the worst of the loops' needs
// taken along its own normal, again until every loop is clear (or `iters` runs out); the vectors are smoothed over
// neighbouring frames keeping the largest push near each one.
function keepOutOfBags(src, name, tracks, { margin = 0.01, rFinger = 0.011, wrap = true, rAbd = 0, iters = 8 } = {}) {
  const dur = src.duration, n = Math.max(2, Math.round(dur * 30) + 1), R = makeRig(LR), raw = [];
  const solve = (Rr, pv) => {
    const f = carriedFrame(Rr, LR, 'pelvis');
    const sh = wpos(Rr.B.upperarm_l), el = wpos(Rr.B.lowerarm_l), wr = wpos(Rr.B.hand_l);
    const pole = el.clone().add(el.clone().sub(sh.clone().lerp(wr, 0.5)).normalize().multiplyScalar(0.3));
    ik2(Rr.B.upperarm_l, Rr.B.lowerarm_l, Rr.B.hand_l, wr.clone().add(pv.clone().applyQuaternion(f.q)), pole);
    Rr.root.updateMatrixWorld(true);
  };
  const needs = (Rr, t) => tracks.map((tk) => needPush(Rr, bagAt(tk, t), margin, rFinger));
  let left = 0;
  for (let i = 0; i < n; i++) {
    const t = (i / (n - 1)) * dur, ft = wrap && i === n - 1 ? 0 : t, pv = new THREE.Vector3();
    for (let it = 0; it <= iters; it++) {
      applyQ(R, frameAt(LR, src, ft)); R.root.updateMatrixWorld(true);
      if (pv.lengthSq() > 0) solve(R, pv);
      const nd = needs(R, t), best = Math.max(...nd);
      if (best < 5e-4 || it === iters) { left = Math.max(left, best); break; }
      const k = nd.indexOf(best), f = carriedFrame(R, LR, 'pelvis'), W = bagWorld(R, bagAt(tracks[k], t));
      pv.add(W.N.clone().applyQuaternion(f.q.clone().invert()).multiplyScalar(best));
    }
    raw.push(pv);
  }
  const idx = (k) => (wrap ? ((k % (n - 1)) + (n - 1)) % (n - 1) : Math.max(0, Math.min(n - 1, k)));
  const mag = raw.map((v) => v.length());
  const mx = mag.map((_, k) => Math.max(...[-2, -1, 0, 1, 2].map((d) => mag[idx(k + d)])));
  const W5 = [1, 2, 3, 2, 1];
  const push = raw.map((_, k) => {
    const a = new THREE.Vector3(); let m = 0;
    [-2, -1, 0, 1, 2].forEach((d, j) => { a.addScaledVector(raw[idx(k + d)], W5[j]); m += mx[idx(k + d)] * W5[j]; });
    const L = a.length();
    return L > 1e-6 ? a.multiplyScalar((m / 9) / L) : a;
  });
  const out = overlay(LR, src, name, (R2, t) => {
    if (rAbd) { rotW(R2.B.upperarm_r, Zf, -rAbd); R2.root.updateMatrixWorld(true); }
    const x = (t / dur) * (n - 1), i0 = Math.min(n - 2, Math.floor(x));
    const pv = push[i0].clone().lerp(push[i0 + 1], x - i0);
    if (pv.lengthSq() < 1e-8) return;
    solve(R2, pv);
  }, { wrap });
  out.userData = { ...(src.userData || {}) };
  console.log(`bag keep-out ${name}: peak push ${(Math.max(...mag) * 1000).toFixed(1)} mm, left ${(left * 1000).toFixed(1)} mm`);
  return out;
}
const walkLarkK = keepOutOfBag(walkLark, 'walk_lark', 'grethe:walk', { rAbd: 6, margin: 0.021 });
const auxLoops = (clip) => [0, 1, 2, 3].map((k) => `grethe_aux:${clip}` + (k ? `#${k}` : ''));
const walkLarkAux = keepOutOfBags(walkLark, 'walk_lark_aux', auxLoops('walk'), { rAbd: 8.5 });
const crouchWalkLarkK = keepOutOfBag(crouchWalkLark, 'crouch_walk_lark', 'grethe:crouch_walk', { rAbd: 6 });
const crouchWalkLarkAux = keepOutOfBags(crouchWalkLark, 'crouch_walk_lark_aux', auxLoops('crouch_walk'), { rAbd: 6 });
const throwLarkK = keepOutOfBag(throwLark, 'throw_lark', 'grethe:throw', { wrap: false });
const throwLarkAuxK = keepOutOfBag(throwLarkAux, 'throw_lark_aux', 'grethe_aux:throw', { wrap: false });

// ---------------- r17: Tonino's walk with his left arm a little out (walk_tonino / walk_fast_tonino; guestkit alias +
// charkit VARIANTS): the commando walk_fast he walks with (2.25 m/s) swung his left hand 3 cm into the stone pouch on his
// left front hip at the front of its swing (lo_clips/limbclear.mjs). Pass 2 on his own skeleton: the left upper arm
// turned 5.5 deg out about the body's forward axis, the swing itself untouched.
const CL = await loadLib('commando_anims');
const leftOut = (deg) => (R) => { rotW(R.B.upperarm_l, Zf, deg); R.root.updateMatrixWorld(true); };
const walkTonino = overlay(TR, CL.clips.get('walk'), 'walk_tonino', leftOut(5.5));
walkTonino.userData = { ...CL.meta.walk, source: 'commando walk + left arm out (lo_clips r17)', guest: 'tonino' };
const walkFastTonino = overlay(TR, CL.clips.get('walk_fast'), 'walk_fast_tonino', leftOut(5.5));
walkFastTonino.userData = { ...CL.meta.walk_fast, source: 'commando walk_fast + left arm out (lo_clips r17)', guest: 'tonino' };
// r17: the six's crouch_idle laid his right hand on the outside of his bare right thigh with the thumb 19 mm in it
// (limbclear, t 0.64); the right upper arm turned out `TONINO_CROUCH_OUT` deg about the forward axis (the hand rests beside
// the knee instead), the rest of the pose untouched
const TONINO_CROUCH_OUT = Number(process.env.TONINO_CROUCH_OUT || 6);
const rightOut = (deg) => (R) => { rotW(R.B.upperarm_r, Zf, -deg); R.root.updateMatrixWorld(true); };
const crouchIdleTonino = overlay(TR, CL.clips.get('crouch_idle'), 'crouch_idle_tonino', rightOut(TONINO_CROUCH_OUT));
crouchIdleTonino.userData = { ...CL.meta.crouch_idle, source: 'commando crouch_idle + right arm out (lo_clips r17)', guest: 'tonino' };
// r20 (verify-r14's prone check, "possible Tonino dead forearm over cap"): dying from the crawl (charkit: die / dead while
// prone -> die_prone / dead_prone) the six's prone death lays the left hand on the side of the head - on Tonino that is
// his flat cap, and the thumb and fingers sank 37 mm into it (limbclear crawl -> die -> dead: thumb_03_l in Head, from
// die_prone 0.69 s to the end and all through dead_prone). The same two clips on his own skeleton with the left hand
// kept `TONINO_CAP_CLEAR` m from the middle of his head: wherever a knuckle or fingertip comes nearer, the wrist moves
// straight away from the head along the ground by the shortfall and the arm is re-solved (ik2, the elbow kept on its
// side); the rest of each pose is untouched. guestkit swaps them in under the same names (Tonino's clipOverride), so the
// prone fit, grounding and weapon drop of die_prone / dead_prone apply to them unchanged.
const TONINO_CAP_CLEAR = Number(process.env.TONINO_CAP_CLEAR || 0.165);
const capFix = { worst: 0, moved: 0 };
const handOffCap = (clear) => (R) => {
  R.root.updateMatrixWorld(true);
  const hd = R.B.Head, up = new THREE.Vector3(0, 1, 0).applyQuaternion(wquat(hd));
  const c = wpos(hd).addScaledVector(up, 0.09);   // the middle of the skull, under the cap's crown
  const near = () => Math.min(...['hand_l', 'thumb_03_l', 'index_03_l', 'middle_03_l', 'ring_03_l', 'pinky_03_l']
    .map((b) => R.B[b]).filter(Boolean).map((b) => wpos(b).distanceTo(c)));
  const d0 = near();
  if (d0 >= clear) return;
  capFix.worst = Math.max(capFix.worst, clear - d0); capFix.moved++;
  for (let it = 0; it < 3; it++) {   // the fingers trail the wrist: re-measure and go again until they clear
    const d = near(); if (d >= clear - 1e-3) break;
    const wr = wpos(R.B.hand_l), away = wr.clone().sub(c); away.y = 0;
    if (away.lengthSq() < 1e-8) break;
    away.normalize();
    const sh = wpos(R.B.upperarm_l), el = wpos(R.B.lowerarm_l);
    const pole = el.clone().add(el.clone().sub(sh.clone().lerp(wr, 0.5)).normalize().multiplyScalar(0.3));
    ik2(R.B.upperarm_l, R.B.lowerarm_l, R.B.hand_l, wr.clone().addScaledVector(away, (clear - d) * 1.05), pole);
    R.root.updateMatrixWorld(true);
  }
};
const dieProneTonino = overlay(TR, GL.clips.get('die_prone'), 'die_prone_tonino', handOffCap(TONINO_CAP_CLEAR), { wrap: false });
dieProneTonino.userData = { ...GL.meta.die_prone, source: 'guest die_prone + left hand off the cap (lo_clips r20)', guest: 'tonino' };
const deadProneTonino = overlay(TR, GL.clips.get('dead_prone'), 'dead_prone_tonino', handOffCap(TONINO_CAP_CLEAR));
deadProneTonino.userData = { ...GL.meta.dead_prone, source: 'guest dead_prone + left hand off the cap (lo_clips r20)', guest: 'tonino' };
console.log(`tonino prone death: left hand moved off the cap in ${capFix.moved} frames, worst shortfall ${(capFix.worst * 1000).toFixed(1)} mm`);

// ---------------- sample to write_anims.mjs frames (30 fps, every bone's local rotation + the pelvis translation)
function frames(clip, fps = 30) {
  const root = SkeletonUtils.clone(L.scene);
  const bones = []; root.traverse((o) => { if (o.isBone || o.type === 'Bone' || (o.parent && o.name && o.name !== 'Scene')) bones.push(o); });
  const named = bones.filter((b) => /^(root|pelvis|spine_|neck_|Head|clavicle_|upperarm_|lowerarm_|hand_|thumb_|index_|middle_|ring_|pinky_|thigh_|calf_|foot_|ball_)/.test(b.name));
  const pel = named.find((b) => b.name === 'pelvis');
  const mixer = new THREE.AnimationMixer(root); mixer.clipAction(clip).play();
  const n = Math.max(2, Math.round(clip.duration * fps) + 1), fr = [];
  for (let i = 0; i < n; i++) {
    mixer.setTime(Math.min(clip.duration - 1e-5, (i / (n - 1)) * clip.duration));
    const q = {}; for (const b of named) q[b.name] = b.quaternion.toArray().map((v) => +v.toFixed(6));
    fr.push({ q, p: pel.position.toArray().map((v) => +v.toFixed(5)) });
  }
  return fr;
}
const lib = [idleTonino, throwStone, throwTonino, idleGrethe, smalltalk, smalltalkIdle, runLark, walkLarkK, throwLarkK, throwLarkAuxK, dieLark, deadLark, crawlLark, crawlIdleLark,
  crouchWalkLarkK, crouchIdleLark, LKA.idle, LKA.smalltalk, LKA.smalltalkIdle, crouchIdleLarkAux, walkLarkAux, crouchWalkLarkAux,
  walkTonino, walkFastTonino, crouchIdleTonino, dieProneTonino, deadProneTonino];
const J = { clips: lib.map((c) => {
  const { loop, maxIkErr, source, license, ...rest } = c.userData || {};
  console.log(c.name, c.duration.toFixed(2), 's, max IK err', maxIkErr);
  return { name: c.name, duration: +c.duration.toFixed(4), frames: frames(c),
    meta: { source: 'keyed poses (tools/characters/guests/lo_clips, guest_synth.js) on UAL frames', license: 'CC0 (project-authored, derived from Quaternius UAL CC0)', loop: !!loop, ...rest } };
}) };
writeFileSync(out, JSON.stringify(J));
console.log('wrote', out, J.clips.length, 'clips');
