/** Check all three physical exports, including the suppressed distant dam. */
import { Box3, Group, Vector3 } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { ExtendedTriangle } from '../../vendor/three-mesh-bvh/index.module.js';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { GLTFLoader } from '../../src/engine/glb-gzip.js';
import { registerAuthoredWinding } from '../../src/art/gameplay-winding.js';
import { gameplayGeometry } from '../../src/engine/gameplay-geometry.js';
import { skinIslands } from '../../src/art/body-kit.js';
import { cutParts } from '../../src/art/building-props.js';
import { clearDamBreach } from '../../src/art/dam-remnants.js';
import mission from '../../src/missions/m03_reverse_engineering.js';
import { assert, test } from './lib.mjs';

const dam = mission.structures.find(s => s.id === 'dam');
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
loader.register(() => ({ name: 'geometry-only', loadTexture: () => Promise.resolve(null) }));

// Compute support independently of the baked marker list. A weld joins
// triangles sharing a position. Contacts also cross UV/material boundaries.
// Five millimetres allows for quantization of touching pieces.
function contacts(root) {
  const parts = [], solids = [], meshes = [];
  root.updateMatrixWorld(true);
  root.traverseVisible(o => {
    if (!o.isMesh || !o.visible || /rock_cliff|scree|water_flow/.test(o.material.name)) return;
    const g = o.geometry, p = g.attributes.position, ids = g.index.array;
    const label = skinIslands(g), map = new Map();
    const vertex = i => new Vector3().fromBufferAttribute(p, ids[i]).applyMatrix4(o.matrixWorld);
    for (let i = 0; i < ids.length; i += 3) {
      const key = label[ids[i]];
      if (!map.has(key)) {
        const part = { box: new Box3(), faces: [], fixed: false };
        map.set(key, part);
        parts.push(part);
      }
      const part = map.get(key);
      const f = new ExtendedTriangle(vertex(i), vertex(i + 1), vertex(i + 2));
      const box = new Box3().setFromPoints([f.a, f.b, f.c]);
      part.box.union(box);
      part.faces.push({ f, box });
      if (!part.fixed && box.min.y < -10 && o.material.name.startsWith('kit:concrete_dam')) {
        part.fixed = true;
        solids.push(part);
      }
    }
    meshes.push({ o, g, map, label, ids: ids.slice() });
  });
  for (const part of parts) {
    part.box.expandByScalar(.00251);
    for (const t of part.faces) t.box.expandByScalar(.00251);
  }
  for (const a of solids) {
    for (const b of parts) {
      if (b.fixed || !a.box.intersectsBox(b.box)) continue;
      if (!a.faces.some(x => x.box.intersectsBox(b.box) && b.faces.some(y =>
        x.box.intersectsBox(y.box) && x.f.distanceToTriangle(y.f) <= .005))) continue;
      b.fixed = true;
      solids.push(b);
    }
  }
  for (const p of parts) p.loose = !p.fixed && p.box.max.y + dam.elev > -.1;
  return meshes;
}

// Regenerate the three material rows with the command in dam-remnants.js.
// Only the measured graph contributes. This also works with a stale mask.
function report(meshes) {
  const rows = [];
  for (const { o, g, map, label } of meshes) {
    const p = g.attributes.position, keys = new Map();
    for (let i = 0; i < p.count; i++) {
      if (!map.get(label[i])?.loose) continue;
      const xy = p.getX(i) * 65536 + p.getY(i);
      keys.set(label[i], Math.min(keys.get(label[i]) ?? Infinity, xy));
    }
    if (!keys.size) continue;
    const part = o.material.name.split('~')[0].slice(4);
    const count = [...keys.keys()].reduce((n, k) => n + map.get(k).faces.length, 0);
    const ids = [...keys.values()].sort((a, b) => a - b);
    assert.equal(new Set(ids).size, ids.length, 'ambiguous dam marker');
    const lines = [];
    for (let i = 0; i < ids.length; i += 8) lines.push(ids.slice(i, i + 8).join(','));
    const list = lines.length > 1 ? '\n      ' + lines.join(',\n      ') + ',\n    ' : lines[0];
    rows.push(`    ${part}: [${count}, [${list}]],`);
  }
  console.log('  {\n' + rows.sort().join('\n') + '\n  },');
}

for (const lod of [0, 1, 2]) {
  test(`M03 dam LOD${lod} drops only disconnected pieces above the pool after the hut is removed`, async () => {
    const path = `assets/models/bridges/dam_arch_destroyed${lod ? '_lod' + lod : ''}.glb`;
    const gltf = await loader.parseAsync(readGlbArrayBuffer(path), '');
    registerAuthoredWinding(gltf);
    const group = new Group(), root = gltf.scene, lods = [];
    const building = { object3d: group, lods };
    root.name = 'lod' + lod;
    let expected;
    const prior = () => {
      cutParts(group, dam.hideParts, false);
      expected = contacts(root);
    };
    if (lod === 1) { // Exercise a later arrival through the previous dressing hook.
      group.userData.onLodAttached = prior;
      clearDamBreach(building);
      group.add(root);
      group.userData.onLodAttached(lod, root);
    } else {
      group.add(root);
      lods[lod] = root;
      prior();
      clearDamBreach(building);
    }
    if (process.env.PRINT_DAM_REMNANTS === '1') report(expected);
    let count = 0;
    for (const { o, g, map, label, ids } of expected) {
      const kept = ids.filter(i => !map.get(label[i]).loose);
      assert.equal(gameplayGeometry(o.geometry), gameplayGeometry(g), o.material.name);
      assert.equal(o.geometry.attributes.position, g.attributes.position);
      assert.deepEqual(g.index.array, ids, 'source mesh untouched');
      assert.deepEqual(o.geometry.index.array, kept, o.material.name);
      count += (ids.length - kept.length) / 3;
    }
    assert.equal(count, [756, 400, 110][lod]);
  });
}
