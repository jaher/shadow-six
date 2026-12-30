import {Group,PerspectiveCamera,Vector3,BufferGeometry,Float32BufferAttribute,Quaternion} from 'three';
import {MeshBVH} from '../../vendor/three-mesh-bvh/index.module.js';
import {UnitModel,charactersFrame,transportFrame} from '../../src/art/unit-model.js';
import {makeBearTrap,settleTrap} from '../../src/art/bear-trap.js';
import {catchBoot,trapStep} from '../../src/art/trap-step.js';
import {trapTilt} from '../../src/art/trap-seat.js';
import {recordTrap,trapTransfer} from '../../src/art/trap-transfer.js';
import {PlantGesture} from '../../src/render/eye-plant.js';
import {loadTrapGrip,poseHand} from './trap-grip.mjs';
import {releaseEyePart} from '../../src/art/eye-props.js';
import {seatTrap,braceTrap} from '../../src/render/eye-trap.js';
import {makeSim,guard} from './abilsim.mjs';
import {test,assert,near} from './lib.mjs';
import {eachCast,withActors} from './actor-fixture.mjs';

async function rig(actor,id) {
  const h=await actor(id),root=new Group();
  const body=new Group();
  body.name='body';root.add(body);body.add(h.object);
  h.setLOD('LOD0');
  const load=id==='sapper';
  const entry=load?{runtime:'commandos_b',group:'commandos'}:{runtime:'enemies',group:'enemies'};
  const real={root,inner:h,entry,ready:Promise.resolve(),
    equipProp(){},setWeapon(){},dispose(){},getSocket:name=>h.bones[name],hasAnim:name=>!!h.clip(name),
    setAnim:(name,opts)=>h.setAnim(name,opts),update(dt){h.update(dt);return true;}};
  const model=new UnitModel(real,load?{role:'sapper',faction:'player'}:{faction:'enemy'});
  return {h,root,model};
}

// An oblique approach to the spring. Use the real mixer, both leg rigs
// and the grounded death clip, starting just inside the trigger.
async function fall(actor,{id='rifleman_v25',turn=2.274,slope=0,skew=.406}={}) {
  const {h,root,model}=await rig(actor,id);
  const ground=(x,z)=>.035+slope*x;
  const world={time:0,groundY:ground,lyingY:ground};
  const u=model.unit={state:'active',alive:true,model,world,stance:'stand',heading:skew-Math.PI,
    x:.499*Math.cos(skew),z:.499*Math.sin(skew)};
  u.y=0;
  root.position.set(u.x,ground(u.x,u.z),u.z);
  root.rotation.y=Math.PI/2-u.heading;
  await model.ready;
  const o=makeBearTrap({compact:true,heading:turn});
  const trap={id:83,x:0,z:0,world,trapHeading:turn,object3d:o,sprung:true,victim:u,alive:true};
  world.byId=key=>key===trap.id?trap:null;
  o.position.set(0,ground(0,0),0);
  o.rotation.y=Math.PI/2;
  o.quaternion.premultiply(trapTilt(world,o.position,new Quaternion()));
  settleTrap(trap);
  o.updateMatrixWorld(true);
  model.setAnim('walk');
  model.update(19/60,u);
  u.state='dead';u.alive=false;u.deathTime=world.time;
  catchBoot({trap,victim:u});
  model.setAnim('die',{loop:false});
  function draw(age) {
    const dt=age-world.time;
    world.time=age;
    if (age>=1.2&&model.anim!=='dead')model.setAnim('dead');
    charactersFrame(false);
    trap.jaw=Math.min(1,age/.08);
    o.userData.setSprung(trap.jaw);
    model.update(dt,u);transportFrame();
    o.updateMatrixWorld(true);
    return h.bones.foot_r.getWorldPosition(new Vector3());
  }
  return {model,h,trap,u,draw,world,root};
}

