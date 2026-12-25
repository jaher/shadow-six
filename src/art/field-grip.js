// Aim poses in the frame of the visual weapon, defined by knuckle landmarks
// in mm. The off hand either cups the firing hand or wraps the fore-end.
// These poses feed only the near vertex shader, never the gameplay skeleton.
import * as THREE from 'three';

const vec = (...p)=>new THREE.Vector3(...p);
const fingers=['index','middle','ring','pinky','thumb'];
const size = { sniper:'no4_sniper', marine:'harpoon_gun', marine_diver:'harpoon_gun',
  spy_disguise:'walther_p38', driver:'thompson', driver_burns:'thompson', greenberet:'colt1911', sapper:'walther_p38', spy:'walther_p38' };

function grasp(side,name) {
  const thompson=name==='thompson', rifle=name==='no4_sniper', harpoon=name==='harpoon_gun';
  if (side==='l' && (rifle || harpoon)) {
    const z=rifle ? 339 : 305;
    const digit=(dz,y)=>[[-18,y,z+dz],[-31,y+25,z+dz-3],[-30,y+52,z+dz-1],[-17,y+68,z+dz+3]];
    return {
      wrist:vec(48,-47,z-77),
      paths:[digit(35,-32),digit(11,-34),digit(-11,-33),digit(-33,-32),
        [[32,-23,z-53],[29,5,z-45],[28,27,z-29],[19,33,z+3]]],
    };
  }
  if (side==='l' && thompson) {
    const digit=(y,z)=>[[22,y,z],[5,y-4,z+22],[-20,y-4,z+16],[-27,y-2,z-7]];
    return {wrist:vec(41,-77,156),paths:[digit(-26,261),digit(-47,263),digit(-68,265),digit(-85,268),
      [[29,-52,182],[19,-30,191],[-13,-27,194],[-31,-26,214]]]};
  }
  if (side==='l') {
    const digit=(y,z)=>[[32,y,z],[13,y-3,z+25],[-14,y,z+22],[-31,y+2,z+6]];
    return {wrist:vec(47,-69,-103),paths:[digit(-36,32),digit(-56,25),digit(-76,15),digit(-93,4),
      [[52,-47,-62],[48,-25,-42],[42,-11,-10],[34,-15,22]]]};
  }
  if (rifle) {
    const digit=(z,y)=>[[-28,y,z],[-15,y-22,z+13],[10,y-22,z+17],[24,y-9,z+8]];
    return {wrist:vec(-47,5,-89),paths:[
      [[-29,-18,0],[-25,-31,24],[-10,-33,30],[7,-36,18]],
      digit(-25,-25),digit(-46,-31),digit(-66,-39),
      [[-24,17,-67],[5,16,-49],[26,13,-35],[30,-13,-21]]]};
  }
  const digit=(y,z)=>[[-23,y,z],[7,y-3,z+14],[26,y,z+3],[26,y+3,z-22]];
  return {wrist:vec(-23,-28,-82),paths:[
    [[-28,-6,28],[-23,-7,55],[-10,-7,67],[6,-10,55]],
    digit(-32,21),digit(-53,15),digit(-74,7),
    [[-12,-2,-45],[16,-3,-34],[29,-3,-5],[30,-10,28]]]};
}

