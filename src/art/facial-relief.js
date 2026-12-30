// Sculpt in the original, undeformed space. Store only a signed displacement
// and the corresponding change of surface normal. The skinning pass picks up
// both before moving the head, and the shared tactical mesh never changes.
import * as THREE from 'three';
import { fitLips, needsLipFit } from './lip-fit.js';
import { fitLids, lidLine, lidSlope, cornerRise, overlap } from './eyelid-fit.js';

const {abs,exp,max,min,sign}=Math;
const smooth=THREE.MathUtils.smoothstep;
const bell=(a,b=0)=>exp(-a*a-b*b);
const clamp=(x,lo,hi)=>min(hi,max(lo,x));

// An adjustment to the original face, in mm. Positive Y points up.
// The three numbers are the cheek fullness, jaw spread and bridge projection.
const builds={
  sniper:[-.9,1.3,-1.8], greenberet:[.7,1.7,-.6], spy:[.1,-.6,-.3],
  driver:[-2.9,-2.1,-.8], marine:[.1,.8,.4], sapper:[.4,1.,-.6],
  tonino:[.85,-.8,-1.1], grethe:[1.3,-1.6,-.8],
};

export function sculptHead(g,eye,feature,id,source=g) {
  const {position:p,normal:n,_mask:mask}=g.attributes;
  const ex=abs(eye[0])*1000,ey=eye[2]*1000,ez=-eye[1]*1000;
  const nose=feature.x, lips=feature.y;
  const key=id.replace(/_burns|_disguise|_aux/,'');
  const [full,jaw,bridge]=builds[key]||[clamp((ex-30)*-.35,-1.4,1.4),.75,0];
  const scale=clamp(ex/30.5,.84,1.11);
  const contour=needsLipFit(id);
  const tilt=Math.sin(ey*.19+ez)*.65;
  const index=g.index.array, count=p.count;
  // Packed signed bytes instead of two extra floating point morph targets.
  // The fourth lanes store the blend weights for the blinking lids and jaw.
  const delta=new THREE.Int8BufferAttribute(new Int8Array(count*4),4,true);
  const turn=new THREE.Int8BufferAttribute(new Int8Array(count*4),4,true);
  const local=[], points=new Map(), lids=fitLids(source,id,delta);
  const mouth=fitLips(source,id,contour,delta);
  const chin=measureChin(p,mask,ey,ez,lips);
  const seal=restGap(p,n,mask,ey,ez,lips,contour);
  const lift=clamp((chin-112)*.49,-5.7,7.1);
  const ease=clamp((nose-47)*.47,-4.6,4.2);
  for (let i=0;i<count;i++) {
    const u=p.getX(i)*1000,y=p.getY(i)*1000-ey,z=p.getZ(i)*1000-ez;
    if (y< -195 || y>96 || z< -141 || abs(u)>113) continue;
    const skin=mask.getX(i)>.5, side=sign(u), x=abs(u), a=x/scale;
    if (!skin && (mask.getY(i)>.5 || z>13 || bell((x-ex)/19,y/11)*smooth(z,-6,4)<.032)) continue;
    // Use one differential across coincident UV splits, including the
    // centre of the lips and brow. Do not join the eyeball to the lid.
    // Head coordinates here fit in 16 bits per axis at 128 bins/mm.
    // The bin is just a lookup key. Compare the original positions so
    // a fine crease never welds to its neighbour. Preserve the skin bit.
    let point=(Math.round(u*128)*65536+Math.round(y*128))*131072+Math.round(z*128)*2+(+skin);
    let h=points.get(point);
    while (h && (h.u!==u || h.y!==y || h.z!==z)) h=points.get(point+=2);
    if (!h) {
      const front=smooth(z,-65,2);
      const down=-y,mid=smooth(down,39,104);
      const line=down-lips-.0031*a*a+.46*Math.cos(u*.36)-tilt*u*.029;
      const roll=bell(a/22);
      const cheek=bell((a-41)/18,(down-23)/16);
      const buccal=bell((a-43)/21,(down-55)/26);
      const brow=bell((x-ex)/23,(y-13+.011*(x-ex)**2)/8);
      const outer=bell((a-55)/22,(down-77)/26);
      const throat=smooth(down,106,143)*(1-smooth(down,157,195));
      const ear=smooth(a,58,72)*(1-smooth(down,28,56))*(1-smooth(z,-82,-52))*smooth(z,-134,-115);
      const rim=ear*bell((z+101)/18,(down-7)/21);
      const ridge=ear*bell((z+106)/9,(down-2)/10);
      const lobe=ear*bell((z+99)/13,(down-27)/13);
      const socket=bell((x-ex)/20,(down-.65)/11)*smooth(z,-16,1);
      // Angular variation comes from the source skeleton. Lift a long chin
      // from below in a broad arc and articulate the angle behind the jaw.
      let dx=side*(jaw*outer+(.83+full)*cheek+(full-.55)*buccal)*smooth(z,-87,-29);
      let dy=mid*lift*bell((down-chin)/35)*smooth(z,-81,-19);
      let dz=front*(2.1*brow+(1.74+full*.32)*cheek+(full-.71)*buccal);
      dx+=tilt*bell(a/42,(down-92)/33);
      dy+=side*tilt*cheek;
      dz+=front*(.52+side*tilt)*bell((a-30)/19,(y-30)/18);
      // Recess the globe and eyelids together. Move the upper fold and the
      // tarsal rim separately. The inner corner slopes towards the nose.
      dz-=2.48*socket;
      const lid=x-ex, arc=y+.019*lid*lid;
      const seated=smooth(z,-1,4.5)*(1-smooth(abs(lid),11.4,16.4));
      let open=0;
      if (!skin) {
        // Recess the edge of the globe behind the moving lid. The small
        // outer triangles below the globe can otherwise pierce the cheek.
        dz-=smooth(z,-7,4)*(.46+1.6*smooth(abs(y),4.,10.)+smooth(abs(lid),8,13));
      } else {
        const fold=bell(lid/14,(arc-6.55)/2.26);
        const rimUp=bell(lid/14,(arc-3.9)/1.61),rimDown=bell(lid/14,(y+5.25-.012*lid*lid)/1.93);
        dz+=(1.32*rimUp+.99*rimDown-1.16*fold)*smooth(z,-1,6);
        dy+=seated*(.016*lid-.71*rimUp+1.22*rimDown);
        // Roll the helix around its bowl, easing into the outer lobe.
        dx+=side*(.62*ear-1.8*rim+1.43*ridge+.75*lobe);
        dz+=.91*lobe-1.05*ridge;
        dy-=lobe*(1.82+side*tilt);
        // Tip, radix and alae retain the individual septum length. Avoid
        // sharpening the forward tip on profiles that already project.
        const b=y+nose;
        const tip=bell(a/10.8,(b-6)/8.7);
        const ala=bell((a-11.8)/5,(b-3.6)/5.1);
        const vault=bell((a-7.7)/3.7,(b-1.7)/2.32);
        const dorsum=bell(a/8.2,(b-23)/18);
        const face=smooth(z,6,20);
        dz+=face*((bridge-1.25)*dorsum+(-1.55+bridge-.72*ease)*tip+.64*ala-1.8*vault);
        dy+=face*(ease*bell(a/15,(b-6)/15)+.35*side*ala+1.05*vault);
        dx+=face*(side*(.67*ala-.59*dorsum)+.44*tilt*tip);
        // Keep the mouth corners anchored in the cheeks while turning
        // the vermilion out of the cleft. Under the lower lip the skin
        // turns back to create the labiomental fold.
        const upperLip=bell(a/21,(line+3.87-.62*Math.cos(.28*u))/3.1);
        const lowerLip=bell(a/19,(line-4.3)/3.8);
        const split=bell(a/22,line/1.45);
        const corner=bell((a-23)/4.2,(line+1)/3.6);
        const under=bell(a/18,(line-10.8)/4.2);
        const chinPad=bell(a/24,(down-chin+19)/13);
        const nasolabial=bell((a-18-(down-nose)*.41)/4.5,(down-nose-11)/16);
        const lipFront=smooth(z,5,17);
        const jawPart=smooth(down-seal.mid+.91*n.getY(i)-.0011*a*a,-.99,1.12);
        dy+=(jawPart-.25)*seal.width*bell(a/21,line/14)*smooth(z,6,16)*(contour ? .95 : 1);
        let flex=jawPart;
        if (contour) {
          // Opposing surface normals distinguish the lower lip even
          // on scans whose closed lips overlap in the bind pose.
          const lower=smooth(down-seal.mid+2.8*n.getY(i)-.0011*a*a,-1.2,1.2);
          const gap=max(seal.relief??1.5,3*smooth(a,6,17))*bell(a/34,line/7)*smooth(z,-8,9);
          const adjust=(.48-lower)*gap;
          flex+=(lower-jawPart)*bell(line/6);
          dy+=adjust;
          dz+=.255*adjust;
        }
        const lipRise=clamp((lips-70)*.34,-2.7,3.3);
        dy+=lipFront*(lipRise*bell(a/29,line/15)+.46*upperLip-.64*lowerLip+
          (side*tilt+.42)*bell((a-18)/8,line/6));
        dz+=lipFront*(1.97*upperLip+2.87*lowerLip-.45*split-1.12*corner-1.43*under-1.18*nasolabial);
        dz+=front*(2.32*chinPad-3.28*bell(a/30,(down-chin-7)/13));
        // Larynx, sternomastoid and transition into the upper chest.
        dz+=throat*smooth(z,-93,-48)*(2.84*bell(a/10,(down-148)/13)
          +2.58*bell((a-29+.23*(down-133))/8));
        const release=1-smooth(a,9,26);
        open=flex*smooth(z,-44,14)*(1-smooth(down,104,142))*
          max(.42*(1-smooth(a,22,53))*smooth(down,lips+2,lips+13),.88*release);
      }
      const v=new THREE.Vector3(dx,dy,dz).multiplyScalar(.001);
      h={u,y,z,v,lid:null,open,base:new THREE.Vector3(),next:new THREE.Vector3()};
      points.set(point,h);
    }
    local[i]=h;
    delta.setXYZ(i,h.v.x*100,h.v.y*100,h.v.z*100);
    if (mouth?.active && skin && !h.rim && abs(y+lips)<31 && abs(u)<47 && z> -40) {
      mouth.point(i,h,a,lips,seal.mid,n.getY(i));
    }
    // Include a fixed border. A long triangle at the outer corner can
    // have one stationary vertex several millimetres behind the lid.
    if (lids.active && skin && !h.lid && abs(x-ex)<23 && abs(y)<20 && z> -17) {
      h.lid=lids.point(+(u>0),x-ex,y,z,side*delta.getX(i)*10,delta.getY(i)*10,delta.getZ(i)*10);
    }
  }
  mouth?.finish(local,index);
  // Rotate the existing smooth normal by the change of local face normal,
  // preserving the authored crease normals and the smoothing across UV seams.
  const a=new THREE.Vector3(),b=a.clone(),c=a.clone(),d=a.clone(),e=a.clone(),f=a.clone();
  for (let t=0;t<index.length;t+=3) {
    const i=index[t],j=index[t+1],k=index[t+2],v=local[i],w=local[j],u=local[k];
    if (!(v&&w&&u)) continue;
    if (v.lid && w.lid && u.lid) lids.face(v.lid,w.lid,u.lid);
    a.fromBufferAttribute(p,i);b.fromBufferAttribute(p,j);c.fromBufferAttribute(p,k);
    d.subVectors(b,a);e.subVectors(c,a);f.crossVectors(d,e);
    v.base.add(f);w.base.add(f);u.base.add(f);
    b.add(w.v);c.add(u.v);a.add(v.v);
    d.subVectors(b,a);e.subVectors(c,a);f.crossVectors(d,e);
    v.next.add(f);w.next.add(f);u.next.add(f);
  }
  lids.finish();
  const rotation=new THREE.Quaternion();
  for (let i=0;i<count;i++) {
    const h=local[i];if (!h) continue;
    a.fromBufferAttribute(n,i);
    if (h.base.lengthSq()>1e-21 && h.next.lengthSq()>1e-21) {
      rotation.setFromUnitVectors(h.base.normalize(),h.next.normalize());
      if (rotation.w>.91) b.copy(a).applyQuaternion(rotation).sub(a);
      else b.set(0,0,0);
    } else b.set(0,0,0);
    turn.setXYZW(i,b.x,b.y,b.z,h.open);
    if (h.lid) lids.bind(i,h.lid);
  }
  lids.save();
  g.setAttribute('faceShift',delta);
  g.setAttribute('faceTurn',turn);
}