function probe(mesh,tool,side,gloves=null) {
  const {geometry:{attributes:{skinIndex},index}}=mesh;
  const names=mesh.skeleton.bones.map(x=>x.name),ids=[],indices=[],map=new Map();
  for(let i=0;i<skinIndex.count;i++){
    const name=names[skinIndex.getX(i)];
    if(!/^(calf|foot|ball|ball_leaf)_/.test(name)||!name.endsWith('_'+side))continue;
    map.set(i,ids.length);ids.push(i);
  }
  for(let i=0;i<(index?.count??skinIndex.count);i+=3){
    const tri=[0,1,2].map(n=>map.get(index?index.getX(i+n):i+n));
    if(!tri.includes(undefined))indices.push(...tri);
  }
  const geo=new BufferGeometry(),p=new Vector3(),xyz=new Float32BufferAttribute(new Float32Array(ids.length*3),3);
  geo.setAttribute('position',xyz);geo.setIndex(indices);
  // Keep the authored geometry and other tests’ acceleration structures untouched.
  const metal=[];
  tool.userData.frame.traverse(o=>{
    if(!o.isMesh)return;
    const copy=o.geometry.clone();
    copy.boundsTree=new MeshBVH(copy);
    metal.push([o,copy]);
  });
  if(gloves) {
    const copy=gloves.geometry.clone();
    copy.boundsTree=new MeshBVH(copy);
    metal.push([gloves,copy]);
  }
  let bvh;
  return (near=false) => {
    for(let i=0;i<ids.length;i++){
      mesh.getVertexPosition(ids[i],p).applyMatrix4(mesh.matrixWorld);
      xyz.setXYZ(i,p.x,p.y,p.z);
    }
    if (!bvh)bvh=new MeshBVH(geo);else bvh.refit();
    let d=Infinity,hits=[];
    for(const [o,copy] of metal){
      if (o===gloves) {
        copy.attributes.position.copy(o.geometry.attributes.position);
        copy.computeBoundingBox();
        copy.boundsTree.refit();
      }
      if (bvh.intersectsGeometry(copy,o.matrixWorld))hits.push(o.name||o.parent.name);
      else if(near){
        const hit=bvh.closestPointToGeometry(copy,o.matrixWorld,{},null,0,Math.min(.009,d));
        if(hit)d=Math.min(d,hit.distance);
      }
    }
    return {d,hits};
  };
}

test('The grounded fall bears on the closed spring through both clip changes, pause and pickup',async()=>{
  await eachCast([['rifleman_v25',0],['rifleman_v11',.036],['rifleman_v26',-.037]],async(actor,[id,slope])=>{
    const {model,h,trap,draw,root,u}=await fall(actor,{id,slope});
    const right=probe(h.parts.LOD0,trap.object3d,'r'),left=probe(h.parts.LOD0,trap.object3d,'l');
    const before=root.position.clone();
    let end;
    for(let tick=1;tick<=105;tick++) {
      end=draw(tick/60);
      assert.deepEqual(right().hits,[],id+' right at '+tick);
      assert.deepEqual(left().hits,[],id+' left at '+tick);
      if (tick===20)assert.ok(model._caught);
      if (tick===66)assert.equal(model._caught,null);
    }
    const gap=right(true).d;
    assert.ok(gap>0&&gap<.005,id+' clearance '+gap);
    assert.ok(model._trapRest.r.last>0);
    for (let i=0;i<4;i++)near(draw(105/60).distanceTo(end),0,1e-7);
    const swing=h.bones.thigh_r.quaternion.length(),ankle=h.bones.foot_r.quaternion.clone();
    trap.alive=false;trap.removed=true;
    u.world.byId=()=>null;
    let prev=end;
    for(let i=0;i<=12;i++) {
      const foot=draw((106+i)/60);
      assert.ok(foot.distanceTo(prev)<.014);
      assert.ok(foot.y<prev.y+1e-7);
      near(h.bones.thigh_r.quaternion.length(),swing,1e-6);
      assert.ok(h.bones.foot_r.quaternion.equals(ankle));
      prev=foot;
    }
    assert.ok(end.y-prev.y>.02);
    assert.equal(model._trapRest,null);
    assert.deepEqual(root.position,before);
    assert.ok(right().hits.length,'removed support must give the original floor pose back');
    assert.equal(u.state,'dead');
  });
});

