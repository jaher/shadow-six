/**
 * Clothesline (M3 §3.4: the Spy's German uniform hangs on a line at the east camp) — two weathered T-posts, a sagging
 * hemp line, wooden pegs and Verlet-cloth laundry that moves with the mission wind (step 4w): the officer's field tunic
 * and trousers with his peaked cap hung between them by its chin strap (children of 'clothesline_uniform', hidden once
 * taken; the Spy takes them one by one, art/spy-actions.js), plus a shirt and a towel either side that stay.
 * LAUNDRY is the layout the sim reads too (abilities/spy-actions.js: where she stands to take it, where she dresses).
 * @module art/clothesline
 */
import * as THREE from 'three';
import { serviceCap } from './line-cap.js';
import { UniformCloth, uniformMaterial } from './line-wool.js';
import { VerletCloth, registerCloth } from './cloth.js';
import { dressingMaterial } from './dressing.js';

const C = {};
const HAS_DOM = typeof document !== 'undefined';

/**
 * Line layout (line-local x along the line, m): the uniform in the middle — tunic, cap, trousers — the household
 * laundry either side. standOff: the Spy takes the uniform standing this far off the line in front of the cap (the
 * near edges of the tunic and the trousers then hang a hand's breadth either side of her).
 */
export const LAUNDRY = Object.freeze({ span: 4.2, H: 1.85, towel: -1.22, tunic: -0.62, cap: -0.14, trousers: 0.3, shirt: 0.88, standOff: 0.42 });

/** Sag of the loaded line at line-local x (m below the post tops' line). */
export const sagAt = (x, span = LAUNDRY.span) => 0.12 * (1 - Math.pow((2 * x) / span, 2));
/** Height of the line (m, line-local y) at x. */
export const lineY = (x, span = LAUNDRY.span) => LAUNDRY.H - 0.05 - sagAt(x, span);

function canvasTex(key, W, H, draw) {
  if (C[key] !== undefined) return C[key];
  if (!HAS_DOM) return (C[key] = null);
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  draw(g, W, H);
  // woven noise
  const img = g.getImageData(0, 0, W, H), px = img.data;
  let s = 99991;
  for (let k = 0; k < px.length; k += 4) {
    if (!px[k + 3]) continue;
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    const n = ((s >>> 8) / 16777216 - 0.5) * 16;
    px[k] += n; px[k + 1] += n; px[k + 2] += n;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return (C[key] = t);
}

/** Field grey of the officer's cloth (the disguise outfit's tunic and breeches). */
export const FIELD_GREY = '#6b6f5f';

export const GARMENTS = {
  tunic: { w: 0.62, h: 0.78, col: FIELD_GREY, density: 0.35 },
  trousers: { w: 0.5, h: 0.95, col:'#62665a', density: 0.35 },
  shirt: { w:.55, h:.7, col:'#d7d2c4', density:.3 },
  towel: { w: 0.5, h: 0.8, col: '#cfc7b3', density: 0.45, draw(g, W, H) {
    g.fillStyle = '#cfc7b3'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#7a5040'; g.fillRect(0, H * 0.08, W, H * 0.04); g.fillRect(0, H * 0.88, W, H * 0.04);
  } },
  // M8 art pass (the depot's washing line, K's "curtain" that blocks sight): bed sheets, a striped blanket, a galabiya
  sheet: { w: 1.05, h: 1.5, col: '#e4dfd2', density: 2.2, pegs: true, flutter: 0.2, draw(g, W, H) {
    g.fillStyle = '#e4dfd2'; g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgba(160,150,128,0.35)'; g.fillRect(0, H * 0.94, W, H * 0.06); // dust-dulled hem
    g.strokeStyle = 'rgba(150,140,120,0.35)'; g.lineWidth = 2; g.beginPath(); g.moveTo(W * 0.5, 0); g.lineTo(W * 0.52, H); g.stroke(); // fold crease
  } },
  blanket: { w: 0.95, h: 1.35, col: '#8a5a3a', density: 3.0, pegs: true, flutter: 0.15, draw(g, W, H) {
    g.fillStyle = '#9a6a44'; g.fillRect(0, 0, W, H);
    for (const [y, c] of [[0.1, '#3c3a50'], [0.16, '#d9c9a4'], [0.8, '#d9c9a4'], [0.86, '#3c3a50']]) { g.fillStyle = c; g.fillRect(0, H * y, W, H * 0.04); }
  } },
  galabiya: { w: 0.7, h: 1.3, col: '#b9c3c4', density: 1.6, flutter: 0.3, draw(g, W, H) {
    g.fillStyle = '#b9c3c4';
    g.beginPath(); g.moveTo(0, 0); g.lineTo(W, 0); g.lineTo(W, H * 0.3); g.lineTo(W * 0.8, H * 0.32); g.lineTo(W * 0.86, H);
    g.lineTo(W * 0.14, H); g.lineTo(W * 0.2, H * 0.32); g.lineTo(0, H * 0.3); g.closePath(); g.fill();
  } },
};
/** Particle grid of a garment (columns × rows; PlaneGeometry order: row-major from the top row). */
export const GRID = Object.freeze({ nx: 7, ny: 9 });
/** Pegged top-row columns. */
export const PEGS = Object.freeze([0, 3, GRID.nx - 1]);

export function garmentMaterial(kind) {
  if (kind === 'tunic' || kind === 'trousers' || kind === 'shirt') return { m: uniformMaterial(kind) };
  const key = 'mat_' + kind;
  if (C[key]) return C[key];
  const G = GARMENTS[kind], map = canvasTex(kind, 128, Math.round(128 * G.h / G.w), G.draw);
  const m = new THREE.MeshStandardMaterial({ color: map ? 0xffffff : G.col, map, roughness: 0.95, side: THREE.DoubleSide, alphaTest: 0.5, transparent: false });
  m.name = 'laundry_' + kind;
  m.userData.snowCover = true;
  const d = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: 0.5, side: THREE.DoubleSide });
  return (C[key] = { m, d });
}

