// Prove both diagonal holds using the actual near assembly and the
// final skinned jacket. The same shoulder frame must survive the
// change of clips at the waterline, including on the tank variant.
import { BufferGeometry, Matrix4, Vector3 } from 'three';
import { MeshBVH } from '../../vendor/three-mesh-bvh/index.module.js';
import { showPortrait } from '../../src/art/portrait.js';
import { swivel } from '../../src/art/characters/enemies/issue-links.js';
import { eachCast } from './actor-fixture.mjs';
import { test, assert } from './lib.mjs';

function probe(mesh, fixed=false) {
  // All three models can share geometry. Keep the BVH's index reorder private.
  const copy = new BufferGeometry();
  const p = mesh.geometry.attributes.position.clone();
  copy.setAttribute('position', p);
  copy.setIndex(mesh.geometry.index.clone());
  copy.boundsTree = new MeshBVH(copy);
  const point = new Vector3();
  return () => {
    if (!fixed) {
      for (let i=0; i<p.count; i++) {
        mesh.getVertexPosition(i, point);
        p.setXYZ(i, point.x, point.y, point.z);
      }
      copy.boundsTree.refit();
    }
    return copy;
  };
}

test('the stowed harpoon clears the shoulders, belt and cylinders without changing sockets during a climb', async () => {
  await eachCast(['marine', 'marine_diver'], async (actor, id) => {
    const h = await actor(id), w = h.weapon;
    showPortrait(h, id, true);
    const body = h.parts.LOD0, s = h.portrait.sling;
    const dress = probe(body), gun = probe(w,true), strap = probe(s.mesh);
    const fromGun = new Matrix4(), toBody = new Matrix4(), point = new Vector3();
    let base;
    const n = Number(process.env.HARPOON_SAMPLES || 3);
    for (const clip of ['idle','walk','run','crouch_idle','crouch_walk','swim','swim_idle','climb','carry_walk','sprint']) {
      const anim = h.setAnim(clip,{fade:0, transition:false});
      for (let i=0; i<n; i++) {
        h.update(i ? anim.getClip().duration / n : 0);
        h.object.updateMatrixWorld(true);
        const label = [id,clip,i].join(' ');
        assert.ok(w.visible && s.mesh.visible, label);
        assert.equal(w.parent, h.bones.spine_03, label);
        assert.equal(s.mesh.parent, w.parent, label);
        base ??= w.matrix.clone();
        assert.ok(w.matrix.elements.every((x,j) => Math.abs(x-base.elements[j]) < 1e-5), label+' mount moved');
        for (const [j,k] of [[0,0],[1,7]]) {
          point.fromArray(swivel.harpoon_gun[j]).applyMatrix4(w.matrix);
          assert.ok(point.distanceTo(s.rail[k]) < .0001, label+' disconnected eye');
        }
        const jacket = dress().boundsTree;
        toBody.copy(body.matrixWorld).invert().multiply(w.parent.matrixWorld);
        fromGun.multiplyMatrices(toBody,w.matrix);
        assert.ok(!jacket.intersectsGeometry(gun(),fromGun), label+' stock');
        assert.ok(!jacket.intersectsGeometry(strap(),toBody), label+' sling');
        for (const k of [1,6]) {
          const touch = jacket.closestPointToPoint(point.copy(s.rail[k]).applyMatrix4(toBody));
          assert.ok(touch.distance < .018, label+' unseated strap');
        }
      }
    }
    showPortrait(h,id,false);
    assert.equal(s.mesh.visible, false);
  });
});
