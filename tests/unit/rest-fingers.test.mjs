import { Vector3, MathUtils } from 'three';
import { eachCast } from './actor-fixture.mjs';
import { test, assert } from './lib.mjs';

function curl(h, digit, side) {
  const pos = name => h.bones[name + '_' + side].getWorldPosition(new Vector3());
  const p = [pos('hand'), ...['01', '02', '03', '04_leaf'].map(n => pos(digit + '_' + n))];
  const joints = p.slice(1).map((v, i) => v.clone().sub(p[i]));
  let arc = 0;
  for (let i = 1; i < joints.length; ++i) arc += joints[i - 1].angleTo(joints[i]);
  return MathUtils.radToDeg(arc);
}

test('empty hands rest with a gentle curl and the little finger tucked', async () => {
  await eachCast(['civ_tram_driver', 'sniper', 'driver', 'spy', 'grethe', 'afrika_v03'], async (actor, id) => {
    const h = await actor(id, 'm15');
    const idle = h.setAnim('idle', { fade: 0, loop: false });
    idle.paused = true;
    idle.time = idle.getClip().duration * .4;
    h.update(1 / 60);
    h.object.updateMatrixWorld(true);
    for (const side of ['r', 'l']) {
      const angles = ['index', 'middle', 'ring', 'pinky'].map(n => curl(h, n, side));
      if (id === 'grethe' && side === 'l') {
        // Her original left-hand take follows the small leather bag.
        assert.ok(angles.every(n => n > 56 && n < 64), id + ' bag grip');
      } else {
        assert.ok(angles.every(n => n > 45 && n < 115), id + ' ' + side + ' ' + angles);
        const nail = h.bones['thumb_03_' + side].getWorldPosition(new Vector3());
        const knuckle = h.bones['index_02_' + side].getWorldPosition(new Vector3());
        const opening = nail.distanceTo(knuckle);
        assert.ok(opening > .055 && opening < .080, id + ' ' + side + ' thumb spread ' + opening);
        assert.ok(angles[3] > angles[0] + 14, id + ' stagger');
      }
    }
  });
});
