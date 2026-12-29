/** M04's open-deck trestle. The original track meshes stay the geometry
 * measured by gameplay. Fit only the drawing, including its snow. */
import { BufferAttribute, BufferGeometry, CatmullRomCurve3, Vector3 } from 'three';
import { trainSuspension } from '../rail-running-gear.js';
import { gameplayGeometry, setGameplayGeometry } from '../../engine/gameplay-geometry.js';

const EMPTY = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(0), 3));
const WELD = 0.38, HALF = 1.435 / 2, PITCH = 0.65, FIRST = 0.3, INSET = 0.025;
const DECK = 0.4, RUN = 16, SWITCH = 6.55, SPLIT = 16.25;
const clamp = (v) => Math.max(0, Math.min(1, v));
function rise(d) {
  const t = clamp(1 - d / RUN);
  return DECK * t * t * (3 - 2 * t);
}

function frame(b) {
  const c = Math.cos(b.rot), s = Math.sin(b.rot), half = b.w / 2;
  // Along the deck, positive towards the NE. Across it, positive
  // towards the dead siding on the NW side of the running line.
  const station = (x, z) => (x - b.x) * c + (z - b.z) * s;
  const lateral = (x, z) => (x - b.x) * s - (z - b.z) * c;
  const approach = (x, z) => -station(x, z) - half;
  const world = (u, v) => [b.x + c * u + s * v, b.z + s * u - c * v];
  return { half, station, lateral, approach, world, c, s };
}

/** Optional visual support height. Never feed it into world.groundY. */
export function m04ApproachHeight(bridge, x, z) {
  const f = frame(bridge), d = Math.abs(f.station(x, z)) - f.half;
  return d < RUN && Math.abs(f.lateral(x, z)) <= 1.2 ? rise(d) : null;
}

// Lengthen the straight bearers under the points until the branch
// sleepers can clear the main ones. Follow the actual curved toe.
function bearerEnd(points, f) {
  const path = new CatmullRomCurve3(points.map(([x,z]) => new Vector3(x, 0, z)), false, 'centripetal');
  const samples = path.getPoints(240).map(({ x,z }) => [f.approach(x,z), f.lateral(x,z)]);
  return (d) => {
    const i = samples.findIndex(([x]) => x >= d);
    const [u,v] = samples[i-1], [a,b] = samples[i], slope = (b-v)/(a-u);
    return Math.max(1.25, v + (d-u)*slope + 1.25*Math.hypot(1,slope));
  };
}

// Cut only the branch. At the switch and the frog the running line
// keeps its full cross section. Its two stock rails form the first
// part of the branch, so there is no second sheet of steel on either.
function turnout(geometry, role, f) {
  // Keep the source indices all the way through the junction. Expanding
  // the entire siding before clipping gives every triangle its own
  // vertices and leaves a hard normal along every diagonal.
  const {position:p,uv,normal} = geometry.attributes, source = geometry.index?.array;
  const points = new Array(p.count), cuts = new Map();
  for (let i=0; i<p.count; i++) {
    const x=p.getX(i), z=p.getZ(i);
    points[i] = [f.approach(x,z), f.lateral(x,z), x,p.getY(i),z,uv.getX(i),uv.getY(i)];
    if (role===2) points[i].push(normal.getX(i),normal.getY(i),normal.getZ(i));
  }
  function clip(poly, axis, boundary, sign=1) {
    const out = [];
    for (let k=0; k<poly.length; k++) {
      const i=poly[k], j=poly[(k+1)%poly.length], a=points[i], b=points[j];
      const da=sign*(a[axis]-boundary), db=sign*(b[axis]-boundary);
      if (da>=0) out.push(i);
      if (da*db>=0) continue;
      // Two neighbouring triangles crossing the same plane at a shared
      // edge need a single new vertex, including the interpolated UV.
      const key = axis+':'+boundary+':'+Math.min(i,j)+':'+Math.max(i,j);
      let id = cuts.get(key);
      if (id===undefined) {
        id = points.length;
        points.push(a.map((v,n)=>v+(b[n]-v)*da/(da-db)));
        cuts.set(key,id);
      }
      out.push(id);
    }
    return out;
  }
  const xyz=[], tex=[], normals=[], indices=[], used=[];
  function index(i) {
    if (used[i]===undefined) {
      const v=points[i];
      used[i] = xyz.length/3;
      xyz.push(v[2],v[3],v[4]);
      tex.push(v[5],v[6]);
      if (role===2) normals.push(v[7],v[8],v[9]);
    }
    return used[i];
  }
  function emit(poly) {
    for (let k=2; k<poly.length; k++) indices.push(index(poly[0]),index(poly[k-1]),index(poly[k]));
  }
  const clear = ([d,l]) => d>19 || l>4;
  for (let i=0; i<(source?.length ?? p.count); i+=3) {
    const a=source?.[i] ?? i, b=source?.[i+1] ?? i+1, c=source?.[i+2] ?? i+2;
    if (clear(points[a]) && clear(points[b]) && clear(points[c])) {
      indices.push(index(a),index(b),index(c));
      continue;
    }
    const part = clip([a,b,c],0,role===1 ? SPLIT : SWITCH);
    if (!part.length) continue;
    if (role===2) {
      const y = Math.max(p.getY(a),p.getY(b),p.getY(c));
      const w = y>.142 ? .0325 : y>.097 ? .015 : .06;
      emit(clip(clip(part,1,-HALF+w),1,HALF-w,-1));
      emit(clip(part,1,HALF+w));
    } else emit(clip(part,1,role===0 ? 1.2 : 1.255));
  }
  const g = new BufferGeometry().setIndex(indices);
  g.setAttribute('position',new BufferAttribute(new Float32Array(xyz),3));
  g.setAttribute('uv',new BufferAttribute(new Float32Array(tex),2));
  if (role===2) g.setAttribute('normal',new BufferAttribute(new Float32Array(normals),3));
  return g;
}

