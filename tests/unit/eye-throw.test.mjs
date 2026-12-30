import { Group, Matrix4, PerspectiveCamera, Vector3 } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { MeshBVH } from '../../vendor/three-mesh-bvh/index.module.js';
import { GLTFLoader } from '../../src/engine/glb-gzip.js';
import { unpackAssembly } from '../../src/art/sight-bake.js';
import { displaySightHands } from '../../src/art/sight-hands.js';
import { forearm } from '../../src/art/bare-grip.js';
import { eyeProp } from '../../src/art/eye-props.js';
import { sightRifle } from '../../src/art/field-arms.js';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { Commando } from '../../src/entities/commando.js';
import '../../src/abilities/bcd-throw.js';
import { EyeThrow } from '../../src/render/eye-throw.js';
import { cuffEdges, FieldCarry } from '../../src/render/field-eye.js';
import { gripShape } from './grip-shape.mjs';
import { makeSim } from './abilsim.mjs';
import { assert, near, test } from './lib.mjs';

const cases = [
  ['grenade','sapper','grenade','mills_bomb',42],
  ['stone','greenberet','stones','stone',24],
  ['cigarettes','grethe','cigarettes','cig_pack',24],
  ['stone','tonino','stones','stone',24],
  ['cigarettes','tonino','cigarettes','cig_pack',24]
];

function setup([id,role,slot,item], count=1) {
  // The helper's automatic role spawner is BEL-only.
  const campaign=id==='grenade' ? 'BEL' : 'BCD';
  const sim=makeSim({campaign},{brains:false}), {world}=sim;
  const u=world.add(new Commando({campaign,role,x:10,z:10,heading:0,inventory:{[slot]:count}}));
  world.groundY=(x,z)=>.087*x-.061*z;
  const arm={unit:u,eye:1,raise:1,held:item};
  const toss=new EyeThrow();
  const start=()=>assert.ok(u.issue({type:'ability',id,target:{x:19.8,z:10}}));
  const step=()=>{
    for (const p of world.projectiles) p.savePrev();
    sim.step();
  };
  function sample(alpha=1) {
    arm.poseTime=world.time-(1-alpha)/60;
    for (const p of world.projectiles) p.syncTransform(alpha);
    return toss.sample(arm,1/60);
  }
  start();
  return {sim,world,u,arm,start,step,sample,toss};
}

async function assembly(item,bare) {
  const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(()=>({name:'geometry-only',loadTexture:()=>Promise.resolve(null)}));
  const bytes=readGlbArrayBuffer('assets/characters/weapons/eye-'+item+'.glb');
  const {hands,gun,landmarks}=unpackAssembly(await loader.parseAsync(bytes,''));
  if (bare) forearm(hands);
  const part={landmarks,motion:new Group(),weapon:eyeProp(item,gun)||sightRifle(gun,item),
    gloves:displaySightHands(null,hands,landmarks)};
  part.gloves.scale.setScalar(.001);
  part.motion.add(part.gloves,part.weapon);
  return part;
}

function lens(item) {
  const eye=new PerspectiveCamera(Math.atan(.56)*360/Math.PI,16/9,.008,1.6);
  if (item==='mills_bomb') {
    eye.position.set(.219,.176,-.312); eye.lookAt(-.028,-.110,.614); eye.rotateZ(.226);
  } else if (item==='cig_pack') {
    eye.position.set(.156,.131,-.379); eye.lookAt(.130,-.087,.597); eye.rotateZ(.359);
  } else {
    eye.position.set(.107,.222,-.313); eye.lookAt(.168,-.27,.555); eye.rotateZ(.227);
  }
  eye.updateMatrixWorld();
  return eye;
}

