import { Matrix4, Vector3 } from 'three';
import { assert, test, near } from './lib.mjs';
import { eachCast } from './actor-fixture.mjs';
import { skinnedMinY, visitSkin } from '../../src/art/characters/skin-min.js';

const levels = ['LOD0', 'LOD1', 'LOD2'];
const poses = ['idle', 'go_prone', 'dead_prone'];

test('the spare barrel stays rigid when the gunner drops at every detail level', async () => {
  const gunners = Array.from({ length: 6 }, (_, i) => 'mg_v0' + i);
  await eachCast(gunners, async (actor, id) => {
    const h = await actor(id, 'm00', 'e3');
    const frame = new Matrix4().makeRotationX(.35).setPosition(-2, 1, .1);
    const p = new Vector3(), q = new Vector3();
    const probes = levels.map(name => {
      const mesh = h.parts[name], { position, skinIndex: joint, skinWeight } = mesh.geometry.attributes;
      const bone = mesh.skeleton.bones.findIndex(b => b.name === 'barrel_sling');
      const list = [];
      for (let i = 0; i < position.count; ++i) {
        if (joint.getX(i) !== bone) continue;
        near(skinWeight.getX(i), 1);
        list.push(i);
      }
      assert.ok(list.length >= 70, id + ' ' + name);
      const first = list[0];
      const length = i => p.fromBufferAttribute(position, first).distanceTo(q.fromBufferAttribute(position, i));
      const other = list.reduce((best, i) => length(i) > length(best) ? i : best, first);
      const span = length(other);
      assert.ok(span > .63 && span < .66);
      return () => {
        near(mesh.getVertexPosition(first, p).distanceTo(mesh.getVertexPosition(other, q)), span, .001, id);
        // Compare the ground and hand solvers in a tilted contact frame.
        let n = 0, min = Infinity;
        visitSkin(mesh, frame, list, (x, y, z) => {
          mesh.getVertexPosition(list[n++], p).applyMatrix4(mesh.matrixWorld).applyMatrix4(frame);
          near(q.set(x, y, z).distanceTo(p), 0, .0001);
          min = Math.min(min, p.y);
        });
        assert.equal(n, list.length);
        for (const compact of [true, false]) near(skinnedMinY(mesh, { frame, list, compact }), min, .0001);
      };
    });
    for (const clip of poses) {
      h.setAnim(clip, { loop: false, fade: 0 });
      h.update(.19);
      h.object.updateMatrixWorld(true);
      probes.forEach(probe => probe());
    }
  });
});

test('both collar tabs stay on the coat without stretching out to the forearm', async () => {
  await eachCast(['mg_v04', 'rifleman_v15', 'afrika_v08'], async (actor, id) => {
    const h = await actor(id, 'm00', 'e3');
    const tabs = [];
    for (const lod of levels) {
      const mesh = h.parts[lod], g = mesh.geometry;
      const { position: p, skinIndex: j, _mask } = g.attributes;
      // The outside edges of the 24 mm patch flank the placket.
      // At the coarsest level the jaw leads part of the raised collar.
      const sides = [new Set(), new Set()];
      for (const i of g.index.array) {
        const x = Math.abs(p.getX(i));
        if (p.getY(i) < 1.3 || p.getY(i) > 1.55 || _mask.getY(i) < .5 ||
            (Math.abs(x - .038) > .00001 && Math.abs(x - .062) > .00001)) continue;
        for (let k = 0; k < 4; k++) {
          if (g.attributes.skinWeight.getComponent(i, k) < .01) continue;
          const joint = mesh.skeleton.bones[j.getComponent(i, k)].name;
          assert.doesNotMatch(joint, /lowerarm|hand/);
        }
        sides[+(p.getX(i) > 0)].add(i);
      }
      for (const side of sides) {
        assert.equal(side.size, 4, id + ' ' + lod);
        tabs.push({ mesh, side });
      }
    }
    for (const clip of poses) {
      h.setAnim(clip, { loop: false, fade: 0 });
      h.update(.19);
      h.object.updateMatrixWorld(true);
      for (const { mesh, side } of tabs) {
        const ends = Array.from(side, i => mesh.getVertexPosition(i, new Vector3()));
        const span = Math.max(...ends.flatMap(a => ends.map(b => b.distanceTo(a))));
        assert.ok(span > .021 && span < .060, [id, mesh.name, clip, span].join(' '));
      }
    }
  });
});
