// Smooth, contiguous furniture for close-up rifles. One cross-section
// controls both cheeks, the comb and toe, so the grain never runs into
// the end cap of an intersecting piece of wood. Same units as field-arms.
import { BufferGeometry, Float32BufferAttribute } from 'three';

// Shape-preserving cubic interpolation. Avoid rounding *through* the
// contact surface of the thumb when blending a steep slope into a flat.
function slope(a,b,c,k) {
  if(!a) return (c[k]-b[k])/(c[0]-b[0]);
  if(!c) return (b[k]-a[k])/(b[0]-a[0]);
  const u=(b[k]-a[k])/(b[0]-a[0]),v=(c[k]-b[k])/(c[0]-b[0]);
  return u*v>0?2*u*v/(u+v):0;
}

// Station: [along, underside, top, half-width, corner X, corner Y].
// Compute normals from the tangent at each station. The
// valleys have short quads beside much longer ones, especially at a ferrule.
export function contour(sections, steps=4, arc=5, unwrap=false) {
  const position=[], normal=[], uv=[], index=[];
  const ring=4*(arc+1), stride=unwrap ? ring+1 : ring;
  for(let i=0;i<sections.length-1;i++) {
    const a=sections[i], b=sections[i+1], dz=b[0]-a[0];
    const x=a.map((_,k)=>slope(sections[i-1],a,b,k)*dz);
    const y=b.map((_,k)=>slope(a,b,sections[i+2],k)*dz);
    for(let h=i?1:0;h<=steps;h++) {
      const t=h/steps, u=1-t;
      const shape=a.map((p,k)=>p*u*u*(1+2*t)+b[k]*t*t*(1+2*u)+t*u*(x[k]*u-y[k]*t));
      const grad=a.map((p,k)=>(6*t*u*(b[k]-p)+x[k]*u*(1-3*t)+y[k]*t*(3*t-2))/dz);
      const [z,lo,hi,w,rx,ry]=shape;
      const start=position.length/3;
      for(let side=0;side<4;side++) for(let j=0;j<=arc;j++) {
        const angle=(side+j/arc)*Math.PI*.5;
        const c=Math.cos(angle),s=Math.sin(angle);
        const sx=side===0||side===3?1:-1, sy=side<2?1:-1;
        position.push(sx*w+(c-sx)*rx,(sy>0?hi:lo)+(s-sy)*ry,z);
        const nx=c*ry, ny=s*rx;
        const nz=-nx*(sx*grad[3]+(c-sx)*grad[4])-ny*(grad[sy>0?2:1]+(s-sy)*grad[5]);
        const d=Math.hypot(nx,ny,nz);
        normal.push(nx/d,ny/d,nz/d);
        const k=side*(arc+1)+j, id=start+k, next=start+(k+1)%stride;
        uv.push(k/ring,z*.001);
        if(start) index.push(id-stride,next-stride,id, id,next-stride,next);
      }
      // The tactical albedo, normal and ORM share the same unwrapped
      // UVs. Give the last strip its own end instead of sampling the
      // whole grain backwards in one triangle.
      if (unwrap) {
        const i=start*3;
        position.push(position[i],position[i+1],position[i+2]);
        normal.push(normal[i],normal[i+1],normal[i+2]);
        uv.push(1,z*.001);
      }
    }
  }
  const last=position.length/3-stride;
  for(const end of [0,last]) {
    const first=position.length/3;
    for(let k=0;k<ring;k++) {
      const a=(k+end)*3;
      position.push(position[a],position[a+1],position[a+2]);
      normal.push(0,0,end?1:-1);
      uv.push(position[a]*.001,position[a+1]*.001);
      if(k>1) {
        const i=first+k;
        if(end) index.push(first,i-1,i);
        else index.push(first,i,i-1);
      }
    }
  }
  const mesh=new BufferGeometry();
  mesh.setAttribute('position',new Float32BufferAttribute(position,3));
  mesh.setAttribute('normal',new Float32BufferAttribute(normal,3));
  mesh.setAttribute('uv',new Float32BufferAttribute(uv,2));
  return mesh.setIndex(index);
}
