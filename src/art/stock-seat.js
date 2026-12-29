// Only a mission with the Sniper requests this table. Each pose contains
// the pressure-fitted hand vertices, in the same order as the sight bake.
import { Matrix4, Quaternion, Uint16BufferAttribute, Vector2, Vector3, Vector4, MathUtils } from 'three';
import { gunzip, isGzip } from '../engine/glb-gzip.js';

export function unpackGrip(raw) {
  const [version,source,count,alternate]=new Uint16Array(raw,0,4);
  const length=count+alternate;
  if (version!==1 || !alternate || alternate>=count || raw.byteLength!==8+count*2+length*9)
    throw Error('Invalid field grip data');
  const ids=new Uint16Array(raw,8,count);
  for(let i=1;i<count;i++)ids[i]+=ids[i-1];
  return {source,ids,alternate,bytes:new Uint8Array(raw,8+count*2),byteLength:raw.byteLength};
}

export async function loadGrip(url) {
  try {
    const res=await fetch(url);
    if (!res.ok) throw Error(String(res.status));
    const data=await res.arrayBuffer();
    return unpackGrip(isGzip(data)?await gunzip(data):data);
  } catch(e) {
    // The standard finger rig and weapon stay usable offline.
    console.warn('No. 4 close hand pose unavailable',e);
    return null;
  }
}

// Append one texel per fitted corner to the existing finger palette.
// The normal's three bytes fit exactly in the fourth component.
export function extendGrip(matrix,table,carry) {
  if (!table) return matrix;
  const {ids,alternate,bytes}=table;
  const count=ids.length, n=count+alternate;
  const out=new Float32Array(matrix.length+Math.ceil(count/4)*16);
  out.set(matrix);
  const at=(i,a)=>((bytes[2*a*n+i]<<16 | bytes[(2*a+1)*n+i]<<24)>>16)/64000;
  for(let j=0;j<count;j++) {
    const other=carry && j<alternate;
    const i=other?j+count:j, u=matrix.length+j*4, k=6*n+3*i;
    out[u]=at(i,0);
    out[u+1]=at(i,1);
    out[u+2]=at(i,2)+(other?.391:0);
    out[u+3]=bytes[k]+256*bytes[k+1]+65536*bytes[k+2];
    if (j>=alternate) {
      // Re-centre the support wrist below the magazine. An oblique
      // cross-section of the pressure pose keeps the inner cuff and
      // the contact pads fixed as the heel meets the forearm.
      const d=-.57*out[u]+.24*out[u+1]+.75*out[u+2]-.150;
      const t=1-Math.abs(d)/.029;
      if (t>0) {
        const g=-6*t*(1-t)*Math.sign(d)/.029;
        moveHeel(out,u,-.001,.007,-.004,t*t*(3-2*t),-.57*g,.24*g,.75*g);
      }
      // Ease the thumb base into the extensor line. Preserve volume in
      // the heel below it without moving the contact patches on the wood.
      roundWrist(out,u,.041,-.008,.280,.026,0,-.005,.001);
      roundWrist(out,u,.053,-.053,.275,.040,.002,-.002,.001);
    } else if (!carry) {
      // Bring the heel of the firing hand down behind the guard.
      // Let the shift die out over the metacarpals, leaving the
      // trigger finger and contact pads seated in their baked pose.
      const x = out[u], y = out[u+1], z = out[u+2];
      const a = MathUtils.clamp((-x - .014)/.055, 0, 1);
      const b = MathUtils.clamp((-z + .65*y - .60*x - .060)/.082, 0, 1);
      if (!a || !b) continue;
      const left = a*a*(3-2*a), back = b*b*(3-2*b), gain = left*back;
      const dy = 6*b*(1-b)*left/.082;
      const gx = -6*a*(1-a)*back/.055 - .60*dy, gy = .65*dy, gz = -dy;
      moveHeel(out,u,-.007,-.021,-.002,gain,gx,gy,gz);
    }
  }
  return out;
}

// Smooth local displacement with zero slope and curvature at the rim.
function roundWrist(out,u,x,y,z,r,dx,dy,dz) {
  x=out[u]-x;
  y=out[u+1]-y;
  z=out[u+2]-z;
  const t=1-(x*x+y*y+z*z)/(r*r);
  if (t<=0) return;
  const g=-6*t*t/(r*r);
  moveHeel(out,u,dx,dy,dz,t*t*t,g*x,g*y,g*z);
}

// Transport each packed normal by the inverse transpose of the
// displacement derivative. The heel is fitted once at palette load.
function moveHeel(out,u,dx,dy,dz,gain,gx,gy,gz) {
  out[u] += dx*gain;
  out[u+1] += dy*gain;
  out[u+2] += dz*gain;
  const n=out[u+3];
  const nx=(n&255)-128, ny=((n>>8)&255)-128, nz=(n>>16)-128;
  const dot=(dx*nx+dy*ny+dz*nz)/(1+dx*gx+dy*gy+dz*gz);
  const x=nx-gx*dot, y=ny-gy*dot, z=nz-gz*dot;
  const scale=127/Math.hypot(x,y,z);
  out[u+3]=Math.round(x*scale)+128+256*(Math.round(y*scale)+128)
    +65536*(Math.round(z*scale)+128);
}

