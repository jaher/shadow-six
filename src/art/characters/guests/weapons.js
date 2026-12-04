// Copied from scratchpad chars/guests/pipeline/web/weapons.js by tools/characters/consolidate/copy_runtime.py (imports/URLs rewritten; moved to src/art/characters in art integration 2). CC0 project code.
// weapons.js — weapon props (out/weapons.glb) with sockets, auto attachment per clip and left-hand two-bone IK.
import * as THREE from 'three';
import { GLTFLoader } from '../../../engine/glb-gzip.js'; // gzip-wrapped GLBs (assets/**/*.glb)
import { keepEncodedImages } from '../../../engine/texture-memory.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { proneGrip } from '../prone-grips.js';

const LONG = new Set(['kar98k', 'mp40', 'mg34', 'mg42', 'no4_sniper', 'thompson', 'harpoon_gun']);
// hold per clip for long guns (default 'sling'); pistols/knives/syringe/bombs are 'hand' while the clip uses them
export const HOLD = { aim: 'aim', aim_up: 'aim', aim_down: 'aim', shoot: 'aim', rifle_shoot: 'aim', kneel_shoot: 'aim', reload: 'aim',
  // prone clips (crawl*, prone_*) are not listed: their hold is the hand grip of prone-grips.js (weapon in the hands)
  crouch_idle: 'sling', crouch_walk: 'sling', go_prone: 'back', get_up: 'back', die_prone: 'drop', dead_prone: 'drop', swim: 'back', swim_idle: 'back', dive: 'back',
  climb: 'back', drag: 'back', carry_idle: 'back', carry_walk: 'back', carry_barrel: 'back', die: 'drop', dead: 'drop', surrender: 'drop', handsup_held: 'drop' };
const HAND_CLIPS = { knife: ['stab', 'aim', 'crouch_walk', 'crouch_idle'], syringe: ['syringe'], stick_grenade: ['throw'],
  time_bomb: ['plant'], remote_bomb: ['plant'], luger: ['aim', 'shoot', 'pistol_idle', 'reload'], walther_p38: ['aim', 'shoot', 'pistol_idle', 'reload'],
  colt1911: ['aim', 'shoot', 'pistol_idle', 'reload'] };

export async function loadWeapons(url) {
  const g = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).register(keepEncodedImages).loadAsync(url);
  const lib = {};
  for (const o of [...g.scene.children]) {
    if (!o.isMesh && !o.isGroup && !o.isObject3D) continue;
    const sockets = {};
    o.traverse(c => { if (c !== o && !c.isMesh) { const m = c.name.match(/(grip_r|grip_l|butt|muzzle|sling_f|sling_b|tip|scope|bipod)$/); if (m) sockets[m[1]] = c; } });
    o.traverse(c => { if (c.isMesh) { c.castShadow = true; } });
    lib[o.name] = { root: o, sockets };
  }
  return lib;
}

const wpos = (o) => o.getWorldPosition(new THREE.Vector3());
const palm = (B, s) => wpos(B['hand_' + s]).lerp(wpos(B['middle_01_' + s]), 0.55);

function setWorldQuat(b, q) { b.quaternion.copy(b.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(q)); b.updateMatrixWorld(true); }

// place weapon so that socket `grip_r` is at `grip` with forward (+Z) = z and up (+Y) ~ upHint, then parent to `bone`
function place(w, bone, grip, z, upHint) {
  const y = upHint.clone().addScaledVector(z, -upHint.dot(z)).normalize();
  const x = new THREE.Vector3().crossVectors(y, z);
  const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  const g = w.userData.sockets.grip_r ? w.userData.sockets.grip_r.position : new THREE.Vector3();
  const pos = grip.clone().sub(g.clone().applyQuaternion(q));
  bone.updateMatrixWorld(true);
  const inv = bone.matrixWorld.clone().invert();
  const M = new THREE.Matrix4().compose(pos, q, new THREE.Vector3(1, 1, 1)).premultiply(inv);
  bone.add(w); M.decompose(w.position, w.quaternion, w.scale);
}

