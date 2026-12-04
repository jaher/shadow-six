/**
 * LIGHTS OUT mission 8 "Lights Out": the procedural kit for the mission's bespoke pieces (docs/expansion/e08.md §13):
 * the red-brick naval school (three-storey ranges under hipped slate, stone trim, white sash windows), the signal tower
 * and its duty room, the gatehouse, the cadet barracks, the perimeter wall with its railing, the flak bastion, the cliff
 * stair, the quay coping and the mole, the generator house, the boat sheds, the internees' hut, the coal lighter and the
 * S-boat. Everything is built from the shared PBR texture sets (art/dressing.js) and merged per material
 * (consolidate): a range is a handful of draw calls whatever its windows.
 *
 * Frame: world metres, y up; `rot` in the mission's sense (heading: +x towards +z), so a mesh turns by -rot about y.
 * @module art/e08-kit
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { dressingMaterial, boxUV, consolidate, rng, seedOf, boulderGeometry } from './dressing.js';
import { paintedMaterial } from './kit-props.js';
import { windowGlass } from './kit-buildings.js';
import { canvasTexture, grain, streak, smudge, blob, rgba } from './e08-paint.js';

// ------------------------------------------------------------------------------------------ materials (design §13)

const MAT = new Map();
const memo = (k, f) => { if (!MAT.has(k)) MAT.set(k, f()); return MAT.get(k); };
/** The mission's palette: red brick, pale stone trim, slate, white sashes, dark green doors, grey naval paint. */
export const E08M = {
  brick: () => memo('brick', () => paintedMaterial('brick', 0xc9897a)),
  brickDark: () => memo('brickDark', () => paintedMaterial('brickDark', 0x9a6a5e)),
  trim: () => memo('trim', () => paintedMaterial('ashlar', 0xe2dccd)),
  slate: () => memo('slate', () => paintedMaterial('roofSlate', 0x8f98a6)),
  sash: () => memo('sash', () => paintedMaterial('planks', 0xeeeae0)),
  glass: () => windowGlass(),
  door: () => memo('door', () => paintedMaterial('planks', 0x3b5644)),
  doorFaded: () => memo('doorFaded', () => paintedMaterial('planks', 0x7b8a72)), // (sun- and salt-faded green: the generator house's sliding leaves)
  iron: () => memo('iron', () => paintedMaterial('steel', 0x2c3134)),
  navy: () => memo('navy', () => paintedMaterial('steel', 0x8a9098)),
  navyDark: () => memo('navyDark', () => paintedMaterial('steel', 0x4e555c)),
  deck: () => memo('deck', () => paintedMaterial('planks', 0x9a8e7a)),
  concrete: () => dressingMaterial('concrete'),
  granite: () => dressingMaterial('granite'),
  cobble: () => dressingMaterial('cobble'),
  gravel: () => dressingMaterial('gravel'),
  planks: () => dressingMaterial('planks'),
  weather: () => memo('weather', () => paintedMaterial('weatherboard', 0x8a7a66)),
  tar: () => dressingMaterial('tarPaper'),
  timber: () => dressingMaterial('creosote'),
  coal: () => memo('coal', () => paintedMaterial('rubble', 0x2a2a2c, { roughness: 0.85 })),
  canvas: () => memo('canvas', () => paintedMaterial('canvas', 0x7e7a62)),
  sandbag: () => dressingMaterial('burlap'),
  steel: () => dressingMaterial('steel'),
  white: () => memo('white', () => paintedMaterial('plaster', 0xe9e6dc)),
  red: () => memo('red', () => paintedMaterial('steel', 0x8e2a22)),
  sod: () => memo('sod', () => paintedMaterial('sod', 0x9aa880)),
  paper: () => memo('paper', () => new THREE.MeshStandardMaterial({ color: 0xd9cfae, roughness: 0.9 })),
  /** A blackout blind drawn behind a pane: dull cloth, no reflection. */
  blind: () => memo('blind', () => new THREE.MeshStandardMaterial({ color: 0x2b2e28, roughness: 0.96, metalness: 0, name: 'e08:blind' })),
  lampOff: () => memo('lampOff', () => new THREE.MeshStandardMaterial({ color: 0x1a1d22, roughness: 0.3, metalness: 0.4 })),
  /** A lit window behind a blackout curtain left ajar: warm, dim; dark after lights out (art setLit). */
  litGlass: () => memo('litGlass', () => new THREE.MeshStandardMaterial({ color: 0x2a2018, roughness: 0.25, metalness: 0.1, emissive: 0xff9a40, emissiveIntensity: 0.55, name: 'e08:lit_glass' })),
};
/** The school's lit windows on (the generator runs) or off. */
export function setLit(on) { E08M.litGlass().emissiveIntensity = on ? 0.55 : 0; }
const hash01 = (a, b) => { let h = Math.imul(Math.round(a * 10) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(Math.round(b * 10), 0xc2b2ae35); h ^= h >>> 13; h = Math.imul(h, 0x27d4eb2f); return ((h ^ (h >>> 15)) >>> 0) / 4294967296; };

// ------------------------------------------------------------------------------------------ primitives

function mesh(geo, mat, cast = true) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = cast; m.receiveShadow = true;
  return m;
}
/** A w × h × d box, its base centre at (x, y, z), turned `rot` (heading sense); world-scale UVs (`tile` m). */
export function bx(g, mat, x, y, z, w, h, d, rot = 0, tile = 2) {
  const m = mesh(boxUV(new THREE.BoxGeometry(w, h, d).toNonIndexed(), tile), mat);
  m.position.set(x, y + h / 2, z); m.rotation.y = -rot;
  g.add(m);
  return m;
}
/** An axis-aligned box from (x0, y0, z0) to (x1, y1, z1). */
export function ab(g, mat, x0, y0, z0, x1, y1, z1, tile = 2) {
  return bx(g, mat, (x0 + x1) / 2, y0, (z0 + z1) / 2, Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0), 0, tile);
}
/** A cylinder (axis y) of radius r from y to y + h at (x, z). */
export function cyl(g, mat, x, y, z, r, h, seg = 12, r2 = r) {
  const m = mesh(new THREE.CylinderGeometry(r2, r, h, seg), mat);
  m.position.set(x, y + h / 2, z);
  g.add(m);
  return m;
}
/** A beam from a to b ([x, y, z]), w × t across. */
export function beam(g, mat, a, b, w = 0.1, t = w) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.hypot(dx, dy, dz) || 0.01;
  const m = mesh(boxUV(new THREE.BoxGeometry(w, t, L).toNonIndexed(), 1.5), mat);
  m.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  m.lookAt(b[0], b[1], b[2]);
  g.add(m);
  return m;
}

/** Triangles → a BufferGeometry with normals (planar UVs supplied per vertex). */
function triGeo(pos, uv) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  return geo;
}
/** A flat polygon ([x, z] points) at height y, UVs in world metres / tile. */
export function flatPoly(points, y, mat, tile = 3) {
  const shape = new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, -z)));
  const geo = new THREE.ShapeGeometry(shape);
  geo.rotateX(-Math.PI / 2); // shape (x, -z) → world (x, 0, z)
  geo.translate(0, y, 0);
  const P = geo.attributes.position, uv = new Float32Array(P.count * 2);
  for (let i = 0; i < P.count; i++) { uv[i * 2] = P.getX(i) / tile; uv[i * 2 + 1] = P.getZ(i) / tile; }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  const m = mesh(geo, mat, false);
  m.name = 'e08:flat';
  return m;
}

/**
 * A hipped roof over a w × d plan (local x along w), eaves at y 0, `rise` m to the ridge, `oh` m overhang; UVs run
 * along each slope (tile m). When w < d the ridge runs along z.
 */
export function hipRoofGeo(w, d, rise, oh = 0.4, tile = 2.4) {
  const along = w >= d, L = (along ? w : d) / 2 + oh, S = (along ? d : w) / 2 + oh, r = Math.max(0, (along ? w - d : d - w) / 2);
  const pos = [], uv = [];
  const slope = Math.hypot(S, rise);
  // (in a frame with the ridge along u: P(u, y, v) → world (along ? [u, y, v] : [v, y, u]))
  const put = (u, y, v, tu, tv) => { if (along) pos.push(u, y, v); else pos.push(v, y, u); uv.push(tu / tile, tv / tile); };
  const quad = (a, b, c, e) => { for (const p of [a, b, c, a, c, e]) put(...p); };
  const tri = (a, b, c) => { for (const p of [a, b, c]) put(...p); };
  // the two long slopes (trapezoids), then the two hips (triangles)
  quad([-L, 0, S, -L, 0], [L, 0, S, L, 0], [r, rise, 0, r, slope], [-r, rise, 0, -r, slope]);
  quad([L, 0, -S, L, 0], [-L, 0, -S, -L, 0], [-r, rise, 0, -r, slope], [r, rise, 0, r, slope]);
  tri([-L, 0, -S, -S, 0], [-L, 0, S, S, 0], [-r, rise, 0, 0, slope]);
  tri([L, 0, S, -S, 0], [L, 0, -S, S, 0], [r, rise, 0, 0, slope]);
  // (winding: outward faces; a shape seen from below is the eave soffit — double-sided roofs are not needed from above)
  const geo = triGeo(pos, uv);
  if (!along) { // the swap mirrored the triangles: flip them back to face outwards
    const P = geo.attributes.position, U = geo.attributes.uv;
    for (let i = 0; i < P.count; i += 3) {
      for (const A of [P, U]) { const n = A.itemSize, t = []; for (let k = 0; k < n; k++) t.push(A.getComponent(i + 1, k)); for (let k = 0; k < n; k++) { A.setComponent(i + 1, k, A.getComponent(i + 2, k)); A.setComponent(i + 2, k, t[k]); } }
    }
    geo.computeVertexNormals();
  }
  return geo;
}

// ------------------------------------------------------------------------------------------ facades

/**
 * One sash window on a facade: frame, glass, glazing bars, a stone sill and a stone lintel. `place(x, y, out)` maps a
 * facade point (x along it, y up, `out` m proud of the wall) to a world [x, y, z] and the facade's heading.
 */
function sash(g, F, u, y, w, h, lit = null, wet = null) {
  const at = (du, dy, out) => F.at(u + du, y + dy, out);
  const put = (mat, du, dy, out, ww, hh, dd) => { const [x, yy, z] = at(du, dy, out); bx(g, mat, x, yy, z, ww, hh, dd, F.rot, 1.2); };
  const [hx, , hz] = at(0, 0, 0), on = lit ?? hash01(hx + y * 3.1, hz - y * 1.7) < 0.22;
  // (a dark window is one of: plain glass, its blackout blind drawn, the blind half down, or the panes taped against
  // blast — strips of paper crossed over the glass, a centimetre proud of it; under a quarter of the sills a stain)
  const v = hash01(hx * 1.7 + y * 0.9, hz * 1.3 - y * 2.3), ph = h - 0.06;
  put(E08M.sash(), 0, 0, 0.02, w + 0.12, h + 0.12, 0.05); // the frame
  if (on || v >= 0.27) put(on ? E08M.litGlass() : E08M.glass(), 0, 0.06, 0.035, w - 0.04, ph, 0.05); // the panes
  else if (v < 0.14) put(E08M.blind(), 0, 0.06, 0.035, w - 0.04, ph, 0.05); // the blind drawn
  else { put(E08M.glass(), 0, 0.06, 0.035, w - 0.04, ph * 0.45, 0.05); put(E08M.blind(), 0, 0.06 + ph * 0.45, 0.035, w - 0.04, ph * 0.55, 0.05); }
  if (!on && v >= 0.27 && v < 0.37) { // the tape: two strips corner to corner
    const [cx0, cy0, cz0] = at(0, 0.06 + ph / 2, 0.075), dx = F.rot ? 0 : 1, dz = F.rot ? 1 : 0, ww = (w - 0.1) / 2, hh = (ph - 0.06) / 2;
    // (beam: its first size across the facade's normal — the paper's thickness —, the second its width in the pane)
    for (const sg of [-1, 1]) beam(g, E08M.paper(), [cx0 - dx * ww, cy0 - sg * hh, cz0 - dz * ww], [cx0 + dx * ww, cy0 + sg * hh, cz0 + dz * ww], 0.004, 0.035);
  }
  if (wet) { // rain off the sill: the weathered wall's own colour runs down from it (brickFacade `sills`)
    const [sx, , sz] = at(0, -0.12, 0), [ox, , oz] = at(0, -0.12, 1);
    wet.push({ x: sx, z: sz, y: y - 0.12, w: w + 0.34, n: [Math.round(ox - sx), Math.round(oz - sz)], top: y + h + 0.34 });
  } else if (hash01(hx * 0.7 - y, hz * 2.1 + y * 0.4) < 0.28) { // rain off the sill: a darker streak down the brick under it
    const sh = 0.45 + 0.45 * hash01(hx + 3.3, hz - y);
    put(E08M.brickDark(), 0, -0.12 - sh, 0.015, w * (0.55 + 0.3 * v), sh, 0.03);
  }
  // the meeting rail and the centre bar stand proud of the panes and run on over the frame's rails and stiles: no face of
  // theirs lies in a pane's plane (the bar's top had shared the panes' top face, a sliver that fought at the head of every
  // lit window), and the rail stands half a centimetre prouder than the bar where they cross
  put(E08M.sash(), 0, 0.06 + (h - 0.06) / 2 - 0.025, 0.0725, w, 0.05, 0.035); // meeting rail
  put(E08M.sash(), 0, 0.03, 0.07, 0.04, h, 0.03); // centre bar
  put(E08M.trim(), 0, -0.12, 0.08, w + 0.34, 0.12, 0.2); // sill
  put(E08M.trim(), 0, h + 0.08, 0.05, w + 0.36, 0.26, 0.12); // lintel
}

/** A door with a stone surround and a step: `u` along the facade, at ground level y0. */
function doorway(g, F, u, y0, w = 1.4, h = 2.5, mat = E08M.door()) {
  const put = (m, du, dy, out, ww, hh, dd) => { const [x, yy, z] = F.at(u + du, y0 + dy, out); bx(g, m, x, yy, z, ww, hh, dd, F.rot, 1.2); };
  put(E08M.trim(), 0, 0, 0.05, w + 0.7, h + 0.45, 0.14); // surround
  put(mat, 0, 0.02, 0.1, w, h, 0.08); // leaves
  put(E08M.trim(), 0, -0.02, 0.45, w + 1.0, 0.18, 0.8); // the step
  put(E08M.iron(), w * 0.25, h * 0.48, 0.16, 0.06, 0.18, 0.04); // a handle
}

/** The four facades of an axis box x0–x1 × z0–z1: name → {len, at(u, y, out), rot} (u from the facade's left). */
function facadesOf(x0, z0, x1, z1) {
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  // (rot: a box's width runs along the facade — along x on the N / S faces, along z on the W / E faces)
  return {
    N: { len: x1 - x0, rot: 0, at: (u, y, o) => [cx + u, y, z0 - o] },
    S: { len: x1 - x0, rot: 0, at: (u, y, o) => [cx + u, y, z1 + o] },
    W: { len: z1 - z0, rot: Math.PI / 2, at: (u, y, o) => [x0 - o, y, cz + u] },
    E: { len: z1 - z0, rot: Math.PI / 2, at: (u, y, o) => [x1 + o, y, cz + u] },
  };
}

/**
 * A range of the naval school: a brick block x0–x1 × z0–z1 standing at y0, `floors` storeys, a stone plinth, string
 * courses, a cornice, sash windows in bays on every free facade, doors, a hipped slate roof with brick stacks.
 * o.skip: facades not drawn with windows (a party wall); o.doors: [{side, u}]; o.arch: [u0, u1] on the N/S facades (a
 * gateway passage under the upper floors); o.windowsFrom: the first storey with windows on a side (per side).
 * @returns {THREE.Group}
 */
