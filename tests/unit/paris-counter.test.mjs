import { test } from './lib.mjs';
import assert from 'node:assert/strict';
import { Box3, MeshStandardMaterial, Vector3 } from 'three';
import { maraisCounter } from '../../src/art/paris-counter.js';

test('Marais stoneware sits on the oak board behind a single outward-facing shop window', () => {
  const brass = new MeshStandardMaterial();
  const c = maraisCounter({ cx:430.58, cy:1.12, cz:71.77, vw:1.85, vh:1.48, nx:1, nz:0 }, brass);
  assert.equal(c.children.length, 5);
  c.updateMatrixWorld(true);
  const byName = name => c.children.find(m => m.material.name === 'paris:' + name);
  const glass = byName('charcuterie_front_glass'), pots = byName('stoneware');
  assert.ok(glass.material.transparent && !glass.material.depthWrite);
  assert.ok(glass.getWorldDirection(new Vector3()).x > .9999);
  const box = new Box3().setFromObject(c);
  assert.ok(box.max.x <= 430.58 + .34501 && box.min.x >= 430.58 - .006);
  assert.ok(box.min.y > .35 && box.max.y < 1.89);
  const geo = pots.geometry;
  geo.computeBoundingBox();
  assert.ok(Math.abs(geo.boundingBox.min.y + .43) < .00001);
  assert.ok(geo.boundingBox.min.z > 0 && geo.boundingBox.max.z < .291); // clear of brass rail
  assert.equal(geo.getAttribute('position').count, geo.getAttribute('color').count);
  assert.ok(pots.receiveShadow && c.children.some(m => m.material === brass));
  for (const { geometry, position } of c.children) {
    for (const a of Object.values(geometry.attributes)) assert.ok(a.array.every(Number.isFinite));
    if (geometry !== glass.geometry) {
      geometry.computeBoundingBox();
      assert.ok(geometry.boundingBox.max.z + position.z < glass.position.z);
    }
  }
});
