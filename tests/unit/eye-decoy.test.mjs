import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { Group, MathUtils, Matrix4, ShaderLib, Vector3 } from 'three';
import { MeshBVH } from '../../vendor/three-mesh-bvh/index.module.js';
import { GLTFLoader } from '../../src/engine/glb-gzip.js';
import { unpackAssembly } from '../../src/art/sight-bake.js';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { releaseEyePart } from '../../src/art/eye-props.js';
import { EyeActivator, prepareActivator, DECOY_PALM, decoyPose, decoyTransfer, prepareDecoy, recordDecoy } from '../../src/render/eye-decoy.js';
import { DecoyWaves, WAVE_CENTRE_H } from '../../src/render/decoy-waves.js';
import { ContactShadows } from '../../src/render/contact-shadows.js';
import { PlantGesture } from '../../src/render/eye-plant.js';
import { makeSim } from './abilsim.mjs';
import { gripShape } from './grip-shape.mjs';
import { test, assert, near } from './lib.mjs';

function scene() {
  const sim=makeSim({commandos:[{role:'greenberet',x:11,z:7,heading:.68,inventory:{decoy:1}}]}, {brains:false});
  sim.world.groundY=(x,z)=>.02*(x-10)+.035*(z-7);
  sim.world.events.on('ability:end',recordDecoy);
  const unit=sim.world.commandos[0];
  const order=(id,target=unit)=>assert.ok(unit.issue({type:'ability',id,target}));
  return {sim,unit,order};
}

async function bake(id='time_bomb') {
  const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(()=>({name:'geometry-only',loadTexture:()=>Promise.resolve(null)}));
  const data=readGlbArrayBuffer(new URL('../../assets/characters/weapons/eye-'+id+'.glb',import.meta.url));
  return unpackAssembly(await loader.parseAsync(data,''));
}

test('The timed radio handoff resolves coordinates once, even across skipped draws and cancellation',()=>{
  const {sim,unit,order}=scene();
  const predicted=new Group(), reached=new Group();
  order('decoyDrop');
  const abort=decoyTransfer(unit);
  sim.run(.6);
  assert.ok(unit.cancelAction());
  assert.equal(decoyTransfer(unit),null);
  order('decoyDrop');
  const drop=decoyTransfer(unit);
  decoyPose(predicted,unit);
  sim.run(47/60);
  assert.equal(decoyTransfer(unit),drop);
  assert.ok(!drop.passed && !unit.decoy);
  const release=sim.world.time;
  sim.step();
  const entity=unit.decoy;
  assert.ok(drop.passed && !abort.passed);
  assert.equal(drop.entity,entity);
  near(drop.at,release);
  entity.syncTransform(1);
  near(entity.object3d.position.distanceTo(predicted.position),0);
  near(entity.object3d.quaternion.angleTo(predicted.quaternion),0,1e-7);
  order('decoyToggle');
  assert.ok(entity.on && entity.pulses===1);
  order('hand',entity);
  const second=decoyTransfer(unit);
  sim.run(.4);
  assert.ok(unit.cancelAction());
  assert.ok(entity.on && !second.passed);
  order('hand',{x:entity.x,z:entity.z});
  const take=decoyTransfer(unit);
  assert.equal(take.entity,entity);
  sim.run(35/60);
  assert.ok(take.pick && !take.passed && entity.alive);
  sim.run(.25);
  assert.ok(take.passed && !second.passed && entity.removed && unit.has('decoy'));
  near(sim.world.time-take.at,15/60);
  decoyPose(reached,unit,take.entity);
  near(reached.position.distanceTo(predicted.position),0);
  near(reached.quaternion.angleTo(predicted.quaternion),0,1e-7);
});

test('The first beep is instant even while the empty palms are withdrawing',()=>{
  const {sim,unit,order}=scene();
  const arm={unit,eye:1,yaw:0,plant:new PlantGesture(),held:'decoy'};
  const key=new EyeActivator();
  order('decoyDrop');
  for (let t=0;t<48;t++) {sim.step(); arm.plant.sample(arm);}
  const radio=unit.decoy;
  assert.ok(arm.plant.passed && !arm.plant.carrying);
  order('decoyToggle');
  assert.equal(radio.pulses,1);
  let next=null;
  for(let i=0;i<20;i++) {
    next=key.sample(arm);
    if (next) break;
    assert.ok(arm.plant.visible);
    sim.step();
    arm.plant.sample(arm);
  }
  assert.equal(next,'decoy_activator');
  assert.ok(arm.plant.away>.65 && arm.plant.away<1,'hands must clear the radio first');
  const q=key.age;
  assert.equal(key.sample(arm),next);
  near(q,key.age);
  sim.run(.56);
  assert.equal(key.sample(arm),null);
  assert.ok(radio.on && radio.pulses===1);
});

