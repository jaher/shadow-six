import { Group } from 'three';
import { equipCA } from '../../src/art/characters/commandos_a/ca_runtime.js';
import { assert, test } from './lib.mjs';
import { withActors } from './actor-fixture.mjs';
import { UnitModel } from '../../src/art/unit-model.js';

test('M13 Green Beret stows the pistol when equipped prone, then draws in the requested grip', withActors(async actor => {
  const h = await actor('greenberet');
  equipCA(h, { colt1911: { root: new Group() } }, 'colt1911');
  const real = {
    entry: { runtime: 'commandos_a' }, inner: h,
    setWeapon(name) {
      assert.equal(name, h.weaponName);
      h.weapon.visible = true; // humanoid-real also reveals an existing prop
      return h.weapon;
    },
  };
  const select = (clip, visible) => {
    h.setAnim(clip, { transition: false, fade: 0 });
    UnitModel.prototype._weaponFor.call({ player: true, clip, real }, { weapon: 'colt1911' });
    assert.equal(h.weapon.visible, visible, clip);
  };
  select('crawl_idle_unarmed', false);
  select('prone_pistol_aim', true);
  assert.equal(h._wKey, 'pg:r');
  select('prone_pistol_shoot', true);
  select('crawl_unarmed', false);
  select('idle', false);
  h.setAnim('prone_pistol_aim');
  assert.equal(h._clipName, 'go_prone');
  assert.equal(h.weapon.visible, false);
  for (let i = 0; i < 80; ++i) h.update(1 / 60);
  assert.equal(h._clipName, 'prone_pistol_aim');
  assert.equal(h._wKey, 'pg:r');
  assert.equal(h.weapon.visible, true);
}));

test('Green Beret returns the Colt to the palm after standing knife use but stows it after a low approach', withActors(async actor => {
  const h = await actor('greenberet');
  const lib = { colt1911: { root: new Group() }, knife: { root: new Group() } };
  const model = {
    player: true, real: {
      entry: { runtime: 'commandos_a' }, inner: h,
      setWeapon(name) {
        const weapon = equipCA(h, lib, name);
        weapon.visible = true;
        return weapon;
      },
    },
  };
  function equip(clip, weapon) {
    h.setAnim(clip, { transition: false, fade: 0 });
    h.update(1 / 60);
    model.clip = clip;
    UnitModel.prototype._weaponFor.call(model, { weapon });
  }
  equip('stab', 'knife');
  equip('idle', 'colt1911');
  assert.equal(h.weapon.visible, true);
  assert.equal(h.weapon.parent, h.bones.hand_r);
  assert.ok(h.weapon.position.length() > .01, 'holster release uses a grip, not the wrist origin');
  equip('crawl_knife', 'knife');
  equip('crawl_idle_unarmed', 'colt1911');
  assert.equal(h.weapon.visible, false);
}));
