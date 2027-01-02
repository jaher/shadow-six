/**
 * Procedural castle kit (M21 Gundelfingen art pass): limestone curtain walls with a battered talus, string course,
 * corbelled crenellated parapets and wall-walk flags; masonry terraces with coping; round and square towers with
 * slate cones; twin-tower gatehouses with a pointed arch and a raised portcullis; timber moat bridges; castle ranges.
 * Everything is sized from the mission's gameplay data (wall polylines, level polygons, footprints), so the art
 * never moves a cell. Geometry is accumulated per material into one merged mesh per structure (few draw calls),
 * textured from the shared library (box-projected world UVs) and shaded by a COLOR_0 grime/tone field.
 * Node (unit tests): plain colours, no textures.
 * @module art/castle-kit
 */
import * as THREE from 'three';
import { libTextureURL } from './building-library.js';
import { rng, seedOf, fbm } from './dressing.js';
import { scopedMemo, pendingTextureBytes } from '../engine/scoped-assets.js';
import { antiTile } from './anti-tiling.js';
import { loadCompressedTexture } from '../engine/texture-memory.js';
import { registerHdTexture } from '../engine/hd-textures.js';
import { windowParts } from './castle-apertures.js';
import { light, radialLight } from './castle-lights.js';
import { weatherTrim } from './fort-trim.js';
import { oldGlass, crownGlass } from './fort-glass.js';
import { creaseNormals } from './round-roofs.js';

const HAS_DOM = typeof document !== 'undefined';

/** material key → [library set, tint, flat colour, metres per tile, normal strength, metalness and roughness overrides]. */
export const CASTLE_SETS = {
  ashlar: ['ashlar_limestone', 0xb9b2a3, 0x8f8a7a, 2.2, 1.3],
  rubble: ['rubble_stone', 0xc9c3b4, 0x7c776a, 2.0, 1.3],
  ruinStone: ['rubble_stone', 0xbdbcb7, 0x77756f, 1.8, 1.4], // M3's ruined watchtower and wall: grey Norwegian fieldstone (art/ruin-tower.js)
  field: ['fieldstone_grey', 0xd0cbc0, 0x7f7a70, 1.7, 1.2],
  dressed: ['limestone_smooth', 0xcdc6b6, 0x9a9484, 2.0, 0.8],
  flags: ['ashlar', 0xcfcbc2, 0x77746b, 2.6, 1.0],
  paving: ['patio_flags', 0xa9a59a, 0x77746b, 3.0, 1.0],
  setts: ['setts_granite', 0xd6d2c8, 0x6e6b64, 2.4, 1.0],
  slate: ['roof_slate', 0xa9b0bd, 0x3d4552, 3.0, 1.0],
  plaster: ['plaster_rough', 0xe6dfcf, 0xb0a891, 2.0, 0.8],
  timber: ['timber_beam', 0x9a8670, 0x4f4034, 1.5, 1.0],
  planks: ['deck_planks', 0xb0a089, 0x5c4c3a, 2.0, 1.0],
  boards: ['boards_weathered', 0xb5a58e, 0x5d4c3b, 2.4, 1.0],
  // Separate packed steel maps for rubbed edges and the dielectric
  // field-grey lacquer. Small objects need a shorter sample span.
  blued: ['steel_galv', 0x97a6b2, 0x41494f, .42, .27, .81, .54],
  lacquer: ['paint_metal', 0x58634c, 0x49523f, .49, .48, 0, 1.4],
  sod: ['sod', 0xb7b399, 0x59613d, 1.14, .43],
  iron: ['cast_iron', 0x6a6a68, 0x333333, 1.0, 0.6],
  lead: ['bitumen_felt', 0x9a9a98, 0x4a4b4c, 2.0, 0.6],
  moss: ['turf_grass', 0x8e9a74, 0x4f5a3a, 2.0, 0.8],
  canvas: ['tent_canvas', 0xa8a58a, 0x77745d, 4.0, 0.8],
  paint: ['steel_painted', 0x8a8f7e, 0x5d6253, 1.5, 0.7],     // Wehrmacht field grey (dunkelgrau RAL 7021 weathered)
  rubber: ['cast_iron', 0x3a3a3a, 0x222222, 1.0, 0.5],
  signal: ['steel_painted', 0xc8382a, 0x9a2a1e, 1.5, 0.6],   // signal red (lever handles, warning bands)
  // M21 second art pass (art/m21-dressing.js): spruce bark, the pale end grain of fresh-cut logs, filled sandbags, sand
  bark: ['log_hewn', 0x8c7a64, 0x4d4236, 1.3, 1.3],
  endgrain: ['plaster_rough', 0xead2a2, 0xc9ab78, 0.6, 0.5],
  burlap: ['burlap_bag', 0xcfc2a0, 0x8a7d5f, 0.8, 1.1],
  sand: ['sand', 0xc9b998, 0x9a8a6a, 1.6, 0.9],
};

const TEX = new Map(), MATS = new Map();
let FROST = 0, TONE = null;
/** Hoar frost on up-facing surfaces of everything built from now on (0 = none; M21's frost theater ~0.3). */
export function setCastleFrost(v) { FROST = Math.max(0, Math.min(1, v || 0)); }
/** A per-material brightness on the vertex colours of everything built from now on ({mat: k}; null = none): M21's
 *  well-kept limestone reads against the winter ground (castle pass review 2026-11-11: "dark and flat" overview). */
export function setCastleTone(t) { TONE = t || null; }
let FACES = false;
/**
 * M21's towers drawn whole (user 2026-12-06: "I still see through the Valhalla towers when looking from behind"): while
 * on, the builders draw every face the right way round where they had it backwards (an arch's voussoir rings, their top
 * edges and its soffit faced into the masonry: the dressed ring culled from both faces, the notches between the
 * stepped slices see-through) and close what they left open (a terrace face where a body covers only part of the
 * edge; M21's towers and keep, art/m21-castle.js). Off by default: every other build is as before. M21 builds the
 * pieces gameplay measures both ways (art/castle-faces.js: gameplay measures the build without).
 */
export function setCastleFaces(v) { FACES = !!v; }
/** Is FACES on (art/m21-castle.js reads it for its own towers)? */
export const castleFaces = () => FACES;
function tex(file, srgb) {
  const { url, hd } = libTextureURL(file); // (hd: the full copy, after the loading screen — engine/hd-textures.js)
  // mission-scoped (engine/scoped-assets.js): freed once no kept mission uses it
  return scopedMemo('castle:tex', TEX, url + (srgb ? '|s' : ''), () => {
    const t = loadCompressedTexture(url); // BC7 / ASTC on the GPU (engine/gpu-compress.js)
    if (hd) registerHdTexture(t, hd);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, { bytes: pendingTextureBytes, free: (t) => t.dispose() });
}

/** Shared castle material (vertex colours on: the grime field multiplies the albedo). */
export function castleMaterial(name, reveal = false, shadowSide = null) {
  const set = CASTLE_SETS[name] || CASTLE_SETS.ashlar;
  const key = `${name}|${shadowSide??''}|${reveal?'cut':''}|${HAS_DOM ? libTextureURL(`${set[0]}_diff.jpg`).url : 'node'}`;
  return scopedMemo('castle:mat', MATS, key, () => {
    const m = makeCastleMaterial(name, set, reveal);
    if (shadowSide != null) m.shadowSide = shadowSide;
    return m;
  }, { free: (m) => m.dispose() });
}

function makeCastleMaterial(name, set, reveal) {
  if (name === 'lanternGlass') return new THREE.MeshStandardMaterial({
    color: 0xc8d8ce, transparent: true, opacity: .53, roughness: .19, envMapIntensity: 1.65,
    normalMap: HAS_DOM ? tex('glass_dirty_nor.jpg', false) : null,
    normalScale: new THREE.Vector2(.38, .38), roughnessMap: HAS_DOM ? tex('glass_dirty_arm.jpg', false) : null,
  });
  if (name === 'roundels') return crownGlass(tex);
  if (name === 'leaded') return oldGlass(tex);
  const [file, tint, flat, , nrm, metalness, roughness = 1] = set;
  let m;
  if (!HAS_DOM) m = new THREE.MeshStandardMaterial({ color: flat, roughness: 0.9, vertexColors: true });
  else {
    const arm = tex(`${file}_arm.jpg`, false);
    m = new THREE.MeshStandardMaterial({
      color: tint, map: tex(`${file}_diff.jpg`, true), normalMap: tex(`${file}_nor.jpg`, false),
      normalScale: new THREE.Vector2(nrm, nrm), roughnessMap: arm, metalnessMap: arm, aoMap: null,
      roughness, metalness: metalness ?? (name === 'iron' || name === 'paint' || name === 'signal' ? 0.6 : 0.0),
      vertexColors: true,
    });
    antiTile(m, { lib: file, grime: 0.35, grain: reveal && name==='dressed' ? [.53,1.34] : null });
    if (reveal) weatherTrim(m,name==='iron');   // the castle's own grime field is in the vertex colours
  }
  m.name = `castle:${name}`;
  return m;
}

/** Signed area of an (x, z) polygon (> 0: counter-clockwise with x right, z up). */
export const area2 = (p) => p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) / 2;
/** The polygon in counter-clockwise order (math sense in x/z; the outward side of edge a→b is its right). */
export const ccw = (p) => (area2(p) < 0 ? p.slice().reverse() : p);

/**
 * Triangle accumulator: primitives in world (or any common) coordinates, grouped by material key. `build()` returns
 * one Group with one mesh per material: box-projected UVs (metres / tile) from the flat face normals, crease-angle
 * smoothed shading normals (round towers and cones shade round, 90° corners stay hard), COLOR_0 tone + grime.
 */
export class Geo {
  constructor(seed = 1) { this.parts = new Map(); this.R = rng(seedOf(seed)); this.seed = seedOf(seed) % 997; }
  _arr(mat) { if (!this.parts.has(mat)) this.parts.set(mat, { pos: [], tone: [], uv: [] }); return this.parts.get(mat); }
  /** One triangle; `tone` multiplies its vertex colour (per-block variation). `uv` (optional): explicit [u, v] in
   * metres per vertex — overrides the box projection in build() (for faces whose slope sits off the world axes). */
  tri(mat, a, b, c, tone = 1, uv = null) {
    const A = this._arr(mat);
    A.pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    A.tone.push(tone, tone, tone);
    if (uv) A.uv.push(uv[0], uv[1], uv[2]); else A.uv.push(null, null, null);
  }
  /** Quad a-b-c-d (counter-clockwise seen from outside). */
  quad(mat, a, b, c, d, tone = 1) { this.tri(mat, a, b, c, tone); this.tri(mat, a, c, d, tone); }
  /** Quad with explicit per-corner UVs in metres ([u, v] per corner, same order as the vertices). */
  quadUV(mat, a, b, c, d, uv, tone = 1) { this.tri(mat, a, b, c, tone, [uv[0], uv[1], uv[2]]); this.tri(mat, a, c, d, tone, [uv[0], uv[2], uv[3]]); }
  /** Hexahedron from 8 corners: bottom ring p0..p3 (CCW from above), top ring p4..p7. */
  hexa(mat, p, tone = 1, { bottom = false, top = true } = {}) {
    const [a, b, c, d, e, f, g, h] = p;
    if (bottom) this.quad(mat, a, d, c, b, tone);
    if (top) this.quad(mat, e, f, g, h, tone);
    this.quad(mat, a, b, f, e, tone); this.quad(mat, b, c, g, f, tone);
    this.quad(mat, c, d, h, g, tone); this.quad(mat, d, a, e, h, tone);
  }
  /** Oriented box: centre, size (sx along heading `rot`, sy up, sz across), rot = heading in the x/z plane. */
  box(mat, cx, cy, cz, sx, sy, sz, rot = 0, tone = 1, taper = 0, { bottom = false } = {}) {
    const c = Math.cos(rot), s = Math.sin(rot), hx = sx / 2, hz = sz / 2;
    const P = (lx, ly, lz, k) => { const t = ly > 0 ? 1 - taper * k : 1; return [cx + lx * t * c - lz * t * s, cy + ly, cz + lx * t * s + lz * t * c]; };
    const y0 = -sy / 2, y1 = sy / 2;
    this.hexa(mat, [P(-hx, y0, -hz), P(-hx, y0, hz), P(hx, y0, hz), P(hx, y0, -hz),
      P(-hx, y1, -hz, 1), P(-hx, y1, hz, 1), P(hx, y1, hz, 1), P(hx, y1, -hz, 1)], tone, { bottom });
  }
  /** Vertical prism over a CCW (x, z) polygon from y0 to y1 (top cap; sides; optional bottom). */
  prism(mat, poly, y0, y1, tone = 1, { top = true, sides = true, sideMat = null } = {}) {
    poly = ccw(poly);
    const n = poly.length;
    // (top cap: triangulated, not a fan — a fan is only correct for convex outlines, and a concave terrace
    // (T_wb's gatehouse-forecourt notch, T_sw's re-cut deck) fans its cap across the notch, a triangle of
    // pavement floating over the stairs below. Same triangulation as flatPoly, same winding.)
    if (top && n >= 3) {
      const tris = THREE.ShapeUtils.triangulateShape(poly.map((q) => new THREE.Vector2(q[0], q[1])), []);
      for (const [a, b, c] of tris) this.tri(mat, [poly[a][0], y1, poly[a][1]], [poly[c][0], y1, poly[c][1]], [poly[b][0], y1, poly[b][1]], tone);
    }
    if (sides) for (let i = 0; i < n; i++) {
      const p = poly[i], q = poly[(i + 1) % n];
      this.quad(sideMat || mat, [p[0], y0, p[1]], [p[0], y1, p[1]], [q[0], y1, q[1]], [q[0], y0, q[1]], tone);
    }
  }
  /** Frustum / cylinder / cone along +y: centre (x, y, z), radii r0 (bottom) r1 (top), height h, `seg` sides. */
  cyl(mat, x, y, z, r0, r1, h, seg = 12, tone = 1, { caps = true, a0 = 0, arc = Math.PI * 2 } = {}) {
    const full = arc >= Math.PI * 2 - 1e-6;
    const ring = (r, yy) => Array.from({ length: seg + (full ? 0 : 1) }, (_, k) => {
      const a = a0 + (arc * k) / seg; return [x + Math.cos(a) * r, yy, z + Math.sin(a) * r];
    });
    const A = ring(r0, y), B = ring(r1, y + h), m = A.length;
    for (let k = 0; k < (full ? m : m - 1); k++) {
      const k1 = (k + 1) % m;
      if (r1 > 1e-4) this.quad(mat, A[k], B[k], B[k1], A[k1], tone);
      else this.tri(mat, A[k], B[k], A[k1], tone);
    }
    if (caps && full && r1 > 1e-4) for (let k = 1; k + 1 < m; k++) this.tri(mat, B[0], B[k + 1], B[k], tone);
  }
  /**
   * Solid annular band (a parapet ring, a coping ring, a merlon on a round tower): outer face, inner face facing the
   * centre, top, bottom and — for a partial arc — end faces; centre (x, y, z), radii r0 (inner) < r1 (outer), height h.
   */
  ring(mat, x, y, z, r0, r1, h, seg = 16, tone = 1, { a0 = 0, arc = Math.PI * 2 } = {}) {
    const full = arc >= Math.PI * 2 - 1e-6, m = seg + (full ? 0 : 1);
    const P = (r, yy, k) => { const a = a0 + (arc * k) / seg; return [x + Math.cos(a) * r, yy, z + Math.sin(a) * r]; };
    for (let k = 0; k < seg; k++) {
      const k1 = full ? (k + 1) % m : k + 1;
      const o0 = P(r1, y, k), o1 = P(r1, y, k1), O0 = P(r1, y + h, k), O1 = P(r1, y + h, k1);
      const i0 = P(r0, y, k), i1 = P(r0, y, k1), I0 = P(r0, y + h, k), I1 = P(r0, y + h, k1);
      this.quad(mat, o0, O0, O1, o1, tone);            // outer (same winding as cyl)
      this.quad(mat, i0, i1, I1, I0, tone * 0.92);     // inner, facing the centre
      this.quad(mat, O0, I0, I1, O1, tone);            // top
      this.quad(mat, o0, o1, i1, i0, tone * 0.8);      // underside
    }
    if (!full) {
      const s0 = [P(r0, y, 0), P(r1, y, 0), P(r1, y + h, 0), P(r0, y + h, 0)], s1 = [P(r0, y, seg), P(r1, y, seg), P(r1, y + h, seg), P(r0, y + h, seg)];
      this.quad(mat, s0[0], s0[3], s0[2], s0[1], tone * 0.95);
      this.quad(mat, s1[0], s1[1], s1[2], s1[3], tone * 0.95);
    }
  }
  /**
   * Merge into meshes. opts.ground: y of the local ground (rising-damp band); opts.damp: band height (m);
   * opts.streaks: rain-streak strength on walls; opts.moss: green tint on up-facing stone; opts.weather: a RegExp of
   * further material keys to weather like stone (damp band, streaks, moss).
   * @returns {THREE.Group}
   */
  build(name = 'castle', { ground = 0, damp = 1.1, streaks = 0.22, moss = 0.35, shadow = true, weather = null, shadowSides = null } = {}) {
    const g = new THREE.Group(); g.name = name;
    const s = this.seed;
    for (const [mat, A] of windowParts(this)) {
      if (!A.pos.length) continue;
      const geo = new THREE.BufferGeometry();
      const pos = new Float32Array(A.pos);
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.computeVertexNormals();
      const N = geo.attributes.normal, n = pos.length / 3, set = CASTLE_SETS[mat] || CASTLE_SETS.ashlar, tile = set[3];
      const roofSlope = /roof_|corrugated_|tar_paper_batten/.test(set[0]);
      const uv = new Float32Array(n * 2), col = new Float32Array(n * 3);
      // (`weather`: a RegExp of further material keys weathered like stone — e06's brick and concrete)
      const stone = /ashlar|rubble|field|dressed|flags|setts|plaster/.test(mat) || !!weather?.test(mat), amp = /flags|setts/.test(mat) ? 0.22 : 0.1; // walk tops: worn / damp patches
      const tk = TONE?.[mat] ?? 1;
      for (let i = 0; i < n; i++) {
        const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
        const nx = N.getX(i), ny = N.getY(i), nz = N.getZ(i), ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
        const ov = A.uv[i];
        if (mat === 'leaded' || mat === 'roundels' || i >= A.glassFrom) {
          uv[i*2] = ov[0]; uv[i*2+1] = ov[1];
          col[i*3] = ov[2]; col[i*3+1] = ov[3]; col[i*3+2] = ov[4];
          continue;
        }
        let u, v;
        if (ov) { [u, v] = ov; }
        else if (roofSlope && ny > 0.15 && ny < 0.985) {
          // Slope-aligned projection: u horizontal along the eave, v upslope from eave to ridge (1:1 scale, 0 deg)
          const hl = Math.hypot(nx, nz);
          u = (x * nz - z * nx) / hl;
          v = (-x * nx * ny - z * nz * ny) / hl + y * hl;
        } else {
          [u, v] = ay >= ax && ay >= az ? [x, z] : ax >= az ? [z * Math.sign(nx || 1), y] : [-x * Math.sign(nz || 1), y];
        }
        uv[i * 2] = u / tile; uv[i * 2 + 1] = v / tile;
        let k = A.tone[i] * (1 + amp * fbm(x * 0.08, y * 0.08, z * 0.08, s, 3));
        if (stone && ay < 0.6) {
          const h = y - ground;
          if (h < damp) k *= 0.72 + 0.28 * Math.max(0, h / damp);                     // rising damp / splash band
          k *= 1 - streaks * Math.max(0, fbm(x * 0.9 + z * 0.9, y * 0.06, 0.5, s + 7, 3));  // vertical rain streaks
        }
        let r = k, gg = k, b = k;
        if (stone && ny > 0.6) {                                                          // lichen / moss on tops
          const m = Math.max(0, fbm(x * 0.35, 0, z * 0.35, s + 13, 3) + 0.1) * moss;
          r *= 1 - m * 0.35; gg *= 1 - m * 0.12; b *= 1 - m * 0.5;
        }
        if (FROST > 0 && ny > 0.55) {                                                   // hoar frost on tops (frost theater)
          const f = FROST * Math.min(1, (ny - 0.55) / 0.3) * (0.6 + 0.4 * Math.max(0, fbm(x * 0.6, 0, z * 0.6, s + 29, 2) + 0.5));
          r += f * (1.08 - r * 0.5); gg += f * (1.12 - gg * 0.5); b += f * (1.2 - b * 0.5);
        }
        if (tk !== 1) { r *= tk; gg *= tk; b *= tk; }
        col[i * 3] = r; col[i * 3 + 1] = gg; col[i * 3 + 2] = b;
      }
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      creaseNormals(geo); // after the UV / tone pass above, which reads the flat face normals
      geo.computeBoundingSphere();
      const trim = A.coatFrom != null;
      if (trim) {
        const coat = new Uint8Array(n*2);
        for (let i=A.coatFrom; i<(A.glassFrom??n); i++) {
          // The moat and dry details can share the same stone mesh.
          // Only marked bank triangles receive the waterline patina.
          coat[i*2]=A.tone[i]>.24 ? (i >= (A.waterlineFrom ?? n) ? 192 : 255) : 0;
          coat[i*2+1]=A.damp?.[i-A.coatFrom]??0;
        }
        geo.setAttribute('coat',new THREE.BufferAttribute(coat,2,true));
      }
      let material = castleMaterial(mat, trim, shadowSides?.[mat]);
      if (A.glassFrom != null) {
        geo.addGroup(0, A.glassFrom, 0);
        geo.addGroup(A.glassFrom, n - A.glassFrom, 1);
        material = [material, castleMaterial('leaded')];
      }
      const m = new THREE.Mesh(geo, material);
      m.name = `${name}:${mat}`;
      m.castShadow = shadow && mat !== 'roundels'; m.receiveShadow = true;
      g.add(m);
    }
    return g;
  }
}

