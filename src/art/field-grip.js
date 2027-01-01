// Aim poses in the frame of the visual weapon, defined by knuckle landmarks
// in mm. The off hand either cups the firing hand or wraps the fore-end.
// These poses feed only the near vertex shader, never the gameplay skeleton.
import * as THREE from 'three';
import { extendGrip, stockSeat } from './stock-seat.js';
import { STOCK } from './characters/commandos_a/shoulder-rig.js';

const vec = (...p)=>new THREE.Vector3(...p);
const fingers=['index','middle','ring','pinky','thumb'];
const size = { sniper:'no4_sniper', marine:'harpoon_gun', marine_diver:'harpoon_gun',
  spy_disguise:'walther_p38', driver:'thompson', driver_burns:'thompson', greenberet:'colt1911', sapper:'walther_p38', spy:'walther_p38' };

export function grasp(side,name,carry) {
  const thompson=name==='thompson', rifle=name==='no4_sniper', harpoon=name==='harpoon_gun';
  if (carry && side==='r') {
    // The crawling hand holds the fore-end by its sling swivel.
    if (thompson) {
      const curl = (y,z) => [[-29,y,z],[1,y-4,z+12],[24,y-3,z+7],[27,y-1,z-15]];
      return {wrist:vec(-101,-22,187), paths:[
        curl(-30,269),curl(-49,276),curl(-68,270),curl(-86,270),
        [[-38,-50,199],[-24,-32,202],[11,-35,212],[27,-37,231]],
      ]};
    }
    // The harpoon's forward attachment is 145 mm closer to the breech.
    const shift = harpoon ? -145 : 0;
    const digit=(x,y,z,len)=>[[x,y,z],[31,y+26,z+3],[30,y+len-17,z+2],[19,y+len,z-3]];
    const paths=[
      digit(2,-43,510,71), digit(14,-40,486,73), digit(20,-37,463,67), digit(24,-33,442,54),
      [[-37,-48,437],[-39,-16,441],[-36,6,451],[-29,25,470]],
    ];
    if (shift) for (const path of paths) for (const p of path) p[2]+=shift;
    return { wrist:vec(-34,-66,391+shift), paths };
  }
  if (side==='l' && (rifle || harpoon)) {
    const { support:z, forearm:[x,y,dz] }=STOCK[name];
    const digit=(dz,y)=>[[-18,y,z+dz],[-31,y+25,z+dz-3],[-30,y+52,z+dz-1],[-17,y+68,z+dz+3]];
    return {
      wrist:vec(x,y,z+dz),
      paths:[digit(35,-32),digit(11,-34),digit(-11,-33),digit(-33,-32),
        [[32,-23,z-53],[29,5,z-45],[28,27,z-29],[19,33,z+3]]],
    };
  }
  if (side==='l' && thompson) {
    // Leave a channel behind the upright walnut grip for the thumb.
    // Let the knuckles curl around the broad face by the mounting boss.
    const digit=(y,z)=>[[33,y,z],[6,y-3,z+12],[-20,y-3,z+8],[-26,y-1,z-13]];
    const { forearm:[x,y,dz], support }=STOCK[name];
    return {wrist:vec(x,y,dz + support),paths:[digit(-31,264),digit(-51,271),digit(-71,268),digit(-88,269),
      [[49,-46,212],[34,-36,209],[-5,-32,202],[-32,-36,218]]]};
  }
  if (side==='l') {
    const digit=(y,z)=>[[32,y,z],[13,y-3,z+25],[-14,y,z+22],[-31,y+2,z+6]];
    return {wrist:vec(47,-69,-103),paths:[digit(-36,32),digit(-56,25),digit(-76,15),digit(-93,4),
      [[52,-47,-62],[48,-25,-42],[42,-11,-10],[34,-15,22]]]};
  }
  if (rifle) {
    const digit=(z,y)=>[[-28,y,z],[-15,y-22,z+13],[10,y-22,z+17],[24,y-9,z+8]];
    return {wrist:vec(...STOCK[name].trigger),paths:[
      [[-29,-18,0],[-25,-31,24],[-10,-33,30],[7,-36,18]],
      digit(-25,-25),digit(-46,-31),digit(-66,-39),
      [[-24,17,-67],[5,16,-49],[26,13,-35],[30,-13,-21]]]};
  }
  if (thompson) {
    // The palm closes below the action. Keep the index in the bow
    // and the other fingers around the narrower pistol grip.
    const wrap=(y,z)=>[[-36,y,z],[-2,y,z+11],[22,y,z+4],[20,y+2,z-19]];
    return {wrist:vec(...STOCK[name].trigger),paths:[
      [[-37,-19,26],[-26,-19,50],[-9,-20,58],[11,-20,45]],
      wrap(-51,32),wrap(-68,26),wrap(-85,17),
      [[-28,-32,-59],[-1,-30,-49],[24,-27,-31],[28,-26,8]]]};
  }
  const digit=(y,z)=>[[-23,y,z],[7,y-3,z+14],[26,y,z+3],[26,y+3,z-22]];
  return {wrist:harpoon ? vec(...STOCK[name].trigger) : vec(-23,-28,-82),paths:[
    [[-28,-6,28],[-23,-7,55],[-10,-7,67],[6,-10,55]],
    digit(-32,21),digit(-53,15),digit(-74,7),
    [[-12,-2,-45],[16,-3,-34],[29,-3,-5],[30,-10,28]]]};
}

