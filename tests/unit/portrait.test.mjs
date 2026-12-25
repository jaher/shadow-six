import { test, assert } from './lib.mjs';
import * as THREE from 'three';
import { projectedBand, showPortrait } from '../../src/art/portrait.js';

test('perspective LOD budgets the close subject independently of distant soldiers', () => {
  assert.equal(projectedBand(3.6,210),160);
  assert.equal(projectedBand(6.5,440),64);
  assert.equal(projectedBand(12,440),36);
  assert.equal(projectedBand(40,440),18);
  assert.equal(projectedBand(-3,440),18);
  assert.equal(projectedBand(5.4,210,160),160);
  assert.equal(projectedBand(5.4,210,64),36);
});

test('portrait gear follows bones and exits without changing the shared tactical material', () => {
  const spine = new THREE.Bone(), weapon = new THREE.Group();
  weapon.name = 'weapon_colt1911';
  const geometry = new THREE.BoxGeometry();
  geometry.setAttribute('_mask',geometry.attributes.position);
  const base = new THREE.MeshStandardMaterial();
  const mesh = new THREE.SkinnedMesh(geometry,base);
  mesh.bind(new THREE.Skeleton([spine]));
  const h = { bones:{ spine_03:spine }, parts:{ LOD0:mesh }, weapon, info:{ eyeL:[.033,-.15,1.88] } };
  showPortrait(h,'greenberet',false);
  assert.equal(h.portrait,undefined);
  showPortrait(h,'greenberet',true);
  const near = mesh.material;
  assert.ok(near !== base);
  assert.equal(spine.children.length,1);
  assert.equal(weapon.children.length,1);
  showPortrait(h,'greenberet',false);
  assert.equal(mesh.material,base);
  assert.ok(h.portrait.kit.every(m => !m.visible));
  showPortrait(h,'greenberet',true);
  assert.equal(mesh.material,near);
  assert.equal(spine.children.length,1);
});