// Some soldiers were exported open-mouthed. Opposed normals on the
// inner lip surfaces give the opening independently of face scale.
function restGap(p,n,mask,ey,ez,lips,contour) {
  let top=-Infinity,bottom=Infinity;
  for (let i=0;i<p.count;i++) {
    if (!mask.getX(i) || abs(p.getX(i))>.0035) continue;
    const y=ey-p.getY(i)*1000,z=p.getZ(i)*1000-ez;
    if (z<12 || z>26 || abs(y-lips)>9) continue;
    if (n.getY(i)<-.62 && y<lips+2.5) top=max(top,y);
    if (n.getY(i)>.62 && y>lips-2.5) bottom=min(bottom,y);
  }
  const gap=bottom-top;
  if (contour && gap<12 && gap> -5) {
    return {width:max(0,gap-.94),mid:(top+bottom)/2,relief:clamp(.8-gap,0,2.6)};
  }
  return gap<12 && gap>0 ? {width:max(0,gap-.94),mid:(top+bottom)/2} : {width:0,mid:lips};
}

function measureChin(p,mask,ey,ez,lips) {
  let bottom=lips+25;
  for (let i=0;i<p.count;i++) {
    if (!mask.getX(i) || abs(p.getX(i))>.014 || p.getZ(i)*1000<ez-6) continue;
    const y=ey-p.getY(i)*1000;
    if (y<lips+61) bottom=max(bottom,y);
  }
  return bottom;
}

