/**
 * Winter permanent way. Keep the three measured objects in place. The
 * drawing gets a rail profile, fastenings, exposed sleepers and drifts.
 * Coordinates within each section are in metres along, across and up.
 */
import * as THREE from 'three';
import { setGameplayGeometry } from '../engine/gameplay-geometry.js';
import { winterRailFinish } from './rail-finish.js';

const HALF = 1.435 / 2, PITCH = .65, FIRST = .3;
const { smoothstep: smooth, lerp } = THREE.MathUtils;

function at(curve, u) {
  const p = curve.getPointAt(u), t = curve.getTangentAt(u);
  return { x: p.x, z: p.z, tx: t.x, tz: t.z };
}

function sweep() {
  const p = [], uv = [], indices = [], normal = [];
  function point(f, d, a, y, u, v) {
    uv.push(u, v);
    p.push(f.x + d*f.tx + a*f.tz, y, f.z + d*f.tz - a*f.tx);
    return p.length/3 - 1;
  }
  function quad(a,b,c,d) { indices.push(a,b,c, a,c,d); }
  function span(start, size) {
    for (let j = 0; j < size-1; j++) {
      const i = start+j;
      quad(i-size,i,i+1,i-size+1);
    }
  }
  function finish() {
    const g = new THREE.BufferGeometry();
    g.setIndex(indices);
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    if (normal.length) g.setAttribute('normal',new THREE.Float32BufferAttribute(normal,3));
    else g.computeVertexNormals();
    return g;
  }
  return { point, p, uv, indices, normal, quad, triangle: (a,b,c) => indices.push(a,b,c), span, finish };
}

// The horizontal bearing surface rolls off into the head, web and shoe.
// Use arc length from the crown as V, including over the flat and under
// the lip. Height as V would pinch the running surface to a single texel.
const halfSection = [
  [.022, .16], [.03, .16], [.0325, .1599], [.0325, .155], [.0325, .141],
  [.028, .136], [.016, .132], [.015, .103], [.02, .097], [.055, .092],
  [.06, .088], [.06, .08],
];
let arc = 0, x = 0, h = .16;
for (const p of halfSection) {
  arc += Math.hypot(p[0]-x,p[1]-h);
  p.push(arc);
  [x,h] = p;
}
const section = [...halfSection.slice().reverse().map(([a,y,v]) => [-a,y,-v]), ...halfSection];

// A chord is acceptable only when both shoe edges stay within 0.08 mm
// at every omitted station. The running faces lie between these limits.
// Use the original arc distances for the UVs, even on a long straight.
const turnLimit = Math.cos(.12*Math.PI/180), edge = HALF+.06, error2 = .00008**2;
function railStations(frames,denseUntil) {
  const d = new Float64Array(frames.length);
  for (let i=1; i<frames.length; i++) {
    const a = frames[i-1], b = frames[i];
    d[i] = d[i-1]+Math.hypot(b.x-a.x,b.z-a.z);
  }
  function fits(i,j) {
    const a = frames[i], b = frames[j], span = d[j]-d[i];
    if (span<=0 || span>8 || a.tx*b.tx+a.tz*b.tz<turnLimit) return false;
    for (let k=i+1; k<j; k++) {
      const p = frames[k], t = (d[k]-d[i])/span;
      const x = p.x-lerp(a.x,b.x,t), z = p.z-lerp(a.z,b.z,t);
      const dx = edge*(p.tz-lerp(a.tz,b.tz,t)), dz = edge*(lerp(a.tx,b.tx,t)-p.tx);
      if ((x+dx)**2+(z+dz)**2 > error2 || (x-dx)**2+(z-dz)**2 > error2) return false;
    }
    return true;
  }
  const kept = [];
  for (let i=0, last=0; i<frames.length; i++) {
    // Preserve the welds and the original sampling from the abutment
    // through the full grade and switch. Both rails share the stations.
    if (i>1 && i<frames.length-2 && d[i]>denseUntil && fits(last,i+1)) continue;
    kept.push({frame:frames[i],d:d[i]});
    last = i;
  }
  return kept;
}

