import { MeshBVH } from '../../vendor/three-mesh-bvh/index.module.js';
import { Box3, Group, Matrix4, Vector3 } from 'three';
import { makeBearTrap, settleTrap, hangTrap } from '../../src/art/bear-trap.js';
import { UnitModel } from '../../src/art/unit-model.js';
import { recordTrap, trapTransfer } from '../../src/render/eye-trap.js';
import { withActors } from './actor-fixture.mjs';
import { makeSim } from './abilsim.mjs';
import { test, assert, near } from './lib.mjs';

// Real Sapper mixer and body parent. Only weapon streaming is stubbed.
async function scene(actor,stance,heading=.71,structures=[]) {
  const h=await actor('sapper');
  const sim=makeSim({structures,commandos:[{role:'sapper',x:9,z:10,heading,inventory:{bearTrap:1}}]});
  const u=sim.cmd('sapper'), root=new Group(), body=new Group();
  u.stance=stance;
  u.model.root.removeFromParent();
  body.name='body';
  root.add(body);
  body.add(h.object);
  u.object3d=root;
  sim.world.scene.add(root);
  sim.world.events.on('ability:end',recordTrap);
  const model=u.model=new UnitModel({
    root, ready:Promise.resolve(), inner:h, entry:{runtime:'commandos_b',group:'commandos'},
    equipProp(){}, setWeapon(){}, dispose(){}, hasAnim:name=>!!h.clip(name),
    setAnim:(name,opts)=>h.setAnim(name,opts), update(dt){h.update(dt);return true;}
  },{role:'sapper',faction:'player'});
  model.unit=u;
  await model.ready;
  function draw(n) {
    sim.run(n/60);
    u.syncTransform(1);
    model.update(n/60,u);
    root.updateWorldMatrix(true,true);
  }
  for (let i=0;i<10;i++) draw(6);
  const order=(id,target)=>{
    assert.ok(u.issue({type:'ability',id,target}));
    return trapTransfer(u);
  };
  const mark=d=>({x:u.x+d*Math.cos(heading),z:u.z+d*Math.sin(heading)});
  return {h,model,u,draw,mark,order};
}

// Nearest hand-skin point to each 50 mm wide upper spring, measured
// in its own frame, including the actual rise of a closed trap.
function clearances(h,prop) {
  const skin=h.parts.LOD0, {position,skinIndex}=skin.geometry.attributes;
  const names=skin.skeleton.bones.map(b=>b.name);
  const springs=prop.userData.springs.map(s=>new Matrix4().copy(s.userData.upper.matrixWorld).invert());
  const v=new Vector3(), p=new Vector3(), hands=[Infinity,Infinity], floor=[Infinity,Infinity];
  for (let i=0;i<position.count;i++) {
    const name=names[skinIndex.getX(i)];
    if (!/^(hand|index|middle|ring|pinky|thumb)_/.test(name)) continue;
    const arm=name.endsWith('_l')?0:1;
    skin.applyBoneTransform(i,v.fromBufferAttribute(position,i)).applyMatrix4(skin.matrixWorld);
    floor[arm]=Math.min(floor[arm],v.y);
    for (const inv of springs) {
      p.copy(v).applyMatrix4(inv);
      if (Math.abs(p.x)>.22 || Math.abs(p.x)<.03 || Math.abs(p.z)>.022) continue;
      hands[arm]=Math.min(hands[arm],p.y-.009);
    }
  }
  return {hands,floor};
}

