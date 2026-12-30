import { MeshBVH } from '../../vendor/three-mesh-bvh/index.module.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from '../../src/engine/glb-gzip.js';
import { unpackAssembly } from '../../src/art/sight-bake.js';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { Mesh, Group, PerspectiveCamera, Ray, Vector3 } from 'three';
import { assert, near, test } from './lib.mjs';
import { guard, makeSim } from './abilsim.mjs';
import { withActors } from './actor-fixture.mjs';
import { headingToRotY } from '../../src/core/math.js';
import { seedKey } from '../../src/core/mission-ids.js';
import { BoneGuard } from '../../src/art/pose-blend.js';
import { showPortrait } from '../../src/art/portrait.js';
import { equip } from '../../src/art/characters/commandos_b/weapons.js';
import { spyActionsFrame, releaseSpyActions } from '../../src/art/spy-actions.js';
import { syringeWeapon } from '../../src/art/syringe-prop.js';
import { eyeSyringe } from '../../src/art/eye-syringe.js';
import { releaseEyePart } from '../../src/art/eye-props.js';
import { shareTurn } from '../../src/art/spy-clearance.js';
import { EyeStrike, strikeView } from '../../src/render/eye-strike.js';

const dt=1/60;
function rig(u,h,id) {
  const root=new Group(), body=new Group();
  root.add(body.add(h.object));
  h.setAnim('idle',{loop:true,fade:0});
  const guard=new BoneGuard();
  u.model={root,characterId:id,real:{inner:h,getSocket:n=>h.bones[n]},_guard:guard,
    _body:()=>body,_mw:root.matrix.clone(),setAnim(){},update(){}};
  return ()=>{
    guard.restore();
    root.position.set(u.x,0,u.z);
    root.rotation.y=headingToRotY(u.heading);
    root.updateMatrixWorld(true);
    h.update(dt);
  };
}

// Independently intersect the steel's axis with the rendered triangles.
// Include the portrait's faceShift before skinning. A socket can be in
// the right place relative to a neck bone yet millimetres clear of skin.
function depth(mesh,tip,direction,label) {
  const ray=new Ray(tip.clone().addScaledVector(direction,-.075),direction);
  const body=mesh.geometry,{position:p,faceShift:d,_mask:m}=body.attributes;
  const a=new Vector3(), b=a.clone(), c=a.clone(), hit=a.clone();
  function at(i,v) {
    v.fromBufferAttribute(p,i);
    if (d) v.addScaledVector(hit.fromBufferAttribute(d,i),.010);
    return mesh.applyBoneTransform(i,v).applyMatrix4(mesh.matrixWorld);
  }
  let skin=Infinity, cloth=Infinity;
  const index=body.index.array;
  for (let n=0;n<index.length;n+=3) {
    const i=index[n],j=index[n+1],k=index[n+2];
    if (p.getY(i)<1.17 && p.getY(j)<1.17 && p.getY(k)<1.17) continue;
    if (!ray.intersectTriangle(at(i,a),at(j,b),at(k,c),false,hit)) continue;
    const t=ray.origin.distanceTo(hit);
    if (m.getX(i)+m.getX(j)+m.getX(k)>1.5) skin=Math.min(t,skin);
    else cloth=Math.min(t,cloth);
  }
  assert.ok(skin<cloth,label+' hits clothing before skin');
  return .075-skin;
}