test('Real throw ticks retain the empty hand after the last item and restore world visibility on error', () => {
  for (const entry of cases) {
    const [,,slot,item,ticks]=entry;
    const {world,u,arm,sample,step,toss}=setup(entry);
    for(let i=0;i<ticks;i++) {
      assert.equal(sample(),item);
      assert.ok(u.has(slot));
      assert.equal(world.projectiles.length,0);
      step();
    }
    assert.equal(sample(),item);
    assert.ok(!u.has(slot));
    const p=world.projectiles[0], pose=p.object3d;
    assert.equal(p.thrower,u);
    near(p.t,1/60);
    const before=p.serialize(), matrix=pose.position.clone();
    assert.throws(()=>{
      toss.mask(arm);
      try {
        assert.ok(!pose.visible);
        throw Error('draw failed');
      } finally { toss.unmask(); }
    },/draw failed/);
    assert.ok(pose.visible);
    assert.deepEqual(p.serialize(),before);
    assert.ok(pose.position.equals(matrix));
    arm.eye=.8;
    toss.mask(arm);
    assert.ok(pose.visible);
    arm.eye=1;
    for(let i=0;i<12;i++) { step(); assert.equal(sample(),item); }
    toss.mask(arm);
    assert.ok(pose.visible);
    for(let i=0;i<6;i++) step();
    assert.equal(sample(),null);
    assert.equal(toss.sample(null,0),null);
  }
});

test('Interrupting a repeat throw keeps the unused item and never borrows the previous projectile', () => {
  const {world,u,arm,start,step,sample,toss}=setup(cases[1],3);
  sample();
  for(let i=0;i<24;i++) step();
  sample();
  const old=world.projectiles[0];
  start();
  for(let i=0;i<17;i++) { step(); sample(); }
  assert.ok(u.cancelAction());
  assert.equal(sample(),'stone');
  toss.mask(arm);
  assert.ok(old.object3d.visible);
  assert.equal(u.inventory.get('stones'),2);
  for(let i=0;i<11;i++) step();
  assert.equal(sample(),null);
  assert.equal(world.projectiles.length,1);
  start();
  for(let i=0;i<24;i++) { sample(); step(); }
  assert.equal(sample(),'stone');
  toss.mask(arm);
  assert.ok(!world.projectiles.at(-1).object3d.visible);
  toss.unmask();
  assert.equal(u.inventory.get('stones'),1);
});

test('A replacement cast keeps the interrupted wrist and does not replay a skipped refill',async()=>{
  const {arm,u,world,toss,sample,start,step}=setup(cases[1],3);
  const part=await assembly('stone',true), eye=lens('stone');
  arm.prone=1;
  function wrist() {
    assert.equal(sample(),'stone');
    toss.seat(arm,part,eye,eye);
    try {
      part.motion.updateMatrixWorld(true);
      return part.weapon.matrixWorld.clone();
    } finally {toss.restore(part);}
  }
  sample();
  for(let i=0;i<21;i++) step();
  const before=wrist();
  assert.ok(u.cancelAction());
  assert.ok(u.issue({type:'ability',id:'stone',target:{x:1,z:10}}));
  const after=wrist();
  for(let i=0;i<16;i++) near(before.elements[i],after.elements[i],1e-8);
  assert.equal(world.projectiles.length,0);
  for(let i=0;i<24;i++) step();
  sample();
  assert.equal(world.projectiles.length,1);
  start();
  for(let i=0;i<17;i++) step();
  const shown=new Vector3().setFromMatrixPosition(wrist()).project(eye);
  assert.ok(shown.y>-1,'skipped frames must not restart the refill');
  toss.mask(arm);
  assert.ok(world.projectiles[0].object3d.visible);
  assert.equal(u.inventory.get('stones'),2);
});

test('A different order requests its own prop while the outgoing palm still owns the release',()=>{
  const {arm,u,world,toss,sample,step}=setup(cases[1]);
  u.gainItem('cigarettes',1);
  sample();
  for(let i=0;i<24;i++) step();
  assert.equal(sample(),'stone');
  assert.ok(u.issue({type:'ability',id:'cigarettes',target:{x:1,z:10}}));
  assert.equal(sample(),'cig_pack');
  assert.equal(toss.def.item,'stone');
  const live=world.projectiles[0].object3d;
  toss.mask(arm);
  assert.ok(!live.visible);
  toss.unmask();
  arm.held='cig_pack';
  step();
  assert.equal(sample(),'cig_pack');
  assert.equal(toss.def.item,'cig_pack');
  toss.mask(arm);
  assert.ok(live.visible);
});

