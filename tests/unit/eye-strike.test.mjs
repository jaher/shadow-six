import { Group, Matrix4, Mesh, PerspectiveCamera, Vector3 } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { assert, near, test } from './lib.mjs';
import { guard, makeSim } from './abilsim.mjs';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { GLTFLoader } from '../../src/engine/glb-gzip.js';
import { unpackAssembly } from '../../src/art/sight-bake.js';
import { eyeProp, releaseEyePart } from '../../src/art/eye-props.js';
import { TIP_Z, SYRINGE, THUMB_Z_FULL } from '../../src/art/syringe-prop.js';
import { EyeStrike, strikeView, inStrike } from '../../src/render/eye-strike.js';
import { eyeContact } from '../../src/render/eye-contact.js';

const dt=1/60;
function pair(id,front=false) {
  const role=id==='knife' ? 'greenberet' : 'spy';
  const heading=front ? Math.PI : 0;
  const s=makeSim({commandos:[{role,x:front ? 21 : 19,z:20,heading}],enemies:[guard('e1',20,20,0)]},{brains:false});
  const unit=s.cmd(role), target=s.get('e1');
  const arm={unit,eye:1,raise:1,held:id,yaw:-Math.PI/2-heading,eyePitch:.115};
  assert.ok(unit.useAbility(id,target));
  return {s,arm,unit,target};
}

async function assembly(id) {
  const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const path=new URL('../../assets/characters/weapons/eye-'+id+'.glb',import.meta.url);
  const {hands,gun}=unpackAssembly(await loader.parseAsync(readGlbArrayBuffer(path),''));
  const weapon=eyeProp(id,gun) || new Mesh(gun), gloves=new Mesh(hands);
  gloves.scale.setScalar(.001);
  return {gloves,weapon,motion:new Group().add(gloves,weapon)};
}

function pose(arm,room=.62) {
  const u=arm.unit, root=new Vector3(u.x,u.y,u.z);
  const camera=new PerspectiveCamera(2*Math.atan(.56)*180/Math.PI,2.66,.04,40);
  const lens=camera.position.copy(root);
  lens.x-=.205*Math.sin(arm.yaw);
  lens.z-=.205*Math.cos(arm.yaw);
  lens.y+=u.role==='spy' ? 1.573 : 1.778;
  arm.poseTime=u.world.time;
  const pitch=strikeView(arm,lens,root,arm.eyePitch,room), yaw=arm.contactYaw ?? arm.yaw;
  camera.lookAt(lens.clone().sub(new Vector3(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch))));
  camera.updateMatrixWorld();
  return camera;
}

function ready(id) {
  const eye=new PerspectiveCamera();
  if (id==='knife') {
    eye.position.set(.274,.234,-.254);
    eye.lookAt(-.042,-.094,.636);
    eye.rotateZ(.225);
  } else {
    eye.position.set(.227,-.293,-.158);
    eye.lookAt(-.048,.583,.238);
    eye.rotateZ(-.109);
  }
  eye.updateMatrixWorld();
  return eye;
}

