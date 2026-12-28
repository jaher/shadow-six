// View-only. The bullet and gameplay still use the original endpoint.
import { Matrix4, Vector3 } from 'three';

const axis = new Vector3(), side = new Vector3(), up = new Vector3();
const shot = new Matrix4(), transform = new Matrix4(), bones = [];
let points = new Float32Array(0);

/** First surface met at visual impact on a held pose. Include the
 * displayed garment, headgear and kit, even if the detailed body
 * replaces the base geometry during the tracking shot. */
export function roundStrike(model, point, direction, allowGraze = false) {
  const h = model?.real?.inner;
  if (!h?.object?.traverseVisible || !h.parts || !point || !direction) return null;
  axis.copy(direction);
  if (axis.lengthSq() < 1e-10) return null;
  axis.normalize();
  side.set(0, 1, 0);
  if (Math.abs(axis.y) > .99) side.set(1, 0, 0);
  side.cross(axis).normalize();
  up.crossVectors(axis, side);
  shot.makeBasis(side, up, axis).transpose().setPosition(-side.dot(point), -up.dot(point), -axis.dot(point));

  const hit = { d: Infinity, body: Infinity, normal: new Vector3() };
  h.object.traverseVisible(mesh => {
    if (!mesh.isMesh || mesh.isInstancedMesh || mesh.material?.visible === false) return;
    const p = mesh.geometry?.attributes?.position;
    if (!p || !p.count || p.count > 65536 || p.itemSize !== 3 || p.normalized || p.isInterleavedBufferAttribute) return;
    if (points.length < 3 * p.count) points = new Float32Array(3 * p.count);
    transform.multiplyMatrices(shot, mesh.matrixWorld);
    if (mesh.isSkinnedMesh) {
      if (!projectSkin(mesh, p)) return;
    } else projectRigid(p);
    const helmet = mesh === h.parts.headgear;
    const metal = helmet ? h.info?.headgear?.type === 'm35' :
      mesh === h.weapon || /^weapon_|^Pack (mess_tin|shovel)/.test(mesh.name);
    const body = !helmet && mesh.isSkinnedMesh;
    // The middle and distant meshes fold the issued helmet into
    // the body draw. Its W mask is the same one used by squadMaterial.
    const packed = (mesh === h.parts.LOD1 || mesh === h.parts.LOD2) && h._rt?.issued
      ? mesh.geometry.attributes._mask : null;
    intersect(hit, mesh.geometry.index, p.count, metal, body, packed, h.info?.headgear?.type === 'm35');
    if (allowGraze && body && hit.d === Infinity) {
      // A leaning or crouched torso can just clear the fixed-height
      // gameplay ray. Dust the nearest visible cloth within a handspan.
      for (let i = 0; i < 3 * p.count; i += 3) {
        const x = points[i], y = points[i + 1], z = points[i + 2];
        const d = x * x + y * y;
        if (Math.abs(z) > .45 || d >= .08 * .08 || d >= (hit.near ?? Infinity)) continue;
        hit.near = d;
        hit.x = x;
        hit.y = y;
        hit.z = z;
      }
    }
  });
  if (!Number.isFinite(hit.d)) {
    if (hit.near == null) return null;
    const p = new Vector3().copy(point).addScaledVector(axis, hit.z)
      .addScaledVector(side, hit.x).addScaledVector(up, hit.y);
    return { point: p, body: p, metal: false, normal: axis.clone().negate(), offset: Math.sqrt(hit.near) };
  }
  const at = d => new Vector3().copy(point).addScaledVector(axis, d);
  return {
    point: at(hit.d), body: Number.isFinite(hit.body) ? at(hit.body) : null,
    metal: hit.metal, normal: hit.normal,
  };
}

/** A partial rig, an empty trajectory, or a clear shot uses the original
 * gameplay point. Nothing in the scene, input ray or damage is changed. */
export function roundSurface(model, point, direction) {
  return roundStrike(model, point, direction)?.point ?? point;
}