for (const stance of ['crawl','stand']) test('Trap set and sprung pickup retain '+stance+' through both ownership changes',withActors(async actor=>{
  const {h,model,u,draw,mark,order}=await scene(actor,stance);
  const low=stance==='crawl';
  const point=mark(low?1.13:.67);
  const task=order('trap',point);
  const tick=n=>{
    draw(n);
    assert.equal(u.stance,stance);
    assert.equal(model._tr,null);
    if (low) assert.ok(h.bones.Head.matrixWorld.elements[13]<.43);
    assert.ok(!(task.entity&&!task.entity.removed&&model._trapProp?.visible));
  };
  const frame=prop=>prop.getObjectByName('trap_body').matrixWorld.clone();
  const same=(a,b)=>a.elements.forEach((x,i)=>near(x,b.elements[i],1e-6));
  const seat=(prop,two)=>{
    const {hands,floor}=clearances(h,prop);
    assert.ok(Math.min(...hands)>0 && Math.min(...hands)<.007,hands.join(','));
    if (two) assert.ok(Math.max(...hands)<.007,hands.join(','));
    else assert.ok(Math.min(...floor)>0 && Math.min(...floor)<.009,floor.join(','));
  };
  tick(1);
  const proxy=model._trapProp;
  const origin=proxy.getWorldPosition(new Vector3()).sub(u.object3d.position);
  assert.ok(origin.x*Math.sin(u.heading)-origin.z*Math.cos(u.heading)>.38);
  if (low) {
    const peg=new Box3().setFromObject(proxy.userData.peg,true);
    assert.ok(peg.min.y>=0 && peg.min.y<.005 && peg.max.y<.05);
    tick(8);
  }
  const first=clearances(h,proxy).hands[0];
  assert.ok(first>0 && first<.007,String(first));
  tick(low?17:25);
  assert.ok(proxy.visible && proxy.parent===h.object && !task.passed);
  seat(proxy,true);
  tick(16);
  tick(17);
  const before=frame(proxy);
  tick(0);
  same(frame(proxy),before);
  tick(1);
  const e=task.entity;
  assert.ok(task.passed && !u.has('bearTrap') && !proxy.visible);
  e.syncTransform(1);
  const placed=e.object3d;
  placed.updateMatrixWorld(true);
  same(frame(placed),before);
  seat(placed,false);
  assert.ok(placed.userData.cover.scale.y<.33);
  tick(39);
  near(placed.userData.cover.scale.y,1,1e-7);
  e.trapHeading+=low?Math.PI:Math.PI/2;
  placed.getObjectByName('trap_body').rotation.y=e.trapHeading;
  e.sprung=true;
  e.jaw=1;
  placed.userData.setSprung(1);
  placed.updateMatrixWorld(true);
  const pick=order('hand',e);
  for (let i=0;i<7;i++) tick(5);
  assert.ok(!proxy.visible && !pick.passed);
  const still=frame(placed);
  tick(1);
  assert.ok(pick.passed && e.removed && u.has('bearTrap') && proxy.visible);
  same(frame(proxy),still);
  seat(proxy,!low);
  tick(21);
  seat(proxy,true);
  tick(38);
  assert.ok(!proxy.visible && !model._trapWork);
  const stop=order('trap',point);
  tick(33);
  assert.ok(proxy.visible && u.cancelAction());
  tick(1);
  tick(12);
  assert.ok(!stop.passed && !model._trapWork && !proxy.visible && u.has('bearTrap'));
  model.dispose();
  assert.equal(proxy.parent,null);
}));

// Reverse immediately and repeat a paused paint. The discarded world
// object must leave exactly one steel frame in the same pair of hands.
test('An immediate H to J keeps one supported trap through the turn',withActors(async actor=>{
  const {model,u,draw,order,mark,h}=await scene(actor,'crawl');
  const point=mark(.67);
  const drop=order('trap',point);
  draw(24);
  const proxy=model._trapProp;
  assert.ok(proxy.visible && proxy.userData.sprung>0);
  draw(36);
  const e=drop.entity;
  e.syncTransform(1);
  e.object3d.updateMatrixWorld(true);
  assert.ok(!proxy.visible && e.setter===u);
  const take=order('hand',e);
  draw(35);
  assert.ok(!proxy.visible && !take.passed);
  draw(1);
  assert.ok(take.passed && e.removed && proxy.visible);
  const before=proxy.matrixWorld.clone();
  const l=h.bones.hand_l.getWorldPosition(new Vector3());
  const again=order('trap',point);
  draw(1);
  assert.ok(proxy.visible && model._trapWork.rec===again);
  assert.ok(l.distanceTo(h.bones.hand_l.getWorldPosition(new Vector3()))<.006);
  before.elements.forEach((x,i)=>near(proxy.matrixWorld.elements[i],x,.012));
  for (let i=0;i<29;i++) {
    draw(2);
    assert.ok(proxy.visible && !again.passed && u.has('bearTrap'));
    assert.ok(Math.min(...clearances(h,proxy).hands)<.007);
  }
  draw(1);
  assert.ok(again.passed && !proxy.visible && again.entity!==e && !u.has('bearTrap'));
  model.dispose();
}));

