import * as THREE from 'three';
import { softBox } from './surface.js';

/** Instance rigid, unmodified BoxGeometry dressing only. Keep shadows,
 * material groups and modest spatial bounds for frustum culling. */
export function batchStreetBoxes(parent, materials, quay) {
  const allow = new Set(materials), batches = new Map();
  parent.updateMatrixWorld(true);
  const local = new THREE.Matrix4().copy(parent.matrixWorld).invert();
  parent.traverseVisible((m) => {
    if (!m.isMesh || m.isInstancedMesh || !allow.has(m.material) || m.geometry.type !== 'BoxGeometry') return;
    const { width: w, height: h, depth: d } = m.geometry.parameters;
    const a = m.matrixWorld.elements;
    const mat = m.material, id = Array.isArray(mat) ? mat[1].id : mat.id;
    const k = [id, Math.floor(a[12] / 44), Math.floor(a[14] / 44), m.castShadow, m.receiveShadow, mat === quay ? h : 0].join('/');
    if (!batches.has(k)) batches.set(k, []);
    batches.get(k).push({ m, w, h, d });
  });
  const unit = softBox(1, 1, 1, .043, 0, 1);
  const paper = softBox(.24, .04, .2, .0025, 0, 1);
  // Books use the same end-paper and cover twice or more each. Reorder
  // their six side groups so each material is bound just once.
  const order = [];
  for (const f of [0, 4, 5, 1, 2, 3]) {
    const { start, count } = paper.groups[f];
    order.push(...paper.index.array.subarray(start, start + count));
  }
  const step = paper.groups[0].count;
  paper.setIndex(order);
  paper.clearGroups();
  paper.addGroup(0, 3 * step, 0);
  paper.addGroup(step * 3, step, 1);
  paper.addGroup(step * 4, step * 2, 2);
  const walls = new Map(), matrix = new THREE.Matrix4(), scale = new THREE.Vector3();
  for (const list of batches.values()) {
    if (list.length < 2) continue;
    const { m: first, h, d } = list[0], mat = first.material;
    let base = unit;
    if (mat === quay) {
      if (!walls.has(h)) walls.set(h, softBox(2.25, h, d, .015, 2.25, 1));
      base = walls.get(h);
    } else if (Array.isArray(mat)) base = paper;
    const mesh = new THREE.InstancedMesh(base, mat, list.length);
    mesh.name = 'paris:batch:' + (mat.name || 'book');
    mesh.castShadow = first.castShadow;
    mesh.receiveShadow = first.receiveShadow;
    const p = base.parameters;
    list.forEach(({ m, w, h, d }, index) => {
      matrix.multiplyMatrices(local, m.matrixWorld);
      matrix.scale(scale.set(w / p.width, h / p.height, d / p.depth));
      mesh.setMatrixAt(index, matrix);
      m.removeFromParent();
    });
    parent.add(mesh);
  }
}
