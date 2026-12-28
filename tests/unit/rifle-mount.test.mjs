import { PerspectiveCamera, Vector3 } from 'three';
import { assert, test, near } from './lib.mjs';
import { RifleMount, takeSight } from '../../src/engine/rifle-mount.js';
import { CameraRig } from '../../src/engine/camera.js';
import { Shoulder } from '../../src/engine/shoulder.js';
import { alignSight, atShoulder, loweringSight } from '../../src/render/shoulder-sight.js';

test('the eye settles on the same timeline across frame rates without moving on a zero-time redraw', () => {
  const samples = [];
  for (const hz of [15,30,60,120,240]) {
    const m = new RifleMount(), log = [];
    let last = 0;
    for (let i=0;i<hz;i++) {
      const up = i*15 < hz*8;
      const v = m.step(1/hz,up,false);
      assert.ok(up ? v>=last : v<=last);
      near(m.step(0,up,false),v);
      if ((i+1)%(hz/15)===0) log.push(v);
      last = v;
    }
    assert.ok(log[2] > .3 && log[2] < .7);
    assert.equal(log[6],1);
    assert.equal(log.at(-1),0);
    if (!samples.length) samples.push(...log);
    else log.forEach((v,i)=>near(v,samples[i],1e-9));
  }
});

test('a short reversal brakes before it reverses, reduced motion seats without a lateral sweep', () => {
  const m = new RifleMount();
  m.step(.17,true,false);
  const before = m.value;
  const atCancel = m.step(.008,false,false);
  assert.ok(atCancel>before && atCancel-before<.05);
  assert.ok(m.step(.11,false,false)<before);
  m.step(.45,true,false);
  assert.equal(m.value,1);
  assert.equal(m.step(1/60,false,true),0);
  assert.equal(m.step(1/60,true,true),1);
  assert.equal(m.speed,0);
});

test('the scope camera moves beside the rifle and settles without optical drift at the wire', () => {
  const a = new PerspectiveCamera(47,1,.008,1.6);
  const b = new PerspectiveCamera(47,1,.008,1.6);
  const p = [1280,720,512,263,68,1.7,true,22];
  alignSight(a,...p);
  for(const side of [1,.64,.5,.08,0]) {
    alignSight(b,...p,side);
    const glass = new Vector3(0,.095,-.098).project(b);
    near((1+glass.x)*640,512);
    near((1-glass.y)*360,263);
    near(b.position.x,.08*side);
  }
  assert.deepEqual(a.matrixWorld.elements,b.matrixWorld.elements);
  assert.deepEqual(a.projectionMatrix.elements,b.projectionMatrix.elements);
});

const empty = { blockAt:()=>false, elevAt:()=>0 };
const view = { azimuth:0,elevation:.70,target:new Vector3(),width:960,height:540,pxPerMeter:()=>80 };

test('a raised Sniper can lower into his own shot only. Other units, flight and map never borrow the arms', () => {
  const unit = { role:'sniper',x:0,z:0 };
  const arm = new Shoulder(unit,view);
  const shot = { mix:1,aiming:unit };
  const frame = { ...view, shoulder:arm, camera:arm.camera, bulletCam:shot };
  arm.mix = 1;
  assert.ok(!loweringSight(frame));
  arm.mount.value=1;
  assert.ok(!atShoulder(frame) && loweringSight(frame));
  for(const aiming of [{...unit},null,undefined]) {
    shot.aiming=aiming;
    assert.ok(!atShoulder(frame) && !loweringSight(frame));
  }
  shot.aiming=unit;
  arm.leaving=true;
  assert.ok(!loweringSight(frame));
  arm.leaving=false;
  for(const mix of [0,.5,.999]) {
    arm.mix=mix;
    assert.ok(!loweringSight(frame));
  }
});

