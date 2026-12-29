// Test the quantised frame that is actually fitted around the live lens.
import { DoubleSide, FrontSide, Matrix4, Ray, SphereGeometry, Vector3 } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { MeshBVH } from '../../vendor/three-mesh-bvh/index.module.js';
import { GLTFLoader } from '../../src/engine/glb-gzip.js';
import { unpackAssembly } from '../../src/art/sight-bake.js';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { assert, test } from './lib.mjs';

test('The No.32 retainer clears the curved glass through the full eye relief range',async()=>{
  const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(()=>({name:'geometry-only',loadTexture:()=>Promise.resolve(null)}));
  const path=new URL('../../assets/characters/weapons/sight-hands.glb',import.meta.url);
  const {gun,hands}=unpackAssembly(await loader.parseAsync(readGlbArrayBuffer(path),''));
  assert.ok(gun.attributes.position.count<65536);
  const tree=new MeshBVH(gun.scale(1000,1000,1000),{indirect:true});
  const glass=new SphereGeometry(18.65,64,28).scale(1,1,.214).translate(0,95,-94);
  const lens=new MeshBVH(glass,{indirect:true});
  glass.boundsTree=lens;
  assert.ok(!tree.intersectsGeometry(glass,new Matrix4()),'metal cuts through live glass');
  const ray=new Ray(), q=new Vector3();
  for(let i=0;i<144;i++) {
    const a=(i+.17)*Math.PI/72, c=Math.cos(a), s=Math.sin(a);
    const front=r=>{
      ray.origin.set(c*r,95+s*r,-200);
      ray.direction.set(0,0,1);
      return tree.raycastFirst(ray,FrontSide).point.z;
    };
    assert.ok(front(16.91)>-68,'blocked 17 mm field stop at '+i);
    assert.ok(front(17.1)< -99,'missing retaining edge at '+i);
    for(const r of [17.86,19.2,20.78,22.51])assert.ok(front(r)< -99,'open ring at '+[r,i]);
    // The shortest zero raises the eye by up to 61 mm per metre.
    for(const relief of [81,90,93,115,206,263])for(const slope of [0,.061]) {
      ray.origin.set(0,95+relief*slope,-98-relief);
      ray.direction.subVectors(q.set(c*16.6,95+s*16.6,-98),ray.origin).normalize();
      const face=lens.raycastFirst(ray,DoubleSide);
      const metal=tree.raycastFirst(ray,DoubleSide);
      assert.ok(face && (!metal||face.distance<metal.distance),'masked lens at '+[i,relief,slope]);
    }
  }
  gun.dispose();
  glass.dispose();
  hands.dispose();
});
