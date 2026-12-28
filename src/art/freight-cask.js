/** Upright cooperage. Each stave follows the belly and has its own grain
 * offset. The iron rolls wrap the same section at the top and bottom. */
import { Freight, freightFinish } from './freight.js';

const TAU = Math.PI * 2;
const white = {r:1,g:1,b:1}, oxide = {r:.7,g:.54,b:.39};

export function appendCask(wood, iron, x, z, r, h, phase, count = 16) {
  const turn = TAU/count;
  const steps = [0, .046, .5, .954, 1];
  const radius = t => r*(1 - .196*(1-2*t)**2);
  const slope = t => r*.784*(1-2*t)/h;
  const rows = [0,.08,.19,.3,.5,.7,.81,.92,1];
  for (let j=0; j<count; j++) {
    const shade = .64 + .19*Math.sin(11*j+phase);
    for (let k=0; k<rows.length; k++) {
      const t = rows[k], ny = -slope(t);
      for (let i=0; i<steps.length; i++) {
        const f = steps[i], a = (f+j)*turn + phase;
        const bevel = f===0 ? -1 : f===1 ? 1 : 0;
        const d = radius(t) - (bevel ? .004 : 0);
        const u = .356 + .153*Math.sin(j*17+phase) + (f-.5)*r*turn/.55;
        const s = Math.sin(a), c = Math.cos(a), l = Math.hypot(1,ny,.36*bevel);
        const light = (bevel ? .37 : 1) * (k===0 ? .51 : k===1 || k===7 ? .8 : 1);
        const v = wood.vertex(x+s*d,h*t,z+c*d,(s+.36*bevel*c)/l,ny/l,(c-.36*bevel*s)/l,
          u,h*t/.55 + .44*Math.cos(j*13+phase),white,shade*light);
        if (wood.coarse) {
          const parent = [0,1,1,3,4,5,5,7,8][k];
          wood.coarse[v] = v + (parent-k)*5 - (i===2 ? 1 : 0);
        }
        if (i && k) wood.quad(v-6,v-5,v,v-1);
      }
    }
  }
  // Recess the head behind the chime. The end grain follows the lid
  // plane. Duplicate only the winding break and keep one shared centre.
  const segments = count*4;
  for (const top of [false,true]) {
    const y = top ? h-.022 : 0;
    const centre = wood.vertex(x,y,z,0,top ? 1 : -1,0,.39,.5,white,.67);
    for (let i=0; i<=segments; i++) {
      const a = (Math.floor(i/4) + steps[i%4])*turn + phase;
      const d = radius(1) - (i%4 ? 0 : .004);
      const dx = Math.sin(a)*d, dz = Math.cos(a)*d;
      const q = top ? .922 : 1;
      const v = wood.vertex(x+dx*q,y,z+dz*q,0,top ? 1 : -1,0,.39+dx*q,.5+dz*q,white,
        top ? .50 : .32);
      if (wood.coarse && i%4===2) wood.coarse[v] = v-1;
      if (i) wood.index.push(centre,top ? v-1 : v,top ? v : v-1);
    }
  }
  for (let i=0; i<=segments; i++) {
    const a = (Math.floor(i/4)+steps[i%4])*turn + phase;
    const d = radius(1) - (i%4 ? 0 : .004), s = Math.sin(a), c = Math.cos(a);
    const y = h-.022, u = .39 + d*s, v = .5 + d*c;
    const j = wood.vertex(x+s*d,h,z+c*d,0,1,0,u,v,white,.83);
    wood.vertex(x+s*d*.922,h,z+c*d*.922,0,1,0,.39+s*d*.922,.5+c*d*.922,white,.84);
    wood.vertex(x+s*d*.922,h,z+c*d*.922,-s,0,-c,.4,a,white,.57);
    wood.vertex(x+s*d*.922,y,z+c*d*.922,-s,0,-c,.44,a,white,.35);
    if (wood.coarse && i%4===2) for (let k=0; k<4; k++) wood.coarse[j+k] = j+k-4;
    if (i) {
      wood.quad(j-4,j,j+1,j-3);
      wood.quad(j-2,j+2,j+3,j-1);
    }
  }
  for (const t of [.08,.3,.7,.92]) {
    const rim = [[-.019,-.007,-.8],[-.015,.006,-.16],[.015,.006,.16],[.019,-.007,.8]];
    for (let i=0; i<=segments; i++) {
      const a = (Math.floor(i/4)+steps[i%4])*turn + phase;
      const s = Math.sin(a), c = Math.cos(a);
      for (const [dy,extra,ny] of rim) {
        const d = radius(t) + slope(t)*dy + extra;
        const b = ny - slope(t), l = Math.hypot(1,b);
        const v = iron.vertex(x+d*s,t*h+dy,z+d*c,s/l,b/l,c/l,.894 + dy/.55,a*3/TAU,
          oxide, .93+.13*Math.sin(5*a+phase));
        if (iron.coarse) {
          const parent = v - (i%4===2 ? 4 : 0);
          iron.coarse[v] = parent + (dy===-.019 ? 1 : dy===.019 ? -1 : 0);
        }
        if (i && dy>-.019) iron.quad(v-5,v-1,v,v-4);
      }
    }
  }
}

// One small cask per authored footprint. Keep both measured batches for
// body clearance and the lathed 0.88 m chime as the visible support top.
export function singleCask(group, phase) {
  const wood = new Freight(), iron = new Freight();
  appendCask(wood,iron,0,0,.334,.88,phase);
  wood.finish(group.children[0]);
  iron.finish(group.children[1]);
  for (const m of group.children) m.material = freightFinish('fir');
  return group;
}