export function schoolRange(o) {
  const { x0, z0, x1, z1, y0 = 0 } = o, floors = o.floors ?? 3, fh = o.floorH ?? 3.3, plinth = 0.7;
  const H = plinth + floors * fh, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0, d = z1 - z0;
  const g = new THREE.Group(); g.name = `e08:range:${o.id ?? ''}`;
  const trim = E08M.trim();
  // the walls' brick, weathered (brickFacade, review r3): its boxes, and the sills and downpipes the rain runs from
  const walls = [], sills = [], pipes = [];
  const arch = o.arch; // [xa, xb] world x of a gateway through the range (N/S facades)
  if (arch) {
    const [xa, xb] = arch, ah = 4.2;
    walls.push([x0, y0, z0, xa, y0 + H, z1], [xb, y0, z0, x1, y0 + H, z1], [xa, y0 + ah, z0, xb, y0 + H, z1, 'WE']);
    // the vault and its ashlar rings on both faces
    const vault = mesh(new THREE.CylinderGeometry((xb - xa) / 2, (xb - xa) / 2, d, 14, 1, true, 0, Math.PI), E08M.brickDark());
    vault.rotation.set(Math.PI / 2, 0, Math.PI / 2); vault.position.set((xa + xb) / 2, y0 + ah - (xb - xa) / 2 + 0.05, cz); vault.material.side = THREE.DoubleSide; g.add(vault);
    for (const z of [z0 - 0.08, z1 + 0.08]) {
      const ring = mesh(new THREE.TorusGeometry((xb - xa) / 2 + 0.25, 0.28, 6, 16, Math.PI), trim);
      ring.position.set((xa + xb) / 2, y0 + ah - (xb - xa) / 2, z); ring.scale.set(1, 1, 0.5); g.add(ring);
      ab(g, trim, xa - 0.35, y0, z - 0.06, xa, y0 + ah - (xb - xa) / 2, z + 0.06);
      ab(g, trim, xb, y0, z - 0.06, xb + 0.35, y0 + ah - (xb - xa) / 2, z + 0.06);
    }
  } else walls.push([x0, y0, z0, x1, y0 + H, z1]);
  // plinth, string courses, cornice (the arch's passage keeps its opening)
  // (`o.bandOff`: where two ranges meet their bands overlap; each range's bands stand a little prouder and higher than its
  // neighbour's, so no two faces share a plane)
  const bo = o.bandOff ?? 0;
  const band = (y0b, hh, out0) => {
    const y = y0b + bo * 0.8, out = out0 + bo;
    if (!arch) { ab(g, trim, x0 - out, y, z0 - out, x1 + out, y + hh, z1 + out, 1.5); return; }
    if (y + hh <= y0 + 4.2) { ab(g, trim, x0 - out, y, z0 - out, arch[0] - 0.03, y + hh, z1 + out, 1.5); ab(g, trim, arch[1] + 0.03, y, z0 - out, x1 + out, y + hh, z1 + out, 1.5); }
    else ab(g, trim, x0 - out, y, z0 - out, x1 + out, y + hh, z1 + out, 1.5);
  };
  band(y0, plinth, 0.08);
  for (let f = 1; f < floors; f++) band(y0 + plinth + f * fh - 0.08, 0.16, 0.06);
  band(y0 + H - 0.42, 0.42, 0.22);
  // corner quoins (stone strips up each corner)
  const noQ = o.noQuoins || [];
  for (const [qx, qz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) {
    if (noQ.some(([a, b]) => Math.abs(a - qx) < 0.01 && Math.abs(b - qz) < 0.01)) continue; // (an inside corner: another range's wall)
    for (let y = y0 + plinth; y < y0 + H - 0.5; y += 0.6) {
      const big = Math.round((y - y0) / 0.6) % 2 === 0;
      ab(g, trim, qx - (qx === x0 ? 0.04 : big ? 0.55 : 0.32), y, qz - (qz === z0 ? 0.04 : big ? 0.32 : 0.55),
        qx + (qx === x1 ? 0.04 : big ? 0.55 : 0.32), y + 0.28, qz + (qz === z1 ? 0.04 : big ? 0.32 : 0.55), 1.2);
    }
  }
  // windows in bays; doors
  const F = facadesOf(x0, z0, x1, z1), skip = new Set(o.skip || []);
  for (const [side, f] of Object.entries(F)) {
    if (skip.has(side)) continue;
    const n = Math.max(1, Math.floor((f.len - 1.6) / 3.1));
    const doors = (o.doors || []).filter((q) => q.side === side);
    for (let k = 0; k < n; k++) {
      const u = -f.len / 2 + (f.len / n) * (k + 0.5);
      const [wx, , wz] = f.at(u, 0, 0);
      if (arch && (side === 'N' || side === 'S') && wx > arch[0] - 1.2 && wx < arch[1] + 1.2) { // over the gateway only
        for (let fl = 1; fl < floors; fl++) sash(g, f, u, y0 + plinth + fl * fh + 0.85, 1.1, fh * 0.56, null, sills);
        continue;
      }
      for (let fl = o.windowsFrom?.[side] ?? 0; fl < floors; fl++) {
        if (fl === 0 && doors.some((q) => Math.abs(q.u - u) < 1.6)) continue;
        sash(g, f, u, y0 + plinth + fl * fh + 0.85, 1.1, fh * (fl === 0 ? 0.6 : 0.56), null, sills);
      }
      void wz;
    }
    for (const q of doors) doorway(g, f, q.u, y0 + plinth - 0.55, q.w ?? 1.5, q.h ?? 2.6);
    // between the bays: cast-iron downpipes from the eaves (a hopper head, a shoe at the foot) and patches of newer
    // brick where the wall was mended — never over a window, a door or the gateway
    for (let k = 1; k < n; k++) {
      const u = -f.len / 2 + (f.len / n) * k, [bx0, , bz0] = f.at(u, 0, 0);
      if (doors.some((q) => Math.abs(q.u - u) < 1.5)) continue;
      if (arch && (side === 'N' || side === 'S') && bx0 > arch[0] - 1.4 && bx0 < arch[1] + 1.4) continue;
      const hk = hash01(bx0 * 1.3 + k, bz0 * 0.7 - k);
      if (k % 3 === 1 || hk < 0.12) {
        const [px, , pz] = f.at(u, 0, 0.13), [wx2, , wz2] = f.at(u, 0, 0);
        pipes.push({ x: wx2, z: wz2, n: [Math.round((px - wx2) / 0.13), Math.round((pz - wz2) / 0.13)] });
        cyl(g, E08M.iron(), px, y0 + 0.12, pz, 0.05, H - 0.62, 8);
        const [hx2, , hz2] = f.at(u, 0, 0.14); bx(g, E08M.iron(), hx2, y0 + H - 0.72, hz2, 0.24, 0.24, 0.2, f.rot, 1);
        const [sx2, , sz2] = f.at(u, 0, 0.17); bx(g, E08M.iron(), sx2, y0 + 0.08, sz2, 0.16, 0.12, 0.24, f.rot, 1);
      } else if (hk > 0.55) {
        const fl = Math.floor(hash01(bz0 + k * 2, bx0 - k) * floors), ph = 0.9 + 0.9 * hash01(bx0 - 2 * k, bz0 + 5);
        const [qx, , qz] = f.at(u + (hk - 0.75) * 0.6, 0, 0.015);
        bx(g, E08M.brickDark(), qx, y0 + plinth + fl * fh + 0.35 + 0.4 * hk, qz, 0.7 + 0.5 * hk, Math.min(ph, fh - 0.9), 0.03, f.rot, 1.2);
      }
    }
  }
  // the roof: hipped slate, brick stacks with stone caps along the ridge
  const rise = Math.min(w, d) * (o.pitch ?? 0.42);
  const roof = mesh(hipRoofGeo(w, d, rise, 0.42), E08M.slate());
  roof.position.set(cx, y0 + H, cz); g.add(roof);
  const along = w >= d, R = rng(seedOf(o.id ?? `${x0},${z0}`));
  const span = Math.max(0, (along ? w - d : d - w) / 2);
  for (let k = 0, n = Math.max(2, Math.round((along ? w : d) / 12)); k < n; k++) {
    const t = n === 1 ? 0 : -span + (2 * span * k) / (n - 1), off = (R() - 0.5) * 1.2;
    const sx = along ? cx + t : cx + off, sz = along ? cz + off : cz + t;
    bx(g, E08M.brick(), sx, y0 + H + rise * 0.55, sz, along ? 1.3 : 0.7, rise * 0.45 + 1.2, along ? 0.7 : 1.3, 0, 1.2);
    bx(g, trim, sx, y0 + H + rise + 0.75, sz, along ? 1.45 : 0.85, 0.14, along ? 0.85 : 1.45, 0, 1.2);
    for (const q of [-0.32, 0.32]) cyl(g, E08M.brickDark(), sx + (along ? q : 0), y0 + H + rise + 0.89, sz + (along ? 0 : q), 0.11, 0.3, 6);
  }
  // dormers on the long slopes (the attic rooms)
  if (o.dormers !== false) {
    const nD = Math.max(1, Math.floor((along ? w : d) / 9));
    for (let k = 0; k < nD; k++) {
      const t = -(along ? w : d) / 2 + ((along ? w : d) / nD) * (k + 0.5);
      for (const sgn of [-1, 1]) {
        if (o.dormerSides && !o.dormerSides.includes(sgn)) continue;
        const across = (along ? d : w) / 2 * 0.55 * sgn, yb = y0 + H + rise * 0.42;
        const dx = along ? cx + t : cx + across, dz = along ? cz + across : cz + t, rotD = along ? (sgn > 0 ? Math.PI / 2 : -Math.PI / 2) : (sgn > 0 ? 0 : Math.PI);
        const fw = 1.5, fh2 = 1.4;
        bx(g, E08M.brick(), dx, yb - 0.4, dz, along ? fw : 1.4, fh2 + 0.4, along ? 1.4 : fw, 0, 1.2);
        const [ox, oz] = along ? [0, sgn * 0.71] : [sgn * 0.71, 0];
        bx(g, E08M.sash(), dx + ox, yb + 0.05, dz + oz, along ? 0.95 : 0.06, 0.95, along ? 0.06 : 0.95, 0, 1);
        bx(g, E08M.glass(), dx + ox * 1.02, yb + 0.1, dz + oz * 1.02, along ? 0.8 : 0.05, 0.82, along ? 0.05 : 0.8, 0, 1);
        const cap = mesh(hipRoofGeo(along ? fw + 0.3 : 1.7, along ? 1.7 : fw + 0.3, 0.6, 0.12), E08M.slate());
        cap.position.set(dx, yb + fh2 - 0.02, dz); g.add(cap);
        void rotD;
      }
    }
  }
  const out = consolidate(g);
  // (the weathered brick after the merge: its vertex colours are its own; a range's burn a shade of its own)
  const hs = hash01(x0 + z1 * 0.37, z0 - x1 * 0.21);
  out.add(brickFacade(walls, { foot: y0 + plinth, eave: y0 + H - 0.42, top: y0 + H, sills, pipes, damp: 0.85,
    ledges: Array.from({ length: Math.max(0, floors - 1) }, (_, f) => y0 + plinth + (f + 1) * fh - 0.08 + bo * 0.8),
    rows: [...new Set(sills.map((q) => +(q.y - 0.03).toFixed(3)))], seed: 11 + Math.floor(hs * 97), tint: [1.0 + 0.05 * (hs - 0.5), 0.97, 0.95 - 0.05 * (hs - 0.5)] }));
  return out;
}

// ------------------------------------------------------------------------------------------ the signal tower

/**
 * The signal tower: a 10 m brick square. Its ground storey (the duty room: doors W and E, windows N and S, the
 * room's furniture inside) stands whole; everything above it (the shaft, the signal deck with its parapet, the signal
 * cabin, the Morse lamp and the semaphore mast) is `upper`, which the mission fades when a man goes in.
 * @returns {{lower: THREE.Group, upper: THREE.Group, room: THREE.Group}}
 */
export function signalTower(o) {
  const { x, z, y0, deckY, size = 10, wall = 0.6 } = o, s = size / 2;
  const x0 = x - s, x1 = x + s, z0 = z - s, z1 = z + s, roomH = 3.8;
  const trim = E08M.trim();
  const lower = new THREE.Group(); lower.name = 'e08:tower:lower';
  // the duty room's walls (door gaps W and E: 1.6 m), plinth, quoins — their brick weathered (brickFacade, review r3);
  // (the side walls stop at the long ones' inner faces: their own end faces there left out)
  const gap = 0.8, lowWalls = [], lowSills = [];
  lowWalls.push([x0, y0, z0, x1, y0 + roomH, z0 + wall], [x0, y0, z1 - wall, x1, y0 + roomH, z1]);
  for (const [xa, xb] of [[x0, x0 + wall], [x1 - wall, x1]]) {
    lowWalls.push([xa, y0, z0 + wall, xb, y0 + roomH, z - gap, 'N'], [xa, y0, z + gap, xb, y0 + roomH, z1 - wall, 'S'],
      [xa, y0 + 2.7, z - gap, xb, y0 + roomH, z + gap, 'NS']); // (the last over the door)
  }
  // (the plinth's inner faces stop 2 cm inside the walls: never in the plane of the room's walls)
  ab(lower, trim, x0 - 0.08, y0, z0 - 0.08, x1 + 0.08, y0 + 0.6, z0 + wall - 0.02);
  ab(lower, trim, x0 - 0.08, y0, z1 - wall + 0.02, x1 + 0.08, y0 + 0.6, z1 + 0.08);
  for (const [xa, xb] of [[x0 - 0.08, x0 + wall - 0.02], [x1 - wall + 0.02, x1 + 0.08]]) {
    ab(lower, trim, xa, y0, z0 + wall - 0.02, xb, y0 + 0.6, z - gap + 0.02);
    ab(lower, trim, xa, y0, z + gap - 0.02, xb, y0 + 0.6, z1 - wall + 0.02);
  }
  // door surrounds (stone) and the open leaves folded back inside
  for (const [dxW, sgn] of [[x0, -1], [x1, 1]]) {
    ab(lower, trim, dxW - (sgn < 0 ? 0.1 : 0), y0 + 2.7, z - gap - 0.3, dxW + (sgn > 0 ? 0.1 : 0), y0 + 3.05, z + gap + 0.3);
    for (const zz of [z - gap - 0.15, z + gap + 0.15]) ab(lower, trim, dxW - 0.12, y0, zz - 0.18, dxW + 0.12, y0 + 2.7, zz + 0.18); // (3 cm proud into the opening)
    const lx = dxW - sgn * (wall + 0.06);
    ab(lower, E08M.door(), lx - 0.04, y0, z - gap - 0.85, lx + 0.04, y0 + 2.6, z - gap - 0.05);
  }
  // windows N and S of the duty room
  const F = facadesOf(x0, z0, x1, z1);
  for (const side of ['N', 'S']) for (const u of [-2.6, 2.6]) sash(lower, F[side], u, y0 + 1.15, 1.2, 1.9, true, lowSills);
  // the room: plank floor, map table, signals desks with sets, a cabinet, a stove; lamplight on the table
  const room = new THREE.Group(); room.name = 'e08:tower:room';
  ab(room, E08M.deck(), x0 + wall, y0 + 0.01, z0 + wall, x1 - wall, y0 + 0.06, z1 - wall, 1.5);
  const table = (cx2, cz2, w2, d2, h2 = 0.78) => { ab(room, E08M.timber(), cx2 - w2 / 2, y0 + h2 - 0.06, cz2 - d2 / 2, cx2 + w2 / 2, y0 + h2, cz2 + d2 / 2, 1); for (const [lx, lz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) ab(room, E08M.timber(), cx2 + lx * (w2 / 2 - 0.08) - 0.04, y0, cz2 + lz * (d2 / 2 - 0.08) - 0.04, cx2 + lx * (w2 / 2 - 0.08) + 0.04, y0 + h2 - 0.06, cz2 + lz * (d2 / 2 - 0.08) + 0.04, 1); };
  table(x - 0.6, z, 2.4, 1.4); // the map table (Ansbach stands at its west end)
  ab(room, E08M.paper(), x - 1.7, y0 + 0.79, z - 0.6, x + 0.5, y0 + 0.8, z + 0.6, 1); // the chart
  table(x + 1.7, z0 + wall + 0.5, 2.6, 0.8); // the signals desks along the N and S walls
  table(x + 1.7, z1 - wall - 0.5, 2.6, 0.8);
  for (const zz of [z0 + wall + 0.35, z1 - wall - 0.35]) {
    for (const xx of [x + 0.9, x + 2.4]) ab(room, E08M.navyDark(), xx - 0.3, y0 + 0.78, zz - 0.2, xx + 0.3, y0 + 1.18, zz + 0.2, 0.8); // the sets
  }
  ab(room, E08M.navyDark(), x0 + wall, y0, z0 + wall, x0 + wall + 0.6, y0 + 1.9, z0 + wall + 1.2, 1); // the cabinet
  cyl(room, E08M.iron(), x1 - wall - 0.5, y0, z - 2.6, 0.32, 0.9, 10); // the stove
  cyl(room, E08M.iron(), x1 - wall - 0.5, y0 + 0.9, z - 2.6, 0.06, roomH - 0.9, 6);
  lower.add(room);
  // ---- the upper tower
  const upper = new THREE.Group(); upper.name = 'e08:tower:upper';
  const yU = y0 + roomH, top = deckY, upWalls = [[x0, yU, z0, x1, top, z1]], upSills = [];
  ab(upper, trim, x0 - 0.1, yU - 0.1, z0 - 0.1, x1 + 0.1, yU + 0.1, z1 + 0.1, 1.5); // the band over the duty room
  for (const yy of [yU + (top - yU) * 0.5]) ab(upper, trim, x0 - 0.06, yy, z0 - 0.06, x1 + 0.06, yy + 0.16, z1 + 0.06, 1.5);
  for (const [qx, qz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) { // quoins
    for (let y = yU + 0.2; y < top - 0.3; y += 0.6) {
      const big = Math.round((y - yU) / 0.6) % 2 === 0;
      ab(upper, trim, qx - (qx === x0 ? 0.05 : big ? 0.55 : 0.3), y, qz - (qz === z0 ? 0.05 : big ? 0.3 : 0.55), qx + (qx === x1 ? 0.05 : big ? 0.55 : 0.3), y + 0.28, qz + (qz === z1 ? 0.05 : big ? 0.3 : 0.55), 1.2);
    }
  }
  for (const side of ['N', 'S', 'E', 'W']) for (const k of [0, 1]) sash(upper, F[side], 0, yU + 2.2 + k * (top - yU) * 0.48, 0.8, 2.2, null, upSills); // tall stair lights
  // the deck: corbelled cornice, parapet with a stone coping, the cabin (N half), the Morse lamp, the semaphore mast
  ab(upper, trim, x0 - 0.35, top - 0.5, z0 - 0.35, x1 + 0.35, top, z1 + 0.35, 1.5);
  // the deck: concrete flags on a dark bed — the joints between them read dark — each flag its own tone, stained
  // (review r2: "a plain smooth slab"); the bed sunk 5 mm into the cornice, the flags 2.5 cm into the bed
  ab(upper, E08M.blind(), x0, top - 0.005, z0, x1, top + 0.06, z1, 2);
  // (the N and S parapets run corner to corner; the W and E ones stop between them: no doubled corner, no coplanar
  // coping tops)
  for (const [a, b, inner] of [[[x0 - 0.3, z0 - 0.3], [x1 + 0.3, z0 + 0.15], false], [[x0 - 0.3, z1 - 0.15], [x1 + 0.3, z1 + 0.3], false],
    [[x0 - 0.3, z0 + 0.15], [x0 + 0.15, z1 - 0.15], true], [[x1 - 0.15, z0 + 0.15], [x1 + 0.3, z1 - 0.15], true]]) {
    upWalls.push([a[0], top, a[1], b[0], top + 1.0, b[1]]);
    if (inner) ab(upper, trim, a[0] - 0.05, top + 1.0, a[1] + 0.05, b[0] + 0.05, top + 1.12, b[1] - 0.05, 1.2);
    else ab(upper, trim, a[0] - 0.05, top + 1.0, a[1] - 0.05, b[0] + 0.05, top + 1.12, b[1] + 0.05, 1.2);
  }
  upWalls.push([x0 + 0.5, top, z0 + 0.5, x1 - 0.5, top + 2.6, z - 1.4]); // the signal cabin
  ab(upper, E08M.tar(), x0 + 0.3, top + 2.6, z0 + 0.3, x1 - 0.3, top + 2.75, z - 1.2, 2);
  // its lit windows: sashes like the school's (frames, glazing bars, sills, lintels), not flat cards (review r2)
  const FC = facadesOf(x0 + 0.5, z0 + 0.5, x1 - 0.5, z - 1.4);
  for (const u of [-3, -1, 1, 3]) sash(upper, FC.S, u, top + 1.0, 1.0, 1.05, true, upSills);
  cyl(upper, E08M.iron(), x - 2.5, top, z + 2.6, 0.12, 1.1, 8); // the Morse lamp on its pedestal
  const lamp = mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.55, 12), E08M.iron()); lamp.rotation.z = Math.PI / 2; lamp.position.set(x - 2.5, top + 1.35, z + 2.6); upper.add(lamp);
  // the semaphore mast with its two arms and a signal yard
  const mx = x + 3.6, mz = z - 3.6;
  cyl(upper, E08M.white(), mx, top + 2.75, mz, 0.12, 8.5, 8, 0.07);
  beam(upper, E08M.white(), [mx - 2.2, top + 9.4, mz], [mx + 2.2, top + 9.4, mz], 0.08);
  beam(upper, E08M.iron(), [mx + 0.1, top + 8.2, mz + 0.1], [mx + 1.5, top + 9.3, mz + 0.1], 0.16, 0.04);
  beam(upper, E08M.iron(), [mx + 0.1, top + 6.4, mz + 0.1], [mx + 1.6, top + 6.0, mz + 0.1], 0.16, 0.04);
  const up = consolidate(upper);
  // the shaft's, the parapets' and the cabin's brick weathered (the cornice's drip, soot towards the top, rain off the
  // stair lights' sills); the cabin and the parapets damp at their feet on the deck
  up.add(brickFacade(upWalls, { foot: top, eave: top - 0.5, top, sills: upSills, damp: 0.5, ledges: [yU + (top - yU) * 0.5, yU - 0.1],
    rows: [...new Set(upSills.map((q) => +(q.y - 0.03).toFixed(3)))], seed: 61, tint: [1.0, 0.965, 0.94] }));
  // the deck's flags (vertex-coloured: their own mesh, after the merge): 1.2-1.3 m squares, 1.5 cm joints, a tone each,
  // damp along the parapets' feet (a ragged band, greened), rust under the Morse lamp, a darker wash where the cabin's
  // roof drips, blotches of old stain on some flags; each flag cut in ~0.3 m cells so the stains read inside it (with
  // only its corners coloured, a flag was one smooth wash: "still a clean pale slab", review r2)
  {
    const R = rng(seedOf(`deck${x},${z}`)), RB = rng(seedOf(`deckstain${x},${z}`)), n = 8, step = size / n, geos = [];
    const col = (tone, blot) => ([px, py, pz]) => {
      // (the deck's screen tone moves far less than its albedo — the sky's reflection and the night grade lift it
      // evenly — so the stains are cut deep: a tone of 0.15 on a flag read only half as bright as 1.0)
      let v = tone * (0.84 + 0.2 * vn2(px * 2.7, pz * 2.7, 41) + 0.12 * vn2(px * 0.8, pz * 0.8, 43));
      const edge = Math.min(px - x0, x1 - px, pz - z0, z1 - pz) + 0.3 * vn2(px * 1.9, pz * 1.9, 47);
      const damp = 1 - smooth01(0.1, 0.9, edge);
      v *= 1 - 0.5 * damp;
      v *= 1 - 0.4 * Math.exp(-((pz - (z - 1.4)) ** 2) / 0.3) * (pz > z - 1.4 ? 1 : 0) * (0.6 + 0.4 * vn2(px * 3.1, 7, 49));
      if (blot) { const rb = Math.hypot(px - blot[0], pz - blot[1]); if (rb < blot[2]) v *= 1 - blot[3] * smooth01(0, 1, 1 - rb / blot[2]); }
      const c = new THREE.Color(v, v * 0.99, v * 0.96);
      if (damp > 0) c.lerp(new THREE.Color(0.4 * v, 0.47 * v, 0.37 * v), 0.3 * damp);
      const rr = Math.hypot(px - (x - 2.5), pz - (z + 2.6));
      if (rr < 0.9) c.lerp(new THREE.Color(0.55 * v, 0.36 * v, 0.24 * v), 0.6 * (1 - rr / 0.9));
      return c;
    };
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const ax0 = x0 + i * step + 0.0075, az0 = z0 + j * step + 0.0075;
      if (az0 + step < z - 1.4 && ax0 > x0 + 0.5 && ax0 + step < x1 - 0.5 && az0 > z0 + 0.5) continue; // (under the cabin)
      const h = 0.004 * R(), tone = 0.66 + 0.38 * R(); // (the heights as before: the stains draw on their own stream)
      const blot = RB() < 0.4 ? [ax0 + step * (0.2 + 0.6 * RB()), az0 + step * (0.2 + 0.6 * RB()), 0.3 + 0.35 * RB(), 0.3 + 0.25 * RB()] : null;
      geos.push(vcBoxGeo(ax0, top + 0.035, az0, ax0 + step - 0.015, top + 0.085 + h, az0 + step - 0.015, col(tone, blot), 1.2, 0.32));
    }
    const flags = mesh(mergeGeometries(geos, false), vcConcrete()); flags.name = 'e08:deck-flags';
    up.add(flags);
  }
  const low = consolidate(lower);
  low.add(brickFacade(lowWalls, { foot: y0 + 0.6, eave: y0 + roomH - 0.1, sills: lowSills, damp: 0.8, seed: 57, tint: [1.0, 0.965, 0.94] }));
  return { lower: low, upper: up, room };
}

// ------------------------------------------------------------------------------------------ walls, gates, railings

/** A brick wall with a stone coping along `points` at base y0, `h` high, iron railing above (`railing` m). `weather`
 * (an options object for brickFacade, or true): the brick of its axis-aligned runs and their piers weathered — damp at
 * the foot, the coping's drip, mottle (review r3: the ramp's walls were "large, perfectly uniform, clean brick planes"). */
export function brickWall(points, { y0 = 0, h = 1.8, t = 0.42, railing = 0.6, pierEvery = 4.2, mat = E08M.brick(), weather = null } = {}) {
  const g = new THREE.Group(); g.name = 'e08:wall';
  const walls = [], axisBox = (cx, cz, L, T, rot, y1) => { // an axis-aligned run's box, or null (a slanting run keeps its plain box)
    const c = Math.abs(Math.cos(rot)), sn = Math.abs(Math.sin(rot));
    if (!weather || (c > 1e-6 && sn > 1e-6)) return null;
    const hx = (c * L + sn * T) / 2, hz = (sn * L + c * T) / 2;
    return [cx - hx, y0, cz - hz, cx + hx, y1, cz + hz];
  };
  // (piers stand 2 cm proud of the coping; a corner has one pier, the earlier run's; every other run's body and coping
  // sit a hair higher and thicker, so the runs overlapping at a corner share no plane)
  const pw = Math.max(0.62, t + 0.16);
  for (let i = 0; i + 1 < points.length; i++) {
    const [ax, az] = points[i], [bx2, bz2] = points[i + 1], L = Math.hypot(bx2 - ax, bz2 - az), rot = Math.atan2(bz2 - az, bx2 - ax);
    const mx = (ax + bx2) / 2, mz = (az + bz2) / 2, odd = i % 2 ? 0.012 : 0;
    const body = axisBox(mx, mz, L, t + odd, rot, y0 + h + odd);
    if (body) walls.push(body); else bx(g, mat, mx, y0, mz, L, h + odd, t + odd, rot, 2);
    bx(g, E08M.trim(), mx, y0 + h + odd, mz, L, 0.12, t + 0.12 + odd, rot, 1.5);
    const n = Math.max(1, Math.round(L / pierEvery));
    for (let k = i > 0 ? 1 : 0; k <= n; k++) {
      const px = ax + ((bx2 - ax) * k) / n, pz = az + ((bz2 - az) * k) / n;
      const pier = axisBox(px, pz, pw, pw, rot, y0 + h + railing + 0.15);
      if (pier) walls.push(pier); else bx(g, mat, px, y0, pz, pw, h + railing + 0.15, pw, rot, 1.2);
      bx(g, E08M.trim(), px, y0 + h + railing + 0.15, pz, pw + 0.12, 0.14, pw + 0.12, rot, 1);
    }
    if (railing > 0) {
      const c = Math.cos(rot), s = Math.sin(rot);
      for (const yy of [y0 + h + 0.18, y0 + h + railing - 0.04]) bx(g, E08M.iron(), mx, yy, mz, L, 0.05, 0.05, rot, 1);
      for (let k = 0.15; k < L; k += 0.24) { const px = ax + c * k, pz = az + s * k; bx(g, E08M.iron(), px, y0 + h + 0.1, pz, 0.025, railing + 0.08, 0.025, rot, 1); }
    }
  }
  const out = consolidate(g);
  if (walls.length) out.add(brickFacade(walls, { eave: y0 + h, damp: 0.9, ...(weather === true ? {} : weather) }));
  return out;
}

/** A stone balustrade (posts and a rail) along `points` at y0. */
export function balustrade(points, y0) {
  const g = new THREE.Group(); g.name = 'e08:balustrade';
  for (let i = 0; i + 1 < points.length; i++) {
    const [ax, az] = points[i], [bx2, bz2] = points[i + 1], L = Math.hypot(bx2 - ax, bz2 - az), rot = Math.atan2(bz2 - az, bx2 - ax);
    const c = Math.cos(rot), s = Math.sin(rot);
    bx(g, E08M.trim(), (ax + bx2) / 2, y0, (az + bz2) / 2, L, 0.18, 0.46, rot, 1.5); // the base
    bx(g, E08M.trim(), (ax + bx2) / 2, y0 + 0.86, (az + bz2) / 2, L, 0.14, 0.4, rot, 1.5); // the rail
    for (let k = 0.2; k < L; k += 0.42) cyl(g, E08M.trim(), ax + c * k, y0 + 0.18, az + s * k, 0.09, 0.68, 7, 0.07); // balusters
    for (let k = 0; k <= L + 0.01; k += 6) bx(g, E08M.trim(), ax + c * Math.min(k, L), y0, az + s * Math.min(k, L), 0.5, 1.05, 0.5, rot, 1); // posts (2 cm proud of the base)
  }
  return consolidate(g);
}

// ------------------------------------------------------------------------------------------ stairs and cuttings

/** Deterministic value noise in [0, 1] over (x, y) (the stair wall's mottle and streaks). */
const vn2 = (x, y, s) => {
  const h = (i, j) => { const v = Math.sin(i * 127.1 + j * 311.7 + s * 74.7) * 43758.5453; return v - Math.floor(v); };
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = h(i, j), b = h(i + 1, j), c = h(i, j + 1), d = h(i + 1, j + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
};
const smooth01 = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * A grid face for a vertex-coloured, textured mesh: points `at(u, v)` ([x, y, z]) over u, v in 0..1 (nu × nv cells),
 * colours `col(p)` (a THREE.Color), UVs `uvOf(p)` ([u, v]); wound to look towards `out` ([x, y, z]). Non-indexed.
 */
function gridFace(at, nu, nv, col, uvOf, out) {
  const P = [], C = [], U = [], W = nu + 1;
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const p = at(i / nu, j / nv), c = col(p, i / nu, j / nv), t = uvOf(p); P.push(p); C.push(c); U.push(t); }
  const alpha = C[0].a !== undefined; // (a colour carrying an `a`: the face gets a vertex alpha)
  const pos = [], cl = [], uv = [];
  const tri = (a, b, c) => {
    const A = P[a], B = P[b], Cc = P[c];
    const n = [(B[1] - A[1]) * (Cc[2] - A[2]) - (B[2] - A[2]) * (Cc[1] - A[1]), (B[2] - A[2]) * (Cc[0] - A[0]) - (B[0] - A[0]) * (Cc[2] - A[2]), (B[0] - A[0]) * (Cc[1] - A[1]) - (B[1] - A[1]) * (Cc[0] - A[0])];
    const ord = n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0 ? [a, c, b] : [a, b, c];
    for (const k of ord) { pos.push(...P[k]); cl.push(C[k].r, C[k].g, C[k].b); if (alpha) cl.push(C[k].a); uv.push(...U[k]); }
  };
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * W + i; tri(a, a + 1, a + W + 1); tri(a, a + W + 1, a + W); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cl, alpha ? 4 : 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  return geo;
}
/** An axis-aligned box as a vertex-coloured, textured geometry (non-indexed, world-scale UVs), coloured by `col(p)`;
 * `seg` m: its faces cut into cells about that size (the colour varies within a face). */
