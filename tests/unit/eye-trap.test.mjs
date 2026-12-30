import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { Box3, Group, MathUtils, Matrix4, PerspectiveCamera, Quaternion, ShaderLib, Vector3 } from 'three';
import { MeshBVH } from '../../vendor/three-mesh-bvh/index.module.js';
import { GLTFLoader } from '../../src/engine/glb-gzip.js';
import { unpackAssembly } from '../../src/art/sight-bake.js';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { releaseEyePart } from '../../src/art/eye-props.js';
import { makeBearTrap } from '../../src/art/bear-trap.js';
import { FieldCarry } from '../../src/render/field-eye.js';
import { PlantGesture } from '../../src/render/eye-plant.js';
import { placementEye } from '../../src/render/eye-placement.js';
import { lowerTrap, prepareTrap, trapTransfer, recordTrap, trapPose, seatTrap, maskTrap, unmaskTrap,
  TRAP_CONTACT, TRAP_PALM } from '../../src/render/eye-trap.js';
import { makeSim } from './abilsim.mjs';
import { gripShape } from './grip-shape.mjs';
import { test, assert, near } from './lib.mjs';

function scene() {
  const sim=makeSim({commandos:[{role:'sapper',x:11,z:7,heading:.68,inventory:{bearTrap:2}}]}, {brains:false});
  sim.world.groundY=(x,z)=>.05*x-.035*z;
  sim.world.drawGroundY=()=>3;
  sim.world.events.on('ability:end',recordTrap);
  const unit=sim.cmd('sapper'), point={x:11.43,z:7.31};
  const order=(id,target=point)=>{
    assert.ok(unit.issue({type:'ability',id,target}));
    return trapTransfer(unit);
  };
  return {sim,unit,order,point};
}

async function load(bare=false) {
  const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(()=>({name:'geometry-only',loadTexture:()=>Promise.resolve(null)}));
  const data=readGlbArrayBuffer(new URL('../../assets/characters/weapons/eye-time_bomb.glb',import.meta.url));
  const {hands,gun,landmarks}=unpackAssembly(await loader.parseAsync(data,''));
  const part={};
  prepareTrap(part,hands,gun,landmarks,bare);
  return part;
}

test('Trap ownership follows the real event, including a cancelled hand, skipped draws and an older trap',()=>{
  const {sim,unit,order,point}=scene();
  const abort=order('trap');
  sim.run(.8);
  assert.ok(unit.cancelAction());
  assert.equal(trapTransfer(unit),null);
  const first=order('trap');
  const goal=trapPose(new Group(),unit);
  sim.run(59/60);
  assert.equal(trapTransfer(unit),first);
  assert.ok(!first.passed && !first.entity);
  const at=sim.world.time;
  sim.step();
  assert.ok(first.passed && !abort.passed && first.entity.setter===unit);
  near(first.at,at);
  assert.ok(unit.has('bearTrap'));
  first.entity.syncTransform(1);
  const body=first.entity.object3d.getObjectByName('trap_body');
  near(body.getWorldPosition(new Vector3()).distanceTo(goal.position),0);
  near(body.getWorldQuaternion(new Quaternion()).angleTo(goal.quaternion),0,1e-7);
  const second=order('trap');
  sim.run(1);
  assert.ok(second.passed && !unit.has('bearTrap'));
  assert.notEqual(first.entity,second.entity);
  const stop=order('hand',second.entity);
  assert.equal(stop.entity,second.entity);
  sim.run(.5);
  assert.ok(unit.cancelAction());
  const pick=order('hand',{...point});
  assert.equal(pick.entity.interactKind,'trap');
  assert.ok(pick.entity.canUse({role:'greenberet'})!==true);
  sim.run(35/60);
  assert.ok(pick.entity.alive && !pick.passed);
  assert.equal(trapTransfer(unit),pick);
  const release=sim.world.time;
  sim.run(.3);
  assert.ok(pick.passed && pick.entity.removed && !stop.passed && unit.has('bearTrap'));
  near(pick.at,release);
  const taken=trapPose(new Group(),unit,pick.entity);
  near(taken.position.distanceTo(goal.position),0);
  near(taken.quaternion.angleTo(goal.quaternion),0,1e-7);
});