// The mixer can be frozen or still playing a standing pose when the round
// arrives. Drive the eyelids on the same clock as the displayed fall. An
// already fallen actor can first acquire their close mesh during a zoom.
export function restEyes(portrait, unit, dt, waiting) {
  const lid = portrait.lids;
  if (!lid) return;
  const down = unit.alive === false ? !waiting : unit.ko && !unit.puppetOf;
  const t = portrait.lidPhase;
  if (t == null || !portrait.active) portrait.lidPhase = down ? 1 : 0;
  else if (down ? t < 1 : t > 0)
    portrait.lidPhase = down ? Math.min(1, t + dt / .16) : Math.max(0, t - dt / .22);
  else return;
  const k = portrait.lidPhase;
  lid.value = k*k*(3-2*k);
}

// A single interpolation factor moves the complete sculpt into view. Clock
// and speech are local to a particular head, never shared by the mesh cache.
export function animateHead(sh,weight,clock,speech,rest) {
  sh.uniforms.faceMix=weight||{value:1};
  sh.uniforms.faceTime=clock||{value:0};
  sh.uniforms.mouthOpen=speech||{value:0};
  sh.uniforms.restLids=rest||{value:0};
  sh.vertexShader=/* glsl */ `
    attribute vec4 faceShift, faceTurn;
    uniform float faceMix, faceTime, mouthOpen, restLids;
  `+sh.vertexShader.replace('#include <beginnormal_vertex>',`
    #include <beginnormal_vertex>
    float facialDetail=faceMix;
    ${weight ? '' : 'facialDetail*=1.-smoothstep(3.4,4.95,distance(modelMatrix[3].xz,cameraPosition.xz));'}
    objectNormal = normalize(objectNormal + faceTurn.xyz*facialDetail);
  `).replace('#include <begin_vertex>',`
    #include <begin_vertex>
    vec3 jawShift = faceShift.xyz*.010;
    vec3 qFace=vec3(abs(position.x),position.yz)*1000.-fieldEye;
    if (abs(qFace.y)<18. && abs(qFace.x)<22. && qFace.z> -11. && (faceTime>0. || restLids>0.)) {
      float phase = mod(faceTime+fract(.127*fieldEye.y)*1.71,4.63);
      float blink = smoothstep(3.5,3.577,phase)*(1.-smoothstep(3.603,3.737,phase));
      blink=max(blink,restLids);
      vec3 rim = qFace + 1000.*jawShift*vec3(sign(position.x),1.,1.);
      float shut = ${lidLine} + rim.x*${cornerRise} - ${overlap}*(rim.z - (${lidSlope})*rim.y);
      float travel = (shut - rim.y)*.001;
      jawShift.yz += vec2(1.,${lidSlope})*(travel*faceShift.w*blink);
      if (_mask.x+_mask.y<.5 && qFace.z<12.) jawShift.z-=.0026*blink;
    }
    jawShift.yz -= vec2(.0051,.0013)*mouthOpen*faceTurn.w;
    transformed += facialDetail*jawShift;
  `);
}