// Measure pads on deformed triangles around the 15 mm glass barrel.
// Checking middle_02 alone can put the pad through the axis or miss
// the handle entirely with a little finger.
function gripSpacing(mesh,tool,label) {
  const distances = {index:Infinity,middle:Infinity,ring:Infinity,pinky:Infinity};
  const part = mesh.skeleton.bones.map(b=>/^(index|middle|ring|pinky|thumb)_.*_r$/.exec(b.name)?.[1]);
  const local = tool.matrixWorld.clone().invert();
  const face = tool.getObjectByName('syringe_thumb').getWorldPosition(new Vector3()).applyMatrix4(local).z;
  local.multiply(mesh.matrixWorld);
  let thumb = Infinity;
  const {skinIndex} = mesh.geometry.attributes, tri = mesh.geometry.index.array;
  const p = new Vector3();
  for (let i=0;i<tri.length;i+=3) {
    const name = part[skinIndex.getX(tri[i])];
    if (!name || name!==part[skinIndex.getX(tri[i+1])] || name!==part[skinIndex.getX(tri[i+2])]) continue;
    for (let j=i;j<i+3;j++) {
      mesh.getVertexPosition(tri[j],p).applyMatrix4(local);
      if (name==='thumb') {
        thumb=Math.min(thumb,Math.max(Math.hypot(p.x,p.y)-.0095,face-p.z));
        continue;
      }
      const d = Math.hypot(p.x,p.y,Math.max(0,Math.abs(p.z)-.025));
      distances[name] = Math.min(distances[name],d);
    }
  }
  assert.ok(Math.abs(thumb)<.0015,label+' rolled thumb on plunger '+thumb);
  for (const [name,d] of Object.entries(distances))
    assert.ok(d>.006 && d<.010, label+' '+name+' gap to barrel axis '+d);
}

// Probe the moving, quantised grip at render scale. The eye overlay
// has its own depth buffer, so a clear world ray alone is insufficient.
function sightline(gloves,shaft,eye,label,diagonal) {
  const g=gloves.geometry, {cloth,position}=g.attributes;
  const M=eye.matrixWorldInverse.clone().multiply(gloves.matrixWorld);
  const point=new Vector3(0,0,shaft.geometry.boundingBox.max.z).applyMatrix4(shaft.matrixWorld)
    .applyMatrix4(eye.matrixWorldInverse);
  const tip=point.y/point.z, tri=g.index.array;
  const tables=[], q=new Vector3(), hit=new Vector3();
  for(let i=0;i<position.count;i++) {
    q.fromBufferAttribute(position,i).applyMatrix4(M);
    if (cloth.getW(i) && cloth.getZ(i)>355) assert.ok(q.y<.56*q.z || q.z>=0,label+' open sleeve');
    tables.push(q.clone());
  }
  for(const d of [0,.005,.010]) {
    const mid=new Vector3(0,0,shaft.geometry.boundingBox.max.z-d/shaft.scale.z)
      .applyMatrix4(shaft.matrixWorld).applyMatrix4(eye.matrixWorldInverse);
    const ray=new Ray(new Vector3(),mid.clone().normalize());
    for(let i=0;i<tri.length;i+=3)
      if(ray.intersectTriangle(tables[tri[i]],tables[tri[i+1]],tables[tri[i+2]],false,hit))
        assert.ok(hit.lengthSq()>mid.lengthSq(),label+' finger hides the point');
  }
  if (!diagonal) return;
  // In the diagonal reach the elbow trails down and left. Sample
  // the outside contour all the way to the cuff, relative to the tip.
  const right=[-Infinity,-Infinity,-Infinity];
  for(const p of tables) if(p.z<-.008) {
    const level=(p.y/p.z-tip-.20)*10;
    const j=Math.round(level);
    if(j>=0 && j<3 && Math.abs(j-level)<.32)right[j]=Math.max(right[j],-p.x/p.z);
  }
  assert.ok(right.every(Number.isFinite),label+' missing sleeve');
  for(let i=1;i<3;i++) assert.ok(right[i]<right[i-1]+.032,label+' folded back '+right);
}

