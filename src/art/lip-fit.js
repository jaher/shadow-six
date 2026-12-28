// Correct the thin double surface where the lips meet. Work in bind
// space in millimetres, quantizing to the two existing signed byte
// attributes. The same correction is used across UV splits.
import { MathUtils } from 'three';
import { avoid, stayOpen } from './eyelid-fit.js';

const { abs, min, max, round, ceil } = Math;
const { clamp, smoothstep } = MathUtils;
const fitted = new WeakMap();

// These are the casts with coincident or crossed lip surfaces in the
// open or talking pose. Keep the other measured portraits unchanged.
const costumes = new Set([
  'greenberet','driver','driver_burns','marine','marine_diver','spy_disguise',
  'prisoner_worker','prisoner_farmhand','grethe','grethe_aux','informer',
  'colonel_bust','general_schleper',
]);

export function needsLipFit(id) {
  return /_v\d+$/.test(id) || costumes.has(id);
}

// Cache only corrected vertices. The body can be released as soon as
// the last instance of the GLB is dropped. No second mesh or draw call.
export function fitLips(source, id, contour, delta) {
  // Only the Sniper's outer corner needs a smaller speaking excursion.
  // Leave its neutral positions and normals alone.
  if (!contour && id !== 'sniper') return null;
  const saved = fitted.get(source);
  if (saved && saved.id === id && saved.count === delta.count) {
    return { active:false, finish(local) { apply(local, delta, saved.changes); } };
  }
  const points = [];
  return {
    active:true,
    point(i, h, a, line, mid, ny) {
      const { u, y, z } = h;
      h.rim = {
        id:points.length, x0:u, y0:y, zz:z,
        x:u + delta.getX(i)*10, y:y + delta.getY(i)*10, z:z + delta.getZ(i)*10,
        release:round(h.open*127)/127, line, ny,
        lower:smoothstep(-y - mid + 2.8*ny - .0011*a*a, -1.2, 1.2),
        d:+(abs(y+line)<9 && z> -2 && abs(u)<30),
        side:0, u:0, v:0, z0:0, shift:0, moved:false, changed:false,
        sx:0, sy:0, sz:0, n:0,
      };
      points.push(h.rim);
    },
    finish(local,index) {
      const tri = [];
      for (let i=0;i<index.length;i+=3) {
        const a=local[index[i]]?.rim;
        if (!a) continue;
        const b=local[index[i+1]]?.rim, c=local[index[i+2]]?.rim;
        if (b && c) tri.push(a,b,c);
      }
      if (contour) {
        smoothCorners(tri,points);
        separateLips(tri,points);
        for (let pass=0;pass<8;++pass) {
          let moved=false;
          for (let i=0;i<tri.length;i+=3) {
            if (stayOpen(tri[i],tri[i+1],tri[i+2],true)) moved=true;
          }
          if (!moved) break;
        }
      }
      for (let pass=0;pass<16;++pass) {
        let moved=false;
        for (let i=0;i<tri.length;i+=3) {
          const a=tri[i], b=tri[i+1], c=tri[i+2];
          if (limitSpeech(a,b,c,0) || limitSpeech(a,b,c,1) || limitSpeech(a,b,c,2)) moved=true;
        }
        if (!moved) break;
      }
      const writes=[];
      for (let i=0;i<local.length;i++) {
        const p=local[i]?.rim;
        if (!p || !(p.changed || p.moved)) continue;
        const x=round((p.x-p.x0)*12.7), y=round((p.y-p.y0)*12.7), z=round((p.z-p.zz)*12.7);
        writes.push(i*2 + +p.moved, (x&255) | ((y&255)<<8) | ((z&255)<<16) | (round(p.release*127)<<24));
      }
      const changes=Uint32Array.from(writes);
      apply(local, delta, changes);
      fitted.set(source,{id, count:delta.count, changes});
    },
  };
}

function apply(local, delta, changes) {
  const bytes=delta.array;
  for (let i=0;i<changes.length;i+=2) {
    const key=changes[i], values=changes[i+1], index=key>>>1, h=local[index];
    h.open=(values>>>24)/127;
    if (!(key&1)) continue;
    const j=index*4;
    bytes[j]=values;
    bytes[j+1]=values>>>8;
    bytes[j+2]=values>>>16;
    h.v.set(bytes[j],bytes[j+1],bytes[j+2]).multiplyScalar(.01/127);
  }
}

