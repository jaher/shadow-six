/** Timber goods only. Parked vehicles, landmark anchors and the RAF
 * supply drop use this placeholder too, with their own scripted art. */
import * as THREE from 'three';
import { Freight } from './freight.js';

export const TIMBER_CASE = /^(|crates|stack_large|crate_big|crates_big|crates_pile|crate_stack|ammo_boxes|ammo_crates|crates_ammo)$/;

/** A third low case previously shared the second one's centre. Split
 * that bay in depth. Raised cases bridge two level sets of bearers. */
export function caseLayout(parts) {
  const split = parts.length === 3 && !parts[2].top;
  // map-builder measures the actual rendered top for body clearance.
  // Support the raised case at its authored elevation. BoxGeometry used
  // float32 half extents before translating the upper face to that level.
  const level = parts[2]?.deck || 0;
  return parts.map(({x, z, rot, top, s}, i) => {
    if (top) return {x, y:level, z, rot, w:s, d:s, h:s*.4 + Math.fround(s*.4)};
    const h = level || s*.8;
    const pair = split && i > 0;
    const bay = Math.abs(x) - .006;
    // Slightly stagger the ends. The inner corner of a turned box must
    // stay on its own side of the centreline, handles included.
    const d = pair ? .49 * s : s;
    if (pair) rot *= .36;
    const c = Math.cos(rot), a = Math.abs(Math.sin(rot));
    const w = Math.min(s, (2*bay - a*d)/c);
    if (pair) z = parts[1].z + (i === 1 ? -1 : 1) * (.005 + (c*d + a*w)/2);
    return {x,y:0,z,rot,w,d,h};
  });
}

// A slack hawser loop with both ends fastened into the short end.
export function handle(batch, x, y, gap, radius, sag, sign) {
  const tint = new THREE.Color(.84,.77,.65);
  let run = 0, last = 0;
  for (let i = 0; i <= 12; i++) {
    const t = i/12, bend = 4*t*(1-t), slope = sag*(8*t-4);
    const a = Math.atan2(slope, gap);
    if (i) run += Math.hypot((bend-last)*sag,gap/12);
    last = bend;
    const count = batch.coarse ? 6 : 10;
    for (let j = 0; j <= count; j++) {
      const theta = Math.PI*j*2/count;
      const nx = Math.cos(theta), ny = Math.sin(theta)*Math.cos(a), nz = -Math.sin(theta)*Math.sin(a);
      const v = batch.vertex(x + radius*(nx + 2.5*sign*bend), y - sag*bend + radius*ny, gap*(t-.5) + radius*nz,
        nx,ny,nz,.38+radius*theta/.55,run/.55,tint,.66+.21*Math.cos(t*57+theta*2));
      if (batch.coarse) {
        const u = Math.round(i/3)*3, t = Math.round(j/2)*2;
        batch.coarse[v] = v + (u-i)*7 + t-j;
      }
      if (i && j) batch.quad(v-count-2,v-count-1,v,v-1);
    }
  }
}

export function timberCases(group, parts, R) {
  const batch = new Freight();
  appendCases(batch,caseLayout(parts),R);
  batch.finish(group.children[0]);
  return group;
}

export function appendCases(batch,specs,R) {
  for (const {x,y,z,rot,w,d,h} of specs) {
    const start = batch.p.length;
    const k = Math.min(1,w/.84,d/.58,h/.51);
    const t = .029*k, rail = .077*k, fit = .01*k;
    const width = w - 4*t, depth = d - 2*fit, height = h - t, brace = width*.32;
    const board = (...a) => batch.board(...a);
    const stain = .81 + R()*.17;
    const grain = () => stain*(.73 + R()*.26);
    const rows = Math.max(2, Math.ceil((height-t)/.187));
    const serial = Math.floor(997 * stain);
    for (const sign of [-1,1]) {
      for (let i = 0; i < rows; i++) {
        const dy = (height-t)/rows;
        const shade = grain() * (i===0 ? .77 : 1);
        board(0, (i+.5)*dy, sign*(depth-t)/2, width, dy, t, 0, shade);
        // Use only the outward plane of one plank. Stop short of the
        // bevels, end irons and becket. Leave some boxes unmarked.
        if (i === Math.floor((rows-1)/2) && serial % 5) {
          const length = Math.min(.345, .63*width, dy*1.95);
          const slot = (1 + serial % 8) * (serial % 3 === 1 ? -1 : 1);
          batch.markPanel(sign, (i+.5)*dy, length, slot);
        }
        board(sign*(width-t)/2, (i+.5)*dy, 0, t, dy, depth-2*t, 2, grain());
      }
      for (const j of [-1,1]) {
        board(sign*(width+t)/2, height/2, j*(depth-rail)/2, t,height,rail, 1, grain());
        // Cover the seam between lid and wall with a folded metal strap.
        board(sign*brace, height-.053*k, j*(depth+fit)/2, rail*.59, .106*k, fit, 1, .86, true);
        for (const yy of [.022,.081]) {
          board(sign*brace, height-yy*k, j*(depth+fit*1.36)/2, .012*k,.012*k,.004*k, 2,.52,true);
        }
      }
      board(sign*brace, h-t/2, 0, rail, t, depth, 2, grain());
      const gap = Math.min(.32*k, depth*.46);
      handle(batch, sign*(width/2-.002*k), height*.68, gap, .012*k, .145*k, sign);
    }
    const n = Math.max(2, Math.ceil(depth/.178));
    for (let i=0; i<n; i++) board(0,height-t/2,depth*((i+.5)/n-.5), width,t,depth/n, 0,grain());
    // An actual base closes the gaps beneath a bridging crate.
    const count = Math.ceil((depth-2*t)/.25), plank = (depth-2*t)/count;
    for (let i=0; i<count; i++) board(0,t/2,(i+.5-count/2)*plank,width-2*t,t,plank,0,.49);
    orient(batch, start, x, y, z, rot);
  }
}