test('eye grips follow the successful front and rear contact and recover without a pose leak',async()=>{
  for (const id of ['knife','syringe']) {
    const part=await assembly(id);
    const eye=ready(id), held=part.gloves.geometry.attributes;
    const rest=held.position.array.slice(), norms=held.normal.data.array.slice();
    const steel=id==='knife' ? part.weapon.geometry.attributes.position : null;
    const blade=steel?.array.slice(), clock=new EyeStrike();
    const frame=new Matrix4(), probe=new Vector3(), last=new Vector3();
    try {
      for (const front of [false,true]) {
        const {s,arm,unit,target}=pair(id,front);
        const yaw=arm.yaw;
        let previous=false, hit=false, reached=false, end=false;
        for (let j=0;j<150;j++) {
          s.step();
          const camera=pose(arm), c=eyeContact(unit);
          near(arm.yaw,yaw);
          near(arm.eyePitch,.115);
          if (!clock.sample(arm,dt)) {end=true;break;}
          clock.seat(arm,part,eye,camera);
          part.motion.updateMatrixWorld();
          frame.multiplyMatrices(eye.matrixWorldInverse,part.motion.matrixWorld);
          const palm=probe.setFromMatrixPosition(frame);
          if (previous) assert.ok(last.distanceTo(palm)<.080,id+' hand step at tick '+j);
          last.copy(palm);
          previous=true;
          if (c && c.t>=c.hit-1e-9 && !hit) {
            const length=id==='syringe' ? TIP_Z-.012 : .26-(front ? .034 : .012);
            // The hidden point travels into the surface. A rear approach
            // can also hide the terminal grind behind the nearer cheek.
            const seat=new Vector3(0,0,length).applyMatrix4(frame);
            const goal=c.point.clone().applyMatrix4(camera.matrixWorldInverse);
            assert.ok(seat.z<-.2 && goal.z<-.1);
            near(seat.x/seat.z,goal.x/goal.z,.001);
            near(seat.y/seat.z,goal.y/goal.z,.001);
            if (steel) {
              let end=-Infinity;
              for (let i=0;i<steel.count;++i) end=Math.max(end,steel.getZ(i));
              assert.ok(end>.15 && end<=length+1e-6);
            } else {
              const needle=part.weapon.getObjectByName('syringe_needle');
              near(needle.position.z+.0135*needle.scale.z,length);
              near(part.weapon.getObjectByName('syringe_plunger').position.z,SYRINGE.travel);
              assert.equal(part.weapon.getObjectByName('syringe_dose').visible,false);
              reached=held.position.array.some((x,i)=>x!==rest[i]);
            }
            hit=true;
          }
          clock.restore(part);
          assert.ok(part.motion.position.lengthSq()===0);
          near(part.motion.quaternion.w,1);
        }
        assert.ok(hit && end && !target.alive);
        if (steel) assert.deepEqual(steel.array,blade);
        else {
          assert.ok(reached);
          assert.equal(part.weapon.userData.fill,1);
          assert.deepEqual(held.position.array,rest);
          assert.deepEqual(held.normal.data.array,norms);
        }
      }
    } finally {
      releaseEyePart(part.weapon);
      releaseEyePart(part.gloves);
    }
  }
});

test('interrupted strike eases off the render clock without steering, targeting or altering another actor',()=>{
  const {s,arm,unit}=pair('syringe');
  const shot=new EyeStrike();
  s.run(.67);
  const before=pose(arm,.19);
  assert.equal(shot.sample(arm,dt),'syringe');
  assert.ok(unit.issue({type:'stop'}));
  const same=pose(arm,.19);
  near(same.position.distanceTo(before.position),0);
  assert.equal(shot.sample(arm,0),'syringe');
  for(let j=0;j<20;j++) {
    s.step();
    const c=pose(arm,.19);
    if (!j) assert.ok(c.position.distanceTo(same.position)<.005);
    shot.sample(arm,dt);
  }
  assert.equal(shot.sample(arm,0),null);
  near(arm.contactYaw ?? arm.yaw,arm.yaw);
  const next=pair('knife');
  next.s.run(.19);
  assert.equal(shot.sample(next.arm,dt),'knife');
  arm.eye=0;
  const lens=new Vector3(4,5,6);
  near(strikeView(arm,lens,new Vector3(),.7,.3),.7);
  assert.deepEqual(lens.toArray(),[4,5,6]);
  assert.equal(shot.sample(arm,dt),null);
});


test('posed rear view looks beneath the cap, retaining the rig mark and a separate collar fit',async()=>{
  const {s,arm,unit,target}=pair('syringe');
  s.run(.47);
  const part=await assembly('syringe'), eye=ready('syringe');
  try {
    const strike=new EyeStrike(), fallback=pose(arm);
    strike.sample(arm,dt);
    strike.seat(arm,part,eye,fallback);
    near(strike.surface.distanceTo(strike.last.point),0);
    strike.restore(part);

    // Supply a real neck matrix but no pose-completion stamp yet.
    const neck_01=new Group();
    neck_01.position.set(target.x,1.49,target.z);
    neck_01.updateMatrixWorld();
    target.model={real:{inner:{bones:{neck_01}}}};
    const lens=pose(arm);
    const d=Math.hypot(lens.position.x-unit.x,lens.position.z-unit.z);
    assert.ok(d<.62 && lens.position.z>fallback.position.z+.08);
    assert.ok(lens.position.y<fallback.position.y);
    strike.sample(arm,dt);
    strike.seat(arm,part,eye,lens);
    near(strike.surface.distanceTo(strike.last.point),0);
    strike.restore(part);

    const event=unit.world.spyActs.find(r=>r.a===unit && r.v===target);
    event.vis={last:unit.world.time};
    const actual=eyeContact(unit).point;
    strike.sample(arm,dt);
    strike.seat(arm,part,eye,lens);
    const lift=strike.surface.y-actual.y;
    assert.ok(lift>.015 && lift<=.025001);
    near(strike.surface.x,actual.x);
    near(strike.surface.z,actual.z);
    near(strike.last.point.distanceTo(actual),0);
    near(eyeContact(unit).point.distanceTo(actual),0);
    strike.restore(part);
    // The smock collar is taller, even when a winter sentry and an
    // ordinary soldier have identical poses and bone lengths.
    target.model.real.inner.info={outfit:'heer_m40'};
    strike.seat(arm,part,eye,lens);
    near(strike.surface.y-actual.y,lift+.004);
    near(strike.last.point.distanceTo(actual),0);
    strike.restore(part);
    target.model.real.inner.info={outfit:'winter_smock'};
    strike.seat(arm,part,eye,lens);
    near(strike.surface.y-actual.y,lift+.014);
    near(strike.last.point.distanceTo(actual),0);
    strike.restore(part);
    const blocked=pose(arm,.105);
    near(Math.hypot(blocked.position.x-unit.x,blocked.position.z-unit.z),.105);
  } finally {
    releaseEyePart(part.weapon);
    releaseEyePart(part.gloves);
  }
});

