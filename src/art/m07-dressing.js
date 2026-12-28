/**
 * M7 "Chase of the Wolves" (Arendal harbour, 7 February 1942) second art pass: the pieces the first pass left as
 * placeholders, and the set dressing of the open ground nobody crosses (the pocket's stores dump, the bombed lorry in
 * the ruins field, the fishermen's gear on the lighthouse mole: missions/m07 `M07_DRESSING`).
 *
 * - `parachute_tree` (sign, block 0; dossier §5.4 "the tree where the parachute hangs"): the drop's canopy caught in the
 *   crown of the pine by the crate, thrown over its top and draped down the side the wind carried it, its hem hanging
 *   free under the last branches it rests on, the rigging lines running down to the container's riser, and the rest of
 *   the silk spilled down the trunk into the heap at its foot — the first pass's draped heap vertex for vertex (what a
 *   body keeps clear of there, as before). The canopy is above a walker's head (the hem from 3.4 m up); the lines' last
 *   metre comes down steeply onto the container inside its own clearance.
 * - `fish_gear` (crates, B.LOW): a fisherman's gear on the mole: tarred fish boxes stacked two high, slatted creels
 *   (lobster pots) and a coil of rope, inside the def's w × d.
 * Local frames as props.js (origin on the ground at the structure's x, z; +X along w at `rot`).
 * @module art/m07-dressing
 */
import * as THREE from 'three';
import { dressingMaterial, consolidate, rng, seedOf, fbm, boxUV } from './dressing.js';
import { paintedMaterial, buildSignVariant } from './kit-props.js';
import { Freight, freightFinish } from './freight.js';
import { setGameplayGeometry } from '../engine/gameplay-geometry.js';
import { silkMaterial } from './m04-dressing.js';

/** The `crates` variants this module draws (props.js dispatch). */
export const M07_PIECE_RX = /^(fish_gear)$/;

const mesh = (geo, mat, cast = true) => { const m = new THREE.Mesh(geo, mat); m.castShadow = cast; m.receiveShadow = true; return m; };

/**
 * The canopy in the pine (local frame of the sign). `p.tree` [x, z, h] (world: the trunk and the tree's height),
 * `p.riser` [x, z, y] (world: where the lines meet on the container), `p.crown` the crown's radius at its base (m),
 * `p.crownBase` its height (m). The sheet hangs on the riser's side of the crown (the wind's).
 * @param {object} p sign params (x, z, id, tree, riser, crown?, crownBase?)
 */