// A stance beyond a closed gate would put the boots through its leaf.
test('The Sapper turns inside a closed gate for a near mark',withActors(async actor=>{
  const gate={id:'backgate',type:'gate',x:8.33,z:10,w:4,rot:Math.PI/2};
  const {h,model,u,draw,mark,order}=await scene(actor,'stand',0,[gate]);
  const task=order('trap',mark(.15));
  for(let i=0;i<15;i++){
    draw(4);
    for(const bone of ['foot_l','foot_r','calf_l','calf_r'])
      assert.ok(h.bones[bone].matrixWorld.elements[12]>gate.x+.06,bone);
  }
  assert.ok(task.passed && !model._trapProp.visible);
  near(u.x,9,1e-6);
  near(u.z,10,1e-6);
  model.dispose();
}));

test('The loose shank lies on its side and returns to its exact planted pose',()=>{
  const trap=makeBearTrap({compact:true}), part=trap.userData;
  const box=new Box3();
  trap.updateMatrixWorld(true);
  const start=part.peg.matrixWorld.clone();
  for (const h of [0,.08,.18,.87]) {
    trap.position.y=h;
    hangTrap(part,h,0);
    trap.updateMatrixWorld(true);
    box.setFromObject(part.peg,true);
    assert.ok(box.min.y>=0 && box.min.y<h+.005);
  }
  trap.position.y=0;
  hangTrap(part,0,1);
  trap.updateMatrixWorld(true);
  start.elements.forEach((x,i)=>near(part.peg.matrixWorld.elements[i],x,1e-8));
  part.cover.userData.mat.dispose();
});

test('An immediate far Hand order settles into range in the same kneel',withActors(async actor=>{
  const {h,model,u,draw,mark,order}=await scene(actor,'stand',Math.PI/2);
  const point=mark(1.49);
  const drop=order('trap',point);
  draw(30);
  draw(30);
  assert.ok(drop.passed);
  const joints=['Head','hand_l','hand_r','foot_l','foot_r'].map(name=>h.bones[name]);
  const read=()=>joints.map(b=>b.getWorldPosition(new Vector3()));
  const start=read();
  order('hand',point);
  assert.ok(u.pendingAbility);
  for(let tick=0;tick<20 && u.pendingAbility;tick++){
    draw(1);
    read().forEach((p,i)=>assert.ok(p.distanceTo(start[i])<.01,joints[i].name));
    assert.ok(!model._trapProp.visible);
  }
  assert.ok(u.currentActionId==='hand' && u.z>10.1);
  draw(36);
  assert.ok(drop.entity.removed && u.has('bearTrap') && model._trapProp.visible);
  model.dispose();
}));

test('A move on the set tick releases the palms before leaving the kneel',withActors(async actor=>{
  const {h,model,u,draw,mark,order}=await scene(actor,'stand',Math.PI/2);
  const drop=order('trap',mark(1.44));
  draw(30);
  draw(30);
  assert.ok(drop.passed);
  assert.ok(u.issue({type:'move',x:13,z:10}));
  const joints=['Head','hand_l','hand_r'].map(name=>h.bones[name]);
  const read=()=>joints.map(b=>b.getWorldPosition(new Vector3()));
  let last=read();
  for(let i=0;i<28;i++){
    draw(1);
    const next=read();
    next.forEach((p,j)=>assert.ok(p.distanceTo(last[j])<.18,joints[j].name));
    assert.ok(!model._trapProp.visible && !drop.entity.removed);
    last=next;
  }
  assert.ok(!model._trapWork && u.x>9.5);
  model.dispose();
}));

// At rest the interleaved eyes lie across one another. The crosspiece
// stays supported as the hand takes up the slack and on the way back.
test('The trap chain lies flat and carries its weight through the eye',()=>{
  const raw=makeBearTrap(), trap=makeBearTrap({compact:true});
  const links=raw.getObjectByName('trap_chain').children;
  const box=new Box3();
  raw.updateMatrixWorld(true);
  assert.equal(links.length,9);
  for (const link of links) {
    box.setFromObject(link,true);
    assert.ok(box.min.y>=0 && box.min.y<.001 && box.max.y<.036);
  }
  const part=trap.userData;
  const bar=part.peg.children.find(o=>o.geometry.type==='CylinderGeometry');
  const centre=new Vector3();
  let y=0;
  for (const height of [0,.01,.04,.10,.18,.205,.28,.45,.87,.21,.10,.01,0]) {
    trap.position.y=height;
    hangTrap(part,height,0);
    trap.updateMatrixWorld(true);
    box.setFromObject(part.tail,true);
    assert.ok(box.min.y>=0);
    if (height<=.205) {
      near(bar.getWorldPosition(centre).y,.0174,1e-6);
      assert.ok(box.min.y<.001);
    }
    if (height===.87) y=box.min.y;
  }
  assert.ok(y>.48 && y<.59);
  for(const o of [raw,trap]) o.userData.cover.userData.mat.dispose();
});

