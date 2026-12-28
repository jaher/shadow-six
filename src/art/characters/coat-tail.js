// The source coats have separate outward and inward faces four millimetres
// apart. The close cloth displacement pushes them in opposite directions.
// Keep the authored outside and let its existing two-sided wool render the
// inner face. Do this on the shared template, before creating any instances.
import { BufferAttribute, DoubleSide, InterleavedBuffer, InterleavedBufferAttribute, MathUtils, Vector3 } from 'three';
import { skinIslands } from '../body-kit.js';

const fitted = new WeakSet();
const { hypot, sin, cos, atan2 } = Math;
const { smoothstep } = MathUtils;
const tuckHeight = .031;

function shells(g) {
  const { position: p, normal: n } = g.attributes;
  const roots = skinIslands(g), pieces = new Map();
  for (let i = 0; i < roots.length; i++) {
    const k = roots[i];
    if (!pieces.has(k)) pieces.set(k, { low: 2, high: 0, left: 0, right: 0, facing: 0, count: 0, start: i, end: i });
    const c = pieces.get(k), x = p.getX(i), y = p.getY(i);
    c.low = Math.min(c.low, y); c.high = Math.max(c.high, y);
    c.left = Math.min(c.left, x); c.right = Math.max(c.right, x);
    c.facing += n.getX(i) * x + n.getZ(i) * (p.getZ(i) - .032);
    c.count++; c.end = i;
  }
  // Only a wrap from waist to hem crosses both hips with a consistent
  // outward (shell) or inward (liner) facing. Trousers wrap each leg.
  const wraps = [...pieces.values()].filter(c =>
    c.low < .72 && c.high > .75 && c.high < 1 && c.left < -.18 && c.right > .18 &&
    c.end - c.start + 1 === c.count && Math.abs(c.facing) > .115 * c.count);
  const outer = wraps.find(c => c.facing > 0), inner = wraps.find(c => c.facing < 0);
  if (outer && inner && Math.abs(outer.low - inner.low) < .01 && Math.abs(outer.high - inner.high) < .01) return { outer, inner };
}

function drape(g, outer, short) {
  const { position, normal } = g.attributes;
  const height = outer.high - outer.low, factor = short ? .42 : 1;
  const p = new Vector3(), n = new Vector3(), tangent = new Vector3(), slope = new Vector3();
  function tailor(v) {
    const t = (v.y - outer.low) / height;
    const angle = atan2(v.x * .72, v.z - .032);
    const x = sin(angle), z = cos(angle);
    const tuck = smoothstep(t, .81, 1);
    // The vent opens into long, shallow folds below the belt. Keep
    // the bottom edge above the lowest point used by the ground fit.
    const wave = 7 * angle + .42 * sin(3 * angle + 2 * t);
    const pleat = (.006 * sin(wave) + .003 * sin(4 * angle - 2.1 * t)) * (1 - tuck);
    const hem = (1 - t) * (1 - t);
    const waist = (.027 + .016 * z * z) * tuck;
    v.x += x * (factor * (pleat - .014 * hem) - waist);
    v.z += z * (factor * (pleat - .011 * hem) - waist);
    v.y += tuckHeight * tuck + factor * hem * (.006 + .004 * sin(4 * angle) + .002 * cos(7 * angle));
    return v;
  }
  for (let i = outer.start; i <= outer.end; ++i) {
    p.fromBufferAttribute(position, i);
    n.fromBufferAttribute(normal, i);
    tangent.set(n.z, 0, -n.x).normalize();
    slope.crossVectors(n, tangent);
    tailor(tangent.multiplyScalar(.0005).add(p));
    tailor(slope.multiplyScalar(.0005).add(p));
    tailor(p);
    n.crossVectors(tangent.sub(p), slope.sub(p)).normalize();
    normal.setXYZ(i, n.x, n.y, n.z);
    position.setXYZ(i, p.x, p.y, p.z);
  }
}

// The old waist weight reached down to the hem. Keep the waistband on
// the pelvis and let the cloth below it bend with the thigh and shin.
// A little pull from the other thigh spreads the movement over the fold.
function weightTail(mesh, outer) {
  const { bones, boneInverses } = mesh.skeleton;
  const bone = name => bones.findIndex(b => b.name === name);
  const thighs = [bone('thigh_r'), bone('thigh_l')], shins = [bone('calf_r'), bone('calf_l')];
  const pelvis = bone('pelvis');
  if ([pelvis, ...thighs, ...shins].includes(-1)) return;
  const knee = new Vector3().setFromMatrixPosition(boneInverses[shins[0]].clone().invert()).y;
  const { position: p, skinIndex: indices, skinWeight: weights } = mesh.geometry.attributes;
  const packed = weights.normalized && weights.array instanceof Uint8Array;
  const round = packed ? n => Math.round(n * 255) / 255 : n => n;
  for (let i = outer.start; i <= outer.end; ++i) {
    const x = p.getX(i), y = p.getY(i), side = x < 0 ? 0 : 1;
    const leg = smoothstep(outer.high + tuckHeight - y, 0, .095);
    const shin = round(leg * smoothstep(knee - y, -.25, .22) * smoothstep(Math.abs(x), 0, .073));
    const across = round(.15 * leg * (1 - smoothstep(Math.abs(x), 0, .084)));
    const waist = round(1 - leg);
    indices.setXYZW(i, thighs[side], pelvis, shins[side], thighs[1 - side]);
    weights.setXYZW(i, Math.max(0, 1 - waist - across - shin), waist, shin, across);
  }
}

// The exporter keeps each disconnected island contiguous. Compact the
// affected ranges once so neither the skinning nor close subdivision has
// to carry unused lining vertices. Preserve packed and interleaved data.
function removeLining(g, { start, end, count }) {
  const old = g.index.array, triangles = new old.constructor(old.length);
  let length = 0;
  for (const i of old) {
    if (i < start) triangles[length++] = i;
    else if (i > end) triangles[length++] = i - count;
  }
  g.setIndex(new BufferAttribute(triangles.slice(0, length), 1));
  for (const [key, a] of Object.entries(g.attributes)) {
    const stride = a.isInterleavedBufferAttribute ? a.data.stride : a.itemSize;
    const array = new a.array.constructor((a.count - count) * stride);
    array.set(a.array.subarray(0, start * stride));
    array.set(a.array.subarray((end + 1) * stride), start * stride);
    const target = a.isInterleavedBufferAttribute
      ? new InterleavedBufferAttribute(new InterleavedBuffer(array, stride), a.itemSize, a.offset, a.normalized)
      : new BufferAttribute(array, stride, a.normalized);
    g.setAttribute(key, target);
  }
}

export function fitCoat(tpl) {
  const outfit = tpl.info.outfit;
  if (!['greatcoat', 'general_coat', 'winter_smock'].includes(outfit) || fitted.has(tpl)) return;
  fitted.add(tpl);
  tpl.gltf.scene.traverse(m => {
    if (!m.isSkinnedMesh || !/^LOD[012]$/.test(m.name) || m.material.side !== DoubleSide) return;
    const g = m.geometry;
    if (!g.index || g.groups.length || Object.keys(g.morphAttributes).length) return;
    const pair = shells(g);
    if (!pair) return;
    drape(g, pair.outer, outfit === 'winter_smock');
    weightTail(m, pair.outer);
    removeLining(g, pair.inner);
    g.computeBoundingBox();
    g.computeBoundingSphere();
  });
}
