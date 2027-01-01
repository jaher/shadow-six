// Three exported tunics have collar tabs with the far edge projected onto
// the moving sleeve. The triangles wind across the wrist or span the throat.
// Re-cut the affected pair on the coat at spawn. Reuse the atlas swatch and
// draw call. The upper layers follow the cloth, including as the wearer rolls.
import { BufferAttribute, Ray, Triangle, Vector2, Vector3 } from 'three';
import { skinIslands } from '../../body-kit.js';

const fitted = new WeakSet();

// Only these exports have a tab spanning the forearm or crossing the
// centreline to the other shoulder. Check the mesh as well as the name.
function tabPair(mesh) {
  const g = mesh.geometry, roots = skinIslands(g);
  const { position, skinIndex, _mask } = g.attributes;
  const islands = new Map();
  const joints = mesh.skeleton.bones.map(b => b.name);
  for (let i = 0; i < roots.length; ++i) {
    if (!islands.has(roots[i])) islands.set(roots[i], []);
    islands.get(roots[i]).push(i);
  }
  const patches = [...islands.values()].filter(a => a.length >= 6 && a.length <= 64 &&
    a.every(i => _mask.getY(i) > .5 && position.getY(i) > 1.1));
  const first = patches.findIndex(a => a.some(i => /^(upperarm|lowerarm)/.test(joints[skinIndex.getX(i)])) &&
    a.some(i => /^(neck|spine|Head)/.test(joints[skinIndex.getX(i)])) &&
    Math.max(...a.map(i => position.getX(i))) - Math.min(...a.map(i => position.getX(i))) > .145);
  if (first === -1) return;
  const pair = patches.slice(first, first + 2);
  if (pair.length === 2 && pair[0].at(-1) + 1 === pair[1][0]) return pair;
}

function sew(mesh) {
  const g = mesh.geometry;
  if (!g.index || g.groups.length || !g.attributes._mask) return;
  const pair = tabPair(mesh);
  if (!pair) return;
  const { bones, boneInverses } = mesh.skeleton;
  const neck = bones.findIndex(b => b.name === 'neck_01');
  if (neck < 0) return;
  const { position, normal, skinIndex, skinWeight, uv } = g.attributes;
  const centre = new Vector3().setFromMatrixPosition(boneInverses[neck].clone().invert())
    .applyMatrix4(mesh.bindMatrix.clone().invert());
  // The turned-down ends of all three collars sit below the neck joint.
  // Avoid the open V and the seam where the head turns away from the roll.
  const y = centre.y - .076;
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), hit = new Vector3();
  const cast = new Ray(new Vector3(), new Vector3(0, 0, -1));
  const index = g.index.array, cloth = [], replace = new Set(pair.flat());
  for (let j = 0; j < index.length; j += 3) {
    const i = index[j];
    if (Math.abs(position.getY(i) - y) < .32 && Math.abs(position.getX(i)) < .32 &&
        g.attributes._mask.getY(i) > .5 && i < pair[0][0]) cloth.push(j);
  }
  function sample(x, h) {
    cast.origin.set(x, h, .21);
    let z = 0, stitch, face;
    for (const j of cloth) {
      a.fromBufferAttribute(position, index[j]);
      b.fromBufferAttribute(position, index[j + 1]);
      c.fromBufferAttribute(position, index[j + 2]);
      if (!cast.intersectTriangle(a, b, c, false, hit) || hit.z <= z) continue;
      // Follow the cloth through a bend, even where the neck and chest
      // have different weights on opposite sides of the same triangle.
      const blend = Triangle.getBarycoord(hit, a, b, c, new Vector3());
      if (!blend) continue;
      z = hit.z;
      const weights = new Map();
      for (let n = 0; n < 3; n++) {
        const k = index[j + n];
        for (let t = 0; t < 4; t++) {
          const joint = skinIndex.getComponent(k, t);
          const value = skinWeight.getComponent(k, t) * blend.getComponent(n);
          if (value > 0) weights.set(joint, (weights.get(joint) || 0) + value);
        }
      }
      stitch = [...weights].sort((p, q) => q[1] - p[1]).slice(0, 4);
      face = b.sub(a).cross(c.sub(a)).normalize().clone();
      if (face.z < 0) face.negate();
    }
    return stitch && { x, h, z, face, stitch };
  }
  // Use the inner part of the widest baked swatch for the new strips.
  // The old triangles occupy separate atlas islands. Never span a seam.
  const A = new Vector2(), B = new Vector2(), C = new Vector2();
  let area = 0, swatch;
  for (let j = 0; j < index.length; j += 3) {
    if (!replace.has(index[j])) continue;
    A.fromBufferAttribute(uv, index[j]);
    B.fromBufferAttribute(uv, index[j + 1]).sub(A);
    C.fromBufferAttribute(uv, index[j + 2]).sub(A);
    const size = Math.abs(B.cross(C));
    if (size <= area) continue;
    area = size;
    swatch = [A.clone(), B.clone(), C.clone()];
  }
  if (!swatch) return;
  const [corner, uAxis, vAxis] = swatch;
  const points = [], triangles = [];
  for (const [side, patch] of pair.entries()) {
    const sign = side ? 1 : -1;
    const n = Math.min(4, Math.floor(patch.length / 2) - 1);
    for (let i = 0; i <= n; ++i) {
      const u = i / n - .5, x = .050 * sign + .024 * u;
      const base = y - .008 * sign * u;
      const start = i * 2;
      points.push(sample(x, base - .007), sample(x, base + .007));
      if (i) {
        const [p, q, r, s] = patch.slice(start - 2, start + 2);
        triangles.push(p, r, q, q, r, s);
      }
    }
    while (points.length < (side ? pair[0].length : 0) + patch.length) points.push(points.at(-1));
  }
  if (points.some(p => !p)) return;
  const keep = index.filter(i => !replace.has(i));
  if (keep.length % 3) return;
  let j = 0;
  for (const patch of pair) {
    const n = Math.min(4, Math.floor(patch.length / 2) - 1);
    for (const [k, i] of patch.entries()) {
      const { x, h, z, face, stitch } = points[j++];
      position.setXYZ(i, x, h, z + .003);
      normal.setXYZ(i, face.x, face.y, face.z);
      const sum = stitch.reduce((total, w) => total + w[1], 0);
      // These skins use UNORM8. Round cumulative weights so the decoded
      // sum stays one even for a point shared by four influences.
      let mass = 0, assigned = 0;
      for (let t = 0; t < 4; t++) {
        skinIndex.setComponent(i, t, stitch[t]?.[0] || 0);
        mass += (stitch[t]?.[1] || 0) / sum;
        const rounded = Math.round(255 * mass);
        skinWeight.setComponent(i, t, (rounded - assigned) / 255);
        assigned = rounded;
      }
      A.copy(corner).addScaledVector(uAxis, .07 + .55 * Math.min(1, Math.floor(k / 2) / n))
        .addScaledVector(vAxis, .08 + .21 * (k % 2));
      uv.setXY(i, A.x, A.y);
    }
  }
  const out = new index.constructor(keep.length + triangles.length);
  out.set(keep);
  out.set(triangles, keep.length);
  g.setIndex(new BufferAttribute(out, 1));
}

export function fitTabs(tpl) {
  const id = tpl.info?.id;
  if (!['afrika_v08', 'rifleman_v15', 'mg_v04'].includes(id) || fitted.has(tpl)) return;
  fitted.add(tpl);
  for (const level of ['LOD0', 'LOD1', 'LOD2']) {
    const mesh = tpl.gltf.scene.getObjectByName(level);
    if (mesh) sew(mesh);
  }
}
