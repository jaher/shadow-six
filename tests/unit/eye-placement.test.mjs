import { test, assert, near } from './lib.mjs';
import { makeSim } from './abilsim.mjs';
import { BufferGeometry, Object3D, PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { Bomb } from '../../src/abilities/charges.js';
import { eyeProp, releaseEyePart } from '../../src/art/eye-props.js';
import { placementPose, placementEye, placementMotion } from '../../src/render/eye-placement.js';

const frame = () => ({position:new Vector3(),quaternion:new Quaternion()});
const same = (a,b) => {
  near(a.position.distanceTo(b.position),0,1e-9);
  near(Math.abs(a.quaternion.dot(b.quaternion)),1,1e-10);
};
const sim = inventory => makeSim({commandos:[{role:'sapper',x:10,z:10,heading:Math.PI/2,inventory}]},{brains:false});

test('The parcel reaches the actual plant point at release, then stays there through pickup', () => {
  for(const id of ['timeBomb','remoteBomb']) {
    const s=sim({[id]:1}), u=s.cmd('sapper');
    s.world.groundY=(x,z)=>.08*x-.07*z;
    s.world.drawGroundY=()=>2;
    assert.ok(u.issue({type:'ability',id,target:u}));
    s.run(59/60);
    assert.equal(s.count('bomb:armed'),0);
    const contact=placementPose(frame(),u);
    s.step();
    const bomb=s.last('bomb:armed').p.bomb;
    bomb.syncTransform();
    same(contact,bomb.object3d);
    assert.equal(placementPose(frame(),u),null);
    u.heading=-.4;
    assert.ok(u.issue({type:'ability',id:'takeCharge',target:bomb}));
    s.run(29/60);
    assert.ok(bomb.placed);
    same(placementPose(frame(),u),contact);
    s.step();
    assert.ok(bomb.taken);
    same(placementPose(frame(),u),contact);
  }
});

test('A cancelled plant never transfers, a bunker uses the interior point only at the kneel', () => {
  const s=sim({timeBomb:1}), u=s.cmd('sapper');
  assert.ok(u.issue({type:'ability',id:'timeBomb',target:u}));
  s.run(.75);
  assert.ok(u.cancelAction());
  s.run(.4);
  assert.equal(placementPose(frame(),u),null);
  assert.equal(s.count('bomb:armed'),0);
  assert.ok(u.has('timeBomb'));
  const v={currentActionId:'timeBomb',x:7,z:8,y:1.4,heading:0,scripted:{moving:true},
    insideStructure:{params:{structure:{entry:{charge:[7.45,8]}}}}};
  assert.equal(placementPose(frame(),v),null);
  v.scripted.moving=false;
  assert.deepEqual(placementPose(frame(),v).position.toArray(),[7.45,0,8]);
});

test('The overlay and world parcel project identical anchors on elevated, tilted and level ground', () => {
  for(const kind of ['time','remote']) {
    const held=eyeProp(kind+'_bomb',new BufferGeometry()), group=new Object3D();
    group.add(held);
    for(const [heading,y,gx,gz,aspect] of [[0,4,0,0,16/9],[.73,0,.05,-.17,9/16],[-1.8,1.7,2,3,1],[Math.PI/2,0,.001,0,2]]) {
      const unit={x:21,z:13,y,heading,world:{groundY:(x,z)=>gx*(x-21)+gz*(z-13)-.12}};
      const pose=placementPose(frame(),unit,kind+'Bomb');
      const bomb=new Bomb({x:unit.x+.4*Math.cos(heading),z:unit.z+.4*Math.sin(heading),y,heading,bombKind:kind});
      bomb.world=unit.world;
      bomb.syncTransform();
      same(bomb.object3d,pose);
      const cam=new PerspectiveCamera(58,aspect,.008,4);
      cam.position.copy(pose.position).add(new Vector3(-.47,.68,.24));
      cam.lookAt(pose.position);
      cam.rotateZ(.06);
      cam.updateMatrixWorld();
      const lens=cam.clone(), eye=cam.clone();
      placementEye(lens,cam,pose);
      lens.updateMatrixWorld();
      eye.position.set(.168,.476,-.425);
      eye.lookAt(.046,.016,.455);
      eye.rotateZ(.124);
      eye.updateMatrixWorld();
      const body=held.getObjectByName('charge_body'), placed=bomb.object3d.getObjectByName('charge_body');
      for(const fixed of [false,true]) {
        if(fixed) placementMotion(group,eye,lens);
        else { group.position.setScalar(0); group.quaternion.identity(); }
        for(const p of [[0,0,0],[-.13,0,-.075],[.13,0,.075],[-.05,.085,-.005],[-.024,.135,.02]]) {
          const a=placed.localToWorld(new Vector3(...p)).project(cam);
          const b=body.localToWorld(new Vector3(...p)).project(fixed?eye:lens);
          near(a.distanceTo(b),0,1e-9);
        }
      }
    }
    releaseEyePart(held);
  }
});

test('A trap uses the clicked pan position and actual rotated child, including the H pickup', () => {
  const s=sim({bearTrap:1}), u=s.cmd('sapper'), target={x:10.6,z:10.7};
  s.world.groundY=()=>-.11;
  assert.ok(u.issue({type:'ability',id:'trap',target}));
  const spot=placementPose(frame(),u);
  s.run(1);
  const trap=s.world.interactables.find(o=>o.interactKind==='trap');
  trap.syncTransform();
  const actual=frame(), body=trap.object3d.getObjectByName('trap_body');
  body.getWorldPosition(actual.position);
  body.getWorldQuaternion(actual.quaternion);
  same(spot,actual);
  assert.ok(u.issue({type:'ability',id:'hand',target:trap}));
  same(placementPose(frame(),u),actual);
  const edge=placementPose(frame(),u,'trap',{x:14,z:13});
  near(Math.hypot(edge.position.x-u.x,edge.position.z-u.z),1.5);
  assert.equal(placementPose(frame(),u,'detonate'),null);
});

test('A planted charge keeps its original tilt on repeated renders and paused repaints', () => {
  for (const heading of [0,.7,Math.PI/2,-Math.PI/2]) {
    const b=new Bomb({x:1,z:2,y:3,bombKind:'remote',heading});
    b.world={groundY:(x,z)=>.03*x+.01*z};
    b.syncTransform(1);
    const q=b.object3d.quaternion.clone();
    assert.ok(Math.abs(q.x)+Math.abs(q.z)>.01,'tilt applied');
    for (let i=0;i<128;i++) {
      b.syncTransform((i%3)*.5);
      near(Math.abs(q.dot(b.object3d.quaternion)),1,1e-10,'unchanged pose on slope');
    }
  }
});