// two-bone analytic IK (absolute; idempotent even if the mixer skips unchanged tracks)
export function twoBoneIK(a, b, c, target) {
  const pa = wpos(a), pb = wpos(b), pc = wpos(c);
  const lab = pb.distanceTo(pa), lcb = pc.distanceTo(pb);
  const lat = THREE.MathUtils.clamp(target.distanceTo(pa), 0.01, lab + lcb - 0.001);
  const cl = (x) => THREE.MathUtils.clamp(x, -1, 1);
  const ac = pc.clone().sub(pa).normalize(), ab = pb.clone().sub(pa).normalize(), ba = ab.clone().negate(), bc = pc.clone().sub(pb).normalize(), at = target.clone().sub(pa).normalize();
  const ac_ab_0 = Math.acos(cl(ac.dot(ab))), ba_bc_0 = Math.acos(cl(ba.dot(bc))), ac_at_0 = Math.acos(cl(ac.dot(at)));
  const ac_ab_1 = Math.acos(cl((lcb * lcb - lab * lab - lat * lat) / (-2 * lab * lat)));
  const ba_bc_1 = Math.acos(cl((lat * lat - lab * lab - lcb * lcb) / (-2 * lab * lcb)));
  let ax0 = new THREE.Vector3().crossVectors(ac, ab); if (ax0.lengthSq() < 1e-10) ax0.set(1, 0, 0); ax0.normalize();
  let ax1 = new THREE.Vector3().crossVectors(ac, at); if (ax1.lengthSq() < 1e-10) ax1.set(1, 0, 0); ax1.normalize();
  const r0 = new THREE.Quaternion().setFromAxisAngle(ax0, ac_ab_1 - ac_ab_0);
  const r1 = new THREE.Quaternion().setFromAxisAngle(ax0, ba_bc_1 - ba_bc_0);
  const r2 = new THREE.Quaternion().setFromAxisAngle(ax1, ac_at_0);
  const aw = a.getWorldQuaternion(new THREE.Quaternion()), bw = b.getWorldQuaternion(new THREE.Quaternion()), cw = c.getWorldQuaternion(new THREE.Quaternion());
  const r20 = r2.clone().multiply(r0);
  setWorldQuat(a, r20.clone().multiply(aw));
  setWorldQuat(b, r20.clone().multiply(r1).multiply(bw));
  setWorldQuat(c, cw);                              // keep the hand's world orientation
  return wpos(c).distanceTo(target);
}

// ---- rework: long-gun shoulder aim, solved AFTER the mixer every frame -------------------------------------------
// butt in the right shoulder pocket, bore along the facing (toed-in so the sight line passes under the right eye),
// torso bladed a little (additive spine yaw, idempotent), right hand IK to grip_r, left hand IK to grip_l.
const _add = new WeakMap();
function additive(b, q) {          // apply world-space rotation q on top of the mixer's value, without accumulating
  const c = _add.get(b); if (c && b.quaternion.equals(c.post)) b.quaternion.copy(c.pre);
  const pre = b.quaternion.clone();
  const w = b.getWorldQuaternion(new THREE.Quaternion()); setWorldQuat(b, q.clone().multiply(w));
  _add.set(b, { pre, post: b.quaternion.clone() });
}
export const AIM = { blade: 14, toeIn: 4, pocket: [0.075, -0.035, 0.05], pitch: 0 };
function aimLong(h) {
  const B = h.bones, w = h.weapon, S = w.userData.sockets; h.object.updateMatrixWorld(true);
  const rq = h.object.getWorldQuaternion(new THREE.Quaternion());
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(rq), left = new THREE.Vector3(1, 0, 0).applyQuaternion(rq);
  const yawQ = new THREE.Quaternion().setFromAxisAngle(up, THREE.MathUtils.degToRad(-AIM.blade / 2));
  additive(B.spine_02, yawQ); additive(B.spine_03, yawQ);
  const aimQ = new THREE.Quaternion().setFromAxisAngle(up, THREE.MathUtils.degToRad(AIM.toeIn)).multiply(rq);
  const z = new THREE.Vector3(0, 0, 1).applyQuaternion(aimQ).applyAxisAngle(left, THREE.MathUtils.degToRad(-AIM.pitch));
  const sh = wpos(B.upperarm_r); const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(rq);
  const pocket = sh.addScaledVector(left, AIM.pocket[0]).addScaledVector(up, AIM.pocket[1]).addScaledVector(fwd, AIM.pocket[2]);
  const y = up.clone().addScaledVector(z, -up.dot(z)).normalize(), x = new THREE.Vector3().crossVectors(y, z);
  const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  const buttL = S.butt ? S.butt.position.clone() : new THREE.Vector3(0, -0.04, -0.3);
  const wpos0 = pocket.clone().sub(buttL.applyQuaternion(q));
  const pinv = h.object.matrixWorld.clone().invert();
  new THREE.Matrix4().compose(wpos0, q, new THREE.Vector3(1, 1, 1)).premultiply(pinv).decompose(w.position, w.quaternion, w.scale);
  w.updateMatrixWorld(true);
  const reach = (side, sock, pole) => {
    const hand = B['hand_' + side]; const off = palm(B, side).sub(wpos(hand));
    return twoBoneIKPole(B['upperarm_' + side], B['lowerarm_' + side], hand, wpos(sock).sub(off), pole);
  };
  const shR = wpos(B.upperarm_r), shL = wpos(B.upperarm_l);
  h.ikErrorR = reach('r', S.grip_r || w, shR.clone().addScaledVector(left, -0.35).addScaledVector(up, -0.25));
  h.ikError = S.grip_l ? reach('l', S.grip_l, shL.clone().addScaledVector(up, -0.55).addScaledVector(left, -0.05)) : 0;
}
function twoBoneIKPole(a, b, c, target, pole) {
  const cw = c.getWorldQuaternion(new THREE.Quaternion());
  const pa = wpos(a), pb = wpos(b), pc = wpos(c); const l1 = pa.distanceTo(pb), l2 = pb.distanceTo(pc);
  const t = target.clone().sub(pa); const d = THREE.MathUtils.clamp(t.length(), Math.abs(l1 - l2) + 1e-3, (l1 + l2) * 0.999); const tn = t.normalize();
  const ref = pole.clone().sub(pa); let bend = ref.addScaledVector(tn, -ref.dot(tn)); if (bend.lengthSq() < 1e-8) bend = pb.clone().sub(pa); bend.normalize();
  const ca = THREE.MathUtils.clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1), sa = Math.sqrt(1 - ca * ca);
  const mid = pa.clone().addScaledVector(tn, l1 * ca).addScaledVector(bend, l1 * sa), end = pa.clone().addScaledVector(tn, d);
  const swing = (bone, from, to) => { const p = wpos(bone); const u = from.clone().sub(p).normalize(), v = to.clone().sub(p).normalize(); setWorldQuat(bone, new THREE.Quaternion().setFromUnitVectors(u, v).multiply(bone.getWorldQuaternion(new THREE.Quaternion()))); };
  swing(a, pb, mid); swing(b, wpos(c), end); setWorldQuat(c, cw);
  return wpos(c).distanceTo(target);
}