// A long straight can meet a short chord. Area-weighting the two
// triangles at that seam twists the highlight. Derive the roll from
// the physical cross section instead, independent of chord length.
const rolls = section.map((_,i) => {
  const a = section[Math.max(0,i-1)], b = section[Math.min(section.length-1,i+1)];
  const w = b[0]-a[0], h = b[1]-a[1], len = Math.hypot(w,h);
  return [w/len,h/len];
});

function bars(steel, frames, denseUntil = 0) {
  const stations = railStations(frames,denseUntil);
  for (const hand of [-1,1]) for (const {frame:f,d} of stations) {
    let start;
    for (let j=0; j<section.length; j++) {
      const [a,y,v] = section[j], [w,h] = rolls[j];
      const first = steel.point(f,0,hand*HALF+a,y,d*1.45+hand*.32,v);
      steel.normal.push(-f.tz*h,w,f.tx*h);
      start ??= first;
    }
    if (d>0) steel.span(start,section.length);
  }
}

// One sleeper per pitch. The timber scan contains five vertical boards.
// Select the interior of one board and run its grain across the track.
// Turn down the bevels within that strip and cut the two ends separately.
const tie = [[-.12,0],[-.12,.07],[-.117,.077],[-.109,.08],[.109,.08],[.117,.077],[.12,.07],[.12,0]];
function sleeper(wood,f,key) {
  const phase = (key*.754878) % 1, plank = .1 + .2*(key*3 % 5);
  const width = 1+.04*Math.sin(7.47*key);
  const row = [];
  for (const a of [-1.25,1.25]) {
    for (const [d,y] of tie) {
      const u = plank+.46*(d+Math.sign(d)*(.08-y));
      row.push(wood.point(f,d*width,a,y,u,.51*a+phase));
    }
  }
  const n = tie.length;
  for (let i=0;i<n-1;i++) wood.quad(row[i],row[i+1],row[i+n+1],row[i+n]);
  for (const side of [1,-1]) {
    const cap = tie.map(([d,y]) => wood.point(f,d*width,1.25*side,y,plank+.6*d,phase+.6*y));
    if (side < 0) cap.reverse();
    for (let i=1;i<n-1;i++) wood.triangle(cap[0],cap[i],cap[i+1]);
  }
}

// Compute the rounded dog spike and its smooth normals once in a local
// frame. Stamp the unchanged cap, sides and UVs into the existing batch.
function dogSpike() {
  const shape = sweep(), n = 8, f = {x:0,z:0,tx:1,tz:0};
  for (let k=0; k<n; k++) {
    const t=k*2*Math.PI/n, c=Math.cos(t), s=Math.sin(t);
    shape.point(f,.018*c,.016*s,.086,.029*c,.4+.024*s);
    shape.point(f,.021*c,.016*s,.111,.022*c,.4+.016*s);
    shape.point(f,.014*c,.011*s,.117,.014*c,.4+.009*s);
  }
  const tip=shape.point(f,0,0,.119,0,.4);
  for (let k=0;k<n;k++) {
    const i=k*3, j=((k+1)%n)*3;
    shape.quad(i,j,j+1,i+1);
    shape.quad(i+1,j+1,j+2,i+2);
    shape.triangle(i+2,j+2,tip);
  }
  const {p,uv,indices} = shape;
  return {p,uv,indices,normal:shape.finish().attributes.normal.array};
}

let spikeTemplate;
function spike(steel,f,a) {
  const {p,uv,normal,indices} = spikeTemplate ??= dogSpike();
  const start = steel.p.length/3;
  for (let i=0,j=0; i<p.length; i+=3,j+=2) {
    steel.point(f,p[i],a-p[i+2],p[i+1],uv[j],uv[j+1]);
    const x = normal[i], z = normal[i+2];
    steel.normal.push(f.tx*x-f.tz*z,normal[i+1],f.tz*x+f.tx*z);
  }
  for (let i=0; i<indices.length; i++) steel.indices.push(start+indices[i]);
}