// Test the visible sleeve and fingers in the guard's frame. The two
// depth buffers would otherwise conceal a wrist passing through a thumb
// or a knuckle resting inside a shifted jaw.
function clearGuard(mesh,gloves,eye,camera,label) {
  const posed=mesh.geometry.clone();
  try {
    const {position:p,faceShift:d}=posed.attributes;
    const v=new Vector3(),delta=v.clone();
    for (let i=0;i<p.count;i++) {
      v.fromBufferAttribute(p,i);
      if (d) v.addScaledVector(delta.fromBufferAttribute(d,i),.01);
      mesh.applyBoneTransform(i,v).applyMatrix4(mesh.matrixWorld);
      p.setXYZ(i,v.x,v.y,v.z);
    }
    const relative=camera.matrixWorld.clone().multiply(eye.matrixWorldInverse).multiply(gloves.matrixWorld);
    const shell=new MeshBVH(posed,{indirect:true});
    gloves.geometry.boundsTree=new MeshBVH(gloves.geometry,{indirect:true});
    assert.ok(!shell.intersectsGeometry(gloves.geometry,relative),label+' hand clips the guard');
  } finally {
    posed.dispose();
  }
}
// A palm can sit exactly on target with a half turn compressed into
// its cuff. Half way between hand and forearm is where linear skinning
// loses the most volume. Use both inverse binds, not a world angle.
function wristVolume(h) {
  const sk=h.parts.LOD0.skeleton;
  function deformation(bone) {
    return bone.matrixWorld.clone().multiply(sk.boneInverses[sk.bones.indexOf(bone)]);
  }
  const m=deformation(h.bones.lowerarm_r);
  const n=deformation(h.bones.hand_r);
  for(let i=0;i<16;i++) m.elements[i]=(m.elements[i]+n.elements[i])*.5;
  return m.determinant();
}