test('Both approaches recover the same body and ground cover without a transform jump or persistent mask',async()=>{
  const {sim,unit,order}=scene();
  const drop=order('trap'), pose=trapPose(new Group(),unit);
  sim.run(1);
  const entity=drop.entity, world=entity.object3d;
  entity.syncTransform(1);
  world.updateMatrixWorld(true);
  const live=world.userData.cover;
  const part=await load();
  const holder=new Group();
  holder.add(part.weapon);
  const copy=part.trap.userData.cover;
  const body=o=>o.getObjectByName('trap_body');
  const same=(a,b)=>{
    const p=new Box3().setFromObject(a,true);
    const q=new Box3().setFromObject(b,true);
    near(p.min.distanceTo(q.min),0,1e-6);
    near(p.max.distanceTo(q.max),0,1e-6);
  };
  let coverDisposed=0,steelDisposed=0;
  copy.userData.mat.addEventListener('dispose',()=>coverDisposed++);
  const steel=body(world).children[0].material;
  const disposed=()=>steelDisposed++;
  steel.addEventListener('dispose',disposed);
  try {
    for (const flip of [false,true]) {
      holder.quaternion.copy(pose.quaternion);
      if (flip) holder.rotateY(Math.PI);
      holder.position.copy(pose.position).sub(TRAP_PALM.clone().applyQuaternion(holder.quaternion));
      const g={item:'trap',pose,flip,open:1,touch:1,pick:false,carrying:true,bomb:entity};
      // Exercise a reused, already rotated assembly as on a handoff.
      part.weapon.quaternion.setFromAxisAngle(new Vector3(0,1,0),flip ? Math.PI : 0);
      near(seatTrap(part,g,unit),0);
      holder.updateMatrixWorld(true);
      same(body(world),body(part.trap));
      same(world.getObjectByName('trap_chain'),part.trap.getObjectByName('trap_chain'));
      same(live,copy);
      const saved=live.matrixWorld.clone();
      g.open=TRAP_CONTACT;
      g.pick=true;
      g.carrying=false;
      try {
        maskTrap(g);
        const compressed=live.scale.y;
        assert.ok(compressed>0 && compressed<.33);
        maskTrap(g);
        near(live.scale.y,compressed);
        assert.deepEqual(live.position.toArray(),[0,0,0]);
        g.carrying=true;
        near(seatTrap(part,g,unit),0);
        holder.updateMatrixWorld(true);
        same(live,copy);
      } finally {
        unmaskTrap();
      }
      assert.ok(saved.equals(live.matrixWorld));
      // The loose cover stays at the world mark as the steel comes up.
      g.open=.64;
      holder.position.y+=seatTrap(part,g,unit);
      holder.updateMatrixWorld(true);
      near(copy.getWorldPosition(new Vector3()).distanceTo(pose.position),0);
      g.open=0;
      near(seatTrap(part,g,unit),.08);
      assert.ok(!copy.visible);
      g.carrying=false;
      near(seatTrap(part,g,unit),0);
      assert.ok(!part.weapon.visible);
      maskTrap(g);
      maskTrap(null);
      assert.ok(saved.equals(live.matrixWorld));
    }
  } finally {
    unmaskTrap();
    releaseEyePart(part.gloves);
    releaseEyePart(part.weapon);
    steel.removeEventListener('dispose',disposed);
  }
  assert.equal(coverDisposed,1);
  assert.equal(steelDisposed,0);
});

