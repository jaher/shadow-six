import { withActors, eachCast } from './actor-fixture.mjs';
import {profile,restEyes,animateHead} from '../../src/art/facial-relief.js';
import {test,assert} from './lib.mjs';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {readGlbArrayBuffer} from '../../tools/glb-io.mjs';
import {foldHeight,lidSlope} from '../../src/art/eyelid-fit.js';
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

test('a resting face stays closed through mixer freeze, transport and zoom, after the shot arrives',()=>{
  const face={active:true,lids:{value:0}}, u={alive:false};
  const head={uniforms:{},vertexShader:'#include <begin_vertex>'};
  animateHead(head,null,null,null,face.lids);
  assert.ok(head.uniforms.restLids===face.lids);
  // This pose is displayed upright before the visible round reaches him.
  restEyes(face,u,.2,true);
  assert.equal(face.lids.value,0);
  restEyes(face,u,.08,false);
  assert.equal(face.lids.value,.5);
  restEyes(face,u,0,false);
  assert.equal(face.lids.value,.5);
  restEyes(face,u,.1,false);
  assert.equal(face.lids.value,1);
  Object.assign(u,{alive:true,ko:'bound',state:'carried'});
  restEyes(face,u,1);
  assert.equal(face.lids.value,1);
  u.puppetOf={};
  restEyes(face,u,.11);
  assert.equal(face.lids.value,.5);
  restEyes(face,u,.3);
  assert.equal(face.lids.value,0);
  face.active=false;
  u.puppetOf=null;
  restEyes(face,u,0);
  assert.equal(face.lids.value,1);
  const other={active:true,lids:{value:0}};
  restEyes(other,{alive:true,ko:'stunned'},0);
  assert.equal(other.lids.value,1);
  restEyes(other,{alive:true},.22);
  assert.equal(other.lids.value,0);
  assert.equal(face.lids.value,1);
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

// Both lids move parallel in bind space, so the triangle normal varies
// linearly through the blink. Its dot product with the open normal must
// stay positive at closure, including partway through the detail fade.
test('eyelid creases retain their winding and a second zoom reproduces the same fit',async()=>{
  const models=JSON.parse(readFileSync(new URL('manifest.json',root),'utf8')).characters;
  const names=process.env.LID_FIT_ALL
    ? Object.keys(models).filter(id=>['commandos','enemies','guests'].includes(models[id].group))
    : ['sniper','sapper','rifleman_v08','civ_tram_driver'];
  for (const id of names) {
    const model=await rig(models[id].group+'/'+id), mesh=model.getObjectByName('LOD0');
    const {eyeL}=model.userData.shadowSix;
    const source=mesh.geometry;
    nearHead(mesh,eyeL,true,id);
    const {attributes:{position,faceShift:shift,_mask:mask},index}=mesh.geometry;
    const xyz=i=>new THREE.Vector3().fromBufferAttribute(position,i).multiplyScalar(1000);
    const origin=new THREE.Vector3(0,eyeL[2],-eyeL[1]).multiplyScalar(1000);
    const deltas=[], touched=[0,0];
    for(let i=0;i<shift.count;++i) {
      if (shift.getW(i)===0) continue;
      const q=xyz(i).sub(origin);
      assert.ok(mask.getX(i)>.5 && Math.abs(q.y)<18 && q.z> -11,id+' non-lid');
      const rim=q.addScaledVector(new THREE.Vector3().fromBufferAttribute(shift,i),10);
      const x=Math.abs(rim.x)-Math.abs(eyeL[0])*1000;
      const travel=shift.getW(i)*(foldHeight(x,rim.y,rim.z)-rim.y);
      deltas[i]=new THREE.Vector3(0,travel,travel*lidSlope);
      if (Math.abs(travel)>1) touched[+(q.x>0)]++;
    }
    assert.ok(touched.every(n=>n>=8),id+' motion '+touched);
    const normal=(a,b,c)=>new THREE.Vector3().crossVectors(b.clone().sub(a),c.clone().sub(a));
    for(let t=0;t<index.count;t+=3) {
      const ids=[index.getX(t),index.getX(t+1),index.getX(t+2)];
      if (!ids.some(i=>deltas[i]) || ids.some(i=>mask.getX(i)<=.5)) continue;
      for (const w of [.25,.5,.75,1]) {
        const p=ids.map(i=>xyz(i).addScaledVector(new THREE.Vector3().fromBufferAttribute(shift,i),10*w));
        const n=normal(...p);
        if (n.lengthSq()<1e-12) continue;
        ids.forEach((i,k)=>{ if (deltas[i]) p[k].addScaledVector(deltas[i],w); });
        assert.ok(n.dot(normal(...p))>0,id+' crease '+t+' at '+w);
      }
    }
    nearHead(mesh,eyeL,false);
    assert.equal(mesh.geometry,source);
    nearHead(mesh,eyeL,true,id);
    assert.deepEqual(mesh.geometry.attributes.faceShift.array,shift.array,id+' after zoom');
    nearHead(mesh,eyeL,false);
  }
});


// Compare both the resting contour and speech against the original
// winding. A tiny fold can turn over half way through a zoom even when
// neither endpoint is inverted.
test('short heads use their own lips and speech leaves the corners facing out',async()=>{
  const models=JSON.parse(readFileSync(new URL('manifest.json',root),'utf8')).characters;
  const short=new Set(['afrika_v02','officer_v03','rifleman_v15','rifleman_v29','sentry_v02','winter_v04']);
  const names=process.env.LIP_FIT_ALL
    ? Object.keys(models).filter(id=>['commandos','enemies','guests'].includes(models[id].group))
    : [...short,'sniper','crew_v03','rifleman_v20','spy_disguise','grethe'];
  const a=new THREE.Vector3(), b=a.clone(), c=a.clone();
  const normal=(p,q,r,n)=>n.crossVectors(a.subVectors(q,p),b.subVectors(r,p));
  for (const id of names) {
    const model=await rig(models[id].group+'/'+id), mesh=model.getObjectByName('LOD0');
    const {eyeL}=model.userData.shadowSix, source=mesh.geometry;
    const mouth=profile(source,eyeL,id).y;
    if (short.has(id)) assert.ok(mouth>57 && mouth<62,id+' landmark '+mouth);
    nearHead(mesh,eyeL,true,id);
    const {attributes:{position:p,faceShift:shift,faceTurn:turn,_mask:mask},index}=mesh.geometry;
    const pts=[], active=[], jaw=[], delta=[];
    let lower=0;
    for (let i=0;i<p.count;i++) {
      if (mask.getX(i)<=.5) continue;
      const x=1000*p.getX(i), y=(p.getY(i)-eyeL[2])*1000, z=(p.getZ(i)+eyeL[1])*1000;
      if (Math.abs(x)>62 || Math.abs(y+mouth)>51 || z< -37) continue;
      pts[i]=new THREE.Vector3(x,y,z);
      active[i]=Math.abs(x)<35 && Math.abs(y+mouth)<23 && z> -17;
      delta[i]=new THREE.Vector3().fromBufferAttribute(shift,i).multiplyScalar(10);
      jaw[i]=new THREE.Vector3(0,-5.1,-1.3).multiplyScalar(turn.getW(i));
      if (Math.abs(x)<9 && Math.abs(y+mouth)<5 && z>10 && jaw[i].y< -2) lower++;
    }
    if (short.has(id)) assert.ok(lower>1,id+' lower lip');
    const old=c.clone(), closed=c.clone(), talking=c.clone();
    const v=[c,c.clone(),c.clone()];
    let tested=0;
    for (let t=0;t<index.count;t+=3) {
      const i=index.getX(t), j=index.getX(t+1), k=index.getX(t+2);
      if (!(active[i] || active[j] || active[k]) || !(pts[i] && pts[j] && pts[k])) continue;
      if (normal(pts[i],pts[j],pts[k],old).lengthSq()<1e-12) continue;
      tested++;
      const face=[i,j,k];
      for(let step=1;step<=8;step++) {
        const w=step/8;
        for(let s=0;s<3;s++) v[s].copy(pts[face[s]]).addScaledVector(delta[face[s]],w);
        normal(...v,closed);
        for(let s=0;s<3;s++) v[s].addScaledVector(jaw[face[s]],w);
        normal(...v,talking);
        if (old.dot(closed)<=0 || old.dot(talking)<=0 || closed.dot(talking)<=0)
          assert.fail(id+' mouth triangle '+t+' at '+w);
      }
    }
    assert.ok(tested>75,id+' has no lip contour');
    nearHead(mesh,eyeL,false);
    nearHead(mesh,eyeL,true,id);
    assert.deepEqual(mesh.geometry.attributes.faceShift.array,shift.array,id+' remount positions');
    assert.deepEqual(mesh.geometry.attributes.faceTurn.array,turn.array,id+' remount motion');
    nearHead(mesh,eyeL,false);
  }
});

test('returning from tactical reuses two fitted bodies, never live GPU buffers or stands', withActors(async actor => {
  const {showPortrait}=await import('../../src/art/portrait.js');
  const {clearHeadCache}=await import('../../src/art/head-form.js');
  const {peopleCurves}=await import('../../src/art/curved-mesh.js');
  const budget=peopleCurves.remaining;
  const units=[];
  for (const id of ['spy','tonino','sniper']) {
    const h = await actor(id);
    h.setLOD('LOD0');
    const mesh=h.parts.LOD0;
    units.push({id,h,mesh,source:mesh.geometry});
  }
  const enter=({id,h,mesh})=>{
    showPortrait(h,id,true);
    assert.ok(mesh.geometry.attributes.faceShift);
    return mesh.geometry;
  };
  const leave=({id,h,mesh,source})=>{
    showPortrait(h,id,false);
    assert.equal(mesh.geometry,source);
    assert.ok(!mesh.getObjectByName('Shirt facing'));
    assert.equal(peopleCurves.remaining,budget);
  };
  const [spy,guest,sniper]=units;
  clearHeadCache();
  const first=enter(spy);
  const stand=spy.mesh.getObjectByName('Shirt facing');
  const neck=first.attributes.position.array.slice();
  let bodies=0, collars=0;
  first.addEventListener('dispose',()=>bodies++);
  stand.geometry.addEventListener('dispose',()=>collars++);
  leave(spy);
  const second=enter(guest);
  assert.ok(!peopleCurves.active.has(guest.mesh));
  leave(guest);
  assert.equal(enter(spy),first);
  assert.notEqual(spy.mesh.getObjectByName('Shirt facing'),stand);
  assert.deepEqual(first.attributes.position.array,neck);
  leave(spy);
  assert.deepEqual([bodies,collars],[2,2]);
  assert.equal(enter(guest),second);
  leave(guest);
  enter(sniper);
  leave(sniper);
  assert.notEqual(enter(spy),first);
  assert.deepEqual(spy.mesh.geometry.attributes.position.array,neck);
  leave(spy);
  clearHeadCache();
  assert.notEqual(enter(guest),second);
  leave(guest);
  clearHeadCache();
}));


test('the Colonel and the thirteen uniformed moustaches follow the upper lip',async()=>{
  const {facialHair}=await import('../../src/art/face.js');
  const {characters}=JSON.parse(readFileSync(new URL('manifest.json',root)));
  const issued=Object.keys(characters).filter(k=>characters[k].face?.facialHair==='moustache');
  assert.equal(issued.length,13);
  const review=['colonel_bust','sapper','civ_tram_driver',...issued];
  await eachCast([...review,'spy','sniper','winter_v03'], async (actor, id) => {
    const h = await actor(id);
    const sh={uniforms:{},vertexShader:THREE.ShaderLib.standard.vertexShader};
    facialHair(sh,id,h.info.enemy);
    assert.equal(sh.uniforms.apron.value,+review.includes(id),id);
    if(!review.includes(id))return;
    assert.equal(sh.uniforms.silver.value>.5,id==='colonel_bust');
    const {position:p,_mask:mask}=h.parts.LOD0.geometry.attributes;
    const [,z,y]=h.info.eyeL;
    let trapped=0;
    for(let i=0;i<p.count;i++){
      if(mask.getY(i)<.5 || p.getZ(i)+z<0 || Math.abs(p.getX(i))>.045)continue;
      const dy=y-p.getY(i);
      if(dy<.025 || dy>.09)continue;
      assert.ok(p.getZ(i)+z<.046,id+' brush reaches past face after retraction');
      trapped++;
    }
    assert.ok(trapped>40,id);
  });
});