test('posed close combat circles the back and releases a short grip inside the pan budget',()=>{
  for (const id of ['knife','syringe']) for (const front of [false,true]) {
    const {s,arm,unit,target}=pair(id,front);
    const neck_01=new Group();
    neck_01.position.set(target.x,1.49,target.z);
    neck_01.updateMatrixWorld();
    const model={real:{inner:{bones:{neck_01}}}};
    const yaw=arm.yaw;
    let last,peak=0,retreat=0;
    for (let tick=0;tick<128;tick++) {
      s.step();
      const raw=target.model;
      target.model=model;
      const camera=pose(arm);
      target.model=raw;
      if (last) peak=Math.max(peak,camera.quaternion.angleTo(last));
      last=camera.quaternion;
      const x=camera.position.x-unit.x, z=camera.position.z-unit.z;
      assert.ok(Math.hypot(x,z)<=.620001);
      retreat=Math.max(retreat,.205+(front ? x : -x));
      near(arm.yaw,yaw);
      near(arm.eyePitch,.115);
    }
    assert.ok(peak<3.5*Math.PI/180,id+' camera step '+peak*180/Math.PI);
    assert.ok(retreat>.15,id+' must clear the oncoming kit');
    near(arm.contactYaw ?? yaw,yaw);
  }
});

test('a held syringe empties under the pad and resets only below the field of view',async()=>{
  const part=await assembly('syringe'), eye=ready('syringe');
  try {
    const {s,arm}=pair('syringe');
    const strike=new EyeStrike(), p=part.gloves.geometry.attributes.position;
    const v=new Vector3();
    let empty=false,back=false;
    for (let j=0;j<124;j++) {
      s.step();
      const camera=pose(arm);
      strike.sample(arm,dt);
      strike.seat(arm,part,eye,camera);
      part.motion.updateMatrixWorld();
      const fill=part.weapon.userData.fill;
      if (!empty && !fill) {
        let gap=Infinity;
        const z=1000*(part.weapon.getObjectByName('syringe_plunger').position.z+THUMB_Z_FULL);
        for (let i=0;i<p.count;i++) {
          const radial=Math.hypot(p.getX(i),p.getY(i));
          gap=Math.min(gap,Math.hypot(Math.max(0,radial-9.5),Math.max(0,z-p.getZ(i),p.getZ(i)-z-2.5)));
        }
        assert.ok(gap>0 && gap<.65,'pad to disc '+gap+'mm');
        empty=true;
      } else if (empty && fill===1 && !back) {
        // Include the extreme tip as well as the plunger disc.
        for (const z of [THUMB_Z_FULL,TIP_Z]) {
          v.set(0,0,z).applyMatrix4(part.motion.matrixWorld).applyMatrix4(eye.matrixWorldInverse);
          assert.ok(v.z<0 && v.y<.56*v.z,'refill in view');
        }
        back=true;
      }
      strike.restore(part);
      near(part.weapon.userData.fill,1);
    }
    assert.ok(empty && back);
  } finally {
    releaseEyePart(part.weapon);
    releaseEyePart(part.gloves);
  }
});

