import * as THREE from 'three';
import { test, assert } from './lib.mjs';
import { buildSkigard } from '../../src/art/skigard.js';

test('Roundpole fence | four regular pole bearings at both cut ends and inside', () => {
  const group = buildSkigard([[0,0],[7.5,0]]);
  const wood = group.children.filter(m => m.userData.clip !== false);
  const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0,-1,0));
  for (const x of [.02,1.5,3,4.5,6,7.48]) {
    ray.ray.origin.set(x,2,0);
    const heights = ray.intersectObjects(wood).map(hit => hit.point.y);
    assert.equal(heights.length,4);
    for (let i = 1; i < heights.length; i++) {
      const gap = heights[i-1]-heights[i];
      assert.ok(gap > .23 && gap < .35);
    }
  }
});
