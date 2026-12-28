/** The low domestic fence is independent of the surrounding fortifications. */
import * as THREE from 'three';
import { test, assert } from './lib.mjs';
import { getMission } from '../../src/missions/index.js';
import { splitFence } from '../../src/art/furniture/split-fence.js';
import { buildFenceKit } from '../../src/art/kit-props.js';

test('M02 garden | broad uneven boards, open joints and winter caps under the cabin', () => {
  const p = getMission('m02').furniture.find(o => o.type === 'fence' && o.variant === 'picket');
  const [wood,snow] = splitFence(p.points,p.variant,p.h,() => 0,true);
  const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0,0,1),0,1);
  const cover = y => {
    let hits = 0;
    for (let i = 0; i < 50; i++) {
      ray.ray.origin.set(15.35+.092*i, y, 110.2);
      if (ray.intersectObject(wood).length) hits++;
    }
    return hits;
  };
  const shoulder = cover(.89), crown = cover(.97);
  assert.ok(shoulder > 32 && shoulder < 49);
  assert.ok(crown > 1 && crown < shoulder/2);
  assert.ok(new THREE.Box3().setFromObject(snow).min.y < .38);
  assert.ok(Math.max(...wood.geometry.attributes.color.array) < 1);
});

test('M17 gate | one swung leaf with a free lower edge and a brace from hinge foot to latch', () => {
  const leaf = getMission('m17').structures.find(s => s.id === 'garden_gate');
  const group = buildFenceKit(leaf.points,leaf);
  const [[x,z],[a,b]] = leaf.points;
  const L = Math.hypot(a-x,b-z), c = (a-x)/L, s = (b-z)/L;
  const y0 = new THREE.Box3().setFromObject(group).min.y;
  assert.ok(y0 > .045 && y0 < .09);
  // Probe from the inner side, ahead of the vertical boards.
  const ray = new THREE.Raycaster(new THREE.Vector3(),new THREE.Vector3(s,0,-c),0,.06);
  for (const t of [.25,.5,.75]) {
    ray.ray.origin.set(x+(a-x)*t-s*.10, .235+t*.60, z+(b-z)*t+c*.10);
    assert.ok(ray.intersectObject(group,true).length);
  }
});
