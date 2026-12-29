// Round the cast iron palm prop to the existing icon and hand envelope.
// Offline only, in the upright millimetre frame of the inventory model.
import { BufferGeometry, Color, Float32BufferAttribute, Vector3 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const {PI,abs,cos,sin,max,min}=Math;
const levels=[-44,-30,-15,0,15,30,44];
const smooth=x=>x<=0?0:x>=1?1:x*x*(3-2*x);
const pitch=PI/4;

function casting(radius) {
  const p=[], n=[], tint=[], alloy=[], index=[];
  const dark=new Color(0x434630), olive=new Color(0x636846), paint=new Color();
  const point=new Vector3(), tangent=new Vector3(), slope=new Vector3(), scratch=new Vector3();
  let recess, wear;
  function surface(v,angle,z) {
    const r=radius(z);
    // Round the corners where the horizontal and vertical grooves meet.
    // Fade them into the unbroken shoulders at the two ends.
    const u=abs(angle/pitch-Math.round(angle/pitch))*pitch*r;
    const h=abs(z-15*max(-2,min(2,Math.round(z/15))));
    const meet=max(0,1-abs(u-h)/1.55);
    const d=max(0,min(u,h)-.39*meet*meet);
    const fade=1-smooth((abs(z)-37.2)/5.1);
    recess=fade*max(0,1-(d/1.82)**2)**3;
    wear=fade*smooth((d-.68)/1.11)*(1-smooth((d-2.14)/1.71));
    const cast=.042*sin(angle*14+z*.55)*cos(angle*9-z*.47);
    const R=r-1.82*recess+cast;
    return v.set(R*cos(angle),R*sin(angle),z);
  }

  // Use denser samples at the lip of each recess. A common normal on
  // each side of a shared vertex keeps the highlight in the surface.
  const zs=[];
  for(let j=0;j<6;j++) {
    const a=levels[j], b=levels[j+1];
    if(j===0) zs.push(a,-42,-39);
    else zs.push(a,a+.57,a+1.68);
    zs.push((a+b)*.5);
    if(j===5)zs.push(39,42,b);
    else zs.push(b-1.68,b-.57);
  }
  const ring=64, edge=[0,.57,1.64,3.4];
  for(const z of zs)for(let i=0;i<ring;i++) {
    const k=i%8, section=Math.floor(i/8);
    const offset=k===4?pitch/2:k<4?edge[k]/radius(z):pitch-edge[8-k]/radius(z);
    const a=section*pitch+offset;
    surface(tangent,a+.006,z).sub(surface(scratch,a-.006,z));
    surface(slope,a,z+.12).sub(surface(scratch,a,z-.12));
    tangent.cross(slope).normalize();
    surface(point,a,z);
    const variation=sin(11*a+.28*z)*cos(.24*z-6*a);
    paint.copy(olive).lerp(dark,recess*.8).multiplyScalar(.98+.115*variation+.078*wear);
    p.push(...point.toArray());
    n.push(...tangent.toArray());
    tint.push(...paint.toArray());
    alloy.push(7,.17*(1-recess)+wear*(.58+.17*variation));
    const cur=p.length/3-1, next=i+1===ring?cur-i:cur+1;
    if(cur>=ring)index.push(cur-ring,next-ring,cur,cur,next-ring,next);
  }
  // Close the shoulders with separate, flat normals.
  for(const s of [-1,1]) {
    const cap=p.length/3, base=s<0?0:(zs.length-1)*ring;
    for(let i=0;i<ring;i++) {
      const t=3*(base+i);
      p.push(p[t],p[t+1],p[t+2]);
      n.push(0,0,s);
      tint.push(...dark.toArray());
      alloy.push(7,.1);
      if(i>1)index.push(cap,cap+i-(s>0?1:0),cap+i-(s<0?1:0));
    }
  }
  const g=new BufferGeometry();
  for(const [key,data,stride] of [['position',p,3],['normal',n,3],['color',tint,3],['alloy',alloy,2]])
    g.setAttribute(key,new Float32BufferAttribute(data,stride));
  return g.setIndex(index);
}

export function millsBody(trim,radius) {
  // Rest the thumb on a high shoulder, clear of the recessed crossing.
  const body=casting(radius).rotateZ(-PI/36);
  const union=mergeGeometries([body,trim]);
  body.dispose();
  trim.dispose();
  return union;
}