// A passing shot keeps only the original vertices. On a head-only
// budget, pass the full map to the selective edge splitter instead.
export function gripSlots(mesh,source,table,count=source.attributes.position.count+source.index.count) {
  const raw=source.attributes.position.count;
  const body=source.userData?.wearerVertices ?? raw;
  if (!table || body!==table.source || body>raw) return;
  // Sewn braces follow all original vertices and triangles. The palm
  // IDs stay put, but curvedMesh now starts its edge midpoints later.
  const offset=raw-body;
  const ids=new Uint16Array(count);
  const first=mesh.skeleton.bones.length*4;
  for(let i=0;i<table.ids.length;i++) {
    const vertex=table.ids[i];
    const k=vertex<body ? vertex : vertex+offset;
    if (k<count) ids[k]=first+i;
  }
  return ids;
}

export function markGrip(mesh,source,table) {
  const g=mesh.geometry;
  if (!source || g===source || g.attributes.stockSlot) return;
  const ids=gripSlots(mesh,source,table,g.attributes.position.count);
  if (ids) g.setAttribute('stockSlot',new Uint16BufferAttribute(ids,1));
}

const {smoothstep}=MathUtils;
const v=(...args)=>new Vector3(...args);
// Pressure-fit wrist centres and the vectors to their inner cuff rings.
const wrist=[v(-.054,-.016,-.091),v(.054,-.057,.262),v(-.034,-.066,.391)];
const rim=[v(-.0397,-.0145,-.0314),v(.0107,-.0209,-.0259),v(-.0132,-.0189,-.0210)];

// Keep each sleeve and palm joined when the No. 4 changes hands. The
// pressure pose moves the wrist further than the finger palette, sometimes
// over half a forearm length. Solve the actual two-link reach, preserving
// the elbow's pole and the rig's roll. Only the visible cloth follows these
// matrices. Rerouting the animated bones would also move the weapon.
function sleeveReach(mesh,side) {
  const shoulder=v(), elbow=v(), wrist=v(), hand=v(), joint=v();
  const axis=v(), pole=v(), a=v(), b=v(), swing=new Quaternion();
  const sleeveUpper=new Matrix4(), sleeveFore=new Matrix4();
  const sleeveMix={value:0};
  const skin=mesh.skeleton;
  const find=name=>skin?.bones.findIndex(b=>b.name===name);
  const suffix=side ? '_l' : '_r';
  const humerus=find('upperarm'+suffix), radius=find('lowerarm'+suffix), seam=find('hand'+suffix);
  function steer(out,index,from,to,start,end) {
    swing.setFromUnitVectors(a.subVectors(to,from).normalize(),b.subVectors(end,start).normalize());
    out.makeRotationFromQuaternion(swing)
       .setPosition(a.copy(start).sub(b.copy(from).applyQuaternion(swing)))
       .multiply(skin.bones[index].matrixWorld).multiply(skin.boneInverses[index]);
  }
  const inv=new Matrix4();
  const relaxed=v(), lead=v(), delta=v(), spread=new Matrix4();
  // Follow the advance of the supporting palm over the magazine.
  // Share the small extra reach across both lengths of loose wool.
  function give(matrix,start,end,lo,hi) {
    a.subVectors(end,start);
    a.multiplyScalar((hi-lo)/Math.max(1e-10,a.lengthSq()));
    const t=lo-a.dot(start);
    const {x,y,z}=delta;
    matrix.premultiply(spread.set(
      1+x*a.x,x*a.y,x*a.z,x*t,
      y*a.x,1+y*a.y,y*a.z,y*t,
      z*a.x,z*a.y,1+z*a.z,z*t,
      0,0,0,1));
  }
  function solve(h,path,pressure,anchor,frame,arc,twist,sink,slide) {
    const phase=path.x;
    // Start with the pull stroke. Waiting for the support hand to
    // close allows the cuff to twist through itself over the barrel.
    if (h._lowKnee || phase<=(side ? 0 : .03) || phase>=1 || !path.y) return;
    shoulder.setFromMatrixPosition(skin.bones[humerus].matrixWorld);
    elbow.setFromMatrixPosition(skin.bones[radius].matrixWorld);
    wrist.setFromMatrixPosition(skin.bones[seam].matrixWorld);
    hand.copy(wrist).applyMatrix4(mesh.bindMatrixInverse);
    const contact=pressure.getComponent(side);
    if (contact) hand.lerp(a.copy(anchor).applyMatrix4(frame),contact);
    hand.addScaledVector(arc,!side && pressure.z>.5 ? pressure.x : 1).applyMatrix4(mesh.matrixWorld);

    axis.subVectors(hand,shoulder);
    const d=axis.length();
    if (d<.001) return;
    axis.divideScalar(d);
    const length=shoulder.distanceToSquared(elbow);
    const mid=(length-elbow.distanceToSquared(wrist)+d*d)/(2*d);
    pole.subVectors(elbow,shoulder).addScaledVector(axis,-pole.dot(axis)).normalize();
    joint.copy(shoulder).addScaledVector(axis,mid).addScaledVector(pole,Math.sqrt(Math.max(0,length-mid*mid)));
    if (side) {
      // The elbow pole is undefined at full reach. Leave the
      // planted elbow in place on the straight part of the lift.
      joint.lerp(elbow,1-smoothstep(arc.length(),.013,.064));
    }
    steer(sleeveUpper,humerus,shoulder,elbow,shoulder,joint);
    steer(sleeveFore,radius,elbow,wrist,joint,hand);
    const enter=side ? .068 : .195, exit=side ? .902 : .948;
    const carry=side ? smoothstep(phase,.505,.67)*smoothstep(contact,.4,.8) : 0;
    if (carry) {
      // steer() rotates the cloth without adding length. Move the
      // relaxed endpoint toward the fitted palm, including the forward
      // slide at the inner cuff. Both panels share the new elbow.
      relaxed.subVectors(hand,joint).setLength(elbow.distanceTo(wrist)).add(joint);
      lead.setFromMatrixColumn(frame,2).transformDirection(mesh.matrixWorld);
      delta.subVectors(hand,relaxed).addScaledVector(lead,.63*slide)
        .multiplyScalar(.845*carry).clampLength(0,.089);
      give(sleeveUpper,shoulder,joint,0,.46);
      give(sleeveFore,joint,relaxed,.46,1);
    }
    sleeveMix.value=path.y*smoothstep(phase,side ? 0 : .03,enter)*(1-smoothstep(phase,exit,1));
    if (contact) {
      // Follow the new forearm at the hidden skin seam, instead of the
      // arm's unmodified rig pose.
      const local=inv.multiplyMatrices(mesh.matrixWorld,frame).invert();
      a.subVectors(joint,hand).transformDirection(local);
      const k=side ? 1 : pressure.z>.5 ? 2 : 0;
      const d=rim[k];
      b.copy(d).normalize();
      swing.setFromUnitVectors(b,a);
      const amount=sleeveMix.value*smoothstep(contact,.28,.78);
      twist.slerp(swing,amount);
      const depth=side ? sink.length() : .052-.74*d.length();
      // At full reach the pressure pose can run ahead of the cuff.
      // Leave a short overlap on the hidden ring as the stock settles.
      const spare=side ? Math.max(0,hand.distanceTo(joint)-elbow.distanceTo(wrist)) : 0;
      const lap=Math.min(.027,spare*sleeveMix.value)*smoothstep(phase,.60,.72)*(1-.17*carry);
      sink.lerp(b.copy(a).multiplyScalar(depth),amount);
      sink.addScaledVector(a,lap);
    }
  }
  return {solve,sleeveMix,sleeveUpper,sleeveFore,seam};
}

