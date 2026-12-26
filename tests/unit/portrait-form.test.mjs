import {test,assert} from './lib.mjs';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {readGlbArrayBuffer} from '../../tools/glb-io.mjs';
import {nearHead} from '../../src/art/head-form.js';
import {studyIndex} from '../../src/art/face-study.js';
import {aimRig} from '../../src/art/characters/commandos_a/ca_runtime.js';
import {fitGrip} from '../../src/art/field-grip.js';

const root=new URL('../../assets/characters/',import.meta.url);
async function rig(file) {
  const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(()=>({name:'geometry-only',loadTexture:()=>Promise.resolve(null)}));
  const {scene}=await loader.parseAsync(readGlbArrayBuffer(new URL(file+'.glb',root).pathname),'');
  return scene;
}

test('the face chart is linear lossless data with a verified source for every cell',()=>{
  const file=readFileSync(new URL('tex/faces.webp',root));
  assert.equal(file.toString('ascii',8,16),'WEBPVP8L');
  const bits=file.readUInt32LE(21);
  assert.equal((bits&16383)+1,1024);
  assert.equal(((bits>>>14)&16383)+1,768);
  assert.ok(file.length<420*1024);
  const src=new URL('../../docs/materials/sources/',import.meta.url);
  for (const name of ['marten','heath','miles','birch','tino','walker','miner','sailor','sand','radio','sentry','veteran']) {
    const record=JSON.parse(readFileSync(new URL(name+'.json',src)));
    const image=readFileSync(new URL(name+'.png',src));
    assert.equal(record.bytes,image.length);
    assert.equal(record.sha256,createHash('sha256').update(image).digest('hex'));
    assert.deepEqual([image.readUInt32BE(16),image.readUInt32BE(20)],[1536,1536]);
  }
  const ids=Object.keys(JSON.parse(readFileSync(new URL('manifest.json',root))).characters);
  const indices=new Set(ids.map(studyIndex));
  assert.deepEqual([...indices].sort((a,b)=>a-b),Array.from({length:12},(_,i)=>i));
  for (const [a,b] of [['spy','spy_disguise'],['marine','marine_diver'],['driver','driver_burns'],['grethe','grethe_aux']])
    assert.equal(studyIndex(a),studyIndex(b));
});

test('blink and jaw follow only the near face and preserve the rig and the original below it',async()=>{
  for (const path of ['commandos/sniper','enemies/afrika_v10','guests/tonino','commandos/spy_disguise']) {
    const model=await rig(path), mesh=model.getObjectByName('LOD0');
    const {eyeL,id}=model.userData.shadowSix;
    const source=mesh.geometry, original=source.attributes.position.array.slice();
    nearHead(mesh,eyeL,true,id);
    const {position:p,faceShift:shift,faceTurn:turn}=mesh.geometry.attributes;
    assert.equal(shift.array.byteLength+turn.array.byteLength,p.count*8);
    let jaw=0;
    const lids=[0,0];
    for (let i=0;i<p.count;i++) {
      const x=p.getX(i), y=p.getY(i)-eyeL[2];
      if (Math.abs(shift.getW(i))>.05) {
        assert.ok(Math.abs(y)<.02 && Math.abs(Math.abs(x)-Math.abs(eyeL[0]))<.018);
        lids[+(x>0)]++;
      }
      if (turn.getW(i)>.5) {
        assert.ok(y<-.04 && y>-.148 && Math.abs(x)<.04);
        jaw++;
      }
      if (y<-.201) assert.equal(Math.hypot(shift.getX(i),shift.getY(i),shift.getZ(i),shift.getW(i),turn.getW(i)),0);
    }
    assert.ok(lids.every(n=>n>5) && jaw>5,id);
    nearHead(mesh,eyeL,false);
    assert.equal(mesh.geometry,source);
    assert.deepEqual(source.attributes.position.array,original);
  }
});

test('the collar follows its owner through repeated wardrobe changes and has a bounded lifetime',async()=>{
  const model=await rig('commandos/spy'), {eyeL,id}=model.userData.shadowSix;
  const a=model.getObjectByName('LOD0'),b=a.clone();
  for (let i=0;i<3;i++) {
    for (const mesh of [a,b,a]) nearHead(mesh,eyeL,true,id);
    const stand=a.getObjectByName('Shirt facing');
    assert.equal(stand.skeleton,a.skeleton);
    const g=stand.geometry;
    assert.equal(g,b.getObjectByName('Shirt facing').geometry);
    const {position,skinWeight}=g.attributes;
    assert.ok(position.count<1800 && position.array.every(Number.isFinite));
    for (let i=0;i<skinWeight.count;i++) {
      const sum=new THREE.Vector4().fromBufferAttribute(skinWeight,i).manhattanLength();
      assert.ok(Math.abs(sum-1)<1e-5);
    }
    let released=0;
    g.addEventListener('dispose',()=>released++);
    nearHead(a,eyeL,false);
    assert.equal(released,0);
    nearHead(b,eyeL,false);
    assert.equal(released,1);
    assert.ok(!a.getObjectByName('Shirt facing') && !b.getObjectByName('Shirt facing'));
  }
});

test('the Sniper takes the stock before raising it and lets go only when slung',async()=>{
  const object=await rig('commandos/sniper'), bones={};
  object.traverse(o=>{if(o.isBone)bones[o.name]=o;});
  const w=(await rig('weapons/weapons')).getObjectByName('no4_sniper');
  const sockets=w.userData.sockets={};
  w.traverse(o=>{
    const name=o.name.match(/(grip_[lr]|butt|muzzle|scope)$/);
    if (name) sockets[name[1]]=o;
  });
  w.name='weapon_no4_sniper';
  bones.spine_03.add(w);
  object.updateMatrixWorld(true);
  const home=bones.upperarm_r.matrixWorld.clone();
  home.setPosition(bones.upperarm_r.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(-.08,-.31,-.07)));
  const h={bones,object,weapon:w,weaponName:'no4_sniper',_home:{twoHand:false}};
  const mat=new THREE.MeshStandardMaterial();
  const sh={uniforms:{},vertexShader:THREE.ShaderLib.standard.vertexShader};
  fitGrip(mat,object.getObjectByName('LOD0'),h,'sniper')(sh);
  for (const wa of [.01,.23,.47,.76,.80,1,.80,.76,.47,.23,.01]) {
    assert.ok(aimRig(h,wa,home));
    mat.onBeforeRender();
    const grip=sh.uniforms.gripWeight.value;
    if (wa>=.23) assert.equal(grip.x,1);
    if (wa<=.23) {
      assert.equal(grip.y,0);
      assert.ok(home.elements.every((v,i)=>Math.abs(w.matrixWorld.elements[i]-v)<1e-5));
    }
    if (wa===.76) assert.ok(grip.y>.98 && grip.y<1);
    if (wa>=.80) assert.equal(grip.y,1);
    if (wa>=.23 && wa<=.47) {
      const hand=bones.hand_r.getWorldPosition(new THREE.Vector3());
      assert.ok(hand.distanceTo(h.stockWrists[0].clone().applyMatrix4(w.matrixWorld))<.004);
    }
  }
  mat.dispose();
});