// Independent, millimetre-space evaluation of the vertex shader. Use
// circular radii here instead of the shader's small-angle form.
const S=MathUtils.smoothstep;
function poseHand(rest,normal,positions,normals,settle,jaw,guide,leaf) {
  for (const sign of [-1,1]) {
    const push=Math.max(0,sign*(guide?.w || 0));
    const touch=settle.x,open=MathUtils.lerp(settle.y,.72,push),away=settle.z*(1-push);
    const relax=S(open,.22,.66), palm=relax*(1-push), roll=.925*relax-.31*palm;
    const peel=S(open,.72,1), bend=1-S(open,.03,.60);
    const rotate=(y,z,a)=>[y*Math.cos(a)-z*Math.sin(a),y*Math.sin(a)+z*Math.cos(a)];
    const wrist=(y,z,a=roll)=>{
      if (!a || z>=5) return [y,z];
      const h=Math.min(43,5-z), pivot=27+43/a;
      const [v,w]=rotate(y-pivot,z-5+h,h*a/43);
      return [v+pivot,w+5];
    };
    const [wy,wz]=wrist(40,-93);
    for (let i=0;i<positions.count;i++) {
      const px=rest.getX(i),py=rest.getY(i),pz=rest.getZ(i);
      const side=Math.sign(px), pull=away-side*.52*away*(1-away);
      if (side!==sign) continue;
      const arm=(Math.abs(px)-116)*.39-(py+40)*.37-(pz+93)*.84;
      const span=guide ? Math.hypot(guide.x,guide.z) : 0;
      const stroke=push*S(span,35,340);
      const hover=Math.max(0,-side*(guide?.w || 0))*Math.min(9,.22*span);
      const carry=.12*stroke*(1-S(arm,45,180));
      const hinge=S(arm,-28,45)*(.23*touch-.10*pull-.445*roll-carry)-(.27+.34*roll)*S(arm,20,260);
      const tail=S(arm,65,350);
      const tilt=roll+.21*palm*MathUtils.clamp((py+20)/58,0,1);
      const heel=tilt*MathUtils.clamp((5-pz)/43,0,1);
      let across=side*px, web=py;
      const h=MathUtils.clamp(py+8,0,35), joint=.28*palm*h/35;
      if (joint>0) {
        const pivot=132-35/(.28*palm);
        [across,web]=rotate(across-pivot,py+8-h,joint);
        across+=pivot;
        web-=8;
      }
      let x=side*(428-across+8*peel-38*pull+34*tail);
      let y=-web,z=pz,angle=0;
      if (z>14 && bend) {
        const d=z-14,arc=Math.min(d,61*(1-.5*S(jaw,0,.17)));
        const radius=61/Math.PI*(1/bend-1);
        angle=Math.PI*arc*bend/61;
        [y,z]=rotate(y+1.7*bend*S(z,14,28)+radius,d-arc,angle);
        y-=radius;
        z+=14;
      }
      if (pz< -17) z+=4.25*S(py,-12,7)*(1-relax);
      [y,z]=wrist(y,z,tilt);
      [y,z]=rotate(y-wy,z-wz,hinge);
      y+=wy+48*peel+96*pull+hover;
      z+=wz-32*peel-395*pull-(112+42*roll)*tail;
      const turn=side*(.71*stroke+.31*palm)*(1-.49*tail);
      if (turn || push) {
        const draw=stroke*(1-S(arm,135,265)), sleeve=S(arm,30,161), cuff=S(-pz,46,138);
        z-=draw*(58*sleeve+28*cuff);
        y-=draw*(33*sleeve+8*cuff);
        [x,z]=rotate(x-side*313,z,turn);
        x+=side*313;
      }
      const angleY=push*(leaf?.x || 0);
      [x,z]=rotate(x-313*side,z+8.5,-angleY);
      const hingeX=side*(157-push*(leaf?.y || 0));
      [x,y]=rotate(x-hingeX,y-1.6,-side*.125*jaw);
      [x,z]=rotate(x+hingeX,z,angleY);
      x+=313*side;
      z-=8.5;
      y+=1.6;
      if (push) {
        const k=push*(1-(.325+.214*S(guide.z,650,910))*tail);
        const drop=MathUtils.clamp(.32*guide.z,0,184)*S(arm,220,350);
        x+=k*guide.x;
        y+=push*(guide.y-drop);
        z+=k*guide.z;
      }
      positions.setXYZ(i,x,y,z);
      const [ux0,uy0]=rotate(-normal.getX(i),-normal.getY(i),joint*side);
      const [ny,nz]=rotate(uy0,normal.getZ(i),angle+heel+hinge);
      const [dx,dz]=rotate(ux0,nz,turn-angleY);
      const [ux,uy]=rotate(dx,ny,-side*.125*jaw);
      const [nx,turned]=rotate(ux,dz,angleY);
      normals.setXYZ(i,nx,uy,turned);
    }
  }
}

// M13 at the end of a broadside reach in a crawl. Use the actual
// finger, cuff and thumb surfaces in both hands. The previous pose
// cleared the steel but made the wrist and thumb fold away together.
function checkOpening(label,rest,cloth,position) {
  for (const sign of [-1,1]) {
    const centre=(include,garment=false)=>{
      const q=new Vector3();
      let count=0;
      for (let i=0;i<rest.count;i++) {
        const x=sign*rest.getX(i), y=rest.getY(i), z=rest.getZ(i);
        if (x<0 || !!cloth.getW(i)!==garment || !include(x,y,z)) continue;
        q.x+=position.getX(i);
        q.y+=position.getY(i);
        q.z+=position.getZ(i);
        count++;
      }
      assert.ok(count>20,'missing hand landmark');
      return q.divideScalar(count);
    };
    const tip=centre((x,y,z)=>z>80);
    const knuckles=centre((x,y,z)=>z>7 && z<15);
    const thumb=centre((x,y)=>y>32);
    const base=centre((x,y)=>y>-4 && y<5);
    const cuff=centre((x,y,z)=>{
      const arm=(x-116)*.39-(y+40)*.37-(z+93)*.84;
      return arm>25 && arm<46;
    },true);
    const bend=knuckles.clone().sub(tip).angleTo(cuff.clone().sub(knuckles))*180/Math.PI;
    const pad=thumb.sub(base);
    assert.ok(bend<45,label+' folded wrist '+sign+' '+bend);
    assert.ok(Math.abs(pad.z)<16 && pad.length()>33 && pad.length()<42,
      label+' thumb deflection '+sign+' '+pad.toArray());
  }
}