export function buildParachuteTree(p) {
  const g = new THREE.Group(); g.name = 'dressing:parachute_tree';
  const heap = buildSignVariant({ ...p, variant: 'parachute_draped' }); // (its own seed: the id, as the first pass drew it)
  const R = rng(seedOf(p.id ?? 'chute')), s = R() * 40;
  const [tx, tz, th] = p.tree ?? [p.x ?? 0, p.z ?? 0, 10], X0 = p.x ?? 0, Z0 = p.z ?? 0;
  const ax = tx - X0, az = tz - Z0;                                       // the trunk, local
  const [rx, rz, ry] = p.riser ?? [tx + 3, tz - 2.5, 1];
  const lx = rx - X0, lz = rz - Z0;
  // (on the side towards the heap at the sign's origin: the south-east one, the camera's — the crown's top stands too far
  // up the screen for the north edge's view to take in; the sheet rests on the branches from TOP down to SUP)
  const phi = Math.atan2(-az, -ax);
  const cb = p.crownBase ?? 0.25 * th, R0 = p.crown ?? 0.3 * th;
  const cone = (y) => Math.max(0.15, R0 * Math.min(1, (th - y) / (th - cb)));
  const NU = 26, NV = 30, TOP = 0.72 * th, SUP = 0.5 * th, HEM = 0.36 * th;
  const pos = [], col = [], uv = [], idx = [], hem = [];
  for (let i = 0; i <= NU; i++) {
    const u = i / NU, y0 = TOP + (HEM - TOP) * u;
    const span = (0.45 + 0.7 * Math.min(1, u * 1.6)) * (1 - 0.12 * Math.sin(u * 5 + s));    // half-width (rad) round the crown
    for (let j = 0; j <= NV; j++) {
      const v = (j / NV) * 2 - 1, th2 = phi + v * span + 0.12 * Math.sin(u * 4 + v * 2 + s);
      const gore = Math.sin((v * 7 + 0.4 * Math.sin(u * 6 + s)) * Math.PI);               // the gores' folds
      const yS = Math.max(y0, SUP);                                                        // last support on the crown
      const sag = 0.18 * Math.max(0, Math.sin(u * Math.PI * 3.2 + v)) * (y0 > SUP ? 1 : 0); // between the branch tiers
      let r = (u < 0.03 ? 0.6 : cone(yS) + 0.32) + 0.1 * Math.abs(gore) + 0.08 * fbm(u * 3, v * 3, s, 7, 2);
      let y = y0 - sag;
      if (y0 < SUP) {                                                                      // hanging free: straight down,
        const k = (SUP - y0) / (SUP - HEM);                                                 // the skirt gathered in a little
        r = r * (1 - 0.18 * k) + 0.25 * Math.abs(gore) * k;
        y = y0 - 0.25 * Math.abs(v) * k;                                                    // (the corners hang lower)
      }
      const x = ax + Math.cos(th2) * r, z = az + Math.sin(th2) * r;
      pos.push(x, y, z); uv.push(v * 2, u * 3);
      const shade = (0.78 + 0.22 * (0.5 + 0.5 * gore)) * (Math.abs(gore) > 0.96 ? 0.82 : 1) * (y0 < SUP ? 0.9 : 1);
      col.push(shade, shade, shade * 0.98);
      if (i === NU && j % 3 === 0) hem.push(new THREE.Vector3(x, y, z));
    }
  }
  for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) {
    const a = i * (NV + 1) + j, b = a + NV + 1;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx); geo.computeVertexNormals();
  const silk = mesh(geo, silkMaterial(), true); silk.name = 'chute:silk';
  // the rigging lines: from the hem, gathered, down to the riser on the container (the last metre steep, onto its lid)
  const cord = paintedMaterial('canvas', 0xcfc6ac), web = paintedMaterial('canvas', 0xb9ae8c);
  const riser = new THREE.Vector3(lx, ry + 0.02, lz), hc = hem.reduce((a, h) => a.add(h), new THREE.Vector3()).multiplyScalar(1 / hem.length);
  // where the lines gather on the riser: just over the crates (above a walker's body band, 1.8 m), a hand towards the canopy
  const hd = new THREE.Vector3(hc.x - riser.x, 0, hc.z - riser.z).normalize();
  const top = riser.clone().addScaledVector(hd, 0.3); top.y = riser.y + 0.9;
  for (const h of hem) {
    const mid = h.clone().lerp(top, 0.55); mid.y -= 0.12 + R() * 0.12;
    g.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([h, mid, top]), 10, 0.012, 3, false), cord, false));
  }
  g.add(mesh(new THREE.TubeGeometry(new THREE.LineCurve3(riser, top), 2, 0.028, 5, false), web, false));
  // the spill: a twisted band of silk from the hem on the heap's side down the trunk into the heap (the heap's crown at
  // the sign's origin, ~1.1 m high); it meets the ground only inside the heap
  const ha = phi, a0 = phi, rH = cone(HEM + 1.2) + 0.3;                    // (the canopy's middle, over the heap)
  const SP = [], SC = [], SI = [], NS = 14;
  for (let i = 0; i <= NS; i++) {
    const t = i / NS, top3 = [ax + Math.cos(a0) * rH, HEM + 0.1, az + Math.sin(a0) * rH], bot = [ax * 0.25, 1.05, az * 0.25];
    const cx = top3[0] + (bot[0] - top3[0]) * t, cz = top3[2] + (bot[2] - top3[2]) * t, cy = top3[1] + (bot[1] - top3[1]) * t - 0.35 * Math.sin(Math.PI * t);
    const wdt = 0.55 + 0.35 * t, tw = 0.6 * t + 0.25 * Math.sin(t * 5 + s), nx = -Math.sin(ha + tw), nz = Math.cos(ha + tw);
    for (const e of [-1, 1]) { SP.push(cx + nx * wdt * e, cy + 0.05 * e * Math.sin(t * 9), cz + nz * wdt * e); const k = 0.82 + 0.12 * e * Math.sin(t * 7 + s); SC.push(k, k, k * 0.98); }
    if (i < NS) { const a = i * 2; SI.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.Float32BufferAttribute(SP, 3)); sg.setAttribute('color', new THREE.Float32BufferAttribute(SC, 3));
  sg.setAttribute('uv', new THREE.Float32BufferAttribute(SP.map((v, i) => (i % 3 === 1 ? 0 : v * 0.5)).filter((_, i) => i % 3 !== 1), 2));
  sg.setIndex(SI); sg.computeVertexNormals();
  const spill = mesh(sg, silkMaterial(), true); spill.name = 'chute:spill';
  // (the canopy, its lines, riser and spill are cloth and cord: no body-height obstacle beyond the heap and the crates
  // they hang over — kept out of the walk-grid measures (userData.clip = false), so the walk round the drop is as before)
  const out = consolidate(g);
  for (const m of [...out.children, silk, spill]) m.userData.clip = false;
  out.add(silk, spill, heap);
  return out;
}

