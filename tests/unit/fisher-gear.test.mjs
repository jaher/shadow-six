import * as THREE from 'three';
import { test, assert, near } from './lib.mjs';
import { getMission } from '../../src/missions/index.js';
import { buildFishGear } from '../../src/art/m07-dressing.js';
import { visualSignature } from '../../src/world/placement-visual.js';
import { gameplayGeometry } from '../../src/engine/gameplay-geometry.js';

test('M07 and E06 fish boxes bear the coiled line and the creels rest on the mole', () => {
  for (const [map,id,stamp] of [
    ['m07','gear_ml','2229a0e4041fb685'], ['e06','nets_w','76827d8676983706'],
  ]) {
    const p = getMission(map).structures.find(s => s.id===id);
    const root = buildFishGear(p);
    assert.equal(visualSignature(root),stamp,id+' original placement');
    const meshes = root.children.filter(n => n.isMesh);
    assert.equal(meshes.length,4);
    for (const wood of meshes.slice(0,2)) {
      assert.equal(wood.material.name, 'freight:planks');
      const { uv, position, color } = wood.geometry.attributes;
      assert.equal(color.count, position.count);
      for (let i=0; i<uv.count; i++) assert.ok(uv.getX(i) > 0 && uv.getX(i) < .78);
    }
    const [trays,pots,nets,coil] = meshes.map(m => new THREE.Box3().setFromObject(m,true));
    near(trays.min.y,0);
    near(trays.max.y,.60);
    near(coil.min.y,trays.max.y);
    const measured = gameplayGeometry(meshes[3].geometry);
    measured.computeBoundingBox();
    assert.equal(coil.max.y, measured.boundingBox.max.y);
    near(pots.min.y,0);
    near(nets.min.y,.04);
    assert.ok(nets.max.y < pots.max.y && pots.min.z > trays.max.z);
    assert.ok(coil.min.x > trays.min.x && coil.max.x < trays.max.x);
    assert.ok(coil.min.z > trays.min.z && coil.max.z < trays.max.z);
    for (const bounds of [trays,pots,nets,coil]) {
      assert.ok(bounds.min.x>=-p.w/2 && bounds.max.x<=p.w/2);
      assert.ok(bounds.min.z>=-p.d/2 && bounds.max.z<=p.d/2 && bounds.max.y<=p.h);
    }
  }
});