test('A skipped landing keeps no previous trap or rig and cancels with the victim',withActors(async actor=>{
  const {model,trap,u,draw,h}=await fall(actor);
  const first=draw(2);
  assert.equal(model._caught,null);
  assert.ok(model._trapRest);
  assert.equal(model._trapRest.id,trap.id);
  assert.doesNotThrow(()=>JSON.stringify(model._trapRest));
  const mesh=h.parts.LOD0, sample=mesh.getVertexPosition;
  let sampled=0;
  mesh.getVertexPosition=function(i,p){sampled++;return sample.call(this,i,p);};
  for(let i=0;i<5;i++)draw(2);
  assert.equal(sampled,0,'a parked leg reuses its contact');
  mesh.getVertexPosition=sample;
  for(const stop of [{hiddenBody:true},{carriedBy:{}},{vehicle:{}},{underwater:true},{swimming:true},
    {_rd:{mode:'blast'}},{bodyPose:{mode:'settle',d:1}},{removed:true},{state:'active'},{world:null}]) {
    const victim={...u,...stop};
    assert.ok(model._trapRest);
    trapStep(model,victim);
    assert.equal(model._trapRest,null);
    model._caught={trap};
    const again=draw(2);
    near(again.distanceTo(first),0,1e-6);
  }
  model.dispose();
  assert.equal(model._caught,null);
  assert.equal(model._trapRest,null);
}));

test('Lifting the grounded guard releases the trap correction before transport or set-down',async()=>{
  await eachCast(['drag','shoulder'],async(actor,mode)=>{
    const {model,u,draw,root}=await fall(actor);
    const arms=await actor('greenberet');
    const carrier={x:1,z:1,y:0,heading:0,carryMode:mode,
      model:{root:arms.object,real:{inner:arms,getSocket:name=>arms.bones[name]}}};
    arms.object.position.set(1,0,1);
    arms.object.updateMatrixWorld(true);
    for(let i=1;i<=105;i+=2)draw(i/60);
    assert.ok(model._trapRest?.r.last>0);
    u.pendingLift={by:carrier,t:0,dur:1,mode};
    draw(1.78);
    assert.equal(model._caught,null);
    assert.equal(model._trapRest,null);
    u.pendingLift=null;
    u.state='carried';
    u.carriedBy=carrier;
    draw(1.98);
    assert.ok(model._carryOn&&model._lastBodyW);
    root.position.x=u.x+=1;
    u.state='dead';
    u.carriedBy=null;
    for(let i=0;i<=24;i++){
      const foot=draw(2+i/60);
      assert.ok(Number.isFinite(foot.y));
      assert.equal(model._trapRest,null);
    }
    assert.ok(!model._carryOn&&!model._blend);
  });
});

