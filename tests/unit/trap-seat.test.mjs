import { Group, Matrix4, Quaternion, Vector3 } from 'three';
import { ContactShadows } from '../../src/render/contact-shadows.js';
import { Trap } from '../../src/abilities/charges.js';
import { makeBearTrap, hangTrap } from '../../src/art/bear-trap.js';
import { placementPose } from '../../src/render/eye-placement.js';
import { assert, near, test } from './lib.mjs';

test('the pan, weighted chain and both carry frames settle onto one grade through a redraw',()=>{
  for (const [xSlope,zSlope,heading] of [[-.0125,.031,-.176],[.027,.004,0],[.038,-.03,2.37]]) {
    const x=14,z=21;
    const world={groundY:(i,j)=>.12+(i-x)*xSlope+(j-z)*zSlope};
    const setter={x:x-Math.sin(heading),z:z-Math.cos(heading),world};
    const trap=new Trap({x,z,heading}), root=trap.object3d;
    trap.world=world;
    const pose=placementPose(new Group(),setter,'trap',{x,z});
    const normal=new Vector3(-xSlope,1,-zSlope).normalize();
    near(new Vector3(0,1,0).applyQuaternion(pose.quaternion).distanceTo(normal),0,1e-7);
    const held=makeBearTrap({compact:true});
    held.position.copy(pose.position);
    held.quaternion.copy(pose.quaternion);
    hangTrap(held.userData,0,world,pose.position,pose.quaternion);
    held.updateMatrixWorld(true);
    const body=root.getObjectByName('trap_body'), p=new Vector3();
    for (let i=0;i<12;i++) {
      trap.syncTransform((i%3)*.5);
      root.updateMatrixWorld(true);
      near(body.getWorldPosition(p).distanceTo(pose.position),0,1e-7);
      near(body.getWorldQuaternion(new Quaternion()).angleTo(pose.quaternion),0,1e-7);
      const seen=placementPose(new Group(),setter,'hand',trap);
      near(seen.quaternion.angleTo(pose.quaternion),0,1e-7);
      const peg=root.userData.peg;
      peg.matrixWorld.elements.forEach((v,k)=>near(v,held.userData.peg.matrixWorld.elements[k],1e-7));
    }
    const weight=root.userData.peg.children.find(c=>c.geometry.type==='CylinderGeometry');
    const pos=weight.geometry.attributes.position, ends=[Infinity,Infinity];
    for(let i=0;i<pos.count;i++) {
      p.fromBufferAttribute(pos,i).applyMatrix4(weight.matrixWorld);
      const side=+(pos.getY(i)>0);
      ends[side]=Math.min(ends[side],p.y-world.groundY(p.x,p.z));
    }
    assert.ok(ends.every(y=>y>-.0001 && y<.00055),ends.join(','));
  }
});

test('a trap stays on the selected floor by a kerb, tread and ledge',()=>{
  for (const [width,rise] of [[.16,.035],[.16,.145],[.16,-.145],[.16,1.8],[.22,.035],[.22,.145]]) {
    const world={groundY:(x,z)=>z<10-width ? rise : width>.2 && z>10+width ? -rise:0};
    const trap=new Trap({x:10,z:10,heading:1.3});
    trap.world=world;
    trap.syncTransform();
    const root=trap.object3d, up=new Vector3(0,1,0);
    near(root.position.y,0,1e-8);
    near(up.clone().applyQuaternion(root.quaternion).distanceTo(up),0,1e-8);
  }
});

test('A higher deck out of reach cannot lift the chain, and a loaded local grade refits it',()=>{
  const world={groundY:(x,z)=>z>10.46?2.4:0};
  const trap=new Trap({x:10,z:10,heading:0});
  trap.world=world;
  trap.syncTransform();
  const root=trap.object3d, peg=root.userData.peg;
  root.updateMatrixWorld(true);
  const p=peg.getWorldPosition(new Vector3());
  assert.ok(p.z>10.46);
  assert.ok(p.y>0 && p.y<.02);
  world.lyingY=(x,z)=>.032*(z-10);
  trap.syncTransform();
  const after=peg.getWorldPosition(new Vector3());
  assert.ok(after.y>p.y+.015);
  near(after.y-world.lyingY(after.x,after.z),p.y,.001);
});

