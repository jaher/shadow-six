// prone-fit.js - per-CHARACTER contact fit of the prone clips (CC0 project code; docs/crawl-animation.md §6.2).
// The prone set is authored on the UAL skeleton (tools/characters/prone). MPFB bodies differ a lot (the Green Beret's
// legs are 1.21x UAL, greatcoats add 3-5 cm of cloth), so once per template + clip, on a scratch copy, every frame:
//   1. trunk: the lowest torso vertex is put on the ground (lift OR lower, smoothed) - belly flat, never through
//   2. elbows: each upper arm is re-aimed so the forearm's lowest vertex touches the ground (planted frames) or skims
//      1.5 cm above it (reach frames, meta.contacts.el) - the forearm keeps its world orientation, so it stays flat
//   3. legs: two-bone IK moves each ankle so the lowest leg / boot vertex touches the ground (knee plane kept)
// Transition clips also fit the spine and redistribute their internal keys over the original clip duration.
// Only the adapted clip in the per-template cache changes.
import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { skinnedMinY } from './skin-min.js';

const TRUNK = /^(pelvis|spine_0\d|neck_01|Head|clavicle_)/;
// the belly / chest cloth and gear press 1 cm into the ground (snow, soil) rather than holding the body up on a buckle
// (a template may set its own: tpl.proneTrunkClear, LIGHTS OUT guestkit cfg.proneTrunkClear)
const CLEAR = 0.005, SKIM = 0.015, TRUNK_CLEAR = -0.01;
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const wp = (o, v = new THREE.Vector3()) => o.getWorldPosition(v);

function scratch(tpl) {
  if (tpl._proneScratch) return tpl._proneScratch;
  const root = SkeletonUtils.clone(tpl.gltf.scene), B = {};
  let mesh = null;
  root.traverse((o) => { if (o.isBone && !(o.name in B)) B[o.name] = o; if (o.isSkinnedMesh && /^LOD2/.test(o.name) && !mesh) mesh = o; });
  if (!mesh) root.traverse((o) => { if (o.isSkinnedMesh && !mesh) mesh = o; });
  const reg = { trunk: [], fa_l: [], fa_r: [], leg_l: [], leg_r: [], hd_l: [], hd_r: [], kn_l: [], kn_r: [] };
  if (mesh) {
    const si = mesh.geometry.attributes.skinIndex, sw = mesh.geometry.attributes.skinWeight, n = mesh.geometry.attributes.position.count;
    for (let i = 0; i < n; i++) {
      let bi = 0, bw = -1;
      for (let k = 0; k < 4; k++) if (sw.getComponent(i, k) > bw) { bw = sw.getComponent(i, k); bi = si.getComponent(i, k); }
      const bn = mesh.skeleton.bones[bi].name;
      if (TRUNK.test(bn)) reg.trunk.push(i);
      let m = bn.match(/^lowerarm_(l|r)$/); if (m) reg['fa_' + m[1]].push(i);
      m = bn.match(/^(thigh|calf|foot|ball)_(l|r)$/); if (m) { reg['leg_' + m[2]].push(i); if (/^(thigh|calf)$/.test(m[1])) reg['kn_' + m[2]].push(i); }
      m = bn.match(/^(hand|(thumb|index|middle|ring|pinky)_0\d)_(l|r)$/); if (m) reg['hd_' + m[3]].push(i);
    }
  }
  return (tpl._proneScratch = { root, B, mesh, reg });
}
const minOf = (S, list) => (list.length ? skinnedMinY(S.mesh, { list }) : 0);

