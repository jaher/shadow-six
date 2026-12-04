// guest_synth.js - guest clip authoring on the ORIGINAL UAL frames (CC0, project code; rework guests r1).
//  * frameAt(ual, clip, t)      exact-time sample of a clip (separate rig; PropertyMixer-safe)
//  * overlay(ual, clip, name, fn) re-record a clip frame by frame after fn(R, t, i) edits the pose (tied arms, head)
//  * poseClip(ual, name, keys)  key-pose clip: keys sample source frames, are slerped (C1 Catmull-Rom for pelvis and
//    effector targets), then limbs are IK-solved to planted world targets. Character space: +Z forward, +X = LEFT.
//    key = { t, src:[clip,time], pel:[x,y,z], yaw, pitch, spine:[p,y,r], head:[p,y,r], hand_l, hand_r, foot_l, foot_r }
import * as THREE from 'three';
import { makeRig, recordClip, ik2, setWorldQuat } from './synth.js';

const wp = (o) => o.getWorldPosition(new THREE.Vector3());
const wq = (o) => o.getWorldQuaternion(new THREE.Quaternion());
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);

// r17 (verify-r11 #1/#1b, BLOCKING): a clip can be authored on a guest's OWN skeleton. The runtime plays every clip on the
// character's bones (the clip's local rotations on its own bone offsets) with the pelvis track mapped
// tgtRest + (p - srcRest) * ratio (charkit.adaptClip); authored on the UAL rig, a hand target lands centimetres away on a
// guest (Lark's hand 7 cm lower, in her bust). setRetarget(scene, {src, tgt, ratio}) marks a skeleton scene as such: its
// source frames get the runtime's pelvis mapping, recorded pelvis tracks are mapped back to UAL space, and plain [x, y, z]
// targets (UAL character space) are scaled about the pelvis rest point the same way.
const RT = new WeakMap();
export function setRetarget(scene, { src, tgt, ratio }) { RT.set(scene, { src: src.clone(), tgt: tgt.clone(), ratio }); }
export const retargetOf = (scene) => RT.get(scene) || null;
const _rigs = new WeakMap();   // scene -> (clip -> sampling rig)
export function frameAt(ual, clip, t) {
  let M = _rigs.get(ual); if (!M) { M = new WeakMap(); _rigs.set(ual, M); }
  let S = M.get(clip); if (!S) { S = makeRig(ual); S.mixer = new THREE.AnimationMixer(S.root); S.mixer.clipAction(clip).play(); M.set(clip, S); }
  S.mixer.setTime(Math.max(0, Math.min(t, clip.duration - 1e-4)));
  const rt = RT.get(ual);
  if (rt) S.B.pelvis.position.sub(rt.src).multiplyScalar(rt.ratio).add(rt.tgt);
  S.root.updateMatrixWorld(true);
  const q = {}; for (const b of S.order) q[b.name] = b.quaternion.clone();
  return { q, pp: S.B.pelvis.position.clone(), pw: wp(S.B.pelvis) };
}
// a recorded clip's pelvis track back to UAL space (what the runtime maps forward again)
function unmapPelvis(ual, clip) {
  const rt = RT.get(ual); if (!rt) return clip;
  const src = _ualOf.get(ual);
  if (src) {   // only the UAL rig's bones (a guest skeleton also carries its skirt spokes, which the runtime drives)
    const names = new Set(); src.traverse((o) => { if (o.isBone) names.add(o.name); });
    clip.tracks = clip.tracks.filter((t) => names.has(t.name.slice(0, t.name.lastIndexOf('.'))));
  }
  const tr = clip.tracks.find((t) => t.name === 'pelvis.position'); if (!tr) return clip;
  const v = tr.values;
  for (let k = 0; k < v.length; k += 3) for (let a = 0; a < 3; a++) v[k + a] = (v[k + a] - rt.tgt.getComponent(a)) / rt.ratio + rt.src.getComponent(a);
  return clip;
}
// the world positions of the two skeletons' pelvis at rest (for mapping UAL character-space targets)
const _restW = new WeakMap();
function restBoneW(scene, name = 'pelvis') {
  let M = _restW.get(scene); if (!M) { M = {}; _restW.set(scene, M); }
  if (M[name]) return M[name];
  const R = makeRig(scene); R.root.updateMatrixWorld(true);
  return (M[name] = { p: wp(R.B[name]), q: wq(R.B[name]) });
}
const restPelvisW = (scene) => restBoneW(scene, 'pelvis');
// r17: a bone's carried frame in a posed rig: its world position and its world turn from its rest (bind) pose
export function carriedFrame(R, ual, bone = 'pelvis') {
  R.root.updateMatrixWorld(true);
  return { p: wp(R.B[bone]), q: wq(R.B[bone]).multiply(restBoneW(ual, bone).q.clone().invert()) };
}
export function setUalScene(scene, ual) { _ualOf.set(scene, ual); }
const _ualOf = new WeakMap();
function mapTarget(ual, a) {   // a UAL character-space point -> this skeleton's (scaled about the pelvis rest point)
  const rt = RT.get(ual); if (!rt) return V(a);
  const src = _ualOf.get(ual); if (!src) return V(a);
  const ps = restPelvisW(src).p, pt = restPelvisW(ual).p;
  return V(a).sub(ps).multiplyScalar(rt.ratio).add(pt);
}
export function applyQ(R, fr) {
  R.rest.forEach(([b, q, p]) => { b.quaternion.copy(q); b.position.copy(p); });
  for (const b of R.order) if (fr.q[b.name]) b.quaternion.copy(fr.q[b.name]);
  R.B.pelvis.position.copy(fr.pp); R.root.updateMatrixWorld(true);
}
export function rotW(b, axis, deg) { if (!deg) return; setWorldQuat(b, new THREE.Quaternion().setFromAxisAngle(axis, THREE.MathUtils.degToRad(deg)).multiply(wq(b))); }
export function setPelvisW(R, p) { R.B.pelvis.position.copy(R.B.pelvis.parent.worldToLocal(p.clone())); R.root.updateMatrixWorld(true); }