function vcBoxGeo(x0, y0, z0, x1, y1, z1, col, tile = 1.5, seg = 0) {
  const n = (L) => (seg ? Math.max(1, Math.ceil(L / seg)) : 1);
  const g = boxUV(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0, n(x1 - x0), n(y1 - y0), n(z1 - z0)).toNonIndexed(), tile);
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  const P = g.attributes.position, c = new Float32Array(P.count * 3);
  for (let i = 0; i < P.count; i++) { const k = col([P.getX(i), P.getY(i), P.getZ(i)]); c[i * 3] = k.r; c[i * 3 + 1] = k.g; c[i * 3 + 2] = k.b; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

/**
 * The cliff stair (review r2, finding 1: "one flat, featureless dark-red brick wedge … its coping steps down in 20
 * even sawtooth steps … no piers, no tone variation, weathering or soot, and no handrail on an 8 m drop"): a straight
 * flight a → b ([x, z, y]), `width` wide, `n` granite treads (each a solid block down to `floor`, a little tone of its
 * own, worn paler down its middle), carried on the drop side (`side` +1: left of the run) by a brick retaining wall:
 *   - its face broken by piers 3.4–3.9 m apart (proud of it, each with its granite cap above the coping);
 *   - a raking granite coping between the piers (one slope with the flight, no sawtooth), an iron handrail on posts
 *     over it, run from pier to pier;
 *   - the brick in panels of its own tint, mottled, with grime streaks run down from the coping's drips, the rising
 *     damp dark and green at its foot, and an iron tie plate or two; a blue-brick plinth along its foot.
 * Visual only (the gameplay is the walkway strips). The wall's inner face is the parapet over the treads.
 */
export function stairFlight(a, b, width, n, { floor = 0, side = 1, seed = 11 } = {}) {
  const g = new THREE.Group(); g.name = 'e08:flight';
  const plain = new THREE.Group(); plain.name = 'e08:flight';
  const [ax, az, ay] = a, [bx2, bz2, by] = b, L = Math.hypot(bx2 - ax, bz2 - az), rot = Math.atan2(bz2 - az, bx2 - ax);
  const c = Math.cos(rot), s = Math.sin(rot), run = L / n;
  // local frame: u along the run (0 at a), w across (+ towards the wall side); world = a + u·(c, s) + w·(-s, c)·side
  const W = (u, w) => [ax + u * c - w * s * side, az + u * s + w * c * side];
  const rake = (u) => ay + (by - ay) * (u / L); // (the tread line: each tread's top at its middle)
  const R = rng(seed), RT = rng(seed + 101); // (RT: the treads' and the tie plates' own draws — R keeps the piers' layout)
  // ---- the treads (review r3: the r2 treads were identical smooth blocks, their wear never drawn — one colour per
  // face): each a granite slab with a nosing 3.5 cm proud of the riser below it, laid on a block of the flight's core.
  // The slab is cut in ~0.14 m cells so its colouring reads inside it: a tone and a cast of its own (some warmer, some
  // greyer), the trodden line paler down the middle, the dirt dark in the back of the tread against the riser above,
  // along the wall's foot and against the rock, moss greening the back corners, the nosing chipped dark here and there.
  // The risers (the blocks' faces) stay in shadow, darker. Visual only (the gameplay is the walkway strips).
  const tread = [], up1 = by > ay ? -1 : 1; // (up1: the downhill direction along u, +1 when the flight descends a → b)
  const dirtOf = (k, u, w) => {
    const back = up1 > 0 ? u - k * run : (k + 1) * run - u; // (how far in from the tread's back, against the riser above)
    return Math.max(1 - smooth01(0.02, 0.3, back), smooth01(width / 2 - 0.42, width / 2 - 0.02, w), 0.8 * smooth01(width / 2 - 0.36, width / 2, -w));
  };
  for (let k = 0; k < n; k++) {
    const u0 = k * run - 0.01, u1 = (k + 1) * run + 0.01, top = ay + (by - ay) * ((k + 0.5) / n);
    const tone = 0.5 + 0.32 * RT(), cast = RT(), chip = RT(); // (on the pale ashlar: grey stone a shade under the coping)
    const tint = [0.93 + 0.08 * cast, 0.96, 1.02 - 0.08 * cast];
    // the slab: the tread's top 7 cm, its nosing proud of the riser on the downhill side; its back 1.2 cm short of the
    // block's (no back face in one plane with the block's), its rock-side end 2 cm proud (none in the block's side plane)
    const sa = up1 > 0 ? u0 + 0.012 : u0 - 0.035, sb = up1 > 0 ? u1 + 0.035 : u1 - 0.012;
    const slabCol = ([x, y, z]) => {
      const u = (x - ax) * c + (z - az) * s, w = (z - az) * c * side - (x - ax) * s * side; // (along; across ±w/2)
      let v = tone * (0.88 + 0.24 * vn2(x * 2.1, z * 2.1 + k, 3)) * (0.96 + 0.08 * vn2(x * 7.3, z * 6.1, 4));
      if (y > top - 0.004) {
        const trod = 1 - smooth01(0.12, 0.8, Math.abs(w - 0.08 * Math.sin(k * 1.7)) / (width / 2));
        v *= (1 + 0.24 * trod) * (1 - 0.42 * dirtOf(k, u, w) * (1 - 0.6 * trod));
        const nose = up1 > 0 ? sb - u : u - sa; // (the nosing's edge: chips where the stone has spalled)
        if (nose < 0.09) v *= 1 - 0.35 * smooth01(0.55, 0.85, vn2(w * 5.3 + k * 3.1, chip * 9, 5)) * (1 - nose / 0.09);
        const moss = smooth01(0.6, 0.95, dirtOf(k, u, w)) * smooth01(0.35, 0.7, vn2(u * 3.1, w * 3.1, 6));
        const col = new THREE.Color(tint[0] * v, tint[1] * v, tint[2] * v);
        if (moss > 0) col.lerp(new THREE.Color(0.3 * v, 0.4 * v, 0.24 * v), 0.6 * moss);
        return col;
      }
      v *= 0.84; // (the nosing's front and ends: the arris rounded off, a little shadowed)
      return new THREE.Color(tint[0] * v, tint[1] * v, tint[2] * v);
    };
    const [s0x, s0z] = W(sa, -width / 2 - 0.02), [s1x, s1z] = W(sb, width / 2 + 0.08);
    // (the stone's texture at 4 m: a tread shows one slab and a joint, not a run of small blocks)
    tread.push(vcBoxGeo(Math.min(s0x, s1x), top - 0.07, Math.min(s0z, s1z), Math.max(s0x, s1x), top, Math.max(s0z, s1z), slabCol, 4, 0.14));
    // the block under it, its top 5 mm up inside the slab: the riser — in shadow, dirty at its foot where the tread below
    // meets it (into the wall by 0.1 m: the block's end never stands in the plane of the wall's inner face)
    const riserCol = ([x, y, z]) => {
      const v = tone * 0.7 * (0.9 + 0.2 * vn2(x * 1.9, y * 2.3 + z, 7)) * (1 - 0.3 * (1 - smooth01(top - 0.75, top - 0.4, y)));
      return new THREE.Color(tint[0] * v, tint[1] * v, tint[2] * v);
    };
    // (its top always 5 mm inside the slab: the r3 build's 0.2 m floor on a block's height put the foot tread's block top
    // in the slab's top plane — the whole tread fought; a tread that low needs no block)
    const [p0x, p0z] = W(u0, -width / 2), [p1x, p1z] = W(u1, width / 2 + 0.1);
    if (top - 0.065 > floor + 0.02) tread.push(vcBoxGeo(Math.min(p0x, p1x), floor, Math.min(p0z, p1z), Math.max(p0x, p1x), top - 0.065, Math.max(p0z, p1z), riserCol, 1.2));
  }
  // ---- the retaining wall: inner face at w0, outer at w1, its top the rake + `up`
  const w0 = width / 2, w1 = width / 2 + 0.4, up = 0.6, yBot = floor - 0.25;
  const topAt = (u) => rake(u) + up;
  // piers 3.4–3.9 m apart (the end ones at the flight's head and foot)
  const piers = [0]; while (piers[piers.length - 1] < L - 4.6) piers.push(piers[piers.length - 1] + 3.4 + 0.5 * R()); piers.push(L);
  const PW = 0.7, PROUD = 0.22;
  // (review r3: the panels' tints were a few per cent apart and read as one brick; now a sooty panel, a warm one, a
  // greyer rebuilt one …)
  const TINTS = [[1.0, 0.94, 0.88], [0.78, 0.72, 0.7], [1.1, 0.95, 0.82], [0.86, 0.82, 0.84], [0.98, 0.84, 0.72], [0.9, 0.88, 0.84]];
  const panelOf = (u) => { let k = 0; while (k + 1 < piers.length && u > piers[k + 1]) k++; return k; };
  const tintOf = (k) => TINTS[(k * 4 + 1) % TINTS.length];
  // grime streaks run down from the coping's drips: [u, strength, half width, length]
  const streaks = [];
  for (let k = 0; k + 1 < piers.length; k++) {
    const m = 4 + Math.floor(R() * 4);
    for (let q = 0; q < m; q++) streaks.push([piers[k] + PW / 2 + (piers[k + 1] - piers[k] - PW) * (0.06 + 0.88 * R()), 0.32 + 0.36 * R(), 0.06 + 0.18 * R(), 1.0 + 4.6 * R(), R() < 0.4]);
    // (the runs down each pier's flank, where the coping's water sheds off its cap)
    streaks.push([piers[k] + PW / 2 + 0.08, 0.4, 0.09, 2.2 + 2.5 * R(), true], [piers[k + 1] - PW / 2 - 0.08, 0.36, 0.09, 1.8 + 2.5 * R(), false]);
  }
  // the iron tie plates (an anchor's cross or two on a panel's face) — placed here, before the brick is coloured, so the
  // rust bleeding from each runs down the brick below it: [u, y]
  const ties = [];
  for (let k = 0; k + 1 < piers.length; k++) {
    const ua = piers[k] + PW / 2 - 0.02, ub = piers[k + 1] - PW / 2 + 0.02;
    for (let q = 0; q < 1 + (k % 2); q++) {
      const u = ua + (ub - ua) * (0.3 + 0.4 * RT()), yy = Math.min(topAt(u) - 0.9, yBot + (topAt(u) - yBot) * (0.45 + 0.2 * RT()));
      if (yy >= floor + 1.2) ties.push([u, yy]);
    }
  }
  const RUST = new THREE.Color(0.62, 0.36, 0.2);
  // lime bloom (efflorescence) leached from the coping's joints in white tongues down the brick — light on the dark
  // wall, it reads where the dark grime cannot (review r3: the wall stands at ~20/255 under the moon): [u, k, hw, len]
  const limes = [];
  for (let k = 0; k + 1 < piers.length; k++) {
    const m = 2 + Math.floor(RT() * 3);
    for (let q = 0; q < m; q++) limes.push([piers[k] + PW / 2 + (piers[k + 1] - piers[k] - PW) * (0.08 + 0.84 * RT()), 0.45 + 0.4 * RT(), 0.04 + 0.08 * RT(), 0.6 + 2.2 * RT()]);
  }
  // (LIFT: harbour brick salt-washed paler than the town's — the face stood at ~20/255 under the moon and its grime
  // could not read on it)
  const LIFT = 1.45;
  const brickCol = ([x, y, z]) => {
    const u = (x - ax) * c + (z - az) * s, t = tintOf(panelOf(u)), top = topAt(u);
    let v = 0.9 + 0.2 * vn2(u * 1.1, y * 0.9, 5) + 0.08 * (vn2(u * 4.3, y * 3.7, 6) - 0.5);
    // (the drip under the coping, the streaks below it)
    v *= 1 - 0.26 * Math.exp(-Math.max(0, top - y) / 0.3);
    let green = 0, rust = 0;
    for (const [su, k, hw, len, alg] of streaks) {
      const d = (u - su) / (hw * (1 + 0.6 * Math.max(0, top - y) / len)); // (a streak spreads a little as it runs down)
      if (d * d < 9) { const e = k * Math.exp(-d * d) * Math.max(0, 1 - (top - y) / len) ** 0.7; v *= 1 - e; if (alg) green = Math.max(green, e); }
    }
    // (the rust run from each tie plate: a narrow tongue down the brick, fading over a metre and a half)
    for (const [tu, ty] of ties) {
      const below = ty - 0.1 - y; if (below < -0.05 || below > 1.6) continue;
      const d = (u - tu) / (0.05 + 0.04 * Math.max(0, below)), e = Math.exp(-d * d) * (1 - Math.max(0, below) / 1.6);
      rust = Math.max(rust, e);
    }
    // (the rising damp: dark at the foot, greening)
    const damp = 1 - smooth01(floor + 0.1, floor + 1.5, y);
    v *= 1 - 0.36 * damp;
    const col = new THREE.Color(t[0] * v, t[1] * v, t[2] * v);
    if (green > 0) col.lerp(new THREE.Color(0.38 * v, 0.47 * v, 0.33 * v), 0.9 * green);
    if (damp > 0) col.lerp(new THREE.Color(0.42 * v, 0.5 * v, 0.38 * v), 0.45 * damp * vn2(u * 0.8, 2.1, 7));
    // (a whitish salt bloom here and there just above the damp line)
    const salt = smooth01(0.62, 0.86, vn2(u * 0.6, y * 0.9, 9)) * smooth01(floor + 0.4, floor + 1.0, y) * (1 - smooth01(floor + 1.6, floor + 2.6, y));
    if (salt > 0) col.lerp(new THREE.Color(1.35, 1.75, 1.9), 0.4 * salt);
    if (rust > 0.02) col.lerp(RUST.clone().multiplyScalar(0.55 + 0.45 * v), 0.6 * rust);
    col.multiplyScalar(LIFT);
    return col;
  };
  // (the face cut 0.12 m along the run: the streaks are 6–24 cm wide — on the r2 0.35 m grid they fell between the
  // vertices and blurred to a faint smudge)
  const nu = Math.ceil(L / 0.12), nv = Math.ceil((topAt(0) - yBot) / 0.35);
  const geos = [];
  const wallAt = (w) => (uu, vv) => { const u = uu * L, y = yBot + vv * (topAt(u) - yBot), [x, z] = W(u, w); return [x, y, z]; };
  const nOut = [-s * side, 0, c * side];
  const uvFace = ([x, y, z]) => [((x - ax) * c + (z - az) * s) / 1.5, y / 1.5];
  geos.push(gridFace(wallAt(w1), nu, nv, brickCol, uvFace, nOut)); // the outer face (the camera's)
  geos.push(gridFace(wallAt(w0), nu, Math.max(2, Math.ceil(nv / 3)), brickCol, uvFace, [-nOut[0], 0, -nOut[2]])); // the parapet's inner face
  // (the ends: the head's and the foot's, a centimetre inside the end piers' outer faces — in the pier's plane they fought)
  for (const [u, sg] of [[0.012, -1], [L - 0.012, 1]]) {
    const at = (ww, vv) => { const w = w0 + ww * (w1 - w0), y = yBot + vv * (topAt(u) - yBot), [x, z] = W(u, w); return [x, y, z]; };
    geos.push(gridFace(at, 1, Math.max(1, Math.ceil((topAt(u) - yBot) / 0.6)), brickCol, ([x, y, z]) => [((x - ax) * -s + (z - az) * c) / 1.5, y / 1.5], [c * sg, 0, s * sg]));
  }
  // the piers: proud of the outer face, their tops above the coping (granite caps)
  for (const [k, pu] of piers.entries()) {
    const ua = Math.max(0, pu - PW / 2), ub = Math.min(L, pu + PW / 2), ptop = Math.max(topAt(ua), topAt(ub)) + 0.3;
    const t = TINTS[(k * 3 + 2) % TINTS.length], tone = 0.86 + 0.14 * R();
    const col = ([x, y, z]) => {
      const v = tone * (0.9 + 0.2 * vn2(x * 1.3 + z, y * 1.1, 12)) * (1 - 0.36 * (1 - smooth01(floor + 0.1, floor + 1.5, y))) * (1 - 0.2 * Math.exp(-Math.max(0, ptop - y) / 0.35));
      return new THREE.Color(t[0] * v, t[1] * v, t[2] * v);
    };
    const [p0x, p0z] = W(ua, w0 + 0.02), [p1x, p1z] = W(ub, w1 + PROUD);
    // (cut in 0.3 m cells: a single box face held one colour per corner — no damp foot, no drip under the cap)
    geos.push(vcBoxGeo(Math.min(p0x, p1x), yBot, Math.min(p0z, p1z), Math.max(p0x, p1x), ptop, Math.max(p0z, p1z), col, 1.5, 0.3));
    // the cap: a granite slab, weathered (on the plain group)
    const [q0x, q0z] = W(ua - 0.07, w0 - 0.04), [q1x, q1z] = W(ub + 0.07, w1 + PROUD + 0.07);
    ab(plain, E08M.trim(), Math.min(q0x, q1x), ptop - 0.01, Math.min(q0z, q1z), Math.max(q0x, q1x), ptop + 0.13, Math.max(q0z, q1z), 1);
    ab(plain, E08M.trim(), (q0x + q1x) / 2 - 0.16, ptop + 0.13, (q0z + q1z) / 2 - 0.16, (q0x + q1x) / 2 + 0.16, ptop + 0.21, (q0z + q1z) / 2 + 0.16, 1);
  }
  const wall = mesh(mergeGeometries(geos, false), vcBrick()); wall.name = 'e08:flight-wall';
  // the lime runs: a vertex colour only multiplies the red brick texture (a white tongue there lit its mortar cyan),
  // so each run is a thin wash of its own, 4 mm proud of the face and see-through — the brick and its joints show
  // through the lime as on a real wall (an opaque crust read as an icicle, review r3). Its head tucked under the
  // coping's drip, it meanders and spreads as it runs down, feathered at its edges and fading out, blotchy along its
  // length; clear of the plinth
  {
    const runs = [], LIMEC = [0.86, 0.85, 0.8];
    for (const [q, [lu, k, hw0, len0]] of limes.entries()) {
      const top = topAt(lu) - 0.012, len = Math.min(len0, top - (floor + 0.6));
      if (len < 0.3) continue;
      const n = 14, ph = q * 1.7, hw = hw0 * 1.4, a0 = 0.2 + 0.32 * k; // (peak opacity 0.34–0.47)
      const ACROSS = [[-1, 0], [-0.45, 0.75], [0, 1], [0.45, 0.75], [1, 0]]; // (offset × half-width, opacity share)
      const P = [], C = [];
      for (let j = 0; j <= n; j++) {
        const f = j / n, y = top - len * f, cu = lu + 0.03 * Math.sin(ph + f * 4.3) + 0.012 * Math.sin(ph * 2.3 + f * 13);
        const wj = hw * (0.75 + 0.75 * f) * (0.7 + 0.6 * vn2(lu * 3 + f * 5, ph, 14));
        const aj = a0 * (1 - f) ** 1.15 * (0.55 + 0.45 * vn2(lu * 7, f * 9, 15)) * Math.min(1, f * 14 + 0.35);
        for (const [o, sh] of ACROSS) {
          const [x, z] = W(cu + o * wj * (1 + 0.25 * (vn2(lu * 11 + o, f * 17, 16) - 0.5)), w1 + 0.004);
          P.push([x, y, z]); C.push([...LIMEC, aj * sh]);
        }
      }
      const pos = [], cl = [], uv = [], m = ACROSS.length;
      const put = (i) => { pos.push(...P[i]); cl.push(...C[i]); uv.push((P[i][0] + P[i][2]) * 0.5, P[i][1] * 0.5); };
      for (let j = 0; j < n; j++) for (let e = 0; e + 1 < m; e++) {
        const a = j * m + e, b = a + 1, c2 = a + m, d = c2 + 1; // (wound to face out of the wall, the camera's side)
        if (side > 0) { put(a); put(c2); put(b); put(b); put(c2); put(d); } else { put(a); put(b); put(c2); put(b); put(d); put(c2); }
      }
      const gq = new THREE.BufferGeometry();
      gq.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      gq.setAttribute('color', new THREE.Float32BufferAttribute(cl, 4));
      gq.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      gq.computeVertexNormals();
      runs.push(gq);
    }
    if (runs.length) { const lm = mesh(mergeGeometries(runs, false), limeWash(), false); lm.name = 'e08:flight-lime'; lm.renderOrder = 1; g.add(lm); }
  }

  // (the treads in the coping's stone, toned grey: the granite set read blue-black under the moon, its tones lost)
  const steps = mesh(mergeGeometries(tread, false), vcOf('treadStone', E08M.trim)); steps.name = 'e08:flight-treads';
  g.add(wall, steps);
  // the raking coping between the piers (sunk a centimetre into the wall's top: no shared plane) and the handrail
  for (let k = 0; k + 1 < piers.length; k++) {
    const ua = piers[k] + PW / 2 - 0.02, ub = piers[k + 1] - PW / 2 + 0.02;
    const wm = (w0 + w1) / 2, [x0, z0] = W(ua, wm), [x1, z1] = W(ub, wm);
    beam(plain, E08M.trim(), [x0, topAt(ua) + 0.05, z0], [x1, topAt(ub) + 0.05, z1], 0.52, 0.12);
    // the handrail: posts set in the coping, a round-section rail from pier to pier
    const railH = 0.5, posts = Math.max(1, Math.round((ub - ua) / 1.5));
    const [r0x, r0z] = W(ua - 0.02, wm), [r1x, r1z] = W(ub + 0.02, wm);
    beam(plain, E08M.iron(), [r0x, topAt(ua) + 0.11 + railH, r0z], [r1x, topAt(ub) + 0.11 + railH, r1z], 0.05, 0.05);
    beam(plain, E08M.iron(), [r0x, topAt(ua) + 0.11 + railH * 0.45, r0z], [r1x, topAt(ub) + 0.11 + railH * 0.45, r1z], 0.03, 0.03);
    for (let q = 1; q < posts + 1; q++) {
      const u = ua + ((ub - ua) * q) / (posts + 1), [px, pz] = W(u, wm);
      beam(plain, E08M.iron(), [px, topAt(u) + 0.1, pz], [px, topAt(u) + 0.13 + railH, pz], 0.035, 0.035);
    }
  }
  // the iron tie plates (an anchor's cross) on the panels' faces, 3 cm proud (placed with the brick: their rust below)
  for (const [u, yy] of ties) {
    const [px, pz] = W(u, w1 + 0.015);
    bx(plain, E08M.iron(), px, yy - 0.13, pz, 0.08, 0.26, 0.03, rot, 0.5);
    bx(plain, E08M.iron(), px, yy - 0.04, pz, 0.26, 0.08, 0.044, rot, 0.5); // (the cross bar 7 mm prouder: no shared face)
  }
  // the blue-brick plinth along the wall's foot, 7 cm proud (between and through the piers)
  {
    const [p0x, p0z] = W(-0.08, w1 - 0.05), [p1x, p1z] = W(L + 0.08, w1 + 0.07);
    ab(plain, E08M.brickDark(), Math.min(p0x, p1x), yBot, Math.min(p0z, p1z), Math.max(p0x, p1x), floor + 0.42, Math.max(p0z, p1z), 1.2);
  }
  g.add(consolidate(plain));
  return g;
}
const vcBrick = () => memo('vcBrick', () => { const m = E08M.brick().clone(); m.vertexColors = true; m.name = 'e08:brick_vc'; return m; });
const vcGranite = () => memo('vcGranite', () => { const m = E08M.granite().clone(); m.vertexColors = true; m.name = 'e08:granite_vc'; return m; });
const vcConcrete = () => memo('vcConcrete', () => { const m = E08M.concrete().clone(); m.vertexColors = true; m.name = 'e08:concrete_vc'; return m; });
const vcOf = (key, base) => memo(`vc:${key}`, () => { const m = base().clone(); m.vertexColors = true; m.name = `e08:${key}_vc`; return m; });
/** A see-through lime wash (vertex alpha) on brick: drawn after the wall, a hair towards the camera. */
const limeWash = () => memo('limeWash', () => {
  const m = E08M.white().clone(); m.vertexColors = true; m.transparent = true; m.depthWrite = false;
  m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -2; m.name = 'e08:lime_wash'; return m;
});
/** The coal spills' dust (vertex-coloured coal with a vertex alpha), pulled a little towards the camera: a film lying
 * 1.5 cm over the setts reads at any distance without fighting them (its own aprons are stepped apart in height where
 * they overlap); see-through at its rim, it thins out into the setts' joints instead of ending on a cut edge (r3). */
const coalDust = () => memo('coalDust', () => {
  const m = vcOf('coal', E08M.coal).clone(); m.transparent = true; m.depthWrite = false;
  m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -2; m.name = 'e08:coal_dust'; return m;
});

/**
 * The shore path's climb (review r2, finding 4: "a flat, uniform mauve ribbon … no steps, stones, gravel or wear … a
 * hard square edge on the sand"): rough steps cut in the rock a → b ([x, z, y]) — one tread a walkway strip, at the
 * strip's height (rampWalkways: the feet meet stone) —, each its own tone, worn paler down the trodden line and dark at
 * its edges; below the bluff's face (`cliffZ`) the steps ride a spur of the bluff's own rock, its flanks falling steep
 * and lumpy from under the treads' lips to the beach, its toe broken by fallen blocks; loose stones along the treads;
 * at the foot the path's gravel spills out over the sand in a ragged fan, its rim the sand's own tone (no edge).
 * Visual only.
 */
export function shoreSteps(a, b, width, n, { cliffZ = 86, seed = 51, ground = 0 } = {}) {
  const g = new THREE.Group(); g.name = 'e08:shore-steps';
  const [ax, az, ay] = a, [bx2, bz2, by] = b, L = Math.hypot(bx2 - ax, bz2 - az), ux = (bx2 - ax) / L, uz = (bz2 - az) / L;
  const px = -uz, pz = ux, R = rng(seed), run = L / n;
  const W = (s, w) => [ax + ux * s + px * w, az + uz * s + pz * w];
  const sOf = (x, z) => (x - ax) * ux + (z - az) * uz, wOf = (x, z) => (x - ax) * px + (z - az) * pz;
  const zAt = (s) => az + uz * s;
  const treads = [];
  for (let k = 0; k < n; k++) {
    const top = ay + (by - ay) * ((k + 0.5) / n), s0 = k * run, s1 = (k + 1) * run + 0.02, tone = 0.84 + 0.22 * R();
    const inCut = zAt(s1) <= cliffZ + 0.3, wl = width / 2 + (inCut ? 0.12 : -0.05 - 0.2 * R()), wr = width / 2 + (inCut ? 0.12 : -0.05 - 0.2 * R());
    const col = ([x, y, z]) => {
      const w = wOf(x, z), onTop = y > top - 0.02;
      let v = tone * (0.9 + 0.16 * vn2(x * 1.6, z * 1.6 + y, seed + 1));
      if (onTop) v *= 1.0 + 0.16 * (1 - smooth01(0.15, 0.9, Math.abs(w + 0.15 * Math.sin(z * 1.3)))) - 0.2 * smooth01(0.95, 1.45, Math.abs(w));
      else v *= 0.78; // (the risers and sides: shadowed rock)
      return new THREE.Color(v * 0.98, v * 0.96, v * 0.92);
    };
    const [p0x, p0z] = W(s0, -wl), [p1x, p1z] = W(s1, wr);
    treads.push(vcBoxGeo(Math.min(p0x, p1x), ground - 0.2, Math.min(p0z, p1z), Math.max(p0x, p1x), top, Math.max(p0z, p1z), col, 1.1, 0.75));
  }
  g.add(mesh(mergeGeometries(treads, false), vcOf('rock', () => dressingMaterial('rock'))));
  // below the bluff's face the steps ride a spur of the bluff's own rock: its flanks fall steep and ragged from under the
  // treads' lips to the beach (lumps standing out of the face, the toe sunk in the sand and broken by fallen blocks) —
  // no embankment of earth, no flat slab. (Each flank's top edge runs a quarter metre under the tread line, inside the
  // treads' blocks: the treads' own rock sides show a lip over it.)
  const sC = Math.max(0, sOf(ax, cliffZ)), rockVC = vcOf('rock', () => dressingMaterial('rock'));
  const rake = (s) => ay + (by - ay) * Math.min(1, Math.max(0, s / L));
  const toe = [];
  for (const sg of [-1, 1]) {
    const reachAt = (s) => { const h = Math.max(0, rake(s) - ground); return 0.3 + 0.42 * h + 0.3 * vn2(s * 0.8, sg * 3, seed + 3); };
    const at = (uu, vv) => {
      const s = sC - 0.8 + (L + 0.2 - (sC - 0.8)) * uu, top = Math.max(ground + 0.05, rake(s) - 0.25), reach = reachAt(s);
      const bulge = 0.3 * Math.sin(vv * Math.PI) * (vn2(s * 1.3, vv * 2.2 + sg * 5, seed + 4) - 0.35);
      const w = sg * (width / 2 - 0.3 + (reach + 0.3) * vv ** 0.85 + bulge + 0.12 * (vn2(s * 3.1, vv * 4.3, seed + 8) - 0.5) * vv);
      const y = top + (ground - 0.45 - top) * vv + 0.12 * (vn2(s * 2.3, vv * 3.7, seed + 9) - 0.5) * Math.sin(vv * Math.PI); // (the toe 45 cm into the sand: it meets it steeply, never lies along it)
      const [x, z] = W(s, w); return [x, y, z];
    };
    const col = ([x, y, z]) => {
      let v = 0.78 + 0.3 * vn2(x * 1.1 + y * 0.6, z * 1.1, seed + 5) + 0.1 * (vn2(x * 4.1, y * 4.7 + z, seed + 10) - 0.5);
      v *= 1 - 0.25 * (1 - smooth01(ground, ground + 0.5, y)); // (the toe: damp from the sand)
      return new THREE.Color(v, v * 0.98, v * 0.95);
    };
    const nu = Math.ceil((L + 0.2 - (sC - 0.8)) / 0.4);
    g.add(mesh(gridFace(at, nu, 7, col, ([x, y, z]) => [(x + z) / 2.2, y / 2.2], [sg * px, 0.35, sg * pz]), rockVC));
    for (let s = sC + 0.3; s < L + 0.3; s += 0.8 + 1.1 * R()) toe.push([s, sg, reachAt(s)]);
  }
  // fallen blocks along the toe, half sunk in the sand, and a few out on the beach
  {
    const blocks = [];
    for (const [s, sg, reach] of toe) {
      const r = 0.2 + 0.32 * R(), w = sg * (width / 2 + reach - 0.1 + 0.55 * R()), [x, z] = W(s, w);
      const b2 = boulderGeometry(r * (1 + 0.6 * R()), r * (0.6 + 0.3 * R()), r, Math.floor(R() * 1e9), 2);
      b2.rotateY(R() * 6.28); b2.translate(x, ground - r * 0.3, z); blocks.push(b2.index ? b2.toNonIndexed() : b2);
    }
    const bg = mergeGeometries(blocks, false);
    if (bg) { for (const k of Object.keys(bg.attributes)) if (!['position', 'normal', 'uv'].includes(k)) bg.deleteAttribute(k); g.add(mesh(bg, dressingMaterial('rock'))); }
  }
  // loose stones along both edges and a few on the treads
  const stones = [];
  for (let s = 0.4; s < L + 1.5; s += 0.55 + 0.7 * R()) for (const sg of [-1, 1]) {
    if (R() < 0.3) continue;
    const top = s < L ? ay + (by - ay) * ((Math.floor(s / run) + 0.5) / n) : ground, inCut = zAt(s) <= cliffZ;
    const r = 0.12 + 0.22 * R(), w = sg * (width / 2 - (inCut ? 0.25 : 0.32 + 0.12 * R())); // (outside the cut: on the treads, clear of their lips)
    const [x, z] = W(s, w), b2 = boulderGeometry(r * (1 + 0.5 * R()), r * 0.7, r, Math.floor(R() * 1e9), 2);
    b2.translate(x, top - r * 0.25, z); stones.push(b2);
  }
  const sg2 = mergeGeometries(stones.map((q) => (q.index ? q.toNonIndexed() : q)), false);
  if (sg2) { for (const k of Object.keys(sg2.attributes)) if (!['position', 'normal', 'uv'].includes(k)) sg2.deleteAttribute(k); g.add(mesh(sg2, dressingMaterial('rock'))); }
  // (the foot: the gravel washed out over the sand is painted into the ground itself — the mission's line extras, a fan
  // and the beach's trodden lines, world/line-extras-expansion.js — so it feathers into the sand; review r3: the r2 fan
  // was a mesh lying on the sand, its gravel-textured rim never the sand's tone, and it read as a hard-edged mauve patch)
  return g;
}

/**
 * Coal spilt on the coal quay (review r2, finding 3): an irregular, lobed apron of coal dust round (x, z), `r` m out,
 * thickest (a few centimetres) at its middle, its rim a centimetre and a half over the setts (no shared plane), a scatter
 * of lumps beyond it. `stretch` [sx, sz]: its shape drawn out along x or z; `y0` the setts' top (or `ground(x, z)`:
 * the setts' top under each point — the pavement hugs the terrain); `film` < 1: a thin
 * trodden film of dust instead (at most that opaque, blotchy, the setts showing through it).
 */
export function coalSpill(x, z, r, seed, { y0 = 0.035, ground = null, stretch = [1, 1], lumps = 14, crown = 0.05, film = 1 } = {}) {
  const g = new THREE.Group(); g.name = 'e08:coal-spill';
  const gy = ground || (() => y0); // (the setts' top under a point: they follow the terrain's swell, ±8 cm on the staithe)
  const R = rng(seed), ph = [R() * 6, R() * 6, R() * 6, R() * 6, R() * 6];
  // (the outline: broad lobes with a ragged fringe on them — tongues kicked out by boots and barrows)
  const rad = (t) => r * (0.78 + 0.16 * Math.sin(3 * t + ph[0]) + 0.1 * Math.sin(5 * t + ph[1]) + 0.08 * Math.sin(9 * t + ph[2])
    + 0.05 * Math.sin(14 * t + ph[3]) + 0.035 * Math.sin(23 * t + ph[4]));
  // the apron out to 1.35 × its old rim: solid to 0.75 of it, thinning out over the rest (more or less far by the angle)
  const OUT = 1.35, reach = (t) => 0.75 + 0.5 * vn2(Math.cos(t) * 1.6 + 3, Math.sin(t) * 1.6, seed + 2);
  const at = (uu, vv) => {
    const t = uu * Math.PI * 2, q = vv * OUT, rr = rad(t) * q, lift = crown * Math.max(0, 1 - q * q) * (0.7 + 0.3 * vn2(Math.cos(t) * 2, Math.sin(t) * 2, seed));
    const px = x + Math.cos(t) * rr * stretch[0], pz = z + Math.sin(t) * rr * stretch[1];
    return [px, gy(px, pz) + 0.015 + lift, pz];
  };
  const col = ([px, , pz], uu, vv) => {
    const v = 0.75 + 0.35 * vn2(px * 1.7, pz * 1.7, seed + 1), q = vv * OUT, e = 0.75 + (OUT - 0.75) * reach(uu * Math.PI * 2);
    const c = new THREE.Color(v, v, v * 1.03);
    c.a = film * (q <= 0.75 ? 1 : Math.max(0, 1 - (q - 0.75) / (e - 0.75)) ** 1.4 * (0.75 + 0.25 * vn2(px * 4.1, pz * 4.1, seed + 3)));
    if (film < 1) c.a *= 0.6 + 0.4 * vn2(px * 0.9, pz * 0.9, seed + 4); // (a film: blotchy all through, the setts showing)
    return c;
  };
  g.add(mesh(gridFace(at, 56, 7, col, ([px, , pz]) => [px / 1.4, pz / 1.4], [0, 1, 0]), coalDust(), false));
  const parts = [];
  for (let k = 0; k < lumps; k++) {
    const t = R() * Math.PI * 2, rr = rad(t) * (0.7 + 0.7 * R()), s = 0.05 + 0.09 * R();
    const b2 = boulderGeometry(s * 1.3, s * 0.7, s, Math.floor(R() * 1e9), 1);
    const lx = x + Math.cos(t) * rr * stretch[0], lz = z + Math.sin(t) * rr * stretch[1];
    b2.translate(lx, gy(lx, lz) + s * 0.15, lz); parts.push(b2.index ? b2.toNonIndexed() : b2);
  }
  if (parts.length) { const m = mergeGeometries(parts, false); for (const k of Object.keys(m.attributes)) if (!['position', 'normal', 'uv'].includes(k)) m.deleteAttribute(k); g.add(mesh(m, E08M.coal())); }
  return g;
}

/**
 * Weathered brickwork from axis boxes [[x0, y0, z0, x1, y1, z1], …] standing on `ground` (one mesh, the brick set with a
 * vertex colour): mottled, its foot dark and greening with rising damp, the drip under its eaves (`eave`: the top of the
 * walls), and soot plumes [{x, y, z, k, w}] spreading up from a source (a stove pipe's or an exhaust's leak).
 */
export function weatheredBrick(boxes, { ground = 0, eave = null, soot = [], seed = 21, tint = [1, 1, 1] } = {}) {
  const col = ([x, y, z]) => {
    let v = 0.9 + 0.2 * vn2(x * 0.9 + z * 0.7, y * 0.8, seed) + 0.08 * (vn2(x * 3.7 - z * 2.9, y * 3.1, seed + 1) - 0.5);
    const damp = 1 - smooth01(ground + 0.1, ground + 1.3, y);
    v *= 1 - 0.34 * damp;
    if (eave != null) v *= 1 - 0.2 * Math.exp(-Math.max(0, eave - y) / 0.4) * (0.6 + 0.8 * vn2(x * 1.9 + z * 1.9, 0.5, seed + 2));
    for (const s of soot) {
      const up = y - s.y; if (up < -0.2) continue;
      const w = (s.w ?? 0.25) + 0.35 * Math.max(0, up), d = Math.hypot(x - s.x, z - s.z) / w;
      v *= 1 - (s.k ?? 0.6) * Math.exp(-d * d) * Math.exp(-Math.max(0, up) / 2.2);
    }
    const c = new THREE.Color(tint[0] * v, tint[1] * v, tint[2] * v);
    if (damp > 0) c.lerp(new THREE.Color(0.42 * v, 0.5 * v, 0.38 * v), 0.4 * damp * vn2(x * 0.7 + z, 1.3, seed + 3));
    return c;
  };
  const geo = mergeGeometries(boxes.map(([x0, y0, z0, x1, y1, z1]) => vcBoxGeo(Math.min(x0, x1), y0, Math.min(z0, z1), Math.max(x0, x1), y1, Math.max(z0, z1), col, 1.5, 0.4)), false);
  const m = mesh(geo, vcBrick()); m.name = 'e08:brick-weathered';
  return m;
}

/**
 * Weathered brick faces for the big walls (review r3: "the biggest buildings on the map are the cleanest" — the
 * school's ranges, the signal tower and the ramp's walls were large, uniform, clean brick planes; r4: the first pass was
 * too faint to read under the moon): the vertical faces of axis boxes as vertex-coloured grids on the brick set, their
 * vertices shared, cut `du` m along a face and `dv` m up it, finer under each sill and by each downpipe (0.12 m
 * columns: the runs there are narrow) and in the damp band at the foot. Under the moon the brick stands at ~25/255 and
 * a vertex colour only scales its diffuse light (not the sky's sheen on it), so a darkening alone hardly reads (as the
 * cliff stair found, r3): the runs are also drawn as washes over the face (see-through strips 4 mm proud of it, dark
 * grime or pale lime, as the stair's lime runs), and the brick is lifted (`lift`) so its mean stays where it was. The
 * colour, multiplied into the brick (values over 1 lighten it):
 *   - each wall in broad patches of its own burn, some a good deal darker or redder, and a finer mottle;
 *   - rising damp at the foot — dark, greening —, its top ragged, a pale salt tide line along it;
 *   - the drip under the cornice (`eave`) and the string courses (`ledges`: their undersides; 0.16 m bands): a dark
 *     band under each and runs of every length down the wall;
 *   - soot greying the top storeys (`top`: the wall head);
 *   - from each window sill (`sills`: [{x, z, y, w, n: [nx, nz], top}], the sill's middle on the wall face, `top` the
 *     lintel's): two long dark runs from its ends, where the water leaves it, two to four shorter ones between, a smudge
 *     of dirt under the whole sill, and a short pale run of lime washed out of the stone under its middle;
 *   - a dark green stripe down each downpipe and a splash stain at its shoe (`pipes`: [{x, z, n: [nx, nz]}]).
 * Every run stops on the first band, window head or foot below it (the water drips off there: a band's own runs go
 * on under it). boxes: [[x0, y0, z0, x1, y1, z1, skip?]] (`skip`: a string of the faces left out — 'N' at z0, 'S' z1,
 * 'W' x0, 'E' x1); o.foot: the damp's base (each box's own y0 by default; or a function (x, z) → y). No top or bottom
 * face: a cornice, a coping or a roof covers each wall head. → a Mesh (its own material: vertex colours, never merged
 * by `consolidate`), the washes its child.
 */
export function brickFacade(boxes, o = {}) {
  const seed = o.seed ?? 5, du = o.du ?? 0.45, dv = o.dv ?? 0.35, tile = o.tile ?? 2.2, lift = o.lift ?? 1.25;
  const tint = (o.tint ?? [1, 1, 1]).map((t) => t * lift);
  const sills = o.sills || [], pipes = o.pipes || [], eave = o.eave ?? null, top = o.top ?? null, dampH = o.damp ?? 1.0, ledges = o.ledges || [];
  const bands = ledges.map((y) => [y, y + 0.16]);
  if (eave != null) bands.push([eave, eave + 0.42]);
  const pos = [], col = [], nor = [], uv = [], idx = [], washes = [];
  const c = new THREE.Color(), green = new THREE.Color(), salt = new THREE.Color(1.3, 1.24, 1.14);
  const onFace = (q, nx, nz, a0, a1, plane) => q.n[0] === nx && q.n[1] === nz && Math.abs((nx ? q.x : q.z) - plane) < 0.35
    && (nx ? q.z : q.x) > Math.min(a0, a1) - 0.6 && (nx ? q.z : q.x) < Math.max(a0, a1) + 0.6;
  /** The runs down one face (a: along the face, x on N / S faces, z on W / E; y: where a run leaves its source; stop:
   * where it ends), the fine columns they want, and a lookup of the runs near an `a`. */
  const runsOf = (nx, nz, a0, a1, plane, y1, footAt) => {
    const runs = [], fine = [], mine = sills.filter((q) => onFace(q, nx, nz, a0, a1, plane));
    for (const q of mine) {
      const ac = nx ? q.z : q.x, half = q.w / 2, h = (k) => hash01(q.x * 1.37 + q.y * 0.71 + k * 3.1, q.z * 0.93 - q.y * 1.3 + k * 1.7);
      for (const sg of [-1, 1]) { // the two ends: the long, dark runs
        const k = sg < 0 ? 0 : 1;
        runs.push({ a: ac + sg * (half - 0.05 - 0.06 * h(k)), y: q.y, w: 0.06 + 0.06 * h(k + 2), len: 1.1 + 2.4 * h(k + 4), k: 0.5 + 0.18 * h(k + 6) });
      }
      for (let j = 0, n = 2 + Math.floor(h(8) * 3); j < n; j++) // shorter runs between
        runs.push({ a: ac + (h(10 + j) - 0.5) * 1.7 * half, y: q.y, w: 0.04 + 0.06 * h(20 + j), len: 0.35 + 1.5 * h(30 + j) ** 1.5, k: 0.25 + 0.25 * h(40 + j) });
      runs.push({ a: ac, y: q.y, w: half * 0.8, len: 0.3, k: 0.3, smear: true }); // the dirt under the whole sill
      // lime leached out of the stone: under most sills one to three thin pale tongues of their own lengths
      if (h(50) < 0.72) for (let j = 0, n = 1 + Math.floor(h(54) * 2.6); j < n; j++)
        runs.push({ a: ac + (h(55 + j) - 0.5) * 1.5 * half, y: q.y - 0.01, w: 0.035 + 0.05 * h(60 + j), len: 0.3 + 0.8 * h(65 + j), k: -(0.45 + 0.35 * h(70 + j)) });
      for (let a = ac - half - 0.1; a <= ac + half + 0.1 + 1e-6; a += 0.24) fine.push(a);
    }
    for (const q of pipes) {
      if (!onFace(q, nx, nz, a0, a1, plane)) continue;
      const ac = nx ? q.z : q.x;
      for (let a = ac - 0.36; a <= ac + 0.36 + 1e-6; a += 0.18) fine.push(a);
    }
    const lo = Math.min(a0, a1), hi = Math.max(a0, a1), R = rng(seed * 131 + Math.round(plane * 7) + (nx ? 17 : 0) + (nz ? 29 : 0));
    if (eave != null && eave <= y1 + 1e-6) for (let a = lo + R() * 0.5; a < hi; a += 0.45 + 0.95 * R()) { // the cornice's drip
      const r3 = R();
      runs.push({ a, y: eave, w: 0.08 + 0.2 * R(), len: 0.3 + 3.8 * r3 * r3 * r3, k: 0.3 + 0.3 * R() });
    }
    for (const yl of ledges) for (let a = lo + R() * 0.8; a < hi; a += 0.7 + 1.6 * R()) // the string courses' shorter runs
      runs.push({ a, y: yl, w: 0.06 + 0.14 * R(), len: 0.2 + 1.3 * R() ** 2, k: 0.2 + 0.25 * R() });
    // each run stops on the first band top, window head or the foot below its head
    for (const r of runs) {
      let stop = footAt(r.a);
      for (const [, b1] of bands) if (b1 < r.y - 0.01 && b1 > stop) stop = b1;
      for (const q of mine) if (q.top != null && q.top < r.y - 0.01 && q.top > stop && Math.abs(r.a - (nx ? q.z : q.x)) < q.w / 2 + r.w) stop = q.top;
      r.stop = stop;
    }
    const kept = runs.filter((r) => r.y - r.stop > 0.06), cells = new Map(); // (bucketed by the metre along the face)
    for (const r of kept) for (let i = Math.floor(r.a - r.w * 2.2); i <= Math.floor(r.a + r.w * 2.2); i++) { if (!cells.has(i)) cells.set(i, []); cells.get(i).push(r); }
    return { runs: kept, fine, near: (a) => cells.get(Math.floor(a)) || [] };
  };
  const shade = (x, y, z, nx, nz, foot, near) => {
    const a = nx ? z : x, h = y - (typeof foot === 'function' ? foot(x, z) : foot);
    // broad patches of burn (a few metres: some bays a good deal darker or redder than the next) and a finer mottle
    const p = vn2(a * 0.21 + nx * 13.1, y * 0.24 + nz * 7.3, seed), p2 = vn2(a * 0.09 + 4.1, y * 0.11, seed + 11);
    let v = (0.74 + 0.46 * p) * (0.86 + 0.28 * vn2(a * 1.6, y * 1.8, seed + 1)) * (0.9 + 0.2 * p2);
    const red = 0.94 + 0.12 * vn2(a * 0.33 + 2.7, y * 0.29, seed + 12);
    if (top != null) v *= 1 - 0.3 * smooth01(top - 6, top, y) * (0.55 + 0.9 * vn2(a * 0.18, 2.2, seed + 2)); // soot
    if (eave != null && y <= eave + 1e-6) v *= 1 - 0.36 * Math.exp(-(eave - y) / 0.25); // the band under the cornice
    for (const yl of ledges) { const d = yl - y; if (d >= 0 && d < 0.6) v *= 1 - 0.22 * Math.exp(-d / 0.12); }
    for (const r of near(a)) { // the runs' broad shadow in the brick (their washes draw the crisp line over it)
      if (r.k <= 0 || y > r.y + 0.02 || y < r.stop) continue;
      const da = Math.abs(a - r.a);
      if (da > r.w * 2.2) continue;
      const across = r.smear ? smooth01(r.w * 1.25, r.w * 0.5, da) : Math.exp(-((da / r.w) ** 2));
      v *= 1 - 0.6 * r.k * across * Math.exp(-Math.max(0, r.y - y) / r.len) * (0.65 + 0.35 * vn2(a * 4.3, y * 1.1, seed + 7));
    }
    for (const q of pipes) { // a downpipe: a damp stripe down its line, a splash stain round its shoe
      if (q.n[0] !== nx || q.n[1] !== nz) continue;
      const da = Math.abs(a - (nx ? q.z : q.x));
      if (da > 1.2 || Math.abs((nx ? x - q.x : z - q.z)) > 0.35) continue;
      v *= 1 - 0.34 * Math.exp(-((da / 0.22) ** 2)) * (0.55 + 0.45 * vn2(y * 0.7, a, seed + 8));
      if (h < 1.2) v *= 1 - 0.45 * Math.exp(-((da / 0.6) ** 2)) * (1 - h / 1.2);
    }
    // rising damp: dark and greening at the foot, its top ragged; the salt it leaves along the tide line
    const dTop = dampH * (0.6 + 0.8 * vn2(a * 0.55, 1.7, seed + 4)), damp = 1 - smooth01(dTop * 0.3, dTop, h);
    v *= 1 - 0.5 * damp;
    c.setRGB(tint[0] * v * red, tint[1] * v, tint[2] * v * (2 - red));
    if (damp > 0) c.lerp(green.setRGB(0.36 * v * lift, 0.47 * v * lift, 0.33 * v * lift), 0.55 * damp * (0.4 + vn2(a * 1.3, 0.4, seed + 5)));
    const tide = Math.exp(-(((h - dTop) / 0.12) ** 2)) * smooth01(0.3, 0.75, vn2(a * 0.9, 3.1, seed + 6));
    if (tide > 0.01) c.lerp(salt, 0.45 * tide);
    return c;
  };
  /** A run's wash: a see-through strip 4 mm proud of the face, meandering and spreading as it falls, feathered at its
   * edges and fading out, blotchy along its length (the stair's lime runs); dark grime, or pale lime. */
  const LIME = [0.9, 0.88, 0.82], GRIME = [0.13, 0.115, 0.1];
  const wash = (r, nx, nz, plane, q) => {
    const L = Math.min(r.y - r.stop - 0.005, r.smear ? r.len * 1.4 : r.len * 2.2);
    if (L < 0.08) return;
    const n = Math.max(3, Math.min(14, Math.round(L / 0.2))), ph = q * 1.7 + r.a * 3.1, pale = r.k < 0;
    const a0 = pale ? 0.25 + 0.35 * Math.min(1, -r.k) : Math.min(0.78, 0.2 + 0.85 * r.k);
    const ACROSS = r.smear ? [[-1, 0], [-0.7, 0.8], [0, 1], [0.7, 0.8], [1, 0]] : r.w < 0.12 ? [[-1, 0], [0, 1], [1, 0]] : [[-1, 0], [-0.45, 0.75], [0, 1], [0.45, 0.75], [1, 0]];
    const P = [], C = [], m = ACROSS.length, out = 0.004;
    for (let j = 0; j <= n; j++) {
      const f = j / n, y = r.y - 0.004 - L * f;
      const cu = r.a + (r.smear ? 0 : 0.025 * Math.sin(ph + f * 4.3) + 0.01 * Math.sin(ph * 2.3 + f * 13));
      const wj = r.w * (r.smear ? 1 : (0.8 + 0.6 * f)) * (0.75 + 0.5 * vn2(r.a * 3 + f * 5, ph, 14));
      const aj = a0 * (1 - f) ** (r.smear ? 1.6 : 1.15) * (0.55 + 0.45 * vn2(r.a * 7, f * 9, 15)) * Math.min(1, f * 14 + 0.35);
      for (const [o2, sh] of ACROSS) {
        const aa = cu + o2 * wj * (1 + 0.25 * (vn2(r.a * 11 + o2, f * 17, 16) - 0.5));
        P.push(nx ? [plane + nx * out, y, aa] : [aa, y, plane + nz * out]);
        C.push([...(pale ? LIME : GRIME), aj * sh]);
      }
    }
    const ps = [], cl = [], uvs = [];
    const put = (i) => { ps.push(...P[i]); cl.push(...C[i]); uvs.push((P[i][0] + P[i][2]) * 0.5, P[i][1] * 0.5); };
    // (wound to face out of the wall: a → b along the face, then down; flipped to the face's normal)
    const e1 = [P[1][0] - P[0][0], P[1][2] - P[0][2]], flip = (nx ? -e1[1] * nx : e1[0] * nz) < 0;
    for (let j = 0; j < n; j++) for (let e = 0; e + 1 < m; e++) {
      const a = j * m + e, b = a + 1, c2 = a + m, d = c2 + 1;
      if (!flip) { put(a); put(c2); put(b); put(b); put(c2); put(d); } else { put(a); put(b); put(c2); put(b); put(d); put(c2); }
    }
    const gq = new THREE.BufferGeometry();
    gq.setAttribute('position', new THREE.Float32BufferAttribute(ps, 3));
    gq.setAttribute('color', new THREE.Float32BufferAttribute(cl, 4));
    gq.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    gq.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(ps.length).fill(0).map((_, i) => (i % 3 === 0 ? nx : i % 3 === 2 ? nz : 0)), 3));
    washes.push(gq);
  };
  for (const [x0, y0, z0, x1, y1, z1, skip = ''] of boxes) {
    // (o.foot a number, or a function (x, z) → y: the ground the wall stands in slopes — a ramp's retaining wall)
    const foot = o.foot ?? y0, fy = typeof foot === 'function' ? y0 : foot;
    // (each face a → b with its outward normal: (b − a) × up is outwards, so a row-major grid winds outwards)
    const faces = [['N', [x1, z0], [x0, z0], 0, -1, z0], ['E', [x1, z1], [x1, z0], 1, 0, x1], ['S', [x0, z1], [x1, z1], 0, 1, z1], ['W', [x0, z0], [x0, z1], -1, 0, x0]];
    const rows = new Set([y0, y1]);
    for (const f of [0.12, 0.25, 0.4, 0.58, 0.78, 1.0, 1.25, 1.55]) if (fy + f > y0 && fy + f < y1) rows.add(fy + f);
    for (let y = Math.max(y0, fy + 1.55) + dv; y < y1 - dv * 0.4; y += dv) rows.add(y);
    for (const y of o.rows || []) if (y > y0 + 0.03 && y < y1 - 0.03) rows.add(y);
    // (finer under the sills: the runs' heads; under the cornice: the drip band)
    for (const q of sills) for (const d of [0.1, 0.22, 0.4, 0.65, 1.0]) if (q.y - d > y0 + 0.03 && q.y - d < y1 - 0.03) rows.add(q.y - d);
    if (eave != null) for (const d of [0.12, 0.3, 0.55]) if (eave - d > y0 + 0.03 && eave - d < y1 - 0.03) rows.add(eave - d);
    const Rw = [...rows].sort((p, q) => p - q).filter((y, k, arr) => k === 0 || y - arr[k - 1] > 0.02);
    for (const [name, a, b, nx, nz, plane] of faces) {
      if (skip.includes(name)) continue;
      const aA = nx ? a[1] : a[0], aB = nx ? b[1] : b[0], L = Math.abs(aB - aA);
      const footAt = (aa) => Math.max(y0, typeof foot === 'function' ? foot(nx ? plane : aa, nx ? aa : plane) : foot);
      const { runs, fine, near } = runsOf(nx, nz, aA, aB, plane, y1, footAt);
      // the columns: every `du`, and the fine ones under the sills and by the pipes (as fractions of the face)
      const ts = new Set([0, 1]);
      for (let i = 1, nu = Math.max(1, Math.round(L / du)); i < nu; i++) ts.add(i / nu);
      for (const af of fine) { const t = (af - aA) / (aB - aA); if (t > 0.002 && t < 0.998) ts.add(t); }
      const T = [...ts].sort((p, q) => p - q).filter((t, k, arr) => k === 0 || (t - arr[k - 1]) * L > 0.03);
      const W = T.length, base = pos.length / 3;
      for (const y of Rw) for (const t of T) {
        const x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t;
        pos.push(x, y, z); nor.push(nx, 0, nz); uv.push((nx ? z : x) / tile, y / tile);
        const k = shade(x, y, z, nx, nz, foot, near); col.push(k.r, k.g, k.b);
      }
      for (let r = 0; r + 1 < Rw.length; r++) for (let i = 0; i + 1 < W; i++) { const p = base + r * W + i; idx.push(p, p + 1, p + W + 1, p, p + W + 1, p + W); }
      // the washes: only the runs on this box's face (clear of its ends)
      const lo = Math.min(aA, aB), hi = Math.max(aA, aB);
      runs.forEach((r, q) => { if (r.a - r.w > lo + 0.02 && r.a + r.w < hi - 0.02 && r.y <= y1 + 0.01) wash(r, nx, nz, plane, q); });
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  const m = mesh(geo, vcBrick()); m.name = 'e08:brick-facade';
  if (washes.length) { const wm = mesh(mergeGeometries(washes, false), limeWash(), false); wm.name = 'e08:brick-wash'; wm.renderOrder = 1; m.add(wm); }
  return m;
}

// ------------------------------------------------------------------------------------------ harbour pieces

/** A cast-iron bollard (y0 the coping's top). */
export function bollard(g, x, y0, z) {
  cyl(g, E08M.iron(), x, y0, z, 0.2, 0.5, 10, 0.17);
  cyl(g, E08M.iron(), x, y0 + 0.5, z, 0.24, 0.1, 10);
}

/** A quay coping along `points` (the water side to the right of a→b), a granite face down to `low`. */
export function quayEdge(points, { y0 = 0.05, low = -1.6, width = 0.7, bollards = 9 } = {}) {
  const g = new THREE.Group(); g.name = 'e08:quay';
  for (let i = 0; i + 1 < points.length; i++) {
    const [ax, az] = points[i], [bx2, bz2] = points[i + 1], L = Math.hypot(bx2 - ax, bz2 - az), rot = Math.atan2(bz2 - az, bx2 - ax);
    const c = Math.cos(rot), s = Math.sin(rot), nx = -s, nz = c; // (the right of a→b: +n)
    bx(g, E08M.granite(), (ax + bx2) / 2 + nx * (width / 2 - 0.3), low, (az + bz2) / 2 + nz * (width / 2 - 0.3), L, y0 - low + 0.12, width, rot, 1.6);
    if (bollards) for (let k = bollards / 2; k < L; k += bollards) bollard(g, ax + c * k + nx * 0.2, y0 + 0.12, az + s * k + nz * 0.2);
  }
  return consolidate(g);
}

/** A weatherboarded timber shed (w × d, h to the eaves) at (x, z) turned `rot`, a ridged tar-paper roof, its doors on
 * the +z (local) face. */
export function timberShed({ x, z, w, d, h, rot = 0, y0 = 0, doors = true, roofMat = E08M.tar() }) {
  const g = new THREE.Group(); g.name = 'e08:shed';
  bx(g, E08M.weather(), 0, y0, 0, w, h, d, 0, 1.8);
  bx(g, E08M.timber(), 0, y0, 0, w + 0.14, 0.35, d + 0.14, 0, 1.2);
  const roof = mesh(hipRoofGeo(w, d, Math.min(w, d) * 0.38, 0.3), roofMat); roof.position.y = y0 + h; g.add(roof);
  if (doors) {
    bx(g, E08M.timber(), 0, y0, d / 2 + 0.04, Math.min(w * 0.55, 3.2), h * 0.78, 0.08, 0, 1.2);
    beam(g, E08M.weather(), [-Math.min(w * 0.55, 3.2) / 2, y0 + 0.2, d / 2 + 0.1], [Math.min(w * 0.55, 3.2) / 2, y0 + h * 0.75, d / 2 + 0.1], 0.14, 0.05);
  }
  for (const u of [-w / 2 + 1.2, w / 2 - 1.2]) bx(g, E08M.glass(), u, y0 + h * 0.5, -d / 2 - 0.03, 0.8, 0.7, 0.04, 0, 1);
  const out = consolidate(g);
  out.position.set(x, 0, z); out.rotation.y = -rot;
  return out;
}

/** A heap of coal: a few overlapping irregular mounds (seeded). */
export function coalHeap(x, z, w, d, h, seed) {
  const g = new THREE.Group(); g.name = 'e08:coal';
  const R = rng(seed);
  for (let k = 0; k < 4; k++) {
    const m = mesh(boulderGeometry(w * (0.32 + R() * 0.12), h * (0.7 + R() * 0.3), d * (0.32 + R() * 0.12), Math.floor(R() * 1e9), 3), E08M.coal());
    m.position.set(x + (R() - 0.5) * w * 0.4, 0, z + (R() - 0.5) * d * 0.4); g.add(m);
  }
  return consolidate(g);
}

/**
 * The paint on the S-boat's works (review r3: her bridge, deckhouse and tubes were clean, even grey): a tiling canvas,
 * box-projected over the parts at 1.6 m a repeat — patches of fresher and older paint, grime and rust runs and dried
 * salt down the vertical faces, chips to the bare metal. A multiplier on the parts' vertex colours (its ground at 0.84,
 * the material lifting it back), so the salt can whiten.
 */
function sboatPaintTexture() {
  return canvasTexture('sboat-paint', 512, 512, (x, W, H, R) => {
    x.fillStyle = rgba(214, 214, 214); x.fillRect(0, 0, W, H);
    for (let k = 0; k < 30; k++) smudge(x, R() * W, R() * H, 20 + 70 * R(), R() < 0.55 ? [192, 192, 190] : [232, 232, 230], 0.35 + 0.3 * R());
    const run = (px, py, w0, len, col) => { streak(x, px, py, w0, len, col, R, { wrapW: W, wander: 0.8 }); if (py + len > H) streak(x, px, py - H, w0, len, col, R, { wrapW: W, wander: 0.8 }); };
    for (let k = 0; k < 70; k++) run(R() * W, R() * H, 1.5 + 4 * R(), 30 + 160 * R() ** 1.4, (a) => rgba(64, 64, 62, a * (0.18 + 0.25 * R())));
    for (let k = 0; k < 16; k++) { const px = R() * W, py = R() * H; x.fillStyle = rgba(96, 54, 28, 0.85); x.fillRect(px - 1.5, py - 1.5, 3, 3); run(px, py, 1.5 + 2 * R(), 25 + 90 * R(), (a) => rgba(138, 74, 36, a * 0.55)); }
    for (let k = 0; k < 22; k++) run(R() * W, R() * H, 2 + 4 * R(), 20 + 90 * R(), (a) => rgba(250, 250, 246, a * (0.35 + 0.25 * R())));
    for (let k = 0; k < 90; k++) { // chips to the metal: small dark flakes with a pale rim of lifted paint
      const px = R() * W, py = R() * H, r = 1 + 3.5 * R() ** 2;
      blob(x, px, py, r, R, { n: 5, rough: 0.6 }); x.fillStyle = rgba(70, 66, 60, 0.8); x.fill();
      x.strokeStyle = rgba(236, 236, 232, 0.4); x.lineWidth = 1; x.stroke();
    }
    grain(x, W, H, R, { amp: 8, blot: 0.06, scale: 24 });
  });
}
/** The S-boat's paint (vertex colours: the light grey hull and works, the black boot-top, the antifouling, the grime). */
const sbPaint = () => memo('sbPaint', () => {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.18, name: 'e08:sboat_paint' });
  const t = sboatPaintTexture();
  if (t) { m.map = t; m.color.setScalar(1 / 0.84); }
  return m;
});
/** Box-projected UVs (`tile` m a repeat) on a baked mesh from its own faces' normals: the paint canvas over the parts. */
function boxProjectUV(geo, tile = 1.6) {
  const P = geo.attributes.position, N = geo.attributes.normal, uv = new Float32Array(P.count * 2);
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i), ax = Math.abs(N.getX(i)), ay = Math.abs(N.getY(i)), az = Math.abs(N.getZ(i));
    const [u, v] = ay >= ax && ay >= az ? [x, z] : ax >= az ? [z, y] : [x, y];
    uv[i * 2] = u / tile; uv[i * 2 + 1] = v / tile;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}
