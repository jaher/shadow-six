/**
 * M18 art pass: a dump of 200 l fuel drums on timber dunnage (crates variant `fuel_drums`): two rows standing,
 * a few lying chocked on top, Wehrmacht grey, rust-brown and one red-banded petrol drum per row, rolled hoops
 * and bungs. Local frame as props.js crates (w along x, d along z, standing on y 0). Visual only.
 * @module art/fuel-drums
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Freight, freightFinish } from './freight.js';
import { depotDrums } from './freight-drums.js';

const R_DRUM = 0.29, H_DRUM = 0.88;
const PAINTS = [0x5b5f57, 0x6b4a33, 0x4a4f3a, 0x8a3226];

/** Original drum for the gameplay stamp, standing or laid along z. */
function drum(x, y, z, lie, rotY) {
  const g = [new THREE.CylinderGeometry(R_DRUM, R_DRUM, H_DRUM, 16)];
  for (const t of [-0.3, 0.3]) g.push(new THREE.TorusGeometry(R_DRUM + 0.005, 0.012, 4, 16).rotateX(Math.PI / 2).translate(0, t * H_DRUM, 0));
  g.push(new THREE.CylinderGeometry(0.035, 0.035, 0.03, 8).translate(R_DRUM * 0.55, H_DRUM / 2 + 0.01, 0));
  const m = mergeGeometries(g.map((q) => q.toNonIndexed()), false);
  for (const q of g) q.dispose();
  if (lie) m.rotateX(Math.PI / 2); // lying across the stack (axis along z), bung up-side
  return { measured:m.rotateY(rotY).translate(x,y,z), place:[x,y,z,lie,rotY] };
}

/**
 * @param {{w?: number, d?: number, id?: string, tiers?: number, red?: boolean}} p `tiers` 2 (M8's 2.2 m drum dumps):
 *   a second standing tier on planks over the first (whose hidden inner drums are left out); `red` false: no
 *   red-banded drums (M8's red drums are the explosive ones). Defaults draw the M18 / M3 single-tier stack unchanged.
 */
