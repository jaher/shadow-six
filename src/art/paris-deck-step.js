/** Civilian walking and idle clips on the raised M15 bridge pavements. */
import { MathUtils, Quaternion, Vector3 } from 'three';
import { twoBoneIK } from './characters/pipeline/weapons.js';
import { BoneGuard } from './pose-blend.js';
import { bridgeLevel, walkRise } from './paris-bridges.js';

const soles = new WeakMap(), v = new Vector3(), local = new Vector3(), q = new Quaternion();
const feet = ['l', 'r'];
const ankle = { l: new Vector3(), r: new Vector3() }, shift = { l:0, r:0 }, low = { l:0, r:0 }, arc = { l:0, r:0 };

// Bind the sole once per shared outfit and LOD. Only shoes lie this
// close to ground in the standing bind pose. Keeping both edges avoids
// missing a glancing toe contact at the bevel of a raised paving stone.
function tread(mesh) {
  const g = mesh.geometry, p = g.attributes.position;
  let points = soles.get(g);
  if (points) return points;
  points = { l: [], r: [] };
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).applyMatrix4(mesh.bindMatrix);
    if (v.y > .04) continue;
    const sample = [];
    for (let j = 0; j < 4; j++) {
      const weight = g.attributes.skinWeight.getComponent(i, j);
      if (!weight) continue;
      const bone = g.attributes.skinIndex.getComponent(i, j);
      sample.push({ bone, weight, local: v.clone().applyMatrix4(mesh.skeleton.boneInverses[bone]) });
    }
    points[v.x > 0 ? 'l' : 'r'].push(sample);
  }
  soles.set(g, points);
  return points;
}

export function bridgeStep(w, br, walk) {
  const { h } = w, B = h.bones, mesh = h.parts[w.lod], samples = tread(mesh);
  const guard = w.stepGuard ??= new BoneGuard();
  for (const s of feet) {
    B['ball_leaf_' + s].updateWorldMatrix(true, false);
    ankle[s].setFromMatrixPosition(B['foot_' + s].matrixWorld);
    let dy = -Infinity, bottom = Infinity, free = -Infinity;
    for (const sample of samples[s]) {
      v.set(0, 0, 0);
      for (const part of sample) {
        local.copy(part.local).applyMatrix4(mesh.skeleton.bones[part.bone].matrixWorld);
        v.addScaledVector(local, part.weight);
      }
      const u = (v.x - br.x) * br.c + (v.z - br.z) * br.s;
      const side = Math.abs((v.z - br.z) * br.c - (v.x - br.x) * br.s);
      const edge = side - (br.hd - br.walk);
      // The flag edge stands 6 mm out from the lane with a 12 mm bevel.
      const level = bridgeLevel(br, u) - v.y, rise = walkRise(br, u);
      const kerb = edge < .006 ? 0 : rise + Math.min(0, edge - .018);
      dy = Math.max(dy, level + kerb);
      free = Math.max(free, level + rise * MathUtils.smoothstep(edge, -.16, .16));
      bottom = Math.min(bottom, v.y);
    }
    shift[s] = dy + .001;
    arc[s] = free - dy;
    low[s] = bottom;
  }

  let reach = Infinity;
  for (const s of feet) {
    const target = ankle[s], hip = v.setFromMatrixPosition(B['thigh_' + s].matrixWorld);
    const span = B['calf_' + s].position.length() + B['foot_' + s].position.length();
    const length = span * w.grp.scale.y - .002;
    // Carry the relative height of the free foot, including a blended
    // idle, without carrying over the source clip’s own ground offset.
    const swing = walk * Math.max(0, low[s] - Math.min(low.l, low.r) - .012);
    // The rising foot crosses the lip in an arc while the planted
    // shoe bears on the true edge of the kerb.
    shift[s] += Math.max(0, swing + arc[s] * MathUtils.smoothstep(swing, 0, .05));
    target.y += shift[s];
    const xz = (target.x - hip.x) ** 2 + (target.z - hip.z) ** 2;
    reach = Math.min(reach, target.y - hip.y + Math.sqrt(Math.max(0, length * length - xz)));
  }

  // When a path crosses the kerb, transfer weight continuously between
  // levels. Keep a little flex in the longer leg to reach the low stone.
  const x = w.grp.position.x - br.x, z = w.grp.position.z - br.z;
  const u = x * br.c + z * br.s, side = Math.abs(z * br.c - x * br.s);
  const f = MathUtils.smoothstep(side - (br.hd - br.walk), .10, .48);
  const body = bridgeLevel(br, u) + walkRise(br, u) * f;
  const dy = Math.min(reach, body - Math.min(low.l, low.r));
  const pelvis = B.pelvis;
  guard.touch(pelvis);
  v.set(0, dy / w.grp.scale.y, 0).applyQuaternion(pelvis.parent.getWorldQuaternion(q).invert());
  pelvis.position.add(v);
  for (const s of feet) {
    const thigh = B['thigh_' + s], calf = B['calf_' + s], foot = B['foot_' + s];
    guard.touch(thigh);
    guard.touch(calf);
    guard.touch(foot);
    twoBoneIK(thigh, calf, foot, ankle[s]);
  }
}