// frame-by-frame re-record of `clip` (fps grid), fn(R, t, i) may edit the sampled pose
// (wrap: a loop's last frame is its first one; r12: a one-shot (wrap false) keeps its own last frame)
export function overlay(ual, clip, name, fn, { fps = 30, wrap = true } = {}) {
  const R = makeRig(ual); const n = Math.max(2, Math.round(clip.duration * fps) + 1);
  const times = new Float32Array(n); for (let i = 0; i < n; i++) times[i] = (i / (n - 1)) * clip.duration;
  const out = recordClip(name, R, times, (i, t) => { applyQ(R, frameAt(ual, clip, wrap && i === n - 1 ? 0 : t)); fn(R, t, i); R.root.updateMatrixWorld(true); });
  unmapPelvis(ual, out);
  out.userData = { ...(clip.userData || {}) };
  return out;
}

const V = (a) => new THREE.Vector3(...a);
function cr(p0, p1, p2, p3, u) {   // Catmull-Rom (uniform) between p1 and p2
  const u2 = u * u, u3 = u2 * u;
  return p1.clone().multiplyScalar(2).add(p2.clone().sub(p0).multiplyScalar(u)).add(p0.clone().multiplyScalar(2).sub(p1.clone().multiplyScalar(5)).add(p2.clone().multiplyScalar(4)).sub(p3).multiplyScalar(u2))
    .add(p1.clone().multiplyScalar(3).sub(p0).sub(p2.clone().multiplyScalar(3)).add(p3).multiplyScalar(u3)).multiplyScalar(0.5);
}
const LIMBS = { hand_l: ['upperarm_l', 'lowerarm_l', 'hand_l'], hand_r: ['upperarm_r', 'lowerarm_r', 'hand_r'], foot_l: ['thigh_l', 'calf_l', 'foot_l'], foot_r: ['thigh_r', 'calf_r', 'foot_r'] };
// the hand bone's own axes (r17): fingers = wrist -> middle knuckle, palm normal from the index -> pinky line (UAL rest is
// a T-pose, palms down: palm = side * (fingers x index->pinky)); inv maps the hand's frame onto its local axes
const _hf = new WeakMap();
function handFrame(R, s) {
  let M = _hf.get(R); if (!M) { M = {}; _hf.set(R, M); }
  if (M[s]) return M[s];
  const h = R.B['hand_' + s];
  const save = R.order.map((b) => [b, b.quaternion.clone()]);
  R.rest.forEach(([b, q]) => b.quaternion.copy(q)); R.root.updateMatrixWorld(true);
  const hq = wq(h).invert();
  const f = wp(R.B['middle_01_' + s]).sub(wp(h)).normalize().applyQuaternion(hq);
  const sd = wp(R.B['index_01_' + s]).sub(wp(R.B['pinky_01_' + s])).normalize().applyQuaternion(hq);
  const pl = new THREE.Vector3().crossVectors(f, sd).multiplyScalar(s === 'l' ? 1 : -1).normalize();
  save.forEach(([b, q]) => b.quaternion.copy(q)); R.root.updateMatrixWorld(true);
  const Y = f, Z = pl.addScaledVector(Y, -pl.dot(Y)).normalize(), X = new THREE.Vector3().crossVectors(Y, Z);
  const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
  return (M[s] = { inv: q.invert() });
}