// ---- rework: hand props shown ONLY while their clips play (sapper bomb/grenade/cutters, officer cigarette) ----------
// equipProp(h, lib, 'time_bomb', ['plant','set_trap']) ; opts {hideAfter: fraction of the clip (throw release), twoHand}
export const PROPS = { time_bomb: ['plant', 'set_trap'], remote_bomb: ['plant'], mills_bomb: ['throw'], stick_grenade: ['throw'], wire_cutters: ['cut_wire'], cigarette: ['smoke'],
  // LIGHTS OUT: Tonino's stone and the guests' cigarette packs leave the hand at the release (0.41 s) of their own throws
  // (r13: Tonino throws his packs with his own street throw as well - throw_tonino, guestkit alias - not the six's)
  stone: ['throw_stone'], cig_pack: ['throw', 'throw_lark', 'throw_lark_aux', 'throw_tonino'] };
// showFrom: per clip, the fraction of it before which the prop stays hidden (as commandos_b/weapons.js)
// r13 (verify-r8 #21 and Tonino's stone): the guests' throwables are held IN the palm and the hand closes round them.
//   palm: where the prop's centre sits in the palm's frame (palmFrame: n out of the palm, along the fingers), m
//   lay:  'flat' - its Z (the thinnest) on the palm's normal, its Y (the longest) across the hand: the pack lies on the
//         palm with its ends just past the edges of the hand; 'cup' - its Y on the normal, its Z along the fingers: the
//         stone sits in the hollow of the palm
//   grip: the fingers and the thumb close on it (solveGrip) while it shows and open as it is let go
// r14 (verify-r9 #21 and Tonino's stone at throw_stone 0.06 s): as the throws start the arm still hangs at the side, the
// hand on the skirt or the trouser leg - and coming from an idle or a walk the game's 0.2 s fade holds it there longer
// (r14 tools/propclear.mjs: the prop's box up to 11 mm INSIDE the body over the first 0.08 s from an idle). So
//   showAt: per clip, the time (s) from which the prop shows; the hand closes from the clip's start to then (an empty
//           fist closing as the arm swings off the hip) and the pack or the stone shows in the closed hand - at these
//           times the prop's box is at least 4 cm clear of the body, cold or faded in from the idle or the walk
//           (`default` for a clip not listed)
export const PROP_OPTS = { mills_bomb: { hideAfter: 0.47 }, stick_grenade: { hideAfter: 0.47 }, wire_cutters: { twoHand: true }, cigarette: { fingers: true },
  stone: { hideAfter: 0.44, showAt: { throw_stone: 0.11, default: 0.11 }, palm: { n: 0.031, along: 0.002 }, lay: 'cup', grip: true },
  cig_pack: { hideAfter: 0.47, hideAfterBy: { throw_lark: 0.44, throw_lark_aux: 0.44, throw_tonino: 0.44 },
    showAt: { throw_lark: 0.09, throw_lark_aux: 0.09, throw_tonino: 0.11, default: 0.11 },
    palm: { n: 0.0285, along: -0.004, across: -0.005 }, lay: 'flat', grip: true } };
