/** Quay access, entirely on the presentation side. Simulation heights,
 * underpass flags, orders and the three shallow rectangles do not move. */
import { makeFlight, StairField } from '../world/stairs.js';
import { T } from '../world/grid.js';
import { quayOffset } from './m15-quays.js';
import { SEINE_LEVEL, SEINE_STAIRS, flightHeight, seineFlight, seineFace, footRun } from './m15-seine.js';

function shoreStair(f) {
  return makeFlight({
    ox:f.x+f.end*f.nx, oz:f.z+f.end*f.nz, ux:-f.nx, uz:-f.nz,
    kind:'stone', w:f.width,
    risers:Array.from({length:f.count}, (_,n)=>(n+1)*f.depth),
    levels:Array.from({length:f.count+1}, (_,n)=>f.bottom+n*f.rise),
  });
}

// Water and stairs exist below nav elevation zero. Only a descending
// wearer uses this sweep. Dry banks, solid posts and closed arches remain
// camera obstacles, but an open bridge does not crush the underwater lens.
export function riverGrid(g) {
  return {
    cell:g.cell,
    blockAt:(x,z)=>!g.underpassAt?.(x,z) && g.blockAt(x,z),
    elevAt(x,z) {
      const f=seineFlight(x,z);
      if (f) return flightHeight(f,x,z,true);
      const q=quayOffset(x,z);
      if (q && q.s>=-.53 && q.s<seineFace(x,z) && q.d<=1.97) return .35;
      if (g.underpassAt?.(x,z)) return SEINE_LEVEL-1.2;
      const t=g.terrainAt(x,z);
      return t===T.WATER || t===T.SHALLOW ? SEINE_LEVEL-1.2 : g.elevAt(x,z);
    },
  };
}

export function mountSeine(world) {
  const g=world.grid;
  if (!g) return;
  // Reuse normal visual stair gait. The saved actor remains at y=0,
  // so compare the tread to its visible grade as on the E08 slipway.
  const flights=new StairField(SEINE_STAIRS.map(shoreStair));
  const grades=SEINE_STAIRS.map((f,i)=>{
    const grade=(x,z)=>flightHeight(f,x,z);
    grade.flight=flights.flights[i];
    return grade;
  });
  const at = (x,z,y,pad=0) => {
    if (y>.4) return null;
    const f=seineFlight(x,z,pad);
    if (!f) return null;
    const k=Math.floor(z/g.cell)*g.cols+Math.floor(x/g.cell);
    return g.bridge[k] || g.elev[k]>.05 ? null : f;
  };
  world.renderFlights = {
    size:grades.length,
    flightAtP(x,z,y,pad=.6,side=.15,tol=.45) {
      const f=at(x,z,y,Math.max(pad,side));
      return f ? flights.flightAtP(x,z,flightHeight(f,x,z),pad,side,tol) : null;
    },
  };
  world.shelfRoadAt=(x,z,y)=>{
    const f=at(x,z,y);
    return f ? grades[SEINE_STAIRS.indexOf(f)] : null;
  };
  world.seineCamera = riverGrid(g);
}

/** Sync the displayed Marine once, before both the camera sweep and his
 * swim rig, including the submerged passage under a walkable bridge. */
export function settleSeine(world, c) {
  if (!c.object3d || c.alive===false || c.vehicle || c._climb || c._ladder || c.carriedBy) return;
  const p=c.object3d.position;
  const g=world.grid, t=g.terrainAt(p.x,p.z);
  const k=Math.floor(p.z/g.cell)*g.cols + Math.floor(p.x/g.cell);
  const dive=c.stance==='dive' || c.diving, wet=dive || c.stance==='swim';
  if (t!==T.WATER && t!==T.SHALLOW && !(wet && world.grid.underpassAt(p.x,p.z))) return;
  if (!wet && (g.bridge[k] || (g.elev[k] || 0)>.05)) return;
  const f=seineFlight(p.x,p.z);
  if (f) {
    p.y=flightHeight(f,p.x,p.z);
  } else if (wet) {
    p.y=SEINE_LEVEL - (dive ? .45 : .08);
    const toe=seineFlight(p.x,p.z,.72);
    if (toe && (p.x-toe.x)*toe.nx + (p.z-toe.z)*toe.nz >= toe.end)
      p.y=toe.bottom + (p.y-toe.bottom)*footRun(toe,p.x,p.z);
  } else {
    const bed=world.terrain?.surfaceAt?.(p.x,p.z);
    if (Number.isFinite(bed)) p.y=bed;
  }
}