/** Rotate bone b (world rotation q about its own joint) keeping `keep` bones' world orientations. */
function rotKeep(b, q, keep) {
  const saved = keep.map((k) => k.getWorldQuaternion(new THREE.Quaternion()));
  const pq = b.parent.getWorldQuaternion(_q2);
  b.quaternion.premultiply(pq.clone().invert().multiply(q).multiply(pq));
  b.updateMatrixWorld(true);
  keep.forEach((k, i) => { k.quaternion.copy(k.parent.getWorldQuaternion(_q2).invert().multiply(saved[i])); k.updateMatrixWorld(true); });
}
// In the shared drop and rise the advancing knee crosses the open left
// hand. Swing the arm forward and out about the shoulder before the palm
// plants. The heavy skirt of a long coat needs a wider arc. Rotate the
// whole limb so the elbow angle and the finger pose stay intact.
function clearLeftKnee(info, arm, down, u) {
  const t = down ? u : 1-u;
  const end = down ? .46 : .5;
  if (!arm || t >= end) return;
  const coat = info?.outfit === 'greatcoat' || info?.outfit === 'general_coat';
  const skirt = info?.id === 'grethe' || info?.id === 'grethe_aux';
  const sweep = coat ? (down ? .39 : .29) : skirt ? .395 : info?.outfit === 'winter_smock' ? .285 : .218;
  // Even in the standing key the Sapper's bag and Grethe's skirt
  // extend past the hip. Let the open palm rest against the outside.
  const rest = skirt ? .34 : info?.id === 'sapper' ? .24 : 0;
  const reach = rest + (1-rest)*THREE.MathUtils.smoothstep(t, 0, .117);
  const weight = reach * (1-THREE.MathUtils.smoothstep(t, down ? .364 : .433, end));
  const axis = _v.set(skirt && !down ? -1.63 : -.63, 0, 1).normalize();
  rotKeep(arm, _q.setFromAxisAngle(axis,sweep*weight), []);
}

/** Move the elbow of side s vertically by dy (upper arm re-aimed about the shoulder, forearm + hand keep their world rotation). */
function elbowBy(B, s, dy) {
  const S = wp(B['upperarm_' + s]), E = wp(B['lowerarm_' + s]), L = E.distanceTo(S);
  const d0 = E.clone().sub(S).normalize(), d1 = E.clone().add(_v.set(0, dy, 0)).sub(S).normalize();
  rotKeep(B['upperarm_' + s], _q.setFromUnitVectors(d0, d1), [B['lowerarm_' + s]]);
  return L;
}
/** Two-bone IK: move the ankle of side s by dy (world up) keeping the knee's bend plane and the foot's world rotation. */
function ankleBy(B, s, dy) {
  const a = B['thigh_' + s], b = B['calf_' + s], c = B['foot_' + s];
  const pa = wp(a), pb = wp(b), pc = wp(c), t = pc.clone().add(_v.set(0, dy, 0));
  const l1 = pb.distanceTo(pa), l2 = pc.distanceTo(pb), D = THREE.MathUtils.clamp(t.distanceTo(pa), Math.abs(l1 - l2) + 1e-3, l1 + l2 - 1e-3);
  const n = pb.clone().sub(pa).cross(pc.clone().sub(pb)); if (n.lengthSq() < 1e-10) n.set(1, 0, 0); n.normalize();   // bend-plane normal
  const u = t.clone().sub(pa).normalize(), cosA = (l1 * l1 + D * D - l2 * l2) / (2 * l1 * D), sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  const k0 = pb.clone().sub(pa); k0.addScaledVector(u, -k0.dot(u));                                                  // current knee offset
  const side = new THREE.Vector3().crossVectors(n, u).normalize(); if (side.dot(k0) < 0) side.negate();             // keep the knee's side
  const knee = pa.clone().addScaledVector(u, l1 * cosA).addScaledVector(side, l1 * sinA);
  rotKeep(a, _q.setFromUnitVectors(pb.clone().sub(pa).normalize(), knee.clone().sub(pa).normalize()), [c]);
  const pb2 = wp(b), pc2 = wp(c);
  rotKeep(b, _q.setFromUnitVectors(pc2.clone().sub(pb2).normalize(), t.clone().sub(pb2).normalize()), [c]);
}
// The lead knee sweeps out as the left foot swings under the hips.
// At the native drop's sixth key the knee pole crosses the shin. The
// calf rolls a half-turn around its length and the ankle undoes that
// twist, corkscrewing the leather and snapping between adjacent keys.
// Keep the ankle position, carry only the hinge motion at the knee,
// then soften deep ankle flexion towards this rig's own rest angle.
function foldLeadingFoot(S, rest) {
  const { B } = S, calf = B.calf_l.quaternion, foot = B.foot_l;
  const shin = _v.copy(foot.position).normalize();
  const twist = calf.x * shin.x + calf.y * shin.y + calf.z * shin.z;
  if (Math.abs(twist) > .25) {
    const hinge = _q.setFromUnitVectors(shin, _w.copy(shin).applyQuaternion(calf));
    foot.quaternion.premultiply(_q2.copy(hinge).invert().multiply(calf));
    calf.copy(hinge);
  }
  const angle = rest.angleTo(foot.quaternion);
  if (angle <= .40) return;
  // Ease into a 32 degree cone. Let contact IK have the last few
  // degrees as necessary to clear the ground in the corrected pose.
  const limit = .40 + .16 * Math.tanh((angle - .40) / .16);
  foot.quaternion.slerp(rest, 1 - limit / angle);
  B.calf_l.updateMatrixWorld(true);
  const dy = CLEAR + .003 - minOf(S, S.reg.leg_l);
  if (dy > 0) ankleBy(B, 'l', dy);
}