/** Given a rail_track run in world coordinates, or the bridge's own
 * local line, return the points to draw and a final mesh adjustment.
 * finish(draw, original) runs after all local details have been added. */
export function winterRailFit(mission, id, points) {
  // On the E06 goods siding the curve towards the port started
  // bending the 46 m loading straight, up to 513 mm under a wheel.
  // Hold the straight to just past the last axle. Leave all authored
  // vertices and the complete original track for the nav bake.
  if (mission?.id === 'e06' && id === 'siding_a' && points.length === 4) {
    const [a,b,...rest] = points;
    return {
      points: [a, [b[0]-3,b[1]], b, ...rest],
      finish(draw, original) {
        for (const [i,m] of draw.children.entries()) setGameplayGeometry(m.geometry, original.children[i].geometry);
        return draw;
      },
    };
  }
  if (mission?.id !== 'm04' || !['bridge_rail','rail_main','siding_a'].includes(id)) return null;
  const b = mission.structures.find((s) => s.id === 'bridge_rail' && s.type === 'rail_bridge');
  if (!b) return null;
  const f = frame(b), bridge = id === b.id, branch = id === 'siding_a';
  const edges = points.map(([x,z]) => f.station(x,z));
  const sign = Math.sign(edges[0]), h = f.half, far = Math.abs(edges[0]) > Math.abs(edges.at(-1)) ? points[0] : points.at(-1);
  if (!bridge && !branch && Math.abs(Math.min(...edges.map(Math.abs)) - h) > 3) return null;
  // Match the 650 mm pitch across each abutment. The ribbons normally
  // overlap their ends by 380 mm. Here both meet exactly at the deck.
  const last = FIRST + PITCH*Math.floor((b.w-2*INSET-FIRST)/PITCH);
  const gap = sign > 0 ? b.w-INSET-last : INSET+FIRST, start = PITCH-gap-FIRST;
  const drawPoints = bridge ? [[-h+INSET,0],[h-INSET,0]] : branch ? points : [f.world(sign*(h+start),0), far];
  const bearers = !bridge && !branch && sign < 0 ? bearerEnd(mission.structures.find((s) => s.id === 'siding_a').points, f) : null;
  function finish(draw, original) {
    for (const [k,mesh] of draw.children.entries()) {
      if (!mesh.geometry) continue;
      const role = mesh.userData.railCrown ? 2 : k;
      const g = branch ? turnout(mesh.geometry, role, f) : mesh.geometry;
      const p = g.attributes.position, normal = role===2 && g.attributes.normal;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        if (bridge) {
          const overhang = Math.max(0, Math.abs(x)-(h-INSET));
          p.setXYZ(i, x-Math.sign(x)*overhang*(1-INSET/WELD), y+DECK-0.3-(role === 1 && y < 0.001 ? 0.002 : 0), z);
          continue;
        }
        const side = branch ? -1 : sign, u = side*f.station(x,z), a = f.lateral(x,z);
        let d = u-h, l = a;
        if (!branch && d < start) d = start * (1+(d-start)/WELD);
        const lift = rise(d);
        if (normal && d>0 && d<RUN) {
          // Inverse transpose of the vertical shear along the approach.
          // Keep the rolled cross-section normals at both welds.
          const t = d/RUN, ny = normal.getY(i);
          const q = side*ny*6*DECK*t*(1-t)/RUN;
          normal.setXYZ(i,normal.getX(i)+f.c*q,ny,normal.getZ(i)+f.s*q);
        }
        // The ballast's upper edge follows the track. Its outer toe
        // stays in the snow, with extra depth at the carved inlet.
        const toe = branch ? (role === 0 ? clamp(1-y/0.03) : 0)
          : (role === 0 || role >= 3) ? clamp((Math.abs(a)-1.2)/0.3) : 0;
        if (!branch && toe) l += Math.sign(a)*toe*lift*0.55;
        if (bearers && role === 1 && a > 1 && d >= SWITCH && d < SPLIT) l += bearers(d)-1.25;
        const [xx,zz] = f.world(side*(h+d),l);
        p.setXYZ(i, xx, y + lift*(1-toe) - toe*0.26*clamp(1-d/0.65), zz);
      }
      p.needsUpdate = true;
      if (normal) g.normalizeNormals();
      else g.computeVertexNormals();
      g.boundingBox = g.boundingSphere = null;
      setGameplayGeometry(g, gameplayGeometry(original.children[k]?.geometry) ?? EMPTY);
      mesh.geometry = g;
    }
    return draw;
  }
  // Keep the dense chords through the clipped points and both easements.
  const denseUntil = bridge ? 0 : branch ? 20 : RUN + 1;
  return { points:drawPoints, denseUntil, finish };
}