// Build a second small matrix palette once. Fit rotations in the palm frame
// to keep the nail on the back of each finger even as it curls around the grip.
export function gripFrames(sk,name,carry = false,poseHand = grasp) {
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
    const {wrist,paths}=poseHand(side,name,carry);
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
  return data;
}

function palette(sk,name,carry,table) {
  const data = gripFrames(sk,name,carry);
  if (!data) return null;
  const packed=extendGrip(data,table,carry);
  const t=new THREE.DataTexture(packed,4,packed.length/16,THREE.RGBAFormat,THREE.FloatType);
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
  uniform float cuffInset;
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

export function fitGrip(mat,mesh,h,id,detail) {
  const kind=size[id];
  if (!kind) return null;
  const table=kind==='no4_sniper' && h.rifleGrip;
  const seat=table ? stockSeat(mesh) : null;
  const texture=palette(mesh.skeleton,kind,false,table);
  if (!texture) return null;
  // The palm solver normally targets the centre of the grip. During a
  // draw, use the same wrist offset as the closing fingers, otherwise
  // the rolling cuff can stretch clear across the receiver.
  h.stockWrists=['r','l'].map(side=>grasp(side,kind,false).wrist.multiplyScalar(.001));
  const crawl = STOCK[kind] ? palette(mesh.skeleton,kind,true,table) : null;
  const hold = { value:texture }, swivel = new THREE.Matrix4();
  mat.addEventListener('dispose',()=>{ texture.dispose(); crawl?.dispose(); });
  const gripWeight={value:new THREE.Vector2()};
  const sk=mesh.skeleton;
  const hands=['r','l'].map(side=>sk.bones.findIndex(b=>b.name==='hand_'+side));
  const arms=['r','l'].map(side=>sk.bones.findIndex(b=>b.name==='lowerarm_'+side));
  const forearmTurn=[new THREE.Quaternion(),new THREE.Quaternion()];
  const armBasis=new THREE.Matrix4(), axis=vec();
  const offsets=map=>hands.map(i=>new THREE.Matrix4().fromArray(map.image.data,i*16).invert());
  const shotOffset=offsets(texture), crawlOffset=crawl && offsets(crawl);
  const aligned=[new THREE.Matrix4(),new THREE.Matrix4()],turn=[new THREE.Quaternion(),new THREE.Quaternion()];
  const pivot=[vec(),vec()],target=[vec(),vec()];
  const from=new THREE.Quaternion(), to=new THREE.Quaternion(), rotation=new THREE.Matrix4();
  const aiming=/^(aim|aim_up|aim_down|pistol_idle|shoot|rifle_shoot|kneel_shoot)$/;
  const prone=/^prone_(aim|shoot|shoot_smg)$/;
  const crawling=/^(crawl|crawl_idle|prone_turn_[lr])$/;
  const long=kind==='thompson'||kind==='no4_sniper'||kind==='harpoon_gun';
  mat.onBeforeRender=()=>{
    const w=h.weapon;
    const clip=h._clipName||h.animClip||'';
    gripWeight.value.set(0,0);
    seat?.reset();
    if (!w?.visible || w.name!=='weapon_'+kind) return;
    const phase=h.stockPhase;
    const transfer=crawl && phase!=null;
    // The fitted palm stays around the fore-end during the whole
    // descent and rise, even once the handover itself has completed.
    const packed = h._wKey==='pg:r' && (kind==='no4_sniper' || kind==='harpoon_gun' || h._driverRig);
    const carry=crawl && (transfer ? phase<.74 : crawling.test(clip) || packed);
    hold.value = carry ? crawl : texture;
    const seated=seat && mesh.geometry.attributes.stockSlot;
    const receiving=seated && transfer && carry && !h._lowKnee;
    if (seated) seat.start(h,carry,detail?.value ?? 1);
    const offset = carry ? crawlOffset : shotOffset;
    if (transfer) {
      // Slide the open right hand along the stock. Both palettes use
      // the same support hand. The trigger fingers close on arrival.
      const close=THREE.MathUtils.smoothstep;
      gripWeight.value.set(1-close(phase,.595,.735)+close(phase,seated && !h._lowKnee && !carry ? .74 : .77,.98),
        receiving ? close(phase,.25,.58) : close(phase,.28,.63));
    } else if (carry) {
      gripWeight.value.x=1;
    } else if (long && h.aimW!=null && !prone.test(clip)) {
      // The long-gun rig eases the weapon back onto its sling even
      // after the new clip starts. Release it before it leaves the hands.
      if (h.drawGrip) gripWeight.value.fromArray(h.drawGrip);
      else gripWeight.value.setScalar(THREE.MathUtils.smoothstep(h.aimW,.56,1));
    } else if (aiming.test(clip)||prone.test(clip)) {
      const c=h._clipAct ? null : h.clip?.(clip);
      const active=h._clipAct || (c && h.mixer?.existingAction(c));
      const f=prone.test(clip) && h.braceWeight!=null ? h.braceWeight : active?.getEffectiveWeight() ?? 1;
      gripWeight.value.set(f,clip==='pistol_idle' ? 0 : f);
    } else if (!long && w.parent===sk.bones[hands[0]] && /^(idle|walk|run)$/.test(clip)) {
      gripWeight.value.x=1;
    }
    // Carry the stock with the animated hand while the close wrist
    // correction takes over. The simulation and sockets stay untouched.
    if (detail) gripWeight.value.multiplyScalar(detail.value);
    for (let i=0;i<2;i++) {
      if (!gripWeight.value.getComponent(i)) continue;
      const j=hands[i], bone=sk.bones[j];
      // Express the grip relative to the animated wrist in the unmodified
      // skeleton. Only the near colour pass receives the two displacements.
      const a=aligned[i].multiplyMatrices(bone.matrixWorld,sk.boneInverses[j]).multiply(offset[i]);
      pivot[i].setFromMatrixPosition(bone.matrixWorld);
      target[i].copy(pivot[i]).applyMatrix4(rotation.copy(a).invert());
      // Stay on the same patch of fore-end as the IK wrist. An uphill
      // aim may move the support palm a hand's breadth toward the breech.
      if (i && h.foreEndSlide) target[i].z += h.foreEndSlide;
      if (!i && transfer && carry) target[i].z+=h.handShift;
      // The right palm rolls around the cylindrical rifle fore-end
      // before the rest of the arm turns. Keep the fingers with it.
      const frame = !i && transfer && h.swivelGrip ? swivel.multiplyMatrices(w.matrixWorld,h.swivelGrip) : w.matrixWorld;
      target[i].applyMatrix4(frame);
      // Release while the rifle moves to/from the sling. Crossfading
      // between two crawl clips with the same socket keeps a full hold.
      // A posed preview can use the prone clip without a shoulder
      // solver. Only reject distant prone wrists on fitted stocks.
      // A loose left hand enters reach quickly on a prone transfer.
      // Folding all five fingers at that distance gate closes them in
      // one frame. This stroke is timed by both palms together instead.
      if (!(receiving && i) && (carry || transfer || (h._shoulder && crawl && prone.test(clip)))) {
        // The incoming palm starts turning a little before the stock
        // arrives. The swivel hand stays closed until it hands over.
        const near=seated && transfer && (i || !carry) ? .149 : .11;
        const reach=1-THREE.MathUtils.smoothstep(pivot[i].distanceTo(target[i]),.04,near);
        gripWeight.value.setComponent(i, gripWeight.value.getComponent(i)*reach);
      }
      // During a draw the wrist is already following the IK arc. Pulling
      // the sleeve a second time before contact leaves it paper thin.
      if ((kind==='no4_sniper' || h._driverRig) && h.drawGrip && !carry) {
        const reach=1-THREE.MathUtils.smoothstep(pivot[i].distanceTo(target[i]),.04,.13);
        gripWeight.value.setComponent(i, gripWeight.value.getComponent(i)*reach);
      }
      from.setFromRotationMatrix(rotation.extractRotation(a));
      to.setFromRotationMatrix(rotation.extractRotation(frame));
      const q=turn[i].multiplyQuaternions(to,from.invert());
      if (q.w<0) q.set(-q.x,-q.y,-q.z,-q.w);
      // A pronated wrist can turn through almost 180 degrees relative to
      // the sleeve. Roll along the forearm instead of collapsing its radius.
      const k=arms[i];
      armBasis.multiplyMatrices(sk.bones[k].matrixWorld,sk.boneInverses[k]).multiply(offset[i]);
      from.setFromRotationMatrix(rotation.extractRotation(armBasis));
      const r=forearmTurn[i].multiplyQuaternions(to,from.invert());
      // Aiming can pitch the stock across the sleeve. Let the wrist bend,
      // but only apply the twist component along the elbow-to-wrist axis
      // to the sleeve itself. A full swing folds the cuff through the arm.
      if (kind==='no4_sniper' || (kind==='harpoon_gun' && carry)) {
        axis.setFromMatrixPosition(sk.bones[k].matrixWorld).sub(pivot[i]).normalize();
        const d=axis.x*r.x+axis.y*r.y+axis.z*r.z;
        r.set(axis.x*d,axis.y*d,axis.z*d,r.w).normalize();
      }
      if (r.w<0) r.set(-r.x,-r.y,-r.z,-r.w);
      if (seated) seat.fit(i,h,carry,gripWeight.value.getComponent(i),pivot[i],target[i],a,q,sk.bones[k]);
    }
    if (seated) seat.finish(h);
  };
  return sh=>{
    seat?.shader(sh);
    sh.uniforms.holdPalette=hold;
    for (const [name,value] of Object.entries({aligned,pivot,target,turn,forearmTurn})) sh.uniforms[name]={value};
    sh.uniforms.gripWeight=gripWeight;
    sh.uniforms.cuffInset={value:kind==='no4_sniper' ? .34 : 0};
    sh.vertexShader=sh.vertexShader.replace('void main()',poseHeader+'\nvoid main()').replace('#include <skinbase_vertex>',`
      #include <skinbase_vertex>
      int side=position.x<0. ? 0 : 1;
      float grasp=gripWeight[side];
      ${seat ? 'if (side==0 && _mask.y>.5) grasp*=1.-sleeveMix;' : ''}
      vec3 tuck=vec3(0.);
      if (grasp>.001 && abs(position.x)>.32) {
        vec3 fromWrist=vec3(abs(position.x),position.yz)*1000.-wristRoot;
        vec3 axis=normalize(wristRoot-elbowRoot);
        float along=dot(fromWrist,axis);
        // On the No. 4 rig the inner wrist ends 60 mm under a loose
        // sleeve. Draw its hidden rim inward as the hand turns over.
        if (along< -29. && along> -75. && _mask.x>.5) {
          tuck=(axis*along-fromWrist)*vec3(sign(position.x),1.,1.)
            *(.001*grasp*cuffInset*(1.-smoothstep(-49.,-29.,along)));
        }
        float f=smoothstep(-229.,-3.,along);
        if (f>0.) {
          float reach=grasp;
          ${seat ? `// The left sleeve tracks the fitted palm. Its turn toward
          // the barrel starts later than the generic finger palette.
          if (side==1 && _mask.y>.5 && seatSupport>.5) {
            float slide=smoothstep(.34,.555,seatPath.x)*seatPath.y;
            reach=mix(grasp,slide,seatFit.y);
          }` : ''}
          float shift=reach*f;
          mat4 pose=roll(side,turn[side],grasp,shift);
          // A loose sleeve slips over the supporting forearm. Driving it
          // with the full No. 4 palm rotation inverts the long triangles
          // between the cuff and elbow when the rifle comes up from prone.
          float rollWeight=smoothstep(-175.,26.,along);
          if (side==1 && cuffInset>0. && _mask.y>.5) rollWeight=.15*smoothstep(-227.,-20.,along);
          mat4 twist=roll(side,forearmTurn[side],grasp*rollWeight,shift);
          closeHand(boneMatX,skinIndex.x,grasp,side,pose,twist);
          closeHand(boneMatY,skinIndex.y,grasp,side,pose,twist);
          closeHand(boneMatZ,skinIndex.z,grasp,side,pose,twist);
          closeHand(boneMatW,skinIndex.w,grasp,side,pose,twist);
        }
      }
    `).replace('#include <begin_vertex>','#include <begin_vertex>\ntransformed += tuck;');
  };
}
