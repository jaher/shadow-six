/** Open-air ordnance chests and their tied storm cover. Leave the
 * placement and shadow-volume measurements with the original batches. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { setGameplayGeometry } from '../engine/gameplay-geometry.js';
import { Freight, freightFinish } from './freight.js';
import { appendCases } from './freight-cases.js';

function replace(g, mat, geo, finish = mat) {
  const m = g.children.find(o => o.isMesh && o.material === mat);
  const old = new THREE.BufferGeometry();
  old.setAttribute('position', m.geometry.attributes.position);
  setGameplayGeometry(geo, old);
  m.geometry = geo;
  m.material = finish;
}

const clamp = THREE.MathUtils.clamp;
const sq = x => x*x;

// Cut a soft corner around the load. Under the cord there is a tight
// waist. The same profile and height locate the cord, so it stays against
// the fabric all the way round, even at the rear of the stack.
function tarp(w, height, dx, dz, phase, crown) {
  const a = (w + .083) / 2, b = (.9 * w + .083) / 2;
  const h = (height - .065) / 2;
  const r = .086, belt = h * .25;
  function fit(x, y, z, cord = false) {
    const ox = clamp(x, r-a, a-r), oy = clamp(y, r-h, h-r), oz = clamp(z, r-b, b-r);
    const n = new THREE.Vector3(x-ox, y-oy, z-oz).normalize();
    const upper = Math.max(0, n.y), drop = (h - y) / (h*2);
    const band = Math.exp(-sq((y-belt)/.069));
    const ridges = Math.sin(phase + 34*x + 26*z + drop*2.8)
      + .5*Math.cos(39*z - 52*x + drop*3.1);
    const folds = (.003 + .013*drop)*ridges + .026*drop*drop;
    const radius = r + folds*(1-band) - .012*band + (cord ? .009 : 0);
    return new THREE.Vector3(dx + ox + n.x*radius,
      h + .065 + oy + n.y*r + upper*.013*(1 + Math.sin(13*x - phase)*Math.cos(8*z)),
      dz + oz + n.z*radius);
  }

  const geo = new THREE.BoxGeometry(2*a, 2*h, 2*b, 26, 16, 24);
  const { position: p, uv } = geo.attributes;
  const joins = new Map(), tint = [];
  const perimeter = 4 * (a + b), turns = Math.round(perimeter / .31);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const v = fit(x, y, z);
    const key = [x,y,z].map(c => Math.round(c * 1e5)).join('/');
    if (!joins.has(key)) joins.set(key, []);
    joins.get(key).push(i);
    p.setXYZ(i, v.x, v.y, v.z);
    const normal = geo.attributes.normal;
    // A single roll around the box. Close the last corner on an integer
    // repeat. The lid continues in the same direction as the front fold.
    const u = normal.getX(i) > 0 ? 2*a + b-z :
      normal.getZ(i) < 0 ? 3*a + 2*b-x :
      normal.getX(i) < 0 ? 4*a + 3*b+z : x+a;
    uv.setXY(i, u * turns / perimeter, (normal.getY(i) ? h+b-z : y) / .31);
    const mud = Math.exp(-sq(v.y / .19));
    const ao = 1 - .44*Math.exp(-sq((y-belt)/.04));
    tint.push(ao*(1-.15*mud), ao*(1-.32*mud), ao*(1-.46*mud));
  }
  // The top row supports rifle clearance. Confine the folds above
  // the tie to the measured peak, without changing the cord's fit.
  const waist = h + .065 + belt;
  const peak = new THREE.Box3().setFromBufferAttribute(p).max.y;
  const scale = (crown - waist)/(peak - waist);
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    if (y > waist) p.setY(i, waist+(y-waist)*scale);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(tint, 3));
  geo.computeVertexNormals();
  // UV splits in a box must not leave a hard line in the folded corners.
  const n = geo.attributes.normal, v = new THREE.Vector3(), tmp = new THREE.Vector3();
  for (const group of joins.values()) {
    if (group.length === 1) continue;
    v.set(0,0,0);
    for (const i of group) v.add(tmp.fromBufferAttribute(n, i));
    v.normalize();
    for (const i of group) n.setXYZ(i, v.x, v.y, v.z);
  }
  const ring = [];
  for (const sign of [-1,1]) {
    for (let i = 0; i < 26; i++) ring.push(fit(sign*a*(1-i/13), belt, sign*b, true));
    for (let i = 0; i < 24; i++) ring.push(fit(-sign*a, belt, sign*b*(1-i/12), true));
  }
  const curve = new THREE.CatmullRomCurve3(ring, true);
  const rope = new THREE.TubeGeometry(curve, 124, .012, 10, true);
  const u = rope.attributes.uv;
  for (let i = 0; i < u.count; i++) u.setX(i, u.getX(i) * 16);
  return { geo, rope };
}

// A grain sack spreads at the foot and necks in under the tie.
function bag(x, z, angle) {
  const sack = new THREE.SphereGeometry(1, 26, 22);
  const p = sack.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i), v = p.getY(i), t = p.getZ(i);
    const fullness = (1-.22*v) * (1 - .48*Math.exp(-sq((v-.84)/.071)));
    const crease = .018 * Math.cos(14*u + 7*t + v);
    p.setXYZ(i, .215*u*(fullness+crease)+.018*v, Math.max(0, v+.78)*.33, .194*t*(fullness+crease));
  }
  sack.computeVertexNormals();
  return sack.rotateY(angle).translate(x, 0, z);
}


export function coverStores(g, M, { big, w, d, H, L, W, cx, z0, tx, tz, tw, th }, R) {
  const cases = [
    { x:cx, y:0, z:z0, w:L, d:W, h:H, rot:.025*R() },
    { x:cx+.012, y:0, z:z0+W+.04, w:L, d:W, h:H, rot:0 },
    { x:cx, y:H, z:z0+W*.5, w:L*.9, d:W*.95, h:H, rot:0 },
  ];
  if (big) cases.push({ x:w/2-L/2-.08, y:0, z:d/2-W/2-.15, w:L, d:W, h:H, rot:0 });
  const chests = new Freight();
  appendCases(chests, cases, R);
  const wash = [.58,.67,.5];
  for (let i = 0; i < chests.colour.length; i++) {
    if (chests.uv[Math.floor(i/3)*2] < .8) chests.colour[i] *= wash[i%3];
  }
  replace(g, M.body, chests.geometry(), freightFinish('fir'));

  const marks = new Freight();
  for (const c of cases.slice(1)) {
    const fit = .01 * Math.min(1, c.w/.84, c.d/.58, c.h/.51);
    marks.board(c.x, c.y+c.h*.55, c.z+c.d/2-fit+.0008, c.w*.34, .05, .002, 0, 1);
  }
  replace(g, M.stencil, marks.geometry());

  const wood = new Freight();
  // The exposed bottom of the covered load carries the hem 65 mm up.
  wood.board(tx,.0325,tz, tw,.065,tw*.9,0,.61);
  if (big) appendCases(wood, [0,1].map(k => ({
    x:-w/2+.75, y:k*.22, z:d/2-.3, rot:.02*k, w:1.2, d:.38, h:.22,
  })), R);
  replace(g, M.wood, wood.geometry(), freightFinish('fir'));

  const old = g.children.find(o => o.material === M.tarp).geometry;
  old.computeBoundingBox();
  const { geo, rope } = tarp(tw, th, tx, tz, R()*Math.PI*2, old.boundingBox.max.y);
  replace(g, M.tarp, geo, freightFinish('duck'));
  const bags = [bag(tx - (big ? .25 : 0), tz + tw*.45 + .305, -.11)];
  if (big) bags.push(bag(tx+.25, tz + tw*.45 + .326, .21));
  // Sacks and hawser share the same old burlap batch.
  replace(g, M.sack, mergeGeometries([...bags, rope], false));
  return g;
}