/** Her deck: planking painted deck grey (the planks run fore and aft). */
const sbDeck = () => memo('sbDeck', () => paintedMaterial('planks', 0x6a7075));
/** The hull sides' painted canvas spans y SB_V0 → SB_V1 (u: along the hull, the transom at 0). */
const SB_V0 = -1.25, SB_V1 = 1.85;
/**
 * The S-boat's hull sides (review r3: "a smooth, clean grey hull"; 2048 × 256 px over the hull's length × 3.1 m): the
 * strakes of her planking under the paint (seams every 0.18-0.24 m following the sheer, butts staggered), the sheer
 * strake's darker band under the deck edge, patches of fresher paint, the rub marks where the fenders and the quay
 * work at her amidships, salt dried white down from the scuppers, rust weeping from the hawse and the fittings, soot
 * round the exhaust ports at her quarters, and a pale scum line over the boot-top. A multiplier on the vertex colours
 * (its ground at 0.82, so the salt can lighten; the material lifts it back).
 */
function sboatHullTexture(len, deckY, sheerAt) {
  return canvasTexture(`sboat-hull-${len}-${deckY}`, 2048, 256, (x, W, H, R) => {
    const ppu = W / len, ppv = H / (SB_V1 - SB_V0), row = (y) => H - (y - SB_V0) * ppv, ysAt = (px) => sheerAt(px / W);
    x.fillStyle = rgba(209, 209, 209); x.fillRect(0, 0, W, H);
    for (let k = 0; k < 46; k++) { // patches of paint touched up, a shade apart
      const px = R() * W, py = row(0.25 + R() * (deckY + 0.1));
      smudge(x, px, py, (0.4 + 1.8 * R()) * ppu, R() < 0.5 ? [186, 186, 186] : [226, 226, 226], 0.3 + 0.25 * R(), { sy: 0.45 });
    }
    // the strakes: each seam a little wavy, following the sheer up to the bow; butts staggered 3-5 m apart
    const seams = []; for (let y = 0.18; y < deckY - 0.08; y += 0.18 + 0.06 * R()) seams.push(y);
    const seamY = (y0, px) => y0 + (ysAt(px) - deckY) * Math.max(0, (y0 - 0.16) / (deckY - 0.16));
    seams.forEach((y0, k) => {
      for (let px = 0; px < W; px += 3) {
        const r0 = row(seamY(y0, px)) + Math.sin(px * 0.0041 + k * 1.7) * 0.7;
        x.fillStyle = rgba(96, 96, 96, 0.55); x.fillRect(px, r0 - 0.6, 3, 1.3);
        x.fillStyle = rgba(244, 244, 244, 0.3); x.fillRect(px, r0 + 0.9, 3, 1);
      }
      if (k + 1 < seams.length) for (let u = (k % 2 ? 1.7 : 0.2) + R(); u < len; u += 3 + 2 * R()) {
        const px = u * ppu, a = row(seamY(seams[k + 1], px)), b = row(seamY(y0, px));
        x.fillStyle = rgba(96, 96, 96, 0.5); x.fillRect(px, a, 1.3, b - a);
      }
    });
    // the sheer strake: a darker, worn band under the deck edge, the toe rail's drip in it
    for (let px = 0; px < W; px += 2) {
      const top = row(ysAt(px) + 0.02), bot = row(ysAt(px) - 0.2 - 0.05 * Math.sin(px * 0.013));
      const g = x.createLinearGradient(0, top, 0, bot);
      g.addColorStop(0, rgba(88, 90, 92, 0.75)); g.addColorStop(0.6, rgba(110, 112, 114, 0.45)); g.addColorStop(1, rgba(130, 130, 130, 0));
      x.fillStyle = g; x.fillRect(px, top, 2, bot - top);
    }
    // the fenders' and the quay's rub marks amidships: smeared scuffs, dark and bare
    for (let k = 0; k < 26; k++) {
      const px = (0.3 + 0.42 * R()) * W, py = row(0.55 + 0.6 * R());
      x.save(); x.translate(px, py); x.rotate((R() - 0.5) * 0.25);
      x.fillStyle = R() < 0.6 ? rgba(70, 70, 70, 0.35 + 0.3 * R()) : rgba(238, 236, 230, 0.35);
      x.fillRect(-(0.4 + 1.2 * R()) * ppu, -2 - 3 * R(), (0.8 + 2.4 * R()) * ppu, 3 + 5 * R()); x.restore();
    }
    // salt dried down from the scuppers (every 1.5-3 m), white and streaky, some long
    for (let u = 1.2 + R(); u < len - 2; u += 1.5 + 1.5 * R()) {
      const px = u * ppu;
      for (let j = 0, n = 2 + Math.floor(3 * R()); j < n; j++)
        streak(x, px + (R() - 0.5) * 10, row(ysAt(px) - 0.15), 2 + 4 * R(), (0.35 + 1.1 * R() ** 1.5) * ppv, (a) => rgba(250, 250, 246, a * (0.45 + 0.3 * R())), R, { wander: 1.2 });
    }
    // rust weeping from the hawse forward and from the chain plates and stanchion feet along her side
    for (const [t, n, k] of [[0.9, 5, 0.85], [0.86, 3, 0.6], [0.5, 2, 0.5], [0.22, 2, 0.5], [0.08, 3, 0.55]]) {
      const px = t * W;
      for (let j = 0; j < n; j++) {
        const sx = px + (R() - 0.5) * 30, sy = row(ysAt(sx) - 0.12 - 0.25 * R());
        x.fillStyle = rgba(92, 52, 28, 0.8); x.fillRect(sx - 2, sy - 2, 4, 4);
        streak(x, sx, sy, 2 + 3 * R(), (0.5 + 1.2 * R()) * ppv, (a) => rgba(132, 70, 34, a * k), R, { wander: 0.9 });
      }
    }
    // the exhaust ports at her quarters: dark ovals, soot fanned aft and up round them
    for (const t of [0.035, 0.07]) {
      const px = t * W, py = row(0.42);
      for (let j = 0; j < 9; j++) smudge(x, px - j * 5 - 8 * R(), py - j * 1.5, (0.25 + 0.06 * j) * ppu, [28, 27, 26], 0.22);
      blob(x, px, py, 0.13 * ppu, R, { sy: 0.7, rough: 0.2 }); x.fillStyle = rgba(18, 17, 16, 0.95); x.fill();
    }
    // the waterline: a pale scum line over the boot-top, a wet dark band under it
    for (let px = 0; px < W; px += 2) {
      const y = 0.17 + 0.025 * Math.sin(px * 0.021) + 0.015 * Math.sin(px * 0.073);
      x.fillStyle = rgba(232, 236, 222, 0.45 + 0.2 * Math.sin(px * 0.011)); x.fillRect(px, row(y + 0.025), 2, 0.025 * ppv);
      x.fillStyle = rgba(120, 124, 116, 0.35); x.fillRect(px, row(y), 2, 0.06 * ppv);
    }
    grain(x, W, H, R, { amp: 7, blot: 0.05, scale: 48 });
  }, { repeat: false });
}
const sbHull = (len, deckY, sheerAt) => memo(`sbHull${len}`, () => {
  const m = sbPaint().clone(); m.name = 'e08:sboat_hull';
  const t = sboatHullTexture(len, deckY, sheerAt);
  if (t) { m.map = t; m.color.setScalar(1.0 / 0.82); }
  return m;
});

