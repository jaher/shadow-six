import * as THREE from 'three';
import { assert, test, near } from './lib.mjs';
import { getMission } from '../../src/missions/index.js';
import { buildOccupation } from '../../src/art/m21-occupation.js';


const p = new THREE.Vector3(), ray = new THREE.Raycaster();

function contact(mesh, x, y, z) {
  for (const sign of [-1, 1]) {
    ray.set(p.set(x, y - sign * .002, z), new THREE.Vector3(0, sign, 0));
    const hit = ray.intersectObject(mesh, false)[0];
    assert.ok(hit, [mesh.name, x, y, z, sign].join(' '));
    near(hit.point.y, y, .00003);
  }
}

test('M21: six supply drums and eight pressed cans fit their individual yard footprints', () => {
  const fuel = buildOccupation(getMission('m21')).getObjectByName('m21:stores:drum');
  const { position, normal } = fuel.geometry.attributes;
  assert.equal(fuel.material.name, 'freight:drum');
  assert.ok(fuel.geometry.index.count < 24000 * 3);
  const boxes = Array.from({ length: 14 }, () => new THREE.Box3());
  for (let j = 0; j < position.count; j++) {
    p.fromBufferAttribute(position, j);
    if (p.x > 90) {
      const i = Math.round((p.x - 105.4) / .66) + 1, row = p.z < 52 ? 0 : 1;
      assert.ok(i >= 0 && i <= 2);
      assert.ok(Math.hypot(p.x - (105.4 + (i-1)*.66), p.z - (51.67 + .66*row)) < .29201);
      boxes[i*2 + row].expandByPoint(p);
    } else {
      const i = Math.round((p.x - 76.46) / .36);
      assert.ok(i >= 0 && i <= 3 && Math.abs(p.x - (76.46 + .36*i)) < .173);
      assert.ok(Math.abs(p.z - 32.98) < .09);
      // The contact planes coincide. The upper flat base faces down.
      const upper = Math.abs(p.y - .47) < 1e-6 ? normal.getY(j) < 0 : p.y > .47;
      boxes[6 + i*2 + Number(upper)].expandByPoint(p);
    }
  }
  boxes.forEach(({ min, max }, i) => {
    near(min.y, i < 6 ? 0 : (i % 2) * .47, .00001);
    near(max.y, i < 6 ? .91 : (1 + i % 2) * .47, .00001);
  });
  for (let i = 0; i < 4; i++) for (const z of [-.044, 0, .044]) {
    contact(fuel, 76.46 + i * .36, .47, 32.98 + z);
  }
});

test('M21: each upper ammunition case meets both skids along the underlying lid', () => {
  const ammo = buildOccupation(getMission('m21')).getObjectByName('m21:stores:fir');
  const position = ammo.geometry.attributes.position;
  const size = position.count / 6;
  assert.equal(ammo.material.name, 'freight:fir');
  assert.ok(Number.isInteger(size));
  for (let i = 0; i < 6; i++) {
    const box = new THREE.Box3(), y = (i % 3) * .3;
    for (let j = 0; j < size; j++) box.expandByPoint(p.fromBufferAttribute(position, i*size + j));
    near(box.min.y, y);
    near(box.max.y, y + .3);
    const center = 80.6 + (i < 3 ? -.375 : .375);
    assert.ok(box.min.x > center - .375 && box.max.x < center + .375);
    if (i % 3 === 2) continue;
    const x = (box.min.x + box.max.x) / 2;
    for (const dx of [-.195,.195]) for (const dz of [-.095,.095]) {
      contact(ammo, x + dx, y + .3, 33.2 + dz);
    }
  }
});