// ---------------------------------------------------------------- curtain walls
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
/** Frame of segment a→b with the outward normal pointing away from `inside`: {t, n, L, at(u, w) → [x, z]}. */
export function segFrame(a, b, inside) {
  const d = sub(b, a), L = Math.hypot(d[0], d[1]) || 1e-6, t = [d[0] / L, d[1] / L];
  let n = [t[1], -t[0]];
  const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  if (inside && (m[0] - inside[0]) * n[0] + (m[1] - inside[1]) * n[1] < 0) n = [-n[0], -n[1]];
  return { t, n, L, rot: Math.atan2(t[1], t[0]), at: (u, w) => [a[0] + t[0] * u + n[0] * w, a[1] + t[1] * u + n[1] * w] };
}

/** Box aligned to a segment frame: along u0..u1, across w0..w1 (outward +), y0..y1. `noTop`: skip the top face (the caller lays it with explicit UVs). */
export function segBox(G, mat, F, u0, u1, w0, w1, y0, y1, tone = 1, { taperOut = 0, noTop = false, bottom = false } = {}) {
  const P = (u, w, y) => { const [x, z] = F.at(u, w); return [x, y, z]; };
  const wt = w1 + taperOut;
  // ring CCW from above in three.js terms (see Geo.hexa): u0w0, u0w1, u1w1, u1w0 when n = right of t
  const r0 = [P(u0, w0, y0), P(u0, wt, y0), P(u1, wt, y0), P(u1, w0, y0)];
  const r1 = [P(u0, w0, y1), P(u0, w1, y1), P(u1, w1, y1), P(u1, w0, y1)];
  const cross = (F.t[0] * F.n[1] - F.t[1] * F.n[0]);
  const caps = { top: !noTop, bottom };
  if (cross > 0) G.hexa(mat, [...r0, ...r1], tone, caps);
  else G.hexa(mat, [r0[3], r0[2], r0[1], r0[0], r1[3], r1[2], r1[1], r1[0]], tone, caps);
}

// 2D line intersection: line P + s*d meets line Q + t*e. Null if parallel.
function lineIntersect2(P, d, Q, e) {
  const den = d[0] * e[1] - d[1] * e[0];
  if (Math.abs(den) < 1e-9) return null;
  const s = ((Q[0] - P[0]) * e[1] - (Q[1] - P[1]) * e[0]) / den;
  return [P[0] + d[0] * s, P[1] + d[1] * s];
}

/**
 * Mitred kerb plan polygon for one curtain segment: a strip at w0..w1 whose
 * ends are cut along the mitre line at each interior joint instead of square
 * (u 0..L). The mitre line at a joint joins the crossings of the two strips'
 * long edges — equivalently, through the centrelines' crossing C, direction
 * tA - tB (incoming minus outgoing direction) — so the two kerbs meet along
 * it with no overlap and no gap. A square cut at a turn makes the inside
 * kerbs cross (an X on the walk: (139,50) inner×inner 0.157 m², seg-1 kerb
 * 1.44 m across seg-0's walk, probe-x2, user 2026-11-16) and the outside
 * kerbs gap; flush ends (a3bc7778) removed the 1.5 m stubs but not the
 * crossing. At a free end, or a near-collinear joint (|sin turn| < 0.02),
 * the end is square. Returns null when the mitre is degenerate — callers
 * fall back to the square-cut segBox.
 */
export function mitredKerbPoly(F, Fprev, Fnext, w0, w1) {
  const wc = (w0 + w1) / 2;
  const face = (Fn, start) => {
    const tA = start ? Fn.t : F.t, tB = start ? F.t : Fn.t;
    if (Math.abs(tA[0] * tB[1] - tA[1] * tB[0]) < 0.02) return null;
    const C = lineIntersect2(start ? Fn.at(0, wc) : F.at(0, wc), tA, start ? F.at(0, wc) : Fn.at(0, wc), tB);
    if (!C) return null;
    let mx = tA[0] - tB[0], my = tA[1] - tB[1];
    const ml = Math.hypot(mx, my) || 1; mx /= ml; my /= ml;
    const p0 = lineIntersect2(C, [mx, my], F.at(0, w0), F.t);
    const p1 = lineIntersect2(C, [mx, my], F.at(0, w1), F.t);
    if (!p0 || !p1) return null;
    return [p0, p1];
  };
  const s = Fprev ? face(Fprev, true) : null;
  const e = Fnext ? face(Fnext, false) : null;
  const poly = [s ? s[0] : F.at(0, w0), s ? s[1] : F.at(0, w1), e ? e[1] : F.at(F.L, w1), e ? e[0] : F.at(F.L, w0)];
  // validity: finite, non-degenerate area, and no vertex pushed far past the
  // square end — the mitre legitimately extends the OUTSIDE kerb past the
  // joint by up to |w|·tan(turn/2) (~1.3 m for the parapet kerb at a 55°
  // turn), so the bound is generous (2.5 m); an extreme mitre still falls
  // back to the square cut.
  if (!poly.every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]))) return null;
  let a2 = 0;
  for (let i = 0; i < 4; i++) { const p = poly[i], q = poly[(i + 1) % 4]; a2 += p[0] * q[1] - q[0] * p[1]; }
  if (Math.abs(a2) / 2 < 0.5 * (w1 - w0) * F.L) return null;
  const o = F.at(0, 0);
  if (poly.some((p) => { const u = (p[0] - o[0]) * F.t[0] + (p[1] - o[1]) * F.t[1]; return u < -2.5 || u > F.L + 2.5; })) return null;
  return poly;
}

/**
 * Crenellated curtain wall along a polyline. o: {width=5, h=7, inside=[x,z] (castle centre), base=-1.5, talus=1.0,
 * parapet=true, merlon=[1.4, 0.8], gaps=[[x, z, r]] (no merlons there), bartizans=true, seed}.
 * The walk is the whole top (gameplay walkway y = h); the parapet sits on corbels at the outer edge.
 */
export function buildCurtain(points, o = {}) {
  const G = o.G || new Geo(o.seed ?? points.flat().join(','));
  const W = o.width ?? 5, h = o.h ?? 7, base = o.base ?? -1.5, tal = o.talus ?? 1.0, R = G.R;
  const half = W / 2, pTop = h + 1.1, mTop = h + 1.95, [mL, mG] = o.merlon || [1.45, 0.75];
  for (let k = 0; k + 1 < points.length; k++) {
    const F = segFrame(points[k], points[k + 1], o.inside);
    const Fprev = k > 0 ? segFrame(points[k - 1], points[k], o.inside) : null;
    const Fnext = k + 2 < points.length ? segFrame(points[k + 1], points[k + 2], o.inside) : null;
    const e0 = k > 0 ? -half * 0.6 : 0, e1 = F.L + (k + 2 < points.length ? half * 0.6 : 0); // overlap at joints
    // core + battered talus (outer face) + cordon roll at the talus top
    // (walk-top UVs, user 2026-11-17: "the pavement should line up with the direction of the walls" — the core
    // box's top is the walk surface, and its box-projected world UVs run the ashlar courses along world +x, so on
    // a diagonal wall the courses sit 15-45 deg off the wall (probe-walltex-uv.mjs: cw_sw 45.0, cw_s seg 1 38.1,
    // cw_e2 seg 0 90.0 deg). The core is built without its top; the top is laid separately as one quad per segment
    // with explicit UVs (u along the wall, v across), so the courses follow the wall. The quad is mitred at the
    // joints (the same mitre the kerbs use): the two tops meet along the joint bisector with no overlap and no gap
    // — a square cut would double the strip at a turn, and two coplanar tops with different UVs would shimmer.
    // Fallback (near-collinear joint / degenerate mitre): a square quad over the core span in the same frame.
    // Same material, same tone, same height y = h: only the UVs change, so dropInside's flat-at-h tests still apply.)
    segBox(G, 'ashlar', F, e0, e1, -half, half, base, h, 1, { noTop: true });
    {
      const topPoly = mitredKerbPoly(F, Fprev, Fnext, -half, half);
      const corners = topPoly || [F.at(e0, -half), F.at(e0, half), F.at(e1, half), F.at(e1, -half)];
      const o = F.at(0, 0);
      const P = ([x, z]) => [x, h, z];
      const UV = ([x, z]) => [((x - o[0]) * F.t[0] + (z - o[1]) * F.t[1]), ((x - o[0]) * F.n[0] + (z - o[1]) * F.n[1])];
      const cross = F.t[0] * F.n[1] - F.t[1] * F.n[0];
      const ord = cross > 0 ? [0, 1, 2, 3] : [3, 2, 1, 0]; // same winding rule as segBox's hexa top
      G.quadUV('ashlar', P(corners[ord[0]]), P(corners[ord[1]]), P(corners[ord[2]]), P(corners[ord[3]]),
        [UV(corners[ord[0]]), UV(corners[ord[1]]), UV(corners[ord[2]]), UV(corners[ord[3]])], 1);
    }
    segBox(G, 'rubble', F, e0, e1, half - 0.02, half + 0.02, base, 2.4, 0.95, { taperOut: tal });
    segBox(G, 'dressed', F, e0, e1, half - 0.05, half + 0.18, 2.35, 2.6, 1.02);
    // string course under the corbels, then the corbel table and the projecting parapet.
    // (splitParapet, cw_s only: these three courses are single long boxes, and dropInside drops a whole
    // face when its centroid falls in a D-tower cut — on cw_s seg 0 both parapet-top triangles' centroids
    // sit in the two tower cuts, so the whole parapet collapses and 10 merlons float ~1.1 m. Split into
    // per-merlon bays, centred on the merlon grid: a bay drops only when its own centre is in a cut,
    // exactly where its merlon drops too, so every surviving merlon keeps its support. Same planes,
    // same heights — only the segmentation changes.)
    const spans = (() => {
      if (!o.splitParapet) return [[e0, e1]];
      const out = []; let prev = e0;
      for (let u = e0 + 0.6; u + mL < e1 - 0.3; u += mL + mG) {
        const a = u - (mL + mG) / 2 + mL / 2, b = a + (mL + mG);
        if (a - prev > 0.05) out.push([prev, a]);
        out.push([a, b]); prev = b;
      }
      if (e1 - prev > 0.05) out.push([prev, e1]);
      return out;
    })();
    for (const [a, b] of spans) segBox(G, 'dressed', F, a, b, half - 0.05, half + 0.12, h - 1.45, h - 1.25, 1.0);
    // (o.parapetOut: shift the projecting parapet outward by this much, so its
    // merlons sit on the wall's outer face instead of inside the walk — cw_e2 by
    // S_ne3, user 2026-11-15: the merlons stood 0.33 m inside the corridor. The
    // corbels extend (stay rooted in the face); base, coping and merlons shift.)
    const pOut = o.parapetOut ?? 0;
    if (o.parapet !== false) {
      for (let u = e0 + 0.45; u < e1 - 0.2; u += 1.1) segBox(G, 'dressed', F, u - 0.17, u + 0.17, half - 0.1, half + 0.32 + pOut, h - 0.75, h - 0.05, 0.96, { taperOut: -0.25 });
      for (const [a, b] of spans) {
        segBox(G, 'ashlar', F, a, b, half - 0.35 + pOut, half + 0.32 + pOut, h - 0.08, pTop, 0.98);
        segBox(G, 'dressed', F, a, b, half - 0.42 + pOut, half + 0.38 + pOut, pTop, pTop + 0.1, 1.05);
      }
      // merlons with a coping stone; crenels left open (gaps: no merlons, e.g. over a climb spot)
      for (let u = e0 + 0.6; u + mL < e1 - 0.3; u += mL + mG) {
        const [cx, cz] = F.at(u + mL / 2, half);
        if ((o.gaps || []).some(([gx, gz, gr]) => Math.hypot(cx - gx, cz - gz) < gr)) continue;
        const tn = 0.94 + R() * 0.1;
        segBox(G, 'ashlar', F, u, u + mL, half - 0.33 + pOut, half + 0.3 + pOut, pTop + 0.1, mTop, tn);
        segBox(G, 'dressed', F, u - 0.04, u + mL + 0.04, half - 0.37 + pOut, half + 0.34 + pOut, mTop, mTop + 0.1, 1.04);
        if (R() < .45) {
          const mid=u+mL/2, plane=half+.3+pOut;
          if (!FACES) segBox(G, 'iron', F, mid-.05, mid+.05, plane, half+.32+pOut, pTop+.2, mTop-.2, .12);
          else if (mid>1.6 && mid<F.L-1.6 && !o.buried?.(...F.at(mid,plane),mL*.5+.53)) {
            light(G,F,mid,pTop+.2,.1,mTop-pTop-.4,{plane,loop:true,foot:.058,depth:.168});
          }
        }
      }
    }
    // inner coping kerb, arrow slits and drain spouts on the outer face
    // (mitred at the joints — see mitredKerbPoly. The kerb used to run 1.5 m
    // past every joint (a pale 0.12 m slab across the corridor, probe-slabs.mjs,
    // user 2026-11-15); a3bc7778 cut it flush, u 0..L, but a square cut at a
    // turn still makes the inside kerbs cross — an X on the walk at (139,50):
    // inner×inner 0.157 m², seg-1 kerb 1.44 m across seg-0's walk (probe-x2,
    // user 2026-11-16) — and the outside kerbs gap. The mitre meets the
    // neighbour's kerb along the joint bisector: no overlap, no gap. The
    // core/parapet keep their overlap, so the joint stays solid.)
    // (o.kerbGaps: [[seg, u0, u1], ...] — interruptions in the inner kerb where a
    // stair lands on the walk (cw_e2 seg 2 by S_ne2, user 2026-11-16: the flight's
    // top tread stops 0.04 m short of the walk's inner face against the continuous
    // inner kerb, a 0.12 m lip across the step-off — the same 0.12 m that blocked
    // the corridor at the (99,128) joint and was cut flush there. The parapet is
    // opened at stair landings by stairGaps; the kerb was not, so the walker
    // stepped up over it. The gap spans the flight's coping (2.48 m) + 0.10 m a
    // side, centred on the flight's crossing of the kerb line. Mitred ends are
    // kept; the gap cuts are square. The parapet kerb (outer side) is untouched —
    // no stair lands against it.)
    const kg = (o.kerbGaps || []).filter(([sk]) => sk === k).map(([, a, b]) => [Math.max(0, a), Math.min(F.L, b)]).filter(([a, b]) => b > a).sort((p, q) => p[0] - q[0]);
    const kSpans = []; let kCur = 0;
    for (const [a, b] of kg) { if (a > kCur) kSpans.push([kCur, a]); kCur = Math.max(kCur, b); }
    if (kCur < F.L) kSpans.push([kCur, F.L]);
    const innerPoly = mitredKerbPoly(F, Fprev, Fnext, -half - 0.05, -half + 0.3);
    if (innerPoly) {
      for (const [a, b] of kSpans) {
        const poly = (a <= 0 && b >= F.L) ? innerPoly
          : a <= 0 ? [innerPoly[0], innerPoly[1], F.at(b, -half + 0.3), F.at(b, -half - 0.05)]
          : b >= F.L ? [F.at(a, -half - 0.05), F.at(a, -half + 0.3), innerPoly[2], innerPoly[3]]
          : [F.at(a, -half - 0.05), F.at(a, -half + 0.3), F.at(b, -half + 0.3), F.at(b, -half - 0.05)];
        G.prism('dressed', poly, h, h + 0.12, 1.0);
        if (FACES) {
          // Close only the cantilevered five centimetres of the inner kerb.
          // A bottom spanning its whole width would duplicate the walk.
          const lip = (i,j) => [
            poly[i][0] + (poly[j][0]-poly[i][0]) / 7, h, poly[i][1] + (poly[j][1]-poly[i][1]) / 7,
          ];
          const edge = (i) => [poly[i][0], h, poly[i][1]];
          const lipFace = [edge(0),edge(3),lip(3,2),lip(0,1)];
          if (F.t[0]*F.n[1] < F.t[1]*F.n[0]) lipFace.reverse();
          G.quad('dressed', ...lipFace, .71);
        }
      }
    } else for (const [a, b] of kSpans) segBox(G, 'dressed', F, a, b, -half - 0.05, -half + 0.3, h, h + 0.12, 1.0);
    // (o.parapetKerb: a low dressed kerb along the parapet-side foot of the
    // walk, mirroring the inner kerb — cw_e2 by S_ne3, user 2026-11-15: the
    // walk paving ran flush into the merlon bases with no visible junction.
    // The kerb stops the paving at a deliberate line; its outer face butts
    // the parapet base (half-0.35+pOut), its inner face at w=+2.20 mirrors
    // the inner kerb's at -2.20. 0.12 m high, same as the inner kerb. The
    // merlon row does not move: faces stay at w=2.50, clear width 4.70 m;
    // walkable width between the two kerbs is 4.40 m. Mitred at the joints
    // like the inner kerb — its 1.5 m overlap doubled the strip at the
    // (134,46) joint, probe-slabs.mjs.)
    if (o.parapetKerb) {
      const pPoly = mitredKerbPoly(F, Fprev, Fnext, half - 0.35 + pOut - 0.28, half - 0.35 + pOut);
      if (pPoly) G.prism('dressed', pPoly, h, h + 0.12, 1.0);
      else segBox(G, 'dressed', F, 0, F.L, half - 0.35 + pOut - 0.28, half - 0.35 + pOut, h, h + 0.12, 1.0);
    }
    for (let u = 3 + R() * 2; u < F.L - 2; u += 6 + R() * 2) {
      if (FACES) {
        if (!o.buried?.(...F.at(u,half),.23)) light(G,F,u,3.2,.18,1.4,{plane:half,loop:true});
        continue;
      }
      segBox(G, 'iron', F, u - 0.09, u + 0.09, half + 0.0, half + 0.02, 3.2, 4.6, 0.1);
      segBox(G, 'dressed', F, u - 0.3, u + 0.3, half - 0.02, half + 0.05, 3.05, 3.2, 1.0);
      segBox(G, 'dressed', F, u - 0.3, u + 0.3, half - 0.02, half + 0.05, 4.6, 4.78, 1.0);
    }
    for (let u = 4 + R() * 3; u < F.L - 2; u += 9 + R() * 3) segBox(G, 'dressed', F, u - 0.12, u + 0.12, half + 0.3, half + 0.85, h - 0.35, h - 0.15, 0.9);
    // corbelled round bartizan hung on each interior angle (outside the walk)
    if (o.bartizans !== false && k + 2 < points.length) {
      const F2 = Fnext;
      const nx = F.n[0] + F2.n[0], nz = F.n[1] + F2.n[1], nl = Math.hypot(nx, nz) || 1;
      const turn = Math.abs(F.t[0] * F2.t[1] - F.t[1] * F2.t[0]);
      if (turn > 0.2) bartizan(G, points[k + 1][0] + (nx / nl) * (half + 0.6), points[k + 1][1] + (nz / nl) * (half + 0.6), h, 1.45, 14, Math.atan2(nz,nx));
    }
  }
  return o.G ? G : G.build(o.name || 'curtain', { ground: 0 });
}