/**
 * The S-boat (a Kriegsmarine motor torpedo boat of the war's last year, our own simplified model): a round-bilged hull
 * with a gentle sheer forward, a flared bow with its knuckle, a broad transom with rounded quarters; the black boot-top
 * at the waterline over a dark antifouling; a grey-painted plank deck inside a low toe rail with guardrails on
 * stanchions; the two torpedo tubes faired into the forecastle with a 20 mm in its tub between them; the armoured
 * "skull cap" bridge (vision slits, its hatch open) before a chamfered deckhouse with portholes and the pole mast; the
 * engine room's hatch and cowl ventilators aft, a shielded 20 mm on its platform, Carley floats, the depth-charge rails
 * and smoke canisters at the stern. The deck watch (sb1) stands on the open deck just before the bridge, the skipper
 * (sk1) just abaft the deckhouse. Local frame: the bow towards +x, the waterline at y 0, the main deck at `deckY`
 * (where the crew stand) from the stern to the bridge. A handful of meshes (one per material).
 */
export function schnellboot({ len = 34, beam: B = 5.2, deckY = 1.3 } = {}) {
  const g = new THREE.Group(); g.name = 'e08:sboat';
  const half = len / 2, HB = B / 2;
  const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const hsh = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
  const GREY = new THREE.Color(0x8b9197), GREY2 = new THREE.Color(0x7b8187), DARKG = new THREE.Color(0x50565b), BOOT = new THREE.Color(0x151617);
  const AF = new THREE.Color(0x221815), RUST = new THREE.Color(0x5e4537), STEEL = new THREE.Color(0x2c3034), SLIT = new THREE.Color(0x0c0d0e);
  const MURK = new THREE.Color(0x0a1112), BOOT_SUB = BOOT.clone().lerp(MURK, 0.5), AF_SUB = AF.clone().lerp(MURK, 0.75); // (under the water)
  // the hull's lines at t (0 the transom → 1 the stem): deck edge half-width, sheer, knuckle, waterline, keel
  const lines = (t) => {
    // (the transom three-quarters of the beam, its quarters rounded off in plan over the last 2.4 m; the bow fine)
    const wd = t <= 0.62 ? HB * (0.75 + 0.25 * Math.sqrt(1 - (1 - Math.min(1, t / 0.07)) ** 2)) : Math.max(0.06, HB * Math.cos(((t - 0.62) / 0.38) * Math.PI / 2) ** 0.75);
    const ys = deckY + 0.35 * Math.max(0, (t - 0.68) / 0.32) ** 1.6;
    const wk = wd * (0.995 - 0.12 * sm(0.62, 0.95, t)), ww = Math.max(0.04, wd * (0.955 - 0.3 * sm(0.68, 1, t)));
    const kd = -1.12 + 0.18 * (1 - sm(0, 0.25, t)) + 0.85 * sm(0.84, 1, t);
    return { wd, ys, wk, ww, wb: ww * (0.8 - 0.25 * sm(0.75, 1, t)), kd };
  };
  const ts = [0, 0.006, 0.015, 0.027, 0.045, 0.07, 0.1, 0.14, 0.22, 0.3, 0.38, 0.46, 0.54, 0.62, 0.68, 0.73, 0.78, 0.82, 0.86, 0.9, 0.93, 0.955, 0.975, 0.99, 1];
  const stations = [];
  for (const t of ts.slice().reverse()) { // (nose to tail, as loftRings winds)
    const L = lines(t), k = Math.round(t * 200), mott = (j) => 0.92 + 0.12 * hsh(k, j);
    // a rust weep under the hawse forward and below the scuppers aft (a few stations), the grime of the side
    const weep = (t > 0.86 && t < 0.93) || (t > 0.2 && t < 0.24) || (t > 0.5 && t < 0.56) ? 0.35 : 0;
    const side = (j) => GREY.clone().lerp(RUST, weep * (j === 5 ? 1 : 0.4)).multiplyScalar(mott(j));
    const pts = [
      [0, L.ys - 0.05, DARKG], [L.wd - 0.06, L.ys - 0.05, DARKG], [L.wd - 0.06, L.ys + 0.09, GREY2], [L.wd, L.ys + 0.09, GREY2],
      // (the boot-top straddles the water: the Noor stands at y −0.1 here, the black band from +0.14 to −0.34 — the
      // grey above it, the antifouling below it out of sight under the water; review r2: it ran 0.25 to −0.1, wholly
      // above the water, and the antifouling read through the shallow film as a pale band. The quay lamps light the
      // hull's underwater skin as if it stood in air — the water drawn over it is only a few centimetres of path at
      // the waterline — so its paint fades into the harbour's murk below the boot-top: the film shows dark water)
      [L.wd, L.ys, side(4)], [L.wk, L.ys - 0.55, side(5)], [L.ww, 0.16, side(6).lerp(DARKG, 0.25)],
      [L.ww * 0.999, 0.14, BOOT], [L.ww * 0.993, -0.34, BOOT_SUB], [L.ww * 0.99, -0.36, AF_SUB], [L.wb, -0.6, MURK], [0.3 * Math.min(1, L.ww), L.kd * 0.95, MURK],
    ];
    const ring = [...pts, [0, L.kd, MURK], ...pts.slice(1).reverse().map(([x, y, c]) => [-x, y, c])];
    stations.push({ z: -half + t * len, ring });
  }
  // the transom's and the stem's caps: the toe rail's end on each side (its notch has no place in a fan round the ring's
  // centre: the fan folded over itself there, coplanar triangles fighting on the transom), and the hull below the deck
  // line strip by strip from side to side, each strip's corners on the ring — the grey, the boot-top and the antifouling
  // run straight across the transom as they do round the sides
  const capTris = (ring) => {
    const n = ring.length, K = n / 2, mir = ([x, y, c]) => [-x, y, c], tris = [];
    const [, p1, p2, p3, p4, p5] = ring;
    const f = (p4[1] - p1[1]) / (p4[1] - p5[1]); // (where the topsides cross the deck line, between ring points 4 and 5)
    const q0 = [p4[0] + (p5[0] - p4[0]) * f, p1[1], p4[2].clone().lerp(p5[2], f)];
    const rail = [p1, p2, p3, p4, q0];
    for (let k = 1; k + 1 < rail.length; k++) tris.push([rail[0], rail[k], rail[k + 1]], [mir(rail[0]), mir(rail[k + 1]), mir(rail[k])]);
    const side = [q0, ...ring.slice(5, K)], keel = ring[K];
    if (side.every((p, k) => k === 0 || p[1] <= side[k - 1][1]) && keel[1] <= side[side.length - 1][1]) {
      for (let k = 0; k + 1 < side.length; k++) { const a = side[k], b = side[k + 1]; tris.push([a, b, mir(b)], [a, mir(b), mir(a)]); }
      tris.push([side[side.length - 1], keel, mir(side[side.length - 1])]);
    } else {
      // (the stem, whose forefoot rises above the bilge: no strips there — a fan round the body's centre, the toe rail's
      // notch left out, goes round it in order)
      const body = [ring[0], q0, ...ring.slice(5, n - 4), mir(q0)], cy = body.reduce((m, p) => m + p[1], 0) / body.length;
      for (let k = 0; k < body.length; k++) tris.push([[0, cy, ring[0][2]], body[k], body[(k + 1) % body.length]]);
    }
    return tris;
  };
  const hull = loftRings(stations, null, capTris); hull.rotateY(Math.PI / 2);
  { // its painted canvas: along the hull (the transom at u 0) and up it
    const Pp = hull.attributes.position, uvA = new Float32Array(Pp.count * 2);
    for (let i = 0; i < Pp.count; i++) { uvA[i * 2] = (Pp.getX(i) + half) / len; uvA[i * 2 + 1] = (Pp.getY(i) - SB_V0) / (SB_V1 - SB_V0); }
    hull.setAttribute('uv', new THREE.BufferAttribute(uvA, 2));
  }
  const hullMesh = mesh(hull, sbHull(len, deckY, (t) => lines(Math.min(1, Math.max(0, t))).ys)); hullMesh.name = 'e08:sboat-hull';
  g.add(hullMesh);
  // the deck: planks fore and aft inside the toe rail, a little camber
  {
    const pos = [], uv = [], idx = [], NA = 6;
    for (const t of ts) {
      const L = lines(t), x = -half + t * len, hw = Math.max(0.01, L.wd - 0.06);
      for (let i = 0; i <= NA; i++) { const v = -1 + (2 * i) / NA, z = v * hw; pos.push(x, L.ys + 0.06 * (1 - v * v), z); uv.push(z / 1.5, x / 1.5); }
    }
    for (let k = 0; k + 1 < ts.length; k++) for (let i = 0; i < NA; i++) { const a = k * (NA + 1) + i, b = a + NA + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx); geo.computeVertexNormals();
    g.add(mesh(geo, sbDeck()));
  }
  // (the deck's top at (x, z): its sheer and camber, as the deck mesh above; `base`: a part's foot over a footprint
  // reaching |z| = zr, sunk 2.5 cm into the planks at its lowest corner — nothing stands on air)
  const deckTop = (x, z) => { const L = lines((x + half) / len), hw = Math.max(0.01, L.wd - 0.06), v = Math.min(1, Math.abs(z) / hw); return L.ys + 0.06 * (1 - v * v); };
  const base = (x, zr) => deckTop(x, zr) - 0.025;
  const P = (geo, c = GREY) => mesh(paintAll(geo, c), sbPaint()), D = (geo) => mesh(geo, E08M.navyDark());
  const put = (m, x, y, z, rx = 0, ry = 0, rz = 0) => { m.position.set(x, y, z); m.rotation.set(rx, ry, rz); g.add(m); return m; };
  // a cylinder (radius r, length h) along the line a → b, at its middle (a part on a slant: a tube, a barrel)
  const along = (geo, mat, a, b) => {
    const m = mesh(geo.rotateX(Math.PI / 2), mat);
    m.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2); m.lookAt(b[0], b[1], b[2]); g.add(m); return m;
  };
  // the deckhouse: chamfered, portholes along its sides, a door at its after end
  const DH0 = -2.3, DH1 = 0.8;
  {
    const y0 = Math.min(base(DH0, 1.15), base(DH1, 1.15));
    const sh = new THREE.Shape([[-1.15, 0], [1.15, 0], [1.15, 0.87], [0.95, 1.04], [-0.95, 1.04], [-1.15, 0.87]].map(([u, v]) => new THREE.Vector2(u, v)));
    const geo = new THREE.ExtrudeGeometry(sh, { depth: DH1 - DH0, bevelEnabled: false }); geo.rotateY(Math.PI / 2);
    put(P(geo, GREY2), DH0, y0, 0);
    // portholes: the glass a hair proud of the side, a brass-dark rim round it and a rain eyebrow over it
    for (const sg of [-1, 1]) for (const x of [-1.8, -1.0, -0.2]) {
      put(P(new THREE.CircleGeometry(0.11, 14), SLIT), x, y0 + 0.62, sg * 1.155, 0, sg > 0 ? 0 : Math.PI, 0);
      put(P(new THREE.TorusGeometry(0.125, 0.022, 5, 16), DARKG), x, y0 + 0.62, sg * 1.16, 0, sg > 0 ? 0 : Math.PI, 0);
      put(P(new THREE.TorusGeometry(0.19, 0.016, 4, 10, Math.PI), GREY), x, y0 + 0.64, sg * 1.165, 0, sg > 0 ? 0 : Math.PI, 0);
    }
    // the door aft: its leaf sunk in a frame, hinges, a dog handle, a coaming under it
    const dx = DH0 - 0.01;
    put(P(new THREE.BoxGeometry(0.04, 0.84, 0.6), DARKG), dx - 0.01, y0 + 0.5, 0);
    for (const sg of [-1, 1]) put(D(new THREE.BoxGeometry(0.05, 0.94, 0.05)), dx - 0.035, y0 + 0.5, sg * 0.33);
    put(D(new THREE.BoxGeometry(0.05, 0.05, 0.71)), dx - 0.035, y0 + 0.995, 0);
    put(D(new THREE.BoxGeometry(0.1, 0.12, 0.74)), dx - 0.05, y0 + 0.06, 0);
    for (const yy of [0.25, 0.78]) put(D(new THREE.BoxGeometry(0.035, 0.07, 0.09)), dx - 0.05, y0 + yy, -0.28);
    put(D(new THREE.BoxGeometry(0.04, 0.03, 0.16)), dx - 0.06, y0 + 0.52, 0.18, 0.5, 0, 0);
  }
  const ROOF = Math.min(base(DH0, 1.15), base(DH1, 1.15)) + 1.04;
  { // on the deckhouse roof: grab rails along its edges, a signal lamp on its pedestal, a raft lashed down, a vent
    for (const sg of [-1, 1]) {
      const posts = [DH0 + 0.25, (DH0 + DH1) / 2, DH1 - 0.25];
      for (const x of posts) put(D(new THREE.CylinderGeometry(0.018, 0.018, 0.16, 5)), x, ROOF + 0.06, sg * 0.82);
      beam(g, E08M.navyDark(), [posts[0], ROOF + 0.13, sg * 0.82], [posts[2], ROOF + 0.13, sg * 0.82], 0.025);
    }
    put(D(new THREE.CylinderGeometry(0.07, 0.11, 0.3, 8)), DH0 + 0.55, ROOF + 0.13, -0.35);
    const lamp = put(P(new THREE.CylinderGeometry(0.17, 0.15, 0.34, 14), GREY2), DH0 + 0.55, ROOF + 0.45, -0.35, 0, 0, Math.PI / 2);
    void lamp;
    put(P(new THREE.CircleGeometry(0.14, 14), SLIT), DH0 + 0.725, ROOF + 0.45, -0.35, 0, Math.PI / 2, 0);
    const raft = new THREE.CapsuleGeometry(0.2, 1.1, 4, 10); raft.rotateZ(Math.PI / 2);
    put(P(raft, new THREE.Color(0x6e6a55)), DH0 + 1.45, ROOF + 0.19, 0.35);
    for (const dx of [-0.35, 0.35]) put(D(new THREE.TorusGeometry(0.21, 0.014, 4, 12)), DH0 + 1.45 + dx, ROOF + 0.19, 0.35, 0, Math.PI / 2, 0);
    put(P(new THREE.CylinderGeometry(0.06, 0.06, 0.22, 8), GREY), DH1 - 0.45, ROOF + 0.1, -0.55);
    put(P(new THREE.CylinderGeometry(0.16, 0.12, 0.08, 10), GREY), DH1 - 0.45, ROOF + 0.25, -0.55);
  }
  // the armoured bridge: a low oval wall and its dome, vision slits round the front, the hatch open on top
  const BX = 1.75;
  {
    const y0 = base(BX, 1.3);
    const wall = new THREE.CylinderGeometry(1.25, 1.3, 0.8, 24); wall.scale(1.12, 1, 1);
    put(P(wall), BX, y0 + 0.4, 0);
    const dome = new THREE.SphereGeometry(1.25, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2); dome.scale(1.12, 0.52, 1);
    put(P(dome), BX, y0 + 0.8, 0);
    for (let k = -3; k <= 3; k++) { // the slits on the wall's forward half
      const a = (k * Math.PI) / 9;
      put(P(new THREE.BoxGeometry(0.06, 0.07, 0.34), SLIT), BX + 1.12 * 1.272 * Math.cos(a), y0 + 0.62, 1.272 * Math.sin(a), 0, -a, 0);
    }
    put(P(new THREE.CylinderGeometry(0.36, 0.36, 0.08, 16), SLIT), BX + 0.15, y0 + 1.47, 0); // the open hatch
    put(P(new THREE.CylinderGeometry(0.38, 0.38, 0.04, 16), DARKG), BX - 0.42, y0 + 1.48, 0, 0, 0, 1.2); // its lid, thrown back
    // the wall's top rim, a handrail round the dome on its posts, the binocular post on the dome's crown
    const rim = new THREE.TorusGeometry(1.275, 0.035, 5, 36); rim.rotateX(Math.PI / 2); rim.scale(1.12, 1, 1);
    put(P(rim, GREY2), BX, y0 + 0.8, 0);
    const rail = new THREE.TorusGeometry(0.98, 0.018, 4, 30, Math.PI * 1.4); rail.rotateX(Math.PI / 2); rail.rotateY(Math.PI * 0.3); rail.scale(1.12, 1, 1);
    put(D(rail), BX, y0 + 1.36, 0);
    // (the rail's arc runs from -0.3π to 1.1π round the dome after its turn: its posts on it)
    for (let k = 0; k < 5; k++) { const a = -Math.PI * 0.3 + (k / 4) * Math.PI * 1.4; put(D(new THREE.CylinderGeometry(0.014, 0.014, 0.16, 4)), BX + 0.98 * 1.12 * Math.cos(a), y0 + 1.28, 0.98 * Math.sin(a)); }
    put(D(new THREE.CylinderGeometry(0.035, 0.035, 0.35, 6)), BX + 0.55, y0 + 1.42, 0.3);
    put(D(new THREE.BoxGeometry(0.12, 0.08, 0.26)), BX + 0.55, y0 + 1.62, 0.3);
  }
  // the mast through the deckhouse roof: a pole, its yard, the masthead lamp
  cyl(g, E08M.navyDark(), -0.35, ROOF - 0.03, 0, 0.07, 5.0, 6, 0.045);
  beam(g, E08M.navyDark(), [-0.35, ROOF + 3.6, -1.0], [-0.35, ROOF + 3.6, 1.0], 0.05);
  cyl(g, E08M.lampOff(), -0.35, ROOF + 4.97, 0, 0.07, 0.16, 8);
  // the forecastle: the two tubes faired into it (their muzzle doors shut), the 20 mm in its tub between them
  {
    const x0 = 5.8, x1 = 13.2;
    for (const sg of [-1, 1]) {
      const a = [x0, base(x0, 1.28 + 0.31) + 0.31, sg * 1.28], b = [x1, base(x1, 0.98 + 0.31) + 0.31, sg * 0.98];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), d = [(b[0] - a[0]) / L, (b[1] - a[1]) / L, (b[2] - a[2]) / L];
      along(paintAll(new THREE.CylinderGeometry(0.31, 0.31, L, 16), GREY), sbPaint(), a, b);
      const at = (f, off = 0) => a.map((v, i) => v + d[i] * (L * f + off));
      // the muzzle cap: a domed door 1 cm proud of the tube's end on its hinge (outboard), the clamp lever across it
      along(paintAll(new THREE.CylinderGeometry(0.315, 0.315, 0.05, 16), DARKG), sbPaint(), at(1, 0.01), at(1, 0.06));
      const dome = new THREE.SphereGeometry(0.3, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2); dome.scale(1, 0.32, 1);
      along(paintAll(dome, GREY2), sbPaint(), at(1, 0.055), at(1, 0.065));
      const hg = at(1, 0.02); put(D(new THREE.BoxGeometry(0.12, 0.14, 0.08)), hg[0], hg[1], hg[2] + sg * 0.33);
      const lv = at(1, 0.12); put(D(new THREE.BoxGeometry(0.04, 0.04, 0.5)), lv[0], lv[1] + 0.02, lv[2]);
      // the bands round it and the saddles it lies in
      for (const f of [0.12, 0.45, 0.8]) along(paintAll(new THREE.CylinderGeometry(0.33, 0.33, 0.07, 16), GREY2), sbPaint(), at(f, -0.035), at(f, 0.035));
      for (const f of [0.25, 0.68]) { const c = at(f); put(P(new THREE.BoxGeometry(0.22, c[1] - base(c[0], Math.abs(c[2]) + 0.3) + 0.02, 0.62), DARKG), c[0], (c[1] + base(c[0], Math.abs(c[2]) + 0.3)) / 2 - 0.12, c[2]); }
      along(new THREE.CylinderGeometry(0.34, 0.34, 0.36, 14), E08M.navyDark(), a.map((v, i) => v - d[i] * 0.28), a.map((v, i) => v + d[i] * 0.08)); // the breech
    }
    const sh = new THREE.Shape([[-0.95, 0], [0.95, 0], [0.7, 0.62], [-0.7, 0.62]].map(([u, v]) => new THREE.Vector2(u, v)));
    const fair = new THREE.ExtrudeGeometry(sh, { depth: x1 - x0 - 0.6, bevelEnabled: false }); fair.rotateY(Math.PI / 2);
    const fy0 = base(x0, 0.95), fy1 = base(x1 - 0.6, 0.95);
    put(P(fair, GREY2), x0, fy0, 0, 0, 0, Math.atan2(fy1 - fy0, x1 - 0.6 - x0));
    const tx = 10.6, ty = fy0 + ((fy1 - fy0) * (tx - x0)) / (x1 - 0.6 - x0) + 0.6;
    put(P(new THREE.CylinderGeometry(0.62, 0.62, 0.42, 18), GREY), tx, ty + 0.19, 0); // the tub
    put(P(new THREE.CylinderGeometry(0.55, 0.55, 0.03, 18), SLIT), tx, ty + 0.415, 0); // its well, dark
    put(D(new THREE.CylinderGeometry(0.08, 0.1, 0.5, 8)), tx, ty + 0.55, 0);
    put(D(new THREE.CylinderGeometry(0.03, 0.03, 1.4, 6)), tx + 0.6, ty + 0.86, 0, 0, 0, Math.PI / 2 + 0.2); // the barrel, up and ahead
  }
  // abaft the deckhouse: the engine room hatch, four cowl ventilators, the shielded 20 mm on its platform
  put(P(new THREE.BoxGeometry(1.5, 0.32, 1.1), GREY2), -9.3, base(-9.3, 0.55) + 0.16, 0);
  // (each cowl: its pipe up from a deck collar, bent forward in an elbow to a flared bell, dark inside)
  for (const [x, z, face] of [[-8.0, 1.15, 1], [-8.0, -1.15, 1], [-10.6, 1.15, -1], [-10.6, -1.15, -1]]) {
    const y0 = base(x, Math.abs(z) + 0.16), h = 0.42, Rb = 0.16, rp = 0.1;
    put(P(new THREE.CylinderGeometry(0.16, 0.17, 0.06, 12), GREY2), x, y0 + 0.03, z);
    put(P(new THREE.CylinderGeometry(rp, rp, h, 12), GREY), x, y0 + h / 2, z);
    const elbow = new THREE.TorusGeometry(Rb, rp, 8, 8, Math.PI / 2); elbow.rotateZ(Math.PI / 2);
    if (face < 0) elbow.rotateY(Math.PI);
    put(P(elbow, GREY), x + face * Rb, y0 + h, z);
    const bell = new THREE.CylinderGeometry(0.19, rp, 0.2, 14, 1, true); bell.rotateZ(-face * Math.PI / 2);
    put(P(bell, GREY), x + face * (Rb + 0.1), y0 + h + Rb, z);
    put(P(new THREE.CircleGeometry(0.17, 14), SLIT), x + face * (Rb + 0.17), y0 + h + Rb, z, 0, face * Math.PI / 2, 0);
  }
  { // the 20 mm aft on its raised platform: a pedestal, the cradle and its barrel (a flash hider at the muzzle) trained
    // aft and up, the drum magazine, the shoulder rests and sight; a curved shield before it; a rail round the platform
    const gx = -5.6, y0 = base(gx, 0.9);
    put(P(new THREE.CylinderGeometry(0.85, 0.9, 0.22, 24), GREY2), gx, y0 + 0.11, 0);
    put(P(new THREE.TorusGeometry(0.86, 0.025, 4, 28), DARKG), gx, y0 + 0.225, 0, Math.PI / 2, 0, 0);
    put(D(new THREE.CylinderGeometry(0.11, 0.17, 0.55, 12)), gx, y0 + 0.5, 0);
    put(D(new THREE.CylinderGeometry(0.16, 0.16, 0.08, 12)), gx, y0 + 0.8, 0);
    put(D(new THREE.BoxGeometry(0.56, 0.2, 0.22)), gx - 0.05, y0 + 0.94, 0, 0, 0, 0.12);
    const bar = (x0, y, len2, r) => { const m = put(D(new THREE.CylinderGeometry(r, r, len2, 8)), x0, y, 0, 0, 0, Math.PI / 2 - 0.12); return m; };
    bar(gx - 0.75, y0 + 1.04, 1.1, 0.032);
    bar(gx - 1.36, y0 + 1.115, 0.16, 0.05); // the flash hider
    put(D(new THREE.CylinderGeometry(0.13, 0.13, 0.12, 14)), gx - 0.1, y0 + 1.12, -0.17, Math.PI / 2, 0, 0); // the drum
    for (const sg of [-1, 1]) put(D(new THREE.BoxGeometry(0.06, 0.16, 0.1)), gx + 0.3, y0 + 1.02, sg * 0.2); // the shoulder rests
    put(D(new THREE.BoxGeometry(0.05, 0.14, 0.04)), gx - 0.25, y0 + 1.12, 0.12); // the sight
    { // the shield: a curved plate (an annular arc 2 cm thick) on the muzzle's side, its slot for the barrel
      const sh = new THREE.Shape(), ro = 0.58, ri = 0.56, a0 = Math.PI - 0.75, a1 = Math.PI + 0.75;
      sh.absarc(0, 0, ro, a0, a1, false); sh.absarc(0, 0, ri, a1, a0, true);
      const plate = new THREE.ExtrudeGeometry(sh, { depth: 0.62, bevelEnabled: false, curveSegments: 18 });
      plate.rotateX(-Math.PI / 2); // (the arc in the deck's plane, the plate standing 0.62 high)
      put(P(plate, GREY), gx - 0.05, y0 + 0.62, 0);
    }
    // ready-use lockers by the platform
    for (const sg of [-1, 1]) put(P(new THREE.BoxGeometry(0.5, 0.36, 0.3), DARKG), gx + 1.15, base(gx + 1.15, 1.5) + 0.18, sg * 1.2);
  }
  // Carley floats, the depth-charge rails and their charges, the smoke canisters at the stern
  for (const sg of [-1, 1]) {
    // a Carley float: its painted ring, the slatted floor slung inside it, the grab line round it in bights
    const fy = base(-12.1, 1.35 + 0.47) + 0.09;
    const f = new THREE.TorusGeometry(0.5, 0.09, 6, 18); f.rotateX(Math.PI / 2); f.scale(1.25, 1, 0.75);
    put(P(f, new THREE.Color(0x8a6a3e)), -12.1, fy, sg * 1.35);
    for (const dz of [-0.16, 0, 0.16]) put(P(new THREE.BoxGeometry(1.1, 0.025, 0.08), new THREE.Color(0x5a4a36)), -12.1, fy - 0.03, sg * 1.35 + dz);
    const gl = new THREE.TorusGeometry(0.6, 0.012, 3, 24); gl.rotateX(Math.PI / 2); gl.scale(1.25, 1, 0.78);
    put(P(gl, new THREE.Color(0x7a7464)), -12.1, fy + 0.02, sg * 1.35);
    // the depth-charge rails, their stops, the drums on them (end rims a shade darker)
    const ry = base(-14.8, 1.5 + 0.25);
    for (const dz of [-0.16, 0.16]) beam(g, E08M.navyDark(), [-12.9, ry + 0.2, sg * 1.5 + dz], [-16.75, ry + 0.2, sg * 1.5 + dz], 0.04, 0.06);
    for (const x of [-13.1, -16.6]) put(D(new THREE.BoxGeometry(0.06, 0.2, 0.42)), x, ry + 0.1, sg * 1.5);
    for (const x of [-13.45, -14.1, -14.75]) put(D(new THREE.BoxGeometry(0.05, 0.28, 0.05)), x, ry + 0.14, sg * 1.5 + sg * 0.26);
    for (const x of [-13.6, -14.3, -15.0]) {
      put(P(new THREE.CylinderGeometry(0.22, 0.22, 0.5, 14), new THREE.Color(0x3d4246)), x, ry + 0.45, sg * 1.5, Math.PI / 2, 0, 0);
      for (const e of [-0.235, 0.235]) put(P(new THREE.CylinderGeometry(0.232, 0.232, 0.04, 14), new THREE.Color(0x2c3034)), x, ry + 0.45, sg * 1.5 + e, Math.PI / 2, 0, 0);
    }
    put(P(new THREE.CylinderGeometry(0.17, 0.17, 0.5, 10), DARKG), -16.3, base(-16.3, 0.62) + 0.25, sg * 0.45);
    // bollards amidships
    for (const x of [4.4, -4.2]) { const z = sg * (lines((x + half) / len).wd - 0.38); put(D(new THREE.CylinderGeometry(0.11, 0.12, 0.34, 10)), x, base(x, Math.abs(z) + 0.12) + 0.17, z); }
  }
  // the anchor on the forecastle by the stem
  put(D(new THREE.BoxGeometry(0.55, 0.12, 0.28)), 14.6, base(14.6, 0.39) + 0.06, 0.25);
  // the guardrails: stanchions along both deck edges with a top and a middle wire
  for (const sg of [-1, 1]) {
    const xs = []; for (let x = -16.2; x <= 12.6; x += 1.45) xs.push(x);
    const at = (x) => { const z = sg * (lines((x + half) / len).wd - 0.12); return [x, base(x, Math.abs(z) + 0.02), z]; };
    for (const x of xs) { const q = at(x); put(D(new THREE.BoxGeometry(0.03, 0.64, 0.03)), q[0], q[1] + 0.32, q[2]); }
    for (let k = 0; k + 1 < xs.length; k++) {
      const a = at(xs[k]), b = at(xs[k + 1]);
      for (const h of [0.6, 0.32]) beam(g, E08M.navyDark(), [a[0], a[1] + h, a[2]], [b[0], b[1] + h, b[2]], 0.018);
    }
  }
  // the ensign staff at the transom (the colours struck at sunset: a bare staff and its halyard)
  {
    const sx = -half + 0.35, sy = base(sx, 0.1);
    put(D(new THREE.CylinderGeometry(0.03, 0.045, 2.2, 6)), sx, sy + 1.1, 0);
    put(D(new THREE.SphereGeometry(0.05, 6, 4)), sx, sy + 2.22, 0);
    put(D(new THREE.CylinderGeometry(0.07, 0.07, 0.12, 8)), sx, sy + 0.06, 0);
    beam(g, E08M.navyDark(), [sx + 0.04, sy + 2.15, 0.02], [sx + 0.06, sy + 0.4, 0.02], 0.008);
  }
  bakeByMaterial(g, [hullMesh]);
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; if (o.material === sbPaint()) boxProjectUV(o.geometry); } });
  return g;
}

