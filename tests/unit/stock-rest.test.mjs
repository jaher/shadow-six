import { Vector3 } from 'three';
import { test, assert } from './lib.mjs';
import { eachCast } from './actor-fixture.mjs';
import { showPortrait } from '../../src/art/portrait.js';
import { proneGrip } from '../../src/art/characters/prone-grips.js';

// Measure the actual drawn mesh including the MG's animated bipod.
// A barrel can cross the ground even when the whole hand clears it.
const point = new Vector3();
function bottom(mesh) {
  let y = Infinity;
  for (let i = 0; i < mesh.geometry.attributes.position.count; i++) {
    mesh.getVertexPosition(i, point);
    y = Math.min(y, point.applyMatrix4(mesh.matrix).y);
  }
  return y;
}

for (const close of [false, true]) {
  test('issued rifles, MG and MP40 keep their grip above ground, ' + (close ? 'close' : 'tactical'), async () => {
    await eachCast(['rifleman_v31', 'sentry_v04', 'mg_v02', 'trooper_v01'], async (actor, id) => {
      const h = await actor(id, 'm15', 'e9'), w = h.weapon, sockets = w.userData.sockets;
      const smg = h.weaponName === 'mp40';
      if (close) showPortrait(h, id, true);
      const right = smg ? new Vector3(0, -.15, .19) : sockets.sling_f || sockets.grip_r;
      for (const [name, ticks, fade] of [
        ['idle', 12, 0], ['go_prone', 30, .08], ['crawl', 33, .08],
        ['prone_aim', 20, .2], [smg ? 'prone_shoot_smg' : 'prone_shoot', 11, .08],
        ['crawl', 19, .2], ['get_up', 36, .1], ['idle', 30, .1],
      ]) {
        const shift = name === 'go_prone' || name === 'get_up';
        const grip = proneGrip(name, h.weaponName, sockets);
        const speed = shift ? h.clip(name).duration * 60 / ticks : 1;
        assert.ok(h.setAnim(name, { loop: !shift, fade, timeScale: speed }), name);
        for (let i = 0; i < ticks * 2; i++) {
          h.update(1 / 120);
          h.object.updateMatrixWorld(true);
          const where = [id, name, i].join(' ');
          assert.ok(w.visible, where);
          const y = bottom(w);
          assert.ok(y >= -.001, where + ' stock or barrel ' + y);
          if (close) assert.ok(bottom(h.portrait.sling.mesh) >= -.001, where + ' sling');
          if (!grip || h._ho.from) continue;
          const eye = grip.hand === 'r' ? right : sockets.grip_r;
          const joint = h.bones['hand_' + grip.hand];
          const held = eye.clone().applyMatrix4(grip.local).applyMatrix4(joint.matrixWorld);
          const err = eye.clone().applyMatrix4(w.matrixWorld).distanceTo(held);
          assert.ok(err <= .006, where + ' grip error ' + err);
        }
      }
    });
  });
}