test('The real two-hand bake bears the spring tops and clears the jaw, chain, terrain and cover',async()=>{
  const part=await load(), {gloves,weapon}=part;
  const shader={uniforms:{},vertexShader:ShaderLib.standard.vertexShader,fragmentShader:ShaderLib.standard.fragmentShader};
  gloves.material.onBeforeCompile(shader);
  assert.equal(shader.uniforms.settle.value,part.palms);
  assert.equal(shader.uniforms.jaw,part.jaw);
  assert.equal(shader.uniforms.guide.value,part.guide);
  assert.ok(shader.vertexShader.includes('trapTurn(heel+twist)'));
  const geo=gloves.geometry, {position,normal,cloth}=geo.attributes;
  const rest=position.clone(), shade=position.clone(), mm=new Matrix4();
  const bvh=new MeshBVH(geo,{indirect:true});
  weapon.traverse(o=>{ if (o.isMesh) o.geometry.boundsTree=new MeshBVH(o.geometry,{indirect:true}); });
  try {
    for (const jaw of [0,.12,1]) for (const open of [0,.32,.55,.72,.85,1]) {
      const label='opening '+open+', jaw '+jaw;
      const g={item:'trap',touch:1,pick:true,bomb:{jaw},carrying:true,open,pose:new Group()};
      g.pose.rotation.y=1.2;
      const lift=seatTrap(part,g);
      poseHand(rest,normal,position,shade,part.palms,jaw);
      gripShape(label,geo.index.array,position,cloth,shade);
      if (open>=.55) checkOpening(label,rest,cloth,position);
      const nearest=[Infinity,Infinity];
      let floor=Infinity;
      for (let i=0;i<position.count;i++) {
        const x=position.getX(i), y=position.getY(i)-1e3*TRAP_PALM.y, z=position.getZ(i)-1e3*TRAP_PALM.z;
        floor=Math.min(floor,y+lift*1000);
        if (Math.abs(x)<220 || Math.abs(x)>460 || Math.abs(z)>25) continue;
        const top=12+9/Math.cos(.125*jaw)+(470-Math.abs(x))*Math.tan(.125*jaw);
        nearest[+(x>0)]=Math.min(nearest[+(x>0)],Math.abs(y-top));
      }
      assert.ok(floor>5,label+' hand in ground');
      if (open<=TRAP_CONTACT) assert.ok(nearest.every(v=>v>.1 && v<1),label+' support '+nearest);
      bvh.refit();
      for (const flip of [false,true]) {
        g.flip=flip;
        seatTrap(part,g);
        weapon.updateMatrixWorld(true);
        let draws=0,faces=0;
        weapon.traverseVisible(o=>{
          if (!o.isMesh) return;
          draws++;
          faces+=o.geometry.index.count/3;
          assert.equal(o.castShadow,o.material.name!=='trap:cover');
          mm.makeScale(1000,1000,1000).multiply(o.matrixWorld);
          assert.ok(!bvh.intersectsGeometry(o.geometry,mm),label+' crosses '+o.material.name);
        });
        assert.equal(draws,part.trap.userData.cover.visible ? 15 : 14);
        assert.equal(faces,part.trap.userData.cover.visible ? 13660 : 11404);
      }
    }
  } finally {
    releaseEyePart(gloves);
    releaseEyePart(weapon);
  }
});

