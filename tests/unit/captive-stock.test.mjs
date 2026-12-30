import { Group, Vector3 } from 'three';
import { assert, test } from './lib.mjs';
import { withActors } from './actor-fixture.mjs';
import { seedKey } from '../../src/core/mission-ids.js';
import { fitDisplay, clearLooseStock } from '../../src/art/field-arms.js';
import { showPortrait } from '../../src/art/portrait.js';
import { checkStock, releaseWeapon } from '../../src/art/fallen-weapon.js';
import { knockOut, cuff, takePuppet, releasePuppet, rouse, rearmStep, bcdSerialize, bcdDeserialize } from '../../src/ai/bcd-enemy.js';
import { ROOMS, HOIST_HOUSE } from '../../src/missions/expansion/e05_cold_iron.js';

function guard(h, x, z, heading, house) {
  const scene = new Group(), root = new Group(), w = h.weapon;
  scene.add(root); root.add(h.object);
  const world = { scene, time: 0, rules: { id: 'BCD' }, events: { emit() {} }, groundY: () => 0,
    placement: { structures: house ? [house] : [] } };
  const u = { x, z, heading, spawn: { heading }, world, alive: true, state: 'active', weapon: 'rifle' };
  const m = { root, real: { inner: h } };
  const step = (clip, frames = 1) => {
    root.position.set(u.x, 0, u.z); root.rotation.y = Math.PI / 2 - u.heading;
    h.setAnim(clip, { fade: 0 });
    for (let i = 0; i < frames; i++) {
      world.time += 1/30;
      if (h._looseStock) checkStock(h, u);
      h.update(1/30); scene.updateMatrixWorld(true);
      releaseWeapon(m, u, 0); scene.updateMatrixWorld(true);
    }
  };
  return { u, world, root, w, step };
}

function fixed(w, mat) {
  assert.ok(w.visible);
  for (let i = 0; i < 16; i++) assert.ok(Math.abs(w.matrixWorld.elements[i] - mat.elements[i]) < 1e-6);
}

test('B00 keeps one rifle on the ground through cuff, control, transport, re-knock and the entire rearm timer', withActors(async actor => {
  const h = await actor('rifleman_v28', seedKey('b00'), 'ko_gb');
  showPortrait(h, h.info.id, true);
  const { u, world, root, w, step } = guard(h, 8, 11, -Math.PI/2), c = {};
  step('idle', 12);
  knockOut(u, c, world);
  step('dead', 30);
  const down = w.matrixWorld.clone();
  assert.ok(w.parent === world.scene && h.weapon === null && !h.portrait.sling.mesh.visible);
  cuff(u, c, world);
  step('dead'); takePuppet(u, c, world); step('idle', 10);
  fixed(w, down);
  u.x += 3; u.heading += 1;
  step('walk', 15); fixed(w, down);
  releasePuppet(c, world); step('dead'); fixed(w, down);
  const saved = bcdSerialize(u);
  showPortrait(h, h.info.id, false);
  showPortrait(h, h.info.id, true);
  root.visible = false;
  u.state = 'carried'; step('dead'); fixed(w, down);
  u.state = 'bound'; root.visible = true;
  rouse(u, world); step('idle');
  rearmStep(u, 10, world); step('walk'); fixed(w, down);
  knockOut(u, c, world); step('dead'); fixed(w, down);
  rouse(u, world); u.x = 8;
  rearmStep(u, u._rearm.t - .001, world); step('idle'); fixed(w, down);
  rearmStep(u, .01, world); step('idle');
  assert.ok(h.weapon === w && w.parent === h.object && w.visible && !h._looseStock);
  assert.ok(h.portrait.sling.mesh.visible);
  assert.ok(h.portrait.held?.root === w);
  bcdDeserialize(u, saved);
  step('dead'); fixed(w, down);
  assert.deepEqual(bcdSerialize(u), saved);
}));

test('E05 rebuilds a loaded captive’s issued weapon inside the original room and above its boards', withActors(async actor => {
  for (const [id, body, x, z, heading, house] of [
    ['k1', 'rifleman_v24', 60.168, 87.53, Math.PI / 2, ROOMS.keeper],
    ['cs1', 'sentry_v03', 65.337, 86.236, .41865, HOIST_HOUSE[0]],
  ]) {
    const h = await actor(body, seedKey('e05'), id);
    const { u, w, step } = guard(h, x, z, heading, house);
    bcdDeserialize(u, { ko: 'bound', weapon: null, droppedWeapon: 'rifle', dropAt: { x, z } });
    u.x += 9; u.heading += 1;
    step('dead');
    const p = new Vector3(), r = house.room;
    let low = Infinity, side = Infinity;
    for (let i = 0; i < w.geometry.attributes.position.count; i++) {
      w.getVertexPosition(i, p).applyMatrix4(w.matrixWorld);
      low = Math.min(low, p.y - .03);
      side = Math.min(side, Math.min(p.x - r.x0, r.x1 - p.x, p.z - r.z0, r.z1 - p.z) - house.width);
    }
    assert.ok(low > -.002 && low < .025 && side > 0, id + ' floor ' + low + ' wall ' + side);
  }
}));

test('B00 loose rifle rests bolt-up on either detail mesh without its guard in view', withActors(async actor => {
  const h = await actor('rifleman_v28', seedKey('b00'), 'ko_gb');
  const { u, world, root, w, step } = guard(h, 8, 11, -Math.PI/2);
  const tactical = w.geometry, p = new Vector3();
  try {
    for (const [dx, dz] of [[0,0], [.32,-.11], [-.13,.22]]) {
      world.groundY = (x, z) => dx*(x-8) + dz*(z-11);
      bcdDeserialize(u, { ko: 'bound', weapon: null, droppedWeapon: 'rifle', dropAt: { x: 8, z: 11 } });
      root.visible = false;
      step('dead');
      const d = h._looseStock, at = w.matrixWorld.clone();
      assert.ok(d && w.parent === world.scene);
      for (const near of [false, true, false]) {
        fitDisplay(d.look, near ? w : null);
        assert.equal(w.geometry !== tactical, near);
        fixed(w, at);
        let low = Infinity, rear = Infinity, front = Infinity, bolt = Infinity;
        for (let i = 0; i < w.geometry.attributes.position.count; i++) {
          w.getVertexPosition(i, p);
          const { x, z } = p;
          p.applyMatrix4(w.matrixWorld);
          const y = p.y - world.groundY(p.x,p.z);
          low = Math.min(low, y);
          if (Math.abs(z + .224) < .012) rear = Math.min(rear,y);
          if (Math.abs(z - .460) < .012) front = Math.min(front,y);
          if (x < -.05) bolt = Math.min(bolt,y);
        }
        assert.ok(low > 0 && low < .004 && bolt > .06 && bolt < .13, 'stock ' + low + ' bolt ' + bolt);
        if (near) assert.ok(Math.max(rear, front) < .003, 'both sling eyes supported');
      }
      rouse(u, world);
      rearmStep(u, 5, world);
      step('idle');
      assert.ok(h.weapon === w && w.parent === h.object && w.geometry === tactical);
    }
  } finally { clearLooseStock(h); }
}));
