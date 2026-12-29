import { MathUtils, Vector3 } from 'three';
import { due, runSliced } from '../engine/slice.js';

// The shop atlas has three square cells across, in reading order from the top left.
const trades = ['cafe', 'boucherie', 'boulangerie', 'librairie', 'pharmacie', 'hotel'];
const stockLevels = [.65, .1, .92, .4];
const inset = .035; // Leave the cell edge out of the filtered image, including at oblique angles.

// Stable per opening. Never consume a mission or placement random number.
function variation(n) {
  const v = Math.imul(n ^ (n >>> 9), 0x9e3779b1);
  return ((v ^ (v >>> 16)) >>> 0) / 4294967296;
}

// Each rectangular case and sign has six private vertices after parisGLBGeometry.
// Use world positions: the quantized GLB nodes have independent scales and origins.
function boards(mesh, trade) {
  const { position } = mesh.geometry.attributes, out = [];
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  for (let i = 0; i + 5 < position.count; i += 6) {
    a.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
    b.fromBufferAttribute(position, i + 1).applyMatrix4(mesh.matrixWorld);
    c.fromBufferAttribute(position, i + 2).applyMatrix4(mesh.matrixWorld);
    const width = Math.hypot(b.x - a.x, b.z - a.z);
    if (width < .1 || c.y <= a.y) continue;
    out.push({ i, x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, nx: (a.z - b.z) / width, nz: (b.x - a.x) / width,
      width, aspect: width / (c.y - a.y), trade, panes: trade === undefined ? null : [] });
  }
  return out;
}

// Select a different composition, including shorter shop names, after
// the fascia has been fitted below the balcony and between corner towers.
export function letterBoard(s) {
  const { uv } = s.mesh.geometry.attributes;
  const aspect = s.w / s.h;
  const span = aspect < 8.18 ? 0 : aspect < 10.94 ? 1 : 2;
  const du = [281, 374, 503][span] / 1024;
  const v = trades.indexOf(s.key.slice(5)) * 3 + span + .5;
  for (let k = 0; k < 6; k++) {
    uv.setXY(s.i + k, .5 + (k === 1 || k === 2 || k === 4 ? du : -du),
      (v + (k === 0 || k === 1 || k === 3 ? 40 : -40) / 96) / 18);
  }
  uv.needsUpdate = true;
}

function display(uv, pane, trade, x, y, w, h) {
  const u = trade % 3 + x, v = Math.floor(trade / 3) + y;
  // Bottom left, bottom right, top right. Bottom left, top right, top left.
  for (let k = 0; k < 6; k++) {
    uv.setXY(pane.i + k, (u + (k === 1 || k === 2 || k === 4 ? w : 0)) / 3,
      (v + (k === 0 || k === 1 || k === 3 ? h : 0)) / 2);
  }
}

// A single bay fits the whole width or height, favouring the counter. Wider
// shops share one view across two adjoining panes. Further pairs show another
// level of the same counter. Both dimensions are in square atlas cells.
function dress(uv, trade, a, b, level) {
  const ratio = a.aspect + (b?.aspect ?? 0), seed = variation(a.i + 17);
  const h = (1 - 2 * inset) / Math.max(1, ratio);
  const x = inset + (1 - 2 * inset - ratio * h) * (.38 + .24 * seed);
  const y = inset + (1 - 2 * inset - h) * (level + .12 * (seed - .5));
  display(uv, a, trade, x, y, a.aspect * h, h);
  if (b) display(uv, b, trade, x + a.aspect * h, y, b.aspect * h, h);
}

// The display is on the sign plane. The door glass sits a further
// 40–45 mm towards the viewer. Both belong to the nearest aligned fascia.
function neighbour(p, signs, offset) {
  let owner, distance = 20;
  for (const s of signs) {
    if (p.nx * s.nx + p.nz * s.nz < .999) continue;
    const dx = p.x - s.x, dz = p.z - s.z;
    // A few mm of position quantization plus the sign's 5 mm offset. Long
    // storefronts can extend more than ten metres either side of the sign.
    if (Math.abs(dx * s.nx + dz * s.nz - offset) > .03) continue;
    const along = dx * s.nz - dz * s.nx;
    if (Math.abs(along) < distance) {
      owner = s;
      distance = Math.abs(along);
      p.along = along;
    }
  }
  return owner;
}

function* vitrines(mesh, signs) {
  const uv = mesh.geometry.attributes.uv;
  for (const p of boards(mesh)) {
    if ((p.i & 127) === 0 && due()) yield;
    const owner = neighbour(p, signs, 0);
    if (owner) owner.panes.push(p);
    else {
      // The six skyline chunks have no shop signs. Sample one room per opening.
      const trade = Math.floor(variation(p.i + 1) * trades.length);
      dress(uv, trade, p, null, stockLevels[0]);
    }
  }
  for (const { trade, panes } of signs) {
    panes.sort((a, b) => a.along - b.along);
    for (let i = 0; i < panes.length; i += 2) {
      dress(uv, trade, panes[i], panes[i + 1], stockLevels[(i / 2) % stockLevels.length]);
    }
  }
  uv.needsUpdate = true;
}