export function stockSeat(mesh) {
  const reach=sleeveReach(mesh,0), support=sleeveReach(mesh,1), receiving={value:0};
  const tube=new Vector4(), frame=[new Matrix4(),new Matrix4()];
  const twist=[new Quaternion(),new Quaternion()], sink=[v(),v()], shift=[v(),v()];
  const current=[wrist[0],wrist[1]], weight=new Vector3();
  const path=new Vector2(), gun=new Matrix4();
  const spin=new Quaternion(),arm=v(),rot=new Matrix4(),centre=v();
  function fit(side,h,carry,amount,pivot,target,align,turn,elbow) {
    const alt=!side && carry, key=alt?2:side;
    const r=frame[side], e=sink[side], d=shift[side], phase=h.stockPhase??0;
    // Ease the visual pose out in space separately from its closure
    // in time. Zooming out cannot accidentally reopen a settled fist.
    if (!path.y) return;
    amount=MathUtils.clamp(amount/path.y,0,1);
    const receive=side && receiving.value;
    if (receive) {
      // Ease the thumb around the opposite cuff before closing the
      // fingers. The same curve releases them in reverse on recovery.
      d.multiplyScalar(1-smoothstep(phase,.39,.50));
      const clearance=smoothstep(phase,.32,.435)*(1-smoothstep(phase,.458,.519));
      d.addScaledVector(arm.setFromMatrixColumn(gun,0),.065*clearance);
      // Pass the whole wrist just underneath the stock. Pulling only
      // the fingertips down stretched the palm flat across the wood.
      const below=smoothstep(phase,.383,.47)*(1-smoothstep(phase,.49,.545));
      d.addScaledVector(arm.setFromMatrixColumn(gun,1),-.062*below);
      // Follow the barrel away from the chest. The swivel hand still
      // carries the rifle until the open palm slides onto the wood.
      const sweep=smoothstep(phase,.245,.40)*(1-smoothstep(phase,.44,.554));
      d.addScaledVector(arm.setFromMatrixColumn(gun,2),.111*sweep);
    }
    // The generic curl can be held at zero until the hand is already
    // inside the trigger guard's reach. Follow the continuous handover
    // curve for the fitted hand instead of that late proximity gate.
    const travel=!side && tube.z>0;
    let fold=receive ? smoothstep(phase,.34,.555) : travel ? smoothstep(phase,.74,.896) :
      smoothstep(amount,0,alt ? .46 : side ? .18 : h.drawGrip ? .30 : .116);
    if (alt && h.swivelGrip) {
      // Guide the curling fingers past the sight before they close.
      const near=1-smoothstep(pivot.distanceTo(target),.05,.19);
      fold=near;
      amount=.45*near;
    }
    // The trigger wrist turns nearly half a revolution. Start the turn
    // on reach, before the pull onto the grip moves the wrist itself.
    const reach=h.drawGrip ? smoothstep(h.drawGrip[0],.09,.90) *
      (1-smoothstep(pivot.distanceTo(target),.11,.22)) : smoothstep(phase,.78,.883);
    // Unroll the support hand from the elbow before reaching the
    // other cuff. Turning only as the fingers close left almost the
    // entire roll in one 24 Hz frame.
    const angle=receive ? smoothstep(phase,.166,.517) : side || alt || travel ? fold : Math.max(fold,reach);
    const pressure=receive ? smoothstep(phase,.20,h._clipName==='get_up' ? .385 : .325) : travel ? smoothstep(phase,.74,.866) :
      alt ? smoothstep(amount,0,.45) : smoothstep(angle,0,.55);
    if (pressure<=.00001) return;
    weight.setComponent(side,pressure);
    current[side]=wrist[key];
    // Interpolate in the frame of the palm. Roll early on approach so
    // the back of a nearly closed fist does not pass through the stock.
    if (receive) spin.identity().slerp(turn,angle);
    else spin.set(turn.x*angle,turn.y*angle,turn.z*angle,1+angle*(turn.w-1)).normalize();
    centre.copy(pivot).lerp(target,fold).sub(arm.copy(pivot).applyQuaternion(spin));
    r.makeRotationFromQuaternion(spin).setPosition(centre).multiply(align);

    // Redirect the inner ring along the animated forearm. Only this
    // hidden portion narrows, and the same points stay inside the cuff.
    spin.setFromRotationMatrix(rot.extractRotation(r)).invert();
    e.setFromMatrixPosition(elbow.matrixWorld).sub(pivot).applyQuaternion(spin).normalize();
    twist[side].setFromUnitVectors(arm.copy(rim[key]).normalize(),e);
    // Draw the hidden cuff rim along the support arm as the loose
    // fingers turn towards the rifle. Let it return with the grip.
    const seam=receive ? .016*smoothstep(phase,.34,.43)*(1-smoothstep(phase,.52,.635)) : 0;
    e.multiplyScalar(.052+seam-.74*rim[key].length());
    if (h._lowKnee && !side && !carry) {
      // On the steeper rise the wrist passes beside the butt before
      // the fingers close. Keep the inner seam outside the wood.
      e.x-=.026*smoothstep(phase,.71,.835)*(1-smoothstep(phase,.89,.97));
    }
    r.premultiply(mesh.bindMatrixInverse);

    // The fingers open around the bands during the hand-over and leave
    // the fore-end below the incoming support palm.
    if (side || tube.z>0) return;
    const lift=4*fold*(1-fold);
    if(alt && h.swivelGrip) d.set(-.09,.04,0).multiplyScalar(lift);
    else if(alt) d.set(0,-.094,0).multiplyScalar(smoothstep(phase,h._lowKnee ? .448 : .46,.568)*smoothstep(amount,.12,.68));
    else d.set(0,0,0);
    if (h._lowKnee<0 && alt) d.y-=.037*smoothstep(phase,.57,.67)*(1-smoothstep(phase,.705,.74));
    if (alt && !h.swivelGrip && !h._lowKnee) {
      // Approach the open supporting palm from below. On recovery
      // the wrist is already further forward on the fore-end.
      const pass=smoothstep(phase,.511,.638)*(1-smoothstep(phase,.684,.76));
      d.x-=.018*pass;
      d.y-=.057*pass;
    }
    d.applyMatrix4(rot.extractRotation(h.weapon.matrixWorld));
    d.applyMatrix4(rot.extractRotation(mesh.bindMatrixInverse));
  }
  return {
    fit,
    reset() {weight.set(0,0,0);reach.sleeveMix.value=support.sleeveMix.value=0;receiving.value=0;},
    finish(h) {
      reach.solve(h,path,weight,current[0],frame[0],shift[0],twist[0],sink[0]);
      support.solve(h,path,weight,current[1],frame[1],shift[1],twist[1],sink[1],tube.w);
    },
    start(h,carry,level) {
      path.set(h.stockPhase ?? -1,level);
      gun.multiplyMatrices(mesh.bindMatrixInverse,h.weapon.matrixWorld);
      const z=h.foreEndSlide??0, roll=carry&&h.swivelGrip?.elements;
      weight.z=+carry;
      // Bring the open left hand from below as the stock approaches.
      // Make the correction before the fingers curl, including the
      // frames when the left hand is free of the grip palette.
      const phase=path.x;
      receiving.value=+(carry && !h._lowKnee && phase>0);
      const approach=receiving.value && h._clipName!=='get_up' ?
        smoothstep(phase,.24,.401)*(1-smoothstep(phase,.46,.609)) : 0;
      shift[1].setFromMatrixColumn(gun,1).multiplyScalar(-.060*approach);
      if (receiving.value && h._clipName==='get_up') {
        const exit=smoothstep(phase,.26,.328)*(1-smoothstep(phase,.392,.44));
        shift[1].setFromMatrixColumn(gun,0).multiplyScalar(-.025*exit);
      }
      tube.set(roll?roll[0]:1,roll?roll[1]:0,carry&&h.stockPhase!=null?h.handShift*1000:0,
               MathUtils.clamp(z,-.12,-.106)-z);
      if (!carry && !h._lowKnee && phase>0) {
        // Reserve the positive sign for an ordinary prone return. The
        // forward grip uses zero or negative millimetres of travel.
        tube.z=1;
        tube.x=smoothstep(phase,.762,.829)*(1-smoothstep(phase,.895,.934));
        const out=smoothstep(phase,.742,.810)*(1-smoothstep(phase,.848,.922));
        shift[0].setFromMatrixColumn(gun,0).multiplyScalar(-.048*out);
      }
    },
    shader(sh) {
      const fields={seatFrame:frame,seatArm:twist,seatRim:sink,seatWrist:current,seatArc:shift,seatFit:weight,seatMove:tube,seatPath:path,seatGun:gun};
      for (const [name,value] of Object.entries(fields)) sh.uniforms[name]={value};
      sh.uniforms.sleeveUpper={value:reach.sleeveUpper};
      sh.uniforms.sleeveFore={value:reach.sleeveFore};
      sh.uniforms.sleeveMix=reach.sleeveMix;
      sh.uniforms.seatSupport=receiving;
      sh.uniforms.sleeveHand={value:reach.seam};
      sh.uniforms.supportUpper={value:support.sleeveUpper};
      sh.uniforms.supportFore={value:support.sleeveFore};
      sh.uniforms.supportMix=support.sleeveMix;
      sh.uniforms.supportHand={value:support.seam};
      if (sh.fragmentShader) sh.fragmentShader='#define SEATED_STOCK\nvarying vec4 seatedFinger;\n'+sh.fragmentShader;
      sh.vertexShader=header+sh.vertexShader
        .replace('#include <begin_vertex>',`#include <begin_vertex>
          // Unfold the narrow crease where the index meets the web.
          // Only the free-hand bind shape needs this correction.
          if (stockSlot>.5 && position.x<0.) {
            float d=distance(position*1000.,vec3(-537.4,1107.35,320.));
            transformed.z-=.002*normal.z*(1.-smoothstep(2.,9.,d));
          }`)
        .replace('#include <skinnormal_vertex>',normal)
        .replace('#include <skinning_vertex>',`#include <skinning_vertex>
          if (gripPressure>0.) {
            transformed=mix(transformed,seatedPoint,gripPressure*seatPath.y);
            // Uncurl only in transit, in the frame of the actual rifle.
            float f=grasp/seatPath.y;
            bool sling=side==0 && seatFit.z>.5 && seatPath.x==0.;
            if ((f<(sling ? .94 : .46) || (side==1 && seatSupport>.5)) && seatAlong> -26. && (side==1 || seatMove.z<=0.)) {
              vec3 motion=openGrip(side,seatAlong,f,gripPressure,closedGrip,transformed);
              transformed+=mat3(seatGun)*motion*seatPath.y;
            }
          }
          // During handover redirect the sleeve and wrist together.
          // Applying the whole arc to the pads alone stretches the palm.
          if (abs(position.x)>.32 && seatPath.x>0. && seatPath.y>0.
              && (seatFit.z>.5 || (side==0 && seatMove.z>0.))) {
            vec3 d=vec3(abs(position.x),position.yz)*1000.-wristRoot;
            float a=dot(d,normalize(wristRoot-elbowRoot));
            float reach=side==0 && seatFit.z>.5 ? seatFit.x : 1.;
            if (clothReach) reach*=1.-cuffBlend;
            transformed+=seatArc[side]*(reach*seatPath.y*smoothstep(-220.,-70.,a));
          }
          // Keep the turning heel inside the support cuff. The first
          // knuckles and all contact pads retain the pressure pose.
          if (side==1 && supportMix>0. && gripPressure>0. && seatAlong<44.) {
            mat4 sleeve=bindMatrixInverse*supportFore*bindMatrix;
            vec3 axis=normalize(mat3(sleeve)*(wristRoot-elbowRoot));
            vec3 p=transformed-(sleeve*vec4(wristRoot*.001,1.)).xyz;
            float along=dot(p,axis);
            vec3 ray=p-axis*along;
            float cover=supportMix*smoothstep(.12,.44,gripPressure)*(1.-smoothstep(.91,1.,seatPath.x));
            cover*=(1.-smoothstep(-.023,.001,along))*(1.-smoothstep(8.,44.,seatAlong));
            float allowance=.024+.002*smoothstep(.55,.74,seatPath.x);
            transformed-=ray*(cover*(1.-allowance/max(allowance,length(ray))));
          }
          // The pressure wrist and cloth roll past each other under
          // the trigger hand. Restore the cross-section in the actual
          // forearm frame. Leave the palm, nail coordinates and IK alone.
          if (side==0 && sleeveMix>0. && seatPath.x>.698 && (clothReach || stockSlot>.5)) {
            vec3 mirror=vec3(-1.,1.,1.);
            vec3 span=normalize(wristRoot-elbowRoot)*mirror;
            vec3 rest=position*1000.-wristRoot*mirror;
            float a=dot(rest,span);
            vec3 ray=rest-span*a;
            float radius=length(ray);
            if (a> -102. && a<58. && radius>1. && radius<66.) {
              mat4 sleeve=bindMatrixInverse*sleeveFore*bindMatrix;
              vec3 axis=normalize(mat3(sleeve)*span);
              vec3 centre=(sleeve*vec4(wristRoot*mirror*.001,1.)).xyz;
              vec3 bearing=normalize(mat3(sleeve)*ray);
              float seat=sleeveMix*smoothstep(.698,.74,seatPath.x)*(1.-smoothstep(50.,66.,radius));
              if (clothReach && a> -41.) {
                // Fold the three existing lip loops around the wrist.
                float face=dot(normal,span);
                float rimSlope=smoothstep(.73,1.,face);
                float hem=smoothstep(.93,.997,face);
                vec3 rim=bearing*(33.-4.*rimSlope-1.2*hem)+axis*(-29.95+1.1*rimSlope-4.1*hem);
                transformed=mix(transformed,centre+.001*rim,seat);
              } else if (!clothReach) {
                vec3 p=(transformed-centre)*1000.;
                float along=dot(p,axis);
                // Blend the measured roll with the turning hand's own
                // direction to keep the inside of the wrist from folding.
                float wristRoll=.19+gripPressure*(seatFit.z>.5 ? 2.8 : 1.38);
                vec3 guide=bearing*cos(wristRoll)+cross(axis,bearing)*sin(wristRoll);
                float r=24.5+.21*(radius-25.);
                vec3 around=mix(p-axis*along,r*guide,.38);
                float keep=(1.-smoothstep(-25.,20.,along))*(1.-smoothstep(0.,58.,a));
                vec3 cuff=axis*along+around*(r/max(length(around),.001));
                transformed=mix(transformed,centre+.001*cuff,seat*keep);
              }
            }
          }`);
    },
  };
}