/** s over which the hand closes on a prop as its clip starts (a prop without showAt), and opens after letting it go (r13). */
export const GRIP_IN = 0.08, GRIP_OUT = 0.07;
/** r14: at time t (s) of a clip `clip` lasting dur (s), whether a held prop with options `opts` shows and the weight of
 * its grip (the fingers closed on it: 0 open as the clip has them, 1 closed). With a showAt the hand closes from the
 * clip's start until then and the prop shows from then, already in the closed hand; otherwise it closes over GRIP_IN
 * while the prop shows (showFrom: fraction of the clip). Both open over GRIP_OUT after the release (hideAfter). */
export function propPhase(opts, clip, t, dur) {
  const at = opts.showAt ? (opts.showAt[clip] ?? opts.showAt.default ?? null) : null;
  const from = opts.showFrom?.[clip] ?? null;
  const ha = opts.hideAfterBy?.[clip] ?? opts.hideAfter ?? null;
  const show = (from == null || t / dur >= from) && (at == null || t >= at) && (ha == null || t / dur <= ha);
  const tin = at != null ? Math.min(1, Math.max(0, t) / Math.max(at, 1e-3)) : Math.min(1, Math.max(0, t) / GRIP_IN);
  const held = from == null || t / dur >= from;
  const tout = ha == null || t <= ha * dur ? 1 : Math.max(0, 1 - (t - ha * dur) / GRIP_OUT);
  return { show, grip: held ? tin * tin * (3 - 2 * tin) * tout : 0 };
}
export function equipProp(h, lib, name, clips = PROPS[name]) {
  if (!lib || !lib[name]) return null;
  const o = lib[name].root.clone(true); o.name = 'prop_' + name; o.visible = false;
  const sockets = {}; o.traverse(c => { const m = c.name.match(/(grip_r|grip_l|tip)$/); if (m && c !== o) sockets[m[1]] = c; });
  o.userData.sockets = sockets;
  const P = { name, obj: o, clips: new Set(clips), opts: PROP_OPTS[name] || {}, placed: false };
  (h.props = h.props || []).push(P);
  if (!h._propHook) {
    h._propHook = true;
    h._post.push(() => {
      for (const p of h.props) {
        let on = p.clips.has(h.animClip) || p.clips.has(h.anim);
        const playing = on;
        const a = on ? h.mixer.existingAction(h.clip(h.animClip)) : null;
        const dur = a ? a.getClip().duration : 1, t = a ? a.time : 0;
        const ph = propPhase(p.opts, h.animClip, t, dur);
        if (on && a) on = ph.show;
        else if (on && (p.opts.showFrom?.[h.animClip] != null || p.opts.showAt)) on = false;   // no action yet: wait for it
        // r14: a gripped prop is placed (hidden) as its clip starts - the hand closes on its box before it shows
        if ((on || (p.opts.grip && playing && a)) && !p.placed) placeProp(h, p);
        p.obj.visible = on;
        // r13: the hand stays closed on the prop while it shows and opens once it is let go; r14: and closes BEFORE it
        // shows (propPhase), so the pack or the stone appears in a closed hand clear of the body
        if (p.grip && playing && a && ph.grip > 0) applyGrip(h, p.grip, ph.grip);
        if (on && p.opts.twoHand && p.obj.userData.sockets.grip_l) {   // left hand on the second handle; if out of reach, bring the right hand in toward the chest line
          const B = h.bones; const offL = palm(B, 'l').sub(wpos(B.hand_l));
          for (let it = 0; it < 4; it++) {
            h.propIkError = twoBoneIK(B.upperarm_l, B.lowerarm_l, B.hand_l, wpos(p.obj.userData.sockets.grip_l).sub(offL));
            if (h.propIkError < 0.01) break;
            const offR = palm(B, 'r').sub(wpos(B.hand_r)); const pr = palm(B, 'r');
            const toL = wpos(B.upperarm_l).sub(pr); const tgt = pr.add(toL.normalize().multiplyScalar(h.propIkError * 1.1 + 0.01)).sub(offR);
            twoBoneIK(B.upperarm_r, B.lowerarm_r, B.hand_r, tgt); h.object.updateMatrixWorld(true);
          }
        }
      }
    });
  }
  return o;
}