// Two scales of irregular drifting, with a narrow channel against the
// steel. Leave the timber supported in the channel and carry the outer
// toes below the snow line. The shoulders feather into their surroundings.
function drift(x,z,a,hw) {
  const l = Math.abs(a);
  const gust = Math.sin(1.15*x+.81*z+1.1*Math.sin(.54*z-.31*x));
  const drift = .073 + .022*gust + .013*Math.sin(6.21*z-3.27*x) + .009*Math.sin(19.2*x+13.3*z);
  const bank = .06 + .029*Math.cos(.85*z+.32*x) + .022*gust + .009*Math.sin(7*x-5*z);
  const surface = lerp(drift,bank,smooth(l,.84,1.24));
  const cover = lerp(.03,surface,smooth(Math.abs(l-HALF),.044,.189));
  return lerp(cover,-.043,smooth(l,hw-.35,hw));
}

function bank(ground, curve, length, hw, outer, quay) {
  const positive = outer ? [.42,.678,.76,1.04,1.29,1.5]
    : [.2,.39,.56,.678,.76,.876,1.02,1.13,1.20,1.29,1.39,1.5];
  const stack = positive.map(x => x>1 ? 1+(x-1)*(hw-1)*2 : x);
  const cross = [...stack.slice().reverse().map(a => -a),0,...stack];
  const n = Math.ceil(length/(outer ? .33 : .148));
  for (let i=-1;i<=n+(quay ? 0 : 1);i++) {
    const u = Math.max(0,Math.min(1,i/n)), f = at(curve,u);
    const offset = i<0 ? -.38 : i>n ? .38 : 0;
    let start;
    for (const a of cross) {
      const x = f.x + f.tz*a + f.tx*offset, z = f.z - f.tx*a + f.tz*offset;
      const y = drift(x,z,a,hw);
      const lip = smooth(Math.abs(a),1.04,hw);
      const swell = .22 + .15*Math.sin(.43*x-.98*z) + .08*Math.sin(2.62*x+1.43*z);
      const w = a + Math.sign(a)*lip*swell;
      const k = ground.point(f,offset,w,y,u*length+offset,w);
      start ??= k;
    }
    if (i > -1) ground.span(start,cross.length);
  }
}

/** Preserve the original geometry for measurements. Winter track stays
 * three batches, one material per surface, even with the fastenings. */
export function dressWinterTrack(root, curve, frames, length, hw, options) {
  const { rusty, bridge, id } = options;
  const outer = /:edge/.test(id);
  // Stop the last steel at the quay pivot. The link span starts 80 mm
  // farther along, on the other side of a real expansion gap.
  const quay = options.mission?.id === 'e06' && id === 'berth_track';
  if (quay) frames = frames.slice(0,-1);
  const ground = sweep(), wood = sweep(), steel = sweep();
  if (!bridge) bank(ground, curve, length, hw, outer, quay);
  bars(steel,frames,options.denseUntil);
  for (let d = quay ? .22 : FIRST, i = 0; d < length; d += PITCH, i++) {
    const f = at(curve,d/length);
    sleeper(wood,f,i);
    if (!outer) for (const side of [-1,1]) for (const offset of [-.052,.052]) {
      spike(steel,f,HALF*side+offset);
    }
  }
  function replace(i, component, role) {
    const mesh = root.children[i], g = component.finish();
    setGameplayGeometry(g, mesh.geometry);
    mesh.geometry = g;
    mesh.material = winterRailFinish(role, rusty);
  }
  if (!bridge) replace(0,ground,'bed');
  replace(1,wood,'wood');
  replace(2,steel,'iron');
}

/** Level bearing height through the pivot, 160 mm above the quay. */
export function fitLinkSpan(deck,length) {
  const mesh = deck.getObjectByName('e06:span:e6_rail');
  const rail = sweep();
  bars(rail,[-.08,-length+.05].map(z => ({x:0,z,tx:0,tz:-1})));
  const g = rail.finish();
  setGameplayGeometry(g,mesh.geometry);
  mesh.geometry = g;
  mesh.material = winterRailFinish('iron',false);
  return deck;
}