// Round the corner without softening the central cleft. Quantize each
// adjustment so the winding checks below see exactly what the GPU sees.
function smoothCorners(tri,points) {
  for (let pass=0;pass<6;pass++) {
    for (const p of points) p.sx=p.sy=p.sz=p.n=0;
    for (let i=0;i<tri.length;i+=3) {
      for (let j=0;j<3;j++) {
        const a=tri[i+j], b=tri[i+(j+1)%3];
        a.sx+=b.x; a.sy+=b.y; a.sz+=b.z; ++a.n;
        b.sx+=a.x; b.sy+=a.y; b.sz+=a.z; ++b.n;
      }
    }
    for (const a of points) {
      if (a.n<5) continue;
      const falloff=(a.y0+a.line)/7;
      const weight=.46*smoothstep(abs(a.x),8,22)*smoothstep(a.zz,-4,6)*Math.exp(-falloff*falloff);
      if (weight<=.001) continue;
      const dx=a.sx/a.n-a.x, dy=a.sy/a.n-a.y, dz=a.sz/a.n-a.z;
      const t=min(weight,.58/Math.sqrt(dx*dx+dy*dy+dz*dz));
      const x=round(dx*12.7*t), y=round(dy*12.7*t), z=round(dz*12.7*t);
      if (!(x||y||z)) continue;
      a.moved=true;
      a.x+=x/12.7;
      a.y+=y/12.7;
      a.z+=z/12.7;
    }
  }
}

// Both eyelids and lips travel along a known vector. Project along the
// jaw's slope to test actual edge crossings in that stationary plane.
const depth=1.3, drop=5.1;
function separateLips(tri,points) {
  const mesh=[], limits=[];
  for (let i=0;i<tri.length;i+=3) {
    const a=tri[i], b=tri[i+1], c=tri[i+2];
    if (a.d || b.d || c.d) mesh.push(a,b,c);
  }
  avoid(points,mesh,limits,depth/drop,clearance);
  for (let pass=0;pass<5;pass++) {
    for (const {a,b,c,d,x,y,z,w,goal,area} of limits) {
      const gap=goal-x*a.shift-y*b.shift-z*c.shift-w*d.shift;
      if (gap<=0) continue;
      const t=gap/area;
      a.shift+=x*t; b.shift+=y*t; c.shift+=z*t; d.shift+=w*t;
    }
  }
  for (const p of points) {
    const shift=clamp(round(12.7*p.shift),-17,17);
    if (!shift) continue;
    p.moved=true;
    p.y+=shift/12.7;
    p.z+=round(shift*(depth/drop))/12.7;
  }
}

function clearance(limits,a,b,c,d,x,y,z,w) {
  const normal=a.ny*x+b.ny*y+c.ny*z+d.ny*w;
  const jaw=a.lower*x+b.lower*y+c.lower*z+d.lower*w;
  const mid=a.d*x+b.d*y+c.d*abs(z)+d.d*abs(w);
  if (mid<.5 || (abs(jaw)<.3 && abs(normal)<.66)) return;
  const sign=-Math.sign(jaw+.6*normal);
  if (!sign) return;
  const gap=(a.y*x+b.y*y+c.y*z+d.y*w)*sign;
  if (gap>1.1 || gap< -1.5) return;
  const lost=(a.release*x+b.release*y+c.release*z+d.release*w)*sign*drop;
  const goal=.19-gap+clamp(lost,0,.35), area=x*x+y*y+z*z+w*w;
  limits.push({a,b,c,d,x:x*sign,y:y*sign,z:z*sign,w:w*sign,goal,area});
}

// In the direction of the original normal, the signed area is linear
// in the speaking weight and quadratic in the zoom blend. Check the
// posed normal, then the end and middle coefficients in the original
// frame. Reduce a single corner's motion in integer steps when needed.
function limitSpeech(a,b,c,frame) {
  let x=b.x-a.x, y=b.y-a.y, z=b.z-a.z, u=c.x-a.x, v=c.y-a.y, w=c.z-a.z;
  let i=y*w-z*v, j=z*u-x*w, k=x*v-y*u;
  let I=i, J=j, K=k;
  if (frame) {
    const X=b.x0-a.x0, Y=b.y0-a.y0, Z=b.zz-a.zz, U=c.x0-a.x0, V=c.y0-a.y0, W=c.zz-a.zz;
    I=Y*W-Z*V; J=Z*U-X*W; K=X*V-Y*U;
    if (frame===2) {
      i=Y*w-Z*v+y*W-z*V;
      j=Z*u-X*w+z*U-x*W;
      k=X*v-Y*u+x*V-y*U;
      x=X; y=Y; z=Z; u=U; v=V; w=W;
    }
  }
  const area=I*I+J*J+K*K;
  if (area<1e-8) return false;
  const m=(depth*v-drop*w)*I-depth*u*J+drop*u*K;
  const l=(drop*z-depth*y)*I+depth*x*J-drop*x*K;
  const h=-m-l;
  const shortage=.08*area-(I*i+J*j+K*k+h*a.release+m*b.release+l*c.release);
  if (shortage<=0) return false;
  let gain=0,p;
  if (a.release>0 && h<gain) { gain=h; p=a; }
  if (b.release>0 && m<gain) { gain=m; p=b; }
  if (c.release>0 && l<gain) { gain=l; p=c; }
  if (!p) return false;
  p.release=max(0,round(p.release*127)-ceil(-127*shortage/gain))/127;
  p.changed=true;
  return true;
}