// Measure the actual last ring, which must not be exposed by rolling
// the wrist. Test the bare alternative without granting a second role.
test('Trap camera follows the attainable mark and returns without clipping the extended wrists',async()=>{
  const camera=new PerspectiveCamera(2*Math.atan(.56)*180/Math.PI,16/9,.008,3);
  const eye=camera.clone(), root=new Vector3(), point=new Vector3();
  const turn=new Quaternion().setFromAxisAngle(new Vector3(0,1,0),Math.PI);
  const g={item:'trap',touch:1,carrying:true,bend:1,pose:new Group(),goal:new Vector3()};
  g.pose.rotation.y=Math.PI/2;
  for (const bare of [false,true]) {
    const part=await load(bare);
    const {position,normal,cloth}=part.gloves.geometry.attributes;
    const rest=position.clone(), shade=position.clone();
    const skin=rest.count-2*63*40;
    if (bare) for (let i=skin;i<position.count;i++) assert.ok(cloth.getW(i)>.035 && cloth.getW(i)<.08);
    try {
      for (const open of [0,TRAP_CONTACT,1]) {
        g.open=open;
        const lift=seatTrap(part,g);
        poseHand(rest,normal,position,shade,part.palms,0);
        for (const low of [0,.5,1]) for (const distance of [.3,1.5]) for (const reach of [.25,.62,1.5]) {
          g.pose.position.z=distance;
          for (const offset of [-.72,0,.72]) {
            const arm={eye:1,yaw:Math.PI+offset};
            const arc=Math.PI/2-offset;
            g.flip=Math.cos(arc)<-.035;
            g.angle=arc-(g.flip ? Math.PI : 0);
            camera.position.set(0,1.42,.2);
            const pitch=lowerTrap(g,camera.position,arm,root,0,low,reach);
            assert.ok(Math.hypot(g.goal.x,g.goal.z)<=reach+1e-8);
            camera.rotation.set(-pitch,g.yaw,0,'YXZ');
            camera.updateMatrixWorld();
            point.set(0,.065,distance).project(camera);
            assert.ok(Math.abs(point.x)<.15 && Math.abs(point.y)<.15 && point.z<1);
            if (reach<distance) continue;
            placementEye(eye,camera,g.pose,false);
            if (g.flip) {
              eye.position.applyQuaternion(turn);
              eye.quaternion.premultiply(turn);
            }
            eye.position.add(TRAP_PALM);
            eye.position.y-=lift;
            eye.updateMatrixWorld();
            for (const end of [skin+63*40,position.count]) for (let i=end-40;i<end;i++) {
              point.fromBufferAttribute(position,i).multiplyScalar(.001).project(eye);
              assert.ok(point.z>1 || point.z< -1 || Math.max(Math.abs(point.x),Math.abs(point.y))>1,
                'free end in view at '+[open,low,distance,reach,offset]);
            }
          }
        }
      }
    } finally {
      releaseEyePart(part.gloves);
      releaseEyePart(part.weapon);
    }
  }
  const lens=new Vector3(0,1.31,.25), saved=lens.clone(), arm={eye:1,yaw:-.8};
  g.bend=0;
  near(lowerTrap(g,lens,arm,root,-.15,0,0),-.15);
  near(lens.distanceTo(saved),0);
  near(g.yaw,arm.yaw);
});

test('Trap hardware uses the same buffers on the ground and in hand, with independent joints and ground finish',()=>{
  const a=makeBearTrap({compact:true,heading:.73,theater:'desert'});
  const b=makeBearTrap({compact:true,theater:'snow'});
  const buffers=obj=>{
    const all=[];
    obj.traverse(o=>{
      if(!o.isMesh) return;
      const {position,grainAxis,patina}=o.geometry.attributes;
      assert.equal(patina.count,position.count);
      assert.equal(grainAxis.count,position.count);
      assert.ok(o.geometry.userData.shared);
      assert.ok(o.receiveShadow);
      all.push(o.geometry);
    });
    return all;
  };
  const live=buffers(a),held=buffers(b);
  assert.equal(live.length,15);
  for(let i=0;i<live.length;i++) assert.equal(live[i],held[i]);
  assert.notEqual(a.userData.cover.userData.mat,b.userData.cover.userData.mat);
  a.userData.setSprung(.73);
  assert.ok(!a.userData.cover.visible && b.userData.cover.visible);
  near(b.userData.jaws[0].rotation.x,0);
  assert.notEqual(a.userData.links,b.userData.links);
  for(const o of [a,b]) o.userData.cover.userData.mat.dispose();
});

test('The upper springs rise above ground and stay joined at both ends through the snap',()=>{
  const root=makeBearTrap(), chain=root.getObjectByName('trap_chain');
  const gap=(a,b)=>{
    const rel=a.matrixWorld.clone().invert().multiply(b.matrixWorld);
    const pair=new MeshBVH(a.geometry,{indirect:true}).closestPointToGeometry(b.geometry,rel);
    near(pair.distance,0,1e-7);
  };
  for (let tick=0;tick<=12;tick++) {
    const jaw=tick/12;
    root.userData.setSprung(jaw);
    root.updateMatrixWorld(true);
    for (const spring of root.userData.springs) {
      const [lower,upper,bend]=spring.children;
      gap(bend,lower);
      const strip=upper.children[0];
      gap(bend,strip);
      gap(spring.userData.eye,strip);
      const bounds=new Box3().setFromObject(strip,true);
      assert.ok(bounds.min.y>=.0109 && bounds.max.y>=.027+.034*jaw,'the upper leaf went through the bar');
    }
  }
  gap(chain.children[0],root.getObjectByName('trap_spring_w').children[2]);
  gap(chain.children[6],chain.children[7]);
  gap(chain.children[7],chain.children[8]);
  root.userData.cover.userData.mat.dispose();
});

