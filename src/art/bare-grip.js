// The Green Beret rolls his sleeves above the elbow. Shape the existing
// cuff rings once at load. Their first edge is the actual wrist, with the
// exact palm/knuckle fit and all forty seams from the hand bake intact.
import { MathUtils, Vector3 } from 'three';

const bell = x => Math.exp(-x*x);

export function forearm(g) {
  const {position:p, cloth, faceDir} = g.attributes;
  let start=0;
  while (start<p.count && !cloth.getW(start)) start++;
  const n=40, rings=(p.count-start)/n;
  if (rings!==63) throw Error('Expected a single cuff with 63 rings');
  const edge=g.index.count-n*rings*6;
  const wrist=new Vector3(), axis=new Vector3(), u=new Vector3(), v=new Vector3();
  const a=new Vector3(), b=new Vector3();
  const lip=i=>g.index.getX(edge+6*i+1);
  for(let i=0;i<n;i++) {
    wrist.add(a.fromBufferAttribute(p,lip(i)));
    axis.add(b.fromBufferAttribute(p,p.count-n+i));
  }
  wrist.divideScalar(n);
  axis.divideScalar(n).sub(wrist).normalize();
  u.set(0,1,0).cross(axis).normalize();
  v.crossVectors(axis,u);
  const section=new Vector3();
  // The old cuff cast a close dark ring partway up this wrist.
  for(let i=0;i<start;i++) {
    const dist=a.fromBufferAttribute(p,i).sub(wrist).dot(axis);
    const shade=faceDir.getW(i);
    faceDir.setW(i,MathUtils.lerp(shade,.98,MathUtils.smoothstep(dist,-21,2)));
  }
  for(let i=0;i<n;i++) {
    const first=start+i, root=lip(i);
    a.fromBufferAttribute(p,root).sub(wrist);
    const x=cloth.getX(first)/36, y=cloth.getY(first)/36;
    const t0=a.dot(axis), d=Math.atan2(y,x);
    const inner=bell((d-.58)/.62), outer=bell((d+1.74)/.91);
    for(let j=0;j<rings;j++) {
      const k=first+n*j, t=(j+1)*5.2;
      // Pronator and extensor masses peak just below the elbow. Leave
      // the flexor hollow under the wrist, no abrupt cuff step.
      const bulb=bell((t-167)/94), braid=bell((t-105)/91);
      const taper=MathUtils.smoothstep(t,185,252);
      const r=24.2 + 9.1*MathUtils.smoothstep(t,0,120) + 10*bulb + 5.7*taper;
      const twist=d-.39*braid, channel=Math.sin(3*twist+.2)*braid;
      const width=r+bulb*(5.1*inner+3.3*outer)+channel;
      b.copy(a).addScaledVector(axis,t)
        .lerp(section.set(0,0,0).addScaledVector(u,x*width + 4*bulb)
          .addScaledVector(v,y*(.91*width - 2*channel)-1.7*braid)
          .addScaledVector(axis,t+t0*(1-taper)),MathUtils.smoothstep(t,0,42));
      b.add(wrist);
      p.setXYZ(k,b.x,b.y,b.z);
      // The same axial material frame as the long sleeve. The free
      // edge remains 36 cm beyond the wrist and projects off screen.
      cloth.setXYZW(k,x*width,y*width,t+34,.043);
      faceDir.setXYZW(k,x,y,0,.98);
    }
  }
  // The decoded normals occupy signed bytes. Accumulate in floats.
  g.deleteAttribute('normal');
  g.computeVertexNormals();
  g.boundingBox=g.boundingSphere=null;
}
