import { test, assert } from './lib.mjs';
import { BufferGeometry, Float32BufferAttribute, Matrix4, Vector3 } from 'three';
import { MeshBVH } from '../../vendor/three-mesh-bvh/index.module.js';
import { eachCast } from './actor-fixture.mjs';
import { showPortrait } from '../../src/art/portrait.js';
import { wearsGlasses } from '../../src/art/spectacles.js';

// Measure the fitted skin in the bind frame. Check both temples and the
// nose pads. Never let the authored stubs survive behind the new mount.
function face(g,eye,id) {
  const { position:p, _mask, faceShift }=g.attributes;
  const xyz=[], v=new Vector3(), d=v.clone(), t=g.index.array;
  const front=-eye[1], y=eye[2];
  for(let j=0;j<t.length;j+=3) {
    const a=t[j];
    if(Math.abs(p.getY(a)-y)>.042 || p.getZ(a)<-.01 || Math.abs(p.getX(a))>.12) continue;
    if(!_mask.getX(a)) {
      if(Math.abs(p.getY(a)-y)<.022 && !_mask.getY(a)) {
        const z=p.getZ(a)-front;
        assert.ok(z<=.014 || z>=.039, id+' old eyewire');
      }
      continue;
    }
    for(let k=j;k<j+3;k++) {
      const i=t[k];
      v.fromBufferAttribute(p,i).addScaledVector(d.fromBufferAttribute(faceShift,i),.01);
      xyz.push(v.x,v.y,v.z);
    }
  }
  assert.ok(xyz.length>1000);
  return new MeshBVH(new BufferGeometry().setAttribute('position',new Float32BufferAttribute(xyz,3)));
}

test('panto frames fit ten individual bridges and turn behind both ears', async()=>{
  assert.ok(!wearsGlasses('sniper'));
  await eachCast(['spy','spy_disguise','prisoner_clerk','officer_v05','rifleman_v05', 'rifleman_v28','sentry_v05','winter_v02','winter_v03','winter_v07'], async (actor, id) => {
    const h = await actor(id);
    h.setLOD('LOD0');
    const m=h.parts.LOD0, source=m.geometry, eye=h.info.eyeL;
    showPortrait(h,id,true);
    const f=m.getObjectByName('Eyewire'), l=m.getObjectByName('Glass');
    assert.ok(f && l && l.material.transparent && !l.material.depthWrite,id);
    const skin=face(m.geometry,eye,id);
    for(const child of [f,l]) {
      assert.equal(child.skeleton,m.skeleton);
      child.geometry.boundsTree=new MeshBVH(child.geometry,{indirect:true});
      assert.ok(!skin.intersectsGeometry(child.geometry,new Matrix4()),id+' '+child.name);
      delete child.geometry.boundsTree;
    }
    const p=f.geometry.attributes.position, v=new Vector3();
    // Distinguish contact with the bridge from floating in front of it.
    for(const sign of [-1,1]) {
      let seat=Infinity, rear=Infinity;
      for(let i=0;i<p.count;i++) {
        v.fromBufferAttribute(p,i);
        if(v.x*sign<0)continue;
        if(Math.abs(v.x)<.013 && v.y<eye[2]-.002 && v.z<.021-eye[1]) {
          seat=Math.min(seat,skin.closestPointToPoint(v).distance);
        }
        if(Math.abs(v.x)>.06) rear=Math.min(rear,v.z);
      }
      assert.ok(seat<.0007 && rear<.04,id+' '+sign+' contact '+seat+' rear '+rear);
    }
    const glass=l.geometry.attributes.position;
    for(const i of [0,glass.count/2]) {
      assert.ok(Math.abs(Math.abs(glass.getX(i))-Math.abs(eye[0]))<.001);
      assert.ok(Math.abs(glass.getY(i)-eye[2])<.003);
    }
    let freed=0;
    for(const item of [f.geometry,l.geometry,f.material,l.material])item.addEventListener('dispose',()=>freed++);
    showPortrait(h,id,false);
    assert.equal(freed,4);
    assert.equal(m.geometry,source);
    assert.ok(!m.getObjectByName('Spectacles'));
  });
});
