// View rays into the drawn masonry and the geometry used to stamp a wall
// answer different questions. Check both, including the backs of the sills.
import { Mesh, Raycaster, Vector3 } from 'three';
import { test, assert, near } from './lib.mjs';
import { dTower } from '../../src/art/m21-castle.js';
import { Geo, castleFaces, segFrame } from '../../src/art/castle-kit.js';
import { faced } from '../../src/art/castle-faces.js';
import { light, pairedLight } from '../../src/art/castle-lights.js';
import { gameplayGeometry } from '../../src/engine/gameplay-geometry.js';

const face = { t: [1, 0], n: [0, 1], at: (u, w) => [u, w] };

function wall() {
  const g = new Geo(11);
  g.box('ashlar', 0, 2, -0.25, 9, 4, 0.5);
  if (castleFaces()) {
    light(g, face, 0, 1, 1.3, 1.4, { rise: 0.65 });
    light(g, face, -2, 1, 1, 1, { roundel: true });
    light(g, face, 2, 1, 0.16, 1.5, { loop: true, cross: 0.78 });
    pairedLight(g, face, 3.45, 1.25, 0.47, 0.96, false);
  }
  // An infill built later must not accidentally seal the window.
  g.box('field', 0, 2, -0.08, 8.5, 4, 0.04);
  return g.build('test');
}

function probe(root, x, y, z = 0.6, direction = new Vector3(0, 0, -1)) {
  const ray = new Raycaster(new Vector3(x, y, z), direction);
  const hit = ray.intersectObject(root).find((h) => {
    const m = h.object.material;
    return (Array.isArray(m) ? m[h.face.materialIndex] : m).visible;
  });
  assert.ok(hit, `No visible surface at ${x},${y},${z}`);
  return hit;
}

test('stone lights • the arch and cross arms recess through the wall and its infill, but keep closed backs', () => {
  const v = faced(wall);
  for (const [x, y] of [
    [0, 1.23],
    [0.12, 2.77],
    [-1.82, 1.62],
    [2, 1.31],
    [1.8, 1.743],
  ]) {
    const { point } = probe(v, x, y);
    assert.ok(point.z < -0.13 && point.z > -0.24, `${x},${y} struck at ${point.z}`);
  }
  // The stone spandrels survive outside the carved curve.
  for (const [x, y] of [
    [0.62, 2.96],
    [-2.449, 1.95],
    [2.32, 1.42],
  ]) {
    assert.ok(probe(v, x, y).point.z >= -0.003);
  }
  const sill = probe(v, 3.45, 0.97, 0.101, new Vector3(0, 1, 0));
  assert.ok(sill.face.normal.y < -0.99);
  near(sill.point.y, 1.0875, 1e-5);
});

test('stone lights • the lead grid spans physical metres without carrying colour or UVs across panes', () => {
  const mesh = faced(wall).getObjectByName('test:iron');
  const g = mesh.geometry;
  assert.equal(g.groups.length, 2);
  const [a, b] = g.groups;
  assert.equal(a.start, 0);
  assert.equal(a.count, b.start);
  assert.equal(b.start + b.count, g.attributes.position.count);
  assert.equal(mesh.material[b.materialIndex].name, 'castle:leaded');
  const { color, uv, coat, position, normal } = g.attributes;
  assert.ok(coat.normalized);
  const widths = new Set();
  for (let i = b.start; i < b.start + b.count; i++) {
    assert.equal(coat.getX(i), 0);
    assert.ok(normal.getZ(i) > 0.999);
    assert.equal(color.getZ(i), color.getZ(i - (i % 3)));
    const j = i % 3 === 2 ? i - 2 : i + 1;
    near((uv.getX(i) - uv.getX(j)) * color.getX(i), position.getX(i) - position.getX(j), 1e-5);
    near((uv.getY(i) - uv.getY(j)) * color.getY(i), position.getY(i) - position.getY(j), 1e-5);
    widths.add(Math.round(100 * color.getX(i)));
  }
  assert.deepEqual(
    [...widths].sort((a, b) => a - b),
    [47, 100, 130]
  );
});

test('stone lights • changing visible recesses cannot change the collision wall or turn a window into a sight line', () => {
  const reference = wall(),
    drawn = faced(wall);
  const index = new Map(reference.children.map((m) => [m.name, m.geometry.attributes.position]));
  for (const m of drawn.children) {
    const original = gameplayGeometry(m.geometry);
    const expected = index.get(m.name);
    if (expected) {
      assert.deepEqual(original.attributes.position.array, expected.array);
      near(probe(new Mesh(original), 0.17, 1.31).point.z, m.name === 'test:ashlar' ? 0 : -0.06, 1e-5);
      index.delete(m.name);
    } else assert.equal(original.attributes.position?.count ?? 0, 0);
  }
  assert.equal(index.size, 0);
});

test('stone lights • both straight returns and curved eaves are closed above a D tower gallery viewed from below', () => {
  for (const inside of [[0, 8], [0, -8]]) {
    const F = segFrame([-6, 0], [6, 0], inside);
    const group = faced(() => {
      const g = new Geo('tower');
      dTower(g, F, 6, 3, { top: 11.4 });
      return g.build('tower');
    });
    // The soffit must extend behind the plane at w = 2.5. A view up
    // through its back otherwise sees the sky, even with intact slates.
    for (const [u, w] of [[-3.58, 2.45], [3.5, 2.24], [0, 1.86], [0, 6.06]]) {
      const [x, z] = F.at(6 + u, w);
      const hit = probe(group, x, 12.82, z, new Vector3(0, 1, 0));
      near(hit.point.y, 13.15, 1e-5);
      assert.ok(hit.face.normal.y < -.999);
    }
  }
});