test('the eye moves along the approved side, never through a wall, then restores the same shoulder', () => {
  const unit = { role:'sniper',x:0,z:0 };
  const arm = new Shoulder(unit,view);
  arm.frame(view,1,empty);
  const start = arm.camera.position.clone(), axis = arm.camera.quaternion.clone();
  arm.mount.request={};
  arm.frame(view,.5,empty);
  near(start.distanceTo(arm.camera.position),3.6);
  near(axis.angleTo(arm.camera.quaternion),0,1e-6);
  arm.mount.request=null;
  arm.frame(view,.5,empty);
  near(start.distanceTo(arm.camera.position),0);
  const wall = { ...empty, blockAt:(x,z)=>x>.50 && z<1.5 };
  arm.mount.request={};
  for(let i=0;i<32;i++) {
    arm.frame(view,1/60,wall);
    const {x,z} = arm.camera.position;
    assert.ok(!wall.blockAt(x,z));
  }
});

test('a still finger keeps its close pick throughout the dolly in a fold or inset view', () => {
  const a = new Shoulder({role:'sniper', x:8, z:7}, view);
  a.yaw = 1.1;
  const v = { ...view, width:884, height:734, rect:{x:137, y:11}, camera:a.camera };
  a.frame(v,1,empty);
  const px = 565, py = 356;
  const pick = new Vector3(2*(px-v.rect.x)/v.width-1, 1-2*(py-v.rect.y)/v.height, .5);
  const p = pick.clone().unproject(a.camera).sub(a.camera.position).normalize()
    .multiplyScalar(8.9).add(a.camera.position);
  const lens = {x:px, y:py-21};
  a.mount.ask(lens,{x:px,y:py},v);
  for (let i=0; i<45; i++) {
    if (i===7) a.mount.ask(lens,{x:px+8,y:py+12},v);
    if (i===24) a.mount.ask(null,null,v);
    a.frame(v,1/50,empty);
    const q = p.clone().project(a.camera);
    near(q.x,pick.x,1e-6);
    near(q.y,pick.y,1e-6);
  }
  assert.equal(a.mount.t,0);
});

test('the launch approach clears the head once and returns visibility even on a failed draw', () => {
  const root = { visible:true }, target = {};
  const unit = { alive:true, role:'sniper', model:{root} };
  const arm = new Shoulder(unit,view), m = arm.mount;
  const shot = {mix:1, aiming:unit, target, start:3, fx:{time:3.12}};
  const active = {shoulder:arm, bulletCam:shot};
  const rig = {active, count:1, mainCamera:arm.camera, _copyProjection(){}};
  arm.mix = 1;
  m.last = {target};
  m.step(.6,true,false);
  m.follow(shot,unit);
  assert.ok(m.seating);
  shot.fx.time = 3.49;
  m.follow(shot,unit);
  assert.ok(!m.seating);
  m.step(.26,false,false);
  assert.ok(!m.atEye);
  const R = {render() { assert.equal(root.visible,false); throw Error('draw error'); }};
  assert.throws(()=>CameraRig.prototype.render.call(rig,R,0),/draw error/);
  assert.ok(root.visible);
  root.visible = false;
  assert.throws(()=>CameraRig.prototype.render.call(rig,R,0),/draw error/);
  assert.ok(!root.visible);
  root.visible = true;
  shot.aiming = null;
  assert.equal(takeSight(active),null);
  m.follow(shot,unit);
  assert.ok(!m.passing);
  shot.aiming = unit;
  m.step(.5,true,false);
  shot.cancelAt = 3.5;
  m.follow(shot,unit);
  assert.ok(!m.passing && !m.seating);
  arm.leaving = true;
  assert.equal(takeSight(active),null);
  assert.ok(root.visible);
});

test('the bore zero stays on the original wire while the eye passes over the receiver', () => {
  const eye = new PerspectiveCamera(47,1,.008,1.6);
  for (const [w,h] of [[1280,720],[844,710],[340,762]]) {
    for (const [u,v] of [[.14,.71],[.5,.5],[.81,.09]]) {
      for (const range of [2.63,12,41]) {
        let z = -Infinity;
        for (let i=0; i<=60; ++i) {
          const pass = i/60;
          alignSight(eye,w,h,w*u,h*v,65,1,true,range,0,pass);
          const p = new Vector3(0,.028,range).project(eye);
          near((1+p.x)*w/2,w*u);
          near((1-p.y)*h/2,h*v);
          assert.ok(eye.position.z>z);
          z=eye.position.z;
          if (z>=-.098) assert.ok(eye.position.y > .16);
        }
      }
    }
  }
});
