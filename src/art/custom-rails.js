/** Draw-only iron, timber and limestone for the bespoke mission rails.
 * Keep the authored batch and transform as the sole gameplay reference. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { gameplayGeometry, setGameplayGeometry } from '../engine/gameplay-geometry.js';
import { scopedMemo } from '../engine/scoped-assets.js';
import { softBox } from './surface.js';
import { smoothLathe } from './round-roofs.js';
import { ironFinish, rolledSections } from './wire-stock.js';

const iron = new Map();
function railIron() {
  return scopedMemo('rail:iron',iron,'forged',() => {
    const m = ironFinish('picket',false);
    m.color.multiplyScalar(.62);
    m.name = 'rail:forged';
    m.userData.dressing = true;
    return m;
  }, { free:m=>m.dispose() });
}

// Every piece has physical UVs with a different starting point on the
// same stock. Roll the seam to the side, away from both street views.
function piece(parts,g,x,y,z,rot=0) {
  const u = x*.413 + z*.331, v = x*.329 - z*.561 + y*.913;
  const uv = g.attributes.uv;
  for (let i=0; i<uv.count; i++) uv.setXY(i,u+uv.getX(i),v+uv.getY(i));
  parts.push(g.rotateY(-rot).translate(x,y,z));
}

function fit(mesh,parts) {
  if (!parts.length) return false;
  const g = mergeGeometries(parts,false);
  if (!g) return false;
  setGameplayGeometry(g,gameplayGeometry(mesh.geometry));
  mesh.geometry = g;
  return true;
}

function turned(points, segments, tile) {
  const g = smoothLathe(points,segments,{ crease:48, faceted:false, phiStart:Math.PI/2 });
  // Use distance along the turning rather than raw height or row number.
  // Balance the girth between the widest moulding and the narrow shaft.
  const arc = [0], radii = points.map(p=>p[0]).filter(Boolean);
  for (let i=1; i<points.length; i++) {
    const [r,y] = points[i], [s,h] = points[i-1];
    arc.push(arc[i-1]+Math.hypot(y-h,r-s));
  }
  const span = 2*segments*Math.sin(Math.PI/segments)*Math.sqrt(Math.min(...radii)*Math.max(...radii));
  const uv = g.attributes.uv;
  for (let i=0; i<uv.count; i++) {
    const v = arc[Math.round(uv.getY(i)*(points.length-1))];
    uv.setXY(i,uv.getX(i)*span/tile,v/tile);
  }
  return g;
}

// Stop the pickets at the masonry returns. Their forged shoulders bear
// on the upper crossbar. The foot disappears into the coping.
export function schoolIron(root,original,points,{ base, railing, pierEvery, pierWidth, opening, gate=false }) {
  const mesh = root.children.find(o=>o.material===original);
  if (!mesh) return;
  const parts = [];
  const picket = gate
    ? turned([[.011,.14],[.011,2.277],[.017,2.294],[0,2.35]],10,.30)
    : turned([[.012,.10],[.012,railing],[.018,railing+.054],[0,railing+.18]],8,.30);
  const square = rolledSections().square, width = gate ? .06 : .05;
  function crossbar(length) {
    const bar = square.clone(), {uv,normal} = bar.attributes;
    for (let i=0; i<uv.count; i++) {
      const cap = Math.abs(normal.getY(i))>.99;
      uv.setXY(i,uv.getX(i)*width/.30,uv.getY(i)*(cap ? width : length)/.30);
    }
    return bar.scale(width,length,width).rotateZ(-Math.PI/2);
  }
  const edge = (x,z) => opening && z===opening.z && Math.abs(x-opening.x)===opening.w/2 ? .90 : pierWidth/2;
  const runs = gate ? points : points.slice(1).map((b,i)=>[points[i],b]);
  for (const [[x,z],[ex,ez]] of runs) {
    const len = Math.hypot(ex-x,ez-z), angle = Math.atan2(ez-z,ex-x);
    const put = (g,u,y) => piece(parts,g,x+u*(ex-x)/len,base+y,z+u*(ez-z)/len,angle);
    if (gate) for (const k of [.46,len-.032]) put(softBox(.06,2.23,.057,.003,.30,1),k,1.215);
    const n = gate ? 1 : Math.max(1,Math.round(len/pierEvery));
    for (let j=0; j<n; j++) {
      const a = gate ? .49 : len*j/n + (j===0 ? edge(x,z) : pierWidth/2);
      const b = gate ? len-.062 : len*(j+1)/n - (j===n-1 ? edge(ex,ez) : pierWidth/2);
      if (b<=a) continue;
      const bar = crossbar(b-a+.036);
      for (const h of (gate ? [.15,1.25,2.25] : [.205,railing-.015])) put(bar.clone(),a-.018,h);
      const gaps = Math.max(1,Math.round((b-a)/(gate ? .16 : .24)));
      for (let k=1; k<gaps; k++) put(picket.clone(),a+(b-a)*k/gaps,0);
    }
  }
  if (fit(mesh,parts)) mesh.material = railIron();
}

// Match the low rail and entry gaps of the villa. Preserve the existing
// roof beam, corner supports and brackets at the start of the same batch.
export function verandaRail(root,start,lines) {
  const mesh = root.getObjectByName('e03:veranda:e03_cream');
  if (!mesh || !start) return;
  const keep = new THREE.BufferGeometry();
  for (const [key,attr] of Object.entries(mesh.geometry.attributes)) {
    keep.setAttribute(key,new THREE.BufferAttribute(attr.array.subarray(0,start*attr.itemSize),attr.itemSize));
  }
  keep.setIndex(Array.from({length:start},(_,i)=>i));
  const parts = [], posts = new Set();
  const spindle = turned([[.021,.24],[.021,.31],[.015,.35],[.014,.56],
                          [.022,.67],[.018,.73],[.018,.91]],10,1.6);
  function post(x,z,stub=false) {
    const key = Math.round(x*100)+':'+Math.round(z*100);
    if (posts.has(key)) return;
    posts.add(key);
    const w = stub ? .123 : .101, top = stub ? 1.1 : 1;
    piece(parts,softBox(w,top-.145,w,.006,1.6,1),x,(top+.095)/2,z);
    piece(parts,softBox(w+.016,.038,w+.016,.006,1.6,1),x,top-.019,z);
  }
  for (const line of lines) for (let i=1; i<line.length; i++) {
    const [x,z] = line[i-1], [ex,ez] = line[i];
    const len = Math.hypot(ex-x,ez-z), angle = Math.atan2(ez-z,ex-x);
    if (len<.3) { post(x,z,true); continue; }
    post(x,z);
    if (i===line.length-1) post(ex-.036*(ex-x)/len,ez-.036*(ez-z)/len);
    for (const [y,h,w] of [[.945,.09,.090],[.22,.07,.066]]) {
      piece(parts,softBox(len-.076,h,w,.009,1.6,1),(x+ex)/2,y,(z+ez)/2,angle);
    }
    const n = Math.max(2,Math.round(len/.16));
    for (let k=1; k<n; k++) {
      piece(parts,spindle.clone(),x+(ex-x)*k/n,0,z+(ez-z)*k/n,angle);
    }
  }
  for (const g of parts) {
    const p = g.attributes.position, rgb = new Float32Array(3*p.count);
    for (let i=0; i<p.count; i++) {
      const base = 1-Math.min(1,(p.getY(i)-.12)/.28);
      const value = .95-.18*base+.04*Math.sin(p.getX(i)*6+p.getZ(i)*3);
      rgb[3*i] = value;
      rgb[3*i+1] = value-.025*base;
      rgb[3*i+2] = value-.05*base;
    }
    g.setAttribute('color',new THREE.BufferAttribute(rgb,3));
  }
  fit(mesh,[keep,...parts]);
}

/** Carved limestone within the four original Concorde slab envelopes.
 * The plinth starts under the raised paving. Each turned stem seats
 * in both mouldings. End piers close the run at full height. */
