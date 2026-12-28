import { Group, Vector3 } from 'three';
import { assert, test } from './lib.mjs';
import { eachCast } from './actor-fixture.mjs';
import { createBoatCrew } from '../../src/art/boat-crew.js';
import { BoneGuard } from '../../src/art/pose-blend.js';
import { showPortrait } from '../../src/art/portrait.js';

// Keep the actual skinned actor, draw, arm solver and boat overlay.
// Only the renderer and the unrelated passengers are absent.
function seated(h) {
  const guard = new BoneGuard(), root = new Group();
  root.add(h.object);
  return {
    root, isReal: true, dispose() {},
    real: {
      inner: h, weaponName: () => h.weaponName,
      hasAnim: n => !!h.clip(n), getSocket: n => h.bones[n] || h.weapon.userData.sockets[n],
    },
    setAnim: (n, o) => h.setAnim(n, o),
    update(dt) {
      guard.restore();
      h.update(dt);
      this.overlay(this, dt, guard);
    },
  };
}

const shots = [
  [2, 94.747, 189.589, -.33651, [[78.724, 148.951], [79.704, 148.016]]], // M14 patrol
  [1, 126.635, 15.779, .95458, [[141.156, 42.833], [121.370, 35.934]]], // M20 barrels
];

test('the boat Sniper fires down the visible bore and keeps both boots planted through a second shot', async () => {
  await eachCast(shots, async (actor, [seat, x, z, heading, marks]) => {
    const h = await actor('sniper');
    showPortrait(h, 'sniper', true);
    const object3d = new Group(), m = seated(h);
    object3d.position.set(x, 0, z);
    object3d.rotation.y = Math.PI / 2 - heading;
    const u = { role: 'sniper', alive: true, state: 'inVehicle' };
    const boat = u.vehicle = {
      world: { time: 0 }, x, z, heading, driveable: true, isOpenBoat: true,
      model: { libType: 'rowboat', visual: { object3d } },
      def: { size: [3.6, 1.5], operators: ['diver'] }, occupants: seat === 2 ? [{}, u] : [u],
    };
    const crew = createBoatCrew(boat, { lookOf: p => p, createUnitModel: p => p === u ? m : {} });
    const step = () => {
      boat.world.time += 1 / 60;
      crew.update(1 / 60);
      object3d.updateMatrixWorld(true);
    };
    try {
      for (let i = 0; i < 55; ++i) step();
      assert.equal(crew.occupants.get(u).k, seat);
      const boots = [h.bones.foot_l, h.bones.foot_r];
      const feet = boots.map(b => b.getWorldPosition(new Vector3()));
      const muzzle = m.real.getSocket('muzzle'), prev = muzzle.getWorldPosition(new Vector3());
      for (const [tx, tz] of marks) {
        u.currentActionTarget = { x: tx, z: tz, interactKind: seat === 1 ? 'barrel' : null };
        u.currentActionId = 'sniper';
        for (let i = 0; i < 66; ++i) {
          u._animOverride = i < 36 ? { name: 'aim', t: (36 - i) / 60 } : { name: 'shoot' };
          step();
          const tip = muzzle.getWorldPosition(new Vector3());
          assert.ok(tip.distanceTo(prev) < .2, 'abrupt draw or traverse');
          prev.copy(tip);
          boots.forEach((b, j) => assert.ok(b.getWorldPosition(new Vector3()).distanceTo(feet[j]) < .002));
          if (i !== 35) continue;
          assert.ok(m.root.visible && h.weapon.visible && h.aimW > .99);
          const hit = new Vector3(tx, seat === 1 ? .8 : 1.4, tz);
          const local = h.weapon.worldToLocal(hit).sub(muzzle.position);
          assert.ok(local.z > 0 && Math.hypot(local.x, local.y) < .02);
          const pupil = h.weapon.worldToLocal(h._eyeInHead.clone().applyMatrix4(h.bones.Head.matrixWorld));
          assert.ok(Math.hypot(pupil.x, pupil.y - .095) < .003);
        }
      }
      for (let i = 0; i < 44; ++i) step();
      assert.equal(h.aimW, 0);
    } finally {
      crew.dispose();
    }
  });
});