// Four different encodings for the authored glass boxes, using their
// private face vertices. U in [0, 1] is an apartment, [1, 2] a shop door,
// [-3, -2] a street lantern. Opaque returns and caps keep the -1 sentinel.
function* casements(mesh, signs) {
  const { index, attributes: { position, uv } } = mesh.geometry;
  if (!index) return;
  uv.array.fill(-1);
  // Measure in metres to skip the box returns, caps and lamps. The GLBs
  // store interleaved quantized triples or plain floats after coplanar fixes.
  // Fold their uniform scale and normalization into one factor per mesh.
  const p = position.array, ids = index.array;
  const stride = position.data?.stride ?? position.itemSize, offset = position.offset ?? 0;
  const scale = mesh.scale.x * (position.normalized ? MathUtils.denormalize(1, p) : 1);
  for (let i = 0; i + 5 < index.count; i += 6) {
    if ((i & 2047) === 0 && due()) yield;
    const a = ids[i], b = ids[i + 1], c = ids[i + 2], d = ids[i + 5];
    const start = a * stride + offset;
    const height = (p[b * stride + offset + 1] - p[start + 1]) * scale;
    if (height < .425 || height > 2.7) continue;
    const end = d * stride + offset;
    const dx = (p[start] - p[end]) * scale;
    const dz = (p[start + 2] - p[end + 2]) * scale;
    const w2 = dx * dx + dz * dz;
    if (w2 > 3.24 || ids[i + 3] !== a || ids[i + 4] !== c) continue;
    if (height < .45 && w2 < .05) {
      // Six tapered sides of the 44 cm réverbères, clear of flat end caps.
      uv.setXY(a, -2, 1); uv.setXY(b, -2, 0);
      uv.setXY(c, -3, 0); uv.setXY(d, -3, 1);
      continue;
    }
    if (w2 < .09 || height < .45) continue;
    let store;
    const y = p[start + 1] * scale + mesh.position.y;
    if (signs.length && y > .92 && y < 1 && height > .83 && height < .92) {
      const r = 1 / Math.sqrt(w2);
      const point = {
        x: (p[start] + p[end]) * .5 * scale + mesh.position.x,
        z: (p[start + 2] + p[end + 2]) * .5 * scale + mesh.position.z,
        nx: -dz * r, nz: dx * r,
      };
      store = neighbour(point, signs, .04);
    }
    const cell = store?.trade ?? Math.floor(variation(i + 1) * 4);
    const n = store ? 3 : 2;
    const u = (store ? 1 : 0) + (cell % n) / n, v = Math.floor(cell / n) / 2;
    // A door looks through a smaller portion of the same room at eye level.
    const width = store ? .39 * Math.sqrt(w2) / height : 1 - 2 * inset;
    const l = u + (.5 - .5 * width) / n, r = l + width / n;
    const y0 = v + (store ? .115 : inset / 2);
    const y1 = v + (store ? .310 : (1 - inset) / 2);
    // Viewed from outside the building the winding is BR TR TL BR TL BL.
    uv.setXY(a, r, y1); uv.setXY(b, r, y0);
    uv.setXY(c, l, y0); uv.setXY(d, l, y1);
  }
  uv.needsUpdate = true;
}

export function streetBlock(file) {
  return file.startsWith('paris_ilots_') || file.startsWith('haussmann_');
}

/** Once per city-block template after the coplanar plan and before caching.
 * Only UVs change. Room maps are also used by landmarks so leave their repeats alone. */
export function fitParisWindows(root, file) {
  if (!streetBlock(file)) return;
  root.updateMatrixWorld(true);
  const signs = [], rooms = [];
  let shop;
  root.traverse(mesh => {
    if (!mesh.isMesh || !mesh.geometry?.attributes.uv) return;
    const name = mesh.material?.name?.replace(/^paris:/, '');
    if (name === 'glass_shop') shop = mesh;
    else if (name === 'glass_dark' || name === 'glass_warm' || name === 'glass_dormer') rooms.push(mesh);
    else if (name?.startsWith('sign_')) {
      const trade = trades.indexOf(name.slice(5));
      if (trade >= 0) signs.push(...boards(mesh, trade));
    }
  });
  return runSliced((function* () {
    if (shop) yield* vitrines(shop, signs);
    for (const mesh of rooms) yield* casements(mesh, signs);
  })());
}