// Build a second small matrix palette once. Fit rotations in the palm frame
// to keep the nail on the back of each finger even as it curls around the grip.
function palette(sk,name) {
  const data=new Float32Array(16*sk.bones.length);
  const index=new Map(sk.bones.map((b,i)=>[b.name,i]));
  const point=i=>vec().setFromMatrixPosition(sk.boneInverses[i].clone().invert()).multiplyScalar(1000);
  const axis=(base,index,middle,pinky)=>{
    const f=middle.clone().sub(base).normalize();
    const n=f.clone().cross(index.clone().sub(pinky)).normalize();
    return new THREE.Matrix4().makeBasis(f,n,f.clone().cross(n));
  };
  for (const side of ['l','r']) {
    const hand=index.get('hand_'+side), arm=index.get('lowerarm_'+side);
    const bones=fingers.map(n=>['01','02','03','04_leaf'].map(k=>index.get(n+'_'+k+'_'+side)));
    if (hand==null || arm==null || bones.some(f=>f.includes(undefined))) return null;
    const from=bones.map(f=>f.map(point)), base=point(hand);
    const {wrist,paths}=grasp(side,name);
    const to=paths.map(f=>f.map(p=>vec(...p)));
    const pose=(p,g)=>axis(p,g[0][0],g[1][0],g[3][0]);
    const palm=pose(wrist,to).multiply(pose(base,from).transpose());
    const write=(bone,m,a,b)=>{
      const shift=b.clone().sub(a.clone().applyMatrix4(m));
      m.clone().setPosition(shift.multiplyScalar(.001)).toArray(data,bone*16);
    };
    write(hand,palm,base,wrist);
    write(arm,palm,base,wrist);
    for (let i=0;i<5;i++) {
      let previous=palm;
      for (let j=0;j<3;j++) {
        const d=from[i][j+1].clone().sub(from[i][j]).transformDirection(previous);
        const n=to[i][j+1].clone().sub(to[i][j]).normalize();
        const q=new THREE.Quaternion().setFromUnitVectors(d,n);
        const m=new THREE.Matrix4().makeRotationFromQuaternion(q).multiply(previous);
        write(bones[i][j],m,from[i][j],to[i][j]);
        previous=m;
      }
      write(bones[i][3],previous,from[i][3],to[i][3]);
    }
  }
  const t=new THREE.DataTexture(data,4,sk.bones.length,THREE.RGBAFormat,THREE.FloatType);
  t.name='Hand pose '+name;
  t.needsUpdate=true;
  return t;
}

const poseHeader=/* glsl */ `
  uniform sampler2D holdPalette;
  uniform mat4 aligned[2];
  uniform vec4 turn[2], forearmTurn[2];
  uniform vec3 pivot[2], target[2];
  // Interpolate in the frame of the palm. A matrix lerp in world space
  // collapses the hand to a sheet as the wrist rolls over to take the stock.
  mat4 roll(int side,vec4 rotation,float amount,float shift) {
    vec4 q=normalize(mix(vec4(0.,0.,0.,1.),rotation,amount));
    vec3 u=q.xyz;
    mat3 skew=mat3(0.,u.z,-u.y,-u.z,0.,u.x,u.y,-u.x,0.);
    mat3 r=mat3(1.)+2.*skew*(skew+q.w*mat3(1.));
    mat4 m=mat4(r);
    m[3].xyz=mix(pivot[side],target[side],shift)-r*pivot[side];
    return m;
  }
  uniform vec2 gripWeight;
  void closeHand(inout mat4 m, float bone, float f, int side, mat4 handPose, mat4 armPose) {
    int i=int(bone);
    mat4 dst=mat4(texelFetch(holdPalette,ivec2(0,i),0),texelFetch(holdPalette,ivec2(1,i),0),
                  texelFetch(holdPalette,ivec2(2,i),0),texelFetch(holdPalette,ivec2(3,i),0));
    if (dst[3].w>0.) {
      float lower=side==0 ? limbBones.y : limbBones.w;
      if (bone==lower) m=armPose*m;
      else m=handPose*(m*(1.-f)+aligned[side]*dst*f);
    }
  }
`;