for (const yaw of [-3*Math.PI/4,-2.95]) test(
  'Early pickup clears both boots with the field and eye grips at yaw '+yaw,withActors(async actor=>{
  const sim=makeSim({commandos:[{role:'sapper',x:10,z:10}],
    enemies:[guard('walker',11.82,11,Math.PI)]},{brains:false});
  const {world}=sim,sapper=sim.cmd('sapper'),enemy=sim.get('walker');
  world.groundY=()=>0;
  const player=await rig(actor,'sapper');
  sapper.object3d.removeFromParent();
  sapper.model=player.model;
  player.model.unit=sapper;
  world.scene.add(sapper.object3d=player.root);
  await player.model.ready;
  world.events.on('ability:end',recordTrap);
  const {h,root,model}=await rig(actor,'rifleman_v25');
  enemy.object3d.removeFromParent();
  world.scene.add(root);
  enemy.object3d=root;
  enemy.model=model;
  model.unit=enemy;
  await model.ready;
  world.events.on('trap:sprung',catchBoot);
  assert.ok(sapper.issue({type:'ability',id:'trap',target:{x:11,z:11}}));
  sim.run(4,()=>world.interactables.some(i=>i.interactKind==='trap'));
  const trap=world.interactables.find(i=>i.interactKind==='trap');
  sim.run(.2);
  assert.ok(sapper.issue({type:'ability',id:'hand',target:trap}));
  let rec;
  const g=new PlantGesture(), hand={unit:sapper,plant:g,eye:1,yaw,raise:1,guard:0,eyePitch:0};
  const eye=await loadTrapGrip(), {trap:iron,weapon,gloves}=eye;
  const {position,normal}=gloves.geometry.attributes;
  const rest=position.clone(),shade=rest.clone();
  const motion=new Group().add(weapon,gloves), camera=new PerspectiveCamera(), lens=camera.clone();
  motion.matrixAutoUpdate=false;
  const leftEye=probe(h.parts.LOD0,iron,'l',gloves), rightEye=probe(h.parts.LOD0,iron,'r',gloves);
  let held=0;
  enemy.moveTo(trap.x-3,trap.z);
  const feet=()=>['foot_r','foot_l','ball_r','ball_l'].map(k=>h.bones[k].getWorldPosition(new Vector3()));
  let hit,pick,previous,right,left,stroke=0,frames=0;
  for(let i=0;i<95;i++) {
    sim.step();
    charactersFrame(false);
    rec??=trapTransfer(sapper);
    sapper.syncTransform(1);
    player.model.update(1/60,sapper);
    player.root.updateWorldMatrix(true,true);
    g.sample(hand);
    if (g.item) {
      camera.position.set(sapper.x+.31,1.56,sapper.z+.31);
      const pitch=g.lower(camera.position,hand,sapper,0,0,1.5);
      camera.rotation.set(-pitch,g.yaw,0,'YXZ');
      camera.updateMatrixWorld();
    }
    enemy.syncTransform(1);
    if (!trap.removed)trap.syncTransform(1);
    enemy.renderUpdate(1/60);
    if (!trap.sprung)continue;
    hit??=world.tick;
    const now=feet();
    if (trap.removed) {
      assert.equal(model._caught,null);
      if (pick==null) {
        pick=world.tick;
        assert.equal(model._trapRest.recoil.trap,null);
        enemy.renderUpdate(0);
        feet().forEach((p,j)=>near(p.distanceTo(now[j]),0,1e-6));
      }
      const tool=player.model._trapProp;
      if (world.tick-pick<16) assert.ok(tool.visible);
      if (g.visible && g.carrying) {
        seatTrap(eye,g,sapper);
        braceTrap(lens,eye,hand,camera);
        poseHand(rest,normal,position,shade,eye.palms,eye.jaw.value,eye.guide,eye.leaf,eye.tuck.value);
        lens.updateMatrixWorld();
        motion.matrix.multiplyMatrices(camera.matrixWorld,lens.matrixWorldInverse);
        motion.updateMatrixWorld(true);
        assert.ok(iron.userData.frame.matrixWorld.elements.every(Number.isFinite));
        assert.deepEqual(leftEye().hits,[],'first-person left at '+(world.tick-hit));
        assert.deepEqual(rightEye().hits,[],'first-person right at '+(world.tick-hit));
        held++;
      }
      if (tool.visible) {
        if(!right) {
          right=probe(h.parts.LOD0,tool,'r');
          left=probe(h.parts.LOD0,tool,'l');
        }
        assert.deepEqual(left().hits,[]);
        assert.deepEqual(right().hits,[]);
        const jaw=tool.userData.sprung;
        near(jaw,iron.userData.sprung);
        assert.ok(g.carrying && rec.press && rec.at<rec.press.end);
        if (!frames) assert.ok(jaw>0 && jaw<.15 && trap.jaw===1);
        assert.ok(jaw>=stroke && jaw-stroke<.27);
        if (world.time<rec.press.end) {
          near(iron.userData.pan.position.y,tool.userData.pan.position.y);
          near(g.open,.72);
          near(tool.userData.frame.getWorldPosition(new Vector3()).distanceTo(new Vector3(11,0,11)),0);
        }
        stroke=jaw;
        frames++;
      }
      if (world.tick-pick<12)now.forEach((p,j)=>assert.ok(p.distanceTo(previous[j])<.08));
    }
    previous=now;
  }
  releaseEyePart(gloves);
  releaseEyePart(weapon);
  assert.equal(pick-hit,17);
  assert.ok(frames>24 && stroke===1 && held>frames);
  assert.ok(!enemy.alive&&enemy.deathCause==='trap'&&sapper.has('bearTrap'));
  assert.equal(model._trapRest,null);
}));