const header=/* glsl */ `
  varying vec4 seatedFinger;
  attribute float stockSlot;
  uniform mat4 seatFrame[2], seatGun;
  uniform mat4 sleeveUpper, sleeveFore, supportUpper, supportFore;
  uniform float sleeveMix, sleeveHand, supportMix, supportHand;
  void steerSleeve(inout mat4 m, float bone, vec3 links, float blend, float cuff, int side) {
    // Some cloth vertices at mid forearm retain deltoid weights,
    // and the cuff itself inherits up to 20% finger-palette roll.
    if (bone==links.x) {
      m+=((side==0?sleeveUpper:supportUpper)-m)*blend;
    } else if (bone==links.y || bone==links.z) cuff=1.;
    else return;
    m+=((side==0?sleeveFore:supportFore)-m)*(blend*cuff);
  }
  uniform vec2 seatPath;
  uniform float seatSupport;
  uniform vec4 seatArm[2], seatMove;
  uniform vec3 seatRim[2], seatWrist[2], seatArc[2], seatFit;

  // Rotate an articulated segment in the plane of its knuckle,
  // carrying the fitted pad normal and leaving the other axis intact.
  void openJoint(inout vec2 p,inout vec2 n,vec2 hinge,float angle) {
    float c=cos(angle), s=sin(angle);
    mat2 hingeTurn=mat2(c,s,-s,c);
    p=hinge+hingeTurn*(p-hinge);
    n=hingeTurn*n;
  }

  // Approach arcs, in metres. Keep the palm at the cuff and let the
  // pads split around the wood before they come together on the stock.
  vec3 openGrip(int side,float a,float f,float pressure,vec3 pad,vec3 body) {
    float hand=smoothstep(-26.,60.,a);
    float u=smoothstep(0.,.115,f)*(1.-smoothstep(.22,.453,f))*hand;
    float d=smoothstep(0.,.095,f)*(1.-smoothstep(.14,.26,f))*hand;
    float x=2.*smoothstep(-.02,.02,pad.x)-1.;
    if (side==1 && seatSupport>.5) {
      // Hold the thumb and the pads apart until the stock is between
      // them. Close on the same phase in both directions of travel.
      float p=seatPath.x;
      float fan=smoothstep(.39,.474,p)*(1.-smoothstep(.513,.574,p));
      float curl=smoothstep(.33,.41,p)*(1.-smoothstep(.43,.525,p));
      return vec3(.0085*fan*x,-.010*curl,0.)*hand;
    }
    if (side==1) return vec3(.033*u*x,-.076*d,0.);

    if (seatFit.z>.5) {
      // When leaving the fore-end, keep the wrist seam inside the cuff.
      if (seatPath.x>.4) hand=smoothstep(-8.,79.,a);
      float opening=4.*pressure*(1.-pressure)*hand;
      if (seatPath.x>.4) return vec3(0.,-.033*opening,0.);
      vec3 row=seatGun[0].xyz;
      float at=dot(body-seatGun[3].xyz,row)/dot(row,row);
      // At the sling the rifle has made a quarter turn. Clear the
      // fore-end on the rotated axis before withdrawing the hand.
      float swivel=0.;
      if (seatPath.x==0.) {
        // The last three pads still pass under the sight after the wrist
        // has reached the wood. Close them only at the end of the roll.
        float fan=smoothstep(.25,.356,f)*(1.-smoothstep(.775,.94,f));
        swivel=.026*(1.-2.*smoothstep(-.016,.016,pad.x))*fan*hand;
      }
      return vec3(.026*opening*(2.*smoothstep(-.02,.02,at)-1.),swivel,0.);
    }

    // A draw from the shoulder approaches the small from above.
    if (seatPath.x<0.) {
      float lift=smoothstep(.108,.17,f)*(1.-smoothstep(.201,.287,f))*hand;
      float thumb=(1.-smoothstep(-.004,.025,pad.y))*smoothstep(-.009,.015,pad.x)*(1.-smoothstep(96.,135.,a));
      return lift*vec3(-.045*smoothstep(-.02,.009,pad.z),
                       .051*thumb-.086*smoothstep(96.,145.,a),-.018);
    }

    // In prone the hand instead slides back underneath the bolt.
    // The index enters the bow from the side, the thumb from above.
    float blade=smoothstep(-.020,.004,pad.z)*(1.-smoothstep(-.041,-.021,pad.y));
    float thumb=smoothstep(-.024,-.009,pad.y)*smoothstep(-.019,.01,pad.x)*(1.-smoothstep(108.,135.,a));
    float curl=max(smoothstep(.010,.026,-pad.y),smoothstep(118.,157.,a));
    float clear=smoothstep(0.,.04,f)*(1.-smoothstep(.078,.113,f))*hand;
    return vec3(u*mix(.028*x,-.059,blade)-.087*clear,
                (1.-blade)*d*(thumb*.036-.086*curl),
                -d*(.019+.049*(1.-smoothstep(.068,.117,f))));
  }

  // Silhouette of the rounded fore-end and the barrel above it, as
  // a function of height around the long axis. It turns within the grip.
  float stockRadius(float h) {
    return 2.*smoothstep(0.,.68,-h)-1.4*smoothstep(.84,1.,-h)
          +7.*smoothstep(.08,.89,h)+14.*smoothstep(.89,1.01,h);
  }

  vec3 stockRelief(vec3 p) {
    p*=1000.;
    vec2 move=vec2(0.);
    if (seatMove.y<0.) {
      float r=max(1.,length(p.xy));
      float h=dot(p.xy,seatMove.yx)/r;
      float opening=smoothstep(0.,.2955,-seatMove.y);
      move=p.xy/r*(stockRadius(h)-stockRadius(p.y/r)
           +opening*(1.9+4.*smoothstep(.8,.94,h)));
    }
    if (seatMove.z<0. || seatSupport>.5) {
      float z=p.z+seatMove.z;
      float band=min(abs(z-292.),abs(z-174.));
      float lift=max(1.-smoothstep(10.,45.,abs(z-450.)),.44*(1.-smoothstep(12.,30.,band)));
      move.y-=lift*25.*(1.-smoothstep(-20.,-6.,p.y));
      move.y-=(1.-smoothstep(127.,166.,z))*33.*(1.-smoothstep(-22.,-6.,p.y));
      float sweep=smoothstep(190.,232.,-seatMove.z)*(1.-smoothstep(262.,301.,-seatMove.z));
      // Open the carrying fingers by four millimetres as their
      // pads roll off the rounded section, before passing the band.
      float peel=smoothstep(.448,.49,seatPath.x)*(1.-smoothstep(.49,.59,seatPath.x));
      peel*=1.-smoothstep(110.,148.,-seatMove.z);
      float side=sign(p.x)*smoothstep(0.,16.,abs(p.x));
      move.x+=(sweep*10.+lift*14.+4.*(1.-smoothstep(148.,172.,z)))*side;
      float slide=smoothstep(1.,30.,-seatMove.z);
      move*=slide;
      // Release the pads before sliding. Once the unloaded palm
      // clears the swivel the band no longer presses into the web.
      move.x+=peel*4.*side*mix(slide,1.,seatSupport);
      move*=1.-seatSupport*smoothstep(.484,.536,seatPath.x);
    }
    return vec3(move*.001,0.);
  }
`;