test('Boot clearance at a wall cannot suspend the radio, either handoff, or the pulse',()=>{
  for (const [elev,top] of [[0,0],[3.5,.052]]) {
    const {sim,unit,order}=scene(), w=sim.world;
    w.grid.elevAt=()=>elev;
    w.groundY=()=>.24;
    w.lyingY=()=>.0002;
    w.drawGroundY=(x,z,point)=>point ? top : .24;
    const rest=elev+Math.max(.0002,top);
    const waves=new DecoyWaves();
    waves.attach(w);
    const pose=new Group();
    order('decoyDrop');
    decoyPose(pose,unit);
    near(pose.position.y,rest);
    sim.run(.82);
    const radio=unit.decoy;
    radio.syncTransform(.5);
    near(radio.object3d.position.y,rest);
    near(radio.y,0);
    order('decoyToggle');
    near(waves.slots[0].cy,rest+WAVE_CENTRE_H);
    decoyPose(pose,unit,radio);
    near(pose.position.y,rest);
    waves.dispose();
  }
});

test('A steep look down to retrieve the set eases to rest before ownership changes',()=>{
  const pose=new PlantGesture();
  pose.item='decoy';
  pose.record={};
  pose.pick=true;
  pose.angle=MathUtils.degToRad(35);
  pose.pose.position.set(0,0,.4);
  const arm={yaw:Math.PI-pose.angle,eye:1};
  let prev=-1.05;
  for (let i=0;i<=36;i++) {
    pose.poseAt(i/36,0);
    const a=pose.lower(new Vector3(),arm,new Vector3(),-1.05,1,.62);
    assert.ok(a>=prev && a-prev<.086,'fast dip at frame '+i);
    prev=a;
  }
  near(pose.bend,1);
  near(prev,pose.workPitch);
  near(pose.touch,1);
});

test('Same surface shadow is received before and after the handoff and sits on the bank',()=>{
  const {sim,unit,order}=scene();
  order('decoyDrop');
  sim.run(.82);
  const set=unit.decoy.object3d;
  set.traverse(o=>{ if(o.isMesh) assert.ok(o.receiveShadow); });
  unit.decoy.syncTransform(1);
  const pads=new ContactShadows(), m=new Matrix4();
  const groundY=sim.world.groundY;
  const surface={groundY,drawGroundY:(x,z)=>groundY(x,z)+.014};
  pads._radio(surface,set.position,set.quaternion,1);
  assert.equal(pads.count,3);
  for (let i=0;i<pads.count;i++) {
    pads.getMatrixAt(i,m);
    for (const x of [-.5,.5]) for (const z of [-.5,.5]) {
      const p=new Vector3(x,0,z).applyMatrix4(m);
      near(p.y-surface.drawGroundY(p.x,p.z),.011,1e-5);
    }
  }
  pads._radio({groundY:x=>x<set.position.x?0:1},set.position,set.quaternion,1);
  assert.equal(pads.count,3,'no shadow sticking out over a ledge');
  pads.geometry.dispose();
  pads.material.dispose();
  pads.dispose();
});

test('A rapid recovery and replant keep the view on the radio throughout both reversals',()=>{
  for (const lag of [0,2,9,21]) {
    const {sim,unit,order}=scene();
    const plant=new PlantGesture(), arm={unit,eye:1,yaw:0,plant,held:'decoy'};
    const tick=()=>{sim.step();plant.sample(arm);};
    order('decoyDrop');
    for(let i=0;i<48+lag;i++) tick();
    const radio=unit.decoy;
    for (const [verb,frames] of [['hand',36],['decoyDrop',48]]) {
      const bend=plant.bend, open=plant.open, contact=plant.touch;
      order(verb,verb==='hand' ? radio : unit);
      tick();
      assert.ok(Math.abs(plant.bend-bend)<.1,'view jumped on '+verb+' after '+lag+' ticks');
      if (lag<8) assert.ok(Math.abs(plant.open-open)<.09 && Math.abs(plant.touch-contact)<.1,
         'grip jumped on '+verb+' after '+lag+' ticks');
      for(let i=1;i<frames+lag;i++) tick();
    }
    assert.ok(radio.removed && unit.decoy!==radio && plant.passed && !plant.carrying);
  }
});