function projectRigid(position) {
  const p = position.array, m = transform.elements;
  for (let i = 0; i < position.count * 3; i += 3) {
    const x = p[i], y = p[i + 1], z = p[i + 2];
    points[i] = m[0] * x + m[4] * y + m[8] * z + m[12];
    points[i + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
    points[i + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
  }
}

function projectSkin(mesh, position) {
  const sk = mesh.skeleton;
  if (!sk?.bones?.length || !sk.boneInverses) return false;
  const { skinIndex, skinWeight } = mesh.geometry.attributes;
  if (skinIndex?.itemSize !== 4 || skinWeight?.itemSize !== 4 ||
      skinIndex.isInterleavedBufferAttribute || skinWeight.isInterleavedBufferAttribute) return false;

  // Project the bones once. Each vertex has up to four influences and
  // either floating point or packed normalized glTF weights.
  transform.multiply(mesh.bindMatrixInverse);
  for (let i = 0; i < sk.bones.length; ++i) {
    if (!sk.bones[i] || !sk.boneInverses[i]) return false;
    (bones[i] ||= new Matrix4()).copy(transform).multiply(sk.bones[i].matrixWorld)
      .multiply(sk.boneInverses[i]).multiply(mesh.bindMatrix);
  }
  const pos = position.array, joints = skinIndex.array, weights = skinWeight.array;
  const scale = skinWeight.normalized ? 1 / (2 ** (8 * weights.BYTES_PER_ELEMENT) - 1) : 1;
  for (let i = 0; i < position.count; ++i) {
    const x = pos[3 * i], y = pos[3 * i + 1], z = pos[3 * i + 2];
    let dx = 0, dy = 0, dz = 0;
    for (let j = 0; j < 4; ++j) {
      const w = weights[i * 4 + j] * scale;
      if (!w) continue;
      const bone = joints[i * 4 + j];
      if (bone >= sk.bones.length) return false;
      const m = bones[bone].elements;
      dx += w * (m[0] * x + m[4] * y + m[8] * z + m[12]);
      dy += w * (m[1] * x + m[5] * y + m[9] * z + m[13]);
      dz += w * (m[2] * x + m[6] * y + m[10] * z + m[14]);
    }
    points[i * 3] = dx;
    points[i * 3 + 1] = dy;
    points[i * 3 + 2] = dz;
  }
  return true;
}

function intersect(hit, index, n, metal, body, packed, steel) {
  // Signed subtriangle areas about the origin give barycentric weights.
  // The entry surface winds against the ray.
  const v = points, triangles = index?.array, count = index?.count ?? n;
  for (let i = 0; i < count; i += 3) {
    const a = 3 * (triangles ? triangles[i] : i);
    const b = 3 * (triangles ? triangles[i + 1] : i + 1);
    const c = 3 * (triangles ? triangles[i + 2] : i + 2);
    const wa = v[b] * v[c + 1] - v[b + 1] * v[c];
    if (wa > 0) continue;
    const wb = v[c] * v[a + 1] - v[c + 1] * v[a];
    if (wb > 0) continue;
    const wc = v[a] * v[b + 1] - v[a + 1] * v[b];
    const sum = wa + wb + wc;
    if (wc > 0 || sum > -1e-10) continue;
    const z = (wa * v[a + 2] + wb * v[b + 2] + wc * v[c + 2]) / sum;
    if (z < -1.05 || z > 1.05) continue;
    const shell = packed && packed.getW(a / 3) > .5;
    if (body && !shell && z < hit.body) hit.body = z;
    if (z >= hit.d) continue;
    hit.d = z;
    hit.metal = shell ? steel : metal;
    const ex = v[b] - v[a], ey = v[b + 1] - v[a + 1], ez = v[b + 2] - v[a + 2];
    const fx = v[c] - v[a], fy = v[c + 1] - v[a + 1], fz = v[c + 2] - v[a + 2];
    hit.normal.copy(axis).multiplyScalar(sum)
      .addScaledVector(side, ey * fz - ez * fy).addScaledVector(up, ez * fx - ex * fz).normalize();
  }
}