/**
 * A fisherman's gear on the mole (crates variant `fish_gear`, local w × d): tarred fish boxes stacked two high along
 * +X, a row of slatted creels (lobster pots: a plank base, three bent hoops, laths and a net end) beside them, and a
 * coil of rope on the boxes. Everything inside w × d and under the def's h.
 */
export function buildFishGear(p) {
  const w = p.w ?? 3, d = p.d ?? 1.6, h = p.h ?? 0.9, R = rng(seedOf(p.id ?? 'fish_gear'));
  const g = new THREE.Group(); g.name = 'dressing:fish_gear';
  const tar = paintedMaterial('planks', 0x4a3d30), lath = paintedMaterial('planks', 0x8a7458), net = paintedMaterial('canvas', 0x6f6a58);
  const rope = paintedMaterial('canvas', 0xa8956c);
  const boxes = [], pots = [];
  // fish boxes: 0.8 × 0.5 × 0.3, two rows on the -z half, the top layer a little askew
  const bw = 0.8, bd = 0.5, bh = 0.3, nx = Math.max(1, Math.floor((w * 0.55) / bw));
  for (let k = 0; k < nx; k++) for (let layer = 0; layer < (h > 0.7 ? 2 : 1); layer++) {
    if (layer && R() < 0.3) continue;
    const box = new THREE.Group(); box.position.set(-w / 2 + bw / 2 + 0.05 + k * (bw + 0.04) + (layer ? (R() - 0.5) * 0.08 : 0), layer * bh, -d / 2 + bd / 2 + 0.05);
    box.rotation.y = layer ? (R() - 0.5) * 0.12 : 0;
    for (const [sx, sz, lx, lz] of [[0, -1, bw, 0.03], [0, 1, bw, 0.03], [-1, 0, 0.03, bd], [1, 0, 0.03, bd]]) {
      const s = mesh(boxUV(new THREE.BoxGeometry(lx, bh * 0.92, lz), 0.6), tar);
      s.position.set(sx * (bw / 2 - 0.015), bh * 0.46, sz * (bd / 2 - 0.015)); box.add(s);
    }
    const floor = mesh(boxUV(new THREE.BoxGeometry(bw - 0.04, 0.03, bd - 0.04), 0.6), tar); floor.position.y = 0.03; box.add(floor);
    g.add(box); boxes.push(box);
  }
  // creels on the +z half: plank base, three hoops, laths along the top, a net over one end
  const cl = 0.75, cw = 0.48, n2 = Math.max(1, Math.floor((w * 0.9) / (cl + 0.12)));
  for (let k = 0; k < n2; k++) {
    const c = new THREE.Group(); c.position.set(-w / 2 + cl / 2 + 0.06 + k * (cl + 0.12), 0, d / 2 - cw / 2 - 0.06); c.rotation.y = (R() - 0.5) * 0.2;
    c.add(mesh(boxUV(new THREE.BoxGeometry(cl, 0.04, cw), 0.6), lath));
    for (const x of [-cl / 2 + 0.05, 0, cl / 2 - 0.05]) {
      const hoop = mesh(new THREE.TorusGeometry(cw / 2 - 0.02, 0.015, 4, 10, Math.PI), lath);
      hoop.position.set(x, 0.04, 0); hoop.rotation.y = Math.PI / 2; c.add(hoop);
    }
    for (let a = 0.35; a < Math.PI; a += 0.55) {
      const l = mesh(boxUV(new THREE.BoxGeometry(cl, 0.02, 0.03), 0.6), lath);
      l.position.set(0, 0.04 + Math.sin(a) * (cw / 2 - 0.02), Math.cos(a) * (cw / 2 - 0.02)); c.add(l);
    }
    const end = mesh(new THREE.CircleGeometry(cw / 2 - 0.03, 10, 0, Math.PI), net, false);
    end.position.set(cl / 2 - 0.05, 0.04, 0); end.rotation.y = Math.PI / 2; c.add(end);
    g.add(c); pots.push(c);
  }
  // a coil of rope on the boxes
  const coil = mesh(new THREE.TorusGeometry(0.2, 0.05, 6, 14), rope);
  coil.rotation.x = Math.PI / 2; coil.position.set(-w / 2 + bw / 2 + 0.05, (h > 0.7 ? 2 : 1) * bh + 0.05, -d / 2 + bd / 2 + 0.05); g.add(coil);
  // Keep the original measured stack and all seeded placements. The
  // four visible batches share its mesh transforms and shadow flags.
  consolidate(g);
  const [chests,wood,meshEnd,line] = g.children.filter(o => o.isMesh);
  const top = boxes.filter(b => b.position.x < boxes[0].position.x + bw/2).at(-1);
  fishTrays(chests,boxes,top);
  fishPots(wood,meshEnd,pots);
  const path = [];
  // Wind a second course back over the first. Keep the two courses
  // between the battens and the original top used for rifle clearance.
  for (let i=0; i<=120; i++) {
    const t = i / 24, a = t * 2*Math.PI;
    const r = .21 - .048*Math.min(2.5, t, 5-t);
    const y = .046 * THREE.MathUtils.smoothstep(t, 2.16, 2.84);
    path.push(new THREE.Vector3(Math.cos(a)*r,y,Math.sin(a)*r));
  }
  const hemp = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(path),144,.023,10);
  hemp.computeBoundingBox();
  line.geometry.computeBoundingBox();
  const box = hemp.boundingBox, foot = top.position.y+bh;
  const gain = (line.geometry.boundingBox.max.y-foot) / (box.max.y-box.min.y);
  const pos = hemp.attributes.position;
  for (let i=0; i<pos.count; i++) pos.setY(i, foot+gain*(pos.getY(i)-box.min.y));
  hemp.translate(top.position.x,0,top.position.z);
  setGameplayGeometry(hemp,line.geometry);
  line.geometry = hemp;
  return g;
}

