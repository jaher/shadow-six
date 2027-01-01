import { Box3, Group, Matrix4, Vector3 } from 'three';
import { checkpoints, crossingStuds, parisDefences, watchPosts } from '../../src/art/paris-defences.js';
import { rolledSections } from '../../src/art/wire-stock.js';
import { smallStack } from '../../src/art/street-sacks.js';
import { assert, near, test } from './lib.mjs';

test('Paris defences: independent pavement seats and interleaved joints around a bend', () => {
  const r = 1.1, floor = (x, z) => 0.014 * z - 0.048 * x;
  const make = () => smallStack({ x: 5, z: 9, heading: 0.6, length: 2.18, width: 0.37,
    height: 0.68, rows: 4, radius: r, floor });
  const a = make();
  assert.deepEqual(a, make());
  assert.equal(a.length, 16);
  const shapes = new Set();
  for (const [i, bag] of a.entries()) {
    const { x, y, z, bed, press, twist, form: [c, s, phase, h] } = bag;
    const course = Math.floor(i / 4);
    near(h, 0.17);
    near(y, floor(x, z) + (course + 0.5) * h);
    near(Math.hypot(c, s), 1);
    const curve = r - course * 0.0175;
    near(x + curve * s, 5);
    near(z - curve * c, 9);
    near(-1 / bed[2], curve);
    if (i % 4) {
      // Adjacent ends meet at the same station with 14 mm of take-up.
      const left = a[i - 1].bed;
      near((left[3] - bed[3]) * curve / r + left[1] - bed[0], 0.014);
    }
    if (course) {
      near(press[0], a[i - 4].press[1]);
      near(phase, a[i - 4].form[2] + 1.91);
    }
    shapes.add(twist.join());
  }
  assert.equal(shapes.size, a.length);
});

test('Paris defences: street furniture stays off the gameplay hull and seats the pivot on the pavement', () => {
  const group = new Group();
  const scene = parisDefences([], () => 0.035);
  const mounts = checkpoints.map(p => scene.checkpoint(...p));
  scene.partition();
  scene.watch(383.2, 136.5, 0.28, 'parvis');
  for (const p of watchPosts) scene.watch(...p);
  scene.finish(group);
  const pivot = [], steel = [], stacks = [];
  for (const mesh of group.children) {
    assert.equal(mesh.userData.surface, false);
    assert.equal(mesh.userData.clip, false);
    if (mesh.name === 'paris:obstacle') steel.push(mesh);
    if (mesh.name === 'paris:barrier_pivot') pivot.push(mesh);
    if (mesh.name.startsWith('paris:sandbags:')) stacks.push(mesh);
  }
  assert.equal(steel.length, 20);
  assert.equal(pivot.length, 10);
  for (const [i, mesh] of pivot.entries()) {
    const [x, z, angle] = checkpoints[i];
    near(mesh.position.x, x + Math.sin(angle) * 3.2);
    near(mesh.position.z, z - Math.cos(angle) * 3.2);
    near(mesh.position.y, mounts[i]);
    const box = new Box3().setFromObject(mesh);
    assert.ok(box.min.y <= mounts[i] && box.min.y > mounts[i] - 0.01);
    assert.ok(box.max.y > mounts[i] + 1.011);
  }
  let n = 0, ground = 0;
  for (const mesh of stacks) {
    assert.ok(mesh.castShadow && mesh.receiveShadow && mesh.customDepthMaterial && mesh.userData.aoMaterial);
    for (const key of ['bed', 'form', 'press', 'twist']) {
      const attr = mesh.geometry.attributes[key];
      assert.equal(attr.count, mesh.count);
      assert.ok(attr.array.every(Number.isFinite));
    }
    n += mesh.count;
    for (let i = 0; i < mesh.count; i++) if (!mesh.geometry.attributes.press.getX(i)) ground++;
  }
  assert.ok(stacks.length < 21);
  assert.deepEqual([n, ground], [450, 123]);
});

test('Paris defences: both flanges land on the shoe on each grade', () => {
  const group = new Group();
  const scene = parisDefences([], (x, z) => 0.045 + Math.cos(x * 1.7 + z) * 0.015);
  for (const p of checkpoints) scene.checkpoint(...p);
  scene.finish(group);
  const { square, ibeam } = rolledSections();
  const foot = square.attributes.position.count;
  const beam = ibeam.attributes.position;
  for (const mesh of group.children.filter(m => m.name === 'paris:obstacle')) {
    const pos = mesh.geometry.attributes.position;
    for (let j = 0; j < 3; ++j) {
      const start = j * (foot + beam.count);
      const box = new Box3();
      for (let i = 0; i < foot; ++i) box.expandByPoint(new Vector3().fromBufferAttribute(pos, start + i));
      for (let i = 0; i < beam.count; ++i) {
        if (beam.getY(i) !== 0) continue;
        const p = new Vector3().fromBufferAttribute(pos, start + foot + i);
        near(p.y, box.max.y - 0.001);
        assert.ok(box.containsPoint(p), 'projecting flange');
      }
    }
  }
});

test('Paris defences: crossing studs retain their diameter and stay on the carriageway', () => {
  const world = {
    terrain: { groundY: () => 1.7 },
    roads: { at: x => ({ zone: x < 0 ? 'kerb' : 'road' }) },
    _m15BridgeDecks: [],
  };
  const studs = crossingStuds(world, [[0, 0, 10.2, 2.8, 0], [10, 9, 5.4, 2.6, 0.12]]);
  assert.equal(studs.count, 38);
  const mat = new Matrix4();
  const p = new Vector3();
  for (let i = 0; i < studs.count; ++i) {
    studs.getMatrixAt(i, mat);
    p.setFromMatrixPosition(mat);
    assert.ok(p.x > 0);
    near(p.y, 1.735);
    near(mat.getMaxScaleOnAxis(), 1);
  }
  const box = new Box3().setFromBufferAttribute(studs.geometry.attributes.position);
  near(box.max.x, 0.071);
  assert.ok(box.min.y < 0 && box.max.y > 0);
});
