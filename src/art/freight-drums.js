/** Rolled 200 litre drums. The expensive shapes are shared, including
 * the small and large threaded ports. No distance or quality switch. */
import * as THREE from 'three';
import { smoothLathe } from './round-roofs.js';
import { Freight, freightFinish } from './freight.js';

const H = .88, R = .292, LID = .857, TILE = .89;
const shapes = new Map();

function turned(profile, segments, repeats) {
  const shell = smoothLathe(profile, segments, { crease:76 });
  const v = [0], uv = shell.attributes.uv;
  for (let j=1; j<profile.length; j++) {
    const [x,y] = profile[j], [a,b] = profile[j-1];
    v.push(v[j-1] + Math.hypot(x-a,y-b)/TILE);
  }
  // Develop the steel along the actual meridian. Use whole turns so the
  // grain meets on the seam. The lids have independent planar mappings.
  for (let i=0; i<uv.count; i++) {
    const arc = v[Math.round(uv.getY(i)*(v.length-1))];
    if (repeats) uv.setXY(i, repeats*uv.getX(i), arc);
    else {
      // Develop a small port into an annulus. A whole wrap here would
      // spend six times as many texels per metre as on the shell.
      const a = uv.getX(i)*Math.PI*2;
      const radius = profile[0][0]/TILE + .37*v.at(-1) - arc*.8;
      uv.setXY(i,.5+radius*Math.sin(a),.5-radius*Math.cos(a));
    }
  }
  return shell;
}

function cap(r, y, seg, up = true) {
  const g = new THREE.CircleGeometry(r, seg).rotateX((up ? -.5 : .5)*Math.PI).translate(0,y,0);
  const { position:p, uv } = g.attributes;
  for (let i=0; i<p.count; i++) uv.setXY(i,.5+p.getX(i)/TILE,.5-p.getZ(i)/TILE);
  return g;
}

function shape(seg) {
  if (shapes.has(seg)) return shapes.get(seg);
  if (seg === 12) {
    // Distant desert pallets. Retain the lid heights and rolling radius
    // over the crossbars, dropping both plugs and the narrow hoop edges.
    const shell = turned([[.282,0],[R,.272],[R,.608],[.282,H]],seg,2);
    const parts = [shell, cap(.282,0,seg,false), cap(.282,H,seg)];
    shapes.set(seg,parts);
    return parts;
  }
  const detail = seg >= 32;
  const lower = detail
    ? [[.282,0],[.289,.002],[R,.008],[R,.016],[.283,.029],[.282,.237],[.284,.252],[R,.267],[R,.277],[.284,.291],[.282,.309]]
    : [[.282,0],[R,.011],[.282,.027],[.282,.248],[R,.272],[.282,.296]];
  const upper = lower.slice(2).reverse().map(([r,y]) => [r,H-y]);
  const rim = detail ? [[R,.877],[.287,H],[.278,H],[.273,.875],[.273,LID]]
    : [[R,.869],[.282,H],[.273,LID]];
  const profile = [...lower,...upper,...rim];
  const parts = [turned(profile,seg,2), cap(.282,0,seg,false), cap(.273,LID,seg)];
  for (const [x,z,r] of [[.17,.052,.039],[-.161,-.078,.024]]) {
    const n = detail ? 16 : 8;
    const wall = detail
      ? [[r,LID],[r,.862],[.88*r,.866],[.89*r,.873],[.82*r,.876],[.62*r,.876],[.57*r,.869]]
      : [[r,LID],[r,.867],[.73*r,.869]];
    parts.push(turned(wall,n,0).translate(x,0,z),cap(wall.at(-1)[0],.869,n).translate(x,0,z));
  }
  shapes.set(seg,parts);
  return parts;
}

const rolled = new THREE.Color(.29,.182,.11), capIron = new THREE.Color(.13,.109,.089);

/** Transform a template into an indexed batch, with local paint, oxidation
 * at the rolling hoops and a worn foot. The mapping moves with the drum. */
export function drum(batch, matrix, colour, segments, variation = 0) {
  const p = new THREE.Vector3(), n = new THREE.Vector3(), nm = new THREE.Matrix3().getNormalMatrix(matrix);
  const phase = matrix.elements[12]*.47 + matrix.elements[14]*.83 + variation;
  const paint = new THREE.Color(colour).multiplyScalar(1.31 + .19*Math.sin(phase*21)), tint = new THREE.Color();
  const serial = Math.floor(Math.abs(phase)*119) % 11;
  const pieces = shape(segments);
  for (let k=0; k<pieces.length; k++) {
    const g = pieces[k], {position,normal,uv} = g.attributes;
    const offset = batch.p.length/3;
    for (let i=0; i<position.count; i++) {
      p.fromBufferAttribute(position,i);
      const y = p.y, lip = Math.min(y,H-y);
      const rim = segments!==12 && k===0 && Math.hypot(p.x,p.z)>.288;
      const wear = rim ? .56+.36*Math.sin(39*p.x+23*p.z+phase+14*y) : 0;
      tint.copy(k>=3 ? capIron : paint).lerp(rolled,wear);
      p.applyMatrix4(matrix);
      n.fromBufferAttribute(normal,i).applyNormalMatrix(nm);
      const light = k>=3 ? (k%2 ? 1.56 : .48) : y<.05 ? .49 : k===0 && lip<.036 ? .8 : 1;
      const v = batch.vertex(p.x,p.y,p.z,n.x,n.y,n.z,uv.getX(i)+phase,uv.getY(i)+phase*.43,tint,light);
      if (!k && serial < 8) {
        // One mark in the centre bay, clear of the longitudinal seam.
        const along = uv.getX(i) - (serial % 2 ? 1.54 : .24);
        batch.mark(v, along * TILE/.32, (y-H/2)/.16, serial+1);
      }
    }
    for (const index of g.index.array) batch.index.push(offset + index);
  }
}

