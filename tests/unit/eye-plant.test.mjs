import { test, assert, near } from './lib.mjs';
import { makeSim } from './abilsim.mjs';
import { headlessMission } from '../../tools/solutions/headless.mjs';
import { BufferGeometry, Object3D, PerspectiveCamera, Vector3 } from 'three';
import { PlantGesture, recordPlant } from '../../src/render/eye-plant.js';
import { eyeProp, releaseEyePart } from '../../src/art/eye-props.js';
import { ContactShadows } from '../../src/render/contact-shadows.js';
import { groundParcel, setPointer } from '../../src/art/charge-wrap.js';
import { Bomb } from '../../src/abilities/charges.js';

function rig(sim) {
  sim.world.events.on('bomb:armed',recordPlant);
  const unit = sim.world.commandos.find(c => c.role === 'sapper');
  const arm = { unit, eye:1, yaw: Math.PI-.004 };
  const plant = new PlantGesture();
  return {sim, unit, arm, plant, draw() { plant.sample(arm); }};
}
const scene = (inventory={remoteBomb:2}) => rig(makeSim({commandos:[{role:'sapper',x:11,z:7,heading:Math.PI/2,
  inventory}]},{brains:false}));
const order = (u,id,target=u) => assert.ok(u.issue({type:'ability',id,target}));

test('Plant and take follow the real handoff, including dropped and paused frames', () => {
  for (const step of [1,2,5]) {
    const {sim,unit,plant,arm,draw}=scene();
    order(unit,'remoteBomb');
    for (let t=0;t<56;t+=step) {
      sim.run(step/60);
      draw();
      if (t+step<60) assert.ok(plant.carrying);
    }
    const rest = sim.count('bomb:armed') ? 0 : 1-unit.currentAction.t;
    if (rest>0) sim.run(rest);
    draw();
    const b=sim.last('bomb:armed').p.bomb;
    assert.equal(plant.bomb,b);
    assert.ok(plant.visible && !plant.carrying);
    near(plant.open,1,1e-6);
    const first=plant.flip;
    sim.run(.15);
    draw();
    const fixed=[plant.bend,plant.open,plant.away];
    for (let n=0;n<30;n++) draw();
    assert.deepEqual([plant.bend,plant.open,plant.away],fixed);
    sim.run(.6); draw();
    assert.equal(plant.item,null);
    arm.yaw=Math.PI+.004;
    order(unit,'takeCharge',b);
    sim.run(29/60); draw();
    assert.ok(plant.visible && !plant.carrying && b.placed);
    assert.equal(plant.flip,first);
    sim.step(); draw();
    assert.ok(plant.carrying && b.taken);
    sim.run(.3); draw();
    assert.equal(plant.open,0);
    arm.eye=0;
    draw();
    assert.equal(plant.item,null);
    assert.equal(plant.bend,0);
  }
});

test('Cancellation at an occupied mark does not release a second parcel', () => {
  const {sim,unit,plant,draw}=scene();
  order(unit,'remoteBomb');
  sim.run(1); draw();
  order(unit,'remoteBomb');
  sim.run(.8); draw();
  assert.ok(unit.cancelAction());
  draw();
  assert.equal(sim.count('bomb:armed'),1);
  assert.ok(plant.carrying && !plant.passed);
  sim.run(.5); draw();
  assert.equal(plant.item,null);
});

test('Kneel in the M03 dam bunker uses just the work interval in either direction', () => {
  const {sim,unit,plant,draw}=rig(headlessMission('m03'));
  const w=sim.world;
  for(const e of w.enemies) {e.alive=false; e.removed=true;}
  unit.gainItem('timeBomb',2);
  const entry=w.interactables.find(i=>(i.tag??i.id)==='dam_bunker').params.structure.entry;
  unit.setPosition(entry.path[0][0]+.3,entry.path[0][1]+.2);
  unit.y=0;
  let placed=null;
  w.events.on('bomb:armed',({bomb})=>{placed=bomb;});
  for(const id of ['timeBomb','takeCharge']) {
    order(unit,id,placed ?? unit);
    let seen=false, passed=false;
    for (let i=0;i<960;i++) {
      sim.step(); draw();
      if (unit.scripted?.moving) assert.ok(!plant.visible);
      if (plant.item) {
        seen=true;
        near(plant.pose.position.x,entry.charge[0],1e-6);
        if (id==='timeBomb' && placed) {
          assert.ok(!plant.carrying);
          passed=true;
        }
        if (id==='takeCharge' && placed.taken) {
          assert.ok(plant.carrying);
          passed=true;
        }
      }
      if (!unit.currentAction) break;
    }
    assert.ok(!unit.currentAction && seen && passed);
    assert.equal(plant.item,null);
  }
});

