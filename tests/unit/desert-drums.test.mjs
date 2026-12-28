import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { test, near, assert } from './lib.mjs';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { fitDesertDrums } from '../../src/art/desert-drums.js';
import { registerAuthoredWinding } from '../../src/art/gameplay-winding.js';
import { gameplayGeometry } from '../../src/engine/gameplay-geometry.js';

const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
loader.register(()=>({name:'geometryOnly',loadTexture:async()=>null}));
const file=rel=>new URL('../../assets/models/'+rel,import.meta.url);

async function load(region,name,level) {
  const {assets}=JSON.parse(readFileSync(file('buildings/manifest-'+region+'.json')));
  const gltf=await loader.parseAsync(readGlbArrayBuffer(file(assets[name].lods[level].url)), '');
  registerAuthoredWinding(gltf);
  const original=new Map(),root=gltf.scene;
  root.traverse(o=>{ if(o.isMesh) original.set(o,gameplayGeometry(o.geometry)); });
  assert.ok(fitDesertDrums(root,name,level));
  assert.equal(fitDesertDrums(root,name,level),false);
  for (const [o,g] of original) {
    assert.equal(gameplayGeometry(o.geometry),g);
    for (const a of Object.values(o.geometry.attributes)) assert.ok(a.array.every(Number.isFinite));
  }
  return key=>[...original.keys()].find(o=>o.material.name==='kit:'+key);
}

function vertices(mesh) {
  const p=mesh.geometry.attributes.position;
  return Array.from({length:p.count},(_,i)=>new THREE.Vector3().fromBufferAttribute(p,i).applyMatrix4(mesh.matrixWorld));
}

test('Maradah: six standing drums bear on the deck, the upper pair on four lids each, and the service can sits clear on the ground',async()=>{
  for(const level of [0,1,2]){
    const find=await load('maradah','drum_stack_ms',level);
    const deck=new THREE.Box3().setFromPoints(vertices(find('timber_beam~9e8466')));
    const steel=find('paint_metal~566670'), v=vertices(steel);
    if (level===2) assert.ok(steel.geometry.index.count/3<900);
    const size=v.length/9;
    const box=Array.from({length:9},(_,i)=>new THREE.Box3().setFromPoints(v.slice(i*size,(i+1)*size)));
    assert.equal(box[6].max.y,1.9639887115273003); // original quantised top used by rifle clearance
    for (let i=0;i<6;i++) {
      near(box[i].min.y,deck.max.y,.0001);
      for(let j=0;j<i;j++) assert.ok(!box[i].intersectsBox(box[j]));
    }
    for(const i of [6,7]) {
      near(box[i].min.y,box[0].max.y,.0001);
      const u=box[i].getCenter(new THREE.Vector3());
      const seats=box.slice(0,6).filter(b=>{
        const p=b.getCenter(new THREE.Vector3());
        return Math.hypot(u.x-p.x,u.z-p.z)<.5;
      });
      assert.equal(seats.length,4);
    }
    near(box[8].min.y,0,.0001);
    assert.ok(box[8].min.z>deck.max.z);
    if (level===0) {
      const ink=vertices(find('decals_dz')).filter(p=>p.y>.1);
      assert.equal(ink.length,18);
      // Check the stencils against the actual front shell vertices.
      const ray=new THREE.Raycaster();
      for(const p of ink) {
        ray.set(new THREE.Vector3(p.x,p.y,p.z+.01),new THREE.Vector3(0,0,-1));
        const dz=p.z-ray.intersectObject(steel)[0].point.z;
        assert.ok(dz>.0005 && dz<.002);
      }
    }
  }
});

test('Bab el Qattara: 35 mm deck on the runners, yellow drums seated on both crossbars',async()=>{
  for(const level of [0,1,2]){
    const find=await load('bab-el-qattara','drum_dump_yellow_bq',level);
    const board=vertices(find('boards_weathered~dbc6a8'));
    const h=board.filter(p=>p.y<.2).map(p=>p.y);
    for (const y of h) assert.ok([0,.09,.125].some(v=>Math.abs(y-v)<.0001));
    near(Math.max(...h),.125,.0001);
    const rails=vertices(find('timber_beam~b79e7f'));
    const y=Math.max(...rails.map(p=>p.y));
    const steel=vertices(find('paint_metal~efc119'));
    near(Math.min(...steel.map(p=>p.y)),y,.0001);
    for (const x of [-1.35,-.70]) for (const z of [1.42,1.77]) {
      assert.ok(steel.some(p=>Math.abs(p.x-x)<.005 && Math.abs(p.z-z)<.074 && Math.abs(p.y-y)<.0001));
    }
  }
});
