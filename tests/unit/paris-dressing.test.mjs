import * as THREE from 'three';
import { test, assert, near } from './lib.mjs';
import { surface, softBox } from '../../src/art/surface.js';
import { parkSurface, grassPatch } from '../../src/art/paris-park.js';
import { batchStreetBoxes } from '../../src/art/paris-batch.js';
import { parisGarden } from '../../src/art/paris-garden.js';
import { parisAlbedo } from '../../src/art/m15-civilians.js';

test('Paris: only the hair and unblanketed coats need writable copies of the loaded JPEG', () => {
  const draws = [], tpl = { gltf: { scene: new THREE.Group() } };
  const image = { naturalWidth: 1024, naturalHeight: 1024, width: 200, height: 200 };
  const doc = { createElement(type) {
    assert.equal(type, 'canvas');
    return { getContext: () => ({ drawImage: (...args) => draws.push(args) }) };
  } };
  for (const id of ['gilbert', 'prisoner_clerk', 'prisoner_oldman', 'prisoner_worker']) {
    const dest = parisAlbedo(id, tpl, image, doc);
    assert.equal(dest.width, 1024);
    assert.equal(dest.height, 1024);
    assert.deepEqual(draws.pop(), [image, 0, 0]);
  }
  for (const id of ['civ_tram_driver', 'prisoner_farmhand']) {
    assert.equal(parisAlbedo(id, tpl, image, doc), image);
  }
  assert.equal(draws.length, 0);
});

test('park: rotated rim, paths, turf and redrape affect drawing alone', () => {
  const grp = new THREE.Group(), gravel = new THREE.MeshStandardMaterial();
  const path = new THREE.Mesh(new THREE.BoxGeometry(6, .04, 1), gravel);
  path.position.y = .142;
  grp.add(path);
  grp.position.y = .01;
  const groundY = () => .04, world = { groundY };
  const bay = { cx: 16, cz: 16, rotY: Math.PI / 2, grp, w: 12, d: 4 };
  const park = parkSurface(world, [bay], gravel);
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

test('park: offset soil and circular rims support boots after the bay turns', () => {
  const grp = new THREE.Group();
  const bed = new THREE.Mesh(softBox(2.5, .16, 1, .035));
  bed.position.set(2, .185, .5);
  bed.userData.parkStep = true;
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(.8, .85, .3, 40));
  pot.position.set(-2, .19, .5);
  pot.userData.parkStep = true;
  grp.add(bed, pot);
  const park = parkSurface({}, [{ grp, cx: 20, cz: 10, rotY: Math.PI / 2, w: 12, d: 6 }], null);
  grp.position.y = .02;
  near(park.ground(20.5, 8), .285);
  assert.equal(park.grass(20.5, 8), -Infinity);
  assert.equal(park.ground(21.1, 8, true), park.grass(22, 8));
  assert.ok(park.ground(21.1, 8) > park.ground(21.1, 8, true));
  near(park.ground(20.5, 12), .36);
  assert.ok(park.ground(21.2, 12.7, true) < .2);
});

test('park: beds share indexed stems and petals without stray faces or colour bleed', () => {
  const garden = parisGarden(), bed = new THREE.Group(), market = new THREE.Group();
  bed.add(new THREE.Mesh(garden.cone, garden.box), new THREE.Mesh(garden.ball, garden.box));
  garden.plant(bed, 0, .24, 1, 0xf26e56, 7, .2, .31);
  const frame = garden.finish(bed);
  garden.plant(market, 0, 1, 0, 0xfcfcfc, 4, .1, .25);
  garden.bouquets();
  const flower = bed.children.find(m => m.material.name === 'paris:bouquet');
  const tips = bed.children.find(m => m.material.name === 'paris:shoots');
  assert.equal(bed.children.length, 3);
  assert.equal(flower.count, 7);
  assert.equal(market.children.length, 1);
  assert.equal(market.children[0].count, 4);
  assert.equal(flower.geometry, market.children[0].geometry);
  const { index, attributes: { veins, position } } = flower.geometry;
  const tri = new THREE.Triangle();
  for (let i = 0; i < index.count; i += 3) {
    const [a, b, c] = index.array.subarray(i, i + 3);
    assert.equal(veins.getX(a), veins.getX(b));
    assert.equal(veins.getX(b), veins.getX(c));
    tri.setFromAttributeAndIndices(position, a, b, c);
    assert.ok(tri.getArea() > 0);
  }
  const cam = new THREE.PerspectiveCamera(), matrices = tips.instanceMatrix.array.slice();
  for (let k = 0; k < 15; k++) {
    cam.position.z = 3; frame(cam, k); assert.ok(tips.visible);
    cam.position.z = 20; frame(cam, k); assert.ok(!tips.visible);
    frame(new THREE.OrthographicCamera(), k); assert.ok(!tips.visible);
  }
  assert.deepEqual(tips.instanceMatrix.array, matrices);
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