/** Corbelled round bartizan: a stone cone under the floor at y, a shaft to the eaves, a slate cone and a finial. */
export function bartizan(G, x, z, y, r = 1.4, seg = 14, bearing = null, spread = 1.02) {
  // (user 2026-11-14, floor z-fight check: the cone's top cap at y was hidden
  // inside the disc above (radius r+0.08, y-0.05..y+0.13) but still coplanar
  // with the deck/walk at 7.0 — 1.68 m2 vs the flags, 2.44 m2 vs the cw_s walk
  // at gh_sw (probe-floors.mjs). The cap is enclosed by the disc and can never
  // be seen; drop the cone's caps, as the shaft below already does.)
  G.cyl('dressed', x, y - 2.4, z, 0.25, r, 2.4, seg, 0.95, { caps: false });
  G.cyl('dressed', x, y - 0.05, z, r + 0.08, r + 0.08, 0.18, seg, 1.05);
  G.cyl('ashlar', x, y + 0.1, z, r, r, 2.6, seg, 1.0, { caps: false });
  for (let k = 0; k < 3; k++) { const a = (k / 3) * Math.PI * 2 + 0.4;
    if (FACES) radialLight(G,x,z,r,bearing==null?a:bearing+(k-1)*spread,y+.95,.16,.9,{loop:true});
    else G.box('iron', x + Math.cos(a) * (r + 0.01), y + 1.4, z + Math.sin(a) * (r + 0.01), 0.04, 0.9, 0.16, a + Math.PI / 2, 0.1); }
  // From the lower walk the gap between the shaft and the eave used
  // to show the sky through the far (front-culled) half of the roof.
  if (FACES) G.ring('timber', x, y + 2.575, z, r - .016, r + .326, .091, seg, 1.07);
  G.cyl('slate', x, y + 2.65, z, r + 0.35, 0.02, r * 2.6, seg, 1.0);
  G.cyl('iron', x, y + 2.6 + r * 2.6 - 0.1, z, 0.05, 0.02, 1.1, 6, 0.6);
}

// ---------------------------------------------------------------- terraces, parapets
/** Offset a CCW (x, z) polygon by d (outward +), mitred. */
export function offsetPoly(poly, d) {
  const p = ccw(poly), n = p.length, out = [];
  for (let i = 0; i < n; i++) {
    const a = p[(i - 1 + n) % n], b = p[i], c = p[(i + 1) % n];
    const n1 = norm2([b[1] - a[1], a[0] - b[0]]), n2 = norm2([c[1] - b[1], b[0] - c[0]]);
    const m = norm2([n1[0] + n2[0], n1[1] + n2[1]]), cs = m[0] * n1[0] + m[1] * n1[1] || 1;
    out.push([b[0] + (m[0] * d) / cs, b[1] + (m[1] * d) / cs]);
  }
  return out;
}
const norm2 = (v) => { const l = Math.hypot(v[0], v[1]) || 1; return [v[0] / l, v[1] / l]; };

/** A repeatable value in [0, 1) for an (x, z) point and a salt: the same corner gives the same value to both its edges. */
const cornerHash = (x, z, salt) => {
  const h = Math.sin(x * 127.1 + z * 311.7 + salt * 74.7) * 43758.5453;
  return h - Math.floor(h);
};

/**
 * The rubble plinth as one ring round a terrace's outline (buildTerrace's opt-in `mitre`). Along each run of faced edges
 * its outer face and its top meet at every corner on the mitre (offsetPoly's construction); a box per edge left a wedge
 * open there at every convex corner, 2·w·tan(turn/2) wide (0.15 m on a 16-sided bastion), a dark slit from its top down
 * to the foot. Its top course rises and dips a few centimetres from corner to corner and its face stands a little in or
 * out (rubble, not a ruled line), each corner's own for both its edges. Square ends where a run meets another body (a
 * skipped edge), as the boxes had. No bottom: it stands in the ground or the water.
 */
function plinthRing(G, p, skipped, wi, wo, y0, y1, tone) {
  const n = p.length, on = p.map((a, i) => !skipped(a, p[(i + 1) % n]));
  if (!on.some(Boolean)) return;
  const nrm = (a, b) => norm2([b[1] - a[1], a[0] - b[0]]); // outward: right of a→b on a CCW outline
  const N = p.map((a, i) => nrm(a, p[(i + 1) % n]));
  const top = p.map(([x, z]) => y1 + (cornerHash(x, z, 1) - 0.55) * 0.1);
  const out = p.map(([x, z]) => wo + (cornerHash(x, z, 2) - 0.5) * 0.08);
  // corner i of edge e (e's own start or end): on the mitre when the edge across that corner is faced too, else square
  const at = (i, e, w) => {
    const v = p[i], other = i === e ? (i - 1 + n) % n : i;
    if (on[other] && other !== e) {
      const n1 = N[(i - 1 + n) % n], n2 = N[i], m = norm2([n1[0] + n2[0], n1[1] + n2[1]]), cs = m[0] * n1[0] + m[1] * n1[1];
      if (cs > 0.3) return [v[0] + (m[0] * w) / cs, v[1] + (m[1] * w) / cs];
    }
    return [v[0] + N[e][0] * w, v[1] + N[e][1] * w];
  };
  for (let e = 0; e < n; e++) {
    if (!on[e]) continue;
    const i = e, j = (e + 1) % n;
    const Oa = at(i, e, out[i]), Ob = at(j, e, out[j]), Ia = at(i, e, wi), Ib = at(j, e, wi);
    const ha = top[i], hb = top[j];
    G.quad('rubble', [Oa[0], y0, Oa[1]], [Oa[0], ha, Oa[1]], [Ob[0], hb, Ob[1]], [Ob[0], y0, Ob[1]], tone);       // outer face
    G.quad('rubble', [Oa[0], ha, Oa[1]], [Ia[0], ha, Ia[1]], [Ib[0], hb, Ib[1]], [Ob[0], hb, Ob[1]], tone);       // top
    if (!on[(e - 1 + n) % n]) G.quad('rubble', [Ia[0], y0, Ia[1]], [Ia[0], ha, Ia[1]], [Oa[0], ha, Oa[1]], [Oa[0], y0, Oa[1]], tone * 0.9); // square start
    if (!on[j]) G.quad('rubble', [Ob[0], y0, Ob[1]], [Ob[0], hb, Ob[1]], [Ib[0], hb, Ib[1]], [Ib[0], y0, Ib[1]], tone * 0.9);               // square end
  }
}

/**
 * Masonry terrace / bastion raised to y over polygon `poly`: battered ashlar retaining walls on a rubble plinth,
 * a dressed coping band, a flagged top (the walk surface stays exactly at y), drain spouts.
 * o: {top='flags', side='ashlar', batter=0.25, spouts=true, seed, G, skip: rects, skipEdge(a, b): bool, footY=-0.4,
 * mitre=false}
 * (`footY`: where the face and its plinth stop below ground — a terrace standing in water runs them down to the bed)
 * (`mitre`, opt-in: the rubble plinth as one ring mitred at every corner — plinthRing — not a box per edge, whose ends
 * leave a slit at every convex corner; a round bastion has sixteen. The default keeps the boxes: other missions' terraces
 * are drawn as before)
 */
export function buildTerrace(poly, y, o = {}) {
  const G = o.G || new Geo(o.seed ?? poly.flat().join(','));
  const p = ccw(poly), bat = Math.min(o.batter ?? 0.25, y * 0.04), fy = o.footY ?? -0.4;
  const foot = offsetPoly(p, bat), cop = offsetPoly(p, 0.08), R = G.R;
  // edges standing against another body (o.skip: [[x0, z0, x1, z1]] rects, e.g. a building face) get no face,
  // coping, plinth or spouts: that body's own wall is the face (no doubled, interpenetrating masonry)
  // (o.skipEdge(a, b): the caller's own test — LIGHTS OUT e05's rampart, where an edge running inside the next band or a
  // bastion is no outline of the whole and its coping drew a line across the neighbour's walk)
  const skipped = (a, b) => !!o.skipEdge?.(a, b) || (o.skip || []).some(([x0, z0, x1, z1]) => {
    const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
    return mx > x0 - 0.6 && mx < x1 + 0.6 && mz > z0 - 0.6 && mz < z1 + 0.6;
  });
  const flagged = (o.top || 'flags') === 'flags' && o.jointed !== false;
  G.prism(o.top || 'flags', p, y - 0.3, y, flagged ? 0.5 : 1.0, { sides: false }); // flagged: the base shows as the joints
  if (flagged) flagTop(G, p, y, o);
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length], a0 = foot[i], b0 = foot[(i + 1) % p.length], a1 = cop[i], b1 = cop[(i + 1) % p.length];
    if (skipped(a, b)) continue;
    G.quad(o.side || 'ashlar', [a0[0], fy, a0[1]], [a[0], y - 0.3, a[1]], [b[0], y - 0.3, b[1]], [b0[0], fy, b0[1]], 0.97 + R() * 0.06);
    G.quad('dressed', [a1[0], y - 0.32, a1[1]], [a1[0], y + 0.02, a1[1]], [b1[0], y + 0.02, b1[1]], [b1[0], y - 0.32, b1[1]], 1.04);
    G.quad('dressed', [a1[0], y + 0.02, a1[1]], [a[0], y + 0.02, a[1]], [b[0], y + 0.02, b[1]], [b1[0], y + 0.02, b1[1]], 1.04);
    G.quad('dressed', [a1[0], y - 0.32, a1[1]], [b1[0], y - 0.32, b1[1]], [b[0], y - 0.32, b[1]], [a[0], y - 0.32, a[1]], 0.8);
    const F = segFrame(a, b, null), L = Math.hypot(b[0] - a[0], b[1] - a[1]);   // n = right of a→b = outward (CCW)
    if (y > 1.5 && !o.mitre) segBox(G, 'rubble', F, 0, L, -0.2, bat + 0.14, fy, Math.min(0.55, y * 0.2), 0.92);
    if (o.spouts !== false && y > 3 && L >= 6) for (let u = 3 + R() * 3; u < L - 2; u += 8 + R() * 4) segBox(G, 'dressed', F, u - 0.12, u + 0.12, 0, 0.55, y - 0.55, y - 0.35, 0.85);
  }
  if (y > 1.5 && o.mitre) plinthRing(G, p, skipped, -0.2, bat + 0.14, fy, Math.min(0.55, y * 0.2), 0.92);
  if (FACES) for (const e of terraceExposed(p, o)) terracePiece(G, e, y, fy, bat, foot, cop, !o.mitre);
  return o.G ? G : G.build(o.name || 'terrace', { ground: 0 });
}

/**
 * The parts of a terrace's edges skipped for a body (o.skip rects) that the body does not cover: the edge is skipped
 * when its midpoint lies by a body, but a body ending short of the edge's end left the rest without a face — M21's N
 * range rampart (T_n): the N range stops at x 104, its level runs on to 108, and that 4 m of its N side stood open from
 * the moat to the walk, the hollow level and the moat behind it seen through it. [{i, a, b, ta, tb}] (ta..tb along a→b).
 */
function terraceExposed(p, o) {
  const out = [];
  if (!o.skip?.length) return out;
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
    if (L < 0.1 || o.skipEdge?.(a, b) || !o.skip.some(([x0, z0, x1, z1]) => mx > x0 - 0.6 && mx < x1 + 0.6 && mz > z0 - 0.6 && mz < z1 + 0.6)) continue;
    // Intersect the actual footprint with the strip straddling the edge. The search
    // tolerance is perpendicular to the edge only. Expanding the rectangle along
    // the run or rounding to a sample left a 2 cm slit up the entire north range.
    const dx = (b[0] - a[0]) / L, dz = (b[1] - a[1]) / L;
    const flank = (p, s) => [p[0] + dz * s, p[1] - dx * s];
    const strip = [flank(a, 0.6), flank(b, 0.6), flank(b, -0.6), flank(a, -0.6)];
    const covered = [];
    for (const [x0, z0, x1, z1] of o.skip) {
      const overlap = clipConvex([[x0, z0], [x1, z0], [x1, z1], [x0, z1]], strip);
      if (!overlap.length) continue;
      const along = overlap.map(([x, z]) => (x - a[0]) * dx + (z - a[1]) * dz);
      covered.push([Math.max(0, Math.min(...along)), Math.min(L, Math.max(...along))]);
    }
    let from = 0;
    for (const [lo, hi] of covered.sort((v, w) => v[0] - w[0])) {
      if (lo > from + 1e-6) out.push({ i, a, b, ta: from / L, tb: lo / L });
      from = Math.max(from, hi);
    }
    if (from < L - 1e-6) out.push({ i, a, b, ta: from / L, tb: 1 });
  }
  return out;
}
/** Does FACES give this terrace faces the build without it leaves out (terraceExposed)? (art/castle-faces.js) */
export const terraceFacesNeeded = (poly, o = {}) => terraceExposed(ccw(poly), o).length > 0;