/**
 * One garment cloth, top edge at local y = 0, centred on x (a fresh Verlet cloth pinned at PEGS, not registered with
 * the wind tick). @returns {THREE.Mesh} mesh.userData: {cloth, kind, pegs (pinned particle indices)}
 */
export function makeGarment(kind, x = 0, sag = 0) {
  const G = GARMENTS[kind], { nx, ny } = GRID;
  const geo = new THREE.PlaneGeometry(G.w, G.h, nx - 1, ny - 1);
  geo.translate(x, -G.h / 2 - sag, 0);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(x, -G.h / 2, 0), Math.hypot(G.w, G.h) + 0.6);
  const pegList = G.pegs ? Array.from({ length: nx }, (_, i) => i) : PEGS; // sheets: pegged along the whole hem
  const pegs = new Set(pegList);
  const tailored = kind === 'tunic' || kind === 'trousers' || kind === 'shirt';
  const options = { nx, ny, pinned: (i, j) => j === 0 && pegs.has(i), density: G.density, damping: 0.02, flutter: G.flutter ?? 0.5 };
  const cloth = tailored ? new UniformCloth(geo,options,kind) : new VerletCloth(geo.attributes,options);
  const { m, d } = garmentMaterial(kind);
  const mesh = new THREE.Mesh(cloth.surface || geo, m);
  if (d) mesh.customDepthMaterial = d;
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.name = 'laundry_' + kind; // (heavy cotton sheets hang, they do not fly)
  mesh.userData.cloth = cloth; mesh.userData.kind = kind; mesh.userData.pegs = pegList.map((i) => i);
  return mesh;
}

/** One pegged garment on the line (registered with the wind tick). */
function garment(kind, x, sag) {
  const mesh = makeGarment(kind, x, sag);
  registerCloth(mesh, mesh.userData.cloth);
  return mesh;
}

const _wood = () => (C.wood ??= dressingMaterial('beam')); // weathered timber (placeholder-art pass: was a flat colour)
const _rope = () => (C.rope ??= dressingMaterial('burlap')); // hemp line (textured)
/** Band at the origin, +z towards the visor. */
export function makeOfficerCap() {
  return serviceCap();
}

