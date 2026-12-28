import { test, assert } from './lib.mjs';
import { BufferGeometry, DoubleSide, Float32BufferAttribute, FrontSide, MathUtils, Ray, Vector3 } from 'three';
import { MeshBVH } from '../../vendor/three-mesh-bvh/index.module.js';
import { eachCast } from './actor-fixture.mjs';
import { showPortrait } from '../../src/art/portrait.js';

function surface(mesh, eyeY) {
  const { position } = mesh.geometry.attributes;
  const p = new Vector3(), xyz = [], idx = mesh.geometry.index.array;
  for (let j = 0; j < idx.length; j += 3) {
    const i = idx[j], d = eyeY - position.getY(i);
    if (d < .05 || d > .50 || Math.abs(position.getX(i)) > .19) continue;
    for (let k = j; k < j+3; ++k) {
      mesh.applyBoneTransform(idx[k], p.fromBufferAttribute(position,idx[k]));
      xyz.push(p.x, p.y, p.z);
    }
  }
  return new MeshBVH(new BufferGeometry().setAttribute('position',new Float32BufferAttribute(xyz,3)));
}

const series = (name,count) => Array.from({length:count},(_,i) => name+'_v0'+i);
test('the field collars and service tunics cover the torn edges in the original cut',async()=>{
  await eachCast(['spy_disguise','colonel_bust','civ_tram_driver',...series('sentry',8),...series('officer',6)], async (actor, id) => {
    const h = await actor(id,'m15','e9');
    const eye = h.info.eyeL[2], body = h.parts.LOD0;
    h.setLOD('LOD0');
    const original = body.geometry;
    showPortrait(h,id,true);
    const garment = body.getObjectByName('Shirt facing');
    assert.ok(garment,id);
    assert.equal(garment.skeleton,body.skeleton);
    const { position, normal, skinIndex, skinWeight } = garment.geometry.attributes;
    assert.ok(position.count < 1800 && position.array.every(Number.isFinite),id);
    assert.ok(normal.array.every(Number.isFinite),id);
    for (let i=0; i<position.count; ++i) {
      let sum = 0;
      for (let k=0; k<4; ++k) {
        const joint = body.skeleton.bones[skinIndex.getComponent(i,k)].name;
        assert.match(joint,/^(Head|neck_01|clavicle_[rl]|spine_0[123])$/,id);
        sum += skinWeight.getComponent(i,k);
      }
      assert.ok(Math.abs(sum-1) < 1e-5,id);
    }
    h.setAnim('idle',{fade:0,loop:true});
    for (let i=0; i<23; i++) h.update(1/60);
    h.object.updateMatrixWorld(true);
    const base = surface(body,eye), facing = surface(garment,eye);
    function frame(bone) {
      const i = body.skeleton.bones.indexOf(bone);
      return body.bindMatrixInverse.clone().multiply(bone.matrixWorld)
        .multiply(body.skeleton.boneInverses[i]).multiply(body.bindMatrix);
    }
    const head = frame(h.bones.Head), back = frame(h.bones.spine_03);
    function fromFront(x, d) {
      const p = new Vector3(x,eye-d*eye/1666,.055);
      const origin = p.clone().applyMatrix4(back).lerp(p.applyMatrix4(head),1-MathUtils.smoothstep(d,88,212));
      const direction = new Vector3(0,0,-1).transformDirection(back);
      return new Ray(origin.addScaledVector(direction,-.64),direction);
    }
    // A cut under the chin exposed the inside of the shirt and let the
    // edge of its weave draw a row of saw teeth when the head turned.
    if (id==='spy_disguise' || id==='colonel_bust') {
      for (let d=114; d<=120; d+=2) for (let mm=-20; mm<=20; mm+=2) {
        const ray = fromFront(mm/1000,d);
        const a = base.raycastFirst(ray,FrontSide), b = facing.raycastFirst(ray,FrontSide);
        assert.ok(a && (!b || a.distance < b.distance),id+' cut under jaw at '+mm+' / '+d);
      }
    }
    const short = id.startsWith('sentry');
    for (const x of [-.024,0,.024]) {
      for (let d=155; d<=(short ? 175 : 325); d+=10) {
        const ray = fromFront(x,d);
        const a = base.raycastFirst(ray,DoubleSide), b = facing.raycastFirst(ray,FrontSide);
        assert.ok(b && (!a || b.distance < a.distance),id+' exposed cloth at '+x+' / '+d);
      }
    }
    showPortrait(h,id,false);
    assert.equal(body.geometry,original);
    assert.ok(!body.getObjectByName('Shirt facing'));
  });
});