export function concordeRail(mesh) {
  const parts = [], {width:L} = mesh.geometry.parameters;
  const course = (x,y,w,h,d) => piece(parts,softBox(w,h,d,.009,1.5,1),x,y,0);
  course(0,-.31,L,.24,.405);
  course(0,-.185,L,.044,.42);
  course(0,.327,L-.65,.076,.312);
  course(0,.385,L-.65,.072,.39);
  for (const sign of [-1,1]) {
    const x = sign*(L/2-.203);
    course(x,.085,.35,.52,.36);
    course(x,.38,.405,.10,.42);
  }
  const stem = turned([[.096,-.168],[.096,-.135],[.072,-.107],[.086,-.04],
    [.066,.055],[.062,.163],[.064,.211],[.087,.244],[.088,.297]],16,1.5);
  for (let i=-6; i<=6; i++) piece(parts,stem.clone(),i*(L-.95)/13,0,0);
  fit(mesh,parts);
}


// E08. The landing returns to a shared newel at the cliff stair. One
// continuous stone foot runs below the deck edge into the masonry bed.
export function terraceStone(mesh,points,y0,joinEnd) {
  const parts = [], landing = points.length > 2;
  const stem = turned([[.089,.159],[.089,.226],[.068,.264],[.093,.370],
    [.064,.491],[.053,.66],[.060,.744],[.088,.789],[.088,.867]],12,1.5);
  // On the stair return the coping reaches down to the course 60 mm
  // below the walking surface. Its underside doesn't overhang the stair.
  const bed = landing ? -.088 : 0;
  function pier(x,z) {
    piece(parts,softBox(.496,.21-bed,.496,.013,1.5,1),x,y0+(.21+bed)/2,z);
    piece(parts,softBox(.439,.787,.439,.016,1.5,1),x,y0+.587,z);
    piece(parts,softBox(.5,.092,.5,.014,1.5,1),x,y0+1.004,z);
  }
  pier(...points[0]);
  for (let i=1; i<points.length; i++) {
    const [x,z] = points[i-1], [a,b] = points[i];
    const dx = a-x, dz = b-z, length = Math.hypot(dx,dz), yaw = Math.atan2(dz,dx);
    const last = i===points.length-1;
    const L = length-(last && !joinEnd ? .25 : 0);
    const bays = Math.max(1,Math.round(L/6));
    const bay = L/bays;
    for (let j=0; j<bays; j++) {
      const t = j*bay;
      if (!last || !joinEnd || j+1<bays) pier(x+dx*(t+bay)/length,z+dz*(t+bay)/length);
      const place = (g,u,y) => piece(parts,g,x+dx*(t+u)/length,y0+y,z+dz*(t+u)/length,yaw);
      const course = (lo,hi,w) =>
        place(softBox(bay-.4,hi-lo,w,.011,1.5,1),bay/2,(lo+hi)/2);
      course(bed+.011,.18,.432);
      course(.843,.927,.302);
      course(.908,1,.392);
      const count = Math.max(1,Math.round((bay-.44)/.42));
      for (let k=0; k<count; k++) place(stem.clone(),.22+(bay-.44)*(k+.5)/count,0);
    }
  }
  fit(mesh,parts);
}