test('A skipped flight cannot put a consumed stone back into the outgoing hand',async()=>{
  const {sim,u,world,sample,toss,arm}=setup(cases[1]);
  const part=await assembly('stone',true), eye=lens('stone');
  assert.equal(sample(),'stone');
  sim.run(1.2);
  assert.ok(!u.has('stones'));
  assert.equal(world.projectiles.length,0);
  assert.equal(sample(),null);
  toss.seat(arm,part,eye,eye);
  assert.ok(!part.weapon.visible);
  toss.restore(part);
  arm.held='colt1911';
  assert.equal(sample(),null);
});

test('Baked fingers open without crossing the prop, then the hero and live arc meet at the same pixel',async()=>{
  for (const entry of cases) {
    const [,role,,item,ticks]=entry;
    const {world,arm,step,sample,toss}=setup(entry);
    const part=await assembly(item,role==='greenberet'), {motion,weapon,gloves}=part;
    const eye=lens(item), camera=eye.clone();
    camera.position.set(10.205,1.575+world.groundY(10,10),10);
    camera.lookAt(20,1.02,8.8);
    camera.updateMatrixWorld();
    const hands=gloves.geometry, {position,normal,cloth}=hands.attributes;
    const base=position.array.slice(), normals=normal.array.slice();
    const edges=cuffEdges(hands);
    const gun=new MeshBVH(weapon.geometry,{indirect:true});
    hands.boundsTree=new MeshBVH(hands,{indirect:true});
    function draw(alpha=1,check=false) {
      sample(alpha);
      toss.mask(arm);
      toss.unmask();
      toss.seat(arm,part,eye,camera);
      motion.updateMatrixWorld(true);
      try {
        const view=new Matrix4().multiplyMatrices(eye.matrixWorldInverse,motion.matrixWorld);
        const pt=new Vector3();
        for (const edge of edges) {
          pt.copy(edge).applyMatrix4(view);
          assert.ok(pt.y-.56*pt.z<-.002,role+' exposed forearm');
        }
        if (check) {
          gripShape(item,hands.index.array,position,cloth,normal,1,true);
          if (weapon.visible) {
            hands.boundsTree.refit();
            const m=new Matrix4().copy(weapon.matrixWorld).invert().multiply(gloves.matrixWorld);
            assert.ok(!gun.intersectsGeometry(hands,m),item+' finger hit '+alpha);
          }
        }
        return {p:new Vector3().setFromMatrixPosition(view),
          pixel:new Vector3().setFromMatrixPosition(weapon.matrixWorld).project(eye),
          visible:weapon.visible};
      } finally {
        toss.restore(part);
        assert.ok(!motion.position.length() && !weapon.position.length());
        assert.ok(weapon.visible);
        assert.deepEqual(position.array,base);
        assert.deepEqual(normal.array,normals);
      }
    }
    const first=draw().p;
    let wind,previous=first,midSpeed,lateSpeed;
    for(let i=1;i<ticks;i++) {
      step();
      const {p,visible}=draw(1,i===ticks-1);
      assert.ok(visible);
      if(i===Math.round(ticks*.55)) wind=p;
      if(i===Math.round(ticks*.7)) midSpeed=p.distanceTo(previous);
      if(i===ticks-1) lateSpeed=p.distanceTo(previous);
      previous=p;
    }
    assert.ok(wind.z>first.z+.07 && previous.z<wind.z-.14);
    assert.ok(lateSpeed>midSpeed*1.8);
    step();
    const p=world.projectiles[0];
    const release=draw(0,true);
    near(release.p.distanceTo(previous),0,1e-8);
    for (const a of [.06,.18,.36,.74,1]) assert.ok(draw(a,true).visible);
    // At prone height the simulation arc starts above the eye. The
    // object should leave the palm before it climbs towards that arc.
    arm.prone=1;
    camera.position.set(10.68,.305+world.groundY(10,10),10);
    camera.lookAt(20,camera.position.y-1,10);
    camera.updateMatrixWorld();
    const start=draw(0,true).pixel;
    let last=start;
    for (const a of [.06,.18,.36,.74,1]) {
      const {visible,pixel}=draw(a,true);
      assert.ok(visible);
      assert.ok(pixel.x<=last.x+.01,'release reverses sideways');
      last=pixel;
    }
    assert.ok(last.y>start.y && last.y-start.y<.24,'release jumped above the hand');
    arm.prone=0;
    camera.position.set(10.205,1.575+world.groundY(10,10),10);
    camera.lookAt(20,1.02,8.8);
    camera.updateMatrixWorld();
    const facing=camera.quaternion.clone();
    camera.lookAt(9.3,camera.position.y,9.57);
    camera.updateMatrixWorld();
    assert.ok(draw(.7,true).visible,'turn through release');
    camera.quaternion.copy(facing);
    camera.updateMatrixWorld();
    assert.deepEqual(draw(.75),draw(.75),'frozen repaint');
    while(p.t<toss.join) step();
    const bridge=draw(1-(p.t-toss.join+1e-6)*60);
    assert.ok(bridge.visible);
    const live=p.object3d.position.clone().project(camera);
    near(bridge.pixel.x,live.x,1e-6);
    near(bridge.pixel.y,live.y,1e-6);
    step();
    assert.ok(!draw().visible);
    while(p.t<.315) step();
    assert.ok(!draw().visible,'no spent item during stow');
  }
});

