import { Group, Vector3 } from 'three';
import { T } from '../../src/world/grid.js';
import { assert, test } from './lib.mjs';
import { eachCast, withActors } from './actor-fixture.mjs';
import { seineLaunch } from '../../src/art/seine-launch.js';
import { createBoatCrew, gripPoint } from '../../src/art/boat-crew.js';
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

// M15 uses its own display hull. The library model remains hidden and
// keeps the old collision extents, so attaching the pilot there loses him.
test('the Seine pilot climbs at the bay, clears the roof and keeps both hands on the wheel', withActors(async actor => {
  const h = await actor('marine'), m = seated(h);
  const mat = {}, hull = seineLaunch({ paint: mat, timber: mat, metal: mat, canvas: mat, glass: {transparent:true} });
  const launch = hull.object3d, wheel = launch.getObjectByName('vedette:wheel');
  const u = { role: 'diver', alive: true, boardFrom: { t: 1, swim: true, x: -3.316, z: -1.652 } };
  const hidden = new Group();
  hidden.visible = false;
  const v = u.vehicle = {
    world: { time: 1 }, x: 0, z: 0, driveable: true, heading: 0, def: { size: [8, 2.6], operators: ['diver'] },
    model: { libType: 'patrolboat', displayHull: hull, visual: { object3d: hidden } },
    driver: u, occupants: [u],
  };
  const crew = createBoatCrew(v, { lookOf: p => p, createUnitModel: () => m });
  try {
    let first, last, high = 0;
    for (let i = 0; i < 360; i++) {
      const dt = 1 / 60;
      v.world.time += dt;
      v.heading += dt * (i < 235 ? 0 : i < 295 ? 1 : -1);
      crew.update(dt);
      launch.updateMatrixWorld(true);
      assert.ok(launch.getObjectById(m.root.id));
      if (i === 1) assert.ok(m.root.position.x < -3, 'start alongside the ladder before the helm');
      const eye = h.bones.Head.getWorldPosition(new Vector3());
      if (eye.x > -1 && eye.z > -1.28 && eye.z < .45) high = Math.max(high, eye.y);
      if (i === 292) first = wheel.rotation.z;
      if (i < 232) continue;
      assert.ok(m.root.visible);
      assert.ok(crew.rig.gripErr < .001);
      for (const s of ['l', 'r']) {
        const p = wheel.worldToLocal(gripPoint(h.bones, s));
        assert.ok(Math.abs(Math.hypot(p.x, p.y) - .186) < .015 && Math.abs(p.z) < .025);
      }
      last = wheel.rotation.z;
    }
    assert.ok(high > 1.5 && high < 2, 'head height in the cabin ' + high);
    assert.ok(first > .21 && last < -.21, 'wheel follows port and starboard turns');
  } finally {
    crew.dispose();
    hull.dispose();
  }
}));


test('three landing heights carry through to the first frame aboard the Seine launch', withActors(async actor => {
  const mat = {}, hull = seineLaunch({ paint: mat, timber: mat, metal: mat, canvas: mat, glass: {transparent:true} });
  hull.object3d.position.y = -2.75;
  const h = await actor('marine');
  try {
    for (const [x, z, y, stair] of [
      [-3.741, -3.158, -2.261, true], [-3.361, -4.638, -2.135, true], [-3.661, .872, -3.22, false],
    ]) {
      const u = { role: 'diver', alive: true, boardFrom: { t: 1, x, z } };
      const m = seated(h);
      const v = u.vehicle = {
        world: {
          time: 1, groundY: () => 0, seineCamera: {}, grid: { terrainAt: () => T.SHALLOW },
          shelfRoadAt: () => stair ? () => y : null, terrain: { surfaceAt: () => -3.22 },
        },
        x: 0, z: 0, driveable: true, heading: 0, def: { size: [8, 2.6], operators: ['diver'] },
        model: { libType: 'patrolboat', displayHull: hull }, driver: u, occupants: [u],
      };
      const crew = createBoatCrew(v, { lookOf: p => p, createUnitModel: () => m });
      try {
        crew.update(1/60);
        const pos = m.root.getWorldPosition(new Vector3());
        assert.ok(Math.abs(pos.y - y) < .02, 'start on the drawn landing, got ' + pos.y);
      } finally {
        crew.dispose();
      }
    }
  } finally {
    hull.dispose();
  }
}));
