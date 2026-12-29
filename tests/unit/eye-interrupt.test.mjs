import { Group, PerspectiveCamera } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from '../../src/engine/glb-gzip.js';
import { FieldCarry } from '../../src/render/field-eye.js';
import { displaySightHands } from '../../src/art/sight-hands.js';
import { unpackAssembly } from '../../src/art/sight-bake.js';
import { sightRifle } from '../../src/art/field-arms.js';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { makeSim } from './abilsim.mjs';
import { test, assert } from './lib.mjs';

const dt=1/60;

// Final draw all the way to the renderer boundary. Inspect what the painter
// actually sees, before it restores the borrowed hands for the next pane.
test('A spent grenade stays gone while the outgoing empty hand yields to the pistol',async()=>{
  const sim=makeSim({commandos:[{role:'sapper',x:11,z:7,heading:0,
    inventory:{pistol:1,grenade:1}}]},{brains:false});
  const u=sim.cmd('sapper');
  const arm={unit:u,wantEye:true,eye:1,yaw:-Math.PI/2,height:1.56,eyePitch:0};
  const camera=new PerspectiveCamera(2*Math.atan(.56)*180/Math.PI,16/9,.04,80);
  camera.position.set(11,1.56,7);
  camera.lookAt(20,1.56,7);
  camera.updateMatrixWorld();
  const view={shoulder:arm,camera};
  const stage=new FieldCarry({renderer:{domElement:{getBoundingClientRect:()=>({width:1280,height:720})}}});
  const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(()=>({name:'geometry-only',loadTexture:()=>Promise.resolve(null)}));
  const bytes=readGlbArrayBuffer('assets/characters/weapons/eye-mills_bomb.glb');
  const {hands,gun,landmarks}=unpackAssembly(await loader.parseAsync(bytes,''));
  const gloves=displaySightHands(null,hands,landmarks);
  gloves.scale.setScalar(.001);
  const weapon=sightRifle(gun,'mills_bomb');
  const motion=new Group().add(gloves,weapon);
  stage.parts.set('mills_bomb',{gloves,weapon,motion});
  // The next sidearm has finished loading. There is no need to draw it.
  stage.parts.set('walther_p38',{motion:new Group()});
  stage.parts.set('colt1911',{motion:new Group()});
  const rest=hands.attributes.position.array.slice();
  let closed=0, joined=0, dropping=0, open=0, released=false;
  stage.paint=()=>{
    assert.ok(motion.visible);
    if (!released) {
      ++closed;
      assert.ok(weapon.visible);
    } else if (stage.throwing.bridge) {
      ++joined;
      assert.ok(weapon.visible);
    } else {
      ++open;
      assert.ok(!weapon.visible, 'the spent grenade returned');
      if (arm.raise<1) ++dropping;
    }
  };
  try {
    assert.ok(u.issue({type:'ability',id:'grenade',target:{x:20,z:7}}));
    for (let i=0;i<99;++i) {
      for (const p of sim.world.projectiles) p.savePrev();
      sim.step();
      for (const p of sim.world.projectiles) p.syncTransform(1);
      arm.poseTime=sim.world.time;
      stage.update(view,dt);
      if (arm.held!=='mills_bomb') continue;
      released ||= !u.has('grenade');
      const obj=sim.world.projectiles[0]?.object3d;
      const before=obj?.visible;
      stage.throwing.mask(arm);
      try {
        if (stage.throwing.bridge) assert.ok(!obj.visible);
      } finally { stage.throwing.unmask(); }
      assert.equal(obj?.visible,before);
      stage.draw(view);
      assert.ok(!motion.visible);
      assert.ok(weapon.visible);
      assert.deepEqual(hands.attributes.position.array,rest);
    }
    assert.ok(closed>20 && joined && open>8 && dropping>=4,JSON.stringify({closed,joined,open,dropping}));
    assert.ok(['walther_p38','colt1911'].includes(arm.held));
  } finally { stage.dispose(); }
});
