// Shared rest, weapon ready and firing clips start from one set of marks.
// Sample actual boot vertices, including simplified soles at distance.
import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { assert, test } from './lib.mjs';
import { eachCast } from './actor-fixture.mjs';
import { restingIdle } from '../../src/art/humanoid-real.js';

const { characters } = JSON.parse(readFileSync(new URL('../../assets/characters/manifest.json', import.meta.url)));
const commandos = Object.keys(characters).filter(id => characters[id].group === 'commandos');
const samples = Number(process.env.REST_POSE_SAMPLES) || 8;

function boot(mesh, bones, side) {
  const ankle = bones['foot_' + side], ball = bones['ball_' + side];
  const joints = new Set([ankle, ball, bones['ball_leaf_' + side]]);
  const { skinIndex, skinWeight } = mesh.geometry.attributes;
  const indices = [], p = new Vector3();
  for (let i = 0; i < skinIndex.count; i++) {
    let weight = 0;
    for (let k = 0; k < 4; k++) {
      const joint = mesh.skeleton.bones[skinIndex.getComponent(i, k)];
      if (joints.has(joint)) weight += skinWeight.getComponent(i, k);
    }
    if (weight > .34) indices.push(i);
  }
  return () => {
    let heel = Infinity, toe = Infinity;
    const a = ankle.getWorldPosition(new Vector3()), b = ball.getWorldPosition(new Vector3());
    const along = b.clone().sub(a).setY(0).normalize();
    for (const i of indices) {
      mesh.getVertexPosition(i, p).applyMatrix4(mesh.matrixWorld);
      const y = p.y, z = p.sub(a).dot(along);
      if (z < 0) heel = Math.min(heel, y);
      if (z > .11) toe = Math.min(toe, y);
    }
    return { heel, toe, a, b, along };
  };
}

test('the squad stands over both soles through the breathing cycle in all three body meshes', async () => {
  await eachCast(commandos, async (actor, id) => {
    const h = await actor(id);
    const cycle = restingIdle(h.clip('idle'));
    const idle = h.mixer.clipAction(cycle);
    h.mixer.stopAllAction();
    idle.play();
    idle.paused = true;
    const feet = [0,1,2].map(k => ['l','r'].map(s => boot(h.parts['LOD' + k], h.bones, s)));
    let start;
    for (let i = 0; i < samples; ++i) {
      idle.time = cycle.duration * i / samples;
      h.mixer.update(0);
      h.object.updateMatrixWorld(true);
      for (const [k, probes] of feet.entries()) {
        const pair = probes.map(f => f());
        start ??= pair;
        const spread = pair[0].a.distanceTo(pair[1].a);
        const label = id + ' LOD' + k + ' frame ' + i;
        assert.ok(spread > .35 && spread < .46, label + ' spread ' + spread);
        for (const [side, { a, b, along, heel, toe }] of pair.entries()) {
          const bound = k === 2 ? .016 : .006;
          assert.ok(Math.abs(heel) < bound && Math.abs(toe) < bound, label + ' heel/toe ' + [heel, toe]);
          assert.ok(along.z > .89, label + ' foot turn');
          for (const [p, q] of [[a,start[side].a], [b,start[side].b]]) {
            assert.ok(Math.hypot(p.x - q.x, p.z - q.z) < .002, label + ' drift');
          }
        }
      }
    }
  });
});

test('drawing, shooting and returning the rifle do not shift the planted stance', async () => {
  await eachCast(['sniper', 'driver', 'driver_burns', 'marine'], async (actor, id) => {
    const h = await actor(id);
    const feet = ['foot_l','foot_r','ball_l','ball_r'].map(name => h.bones[name]);
    let first;
    for (const clip of ['idle','aim','shoot','reload','idle']) {
      h.setAnim(clip, { fade:first ? .16 : 0 });
      for (let k = 0; k < 12; ++k) {
        h.update(1/30);
        h.object.updateMatrixWorld(true);
        const pose = feet.map(joint => joint.getWorldPosition(new Vector3()));
        first ??= pose;
        for (const [i,p] of pose.entries()) {
          assert.ok(p.distanceTo(first[i]) < .015, [id,clip,k,feet[i].name,p.distanceTo(first[i])].join(' '));
        }
      }
    }
  });
});