// The Scalinata, terraces and belfry in E02 share one marble batch
// with the rest of each block. Keep its cornices, lintels and handrails.
export function piazzaRails(root,stock) {
  if (!stock) return;
  const mesh = root.getObjectByName(root.name+':np_marble');
  const g = mesh.geometry, parts = [], keep = new THREE.BufferGeometry();
  const index = [], profiles = new Map();
  let i = 0;
  for (const [first,end,x,y,z,h,tile] of stock) {
    while (i<first) index.push(i++);
    i = end;
    if (!profiles.has(h)) {
      const rings = [[.074,-.005],[.074,h*.09],[.057,h*.14],[.084,h*.29],
        [.065,h*.43],[.046,h*.68],[.047,h*.80],[.07,h*.91],[.07,h+.005]];
      profiles.set(h,turned(rings,12,tile));
    }
    const stem = profiles.get(h).clone(), p = stem.attributes.position;
    const tone = new THREE.Color().fromBufferAttribute(g.attributes.color,first);
    const rgb = new THREE.BufferAttribute(new Float32Array(3*p.count),3);
    for (let k=0; k<p.count; k++) {
      const t = p.getY(k)/h;
      const v = .8+.2*Math.min(1,6*t,6*(1-t));
      rgb.setXYZ(k,tone.r*v,tone.g*v,tone.b*v);
    }
    stem.setAttribute('color',rgb);
    piece(parts,stem,x,y,z);
  }
  while (i<g.attributes.position.count) index.push(i++);
  for (const [key,attr] of Object.entries(g.attributes)) keep.setAttribute(key,attr);
  keep.setIndex(index);
  fit(mesh,[keep,...parts]);
}