const check=withActors(async(load,mission,tag,id,degrees,clearance=false,offset=0)=>{
  const h=await load(id,seedKey(mission),tag), actor=await load('spy');
  const yaw=degrees*Math.PI/180;
  const s=makeSim({commandos:[{role:'spy',x:20-.94*Math.cos(yaw),z:20-.94*Math.sin(yaw),heading:yaw}],
    enemies:[guard(tag,20,20,0)]},{brains:false});
  const a=s.cmd('spy'),v=s.get(tag);
  const drawA=rig(a,actor,'spy'), drawV=rig(v,h,id);
  h.setLOD('LOD0');
  showPortrait(h,id,true);
  equip(actor,{syringe:syringeWeapon()},'syringe',{clip:'syringe'});
  drawA(); drawV();
  assert.ok(a.useAbility('syringe',v));
  const arm={unit:a,eye:1,raise:1,held:'syringe',yaw:-Math.PI/2-yaw+offset,eyePitch:.115};
  const camera=new PerspectiveCamera(), eye=camera.clone(), strike=new EyeStrike();
  const weapon=eyeSyringe(), part={weapon,motion:new Group().add(weapon)};
  if(degrees===44 || clearance || offset) {
    const path=new URL('../../assets/characters/weapons/eye-syringe.glb',import.meta.url);
    const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const {hands,gun}=unpackAssembly(await loader.parseAsync(readGlbArrayBuffer(path),''));
    gun.dispose();
    part.gloves=new Mesh(hands);
    part.gloves.scale.setScalar(.001);
    part.motion.add(part.gloves);
    eye.position.set(.227,-.293,-.158);
    eye.lookAt(-.048,.583,.238);
    eye.rotateZ(-.109);
    eye.updateMatrixWorld();
  }
  const shaft=weapon.getObjectByName('syringe_needle');
  shaft.geometry.computeBoundingBox();
  const ticks=clearance ? [27] : degrees>0 && degrees<90 ? [24,27,30] : [18,24,30];
  const recovery=[];
  let samples=0, previous;
  try {
    for (let tick=0;tick<(clearance ? 30 : part.gloves ? 44 : 36);tick++) {
      s.step();
      arm.poseTime=s.world.time;
      const root=new Vector3(a.x,0,a.z);
      camera.position.copy(root).setY(1.573);
      if (part.gloves) {
        camera.position.x-=.205*Math.sin(arm.yaw);
        camera.position.z-=.205*Math.cos(arm.yaw);
      }
      const pitch=strikeView(arm,camera.position,root,arm.eyePitch,.62);
      camera.rotation.set(-pitch,arm.contactYaw ?? arm.yaw,0,'YXZ');
      camera.updateMatrixWorld();
      if (previous) assert.ok(camera.quaternion.angleTo(previous)<3.5*Math.PI/180,'abrupt camera turn');
      previous=camera.quaternion.clone();
      drawA(); drawV();
      spyActionsFrame(s.world,1,dt);
      assert.equal(strike.sample(arm,dt),'syringe');
      const c=strike.last;
      // Track the actual exposed edge, including the tapered tip as
      // it clears the skin. Measure slopes to keep the bound independent
      // of resolution and avoid coupling it to a given pressure depth.
      const age=Math.round((c.t-c.hit)/dt);
      if (part.gloves && age>=2 && age<=12) {
        strike.seat(arm,part,eye,camera);
        part.motion.updateMatrixWorld(true);
        const bevel=weapon.getObjectByName('syringe_bevel');
        const end=bevel.visible ? bevel : shaft;
        end.geometry.computeBoundingBox();
        const pt=new Vector3(0,0,end.geometry.boundingBox.max.z)
          .applyMatrix4(end.matrixWorld).applyMatrix4(eye.matrixWorldInverse);
        assert.ok(pt.z<-.008,'point behind near plane');
        pt.divideScalar(-pt.z);
        const last=recovery.at(-1);
        if (last) {
          assert.ok(last.pt.distanceTo(pt)<.147,'accelerated tip at '+age);
          assert.ok(last.q.angleTo(part.motion.quaternion)<.15,'snapping grip at '+age);
        }
        recovery.push({pt,q:part.motion.quaternion.clone()});
        strike.restore(part);
      }
      if (!ticks.includes(Math.round(c.t/dt))) continue;
      const label=id+' '+c.side+' '+tick;
      const tool=actor.weapon, tip=new Vector3(), d=new Vector3(0,0,1);
      tool.getObjectByName('syringe_tip').getWorldPosition(tip);
      d.transformDirection(tool.matrixWorld);
      near(depth(h.parts.LOD0,tip,d,label),.012,.00025,label+' world depth');
      // Compare the visible wrist against the elbow and the base
      // of the middle finger. A posed socket alone leaves this free.
      const mark = name => actor.bones[name + '_r'].getWorldPosition(new Vector3());
      const wrist = mark('hand');
      const bend = wrist.clone().sub(mark('lowerarm')).angleTo(mark('middle_01').sub(wrist));
      assert.ok(bend < (degrees === 180 ? .61 : .70), label + ' folded wrist ' + bend);
      const volume=wristVolume(actor);
      assert.ok(volume>.65,label+' pinched cuff '+volume);
      const end=mark('thumb_03');
      const curl=end.clone().sub(mark('thumb_02')).angleTo(mark('thumb_04_leaf').sub(end));
      assert.ok(curl < Math.PI/2,label+' thumb turned back on itself '+curl);
      if (id==='afrika_v06') gripSpacing(actor.parts.LOD0,tool,label);
      strike.seat(arm,part,eye,camera);
      part.motion.updateMatrixWorld(true);
      if (part.gloves && Math.round(c.t/dt)===27) {
        sightline(part.gloves,shaft,eye,label,degrees===44);
        clearGuard(h.parts.LOD0,part.gloves,eye,camera,label);
      }
      const m=camera.matrixWorld.clone().multiply(eye.matrixWorldInverse).multiply(shaft.matrixWorld);
      const visible=new Vector3(0,0,shaft.geometry.boundingBox.max.z).applyMatrix4(m);
      near(depth(h.parts.LOD0,visible,new Vector3(0,0,1).transformDirection(m),label),0,.00025,label+' eye gap');
      near(visible.distanceTo(tip.clone().addScaledVector(d,-.012)),0,.00025,label+' same contact');
      const pressure=h.portrait.contactSpot.value;
      near(new Vector3().copy(pressure).distanceTo(visible),0,.00025,label+' pressure');
      assert.ok(pressure.w>0 && pressure.w<=1,label+' easing');
      // A valid mark can still be hidden by the jaw on the very first
      // tick. Test the actual ray to the eye, including the head turn.
      const toward=visible.clone().sub(camera.position).normalize();
      near(depth(h.parts.LOD0,visible,toward,label),0,.0004,label+' hidden contact');
      if (offset) {
        const view=visible.clone().applyMatrix4(camera.matrixWorldInverse);
        assert.ok(view.z<0 && Math.abs(view.x/view.z)<.56*884/734 &&
          Math.abs(view.y/view.z)<.56,label+' lost the contact on the fold');
      }
      const cap=h.parts.headgear;
      if (cap?.visible) {
        // The cap can cover a valid contact on the oblique step.
        const gaze=new Ray(camera.position,visible.clone().sub(camera.position).normalize());
        const p=new Vector3(), q=p.clone(), r=p.clone(), hit=p.clone();
        const vertex=(i,v)=>cap.getVertexPosition(i,v).applyMatrix4(cap.matrixWorld);
        const tri=cap.geometry.index.array;
        for (let j=0;j<tri.length;j+=3) {
          if (gaze.intersectTriangle(vertex(tri[j],p),vertex(tri[j+1],q),vertex(tri[j+2],r),false,hit))
            assert.ok(camera.position.distanceTo(hit)>camera.position.distanceTo(visible),label+' obscured by helmet');
        }
      }
      strike.restore(part);
      samples++;
    }
    if (clearance) {
      assert.equal(samples,1);
      return;
    }
    if (part.gloves) {
      assert.equal(recovery.length,11);
      const span=recovery[0].pt.distanceTo(recovery[4].pt);
      assert.ok(span>.05 && span<.33,'withdrawal over the first four frame intervals '+span);
    }
    assert.equal(samples,3);
    assert.equal(v.deathCause,'injection');
  } finally {
    releaseSpyActions(s.world);
    part.gloves?.geometry.dispose();
    releaseEyePart(weapon);
    assert.equal(h.portrait.contactSpot.value.w,0);
  }
});

