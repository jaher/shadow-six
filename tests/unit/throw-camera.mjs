import { Vector3 } from 'three';
import { Shoulder } from '../../src/engine/shoulder.js';
import { assert } from './lib.mjs';

// In shoulder mode the world skin owns the entire arm. Check the actual
// triangle bridges at its elbow and wrist, including the reduced meshes.
function checkLimb(mesh) {
  const {attributes,index}=mesh.geometry, joints=attributes.skinIndex;
  const regions=mesh.skeleton.bones.map(b=>['upperarm_r','lowerarm_r','hand_r'].indexOf(b.name));
  let elbow=false,wrist=false;
  for (let i=0;i<index.count;i+=3) {
    let bits=0;
    for (let j=0;j<3;j++) {
      const k=regions[joints.getX(index.getX(i+j))];
      if (k>=0) bits|=1<<k;
    }
    if ((bits&3)===3) elbow=true;
    if ((bits&6)===6) wrist=true;
    if (elbow && wrist) return;
  }
  assert.fail(mesh.name+' missing throwing-arm bridge');
}

function lenses(unit) {
  const cameras=[];
  for (const [width,height] of [[1280,720],[884,734]]) {
    for (const pitch of [.04,.14,.22,.36,.5,.65]) for (let i=0;i<36;i++) {
      const azimuth=i*Math.PI/18;
      const view={width,height,azimuth,elevation:.7,target:new Vector3(),
        distance:150,pxPerMeter:()=>80};
      const shoulder=new Shoulder(unit,view);
      shoulder.pitch=pitch;
      shoulder.frame(view,.55,{blockAt:()=>0});
      cameras.push(shoulder.camera);
    }
  }
  return cameras;
}

export function inspectThrow(u,h) {
  for (const name of ['LOD0','LOD1','LOD2']) checkLimb(h.parts[name]);
  const cameras=lenses(u), joints=['upperarm_r','lowerarm_r','hand_r'].map(name=>h.bones[name]);
  const pose=joints.map(()=>new Vector3()), length=[], point=new Vector3();
  return label=>{
    for (let i=0;i<joints.length;i++) {
      joints[i].getWorldPosition(pose[i]);
      if (i) {
        const span=pose[i].distanceTo(pose[i-1]);
        length[i]??=span;
        assert.ok(span>.10 && Math.abs(span-length[i])<.002,label+' disconnected arm '+span+' vs '+length[i]);
      }
      for (const camera of cameras) {
        point.copy(pose[i]).project(camera);
        assert.ok(Math.abs(point.x)<1 && Math.abs(point.y)<1 &&
          Math.abs(point.z)<1,label+' cut at '+joints[i].name+' '+point.toArray());
      }
    }
  };
}