test('Pinned reach keeps a palm on the near spring, the world mark fixed and the handoff single',async()=>{
  const part=await load(), stage=new FieldCarry({
    renderer:{domElement:{getBoundingClientRect:()=>({width:1280,height:720})}}
  });
  part.motion=new Group().add(part.weapon,part.gloves);
  stage.parts.set('trap',part);
  const camera=new PerspectiveCamera(2*Math.atan(.56)*180/Math.PI,16/9,.06,20);
  const geo=part.gloves.geometry, {position,normal,cloth}=geo.attributes;
  const rest=position.clone(), shade=position.clone(), rel=new Matrix4();
  const bvh=new MeshBVH(geo,{indirect:true});
  const spot=new Vector3(), v=new Vector3();
  try {
    for (const yaw of [Math.PI,Math.PI-.61]) {
      const {sim,unit,order}=scene();
      const trap=new PlantGesture();
      const arm={eye:1,unit,yaw,wantEye:true,held:'trap',height:1.575,eyePitch:.115,
        raise:1,guard:0,prone:0,roll:0,swayX:0,swayY:0,swayZ:0,plant:trap};
      const {x,z}=unit, point={x,z:z+1.44};
      let push=0;
      const paint=()=>{
        arm.poseTime=sim.world.time;
        trap.sample(arm);
        const {x,z}=unit, y=unit.world.groundY(x,z);
        camera.position.set(x,y+arm.height,z+.125);
        const pitch=trap.lower(camera.position,arm,{x,y,z},arm.eyePitch,0,.125);
        camera.rotation.set(-pitch,trap.yaw,0,'YXZ');
        camera.updateMatrixWorld();
        const old=camera.matrixWorld.clone();
        const layer=stage.ground({camera,shoulder:arm},sim.world.scene);
        try {
          assert.ok(layer && old.equals(camera.matrixWorld));
          assert.equal(part.weapon.visible,trap.carrying);
          if (!trap.carrying) return;
          part.trap.getWorldPosition(spot);
          push=Math.abs(part.guide.w);
          const cover=part.trap.userData.cover;
          if (cover.visible) near(cover.getWorldPosition(v).distanceTo(trap.pose.position),0,1e-7);
          if (Math.abs(part.guide.w)>.999) {
            poseHand(rest,normal,position,shade,part.palms,part.jaw.value,part.guide,part.leaf);
            gripShape('guide',geo.index.array,position,cloth,shade);
            if (Math.hypot(part.guide.x,part.guide.z)>350) {
              // Both roll directions put the wrist outboard of the knuckles.
              const side=Math.sign(part.guide.w);
              let wrist=0, heel=0, knuckles=0, fingers=0;
              for (let i=0;i<rest.count && !cloth.getW(i);i++) {
                if (side*rest.getX(i)<0) continue;
                const z=rest.getZ(i);
                if (z< -100) { wrist+=position.getX(i); heel++; }
                if (z>38 && z<64) { knuckles+=position.getX(i); fingers++; }
              }
              assert.ok(side*(wrist/heel-knuckles/fingers)>35,'guide wrist turned in under the palm');
            }
            bvh.refit();
            let distance=Infinity;
            part.weapon.traverseVisible(o=>{
              if (!o.isMesh) return;
              o.geometry.boundsTree??=new MeshBVH(o.geometry,{indirect:true});
              rel.copy(part.gloves.matrixWorld).invert().multiply(o.matrixWorld);
              assert.ok(!bvh.intersectsGeometry(o.geometry,rel),'clipped '+o.material.name+' '+o.parent?.name+' at '+trap.phase+' '+yaw);
              if (o.parent?.name==='trap_leaf') {
                // Cull boxes beyond the existing 5 mm contact tolerance.
                const pair=bvh.closestPointToGeometry(o.geometry,rel,{}, {},0,Math.min(5,distance));
                if (pair) distance=Math.min(distance,pair.distance);
              }
            });
            assert.ok(distance<5,'near spring gap '+distance+' mm');
          }
        } finally {
          if (layer) stage.stow(layer);
        }
        assert.equal(part.motion.parent,stage.scene);
        assert.equal(part.guide.w,0);
        assert.ok(part.motion.matrix.equals(new Matrix4()));
      };
      const event=order('trap',point);
      for (const frames of [30,10,8,11]) {sim.run(frames/60);paint();}
      assert.equal(trap.flip,yaw<Math.PI);
      assert.ok(push>.999,'released before the last slide stopped');
      assert.equal(part.gloves.frustumCulled,false);
      near(spot.distanceTo(trap.pose.position),0,1e-6);
      const pressed=part.trap.userData.cover.scale.y;
      assert.ok(pressed>0 && pressed<.33);
      sim.step();
      assert.ok(event.passed);
      paint();
      const cover=event.entity.object3d.userData.cover;
      const beforeRelease=cover.scale.y;
      try {
        maskTrap(trap);
        near(cover.scale.y,pressed);
      } finally { unmaskTrap(); }
      near(cover.scale.y,beforeRelease);
      let pick=order('hand',event.entity);
      paint();
      assert.ok(trap.bend>.99 && !trap.carrying);
      for (let i=0;i<30 && !pick;i++) {
        sim.step();
        paint();
        pick=trapTransfer(unit);
      }
      assert.ok(pick && pick.entity===event.entity);
      for (let i=0;i<61 && !pick.passed;i++) sim.step();
      paint();
      assert.ok(pick.passed && trap.carrying);
      near(spot.distanceTo(trap.pose.position),0,1e-6);
      const before=spot.clone();
      paint();
      near(spot.distanceTo(before),0,1e-7);
      sim.run(.16);
      paint();
      assert.ok(spot.distanceTo(before)>.1 && push>.99);
      if (yaw<Math.PI) {
        // Nine millimetres left on the slide. Both fingers are now
        // close enough to touch, but only the guiding hand bears weight.
        for (let i=0;i<10;i++) sim.step();
        paint();
        assert.ok(push>.999 && trap.reel>.01 && trap.reel<.02);
      }
    }
  } finally {stage.dispose();}
});

