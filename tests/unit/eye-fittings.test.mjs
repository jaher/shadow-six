// Probe the shipped meshes, including the quantised edges of narrow
// notches. A clear centre alone would miss a missing blade or frame.
import { DoubleSide, Ray, Vector3 } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { MeshBVH } from '../../vendor/three-mesh-bvh/index.module.js';
import { GLTFLoader } from '../../src/engine/glb-gzip.js';
import { unpackAssembly } from '../../src/art/sight-bake.js';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { assert, test } from './lib.mjs';

async function profile(name, fromAbove=false) {
  const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(()=>({name:'geometry-only',loadTexture:()=>Promise.resolve(null)}));
  const file=name==='no4_sniper'?'sight-hands':'eye-'+name;
  const path=new URL('../../assets/characters/weapons/'+file+'.glb',import.meta.url);
  const {gun}=unpackAssembly(await loader.parseAsync(readGlbArrayBuffer(path),''));
  assert.ok(gun.attributes.position.count<65536,name+' index limit');
  const bvh=new MeshBVH(gun.scale(1000,1000,1000),{indirect:true});
  if (fromAbove) return (x,z)=>{
    const hit=bvh.raycastFirst(new Ray(new Vector3(x,80,z),new Vector3(0,-1,0)),DoubleSide);
    return hit && gun.attributes.alloy.getX(hit.face.a);
  };
  return (x,y)=>bvh.raycastFirst(new Ray(new Vector3(x,y,-433),new Vector3(0,0,1)),DoubleSide)?.point.z;
}

test('front blades show through the sight line with both sides of the backsight in place',async()=>{
  for (const [name,blade,height,clearance,side,sideHeight,back] of [
    ['thompson',423,62,64,4,63.5,-45],
    ['lee_enfield',788,57.5,59,4,58.5,6],
    ['colt1911',149,44,46,6,45,-22],
    ['walther_p38',149,42,44,6,44,-22],
    ['beretta',119,42,44,6,44,-22]
  ]) {
    const front=await profile(name);
    assert.ok(Math.abs(front(0,height)-blade)<1,name+' foresight');
    assert.equal(front(0,clearance),undefined,name+' blocked sight line');
    for(const sign of [-1,1])
      assert.ok(Math.abs(front(sign*side,sideHeight)-back)<1,name+' backsight');
  }
});

test('the scope leaves room for the live lens, the harpoon guides sit below the shaft',async()=>{
  const glass=await profile('no4_sniper');
  for(let i=0;i<32;i++) {
    const t=i*Math.PI/16;
    assert.ok(glass(16*Math.sin(t),95+16*Math.cos(t))>=-68,'obstruction in eyepiece');
    assert.ok(glass(20*Math.sin(t),95+20*Math.cos(t))<-95,'missing bezel');
  }
  const spear=await profile('harpoon_gun');
  assert.ok(Math.abs(spear(0,58)-38)<1,'shaft end obscured');
  assert.ok(Math.abs(spear(0,65)-656)<1,'spearhead obscured');
  assert.equal(spear(0,68),undefined,'blocked harpoon view');
});

test('Thompson receiver socket conceals the curved wood below the rear plate',async()=>{
  const exposed=await profile('thompson',true);
  for(let z=-95;z< -77;z++) for(let x=-12;x<=12;x+=2)
    assert.equal(exposed(x,z),0,'bare wood at '+[x,z]);
});
