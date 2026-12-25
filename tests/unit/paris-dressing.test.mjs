import * as THREE from 'three';
import { test, assert } from './lib.mjs';
import { surface, softBox } from '../../src/art/surface.js';
import { parkSurface, grassPatch } from '../../src/art/paris-park.js';
import { batchStreetBoxes } from '../../src/art/paris-batch.js';

test('park: rotated rim, paths, turf and redrape affect drawing alone', () => {
  const grp = new THREE.Group(), gravel = new THREE.MeshStandardMaterial();
  const path = new THREE.Mesh(new THREE.BoxGeometry(6, .04, 1), gravel);
  path.position.y = .142;
  grp.add(path);
  grp.position.y = .01;
  const groundY = () => .04, world = { groundY };
  const bay = { cx: 16, cz: 16, rotY: Math.PI / 2, grp, w: 12, d: 4 };
  const park = parkSurface(world, [bay], gravel);
  const near = (a, b) => assert.ok(Math.abs(a - b) < .00001);
  near(park.ground(17, 17), .156);
  near(park.ground(16, 17), .172);
  near(park.ground(18, 17), .23);
  near(park.ground(16, 22), .23);
  assert.ok(park.ground(18.3, 17) < .23 && park.ground(18.3, 17) > .04);
  near(park.ground(18.6, 17), .04);
  assert.ok(!Number.isFinite(park.grass(16, 17)));
  assert.ok(!Number.isFinite(park.grass(18, 17)));
  grp.position.y = .21;
  near(park.grass(17, 17), .356);
  near(park.ground(17, 17), .356);
  assert.equal(world.groundY, groundY);
  assert.equal(world.groundY(17, 17), .04);
});

test('park: one blade buffer, stable roots across retreat and re-entry', () => {
  const scene = new THREE.Group(), camera = new THREE.PerspectiveCamera();
  const frame = grassPatch(scene, () => .21);
  const patch = scene.children[0];
  frame(camera, 0);
  const m = patch.instanceMatrix.array;
  assert.ok(patch.visible && patch.count && patch.count <= patch.instanceMatrix.count);
  const a = m.slice();
  camera.position.x = 3;
  frame(camera, 1);
  assert.notEqual(m[12], a[12]);
  frame(new THREE.OrthographicCamera(), 2);
  assert.ok(!patch.visible);
  camera.position.x = 0;
  frame(camera, 3);
  assert.equal(m, patch.instanceMatrix.array);
  assert.deepEqual(m, a);
});

test('material: colour, packed data and tangent slopes agree across tile edges', () => {
  const field = surface(4);
  field.height[3] = 1;
  field.height[4] = .5;
  const m = field.maps();
  assert.equal(m.map.colorSpace, THREE.SRGBColorSpace);
  assert.equal(m.normalMap.colorSpace, THREE.NoColorSpace);
  assert.equal(m.aoMap, m.roughnessMap);
  assert.equal(m.aoMap, m.metalnessMap);
  assert.equal(m.aoMap.image.data[15], 255);
  assert.ok(m.aoMap.image.data[0] < 255);
  assert.ok(m.normalMap.image.data[0] > 128 && m.normalMap.image.data[1] < 128);
  const box = softBox(2, .4, 1, .015, .8);
  box.computeBoundingBox();
  assert.ok(box.boundingBox.max.distanceTo(new THREE.Vector3(1, .2, .5)) < 1e-6);
  const { normal } = box.attributes;
  for (let i = 0; i < normal.count; i++) assert.ok(Math.abs(new THREE.Vector3().fromBufferAttribute(normal, i).length() - 1) < 1e-6);
});

test('street batches: preserve nested transforms, printed faces and shadow flags', () => {
  const group = new THREE.Group(), stall = new THREE.Group();
  group.position.x = 1;
  group.add(stall);
  stall.position.set(2, 3, 4);
  stall.rotation.y = .7;
  const page = new THREE.MeshStandardMaterial(), cover = new THREE.MeshStandardMaterial();
  const mats = [page, new THREE.MeshStandardMaterial(), cover, cover, page, page];
  for (let i = 0; i < 3; ++i) {
    const book = new THREE.Mesh(new THREE.BoxGeometry(.23, .045, .19), mats);
    book.position.y = i;
    book.castShadow = i !== 2;
    stall.add(book);
  }
  const bounds = new THREE.Box3().setFromObject(group);
  batchStreetBoxes(group, [mats]);
  const batch = group.children[1];
  assert.equal(stall.children.length, 1);
  assert.equal(batch.count, 2);
  assert.ok(batch.castShadow);
  const g = batch.geometry;
  assert.equal(g.groups.length, 3);
  assert.equal(g.groups.reduce((a, b) => a + b.count, 0), g.index.count);
  const result = new THREE.Box3().setFromObject(group);
  assert.ok(result.min.distanceTo(bounds.min) < 1e-5 && result.max.distanceTo(bounds.max) < 1e-5);
});
