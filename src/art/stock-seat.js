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
  }
  return out;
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
const wrist=[v(-.047,.005,-.089),v(.054,-.057,.262),v(-.034,-.066,.391)];
const rim=[v(-.0397,-.0145,-.0314),v(.0107,-.0209,-.0259),v(-.0132,-.0189,-.0210)];

export function stockSeat(mesh) {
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
    if(side && carry && !h._lowKnee) {
      // Ease the thumb around the opposite cuff before closing the
      // fingers. The same curve releases them in reverse on recovery.
      d.multiplyScalar(1-smoothstep(amount,0,.19));
      const clearance=smoothstep(amount,.03,.122)*(1-smoothstep(amount,.14,.249));
      d.addScaledVector(arm.setFromMatrixColumn(gun,0),.054*clearance);
    }
    const fold=smoothstep(amount,0,alt ? .46 : side ? .18 : h.drawGrip ? .30 : .116);
    // The trigger wrist turns nearly half a revolution. Start the turn
    // on reach, before the pull onto the grip moves the wrist itself.
    const reach=h.drawGrip ? smoothstep(h.drawGrip[0],.09,.90) : smoothstep(phase,.78,.883);
    const angle=side || alt ? fold : Math.max(fold,reach);
    const pressure=alt ? smoothstep(amount,0,.45) : smoothstep(angle,0,.55);
    if (pressure<=.00001) return;
    weight.setComponent(side,pressure);
    current[side]=wrist[key];
    // Interpolate in the frame of the palm. Roll early on approach so
    // the back of a nearly closed fist does not pass through the stock.
    spin.set(turn.x*angle,turn.y*angle,turn.z*angle,1+angle*(turn.w-1)).normalize();
    centre.copy(pivot).lerp(target,fold).sub(arm.copy(pivot).applyQuaternion(spin));
    r.makeRotationFromQuaternion(spin).setPosition(centre).multiply(align);

    // Redirect the inner ring along the animated forearm. Only this
    // hidden portion narrows, and the same points stay inside the cuff.
    spin.setFromRotationMatrix(rot.extractRotation(r)).invert();
    e.setFromMatrixPosition(elbow.matrixWorld).sub(pivot).applyQuaternion(spin).normalize();
    twist[side].setFromUnitVectors(arm.copy(rim[key]).normalize(),e);
    e.multiplyScalar(.052-.74*rim[key].length());
    if (h._lowKnee && !side && !carry) {
      // On the steeper rise the wrist passes beside the butt before
      // the fingers close. Keep the inner seam outside the wood.
      e.x-=.026*smoothstep(phase,.71,.835)*(1-smoothstep(phase,.89,.97));
    }
    r.premultiply(mesh.bindMatrixInverse);

    // The fingers open around the bands during the hand-over and leave
    // the fore-end below the incoming support palm.
    if (side) return;
    const lift=4*fold*(1-fold);
    if(alt && h.swivelGrip) d.set(-.059,.082,0).multiplyScalar(lift);
    else if(alt) d.set(0,-.094,0).multiplyScalar(smoothstep(phase,.448,.568)*smoothstep(amount,.12,.68));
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
    reset() {weight.set(0,0,0);},
    start(h,carry,level) {
      path.set(h.stockPhase ?? -1,level);
      gun.multiplyMatrices(mesh.bindMatrixInverse,h.weapon.matrixWorld);
      const z=h.foreEndSlide??0, roll=carry&&h.swivelGrip?.elements;
      weight.z=+carry;
      // Bring the open left hand from below as the stock approaches.
      // Make the correction before the fingers curl, including the
      // frames when the left hand is free of the grip palette.
      const phase=path.x;
      const approach=carry && !h._lowKnee && h._clipName!=='get_up' ?
        smoothstep(phase,.24,.401)*(1-smoothstep(phase,.46,.609)) : 0;
      shift[1].setFromMatrixColumn(gun,1).multiplyScalar(-.036*approach);
      if (carry && !h._lowKnee && h._clipName==='get_up') {
        const exit=smoothstep(phase,.26,.328)*(1-smoothstep(phase,.392,.44));
        shift[1].setFromMatrixColumn(gun,0).multiplyScalar(-.025*exit);
      }
      tube.set(roll?roll[0]:1,roll?roll[1]:0,carry&&h.stockPhase!=null?h.handShift*1000:0,
               MathUtils.clamp(z,-.12,-.106)-z);
    },
    shader(sh) {
      const fields={seatFrame:frame,seatArm:twist,seatRim:sink,seatWrist:current,seatArc:shift,seatFit:weight,seatMove:tube,seatPath:path,seatGun:gun};
      for (const [name,value] of Object.entries(fields)) sh.uniforms[name]={value};
      if (sh.fragmentShader) sh.fragmentShader='#define SEATED_STOCK\nvarying vec4 seatedFinger;\n'+sh.fragmentShader;
      sh.vertexShader=header+sh.vertexShader
        .replace('#include <skinnormal_vertex>',normal)
        .replace('#include <skinning_vertex>',`#include <skinning_vertex>
          if (gripPressure>0.) {
            transformed=mix(transformed,seatedPoint,gripPressure*seatPath.y);
            // Uncurl only in transit, in the frame of the actual rifle.
            float f=grasp/seatPath.y;
            if (f<.46 && seatAlong> -26.) {
              vec3 motion=openGrip(side,seatAlong,f,gripPressure,closedGrip,transformed);
              transformed+=mat3(seatGun)*motion*seatPath.y;
            }
          }
          // During handover redirect the sleeve and wrist together.
          // Applying the whole arc to the pads alone stretches the palm.
          if (abs(position.x)>.32 && seatPath.x>0. && seatFit.z>.5 && seatPath.y>0.) {
            vec3 d=vec3(abs(position.x),position.yz)*1000.-wristRoot;
            float a=dot(d,normalize(wristRoot-elbowRoot));
            float reach=side==0 ? seatFit.x : 1.;
            transformed+=seatArc[side]*(reach*seatPath.y*smoothstep(-220.,-70.,a));
          }`);
    },
  };
}

