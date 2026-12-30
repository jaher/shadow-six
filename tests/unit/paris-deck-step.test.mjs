import { Vector3 } from 'three';
import { eachCast } from './actor-fixture.mjs';
import { assert, near, test } from './lib.mjs';
import mission from '../../src/missions/m15_paris_burning.js';
import { bridgeLevel, bridgeFoot, parisBridge, walkRise } from '../../src/art/paris-bridges.js';
import { bridgeStep } from '../../src/art/paris-deck-step.js';

const cast = ['civ_tram_driver', 'gilbert', 'prisoner_oldman', 'prisoner_clerk', 'prisoner_worker', 'prisoner_farmhand'];

// Independently scan the posed shoes. Include the heel and toe overhangs
// while a walker stands with one foot on the road, one on the granite.
function soles(mesh) {
  const { skinIndex, skinWeight } = mesh.geometry.attributes;
  const ids = { l: [], r: [] };
  for (let i = 0; i < skinIndex.count; i++) {
    let k = 0;
    for (let j = 1; j < 4; j++) if (skinWeight.getComponent(i, j) > skinWeight.getComponent(i, k)) k = j;
    const bone = mesh.skeleton.bones[skinIndex.getComponent(i, k)].name;
    if (/^(foot|ball|ball_leaf)_[lr]$/.test(bone)) ids[bone.at(-1)].push(i);
  }
  return ids;
}

function gap(mesh, ids, br) {
  const p = new Vector3();
  let low = Infinity;
  for (const i of ids) {
    mesh.getVertexPosition(i, p).applyMatrix4(mesh.matrixWorld);
    const dx = p.x - br.x, dz = p.z - br.z;
    const u = dx * br.c + dz * br.s, side = Math.abs(dz * br.c - dx * br.s);
    const over = side - (br.hd - br.walk + .006);
    const top = over < 0 ? 0 : walkRise(br, u) - Math.max(0, .012 - over);
    low = Math.min(low, p.y - bridgeLevel(br, u) - top);
  }
  return low;
}

test('Paris bridge pedestrians plant across the kerb and preserve the free step, turn and held pose', async () => {
  const br = parisBridge(mission.structures.find(s => s.id === 'pont_iena'));
  await eachCast(cast, async (actor, id) => {
    const h = await actor(id), w = { h, grp: h.object };
    w.grp.scale.setScalar(.949 + .014 * cast.indexOf(id));
    for (const clip of ['walk', 'walk_formal']) {
      h.mixer.stopAllAction();
      const action = h.mixer.clipAction(h.clip(clip)).play(), idle = h.mixer.clipAction(h.clip('idle')).play();
      for (const lod of ['LOD0', 'LOD1', 'LOD2']) {
        h.setLOD(w.lod = lod);
        const mesh = h.parts[lod], points = soles(mesh);
        let lift = 0;
        for (let i = 0; i < 15; i++) {
          const turn = i >= 10;
          const walk = turn ? 0 : Math.min(1, (10 - i) / 3);
          const u = i - 7, v = (br.hd - br.walk + (i % 3 - 1) * .023) * (i < 7 ? -1 : 1);
          w.grp.position.set(br.x + u * br.c - v * br.s, bridgeFoot(br, u, v), br.z + u * br.s + v * br.c);
          w.grp.rotation.y = Math.atan2(br.c, br.s) + (turn ? (i - 10) * Math.PI / 4 : 0);
          const anchor = w.grp.position.clone();
          action.setEffectiveWeight(walk);
          idle.setEffectiveWeight(1 - walk);
          action.time = i * action.getClip().duration / 15;
          idle.time = i * .1;
          w.stepGuard?.restore();
          h.mixer.update(0);
          const original = h.bones.pelvis.position.clone();
          bridgeStep(w, br, walk);
          w.grp.updateMatrixWorld(true);
          const a = gap(mesh, points.l, br), b = gap(mesh, points.r, br);
          const label = [id, lod, clip, i].join(' ');
          near(Math.min(a, b), .001, .002, label);
          if (turn) near(Math.max(a, b), .001, .002, label);
          else lift = Math.max(lift, a, b);
          assert.deepEqual(w.grp.position, anchor);
          const target = h.bones.foot_l.getWorldPosition(new Vector3());
          w.stepGuard.restore();
          assert.deepEqual(h.bones.pelvis.position, original);
          h.mixer.update(0);
          bridgeStep(w, br, walk);
          near(target.distanceTo(h.bones.foot_l.getWorldPosition(new Vector3())), 0, 1e-6, label);
          w.stepGuard.restore();
        }
        assert.ok(lift > .045, id + ' ' + lod + ' free stride ' + lift);
      }
    }
  });
});