/** Two-bone IK: move the wrist of side s by dy (world up) keeping the elbow's bend plane and the hand's world rotation. */
function wristBy(B, s, dy) {
  const a = B['upperarm_' + s], b = B['lowerarm_' + s], c = B['hand_' + s];
  const pa = wp(a), pb = wp(b), pc = wp(c), t = pc.clone().add(_v.set(0, dy, 0));
  const l1 = pb.distanceTo(pa), l2 = pc.distanceTo(pb), D = THREE.MathUtils.clamp(t.distanceTo(pa), Math.abs(l1 - l2) + 1e-3, l1 + l2 - 1e-3);
  const n = pb.clone().sub(pa).cross(pc.clone().sub(pb)); if (n.lengthSq() < 1e-10) n.set(0, 1, 0); n.normalize();
  const u = t.clone().sub(pa).normalize(), cosA = (l1 * l1 + D * D - l2 * l2) / (2 * l1 * D), sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  const k0 = pb.clone().sub(pa); k0.addScaledVector(u, -k0.dot(u));
  const side = new THREE.Vector3().crossVectors(n, u).normalize(); if (side.dot(k0) < 0) side.negate();
  const el = pa.clone().addScaledVector(u, l1 * cosA).addScaledVector(side, l1 * sinA);
  rotKeep(a, _q.setFromUnitVectors(pb.clone().sub(pa).normalize(), el.clone().sub(pa).normalize()), [c]);
  const pb2 = wp(b), pc2 = wp(c);
  rotKeep(b, _q.setFromUnitVectors(pc2.clone().sub(pb2).normalize(), t.clone().sub(pb2).normalize()), [c]);
}
/** Hand plant weight (0..1) of side s at clip fraction u: meta.contacts.hd = per-frame digit pairs '99 50 00 ...'. */
const handW = (meta, u, s) => {
  const c = meta.contacts && meta.contacts.hd; if (!c) return 0;
  const fr = c.split(' '), f = fr[Math.min(fr.length - 1, Math.round(u * (fr.length - 1)))];
  return (+f[s === 'l' ? 0 : 1] || 0) / 9;
};
const planted = (meta, key, u, s) => {
  const c = meta.contacts && meta.contacts[key]; if (!c) return true;
  const fr = c.split(' '); const f = fr[Math.min(fr.length - 1, Math.round(u * (fr.length - 1)))];
  return f[s === 'l' ? 0 : 1] === '1';
};