export function fitGrip(mat,mesh,h,id) {
  const kind=size[id];
  if (!kind) return null;
  const texture=palette(mesh.skeleton,kind);
  if (!texture) return null;
  mat.addEventListener('dispose',()=>texture.dispose());
  const gripWeight={value:new THREE.Vector2()};
  const sk=mesh.skeleton;
  const hands=['r','l'].map(side=>sk.bones.findIndex(b=>b.name==='hand_'+side));
  const arms=['r','l'].map(side=>sk.bones.findIndex(b=>b.name==='lowerarm_'+side));
  const forearmTurn=[new THREE.Quaternion(),new THREE.Quaternion()];
  const armBasis=new THREE.Matrix4();
  const offset=hands.map(i=>new THREE.Matrix4().fromArray(texture.image.data,i*16).invert());
  const aligned=[new THREE.Matrix4(),new THREE.Matrix4()],turn=[new THREE.Quaternion(),new THREE.Quaternion()];
  const pivot=[vec(),vec()],target=[vec(),vec()];
  const from=new THREE.Quaternion(), to=new THREE.Quaternion(), rotation=new THREE.Matrix4();
  const aiming=/^(aim|aim_up|aim_down|pistol_idle|shoot|rifle_shoot|kneel_shoot)$/;
  const prone=/^prone_(aim|shoot|shoot_smg)$/;
  const long=kind==='thompson'||kind==='no4_sniper'||kind==='harpoon_gun';
  mat.onBeforeRender=()=>{
    const w=h.weapon;
    const clip=h._clipName||h.animClip||'';
    gripWeight.value.set(0,0);
    if (!w?.visible || w.name!=='weapon_'+kind) return;
    if (long && h.aimW!=null && !prone.test(clip)) {
      // The long-gun rig eases the weapon back onto its sling even
      // after the new clip starts. Release it before it leaves the hands.
      gripWeight.value.setScalar(THREE.MathUtils.smoothstep(h.aimW,.56,1));
    } else if (aiming.test(clip)||prone.test(clip)) {
      const c=h._clipAct ? null : h.clip?.(clip);
      const active=h._clipAct || (c && h.mixer?.existingAction(c));
      const f=active?.getEffectiveWeight() ?? 1;
      gripWeight.value.set(f,clip==='pistol_idle' ? 0 : f);
    } else if (!long && w.parent===sk.bones[hands[0]] && /^(idle|walk|run)$/.test(clip)) {
      gripWeight.value.x=1;
    }
    for (let i=0;i<2;i++) {
      if (!gripWeight.value.getComponent(i)) continue;
      const j=hands[i], bone=sk.bones[j];
      // Express the grip relative to the animated wrist in the unmodified
      // skeleton. Only the near colour pass receives the two displacements.
      const a=aligned[i].multiplyMatrices(bone.matrixWorld,sk.boneInverses[j]).multiply(offset[i]);
      pivot[i].setFromMatrixPosition(bone.matrixWorld);
      target[i].copy(pivot[i]).applyMatrix4(rotation.copy(a).invert()).applyMatrix4(w.matrixWorld);
      from.setFromRotationMatrix(rotation.extractRotation(a));
      to.setFromRotationMatrix(rotation.extractRotation(w.matrixWorld));
      const q=turn[i].multiplyQuaternions(to,from.invert());
      if (q.w<0) q.set(-q.x,-q.y,-q.z,-q.w);
      // A pronated wrist can turn through almost 180 degrees relative to
      // the sleeve. Roll along the forearm instead of collapsing its radius.
      const k=arms[i];
      armBasis.multiplyMatrices(sk.bones[k].matrixWorld,sk.boneInverses[k]).multiply(offset[i]);
      from.setFromRotationMatrix(rotation.extractRotation(armBasis));
      const r=forearmTurn[i].multiplyQuaternions(to,from.invert());
      if (r.w<0) r.set(-r.x,-r.y,-r.z,-r.w);
    }
  };
  return sh=>{
    sh.uniforms.holdPalette={value:texture};
    for (const [name,value] of Object.entries({aligned,pivot,target,turn,forearmTurn})) sh.uniforms[name]={value};
    sh.uniforms.gripWeight=gripWeight;
    sh.vertexShader=sh.vertexShader.replace('void main()',poseHeader+'\nvoid main()').replace('#include <skinbase_vertex>',`
      #include <skinbase_vertex>
      int side=position.x<0. ? 0 : 1;
      float grasp=gripWeight[side];
      if (grasp>.001 && abs(position.x)>.32) {
        vec3 fromWrist=vec3(abs(position.x),position.yz)*1000.-wristRoot;
        float along=dot(fromWrist,normalize(wristRoot-elbowRoot));
        float f=smoothstep(-229.,-3.,along);
        if (f>0.) {
          float shift=grasp*f;
          mat4 pose=roll(side,turn[side],grasp,shift);
          mat4 twist=roll(side,forearmTurn[side],grasp*smoothstep(-175.,26.,along),shift);
          closeHand(boneMatX,skinIndex.x,grasp,side,pose,twist);
          closeHand(boneMatY,skinIndex.y,grasp,side,pose,twist);
          closeHand(boneMatZ,skinIndex.z,grasp,side,pose,twist);
          closeHand(boneMatW,skinIndex.w,grasp,side,pose,twist);
        }
      }
    `);
  };
}