/** A fan over 3D points wound so its normal points along `dir` (any rough direction). */
function fanTo(G, mat, pts, dir, tone = 1) {
  const [a, b, c] = pts, u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const ok = (u[1] * v[2] - u[2] * v[1]) * dir[0] + (u[2] * v[0] - u[0] * v[2]) * dir[1] + (u[0] * v[1] - u[1] * v[0]) * dir[2] >= 0;
  for (let k = 1; k + 1 < pts.length; k++) if (ok) G.tri(mat, pts[0], pts[k], pts[k + 1], tone); else G.tri(mat, pts[0], pts[k + 1], pts[k], tone);
}

/** One exposed part of a skipped terrace edge (terraceExposed) drawn as the edge's own: the battered face, the coping,
 *  the plinth; where it stops against the body, the batter's wedge and the coping's end closed. No R() draws: the rest
 *  of the terrace is drawn exactly as without it. */
function terracePiece(G, e, y, fy, bat, foot, cop, plinth) {
  const { i, a, b, ta, tb } = e, n = foot.length, L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const d = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], nrm = [d[1], -d[0]];
  const at = (t, w) => [a[0] + (b[0] - a[0]) * t + nrm[0] * w, a[1] + (b[1] - a[1]) * t + nrm[1] * w];
  // (an end at the edge's own corner keeps the corner's mitre; a cut end is square)
  const A = at(ta, 0), B = at(tb, 0), A0 = ta < 1e-6 ? foot[i] : at(ta, bat), B0 = tb > 1 - 1e-6 ? foot[(i + 1) % n] : at(tb, bat);
  const A1 = ta < 1e-6 ? cop[i] : at(ta, 0.08), B1 = tb > 1 - 1e-6 ? cop[(i + 1) % n] : at(tb, 0.08);
  G.quad('ashlar', [A0[0], fy, A0[1]], [A[0], y - 0.3, A[1]], [B[0], y - 0.3, B[1]], [B0[0], fy, B0[1]], 1.0);
  G.quad('dressed', [A1[0], y - 0.32, A1[1]], [A1[0], y + 0.02, A1[1]], [B1[0], y + 0.02, B1[1]], [B1[0], y - 0.32, B1[1]], 1.04);
  G.quad('dressed', [A1[0], y + 0.02, A1[1]], [A[0], y + 0.02, A[1]], [B[0], y + 0.02, B[1]], [B1[0], y + 0.02, B1[1]], 1.04);
  G.quad('dressed', [A1[0], y - 0.32, A1[1]], [B1[0], y - 0.32, B1[1]], [B[0], y - 0.32, B[1]], [A[0], y - 0.32, A[1]], 0.8);
  if (y > 1.5 && plinth) segBox(G, 'rubble', segFrame(a, b, null), ta * L, tb * L, -0.2, bat + 0.14, fy, Math.min(0.55, y * 0.2), 0.92);
  for (const [t, P, P0, P1, s] of [[ta, A, A0, A1, -1], [tb, B, B0, B1, 1]]) {
    if (t < 1e-6 || t > 1 - 1e-6) continue;
    const dir = [d[0] * s, 0, d[1] * s];
    fanTo(G, 'ashlar', [[P0[0], fy, P0[1]], [P[0], y - 0.3, P[1]], [P[0], fy, P[1]]], dir, 0.9);
    fanTo(G, 'dressed', [[P1[0], y - 0.32, P1[1]], [P1[0], y + 0.02, P1[1]], [P[0], y + 0.02, P[1]], [P[0], y - 0.32, P[1]]], dir, 0.95);
  }
}

// ---------------------------------------------------------------- flagged walk tops
const inPoly2 = (q, poly) => {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if ((zi > q[1]) !== (zj > q[1]) && q[0] < ((xj - xi) * (q[1] - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
};
/** Sutherland-Hodgman: (possibly concave) polygon `subj` clipped by the convex CCW polygon `clip`. */
export function clipConvex(subj, clip) {
  let out = subj;
  for (let i = 0; i < clip.length && out.length; i++) {
    const a = clip[i], b = clip[(i + 1) % clip.length], inp = out; out = [];
    const side = (q) => (b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]);
    for (let k = 0; k < inp.length; k++) {
      const P = inp[k], Q = inp[(k + 1) % inp.length], sp = side(P), sq = side(Q);
      if (sp >= 0) out.push(P);
      if ((sp >= 0) !== (sq >= 0)) { const t = sp / (sp - sq); out.push([P[0] + (Q[0] - P[0]) * t, P[1] + (Q[1] - P[1]) * t]); }
    }
  }
  return out;
}
/** Up-facing flat polygon (any CCW (x, z) outline, triangulated) at height y. */
export function flatPoly(G, mat, poly, y, tone) {
  const p = ccw(poly);
  if (p.length < 3 || Math.abs(area2(p)) < 1e-3) return;
  const tris = THREE.ShapeUtils.triangulateShape(p.map((q) => new THREE.Vector2(q[0], q[1])), []);
  for (const [a, b, c] of tris) G.tri(mat, [p[a][0], y, p[a][1]], [p[c][0], y, p[c][1]], [p[b][0], y, p[b][1]], tone);
}

/**
 * Flagged walk top over a CCW polygon at y (the base prism top shows as the dark joints): limestone flags in staggered
 * courses along the longest edge (each its own tone, worn / damp / replaced ones), a dressed gutter channel inside the
 * coping with cast-iron drain grates by the spouts, moss in the corners and along the channel. Visual only: the slabs
 * stand 1.5 cm proud of y (the walk height the units use).
 */
export function flagTop(G, poly, y, o = {}) {
  const p = ccw(poly), R = G.R, s = G.seed, ch = o.channel ?? 0.38;
  let best = 0, ang = 0;
  for (let i = 0; i < p.length; i++) { const b = p[(i + 1) % p.length], L = Math.hypot(b[0] - p[i][0], b[1] - p[i][1]); if (L > best) { best = L; ang = Math.atan2(b[1] - p[i][1], b[0] - p[i][0]); } }
  const c = Math.cos(ang), sn = Math.sin(ang), toW = (u, v) => [u * c - v * sn, u * sn + v * c];
  const inner = offsetPoly(p, -ch), loc = inner.map(([x, z]) => [x * c + z * sn, -x * sn + z * c]);
  const us = loc.map((q) => q[0]), vs = loc.map((q) => q[1]);
  const u0 = Math.min(...us), u1 = Math.max(...us), v0 = Math.min(...vs), v1 = Math.max(...vs), J = 0.035;
  // gutter channel: the band between the coping and the flags, a shade darker and damp
  flatPoly(G, 'dressed', p, y + 0.006, 0.66);
  for (let v = v0, row = 0; v < v1; row++) {
    const rh = o.course ?? (0.75 + ((row * 7) % 3) * 0.12);
    for (let u = u0 - R() * 0.9; u < u1;) {
      const len = 0.8 + R() * 0.8, a = [u + J, v + J], b = [u + len - J, v + rh - J];
      const rect = [toW(a[0], a[1]), toW(b[0], a[1]), toW(b[0], b[1]), toW(a[0], b[1])];
      const all = rect.every((q) => inPoly2(q, inner));
      const piece = all ? rect : clipConvex(inner, rect);
      if (piece.length >= 3) {
        const [cx, cz] = toW(u + len / 2, v + rh / 2);
        const wet = fbm(cx * 0.09, 0, cz * 0.09, s + 41, 3), worn = fbm(cx * 0.5, 1, cz * 0.5, s + 3, 2);
        let tone = 0.78 + R() * 0.3 + worn * 0.16;
        tone *= 1 - 0.32 * Math.min(1, Math.max(0, (wet + 0.05) / 0.35));   // damp / dirty patches where water stands
        if (R() < 0.04) tone *= 1.2;                                       // a replaced, cleaner flag
        const q = R();                                                     // mixed stone: warmer patio flags, grey fieldstone
        flatPoly(G, q < 0.12 ? 'paving' : q < 0.2 ? 'field' : 'flags', piece, y + 0.015 + R() * 0.006, tone);
      }
      u += len;
    }
    v += rh;
  }
  // drain grates in the channel at intervals, moss in the channel and the corners
  // (o.dressing === false: bare channel — no grates, no moss rings. The gutter band and the flag
  // courses above are unchanged. Per-terrace opt-out only: t_n + t_ne, user 2026-11-15 — the moss
  // and grate blotches by the S_ne3 stair read as black dirt on camera.)
  if (o.dressing === false) return G;
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 3) continue;
    const t = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], n = [-t[1], t[0]];          // n: inward (left of a→b, CCW)
    const at = (u, w) => [a[0] + t[0] * u + n[0] * w, a[1] + t[1] * u + n[1] * w];
    if (L >= 6) for (let u = 3 + R() * 3; u < L - 2; u += 8 + R() * 4) { const [x, z] = at(u, ch / 2); G.box('iron', x, y + 0.012, z, 0.34, 0.025, 0.26, Math.atan2(t[1], t[0]), 0.7); }
    for (let u = R() * 2; u < L; u += 1.5 + R() * 4) {
      const [x, z] = at(u, ch * (0.3 + R() * 0.7)), r = 0.1 + R() * 0.22, k = 5 + ((R() * 3) | 0), ring = [];
      for (let j = 0; j < k; j++) { const q = (j / k) * Math.PI * 2, rr = r * (0.6 + R() * 0.5); ring.push([x + Math.cos(q) * rr * 1.4, z + Math.sin(q) * rr * 0.8]); }
      flatPoly(G, 'moss', ring, y + 0.024, 1.0 + R() * 0.25);
    }
  }
  return G;
}

/**
 * Low parapet strip over polygon `poly` (a thin rectangle along a terrace edge) from y to yTop: a stone balustrade
 * (dressed rail on squat balusters between piers) or a solid crenellated wall.
 */
/** Half the embrasure (m) a crenellated parapet keeps clear where a way crosses it (buildParapet o.gaps). */
export const GAP_HALF = 0.6;
/** Clearance (m) either side of a stair's measured crossing in a through-cut (buildParapet o.through). */
export const THROUGH_MARGIN = 0.15;
/** Subtract cut ranges from spans: [[a,b],...] minus [[c0,c1],...] → pieces (drops slivers ≤ 0.01 m). */
const cutSpans = (spans, cuts) => {
  let out = spans.filter(([a, b]) => b - a > 0.01);
  for (const [c0, c1] of cuts) out = out.flatMap(([a, b]) => [[a, Math.min(b, c0)], [Math.max(a, c1), b]]).filter(([x, y]) => y - x > 0.01);
  return out;
};
export function buildParapet(poly, y, yTop, o = {}) {
  const G = o.G || new Geo(o.seed ?? poly.flat().join(','));
  const p = ccw(poly);
  // long axis of the strip
  let best = 0, ia = 0;
  for (let i = 0; i < p.length; i++) { const b = p[(i + 1) % p.length], L = Math.hypot(b[0] - p[i][0], b[1] - p[i][1]); if (L > best) { best = L; ia = i; } }
  const a = p[ia], b = p[(ia + 1) % p.length], F = segFrame(a, b, null);
  const cx = p.reduce((s, q) => s + q[0], 0) / p.length, cz = p.reduce((s, q) => s + q[1], 0) / p.length;
  const off = (cx - a[0]) * F.n[0] + (cz - a[1]) * F.n[1], th = 0.45, H = yTop - y;
  const w0 = off - th / 2, w1 = off + th / 2;
  if (o.style === 'balustrade') {
    segBox(G, 'dressed', F, 0, F.L, w0 - 0.05, w1 + 0.05, y, y + 0.22, 1.0);
    segBox(G, 'dressed', F, 0, F.L, w0 - 0.07, w1 + 0.07, y + H - 0.2, y + H, 1.05);
    for (let u = 0.25; u < F.L - 0.1; u += 0.32) G.cyl('dressed', ...(() => { const [x, z] = F.at(u, off); return [x, y + 0.22, z]; })(), 0.1, 0.07, H - 0.42, 6, 0.98, { caps: false });
    for (let u = 0; u <= F.L + 0.01; u += Math.max(2.5, F.L / Math.max(1, Math.round(F.L / 3)))) segBox(G, 'ashlar', F, Math.max(0, u - 0.25), Math.min(F.L, u + 0.25), w0 - 0.08, w1 + 0.08, y, y + H + 0.08, 1.0);
  } else {
    // (o.through: world-point groups where a STAIR lands through the strip onto the deck behind it — the flight's
    // top is buried in the base wall (S_sw, user 2026-11-17: 114 stair verts in the wall band, the merlon at
    // u 11.5-12.7 standing over the landing), so the embrasure cuts the WHOLE parapet — base wall, coping and
    // merlons — across the flight's measured crossing + THROUGH_MARGIN. Plain o.gaps stay merlon-only: L_in's
    // ladder leans on its parapet and the man climbs over the base wall onto the terrace, so that wall stands.)
    // (o.merlonThrough: like o.through but merlons ONLY — the base wall and coping continue across it. S_sw,
    // user 2026-11-17: the wall continues across the stair exit without a merlon — the man climbs over the
    // base wall, as at L_in, so the exit stays passable; the flight's own crossing stays a full cut so the
    // stair's masonry never meets the wall.)
    const through = (o.through || []).map((pts) => {
      const us = pts.map(([x, z]) => (x - a[0]) * F.t[0] + (z - a[1]) * F.t[1]);
      return [Math.min(...us) - THROUGH_MARGIN, Math.max(...us) + THROUGH_MARGIN];
    }).filter(([c0, c1]) => c1 > 0 && c0 < F.L).map(([c0, c1]) => [Math.max(0, c0), Math.min(F.L, c1)]);
    const merlonThrough = (o.merlonThrough || []).map((pts) => {
      const us = pts.map(([x, z]) => (x - a[0]) * F.t[0] + (z - a[1]) * F.t[1]);
      return [Math.min(...us) - THROUGH_MARGIN, Math.max(...us) + THROUGH_MARGIN];
    }).filter(([c0, c1]) => c1 > 0 && c0 < F.L).map(([c0, c1]) => [Math.max(0, c0), Math.min(F.L, c1)]);
    for (const [p0, p1] of cutSpans([[0, F.L]], through)) segBox(G, 'ashlar', F, p0, p1, w0, w1, y - 0.1, y + H * 0.7, 1.0);
    // (o.gaps: world points where a way crosses the strip — a ladder's head, a climb, a stair — an embrasure there,
    // GAP_HALF either side clear of merlons: the ladder had leant on one and the man stepped through it, M21's L_in)
    const gu = (o.gaps || []).map(([x, z]) => (x - a[0]) * F.t[0] + (z - a[1]) * F.t[1]);
    for (let u = 0.1; u < F.L - 0.6; u += 1.9) {
      let pieces = cutSpans([[u, Math.min(F.L, u + 1.2)]], [...through, ...merlonThrough]);
      for (const g of gu) pieces = pieces.flatMap(([p0, p1]) => [[p0, Math.min(p1, g - GAP_HALF)], [Math.max(p0, g + GAP_HALF), p1]]);
      for (const [p0, p1] of pieces) if (p1 - p0 >= 0.3) segBox(G, 'ashlar', F, p0, p1, w0, w1, y + H * 0.7, y + H + 0.45, 0.97);
    }
    for (const [p0, p1] of cutSpans([[0, F.L]], through)) segBox(G, 'dressed', F, p0, p1, w0 - 0.05, w1 + 0.05, y + H * 0.7, y + H * 0.7 + 0.08, 1.05);
  }
  return o.G ? G : G.build(o.name || 'parapet', { ground: y });
}

// ---------------------------------------------------------------- gates
/** A local frame placed at (x, z) with heading rot: at(lx, lz) → world [x, z] (lx along rot, lz = its right). */
export function localFrame(x, z, rot) {
  const c = Math.cos(rot), s = Math.sin(rot);
  return { t: [c, s], n: [-s, c], L: 0, rot, at: (u, w) => [x + c * u - s * w, z + s * u + c * w] };
}

/**
 * Intrados height of an arch at offset u from its axis: half-span a, spring y0, rise r. r >= a: two-centred pointed
 * arch (centres on the springing line at ∓c); r < a: segmental arch.
 */
export const archY = (u, a, y0, r) => {
  const x = Math.min(Math.abs(u), a);
  if (r >= a) { const c = (r * r - a * a) / (2 * a), R = a + c; return y0 + Math.sqrt(Math.max(0, R * R - (x + c) ** 2)); }
  const R = (a * a + r * r) / (2 * r);
  return y0 + Math.sqrt(Math.max(0, R * R - x * x)) - (R - r);
};

/**
 * Arch head over a passage: masonry slices from the intrados to yTop through w0..w1 (depth), a dressed voussoir ring
 * on both faces, and the soffit. u0..u1 = the passage (centre uc).
 */
