// ANKLE_SWEEP=all node tests/unit/run.mjs stance-ankle
import { readFileSync } from 'node:fs';
import { LoopOnce, Quaternion, Vector3 } from 'three';
import { eachCast } from './actor-fixture.mjs';
import { assert, test } from './lib.mjs';

const { characters } = JSON.parse(readFileSync(new URL('../../assets/characters/manifest.json', import.meta.url)));
const ids = process.env.ANKLE_SWEEP === 'all'
  ? Object.keys(characters).filter(id => !['dogs', 'animals'].includes(characters[id].runtime))
  : ['afrika_v09', 'sniper', 'marine_diver', 'grethe', 'sentry_v03'];

test('the lead shin swings as a hinge and its boot follows the calf on the way down and up', async () => {
  await eachCast(ids, async (actor, id) => {
    const h = await actor(id, 'm11');
    const { calf_l: shin, foot_l: ankle, ball_l: toe } = h.bones;
    const sk = h.parts.LOD0.skeleton;
    const inv = b => sk.boneInverses[sk.bones.indexOf(b)];
    const neutral = new Quaternion().setFromRotationMatrix(inv(shin).clone().multiply(inv(ankle).clone().invert())).normalize();
    const prev = new Quaternion(), p = new Vector3(), q = new Vector3(), r = new Vector3();
    for (const name of ['go_prone', 'get_up']) {
      h.mixer.stopAllAction();
      const clip = h.clip(name), action = h.mixer.clipAction(clip).setLoop(LoopOnce, 1).play();
      assert.ok(Math.abs(clip.duration - (name === 'go_prone' ? .5 : .6)) < 1e-6);
      action.clampWhenFinished = action.paused = true;
      // Include the M11 .40, .46 and .478 views plus every solved knee breakpoint.
      const phases = new Set(Array.from({ length: 101 }, (_, i) => i / 100));
      phases.add(.478);
      const times = clip.tracks.find(t => t.name === 'calf_l.quaternion').times;
      assert.ok(times.every((t, i) => !i || t > times[i - 1]), id + ' joint key interval');
      for (const t of times) phases.add(t / clip.duration);
      for (const phase of [...phases].sort((a, b) => a - b)) {
        const tag = [id, name, phase].join(' ');
        action.time = phase * clip.duration;
        h.mixer.update(0);
        h.object.updateMatrixWorld(true);
        q.setFromMatrixPosition(ankle.matrixWorld);
        p.setFromMatrixPosition(shin.matrixWorld).sub(q);
        r.setFromMatrixPosition(toe.matrixWorld).sub(q);
        assert.ok(p.lengthSq() > .09 && r.lengthSq() > .01, tag + ' collapsed ankle');
        assert.ok(p.angleTo(r) > 1.17, tag + ' toe against shin');
        assert.ok(ankle.quaternion.angleTo(neutral) < .85, tag + ' boot turned over');
        if (phase > 0) assert.ok(prev.angleTo(ankle.quaternion) < .18, tag + ' ankle snapped');
        prev.copy(ankle.quaternion);
      }
    }
  });
});