test('Throwing wrist follows through from the right, with no exposed sleeve in front, behind or on Fold',async()=>{
  const jobs=[cases[0]];
  for (const role of ['sapper','driver','diver','sniper','greenberet','spy','tonino','grethe']) {
    if (role!=='grethe') jobs.push(['stone',role,'stones','stone',24]);
    jobs.push(['cigarettes',role,'cigarettes','cig_pack',24]);
  }
  const loaded=new Map();
  for (const entry of jobs) {
    const [id,role,,item,ticks]=entry, bare=role==='greenberet', key=item+bare;
    if (!loaded.has(key)) loaded.set(key,await assembly(item,bare));
    const part=loaded.get(key), g=part.gloves.geometry, p=g.attributes.position;
    const {arm,step,sample,toss}=setup(entry,2);
    const view=new Matrix4(), a=new Vector3(), b=new Vector3(), v=new Vector3();
    const wrist=new Vector3(), elbow=new Vector3(), ring=[];
    // The last 40 vertices are the open end of the throwing arm.
    // Follow the indexed seam back to the original wrist in both fits.
    for (let i=0;i<40;i++) {
      const edge=new Vector3().fromBufferAttribute(p,p.count-40+i).multiplyScalar(.001);
      ring.push(edge);
      elbow.addScaledVector(edge,1/40);
      const lip=g.index.getX(g.index.count-63*40*6+6*i+1);
      wrist.addScaledVector(v.fromBufferAttribute(p,lip),.001/40);
    }
    const camera=new PerspectiveCamera();
    // FieldCarry's low-stance roll and bob can coincide with an
    // off-axis release. Use both gait extremes and the original take.
    const passes=[
      [0,.115,0,0,16/9], [0,.115,1,0,884/734], [Math.PI,0,0,0,884/734],
      [-.5,.55,1,1,884/734], [.5,.55,1,-1,16/9], [-Math.PI/2,-1.23,1,0,16/9],
      [Math.PI/2,1.45,0,0,884/734],
    ].map(([yaw,pitch,low,sway,aspect])=>{
      const eye=lens(item);
      eye.aspect=aspect;
      eye.updateProjectionMatrix();
      if (sway) {
        const phase=sway*1.4;
        eye.position.x+=.036*Math.sin(phase);
        eye.position.y+=.025*Math.cos(2*phase);
        eye.position.z+=.046*Math.sin(phase-.7);
        eye.rotateZ(.153*Math.sin(phase+.28));
      }
      if (pitch===1.45) eye.rotateX(.1);
      eye.updateMatrixWorld();
      return {eye,yaw,pitch,low};
    });
    let crossed=0;
    for (let i=0;i<=ticks+13;i++) {
      if (i) step();
      sample();
      for (const {eye,yaw,pitch,low} of passes) {
        camera.rotation.set(-pitch,-Math.PI/2+yaw,0,'YXZ');
        arm.prone=low;
        arm.eyePitch=pitch;
        toss.seat(arm,part,eye,camera);
        try {
          part.motion.updateMatrixWorld(true);
          view.multiplyMatrices(eye.matrixWorldInverse,part.motion.matrixWorld);
          let top=-Infinity;
          for (const e of ring) {
            v.copy(e).applyMatrix4(view);
            top=Math.max(top,v.y-.56*v.z);
          }
          const where=role+' '+id+' tick '+i+' yaw '+yaw;
          assert.ok(top<-.008,where+' exposes sleeve end');
          if (yaw || i<ticks-2 || i>ticks+6) continue;
          a.copy(wrist).applyMatrix4(view);
          b.copy(elbow).applyMatrix4(view);
          const h=a.y-.56*a.z;
          if (h<=0) continue;
          // The open edge itself can stay hidden while the sleeve
          // sweeps so far left it appears to be a different arm.
          a.lerp(b,h/(h-(b.y-.56*b.z)));
          assert.ok(a.x>0 && -a.z>eye.near,where+' arm came from the left');
          if (a.x<-.56*eye.aspect*a.z) crossed++;
        } finally {toss.restore(part);}
      }
    }
    assert.ok(crossed>=10,role+' '+id+' needs a visible follow-through');
  }
});

