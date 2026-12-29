import { Mesh } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Both M02 watchtowers and the stairs can enter the view together
// during a glance past the palisade. Bake each stationary rung or
// beam's transform, leaving local grain, joins and gaps intact.
// Only the direct children are single-owner frame members. Leave
// nested groups (especially the gun's traversing mount) alone.
export function joinFrame(root) {
  const sets = new Map();
  for (const m of root.children) {
    if (!m.isMesh || !m.castShadow || !m.receiveShadow || m.children.length) continue;
    if (!sets.has(m.material)) sets.set(m.material, []);
    sets.get(m.material).push(m);
  }
  for (const [material, members] of sets) {
    if (members.length < 2) continue;
    const pieces = members.map(m => {
      m.updateMatrix();
      return m.geometry.applyMatrix4(m.matrix);
    });
    const mesh = new Mesh(mergeGeometries(pieces), material);
    mesh.castShadow = mesh.receiveShadow = true;
    root.remove(...members);
    root.add(mesh);
    for (const piece of pieces) piece.dispose();
  }
  return root;
}
