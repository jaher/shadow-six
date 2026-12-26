import * as THREE from 'three';
import { RuinKit } from './ruin-kit.js';

// Both MS exports lost the load-bearing walls in their ruined variants. The
// terrace, rooftop room, trim and even the door hardware survived in mid-air.
// Replace the whole damaged shell together, before cloning or merging shadows.
// Use the building's existing maps, and the same break at every viewing distance.
export function collapseTerrace(root, name) {
  const hq = name === 'hq_domed_ms_destroyed';
  if (!hq && name !== 'barracks_domed_ms_destroyed') return false;
  const original = [];
  root.traverse(m => { if (m.isMesh) original.push(m); });
  const part = key => original.find(m => m.material.name === 'kit:' + key);
  const dome = part('plaster_white~dbd6cc');
  const stone = part('fieldstone'), render = part('limewash_worn~f7f2e5');
  const deck = part('screed_lime~dbd1bc');
  if (!stone || !dome || !render || !deck) return false;

  // Preserve the characteristic cupola, toppled into the rubble below its
  // original bay. Work from the actual vertices (quantized glTF transforms).
  root.attach(dome);
  for (const mesh of original) if (mesh !== dome) mesh.removeFromParent();
  const bounds = new THREE.Box3().setFromObject(dome, true);
  const pivot = bounds.getCenter(new THREE.Vector3());
  dome.applyMatrix4(new THREE.Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z));
  dome.applyMatrix4(new THREE.Matrix4().makeRotationZ(hq ? -0.81 : 0.93));
  dome.position.add(new THREE.Vector3(hq ? 1.35 : -2.1, -bounds.setFromObject(dome, true).min.y - 0.23, -2.3));
  dome.material = dome.material.clone();
  dome.material.color.multiplyScalar(0.58);

  // Four broken corners on the original 9 x 8 m plinth. Gaps in front and
  // along the sides expose the debris inside.
  const kit = new RuinKit({ id: name, theater: 'desert', kind: 'stone', soot: 0.85, detail: 0.55 });
  function wall(points, h) {
    kit.wallRun(points, { h, width: 0.46, min: 0.28, bites: 1, crestUnits: 0, skin: [0.68, 0.36] });
  }
  wall([[-4.4, 0.35], [-4.4, -4.45], [0.2, -4.45]], hq ? 2.8 : 1.9);
  wall([[1.6, -4.45], [4.05, -4.45], [4.05, -0.5]], hq ? 1.6 : 2.55);
  wall([[4.05, 1.2], [4.05, 2.95], [0.83, 2.95]], 1.3);
  wall([[-1.4, 2.95], [-4.4, 2.95], [-4.4, 1.8]], 0.82);
  // Seat individual blocks on the triangles we actually render. On heaps
  // this steep the continuous height field can clear the coarse mesh.
  const surface = kit.face.p, start = surface.length;
  kit.mound({ x: -0.3, z: -0.8, w: 8.2, d: 7.4, h: 1.25, flat: 0.62, density: 0 });
  kit.mound({ x: -3.75, z: 0.6, w: 3.6, d: 3.7, h: 0.95, density: 0 });
  kit.mound({ x: 1, z: 2.5, w: 4.9, d: 2.9, h: 0.58, density: 0 });
  const R = kit.R, end = surface.length;
  for (let i = start; i < end; i += 9) {
    if (R() > 0.27) continue;
    const a = R(), b = R() * (1 - a);
    const at = j => a * surface[j] + b * surface[j + 3] + (1 - a - b) * surface[j + 6];
    if (at(i + 1) <= 0) continue;
    kit.unit(at(i), at(i + 1), at(i + 2), kit.unitSize(R() < 0.35 ? 0.5 : 1),
      R() * 6.28, R() - 0.5, R() - 0.5, kit.unitColour(0.4));
  }
  kit.beam([-4.39, hq ? 1.8 : 1.14, -3.98], [-1.24, 0, 1.9]);
  kit.beam([-4.37, 1.21, -3.1], [-2.6, 0.02, 2.14]);
  kit.beam([2.1, 0.03, 3.79], [3.83, 0.72, 2.8]);

  function add(geometry, source, label) {
    const mat = source.material.clone();
    mat.aoMap = mat.lightMap = null; // the original secondary UVs no longer apply
    mat.vertexColors = geometry.hasAttribute('color');
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.name = label;
    mesh.castShadow = mesh.receiveShadow = true;
    root.add(mesh);
    return mesh;
  }
  add(kit.face.geometry(), stone, 'Masonry and fallen joists');
  add(kit.skin.geometry(), render, 'Scorched limewash');

  // Fractured screed slopes down into the pile. Each piece has a thick,
  // chipped lip with the low end buried below floor level.
  const outline = [[-1.5, 0], [1.65, 0], [1.53, 1.4], [1.22, 1.71], [1.29, 2.02],
    [0.54, 2.6], [0.13, 2.45], [-0.14, 2.84], [-1.24, 2.68], [-1.48, 2.23]];
  const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
  const slab = new THREE.ExtrudeGeometry(shape, { depth: 0.19, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 2 });
  const left = add(slab, deck, 'Broken terrace west');
  left.material.color.multiplyScalar(0.6);
  left.rotation.set(-1.16, 0.98, 0, 'YXZ');
  left.position.set(-0.65, -0.06, 1.23);
  const right = left.clone();
  right.name = 'Broken terrace east';
  right.rotation.set(-1.23, -1.46, 0, 'YXZ');
  right.position.set(1.18, -0.06, -0.17);
  root.add(right);
  return true;
}