const singles = new Map();

/** Keep six reusable finishes per identifying colour. Rotate the drawn
 * fittings, never the pickup node or its original measured surface. */
export function portableDrum(mesh, seed) {
  const colour = mesh.material.color.getHex(), lot = (seed >>> 0) % 6;
  const key = colour * 6 + lot;
  if (singles.has(key)) mesh.geometry = singles.get(key);
  else {
    const batch = new Freight();
    drum(batch, new THREE.Matrix4().makeRotationY(lot * 2.4), colour, 40, lot * .427);
    batch.finish(mesh);
    singles.set(key,mesh.geometry);
  }
  mesh.material = freightFinish('drum');
  return mesh;
}

// The tie is a bent strap over both horizontal drums. A solid cuboid
// around the pair used to cut through them and obscure their ends.
function strap(batch, centre) {
  const tint = new THREE.Color(.36,.31,.28);
  const radius = .2834;
  const path = [[-.63,1.012,0,-1],[-.633,1.035,0,-1]];
  for (const side of [-1,1]) for (let i=0; i<=10; i++) {
    const a = Math.PI/20*(side===-1 ? i : i+10);
    const y = Math.sin(a), z = -Math.cos(a);
    path.push([side*.32 + radius*z, centre+radius*y, y,z]);
  }
  path.push([.633,1.035,0,1],[.63,1.012,0,1]);
  let length=0, prev=path[0];
  for (const row of path) {
    const [z,y,ny,nz] = row;
    length += Math.hypot(z-prev[0],y-prev[1]);
    prev = row;
    for (const x of [-.024,.024]) batch.vertex(x,y,z,0,ny,nz,.894+x/.55,length/.55,tint);
    const v = batch.p.length/3;
    if (v>2) batch.quad(v-4,v-2,v-1,v-3);
  }
}

/** Fit the newly drawn shells to the prior per-paint gameplay batches. */
export function drumGroups(group, pieces, rack = false, seed = 0) {
  const centre = .115 + H + .04 + R;
  for (const mesh of group.children) {
    const b = new Freight();
    const parts = pieces.filter(p=>p.material===mesh.material);
    let set = 'fir';
    if (parts.length) {
      set = 'drum';
      for (const part of parts) {
        const m = part.matrix.clone();
        if (!rack) {
          // Seat the foot flush instead of tilting through the floor. The
          // cluster retains its exact old top for the body clearance test.
          mesh.geometry.computeBoundingBox();
          const sy = mesh.geometry.boundingBox.max.y / Math.fround(H);
          m.makeRotationY(part.rotation.y).scale(new THREE.Vector3(1,sy,1)).setPosition(part.position);
        } else if (part.rotation.z) m.elements[13] = centre;
        drum(b,m,part.material.color, rack && !part.rotation.z ? 24 : 32, (seed >>> 0) % 256 * .019);
      }
    } else if (mesh.material.name === 'dressing:planks') {
      for (const z of [-.5,0,.5]) b.board(0,.04,z,1.3,.08,.1,0,.73);
      for (let i=-3; i<=3; i++) b.board(.19*i,.0975,0,.16,.035,1.25,2,.78+.04*i);
      for (const x of [-.17,.17]) {
        b.board(x,1.015,0,.11,.04,1.25,2,.76);
        for (const z of [-.575,-.065,.065,.575]) b.board(x,1.088,z,.11,.106,.06,1,.57);
      }
      // Tie the two bearers together across their cut ends. Fasten
      // the strap to those crosspieces, clear of the two lower lids.
      for (const end of [-1,1]) {
        b.board(0,1.015,end*.6275,.45,.04,.005,0,.64,true);
        b.board(0,1.021,end*.632,.012,.012,.004,2,.83,true);
      }
    } else strap(b,centre);
    b.finish(mesh);
    mesh.material = freightFinish(set);
  }
  return group;
}

/** Reuse one indexed profile per drum on the depot floor and planks.
 * Keep the tall stacks lighter than an individually carried barrel. */
export function depotDrums(mesh, positions, colour) {
  const b = new Freight();
  for (const [x,y,z,lie,angle,inner] of positions) {
    const m = new THREE.Matrix4().makeRotationY(angle);
    if (lie) m.multiply(new THREE.Matrix4().makeRotationX(Math.PI/2));
    m.setPosition(x,lie ? y : y-H/2,lie ? z-H/2 : z);
    drum(b,m,colour,inner ? 16 : 24);
  }
  b.finish(mesh);
}