/** Put the elbow of side s on world point T: scapula (clavicle) slides the shoulder to upper-arm length, the upper arm
 *  aims at T, the forearm (and the hand / weapon it carries) keeps its world rotation. A residual reach is taken by
 *  lifting the elbow <= 2.5 cm rather than sliding it. */
function pinElbow(B, s, T) {
  const ua = B['upperarm_' + s], la = B['lowerarm_' + s], cl = B['clavicle_' + s];
  const L = wp(la).distanceTo(wp(ua));
  for (let it = 0; cl && it < 4; it++) {
    const Sp = wp(ua), d = T.clone().sub(Sp), err = d.length() - L;
    if (Math.abs(err) < 0.002) break;
    const h = d.setY(0); if (h.lengthSq() < 1e-8) break;   // slide the shoulder along the ground plane only (never prop it up)
    const C = wp(cl), a = Sp.clone().sub(C), b = Sp.clone().addScaledVector(h.normalize(), THREE.MathUtils.clamp(err, -0.025, 0.025)).sub(C);
    rotKeep(cl, _q.setFromUnitVectors(a.normalize(), b.normalize()), [la]);
  }
  const Sp = wp(ua), hz = Math.hypot(T.x - Sp.x, T.z - Sp.z);
  if (T.distanceTo(Sp) > L + 0.002 && hz < L) T = T.clone().setY(Math.min(T.y + 0.025, Math.max(T.y, Sp.y - Math.sqrt(L * L - hz * hz))));
  rotKeep(ua, _q.setFromUnitVectors(wp(la).sub(Sp).normalize(), T.clone().sub(Sp).normalize()), [la]);
}

/** Elbow pin pass of fitProneClip (see step 4 there). vr: root travel per clip second (m). */
function pinElbows(S, clip, meta, times, EL, load, save, vr) {
  const n = times.length, loop = meta.loop !== false, N = loop ? n - 1 : n, dur = clip.duration;
  const dl = { l: new Array(N).fill(null), r: new Array(N).fill(null) };
  for (const s of ['l', 'r']) {
    const pl = Array.from({ length: N }, (_, f) => planted(meta, 'el', times[f] / dur, s));
    if (!pl.some(Boolean)) continue;
    const runs = [];
    if (pl.every(Boolean)) runs.push(Array.from({ length: N }, (_, f) => f));
    else {
      const st0 = pl.findIndex((p, f) => p && !pl[(f - 1 + N) % N] && (loop || f > 0)) ;
      for (let k = 0, f = st0 < 0 ? 0 : st0, run = null; k < N; k++, f = (f + 1) % N) {
        if (!loop && f === 0 && k > 0) run = null;
        if (pl[f]) { if (!run) runs.push(run = []); run.push(f); } else run = null;
      }
    }
    for (const run of runs) {
      let wrap = 0, prev = -1; const ut = run.map((f) => { if (f < prev) wrap += dur; prev = f; return times[f] + wrap; });
      const c = new THREE.Vector3();
      run.forEach((f, i) => c.add(EL[s][f].clone().setZ(EL[s][f].z + vr * ut[i])));
      c.multiplyScalar(1 / run.length);
      run.forEach((f, i) => { dl[s][f] = new THREE.Vector3(c.x - EL[s][f].x, 0, c.z - vr * ut[i] - EL[s][f].z); });
    }
    // reach frames: ease from the end of one plant's correction to the start of the next
    const P0 = dl[s].slice();                                   // planted corrections only (the search must not see eased frames)
    for (let f = 0; f < N; f++) {
      if (P0[f]) continue;
      let a = f, b = f, ka = 0, kb = 0;
      while (!P0[a] && ka < N) { a = loop ? (a - 1 + N) % N : a - 1; ka++; if (a < 0) break; }
      while (!P0[b] && kb < N) { b = loop ? (b + 1) % N : b + 1; kb++; if (b >= N) break; }
      const A = a >= 0 && P0[a], Bv = b < N && P0[b];
      const u = ka / (ka + kb), e = u * u * (3 - 2 * u);
      dl[s][f] = A && Bv ? A.clone().lerp(Bv, e) : (A || Bv || new THREE.Vector3()).clone();
    }
  }
  for (let f = 0; f < n; f++) {
    const fi = loop && f === n - 1 ? 0 : f, D = { l: dl.l[fi], r: dl.r[fi] };
    if (!(D.l && D.l.lengthSq() > 4e-6) && !(D.r && D.r.lengthSq() > 4e-6)) continue;
    load(f);
    for (const s of ['l', 'r']) if (D[s] && D[s].lengthSq() > 4e-6) pinElbow(S.B, s, wp(S.B['lowerarm_' + s]).add(D[s]));
    S.root.updateMatrixWorld(true);
    save(f);
  }
}