export function archHead(G, F, uc, half, w0, w1, spring, rise, yTop, mat = 'ashlar', proud = 0) {
  const n = Math.max(8, Math.round((half * 2) / 0.22)), du = (half * 2) / n;
  for (let i = 0; i < n; i++) {
    const u = -half + (i + 0.5) * du, y = Math.max(archY(u - du / 2, half, spring, rise), archY(u + du / 2, half, spring, rise));
    segBox(G, mat, F, uc + u - du / 2, uc + u + du / 2, w0, w1, y, yTop, 1);
  }
  // smooth soffit (covers the slices' stepped undersides) and a voussoir ring on both faces, following the curve
  const N = 24, P = (u, w, y) => { const [x, z] = F.at(uc + u, w); return [x, y, z]; };
  // (FACES: wound the right way round — as first built the soffit faced up and the rings and their top edges into the
  // masonry, on every frame: the voussoirs were culled from both faces and the notches between the stepped slices
  // showed through to the passage behind. Without FACES as before: what gameplay measures.)
  const flip = ((F.t[0] * F.n[1] - F.t[1] * F.n[0]) < 0) !== FACES;
  const q = (mat2, a, b, c, d, tone) => (flip ? G.quad(mat2, d, c, b, a, tone) : G.quad(mat2, a, b, c, d, tone));
  for (let k = 0; k < N; k++) {
    const ua = -half + (2 * half * k) / N, ub = -half + (2 * half * (k + 1)) / N;
    const ya = archY(ua, half, spring, rise) - 0.02, yb = archY(ub, half, spring, rise) - 0.02;
    q('dressed', P(ua, w1, ya), P(ub, w1, yb), P(ub, w0, yb), P(ua, w0, ya), 0.85);       // soffit (faces down)
    const tone = k % 2 ? 1.06 : 0.96;
    for (const [w, s] of [[w1 + 0.06, 1], [w0 - 0.06, -1]]) {
      const A = P(ua, w, ya + 0.02), B = P(ub, w, yb + 0.02), C = P(ub, w, yb + 0.58), D = P(ua, w, ya + 0.58);
      if (s > 0) q('dressed', A, D, C, B, tone); else q('dressed', A, B, C, D, tone);
      const A0 = P(ua, w - s * 0.06, ya + 0.58), B0 = P(ub, w - s * 0.06, yb + 0.58);
      if (s > 0) q('dressed', D, A0, B0, C, tone); else q('dressed', D, C, B0, A0, tone);   // the ring's top edge
    }
  }
  if (FACES) archClosed(G, F, uc, half, w0, w1, spring, rise, yTop, mat, n, N);
  // imposts (`proud`: they stand that far out of the jambs into the opening; 0 = flush, their faces in the jambs' plane)
  segBox(G, 'dressed', F, uc - half - 0.35, uc - half + proud, w0 - 0.08, w1 + 0.08, spring - 0.25, spring, 1.05);
  segBox(G, 'dressed', F, uc + half - proud, uc + half + 0.35, w0 - 0.08, w1 + 0.08, spring - 0.25, spring, 1.05);
}

/**
 * archHead's closures (FACES; user 2026-12-06 "I still see through the Valhalla towers when looking from behind"): the
 * slices step over the curve (each one's foot at the higher of its two ends), so near the springing a slice stood up to
 * a metre over the intrados, its notch closed underneath by the soffit and on the faces only as high as the ring (0.58 m)
 * — above the ring one looked into the notch and through the soffit's back to the passage; each notch is closed in both
 * face planes. And the rings, standing 6 cm proud of the faces, were open along the intrados and at the springings,
 * and behind where they rise over the masonry (a door's low head: its ring's crown stands up to 0.3 m over it).
 */
function archClosed(G, F, uc, half, w0, w1, spring, rise, yTop, mat, n, N) {
  const P = (u, w, y) => { const [x, z] = F.at(uc + u, w); return [x, y, z]; };
  const o = P(0, 0, 0), along = P(1, 0, 0).map((v, k) => v - o[k]), across = P(0, 1, 0).map((v, k) => v - o[k]);
  const Y = (u) => archY(u, half, spring, rise), du = (half * 2) / n;
  for (let i = 0; i < n; i++) {
    const ua = -half + i * du, ub = ua + du, ya = Y(ua), yb = Y(ub), ys = Math.max(ya, yb);
    if (ys - Math.min(ya, yb) < 0.005) continue;
    for (const [w, s] of [[w1, 1], [w0, -1]]) {
      const pts = ya < yb ? [P(ua, w, ya), P(ub, w, yb), P(ua, w, ys)] : [P(ua, w, ya), P(ub, w, yb), P(ub, w, ys)];
      fanTo(G, mat, pts, across.map((v) => v * s), 1);
    }
    // (and its end over the springing, where no jamb stands against it — a door head on a round wall)
    if (i === 0 || i === n - 1) {
      const u = i === 0 ? ua : ub, su = i === 0 ? -1 : 1, y = Y(u);
      if (ys - y > 0.005) fanTo(G, mat, [P(u, w0, y), P(u, w1, y), P(u, w1, ys), P(u, w0, ys)], along.map((v) => v * su), 1);
    }
  }
  for (const [w, s] of [[w1 + 0.06, 1], [w0 - 0.06, -1]]) {
    for (let k = 0; k < N; k++) {
      const ua = -half + (2 * half * k) / N, ub = -half + (2 * half * (k + 1)) / N, ya = Y(ua) - 0.02, yb = Y(ub) - 0.02;
      // (its underside down to the soffit's edge, facing into the opening)
      const into = [along[0] * (yb - ya), -(ub - ua), along[2] * (yb - ya)];
      fanTo(G, 'dressed', [P(ua, w, ya + 0.02), P(ub, w, yb + 0.02), P(ub, w - s * 0.06, yb), P(ua, w - s * 0.06, ya)], into, 0.8);
    }
    for (const [u, su] of [[-half, -1], [half, 1]]) {
      const y = Y(u);
      fanTo(G, 'dressed', [P(u, w, y), P(u, w, y + 0.56), P(u, w - s * 0.06, y + 0.56), P(u, w - s * 0.06, y)], along.map((v) => v * su), 0.95);
    }
    for (let k = 0; k < N; k++) {
      const ua = -half + (2 * half * k) / N, ub = -half + (2 * half * (k + 1)) / N, ta = Y(ua) + 0.56, tb = Y(ub) + 0.56;
      if (Math.max(ta, tb) <= yTop + 1e-4) continue;
      const ba = Math.max(yTop, Y(ua)), bb = Math.max(yTop, Y(ub)), wb = w - s * 0.06;
      fanTo(G, 'dressed', [P(ua, wb, ba), P(ub, wb, bb), P(ub, wb, Math.max(tb, bb)), P(ua, wb, Math.max(ta, ba))], across.map((v) => -v * s), 0.9);
    }
  }
}

/** Raised portcullis in the arch (oak grid shod with iron), bottom at yb, inside the passage at depth w. */
export function portcullis(G, F, uc, half, w, yb, yTop) {
  const ybf = typeof yb === 'function' ? yb : () => yb;
  let lo = Infinity;
  for (let u = -half + 0.2; u <= half - 0.15; u += 0.32) {
    const b = ybf(u); lo = Math.min(lo, b);
    segBox(G, 'timber', F, uc + u - 0.06, uc + u + 0.06, w - 0.06, w + 0.06, b, yTop, 0.75);
    segBox(G, 'iron', F, uc + u - 0.05, uc + u + 0.05, w - 0.05, w + 0.05, b - 0.25, b, 0.4);
  }
  for (let y = lo + 0.3; y < yTop; y += 0.42) {
    let a = -half + 0.1, b = half - 0.1;
    while (a < b && ybf(a) > y) a += 0.05;
    while (b > a && ybf(b) > y) b -= 0.05;
    if (b - a > 0.2) segBox(G, 'timber', F, uc + a, uc + b, w - 0.09, w - 0.03, y, y + 0.09, 0.7);
  }
}

/** Iron bracket lantern on a wall face (local u, w = face, y). */
export function wallLantern(G, F, u, w, y) {
  segBox(G, 'iron', F, u - 0.03, u + 0.03, w, w + 0.45, y + 0.35, y + 0.4, 0.5);
  const [x, z] = F.at(u, w + 0.42);
  G.cyl('iron', x, y - 0.1, z, 0.12, 0.16, 0.42, 6, 0.5);
  G.cyl('dressed', x, y - 0.06, z, 0.11, 0.11, 0.32, 6, 1.6, { caps: false });
  G.cyl('iron', x, y + 0.32, z, 0.2, 0.02, 0.18, 6, 0.5);
}

/** Crenellated parapet on corbels along local u0..u1 at the face w (outward sign `dir`), walk level y.
 * merlons=false keeps the parapet wall and coping but drops the merlon blocks (gh_sw side faces, user 2026-11-14). */
export function corbelParapet(G, F, u0, u1, w, dir, y, R = Math.random, merlons = true) {
  const wi = w - dir * 0.4, wo = w + dir * 0.32, lo = Math.min(wi, wo), hi = Math.max(wi, wo);
  for (let u = u0 + 0.4; u < u1 - 0.2; u += 1.0) segBox(G, 'dressed', F, u - 0.15, u + 0.15, Math.min(w, w + dir * 0.32), Math.max(w, w + dir * 0.32), y - 0.7, y - 0.05, 0.95);
  segBox(G, 'ashlar', F, u0, u1, lo, hi, y - 0.08, y + 1.0, 0.98);
  // (user 2026-11-14, floor z-fight check: the coping top at y+1.1 (8.1) was
  // coplanar with the flanking curtains' parapet tops — 0.13 m2 at gh_sw,
  // 0.14 m2 at gh_se (probe-floors.mjs). Raise the coping top 5 mm, the
  // windows fix's nudge precedent (mullion 4.4 -> 4.405); the merlons above
  // (from y+1.1) sink 5 mm into the coping, hidden, and stay seated.)
  segBox(G, 'dressed', F, u0, u1, lo - 0.05, hi + 0.05, y + 1.0, y + 1.105, 1.05);
  if (merlons) for (let u = u0 + 0.15; u + 1.2 < u1 + 0.01; u += 1.95) {
    segBox(G, 'ashlar', F, u, u + 1.2, lo, hi, y + 1.1, y + 1.9, 0.94 + R() * 0.1);
    segBox(G, 'dressed', F, u - 0.03, u + 1.23, lo - 0.04, hi + 0.04, y + 1.9, y + 2.0, 1.04);
  }
}

/**
 * Twin-tower gatehouse (SW / SE gates): two square towers with battered bases, walkable crenellated tops at walkY,
 * corbelled slate-coned tourelles on the outer corners, a pointed arch with a raised portcullis and open oak leaves,
 * an escutcheon panel, lanterns. Local frame: u along `rot` (the wall), w outward (+, the bridge side).
 * o: {x, z, rot, w=12, d=8, walkY=7, passage=4.5, seed, sideMerlons=true, sideParapet}
 * (sideMerlons=false drops the merlons on the two side faces only — the outer face
 * and the arch keep theirs; gh_sw only, user 2026-11-14.)
 * (sideParapet={west:[u0,u1], east:[u0,u1]} shortens each side-face parapet to the
 * given Fs-u range (= F-w range along the face); default [-D2, D2]. gh_sw only,
 * user 2026-11-14: the full-depth side parapets crossed the over-the-wall
 * corridor where the wall walk enters/exits the gatehouse, so each stops at the
 * corridor's edge — the west one keeps the outer stub, the east one the inner stub.)
 */
export function buildTwinGatehouse(o) {
  const G = new Geo(o.seed ?? `${o.x},${o.z}`), F = localFrame(o.x, o.z, o.rot ?? 0), R = G.R;
  const W2 = (o.w ?? 12) / 2, D2 = (o.d ?? 8) / 2, Y = o.walkY ?? 7, P2 = (o.passage ?? 4.5) / 2;
  const sideMerlons = o.sideMerlons ?? true;
  const sideParapet = o.sideParapet ?? {};
  const spring = 3.4, rise = 2.4;
  // `o.zfix` (LIGHTS OUT e05's gate; off by default, so M21's gates are drawn exactly as before): no two faces share a
  // plane — the outer face's plinth, band and string course run 1 / 2 / 1 cm past the tower's side faces and into the
  // passage instead of ending flush in their planes, the imposts stand 2 cm out of the jambs, the rebates' floors sink
  // under the setts (which run on under the leaves) instead of lying flush with the ground
  const zf = o.zfix ? 0.01 : 0;
  // the open leaves stand in rebates cut into the passage walls (LEAF_W across, RB deep, up to LEAF_TOP), flush with the
  // stone: the whole passage width is the way through (M21: a Panzer III, 2.9 m, through the 4.5 m SW gate — leaves
  // standing proud of the walls took a cell of it on each side)
  const LEAF_W = [-2.65, -0.25], LEAF_TOP = spring + 0.65, RB = 0.14;
  for (const s of [-1, 1]) {
    const ua = s < 0 ? -W2 : P2, ub = s < 0 ? -P2 : W2, uo = s * W2;
    const uf = s * P2, ur = s * (P2 + RB); // (the passage face, the rebate's back)
    segBox(G, 'ashlar', F, s < 0 ? ua : ur, s < 0 ? ur : ub, -D2, D2, -1.6, Y - 0.02, 1);
    for (const [w0, w1, y0, y1] of [[-D2, LEAF_W[0], -1.6, Y - 0.02], [LEAF_W[1], D2, -1.6, Y - 0.02], [LEAF_W[0], LEAF_W[1], LEAF_TOP, Y - 0.02], [LEAF_W[0], LEAF_W[1], -1.6, zf ? -0.05 : 0]]) {
      segBox(G, 'ashlar', F, Math.min(uf, ur), Math.max(uf, ur), w0, w1, y0, y1, 1);
    }
    segBox(G, 'flags', F, ua, ub, -D2, D2, Y - 0.02, Y + 0.01, 1);
    segBox(G, 'rubble', F, ua - zf, ub + zf, D2 - 0.02, D2 + 0.02, -1.6, 2.2, 0.95, { taperOut: 0.9 });
    segBox(G, 'dressed', F, ua - 2 * zf, ub + 2 * zf, D2 - 0.04, D2 + 0.16, 2.15, 2.4, 1.02);
    segBox(G, 'dressed', F, ua - zf, ub + zf, -D2 - 0.12, D2 + 0.12, Y - 1.5, Y - 1.3, 1.02);       // string course (both faces)
    corbelParapet(G, F, ua, ub, D2, 1, Y, R);                                            // outer face
    // the outer side face (perpendicular): a local frame turned 90°
    const Fs = { ...F, t: F.n.map((v) => v), n: F.t.map((v) => v * s), at: (u, w) => F.at(uo + s * w, u) };
    const sp = sideParapet[s < 0 ? 'west' : 'east'] ?? [-D2, D2];
    corbelParapet(G, Fs, sp[0], sp[1], 0, 1, Y, R, sideMerlons);
    bartizan(G, ...F.at(uo + s * 0.15, D2 + 0.15), Y, 1.25, 14, Math.atan2(F.n[1],F.n[0]),o.turretSpread);
    // cross loops on the outer face (o.loops: 'slit' = plain vertical slits, a later fort's gate), a mullioned window
    // on the inner face — the cross sits centred in the section between the dressed band (2.15-2.4) and the string
    // course (Y-1.5..Y-1.3) (user 2026-11-17)
    const um = (ua + ub) / 2;
    if (FACES) {
      light(G,F,um,3.15,.16,1.6,{plane:D2,loop:true,cross:o.loops==='slit'?0:.8});
      // Where a curtain runs obliquely into the rear of a pier,
      // keep the casement on the exposed stone next to the arch.
      const shift = o.innerInset?.[s<0?'west':'east'] ?? 0;
      light(G,F,um-s*shift,3.2,shift ? .61 : .9,1.2,{plane:-D2,sign:-1,mullion:true});
    } else {
      segBox(G, 'iron', F, um - 0.08, um + 0.08, D2, D2 + 0.02, 3.15, 4.75, 0.1);
      if (o.loops !== 'slit') segBox(G, 'iron', F, um - 0.4, um + 0.4, D2, D2 + 0.02, 3.85, 4.0, 0.1);
      segBox(G, 'iron', F, um - 0.45, um + 0.45, -D2 - 0.02, -D2, 3.2, 4.4, 0.15);
      // (windows z-fight fix: mullion top 5 mm above the iron light's top — the two top faces were coplanar at 4.4)
      segBox(G, 'dressed', F, um - 0.06, um + 0.06, -D2 - 0.06, -D2, 3.2, 4.405, 1.05);
      segBox(G, 'dressed', F, um - 0.6, um + 0.6, -D2 - 0.1, -D2, 3.05, 3.2, 1.05);
      segBox(G, 'dressed', F, um - 0.6, um + 0.6, -D2 - 0.1, -D2, 4.4, 4.6, 1.05);
    }
    // the open oak leaves, swung back into their rebates in the passage walls
    segBox(G, 'planks', F, Math.min(s * (P2 + 0.01), s * (P2 + 0.13)), Math.max(s * (P2 + 0.01), s * (P2 + 0.13)), LEAF_W[0] + 0.05, LEAF_W[1] - 0.05, 0.05, LEAF_TOP - 0.05, 0.85);
    wallLantern(G, F, s * (P2 + 0.75), D2, 3.6);
  }
  archHead(G, F, 0, P2, -D2, D2, spring, rise, Y - 0.02, 'ashlar', 2 * zf);
  // (user 2026-11-14, floor z-fight check: the deck flags top was exactly y=7.0,
  // coplanar with the flanking curtains' walk tops over the overlap where the
  // walls run onto the deck — 6.11 m2 at gh_sw after the cw_sw seat, 1.67 m2 at
  // gh_se (probe-floors.mjs). Lift the deck 1 cm, the climb fix's precedent
  // (crag wall +1 cm, m21-art.js): the flags slab thickens upward, its bottom
  // stays seated on the tower bodies at Y-0.02, the walk stays passable — the
  // corridor probe's soldier volume starts at 7.05, the deck tops at 7.01.)
  segBox(G, 'flags', F, -P2, P2, -D2, D2, Y - 0.02, Y + 0.01, 1);
  corbelParapet(G, F, -P2, P2, D2, 1, Y, R);
  portcullis(G, F, 0, P2, D2 - 1.1, (u) => archY(u, P2, spring, rise) - 0.35, Y - 1.2);
  segBox(G, 'dressed', F, -0.7, 0.7, D2 + 0.02, D2 + 0.14, Y - 1.25, Y - 0.35, 1.08);                     // escutcheon panel
  segBox(G, 'setts', F, zf ? -P2 - RB : -P2, zf ? P2 + RB : P2, -D2 - 0.3, D2 + 0.3, -0.04, 0.03, 1);
  return G.build(o.name || 'gatehouse', { ground: 0 });
}

