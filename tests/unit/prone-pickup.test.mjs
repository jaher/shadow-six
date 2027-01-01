import { Matrix4, MeshStandardMaterial, ShaderLib, Vector3 } from 'three';
import { assert, test } from './lib.mjs';
import { eachCast } from './actor-fixture.mjs';
import { showPortrait } from '../../src/art/portrait.js';
import { fitGrip } from '../../src/art/field-grip.js';

// A path can clear the head, floor and pack while floating a metre
// away from either hand. Measure the wrist the near shader will use.
test('the right hand keeps the fore-end from the pack release to the crawl and back', async () => {
  const rate = Number(process.env.PICKUP_HZ) || 60;
  await eachCast(['sniper', 'driver', 'driver_burns', 'marine', 'marine_diver'], async (actor, id) => {
    const h = await actor(id);
    showPortrait(h, id, true);
    const mat = new MeshStandardMaterial();
    try {
      const shader = { uniforms:{}, vertexShader:ShaderLib.standard.vertexShader };
      fitGrip(mat, h.parts.LOD0, h, id)(shader);
      const { pivot, target, gripWeight } = shader.uniforms;
      const local = new Matrix4(), offset = new Vector3(), seat = new Vector3();
      const point = new Vector3(), prev = new Vector3();
      let picked = 0, returned = 0;
      for (const [name, duration, fade] of [
        ['idle', .35, 0], ['go_prone', .5, .08], ['crawl', .4, .08],
        ['get_up', .6, .1], ['idle', .5, .18],
      ]) {
        const transition = name === 'go_prone' || name === 'get_up';
        const timeScale = transition ? h.clip(name).duration / duration : 1;
        h.setAnim(name, { loop:!transition, transition:false, fade, timeScale });
        for (let i = 0; i < Math.round(rate * duration); ++i) {
          h.update(1 / rate);
          h.object.updateMatrixWorld(true);
          const label = id + ' ' + name + ' ' + i;
          const gun = h.weapon.matrixWorld;
          offset.setFromMatrixPosition(local.copy(h.bones.spine_03.matrixWorld).invert().multiply(gun));
          point.setFromMatrixPosition(local.copy(h.object.matrixWorld).invert().multiply(gun));
          if (!fade) seat.copy(offset);
          if (fade) assert.ok(point.distanceTo(prev) * rate < 12, label + ' receiver jump');
          prev.copy(point);
          if (offset.distanceTo(seat) <= .16) continue;
          mat.onBeforeRender();
          assert.ok(gripWeight.value.x > .99, label + ' open hand');
          assert.ok(pivot.value[0].distanceTo(target.value[0]) < .004, label + ' wrist gap');
          if (name === 'go_prone') ++picked;
          if (name === 'idle') ++returned;
        }
      }
      assert.ok(picked > .2 * rate && returned > .06 * rate, id + ' missed the moving gun');
      assert.ok(offset.distanceTo(seat) < .001, id + ' missed its seat');
    } finally {
      mat.dispose();
    }
  });
});