/**
 * Fit a prone clip (already adapted to this template) to the character's body. Returns a new clip (same name).
 * @param {{gltf:object}} tpl character template @param {THREE.AnimationClip} clip @param {object} meta clip meta
 */
export function fitProneClip(tpl, clip, meta = {}, ratio = 1) {
  const S = scratch(tpl); if (!S.mesh) return clip;
  const { root, B } = S;
  // evaluate the tracks directly (an AnimationMixer skips writing values that did not change, so the offsets written
  // below would accumulate on constant tracks)
  const ev = [];
  for (const t of clip.tracks) {
    const i = t.name.lastIndexOf('.'), b = B[t.name.slice(0, i)], prop = t.name.slice(i + 1);
    if (b && (prop === 'quaternion' || prop === 'position')) ev.push({ b, prop, it: t.createInterpolant() });
  }
  const n = Math.max(2, Math.min(64, Math.round(clip.duration * (clip.duration > 2 ? 6 : 30)) + 1));   // long holds breathe slowly
  const times = new Float32Array(n); for (let f = 0; f < n; f++) times[f] = (f / (n - 1)) * clip.duration;
  const poseAt = (t) => {
    for (const e of ev) { const v = e.it.evaluate(Math.min(t, clip.duration)); e.b[e.prop].fromArray(v); }
    root.updateMatrixWorld(true);
  };
  // pass 1: trunk offset per frame, smoothed (3-tap) so the body never pops
  const d = new Float32Array(n);
  // transitions (go_prone / get_up) blend standing and prone frames: the fit fades in as a part nears the ground
  const tr = !!meta.transition, near = (m, lo, hi) => (tr ? THREE.MathUtils.clamp((hi - m) / (hi - lo), 0, 1) : 1);
  for (let f = 0; f < n; f++) {
    poseAt(times[f]); const m = minOf(S, S.reg.trunk); d[f] = THREE.MathUtils.clamp((tr ? CLEAR : (tpl.proneTrunkClear ?? TRUNK_CLEAR)) - m, -0.1, 0.14) * near(m, 0.06, 0.16);
    // transitions (go_prone / get_up): this body's longer shins / thighs must not put a knee through the ground while
    // it drops to (or rises from) its knees - lift the whole body over its lowest knee / shin (review: knee 10-14 cm
    // under). Boots and forearms are fitted per limb below (a toe in the snow must not float the whole body)
    // The knees win over the trunk: a greatcoat hem or a pack touching the ground while he kneels must not float the
    // knees (trunk lift <= 2 cm above a kneeling knee), and the trunk never pushes a knee into the ground.
    if (tr) { let lo = 9; for (const k of ['kn_l', 'kn_r']) lo = Math.min(lo, minOf(S, S.reg[k])); d[f] = Math.max(-lo, CLEAR - lo, Math.min(d[f], lo - CLEAR + 0.02)); }
  }
  const ds = d.map((_, f) => { const sm = (d[Math.max(0, f - 1)] + 2 * d[f] + d[Math.min(n - 1, f + 1)]) / 4; return tr ? Math.max(sm, d[f]) : sm; });
  const ARM = ['clavicle_l', 'upperarm_l', 'lowerarm_l', 'clavicle_r', 'upperarm_r', 'lowerarm_r'], LEG = ['thigh_l', 'calf_l', 'foot_l', 'thigh_r', 'calf_r', 'foot_r'];
  // transitions with planted hands (get_up / go_prone push-up): this body's trunk bends forward over the hips and the
  // arms reach so the palms stay on the ground (longer legs lift the shoulders; the authored UAL arms fall short)
  const HANDS = tr && !!(meta.contacts && meta.contacts.hd), HST = { pitch: 0, gap: 0 };
  const names = [...(HANDS ? ['spine_01'] : []), ...ARM, ...LEG].filter((k) => B[k]), EL = { l: [], r: [] }, Q = Object.fromEntries(names.map((k) => [k, new Float32Array(n * 4)])), P = new Float32Array(n * 3);
  const pace = HANDS && B.Head && (clip.name === 'get_up' || clip.name === 'go_prone');
  const focus = pace ? [B.Head, B.pelvis, B.hand_l, B.hand_r, B.ball_l, B.ball_r] : null;
  const travel = pace ? [] : null;
  const ankle = pace && tpl.gltf.scene.getObjectByName('foot_l')?.quaternion;
  const par = B.pelvis.parent;
  for (let f = 0; f < n; f++) {
    poseAt(times[f]);
    const u = times[f] / clip.duration;
    // 1. trunk: world-up offset converted into the pelvis parent's space
    const p = wp(B.pelvis); p.y += ds[f]; B.pelvis.position.copy(par.worldToLocal(p)); root.updateMatrixWorld(true);
    // 2. elbows / forearms
    for (const s of ['l', 'r']) for (let it = 0; it < 3; it++) {
      const want = CLEAR + (planted(meta, 'el', u, s) ? 0 : SKIM), m = minOf(S, S.reg['fa_' + s]);
      const dy = THREE.MathUtils.clamp(want - m, -0.12, 0.12) * near(m, 0.05, 0.12);
      if (Math.abs(dy) < 0.002) break;
      elbowBy(B, s, dy); root.updateMatrixWorld(true);
    }
    // 3. legs: lowest leg / boot vertex onto the ground
    for (const s of ['l', 'r']) for (let it = 0; it < 2; it++) {
      const m = minOf(S, S.reg['leg_' + s]), dy = THREE.MathUtils.clamp(CLEAR - m, -0.08, 0.12) * near(m, 0.03, 0.09);
      if (Math.abs(dy) < 0.002) break;
      ankleBy(B, s, dy); root.updateMatrixWorld(true);
    }
    // 4h. planted hands (transitions): pitch the trunk forward (<= 25 deg) to bring the higher palm down, then each arm
    //     reaches (two-bone IK, hand keeps its world rotation) so its palm touches the ground
    if (HANDS) {
      const w = { l: handW(meta, u, 'l'), r: handW(meta, u, 'r') };
      if (w.l > 0 || w.r > 0) {
        const gap = (s) => minOf(S, S.reg['hd_' + s]) - CLEAR;
        let pitch = 0;
        for (let it = 0; it < 4; it++) {
          const g = Math.max(w.l * gap('l'), w.r * gap('r'));
          // never into the ground: the chest / head keep CLEAR (a flat body only reaches with its arms)
          if (g < 0.004 || minOf(S, S.reg.trunk) < CLEAR + 0.03) break;
          const sp = wp(B.spine_01), sh = wp(B.upperarm_l).lerp(wp(B.upperarm_r), 0.5), r = Math.max(0.2, Math.hypot(sh.y - sp.y, sh.z - sp.z));
          const a = Math.min(25 * Math.PI / 180 - pitch, g / r);
          if (a <= 1e-4) break;
          const ax = _w.set(sh.x - sp.x, 0, sh.z - sp.z); if (ax.lengthSq() < 1e-6) break;
          ax.normalize().set(ax.z, 0, -ax.x);   // up x forward: a positive turn about it lowers the shoulders
          rotKeep(B.spine_01, _q.setFromAxisAngle(ax, a), []); root.updateMatrixWorld(true);
          if (minOf(S, S.reg.trunk) < CLEAR) { rotKeep(B.spine_01, _q.setFromAxisAngle(ax, -a), []); root.updateMatrixWorld(true); break; }
          pitch += a;
        }
        for (const s of ['l', 'r']) for (let it = 0; w[s] > 0 && it < 3; it++) {
          const dy = THREE.MathUtils.clamp(-gap(s), -0.2, 0.08) * w[s];
          if (Math.abs(dy) < 0.003) break;
          wristBy(B, s, dy); root.updateMatrixWorld(true);
        }
        HST.pitch = Math.max(HST.pitch, pitch); HST.gap = Math.max(HST.gap, w.l * gap('l'), w.r * gap('r'));
      }
    }
    if (travel) {
      // Sample the original contacts first to preserve the clip clock.
      travel.push(focus.map(b => wp(b || B.Head)));
      if (ankle && f > 0 && f < n - 1) foldLeadingFoot(S, ankle);
      clearLeftKnee(tpl.info, B.upperarm_l, clip.name === 'go_prone', u);
    }
    for (const s of ['l', 'r']) EL[s].push(wp(B['lowerarm_' + s]));
    for (const k of names) B[k].quaternion.toArray(Q[k], f * 4);
    B.pelvis.position.toArray(P, f * 3);
  }
  // 4. planted elbows stay put in the world. The clip is authored on UAL; on this body (other arm / torso lengths, the
  //    trunk and forearm fits above) the planted elbow drifts 25-55 cm/s against the ground (review). Per planted run
  //    the elbow is pinned to its best-fit ground point (moving back at the root speed in clip space), reached by the
  //    scapula (clavicle) + upper-arm aim; the correction is eased across the reach frames in between.
  const fitted = (f) => {
    poseAt(times[f]);
    for (const k of names) B[k].quaternion.fromArray(Q[k], f * 4);
    B.pelvis.position.fromArray(P, f * 3); root.updateMatrixWorld(true);
  };
  if (meta.contacts && meta.contacts.el && !tr) pinElbows(S, clip, meta, times, EL, fitted,
    (f) => { for (const k of names) B[k].quaternion.toArray(Q[k], f * 4); }, meta.loco && meta.groundSpeed ? meta.groundSpeed * ratio : 0);
  if (clip.name === 'crawl_knife' && B.lowerarm_r && B.hand_r) {
    // The planted elbow is the pivot. Keep the fist and point outside
    // the jacket as the body advances past it on the return stroke.
    const up = new THREE.Vector3(0, 1, 0);
    for (let f = 0; f < n; ++f) {
      fitted(f);
      const reach = wp(B.hand_r).sub(wp(B.lowerarm_r));
      const yaw = Math.atan2(reach.x, reach.z);
      const keep = 0.14;
      rotKeep(B.lowerarm_r, _q.setFromAxisAngle(up, keep * Math.tanh(yaw / keep) - yaw), []);
      B.lowerarm_r.quaternion.toArray(Q.lowerarm_r, f * 4);
    }
  }
  const repl = new Set([...names.map((k) => k + '.quaternion'), 'pelvis.position']);
  const tracks = clip.tracks.filter((t) => !repl.has(t.name));
  tracks.push(new THREE.VectorKeyframeTrack('pelvis.position', times, P));
  for (const k of names) tracks.push(new THREE.QuaternionKeyframeTrack(k + '.quaternion', times, Q[k]));
  const out = new THREE.AnimationClip(clip.name, clip.duration, travel ? paceTransition(times, travel, tracks) : tracks);
  if (travel) fitSwing(S,travel,out.tracks);
  out.userData = { ...(clip.userData || {}), proneFit: { trunk: [Math.min(...d), Math.max(...d)].map((x) => +x.toFixed(3)),
    ...(HANDS ? { hands: { pitchDeg: +(HST.pitch * 180 / Math.PI).toFixed(1), gap: +HST.gap.toFixed(3) } } : null) } };
  return out;
}

