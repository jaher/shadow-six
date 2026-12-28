import * as THREE from 'three';
import { assert, test, near } from './lib.mjs';
import { DepotLoads } from '../../src/art/depot-loads.js';
import { Geo } from '../../src/art/castle-kit.js';
import { yardStores } from '../../src/art/e05-dressing.js';
import { buildLighthouse, lighthouseMaterials } from '../../src/art/lighthouse.js';
import colliery from '../../src/missions/expansion/e04_black_rain.js';

function bounds(g, start = 0, count = g.attributes.position.count) {
  const box = new THREE.Box3(), p = new THREE.Vector3();
  for (let i = start; i < start + count; i++) box.expandByPoint(p.fromBufferAttribute(g.attributes.position, i));
  return box;
}

test('E04: the two rolling drums sit on their hoops inside the baths footprint', () => {
  const def = colliery.structures.find(s => s.id === 'drums_baths');
  const scene = new THREE.Scene();
  colliery.script.visuals({ scene, mission: colliery, structures: new Map([[def.id, { def }]]) });
  const mesh = scene.getObjectByName('e04:baths:drum');
  assert.equal(mesh.material.name, 'freight:drum');
  assert.ok(mesh.castShadow && mesh.receiveShadow);
  const g = mesh.geometry, n = g.attributes.position.count / 8;
  const boxes = Array.from({ length: 8 }, (_, i) => bounds(g, i * n, n));
  for (const [i, { min, max }] of boxes.entries()) {
    assert.ok(min.x >= def.x - def.w / 2 && max.x <= def.x + def.w / 2);
    assert.ok(min.z >= def.z - def.d / 2 && max.z <= def.z + def.d / 2);
    near(min.y, 0);
    near(max.y, i < 6 ? .88 : .584);
    for (let j = 0; j < i; j++) assert.ok(!boxes[i].intersectsBox(boxes[j]));
  }
});

test('E05: both lower cases support the transverse box at four sites, with one wood and one metal batch', () => {
  const loads = yardStores(new Geo('e05:yard-stores'), 73.4, 58.6);
  const group = new THREE.Group();
  loads.attach(group, 'test');
  assert.equal(group.children.length, 2);
  const wood = group.getObjectByName('test:fir');
  const g = wood.geometry, n = g.index.count / 3;
  const ray = new THREE.Raycaster();
  for (const x of [-.184, .184]) for (const z of [-.255, .255]) {
    ray.ray.origin.set(75.23 + x, .36, 58.6 + z);
    ray.ray.direction.set(0, -1, 0);
    g.setDrawRange(0, n * 2);
    near(ray.intersectObject(wood)[0].point.y, .34);
    ray.ray.origin.y = .32;
    ray.ray.direction.y = 1;
    g.setDrawRange(n * 2, n);
    near(ray.intersectObject(wood)[0].point.y, .34);
  }
  const drums = group.getObjectByName('test:drum');
  near(bounds(drums.geometry).max.y, .9);
});

test('E05/E08: cask and painted steel preserve support height, finish channels and unit normals', () => {
  const loads = new DepotLoads(), g = new THREE.Group();
  loads.cask(39.6, 60.7, .38, .9, .46);
  loads.drum(112, 93.2, 0x942e1f, .52, { height: .9 });
  loads.attach(g, 'test');
  const n = new THREE.Vector3(), v = new THREE.Vector2();
  for (const mesh of g.children) {
    const { position, normal, uv, color } = mesh.geometry.attributes;
    const b = bounds(mesh.geometry);
    near(b.min.y, 0);
    near(b.max.y, .90);
    assert.ok(mesh.material.vertexColors && color.normalized);
    assert.equal(color.count, position.count);
    for (let i = 0; i < position.count; i++) {
      near(n.fromBufferAttribute(normal, i).length(), 1);
      assert.ok(Number.isFinite(v.fromBufferAttribute(uv, i).length()));
    }
  }
});

test('M07: the first rope turn rests on the recessed paraffin lid, the next rests on it', () => {
  const M = lighthouseMaterials(), g = buildLighthouse();
  const deco = g.getObjectByName('kit:lighthouse:deco');
  const iron = deco.children.find(o => o.material === M.iron);
  const screen = deco.children.find(o => o.material === M.screen);
  const th = 100 * Math.PI / 180, v = new THREE.Vector3();
  const p = screen.geometry.attributes.position;
  let bottom = Infinity, top = -Infinity;
  for (let i = 0; i < p.count; ++i) {
    v.fromBufferAttribute(p, i);
    if (v.y >= 1) continue;
    bottom = Math.min(bottom, v.y);
    top = Math.max(top, v.y);
  }
  const ray = new THREE.Raycaster(new THREE.Vector3(3.704 * Math.cos(th), 1, 3.704 * Math.sin(th)), new THREE.Vector3(0, -1, 0));
  near(ray.intersectObject(iron)[0].point.y, bottom);
  near(top - bottom, .072);
});