export function poseClip(ual, name, keys, { fps = 30, loop = false, meta = {}, easeEnds = true } = {}) {
  const R = makeRig(ual); const B = R.B; const K = keys.length;
  // resolve every key: source frame (+ its pelvis world position) with yaw applied
  // effector target 'src' = FK position in the (yawed) source frame; 'src+' = FK after the key's pel/pitch are applied
  const R0 = makeRig(ual);
  const rk = keys.map(k0 => {
    const k = { ...k0 };
    const fr = frameAt(ual, k.src[0], k.src[1]);
    const yaw = k.yaw || 0; const qy = new THREE.Quaternion().setFromAxisAngle(Y, THREE.MathUtils.degToRad(yaw));
    const pel = k.pel ? V(k.pel) : fr.pw.clone().applyQuaternion(qy).add(new THREE.Vector3(0, k.pelDY || 0, 0)).add(V(k.off || [0, 0, 0]));
    applyQ(R0, fr); rotW(R0.B.pelvis, Y, yaw); setPelvisW(R0, fr.pw.clone().applyQuaternion(qy));
    const raw = {}; for (const e in LIMBS) raw[e] = wp(R0.B[e]).toArray();
    rotW(R0.B.pelvis, X, k.pitch || 0); rotW(R0.B.pelvis, Z, k.roll || 0); setPelvisW(R0, pel);
    for (const e in LIMBS) { if (k[e] === 'src') k[e] = raw[e]; else if (k[e] === 'src+') k[e] = wp(R0.B[e]).toArray(); else if (Array.isArray(k0[e])) k[e] = mapTarget(ual, k0[e]).toArray(); }
    for (const e of ['knee_l', 'knee_r', 'elbow_l', 'elbow_r']) if (Array.isArray(k0[e])) k[e] = mapTarget(ual, k0[e]).toArray();
    return { k, fr, pel };
  });
  const at = (arr, i) => arr[Math.max(0, Math.min(K - 1, i))];
  const T = keys[K - 1].t, n = Math.max(2, Math.round(T * fps) + 1);
  const times = new Float32Array(n); for (let i = 0; i < n; i++) times[i] = (i / (n - 1)) * T;
  const errs = [], worst = {};
  const clip = recordClip(name, R, times, (f, t) => {
    let i = 0; while (i < K - 2 && keys[i + 1].t <= t) i++;
    const a = rk[i], b = rk[Math.min(i + 1, K - 1)];
    let u = b.k.t > a.k.t ? THREE.MathUtils.clamp((t - a.k.t) / (b.k.t - a.k.t), 0, 1) : 0;
    const ease = a.k.ease ?? ((easeEnds && (i === 0 || i === K - 2)) ? (i === 0 && i === K - 2 ? 'io' : i === 0 ? 'in' : 'out') : 'lin');
    const w = ease === 'io' ? u * u * (3 - 2 * u) : ease === 'in' ? u * u * (2 - u) : ease === 'out' ? u * (1 + u - u * u) : ease === 'hold' ? 0 : u;
    // rotations: slerp the two source frames
    const q = {}; for (const bn in a.fr.q) q[bn] = a.fr.q[bn].clone().slerp(b.fr.q[bn], w);
    applyQ(R, { q, pp: a.fr.pp.clone().lerp(b.fr.pp, w) });
    const L = (key, d = 0) => { const x = a.k[key], y = b.k[key]; if (Array.isArray(x) || Array.isArray(y)) return [0, 1, 2].map(j => THREE.MathUtils.lerp((x || [0, 0, 0])[j], (y || [0, 0, 0])[j], w)); return THREE.MathUtils.lerp(x ?? d, y ?? d, w); };
    // whole-body yaw + pitch about the pelvis, then pelvis position on the spline
    const yaw = L('yaw'), pitch = L('pitch'), roll = L('roll');
    rotW(B.pelvis, Y, yaw); rotW(B.pelvis, X, pitch); rotW(B.pelvis, Z, roll);
    const pel = cr(at(rk, i - 1).pel, a.pel, b.pel, at(rk, i + 2).pel, w);
    setPelvisW(R, pel);
    const sp = L('spine'), hd = L('head');
    for (const bn of ['spine_02', 'spine_03']) { rotW(B[bn], X, sp[0] / 2); rotW(B[bn], Y, sp[1] / 2); rotW(B[bn], Z, sp[2] / 2); }
    rotW(B.Head, X, hd[0]); rotW(B.Head, Y, hd[1]); rotW(B.Head, Z, hd[2]);
    // limb targets. r17: a target { rel: 'pelvis', p: [x, y, z] } is a point carried by the pelvis (its rest-frame offset
    // turned with the pelvis's world rotation): a hand resting on the handbag, which hangs from the hips
    B.pelvis.updateMatrixWorld(true);
    const pelW = wp(B.pelvis), qRel = wq(B.pelvis).multiply(restPelvisW(ual).q.clone().invert());
    const isRel = (x) => x && typeof x === 'object' && !Array.isArray(x) && x.rel === 'pelvis';
    const relW = (off) => off.clone().applyQuaternion(qRel).add(pelW);
    for (const [eff, [b0, b1, b2]] of Object.entries(LIMBS)) {
      const ta = a.k[eff], tb = b.k[eff]; if (!ta && !tb) continue;
      const fk = wp(B[b2]);
      let tgt;
      if (isRel(ta) || isRel(tb)) {   // interpolated in the pelvis frame
        const off = (x, d) => isRel(x) ? V(x.p) : d;
        const fkO = fk.clone().sub(pelW).applyQuaternion(qRel.clone().invert());
        const oa = off(ta, fkO), ob = off(tb, fkO), om = off(at(rk, i - 1).k[eff], oa), on = off(at(rk, i + 2).k[eff], ob);
        tgt = relW(ta && tb ? cr(om, oa, ob, on, w) : oa.clone().lerp(ob, w));
      } else {
        const pa = ta ? V(ta) : fk, pb = tb ? V(tb) : fk;
        const pm = at(rk, i - 1).k[eff] ? V(at(rk, i - 1).k[eff]) : pa, pn = at(rk, i + 2).k[eff] ? V(at(rk, i + 2).k[eff]) : pb;
        tgt = ta && tb ? cr(pm, pa, pb, pn, w) : pa.clone().lerp(pb, w);
      }
      const leg = eff.startsWith('foot'); const side = eff.endsWith('_l') ? 1 : -1;
      // pole: keep the FK bend plane of the interpolated pose (knee/elbow direction away from the root->end chord)
      const r0 = wp(B[b0]), m1 = wp(B[b1]), e2 = wp(B[b2]); const bend = m1.clone().sub(r0.clone().lerp(e2, 0.5));
      if (bend.length() < 0.02) bend.copy(leg ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(side * 0.35, -0.1, -0.3));
      let pole = m1.clone().addScaledVector(bend.normalize(), 0.5);
      // r11: a key may aim a knee (knee_l / knee_r, a world point the knee bends towards) - Lark's skirt clips keep her
      // knees together where the UAL source spreads them
      {   // r17: an arm's elbow can be aimed too (elbow_l / elbow_r: a point the elbow bends towards, plain or pelvis-carried)
        const kk = (leg ? 'knee_' : 'elbow_') + (side > 0 ? 'l' : 'r'), ka = a.k[kk], kb = b.k[kk];
        const P_ = (x) => (x ? (isRel(x) ? relW(V(x.p)) : V(x)) : null);
        if (ka || kb) { const pa_ = P_(ka), pb_ = P_(kb); pole = pa_ && pb_ ? pa_.lerp(pb_, w) : (pa_ || pb_); }
      }
      const e = ik2(B[b0], B[b1], B[b2], tgt, pole); errs.push(e); if (e > 0.03) (worst[eff] = worst[eff] || []).push(+t.toFixed(2) + ':' + e.toFixed(2));
      // r17: the hand's own orientation (palm_l / fingers_l: the directions its palm faces and its fingers point, plain or
      // pelvis-carried; hand_w blends it in): a palm laid flat on the bag instead of the source clip's hanging hand
      if (!leg) {
        const s_ = side > 0 ? 'l' : 'r', PA = 'palm_' + s_, FI = 'fingers_' + s_;
        const pa1 = a.k[PA], pb1 = b.k[PA], fa1 = a.k[FI], fb1 = b.k[FI];
        if ((pa1 || pb1) && (fa1 || fb1)) {
          const D = (x) => (x ? (isRel(x) ? V(x.d).normalize().applyQuaternion(qRel) : V(x).normalize()) : null);
          const lerpD = (x, y) => { const u_ = D(x), v_ = D(y); return (u_ && v_ ? u_.lerp(v_, w) : (u_ || v_)).normalize(); };
          const palm = lerpD(pa1, pb1), fing = lerpD(fa1, fb1);
          const hw = THREE.MathUtils.lerp(a.k['hand_w_' + s_] ?? (pa1 ? 1 : 0), b.k['hand_w_' + s_] ?? (pb1 ? 1 : 0), w);
          const hb = B[b2], hq = handFrame(R, s_);
          const Y = fing, Z = palm.clone().addScaledVector(Y, -palm.dot(Y)).normalize(), X = new THREE.Vector3().crossVectors(Y, Z);
          const qT = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z)).multiply(hq.inv);
          setWorldQuat(hb, wq(hb).slerp(qT, THREE.MathUtils.clamp(hw, 0, 1)));
        }
        // r17: curl_l / curl_r - how much of the source clip's finger curl stays (0: the skeleton's relaxed rest hand),
        // a hand laid open on the bag's flap instead of the UAL idle's fist pressed into it
        const ca = a.k['curl_' + s_], cb = b.k['curl_' + s_];
        if (ca != null || cb != null) uncurl(R, s_, THREE.MathUtils.lerp(ca ?? 1, cb ?? 1, w));
        // thumb_l / thumb_r: lift (the thumb's direction off the palm side, along the palm normal): a thumb laid along the
        // fingers on the flap, not opposed into it
        const ta_ = a.k['thumb_' + s_], tb_ = b.k['thumb_' + s_];
        if (ta_ != null || tb_ != null) thumbFlat(R, s_, THREE.MathUtils.lerp(ta_ ?? 0, tb_ ?? 0, w));
      }
    }
  });
  unmapPelvis(ual, clip);
  clip.userData = { source: 'keyed poses (guest_synth.js) on UAL frames', license: 'CC0 (project-authored, derived from Quaternius UAL CC0)', loop, maxIkErr: +Math.max(0, ...errs).toFixed(3), ...meta };
  if (Object.keys(worst).length) console.log('ik', name, JSON.stringify(Object.fromEntries(Object.entries(worst).map(([k, v]) => [k, v.filter((_, i) => i % 3 === 0).join(' ')]))));
  return clip;
}

