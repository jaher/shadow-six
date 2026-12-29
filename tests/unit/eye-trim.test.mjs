// Close props must keep their original sockets, contacts and stroke.
import { DoubleSide, Ray, Vector3 } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { MeshBVH } from '../../vendor/three-mesh-bvh/index.module.js';
import { GLTFLoader } from '../../src/engine/glb-gzip.js';
import { unpackAssembly } from '../../src/art/sight-bake.js';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { eyeProp, releaseEyePart } from '../../src/art/eye-props.js';
import { buildSyringe, setSyringeFill } from '../../src/art/syringe-prop.js';
import { assert, test } from './lib.mjs';

async function geometry(name) {
  const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(()=>({name:'geometry-only',loadTexture:()=>Promise.resolve(null)}));
  const path=new URL('../../assets/characters/weapons/eye-'+name+'.glb',import.meta.url);
  const {gun,hands}=unpackAssembly(await loader.parseAsync(readGlbArrayBuffer(path),''));
  hands.dispose();
  return gun;
}

function rays(g) {
  const tree=new MeshBVH(g.scale(1000,1000,1000),{indirect:true});
  return (o,d=[0,0,1])=>tree.raycast(new Ray(new Vector3(...o),new Vector3(...d)),DoubleSide)
    .sort((a,b)=>a.distance-b.distance).map(h=>h.point);
}
const near=(x,y)=>assert.ok(Math.abs(x-y)<.05,x+' mm should be near '+y);

test('Knife point and paired cutter jaws keep their endpoints and metal heel seats',async()=>{
  const knife=await geometry('knife'),cutters=await geometry('wire_cutters');
  const blade=rays(knife), jaw=rays(cutters);
  knife.computeBoundingBox();
  near(knife.boundingBox.max.z,260);
  near(blade([.12,.07,-80])[0].z,-63.64);
  for(const s of [-1,1]) {
    near(jaw([s*8,1,240],[0,0,-1])[0].z,180);
    near(jaw([s*12,.17,-230])[0].z,-212.305);
    for(const z of [-182,0,46,61,78,115,149,174]) {
      assert.ok(jaw([s*12,25,z],[0,-1,0]).length,'broken handle at '+z);
    }
  }
  assert.equal(jaw([0,0,182],[0,0,-1])[0].z,118,'jaw gap closed');
  knife.dispose();
  cutters.dispose();
});

test('Stamped grenade lever spans the grip and the paper band sits proud on both sides',async()=>{
  const mills=await geometry('mills_bomb'), pack=await geometry('cig_pack');
  const lever=rays(mills), band=rays(pack);
  // Follow the outside arc from the heel to the curved return.
  let prev=-34;
  for(let y=-20;y<=54;y++) {
    const z=lever([.11,y,-60])[0].z;
    assert.ok(z< -21 && Math.abs(z-prev)<1.4,'lever discontinuity at '+y);
    prev=z;
  }
  for(const s of [-1,1]) {
    near(band([s*13.8,22,-24])[0].z,-11.655);
    near(band([s*13.8,22,24],[0,0,-1])[0].z,11.655);
  }
  mills.dispose();
  pack.dispose();
});

test('The close syringe retains its glass, sockets, needle and full plunger stroke',async()=>{
  const original=buildSyringe(), eye=eyeProp('syringe',await geometry('syringe'));
  const get=(root,n)=>root.getObjectByName('syringe_'+n);
  const barrel=get(eye,'barrel');
  assert.ok(barrel.material.transparent && !barrel.material.depthWrite);
  assert.notEqual(barrel.material,get(original,'barrel').material);
  let meshes=0;
  eye.traverse(o=>{if(o.isMesh)meshes++;});
  assert.ok(meshes<=10,'loose nickel hardware');
  const scale=rays(get(eye,'scale').geometry);
  const dir=[Math.sin(.69),-Math.cos(.69),0];
  for(let j=0;j<=10;j++) {
    const p=scale([0,0,20-3.7*j],dir)[0];
    assert.ok(Math.abs(Math.hypot(p.x,p.y)-7.5)<.1,'mark off glass');
  }
  for(const fill of [1,.5,0,1]) {
    for(const root of [eye,original]) {
      setSyringeFill(root,fill);
      root.updateMatrixWorld(true);
    }
    for(const n of ['grip_r','tip','needle','thumb','bevel','dose']) {
      const a=get(eye,n), b=get(original,n);
      assert.ok(a.matrixWorld.equals(b.matrixWorld) && a.visible===b.visible,n+' changed at '+fill);
    }
  }
  releaseEyePart(eye);
  releaseEyePart(original);
});

test('Both parcel controls are seated and keep a single visible assembly',async()=>{
  for(const name of ['time_bomb','remote_bomb']) {
    const root=eyeProp(name,await geometry('time_bomb'));
    const body=root.getObjectByName('charge_body');
    assert.equal(body.children.length,1);
    const probe=rays(body.children[0].geometry);
    if(name==='time_bomb') {
      // Enter the pin, hub, hand and enamel. The hub starts below
      // the enamel face and finishes above both sides of the hand.
      const hits=probe([-49.8,120,-5.2],[0,-1,0]).map(p=>p.y);
      for(const y of [110.09,109.75,109.3,107.5,107,106.59]) {
        assert.ok(hits.some(h=>Math.abs(h-y)<.05),'unsupported dial at '+y);
      }
    } else {
      near(probe([-54.2,108,-85])[0].z,-35.91);
      near(probe([-72.12,149,16],[0,-1,0])[0].y,143.35);
    }
    releaseEyePart(root);
  }
});