// Sample just the centre strip in bind space. The overhang of the nose
// varies by over a centimetre across the cast. The two lips face one
// another either side of a narrow cleft. Ignore the inside of the mouth.
export function profile(geometry, eye, id) {
  const {position:p, normal:n, _mask:mask} = geometry.attributes;
  let base = 0, lip = 0, count = 0;
  // On the shortest heads both lips can lie 58–61 mm below the
  // eyes. Require opposed normals there so the nose cannot qualify.
  let short = 0, samples = 0, upper = false, lower = false;
  for (let i=0; i<p.count; i++) {
    if (!mask.getX(i) || Math.abs(p.getX(i))>.006) continue;
    const down = (eye[2]-p.getY(i))*1000, front = (eye[1]+p.getZ(i))*1000;
    if (front>30 && down>32 && down<59) base = Math.max(base,down);
    if (front<=16 || front>=23 || down>=83 || down<=55 || abs(n.getY(i))<=.72) continue;
    if (down>62) { lip+=down; ++count; }
    else {
      upper ||= n.getY(i)<0;
      lower ||= n.getY(i)>0;
      short+=down;
      ++samples;
    }
  }
  const maturity = {sniper:.91,driver:.7,greenberet:.62,sapper:.86,marine:.44,
    spy:.73,civ_tram_driver:.65,prisoner_oldman:1,gilbert:1};
  if (upper && lower && count<2) { lip=short; count=samples; }
  return new THREE.Vector3(base || 49, count ? lip/count : 72, maturity[id] ?? .46);
}