// Measure each digit on the actual baked hand. Landmarks live in the
// mirrored bind frame, independently of the prop and current articulation.
function digits(part) {
  const {position,cloth}=part.gloves.geometry.attributes;
  const hand=part.landmarks.map(p=>new Vector3(...p));
  const point=new Vector3();
  const skin=[];
  for(let i=0;i<cloth.count && !cloth.getW(i);i++) skin.push(i);
  return hand.slice(2,7).map((root,i)=>[.08,.4,.68,.96].map(t=>{
    const joint=root.clone().lerp(hand[i+7],t);
    joint.x*=-1;
    const nearest=skin.map(k=>[point.fromBufferAttribute(cloth,k).distanceToSquared(joint),k])
      .sort((a,b)=>a[0]-b[0]).slice(0,8);
    return ()=>{
      const mean=new Vector3();
      for(const [,k] of nearest) mean.addScaledVector(point.fromBufferAttribute(position,k),1/8);
      return mean;
    };
  }));
}

test('Throw opens the actual digits in sequence, extends the outer joints and relaxes after release',async()=>{
  for (const entry of cases.slice(0,3)) {
    const [,role,,item,ticks]=entry;
    const {arm,toss,step,sample,world}=setup(entry);
    const part=await assembly(item,role==='greenberet'), {motion,gloves}=part;
    const eye=lens(item), camera=new PerspectiveCamera();
    camera.position.set(10.205,1.575+world.groundY(10,10),10);
    camera.lookAt(20,1.02,10);
    const g=gloves.geometry, {position,cloth,normal}=g.attributes;
    const fingers=digits(part);
    const read=()=>fingers.map(curve=>curve.map(joint=>joint()));
    const rest=read();
    const chord=([a,b,c,d])=>a.distanceTo(d)/(a.distanceTo(b)+b.distanceTo(c)+c.distanceTo(d));
    const travel=hand=>hand.map((finger,i)=>finger[3].distanceTo(rest[i][3]));
    const pixel=p=>p.clone().applyMatrix4(gloves.matrixWorld).project(eye).multiply(new Vector3(640,360,0));
    let last=rest,peak;
    for(let i=0;i<=ticks+10;i++) {
      if(i) step();
      sample();
      if(i<ticks-5) continue;
      toss.mask(arm);
      toss.unmask();
      toss.seat(arm,part,eye,camera);
      try {
        motion.updateMatrixWorld(true);
        const current=read(), label=item+' '+i;
        for(let j=0;j<5;j++)
          assert.ok(current[j][3].distanceTo(last[j][3])<25,label+' fingertip jump '+j);
        last=current;
        // The greatest pressure on a web need not be at launch.
        if(i>=ticks && i<=ticks+5) gripShape(label,g.index.array,position,cloth,normal,1,true);
        if(i===ticks) {
          const [index,,,little]=travel(current);
          assert.ok(index>little+5,label+' index leads the little finger');
        }
        if(i===ticks+2) {
          peak=travel(current);
          for(let j=0;j<4;j++) {
            const digit=current[j];
            assert.ok(chord(digit)>chord(rest[j])+.02,label+' still curled '+j);
            assert.ok(pixel(digit[0]).distanceTo(pixel(digit[3]))>35,label+' foreshortened '+j);
          }
          assert.ok(peak[0]>30 && peak[4]>10 && peak[4]<26,label+' opposed thumb');
        }
        if(i===ticks+3 && item==='stone') {
          // Unwind each pad as well as lifting its base off the palm.
          const [,,ring,little]=travel(current);
          assert.ok(ring>42 && little>30,label+' fingers stayed in the grip');
          assert.ok(chord(current[2])>.87 && chord(current[3])>.84,label+' hooked fingertips');
        }
        if(i===ticks+10)
          assert.ok(travel(current)[0]<peak[0]-3,label+' follow-through stayed rigid');
      } finally {toss.restore(part);}
    }
  }
});