test('The Sapper wraps the raised spring, presses it flat and steps one boot at a time',withActors(async actor=>{
  for (const stance of ['stand','crawl']) {
    const {h,model,draw,mark,order}=await scene(actor,stance);
    const prone=stance==='crawl';
    const task=order('trap',mark(prone?1.13:1.44));
    const at=name=>h.bones[name].getWorldPosition(new Vector3());
    const bend=()=>at('middle_02_l').sub(at('middle_01_l')).angleTo(at('middle_04_leaf_l').sub(at('middle_03_l')));
    const balls=()=>[at('ball_l'),at('ball_r')];
    let prev,peak=0;
    for(let f=1;f<=60;f++){
      draw(1);
      const now=balls();
      const wrist=at('hand_l'), axis=wrist.clone().sub(at('lowerarm_l'));
      assert.ok(axis.angleTo(at('middle_01_l').sub(wrist))<1.36,'wrist '+f);
      if (f===35) assert.ok(bend()>1.35,'straight fingers on the raised leaf');
      if (f===60) assert.ok(bend()<.2,'curled through the steel');
      if (f>=27 && !prone) {
        const travel=now.map((p,i)=>p.distanceTo(prev[i]));
        assert.ok(Math.min(...travel)<.004,'simultaneous slide '+f);
        peak=Math.max(peak,Math.max(...travel));
      }
      if (f===35 || f===60) {
        const prop=f===60 ? task.entity.object3d:model._trapProp;
        if (f===60) { task.entity.syncTransform(1); prop.updateMatrixWorld(true); }
        const {hands}=clearances(h,prop);
        assert.ok(hands[0]>0 && hands[0]<.007,'unsupported spring '+hands);
      }
      prev=now;
    }
    if (!prone) assert.ok(peak>.024);
    model.dispose();
  }
}));

test('The chain follows a grade in either direction without moving the seated springs',()=>{
  for (const yaw of [-.67,2.16]) {
    const pivot=new Vector3(1.3,.035,2.8);
    const world={groundY:(x,z)=>pivot.y+.023*(x-pivot.x)-.012*(z-pivot.z)};
    const held=makeBearTrap({compact:true}), unit=makeBearTrap({compact:true,heading:yaw});
    const origin=unit.getObjectByName('trap_body');
    unit.rotation.y=Math.PI/2;
    unit.position.copy(pivot);
    held.position.copy(pivot);
    held.quaternion.multiplyQuaternions(unit.quaternion,origin.quaternion);
    hangTrap(held.userData,0,world,pivot,held.quaternion);
    settleTrap({world,object3d:unit});
    for (const root of [unit,held]) root.updateMatrixWorld(true);
    const peg=unit.userData.peg;
    peg.matrixWorld.elements.forEach((x,i)=>near(x,held.userData.peg.matrixWorld.elements[i],1e-7));
    const weight=peg.children.find(o=>o.geometry.type==='CylinderGeometry');
    const ends=[Infinity,Infinity], p=new Vector3(), attr=weight.geometry.attributes.position;
    for(let i=0;i<attr.count;i++) {
      const side=+(attr.getY(i)>0);
      p.fromBufferAttribute(attr,i).applyMatrix4(weight.matrixWorld);
      ends[side]=Math.min(ends[side],p.y-world.groundY(p.x,p.z));
    }
    assert.ok(ends.every(y=>y>=-.0001 && y<.0005),ends.join(','));
    near(origin.getWorldPosition(p).distanceTo(pivot),0,1e-8);
    for (const o of [unit,held]) o.userData.cover.userData.mat.dispose();
  }
});