test('The returning sleeve clears the peg when taking the sprung end first',async()=>{
  const sim=makeSim({commandos:[{role:'sapper',x:9,z:10,heading:Math.PI/2,inventory:{bearTrap:1}}]}, {brains:false});
  sim.world.events.on('ability:end',recordTrap);
  const part=await load(), stage=new FieldCarry({
    renderer:{domElement:{getBoundingClientRect:()=>({width:884,height:734})}}
  });
  part.motion=new Group().add(part.weapon,part.gloves);
  stage.parts.set('trap',part);
  const camera=new PerspectiveCamera(2*Math.atan(.56)*180/Math.PI,884/734,.08,20);
  const geo=part.gloves.geometry, {position,normal}=geo.attributes;
  const rest=position.clone(), shade=position.clone(), rel=new Matrix4(), bvh=new MeshBVH(geo,{indirect:true});
  const unit=sim.cmd('sapper'), trap=new PlantGesture();
  const arm={eye:1,unit,yaw:Math.PI+.55,wantEye:true,held:'trap',height:.305,eyePitch:.115,
    raise:1,guard:0,prone:1,roll:0,swayX:0,swayY:0,swayZ:0,plant:trap};
  const step=()=>{
    sim.step();
    arm.poseTime=sim.world.time;
    trap.sample(arm);
    camera.position.set(unit.x,.305,unit.z);
    const pitch=trap.lower(camera.position,arm,unit,.115,1,.125);
    camera.rotation.set(-pitch,trap.yaw,0,'YXZ');
    camera.updateMatrixWorld();
  };
  try {
    assert.ok(unit.issue({type:'ability',id:'trap',target:{x:unit.x,z:unit.z+1.48}}));
    for(let i=0;i<110;i++) step();
    const entity=sim.world.interactables.find(o=>o.interactKind==='trap');
    entity.sprung=true;
    entity.jaw=1;
    entity.object3d.userData.setSprung(1);
    entity.trapHeading+=Math.PI;
    entity.object3d.getObjectByName('trap_body').rotation.y=entity.trapHeading;
    entity.syncTransform(1);
    assert.ok(unit.issue({type:'ability',id:'hand',target:entity}));
    let guided=0;
    for(let i=0;i<70;i++) {
      step();
      if (!trap.pick || !trap.carrying || trap.reel<.6 || trap.reel>.9) continue;
      const layer=stage.ground({camera,shoulder:arm},sim.world.scene);
      try {
        assert.ok(layer && Math.abs(part.guide.w)>.999);
        guided++;
        poseHand(rest,normal,position,shade,part.palms,1,part.guide,part.leaf);
        bvh.refit();
        part.weapon.traverseVisible(o=>{
          if (!o.isMesh) return;
          o.geometry.boundsTree??=new MeshBVH(o.geometry,{indirect:true});
          rel.copy(part.gloves.matrixWorld).invert().multiply(o.matrixWorld);
          assert.ok(!bvh.intersectsGeometry(o.geometry,rel),'crossed '+o.material.name);
        });
      } finally { if(layer) stage.stow(layer); }
    }
    assert.ok(guided>=3);
  } finally { stage.dispose(); }
});

