import * as THREE from 'three';
import { test, assert } from './lib.mjs';
import { createPickup, spawnMissionInteractables } from '../../src/entities/interactables.js';
import { buildMarkerProp } from '../../src/art/kit-props.js';
import { gameplayGeometry } from '../../src/engine/gameplay-geometry.js';
import { getMission } from '../../src/missions/index.js';
import { buildRafCrates } from '../../src/art/m04-dressing.js';
import { buildStoresPile } from '../../src/art/stores-pile.js';
import { buildExplosivesCase } from '../../src/art/explosives-case.js';
import { planCells } from '../../src/world/placement-visual.js';

function checkCase(mesh, w, h, d) {
  const drawn = mesh.geometry, measured = gameplayGeometry(drawn);
  assert.notEqual(drawn, measured);
  assert.equal(mesh.material.name, 'freight:fir');
  assert.equal(mesh.children.length, 0);
  assert.ok(mesh.receiveShadow && mesh.castShadow);
  drawn.computeBoundingBox();
  const { min, max } = drawn.boundingBox;
  assert.ok(Math.abs(min.y + mesh.position.y) < 1e-6);
  assert.ok(Math.abs(max.y + mesh.position.y - h) < 1e-6);
  assert.ok(min.x >= -w / 2 && max.x <= w / 2 && min.z >= -d / 2 && max.z <= d / 2);
  const uv = drawn.attributes.uv;
  let n = 0;
  for (let i = 0; i < uv.count; i++) if (uv.getX(i) >= .8) n++;
  assert.ok(n > 0 && n < uv.count);
  return measured;
}

test('freight: a portable case reaches the floor and preserves the pickup measurement', () => {
  const original = new THREE.BoxGeometry(.5, .35, .4).toNonIndexed();
  for (const kind of ['documents', 'bomb']) {
    const pickup = createPickup(kind, 12, 2, 4);
    assert.deepEqual(pickup.object3d.position.toArray(), [12, .18, 2]);
    const measured = checkCase(pickup.object3d, .5, .355, .4);
    assert.equal(measured.index, null);
    assert.deepEqual(measured.attributes.position.array, original.attributes.position.array);
  }
});

test('freight: landing and restoring a cigarette lure keeps the hand-sized packet and the old pick volume', () => {
  const pack = createPickup('cigarettes', 7, 4, 1, { pack:true });
  const box = new THREE.Box3().setFromObject(pack.object3d);
  assert.ok(Math.abs(box.min.y) < 1e-6);
  assert.ok(box.getSize(new THREE.Vector3()).distanceTo(new THREE.Vector3(.09, .03, .06)) < 1e-6);
  const old = gameplayGeometry(pack.object3d.geometry);
  old.computeBoundingBox();
  assert.ok(old.boundingBox.getSize(new THREE.Vector3()).distanceTo(new THREE.Vector3(.5, .35, .4)) < 1e-6);
});

test('freight: case and ammunition markers still measure five pieces with outboard hasps', () => {
  for (const kind of ['crate', 'ammo']) {
    const g = buildMarkerProp(kind);
    assert.equal(g.children.length, 1);
    const measured = checkCase(g.children[0], .71, .51, .55);
    assert.equal(measured.index.count, 5 * 36);
    measured.computeBoundingBox();
    const { min, max } = measured.boundingBox;
    assert.ok(min.distanceTo(new THREE.Vector3(-.355, -.01, -.275)) < 1e-6);
    assert.ok(max.distanceTo(new THREE.Vector3(.355, .51, .275)) < 1e-6);
  }
});

test('freight: the M04 drop carries a rolled snow cap that ends inside the lid, with no change to the measured boards', () => {
  const spec = getMission('m04').interactables.find(p => p.kind === 'crate');
  const build = theater => spawnMissionInteractables({add() {}}, {theater, interactables:[spec]})[0].object3d;
  const warm = build('desert'), cold = build('snow');
  assert.equal(warm.children.length, 1);
  assert.equal(cold.children.length, 2);
  const p = g => gameplayGeometry(g.children[0].geometry).attributes.position.array;
  assert.deepEqual(p(cold), p(warm));
  for (const marker of [warm, cold]) {
    assert.equal((planCells(marker, { maxY: .6, cell: .25, close: 0 }) ?? []).length, 0);
  }
  const cap = cold.getObjectByName('kit:marker:crate:snow');
  assert.equal(cap.userData.clip, false);
  const { position, normal } = cap.geometry.attributes;
  let highest = 0;
  for (let i = 0; i < position.count; i++) {
    const x = Math.abs(position.getX(i)), z = Math.abs(position.getZ(i)), y = position.getY(i);
    highest = Math.max(highest, y);
    assert.ok(normal.getY(i) > 0 && x < .306 && z < .265);
    if (x > .294 || z > .253) assert.ok(y < .485 && y > .462);
  }
  assert.ok(highest > .542 && highest < .58);
});

