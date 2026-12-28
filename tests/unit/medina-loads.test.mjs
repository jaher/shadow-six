import * as THREE from 'three';
import { test, assert, near } from './lib.mjs';
import { buildCrates, consolidate } from '../../src/art/dressing.js';
import { buildMedinaGoods } from '../../src/art/medina-kit.js';
import { getMission } from '../../src/missions/index.js';
import { visualSignature } from '../../src/world/placement-visual.js';

test('M12 carts and sacks retain measured geometry and support heights', () => {
  const loads = getMission('m12').structures.filter(p =>
    ['bale_cart','barrel_cart','crates_sacks'].includes(p.variant));
  assert.equal(loads.length,8);
  let triangles = 0;
  for (const p of loads) {
    const root = buildCrates(p), old = consolidate(buildMedinaGoods(p));
    const meshes = root.children.filter(m=>m.isMesh);
    assert.equal(meshes.length,old.children.filter(m=>m.isMesh).length);
    assert.ok(visualSignature(old));
    assert.equal(visualSignature(root),visualSignature(old),p.id+' original placement');
    const box = new THREE.Box3().setFromObject(root,true);
    const prior = new THREE.Box3().setFromObject(old,true);
    near(box.min.y,0);
    near(box.max.y,prior.max.y);
    assert.ok(box.min.x>=-p.w/2 && box.max.x<=p.w/2 && box.min.z>=-p.d/2 && box.max.z<=p.d/2,p.id);
    for (const m of meshes) triangles += m.geometry.index.count/3;
    if (p.variant==='crates_sacks') continue;
    const rim = meshes[1].geometry.attributes.position;
    for (const sign of [-1,1]) {
      let floor=Infinity;
      for (let i=0; i<rim.count; i++) if (sign*rim.getZ(i)>.68) floor=Math.min(floor,rim.getY(i));
      near(floor,0);
    }
    const road = new THREE.Box3().setFromObject(meshes[1],true);
    const bed = new THREE.Box3().setFromObject(meshes[0],true);
    near(road.max.y,1.24);
    near(bed.min.y,.809);
  }
  assert.ok(triangles<=32000,'aggregate market geometry '+triangles);
});