// r17: finger joints of one side blended from their rest rotation (curl 0) to their current one (curl 1)
const FINGER = /^(thumb|index|middle|ring|pinky)_0[123]_([lr])$/;
function uncurl(R, s, curl) {
  if (curl >= 1) return;
  for (const [b, q] of R.rest) { const m = FINGER.exec(b.name); if (m && m[2] === s) b.quaternion.copy(q.clone().slerp(b.quaternion, Math.max(0, curl))); }
  R.root.updateMatrixWorld(true);
}
// r17: swing the thumb (about its base joint) so it points `lift` off the palm side (palm normal component -lift)
function thumbFlat(R, s, lift) {
  const B = R.B, t1 = B['thumb_01_' + s], t3 = B['thumb_03_' + s] || B['thumb_02_' + s];
  if (!t1 || !t3) return;
  R.root.updateMatrixWorld(true);
  const hq = handFrame(R, s), hw = wq(B['hand_' + s]).multiply(hq.inv.clone().invert());   // the hand's frame in the world
  const palmN = new THREE.Vector3(0, 0, 1).applyQuaternion(hw);
  const d = wp(t3).sub(wp(t1)).normalize();
  const want = d.clone().addScaledVector(palmN, -(d.dot(palmN) + lift)).normalize();
  setWorldQuat(t1, new THREE.Quaternion().setFromUnitVectors(d, want).multiply(wq(t1)));
  R.root.updateMatrixWorld(true);
}
// r17: inside an overlay (after the body has been moved), put a hand back on a point carried by the pelvis, with its palm
// and fingers along pelvis-carried directions (rest-frame offsets turned with the pelvis): the bag hand of Lark's crouch
export function handToPelvis(R, ual, side, { p, palm = null, fingers = null, elbow = null, w = 1, curl = null, thumb = null, bone = 'pelvis' }) {
  const B = R.B;
  const { p: pelW, q: qRel } = carriedFrame(R, ual, bone);   // (r17: carried by the pelvis, or by another bone: a fist on the waist)
  const relW = (o) => V(o).applyQuaternion(qRel).add(pelW);
  const [b0, b1, b2] = LIMBS['hand_' + side];
  const tgt = relW(p);
  let pole = null;
  if (elbow) pole = relW(elbow);
  else { const r0 = wp(B[b0]), m1 = wp(B[b1]), e2 = wp(B[b2]); pole = m1.clone().addScaledVector(m1.clone().sub(r0.clone().lerp(e2, 0.5)).normalize(), 0.5); }
  const from = wp(B[b2]);
  ik2(B[b0], B[b1], B[b2], from.lerp(tgt, w), pole);
  if (palm && fingers) {
    const hb = B[b2], hq = handFrame(R, side);
    const Y = V(fingers).normalize().applyQuaternion(qRel), P = V(palm).normalize().applyQuaternion(qRel);
    const Z = P.addScaledVector(Y, -P.dot(Y)).normalize(), X = new THREE.Vector3().crossVectors(Y, Z);
    const qT = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z)).multiply(hq.inv);
    setWorldQuat(hb, wq(hb).slerp(qT, w));
  }
  if (curl != null) uncurl(R, side, curl);
  if (thumb != null) thumbFlat(R, side, thumb);
  R.root.updateMatrixWorld(true);
}
