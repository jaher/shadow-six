import { Vector3 } from 'three';
import { eachCast } from './actor-fixture.mjs';
import { assert, test } from './lib.mjs';

test('No.4 sleeves bend round a shared elbow hinge in the firing poses', async () => {
  await eachCast(['sniper'], async actor => {
    const h = await actor('sniper', 'm11');
    const v = () => new Vector3();
    const sk = h.parts.LOD0.skeleton;
    const bind = bone => sk.boneInverses[sk.bones.indexOf(bone)];
    const rest = bone => v().setFromMatrixPosition(bind(bone).clone().invert());
    for (const clip of ['aim', 'kneel_shoot', 'prone_aim', 'prone_shoot']) {
      const a = h.setAnim(clip, { fade: 0, loop: false });
      a.paused = true;
      a.time = .4 * a.getClip().duration;
      for (let i = 0; i < 20; i++) h.update(1/60);
      h.object.updateMatrixWorld(true);
      for (const side of ['r', 'l']) {
        const [arm, fore, hand] = ['upperarm', 'lowerarm', 'hand'].map(name => h.bones[name + '_' + side]);
        const [s, e, w] = [arm, fore, hand].map(bone => bone.getWorldPosition(v()));
        const ref = rest(fore).sub(rest(arm)).cross(rest(hand).sub(rest(fore))).normalize();
        const plane = e.clone().sub(s).cross(w.clone().sub(e)).normalize();
        for (const bone of [arm, fore]) {
          const n = ref.clone().transformDirection(bind(bone)).transformDirection(bone.matrixWorld);
          assert.ok(plane.dot(n) > .998, clip + ' roll ' + bone.name);
        }
        if (!clip.startsWith('prone') && side === 'l') {
          assert.ok(s.y - e.y > .1 && w.y - e.y > .08, clip + ' support elbow locked');
        }
        // Centroids of the four proximal fingers in the pressure fit.
        const centre = side === 'r'
          ? new Vector3(-.022, -.037, -.044)
          : new Vector3(-.024, -.022, .219 + Math.min(.014, Math.max(0, h.foreEndSlide + .12)));
        const palm = h.weapon.localToWorld(centre).sub(w);
        // The finger pads could stay on the stock with a normal wrist
        // angle even as the exposed wrist stretched by almost 7 cm.
        if (side === 'l') assert.ok(palm.length() < .145, clip + ' long palm ' + palm.length());
        const turn = w.clone().sub(e).angleTo(palm);
        assert.ok(turn < (side === 'r' ? 1 : .50), clip + ' wrist ' + side + ' ' + turn);
      }
    }
  });
});