test('A lowered lens stays within the camera sweep, and never modifies the orbit', () => {
  const {sim,unit,plant,arm,draw}=scene({timeBomb:1});
  const yaw=arm.yaw;
  order(unit,'timeBomb');
  sim.run(.9); draw();
  for (const room of [0,.02,.4,.62]) {
    const lens = new Vector3();
    const pitch = plant.lower(lens,arm,unit,.12,1,room);
    assert.ok(Number.isFinite(pitch));
    assert.ok(Math.hypot(lens.x-unit.x,lens.z-unit.z)<=room+1e-7);
    assert.equal(arm.yaw,yaw);
    const camera=new PerspectiveCamera();
    camera.position.copy(lens);
    const weapon = new Object3D(), eye = new Object3D();
    plant.seat(eye,camera,{palms:new Vector3(),weapon});
    assert.ok(weapon.visible && Number.isFinite(eye.position.z));
  }
});

test('Ground detail is lazy and shared and keeps the moving timer and lamp', () => {
  const camera=new PerspectiveCamera();
  for (const kind of ['time','remote']) {
    const refs=[];
    for(let n=0;n<2;n++) {
      const b=new Bomb({x:0,z:0,bombKind:kind,heading:.1});
      const root=b.object3d;
      const detail=()=>root.getObjectByName('Bound charge');
      const live=root.getObjectByName(kind==='time'?'watch_hand':'rx_lamp');
      camera.position.set(64,0,0);
      groundParcel(root,camera);
      assert.ok(!detail());
      camera.position.x=1;
      groundParcel(root,camera);
      refs.push(detail().geometry);
      assert.ok(detail().visible && live.visible);
      b.renderUpdate();
      camera.position.x=64;
      groundParcel(root,camera);
      assert.ok(!detail().visible && live.visible);
    }
    assert.equal(refs[0],refs[1]);
  }
});


test('Retrieving the timer preserves its angle without winding up subsequent charges', () => {
  const root=eyeProp('time_bomb',new BufferGeometry());
  const g=root.getObjectByName('Bound parcel').geometry;
  const {start,count}=g.userData.needle;
  const p=g.attributes.position, n=g.attributes.normal;
  const pos=p.array.slice(), normal=n.array.slice();
  const j=start+Math.floor(count*.5);
  const x=p.getX(j), z=p.getZ(j);
  setPointer(root,Math.PI/2);
  near(p.getX(j)+.05,z+.005,1e-7);
  near(p.getZ(j)+.005,-(x+.05),1e-7);
  const rev=p.version;
  setPointer(root,Math.PI/2);
  assert.equal(p.version,rev);
  setPointer(root,-.74);
  setPointer(root,0);
  assert.deepEqual(p.array,pos);
  assert.deepEqual(n.array,normal);
  releaseEyePart(root);
});

test('Contact shading passes to the placed object, with no second stamp', () => {
  const {unit,sim,plant,draw}=scene();
  const shadows=new ContactShadows();
  const sample={commandos:[],enemies:[],vehicles:[],interactables:sim.world.interactables};
  const actor={object3d:new Object3D()};
  actor.object3d.position.set(unit.x,0,unit.z);
  order(unit,'remoteBomb');
  sim.run(58/60); draw();
  shadows.update(sample,actor,1,plant);
  assert.equal(shadows.count,3);
  sim.run(2/60); draw();
  shadows.update(sample,actor,1,plant);
  assert.equal(shadows.count,3);
  sim.last('bomb:armed').p.bomb.taken=true;
  shadows.update(sample,actor,1,plant);
  assert.equal(shadows.count,0);
  shadows.dispose();
  shadows.geometry.dispose();
  shadows.material.dispose();
});

test('Recovery preserves the end of the parcel until the last visible frame', () => {
  const {sim,unit,plant,arm,draw}=scene();
  arm.yaw=0;
  order(unit,'remoteBomb');
  sim.run(1.8); draw();
  const bomb=sim.last('bomb:armed').p.bomb;
  arm.yaw=-Math.PI/2;
  order(unit,'takeCharge',bomb);
  sim.run(.92); draw();
  const flip=plant.flip;
  assert.ok(flip && plant.carrying);
  arm.held=plant.item;
  sim.run(.09); draw();
  sim.run(.34); draw();
  assert.ok(plant.stowing && !plant.visible && plant.item==='remote_bomb');
  assert.equal(plant.flip,flip);
  arm.held=null; draw();
  assert.equal(plant.item,null);
});