export function buildFuelDrumStack(p = {}) {
  const w = p.w ?? 4, d = p.d ?? 2, root = new THREE.Group(); root.name = 'kit:fuel_drums';
  const tiers = p.tiers === 2 ? 2 : 1, red = p.red !== false;
  let s = 0; for (const ch of String(p.id ?? 'drums')) s = (s * 31 + ch.charCodeAt(0)) >>> 0;
  const R = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const by = [[], [], [], []], wood = [];
  const nx = Math.max(2, Math.floor((w - 0.2) / (2 * R_DRUM + 0.04))), nz = Math.max(1, Math.floor((d - 0.1) / (2 * R_DRUM + 0.04)));
  // (tiers 2: the drums spread a hair to fill the footprint edge to edge, the dunnage under the outer rows; tiers 1
  //  as M18 / M3 drew it)
  const PITCH = 2 * R_DRUM + 0.04, PX = tiers === 2 ? (w - 0.2) / nx : PITCH, PZ = tiers === 2 ? (d - 0.1) / nz : PITCH, ox = (PX - PITCH) / 2, oz = (PZ - PITCH) / 2;
  const X = (i) => -w / 2 + 0.1 + ox + R_DRUM + i * PX, Z = (j) => -d / 2 + 0.05 + oz + R_DRUM + j * PZ;
  const dunZ = tiers === 2 ? [Z(0) + 0.05, Z(nz - 1) - 0.05] : [-d / 2 + 0.25, d / 2 - 0.25];
  for (const z of dunZ) wood.push(new THREE.BoxGeometry(tiers === 2 ? w - 0.3 : w - 0.1, 0.1, 0.14).translate(0, 0.05, z).toNonIndexed()); // dunnage
  const paint = (i) => (red && i === 1 ? 3 : Math.floor(R() * 3));
  // tier 2 (tiers 2): standing on planks laid over the first tier, a drum missing here and there
  const top = new Set(), y2 = 0.1 + H_DRUM + 0.05;
  if (tiers === 2) {
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      if (R() < 0.1 && i > 0 && j > 0 && i < nx - 1 && j < nz - 1) continue;
      top.add(i * 1000 + j);
      by[paint(i)].push(drum(X(i) + (R() - 0.5) * 0.04, y2 + H_DRUM / 2, Z(j) + (R() - 0.5) * 0.04, false, R() * 6.28));
    }
    for (let j = 0; j < nz; j += 2) wood.push(new THREE.BoxGeometry(w - 0.4, 0.05, 0.22).translate(0, y2 - 0.025, Z(j)).toNonIndexed()); // planks
  }
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const inner = i > 0 && j > 0 && i < nx - 1 && j < nz - 1;
    if (tiers === 2 && inner && top.has(i * 1000 + j)) continue;                    // hidden under the tier above
    if (tiers === 1 && R() < 0.08) continue;                                        // a gap where one was taken
    const k = paint(i);
    by[k].push(drum(X(i) + (R() - 0.5) * 0.04, 0.1 + H_DRUM / 2, Z(j) + (R() - 0.5) * 0.04, false, R() * 6.28));
  }
  const yTop = tiers === 2 ? y2 + H_DRUM : 0.1 + H_DRUM;
  for (let i = 0; i < Math.min(3, nx - 2); i++) {                                     // lying across the top, nested
    const x = -w / 2 + 0.1 + 2 * R_DRUM + 0.02 + i * (2 * R_DRUM + 0.04) + (tiers === 2 ? Math.floor(nx / 3) * PX : 0);
    by[Math.floor(R() * 3)].push(drum(x, yTop + R_DRUM, 0, true, 0));
  }
  // Preserve the exact placed circles, random stream and measurement
  // meshes. The drawn shells sit on *both* bearers in every bay.
  const timbers = new Freight(), lying = [];
  // Keep the overall height used for body clearance, including the old
  // raised bung for one standing row or the largest torus on its side.
  // Make room for the top planks in the thickness of the ground bearers.
  const rise = nx>2 ? R_DRUM + .307 - (.04 + 2*.292) : .025;
  const floor = .1 + rise, deck = yTop + rise;
  const dz = Math.max(.44-d/2, (Z(0)+Z(nz-1))/2);
  for (let j=0; j<nz; j++) {
    for (const side of [-.16,.16]) {
      const z = Z(j)+side;
      timbers.board(0,floor/2,z,w-.18,floor,.12,0,.69);
      if (tiers===1) continue;
      timbers.board(0,y2+rise-.025,z,w-.18,.05,.14,0,.87);
      // The hidden interior of wide double stacks has no lower drums.
      // Support those long spans on posts over the bearers below.
      if (j>0 && j<nz-1) for (let i=2; i<nx-1; i+=2) {
        if (top.has(i*1000+j)) timbers.board(X(i),floor+H_DRUM/2,z,.115,H_DRUM,.106,1,.51);
      }
    }
  }
  by.forEach((list,k) => {
    if (!list.length) return;
    const m = new THREE.Mesh(mergeGeometries(list.map(q=>q.measured),false), freightFinish('drum'));
    const positions = list.map(q => {
      const [x,y,z,lie,angle] = q.place;
      if (lie) {
        lying.push(x);
        return [x,deck+.04+.292,dz,true,angle];
      }
      const i = Math.round((x-X(0))/PX), j = Math.round((z-Z(0))/PZ);
      // Hidden interior barrels have less silhouette than the outside row.
      const inner = i>0 && i<nx-1 && j>0 && j<nz-1;
      return [(x+X(i))/2,y+rise,(z+Z(j))/2,false,angle,inner];
    });
    depotDrums(m,positions,PAINTS[k]);
    m.castShadow = m.receiveShadow = true;
    m.name = 'kit:fuel_drums:drums';
    root.add(m);
  });
  if (lying.length) for (const side of [-.17,.17]) {
    const z = dz+side;
    timbers.board(0,deck+.02,z,w-.18,.04,.12,0,.8);
    for (const x of [Math.min(...lying)-.255,Math.max(...lying)+.255]) {
      timbers.board(x,deck+.093,z,.06,.106,.115,1,.58);
    }
  }
  const wm = new THREE.Mesh(mergeGeometries(wood,false),freightFinish('fir'));
  timbers.finish(wm);
  wm.castShadow = wm.receiveShadow = true;
  root.add(wm);
  return root;
}
