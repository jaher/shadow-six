/**
 * LIGHTS OUT mission 8: the flak point on the bluff's nose (o4's target; review r3, findings 1 and 9: "a crude
 * stand-in … one grey box on a pedestal, a flat shield plate and four rods … the drum wall a smooth, unweathered pale
 * cylinder … the parapet sandbags one smooth tan strip"). Built from master's own kit where it has one:
 *   - the gun: master's 2 cm Flakvierling 38 (art/field-guns `flakvierling`, the `flak38_quad_round_emplacement`'s gun)
 *     on its cruciform carriage, trained south-east over the Noor, with its ready-use magazines and ammunition boxes;
 *   - the searchlight: master's 60 cm Flak searchlight on its fork (art/field-guns `buildSearchlight`);
 *   - the parapet's sandbags: master's sandbag kit (art/dressing `buildSandbags`: filled pillows in staggered courses
 *     round the ring, each bag its own lie — no two tops in one plane);
 *   - the drum: cast concrete in lifts, a ledge at each pour joint, its surface painted from the shuttering (vertical
 *     staves, tie holes, laitance at the joints), stained by the parapet's drip and rust runs, spalled here and there,
 *     dark and greening at its damp foot (art/e08-paint); a 96-sided lathe, its texture wrapped round it by arc length;
 *   - the parapet: one ring cast with the drum, its coping chipped and lichened, an opening at the ladder;
 *   - the gun deck: worn concrete, oil under the mount, a tramped ring round the gun, rust under the boxes, spent cases,
 *     drain runs to the scuppers, cracks.
 * The crew (fk1–fk3, [H] fkg) stand clear of the carriage's outriggers and the searchlight. Visual only.
 * @module art/e08-flak
 */
import * as THREE from 'three';
import { Geo, localFrame, segBox, CASTLE_SETS, castleMaterial } from './castle-kit.js';
import { flakvierling, buildSearchlight, tube } from './field-guns.js';
import { buildSandbags, consolidate, rng } from './dressing.js';
import { E08M, beam } from './e08-kit.js';
import { canvasTexture, grain, streak, blob, smudge, crack, rgba } from './e08-paint.js';

// the gun's and the searchlight's paint as matte e08 finishes: the kit's 'paint' / 'iron' / 'signal' are castle-kit
// metals (metalness 0.6) that, with no bright sky to mirror at night, drew the whole gun black (as e07's OP flak);
// field grey gone pale and chalky with salt, gunmetal, a faded signal red
Object.assign(CASTLE_SETS, {
  e08FlakPaint: ['paint_metal', 0xa0a697, 0x737a6a, 1.4, 0.7],
  e08FlakIron: ['cast_iron', 0x9a9c96, 0x56585a, 1.0, 0.6],
  e08FlakRed: ['paint_metal', 0xb0483c, 0x7a2a20, 1.4, 0.6],
});
const MATTE = { paint: 'e08FlakPaint', iron: 'e08FlakIron', signal: 'e08FlakRed' };
/** The kit meshes of `root` (named `<build>:<material key>`) on the matte e08 finishes. */
function matte(root) {
  root.traverse((m) => {
    if (!m.isMesh) return;
    const k = MATTE[m.name.slice(m.name.lastIndexOf(':') + 1)];
    if (k) m.material = castleMaterial(k);
  });
}

const SEG = 96;
const LIFT = 0.62; // (m: a pour lift of the drum's shuttering)

