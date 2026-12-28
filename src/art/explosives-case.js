/**
 * The green case of German demolition charges on the M19 bridge island (dossier §5.1 `crate_bombs`, "an olive-green
 * box"; the walkthroughs' "explosives in the green case"): an olive-painted plank chest with a fitted lid, two batten
 * bands, steel corner irons and hasps, a rope becket at each end and a paper label on the front (M19 second art pass;
 * it drew as two bare plank crates). The Sapper's charges are the pickup lying in it (its small crate stays inside the
 * chest). Fills the def's w × d × h, local +X along w, +Z the front; origin on the ground. Plain colours in node.
 * @module art/explosives-case
 */
import * as THREE from 'three';
import { dressingMaterial, consolidate, boxUV } from './dressing.js';
import { paintedMaterial } from './kit-props.js';
import { Freight, freightFinish } from './freight.js';
import { handle } from './freight-cases.js';

function part(geo, mat, x, y, z, tile = 0.6) {
  const m = new THREE.Mesh(boxUV(geo.toNonIndexed(), tile), mat);
  m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true;
  return m;
}

/** @param {{w?: number, d?: number, h?: number}} p */
export function buildExplosivesCase(p = {}) {
  const w = p.w ?? 1, d = p.d ?? 0.6, h = p.h ?? 0.5, g = new THREE.Group(); g.name = 'kit:explosives_case';
  const olive = paintedMaterial('planks', 0x8f9d5c), band = paintedMaterial('planks', 0x6c7743); // (the plank set is dark: a lighter tint reads olive)
  const iron = dressingMaterial('castIron'), rope = dressingMaterial('burlap'), paper = paintedMaterial('canvas', 0xd2c9a6);
  const lidT = 0.07, bh = h - lidT;
  g.add(part(new THREE.BoxGeometry(w - 0.05, bh, d - 0.05), olive, 0, bh / 2, 0));             // the chest
  g.add(part(new THREE.BoxGeometry(w, lidT, d), olive, 0, h - lidT / 2, 0));                   // its lid, proud all round
  for (const s of [-1, 1]) {
    g.add(part(new THREE.BoxGeometry(0.07, bh - 0.02, d - 0.02), band, s * (w / 2 - 0.17), bh / 2, 0)); // batten band
    // the rope becket on the end: a half loop hanging from two eyes
    const loop = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.014, 6, 12, Math.PI), rope);
    loop.rotation.set(Math.PI, Math.PI / 2, 0); loop.position.set(s * (w / 2 - 0.012), bh * 0.72, 0); loop.castShadow = true; g.add(loop);
    for (const t of [-1, 1]) g.add(part(new THREE.BoxGeometry(0.02, 0.035, 0.035), iron, s * (w / 2 - 0.02), bh * 0.72, t * 0.075));
    for (const t of [-1, 1]) g.add(part(new THREE.BoxGeometry(0.035, bh - 0.04, 0.035), iron, s * (w / 2 - 0.03), bh / 2, t * (d / 2 - 0.03))); // corner irons
    g.add(part(new THREE.BoxGeometry(0.06, 0.11, 0.02), iron, s * 0.24, h - 0.09, d / 2 - 0.015));            // hasp, chest to lid
  }
  g.add(part(new THREE.BoxGeometry(0.2, 0.12, 0.006), paper, 0, bh * 0.5, d / 2 - 0.022));           // the label
  consolidate(g);
  // Keep the original five measuring meshes. The charge pickup lies
  // inside the closed box and the green lid is still its visual cue.
  const planks = new Freight(), braces = new Freight(), fittings = new Freight();
  const loops = new Freight(), label = new Freight();
  for (let i = 0; i < 3; i++) {
    planks.board(0, (i+.5)*bh/3, 0, w-.05, bh/3, d-.05, 0, .85+i*.075);
    planks.board(0, h-lidT/2, (i-1)*d/3, w, lidT, d/3, 0, .92-i*.08);
  }
  for (const sign of [-1,1]) {
    const bx = sign * (w/2-.17);
    for (const end of [-1,1]) {
      const ez = end*(d/2-.017);
      braces.board(bx, bh/2, ez, .071, bh, .016, 1, .9);
      for (const y of [.03, bh-.03]) fittings.board(bx,y,ez+end*.01,.013,.013,.004,2,.68,true);
      const sx = sign*(w/2-.022);
      // Two legs of an angle iron, each seated on one face.
      fittings.board(sx,bh/2,end*(d/2-.046),.006,bh,.042,1,.81,true);
      fittings.board(sign*(w/2-.042),bh/2,end*(d/2-.022),.046,bh,.006,1,.83,true);
      fittings.board(sx,.71*bh,end*.08,.018,.043,.041,1,.52,true);
    }
    handle(loops, sign*(w/2-.018), .71*bh, .16, .014, .107, sign);
    fittings.board(sign*.24, h-.091, d/2+.003, .062, .128, .006, 1, .83, true);
    fittings.board(sign*.24, h-.12, d/2-.0125, .036, .043, .025, 1, .65, true);
    fittings.board(sign*.24, h-.12, d/2+.01, .045, .012, .008, 0, .84, true);
  }
  label.board(0, bh/2, d/2-.024, .219, .123, .002, 0, 1);
  label.markPanel(1, bh/2, .207, -3);
  for (const [mat, load] of [[olive,planks],[band,braces],[iron,fittings],[rope,loops],[paper,label]]) {
    const mesh = g.children.find(o => o.material === mat);
    if (mat === olive || mat === band) for (let i = 0; i < load.colour.length; i+=3) {
      load.colour[i] *= .41;
      load.colour[i+1] *= .67;
      load.colour[i+2] *= .29;
    }
    load.finish(mesh);
    mesh.material = freightFinish('fir');
  }
  return g;
}
