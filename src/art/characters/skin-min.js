/**
 * Fast lowest-point query for skinned meshes (ground curves / clip grounding).
 *
 * Same maths as THREE.SkinnedMesh.getVertexPosition + applyMatrix4(matrixWorld), but only the world Y is needed, so
 * per pose each bone reduces to one 4-float row: row1(mesh.matrixWorld · bindMatrixInverse · bone.matrixWorld ·
 * boneInverse); each vertex is then Σ w · (row · bindMatrix·p). Bind-space positions, indices and weights are unpacked
 * once per geometry (handles quantized / interleaved attributes). ~15× faster than the generic per-vertex path, which
 * cost 12–19 ms per clip and caused 30–80 ms hitches when a squad switched to a new clip (die, run, aim) in combat.
 * Meshes with morph targets fall back to the generic path.
 */
import * as THREE from 'three';

const _m = new THREE.Matrix4(), _pre = new THREE.Matrix4(), _v = new THREE.Vector3();

// Compact queries own an immutable list of vertex indices (e.g. the tips of the
// fingers). Only unpack those weights. Keep the normal shared path for whole bodies.
const samples = new WeakMap();
function unpack(mesh, list = null) {
  const g = mesh.geometry;
  const bm = mesh.bindMatrix.elements;
  const cache = list ? samples.get(list) : g.userData._s6skin;
  if (cache && (!list || cache.source === g) && cache.bm === bm.join()) return cache;
  const P = g.attributes.position, SI = g.attributes.skinIndex, SW = g.attributes.skinWeight, n = list ? list.length : P.count;
  const pos = new Float32Array(n * 4), idx = new Uint16Array(n * 4), wt = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const j = list ? list[i] : i;
    const x = P.getX(j), y = P.getY(j), z = P.getZ(j);
    pos[i * 4] = bm[0] * x + bm[4] * y + bm[8] * z + bm[12];
    pos[i * 4 + 1] = bm[1] * x + bm[5] * y + bm[9] * z + bm[13];
    pos[i * 4 + 2] = bm[2] * x + bm[6] * y + bm[10] * z + bm[14];
    pos[i * 4 + 3] = bm[3] * x + bm[7] * y + bm[11] * z + bm[15];
    for (let k = 0; k < 4; k++) { idx[i * 4 + k] = SI.getComponent(j, k); wt[i * 4 + k] = SW.getComponent(j, k); }
  }
  const data = { bm: bm.join(), pos, idx, wt, n };
  if (list) samples.set(list, { ...data, source: g });
  else g.userData._s6skin = data;
  return data;
}

/**
 * Lowest Y in world or in the supplied world-to-local frame (call after updateMatrixWorld).
 * @param {THREE.SkinnedMesh} mesh
 * @param {{stride?: number, list?: ArrayLike<number>|null, frame?:THREE.Matrix4|null, compact?:boolean}} [o] every `stride`-th vertex, or only the indices in `list`. Compact requires a persistent, immutable index list.
 */
export function skinnedMinY(mesh, { stride = 1, list = null, frame = null, compact = false } = {}) {
  if (!mesh.isSkinnedMesh || mesh.geometry.morphAttributes?.position?.length) return genericMinY(mesh, stride, list, frame);
  const S = unpack(mesh, compact ? list : null), bones = mesh.skeleton.bones, inv = mesh.skeleton.boneInverses, nb = bones.length;
  const rows = mesh._s6rows && mesh._s6rows.length === nb * 4 ? mesh._s6rows : (mesh._s6rows = new Float32Array(nb * 4));
  _pre.multiplyMatrices(mesh.matrixWorld, mesh.bindMatrixInverse);
  if (frame) _pre.premultiply(frame);
  for (let b = 0; b < nb; b++) {
    _m.multiplyMatrices(_pre, bones[b] ? bones[b].matrixWorld : _m.identity()).multiply(inv[b]);
    const e = _m.elements; rows[b * 4] = e[1]; rows[b * 4 + 1] = e[5]; rows[b * 4 + 2] = e[9]; rows[b * 4 + 3] = e[13];
  }
  const { pos, idx, wt } = S;
  let mn = Infinity;
  const one = (i) => {
    const o = i * 4, x = pos[o], y = pos[o + 1], z = pos[o + 2], w = pos[o + 3];
    let s = 0;
    for (let k = 0; k < 4; k++) {
      const ww = wt[o + k]; if (ww === 0) continue;
      const r = idx[o + k] * 4;
      s += ww * (rows[r] * x + rows[r + 1] * y + rows[r + 2] * z + rows[r + 3] * w);
    }
    if (s < mn) mn = s;
  };
  if (list && !compact) for (let j = 0; j < list.length; j++) one(list[j]);
  else for (let i = 0; i < S.n; i += (list ? 1 : stride)) one(i);
  return mn;
}

function genericMinY(mesh, stride, list, frame) {
  let mn = Infinity;
  const one = (i) => { mesh.getVertexPosition(i, _v); _v.applyMatrix4(mesh.matrixWorld); if (frame) _v.applyMatrix4(frame); if (_v.y < mn) mn = _v.y; };
  if (list) for (let j = 0; j < list.length; j++) one(list[j]);
  else for (let i = 0, n = mesh.geometry.attributes.position.count; i < n; i += stride) one(i);
  return mn;
}

// Visit posed points in a world-to-local frame, using the same samples as the
// floor solver. Pass null for the entire mesh, or a stable list for a small
// patch. Avoid per-vertex matrix multiplies and point allocations.
const skinRows = new WeakMap(), local = new THREE.Matrix4();
export function visitSkin(mesh, frame, list, visit) {
  const g = mesh.geometry;
  local.multiplyMatrices(frame, mesh.matrixWorld);
  if (!mesh.isSkinnedMesh || g.morphAttributes?.position?.length) {
    const n = list ? list.length : g.attributes.position.count;
    for (let j = 0; j < n; ++j) {
      mesh.getVertexPosition(list ? list[j] : j, _v).applyMatrix4(local);
      visit(_v.x, _v.y, _v.z);
    }
    return;
  }
  const { pos, idx, wt, n } = unpack(mesh, list);
  local.multiply(mesh.bindMatrixInverse);
  const { bones, boneInverses } = mesh.skeleton;
  let rows = skinRows.get(mesh.skeleton);
  if (!rows || rows.length !== bones.length * 16)
    skinRows.set(mesh.skeleton, rows = new Float32Array(bones.length * 16));
  for (let b = 0; b < bones.length; b++) {
    _m.multiplyMatrices(local, bones[b].matrixWorld).multiply(boneInverses[b]);
    _m.toArray(rows, 16 * b);
  }
  for (let i = 0; i < n * 4; i += 4) {
    const x = pos[i], y = pos[i + 1], z = pos[i + 2], w = pos[i + 3];
    let u = 0, v = 0, d = 0;
    for (let j = i; j < i + 4; j++) {
      const a = wt[j];
      if (!a) continue;
      const b = idx[j] * 16;
      u += a * (rows[b] * x + rows[b + 4] * y + rows[b + 8] * z + rows[b + 12] * w);
      v += a * (rows[b + 1] * x + rows[b + 5] * y + rows[b + 9] * z + rows[b + 13] * w);
      d += a * (rows[b + 2] * x + rows[b + 6] * y + rows[b + 10] * z + rows[b + 14] * w);
    }
    visit(u, v, d);
  }
}