test('A prone Sapper stows a closed trap beyond the near plane in either direction',async()=>{
  const part=await load(), stage=new FieldCarry({
    renderer:{domElement:{getBoundingClientRect:()=>({width:1280,height:720})}}
  });
  part.motion=new Group().add(part.weapon,part.gloves);
  stage.parts.set('trap',part);
  const hx=.56*16/9, hy=.56, near=.09/Math.hypot(hx,hy);
  const camera=new PerspectiveCamera(2*Math.atan(hy)*180/Math.PI,16/9,near,20);
  const unit={world:{time:0},role:'sapper',x:0,y:0,z:0}, scene=new Group();
  const plant={item:'trap',pose:new Group(),pick:true,bomb:{jaw:1},carrying:true,touch:0};
  const arm={unit,plant,eye:1,held:'trap',prone:1,guard:0,roll:0,swayX:0,swayY:0,swayZ:0};
  const {position,normal}=part.gloves.geometry.attributes;
  const rest=position.clone(), shade=position.clone(), v=new Vector3(), m=new Matrix4();
  try {
    for (const flip of [false,true]) for (const pitch of [-.65,.11,1.4]) {
      plant.flip=flip;
      arm.eyePitch=pitch;
      camera.position.set(0,.305,0);
      camera.rotation.set(-pitch,Math.PI,0,'YXZ');
      camera.updateMatrixWorld();
      for (let i=0;i<15;i++) {
        arm.raise=1-S(i,0,15);
        const layer=stage.ground({camera,shoulder:arm},scene);
        try {
          poseHand(rest,normal,position,shade,part.palms,1,part.guide,part.leaf);
          part.motion.traverseVisible(o=>{
            if (!o.isMesh) return;
            const p=o.geometry.attributes.position;
            m.multiplyMatrices(camera.matrixWorldInverse,o.matrixWorld);
            for (let j=0;j<p.count;j++) {
              v.fromBufferAttribute(p,j).applyMatrix4(m);
              if (Math.abs(v.x)<-hx*v.z && Math.abs(v.y)<-hy*v.z && -v.z<near)
                assert.fail('near plane crosses '+o.material.name+' at '+[flip,pitch,i]);
            }
          });
        } finally { stage.stow(layer); }
      }
    }
  } finally {stage.dispose();}
});

test('An interrupted trap handoff cannot equip a second copy during a switch to a charge',async()=>{
  const sim=makeSim({commandos:[{role:'sapper',x:11,z:7,inventory:{bearTrap:1,timeBomb:1}}]}, {brains:false});
  sim.world.events.on('ability:end',recordTrap);
  const unit=sim.cmd('sapper'), arm={unit,yaw:Math.PI,eye:1,wantEye:true,height:1.575,
    eyePitch:0,plant:new PlantGesture()};
  const camera=new PerspectiveCamera(2*Math.atan(.56)*180/Math.PI,16/9,.08,20);
  camera.position.set(11,1.575,7);
  camera.lookAt(11,1.575,10);
  camera.updateMatrixWorld();
  const view={camera,shoulder:arm};
  const stage=new FieldCarry({renderer:{domElement:{getBoundingClientRect:()=>({width:1280,height:720})}}});
  const part=await load();
  part.motion=new Group().add(part.weapon,part.gloves);
  stage.parts.set('trap',part);
  stage.parts.set('time_bomb',{motion:new Group()});
  const paint=()=>{
    arm.poseTime=sim.world.time;
    arm.plant.sample(arm);
    stage.update(view,1/60);
    if (arm.held!=='trap') return false;
    const work=stage.ground(view,sim.world.scene);
    try {return !!work?.weapon.visible;}
    finally {if (work) stage.stow(work);}
  };
  const order=(id,target=unit)=>assert.ok(unit.issue({type:'ability',id,target}));
  try {
    order('trap',{x:11,z:7.67});
    for (let i=0;i<58;i++) {sim.step();paint();}
    sim.step();
    assert.ok(paint());
    sim.step();
    const placed=sim.world.interactables.find(e=>e.interactKind==='trap');
    assert.ok(placed && !unit.has('bearTrap'));
    for (const pick of [false,true]) {
      if (pick) {
        order('hand',placed);
        for (let i=0;i<30;i++) {sim.step();assert.ok(!paint());}
      }
      order('timeBomb');
      for (let i=0;i<10;i++) {sim.step();assert.ok(!paint());}
      assert.equal(arm.held,'time_bomb');
      assert.ok(!placed.removed && !unit.has('bearTrap'));
      assert.ok(unit.cancelAction());
    }
  } finally {stage.dispose();}
});