// The clasp sits on the front board inside the measured box. Leave
// enough depth for the iron tongue on both accessible sides.
export function dispatchCase(mesh, { w, h, d, y, olive }, R) {
  const batch = new Freight();
  const depth = d - .004;
  appendCases(batch, [{ x: 0, y, z: 0, w, h, d: depth, rot: 0 }], R);
  if (olive) stainOlive(batch);
  const k = Math.min(1, w / .84, depth / .58, h / .51);
  const face = depth / 2 - .01 * k;
  for (const sign of [-1, 1]) {
    batch.board(0, y + h - .084 * k, sign * (face + .0015), .041, .078 * k, .003, 1, .83, true);
    batch.board(0, y + h - .112 * k, sign * (face + .0045), .025, .011, .003, 0, .64, true);
  }
  batch.finish(mesh);
  mesh.receiveShadow = true;
  return mesh;
}

// The drop's removable lid has two raised runners. Let the snow settle
// around their shoulders, thin at the windward corner and roll down
// inside the boards on all four sides, including the shallow end grain.
export function caseDrift({ w, h, d }, phase) {
  const k = Math.min(1, w / .84, (d-.004) / .58, h / .51);
  const t = .029*k, width = w-4*t, span = d-.004-.02*k;
  const top = new THREE.PlaneGeometry(width-.02, span-.02, 36, 26).rotateX(-Math.PI/2);
  const p = top.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    const rail = Math.abs(Math.abs(x)-.32*width);
    const edge = Math.min(width/2-Math.abs(x), span/2-Math.abs(z));
    const cover = THREE.MathUtils.smoothstep(edge, .01, .07+.022*Math.sin(23*x+29*z+phase));
    const gust = .82 + .28*Math.cos(13*x+8*z+phase) + .09*Math.sin(43*z-13*x);
    const ridge = 1 - THREE.MathUtils.smoothstep(rail, .03*k, .073*k);
    const melt = THREE.MathUtils.smoothstep(-.1, .3, x-z);
    p.setY(i, h-t-.006 + cover*(.057*gust*(1-.60*melt) + .66*t*ridge));
  }
  top.computeVertexNormals();
  return top;
}

function orient(batch, start, x, y, z, rot) {
  const c = Math.cos(rot), s = Math.sin(rot);
  for (let j = start; j < batch.p.length; j += 3) {
    for (const v of [batch.p,batch.n]) {
      const a = v[j], b = v[j+2];
      v[j] = c*a+s*b; v[j+2] = c*b-s*a;
    }
    batch.p[j] += x; batch.p[j+1] += y; batch.p[j+2] += z;
  }
}

// A thrown lure and its save-game replacement use the same pickup
// factory as a supply case. Match the 90 by 30 by 60 mm packet in flight.
export function landedPacket(mesh) {
  const b = new Freight();
  const band = (x, w, shade, ink) => {
    const first = b.colour.length;
    b.board(x, -.165, 0, w, .03, .06, 0, shade);
    for (let i=first; i<b.colour.length; i++) b.colour[i] *= ink[i%3];
  };
  const paper = [1,.93,.75];
  band(-.018, .054, 1, paper);
  band(.014, .01, .86, [.81,.27,.11]);
  band(.032, .026, 1, paper);
  b.finish(mesh);
}

function stainOlive(batch) {
  // Stain only the fir strip of the atlas, including the lid boards.
  for (let i = 0; i < batch.uv.length / 2; i++) {
    if (batch.uv[i * 2] >= .8) continue;
    batch.colour[i * 3] *= .57;
    batch.colour[i * 3 + 1] *= .75;
    batch.colour[i * 3 + 2] *= .56;
  }
}

// RAF cases retain the painted core and the stencil. Two cleats on each
// end support the iron binding over the lid. Lashings on the outer walls
// clear the neighbouring case even where the two meet at a slight angle.
export function dropBindings(crates) {
  const batch = new Freight();
  for (const { x, z, s, rot } of crates) {
    const first = batch.p.length, h = s * .8;
    for (const side of [-1, 1]) {
      const a = side * s * .424;
      for (const end of [-1, 1]) {
        batch.board(a, h / 2, end * (s / 2 + .009), .061, h, .018, 1, .92);
        batch.board(a, h / 2, end * (s / 2 + .02), .029, h, .004, 1, .85, true);
        for (const y of [.032, h - .036]) {
          batch.board(a, y, end * (s / 2 + .024), .009, .009, .004, 2, .52, true);
        }
      }
      batch.board(a, h + .002, 0, .029, .004, s + .044, 2, .85, true);
    }
    const outer = Math.sign(x);
    handle(batch, outer * (s / 2 - .003), h * .7, .24, .013, .127, outer);
    orient(batch, first, x, 0, z, rot);
  }
  stainOlive(batch);
  return batch.geometry();
}