// Before the palm starts to roll (open=.61), only the elbow is hinged.
// The original square radio clips these fingers at open=.56. Moving
// the hands sooner also loses support under the new rounded corner.
function corners(shader,box,position,bvh,I) {
  assert.ok(shader.vertexShader.includes('float edge = 1.5707963*smoothstep(.52,.63,settle.y)'));
  assert.ok(shader.vertexShader.includes('float pitch = (.88*settle.x'));
  const hold=position.clone();
  const ease=MathUtils.smoothstep;
  for (const open of [.53,.56,.57,.58,.59,.61]) {
    const angle=1.5707963*ease(open,.52,.63);
    const x=57+13*Math.sin(angle);
    const y=14*(1-Math.cos(angle));
    for(let i=0;i<hold.count;i++) {
      const u=hold.getX(i),v=hold.getY(i)+40,w=hold.getZ(i)+93;
      const arm=.39*(Math.abs(u)+48-116)-.37*v-.84*w;
      const a=.88*ease(arm,-28,45),s=Math.sin(a),c=Math.cos(a);
      position.setXYZ(i,u+Math.sign(u)*x,c*v-s*w-40+y,s*v+c*w-93-23);
    }
    bvh.refit();
    assert.ok(!bvh.intersectsGeometry(box,I),'radio corner in fingers at open='+open);
    assert.ok(bvh.closestPointToGeometry(box,I,{},{},0,1.6),'unsupported radio at open='+open);
  }
  position.copyArray(hold.array);
  bvh.refit();
}

test('The radio uses both bare wrists, remains in the palms and retains shared world resources',async()=>{
  const {hands,gun,landmarks}=await bake();
  const part={};
  prepareDecoy(part,hands,gun,landmarks);
  const {gloves,weapon,palms}=part;
  const radio=weapon.getObjectByName('decoy');
  let jewel=0,shared=0;
  radio.getObjectByName('decoy_lamp').material.addEventListener('dispose',()=>++jewel);
  radio.getObjectByName('decoy_case').geometry.addEventListener('dispose',()=>++shared);
  try {
    radio.traverse(o=>{ if (o.isMesh) assert.ok(o.castShadow && o.receiveShadow); });
    assert.ok(radio.position.equals(DECOY_PALM));
    assert.ok(!palms.length());
    const shader={uniforms:{},vertexShader:ShaderLib.standard.vertexShader,
      fragmentShader:ShaderLib.standard.fragmentShader};
    gloves.material.onBeforeCompile(shader);
    assert.equal(shader.uniforms.settle.value,palms);
    assert.ok(shader.vertexShader.includes('57.*slide') && shader.vertexShader.includes('.52,.63,settle.y'));
    const {cloth,position,normal}=hands.attributes;
    gripShape('both radio wrists',hands.index.array,position,cloth,normal);
    const skin=position.count-2*63*40;
    for(let i=skin;i<position.count;i++) assert.ok(cloth.getW(i)>.035 && cloth.getW(i)<.08);
    for(let j=0;j<2;j++) {
      const start=skin+j*63*40, edge=hands.index.count-(position.count-start)*6;
      for(let k=0;k<40;k++) {
        const a=new Vector3().fromBufferAttribute(position,start+k);
        const b=new Vector3().fromBufferAttribute(position,hands.index.getX(edge+6*k+1));
        assert.ok(a.distanceTo(b)<10,'forearm seam');
      }
    }
    // At full grip the palm shader shifts each arm, with no wrist turn.
    for(let i=0;i<position.count;i++) {
      const x=position.getX(i);
      position.setX(i,x-48*Math.sign(x));
    }
    const bvh=new MeshBVH(hands,{indirect:true}), I=new Matrix4();
    const nearest=[Infinity,Infinity],v=new Vector3();
    for(const flip of [0,Math.PI]) {
      radio.rotation.y=flip;
      radio.updateMatrixWorld();
      radio.traverse(mesh=>{
        if (!mesh.isMesh) return;
        const g=mesh.geometry.clone().applyMatrix4(mesh.matrixWorld).scale(1000,1000,1000);
        g.boundsTree=new MeshBVH(g);
        assert.ok(!bvh.intersectsGeometry(g,I),'radio crosses '+mesh.name);
        if (mesh.name==='decoy_case') {
          corners(shader,g,position,bvh,I);
          for(let j=0;j<skin;j++) {
            v.fromBufferAttribute(position,j);
            const h=g.boundsTree.closestPointToPoint(v,{},0,2);
            if(h) nearest[+(v.x>0)]=Math.min(nearest[+(v.x>0)],h.distance);
          }
        }
        g.dispose();
      });
    }
    assert.ok(nearest.every(d=>d<1 && d>.1),'palm support '+nearest);
  } finally {
    releaseEyePart(gloves);
    releaseEyePart(weapon);
  }
  assert.equal(jewel,1);
  assert.equal(shared,0);
});

