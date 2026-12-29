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
import { cuffEdges } from '../../src/render/field-eye.js';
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
  const part={motion:new Group(),weapon:eyeProp(item,gun)||sightRifle(gun,item),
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