/** The lighter's hull canvas spans y LT_V0 → LT_V1 (u: along the hull from her stern). */
const LT_V0 = -1.15, LT_V1 = 1.45;
/**
 * The coal lighter's riveted steel sides (review r3: "a box"; 1024 × 256 px over the hull's length × 2.6 m): black
 * paint gone brown and patchy, the plates in strakes with their butts and rivet rows, rust bleeding from every seam
 * and scraped bare where the quay and the colliers have worked at her, red lead showing through the scrapes, a tarred
 * band at the waterline with a scum line over it. The colour is all here (the hull's material has no vertex colours).
 */
function lighterHullTexture(len, sheerAt) {
  return canvasTexture(`lighter-hull-${len}`, 1024, 256, (x, W, H, R) => {
    const ppu = W / len, ppv = H / (LT_V1 - LT_V0), row = (y) => H - (y - LT_V0) * ppv, ysAt = (px) => sheerAt(px / W);
    x.fillStyle = rgba(50, 49, 47); x.fillRect(0, 0, W, H);
    for (let k = 0; k < 60; k++) smudge(x, R() * W, R() * H, (0.3 + 1.4 * R()) * ppu, R() < 0.5 ? [72, 58, 44] : [36, 35, 34], 0.35 + 0.3 * R(), { sy: 0.6 });
    // the strakes and the plates' butts, a rivet row along every seam
    const seams = [-0.55, 0.05, 0.62];
    for (const y0 of seams) {
      for (let px = 0; px < W; px += 2) { const r0 = row(y0 + (ysAt(px) - ysAt(W / 2)) * Math.max(0, y0 / 1.0)); x.fillStyle = rgba(22, 21, 20, 0.7); x.fillRect(px, r0, 2, 1.4); x.fillStyle = rgba(96, 60, 36, 0.35); x.fillRect(px, r0 + 1.4, 2, 1); }
      for (let px = 2; px < W; px += 5) { const r0 = row(y0) - 3; x.fillStyle = rgba(80, 76, 70, 0.55); x.fillRect(px, r0, 1.5, 1.5); }
    }
    for (let u = 0.9 + R(); u < len; u += 1.8 + 0.6 * R()) { const px = u * ppu; x.fillStyle = rgba(22, 21, 20, 0.65); x.fillRect(px, row(ysAt(px)), 1.4, row(-0.9) - row(ysAt(px))); for (let py = row(ysAt(px)) + 3; py < row(-0.9); py += 5) { x.fillStyle = rgba(80, 76, 70, 0.5); x.fillRect(px + 3, py, 1.5, 1.5); } }
    // rust bleeding from the seams, the butts and the deck edge; bigger runs from the bitts' feet
    for (let k = 0; k < 150; k++) {
      const px = R() * W, top = R() < 0.4 ? row(ysAt(px) - 0.04) : row(seams[Math.floor(R() * seams.length)]) + 1;
      streak(x, px, top, 1.5 + 4 * R(), (0.15 + 0.9 * R() ** 1.6) * ppv, (a) => rgba(126, 64, 30, a * (0.35 + 0.4 * R())), R, { wander: 1 });
    }
    for (let k = 0; k < 18; k++) { // rust blooms: blistered paint round a pit
      const px = R() * W, py = row(-0.4 + 1.5 * R());
      blob(x, px, py, (0.05 + 0.18 * R()) * ppu, R, { sy: 0.8, rough: 0.7 }); x.fillStyle = rgba(118, 58, 26, 0.75); x.fill();
      blob(x, px, py, (0.02 + 0.05 * R()) * ppu, R, { n: 6 }); x.fillStyle = rgba(58, 30, 16, 0.85); x.fill();
    }
    // scraped bare where she works against the quay and the colliers: long horizontal scars, red lead and bright steel
    for (let k = 0; k < 34; k++) {
      const px = R() * W, py = row(0.25 + 0.75 * R()), l = (0.4 + 2.6 * R()) * ppu;
      x.save(); x.translate(px, py); x.rotate((R() - 0.5) * 0.12);
      x.fillStyle = R() < 0.5 ? rgba(150, 56, 36, 0.6) : rgba(128, 120, 110, 0.45); x.fillRect(-l / 2, -1, l, 1.5 + 2.5 * R()); x.restore();
    }
    // the tarred band at the waterline, a scum line over it, weed under it
    for (let px = 0; px < W; px += 2) {
      const y = 0.08 + 0.03 * Math.sin(px * 0.017);
      x.fillStyle = rgba(18, 18, 18, 0.85); x.fillRect(px, row(y), 2, row(LT_V0) - row(y));
      x.fillStyle = rgba(170, 168, 150, 0.35); x.fillRect(px, row(y + 0.03), 2, 0.03 * ppv);
      if (R() < 0.6) { x.fillStyle = rgba(46, 60, 36, 0.5); x.fillRect(px, row(y - 0.02), 2, (0.06 + 0.12 * R()) * ppv); }
    }
    grain(x, W, H, R, { amp: 9, blot: 0.08, scale: 36 });
  }, { repeat: false });
}
const lighterHullMat = (len, sheerAt) => memo(`lighterHull${len}`, () => {
  const t = lighterHullTexture(len, sheerAt);
  return new THREE.MeshStandardMaterial({ map: t, color: t ? 0xffffff : 0x34312e, roughness: 0.82, metalness: 0.2, name: 'e08:lighter_hull' });
});

/**
 * A coal lighter (a dumb barge; review r3: "a box with a coal box on it"): a riveted steel hull with a sheer rising to
 * both raked ends, its bottom swept up into the swims; a timber rubbing strake along the sheer; plated side and end
 * decks round an open hold inside a coaming (its top flat bar, the brackets outside it); the hold loaded with coal to
 * about the deck — heaped higher in places, trimmed down where her anchor watch (cl1) stands at y 1.0 a little to the
 * starboard of her middle —, lumps and dust spilt over the coaming onto the side decks; double bitts at her corners,
 * a hand windlass forward, the timber cabin aft with its stove pipe, the tiller over her stern; rope fenders hung on her
 * quay side. Local frame: bow towards +x, the waterline at y 0, the deck at `deckY` amidships.
 */