for (const distance of [.67,1.24]) test('Resting over a '+distance+' m mark keeps knees and boots down and both palms outside the scuff',withActors(async actor=>{
  const {h,model,draw,mark,order}=await scene(actor,'crawl');
  const task=order('trap',mark(distance));
  for (let i=0;i<19;i++) draw(6);
  assert.ok(task.passed && !model._trapProp.visible);
  task.entity.syncTransform(1);
  const prop=task.entity.object3d;
  prop.updateMatrixWorld(true);
  const {floor}=clearances(h,prop);
  assert.ok(floor.every(y=>y>0 && y<.005),floor.join(','));
  const skin=h.parts.LOD0, {position,skinIndex}=skin.geometry.attributes;
  const v=new Vector3(), low={knee:Infinity,l:Infinity,r:Infinity};
  for (let i=0;i<position.count;i++) {
    const name=skin.skeleton.bones[skinIndex.getX(i)].name;
    if (!/^(thigh|calf|ball|foot)_/.test(name)) continue;
    const slot=/^(thigh|calf)/.test(name) ? 'knee' : name.slice(-1);
    skin.applyBoneTransform(i,v.fromBufferAttribute(position,i)).applyMatrix4(skin.matrixWorld);
    low[slot]=Math.min(low[slot],v.y);
  }
  assert.ok(Object.values(low).every(y=>y>=0 && y<.007),JSON.stringify(low));
  const body=prop.getObjectByName('trap_body');
  for (const s of ['l','r']) {
    const palm=h.bones['hand_'+s].getWorldPosition(v);
    assert.ok(Math.abs(body.worldToLocal(palm).z)>.37,'palm over a clump');
  }
  model.dispose();
}));

test('Prone placement uses point support beside a raised stride sample without changing the unit root',withActors(async actor=>{
  const {h,model,u,draw,mark,order}=await scene(actor,'crawl',Math.PI/2);
  const w=u.world;
  w.groundY=(x,z)=>x<8.67 && z>10.15 ? .27:0;
  w.lyingY=()=>0;
  draw(1);
  const height=u.object3d.position.y;
  assert.ok(height>.15);
  const drop=order('trap',mark(1.17));
  for (let i=0;i<12;i++) draw(5);
  assert.ok(drop.passed);
  drop.entity.syncTransform();
  drop.entity.object3d.updateMatrixWorld(true);
  const {hands}=clearances(h,drop.entity.object3d);
  assert.ok(Math.min(...hands)>0 && Math.min(...hands)<.007,hands.join(','));
  near(u.object3d.position.y,height,1e-7);
  const pelvis=h.bones.pelvis.getWorldPosition(new Vector3());
  assert.ok(pelvis.y>.18 && pelvis.y<.24,'hip height '+pelvis.y);
  model.dispose();
}));

// The M02 rearm approach leaves a prone Sapper 30 cm to one side
// of the pan. Check his rendered sleeve, jacket, calf and boot as
// each crosses the mark rather than just the placement frame.
test('A prone Sapper bears away from the set jaw while continuing to crawl',withActors(async actor=>{
  const {h,model,u,draw,order}=await scene(actor,'crawl',Math.atan2(-1.1,-.3));
  const drop=order('trap',{x:8.7,z:8.9});
  draw(30);
  draw(30);
  const trap=drop.entity;
  assert.ok(drop.passed && trap);
  trap.syncTransform(1);
  trap.object3d.updateMatrixWorld(true);
  const body=h.parts.LOD0, posed=body.geometry.clone(), p=posed.attributes.position;
  const bvh=new MeshBVH(posed,{indirect:true});
  assert.ok(u.issue({type:'move',x:9,z:4,mode:'crawl'}));
  const v=new Vector3();
  for (let i=1;i<=217;i++) {
    draw(1);
    if (![35,47,60,68,78,87,99,116,132,145].includes(i)) continue;
    assert.equal(model.clip,'crawl_unarmed');
    const hips=h.bones.pelvis.getWorldPosition(v);
    assert.ok(Math.abs(hips.x-u.x)<.02,'sidestepped off route');
    for (let j=0;j<p.count;j++) {
      body.applyBoneTransform(j,v.fromBufferAttribute(body.geometry.attributes.position,j)).applyMatrix4(body.matrixWorld);
      p.setXYZ(j,v.x,v.y,v.z);
    }
    bvh.refit();
    trap.object3d.traverseVisible(obj=>{
      if (obj.isMesh && obj.material.name!=='trap:cover')
        assert.ok(!bvh.intersectsGeometry(obj.geometry,obj.matrixWorld),i+' '+obj.parent.name);
    });
  }
  assert.ok(!model._trapWork && !trap.removed && !trap.sprung);
  near(u.x,9,1e-6);
  posed.dispose();
  model.dispose();
}));