/** The palm's frame (world): `o` the palm point (55 % of the way from the wrist to the middle knuckle, on the bones'
 * line), `along` wrist -> middle knuckle, `across` little -> index knuckle (squared to along), `n` out of the palm - the
 * side the fingers close to: across x along on the right hand, along x across on the left. r12 took along x across on the
 * right, which points out of the BACK of the hand (verify-r8 #21: the pack lay on the knuckles and the fist closed on
 * nothing; the stone sat in the back of Tonino's hand). */
export function palmFrame(B, s = 'r') {
  const hand = wpos(B['hand_' + s]), mid = wpos(B['middle_01_' + s] || B['hand_' + s]);
  const along = mid.clone().sub(hand).normalize();
  const ac = wpos(B['index_01_' + s] || B['hand_' + s]).sub(wpos(B['pinky_01_' + s] || B['hand_' + s]));
  const across = ac.addScaledVector(along, -ac.dot(along)).normalize();
  const n = s === 'r' ? new THREE.Vector3().crossVectors(across, along) : new THREE.Vector3().crossVectors(along, across);
  return { o: hand.clone().lerp(mid, 0.55), along, across, n: n.normalize() };
}

function placeProp(h, p) {
  const B = h.bones; h.object.updateMatrixWorld(true);
  const rq = h.object.getWorldQuaternion(new THREE.Quaternion()); const up = new THREE.Vector3(0, 1, 0).applyQuaternion(rq);
  let grip = palm(B, 'r'), z = wpos(B.hand_r).sub(wpos(B.lowerarm_r)).normalize(), u = up;
  if (p.opts.fingers) {               // cigarette between index and middle finger, across the fingers
    grip = wpos(B.index_02_r || B.hand_r).lerp(wpos(B.middle_02_r || B.hand_r), 0.5);
    z = wpos(B.index_01_r || B.hand_r).sub(wpos(B.pinky_01_r || B.hand_r)).normalize(); u = wpos(B.middle_02_r || B.hand_r).sub(wpos(B.hand_r)).normalize();
  }
  if (p.opts.palm) {
    // r13: in the palm (palmFrame's n, not the back of the hand): the pack flat on it, the stone in its hollow
    const F = palmFrame(B, 'r'), P = p.opts.palm;
    grip = F.o.clone().addScaledVector(F.n, P.n || 0).addScaledVector(F.along, P.along || 0).addScaledVector(F.across, P.across || 0);
    if (p.opts.lay === 'cup') { z = F.along; u = F.n; } else { z = F.n; u = F.across; }
  }
  p.obj.userData.sockets.grip_r = p.obj.userData.sockets.grip_r || null;
  place(p.obj, B.hand_r, grip, z, u); p.placed = true;
  if (p.opts.grip) p.grip = solveGrip(h, p.obj, 'r');
}

// ---- r13: the hand closes round a held prop -------------------------------------------------------------------------
// At placement the prop's box is known in the hand's frame. From the bind pose (a relaxed open hand) each finger closes
// as far as it goes without passing into the box: first the knuckle (up to a right angle with the palm), then the middle
// and end joints together, then the end joint alone, so its pads come to rest on the prop; the thumb swings in against
// it and bends round it. Every joint turns about its own hinge (the knuckle line squared to that bone: r12b's lesson -
// about one shared axis the splayed ring finger twisted and its middle crease folded). The post hook blends these local
// rotations over the clip's own fingers while the prop shows (r12 baked a fixed curl into Lark's throw instead: the fist
// closed on the air in front of a pack lying on her knuckles).
const FINGERS = ['index', 'middle', 'ring', 'pinky'];
/** radii (m) of the proximal, middle and distal phalanges of a finger and of the thumb, for the contact test */
export const GRIP_R = { finger: [0.0082, 0.0072, 0.0062], thumb: [0.0098, 0.0088, 0.0076] };
/** clearance (m) kept between a finger's surface and the prop; the joint step (deg) of the search */
const GRIP_GAP = 0.0007, GRIP_STEP = 2.5;
/** largest flexion (deg) added to the bind pose: knuckle, middle joint, end joint; thumb base, middle, end */
const GRIP_MAX = { finger: [78, 105, 80], thumb: [38, 45, 60] };

