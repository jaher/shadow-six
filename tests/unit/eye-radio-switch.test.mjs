import { Group, PerspectiveCamera } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from '../../src/engine/glb-gzip.js';
import { FieldCarry } from '../../src/render/field-eye.js';
import { PlantGesture } from '../../src/render/eye-plant.js';
import { prepareDecoy, recordDecoy } from '../../src/render/eye-decoy.js';
import { Commando } from '../../src/entities/commando.js';
import { unpackAssembly } from '../../src/art/sight-bake.js';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { makeSim } from './abilsim.mjs';
import { test, assert } from './lib.mjs';

test('Controls only link for the equipped role on eye entry, with the mission environment',async()=>{
  const calls=[], queue=[], env={}, root=new Group(), arm={unit:{}};
  root.environment=env;
  const shot=new PerspectiveCamera();
  const stage=new FieldCarry({renderer:{
    compile(m,c,s){calls.push([m.name,c,s.environment]);}, getRenderTarget:()=>null
  },scene:root});
  stage.host=arm;
  stage.prepare=(_item,fit)=>{
    const motion=new Group();
    motion.name=fit;
    queue.push(fit);
    stage.parts.set(fit,{loading:Promise.resolve(),motion});
  };
  const prime=(role,...inventory)=>{
    arm.unit={role,inventory,has:k=>inventory.includes(k)};
    stage.primeControl(arm,shot);
  };
  prime('greenberet','decoy');
  prime('sapper','remoteBomb');
  arm.wantEye=true;
  prime('spy','decoy');
  prime('sapper','timeBomb');
  prime('greenberet','pistol');
  assert.deepEqual(queue,[]);
  prime('greenberet','decoy');
  prime('greenberet','decoyActivator');
  prime('sapper','remoteBomb');
  prime('sapper','detonator');
  assert.deepEqual(queue,['decoy-bare','decoy_activator-bare','detonator']);
  await Promise.resolve();
  assert.deepEqual(calls.map(([k])=>k),queue);
  for (const [,camera,environment] of calls) {
    assert.equal(camera,shot);
    assert.equal(environment,env);
  }
  stage.parts.clear();
  stage.dispose();
});

// Sample the actual world draw while a new timed command takes the place
// of a completed release or an interrupted recovery. The device on the
// ground has a single owner even if the handoff tick was never painted.
test('The planted decoy stays out of the hand during a switch to a stone',async()=>{
  const sim=makeSim({campaign:'BCD'},{brains:false});
  const unit=sim.world.add(new Commando({role:'greenberet',campaign:'BCD',
    x:11,z:7,heading:0,inventory:{decoy:1,stones:3}}));
  sim.world.events.on('ability:end',recordDecoy);
  const arm={unit,wantEye:true,eye:1,plant:new PlantGesture(),yaw:-Math.PI/2,height:1.56,eyePitch:0};
  const camera=new PerspectiveCamera(2*Math.atan(.56)*180/Math.PI,16/9,.04,80);
  camera.position.set(11,1.56,7);
  camera.lookAt(20,1.56,7);
  camera.updateMatrixWorld();
  const view={shoulder:arm,camera};
  const stage=new FieldCarry({renderer:{domElement:{getBoundingClientRect:()=>({width:1280,height:720})}}});
  const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(()=>({name:'geometry-only',loadTexture:()=>Promise.resolve(null)}));
  const bytes=readGlbArrayBuffer('assets/characters/weapons/eye-time_bomb.glb');
  const {hands,gun,landmarks}=unpackAssembly(await loader.parseAsync(bytes,''));
  const part={};
  prepareDecoy(part,hands,gun,landmarks);
  part.motion=new Group().add(part.gloves,part.weapon);
  stage.parts.set('decoy-bare',part);
  stage.parts.set('stone-bare',{motion:new Group()});
  const order=(id,target=unit)=>assert.ok(unit.issue({type:'ability',id,target}));
  const paint=()=>{
    arm.poseTime=sim.world.time;
    arm.plant.sample(arm);
    stage.update(view,1/60);
    const work=stage.ground(view,sim.world.scene);
    if (!work) return false;
    try { return !!(work.motion.visible && work.weapon.visible); }
    finally { stage.stow(work); }
  };
  try {
    order('decoyDrop');
    for (let i=0;i<46;i++) {sim.step();paint();}
    sim.step();
    assert.ok(paint(),'a radio was carried to the mark');
    sim.step();
    const radio=unit.decoy;
    assert.ok(radio && !radio.removed);
    for (const pick of [false,true]) {
      if (pick) {
        order('hand',radio);
        for(let i=0;i<33;i++) {sim.step();assert.ok(!paint());}
        assert.equal(arm.held,'decoy');
      }
      order('stone',{x:15,z:7});
      for(let i=0;i<10;i++) {
        sim.step();
        assert.ok(!paint(),'the planted radio reappeared during '+(pick?'pickup':'release'));
        assert.ok(!radio.removed && !unit.has('decoy'));
      }
      assert.equal(arm.held,'stone');
      assert.ok(unit.cancelAction());
    }
  } finally { stage.dispose(); }
});