// ---------------------------------------------------------------- towers, ranges, small buildings
/**
 * Round tower from y0 to a crenellated deck at deckY (walkable top), string courses, cross loops, a door at the
 * base, a machicolated ring under the parapet. o: {x, z, r, y0, deckY, door: heading|null, roof: false|'cone', seed}
 */
export function buildRoundTower(o) {
  const G = new Geo(o.seed ?? `${o.x},${o.z}`), R = G.R, r = o.r ?? 2.5, y0 = o.y0 ?? 0, Y = o.deckY, seg = FACES ? 44 : 22;
  const x = o.x, z = o.z;
  G.cyl('rubble', x, y0 - 0.5, z, r + 0.35, r, 1.4, seg, 0.95, { caps: false });                  // battered foot
  G.cyl('ashlar', x, y0 - 0.5, z, r, r, Y - y0 - 0.6, seg, 1, { caps: false });
  // cyl caps only the top. Close the exposed ledge with the same
  // radial stations as the masonry on both sides of the joint.
  const bed = (mat, y, reach) => {
    if (!FACES) return;
    const p = (i, d) => [x + d * Math.cos(i * 2 * Math.PI / seg), y, z + d * Math.sin(i * 2 * Math.PI / seg)];
    for (let i = 0; i < seg; i++)
      G.quad(mat, p(i, r), p(i, r + reach), p(i + 1, r + reach), p(i + 1, r), 0.82);
  };
  for (const yy of [y0 + (Y - y0) * 0.38, y0 + (Y - y0) * 0.72]) {
    G.cyl('dressed', x, yy, z, r + 0.1, r + 0.1, 0.2, seg, 1.04);
    bed('dressed', yy, 0.1);
  }
  bed('ashlar', Y - 1.1, 0.35);
  // machicolation ring: corbels, then the projecting parapet drum with merlons
  for (let k = 0; k < 16; k++) {
    const a = ((k + (FACES && o.climb != null ? .5 : 0)) / 16) * Math.PI * 2;
    if (FACES) {
      // The old blocks ran entirely inside the projecting drum.
      // Let the toe course step back against the shaft. Leave room
      // for the high loops under the smaller domestic turret.
      if (Y - y0 < 8) continue;
      const face = localFrame(x, z, a - Math.PI / 2);
      segBox(G, 'dressed', face, -.14, .14, r - .05, r + .134, Y - 1.5, Y - 1.34, .91, { bottom: true });
      segBox(G, 'dressed', face, -.16, .16, r - .05, r + .29, Y - 1.34, Y - 1.1, .96, { bottom: true, noTop: true });
    } else G.box('dressed', x + Math.cos(a) * (r + 0.15), Y - 0.75, z + Math.sin(a) * (r + 0.15), 0.32, 0.65, 0.3, a + Math.PI / 2, 0.95, 0.25);
  }
  // The flags have a 5 cm fascia. Stop the cladding beneath it.
  G.cyl('ashlar', x, Y - 1.1, z, r + 0.35, r + 0.35, FACES ? 1.05 : 1.1, seg, 1, { caps: false });
  G.cyl('flags', x, Y - 0.05, z, r + 0.35, r + 0.35, 0.05, seg, 1);
  // parapet: a solid ring (the deck stays open to the sky — a full coping disc used to roof the sentry), coping, merlons
  G.ring('ashlar', x, Y, z, r - 0.05, r + 0.35, 1.0, seg, 1);
  G.ring('dressed', x, Y + 1.0, z, r - 0.1, r + 0.42, 0.1, seg, 1.05);
  // (user 2026-11-18: no merlons under a cone roof — the cone narrows from r+0.6 at Y+1.0, so at the merlon
  // tops (Y+1.9) its radius (r+0.6)*(1-0.9/2.2r) is smaller than the merlon ring's r+0.35 for every r, and the
  // merlons poke ~0.28 m through the cone (h_tur). The parapet ring and coping stay; the cone sits on them.)
  if (o.roof !== 'cone') for (let k = 0; k < 10; k++) {
    const a0 = (k / 10) * Math.PI * 2;
    G.ring('ashlar', x, Y + 1.1, z, r - 0.05, r + 0.35, 0.8, 4, 0.95 + R() * 0.08, { a0, arc: (Math.PI * 2) / 10 * 0.55 });
  }
  // cross loops round the shaft — one tier centred in each of the three sections the string courses cut
  // (user 2026-11-17: the old even spacing sat every tier off-centre in its section)
  const Ht = Y - y0, tY = [y0 + 0.45 + 0.19 * Ht, y0 + 0.55 * Ht + 0.1, y0 + 0.86 * Ht - 0.45];
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + 0.3;
    if (FACES) {
      // On the little domestic stair turret the upper band is barely
      // half a metre high, and the adjoining gable cuts across two bays.
      const small=Ht<8, high=small && k%3===2;
      const nearLadder = o.climb != null && Math.cos(a - o.climb) > .95;
      const turn = nearLadder ? .42 : small && (k===2 || k===4) ? Math.PI/3 : 0;
      const floor=high ? y0+Ht*.72+.256 : tY[k%3]-.7;
      const height=high ? Y-1.16-floor : 1.4;
      if (height>.18) radialLight(G,x,z,r,a-turn,floor,.16,height,{loop:true,foot:high ? .051 : .11});
    }
    else G.box('iron', x + Math.cos(a) * (r + 0.01), tY[k % 3], z + Math.sin(a) * (r + 0.01), 0.04, 1.4, 0.16, a + Math.PI / 2, 0.1);
  }
  if (o.door != null) {
    const a = o.door, F = localFrame(x + Math.cos(a) * r, z + Math.sin(a) * r, a + Math.PI / 2);
    segBox(G, 'planks', F, -0.5, 0.5, -0.05, 0.06, y0, y0 + 2.0, 0.7);
    archHead(G, F, 0, 0.55, -0.12, 0.08, y0 + 2.0, 0.3, y0 + 2.6);
  }
  if (FACES && o.roof === 'cone') G.ring('timber', x, Y+.927, z, r+.33, r+.592, .084, seg, 1.12);
  if (o.roof === 'cone') G.cyl('slate', x, Y + 1.0, z, r + 0.6, 0.02, r * 2.2, seg, 1);
  return G.build(o.name || 'tower', { ground: y0 });
}

/**
 * Castle range: a long ashlar block (flat walkable roof at h, parapet on the open side) with two storeys of
 * stone-mullioned windows, doors with segmental heads, buttresses. Local frame u along rot, w outward (+ = facade).
 * o: {x, z, rot, w, d, h, y0, facade: 'S'|..., seed}
 */
export function buildRange(o) {
  const G = new Geo(o.seed ?? `${o.x},${o.z}`), F = localFrame(o.x, o.z, o.rot ?? 0), R = G.R;
  const W2 = o.w / 2, D2 = o.d / 2, H = o.h, y0 = o.y0 ?? 0;
  const top = H - 0.04;                                    // roofed: false → the level drawn over it is its roof
  segBox(G, 'ashlar', F, -W2, W2, -D2, D2, y0 - 0.3, top, 1);
  // plinth and string course run only along the open facade (outside the buried spans)
  const open = [[-W2, W2]];
  for (const [a, b] of (o.hidden || []).map(([a, b]) => [a - 0.2, b + 0.2])) {
    for (let k = open.length - 1; k >= 0; k--) {
      const [c, d] = open[k];
      if (b <= c || a >= d) continue;
      open.splice(k, 1, ...[[c, a], [b, d]].filter(([x0, x1]) => x1 - x0 > 0.3));
    }
  }
  for (const [a, b] of open) {
    segBox(G, 'rubble', F, a, b, D2 - 0.02, D2 + 0.25, y0 - 0.3, y0 + 0.8, 0.92);
    segBox(G, 'dressed', F, a, b, D2 - 0.02, D2 + 0.12, y0 + (H - y0) * 0.45, y0 + (H - y0) * 0.45 + 0.18, 1.03, { bottom: FACES });
  }
  segBox(G, 'dressed', F, -W2 - 0.05, W2 + 0.05, -D2 - 0.05, D2 + 0.12, top - 0.33, top, 1.05, { bottom: FACES });
  // The covered range has a flagstone deck drawn separately, with no vertical
  // faces. Bed it on a closed collar behind the lip of the projecting cornice.
  if (FACES) segBox(G, 'dressed', F, -W2, W2, -D2, D2, top, o.roofed === false ? H : H - 0.02, 0.9, { noTop: true });
  if (o.roofed !== false) segBox(G, 'flags', F, -W2, W2, -D2, D2, H - 0.02, H, 1);
  const bay = 4.2, nb = Math.max(1, Math.floor((2 * W2 - 1) / bay)), u0 = -(nb * bay) / 2;
  // facade spans buried by an abutting terrace (o.hidden: [[u0, u1, yTop]]): no openings / buttresses below its top
  const buried = (u, y) => (o.hidden || []).some(([a, b, t]) => u > a - 0.8 && u < b + 0.8 && y < t + 0.3);
  for (let i = 0; i < nb; i++) {
    const uc = u0 + (i + 0.5) * bay;
    if (i > 0 && !buried(u0 + i * bay, y0)) segBox(G, 'ashlar', F, u0 + i * bay - 0.35, u0 + i * bay + 0.35, D2, D2 + 0.45, y0 - 0.3, y0 + (H - y0) * 0.8, 0.96, { taperOut: 0.15 });
    for (const [yb, hh] of [[y0 + 1.1, 1.5], [y0 + (H - y0) * 0.45 + 0.9, 1.6]]) {
      if (yb + hh > H - 0.6 || buried(uc, yb + hh)) continue;
      const door = i % 4 === 1 && yb < y0 + 2;
      const ww = door ? 1.3 : 1.1, b0 = door ? y0 : yb, b1 = door ? y0 + 2.4 : yb + hh;
      // (windows z-fight fix: the light/door fronts stand 1 cm proud of the ashlar body face — at D2+0.0 they were
      // exactly coplanar with it, so the whole S facade shimmered; the dressed frame pieces already sit proud)
      if (FACES && !door) {
        light(G,F,uc,b0,ww,hh,{plane:D2,mullion:true,transom:true,barred:R()<.4});
        continue;
      }
      segBox(G, door ? 'planks' : 'iron', F, uc - ww / 2, uc + ww / 2, D2 - 0.02, D2 + 0.01, b0, b1, door ? 0.75 : 0.12);
      segBox(G, 'dressed', F, uc - ww / 2 - 0.16, uc - ww / 2, D2, D2 + 0.08, b0, b1, 1.05);
      segBox(G, 'dressed', F, uc + ww / 2, uc + ww / 2 + 0.16, D2, D2 + 0.08, b0, b1, 1.05);
      segBox(G, 'dressed', F, uc - ww / 2 - 0.2, uc + ww / 2 + 0.2, D2, D2 + 0.1, b1, b1 + 0.28, 1.07);
      if (!door) {
        segBox(G, 'dressed', F, uc - 0.05, uc + 0.05, D2, D2 + 0.06, b0, b1, 1.05);                      // mullion
        segBox(G, 'dressed', F, uc - ww / 2, uc + ww / 2, D2, D2 + 0.06, b0 + hh * 0.62, b0 + hh * 0.62 + 0.08, 1.05);
        segBox(G, 'dressed', F, uc - ww / 2 - 0.25, uc + ww / 2 + 0.25, D2, D2 + 0.16, b0 - 0.15, b0, 1.0);  // sill
        if (R() < 0.4) segBox(G, 'iron', F, uc - ww / 2, uc + ww / 2, D2 + 0.02, D2 + 0.05, b0 + 0.1, b0 + hh * 0.6, 0.35); // grille
      }
    }
  }
  return G.build(o.name || 'range', { ground: y0 });
}

/** Hipped roof over local rect u0..u1 × w0..w1 from eave y to ridge y + rh (ridge along u; pyramid when square). */
export function hipRoof(G, F, u0, u1, w0, w1, y, rh, mat = 'slate', oh = 0.35) {
  u0 -= oh; u1 += oh; w0 -= oh; w1 += oh;
  const hw = (w1 - w0) / 2, hu = (u1 - u0) / 2, inset = Math.min(hw, hu), wm = (w0 + w1) / 2;
  const P = (u, w, yy) => { const [x, z] = F.at(u, w); return [x, yy, z]; };
  const r0 = P(u0 + inset, wm, y + rh), r1 = P(u1 - inset, wm, y + rh);
  const A = P(u0, w0, y), B = P(u1, w0, y), C = P(u1, w1, y), D = P(u0, w1, y);
  const flip = (F.t[0] * F.n[1] - F.t[1] * F.n[0]) < 0;
  const q = (a, b, c, d) => (flip ? G.quad(mat, a, b, c, d) : G.quad(mat, d, c, b, a));
  const t = (a, b, c) => (flip ? G.tri(mat, a, b, c) : G.tri(mat, c, b, a));
  q(A, B, r1, r0); q(C, D, r0, r1); t(B, C, r1); t(D, A, r0);
  // eave fascia
  segBox(G, 'timber', F, u0, u1, w0, w0 + 0.12, y - 0.22, y, 0.7); segBox(G, 'timber', F, u0, u1, w1 - 0.12, w1, y - 0.22, y, 0.7);
}

/** Stone stair tower / stair block: ashlar body, hipped slate roof, an arched door, stepped stair lights. */
export function buildStairTower(o) {
  const G = new Geo(o.seed ?? `${o.x},${o.z}`), F = localFrame(o.x, o.z, o.rot ?? 0);
  const W2 = o.w / 2, D2 = o.d / 2, y0 = o.y0 ?? 0, H = y0 + o.h, doorW = o.doorSide ?? D2;
  // (o.shaft: [u0, u1] — an open stairwell shaft through the tower, full depth and full height, for a stair
  // flight that climbs inside it (M21 blk_n, user 2026-11-15: the tower IS a stair tower, and no line outside it
  // clears the tank, its way out, P57, the AT gun's wire, the jerrycans and the T_wb terrace). The body, plinth
  // and dressed course are built as two piers either side of the shaft; the hip roof still spans the whole
  // footprint — it sits above H, the flight stays below H inside the shaft, so it does not block it. The door
  // is omitted (its panel would block the shaft mouth; the shaft opening is the entrance) and any slit window
  // whose u falls inside the shaft is skipped. Without o.shaft the tower is exactly as before.)
  const sh = o.shaft;
  const uBoxes = (mat, w0, w1, yA, yB, uv) => {
    if (!sh) { segBox(G, mat, F, -W2 + w0, W2 + w1, -D2, D2, yA, yB, uv); return; }
    const [s0, s1] = sh;
    if (s0 > -W2 + w0) segBox(G, mat, F, -W2 + w0, s0, -D2, D2, yA, yB, uv);
    if (s1 < W2 + w1) segBox(G, mat, F, s1, W2 + w1, -D2, D2, yA, yB, uv);
  };
  uBoxes('ashlar', 0, 0, y0 - 0.3, H, 1);
  uBoxes('rubble', -0.12, 0.12, y0 - 0.3, y0 + 0.5, 0.92);
  uBoxes('dressed', -0.08, 0.08, H - 0.3, H, 1.05);
  hipRoof(G, F, -W2, W2, -D2, D2, H, Math.min(o.w, o.d) * 0.55, 'slate', 0.3);
  const s = Math.sign(doorW) || 1, wf = s * D2;
  if (!sh) {
    segBox(G, 'planks', F, (o.doorU ?? 0) - 0.55, (o.doorU ?? 0) + 0.55, wf - 0.02 * s, wf + 0.01 * s, y0, y0 + 2.1, 0.7);
    archHead(G, { ...F, at: (u, w) => F.at(u, w * s), n: F.n.map((v) => v * s) }, o.doorU ?? 0, 0.6, D2 - 0.1, D2 + 0.08, y0 + 2.1, 0.35, y0 + 2.75);
  }
  for (let k = 0; k < Math.floor((H - y0 - 2) / 2.6); k++) {
    const u = -W2 + 1.2 + k * ((2 * W2 - 2.4) / Math.max(1, Math.floor((H - y0 - 2) / 2.6) - 1 || 1)), yy = y0 + 3.2 + k * 2.6;
    if (sh && u > sh[0] - 0.25 && u < sh[1] + 0.25) continue; // a slit inside the shaft mouth is not a window
    if (FACES) {
      light(G,F,u,yy,.24,.9,{loop:true,plane:wf,sign:s});
      continue;
    }
    segBox(G, 'iron', F, u - 0.12, u + 0.12, wf - 0.01 * s, wf + 0.01 * s, yy, yy + 0.9, 0.12);
    segBox(G, 'dressed', F, u - 0.25, u + 0.25, Math.min(wf, wf + 0.08 * s), Math.max(wf, wf + 0.08 * s), yy - 0.12, yy, 1.05);
  }
  return G.build(o.name || 'stairtower', { ground: y0 });
}