export function coalLighter({ len = 20, w = 5.5, deckY = 1.0 } = {}) {
  const g = new THREE.Group(); g.name = 'e08:lighter';
  const half = len / 2, HB = w / 2;
  const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  // the lines at t (0 the stern → 1 the bow): half-beam (blunt ends rounded in plan), sheer, the swim's rise
  const endT = (t) => Math.min(t, 1 - t);
  const lines = (t) => {
    const e = endT(t), wd = HB * (0.82 + 0.18 * Math.sqrt(Math.max(0, 1 - (1 - Math.min(1, e / 0.06)) ** 2)));
    const ys = deckY + 0.28 * (2 * t - 1) ** 2;
    const kd = -1.0 + 1.0 * (1 - sm(0, 0.13, e)) ** 1.6; // (the swim: the bottom sweeps up to the waterline at the ends)
    return { wd, ys, kd };
  };
  const ts = [0, 0.012, 0.03, 0.05, 0.075, 0.1, 0.13, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.87, 0.9, 0.925, 0.95, 0.97, 0.988, 1];
  const C = new THREE.Color(1, 1, 1), stations = [];
  for (const t of ts.slice().reverse()) {
    const L = lines(t), bw = L.wd * (0.86 + 0.1 * (1 - sm(0, 0.13, endT(t))));
    const pts = [[0, L.ys - 0.12, C], [L.wd - 0.02, L.ys - 0.12, C], [L.wd, L.ys - 0.02, C], [L.wd, L.ys - 0.3, C], [L.wd * 0.995, 0.1, C],
      [L.wd * 0.98, Math.max(L.kd + 0.25, -0.5), C], [bw, Math.max(L.kd + 0.04, L.kd), C], [bw * 0.6, L.kd, C]];
    stations.push({ z: -half + t * len, ring: [...pts, [0, L.kd, C], ...pts.slice(1).reverse().map(([x, y, c]) => [-x, y, c])] });
  }
  const hull = loftRings(stations); hull.rotateY(Math.PI / 2);
  {
    const Pp = hull.attributes.position, uvA = new Float32Array(Pp.count * 2);
    for (let i = 0; i < Pp.count; i++) { uvA[i * 2] = (Pp.getX(i) + half) / len; uvA[i * 2 + 1] = (Pp.getY(i) - LT_V0) / (LT_V1 - LT_V0); }
    hull.setAttribute('uv', new THREE.BufferAttribute(uvA, 2));
    hull.deleteAttribute('color');
  }
  const hullMesh = mesh(hull, lighterHullMat(len, (t) => lines(Math.min(1, Math.max(0, t))).ys)); hullMesh.name = 'e08:lighter-hull';
  const L0 = lines(0.5), deckAt = (x) => lines((x + half) / len).ys;
  // the hold: inside the coaming, its ends 3.2 m from hers; the coaming 0.55 high, 6 cm plate
  const HX0 = -half + 3.2, HX1 = half - 3.2, HZ = HB - 0.75, CT = 0.06, CH = 0.55;
  // the decks: plated, following the sheer — side strips outside the coaming, the end decks over the hull's ends
  const deckMat = paintedMaterial('steel', 0x3a3734);
  const deckStrip = (x0, x1, z0, z1, n) => {
    const pos = [], uv = [], idx = [], NZ = 3;
    for (let i = 0; i <= n; i++) {
      const x = x0 + ((x1 - x0) * i) / n, L = lines((x + half) / len), za = Math.max(z0, -L.wd + 0.03), zb = Math.min(z1, L.wd - 0.03);
      for (let j = 0; j <= NZ; j++) { const z = za + ((zb - za) * j) / NZ; pos.push(x, L.ys, z); uv.push(x / 1.6, z / 1.6); }
    }
    for (let i = 0; i < n; i++) for (let j = 0; j < NZ; j++) { const a = i * (NZ + 1) + j, b = a + NZ + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx); geo.computeVertexNormals();
    g.add(mesh(geo, deckMat));
  };
  deckStrip(-half, HX0 - CT, -HB, HB, 10); deckStrip(HX1 + CT, half, -HB, HB, 10);
  deckStrip(HX0 - CT, HX1 + CT, HZ + CT, HB, 14); deckStrip(HX0 - CT, HX1 + CT, -HB, -HZ - CT, 14);
  // the coaming: four plates, the long ones running past the short ones' ends; a flat bar on top, brackets outside
  const iron = paintedMaterial('steel', 0x2f2c29);
  const yd = L0.ys;
  ab(g, iron, HX0 - CT, yd - 0.05, HZ, HX1 + CT, yd + CH, HZ + CT, 1.2);
  ab(g, iron, HX0 - CT, yd - 0.05, -HZ - CT, HX1 + CT, yd + CH + 0.004, -HZ, 1.2);
  ab(g, iron, HX0 - CT, yd - 0.05, -HZ + 0.01, HX0, yd + CH - 0.004, HZ - 0.01, 1.2);
  ab(g, iron, HX1, yd - 0.05, -HZ + 0.01, HX1 + CT, yd + CH - 0.004, HZ - 0.01, 1.2);
  for (const sg of [-1, 1]) {
    // (the bar sunk 2 mm into its plate's top: no face of the two in one plane)
    const pt = yd + CH + (sg > 0 ? 0 : 0.004);
    ab(g, iron, HX0 - CT - 0.03, pt - 0.002, sg > 0 ? HZ - 0.03 : -HZ - CT - 0.03, HX1 + CT + 0.03, pt + 0.03, sg > 0 ? HZ + CT + 0.03 : -HZ + 0.03, 1);
    for (let x = HX0 + 0.6; x < HX1 - 0.3; x += 1.05) { const z0 = sg > 0 ? HZ + CT - 0.005 : -HZ - CT - 0.215; ab(g, iron, x - 0.025, yd - 0.01, z0, x + 0.025, yd + CH - 0.08, z0 + 0.22, 1); }
  }
  // the rubbing strake along the sheer: a timber, segment by segment, standing 9 cm proud of the plating
  const timber = E08M.timber();
  for (const sg of [-1, 1]) for (let i = 0; i + 1 < ts.length; i++) {
    const ta = ts[i], tb = ts[i + 1], La = lines(ta), Lb = lines(tb), xa = -half + ta * len, xb = -half + tb * len;
    beam(g, timber, [xa, La.ys - 0.13, sg * (La.wd + 0.045)], [xb, Lb.ys - 0.13, sg * (Lb.wd + 0.045)], 0.16, 0.09);
  }
  // double bitts at her corners, a hand windlass forward
  for (const x of [-half + 1.1, half - 1.1]) for (const sg of [-1, 1]) {
    const z = sg * (lines((x + half) / len).wd - 0.45), y0 = deckAt(x);
    ab(g, iron, x - 0.32, y0 - 0.02, z - 0.13, x + 0.32, y0 + 0.06, z + 0.13, 1);
    for (const dx of [-0.2, 0.2]) cyl(g, iron, x + dx, y0 + 0.06, z, 0.09, 0.38, 10);
    beam(g, iron, [x - 0.2, y0 + 0.3, z], [x + 0.2, y0 + 0.3, z], 0.05);
  }
  {
    const x = half - 1.9, y0 = deckAt(x);
    for (const sg of [-1, 1]) ab(g, iron, x - 0.3, y0 - 0.02, sg * 0.55 - 0.04, x + 0.3, y0 + 0.62, sg * 0.55 + 0.04, 1);
    const drum = mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.9, 14), iron); drum.rotation.x = Math.PI / 2; drum.position.set(x, y0 + 0.42, 0); g.add(drum);
    for (const sg of [-1, 1]) { const end = mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.05, 14), iron); end.rotation.x = Math.PI / 2; end.position.set(x, y0 + 0.42, sg * 0.42); g.add(end); }
    beam(g, iron, [x + 0.05, y0 + 0.42, 0.62], [x + 0.32, y0 + 0.62, 0.72], 0.04);
  }
  // the cabin aft: weatherboard, a tarred roof, its door and window in its sides, the stove pipe with its cowl; the
  // rudder head over her stern and the tiller from it (the cabin stands on the deck's lowest point under it, the deck
  // rising aft into its foot)
  {
    const x0 = -half + 1.0, x1 = -half + 2.7, y0 = Math.min(deckAt(x0), deckAt(x1)) - 0.02;
    ab(g, E08M.weather(), x0, y0, -1.35, x1, y0 + 1.75, 1.35, 1.2);
    ab(g, E08M.tar(), x0 - 0.1, y0 + 1.75, -1.47, x1 + 0.1, y0 + 1.86, 1.47, 1);
    ab(g, E08M.timber(), x1 - 0.95, y0 + 0.05, 1.35, x1 - 0.25, y0 + 1.55, 1.39, 1);
    ab(g, E08M.glass(), x0 + 0.35, y0 + 0.95, -1.38, x0 + 0.95, y0 + 1.4, -1.35, 1);
    ab(g, E08M.timber(), x0 + 0.3, y0 + 0.9, -1.42, x0 + 1.0, y0 + 0.95, -1.35, 1);
    cyl(g, E08M.iron(), x0 + 0.45, y0 + 1.86, 0.8, 0.07, 0.75, 8);
    cyl(g, E08M.iron(), x0 + 0.45, y0 + 2.61, 0.8, 0.13, 0.12, 8);
    cyl(g, E08M.iron(), -half + 0.3, deckAt(-half + 0.3) - 0.05, 0, 0.1, 0.66, 8);
    beam(g, E08M.timber(), [-half + 0.3, deckAt(-half + 0.3) + 0.56, 0], [-half + 0.92, deckAt(-half + 0.92) + 0.62, 0.12], 0.08, 0.1);
  }
  // rope fenders on her quay side (north, -z): hung from the rubbing strake on short lines
  for (const x of [-6.5, -1.8, 3.2, 7.4]) {
    const L = lines((x + half) / len), f = mesh(new THREE.CapsuleGeometry(0.17, 0.42, 4, 10), paintedMaterial('canvas', 0x4a3a2a));
    f.position.set(x, L.ys - 0.62, -(L.wd + 0.2)); g.add(f);
    beam(g, paintedMaterial('canvas', 0x6a5a44), [x, L.ys - 0.34, -(L.wd + 0.2)], [x, L.ys - 0.1, -(L.wd + 0.1)], 0.025);
  }
  const out = consolidate(g);
  out.add(hullMesh);
  // the coal: a heightfield over the hold — about the deck, heaped higher in three or four places, a hollow trimmed
  // flat round the anchor watch's stance — its lumps on it, and coal spilt over the coaming onto the side decks
  {
    const R = rng(9173), mounds = [];
    // (the heaps where the chute dropped it: three broad ones and a steep cone, each its own height)
    for (let k = 0; k < 4; k++) mounds.push({ x: HX0 + 1.5 + (HX1 - HX0 - 3) * (k + 0.3 + 0.4 * R()) / 4, z: (R() - 0.5) * 2 * (HZ - 1.1), h: 0.5 + 0.5 * R(), r: 1.0 + 0.9 * R(), cone: k === 3 });
    const watch = [0, 1.2];
    const hAt = (x, z) => {
      let h = yd - 0.03 + 0.05 * vn2(x * 1.3, z * 1.3, 9174) + 0.03 * vn2(x * 4.1, z * 4.1, 9175);
      for (const m of mounds) {
        const d = Math.hypot(x - m.x, z - m.z) / m.r;
        h += m.cone ? m.h * 1.3 * Math.max(0, 1 - d) ** 1.25 * (0.9 + 0.2 * vn2(x * 2.2, z * 2.2, 9178)) : m.h * Math.exp(-d * d);
      }
      const dw = Math.hypot(x - watch[0], z - watch[1]);
      if (dw < 1.3) h = yd - 0.012 + (h - (yd - 0.012)) * sm(0.7, 1.3, dw); // (trimmed flat under his boots)
      const edge = Math.min(x - HX0, HX1 - x, HZ - Math.abs(z));
      return Math.min(h, yd + CH - 0.08 + 0.3 * sm(0.15, 0.6, edge)); // (no higher than the coaming at its edge)
    };
    const NX = 64, NZ = 18, pos = [], col = [], idx = [];
    for (let i = 0; i <= NX; i++) for (let j = 0; j <= NZ; j++) {
      const x = HX0 + 0.005 + ((HX1 - HX0 - 0.01) * i) / NX, z = -HZ + 0.005 + ((2 * HZ - 0.01) * j) / NZ, h = hAt(x, z);
      pos.push(x, h, z);
      const v = 0.75 + 0.5 * vn2(x * 2.7, z * 2.7, 9176), glint = vn2(x * 6.1, z * 6.1, 9177) > 0.82 ? 1.4 : 1;
      col.push(v * glint, v * glint, v * glint * 1.05);
    }
    for (let i = 0; i < NX; i++) for (let j = 0; j < NZ; j++) { const a = i * (NZ + 1) + j, b = a + NZ + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const uvs = []; for (let i = 0; i < pos.length; i += 3) uvs.push(pos[i] / 1.3, pos[i + 2] / 1.3);
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(idx); geo.computeVertexNormals();
    const heap = mesh(geo, vcOf('coal', E08M.coal)); heap.name = 'e08:lighter-coal'; out.add(heap);
    // lumps on the heap and spilt on the side decks, a fan of dust where the spill is thickest
    const parts = [];
    for (let k = 0; k < 70; k++) {
      const x = HX0 + 0.3 + (HX1 - HX0 - 0.6) * R(), z = (R() - 0.5) * 2 * (HZ - 0.3), s = 0.05 + 0.1 * R();
      if (Math.hypot(x - watch[0], z - watch[1]) < 0.8) continue;
      const b2 = boulderGeometry(s * 1.3, s * 0.8, s, Math.floor(R() * 1e9), 1); b2.translate(x, hAt(x, z) + s * 0.25, z); parts.push(b2.index ? b2.toNonIndexed() : b2);
    }
    for (const [x0, sg, n] of [[-3.5, 1, 9], [2.6, -1, 12], [5.2, 1, 6]]) {
      for (let k = 0; k < n; k++) {
        const x = x0 + (R() - 0.5) * 2.2, z = sg * (HZ + CT + 0.12 + 0.45 * R()), s = 0.04 + 0.08 * R();
        const b2 = boulderGeometry(s * 1.3, s * 0.75, s, Math.floor(R() * 1e9), 1); b2.translate(x, deckAt(x) + s * 0.2, z); parts.push(b2.index ? b2.toNonIndexed() : b2);
      }
      out.add(coalSpill(x0, sg * (HZ + CT + 0.36), 0.55, 9180 + n, { ground: (px) => deckAt(px), stretch: [1.8, 0.42], lumps: 0, crown: 0.01, film: 0.8 }));
    }
    const lm = mergeGeometries(parts, false);
    for (const k of Object.keys(lm.attributes)) if (!['position', 'normal', 'uv'].includes(k)) lm.deleteAttribute(k);
    out.add(mesh(lm, E08M.coal()));
  }
  return out;
}

/** The generator: a diesel engine on a concrete bed with a flywheel and a dynamo, an exhaust up through the roof. */
export function generatorSet(x, z, y0, roofY) {
  const g = new THREE.Group(); g.name = 'e08:generator';
  ab(g, E08M.concrete(), x - 1.7, y0, z - 0.75, x + 1.7, y0 + 0.3, z + 0.75, 1.5);
  ab(g, E08M.navyDark(), x - 1.4, y0 + 0.3, z - 0.55, x + 0.4, y0 + 1.45, z + 0.55, 1);
  ab(g, E08M.navyDark(), x - 1.3, y0 + 1.45, z - 0.35, x + 0.3, y0 + 1.75, z + 0.35, 1);
  const fly = mesh(new THREE.CylinderGeometry(0.7, 0.7, 0.18, 20), E08M.iron()); fly.rotation.x = Math.PI / 2; fly.rotation.z = Math.PI / 2;
  fly.position.set(x + 0.6, y0 + 0.95, z); g.add(fly);
  const dyn = mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.9, 14), E08M.red()); dyn.rotation.z = Math.PI / 2; dyn.position.set(x + 1.2, y0 + 0.8, z); g.add(dyn);
  cyl(g, E08M.iron(), x - 1.0, y0 + 1.75, z, 0.1, roofY - y0 - 1.5, 8);
  return consolidate(g);
}

// ------------------------------------------------------------------------------------------ the flying boat

/** Two-tone paint (a vertex colour per point): Coastal Command white on the hull sides and under the wing, the sea
 * greys on the decking and the wing's top. */
// (review r2: the sea grey 0x4f5960 read as pale as the white sides under the moon — the upper surfaces now Extra Dark
// Sea Grey, the fin Dark Slate Grey)
const FB_WHITE = new THREE.Color(0xd9dcd6), FB_GREY = new THREE.Color(0x30373c), FB_SLATE = new THREE.Color(0x2f3a33);
const fbPaint = () => memo('fbPaint', () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.08, name: 'e08:fb_paint' }));
const fbGlass = () => memo('fbGlass', () => new THREE.MeshStandardMaterial({ color: 0x1c2328, roughness: 0.12, metalness: 0.5, name: 'e08:fb_glass' }));
const fbMetal = () => memo('fbMetal', () => new THREE.MeshStandardMaterial({ color: 0x2d3236, roughness: 0.45, metalness: 0.55, name: 'e08:fb_metal' }));
const fbFlat = (c) => memo(`fbFlat${c}`, () => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7, side: THREE.DoubleSide }));
/** The cutter's cover: tarpaulin, matte (no sheen under the moon), its tone from the vertex colours. */
const cutterCanvas = () => memo('cutterCanvas', () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0, envMapIntensity: 0.35, name: 'e08:cutter_canvas' }));

/**
 * Loft closed rings (each an array of [x, y, colour] at its station z) into one indexed, vertex-coloured geometry with
 * smooth normals, capped at both ends. `capTris(ring)` (optional): the end caps' own triangles — [[x, y, colour] × 3,
 * …], each wound as the ring runs (from the deck down the port side: clockwise, x right and y up) — for a ring the
 * default fan round its centre would fold over itself (a ring not star-shaped round that centre: the S-boat's, notched by
 * its toe rail, whose fan laid coplanar triangles over each other on the transom).
 */
function loftRings(stations, groupOf = null, capTris = null) {
  const pos = [], col = [], idx = [], idx1 = [];
  const n = stations[0].ring.length;
  for (const s of stations) for (const [x, y, c] of s.ring) { pos.push(x, y, s.z); col.push(c.r, c.g, c.b); }
  for (let i = 0; i + 1 < stations.length; i++) {
    for (let j = 0; j < n; j++) {
      const a = i * n + j, b = i * n + ((j + 1) % n), c = (i + 1) * n + ((j + 1) % n), d = (i + 1) * n + j;
      // (outward: the rings run from the deck down the port side, the stations nose to tail; `groupOf(j)` 1: the
      // segment from ring point j to j + 1 goes to the second material — the cutter's cover)
      (groupOf?.(j) ? idx1 : idx).push(a, b, d, b, c, d);
    }
  }
  // the end caps: a fan round each end ring's centre (or capTris' triangles, on vertices of their own)
  for (const [i, flip] of [[0, false], [stations.length - 1, true]]) {
    if (capTris) {
      const s = stations[i];
      for (const tri of capTris(s.ring)) {
        const k0 = pos.length / 3;
        for (const [x, y, c] of tri) { pos.push(x, y, s.z); col.push(c.r, c.g, c.b); }
        if (flip) idx.push(k0, k0 + 1, k0 + 2); else idx.push(k0, k0 + 2, k0 + 1);
      }
      continue;
    }
    const s = stations[i], cx = 0, cy = s.ring.reduce((m, p) => m + p[1], 0) / n, k0 = pos.length / 3;
    pos.push(cx, cy, s.z); col.push(s.ring[0][2].r, s.ring[0][2].g, s.ring[0][2].b);
    for (let j = 0; j < n; j++) { const a = i * n + j, b = i * n + ((j + 1) % n); if (flip) idx.push(k0, a, b); else idx.push(k0, b, a); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  if (groupOf) { geo.addGroup(0, idx.length, 0); geo.addGroup(idx.length, idx1.length, 1); idx.push(...idx1); }
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** A hull cross-section: half-beam `hw`, keel / chine / shoulder / deck heights; white sides, grey decking. */
function hullRing(hw, keel, chine, shoulder, top) {
  const W = FB_WHITE, G = FB_GREY;
  const side = [[hw * 0.62, top - 0.14, G], [hw * 0.95, shoulder, G], [hw, (shoulder + chine) / 2 + 0.2, W], [hw, chine, W], [hw * 0.4, keel + (chine - keel) * 0.42, W]];
  return [[0, top, G], ...side, [0, keel, W], ...side.slice().reverse().map(([x, y, c]) => [-x, y, c])];
}

/** A surface (wing, tailplane, fin) lofted through airfoil sections; `upper` paint on top, `lower` beneath. */
function airfoil(sections, { upper = FB_GREY, lower = FB_WHITE, vertical = false } = {}) {
  // each section: { s (span coordinate), le (leading-edge z), chord, t (thickness), y (or x for a fin) }
  const pos = [], col = [], idx = [], n = 6;
  const pt = (sec, k) => { // 0 LE, 1 upper 30 %, 2 upper 70 %, 3 TE, 4 lower 70 %, 5 lower 30 %
    const f = [0, 0.3, 0.7, 1, 0.7, 0.3][k], up = k > 0 && k < 3 ? 1 : k > 3 ? -1 : 0, th = [0, 0.62, 0.38, 0.04, 0.3, 0.42][k] * sec.t;
    const zz = sec.le - f * sec.chord, off = up >= 0 ? th : -th;
    return vertical ? [sec.x + off, sec.s, zz] : [sec.s, sec.y + off, zz];
  };
  for (const sec of sections) for (let k = 0; k < n; k++) { pos.push(...pt(sec, k)); const c = (k >= 1 && k <= 3) ? upper : lower; col.push(c.r, c.g, c.b); }
  // (outward winding: a vertical surface's span runs up y, a horizontal one's along x — mirror images of each other)
  for (let i = 0; i + 1 < sections.length; i++) for (let k = 0; k < n; k++) {
    const a = i * n + k, b = i * n + ((k + 1) % n), c = (i + 1) * n + ((k + 1) % n), d = (i + 1) * n + k;
    if (vertical) idx.push(a, b, d, b, c, d); else idx.push(a, d, b, b, d, c);
  }
  for (const [i, first] of [[0, true], [sections.length - 1, false]]) for (let k = 1; k + 1 < n; k++) {
    const a = i * n, b = i * n + k, c = i * n + k + 1;
    if (first !== vertical) idx.push(a, b, c); else idx.push(a, c, b);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return mesh(geo, fbPaint());
}

/** Fill a geometry's vertex colour with one paint (for the vertex-coloured paint material). */
function paintAll(geo, c) {
  const n = geo.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return geo;
}

/**
 * A vertex-coloured patch laid over a surface: the grid (u, v) over [u0, u1] × [v0, v1] in nu × nv cells, each point
 * placed by `at(u, v)` ([x, y, z]) and coloured by `col(u, v)` (a THREE.Color); its faces wound to look towards `out`
 * ([x, y, z]). A grid whose v0 row is one point (a disc's centre) leaves a degenerate triangle a cell (harmless).
 */
function surfacePatch(at, [u0, u1, nu], [v0, v1, nv], col, out) {
  const pos = [], cl = [], idx = [], W = nu + 1;
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const u = u0 + ((u1 - u0) * i) / nu, v = v0 + ((v1 - v0) * j) / nv, p = at(u, v), c = col(u, v);
    pos.push(p[0], p[1], p[2]); cl.push(c.r, c.g, c.b);
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * W + i; idx.push(a, a + 1, a + W + 1, a, a + W + 1, a + W); }
  // (the winding: the patch's summed face normal against `out`)
  let s = 0;
  for (let k = 0; k < idx.length; k += 3) {
    const [a, b, c] = [idx[k] * 3, idx[k + 1] * 3, idx[k + 2] * 3];
    const e1 = [pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]], e2 = [pos[c] - pos[a], pos[c + 1] - pos[a + 1], pos[c + 2] - pos[a + 2]];
    s += (e1[1] * e2[2] - e1[2] * e2[1]) * out[0] + (e1[2] * e2[0] - e1[0] * e2[2]) * out[1] + (e1[0] * e2[1] - e1[1] * e2[0]) * out[2];
  }
  if (s < 0) for (let k = 0; k < idx.length; k += 3) [idx[k + 1], idx[k + 2]] = [idx[k + 2], idx[k + 1]];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cl, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Draw-call hygiene: every mesh of `g` outside the `keep` subtrees (the props: they spin) baked into one mesh per
 * material — the flying boat's ~80 parts drew ~240 calls with their shadows, now three meshes and the four props. A
 * vertex-coloured material keeps the colours (consolidate drops them), a textured one its UVs.
 */
function bakeByMaterial(g, keep) {
  g.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(g.matrixWorld).invert(), groups = new Map(), drop = [];
  const walk = (o) => {
    if (keep.includes(o)) return;
    if (o.isMesh) {
      // (a textured material keeps its UVs — in node a kit material has no map yet: one not vertex-coloured counts as
      // textured; the vertex-coloured ones are never textured here)
      const vc = !!o.material.vertexColors, tex = !vc;
      if (!groups.has(o.material)) groups.set(o.material, []);
      const geo = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
      for (const a of Object.keys(geo.attributes)) if (!(a === 'position' || a === 'normal' || (vc && a === 'color') || (tex && a === 'uv'))) geo.deleteAttribute(a);
      if (tex && !geo.attributes.uv) geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
      groups.get(o.material).push(geo);
      drop.push(o);
    }
    for (const c of o.children) walk(c);
  };
  for (const c of g.children.slice()) walk(c);
  for (const o of drop) o.removeFromParent();
  // (empty groups left behind — the props' arms were their own — go with them)
  for (const c of g.children.slice()) if (!c.isMesh && !keep.includes(c) && !c.children.length) c.removeFromParent();
  for (const [mat, geos] of groups) g.add(mesh(mergeGeometries(geos, false), mat));
}

// ------------------------------------------------------------------------------------------ the bowser

const bwPaint = () => memo('bwPaint', () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.58, metalness: 0.22, name: 'e08:bowser_paint' }));
const bwDark = () => memo('bwDark', () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0.12, name: 'e08:bowser_dark' }));