/** The drum's outer face (2048 × 512 px over its circumference × `vH` m from `vY0`). */
function drumTexture(circ, vH, groundV, lifts, deckV) {
  return canvasTexture(`flak-drum-${circ.toFixed(1)}`, 2048, 512, (x, W, H, R) => {
    const ppu = W / circ, ppv = H / vH, row = (v) => H - v * ppv; // (v: metres above the texture's foot)
    x.fillStyle = rgba(152, 150, 143); x.fillRect(0, 0, W, H);
    for (let k = 0; k < 70; k++) smudge(x, R() * W, R() * H, (0.4 + 2.2 * R()) * ppu, R() < 0.5 ? [90, 88, 82] : [190, 188, 180], 0.05 + 0.08 * R(), { sy: ppv / ppu });
    // the shuttering's staves: a board 0.12–0.16 m, each a shade of its own, a fine line at each joint
    for (let u = 0; u < W;) {
      const bw = (0.12 + 0.04 * R()) * ppu;
      x.fillStyle = R() < 0.5 ? rgba(0, 0, 0, 0.02 + 0.035 * R()) : rgba(255, 255, 255, 0.02 + 0.03 * R()); x.fillRect(u, 0, bw, row(deckV + 0.85) + 1 + (R() - 0.5) * 4 + H);
      x.fillStyle = rgba(40, 39, 36, 0.12 + 0.1 * R());
      for (let y = 0; y < H; y += 6 + R() * 30) { const l = 8 + R() * 60; x.fillRect(u, y, 1, l); y += l; }
      u += bw;
    }
    // pour joints: a dark seam, a pale laitance bleed under it; tie holes at mid-lift
    for (const lv of lifts) {
      const y = row(lv);
      for (let u = 0; u < W; u += 3) { x.fillStyle = rgba(38, 37, 34, 0.35 + 0.2 * R()); x.fillRect(u, y - 1 + Math.sin(u * 0.013) * 1.2, 3, 2); }
      x.fillStyle = rgba(225, 222, 212, 0.16); x.fillRect(0, y + 2, W, 2);
      for (let u = R() * 40; u < W; u += (0.55 + 0.1 * R()) * ppu) { x.fillStyle = rgba(30, 29, 27, 0.55); x.beginPath(); x.arc(u, y + (LIFT / 2) * ppv, 2.2, 0, 6.3); x.fill(); }
    }
    grain(x, W, H, R, { amp: 11, blot: 0.12, scale: 40 });
    // the parapet's drip: grime runs down from the coping, some long, a few broad curtains; rust from the deck's fixings
    const topY = row(deckV + 0.85) + 2;
    for (let k = 0; k < 110; k++) {
      const u = R() * W, len = (0.3 + 2.6 * R() ** 1.6) * ppv, w0 = 2 + 9 * R() ** 2;
      streak(x, u, topY + R() * 6, w0, len, (a) => rgba(48, 47, 43, a * (0.18 + 0.3 * R())), R, { wrapW: W, wander: 1.2 });
    }
    for (let k = 0; k < 12; k++) streak(x, R() * W, topY, 30 + 60 * R(), (1 + 1.6 * R()) * ppv, (a) => rgba(58, 57, 52, a * 0.14), R, { wrapW: W, taper: 0.3, wander: 2 });
    for (let k = 0; k < 14; k++) {
      const u = R() * W, y = row(deckV - 0.05 - 0.3 * R());
      x.fillStyle = rgba(70, 45, 28, 0.7); x.fillRect(u - 2, y - 2, 4, 4);
      streak(x, u, y, 3 + 3 * R(), (0.4 + 1.3 * R()) * ppv, (a) => rgba(122, 64, 30, a * 0.55), R, { wrapW: W, wander: 0.8 });
    }
    // spalls: the skin flaked off, paler and rough inside a dark lip; a rusted bar showing in one or two
    for (let k = 0; k < 11; k++) {
      const u = R() * W, y = row(0.3 + (deckV + 0.6) * R()), r = (0.08 + 0.22 * R()) * ppu;
      blob(x, u, y, r, R, { sy: ppv / ppu }); x.fillStyle = rgba(178, 175, 166, 0.85); x.fill();
      x.strokeStyle = rgba(40, 38, 34, 0.55); x.lineWidth = 1.5; x.stroke();
      if (R() < 0.35) { x.strokeStyle = rgba(110, 58, 28, 0.85); x.lineWidth = 2.2; x.beginPath(); x.moveTo(u - r * 0.7, y + (R() - 0.5) * 3); x.lineTo(u + r * 0.7, y + (R() - 0.5) * 3); x.stroke(); }
    }
    for (let k = 0; k < 9; k++) crack(x, R() * W, row(0.2 + deckV * R()), (0.3 + 0.9 * R()) * ppv, Math.PI / 2 + (R() - 0.5) * 0.9, R, 0.4);
    // the damp foot: dark, greening, its top ragged, splash marks over it; lichen on the upper parapet
    const gy = row(groundV);
    for (let u = 0; u < W; u += 2) {
      const top = (0.28 + 0.32 * (0.5 + 0.5 * Math.sin(u * 0.0071 + 1.3) * Math.sin(u * 0.0193)) + 0.06 * R()) * ppv;
      const g = x.createLinearGradient(0, gy - top, 0, gy);
      g.addColorStop(0, rgba(52, 62, 46, 0)); g.addColorStop(0.55, rgba(52, 62, 46, 0.35)); g.addColorStop(1, rgba(40, 48, 36, 0.7));
      x.fillStyle = g; x.fillRect(u, gy - top, 2, H - (gy - top));
    }
    for (let k = 0; k < 160; k++) { x.fillStyle = rgba(46, 44, 40, 0.25 * R()); x.fillRect(R() * W, gy - R() * 0.45 * ppv, 1 + 2 * R(), 1 + 2 * R()); }
    for (let k = 0; k < 90; k++) smudge(x, R() * W, row(deckV + 0.35 + 0.5 * R()), (0.03 + 0.07 * R()) * ppu, [168, 176, 150], 0.35 + 0.3 * R());
    for (let k = 0; k < 40; k++) smudge(x, R() * W, gy - R() * 0.25 * ppv, (0.05 + 0.15 * R()) * ppu, [48, 70, 40], 0.4 * R());
  });
}