// The boot tips were already on the snow, but the upper and lower shin
// stayed high. Measure the actual upper separately from its toe cap.
test('Prone placement settles both shins and releases the near spring with a soft grip',withActors(async actor=>{
  const {h,model,draw,mark,order}=await scene(actor,'crawl',1.74677);
  order('trap',mark(1.13));
  for(let i=0;i<36;i++) draw(1);
  const skin=h.parts.LOD0, {position,skinIndex}=skin.geometry.attributes;
  const lows={foot_l:Infinity,foot_r:Infinity,ball_l:Infinity,ball_r:Infinity}, v=new Vector3();
  for(let i=0;i<position.count;i++) {
    const name=skin.skeleton.bones[skinIndex.getX(i)].name;
    if (!(name in lows)) continue;
    skin.applyBoneTransform(i,v.fromBufferAttribute(position,i)).applyMatrix4(skin.matrixWorld);
    lows[name]=Math.min(lows[name],v.y);
  }
  for (const s of ['l','r']) {
    const toe=lows['ball_'+s],upper=lows['foot_'+s];
    assert.ok(toe>=0 && toe<.007 && upper>=0 && upper<.016,s+' '+toe+' '+upper);
  }
  const p=n=>h.bones['middle_'+n+'_r'].getWorldPosition(new Vector3());
  const arc=p('02').sub(p('01')).angleTo(p('04_leaf').sub(p('03')));
  assert.ok(arc>.22 && arc<.67,'release '+arc);
  model.dispose();
}));

// A slope across the staged spring and a different clearance under the
// crawl capsule reproduce the two opening contact errors independently.
test('A prone Sapper leaves the folded trap on its own patch until the first grip',withActors(async actor=>{
  const {model,h,u,draw,mark,order}=await scene(actor,'crawl',Math.PI/2);
  const ground=(x,z)=>.018*(x-9)+.012*(z-10);
  u.world.lyingY=ground;
  u.world.groundY=(x,z)=>ground(x,z)+.014;
  draw(1);
  const rec=order('trap',mark(1.13));
  const p=new Vector3();
  let resting;
  for(let f=1;f<=24;f++) {
    draw(1);
    const tool=model._trapProp;
    assert.ok(tool.visible&&!rec.passed);
    if(f<=10) {
      const frame=tool.getObjectByName('trap_body');
      resting??=frame.matrixWorld.clone();
      frame.matrixWorld.elements.forEach((x,j)=>near(x,resting.elements[j],1e-6));
      // Each rolled tail extends 1 mm below its nominal mounting plane.
      for(const x of [-.467,.467]) {
        p.set(x,-.001,0).applyMatrix4(frame.matrixWorld);
        near(p.y,ground(p.x,p.z),.001);
      }
    }
    if(f>=9) {
      const {hands}=clearances(h,tool);
      assert.ok(hands[0]>0 && hands[0]<.007,'unloaded spring '+f+' '+hands);
      if(f>=23) assert.ok(hands[1]>0 && hands[1]<.007,'late second grip '+hands);
    }
  }
  model.dispose();
}));

test('The supporting wrist stays low until the reaching hand is over the closed spring',withActors(async actor=>{
  const {model,h,draw,mark,order}=await scene(actor,'crawl');
  order('trap',mark(1.17));
  const skin=h.parts.LOD0, body=skin.geometry.clone();
  const {position:p}=body.attributes;
  const bvh=new MeshBVH(body,{indirect:true}),v=new Vector3();
  for(let f=1;f<=22;f++) {
    draw(1);
    if(f===7) {
      const {floor}=clearances(h,model._trapProp);
      assert.ok(floor[1]>=0 && floor[1]<.014,'support hand '+floor[1]);
    }
    for(let i=0;i<p.count;i++){
      v.fromBufferAttribute(skin.geometry.attributes.position,i);
      skin.applyBoneTransform(i,v).applyMatrix4(skin.matrixWorld);
      p.setXYZ(i,v.x,v.y,v.z);
    }
    bvh.refit();
    model._trapProp.traverseVisible(o=>{
      if(o.isMesh) assert.ok(!bvh.intersectsGeometry(o.geometry,o.matrixWorld),'steel crossing '+f+' '+o.parent.name);
    });
  }
  body.dispose();
  model.dispose();
}));