/**
 * Inner gatehouse: a vaulted tunnel (u = 0 axis along w) with arched portals on both faces and a raised portcullis
 * on the outer (+w) face, a gate hall over it under a hipped slate roof, and a square tower on one side with a
 * pyramid roof. o: {x, z, rot, tunnel: [u0, u1], hallTop, tower: [u0, u1], towerTop, d, seed}
 */
export function buildInnerGate(o) {
  const G = new Geo(o.seed ?? `${o.x},${o.z}`), F = localFrame(o.x, o.z, o.rot ?? 0), R = G.R;
  const [t0, t1] = o.tunnel, D2 = o.d / 2, uc = (t0 + t1) / 2, half = (t1 - t0) / 2 - 0.05;
  const spring = 2.9, rise = Math.min(half, 1.6), hall = o.hallTop ?? 7.2;
  segBox(G, 'ashlar', F, t0 - 0.6, t0, -D2, D2, -0.2, hall, 1);                    // tunnel side walls
  segBox(G, 'ashlar', F, t1, t1 + 0.4, -D2, D2, -0.2, hall, 1);
  archHead(G, F, uc, half, -D2, D2, spring, rise, hall);
  segBox(G, 'dressed', F, t0 - 0.7, t1 + 0.5, -D2 - 0.1, D2 + 0.1, hall - 0.25, hall, 1.05);
  hipRoof(G, F, t0 - 0.6, t1 + 0.4, -D2, D2, hall, 2.6, 'slate', 0.35);
  portcullis(G, F, uc, half, D2 - 0.6, (u) => archY(u, half, spring, rise) - 0.3, hall - 1.2);
  segBox(G, 'dressed', F, uc - 0.6, uc + 0.6, D2, D2 + 0.12, spring + rise + 0.5, spring + rise + 1.3, 1.08);
  for (const s of [-1, 1]) {                                                      // hall windows on both faces
    for (const du of [-1.4, 1.4]) {
      if (FACES) light(G, F, uc + du, hall - 2, .6, 1.1, { plane: s * D2, sign: s, barred: true });
      else segBox(G, 'iron', F, uc + du - .3, uc + du + .3, s * D2 - .01, s * D2 + .01, hall - 2, hall - .9, .12);
    }
    wallLantern(G, { ...F, at: (u, w) => F.at(u, w * s), n: F.n.map((v) => v * s) }, t0 - 0.3, D2, 2.6);
  }
  if (o.tower) {
    const [a, b] = o.tower, top = o.towerTop ?? hall + 1.8;
    segBox(G, 'ashlar', F, a, b, -D2 - 0.3, D2 + 0.3, -0.2, top, 1);
    segBox(G, 'rubble', F, a - 0.15, b + 0.15, -D2 - 0.45, D2 + 0.45, -0.2, 0.7, 0.92);
    segBox(G, 'dressed', F, a - 0.1, b + 0.1, -D2 - 0.4, D2 + 0.4, top - 0.3, top, 1.05);
    hipRoof(G, F, a, b, -D2 - 0.3, D2 + 0.3, top, (b - a) * 0.9, 'slate', 0.35);
    for (const s of [-1, 1]) for (let yy = 2.6; yy < top - 2; yy += 2.8) {
      const tone=.1+R()*.05;
      if (FACES) light(G,F,(a+b)/2,yy,.2,1.2,{loop:true,sign:s,plane:s*(D2+.3)});
      else segBox(G, 'iron', F, (a + b) / 2 - 0.1, (a + b) / 2 + 0.1, s * (D2 + 0.3) - 0.01, s * (D2 + 0.3) + 0.01, yy, yy + 1.2, tone);
    }
  }
  segBox(G, 'setts', F, t0, t1, -D2 - 0.2, D2 + 0.2, -0.04, 0.03, 1);
  return G.build(o.name || 'innergate', { ground: 0 });
}

// ---------------------------------------------------------------- bridges, water gate, small structures
/**
 * Timber moat bridge: a plank deck on stringers over two braced trestle bents, rubble abutments, railings with
 * braces, optional stone lantern pillars at the outer (+u) end. o: {x, z, rot, w (length), d (width), deckY=0,
 * water=-1.5, lanterns=false, seed; drawn variants only: deckU0 (where the planks start at the −u end), railU0 (where
 * the railings start)}
 */
export function buildMoatBridge(o) {
  const G = new Geo(o.seed ?? `${o.x},${o.z}`), F = localFrame(o.x, o.z, o.rot ?? 0), R = G.R;
  const L2 = o.w / 2, D2 = o.d / 2, y = o.deckY ?? 0, wy = o.water ?? -1.5, d0 = o.deckU0 ?? -Infinity, r0 = o.railU0 ?? -Infinity;
  for (let u = -L2 - 0.6; u < L2 + 0.6; u += 0.3) { const t = 0.85 + R() * 0.25; if (u + 0.28 > d0) segBox(G, 'planks', F, Math.max(u, d0), u + 0.28, -D2, D2, y - 0.1, y + 0.04, t); }
  for (const w of [-D2 + 0.3, -0.6, 0.6, D2 - 0.3]) segBox(G, 'timber', F, -L2 - 0.6, L2 + 0.6, w - 0.15, w + 0.15, y - 0.5, y - 0.1, 0.8);
  for (const ub of [-L2 / 3, L2 / 3]) {
    for (const w of [-D2 + 0.35, -0.8, 0.8, D2 - 0.35]) segBox(G, 'timber', F, ub - 0.15, ub + 0.15, w - 0.15, w + 0.15, wy - 1.5, y - 0.5, 0.75);
    segBox(G, 'timber', F, ub - 0.18, ub + 0.18, -D2, D2, y - 0.75, y - 0.5, 0.75);
    segBox(G, 'timber', F, ub - 0.1, ub + 0.1, -D2 + 0.3, D2 - 0.3, wy + 0.3, wy + 0.55, 0.7);
  }
  for (const s of [-1, 1]) segBox(G, 'rubble', F, s > 0 ? L2 - 0.4 : -L2 - 1.4, s > 0 ? L2 + 1.4 : -L2 + 0.4, -D2 - 0.4, D2 + 0.4, wy - 1.2, y - 0.12, 0.9);
  for (const s of [-1, 1]) {
    const w = s * (D2 - 0.08), ra = Math.max(-L2, r0);
    for (let u = -L2; u <= L2 + 0.01; u += L2 / 3) if (u >= r0 - 0.09) segBox(G, 'timber', F, Math.max(u - 0.09, r0), u + 0.09, w - 0.09, w + 0.09, y, y + 1.15, 0.8);
    if (r0 > -L2) segBox(G, 'timber', F, r0, r0 + 0.18, w - 0.09, w + 0.09, y, y + 1.15, 0.8); // (a post where a drawn railing starts)
    segBox(G, 'timber', F, ra, L2, w - 0.07, w + 0.07, y + 1.05, y + 1.2, 0.85);
    segBox(G, 'timber', F, ra, L2, w - 0.05, w + 0.05, y + 0.55, y + 0.65, 0.8);
    if (o.lanterns) {
      const [px, pz] = F.at(L2 + 0.8, s * (D2 + 0.95)); // clear of a tank's turret overhang on the deck
      G.box('ashlar', px, y + 1.0, pz, 0.8, 2.4, 0.8, F.rot, 1);
      G.box('dressed', px, y + 2.25, pz, 0.95, 0.15, 0.95, F.rot, 1.05);
      G.cyl('iron', px, y + 2.33, pz, 0.08, 0.06, 0.25, 6, 0.5);
      G.cyl('iron', px, y + 2.55, pz, 0.16, 0.2, 0.45, 6, 0.5);
      G.cyl('dressed', px, y + 2.6, pz, 0.15, 0.15, 0.35, 6, 1.7, { caps: false });
      G.cyl('iron', px, y + 3.0, pz, 0.26, 0.02, 0.22, 6, 0.5);
    }
  }
  return G.build(o.name || 'bridge', { ground: y });
}

/**
 * Grated water gate: a masonry block over a channel (full wall depth, up to `top`, closing the curtain gap) pierced
 * by a low arch, an iron grating in it at depth `grateW`, a flagged walk on top. Local u across the channel.
 * o: {x, z, rot, w (channel), d (wall depth), top=7, water=-1.5, grateW=0, seed}
 */
export function buildWaterGate(o) {
  const G = new Geo(o.seed ?? `${o.x},${o.z}`), F = localFrame(o.x, o.z, o.rot ?? 0);
  const H2 = o.w / 2, wy = o.water ?? -1.5, D2 = (o.d ?? 0.6) / 2, top = o.top ?? 2.4, gw = o.grateW ?? 0, rise = Math.min(H2, 1.0);
  archHead(G, F, 0, H2, -D2, D2, 0.3, rise, top - 0.02);
  segBox(G, 'flags', F, -H2, H2, -D2, D2, top - 0.02, top, 1);
  const Gg = new Geo(`${o.seed}:grate`);  // the grating: its own mesh group 'grate' (raised when the lever opens it)
  for (let u = -H2 + 0.15; u < H2; u += 0.22) segBox(Gg, 'iron', F, u - 0.03, u + 0.03, gw - 0.05, gw + 0.05, wy - 1, archY(u, H2, 0.3, rise) + 2.2, 0.45);
  for (let y = wy - 0.6; y < 1.0; y += 0.35) segBox(Gg, 'iron', F, -H2, H2, gw - 0.07, gw + 0.07, y, y + 0.06, 0.45);
  segBox(Gg, 'iron', F, -H2 - 0.1, H2 + 0.1, gw - 0.12, gw + 0.12, 1.0, 1.25, 0.4);
  const g = G.build(o.name || 'watergate', { ground: wy }), grate = Gg.build('grate', { ground: wy });
  g.add(grate);
  return g;
}

/**
 * Stone stair flight from a = {x, y, z} (bottom) to b (top): solid stepped masonry (dressed treads, ashlar body),
 * a low cheek wall with a stepped coping on the open sides. o: {width=1.8, cheeks=[-1, 1], seed}
 */
export function buildStairFlight(a, b, o = {}) {
  // (`body` / `tread`: the material sets — M12's medina flights are plastered with limestone treads)
  const G = o.G || new Geo(o.seed ?? `${a.x},${a.z}`), W = o.width ?? 1.8, body = o.body ?? 'ashlar', tread = o.tread ?? 'dressed';
  const run = Math.hypot(b.x - a.x, b.z - a.z), rise = b.y - a.y, n = Math.max(2, Math.ceil(Math.abs(rise) / 0.2));
  const F = segFrame([a.x, a.z], [b.x, b.z], null), tr = run / n, y0 = Math.min(a.y, b.y) - 0.15;
  // (o.stopAt: where the flight runs into the floor it climbs to — nothing drawn past it: the steps there were inside
  // the level's masonry, the top tread coplanar with its paving and the cheek walls standing up out of the floor)
  const stop = o.stopAt ?? Infinity;
  for (let i = 0; i < n; i++) {
    const top = a.y + (rise * (i + 1)) / n, u0 = i * tr, u1 = run + 0.02;
    if (u0 >= stop) break;
    segBox(G, body, F, u0, Math.min(u1, u0 + tr + 0.02), -W / 2, W / 2, y0, top - 0.06, 1);
    segBox(G, tread, F, u0 - 0.04, u0 + tr + 0.02, -W / 2, W / 2, top - 0.06, top, 0.95 + ((i * 7) % 5) * 0.03);
    for (const s of o.cheeks ?? [-1, 1]) {
      const w0 = s < 0 ? -W / 2 - 0.3 : W / 2, w1 = s < 0 ? -W / 2 : W / 2 + 0.3;
      // (o.flushTop: the final steps' cheek walls end at the destination paving (b.y) instead of step-top + 0.55
      // with a coping cap — the exit reads flush instead of a stub wall across the landing; S_sw, user 2026-11-22:
      // the top-step cheeks stood 0.65 m proud of the terrace.)
      const flush = o.flushTop && i >= n - o.flushTop;
      segBox(G, body, F, u0, Math.min(u0 + tr + 0.02, stop), w0, w1, y0, flush ? b.y : top + 0.55, 0.97);
      if (!flush) segBox(G, tread, F, u0 - 0.02, Math.min(u0 + tr + 0.04, stop), w0 - 0.04, w1 + 0.04, top + 0.55, top + 0.65, 1.05);
    }
  }
  return o.G ? G : G.build(o.name || 'stairs', { ground: y0 });
}

/** Timber ladder from a to b (stiles + rungs every 0.3 m). */
export function buildLadder(a, b, o = {}) {
  const G = o.G || new Geo(o.seed ?? `${a.x},${a.z}`);
  const L = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z), n = Math.floor(L / 0.3);
  const h = o.heading ?? Math.atan2(b.z - a.z, b.x - a.x), px = -Math.sin(h), pz = Math.cos(h);
  for (const s of [-0.23, 0.23]) {
    const A = [a.x + px * s, a.y, a.z + pz * s], B = [b.x + px * s, b.y + 0.9, b.z + pz * s];
    const dx = B[0] - A[0], dy = B[1] - A[1], dz = B[2] - A[2], len = Math.hypot(dx, dy, dz);
    const m = new THREE.Matrix4().lookAt(new THREE.Vector3(...A), new THREE.Vector3(...B), new THREE.Vector3(0, 1, 0));
    const q = new THREE.Quaternion().setFromRotationMatrix(m), v = new THREE.Vector3();
    const corner = (x, y, z) => { v.set(x, y, -z).applyQuaternion(q); return [A[0] + v.x, A[1] + v.y, A[2] + v.z]; };
    const c = 0.035;
    G.hexa('timber', [corner(-c, -c, 0), corner(-c, c, 0), corner(c, c, 0), corner(c, -c, 0), corner(-c, -c, len), corner(-c, c, len), corner(c, c, len), corner(c, -c, len)], 0.8);
  }
  for (let i = 1; i <= n; i++) {
    const t = i / (n + 1), x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t, z = a.z + (b.z - a.z) * t;
    G.box('timber', x, y, z, 0.05, 0.05, 0.46, h, 0.75);
  }
  return o.G ? G : G.build(o.name || 'ladder', { ground: a.y });
}

/**
 * Frame on a face of a local box (half sizes W2 along u, D2 along w): at(u, w) = along the face, w out of it.
 * face: 'S' (+w side), 'N', 'E' (+u side), 'W'.
 */
export function faceFrame(F, face, W2, D2) {
  const neg = (v) => v.map((x) => -x);
  if (face === 'S') return { t: F.t, n: F.n, at: (u, w) => F.at(u, D2 + w) };
  if (face === 'N') return { t: neg(F.t), n: neg(F.n), at: (u, w) => F.at(-u, -(D2 + w)) };
  if (face === 'E') return { t: F.n, n: F.t, at: (u, w) => F.at(W2 + w, u) };
  return { t: F.n, n: neg(F.t), at: (u, w) => F.at(-(W2 + w), u) };
}

/**
 * Plain stone wing / house block: ashlar walls on a rubble plinth, string course, cornice, hipped slate roof,
 * rows of stone-framed windows on the faces listed in `faces` ('S','N','E','W' in the local frame: S = +w).
 * o: {x, z, rot, w, d, h, y0, faces=['S'], floors=2, seed}
 */
export function buildWing(o) {
  const G = new Geo(o.seed ?? `${o.x},${o.z}`), F = localFrame(o.x, o.z, o.rot ?? 0);
  const W2 = o.w / 2, D2 = o.d / 2, y0 = o.y0 ?? 0, H = y0 + o.h, fl = o.floors ?? 2, fh = (o.h - 0.6) / fl;
  segBox(G, 'ashlar', F, -W2, W2, -D2, D2, y0 - 0.3, H, 1);
  segBox(G, 'rubble', F, -W2 - 0.1, W2 + 0.1, -D2 - 0.1, D2 + 0.1, y0 - 0.3, y0 + 0.6, 0.92);
  segBox(G, 'dressed', F, -W2 - 0.1, W2 + 0.1, -D2 - 0.1, D2 + 0.1, H - 0.35, H, 1.05);
  for (let k = 1; k < fl; k++) segBox(G, 'dressed', F, -W2 - 0.06, W2 + 0.06, -D2 - 0.06, D2 + 0.06, y0 + 0.6 + k * fh - 0.1, y0 + 0.6 + k * fh + 0.08, 1.03);
  hipRoof(G, F, -W2, W2, -D2, D2, H, Math.min(o.w, o.d) * 0.5, 'slate', 0.4);
  for (const f of o.faces || ['S']) {
    const Ff = faceFrame(F, f, W2, D2), len = /[SN]/.test(f) ? 2 * W2 : 2 * D2, n = Math.max(1, Math.floor((len - 1) / 3));
    for (let i = 0; i < n; i++) {
      const u = -len / 2 + (i + 0.5) * (len / n);
      for (let k = 0; k < fl; k++) {
        const b0 = y0 + 0.6 + k * fh + 0.8, b1 = b0 + Math.min(1.7, fh - 1.2);
        if (FACES) {
          light(G,Ff,u,b0,1,b1-b0,{mullion:true,transom:k===0});
          continue;
        }
        segBox(G, 'iron', Ff, u - 0.5, u + 0.5, -0.01, 0.01, b0, b1, 0.14);
        segBox(G, 'dressed', Ff, u - 0.66, u - 0.5, 0, 0.08, b0, b1, 1.05);
        segBox(G, 'dressed', Ff, u + 0.5, u + 0.66, 0, 0.08, b0, b1, 1.05);
        segBox(G, 'dressed', Ff, u - 0.7, u + 0.7, 0, 0.12, b0 - 0.14, b0, 1.0);
        segBox(G, 'dressed', Ff, u - 0.7, u + 0.7, 0, 0.1, b1, b1 + 0.22, 1.06);
        // (windows z-fight fix: mullion top 5 mm above the iron light's top — the two top faces were coplanar at b1)
        segBox(G, 'dressed', Ff, u - 0.04, u + 0.04, 0, 0.05, b0, b1 + 0.005, 1.05);
      }
    }
  }
  return G.build(o.name || 'wing', { ground: y0 });
}

