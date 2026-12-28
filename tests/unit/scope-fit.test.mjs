import { Group, Vector3 } from 'three';
import { assert, test } from './lib.mjs';
import { eachCast } from './actor-fixture.mjs';
import { stockFor } from '../../src/art/characters/commandos_a/shoulder-rig.js';
import { UnitModel } from '../../src/art/unit-model.js';
import { proneGround } from '../../src/art/prone-ground.js';
import { showPortrait } from '../../src/art/portrait.js';
import { shotTargetHeight } from '../../src/abilities/common.js';

// Relative coordinates at the end of the live aim. M04's moving
// victim turns the root again in the exact tick that fires the shot.
const cases = [
  ['M21 roof', 4, 19.5, 0, 6.5],
  ['E07 tower', 0, 5.6, 30, -24.4],
  ['M04 patrol', 0, 19.872, 0, 25.539, .016],
  ['M15 drum', 0, 17.4, 0, -4.3],
];

test('the bore, scope and visible support hand agree at the report', async () => {
  await eachCast(cases, async (actor, [label, y, x, height, z, correction = 0]) => {
    const h = await actor('sniper');
    showPortrait(h, 'sniper', true);
    const root = new Group(), state = {};
    root.add(h.object);
    root.position.y = y;
    const yaw = Math.atan2(x, z);
    const kneel = label === 'M15 drum';
    const target = { x, y: height, z, interactKind: kneel ? 'barrel' : null };
    const mark = new Vector3(x, height + shotTargetHeight(target), z);
    const unit = { x: 0, y, z: 0, currentActionTarget: target };
    const dt = 1 / 60, groundY = () => y;
    const action = { root, unit, real: { inner: h }, _recoilAge: 0 };
    const play = clip => {
      action.clip = clip;
      h.setAnim(clip, { transition: false, loop: true, fade: 0 });
    };
    const step = () => {
      root.updateMatrixWorld(true);
      UnitModel.prototype._aimRifle.call(action, dt);
      h.update(dt);
      if (!kneel) proneGround(state, {
        root, body: h.object, bones: h.bones, dt, prone: true, groundY,
        aimLeft: unit._animOverride?.t, braced: h.braceWeight > .98,
      });
      root.updateMatrixWorld(true);
    };
    if (!kneel) {
      root.rotation.y = yaw + 2.9;
      play('crawl_idle');
      for (let i = 0; i < 24; ++i) step();
    }
    action.anim = 'aim';
    root.rotation.y = yaw - correction;
    // A rapid second order can arrive during the previous bolt cycle.
    play(kneel ? 'kneel_shoot' : correction ? 'prone_shoot' : 'prone_aim');
    for (let i = 36; i > 0; --i) {
      unit._animOverride = { name: 'aim', t: i * dt };
      step();
    }
    for (let release = 0; release <= 1; ++release) {
      if (release) {
        root.rotation.y = yaw;
        action.anim = 'shoot';
        unit._animOverride = { name: 'shoot', t: .28 };
        target.x += 1; // post-damage body relocation
        if (!kneel) play('prone_shoot');
        step();
      }
      const gun = h.weapon;
      const aim = gun.worldToLocal(mark.clone()).sub(gun.userData.sockets.muzzle.position);
      const miss = Math.hypot(aim.x, aim.y);
      assert.ok(aim.z > 0 && miss < .025, `${label} release ${release} miss ${miss}`);
      const pupil = h._eyeInHead.clone().applyMatrix4(h.bones.Head.matrixWorld);
      const eye = gun.worldToLocal(pupil);
      assert.ok(Math.hypot(eye.x, eye.y - .095) < .003, label + ' eye');
      const stock = stockFor(h);
      const support = new Vector3(...stock.forearm).multiplyScalar(.001);
      support.z += kneel ? h.gripZ : stock.support * .001 + h.foreEndSlide;
      const hand = gun.worldToLocal(h.bones.hand_l.getWorldPosition(new Vector3()));
      assert.ok(hand.distanceTo(support) < .004, label + ' support wrist ' + hand.distanceTo(support));
      if (y) {
        const position = gun.geometry.attributes.position, p = new Vector3();
        let floor = Infinity;
        for (let i = 0; i < position.count; ++i) {
          floor = Math.min(floor, p.fromBufferAttribute(position, i).applyMatrix4(gun.matrixWorld).y - y);
        }
        assert.ok(floor > .02, `${label} barrel clearance ${floor}`);
      }
    }
  });
});