// The planted-palm fit can release the spine in a single thirtieth of
// a second. Preserve the solved poses and the clip endpoints, but share
// the push-up time according to motion in the fitted skeleton. A foot
// can travel twice as far as the head during the same interval. Keep a
// 25 mm floor so small weight shifts do not get compressed to one tick.
function paceTransition(times, travel, tracks) {
  const first = 1, last = times.length-2, weights = [1, 1.25, .72, .72, .5, .5];
  if (last<=first) return tracks;
  const clock=times.slice();
  let distance=0;
  for (let i=first+1; i<=last; i++) {
    let length=0;
    for (const [j,scale] of weights.entries())
      length=Math.max(length,scale*travel[i][j].distanceTo(travel[i-1][j]));
    distance+=.025+length;
    clock[i]=distance;
  }
  for (let i=first+1; i<last; i++) clock[i]=times[first]+(times[last]-times[first])*clock[i]/distance;
  clock[last]=times[last];
  // Fitted tracks already have all frames, but authored rotation tracks
  // may omit redundant keys. Interpolate those before moving the knots.
  return tracks.map(t=>{
    if (t.times===times) { t.times=clock; return t; }
    const dim=t.getValueSize(), values=new Float32Array(dim*times.length), it=t.createInterpolant();
    for (let i=0;i<times.length;i++) values.set(it.evaluate(times[i]),dim*i);
    return new t.constructor(t.name,clock,values);
  });
}