test('A quarter turn in either direction starts beside the chest and carries the spring through the swing',withActors(async actor=>{
  for (const side of [-1,1]) {
    const {h,u,model,order,draw}=await scene(actor,'crawl',0);
    const rec=order('trap',{x:u.x,z:u.z+side*1.17});
    let start;
    for (let f=1;f<=60;f++) {
      draw(1);
      const prop=model._trapProp;
      if (f===1) start=prop.getWorldPosition(new Vector3());
      if (f===9) assert.ok(start.distanceTo(prop.getWorldPosition(new Vector3()))<.001);
      if ([9,14,21,26,33,39,43].includes(f)) {
        const gap=Math.min(...clearances(h,prop).hands);
        assert.ok(gap>0 && gap<.007,side+' turn crossing at '+f+' with '+gap+' m gap');
      }
    }
    assert.ok(rec.passed && !model._trapProp.visible);
    model.dispose();
  }
}));

// A close mark behind the prone Sapper brings the unloaded thumb
// back across the open rim as the shoulders finish turning.
test('A short reverse set keeps the free thumb and loaded sleeve outside the steel',withActors(async actor=>{
  const {model,h,u,draw,order}=await scene(actor,'crawl',Math.PI/2);
  const a=u.heading+2.4;
  order('trap',{x:u.x+.67*Math.cos(a),z:u.z+.67*Math.sin(a)});
  const skin=h.parts.LOD0, body=skin.geometry.clone();
  const bvh=new MeshBVH(body,{indirect:true}),v=new Vector3();
  const {position:p}=body.attributes;
  // On the loaded left arm, linear skinning across a half-turn
  // pinched the band between the near cuff and palm down to 4 mm.
  const {skinIndex,skinWeight}=body.attributes;
  const wrist=h.bones.hand_l, elbow=h.bones.lowerarm_l;
  const ring=[];
  for (let i=0;i<p.count;i++) {
    if (skinWeight.getY(i)<.30) continue;
    const a=skin.skeleton.bones[skinIndex.getX(i)], b=skin.skeleton.bones[skinIndex.getY(i)];
    if ((a===wrist && b===elbow) || (a===elbow && b===wrist)) ring.push(i);
  }
  assert.ok(ring.length>=16);
  for(let frame=1;frame<60;frame++) {
    draw(1);
    if (![42,45,47,48,50,54,56,57,59].includes(frame)) continue;
    for(let i=0;i<p.count;i++) {
      v.fromBufferAttribute(skin.geometry.attributes.position,i);
      skin.applyBoneTransform(i,v).applyMatrix4(skin.matrixWorld);
      p.setXYZ(i,v.x,v.y,v.z);
    }
    if (frame>=48) {
      const hand=wrist.getWorldPosition(new Vector3());
      const axis=hand.clone().sub(elbow.getWorldPosition(v)).normalize();
      const radial=ring.map(i=>{
        v.fromBufferAttribute(p,i).sub(hand);
        return v.addScaledVector(axis,-v.dot(axis)).length();
      }).sort((a,b)=>a-b);
      const radius=radial[Math.floor(radial.length/4)];
      assert.ok(radius>.014 && radius<.026,frame+' pinched wrist '+radius);
    }
    bvh.refit();
    model._trapProp.traverseVisible(o=>{
      if (o.isMesh) assert.ok(!bvh.intersectsGeometry(o.geometry,o.matrixWorld),frame+' '+o.parent.name);
    });
  }
  body.dispose();
  model.dispose();
}));

// At a short quarter-turn the target passes under the shoulder.
// Track the whole palm rather than accepting a good contact on one tick.
test('The guiding hand stays forward as the spring crosses under the shoulder',withActors(async actor=>{
  const {model,h,u,draw,order}=await scene(actor,'crawl',Math.PI/2);
  const a=u.heading-Math.PI/2;
  order('trap',{x:u.x+.67*Math.cos(a),z:u.z+.67*Math.sin(a)});
  const b=h.bones, wrist=new Vector3(), arm=new Vector3(), fingers=new Vector3(), prev=new Vector3();
  for(let f=1;f<=61;f++) {
    draw(1);
    if(f<49) continue;
    b.hand_l.getWorldPosition(wrist);
    b.lowerarm_l.getWorldPosition(arm).sub(wrist).negate();
    b.middle_01_l.getWorldPosition(fingers).sub(wrist);
    assert.ok(arm.angleTo(fingers)<1.6,f+' folded wrist');
    if (f>49) assert.ok(prev.angleTo(fingers)<.3,f+' palm reversal');
    prev.copy(fingers);
  }
  model.dispose();
}));