/** The gun deck (1024² px over the drum's top, `size` m square). */
function deckTexture(size, gun, boxes, scuppers) {
  return canvasTexture(`flak-deck-${size.toFixed(1)}`, 1024, 1024, (x, W, H, R) => {
    const pp = W / size, P = ([u, v]) => [(u + size / 2) * pp, (v + size / 2) * pp];
    x.fillStyle = rgba(112, 110, 104); x.fillRect(0, 0, W, H);
    for (let k = 0; k < 70; k++) smudge(x, R() * W, R() * H, (0.3 + 1.2 * R()) * pp, R() < 0.6 ? [70, 68, 63] : [160, 157, 149], 0.08 + 0.12 * R());
    // standing water in the deck's hollows: dark, sharp-edged pools with a pale scum line
    for (let k = 0; k < 7; k++) {
      const px = (0.2 + 0.6 * R()) * W, py = (0.2 + 0.6 * R()) * H, r = (0.25 + 0.5 * R()) * pp;
      blob(x, px, py, r, R, { sx: 1 + 0.8 * R(), sy: 0.7 + 0.4 * R(), rough: 0.6 }); x.fillStyle = rgba(46, 48, 47, 0.55); x.fill();
      x.strokeStyle = rgba(170, 168, 158, 0.25); x.lineWidth = 2; x.stroke();
    }
    // boot-worn paths: from the ladder's opening (north: the canvas top) to the gun, the searchlight and the locker
    for (let k = 0; k < 160; k++) { const t = R(), px = W / 2 + (R() - 0.5) * 0.8 * pp, py = (0.08 + 0.38 * t) * H; smudge(x, px, py, (0.2 + 0.25 * R()) * pp, [150, 147, 139], 0.05); }
    // the tramped ring round the gun (paler, polished) and the oil and grease under its carriage
    const [gx, gy] = P(gun);
    for (let k = 0; k < 140; k++) { const a = R() * 6.3, rr = (1.3 + 0.9 * R()) * pp; smudge(x, gx + Math.cos(a) * rr, gy + Math.sin(a) * rr, (0.25 + 0.3 * R()) * pp, [178, 174, 164], 0.1); }
    for (let k = 0; k < 16; k++) { const a = R() * 6.3, rr = R() * 1.1 * pp; smudge(x, gx + Math.cos(a) * rr, gy + Math.sin(a) * rr, (0.15 + 0.4 * R()) * pp, [28, 26, 24], 0.25 + 0.25 * R()); }
    for (let k = 0; k < 12; k++) { const a = (k / 12) * 6.283; x.fillStyle = rgba(40, 32, 26, 0.85); x.beginPath(); x.arc(gx + Math.cos(a) * 0.82 * pp, gy + Math.sin(a) * 0.82 * pp, 3.2, 0, 6.3); x.fill(); smudge(x, gx + Math.cos(a) * 0.82 * pp, gy + Math.sin(a) * 0.82 * pp + 4, 9, [110, 60, 30], 0.35); }
    // rust where the boxes and the locker stand and drip; drain runs to the scuppers; damp along the parapet's foot
    for (const b of boxes) { const [bx0, by0] = P(b); smudge(x, bx0, by0, 0.55 * pp, [112, 66, 36], 0.3, { sx: 1.3 }); }
    for (const s of scuppers) {
      const [sx0, sy0] = P(s);
      for (let k = 0; k < 7; k++) streak(x, sx0 + (R() - 0.5) * 0.9 * pp, sy0 - (1.6 + 1.2 * R()) * pp * Math.sign(sy0 - H / 2 || 1), 4 + 8 * R(), (1.4 + R()) * pp, (a) => rgba(60, 64, 56, a * 0.3), R, { wander: 2.5 });
    }
    grain(x, W, H, R, { amp: 12, blot: 0.1, scale: 30 });
    for (let k = 0; k < 14; k++) crack(x, R() * W, R() * H, (0.4 + 1.6 * R()) * pp, R() * 6.3, R, 0.45);
    // spent cases round the gun: brass, a few blackened
    for (let k = 0; k < 90; k++) {
      const a = R() * 6.3, rr = (0.6 + 1.8 * R() ** 1.5) * pp, cx = gx + Math.cos(a) * rr, cy = gy + Math.sin(a) * rr;
      x.save(); x.translate(cx, cy); x.rotate(R() * 6.3); x.fillStyle = R() < 0.8 ? rgba(176, 140, 64, 0.95) : rgba(70, 58, 40, 0.9); x.fillRect(-4, -1.6, 8, 3.2); x.restore();
    }
    // a lichen rim and damp round the edge (the parapet's foot)
    const c = W / 2;
    for (let k = 0; k < 420; k++) { const a = R() * 6.3, rr = (size / 2 - 0.55 - 0.35 * R()) * pp; smudge(x, c + Math.cos(a) * rr, c + Math.sin(a) * rr, (0.06 + 0.2 * R()) * pp, R() < 0.7 ? [70, 76, 62] : [160, 166, 140], 0.15 + 0.2 * R()); }
  });
}

