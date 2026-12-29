import { Color, Group, MathUtils, PerspectiveCamera, Vector3 } from 'three';
import { FieldCarry } from '../../src/render/field-eye.js';
import { PlantGesture } from '../../src/render/eye-plant.js';
import { DECOY_PALM } from '../../src/render/eye-decoy.js';
import { makeDecoy } from '../../src/art/decoy.js';
import { test, assert } from './lib.mjs';

// Project the actual receiver through the world stage. The glove is only
// a tint target. Aerial vertices behind a screen edge cannot cut the view.
test('A prone Green Beret brings the decoy past the lens without crossing it',()=>{
  const stage=new FieldCarry({renderer:{domElement:{getBoundingClientRect:()=>({width:1280,height:720})}}});
  const unit={role:'greenberet',world:{time:0},x:0,y:0,z:0};
  const plant=new PlantGesture(), world=new Group();
  const arm={eye:1,held:'decoy',unit,plant,prone:1,swayX:0,swayY:0,swayZ:0,roll:0};
  const radio=makeDecoy(), weapon=new Group().add(radio), gloves=new Group();
  radio.position.copy(DECOY_PALM);
  gloves.material={userData:{serge:new Color()}};
  stage.parts.set('decoy-bare',{weapon,gloves,motion:new Group().add(weapon,gloves),palms:new Vector3()});
  const hy=.56,hx=hy*16/9,near=.09/Math.hypot(hx,hy);
  const camera=new PerspectiveCamera(MathUtils.radToDeg(2*Math.atan(hy)),16/9,near,20);
  const v=new Vector3();
  plant.record={};
  plant.item='decoy';
  plant.pose.position.set(0,0,.4);
  try {
    // Confined M03 starting clearance, then an open steep look in E04.
    for(const [room,guard,look,yaw] of [[.125,1,.115,0],[.68,0,1.45,-90],[.68,0,1.13,45]]) {
      arm.yaw=Math.PI+MathUtils.degToRad(yaw);
      plant.angle=Math.PI-arm.yaw;
      arm.eyePitch=look;
      arm.guard=guard;
      for(let i=0;i<22;i++){
        unit.world.time=.1+(7+i)/60;
        arm.raise=MathUtils.smoothstep((i+1)/60,0,.204);
        plant.poseAt((7+i)/48,0);
        camera.position.set(-room*Math.sin(arm.yaw),.305,-room*Math.cos(arm.yaw));
        const a=plant.lower(camera.position,arm,unit,look,1,Math.min(room,.62));
        camera.lookAt(v.set(Math.sin(plant.yaw)*Math.cos(a),Math.sin(a),Math.cos(plant.yaw)*Math.cos(a)).negate().add(camera.position));
        camera.updateMatrixWorld();
        const part=stage.ground({camera,shoulder:arm},world);
        try {
          radio.traverse(m=>{
            if (!m.isMesh) return;
            const p=m.geometry.attributes.position;
            for(let j=0;j<p.count;j++){
              v.fromBufferAttribute(p,j).applyMatrix4(m.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
              if (Math.abs(v.x)<-hx*v.z && Math.abs(v.y)<-hy*v.z && -v.z<near)
                assert.fail('near plane crosses '+m.name+' at '+[room,look,yaw,i]);
            }
          });
        } finally { stage.stow(part); }
      }
    }
  } finally {
    radio.getObjectByName('decoy_lamp').material.dispose();
    stage.dispose();
  }
});