const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _w = new THREE.Vector3();
/** bind-pose local rotation of every bone of h's skeleton (from the skinned mesh's bone inverses), cached on h */
export function bindLocal(h) {
  if (h._bindQ) return h._bindQ;
  const out = new Map();
  let sk = null; h.object.traverse((o) => { if (!sk && o.isSkinnedMesh && o.skeleton) sk = o.skeleton; });
  if (sk) {
    const W = sk.boneInverses.map((m) => m.clone().invert());
    sk.bones.forEach((b, i) => {
      const j = sk.bones.indexOf(b.parent);
      const L = j >= 0 ? W[j].clone().invert().multiply(W[i]) : W[i].clone();
      const q = new THREE.Quaternion(); L.decompose(_v, q, _w); out.set(b, q);
    });
  }
  h._bindQ = out;
  return out;
}
const toHand = (hand, b) => b.getWorldPosition(new THREE.Vector3()).applyMatrix4(_m4.copy(hand.matrixWorld).invert());
/** distance from the segment a-b to the box (centre-sized, in its own frame given by inv) */
function segBox(a, b, inv, half) {
  let best = Infinity;
  for (let k = 0; k <= 8; k++) {
    const p = _v.copy(a).lerp(b, k / 8).applyMatrix4(inv);
    const dx = Math.max(Math.abs(p.x) - half.x, 0), dy = Math.max(Math.abs(p.y) - half.y, 0), dz = Math.max(Math.abs(p.z) - half.z, 0);
    let d = Math.hypot(dx, dy, dz);
    if (d === 0) d = -Math.min(half.x - Math.abs(p.x), half.y - Math.abs(p.y), half.z - Math.abs(p.z));   // inside: negative
    if (d < best) best = d;
  }
  return best;
}
/** grip targets for the hand `s` round `prop` (already parented to the hand): [{ bone, q }] local rotations */
export function solveGrip(h, prop, s = 'r') {
  const B = h.bones, hand = B['hand_' + s];
  if (!hand) return null;
  const bind = bindLocal(h);
  h.object.updateMatrixWorld(true);
  // the prop's box in its own frame (meshes under it), and hand space -> box frame
  const box = new THREE.Box3();
  prop.updateMatrixWorld(true);
  const pInv = prop.matrixWorld.clone().invert();
  prop.traverse((o) => {
    if (!o.isMesh) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    box.union(o.geometry.boundingBox.clone().applyMatrix4(pInv.clone().multiply(o.matrixWorld)));
  });
  if (box.isEmpty()) return null;
  const ctr = box.getCenter(new THREE.Vector3()), half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  // hand space -> box frame: inverse(handWorld^-1 * propWorld) then the box centre
  const handInv = hand.matrixWorld.clone().invert();
  const inv = handInv.clone().multiply(prop.matrixWorld).invert().premultiply(new THREE.Matrix4().makeTranslation(-ctr.x, -ctr.y, -ctr.z));
  const F = palmFrame(B, s);
  const handQinv = hand.getWorldQuaternion(new THREE.Quaternion()).invert();
  const acrossH = F.across.clone().applyQuaternion(handQinv), nH = F.n.clone().applyQuaternion(handQinv);
  const boxH = ctr.clone().applyMatrix4(handInv.clone().multiply(prop.matrixWorld));
  // the box's reach along the palm's normal from its centre, and a point just over its top face (where a thumb goes)
  const pRotH = new THREE.Quaternion().setFromRotationMatrix(handInv.clone().multiply(prop.matrixWorld));
  const extN = ['x', 'y', 'z'].reduce((e, c, i) => e + Math.abs(new THREE.Vector3(i === 0 ? 1 : 0, i === 1 ? 1 : 0, i === 2 ? 1 : 0).applyQuaternion(pRotH).dot(nH)) * half[c], 0);
  const overTop = boxH.clone().addScaledVector(nH, extN + 0.008);
  const out = [];
  const chainOf = (names) => names.map((n) => B[n]).filter(Boolean);
  const handQ = () => hand.getWorldQuaternion(new THREE.Quaternion());
  // a hand-space axis expressed in bone b's parent frame (the frame its local rotation turns in)
  const inParent = (b, axH) => axH.clone().applyQuaternion(b.parent.getWorldQuaternion(new THREE.Quaternion()).premultiply(handQ().invert()).invert()).normalize();
  const solveChain = (bones, tipBone, R, MAX, thumb) => {
    if (bones.length < 3) return;
    const saved = bones.map((b) => b.quaternion.clone());
    for (const b of bones) b.quaternion.copy(bind.get(b) || b.quaternion);
    hand.updateMatrixWorld(true);
    const pts = () => {
      const P = bones.map((b) => toHand(hand, b));
      P.push(tipBone ? toHand(hand, tipBone) : P[2].clone().add(P[2].clone().sub(P[1]).multiplyScalar(0.85)));
      return P;
    };
    const dist = () => { const P = pts(); let m = Infinity; for (let k = 0; k < 3; k++) m = Math.min(m, segBox(P[k], P[k + 1], inv, half) - R[k]); return m; };
    const clear = () => dist() >= GRIP_GAP;
    // joints `ks` turned together (angles in `ratios`) about axes fixed in their parents, from where they are, in steps:
    // until the chain would touch the prop (until = 'touch') or until it is clear of it (until = 'clear')
    const turn = (ks, axesP, max, ratios, until = 'touch') => {
      const base = ks.map((k) => bones[k].quaternion.clone());
      const setA = (a) => { ks.forEach((k, i) => bones[k].quaternion.setFromAxisAngle(axesP[i], THREE.MathUtils.degToRad(a * ratios[i])).multiply(base[i])); bones[0].updateMatrixWorld(true); };
      let a = 0;
      while (a < max) {
        const a1 = Math.min(max, a + GRIP_STEP);
        setA(a1);
        if (until === 'touch' && !clear()) { setA(a); return a; }
        a = a1;
        if (until === 'clear' && clear()) return a;
      }
      return a;
    };
    if (!thumb) {
      // fingers: each joint about its own hinge - the knuckle line squared to that bone (bind pose), + towards the palm
      const P0 = pts();
      const hinge = bones.map((b, k) => {
        const d = P0[k + 1].clone().sub(P0[k]).normalize();
        const ax = acrossH.clone().addScaledVector(d, -acrossH.dot(d)).normalize();
        if (s === 'l') ax.negate();
        return inParent(b, ax);
      });
      if (clear()) {
        turn([0], [hinge[0]], MAX[0], [1]);                                   // the knuckle, up to about a right angle
        const a2 = turn([1, 2], [hinge[1], hinge[2]], MAX[1], [1, 0.7]);      // middle and end joints together
        turn([2], [hinge[2]], Math.max(0, MAX[2] - 0.7 * a2), [1]);           // the end joint down onto the prop
      }
    } else {
      // the thumb: out of the prop if its bind pose is in it, then its base swings over the prop towards a point just
      // above its top face, then its two joints bend down onto it
      const toward = (k, target, away = false) => {
        const P = pts(), d = P[k + 1].clone().sub(P[k]).normalize(), v = target.clone().sub(P[k]);
        const ax = new THREE.Vector3().crossVectors(d, v);
        if (ax.lengthSq() < 1e-12) ax.copy(nH);
        ax.normalize(); if (away) ax.negate();
        return inParent(bones[k], ax);
      };
      if (!clear()) turn([0], [toward(0, boxH, true)], 45, [1], 'clear');
      if (clear()) {
        turn([0], [toward(0, overTop)], MAX[0], [1]);
        turn([1, 2], [toward(1, boxH), toward(2, boxH)], MAX[1], [1, 0.8]);
        turn([2], [toward(2, boxH)], MAX[2] * 0.5, [1]);
      }
    }
    bones.forEach((b) => out.push({ bone: b, q: b.quaternion.clone() }));
    bones.forEach((b, k) => b.quaternion.copy(saved[k]));
    hand.updateMatrixWorld(true);
  };
  for (const f of FINGERS) solveChain(chainOf([`${f}_01_${s}`, `${f}_02_${s}`, `${f}_03_${s}`]), B[`${f}_04_leaf_${s}`], GRIP_R.finger, GRIP_MAX.finger, false);
  solveChain(chainOf([`thumb_01_${s}`, `thumb_02_${s}`, `thumb_03_${s}`]), B[`thumb_04_leaf_${s}`], GRIP_R.thumb, GRIP_MAX.thumb, true);
  return out.length ? out : null;
}
/** blend the grip's local rotations over the clip's fingers by w (0..1) */
export function applyGrip(h, grip, w) {
  for (const g of grip) { if (w >= 0.999) g.bone.quaternion.copy(g.q); else g.bone.quaternion.slerp(g.q, w); }
  h.bones.hand_r?.updateMatrixWorld(true);
}