/**
 * The flak point: the drum (centre x, z, r), its foot at y0 and its gun deck `h` over it, the parapet, the gun, the
 * searchlight, the sandbags, the ladder. → { group, lens } (`lens`: the searchlight's glass, dark after lights out).
 */
export function flakPoint({ x, z, y0, r, h }) {
  const g = new THREE.Group(); g.name = 'e08:flak';
  const deckY = y0 + h, PH = 0.85, PT = 0.42, rIn = r - PT, vY0 = y0 - 0.3, vH = h + PH + 0.3;
  const GAP = 0.13; // (rad either side of north: the opening at the ladder)
  const R = rng(2208);
  const lifts = []; for (let v = LIFT; v < h - 0.05; v += LIFT) lifts.push(v + 0.3);
  lifts.push(h + 0.3 + 0.42); // (the parapet's own lift)
  const mat = (tex, colour, rough = 0.94) => new THREE.MeshStandardMaterial({ map: tex, color: tex ? 0xffffff : colour, roughness: rough, metalness: 0, name: 'e08:flak_concrete' });
  const circ = 2 * Math.PI * r, drumMat = mat(drumTexture(circ, vH, 0.3, lifts, h + 0.3), 0x8d8b85);
  // ---- the outer face: the drum and the parapet in one surface (cast together), a 6 mm ledge at each pour joint, a
  // slight batter on the drum; its texture wrapped by arc length (u = angle / 2π), the opening cut from the parapet
  const radiusAt = (y) => (y <= deckY ? r + 0.05 * (1 - (y - y0) / h) : r);
  const rows = [vY0, y0];
  for (const lv of lifts) { const yj = vY0 + lv; rows.push(yj - 0.012, yj + 0.012); }
  rows.push(deckY, deckY + PH);
  rows.sort((a, b) => a - b);
  const jointDrop = (y) => lifts.filter((lv) => y > vY0 + lv).length * 0.006; // (each lift above a joint 6 mm in)
  const outerPos = [], outerUv = [], outerIdx = [];
  const angOf = (k) => (k / SEG) * Math.PI * 2;
  const inGap = (a) => { const d = Math.atan2(Math.sin(a + Math.PI / 2), Math.cos(a + Math.PI / 2)); return Math.abs(d) < GAP; };
  const ring = (rr, y, u0 = 0) => { for (let k = 0; k <= SEG; k++) { const a = angOf(k); outerPos.push(x + Math.cos(a) * rr, y, z + Math.sin(a) * rr); outerUv.push(k / SEG + u0, (y - vY0) / vH); } };
  for (const y of rows) ring(radiusAt(y) - jointDrop(y), y);
  for (let j = 0; j + 1 < rows.length; j++) for (let k = 0; k < SEG; k++) {
    if (rows[j] >= deckY - 1e-6 && inGap(angOf(k + 0.5))) continue; // (the opening in the parapet)
    const a = j * (SEG + 1) + k, b = a + SEG + 1;
    outerIdx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const outer = new THREE.BufferGeometry();
  outer.setAttribute('position', new THREE.Float32BufferAttribute(outerPos, 3));
  outer.setAttribute('uv', new THREE.Float32BufferAttribute(outerUv, 2));
  outer.setIndex(outerIdx); outer.computeVertexNormals();
  const om = new THREE.Mesh(outer, drumMat); om.castShadow = true; om.receiveShadow = true; om.name = 'e08:flak-drum'; g.add(om);
  // ---- the parapet's inner face, its coping (chipped, the chips' own facets) and the opening's jambs
  const ipos = [], iuv = [], iidx = [];
  // (chips in the coping's edge where no sandbag lies: the bags cover the Noor side, −17° to 197°)
  const chips = []; for (let k = 0; k < 9; k++) chips.push({ a: (200 + 140 * R()) * Math.PI / 180, w: 0.05 + 0.07 * R(), d: 0.03 + 0.06 * R() });
  const chipAt = (a) => chips.reduce((m, c) => { const d = Math.abs(Math.atan2(Math.sin(a - c.a), Math.cos(a - c.a))); return Math.max(m, d < c.w ? c.d * (1 - d / c.w) : 0); }, 0);
  const copeY = (a, edge) => deckY + PH + 0.006 * Math.sin(a * 7 + 1.3) - (edge ? chipAt(a) : 0);
  // inner face: from the deck up to the coping's inner edge
  for (let k = 0; k <= SEG; k++) { const a = angOf(k); for (const y of [deckY - 0.02, deckY + 0.3, copeY(a, true)]) { ipos.push(x + Math.cos(a) * rIn, y, z + Math.sin(a) * rIn); iuv.push(k / SEG, (y - vY0) / vH); } }
  for (let k = 0; k < SEG; k++) {
    if (inGap(angOf(k + 0.5))) continue;
    for (let j = 0; j < 2; j++) { const a = k * 3 + j, b = (k + 1) * 3 + j; iidx.push(a, a + 1, b, b, a + 1, b + 1); }
  }
  // the coping: from the inner edge over a slight crown to the outer edge (its chips take the outer edge down)
  const c0 = ipos.length / 3;
  for (let k = 0; k <= SEG; k++) {
    const a = angOf(k);
    for (const [rr, lift, edge] of [[rIn, 0, true], [(r + rIn) / 2, 0.012, false], [r, 0, true]]) {
      ipos.push(x + Math.cos(a) * rr, copeY(a, edge) + lift + (edge && rr === r ? -0.002 : 0), z + Math.sin(a) * rr); iuv.push(k / SEG, 0.985 + 0.01 * (rr - rIn) / PT);
    }
  }
  for (let k = 0; k < SEG; k++) {
    if (inGap(angOf(k + 0.5))) continue;
    for (let j = 0; j < 2; j++) { const a = c0 + k * 3 + j, b = c0 + (k + 1) * 3 + j; iidx.push(a, b, a + 1, a + 1, b, b + 1); }
  }
  const inner = new THREE.BufferGeometry();
  inner.setAttribute('position', new THREE.Float32BufferAttribute(ipos, 3));
  inner.setAttribute('uv', new THREE.Float32BufferAttribute(iuv, 2));
  inner.setIndex(iidx); inner.computeVertexNormals();
  const im = new THREE.Mesh(inner, drumMat); im.castShadow = true; im.receiveShadow = true; im.name = 'e08:flak-parapet'; g.add(im);
  // the jambs of the opening: the parapet's end faces (concrete, their own boxes 1 cm inside the faces' ends)
  const jambs = new THREE.Group();
  for (const sg of [-1, 1]) {
    const a = -Math.PI / 2 + sg * GAP, ca = Math.cos(a), sa = Math.sin(a);
    const jg = new THREE.BoxGeometry(0.02, PH - 0.03, PT - 0.03), ju = jg.attributes.uv;
    for (let i = 0; i < ju.count; i++) ju.setXY(i, 0.75 + 0.012 * ju.getX(i), (h + 0.3 + 0.1 + 0.7 * ju.getY(i)) / vH); // (a strip of the parapet's own face)
    const m = new THREE.Mesh(jg, drumMat);
    m.position.set(x + ca * (rIn + PT / 2), deckY + (PH - 0.03) / 2, z + sa * (rIn + PT / 2)); m.rotation.y = -a; m.castShadow = true; jambs.add(m);
  }
  g.add(jambs);
  // ---- the gun deck: one disc out to the outer face (under the parapet, which has no floor of its own)
  const gun = [-0.2, 0.4], boxes = [[-2.3, -1.4], [-2.85, 0.1], [1.9, -1.8]], scuppers = [[-0.9, r - 0.45], [1.3, r - 0.5]];
  const deckMat = mat(deckTexture(2 * r, gun, boxes, scuppers), 0x86847d, 0.92);
  const disc = new THREE.CircleGeometry(r - 0.004, SEG); disc.rotateX(-Math.PI / 2); disc.translate(x, deckY, z);
  { const P = disc.attributes.position, U = disc.attributes.uv; for (let i = 0; i < P.count; i++) U.setXY(i, (P.getX(i) - x + r) / (2 * r), 1 - (P.getZ(i) - z + r) / (2 * r)); }
  const dm = new THREE.Mesh(disc, deckMat); dm.receiveShadow = true; dm.name = 'e08:flak-deck'; g.add(dm);
  // ---- the gun: master's Flakvierling 38, trained south-east (between the crew), its barrels up; ready-use magazines,
  // ammunition boxes and a locker against the parapet
  const G = new Geo('e08-flak'), gx = x + gun[0], gz = z + gun[1], aim = 1.05;
  flakvierling(G, gx, deckY, gz, aim, 0.5);
  const F = localFrame(x, z, 0);
  for (const [k, [u, w]] of boxes.entries()) { // ammunition boxes, a pair stacked
    segBox(G, 'paint', localFrame(x + u, z + w, 0.3 * k), -0.32, 0.32, -0.17, 0.17, deckY, deckY + 0.3, 0.75);
    segBox(G, 'iron', localFrame(x + u, z + w, 0.3 * k), -0.25, 0.25, -0.18, 0.18, deckY + 0.3, deckY + 0.32, 0.45);
    if (k === 0) segBox(G, 'paint', localFrame(x + u + 0.05, z + w, 0.3 * k + 0.2), -0.3, 0.3, -0.16, 0.16, deckY + 0.32, deckY + 0.6, 0.7);
  }
  { // the ready-use locker against the parapet, west-north-west
    const a = Math.PI * 1.12, lx = x + Math.cos(a) * (rIn - 0.42), lz = z + Math.sin(a) * (rIn - 0.42), Fl = localFrame(lx, lz, a);
    segBox(G, 'paint', Fl, -0.3, 0.3, -0.55, 0.55, deckY, deckY + 0.72, 0.8);
    segBox(G, 'paint', Fl, -0.33, 0.33, -0.58, 0.58, deckY + 0.72, deckY + 0.77, 0.7);
    for (const s of [-0.3, 0.3]) segBox(G, 'iron', Fl, -0.34, -0.3, s - 0.04, s + 0.04, deckY + 0.5, deckY + 0.62, 0.4);
  }
  // magazines in their rack by the gun (the 20-round boxes the loaders hand up)
  { const Fm = localFrame(gx - 1.3, gz + 0.9, aim + 0.4); for (let k = 0; k < 6; k++) segBox(G, 'paint', Fm, -0.36 + k * 0.13, -0.27 + k * 0.13, -0.1, 0.1, deckY, deckY + 0.32, 0.6 + 0.05 * (k % 2)); }
  // a fire bucket and the field telephone's box on the parapet's inner face
  { const a = Math.PI * 0.78, bxx = x + Math.cos(a) * (rIn - 0.25), bzz = z + Math.sin(a) * (rIn - 0.25); G.cyl('signal', bxx, deckY, bzz, 0.13, 0.16, 0.3, 10, 0.8); }
  { const a = Math.PI * 1.32; segBox(G, 'paint', localFrame(x + Math.cos(a) * (rIn - 0.08), z + Math.sin(a) * (rIn - 0.08), a), -0.07, 0.06, -0.16, 0.16, deckY + 0.75, deckY + 1.05, 0.55); }
  void F;
  const gunG = G.build('e08:flak-gun', { ground: deckY, damp: 0, streaks: 0, moss: 0 });
  matte(gunG);
  g.add(gunG);
  // ---- the searchlight on its fork, a step east of fk3 (who mans it), aimed out over the Noor
  const sl = buildSearchlight({ x: x + 1.7, z: z - 2.4, y0: deckY, rot: 0.75, elev: 0.28, seed: 'e08-flak-sl' });
  matte(sl);
  g.add(sl);
  let lens = null;
  sl.traverse((o) => { if (o.isMesh && /dressed/.test(o.name)) lens = o; });
  // ---- the sandbags along the coping on the Noor side: master's kit, two staggered courses of filled pillows
  // (the ring centred on +X: turned to centre on south; the opening at north stays clear)
  const bags = buildSandbags({ ring: { r: rIn + PT / 2, arc: 215 }, h: 0.3, id: 'e08-flak-bags' });
  bags.position.set(x, deckY + PH - 0.012, z); bags.rotation.y = -Math.PI / 2;
  { // each bag its own: new hessian, sun-bleached, grey with weather, dark with wet, stained with the earth it holds,
    // the bottom course greening where it lies on the damp coping (a per-instance colour on master's bags)
    const inst = bags.children.find((o) => o.isInstancedMesh), Rb = rng(2213), cc = new THREE.Color(), M4 = new THREE.Matrix4(), p = new THREE.Vector3();
    const kinds = [[1.0, 0.96, 0.88], [1.12, 1.1, 1.04], [0.8, 0.81, 0.8], [0.6, 0.57, 0.52], [0.86, 0.74, 0.6]];
    if (inst) for (let i = 0; i < inst.count; i++) {
      inst.getMatrixAt(i, M4); p.setFromMatrixPosition(M4);
      const kd = kinds[Math.min(kinds.length - 1, Math.floor(Rb() ** 1.3 * kinds.length))], j = 0.85 + 0.25 * Rb();
      cc.setRGB(kd[0] * j, kd[1] * j, kd[2] * j);
      if (p.y < 0.12 && Rb() < 0.45) cc.lerp(new THREE.Color(0.55 * j, 0.62 * j, 0.5 * j), 0.5);
      inst.setColorAt(i, cc);
    }
    if (inst?.instanceColor) inst.instanceColor.needsUpdate = true;
  }
  g.add(bags);
  // ---- the iron ladder up the drum's north face into the opening, its stiles bent over the coping as handholds
  const lad = new THREE.Group(), iron = E08M.iron(), lz = z - r - 0.16;
  for (const dx of [-0.24, 0.24]) {
    beam(lad, iron, [x + dx, y0, lz], [x + dx, deckY + 0.95, lz], 0.05);
    beam(lad, iron, [x + dx, deckY + 0.95, lz], [x + dx, deckY + 0.95, lz + 0.5], 0.05);
    for (const yy of [y0 + 0.6, deckY - 0.3]) beam(lad, iron, [x + dx, yy, lz], [x + dx, yy, lz + 0.17], 0.035); // the wall brackets
  }
  for (let y = y0 + 0.3; y < deckY + 0.7; y += 0.3) beam(lad, iron, [x - 0.24, y, lz], [x + 0.24, y, lz], 0.03);
  g.add(consolidate(lad));
  void tube;
  return { group: g, lens };
}