test('Fold wind-up keeps the item in frame, even as the left and right cuts roll the sleeve',async()=>{
  for(const entry of cases.slice(0,3)) {
    const [,role,,item,ticks]=entry;
    const {arm,toss,step,sample}=setup(entry);
    const part=await assembly(item,role==='greenberet'), {motion,gloves,weapon}=part;
    const eye=lens(item),camera=new PerspectiveCamera();
    eye.aspect=884/734;
    eye.updateProjectionMatrix();
    const g=gloves.geometry, p=g.attributes.position, prop=weapon.geometry.attributes.position;
    const wrist=new Vector3(), elbow=new Vector3(), v=new Vector3(), view=new Matrix4();
    for(let i=0;i<40;i++) {
      const lip=g.index.getX(g.index.count-63*40*6+6*i+1);
      wrist.addScaledVector(v.fromBufferAttribute(p,lip),.001/40);
      elbow.addScaledVector(v.fromBufferAttribute(p,p.count-40+i),.001/40);
    }
    const prev=[];
    for(let i=0;i<=ticks+6;i++) {
      if(i) step();
      sample();
      if(i<ticks*.35) continue;
      for(const [j,yaw] of [0,-Math.PI/2,Math.PI/2,Math.PI].entries()) {
        camera.rotation.set(-.115,-Math.PI/2+yaw,0,'YXZ');
        arm.prone=1;
        arm.eyePitch=.115;
        toss.seat(arm,part,eye,camera);
        try {
          const label=item+' '+i+' yaw '+yaw;
          motion.updateMatrixWorld(true);
          view.multiplyMatrices(eye.matrixWorldInverse,motion.matrixWorld);
          const a=wrist.clone().applyMatrix4(view), b=elbow.clone().applyMatrix4(view);
          if(i<ticks) assert.ok(a.x>0,label+' wrist switched hands');
          if(prev[j]) assert.ok(prev[j].distanceTo(a)<.080,label+' wrist snapped');
          prev[j]=a;
          const h=a.y-.56*a.z;
          if(h>0) assert.ok(a.clone().lerp(b,h/(h-(b.y-.56*b.z))).x>0,label+' left cuff');
          if(!yaw && i===Math.round(ticks*.55)) {
            for(let k=0;k<prop.count;k++) {
              v.fromBufferAttribute(prop,k).applyMatrix4(weapon.matrixWorld).project(eye);
              assert.ok(Math.abs(v.x)<1 && Math.abs(v.y)<1,label+' cropped item');
            }
            assert.deepEqual(motion.scale.toArray(),[1,1,1]);
          }
          if(i<ticks-3) continue;
          view.multiplyMatrices(eye.matrixWorldInverse,gloves.matrixWorld);
          for(let k=0;k<p.count;k++) {
            v.fromBufferAttribute(p,k).applyMatrix4(view);
            assert.ok(v.z< -eye.near || v.y-.56*v.z<0,label+' near plane');
          }
        } finally {toss.restore(part);}
      }
    }
  }
});