// equip(h, lib, name, {clip}) — attaches (and re-solves on every setAnim). Returns the weapon object.
export function equip(h, lib, name, { clip = null } = {}) {
  if (!lib || !lib[name]) return null;
  if (h.weapon) h.weapon.removeFromParent();
  const w = lib[name].root.clone(true);
  const sockets = {}; w.traverse(c => { const m = c.name.match(/(grip_r|grip_l|butt|muzzle|sling_f|sling_b|tip|scope|bipod)$/); if (m && c !== w) sockets[m[1]] = c; });
  w.userData.sockets = sockets; w.name = 'weapon_' + name;
  h.weapon = w; h.weaponName = name;
  h.solveWeapon = (clipName) => solve(h, clipName);
  if (!h._ikInstalled) {
    h._ikInstalled = true;
    h._post.push(() => {
      if (!h.weapon || !h.weapon.parent) return;
      if (h._aimLong) { aimLong(h); return; }
      if (!h._twoHand) return;
      const t = wpos(h.weapon.userData.sockets.grip_l);
      h.ikError = twoBoneIK(h.bones.upperarm_l, h.bones.lowerarm_l, h.bones.hand_l, t);
    });
    const orig = h.setAnim;
    h.setAnim = (n, o) => { const a = orig(n, o); if (h.weapon) solve(h, h.animClip || n); return a; };   // hold of the clip that plays
  }
  solve(h, clip);
  return w;
}