test('Both moving collars stay on the grade as the spring takes up slack',()=>{
  const held=makeBearTrap({compact:true});
  const weight=held.userData.peg.children.find(c=>c.geometry.type==='CylinderGeometry');
  const attr=weight.geometry.attributes.position, p=new Vector3();
  for (const [xSlope,zSlope] of [[0,.06],[.035,-.038],[-.035,.038]]) {
    const world={groundY:(x,z)=>x*xSlope+z*zSlope};
    for (const h of [.08,.14,.18]) {
      held.position.y=h;
      hangTrap(held.userData,h,world,held.position,held.quaternion);
      held.updateMatrixWorld(true);
      const ends=[Infinity,Infinity];
      for (let i=0;i<attr.count;i++) {
        const side=+(attr.getY(i)>0);
        p.fromBufferAttribute(attr,i).applyMatrix4(weight.matrixWorld);
        ends[side]=Math.min(ends[side],p.y-world.groundY(p.x,p.z));
      }
      assert.ok(ends.every(d=>Math.abs(d)<.0016),ends.join(','));
    }
  }
  held.userData.cover.userData.mat.dispose();
});

test('contact follows the iron and the loose toggle, never the future mark or a hovering frame',()=>{
  const set=new ContactShadows(), actor={object3d:new Group()};
  const world={groundY:(x,z)=>.033*x-.037*z,commandos:[],enemies:[],vehicles:[],interactables:[]};
  const root=makeBearTrap({compact:true}), hand=new Group();
  hand.add(root);
  hand.rotation.y=1.12;
  const m=new Matrix4(), p=new Vector3();
  const gesture={item:'trap',carrying:true,touch:1,open:1,pose:new Group()};
  // Start beyond the loose chain's reach.
  hand.position.set(2,.65,-2);
  hand.updateMatrixWorld();
  set.update(world,actor,1,gesture);
  set.carryTrap(world,root,1);
  assert.equal(set.count,0);

  hand.position.y=world.groundY(2,-2);
  const turn=new Quaternion().setFromUnitVectors(new Vector3(0,1,0),new Vector3(-.033,1,.037).normalize());
  hand.quaternion.premultiply(turn);
  hand.updateMatrixWorld();
  const pose=root.getWorldQuaternion(new Quaternion());
  hangTrap(root.userData,0,world,hand.position,pose);
  hand.updateMatrixWorld();
  set.update(world,actor,1,gesture);
  assert.equal(set.count,0);
  set.carryTrap(world,root,1);
  assert.equal(set.count,5);
  for(let i=0;i<set.count;i++) {
    set.getMatrixAt(i,m);
    p.setFromMatrixPosition(m);
    near(p.y-world.groundY(p.x,p.z),i===4?.004:.005,1e-6);
    if(i===4) {
      const weight=root.userData.weight.matrixWorld.elements;
      near(p.x,weight[12],1e-6);
      near(p.z,weight[14],1e-6);
    }
  }
  // Grounded, inventory-owned units share one instance upload.
  const generation=set.instanceMatrix.version;
  world.interactables.push({interactKind:'trap',object3d:root});
  set.update(world,actor,1);
  assert.equal(set.count,5);
  assert.equal(set.instanceMatrix.version,generation+1);
  root.visible=false;
  set.update(world,actor,1,gesture);
  set.carryTrap(world,root,1);
  assert.equal(set.count,0);
  set.geometry.dispose();
  set.material.dispose();
  root.userData.cover.userData.mat.dispose();
});

test('dressed teeth have continuous lighting across the meridian seam',()=>{
  const t=makeBearTrap();
  for (const jaw of t.userData.jaws) {
    const tg=jaw.children.find(o=>o.material.name==='trap:teeth').geometry;
    const {position,normal}=tg.attributes;
    const {radialSegments:s,heightSegments:h}=tg.parameters;
    for(let j=0;j<=h;j++) {
      const i=j*(s+1);
      for (const field of [position,normal]) {
        const p=new Vector3().fromBufferAttribute(field,i);
        near(p.distanceTo(new Vector3().fromBufferAttribute(field,i+s)),0,1e-6);
      }
      for (let a=i;a<=i+s;a++)
        near(new Vector3().fromBufferAttribute(normal,a).length(),1,1e-6);
    }
  }
});

test('wear stays on the tongue and chisel tips when iron is batched and the moving parts lift',()=>{
  const root=makeBearTrap({compact:true});
  const pan=root.getObjectByName('trap_pan'), stamp=pan.geometry.attributes.grainAxis;
  assert.equal(stamp.itemSize,4);
  const tags=new Set(Array.from({length:stamp.count},(_,i)=>stamp.getW(i)));
  assert.deepEqual([...tags].sort(),[-1,0]);
  const jaw=root.userData.jaws[0];
  for(const m of jaw.children) {
    const tips=m.material.name==='trap:teeth';
    const a=m.geometry.attributes.grainAxis, fixed=a.array.slice();
    root.userData.setSprung(.73);
    for(let i=0;i<a.count;i++) near(a.getW(i),Number(tips));
    assert.deepEqual(a.array,fixed);
  }
  root.userData.cover.userData.mat.dispose();
});