test('A steep turn through the live throw cannot take the item back through the fingers',async()=>{
  for(const entry of cases.slice(0,3)) {
    const [,role,,item,ticks]=entry;
    const {arm,toss,step,sample,world}=setup(entry);
    const part=await assembly(item,role==='greenberet'), {motion,gloves,weapon}=part;
    const eye=lens(item), camera=new PerspectiveCamera();
    const prop=new MeshBVH(weapon.geometry,{indirect:true}), hands=gloves.geometry;
    hands.boundsTree=new MeshBVH(hands,{indirect:true});
    camera.position.set(10.205,1.575+world.groundY(10,10),10);
    arm.eyePitch=1.45;
    eye.rotateX(.1);
    eye.updateMatrixWorld();
    sample();
    for(let i=0;i<ticks;i++) step();
    for(let tick=0;tick<4;tick++) {
      if(tick) step();
      for(const alpha of [.25,.5,5/7,.75,1]) {
        sample(alpha);
        if(toss.age>=toss.join) continue;
        toss.mask(arm);
        toss.unmask();
        for(const yaw of [2.65,-2.65,Math.PI]) {
          camera.rotation.set(-arm.eyePitch,-Math.PI/2+yaw,0,'YXZ');
          toss.seat(arm,part,eye,camera);
          try {
            motion.updateMatrixWorld(true);
            assert.ok(weapon.visible);
            hands.boundsTree.refit();
            const m=weapon.matrixWorld.clone().invert().multiply(gloves.matrixWorld);
            assert.ok(!prop.intersectsGeometry(hands,m),item+' contact at '+toss.age+' yaw '+yaw);
          } finally {toss.restore(part);}
        }
      }
    }
  }
});

test('A zoom at release draws just one throwing hand and does not refill a spent item', () => {
  for (const entry of cases) {
    const [kind,role,slot,item,n]=entry;
    for (const enter of [false,true]) {
      const {world,u,arm,step}=setup(entry);
      const field=new FieldCarry({});
      const cam=new PerspectiveCamera();
      const view={shoulder:arm,camera:cam};
      field.prepare=field.prime=field.primeControl=()=>{};
      field.parts.set(item+(role==='greenberet'?'-bare':''),{motion:new Group()});
      arm.height=1.5;
      arm.held=null;
      for (let i=0;i<n+34;i++) {
        const t=Math.min(1,Math.max(0,(i-n+(enter ? 15 : 5))/.58/60));
        arm.wantEye=enter || !t;
        arm.eye=enter ? t*t*(3-2*t) : 1-t*t*(3-2*t);
        arm.poseTime=world.time;
        field.update(view,1/60);
        const toss=field.throwing;
        if (i===n) {
          assert.equal(world.projectiles.length,1);
          assert.ok(!u.has(slot));
          // Returning to the map removes the whole shoulder camera.
          toss.mask(null);
          assert.ok(world.projectiles[0].object3d.visible);
          toss.mask(arm);
          assert.equal(world.projectiles[0].object3d.visible,enter,kind+' launch');
          toss.unmask();
        }
        if (enter && i>=n) assert.notEqual(arm.held,item,kind+' second arm at '+i);
        step();
      }
    }
  }
});