function solve(h, clipName) {
  const w = h.weapon, name = h.weaponName, B = h.bones;
  h.object.updateMatrixWorld(true);
  const rootQ = h.object.getWorldQuaternion(new THREE.Quaternion());
  const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(rootQ), up = new THREE.Vector3(0, 1, 0).applyQuaternion(rootQ);
  const left = new THREE.Vector3(1, 0, 0).applyQuaternion(rootQ);
  if (h._aimLong) for (const b of [B.spine_02, B.spine_03]) { const c = _add.get(b); if (c && b.quaternion.equals(c.post)) b.quaternion.copy(c.pre); _add.delete(b); }
  h._twoHand = false; h._aimLong = false;
  w.visible = true;
  const pg = proneGrip(clipName, name, w.userData.sockets);   // prone set: weapon held in the hands / holstered
  h._wKey = pg ? (pg.hide ? 'hide' : 'pg:' + pg.hand) : 'std';   // weapon-handover.js: blend prone grip <-> other holds
  if (pg) {
    if (pg.hide) { w.visible = false; B.hand_r.add(w); return; }
    B['hand_' + pg.hand].add(w); pg.local.decompose(w.position, w.quaternion, w.scale); w.updateMatrixWorld(true);
    return;
  }
  if (LONG.has(name)) {
    const hold = HOLD[clipName] || 'sling';
    if (hold === 'aim') {           // rework: shouldered every frame from the skeleton (not from the fading pose at setAnim)
      h.object.add(w); h._aimLong = true; h._twoHand = !!w.userData.sockets.grip_l; aimLong(h);
    } else if (hold === 'lowready') {
      const sh = wpos(B.upperarm_r), pr = palm(B, 'r'), pl = palm(B, 'l');
      const z = hold === 'aim' ? pr.clone().lerp(pl, 0.5).sub(sh).normalize() : pl.clone().sub(pr).normalize();
      place(w, B.hand_r, pr, z, up);
      h._twoHand = !!w.userData.sockets.grip_l;
    } else if (hold === 'drop') {
      w.visible = false;
    } else {   // sling over the right shoulder (muzzle up) or flat on the back (crawl/swim/carry)
      const s3 = wpos(B.spine_03);
      if (hold === 'back') place(w, B.spine_03, s3.clone().addScaledVector(fwd, -0.17).addScaledVector(left, 0.05).addScaledVector(up, 0.02), left.clone().multiplyScalar(-1).addScaledVector(up, 0.35).normalize(), fwd.clone().negate());
      else place(w, B.spine_03, s3.clone().addScaledVector(fwd, -0.13).addScaledVector(left, -0.13).addScaledVector(up, -0.08), up.clone().addScaledVector(left, 0.18).addScaledVector(fwd, -0.12).normalize(), fwd.clone().negate());
    }
  } else {
    const clips = HAND_CLIPS[name] || [];
    if (clipName && !clips.includes(clipName)) { w.visible = false; B.hand_r.add(w); return; }
    const pr = palm(B, 'r');
    const z = wpos(B.hand_r).sub(wpos(B.lowerarm_r)).normalize();
    place(w, B.hand_r, pr, z, up);
  }
}
