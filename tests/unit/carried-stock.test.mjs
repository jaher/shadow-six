import { Group, Vector3 } from 'three';
import { assert, test } from './lib.mjs';
import { withActors } from './actor-fixture.mjs';
import { seedKey } from '../../src/core/mission-ids.js';
import { liftHint, takeLoad } from '../../src/abilities/bodies.js';
import { checkStock, releaseWeapon } from '../../src/art/fallen-weapon.js';

test('M00 drag and shoulder leave a fallen guard’s own stock on its original ground through cancellation and release', withActors(async actor => {
  const h = await actor('rifleman_v12', seedKey('m00'), 'guard_fuel');
  const scene = new Group(), root = new Group(), body = new Group(), w = h.weapon;
  scene.add(root); root.add(body); body.add(h.object);
  const world = { scene, time: 0, events: { emit() {} }, groundY: (x,z) => .04*x + .05*z };
  const c = { world, stance: 'stand', refreshAbilities() {} };
  const u = { world, alive: true, state: 'active' };
  const m = { root, real: { inner: h } };
  const frame = () => {
    if (h._looseStock) checkStock(h, u);
    h.update(1/30); scene.updateMatrixWorld(true);
    releaseWeapon(m, u, 0); scene.updateMatrixWorld(true);
  };
  h.setAnim('idle', { fade: 0 }); frame();
  Object.assign(u, { alive: false, state: 'dead', deathTime: 0 });
  h.setAnim('dead', { fade: 0 }); world.time = 3; frame();
  const at = w.getWorldPosition(new Vector3());
  const grab = liftHint(u, c, 'drag', 1);
  frame(); body.rotation.x = .61; body.position.y = .25;
  assert.ok(w.visible && w.getWorldPosition(new Vector3()).distanceTo(at) < 1e-6);
  assert.ok(w.parent === scene && !h.weapon);
  grab.clear(); frame();
  const down = w.matrixWorld.clone();
  takeLoad(c, u, 'drag', world);
  root.position.x += 2; frame();
  c.carryMode = 'shoulder'; root.position.y += 1.2; body.rotation.x = 2; frame();
  assert.ok(w.visible && w.matrixWorld.equals(down));
  u.state = 'dead'; u.carriedBy = null; root.position.y = 0; frame();
  assert.ok(w.visible && w.matrixWorld.equals(down));
}));

test('loading a dead guard mid-drag never invents a second rifle under the released body', withActors(async actor => {
  const h = await actor('rifleman_v12', seedKey('m00'), 'guard_fuel');
  const scene = new Group(), root = new Group(), w = h.weapon;
  scene.add(root); root.add(h.object);
  const u = { world: { scene, time: 5, groundY: () => 0 }, alive: false, state: 'carried', deathTime: 0 };
  const m = { root, real: { inner: h } };
  for (const state of ['carried','dead','carried','dead']) {
    u.state = state;
    h.setAnim(state === 'dead' ? 'dead' : 'idle', { fade: 0 });
    if (h._looseStock) checkStock(h, u);
    h.update(1/30); scene.updateMatrixWorld(true);
    releaseWeapon(m, u, 0);
    assert.ok(!w.visible && !h.weapon && !m._release);
  }
}));