/** A `crates` piece of this module by variant. */
export function buildM07Piece(p) {
  return buildFishGear(p);
}

// Tarred boards with hand holes in the ends and a pair of cross battens
// under the line. Each rim now meets the next floor at exactly 300 mm.
function fishTrays(target,boxes,top) {
  const b = new Freight();
  for (const box of boxes) {
    const start = b.p.length;
    b.board(0,.012,0,.746,.024,.444,0,.30);
    for (const side of [-1,1]) {
      const x = side*.386;
      b.board(0,.075,side*.237,.796,.150,.026,0,.36);
      b.board(0,.225,side*.237,.796,.150,.026,0,.48);
      b.board(x,.096,0,.024,.192,.448,2,.46);
      for (const j of [-1,1]) b.board(x,.226,j*.15,.024,.068,.148,2,.40);
      b.board(x,.28,0,.024,.04,.448,2,.54);
      for (const j of [-1,1]) b.board(side*.36,.162,j*.192,.028,.276,.064,1,.39);
      if (box===top) b.board(side*.086,.286,0,.092,.028,.448,2,.60);
    }
    const c=Math.cos(box.rotation.y), s=Math.sin(box.rotation.y);
    for (let i=start; i<b.p.length; i+=3) {
      for (const v of [b.p,b.n]) {
        const x=v[i], z=v[i+2]; v[i]=x*c+z*s; v[i+2]=z*c-x*s;
      }
      b.p[i]+=box.position.x; b.p[i+1]+=box.position.y; b.p[i+2]+=box.position.z;
    }
  }
  b.finish(target);
  target.material=freightFinish('planks');
}