test('freight: the M19 label sits on the chest, with the mark only on its front and no printed bevels', () => {
  const spec = getMission('m19').structures.find(s => s.id === 'crate_bombs');
  const chest = buildExplosivesCase(spec);
  assert.equal(chest.children.length, 5);
  let n = 0;
  for (const mesh of chest.children) {
    assert.notEqual(mesh.geometry, gameplayGeometry(mesh.geometry));
    const { position, normal, aFreight } = mesh.geometry.attributes;
    assert.equal(aFreight.count, position.count);
    for (let i = 0; i < aFreight.count; i++) {
      if (!aFreight.getZ(i)) continue;
      assert.equal(aFreight.getZ(i), -3);
      assert.equal(normal.getZ(i), 1);
      assert.ok(Math.abs(position.getZ(i) - (spec.d/2-.023)) < 1e-6);
      n++;
    }
  }
  assert.equal(n, 4);
});

test('freight: remote charges stay inside the turned M19 case, including the outermost bends of the rope', () => {
  const m = getMission('m19');
  const chest = m.structures.find(s => s.id === 'crate_bombs');
  const s = m.items.find(o => o.id === 'bombs_crate');
  const item = createPickup(s.itemId, s.x, s.z, s.count).object3d;
  const p = item.geometry.attributes.position, v = new THREE.Vector3();
  for (let i=0; i<p.count; i++) {
    v.fromBufferAttribute(p, i).add(item.position).sub(new THREE.Vector3(chest.x, 0, chest.z));
    assert.ok(Math.abs(v.x*Math.sin(chest.rot) + v.z*Math.cos(chest.rot)) < chest.d/2-.033);
    assert.ok(v.y > -1e-6 && v.y < chest.h-.07);
  }
});

test('freight: both air drops keep all four metal straps attached to the original cases', () => {
  for (const id of ['m04','m07']) {
    const spec = getMission(id).structures.find(o => o.variant === 'raf_crates');
    const g = buildRafCrates(spec), tie = g.getObjectByName('RAF case bindings');
    assert.equal(tie.userData.clip, false);
    assert.equal(tie.material.name, 'freight:fir');
    const core = new THREE.Box3();
    g.traverse(o => {
      if (o.isMesh && /planks/.test(o.material.name)) core.expandByObject(o, true);
    });
    assert.ok(!core.isEmpty());
    const box = new THREE.Box3().setFromObject(tie, true);
    assert.ok(Math.abs(box.min.y) < 1e-6);
    assert.ok(Math.abs(box.max.y - core.max.y - .004) < 1e-6);
    assert.ok(core.expandByScalar(.04).containsBox(box));
    const snow = g.children.find(m => m.material?.name === 'dressing:snow');
    const cap = gameplayGeometry(snow.geometry);
    cap.computeBoundingBox();
    assert.equal(new THREE.Box3().setFromObject(g).max.y, cap.boundingBox.max.y);
  }
});

test('freight: the lashed load has a continuous hem and keeps all five old measuring batches', () => {
  let n = 0;
  for (const id of ['m07','m18']) {
    for (const spec of getMission(id).structures.filter(s => s.variant === 'stores_pile')) {
      const group = buildStoresPile(spec);
      const parts = group.children.filter(o => o.isMesh);
      assert.equal(parts.length, 5);
      for (const mesh of parts) {
        const g = mesh.geometry;
        assert.notEqual(gameplayGeometry(g), g);
        assert.ok([...g.attributes.position.array].every(Number.isFinite));
      }
      const tarp = parts.find(m => m.geometry.type === 'BoxGeometry').geometry;
      tarp.computeBoundingBox();
      const original = parts.map(m => gameplayGeometry(m.geometry));
      for (const g of original) g.computeBoundingBox();
      assert.equal(new THREE.Box3().setFromObject(group).max.y, Math.max(...original.map(g => g.boundingBox.max.y)));
      assert.ok(Math.abs(tarp.boundingBox.min.y - .065) < 1e-6);
      const { position: p, normal } = tarp.attributes;
      const edges = new Map();
      for (let i = 0; i < p.count; i++) {
        const q = new THREE.Vector3().fromBufferAttribute(p, i).toArray().map(x => x.toFixed(5)).join('/');
        const v = new THREE.Vector3().fromBufferAttribute(normal, i);
        if (edges.has(q)) assert.ok(v.dot(edges.get(q)) > .9999);
        edges.set(q, v);
      }
      assert.ok(edges.size < p.count - 200);
      n++;
    }
  }
  assert.equal(n, 4);
});
