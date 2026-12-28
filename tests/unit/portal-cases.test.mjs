import * as THREE from 'three';
import { test, near, assert } from './lib.mjs';
import { getMission } from '../../src/missions/index.js';
import { buildChurch } from '../../src/art/m21-church.js';
import { buildTerrace, faced } from '../../src/art/castle-faces.js';
import { gameplayGeometry } from '../../src/engine/gameplay-geometry.js';

test('M21 portal: three cases on four flagstones, with both old clearance batches retained', () => {
  const map = getMission('m21'), by = id => map.structures.find(s => s.id === id);
  const s = by('church'), terrace = by('t_ne');
  const input = { ...s, y0: s.baseY, seed: s.id };
  const laid = buildChurch(input), visual = faced(buildChurch, input);
  const deck = buildTerrace(terrace.points, terrace.h,
    { seed: terrace.id, top: 'flags', dressing: terrace.dressing });
  const mesh = visual.getObjectByName('m21:church:paint');
  const p = mesh.geometry.attributes.position;
  const bounds = new THREE.Box3().setFromBufferAttribute(p);
  assert.equal(mesh.material.name, 'freight:fir');
  assert.ok(mesh.castShadow && mesh.receiveShadow);
  near(bounds.max.y, 5.7);
  assert.ok(bounds.min.x > 110.05 && bounds.max.x < 111.36);
  assert.ok(bounds.min.z > 48.76 && bounds.max.z < 49.385);
  for (const part of ['paint', 'iron']) {
    const name = 'm21:church:' + part;
    const measured = gameplayGeometry(visual.getObjectByName(name).geometry);
    assert.deepEqual(measured.attributes.position.array, laid.getObjectByName(name).geometry.attributes.position.array);
  }
  visual.updateMatrixWorld(true);
  deck.updateMatrixWorld(true);
  const ray = new THREE.Raycaster();
  function bearing(x, z, y, surface = mesh) {
    ray.ray.origin.set(x, y + .003, z);
    ray.ray.direction.set(0, -1, 0);
    const floor = ray.intersectObject(surface, true)[0].point.y;
    ray.ray.origin.y = y - .003;
    ray.ray.direction.y = 1;
    const ceiling = ray.intersectObject(mesh)[0].point.y;
    near(floor, y, .001);
    near(ceiling, floor, .001);
  }
  for (const [x, z, y] of [[110.17, 48.895, .015], [111.23, 48.895, .020],
                          [110.17, 49.255, .018], [111.23, 49.255, .016]]) {
    bearing(x, z, 4 + y, deck);
    bearing(x, z, 4.469);
    bearing(x, z, 4.575);
  }
  for (const x of [110.39, 111.01]) for (const z of [48.97, 49.18]) bearing(x, z, 4.62);
  for (const x of [110.553, 110.846]) for (const z of [48.97, 49.18]) bearing(x, z, 5.15);
});