// A single split lath has no seams running through it. The old board
// sheet put a dark joint across the bent wood every few centimetres.
function lath(h, d, phase) {
  const g = new THREE.BoxGeometry(.75,h,d);
  const { position:p, normal:n, uv } = g.attributes;
  for (let i=0;i<p.count;i++) {
    const end = Math.abs(n.getX(i))>.5;
    const across = Math.abs(n.getZ(i))>.5 ? p.getY(i) : p.getZ(i);
    uv.setXY(i,.39+across*Math.min(1.8,.59/d), phase+(end ? p.getY(i) : p.getX(i))/.55);
  }
  return g;
}

// Put the base on the mole and bed the bent laths into its top. The old
// semicircular painted disc is now an open mesh tied to the end hoop.
function fishPots(wood,net,pots) {
  const drawn = new THREE.Group();
  for (const pot of pots) {
    const frame = new THREE.Group();
    frame.position.copy(pot.position); frame.quaternion.copy(pot.quaternion); drawn.add(frame);
    const bottom = mesh(lath(.04,.48,pot.position.x),wood.material);
    bottom.position.y = .02;
    frame.add(bottom);
    for (const x of [-.325,0,.325]) {
      const g = new THREE.TorusGeometry(.22,.014,10,24,Math.PI);
      const uv = g.attributes.uv;
      for (let i=0;i<uv.count;i++) uv.setXY(i,.31+.16*uv.getY(i),x+uv.getX(i)*Math.PI*.22/.55);
      const arch = mesh(g,wood.material);
      arch.position.set(x,.04,0); arch.rotation.y=Math.PI/2;
      frame.add(arch);
    }
    for (let a=Math.PI/20; a<Math.PI; a+=Math.PI/10) {
      const bar = mesh(lath(.017,.038,a+pot.position.x),wood.material);
      bar.position.set(0,.04+.24*Math.sin(a),.24*Math.cos(a));
      bar.rotation.x=Math.PI/2-a;
      frame.add(bar);
    }
    for (let k=-3; k<=3; k++) {
      const z = k*.054, h = Math.sqrt(.22**2-z*z);
      const vertical = mesh(new THREE.CylinderGeometry(.004,.004,h,5,1,true),net.material,false);
      vertical.position.set(.325,.04+h*.5,z); frame.add(vertical);
      if (k<1) continue;
      const cord = mesh(new THREE.CylinderGeometry(.004,.004,2*h,5,1,true),net.material,false);
      cord.position.set(.329,.04+z,0); cord.rotation.x=Math.PI/2; frame.add(cord);
    }
  }
  for (const item of consolidate(drawn).children) {
    if (!item.isMesh) continue;
    const target=item.material===wood.material ? wood : net;
    setGameplayGeometry(item.geometry,target.geometry);
    target.geometry=item.geometry;
    if (target===wood) {
      const {position:p} = item.geometry.attributes, tint = [];
      for (let i=0; i<p.count; i++) {
        const dye = .6+.19*Math.sin(5*p.getX(i)+17*p.getZ(i));
        tint.push(dye, .85*dye, .69*dye);
      }
      item.geometry.setAttribute('color',new THREE.Float32BufferAttribute(tint,3));
      target.material=freightFinish('planks');
    }
  }
}