test('Spy meets the skinned neck throughout the press in both views and both approaches',async()=>{
  await check('m11','e_g1','afrika_v06',180);
  await check('m11','e_g1','afrika_v06',0);
  await check('m11','e_g1','sentry_v00',180);
  await check('e08','rp2','sentry_v07',0);
  await check('e08','rp2','sentry_v07',44);
  await check('e08','rp2','sentry_v07',66);
});

test('Spy clears the posed guard on an angled reach and high front collars',async()=>{
  await check('m11','e_g1','rifleman_v26',44,true);
  await check('m11','e_g1','engineer_v04',180,true);
  await check('m03','e17','winter_v06',180,true);
});

test('a rear catch just inside 70 degrees keeps the contact on a fold even off-centre',async()=>{
  await check('m11','e_g1','afrika_v06',69.99,false,-.33);
});

test('turning the hold preserves the four boot anchors and the contact span',withActors(async load=>{
  const spy=await load('spy'), guard=await load('sentry_v07',seedKey('e08'),'rp2');
  const h=70*Math.PI/180, v={x:20,z:20,h:0}, to={x:19.59,z:20,h:0};
  const from={x:20-.94*Math.cos(h),z:20-.94*Math.sin(h)};
  const a={...to,heading:0}, b={...v,heading:0};
  const drawA=rig(a,spy,'spy'), drawB=rig(b,guard,'sentry_v07');
  const pos=o=>o.getWorldPosition(new Vector3());
  const span=()=>pos(spy.bones.hand_r).distanceTo(pos(guard.bones.neck_01));
  const boots=()=>[spy,guard].flatMap(g=>[pos(g.bones.foot_l),pos(g.bones.foot_r)]);
  const rec={plan:{v,from,to},T:{close:.24,needle:.36,hit:.50},vis:{}};
  for (let tick=3;tick<49;tick++) {
    drawA(); drawB();
    const before=boots(), reach=span();
    const mark=pos(guard.bones.neck_01);
    rec.vis.contact={point:mark};
    shareTurn(rec,b.model,guard.bones,a.model,spy.bones,tick*dt);
    near(mark.distanceTo(pos(guard.bones.neck_01)),0,1e-5);
    near(span(),reach,1e-5);
    boots().forEach((p,i)=>near(p.distanceTo(before[i]),0,.0003,'sliding ankle '+i));
    if (tick===24) assert.ok(Math.abs(b.model.root.rotation.y-headingToRotY(0))>.3);
  }
}));
