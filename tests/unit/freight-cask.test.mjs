import * as THREE from 'three';
import { test, assert, near } from './lib.mjs';
import { buildDrumCluster } from '../../src/art/kit-props.js';
import { getMission } from '../../src/missions/index.js';
import { visualSignature } from '../../src/world/placement-visual.js';

test('M12 casks occupy individual slots, keep the old clearance and sit on the floor', () => {
  const casks = getMission('m12').structures.filter(s => s.variant==='barrel_wood');
  assert.equal(casks.length,13);
  for (const p of casks) {
    const c = buildDrumCluster(p);
    const old = buildDrumCluster({...p,r:undefined});
    assert.equal(c.children.length,2);
    assert.ok(visualSignature(c));
    assert.equal(visualSignature(c),visualSignature(old));
    const box = new THREE.Box3().setFromObject(c,true);
    near(box.min.y,0);
    near(box.max.y,.88);
    for (const m of c.children) {
      const v = m.geometry.attributes.position;
      for (let i=0; i<v.count; i++) {
        assert.ok(Math.hypot(v.getX(i),v.getZ(i)) <= p.r);
      }
    }
    for (const q of casks) if (p!==q && p.baseY===q.baseY) {
      assert.ok(Math.hypot(p.x-q.x,p.z-q.z) >= p.r+q.r);
    }
  }
});