test('no stale grip or lean survives a transport, burial or body overlay',()=>{
  for (const block of [{pendingTransport:{}},{buried:true},{model:{overlay:{}}}]) {
    const {s,arm,unit}=pair('knife');
    s.run(.25);
    pose(arm);
    const strike=new EyeStrike();
    assert.equal(strike.sample(arm,dt),'knife');
    Object.assign(unit,block);
    assert.equal(strike.sample(arm,dt),null);
    pose(arm);
    assert.equal(arm.contactYaw,null);
  }
});

test('a tall guard inside the frame is still in reach of the rear injection',async()=>{
  const {s,arm}=pair('syringe');
  const part=await assembly('syringe'), eye=ready('syringe');
  try {
    const strike=new EyeStrike();
    s.run(.48);
    const view=pose(arm);
    strike.sample(arm,dt);
    // The raised MG collar on a high step projects up to .26 above
    // centre in eye space. Compare rays, not their different depths.
    const mark=strike.last.point;
    view.lookAt(mark);
    view.rotateX(-Math.atan(.265));
    view.updateMatrixWorld();
    strike.seat(arm,part,eye,view);
    part.motion.updateMatrixWorld();
    const contact=mark.clone().applyMatrix4(view.matrixWorldInverse);
    const tip=new Vector3(0,0,TIP_Z-.012).applyMatrix4(part.motion.matrixWorld)
      .applyMatrix4(eye.matrixWorldInverse);
    near(contact.y/-contact.z,.265);
    near(tip.y/tip.z,contact.y/contact.z,.001);
    near(tip.x/tip.z,contact.x/contact.z,.001);
    strike.restore(part);
  } finally {
    releaseEyePart(part.weapon);
    releaseEyePart(part.gloves);
  }
});

test('rear blade follows the posed collar, retaining the simulated mark',async()=>{
  const {s,arm,unit,target}=pair('knife');
  s.run(.45);
  const part=await assembly('knife'), eye=ready('knife');
  try {
    const strike=new EyeStrike(), neck_01=new Group();
    neck_01.position.set(target.x,1.49,target.z);
    neck_01.updateMatrixWorld();
    target.model={real:{inner:{bones:{neck_01}}}};
    const camera=pose(arm);
    const event=unit.world.knifeKills.find(k=>k.a===unit && k.v===target);
    strike.sample(arm,dt);
    strike.seat(arm,part,eye,camera);
    near(strike.surface.distanceTo(strike.last.point),0);
    strike.restore(part);

    event.vis={last:unit.world.time};
    const mark=eyeContact(unit);
    strike.sample(arm,dt);
    strike.seat(arm,part,eye,camera);
    near(strike.last.point.distanceTo(mark.point),0);
    near(strike.surface.y-mark.point.y,.022);
    near(strike.surface.clone().sub(mark.point).dot(mark.normal),-.010);
    near(eyeContact(unit).point.distanceTo(mark.point),0);
    strike.restore(part);
  } finally {
    releaseEyePart(part.weapon);
    releaseEyePart(part.gloves);
  }
});

test('returning the same lens to another actor discards an unfinished lean',()=>{
  const {s,arm}=pair('syringe');
  s.run(.35);
  pose(arm);
  assert.ok(inStrike(arm));
  const next=makeSim({commandos:[{role:'greenberet',x:19,z:20}],enemies:[]},{brains:false});
  arm.unit=next.cmd('greenberet');
  pose(arm);
  assert.equal(arm.contactYaw,null);
  assert.equal(inStrike(arm),false);
});