/**
 * The quay's fuel bowser (the pushable tank, `variant: 'tank'`): a naval air station's two-axle tank trailer of the
 * war — an oval tank strapped to a channel-iron frame, two filler domes with hinged lids on top, the hose reel and the
 * outlet valve at the back, a locker each side, the front axle on its turntable with an A-frame drawbar resting on a
 * parking leg; Kriegsmarine dark grey, road dirt up its lower half, fuel stains run down from the domes. Local frame: the
 * drawbar towards +z (the pushable's heading, as the entity turns its object), the ground at y 0; 3.1 m long, 1.66 m
 * wide over the wheels (the pushable's 3 × 1.6 m body). Two meshes: paint and the dark parts (frame, tyres, hose).
 */
export function trailerBowser() {
  const g = new THREE.Group(); g.name = 'e08:bowser';
  const GREY = new THREE.Color(0x5d6367), DIRT = new THREE.Color(0x4a443a), STAIN = new THREE.Color(0x2f2d2a), IRON = new THREE.Color(0x2a2b2c);
  const TYRE = new THREE.Color(0x191919), HOSE = new THREE.Color(0x1e1d1b), LID = new THREE.Color(0x4c5256), RED = new THREE.Color(0x6e1c16);
  const hsh = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
  // the tank: an oval section (half-width A, half-height B) lofted along z between dished ends
  const A = 0.74, B = 0.52, YC = 1.2, Z1 = 0.8, Z0 = -1.0, DISH = 0.22, N = 24;
  const tankCol = (x, y, z) => {
    // road dirt up the lower half, fuel stains down from the domes (z ≈ 0.35 and −0.45) on the upper flanks, a mottle
    const low = Math.max(0, Math.min(1, (YC - 0.1 - y) / 0.45)), c = GREY.clone().lerp(DIRT, 0.55 * low);
    for (const dz of [0.35, -0.45]) {
      const run = Math.exp(-(((z - dz) / 0.12) ** 2)) * Math.max(0, Math.min(1, (y - YC + 0.15) / 0.5)) * (0.5 + 0.5 * hsh(Math.round(z * 20), dz));
      c.lerp(STAIN, 0.45 * run);
    }
    return c.multiplyScalar(0.93 + 0.12 * hsh(Math.round(x * 9), Math.round(z * 9 + y * 5)));
  };
  const stations = [];
  for (const [z, s] of [[Z1 + DISH, 0.18], [Z1 + DISH * 0.88, 0.55], [Z1 + DISH * 0.6, 0.85], [Z1 + DISH * 0.25, 0.98], [Z1, 1],
    [0.45, 1], [0.1, 1], [-0.25, 1], [-0.6, 1], [Z0, 1], [Z0 - DISH * 0.25, 0.98], [Z0 - DISH * 0.6, 0.85], [Z0 - DISH * 0.88, 0.55], [Z0 - DISH, 0.18]]) {
    const ring = [];
    for (let k = 0; k < N; k++) {
      const ph = Math.PI / 2 - (2 * Math.PI * k) / N, x = A * s * Math.cos(ph), y = YC + B * s * Math.sin(ph);
      ring.push([x, y, tankCol(x, y, z)]);
    }
    stations.push({ z, ring });
  }
  g.add(mesh(loftRings(stations), bwPaint()));
  // the straps round the tank (a band a few cm proud of it) and the frame under it
  const band = (z) => {
    const st = [];
    for (const dz of [0.035, -0.035]) {
      const ring = [];
      for (let k = 0; k < N; k++) { const ph = Math.PI / 2 - (2 * Math.PI * k) / N; ring.push([(A + 0.025) * Math.cos(ph), YC + (B + 0.025) * Math.sin(ph), IRON]); }
      st.push({ z: z + dz, ring });
    }
    return loftRings(st);
  };
  for (const z of [-0.62, 0.05, 0.62]) g.add(mesh(band(z), bwDark()));
  const dark = (geo, c = IRON) => mesh(paintAll(geo, c), bwDark()), paint = (geo, c = GREY) => mesh(paintAll(geo, c), bwPaint());
  const put = (m, x, y, z, rx = 0, ry = 0, rz = 0) => { m.position.set(x, y, z); m.rotation.set(rx, ry, rz); g.add(m); return m; };
  for (const sx of [-0.4, 0.4]) put(dark(new THREE.BoxGeometry(0.1, 0.16, 2.3)), sx, 0.58, -0.12); // the frame's rails
  for (const z of [-1.05, -0.3, 0.45]) put(dark(new THREE.BoxGeometry(0.92, 0.1, 0.1)), 0, 0.6, z); // cross members
  // the axles: the rear one fixed, the front one under its turntable; wheels with hub caps proud of the tyres (the
  // tyres pressed 2 cm into the setts: no flat facet lying on the ground)
  const WY = 0.38;
  for (const [z, front] of [[-0.72, false], [0.6, true]]) {
    put(dark(new THREE.BoxGeometry(1.36, 0.08, 0.09)), 0, WY, z);
    if (front) put(dark(new THREE.CylinderGeometry(0.42, 0.42, 0.06, 18)), 0, 0.52, z);
    for (const sx of [-1, 1]) {
      put(dark(new THREE.CylinderGeometry(0.4, 0.4, 0.17, 18), TYRE), sx * 0.74, WY, z, 0, 0, Math.PI / 2);
      put(dark(new THREE.CylinderGeometry(0.2, 0.2, 0.2, 12), IRON), sx * 0.74, WY, z, 0, 0, Math.PI / 2);
      // the mudguard: an arc of thin plates over the tyre
      for (let k = 0; k < 5; k++) {
        const a = Math.PI * (0.16 + (0.68 * (k + 0.5)) / 5), r = 0.47;
        // (a plate along the arc's tangent at a: its long side turned π/2 − a about x)
        put(paint(new THREE.BoxGeometry(0.2, 0.025, 2 * r * Math.sin((Math.PI * 0.68) / 10) + 0.01)), sx * 0.74, WY + r * Math.sin(a), z + r * Math.cos(a), Math.PI / 2 - a, 0, 0);
      }
    }
  }
  // the drawbar (an A-frame from the turntable to the towing eye) and its parking leg
  for (const sx of [-1, 1]) beam(g, bwDark(), [sx * 0.36, 0.48, 0.72], [0, 0.44, 1.42], 0.06);
  for (const o of g.children.slice(-2)) paintAll(o.geometry, IRON);
  put(dark(new THREE.TorusGeometry(0.075, 0.022, 6, 14)), 0, 0.44, 1.5, Math.PI / 2, 0, 0); // the lunette, flat
  put(dark(new THREE.CylinderGeometry(0.03, 0.03, 0.42, 6)), 0, 0.22, 1.36);
  put(dark(new THREE.BoxGeometry(0.16, 0.05, 0.16)), 0, 0.015, 1.36); // its foot, a centimetre into the setts
  // the filler domes: a collar sunk into the tank's crown and a hinged lid
  for (const z of [0.35, -0.45]) {
    put(paint(new THREE.CylinderGeometry(0.19, 0.21, 0.16, 16)), 0, YC + B + 0.02, z);
    put(paint(new THREE.CylinderGeometry(0.225, 0.225, 0.035, 16), LID), 0, YC + B + 0.13, z); // (1 cm over the collar)
    put(dark(new THREE.BoxGeometry(0.08, 0.04, 0.06)), 0, YC + B + 0.115, z - 0.235);
  }
  // the grab rail along the crown, on three stanchions
  for (const z of [-0.85, -0.05, 0.75]) put(dark(new THREE.CylinderGeometry(0.014, 0.014, 0.2, 5)), 0.3, YC + B * 0.82 + 0.1, z);
  beam(g, bwDark(), [0.3, YC + B * 0.82 + 0.2, -0.88], [0.3, YC + B * 0.82 + 0.2, 0.78], 0.028);
  paintAll(g.children[g.children.length - 1].geometry, IRON);
  // the back: the hose reel on its two side plates (the coiled hose as rings round the drum), the outlet valve, the
  // tail lamps
  const RZ = -1.38, RY = 0.92;
  put(dark(new THREE.CylinderGeometry(0.16, 0.16, 0.5, 14), HOSE), 0, RY, RZ, 0, 0, Math.PI / 2);
  for (let k = 0; k < 5; k++) put(dark(new THREE.TorusGeometry(0.19, 0.033, 6, 16), HOSE), -0.2 + k * 0.1, RY, RZ, 0, Math.PI / 2, 0);
  for (const sx of [-1, 1]) {
    put(paint(new THREE.CylinderGeometry(0.27, 0.27, 0.025, 16)), sx * 0.27, RY, RZ, 0, 0, Math.PI / 2);
    beam(g, bwDark(), [sx * 0.29, 0.62, -1.12], [sx * 0.29, RY, RZ], 0.05);
    paintAll(g.children[g.children.length - 1].geometry, IRON);
  }
  put(dark(new THREE.CylinderGeometry(0.045, 0.045, 0.32, 8)), -0.35, 0.78, -1.2, Math.PI / 2, 0, 0);
  put(dark(new THREE.TorusGeometry(0.07, 0.014, 5, 12)), -0.35, 0.78, -1.37);
  for (const sx of [-1, 1]) put(dark(new THREE.BoxGeometry(0.1, 0.07, 0.04), RED), sx * 0.62, 0.6, -1.24);
  // the lockers under the tank between the axles
  for (const sx of [-1, 1]) put(paint(new THREE.BoxGeometry(0.18, 0.26, 0.3), GREY.clone().lerp(DIRT, 0.35)), sx * 0.51, 0.56, -0.05);
  bakeByMaterial(g, []);
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

/**
 * The parade's sail-training cutter, laid up for the war's last spring on her cradle: an open whaler's clinker hull
 * (white topsides, a red-brown bottom, a dark gunwale) under a weathered canvas cover that sags between its lashings.
 * Local frame: bow towards +z, the keel at y 0 (the cradle's top). ~8.4 m long, 2.2 m beam.
 */
export function trainingCutter() {
  const g = new THREE.Group(); g.name = 'e08:cutter';
  // (the cover: a weathered tarpaulin, sun-bleached khaki greys, matte — a separate material from the hull's paint)
  const WH = new THREE.Color(0xd2d0c6), BOT = new THREE.Color(0x5e3428), GUN = new THREE.Color(0x2e2f2c), CAN = new THREE.Color(0x8c8770), CAN2 = new THREE.Color(0x77735d);
  // a section: the cover's ridge (sagging between the lashings), its edge on the gunwale, the clinker side, the bottom
  const ring = (hw, top, sag, canvas) => {
    const side = [[hw * 0.86, top + 0.02, canvas], [hw, top - 0.03, GUN], [hw * 0.99, top - 0.3, WH], [hw * 0.9, top - 0.62, WH], [hw * 0.62, top - 0.86, BOT], [hw * 0.22, 0.05, BOT]];
    return [[0, top + 0.3 - sag, canvas], ...side, [0, 0, BOT], ...side.slice().reverse().map(([x, y, c]) => [-x, y, c])];
  };
  // stations bow (+z) to transom: half-beam, gunwale height (the sheer rises to the ends), the cover's sag
  const st = [[4.2, 0.04, 1.32, 0, CAN], [3.7, 0.5, 1.22, 0.02, CAN], [2.6, 0.92, 1.12, 0.1, CAN2], [1.1, 1.08, 1.08, 0.02, CAN], [-0.4, 1.1, 1.07, 0.12, CAN2],
    [-1.9, 1.06, 1.08, 0.03, CAN], [-3.2, 0.95, 1.14, 0.1, CAN2], [-4.1, 0.8, 1.22, 0.02, CAN]];
  // (ring points: 0 the ridge, 1 the cover's edge, 2 the gunwale … 13 the cover's other edge: segments 0, 1, 12 and 13
  // are the cover and its fall over the gunwales)
  const n = ring(1, 1, 0, CAN).length, cover = (j) => j <= 1 || j >= n - 2;
  g.add(mesh(loftRings(st.map(([z, hw, top, sag, c]) => ({ z, ring: ring(hw, top, sag, c) })), cover), [fbPaint(), cutterCanvas()]));
  // the lashings over the cover (at its high points) and the rudder hung on the transom
  for (const [z, hw, top] of [[3.7, 0.5, 1.22], [1.1, 1.08, 1.08], [-1.9, 1.06, 1.08], [-4.1, 0.8, 1.22]]) {
    beam(g, fbFlat(0x8a826a), [-hw - 0.03, top - 0.25, z], [0, top + 0.33, z], 0.025);
    beam(g, fbFlat(0x8a826a), [0, top + 0.33, z], [hw + 0.03, top - 0.25, z], 0.025);
  }
  bx(g, fbFlat(0x3a3326), 0, 0.15, -4.22, 0.06, 0.95, 0.5, 0, 1);
  // a pair of oars left lying along the cover
  beam(g, fbFlat(0x9b8a68), [0.25, 1.42, 3.0], [0.35, 1.36, -2.6], 0.035);
  beam(g, fbFlat(0x9b8a68), [-0.2, 1.43, 2.4], [-0.32, 1.38, -3.2], 0.035);
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

/**
 * The flying boat (a four-engined Coastal Command boat of 1945, our own simplified model, ~26 m long, 34 m span):
 * the deep two-step hull, the high wing with four radial engines, the wing-tip floats, the tall fin and tailplane, nose,
 * dorsal and tail turrets, the boarding door on the starboard side. Local frame: the nose towards +z (the game's
 * heading frame), port towards +x, the waterline at y 0. The props spin (`userData.props`). The wing, the nacelles
 * and the floats clear the mole's beacon and bollards as she taxis past them (design §11).
 */
export function flyingBoat() {
  const g = new THREE.Group(); g.name = 'e08:flying_boat';
  // the hull: stations nose (+z) to tail (-z); the planing step at z 1.4
  const st = [
    [13.0, 0.25, 1.9, 2.3, 3.1, 3.4], [12.5, 0.95, 0.7, 1.5, 3.4, 4.0], [11.4, 1.5, -0.2, 0.75, 3.9, 4.8],
    [9.6, 1.72, -0.5, 0.42, 4.25, 5.35], [6.0, 1.8, -0.6, 0.32, 4.4, 5.6], [1.5, 1.8, -0.6, 0.3, 4.4, 5.6],
    [1.35, 1.78, -0.28, 0.42, 4.4, 5.6], [-3.0, 1.62, 0.05, 0.7, 4.3, 5.35], [-7.0, 1.25, 0.75, 1.3, 4.1, 4.85],
    [-10.6, 0.8, 1.9, 2.3, 3.95, 4.4], [-12.9, 0.34, 2.95, 3.15, 3.85, 4.0],
  ];
  g.add(mesh(loftRings(st.map(([z, hw, k, c, s, t]) => ({ z, ring: hullRing(hw, k, c, s, t) }))), fbPaint()));
  // the wing (dihedral on the outer panels), its top grey, its underside white
  const WY = 6.15;
  const wingSec = (s, le, chord, t, y) => ({ s, le, chord, t, y });
  g.add(airfoil([
    wingSec(-17.2, 3.6, 2.3, 0.22, WY + 0.75), wingSec(-9.5, 4.0, 3.6, 0.5, WY + 0.25), wingSec(-1.8, 4.3, 4.8, 0.78, WY),
    wingSec(1.8, 4.3, 4.8, 0.78, WY), wingSec(9.5, 4.0, 3.6, 0.5, WY + 0.25), wingSec(17.2, 3.6, 2.3, 0.22, WY + 0.75),
  ]));
  // the wing's root fairing down to the hull's back
  const fair = bx(g, fbPaint(), 0, 5.45, 1.9, 2.2, 0.8, 4.4, 0, 2); paintAll(fair.geometry, FB_GREY);
  // (the wing's top over (x, z): its sections' upper profile — the knots of `airfoil` — between the stations)
  const WING = [[1.8, 4.3, 4.8, 0.78, WY], [9.5, 4.0, 3.6, 0.5, WY + 0.25], [17.2, 3.6, 2.3, 0.22, WY + 0.75]];
  const UPPER = [[0, 0], [0.3, 0.62], [0.7, 0.38], [1, 0.04]];
  const knot = (K, c) => { c = Math.min(1, Math.max(0, c)); let i = 0; while (i + 2 < K.length && K[i + 1][0] < c) i++; const [c0, v0] = K[i], [c1, v1] = K[i + 1]; return v0 + ((v1 - v0) * (c - c0)) / (c1 - c0); };
  const wingTop = (x, z) => {
    const s = Math.min(17.2, Math.max(1.8, Math.abs(x))), i = s <= 9.5 ? 0 : 1, A = WING[i], B = WING[i + 1], f = (s - A[0]) / (B[0] - A[0]);
    const L = (k) => A[k] + (B[k] - A[k]) * f;
    return L(4) + knot(UPPER, (L(1) - z) / L(2)) * L(3);
  };
  // four engines: nacelle, cowling ring, face; a three-bladed prop on its spinner (one mesh a prop: spun by the art)
  const props = [], SOOT = new THREE.Color(0x262625);
  for (const nx of [-8.3, -4.3, 4.3, 8.3]) {
    const ny = WY + 0.25 * Math.max(0, (Math.abs(nx) - 1.8) / 7.7) - 0.18;
    const nac = mesh(paintAll(new THREE.CylinderGeometry(0.5, 0.62, 4.6, 14), FB_GREY), fbPaint()); nac.rotation.x = Math.PI / 2; nac.position.set(nx, ny, 3.1); g.add(nac);
    const cowl = mesh(new THREE.CylinderGeometry(0.7, 0.66, 0.9, 18, 1, true), fbMetal()); cowl.rotation.x = Math.PI / 2; cowl.position.set(nx, ny, 5.75); g.add(cowl);
    const face = mesh(new THREE.CircleGeometry(0.68, 18), fbMetal()); face.position.set(nx, ny, 6.18); g.add(face);
    const parts = [new THREE.ConeGeometry(0.24, 0.55, 12).rotateX(Math.PI / 2).translate(0, 0, 0.22)];
    for (let b = 0; b < 3; b++) parts.push(new THREE.BoxGeometry(0.2, 1.42, 0.05).translate(0, 0.78, 0).rotateZ(b * (Math.PI * 2 / 3)));
    const prop = mesh(mergeGeometries(parts.map((q) => { q = q.toNonIndexed(); q.deleteAttribute('uv'); return q; }), false), fbMetal());
    prop.position.set(nx, ny, 6.45); g.add(prop); props.push(prop);
    // the exhaust's soot trailing back from the nacelle's tail over the wing's top, fading to the paint
    // (to 0.3 m short of the trailing edge there: the edge runs from z -0.5 at the root to +0.4 at the float struts)
    const fw = (Math.abs(nx) - 1.8) / 7.7, te = WING[0][1] - WING[0][2] + fw * (WING[1][1] - WING[1][2] - WING[0][1] + WING[0][2]);
    const z0 = 0.86, z1 = Math.max(z0 - 1.3, te + 0.3);
    g.add(mesh(surfacePatch((u, v) => { const x = nx + u, z = z0 + (z1 - z0) * v; return [x, wingTop(x, z) + 0.02, z]; }, [-0.2, 0.2, 2], [0, 1, 4],
      (u, v) => SOOT.clone().lerp(FB_GREY, Math.min(1, Math.max(v ** 0.8, (Math.abs(u) / 0.2) ** 2 * 0.85))), [0, 1, 0]), fbPaint(), false));
  }
  // the wing-tip floats on their struts (bottom 1.4 m over the water: clear of the mole's bollards as she passes)
  for (const sx of [-12.2, 12.2]) {
    const fl = mesh(paintAll(new THREE.CapsuleGeometry(0.42, 2.4, 6, 12), FB_WHITE), fbPaint()); fl.rotation.x = Math.PI / 2; fl.scale.set(1, 1, 0.9); fl.position.set(sx, 1.85, 3.3); g.add(fl);
    const yTop = WY + 0.25 * ((Math.abs(sx) - 1.8) / 7.7) - 0.2;
    beam(g, fbMetal(), [sx, 2.2, 3.8], [sx, yTop, 3.4], 0.09);
    beam(g, fbMetal(), [sx, 2.2, 2.6], [sx, yTop, 2.2], 0.09);
    beam(g, fbMetal(), [sx, 2.2, 3.2], [sx - Math.sign(sx) * 1.4, yTop, 3.0], 0.06);
  }
  // the tail: fin (with the RAF flash) and tailplane
  const FIN = [{ s: 4.2, le: -8.6, chord: 4.2, t: 0.34, x: 0 }, { s: 10.2, le: -11.0, chord: 2.0, t: 0.18, x: 0 }];
  g.add(airfoil(FIN, { upper: FB_SLATE, lower: FB_SLATE, vertical: true }));
  g.add(airfoil([
    { s: -5.4, le: -10.6, chord: 1.6, t: 0.16, y: 4.55 }, { s: 0, le: -9.2, chord: 3.1, t: 0.3, y: 4.55 }, { s: 5.4, le: -10.6, chord: 1.6, t: 0.16, y: 4.55 },
  ]));
  // the fin flash: red (forward), white and blue upright bands laid on each of the fin's faces (its +x face is the
  // airfoil's upper profile, its -x face the lower — the same knots as `airfoil`)
  const LOWER = [[0, 0], [0.3, -0.42], [0.7, -0.3], [1, 0.04]];
  const finSide = (sg, y, z) => {
    const f = (y - FIN[0].s) / (FIN[1].s - FIN[0].s), L = (k) => FIN[0][k] + (FIN[1][k] - FIN[0][k]) * f;
    return knot(sg > 0 ? UPPER : LOWER, (L('le') - z) / L('chord')) * L('t');
  };
  for (const sg of [-1, 1]) for (const [k, c] of [[0, 0x9a2a24], [1, 0xe6e2d6], [2, 0x1f2f5e]].map(([k, c]) => [k, new THREE.Color(c)])) {
    const za = -9.75 - k * 0.45, zb = za - 0.45;
    g.add(mesh(surfacePatch((u, v) => [finSide(sg, v, u) + sg * 0.02, v, u], [za, zb, 2], [5.2, 6.7, 4], () => c, [sg, 0, 0]), fbPaint(), false));
  }
  // turrets: nose, dorsal, tail (dark glass), the cockpit glazing on the hull's step
  const nose = mesh(new THREE.SphereGeometry(0.55, 14, 10), fbGlass()); nose.scale.set(1, 0.9, 0.8); nose.position.set(0, 3.15, 12.9); g.add(nose);
  const dor = mesh(new THREE.SphereGeometry(0.62, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), fbGlass()); dor.position.set(0, 5.52, -2.4); g.add(dor);
  const tail = mesh(new THREE.SphereGeometry(0.5, 14, 10), fbGlass()); tail.scale.set(1, 1, 1.2); tail.position.set(0, 3.55, -13.25); g.add(tail);
  // (the hull's half-beam at a station z and height y: the side's x there, read off the lofted table)
  const at = (z, y) => {
    let i = 0; while (i + 1 < st.length && st[i + 1][0] > z) i++;
    const A = st[i], B = st[Math.min(i + 1, st.length - 1)], f = A[0] === B[0] ? 0 : (A[0] - z) / (A[0] - B[0]);
    const L = (k) => A[k] + (B[k] - A[k]) * f, hw = L(1), chine = L(3), shoulder = L(4), top = L(5), mid = (shoulder + chine) / 2 + 0.2;
    if (y <= mid) return hw;
    if (y <= shoulder) return hw * (1 - 0.05 * (y - mid) / Math.max(0.01, shoulder - mid));
    return hw * (0.95 - 0.33 * Math.min(1, (y - shoulder) / Math.max(0.01, top - 0.14 - shoulder)));
  };
  // the cockpit's side windows and the windscreen (thin glass slabs set into the hull's shoulder: no coplanar faces)
  for (const sg of [-1, 1]) for (const wz of [10.9, 10.1]) bx(g, fbGlass(), sg * at(wz, 4.62), 4.42, wz, 0.12, 0.4, 0.7, 0, 1);
  const ws = bx(g, fbGlass(), 0, 4.78, 11.25, 1.7, 0.42, 0.12, 0, 1); ws.rotation.x = -0.75;
  // the hull's side windows, the boarding door (starboard, forward of the wing), the roundels: aft of the wing between
  // the after windows (clear of every pane), a C1 roundel 1.6 m across laid on the hull's side, following its curve
  const RINGS = [[0.82, 1, 0xd9b52a], [0.5, 0.82, 0x1f2f5e], [0.4, 0.5, 0xe6e2d6], [0, 0.4, 0x9a2a24]].map(([a, b, c]) => [a, b, new THREE.Color(c)]);
  const RZ = -3.1, RY = 2.75, RR = 0.8;
  for (const sg of [-1, 1]) {
    for (const wz of [8.2, 7.0, -0.6, -1.8, -4.4]) bx(g, fbGlass(), sg * at(wz, 3.55), 3.38, wz, 0.1, 0.34, 0.42, 0, 1);
    for (const [r0, r1, c] of RINGS) {
      g.add(mesh(surfacePatch((th, r) => { const z = RZ + r * RR * Math.cos(th), y = RY + r * RR * Math.sin(th); return [sg * (at(z, y) + 0.02), y, z]; },
        [0, Math.PI * 2, 32], [r0, r1, r0 > 0 ? 1 : 2], () => c, [sg, 0, 0]), fbPaint(), false));
    }
  }
  const door = bx(g, fbPaint(), -at(7.6, 2.15), 1.38, 7.6, 0.1, 1.55, 1.05, 0, 1); paintAll(door.geometry, new THREE.Color(0x2a2e31)); // the boarding door
  // the aerials: a mast on the hull's back and the wire to the fin
  cyl(g, fbMetal(), 0, 5.55, 6.4, 0.04, 1.1, 5);
  beam(g, fbMetal(), [0, 6.6, 6.4], [0, 9.6, -10.4], 0.015);
  bakeByMaterial(g, props);
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  g.userData.props = props;
  return g;
}
