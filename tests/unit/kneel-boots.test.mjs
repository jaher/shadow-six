import { Matrix4, Vector3 } from 'three';
import { test, assert } from './lib.mjs';
import { eachCast } from './actor-fixture.mjs';
import { showPortrait } from '../../src/art/portrait.js';

test('M16 forward boot passes outside the hip and both knees stay on the actor plane', async () => {
  await eachCast(['crawl_idle', 'idle'], async (actor, from) => {
    const h = await actor('sniper', 'm16'), low = from === 'crawl_idle';
    h.object.position.set(36.5, .72, 136.2);
    h.object.rotation.set(.11, 3.44, -.047, 'YXZ');
    h.setLOD('LOD0');
    h.setAnim(from, { fade: 0, transition: false });
    for (let i = 0; i < 38; i++) h.update(1 / 60);
    showPortrait(h, 'sniper', true);
    const body = h.parts.LOD0, list = [], p = new Vector3();
    const ids = body.geometry.attributes.skinIndex;
    for (let i = 0; i < ids.count; ++i) {
      const bone = body.skeleton.bones[ids.getX(i)].name;
      if (/^(?:thigh|calf|foot|ball)_[lr]$/.test(bone)) list.push(i);
    }
    assert.ok(list.length > 1000);
    const plane = new Matrix4(), last = new Vector3();
    h.object.updateMatrixWorld(true);
    h.bones.calf_l.getWorldPosition(last);
    for (const [clip, fade, frames] of [['kneel_shoot', low ? .46 : .36, 41], [from, low ? .42 : .32, 42]]) {
      h.setAnim(clip, { loop: true, fade, transition: !low });
      for (let f = 0; f < frames; f++) {
        h.update(1 / 60);
        h.object.updateMatrixWorld(true);
        plane.copy(h.object.matrixWorld).invert().multiply(body.matrixWorld);
        let bottom = Infinity;
        for (const i of list) {
          body.getVertexPosition(i, p);
          bottom = Math.min(bottom, p.applyMatrix4(plane).y);
        }
        const pose = [from, clip, f].join(' ');
        assert.ok(bottom > -.003 && bottom < .012, pose + ' contact ' + bottom);
        h.bones.calf_l.getWorldPosition(p);
        assert.ok(p.distanceTo(last) < .10, pose + ' knee step');
        last.copy(p);
      }
    }
  });
});