// Catch the arc between keys when a leg swings under the body. Both
// endpoints can be above ground while the rotating shin carries the toe
// below it halfway through. Refit the shoe only on fast intervals, and
// keep the added keys local to its three leg tracks.
function fitSwing(S, travel, tracks) {
  const B = S.B, clock = tracks[0].times;
  const interp = tracks.filter(t=>t.name==='pelvis.position' || /^(pelvis|thigh|calf|foot|ball)(_[lr])?\.quaternion$/.test(t.name))
    .map(t=>({ out:B[t.name.split('.')[0]][t.name.split('.')[1]], it:t.createInterpolant()}));
  for (const [side,slot] of [['l',4],['r',5]]) {
    const joints = ['thigh_', 'calf_', 'foot_'].map(s=>s+side);
    const keys = joints.map(k=>tracks.find(t=>t.name===k+'.quaternion'));
    if (keys.some(k=>!k)) continue;
    const times = [], values = [[],[],[]];
    const add = f=>{
      times.push(clock[f]);
      for (let j=0;j<3;j++) {
        const q=keys[j].values, k=f*4;
        values[j].push(q[k],q[k+1],q[k+2],q[k+3]);
      }
    };
    add(0);
    for (let i=1;i<clock.length;i++) {
      const dist = travel[i][slot].distanceTo(travel[i-1][slot]);
      const slices=dist>.089 ? Math.ceil(dist/.058) : 1;
      for (let j=1;j<slices;j++) {
        const time=THREE.MathUtils.lerp(clock[i-1],clock[i],j/slices);
        for (const {out,it} of interp) out.fromArray(it.evaluate(time));
        S.root.updateMatrixWorld(true);
        const dy=CLEAR+.003-minOf(S,S.reg['leg_'+side]);
        if (dy<=0) continue;
        ankleBy(B,side,dy);
        times.push(time);
        for (let k=0;k<3;k++) B[joints[k]].quaternion.toArray(values[k],values[k].length);
      }
      add(i);
    }
    if (times.length===clock.length) continue;
    const knots = new Float32Array(times);
    for (let j=0;j<3;j++) {
      keys[j].values = new Float32Array(values[j]);
      keys[j].times = knots;
    }
  }
}
