import * as THREE from 'three';
import { assert, test, near } from './lib.mjs';
import { gameplayGeometry } from '../../src/engine/gameplay-geometry.js';
import { M21_DRESSING, M21_DRESSING_BUILDERS } from '../../src/art/m21-dressing.js';

function stores(id, counts) {
  const s = M21_DRESSING.find(q => q.id === id);
  const g = M21_DRESSING_BUILDERS[s.variant]({ ...s, y0: 0, seed: s.id });
  assert.equal(g.children.length, Object.keys(counts).length);
  const parts = {};
  for (const m of g.children) {
    const name = m.name.split(':').at(-1), measured = gameplayGeometry(m.geometry);
    assert.equal(measured.attributes.position.count, counts[name]);
    assert.equal(measured.index, null);
    assert.ok(m.geometry.index);
    const box = new THREE.Box3().setFromObject(m, true);
    for (const [axis, extent] of [['x',s.w], ['z',s.d]]) {
      assert.ok(box.min[axis] >= s[axis]-extent/2-.00001);
      assert.ok(box.max[axis] <= s[axis]+extent/2+.00001);
    }
    parts[name] = m;
  }
  return parts;
}

function contact(a, b, x, y, z) {
  const ray = new THREE.Raycaster();
  for (const [mesh, sign] of [[a,-1],[b,1]]) {
    ray.set(new THREE.Vector3(x,y-sign*.002,z), new THREE.Vector3(0,sign,0));
    const hit = ray.intersectObject(mesh, false)[0];
    assert.ok(hit, [mesh.name, x, y, z].join(' '));
    near(hit.point.y, y, .00001);
  }
}

test('M21: all twelve boxes meet either the rampart pallet or the two battens on the case below', () => {
  const { timber, planks, paint } = stores('flak_n_ammo', { timber:90, planks:270, paint:480, iron:360 });
  for (let i = -4; i <= 4; i++) for (const z of [16.4,16.8,17.2]) {
    contact(timber, planks, 84 + .17875*i, .08, z);
  }
  for (const x of [83.46,83.92,84.38]) for (const z of [16.53,16.87]) {
    const slat = 84 + Math.round((x-84)/.17875)*.17875;
    for (const dz of [-.09,.09]) {
      contact(planks, paint, slat, .11, z+dz);
      for (const dx of [-.116,.116]) contact(paint, paint, x+dx, .385, z+dz);
    }
  }
});

test('M21: both long gun cases supported on each of the two bearers', () => {
  const { timber, paint } = stores('flak_n_barrels', { timber:60, paint:60, iron:120 });
  for (const x of [89.86,90.94]) for (const z of [15.25,15.55]) contact(timber, paint, x,.07,z);
});