/** The engine already separates boot/contact-shadow support from
 * groundY. The train's seven carriages also need separate visual poses
 * as they cross the abutments. Leave the root, run-out, collision,
 * detection and sight heights entirely in their original frame. */
export function mountWinterRailDisplay(world, mission, terrain) {
  if (mission.theater !== 'snow' || !mission.structures.some(s => s.type === 'rail_track' && !s.flatBed)) return null;
  const bridge = mission.id === 'm04' && mission.structures.find(s => s.id === 'bridge_rail');
  const f = bridge && frame(bridge), previous = world.drawGroundY;
  const end = bridge && bearerEnd(mission.structures.find(s => s.id === 'siding_a').points, f);
  const ground = (x,z,point=false) => {
    const base = previous ?? (point && world.lyingY ? world.lyingY : world.groundY);
    let old = base?.call(world,x,z,point) ?? 0;
    const dy = terrain?.trackDeltaAt?.(x,z);
    if (dy && Math.abs(old-terrain.heightAt(x,z)) < 0.001) old += dy;
    if (!bridge) return old;
    const u = f.station(x,z), d = Math.abs(u)-f.half;
    if (d < 0 || d >= RUN) return old;
    const l = f.lateral(x,z), edge = (u < 0 && d >= SWITCH && l > 0 ? end(d) : 1.25) - 0.05;
    const lift = rise(d), toe = clamp(1-(Math.abs(l)-edge)/(0.30+lift*0.55));
    return old + toe * clamp(RUN-d) * (lift + 0.03*clamp(d*2) - old);
  };
  const suspension = bridge ? trainSuspension() : null;
  const cars = (root, consist) => {
    const {x,y,z} = root.position, dx = Math.sin(root.rotation.y), dz = Math.cos(root.rotation.y);
    const at = (u) => 0.16 + rise(Math.abs(f.station(x+u*dx, z+u*dz))-f.half);
    for (const car of consist) {
      let back = Infinity, front = -Infinity;
      for (const c of car.meta?.contacts ?? []) {
        back = Math.min(back, c.pos[2]);
        front = Math.max(front, c.pos[2]);
      }
      if (!(front > back)) continue;
      const body = car.object3d, q = body.position.z, h = at(q+back);
      const slope = (h-at(q+front))/(front-back);
      body.rotation.x = Math.asin(slope);
      body.position.y = h-y+back*slope;
      suspension.seat(car,at,h+back*slope,slope);
    }
  };
  world.drawGroundY = ground;
  if (bridge) world.drawRailPose = cars;
  return () => {
    if (world.drawGroundY === ground) world.drawGroundY = previous;
    if (world.drawRailPose === cars) world.drawRailPose = null;
    suspension?.dispose();
  };
}