for(const sapper of [false,true]) {
  const item=sapper ? 'detonator' : 'decoy_activator';
  test('Instant '+item+' follows the accepted order, hand and event clock',async()=>{
    const role=sapper ? 'sapper' : 'greenberet';
    const inventory=sapper ? {remoteBomb:1,detonator:1} : {decoy:1};
    const sim=makeSim({commandos:[{role,x:11,z:12,heading:.43,inventory}]},{brains:false});
    sim.world.events.on('ability:end',recordDecoy);
    const unit=sim.world.commandos[0], arm={unit,eye:1,held:item};
    const action=new EyeActivator();
    const use=id=>unit.issue({type:'ability',id,target:unit});
    const trigger=sapper ? 'detonate' : 'decoyToggle';
    assert.ok(!use(trigger));
    assert.equal(action.sample(arm),null);
    assert.ok(use(sapper ? 'remoteBomb' : 'decoyDrop'));
    sim.run(1.1);
    assert.ok(unit.has(sapper ? 'detonator' : 'decoyActivator'));
    if (sapper) unit.setPosition(32,30);
    const {hands,gun,landmarks}=await bake('cig_pack');
    const part={motion:new Group()};
    prepareActivator(part,hands,gun,landmarks,item);
    const {weapon,gloves,key}=part;
    const {position,normal,cloth}=hands.attributes;
    assert.equal(cloth.getW(position.count-1)<.08,!sapper);
    const target=hands.morphAttributes, base=position.clone(),normals=normal.clone();
    const bvh=new MeshBVH(hands,{indirect:true});
    const id=new Matrix4();
    function paint(check=false) {
      assert.equal(action.sample(arm),item);
      action.seat(arm,part);
      const q=gloves.morphTargetInfluences[0];
      try {
        near(key.rotation.x,-.35+.7*q);
        if (check) {
          for (let j=0;j<position.array.length;j++) {
            position.array[j]=base.array[j]+(target.position[0].array[j]-base.array[j])*q;
            normal.array[j]=normals.array[j]+(target.normal[0].array[j]-normals.array[j])*q;
          }
          gripShape(item,hands.index.array,position,cloth,normal,1,true);
          bvh.refit();
          weapon.updateMatrixWorld();
          for(const mesh of weapon.children) {
            const g=mesh.geometry.clone().applyMatrix4(mesh.matrixWorld).scale(1000,1000,1000);
            g.boundsTree=new MeshBVH(g);
            assert.ok(!bvh.intersectsGeometry(g,id),mesh.name+' inside fingers');
            if (mesh===key) {
              const touch=bvh.closestPointToGeometry(g,id,{},{},0,1);
              assert.ok(touch && touch.distance>.1,'thumb lost switch at '+q);
              // The painted thumb plate on this bake ends at x=13.2 mm.
              // Test the actual closest triangle, including the T lever.
              assert.ok(touch.point.x>13.5,'rocker bears on the thumbnail at '+q);
            }
            g.dispose();
          }
        }
        return q;
      } finally {
        action.restore(part);
        assert.ok(!part.motion.position.length() && !gloves.morphTargetInfluences[0]);
      }
    }
    try {
      assert.ok(use(trigger));
      assert.equal(sim.count(sapper ? 'bomb:detonate' : 'device'),1);
      near(paint(true),0);
      sim.run(7/60);
      const q=paint(true);
      assert.ok(q>0 && q<1);
      near(paint(),q);
      sim.run(2/60);
      assert.ok(paint(true)>q);
      sim.run(2/60);
      near(paint(true),1);
      assert.equal(sim.count('bomb:exploded'),0);
      sim.step();
      if (sapper) assert.equal(sim.count('bomb:exploded'),1);
      else {
        assert.ok(unit.decoy.on && unit.decoy.pulses===1);
        assert.ok(use(trigger));
        assert.ok(!unit.decoy.on);
        near(paint(),1);
      }
      sim.run(.23);
      near(paint(),0);
      sim.run(.31);
      assert.equal(action.sample(arm),null);
      if (!sapper) {
        assert.ok(use(trigger));
        assert.equal(action.sample(arm),item);
        assert.ok(unit.issue({type:'ability',id:'hand',target:unit.decoy}));
        assert.equal(action.sample(arm),null);
        assert.ok(unit.cancelAction());
        assert.equal(action.sample(arm),null,'a cancelled pickup cannot replay the switch');
      }
    } finally {
      releaseEyePart(gloves);
      releaseEyePart(weapon);
    }
  });
}
