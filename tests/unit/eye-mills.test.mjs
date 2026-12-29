// Read the active quantised mesh. The airborne object has a different
// silhouette for distance, and must not be substituted in the hand.
import { FrontSide, Ray, Vector3 } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { MeshBVH } from '../../vendor/three-mesh-bvh/index.module.js';
import { GLTFLoader } from '../../src/engine/glb-gzip.js';
import { unpackAssembly } from '../../src/art/sight-bake.js';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { assert, test } from './lib.mjs';

test('The held casting has eight continuous rounded ribs and separate painted shoulders',async()=>{
  const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(()=>({name:'geometry-only',loadTexture:()=>Promise.resolve(null)}));
  const path=new URL('../../assets/characters/weapons/eye-mills_bomb.glb',import.meta.url);
  const {gun,hands}=unpackAssembly(await loader.parseAsync(readGlbArrayBuffer(path),''));
  const tree=new MeshBVH(gun.scale(1000,1000,1000),{indirect:true});
  const {alloy}=gun.attributes;
  const ray=new Ray(), out=[];
  for(let i=0;i<360;i++) {
    const a=(i+.17)*Math.PI/180;
    ray.direction.set(-Math.cos(a),0,-Math.sin(a));
    ray.origin.copy(ray.direction).multiplyScalar(-42);
    ray.origin.y=7.41; // Avoid the shared edge of the 7.5 mm ring.
    // The metal lever may stand above the casting. Filter it out.
    const body=tree.raycast(ray,FrontSide).filter(p=>alloy.getX(p.face.a)===7);
    assert.equal(body.length,1,'hole or folded face around '+i);
    const hit=body[0];
    assert.ok(hit.face.normal.dot(ray.direction)<-.2,'inverted shoulder');
    out.push(42-hit.distance);
  }
  let valleys=0;
  for(let i=0;i<out.length;i++) {
    const r=out[i], next=out[(i+1)%out.length];
    assert.ok(Math.abs(r-next)<.93,'open edge on rib '+i);
    if(r<29.1 && next>=29.1) valleys++;
  }
  assert.equal(valleys,8);
  const bright=alloy.array.filter((_,i)=>i%2===1 && alloy.array[i-1]===7);
  assert.ok(Math.max(...bright)>.74 && Math.min(...bright)<.08,'lost weathering gradient');
  gun.dispose();
  hands.dispose();
});