/** Plank privy: board walls, a mono-pitch shingle roof, a door with a cut-out heart, a stone step. */
export function buildOuthouse(o) {
  const G = new Geo(o.seed ?? `${o.x},${o.z}`), F = localFrame(o.x, o.z, o.rot ?? 0), W2 = (o.w ?? 1.4) / 2, D2 = (o.d ?? 1.4) / 2;
  for (const f of ['S', 'N', 'E', 'W']) {
    const Ff = faceFrame(F, f, W2, D2), len = /[SN]/.test(f) ? 2 * W2 : 2 * D2;
    for (let u = -len / 2; u < len / 2 - 0.01; u += 0.2) segBox(G, 'boards', Ff, u, u + 0.19, -0.06, 0, 0, f === 'N' ? 2.05 : 2.35, 0.8 + ((u * 13) % 1) * 0.15);
  }
  segBox(G, 'planks', F, -W2 + 0.15, W2 - 0.15, D2, D2 + 0.04, 0.05, 2.0, 0.65);               // door leaf
  segBox(G, 'iron', F, -0.08, 0.08, D2 + 0.04, D2 + 0.05, 1.6, 1.75, 0.08);                     // the heart
  segBox(G, 'rubble', F, -0.45, 0.45, D2, D2 + 0.45, -0.05, 0.15, 0.9);
  const P = (u, w, y) => { const [x, z] = F.at(u, w); return [x, y, z]; };
  G.hexa('boards', [P(-W2 - 0.2, -D2 - 0.25, 2.05), P(-W2 - 0.2, D2 + 0.3, 2.4), P(W2 + 0.2, D2 + 0.3, 2.4), P(W2 + 0.2, -D2 - 0.25, 2.05),
    P(-W2 - 0.2, -D2 - 0.25, 2.12), P(-W2 - 0.2, D2 + 0.3, 2.47), P(W2 + 0.2, D2 + 0.3, 2.47), P(W2 + 0.2, -D2 - 0.25, 2.12)], 0.6, { bottom: true });
  return G.build(o.name || 'outhouse', { ground: 0 });
}

/** Open shed on posts (the range's covered firing bench): shingle roof, a plank bench and a shooting table. */
export function buildOpenShed(o) {
  const G = new Geo(o.seed ?? `${o.x},${o.z}`), F = localFrame(o.x, o.z, o.rot ?? 0), W2 = o.w / 2, D2 = o.d / 2, H = o.h ?? 3;
  for (const u of [-W2 + 0.15, W2 - 0.15]) for (const w of [-D2 + 0.15, 0, D2 - 0.15]) segBox(G, 'timber', F, u - 0.1, u + 0.1, w - 0.1, w + 0.1, 0, H - 0.2, 0.8);
  for (const u of [-W2 + 0.15, W2 - 0.15]) segBox(G, 'timber', F, u - 0.1, u + 0.1, -D2, D2, H - 0.4, H - 0.15, 0.75);
  const P = (u, w, y) => { const [x, z] = F.at(u, w); return [x, y, z]; };
  G.hexa('boards', [P(-W2 - 0.4, -D2 - 0.3, H - 0.15), P(-W2 - 0.4, D2 + 0.3, H - 0.15), P(W2 + 0.4, D2 + 0.3, H + 0.45), P(W2 + 0.4, -D2 - 0.3, H + 0.45),
    P(-W2 - 0.4, -D2 - 0.3, H - 0.05), P(-W2 - 0.4, D2 + 0.3, H - 0.05), P(W2 + 0.4, D2 + 0.3, H + 0.55), P(W2 + 0.4, -D2 - 0.3, H + 0.55)], 0.62, { bottom: true });
  segBox(G, 'planks', F, -W2 + 0.4, -W2 + 1.2, -D2 + 0.4, D2 - 0.4, 0.75, 0.85, 0.8);         // shooting table
  for (const w of [-D2 + 0.6, D2 - 0.6]) segBox(G, 'timber', F, -W2 + 0.5, -W2 + 1.1, w - 0.05, w + 0.05, 0, 0.75, 0.75);
  segBox(G, 'planks', F, W2 - 1.0, W2 - 0.6, -D2 + 0.4, D2 - 0.4, 0.42, 0.5, 0.8);            // bench
  return G.build(o.name || 'shed', { ground: 0 });
}

/** Spoked wooden wheel (rim, felloes, 12 spokes, iron tyre, hub) at centre c, axis along `axis` (unit [x, z]). */
function spokedWheel(G, c, axis, R = 0.55, seg = 16) {
  const [ax, az] = axis, px = -az, pz = ax; // wheel plane spanned by (px, 0, pz) and y
  const P = (a, r, o) => [c[0] + px * Math.cos(a) * r + ax * o, c[1] + Math.sin(a) * r, c[2] + pz * Math.cos(a) * r + az * o];
  for (let k = 0; k < seg; k++) {
    const a0 = (k / seg) * Math.PI * 2, a1 = ((k + 1) / seg) * Math.PI * 2;
    for (const [r0, r1, mat] of [[R - 0.07, R, 'iron'], [R - 0.13, R - 0.07, 'timber']]) {
      G.quad(mat, P(a0, r1, -0.05), P(a1, r1, -0.05), P(a1, r1, 0.05), P(a0, r1, 0.05), 0.6);
      G.quad(mat, P(a0, r0, 0.05), P(a1, r0, 0.05), P(a1, r0, -0.05), P(a0, r0, -0.05), 0.6);
      G.quad(mat, P(a0, r0, 0.05), P(a0, r1, 0.05), P(a1, r1, 0.05), P(a1, r0, 0.05), 0.7);
      G.quad(mat, P(a1, r0, -0.05), P(a1, r1, -0.05), P(a0, r1, -0.05), P(a0, r0, -0.05), 0.7);
    }
  }
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2, m = P(a, (R - 0.13) / 2, 0);
    G.box('timber', m[0], m[1], m[2], 0.05, R - 0.15, 0.05, Math.atan2(pz, px), 0.7);
  }
  G.cyl('iron', c[0] - ax * 0.12, c[1] - 0.09, c[2] - az * 0.12, 0.09, 0.09, 0.18, 8, 0.5);
}

/**
 * Army horse-drawn field wagon (Hf.1-style): plank bed with side boards on two axles with spoked wheels, a canvas
 * hood on bows (covered_*), a drawbar with a swingletree. Local u along rot (the drawbar end +u). o: {x, z, rot, w, d,
 * h, covered, shells, seed}
 */
export function buildFieldWagon(o) {
  const G = new Geo(o.seed ?? `${o.x},${o.z}`), F = localFrame(o.x, o.z, o.rot ?? 0);
  const L2 = (o.w ?? 5) / 2 * 0.86, W2 = (o.d ?? 2.5) / 2 * 0.72, bed = 1.05;
  segBox(G, 'planks', F, -L2, L2, -W2, W2, bed - 0.08, bed + 0.04, 0.8);
  for (const s of [-1, 1]) {
    segBox(G, 'planks', F, -L2, L2, s * W2 - 0.04, s * W2 + 0.04, bed, bed + 0.55, 0.75);
    for (let u = -L2 + 0.3; u < L2; u += 0.9) segBox(G, 'iron', F, u - 0.03, u + 0.03, s * W2 - 0.05, s * W2 + 0.05, bed, bed + 0.55, 0.45);
  }
  for (const s of [-1, 1]) segBox(G, 'planks', F, s * L2 - 0.04, s * L2 + 0.04, -W2, W2, bed, bed + 0.5, 0.75);
  for (const u of [-L2 * 0.62, L2 * 0.55]) {
    segBox(G, 'timber', F, u - 0.06, u + 0.06, -W2 - 0.2, W2 + 0.2, 0.52, 0.62, 0.6);
    for (const s of [-1, 1]) { const [x, z] = F.at(u, s * (W2 + 0.18)); spokedWheel(G, [x, 0.55, z], s > 0 ? F.n : F.n.map((v) => -v), 0.55); }
  }
  segBox(G, 'timber', F, L2, L2 + 2.2, -0.05, 0.05, 0.62, 0.72, 0.65);                         // drawbar
  segBox(G, 'timber', F, L2 + 1.9, L2 + 2.0, -0.6, 0.6, 0.6, 0.68, 0.65);
  if (o.covered) {
    const hoodTop = Math.max(bed + 0.9, (o.h ?? 2.5)), seg = 9;
    for (let k = 0; k < seg; k++) {
      const a0 = Math.PI * (k / seg), a1 = Math.PI * ((k + 1) / seg);
      const p = (a, u) => { const [x, z] = F.at(u, Math.cos(a) * W2 * 1.04); return [x, bed + 0.5 + Math.sin(a) * (hoodTop - bed - 0.5), z]; };
      G.quad('canvas', p(a0, -L2 * 0.92), p(a0, L2 * 0.92), p(a1, L2 * 0.92), p(a1, -L2 * 0.92), o.shells ? 0.78 : 0.95);
      G.quad('canvas', p(a1, -L2 * 0.92), p(a1, L2 * 0.92), p(a0, L2 * 0.92), p(a0, -L2 * 0.92), 0.5);
    }
  }
  return G.build(o.name || 'wagon', { ground: 0 });
}

/** Draw well: a rubble-stone curb with a dressed coping, a timber gallows with a winch roller, rope and bucket, a
 * little shingled roof. o: {x, z, r=0.9, rot, seed} */
export function buildWell(o) {
  const G = new Geo(o.seed ?? `${o.x},${o.z}`), r = o.r ?? 0.9, x = o.x, z = o.z, F = localFrame(x, z, o.rot ?? 0);
  G.cyl('rubble', x, -0.1, z, r, r, 0.95, 16, 0.95, { caps: false });
  G.cyl('rubble', x, -0.1, z, r - 0.25, r - 0.25, 0.95, 16, 0.6, { caps: false });
  G.cyl('dressed', x, 0.85, z, r + 0.05, r + 0.05, 0.12, 16, 1.05);
  G.cyl('iron', x, 0.6, z, r - 0.26, r - 0.26, 0.05, 16, 0.12);                                // dark water far below
  for (const s of [-1, 1]) segBox(G, 'timber', F, s * (r - 0.05) - 0.07, s * (r - 0.05) + 0.07, -0.07, 0.07, 0.8, 2.6, 0.75);
  segBox(G, 'timber', F, -r - 0.1, r + 0.1, -0.05, 0.05, 1.55, 1.65, 0.7);
  const [cx, cz] = F.at(0, 0);
  G.box('timber', cx, 1.6, cz, 2 * r - 0.2, 0.22, 0.22, F.rot, 0.8);                           // roller
  G.box('iron', ...F.at(r + 0.15, 0).flatMap((v, i) => (i ? [1.6, v] : [v])), 0.05, 0.35, 0.05, F.rot, 0.4); // crank
  G.cyl('iron', cx, 0.95, cz, 0.012, 0.012, 0.6, 4, 0.4);
  G.cyl('planks', cx, 0.7, cz, 0.15, 0.18, 0.28, 8, 0.7);                                       // bucket
  const P = (u, w, y) => { const [px, pz] = F.at(u, w); return [px, y, pz]; };
  for (const s of [-1, 1]) G.quad('boards', P(-r - 0.3, 0, 2.95), P(r + 0.3, 0, 2.95), P(r + 0.3, s * 0.85, 2.45), P(-r - 0.3, s * 0.85, 2.45), 0.7);
  for (const s of [-1, 1]) G.quad('boards', P(-r - 0.3, s * 0.85, 2.45), P(r + 0.3, s * 0.85, 2.45), P(r + 0.3, 0, 2.95), P(-r - 0.3, 0, 2.95), 0.5);
  return G.build(o.name || 'well', { ground: 0 });
}

/**
 * A masonry fire-water basin (Löschwasserbecken) over the axis-aligned rect {x, z (NW corner), w, d}: dark ashlar
 * inner walls from the coping down past the carved terrain, a dressed coping band, a flagged apron that covers the
 * terrain's carve slope, a dark silted floor (the water reads deep), an iron ladder and a marker board. `gaps`:
 * [[side, a, b]] spans left open (side 'N'|'S'|'E'|'W', a..b along it, e.g. the channel to the water gate).
 */
export function buildBasin(r, o = {}) {
  const G = new Geo(o.seed ?? 'basin'), apron = o.apron ?? 1.1, cop = 0.42, yb = -1.38, R = G.R;
  const x0 = r.x, z0 = r.z, x1 = r.x + r.w, z1 = r.z + r.d;
  // sides as CCW-outward segments (n = right of a→b points out of the basin)
  const sides = { N: [[x1, z0], [x0, z0]], W: [[x0, z0], [x0, z1]], S: [[x0, z1], [x1, z1]], E: [[x1, z1], [x1, z0]] };
  for (const [k, [a, b]] of Object.entries(sides)) {
    const F = segFrame(a, b, null), along = (q) => (q[0] - a[0]) * F.t[0] + (q[1] - a[1]) * F.t[1];
    let spans = [[0, F.L]];
    for (const [side, g0, g1] of o.gaps || []) {
      if (side !== k) continue;
      const u0 = Math.min(along(k === 'N' || k === 'S' ? [g0, a[1]] : [a[0], g0]), along(k === 'N' || k === 'S' ? [g1, a[1]] : [a[0], g1]));
      const u1 = Math.max(along(k === 'N' || k === 'S' ? [g0, a[1]] : [a[0], g0]), along(k === 'N' || k === 'S' ? [g1, a[1]] : [a[0], g1]));
      spans = spans.flatMap(([s0, s1]) => [[s0, Math.min(s1, u0)], [Math.max(s0, u1), s1]]).filter(([s0, s1]) => s1 - s0 > 0.05);
    }
    for (const [s0, s1] of spans) {
      segBox(G, 'ashlar', F, s0, s1, -0.02, cop, yb, 0.02, 0.58);                       // inner wall (wet, dark)
      segBox(G, 'moss', F, s0, s1, -0.035, -0.02, -0.32, -0.02, 0.45);                    // algae band at the waterline
      segBox(G, 'dressed', F, s0, s1, -0.06, cop, 0.02, 0.2, 1.0);                        // coping
      segBox(G, 'paving', F, s0, s1, cop, apron, yb, 0.07, 0.9 + R() * 0.08);             // apron over the carve slope
    }
  }
  for (const [cx, cz, sx, sz] of [[x0, z0, -1, -1], [x1, z0, 1, -1], [x1, z1, 1, 1], [x0, z1, -1, 1]]) {
    if ((o.noCorner || []).some(([qx, qz]) => Math.abs(qx - cx) < 0.01 && Math.abs(qz - cz) < 0.01)) continue;
    G.box('dressed', cx + sx * cop / 2, 0.11, cz + sz * cop / 2, cop + 0.06, 0.18, cop + 0.06, 0, 1.0);
    G.box('paving', cx + sx * apron / 2, (yb + 0.07) / 2, cz + sz * apron / 2, apron, 0.07 - yb, apron, 0, 0.92);
  }
  // iron ladder on the W wall, its stiles hooked over the coping
  const lz = z0 + r.d * 0.62;
  for (const dz of [-0.22, 0.22]) { G.box('iron', x0 + 0.06, -0.55, lz + dz, 0.05, 1.5, 0.05, 0, 0.5); G.box('iron', x0 + 0.03, 0.26, lz + dz, 0.14, 0.05, 0.05, 0, 0.5); }
  for (let y = -1.0; y < 0.1; y += 0.28) G.box('iron', x0 + 0.06, y, lz, 0.03, 0.03, 0.44, 0, 0.5);
  // marker board (white, red band) on a post at the NW corner of the apron
  if (o.board !== false) {
    const bx = x0 - apron + 0.25, bz = z0 - 0.2;
    G.box('timber', bx, 0.75, bz, 0.08, 1.5, 0.08, 0, 0.7);
    G.box('plaster', bx, 1.35, bz + 0.05, 0.7, 0.45, 0.03, 0, 1.3);
    G.box('signal', bx, 1.35, bz + 0.067, 0.7, 0.08, 0.005, 0, 1.0);
  }
  const g = G.build(o.name || 'basin', { ground: 0 });
  // the silted floor (green-brown, no frost: it is under water) — what the water shader refracts, so the basin reads deep
  const frost = FROST; FROST = 0;
  const Fl = new Geo(`${o.seed ?? 'basin'}:floor`);
  flatPoly(Fl, 'rubble', [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], -1.12, 0.3);
  for (let k = 0; k < Math.round(r.w * r.d / 6); k++) {
    const cx = x0 + 0.4 + Fl.R() * (r.w - 0.8), cz = z0 + 0.4 + Fl.R() * (r.d - 0.8), rr = 0.3 + Fl.R() * 0.5, ring = [];
    for (let j = 0; j < 7; j++) { const q = (j / 7) * Math.PI * 2; ring.push([cx + Math.cos(q) * rr * (0.7 + Fl.R() * 0.5), cz + Math.sin(q) * rr * (0.7 + Fl.R() * 0.5)]); }
    flatPoly(Fl, 'moss', ring, -1.11, 0.4 + Fl.R() * 0.2);
  }
  g.add(Fl.build('basin_floor', { ground: -1.2, moss: 0, shadow: false }));
  FROST = frost;
  return g;
}
