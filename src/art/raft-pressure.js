// The seam and outer rail rise at different rates. Find the first
// finger to take the load using the very triangles being drawn. One
// local height buffer covers both hands. It exists only during inflation
// and recovery, independent of the boat's position or camera resolution.
import { Matrix4, MathUtils } from 'three';
import { visitSkin } from './characters/skin-min.js';

const pitch = 125,
  width = 124,
  length = 90;
const base = new Matrix4(),
  world = new Matrix4();
const tops = new Float32Array(width * length);
const sets = new WeakMap();
let samples = new Float32Array(0);

function mark(x, y, z, u, b, v, s, c, t) {
  const x0 = Math.max(0, Math.ceil(Math.min(x, u, s)));
  const x1 = Math.min(width - 1, Math.floor(Math.max(x, u, s)));
  if (x1 < x0) return;
  const z0 = Math.max(0, Math.ceil(Math.min(z, v, t)));
  const z1 = Math.min(length - 1, Math.floor(Math.max(z, v, t)));
  if (z1 < z0) return;
  u -= x;
  v -= z;
  s -= x;
  t -= z;
  const det = u * t - v * s;
  if (Math.abs(det) < 1e-6) return;
  for (let k = z0; k <= z1; k++) {
    for (let i = x0; i <= x1; i++) {
      const r = ((i - x) * t - (k - z) * s) / det;
      const h = ((k - z) * u - (i - x) * v) / det;
      if (r < -0.00001 || h < -0.00001 || r + h > 1.00001) continue;
      const idx = k * width + i;
      tops[idx] = Math.max(tops[idx], y + r * (b - y) + h * (c - y));
    }
  }
}

function stamp(mesh) {
  const p = mesh.geometry.attributes.position.array;
  const g = mesh.geometry.index?.array;
  const e = world.multiplyMatrices(base, mesh.matrixWorld).elements;
  if (samples.length < p.length) samples = new Float32Array(p.length);
  const a = samples;
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i],
      y = p[i + 1],
      z = p[i + 2];
    a[i] = e[0] * x + e[4] * y + e[8] * z + e[12];
    a[i + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
    a[i + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
  }
  const n = g ? g.length : p.length / 3;
  for (let i = 0; i < n; i += 3) {
    const j = g ? g[i] * 3 : i * 3,
      k = g ? g[i + 1] * 3 : j + 3,
      l = g ? g[i + 2] * 3 : j + 6;
    if (a[j + 2] >= length && a[k + 2] >= length && a[l + 2] >= length) continue;
    mark(a[j], a[j + 1], a[j + 2], a[k], a[k + 1], a[k + 2], a[l], a[l + 1], a[l + 2]);
  }
}

function clear(F, anchor, offset) {
  const { l, f } = F;
  base.set(
    pitch * l.x,
    0,
    pitch * l.z,
    width / 2 - pitch * l.dot(anchor),
    0,
    1,
    0,
    -anchor.y,
    pitch * f.x,
    0,
    pitch * f.z,
    offset - pitch * f.dot(anchor),
    0,
    0,
    0,
    1
  );
  tops.fill(-Infinity);
}

export function pressurePatch(hull, F, anchor) {
  clear(F, anchor, 24);
  for (const md of hull.meshes) {
    if (md.on && !md.later) stamp(md.mesh);
  }
}

// Use this second patch only for a step across the raft, when it
// is still inflated. Ignore the paddle crossing over the rowlock.
export function treadPatch(body, F, anchor) {
  clear(F, anchor, 36);
  body.updateWorldMatrix(true, true);
  body.traverseVisible((mesh) => {
    if (mesh.isMesh && (mesh.geometry.userData.raftSource || mesh.material.name?.startsWith('kit:canvas'))) stamp(mesh);
  });
}

export function soleClearance(mesh, list) {
  contact = -Infinity;
  visitSkin(mesh, base, list, sample);
  return contact;
}

let contact;
function sample(x, y, z) {
  const i = Math.floor(x),
    j = Math.floor(z);
  if (i < 0 || j < 0 || i >= width - 1 || j >= length - 1) return;
  const k = i + j * width;
  const a = tops[k],
    b = tops[k + 1],
    c = tops[k + width],
    d = tops[k + width + 1];
  if (a === -Infinity || b === -Infinity || c === -Infinity || d === -Infinity) return;
  const top = MathUtils.lerp(MathUtils.lerp(a, b, x - i), MathUtils.lerp(c, d, x - i), z - j);
  contact = Math.max(contact, top - y);
}

export function pressureLift(mesh, s, weight) {
  if (!mesh?.isSkinnedMesh) return 0;
  let list = sets.get(mesh.geometry);
  if (!list) {
    const map = mesh.skeleton.bones.map((b) => /^(?:hand|index|middle|ring|pinky|thumb)_.*([lr])$/.exec(b.name)?.[1]);
    list = { l: [], r: [] };
    const index = mesh.geometry.attributes.skinIndex;
    for (let i = 0; i < index.count; i++) {
      const side = map[index.getX(i)];
      if (side) list[side].push(i);
    }
    sets.set(mesh.geometry, list);
  }
  contact = -Infinity;
  visitSkin(mesh, base, list[s], sample);
  if (!Number.isFinite(contact)) return 0;
  return MathUtils.clamp(contact + 0.002, -0.044 * weight, 0.054);
}