const header=/* glsl */ `
  varying vec4 seatedFinger;
  attribute float stockSlot;
  uniform mat4 seatFrame[2], seatGun;
  uniform vec2 seatPath;
  uniform vec4 seatArm[2], seatMove;
  uniform vec3 seatRim[2], seatWrist[2], seatArc[2], seatFit;

  // Approach arcs, in metres. Keep the palm at the cuff and let the
  // pads split around the wood before they come together on the stock.
  vec3 openGrip(int side,float a,float f,float pressure,vec3 pad,vec3 body) {
    float hand=smoothstep(-26.,60.,a);
    float u=smoothstep(0.,.115,f)*(1.-smoothstep(.22,.453,f))*hand;
    float d=smoothstep(0.,.095,f)*(1.-smoothstep(.14,.26,f))*hand;
    float x=2.*smoothstep(-.02,.02,pad.x)-1.;
    if (side==1) return vec3(.033*u*x,-.076*d,0.);

    if (seatFit.z>.5) {
      float opening=4.*pressure*(1.-pressure)*hand;
      if (seatPath.x>.4) return vec3(0.,-.033*opening,0.);
      vec3 row=seatGun[0].xyz;
      float at=dot(body-seatGun[3].xyz,row)/dot(row,row);
      return vec3(.026*opening*(2.*smoothstep(-.02,.02,at)-1.),0.,0.);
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
    float clear=smoothstep(0.,.04,f)*(1.-smoothstep(.044,.084,f))*hand;
    return vec3(u*mix(.028*x,-.059,blade)-.064*clear,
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
    if (seatMove.z<0.) {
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
      move.x+=(peel*4.+sweep*10.+lift*14.+4.*(1.-smoothstep(148.,172.,z)))*sign(p.x)*smoothstep(0.,16.,abs(p.x));
      move*=smoothstep(1.,30.,-seatMove.z);
    }
    return vec3(move*.001,0.);
  }
`;

const normal=/* glsl */ `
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
      fit.xyz=seatWrist[side]+u*(1.-.26*w-.22*bend*w*(1.-w))+seatRim[side]*w;
      n+=2.*cross(q.xyz,cross(q.xyz,n)+q.w*n);
    }
    if (side==1) fit.z+=seatMove.w*smoothstep(-44.,21.,a);
    closedGrip=fit.xyz;
    seatedPoint=(seatFrame[side]*vec4(fit.xyz,1.)).xyz;
    if (seatPath.x<=0.) seatedPoint+=seatArc[side]*smoothstep(-36.,68.,a);
    objectNormal=mix(objectNormal,mat3(seatFrame[side])*n,gripPressure*seatPath.y);
  }
`;
