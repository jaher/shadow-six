/** M15 art datum. The simulation, dry deck test and nav grid keep their
 * authored water level. All heights here are in render-space metres. */
import { QUAY_CHAINS, quayOffset } from './m15-quays.js';

export const SEINE_LEVEL = -2.8;
export const SEINE_SHIFT = SEINE_LEVEL + .1;
export const LAUNCH_Y = SEINE_LEVEL + .05;

// Both the circular wake and its sound start at the sole, 8 cm
// below the animated ankle. The simulation stays at street level.
export function quayBootWet(foot) {
  return foot.matrixWorld.elements[13] - .08 < SEINE_LEVEL;
}

// The bespoke launch sits directly on the root. A library boat left on
// screen after a failed swap already floats its child at waterOf(world),
// even when the water renderer falls back to the grid datum of −.10 m.
export function seineHullY(v) {
  if (v.model?.library && !v.model.displayHull)
    return SEINE_LEVEL - (v.world?.water?.level ?? -.1);
  return v.vehicleType === 'patrolboat' ? LAUNCH_Y : 0;
}

// Align the two bank flights with the existing 2.2 m maximum block stations,
// so a retaining face never crosses a tread. +v points into the Seine.
function flight(x,z,ux,uz,side,width,start,end,landing=.65) {
  const count = Math.round((.04 - SEINE_LEVEL + .26) / .18);
  const rise = (.04 - SEINE_LEVEL + .26) / count;
  return {
    x,z,ux,uz,nx:-uz*side,nz:ux*side,width,start,end,landing,count,
    depth: (end-start)/count, rise, top:.04, bottom:.04-count*rise,
  };
}

function bank(chain, vertex, from, to, a, b) {
  const {pts,side} = QUAY_CHAINS[chain];
  const [x,z] = pts[vertex], dx = pts[vertex+1][0]-x, dz = pts[vertex+1][1]-z;
  const L = Math.hypot(dx,dz), blocks = Math.ceil(L/2.2), t = (from+to)/2/blocks;
  return flight(x+dx*t,z+dz*t,dx/L,dz/L,side,L*(to-from)/blocks,a,b);
}

export const SEINE_STAIRS = [
  bank(0,8,3,9,-1.19,1.37), // Place de la Concorde
  bank(1,7,3,6,-.87,2.65), // Quai d’Orsay
  // The west tip of the island joins the two ends of the quay.
  flight(359,130.5,2/Math.sqrt(29),5/Math.sqrt(29),1,Math.sqrt(29),.68,3.78,2.6),
];

export function seineFlight(x,z,edge=0,includeLanding=true) {
  if (!(x>216 && x<236 && z>87 && z<113) && !(x>351 && x<364 && z>124 && z<137)) return null;
  for (const f of SEINE_STAIRS) {
    const dx=x-f.x, dz=z-f.z, v=dx*f.nx+dz*f.nz;
    if (v >= f.start-edge-(includeLanding ? f.landing : 0) && v <= f.end+edge && Math.abs(dx*f.ux+dz*f.uz) < f.width/2+edge) return f;
  }
  return null;
}

/** Top of a tread for a point sample, or the envelope under a pair of
 * soles. The body's origin does not jump by one step with every stride. */
export function flightHeight(f,x,z,point=false) {
  const v = (x-f.x)*f.nx + (z-f.z)*f.nz;
  const s = Math.max(0,Math.min(f.count,(v-f.start)/f.depth));
  return f.top - f.rise*(point ? Math.ceil(s) : s);
}

// Only two berths on the Right Bank need a recess for their barges.
// Other blocks, bridgeheads and all pavement/coping stay on their marks.
export function seineFace(x,z) {
  return (x > 77 && x < 97 && z < 123 || x > 122 && x < 142 && z < 102) ? 1.25 : 1.97;
}

/** The Île de la Cité landing occupies a disconnected patch of shallow
 * cells inside the main body bounds. Draw a single surface over both,
 * keeping original ownership for the simulation. In the coarsest bake a
 * dry sample can be a whole city block above its wet neighbour. Reject
 * only beyond the top of the quay and let the rendered bank clip the rest.
 */
export function seineSurface(bodies) {
  if (!bodies.length) return [];
  // The main channel spans the whole map. The small shallow rectangle
  // lies inside that rectangle and must not be drawn coplanarly over it.
  const span = b => b.polygon[1][0] - b.polygon[0][0];
  const river = bodies.reduce((a,b) => span(a) >= span(b) ? a : b);
  const masks = bodies.map(b => b.mask);
  return [{ ...river, level: SEINE_LEVEL,
    mask: (x,z) => {
      for (const inside of masks) if (inside(x,z)) return true;
      return false;
    },
    maskCut: SEINE_LEVEL - .35,
  }];
}

// The old carved shoreline varies with organic shore noise and on parts
// of the Left Bank runs 1.4 m beyond the wall's outer face. Align it
// inside the thickness of the masonry. The broad phase is the existing
// signed distance, never the full city mesh or an additional mask.
export function seineShore(x,z,sd) {
  // The gridded shallow at Vert-Galant is isolated from the outer
  // channel by a few dry cells. Cut that sliver *behind* the returns,
  // keeping the cap below the lateral joint of each chain.
  if (x>351 && x<361 && z>124 && z<138) {
    const f=SEINE_STAIRS[2], dx=x-f.x, dz=z-f.z;
    const u=dx*f.ux + dz*f.uz, v=dx*f.nx + dz*f.nz;
    sd=Math.max(sd,Math.min(v+.18,4.7-Math.abs(u),x-351));
  }
  if (sd > 1.9 || sd < -2.4) return sd;
  const q = quayOffset(x,z);
  if (!q || q.s <= .24 || q.d > 5) return sd;
  return Math.max(sd, Math.min(q.s-.66,5-q.d));
}

// Blend the submerged starter tread into the bed. At the water's edge
// the grade reaches the bottom tread, not the deeper hull channel.
export function footRun(f,x,z) {
  return Math.min(1,Math.max(0,((x-f.x)*f.nx+(z-f.z)*f.nz-f.end)/.72));
}

export function seineFloor(x,z,y,wet) {
  const d=seineShore(x,z,wet);
  if (d > -.4) {
    const w=Math.min(1,(d+.4)/.4);
    y = Math.min(y, -.52*w) + SEINE_SHIFT*w;
  }
  // Recess the bed under the stone steps, including one terrain sample
  // past each side to clear both halves of the sloped triangles.
  const f = seineFlight(x,z,.72);
  if (f) {
    const u=(x-f.x)*f.ux + (z-f.z)*f.uz;
    const v=(x-f.x)*f.nx + (z-f.z)*f.nz;
    if (v >= f.start-.34 && Math.abs(u) < f.width/2+.34) {
      const under = flightHeight(f,x+f.nx*.34,z+f.nz*.34) - .18;
      y = Math.min(y,under);
      if (v > f.end-.34) y += (f.bottom - .025 - y) * (1-footRun(f,x,z));
    }
  }
  return y;
}