const normal=/* glsl */ `
  float cuffBlend=side==0 ? sleeveMix : supportMix;
  bool clothReach=_mask.y>.5 && cuffBlend>0.;
  if (clothReach) {
    vec3 fromCuff=vec3(abs(position.x),position.yz)*1000.-wristRoot;
    float along=dot(fromCuff,normalize(wristRoot-elbowRoot));
    vec3 links=side==0 ? vec3(limbBones.xy,sleeveHand) : vec3(limbBones.zw,supportHand);
    float cuff=side==0 ? smoothstep(-245.,-152.,along) : smoothstep(-278.,-210.,along);
    steerSleeve(boneMatX,skinIndex.x,links,cuffBlend,cuff,side);
    steerSleeve(boneMatY,skinIndex.y,links,cuffBlend,cuff,side);
    steerSleeve(boneMatZ,skinIndex.z,links,cuffBlend,cuff,side);
    steerSleeve(boneMatW,skinIndex.w,links,cuffBlend,cuff,side);
  }
  #include <skinnormal_vertex>
  seatedFinger=vec4(0.);
  vec3 seatedPoint=vec3(0.), closedGrip=vec3(0.);
  float seatAlong=0.;
  float gripPressure=0.;
  if (stockSlot>.5 && seatFit[side]>0.) {
    int k=int(stockSlot);
    vec4 fit=texelFetch(holdPalette,ivec2(k%4,k/4),0);
    vec3 n=(mod(floor(fit.w/vec3(1.,256.,65536.)),256.)-128.)/127.;
    vec3 rel=vec3(abs(position.x),position.yz)*1000.-wristRoot;
    float a=dot(rel,normalize(wristRoot-elbowRoot));
    seatAlong=a;
    gripPressure=seatFit[side];
    // Evaluate the nail coordinates before sliding or rolling the
    // fitted hand. Their axes stay fixed to the pressure pose.
    seatedFinger=vec4(fit.xyz*1000.,gripPressure*seatPath.y);
    if (side==0 && seatFit.z>.5)
      fit.xyz+=stockRelief(fit.xyz)*smoothstep(-25.,35.,a);
    if (side==0 && seatMove.z>0. && seatMove.x>0.) {
      // The thumb clears the breech by straightening its distal joint,
      // while keeping the web low. The three outside fingers
      // loosen first at the outer knuckles then fan beneath the stock.
      vec3 closed=fit.xyz;
      float r=abs(position.x);
      float lift=seatMove.x*smoothstep(10.,50.,a);
      if (r<.540) {
        float roll=(1.-smoothstep(.499,.539,r))*lift;
        float tip=smoothstep(.001,.023,closed.x);
        openJoint(fit.xy,n.xy,vec2(.012,.014),.89*tip*roll);
        openJoint(fit.xz,n.xz,vec2(-.037,-.063),-.24*roll);
        openJoint(fit.xy,n.xy,vec2(-.037,.016),.414*roll);
        // Delay the thumb spread until the stock reaches the web.
        float tuck=1.-smoothstep(.822,.87,seatPath.x);
        openJoint(fit.yz,n.yz,vec2(.002,-.085),.27*roll*tuck);
      } else {
        float roll=smoothstep(.546,.576,r)*(1.-smoothstep(-.030,-.006,closed.z))*lift;
        float row=smoothstep(.037,.087,-closed.z);
        float outer=smoothstep(-.010,.018,closed.x)*roll;
        openJoint(fit.xy,n.xy,vec2(.003,-.040-.014*row),-(.61+.075*row)*outer);
        openJoint(fit.xz,n.xz,vec2(-.037,-.063),.48*roll);
        openJoint(fit.xy,n.xy,vec2(-.037,-.034),-.79*roll);
        // Keep a soft bend in the index until it enters the guard.
        float indexCurl=smoothstep(-.029,-.013,closed.z)*smoothstep(81.,145.,a);
        indexCurl*=lift*(1.-smoothstep(.825,.900,seatPath.x));
        openJoint(fit.yz,n.yz,vec2(-.019,-.008),.49*indexCurl);
        openJoint(fit.xz,n.xz,vec2(-.041,.044),-.44*indexCurl);
      }
    }
    if (a<44.) {
      float w=1.-smoothstep(-46.,14.,a);
      // Spread the trigger hand's turn over the wrist instead of
      // folding the inner ring against the base of the palm on draw.
      float bend=side==0 ? 1.-smoothstep(.91,.986,seatArm[side].w) : 0.;
      float t=clamp((44.-a)/90.,0.,1.);
      w=mix(w,mix(t,smoothstep(0.,1.,t),.15),bend);
      vec4 q=normalize(mix(vec4(0.,0.,0.,1.),seatArm[side],w));
      vec3 u=fit.xyz-seatWrist[side];
      u+=2.*cross(q.xyz,cross(q.xyz,u)+q.w*u);
      float sinkAmount=.26*w+.22*bend*w*(1.-w);
      // Only compress the support wrist where it enters the sleeve.
      // The visible heel must retain the fitted palm's natural width.
      if (side==1) sinkAmount*=1.-smoothstep(-35.,-18.,a);
      if (side==0 && seatMove.z>0.) sinkAmount*=1.-.45*seatMove.x;
      fit.xyz=seatWrist[side]+u*(1.-sinkAmount)+seatRim[side]*w;
      n+=2.*cross(q.xyz,cross(q.xyz,n)+q.w*n);
    }
    if (side==1) fit.z+=seatMove.w*smoothstep(-44.,21.,a);
    closedGrip=fit.xyz;
    seatedPoint=(seatFrame[side]*vec4(fit.xyz,1.)).xyz;
    if (seatPath.x<=0.) seatedPoint+=seatArc[side]*smoothstep(-36.,68.,a);
    objectNormal=mix(objectNormal,mat3(seatFrame[side])*n,gripPressure*seatPath.y);
  }
`;