/** Wooden pegs at the garments' pinned corners (one merged mesh). */
function pegMesh(list) {
  const parts = [];
  for (const [x, y] of list) {
    // One-piece turned hardwood dolly peg, rounded head and a split
    // shank straddling the rope. All dimensions here are millimetres.
    const head = new THREE.LatheGeometry([[0,6],[10,6],[9,14],[6,18],[8,21],[10,25],[9,30],[6,34],[0,35]]
      .map(([r,h]) => new THREE.Vector2(r*.001,h*.001)), 10);
    parts.push(head.translate(x,y,0));
    for (const side of [-1,1]) {
      const fork = new THREE.CylinderGeometry(0.006,0.0037,0.064,8);
      fork.rotateX(-side*.033);
      parts.push(fork.translate(x,y-.024,side*.006));
    }
  }
  const geo = mergeParts(parts);
  const m = new THREE.Mesh(geo, _wood());
  m.name = 'clothesline_pegs'; m.castShadow = false;
  return m;
}
function mergeParts(list) {
  let n = 0, ni = 0;
  for (const g of list) { n += g.attributes.position.count; ni += g.index.count; }
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2), idx = new Uint16Array(ni);
  let o = 0, oi = 0;
  for (const g of list) {
    pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); uv.set(g.attributes.uv.array, o * 2);
    for (let k = 0; k < g.index.count; k++) idx[oi + k] = g.index.array[k] + o;
    o += g.attributes.position.count; oi += g.index.count;
    g.dispose();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geo.setIndex(new THREE.BufferAttribute(idx, 1));
  return geo;
}

/** Local transform of the cap hung on the line by a peg through its strap: the visor down, the crown out to +z. */
export function hangCap(cap, x) {
  cap.position.set(x, lineY(x) - 0.181, 0.013);
  cap.rotation.set(.88, .31, .23); // the band's back edge up at the peg
  return cap;
}

/**
 * @param {{uniform?:boolean, sheets?:boolean, span?:number, seed?:number}} [o] span: post spacing (m); sheets: a line of
 *   sheets and blankets (no uniform)
 * @returns {THREE.Group} line along local X, posts at ±span/2; child 'clothesline_uniform' holds the uniform
 *   ('laundry_tunic', 'laundry_trousers' cloths and 'laundry_cap')
 */
export function makeClothesline(o = {}) {
  const span = o.span ?? LAUNDRY.span, H = o.sheets ? 2.0 : LAUNDRY.H, g = new THREE.Group();
  const lineAt = (x) => H - 0.05 - sagAt(x, span); // = lineY(x, span) at the standard height
  g.name = 'clothesline';
  for (const sx of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, H + 0.1, 20), _wood());
    post.position.set((sx * span) / 2, (H + 0.1) / 2, 0); post.castShadow = true;
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.5), _wood());
    bar.position.set((sx * span) / 2, H - 0.05, 0); bar.castShadow = true;
    g.add(post, bar);
  }
  const pts = [];
  for (let k = 0; k <= 12; k++) { const x = -span / 2 + (span * k) / 12; pts.push(new THREE.Vector3(x, lineAt(x), 0)); }
  const line = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 36, 0.0043, 12), _rope());
  line.name = 'clothesline_rope';
  g.add(line);
  const pegAt = [];
  const hang = (kind, x, parent) => {
    const m = garment(kind, x, 0);
    m.position.y = lineAt(x);
    parent.add(m);
    const G = GARMENTS[kind];
    for (const i of m.userData.pegs) { const px = x - G.w / 2 + (G.w * i) / (GRID.nx - 1); pegAt.push([px, lineAt(px)]); }
    return m;
  };
  const uni = new THREE.Group(); uni.name = 'clothesline_uniform';
  if (o.uniform !== false) {
    hang('tunic', LAUNDRY.tunic, uni); hang('trousers', LAUNDRY.trousers, uni);
    const cap = hangCap(makeOfficerCap(), LAUNDRY.cap); cap.name = 'laundry_cap';
    uni.add(cap);
    pegAt.push([LAUNDRY.cap, lineAt(LAUNDRY.cap)]);
  }
  g.add(uni);
  if (o.sheets) { // a full line of sheets and blankets edge to edge (a sight screen)
    const kinds = ['sheet', 'blanket', 'sheet', 'galabiya', 'sheet'];
    let x = -span / 2 + 0.15, k = 0;
    while (x < span / 2 - 0.4) { const kind = kinds[k++ % kinds.length], w = GARMENTS[kind].w; hang(kind, Math.min(x + w / 2, span / 2 - w / 2 - 0.1), g); x += w + 0.06; }
  } else { hang('towel', LAUNDRY.towel, g); hang('shirt', LAUNDRY.shirt, g); }
  g.add(pegMesh(pegAt));
  return g;
}
