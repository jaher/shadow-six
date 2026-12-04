#!/usr/bin/env node
// wristangles.mjs [lib=guest_anims] [limitDeg=60] - r19 (verify-r13 #1/#8: the left wrist folded on itself at die 0.9).
// For every clip of a shipped animation library, the hand's turn away from its rest pose relative to the forearm
// (the swing of the hand's long axis plus its twist, as one angle), max over the clip per side, and the times above
// the limit. A wrist turned past ~70 deg folds the skin of a linear-blend-skinned mesh onto itself.
import * as THREE from 'three';
import { loadLib } from './ual.mjs';
const [libName = 'guest_anims', lim = '60'] = process.argv.slice(2);
const LIMIT = +lim;
const L = await loadLib(libName);
const root = L.scene;
const bones = {}; root.traverse((o) => { if (o.isBone) bones[o.name] = o; });
const restQ = {}; for (const [n, b] of Object.entries(bones)) restQ[n] = b.quaternion.clone();
// the hand relative to the forearm, compared with the same relation at rest: q = (rest_rel)^-1 * rel
const relRest = {};
for (const s of ['l', 'r']) relRest[s] = restQ['hand_' + s].clone();   // hand's local quaternion IS the relation to its parent
const handAxis = {};
for (const s of ['l', 'r']) {   // the hand's long axis in its local frame (to the middle knuckle)
  root.updateMatrixWorld(true);
  const h = bones['hand_' + s], m = bones['middle_01_' + s];
  handAxis[s] = m.getWorldPosition(new THREE.Vector3()).sub(h.getWorldPosition(new THREE.Vector3())).applyQuaternion(h.getWorldQuaternion(new THREE.Quaternion()).invert()).normalize();
}
const rows = [];
for (const [name, clip] of L.clips) {
  const r = root.clone(true); const B = {}; r.traverse((o) => { if (o.isBone) B[o.name] = o; });
  const mixer = new THREE.AnimationMixer(r); mixer.clipAction(clip).play();
  const n = Math.max(2, Math.round(clip.duration * 30) + 1);
  const res = { l: { max: 0, at: 0, swing: 0, over: [] }, r: { max: 0, at: 0, swing: 0, over: [] } };
  for (let i = 0; i < n; i++) {
    const t = (i / (n - 1)) * clip.duration; mixer.setTime(t);
    for (const s of ['l', 'r']) {
      const q = relRest[s].clone().invert().multiply(B['hand_' + s].quaternion);
      const ang = THREE.MathUtils.radToDeg(2 * Math.acos(Math.min(1, Math.abs(q.w))));
      const ax = handAxis[s].clone().applyQuaternion(q);   // the long axis turned (swing only)
      const sw = THREE.MathUtils.radToDeg(Math.acos(Math.max(-1, Math.min(1, ax.dot(handAxis[s])))));
      const o = res[s];
      if (sw > o.swing) { o.swing = sw; o.at = t; o.max = ang; }
      if (sw > LIMIT) o.over.push(+t.toFixed(2));
    }
  }
  rows.push({ name, dur: +clip.duration.toFixed(2), l: res.l, r: res.r });
}
for (const r of rows) {
  const f = (o) => `${o.swing.toFixed(0).padStart(4)}° (tot ${o.max.toFixed(0).padStart(3)}) @${o.at.toFixed(2)}${o.over.length ? ` OVER ${o.over[0]}-${o.over[o.over.length - 1]} (${o.over.length})` : ''}`;
  console.log(`${r.name.padEnd(28)} ${String(r.dur).padStart(5)}s  L ${f(r.l).padEnd(44)} R ${f(r.r)}`);
}
