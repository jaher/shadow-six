// The Green Beret rolls his sleeves above the elbow. Shape the existing
// cuff rings once at load. Their first edge is the actual wrist, with the
// exact palm/knuckle fit and all forty seams from the hand bake intact.
import { MathUtils, Vector3 } from 'three';

const bell = x => Math.exp(-x*x);

const n=40, rings=63;

export function forearm(g, arms=1) {
  const {position:p,cloth}=g.attributes;
  let skin=0;
  while (skin<p.count && !cloth.getW(skin)) skin++;
  if ((arms!==1 && arms!==2) || p.count-skin!==arms*n*rings)
    throw Error('Expected 63 rings per cuff');
  for (let i=0;i<arms;i++) {
    const start=skin+i*n*rings;
    fit(g,start,skin,arms===2);
  }
  // The decoded normals occupy signed bytes. Accumulate in floats.
  g.deleteAttribute('normal');
  g.computeVertexNormals();
  g.boundingBox=g.boundingSphere=null;
}

function fit(g,start,skin,pair) {
  const {position:p,cloth,faceDir}=g.attributes;
  const edge=g.index.count-(p.count-start)*6;
  const wrist=new Vector3(), axis=new Vector3(), u=new Vector3(), v=new Vector3();
  const a=new Vector3(), b=new Vector3();
  const lip=i=>g.index.getX(edge+6*i+1);
  for(let i=0;i<n;i++) {
    wrist.add(a.fromBufferAttribute(p,lip(i)));
    axis.add(b.fromBufferAttribute(p,start+n*(rings-1)+i));
  }
  wrist.divideScalar(n);
  axis.divideScalar(n).sub(wrist).normalize();
  u.set(0,1,0).cross(axis).normalize();
  v.crossVectors(axis,u);
  // The sleeve is oriented for the cloth seam. The cut wrist can be
  // rolled almost a half-turn from that frame. Measure the phase of
  // its forty edges and the broad axis of this specific hand instead.
  const step=2*Math.PI/n;
  let cosPhase=0,sinPhase=0,anisotropy=0,cross=0;
  for(let i=0;i<n;i++) {
    a.fromBufferAttribute(p,lip(i)).sub(wrist);
    const x=a.dot(u),y=a.dot(v),r=Math.atan2(y,x)+step*i;
    cosPhase+=Math.cos(r); sinPhase+=Math.sin(r);
    anisotropy+=x*x-y*y; cross+=2*x*y;
  }
  const phase=Math.atan2(sinPhase,cosPhase),broad=.5*Math.atan2(cross,anisotropy);
  const section=new Vector3();
  // The old cuff cast a close dark ring partway up this wrist.
  for(let i=0;i<skin;i++) {
    // The two-hand carry keeps each palm on its own side of the case.
    if (pair && p.getX(i)*wrist.x<0) continue;
    const dist=a.fromBufferAttribute(p,i).sub(wrist).dot(axis);
    const shade=faceDir.getW(i);
    faceDir.setW(i,MathUtils.lerp(shade,.98,MathUtils.smoothstep(dist,-21,2)));
  }
  for(let i=0;i<n;i++) {
    const first=start+i;
    a.fromBufferAttribute(p,lip(i)).sub(wrist);
    const d=phase-step*i,x=Math.cos(d),y=Math.sin(d),t0=a.dot(axis);
    const inner=(1+Math.cos(d-.58))*.5,outer=(1+Math.cos(d+1.74))*.5;
    const edgePeak=(.5+.5*Math.cos(2*(d-broad)))**8;
    const muscle=4.6*inner**9+3.1*outer**5;
    for(let j=0;j<rings;j++) {
      const k=first+n*j, t=(j+1)*5.2;
      // Pronator and extensor masses peak just below the elbow. Leave
      // the flexor hollow under the wrist, no abrupt cuff step.
      const bulb=bell((t-167)/94), braid=bell((t-105)/91);
      const taper=MathUtils.smoothstep(t,185,252);
      // Carry the wrist volume into the angled pair. Ease the axis
      // towards the case without moving either seam or contact point.
      const fore=pair ? 1.85*bell((t-26)/38) : 0;
      const r=fore+25.2+9.2*MathUtils.smoothstep(t,0,137)+8.2*bulb+5.8*taper;
      const ridge=Math.cos(2*(d-broad)+.45*braid);
      const styloid=1.2*edgePeak*bell((t-14)/19);
      const width=r+styloid+ridge*(2.9-.9*bulb)+
        bulb*muscle+.85*braid*Math.sin(3*d-1.17*braid);
      b.copy(a).addScaledVector(axis,t)
        .lerp(section.set(0,0,0).addScaledVector(u,x*width + 4*bulb)
          .addScaledVector(v,y*width-1.7*braid)
          .addScaledVector(axis,t+t0*(1-taper)),MathUtils.smoothstep(t,0,36));
      if (pair) b.x-=Math.sign(wrist.x)*10*MathUtils.smoothstep(t,0,98);
      b.add(wrist);
      p.setXYZ(k,b.x,b.y,b.z);
      // The same axial material frame as the long sleeve. The free
      // edge remains 36 cm beyond the wrist and projects off screen.
      cloth.setXYZW(k,x*width,y*width,t+34,.043);
      faceDir.setXYZW(k,x,y,0,.98);
    }
  }
}