test('an oblique rear approach keeps the collar in reach without a faster camera turn',async()=>{
  for (const id of ['syringe','knife']) {
    const role=id==='syringe' ? 'spy' : 'greenberet';
    const part=await assembly(id), eye=ready(id);
    try {
      for (const angle of [.38,.62,1.08]) {
        const x=20-.94*Math.cos(angle), z=20-.94*Math.sin(angle);
        const s=makeSim({commandos:[{role,x,z,heading:angle}],enemies:[guard('g',20,20,0)]},{brains:false});
        const unit=s.cmd(role), v=s.get('g'), yaw=-Math.PI/2-angle;
        const arm={unit,eye:1,raise:1,held:id,yaw,eyePitch:.115};
        const neck_01=new Group(), strike=new EyeStrike();
        const model={real:{inner:{bones:{neck_01}}}};
        assert.ok(unit.useAbility(id,v));
        let last, hit=false;
        for (let i=0;i<100;i++) {
          s.step();
          const c=eyeContact(unit);
          const raw=v.model;
          // Local marks measured at the wrist clamp in M02 and M11.
          if (id==='knife') neck_01.position.set(unit.x+.425,1.455,unit.z-.04);
          else neck_01.position.set(unit.x+.438,1.42,unit.z+.018);
          neck_01.updateMatrixWorld();
          v.model=model;
          const camera=pose(arm);
          if (last) assert.ok(camera.quaternion.angleTo(last)<3.5*Math.PI/180);
          last=camera.quaternion;
          near(arm.yaw,yaw);
          if (c && !hit && c.t>=c.hit-1e-9) {
            assert.equal(c.side,'behind');
            strike.sample(arm,dt);
            strike.seat(arm,part,eye,camera);
            part.motion.updateMatrixWorld();
            const target=strike.surface.clone().applyMatrix4(camera.matrixWorldInverse);
            const tip=new Vector3(0,0,id==='knife' ? .248 : TIP_Z-.012)
              .applyMatrix4(part.motion.matrixWorld).applyMatrix4(eye.matrixWorldInverse);
            near(tip.x/tip.z,target.x/target.z,.002,id+' '+angle);
            near(tip.y/tip.z,target.y/target.z,.002,id+' '+angle);
            hit=true;
            strike.restore(part);
          }
          v.model=raw;
        }
        assert.ok(hit);
      }
    } finally {
      releaseEyePart(part.weapon);
      releaseEyePart(part.gloves);
    }
  }
});

test('a falling collar keeps contact through a 24 Hz frame spanning release',async()=>{
  const {s,arm,unit}=pair('syringe');
  const part=await assembly('syringe'), eye=ready('syringe');
  try {
    const camera=new PerspectiveCamera(), strike=new EyeStrike();
    s.step();
    const event=unit.world.spyActs[0];
    for (const [tick,y] of [[12,0],[13,-.018],[14,-.110]]) {
      arm.poseTime=event.t0+tick/24;
      while (unit.world.time<arm.poseTime-1e-9) s.step();
      const point=new Vector3(0,y,-.4);
      event.vis={contact:{point}};
      assert.equal(strike.sample(arm,1/24),'syringe');
      strike.seat(arm,part,eye,camera);
      part.motion.updateMatrixWorld();
      const shaft=part.weapon.getObjectByName('syringe_needle');
      const tip=new Vector3(0,0,.0135).applyMatrix4(shaft.matrixWorld).applyMatrix4(eye.matrixWorldInverse);
      const gap=point.distanceTo(tip);
      if (tick<14) assert.ok(gap<.001,'point left skin prematurely '+gap);
      else assert.ok(gap>.030,'grip continued falling with his collar');
      strike.restore(part);
    }
  } finally {
    releaseEyePart(part.weapon);
    releaseEyePart(part.gloves);
  }
});

test('the Spy carries the syringe with a relaxed wrist before and after the reach',async()=>{
  const part=await assembly('syringe'), eye=ready('syringe');
  const {s,arm}=pair('syringe',true), strike=new EyeStrike();
  try {
    const {gloves}=part, {cloth}=gloves.geometry.attributes;
    assert.equal(gloves.morphTargetInfluences.length,1);
    function section(dist) {
      const mid=new Vector3(), v=new Vector3();
      let n=0;
      for(let i=0;i<cloth.count;i++) if(cloth.getW(i)>0 && cloth.getZ(i)===dist) {
        mid.add(gloves.getVertexPosition(i,v)); n++;
      }
      assert.equal(n,40);
      return mid.divideScalar(n).applyMatrix4(gloves.matrixWorld).applyMatrix4(eye.matrixWorldInverse);
    }
    let last=1, ticks=0;
    for(let i=0;i<132;i++) {
      s.step();
      const camera=pose(arm);
      strike.sample(arm,dt);
      strike.seat(arm,part,eye,camera);
      part.motion.updateMatrixWorld(true);
      const w=gloves.morphTargetInfluences[0];
      assert.ok(Math.abs(w-last)<.20,'wrist snap at '+i);
      if(i===0 || i===131) {
        const down=section(120).sub(section(20));
        assert.ok(-down.y>.09 && Math.abs(down.x)<.016,'forearm folded across the picture');
        near(w,1);
      }
      if (strike.last?.hold > 0) { near(w,0); ticks++; }
      last=w;
      strike.restore(part);
      near(gloves.morphTargetInfluences[0],0);
    }
    assert.ok(ticks>=10);
  } finally {
    releaseEyePart(part.weapon);
    releaseEyePart(part.gloves);
  }
});
