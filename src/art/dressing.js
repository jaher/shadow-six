/**
 * Realistic procedural dressing for catalogue props the building library does not model (art integration 2 review):
 * the placeholder boxes read as grey/maroon blocks next to the real buildings and characters.
 *   - rocks      seeded, noise-displaced boulder clusters (rock_cliff PBR set)
 *   - cliff      rock massif extruded from the mission polygon: fractured, battered walls + a broken top
 *   - wall       log palisade (variants palisade*, stockade*; wire strands for *_wire), dry-stone wall with a plank
 *                cap (stone*), textured brick / concrete otherwise
 *   - tent       canvas ridge tent (walls, sagging roof, gable ends, guy ropes)
 * Textures come from the shared library (lib/1k, 512 on low, 2k albedo on ultra; ARM = AO/rough/metal). In node (unit tests) the
 * materials are plain colours. Top-facing snow comes from the scene's prop snow cover (terrain.coverPropsWithSnow).
 * Every builder only returns an Object3D in the prop's local frame; footprints stay the caller's (gameplay) ones.
 * @module art/dressing
 */
import * as THREE from 'three';
import { hypot2 } from '../core/math.js';
import { antiTile } from './anti-tiling.js';
import { applyFlap, applySway, swayWeights, canvasAttributes, transformCanvasAttrs } from './cloth-wind.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { libTextureURL } from './building-library.js';
import { extendPolygonPastEdges } from '../world/edge-extend.js';
import { scopedMemo, pendingTextureBytes, textureBytes } from '../engine/scoped-assets.js';
import { sessionCache } from '../engine/asset-cache.js';
import { fieldCloth, layCourse } from './earthworks.js';
import { medinaLoads } from './medina-loads.js';
import { MEDINA_GOODS_RX, buildMedinaGoods } from './medina-kit.js';
import { ruinedStoneWall, whitewashedBlock } from './mine-walls.js';
import { drystonePlankWall } from './norway-walls.js';
import { E01_WALL_RX, buildE01Wall } from './e01-kit.js';
import { brickDepotWall } from './depot-walls.js';
import { loadCompressedTexture } from '../engine/texture-memory.js';
import { registerHdTexture } from '../engine/hd-textures.js';
import { dressYardFence, dressGardenWall } from './furniture/yard-fence.js';
import { fenceFinish, splitPalisade, pierRails } from './furniture/split-fence.js';
import { addCableNode } from './cable-attach.js';
import { brokenGardenWall } from './brick-rubble.js';
import { ruinLook, mudRuin, stoneRuin, burntHouse } from './ruin-walls.js';
import { buildNaturalCliff, prepareNaturalCliffG } from './rock-scarp.js';

const HAS_DOM = typeof document !== 'undefined';

const TEX = new Map(), MATS = new Map();
/** A shared library texture (textures/lib/<tier>/<file>), mission-scoped: the dressing sets' maps, the ruin kit's decal atlas. */
export function libTexture(file, srgb) { return tex(file, srgb); }
function tex(file, srgb) {
  const { url, hd } = libTextureURL(file); // (hd: the full copy, after the loading screen — engine/hd-textures.js)
  const k = url + (srgb ? '|s' : ''), ck = `dressing:tex:${k}`;
  // mission-scoped (engine/scoped-assets.js): freed once no kept mission uses it
  return scopedMemo('dressing:tex', TEX, k, () => {
    const t = loadCompressedTexture(url, (loaded) => sessionCache.updateBytes(ck, textureBytes(loaded))); // BC7 / ASTC on the GPU (engine/gpu-compress.js)
    if (hd) registerHdTexture(t, hd, { onSwap: (swapped) => sessionCache.updateBytes(ck, textureBytes(swapped)) });
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, { bytes: pendingTextureBytes, free: (t) => t.dispose() });
}

/** PBR set name → [colour tint, fallback colour, normal strength]. */
const SETS = {
  rock: ['rock_cliff', 0xb8b4ac, 0x77746d, 1.2],
  rockDark: ['rock_cliff', 0x8c8984, 0x5f5c57, 1.3],   // (lib 'granite' is a log-wall texture)
  graniteFace: ['rock_cliff', 0xc4c0b8, 0x7c7972, 1.5], // M5 art pass: the massif face (own material: snow on its ledges only)
  rockOchre: ['rock_cliff', 0xe0c497, 0x9a7a52, 1.3], // M8 art pass: the desert escarpment (warm eroded rock, not dressed sandstone)
  logs: ['timber_grey', 0xc9c2b4, 0x6b6153, 1.0],
  logsTarred: ['timber_tarred', 0xffffff, 0x3c342c, 1.0],
  stone: ['fieldstone_grey', 0xffffff, 0x807b72, 1.2],
  planks: ['boards_weathered', 0xd8d0c0, 0x6d5d4a, 1.0],
  brick: ['brick_red', 0xffffff, 0x7a4336, 1.0],
  concrete: ['concrete_board', 0xffffff, 0x8b8a86, 1.0],
  canvas: ['tent_canvas', 0xb7b39a, 0x77745d, 0.8],
  burlap: ['burlap_bag', 0xc4b69a, 0x8a7a5c, 1.0],
  steel: ['paint_metal', 0x8d9278, 0x5d6250, 0.8],
  plinth: ['concrete_slab', 0xffffff, 0x8b8a86, 1.0],
  galv: ['steel_galv', 0xb0b3b5, 0x8a8d90, 0.6],
  creosote: ['timber_creosote', 0xffffff, 0x3f3226, 1.0],
  // placeholder-art pass (art/kit-*.js): walls, roofs, ground and metal finishes of the procedural kit pieces
  plaster: ['plaster_limewash', 0xffffff, 0xc9c1b0, 0.8],
  plasterWhite: ['plaster_white', 0xffffff, 0xe0dccf, 0.7],
  plasterRough: ['plaster_rough', 0xffffff, 0xb3a994, 0.9],
  limewash: ['limewash_worn', 0xffffff, 0xd8d2c2, 0.8],
  adobe: ['adobe_ochre', 0xffffff, 0xb08a5c, 1.0],
  mudbrick: ['mudbrick', 0xffffff, 0x9c7b56, 1.0],
  mudRender: ['mud_render2', 0xffffff, 0xa58866, 0.9],
  mudCap: ['plaster_rough', 0xe9d3ad, 0xb39a74, 0.9],        // M9 art pass: the camp wall's sun-bleached crown
  sandstone: ['sandstone_ochre', 0xffffff, 0xb59468, 1.1],
  ashlar: ['ashlar_limestone', 0xffffff, 0xb7ae9c, 1.0],
  rubble: ['rubble_stone', 0xffffff, 0x8a8174, 1.2],
  fieldstone: ['fieldstone', 0xffffff, 0x7e776c, 1.2],
  logHewn: ['log_hewn', 0xffffff, 0x6e5a43, 1.0],
  beam: ['timber_beam', 0xffffff, 0x5c4a36, 1.0],
  palmLog: ['palm_log', 0xffffff, 0x6b5640, 1.0],
  door: ['door_planks', 0xffffff, 0x5b4632, 1.0],
  roofTerracotta: ['roof_terracotta', 0xffffff, 0x8c4a32, 1.0],
  roofShingle: ['roof_shingle', 0xffffff, 0x4d463f, 1.0],
  roofSlate: ['roof_slate', 0xffffff, 0x4a4e52, 1.0],
  tarPaper: ['tar_paper', 0xffffff, 0x353331, 0.8],
  screed: ['screed_lime', 0xffffff, 0xb9b1a0, 0.8],
  corrRust: ['corrugated_rust', 0xffffff, 0x6e4a33, 1.0],
  corrGalv: ['corrugated_galv', 0xffffff, 0x8c9094, 1.0],
  castIron: ['cast_iron', 0xffffff, 0x2a2c2a, 0.8],
  ballast: ['gravel_grey', 0xffffff, 0x77736c, 1.2],
  gravel: ['gravel', 0xffffff, 0x8a7f6d, 1.2],
  mud: ['mud', 0xffffff, 0x4a3d2c, 1.0],
  stream: ['water_flow', 0x9aa8a2, 0x1d4a4c, 0.8],              // M18 art pass 2: the gorge's stream (streaks along v)
  sand: ['sand', 0xffffff, 0xc2a77a, 0.8],
  cobble: ['cobblestone', 0xffffff, 0x77736b, 1.1],
  glassDirty: ['glass_dirty', 0xffffff, 0x2a3236, 0.5],
  weatherboard: ['weatherboard_paint', 0xffffff, 0x8a8170, 0.9],
  brickDark: ['brick_dark', 0xffffff, 0x5a3a30, 1.0],
  granite: ['granite_polished', 0xffffff, 0x77777a, 0.6],
  sod: ['turf_grass', 0xffffff, 0x4f5a34, 1.0],
  concreteBunker: ['concrete_bunker', 0xffffff, 0x8b8a86, 1.0],
  snow: ['snow_soft', 0xffffff, 0xdfdfde, 0.5],
  // M17 art pass 2: the wheat stooks (art/wheat-stooks.js) — the thatch maps (dark weathered reed, ≈ 0.10 / 0.07 / 0.03
  // linear) lifted by a linear colour gain (5th entry) to the pale gold of a fresh harvest
  straw: ['roof_thatch', 0xffffff, 0xcdb27a, 0.8, [4.6, 4.3, 3.4]],
};

/**
 * Shared material for a dressing set (textured in the browser, flat colour in node).
 * @param {keyof SETS} name
 */
export function dressingMaterial(name) {
  const key = `${name}|${HAS_DOM ? libTextureURL(`${(SETS[name] || SETS.concrete)[0]}_diff.jpg`).url : 'node'}`;   // per preset tier
  return scopedMemo('dressing:mat', MATS, key, () => makeDressingMaterial(name), { free: (m) => m.dispose() });
}

/** The library texture set a dressing material draws (its maps are textures/lib/<tier>/<set>_diff.jpg …). */
export function dressingTextureSet(name) {
  return (SETS[name] || SETS.concrete)[0];
}

function makeDressingMaterial(name) {
  const [file, tint, flat, nrm, gain] = SETS[name] || SETS.concrete;
  let m;
  if (!HAS_DOM) m = new THREE.MeshStandardMaterial({ color: flat, roughness: 0.9 });
  else {
    const arm = tex(`${file}_arm.jpg`, false);
    // Stronger relief on porous finishes, tighter highlights on painted
    // hardware. Keep the original ARM maps and shared texture cache.
    const relief = /stone|brick|rock|concrete|timber|boards/.test(file) ? nrm * 1.17 : nrm;
    m = new THREE.MeshStandardMaterial({
      color: tint, map: tex(`${file}_diff.jpg`, true), normalMap: tex(`${file}_nor.jpg`, false),
      normalScale: new THREE.Vector2(relief, relief), roughnessMap: arm, metalnessMap: arm, aoMap: arm, aoMapIntensity: 1,
      roughness: /steel|metal/.test(file) ? .84 : 1, metalness: 1,
    });
    antiTile(m, { lib: file });   // hex tiling / low-frequency swap + world-space macro variation (art/anti-tiling.js)
    if (gain) m.color.setRGB(...gain);
  }
  m.name = `dressing:${name}`;
  m.userData.dressing = true;
  return m;
}

// ---------------------------------------------------------------- seeded noise

/** 32-bit string/number hash → uint32. */
export function seedOf(v) {
  let h = 2166136261 >>> 0;
  const s = String(v);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h;
}
/** Mulberry32 PRNG in [0, 1). */
export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const hash3 = (x, y, z, s) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647) ^ s; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
function vnoise(x, y, z, s) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const fx = x - xi, fy = y - yi, fz = z - zi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
  const L = (a, b, t) => a + (b - a) * t;
  const c = (i, j, k) => hash3(xi + i, yi + j, zi + k, s);
  return L(L(L(c(0, 0, 0), c(1, 0, 0), u), L(c(0, 1, 0), c(1, 1, 0), u), v), L(L(c(0, 0, 1), c(1, 0, 1), u), L(c(0, 1, 1), c(1, 1, 1), u), v), w) * 2 - 1;
}
/** Fractal value noise in [-1, 1]. */
export function fbm(x, y, z, s, oct = 4) {
  let a = 0, amp = 0.5, f = 1, n = 0;
  for (let o = 0; o < oct; o++) { a += vnoise(x * f, y * f, z * f, s + o * 101) * amp; n += amp; amp *= 0.5; f *= 2.03; }
  return a / n;
}

/** Tri-planar box UVs in metres / `tile` (dominant normal axis), for procedural meshes. Non-indexed geometry. */
export function boxUV(geo, tile = 3) {
  const P = geo.attributes.position, N = geo.attributes.normal, uv = new Float32Array(P.count * 2);
  for (let i = 0; i < P.count; i++) {
    const nx = Math.abs(N.getX(i)), ny = Math.abs(N.getY(i)), nz = Math.abs(N.getZ(i));
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
    const [u, v] = ny >= nx && ny >= nz ? [x, z] : nx >= nz ? [z, y] : [x, y];
    uv[i * 2] = u / tile; uv[i * 2 + 1] = v / tile;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

/**
 * Draw-call hygiene: bake every plain child mesh of `g` (any depth, not instanced) into one mesh per material and
 * shadow flag. The review measured +45 draw calls (×2 with shadows) from per-part meshes (fins, ropes, stones).
 */
/** Step 4w per-vertex wind weights that survive consolidation (canvas flap, rope/wire sway). */
const WIND_ATTRS = { aFlap: 1, aSway: 1, aFlapDir: 3, aFlapP: 4, aFlapG: 3 };

export function consolidate(g) {
  g.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(g.matrixWorld).invert(), groups = new Map(), drop = [];
  // (a visual-only subtree — the ruin kit's group, art/ruin-kit.js — keeps its own meshes and their colour layer)
  const walk = (o, f) => { if (o !== g && o.userData?.clip === false) return; f(o); for (const c of o.children) walk(c, f); };
  walk(g, (o) => {
    if (!o.isMesh || o.isInstancedMesh || o === g) return;
    const k = `${o.material.uuid}|${o.castShadow}`;
    if (!groups.has(k)) groups.set(k, { mat: o.material, cast: o.castShadow, geos: [] });
    const m = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
    const geo = transformCanvasAttrs((o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(m), m);
    for (const a of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv', ...Object.keys(WIND_ATTRS)].includes(a)) geo.deleteAttribute(a);
    if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
    groups.get(k).geos.push(geo);
    drop.push(o);
  });
  if (drop.length < 2) return g;
  for (const o of drop) o.removeFromParent();
  for (const { mat, cast, geos } of groups.values()) {
    for (const [a, k] of Object.entries(WIND_ATTRS)) if (geos.some((q) => q.attributes[a])) for (const q of geos) if (!q.attributes[a]) q.setAttribute(a, new THREE.Float32BufferAttribute(new Float32Array(q.attributes.position.count * k), k));
    const m = mesh(mergeGeometries(geos, false), mat, cast);
    m.name = g.name;
    g.add(m);
  }
  return g;
}

function mesh(geo, mat, shadow = true) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = shadow; m.receiveShadow = true;
  return m;
}

/** Weld a non-indexed geometry by position (own mergeVertices: no addon import, works in node). */
function weld(geo) {
  const P = geo.attributes.position, map = new Map(), pos = [], idx = [];
  for (let i = 0; i < P.count; i++) {
    const k = `${Math.round(P.getX(i) * 1e4)},${Math.round(P.getY(i) * 1e4)},${Math.round(P.getZ(i) * 1e4)}`;
    let j = map.get(k);
    if (j === undefined) { j = pos.length / 3; map.set(k, j); pos.push(P.getX(i), P.getY(i), P.getZ(i)); }
    idx.push(j);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

const _n = new THREE.Vector3(), _v = new THREE.Vector3();
/**
 * One boulder: a welded icosphere, fbm-displaced, chiselled by a few random fracture planes, ~40 % buried.
 * @param {number} rx half width (x) @param {number} ry height above ground @param {number} rz half depth (z)
 * @param {number} seed
 */
export function boulderGeometry(rx, ry, rz, seed, detail = 7) {
  const g = weld(new THREE.IcosahedronGeometry(1, detail));
  const R = rng(seed), P = g.attributes.position;
  const planes = [];
  for (let k = 0, n = 4 + Math.floor(R() * 4); k < n; k++) {
    _n.set(R() * 2 - 1, R() * 1.4 - 0.2, R() * 2 - 1).normalize();
    planes.push([_n.clone(), 0.62 + R() * 0.25]);
  }
  for (let i = 0; i < P.count; i++) {
    _v.fromBufferAttribute(P, i);
    const s = seed & 0xffff;
    const r = 1 + 0.28 * fbm(_v.x * 1.1 + 7, _v.y * 1.1, _v.z * 1.1, s, 3) + 0.07 * fbm(_v.x * 4.3, _v.y * 4.3, _v.z * 4.3, s + 17, 2);
    _v.multiplyScalar(r);
    for (const [n, off] of planes) { const d = _v.dot(n); if (d > off) _v.addScaledVector(n, -(d - off)); }
    _v.multiplyScalar(1 + 0.035 * fbm(_v.x * 7, _v.y * 7, _v.z * 7, s + 29, 2));   // fine grain over the fracture faces
    P.setXYZ(i, _v.x * rx, Math.max(_v.y * ry * 1.25 + ry * 0.45, -0.25), _v.z * rz);
  }
  g.computeVertexNormals();
  boxUV(g, 2.2);
  return g;
}

/** A boulder cluster filling a w × d footprint (height h), seeded by the prop id. */
export function buildRocks(p) {
  const w = p.w ?? (p.r ?? 1.5) * 2, d = p.d ?? (p.r ?? 1.5) * 2, h = p.h ?? 1.8;
  const R = rng(seedOf(p.id ?? `${p.x},${p.z}`));
  const g = new THREE.Group();
  const mat = dressingMaterial(R() < 0.5 ? 'rock' : 'rockDark');
  const main = mesh(boulderGeometry(w * 0.42, h * 0.8, d * 0.42, Math.floor(R() * 1e9)), mat);
  main.rotation.y = R() * Math.PI * 2;
  g.add(main);
  const n = w * d > 10 ? 3 : w * d > 4 ? 2 : 1;
  for (let k = 0; k < n; k++) {
    const a = R() * Math.PI * 2, s = 0.3 + R() * 0.25;
    const b = mesh(boulderGeometry(w * s * 0.5, h * s * 0.9, d * s * 0.5, Math.floor(R() * 1e9), 5), mat);
    b.position.set(Math.cos(a) * w * 0.33, 0, Math.sin(a) * d * 0.33);
    b.rotation.y = R() * Math.PI * 2;
    g.add(b);
  }
  g.name = 'dressing:rocks';
  return consolidate(g);
}

// Use the shared norm for the inset. One rounding bit can flip a cap
// diagonal between almost collinear points. On M11 the oil pool hides
// this mesh but 83 standing cells changed between browsers.
/** Polygon (CCW in x-z) offset inwards by `dist` with mitred corners (miter length capped at 3 × dist). */
function offsetPoly(poly, dist) {
  const n = poly.length, en = [];
  for (let i = 0; i < n; i++) { const [ax, az] = poly[i], [bx, bz] = poly[(i + 1) % n], l = hypot2(bx - ax, bz - az) || 1; en.push([(bz - az) / l, -(bx - ax) / l]); }
  return poly.map(([x, z], i) => {
    const [px, pz] = en[(i - 1 + n) % n], [qx, qz] = en[i];
    let mx = px + qx, mz = pz + qz; const k = 1 + px * qx + pz * qz;
    mx = k > 1e-3 ? mx / k : px; mz = k > 1e-3 ? mz / k : pz;
    const L = hypot2(mx, mz); if (L > 3) { mx *= 3 / L; mz *= 3 / L; }
    return [x - mx * dist, z - mz * dist];
  });
}

/**
 * Rock massif from a mission polygon: walls resampled every ~1.6 m, stacked rings up to `h` (plus 1.5 m buried),
 * displaced along the outward normal by vertically-stretched fbm (fractured faces, ledges), battered inwards with
 * height; a separate broken top cap (own UVs → sharp rim, snow collects on it).
 * `abut`: world segments [[[x0, z0], [x1, z1]], …] lying on the outline where the rock meets built work (M3: the dam's
 * ends and its crest stairs): the face along them stands plumb on the outline and is only ever recessed by the noise,
 * so it closes on the concrete with no bulge through it and no gap opening up the face. A segment may carry a third
 * value, `set` (m): its face then stands that far behind the outline, plumb all the same (M3: the stairs' rock side, set
 * back 0.2 m so a rifle held across the stair clears it — the stair's `ledge` fills the strip, art/dam-stairs.js).
 * `artPoints` (world [x, z], opt-in): the outline the rock is drawn on, in place of `points` (which gameplay keeps):
 * a mission's crest that wanders in bays and gullies behind its straight gameplay line (e08's bluff east of its ramp).
 * `taper`: [{ at: [x, z], r, h }, …] (world): the drawn rock falls to `h` m at `at`, rising smoothly back to the full
 * height over `r` m — only above `taperFloor` (m, default 2.2): everything below it (what a body, a hull or the head
 * room under an overhang is measured on) is the untapered rock, vertex for vertex, so the walk grid is the same. M4's
 * fjord cliffs end in thin tongues at the pier stair's gap, drawn at full height as 7–8 m rock blades over the stair.
 * @param {object} p prop params: points (world [x,z] or {x,z}), x, z (group origin), rot, h, id, abut?, taper?, taperFloor?
 */
export function buildCliff(p) {
  // cliffs audit: every theater's massifs (including snow) draw as natural jointed, bedded rock (art/rock-scarp.js)
  // over this legacy mesh, which stays what gameplay measures vertex for vertex; unthemed / `natural: false` stay legacy
  if (naturalCliff(p)) return buildNaturalCliff(p, legacyCliff, extendPolygonPastEdges);
  const h = p.h ?? 6, ox = p.x ?? 0, oz = p.z ?? 0, rot = p.rot ?? 0, c = Math.cos(rot), s = Math.sin(rot);
  const own = (p.artPoints || p.points || []).map((q) => (Array.isArray(q) ? q : [q.x, q.z]));
  // p.edge = {W, D, out}: a massif on a map edge carries on over the apron (world/edge-extend.js) instead of ending
  // in a straight wall along the map boundary; the batter / top inset keep the mission outline's proportions
  const raw = p.edge && own.length >= 3 ? extendPolygonPastEdges(own, p.edge.W, p.edge.D, p.edge.out) : own;
  const ownBox = own.length >= 3 ? [Math.max(...own.map((q) => q[0])) - Math.min(...own.map((q) => q[0])), Math.max(...own.map((q) => q[1])) - Math.min(...own.map((q) => q[1]))] : null;
  let poly = raw.length >= 3 ? raw.map(([x, z]) => { const dx = x - ox, dz = z - oz; return [dx * c + dz * s, -dx * s + dz * c]; })
    : [[-(p.w ?? 10) / 2, -(p.d ?? 4) / 2], [(p.w ?? 10) / 2, -(p.d ?? 4) / 2], [(p.w ?? 10) / 2, (p.d ?? 4) / 2], [-(p.w ?? 10) / 2, (p.d ?? 4) / 2]];
  let area = 0;
  for (let i = 0; i < poly.length; i++) { const [ax, az] = poly[i], [bx, bz] = poly[(i + 1) % poly.length]; area += ax * bz - bx * az; }
  if (area < 0) poly = poly.reverse();   // CCW in (x, z) → outward normal = (dz, -dx)
  // resample the perimeter (edgeOf: source edge + fraction, for mitred inward offsets of the top rings)
  const ring = [], edgeOf = [];
  for (let i = 0; i < poly.length; i++) {
    const [ax, az] = poly[i], [bx, bz] = poly[(i + 1) % poly.length], L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(L / 1.6));
    for (let k = 0; k < n; k++) { ring.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n]); edgeOf.push([i, k / n]); }
  }
  const N = ring.length, seed = seedOf(p.id ?? 'cliff') & 0xffff;
  // ring vertices on an `abut` segment (local frame; within 2 cm of it)
  const toLocal = ([x, z]) => { const dx = x - ox, dz = z - oz; return [dx * c + dz * s, -dx * s + dz * c]; };
  const abutSegs = (p.abut || []).map(([a, b, set]) => [toLocal(a), toLocal(b), set || 0]);
  const onSeg = ([x, z], [[ax, az], [bx, bz]]) => {
    const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
    return Math.hypot(ax + dx * t - x, az + dz * t - z) < 0.02;
  };
  // per ring vertex: how far its face stands behind the outline (a segment's optional third value, `set`), -1 = not on an abutting face
  const abut = ring.map((q) => abutSegs.reduce((m, sg) => (onSeg(q, sg) ? Math.max(m, sg[2]) : m), -1));
  // `taper`: the drawn height above `taperFloor` squeezed towards each taper point's h (smoothstep over its radius)
  const floor = p.taperFloor ?? 2.2;
  const tapers = (p.taper || []).map((q) => ({ at: q.at, r: Math.max(0.5, q.r ?? 6), h: Math.min(h, Math.max(floor + 0.3, q.h ?? floor + 0.5)) }));
  const squeeze = tapers.length && h > floor + 0.3 ? (lx, lz, y) => {
    if (y <= floor) return y;
    const wx = ox + lx * c - lz * s, wz = oz + lx * s + lz * c;
    let top = h;
    for (const q of tapers) { const u = Math.min(1, Math.hypot(wx - q.at[0], wz - q.at[1]) / q.r), k = u * u * (3 - 2 * u); top = Math.min(top, q.h + (h - q.h) * k); }
    return floor + ((y - floor) * (top - floor)) / (h - floor);
  } : (lx, lz, y) => y;
  const nrm = ring.map((_, i) => {
    const [ax, az] = ring[(i - 1 + N) % N], [bx, bz] = ring[(i + 1) % N], l = Math.hypot(bx - ax, bz - az) || 1;
    return [(bz - az) / l, -(bx - ax) / l];
  });
  const levels = Math.max(5, Math.ceil((h + 1.5) / 1.4)), y0 = -1.5;
  const pos = [], uv = [], idx = [];
  let arc = 0;
  const arcs = ring.map((q, i) => { const a = arc; const nq = ring[(i + 1) % N]; arc += Math.hypot(nq[0] - q[0], nq[1] - q[1]); return a; });
  const pw = ownBox && raw !== own ? ownBox[0] : Math.max(...poly.map((q) => q[0])) - Math.min(...poly.map((q) => q[0]));
  const pd = ownBox && raw !== own ? ownBox[1] : Math.max(...poly.map((q) => q[1])) - Math.min(...poly.map((q) => q[1]));
  // a walkable massif (mission `walkways` on its top, e.g. the M14 ridge, or `flatTop`) keeps a near-flat top just under
  // the walking height h and steep faces, so units on it stand on rock, never in it or in the air
  const flat = !!(p.flatTop || p.walkways?.length);
  const batK = flat ? Math.min(0.3, 0.08 * h) : Math.min(0.3 * h, 0.2 * Math.min(pw, pd));   // top inset: 30 % of h, less on narrow outcrops
  const top = [], offs = [];
  for (let l = 0; l <= levels; l++) {
    const t = l / levels, y = y0 + (h - y0) * t;
    for (let i = 0; i <= N; i++) {   // i = N duplicates i = 0 (UV seam)
      const k = i % N, [x, z] = ring[k], [nx, nz] = nrm[k];
      const col = fbm(x * 0.2 + z * 0.07, y * 0.07, z * 0.2 - x * 0.05, seed, 4);          // vertical fracture columns
      const fine = fbm(x * 1.1, y * 0.9, z * 1.1, seed + 9, 2);
      const ledge = Math.round(y / 2.3) * 2.3 - y;                                             // horizontal ledges
      const tt = Math.max(0, (y - 0) / h);
      const bat = batK * Math.pow(tt, 1.15);                                                     // battered walls
      // the rim never bulges inwards (the top rings start from the clean inset contour: no folds / holes)
      const d = (l === levels ? Math.max(-0.2, 2.1 * col + 0.35 * fine) : 2.1 * col + 0.35 * fine + 0.3 * ledge) - bat;
      const yy = l === levels ? (flat ? h - 0.1 - 0.3 * Math.abs(fbm(x * 0.2, 3.1, z * 0.2, seed + 3, 3)) : h + 0.9 * fbm(x * 0.2, 3.1, z * 0.2, seed + 3, 3))
        : Math.min(y + (l > 0 ? 0.35 * fine : 0), flat ? h - 0.1 : Infinity);
      // batter through a mitred inset of the polygon (per-vertex normals pushed the corners past their neighbours);
      // the noise alone goes along the vertex normal
      const O = offs[l] || (offs[l] = offsetPoly(poly, bat)), [e, t] = edgeOf[k];
      // an abutting face: plumb on the outline (no batter), the noise only recessing it (never through the concrete)
      const on = abut[k] >= 0;
      const A = on ? poly[e] : O[e], B = on ? poly[(e + 1) % poly.length] : O[(e + 1) % O.length];
      const dd = on ? Math.min(0, 0.5 * (2.1 * col + 0.35 * fine)) - 0.03 - abut[k] : d + bat;
      const px = A[0] + (B[0] - A[0]) * t + nx * dd, pz = A[1] + (B[1] - A[1]) * t + nz * dd;
      const ys = squeeze(px, pz, yy); // (taper: above the floor only; the cap's rim squeezes at the same points)
      pos.push(px, ys, pz);
      uv.push((i === N ? arc : arcs[k]) / 5, ys / 5);
      if (l === levels && i < N) top.push([px, yy, pz]);
    }
  }
  const W = N + 1;
  for (let l = 0; l < levels; l++) for (let i = 0; i < N; i++) {
    const a = l * W + i, b = a + 1, c2 = a + W, d2 = c2 + 1;
    idx.push(a, d2, b, a, c2, d2);   // outward-facing (T × up points inwards)
  }
  // broken top (own vertices → sharp rim): rings shrinking towards the centroid with rolling height, then a cap
  const base = pos.length / 3;
  let cx = 0, cz = 0;
  for (const [x, , z] of top) { cx += x / N; cz += z / N; }
  const RINGS = 4, bat0 = batK;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const [x, , z] of top) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z); }
  let inStep = Math.max(0.2, Math.min(1.3, Math.min(maxX - minX, maxZ - minZ) * 0.35 / RINGS));
  // the innermost inset must not invert any edge (short edges collapse first)
  const keeps = (dist) => { const o = offsetPoly(poly, dist); return o.every(([ax, az], i) => { const [bx, bz] = o[(i + 1) % o.length], [px, pz] = poly[i], [qx, qz] = poly[(i + 1) % poly.length]; return (bx - ax) * (qx - px) + (bz - az) * (qz - pz) > 0.25 * ((qx - px) ** 2 + (qz - pz) ** 2); }); };
  while (inStep > 0.05 && !keeps(bat0 + 0.3 + RINGS * inStep)) inStep *= 0.7;
  for (let r = 0; r <= RINGS; r++) {
    const off = offsetPoly(poly, bat0 + 0.3 + r * inStep);   // mitred inset polygon (per-vertex normals folded at corners)
    for (let i = 0; i < N; i++) {
      const [rx, y, rz] = top[i], [e, t] = edgeOf[i], A = off[e], B = off[(e + 1) % off.length];
      const X = r === 0 ? rx : A[0] + (B[0] - A[0]) * t, Z = r === 0 ? rz : A[1] + (B[1] - A[1]) * t;
      const k = Math.pow(r / RINGS, 0.8);   // blend from the rim height into the rolling top (no step at the rim)
      // (the cap's outer ring IS the walls' top ring, vertex for vertex: lifted 5 cm off it, the rim was a slit the sea
      // showed through wherever a face was seen edge-on past a notch — e05's north cliff, review r2)
      const lift = r === 0 ? 0 : 0.05;
      const Y = flat ? (y + lift) * (1 - k) + (h - 0.06 - 0.14 * Math.abs(fbm(X * 0.3, 7.7, Z * 0.3, seed + 5, 3))) * k
        : (y + lift) * (1 - k) + (h + 0.6 + 1.6 * fbm(X * 0.09, 7.7, Z * 0.09, seed + 5, 3) + 0.4 * fbm(X * 0.5, 1.3, Z * 0.5, seed + 6, 2)) * k;
      pos.push(X, squeeze(X, Z, Y), Z); uv.push(X / 9 + 0.37, Z / 9 + 0.61);   // wider tiling seen from above
    }
  }
  for (let r = 0; r < RINGS; r++) for (let i = 0; i < N; i++) {
    const a = base + r * N + i, b = base + r * N + (i + 1) % N, c3 = a + N, d3 = b + N;
    idx.push(a, d3, b, a, c3, d3);   // up-facing (T × inward points down)
  }
  const inner = base + RINGS * N;
  const tris = THREE.ShapeUtils.triangulateShape(top.map((_, i) => new THREE.Vector2(pos[(inner + i) * 3], pos[(inner + i) * 3 + 2])), []);
  const PY = (k) => [pos[k * 3], pos[k * 3 + 2]];
  for (const [a, b, c3] of tris) {   // wind every cap triangle up
    const [ax, az] = PY(inner + a), [bx, bz] = PY(inner + b), [qx, qz] = PY(inner + c3);
    const up = (bz - az) * (qx - ax) - (bx - ax) * (qz - az) > 0;   // y of (b - a) × (c - a)
    idx.push(inner + a, up ? inner + b : inner + c3, up ? inner + c3 : inner + b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  if (tapers.length) {
    // a tapered tongue brings its tip's cap down into view. At a thin tongue's sharp tip the cap's mitred inset rings
    // run far along the tongue and cross: the cap folds, and the vertex normals there average the folded (down-facing)
    // triangles and point down, drawn black (and snowless) on the up-facing ones. Within a taper's radius a cap vertex
    // steeper than 60° is pointed up, leaning 30 % its own way: positions untouched, untapered cliffs bit-identical.
    const P = g.attributes.position, Nm = g.attributes.normal;
    for (let i = base; i < Nm.count; i++) {
      if (Nm.getY(i) >= 0.5) continue;
      const lx = P.getX(i), lz = P.getZ(i), wx = ox + lx * c - lz * s, wz = oz + lx * s + lz * c;
      if (!tapers.some((q) => Math.hypot(wx - q.at[0], wz - q.at[1]) < q.r)) continue;
      const nx = 0.3 * Nm.getX(i), nz = 0.3 * Nm.getZ(i), l = Math.hypot(nx, 0.9, nz);
      Nm.setXYZ(i, nx / l, 0.9 / l, nz / l);
    }
  }
  const m = mesh(g, dressingMaterial(p.rockMat || 'rock')); // (`rockMat`: M8's warm desert rock for its S drop)
  m.userData.capStart = base;
  m.name = 'dressing:cliff';
  const grp = new THREE.Group(); grp.add(m); grp.name = 'dressing:cliff';
  return grp;
}

/** Is this massif drawn as natural rock (art/rock-scarp.js)? */
const naturalCliff = (p) => !!p.theater && !p.legacy && p.natural !== false;
const legacyCliff = (q) => buildCliff({ ...q, legacy: true });

/** buildCliff's natural rock built ahead as a sliced job (engine/slice.js); buildCliff with the same `p` then takes it. */
export function* prepareCliffG(p) {
  if (naturalCliff(p)) yield* prepareNaturalCliffG(p, legacyCliff, extendPolygonPastEdges);
}

let LOG_GEO = null;
/** Unit palisade stake: radius 1, height 1, sharpened top (lathe, 7 sides). */
function logGeometry() {
  if (LOG_GEO) return LOG_GEO;
  const prof = [[0.001, -0.02], [1, -0.02], [1, 0.86], [0.55, 0.94], [0.08, 1.0]].map(([x, y]) => new THREE.Vector2(x, y));
  LOG_GEO = new THREE.LatheGeometry(prof, 7);
  const uv = LOG_GEO.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.5, uv.getY(i) * 1.6);   // grain runs along the log
  return LOG_GEO;
}

const WALL_KIND = (variant = '', mat = '') => {
  const v = String(variant);
  if (/brick_railing/.test(v)) return 'brick'; // M18 art pass: the prison camp's low brick walls (not a stockade palisade)
  if (/palisade|stockade|log/.test(v)) return 'palisade';
  if (/canal_parapet/.test(v)) return 'ashlar';
  if (/medina|mosque/.test(v)) return 'limewash'; // M12 art pass: Tunis lime-washed rubble walls (sandstone coping), not brick
  if (/ruins_mudbrick/.test(v)) return 'mudbrick'; // M8 art pass: the desert village ruins (ruinedMudWall; also M10's)
  if (/stone|dry|field/.test(v) || mat === 'stone') return 'stone';
  if (mat === 'concrete' || /concrete/.test(v)) return 'concrete';
  return 'brick';
};

/**
 * Linear wall visual in world coordinates (same frame as props.js buildLinear).
 * @param {number[][]} points polyline [[x, z], …]
 * @param {{variant?: string, mat?: string, h: number, width: number, id?: string}} o
 */
/** How far a palisade's stakes step away from a wall walk's deck (m). */
export const WALK_SHIFT = 0.2;
/**
 * Signed across-shift (along the left normal nx, nz) for a stake at (x, z): −WALK_SHIFT·side when a walkway
 * ({points, width}) covers the spot, side = the walk's side of the line; 0 elsewhere.
 */
export function walkShiftAt(x, z, nx, nz, walkways) {
  for (const w of walkways || []) {
    const p = w.points.map((q) => (Array.isArray(q) ? q : [q.x, q.z]));
    for (let k = 0; k + 1 < p.length; k++) {
      const [cx, cz] = p[k], [dx, dz] = p[k + 1], l2 = (dx - cx) ** 2 + (dz - cz) ** 2 || 1;
      // the raised walk (nav line fill) runs half its width past each end: so do the stepped-off stakes
      const L = Math.sqrt(l2), ext = (w.width ?? 1.2) / 2 / L;
      let t = ((x - cx) * (dx - cx) + (z - cz) * (dz - cz)) / l2;
      if (t < -ext || t > 1 + ext) continue;
      t = Math.max(0, Math.min(1, t));
      const fx = cx + (dx - cx) * t, fz = cz + (dz - cz) * t;
      if (Math.hypot(fx - x, fz - z) > (w.width ?? 1.2) / 2 + 0.05) continue;
      const side = Math.sign((fx - x) * nx + (fz - z) * nz) || 1;
      return -side * WALK_SHIFT;
    }
  }
  return 0;
}

export function buildWall(points, o) {
  const kind = WALL_KIND(o.variant, o.mat), h = o.h ?? 2, width = o.width ?? 0.4;
  const root = new THREE.Group(); root.name = `dressing:wall:${kind}`;
  const R = rng(seedOf(o.id ?? points.flat().join(',')));
  if (kind === 'palisade') {
    const mats = [], M4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), ps = new THREE.Vector3();
    const rails = new THREE.Group(), stakes = [], runs = [];
    for (let k = 0; k + 1 < points.length; k++) {
      const [ax, az] = points[k], [bx, bz] = points[k + 1], L = Math.hypot(bx - ax, bz - az);
      if (L < 1e-3) continue;
      const tx = (bx - ax) / L, tz = (bz - az) / L;
      const chunks = []; // runs of stakes with the same walk shift → their own rails
      // the run's free ends are flush (first stake starts AT the start, last one ends AT the end): a run cut at a
      // gate / building meets it `linearGap` short (placement rule a); inner corners keep the 0.14 m step-in
      const first = k === 0, isLast = k + 2 === points.length;
      for (let dd = first ? 0 : 0.14; dd < L; ) {
        const r = 0.11 + R() * 0.045, H = h * (0.93 + R() * 0.12);
        if (isLast && dd + 2 * r > L) dd = Math.max(0, L - 2 * r);
        let x = ax + tx * (dd + r), z = az + tz * (dd + r);
        // a wall walk runs along here: the stakes stand in front of its deck (never through a sentry's legs)
        const sh = walkShiftAt(x, z, -tz, tx, o.walkways);
        x -= tz * sh; z += tx * sh;
        e.set((R() - 0.5) * 0.05, R() * Math.PI * 2, (R() - 0.5) * 0.05);
        M4.compose(ps.set(x, -0.3, z), q.setFromEuler(e), sc.set(r, H + 0.3, r));
        mats.push(M4.clone()); stakes.push({ x, z, top: H, r });
        const last = chunks[chunks.length - 1];
        if (last && last.sh === sh) last.d1 = dd + 2 * r; else chunks.push({ sh, d0: dd, d1: dd + 2 * r });
        dd += 2 * r + 0.015;
      }
      // two split-log rails on the inside face
      for (const c of chunks) for (const y of [h * 0.28, h * 0.72]) {
        const len = c.d1 - c.d0, mid = (c.d0 + c.d1) / 2, off = 0.2 + c.sh;
        const rail = mesh(new THREE.BoxGeometry(len, 0.16, 0.1), fenceFinish());
        rail.position.set(ax + tx * mid - tz * off, y, az + tz * mid + tx * off);
        rail.rotation.y = -Math.atan2(bz - az, bx - ax);
        rails.add(rail);
        const corner = !first && c === chunks[0] ? c.d0 : 0;
        runs.push({ x: ax + tx*c.d0, z: az + tz*c.d0, tx, tz, len, y, h, shift: c.sh, corner });
      }
    }
    const inst = new THREE.InstancedMesh(logGeometry(), fenceFinish(), Math.max(1, mats.length));
    mats.forEach((m, i) => inst.setMatrixAt(i, m));
    inst.count = mats.length;
    inst.castShadow = inst.receiveShadow = true;
    inst.name = 'palisade';
    consolidate(rails);
    // A village stock fence and a defended camp can both be built
    // from timber. Only the camps carry iron straps and security wire.
    const coping = /wire/.test(String(o.variant));
    const security = coping || o.id === 'camp_wall' || o.variant === 'palisade_plank';
    splitPalisade(inst, rails, runs, o.theater === 'snow', security);
    root.add(inst, rails);
    // barbed-wire coping (art/wire-obstacles.js coping_bracket): brackets on the tallest stakes, strands clear of every top
    if (security) root.userData.wireRun = {
      type: 'coping_bracket', def: { id: o.id, variant: o.variant, type: 'wall', h }, points,
      coping: { stakes, trimOnly: !coping },
    };
    return root;
  }
  // M4 art pass (Stokkan): the HQ's outer wall is rendered masonry on a granite socle under an iron railing; the inner
  // wall a tarred board fence on posts (vertical boards, two rails, braces on the yard side, a plank cap)
  if (/^masonry_railing$/.test(String(o.variant))) return stoneRailingWall(points, { ...o, h, width }, R, 'plaster');
  if (/^timber_fence$/.test(String(o.variant))) return boardFence(points, { ...o, h, width }, R);
  // M16 art pass: the burned-out house's shell (brick with plaster and wallpaper remnants, charred joists, jagged tops)
  if (/^ruin_burnt_walls$/.test(String(o.variant))) return ruinLook(buildBurntWall(points, o, h, width, R), burntHouse(points, { h, width, id: o.id, theater: o.theater }));
  // M16 art pass 2: the S street's shattered brick garden wall (art/brick-rubble.js), not a burned room's party wall
  if (/^ruin_wall_stub$/.test(String(o.variant))) return brokenGardenWall(points, o, h, width, R);
  if (kind === 'mudbrick' && /ruin/.test(String(o.variant))) return ruinLook(ruinedMudWall(points, { ...o, h, width }, R), mudRuin(points, { h, width, id: o.id, theater: o.theater, bay: o.bay }));
  // M20 art pass (art/mine-walls.js): the field ruins' broken stone walls and the base's whitewashed concrete block
  if (o.variant === 'ruin_wall') return ruinLook(ruinedStoneWall(points, { ...o, h, width }, R), stoneRuin(points, { h, width, id: o.id, theater: o.theater, kind: 'stone', min: 0.74, capTop: h * 1.08 }));
  if (o.variant === 'whitewashed_concrete') return whitewashedBlock(points, { ...o, h, width }, R);
  // M1 art pass (art/norway-walls.js): the south bank's dry-stone wall under its plank lean-to roof
  if (o.variant === 'stone_plank_roof') return drystonePlankWall(points, { ...o, h, width }, R);
  // LIGHTS OUT e01 (art/e01-kit.js): Puglian dry-stone field walls, the masseria's rubble compound wall, the radio room
  if (E01_WALL_RX.test(String(o.variant))) return buildE01Wall(points, { ...o, h, width }, R);
  // M0 art pass (art/depot-walls.js): the sandbox depot's Flemish brick yard wall (pilasters, tarred plinth, blue-stone coping)
  if (/^brick_depot(_wire)?$/.test(String(o.variant))) return brickDepotWall(points, { ...o, h, width }, R);
  if (/^mudbrick_broken$/.test(String(o.variant))) return ruinLook(ruinedMudWall(points, { ...o, h, width }, R), mudRuin(points, { h, width, id: o.id, theater: o.theater, capTop: h + 0.35 })); // M9 art pass: the broken stub
  // M9 art pass: the octagon; M10 art pass: the El Agheila compound walls (`wall_mudbrick`, `wall_mudbrick_wire`)
  if (/^(wall_)?mudbrick(_wire)?$/.test(String(o.variant))) return campMudWall(points, { ...o, h, width }, R);
  if (kind === 'stone' && /ruined_stone_low/.test(String(o.variant))) return ruinLook(ruinedFieldWall(points, { ...o, h, width }, R), stoneRuin(points, { h, width, id: o.id, theater: o.theater, kind: 'stoneGrey', min: 0.8, base: 0.98, capTop: h * 1.3 }));
  if (kind === 'stone' && /stone_railing/.test(String(o.variant))) return stoneRailingWall(points, { ...o, h, width }, R);
  if (kind === 'brick' && /brick_railing/.test(String(o.variant))) return stoneRailingWall(points, { ...o, h, width }, R, 'brick');
  const mat = dressingMaterial(kind);
  for (let k = 0; k + 1 < points.length; k++) {
    const [ax, az] = points[k], [bx, bz] = points[k + 1], L = Math.hypot(bx - ax, bz - az);
    if (L < 1e-3) continue;
    const geo = boxUV(new THREE.BoxGeometry(L + width, h, width), kind === 'stone' ? 1.6 : 2.4);
    const seg = mesh(geo, mat);
    seg.position.set((ax + bx) / 2, h / 2, (az + bz) / 2);
    seg.rotation.y = -Math.atan2(bz - az, bx - ax);
    root.add(seg);
    if (/canal_parapet/.test(String(o.variant))) { // M16 quay parapet: a projecting limestone coping on the dressed wall
      const cap = mesh(boxUV(new THREE.BoxGeometry(L + width + 0.12, 0.14, width + 0.16), 1.4), dressingMaterial('ashlar'));
      cap.position.set(seg.position.x, h, seg.position.z); cap.rotation.y = seg.rotation.y;
      root.add(cap);
    } else if (kind === 'limewash') { // a crowned sandstone coping with a drip lip and a darker damp plinth
      const cap = mesh(boxUV(new THREE.BoxGeometry(L + width + 0.08, 0.14, width + 0.12), 1.2), dressingMaterial('sandstone'));
      cap.position.set(seg.position.x, h + 0.07, seg.position.z); cap.rotation.y = seg.rotation.y;
      const plinth = mesh(boxUV(new THREE.BoxGeometry(L + width + 0.04, Math.min(0.5, h * 0.2), width + 0.06), 1.4), dressingMaterial('mudRender'));
      plinth.position.set(seg.position.x, Math.min(0.5, h * 0.2) / 2, seg.position.z); plinth.rotation.y = seg.rotation.y;
      root.add(cap, plinth);
    }
    if (/plank|roof|cap/.test(String(o.variant))) {
      const cap = mesh(boxUV(new THREE.BoxGeometry(L + width + 0.2, 0.1, width + 0.3), 2), dressingMaterial('planks'));
      cap.position.set(seg.position.x, h + 0.05, seg.position.z); cap.rotation.y = seg.rotation.y;
      root.add(cap);
    }
  }
  if (o.variant === 'wood_fence_broken') return dressGardenWall(consolidate(root), points, h);
  // M11's ruined stone walls (`wall_ruined_stone`): the plain boxes stay the stamping source, drawn as broken masonry
  if (/ruined_stone/.test(String(o.variant)) && kind === 'stone') {
    // (broken down to ~2 m in places — still over a man's eyes: the gameplay wall hides what it hides — big fallen blocks)
    return ruinLook(consolidate(root), stoneRuin(points, { h, width, id: o.id, theater: o.theater, kind: o.theater === 'desert' ? 'limestone' : 'stone', min: Math.min(0.7, 2.0 / h),
      skin: o.theater === 'desert' ? 0.25 : 0, soot: 0.2, biteEvery: 2.8, unitScale: 1.45, tall: true, streaks: 0.45 }));
  }
  return consolidate(root);
}

let BURNT = null;
/** Charred brick + soot-stained plaster materials of the burnt shells (shared clones, darkened). */
function burntMats() {
  if (BURNT) return BURNT;
  const dark = (m, c) => { const x = m.clone(); x.color = new THREE.Color(c); x.name = `${m.name || 'm'}:burnt`; return x; };
  BURNT = { brick: dark(dressingMaterial('brick'), 0x7a625c), plaster: dark(dressingMaterial('plaster'), 0x9a9286),
    soot: new THREE.MeshStandardMaterial({ color: 0x15130f, roughness: 1, transparent: true, opacity: 0.72, depthWrite: false, name: 'burnt:soot' }),
    beam: dark(dressingMaterial('creosote'), 0x2a221c), rubble: dressingMaterial('rubble') };
  return BURNT;
}

/**
 * Burned-out house walls along a polyline (world frame): brick shell with jagged broken tops (never below 60 % of the
 * gameplay height, so the wall still reads as the sight block it is), a ragged inner plaster skin with soot above it,
 * charred joist stubs in their pockets at the first floor, broken bricks heaped at the foot within 0.5 m of the face.
 */
function buildBurntWall(points, o, h, width, R) {
  const M = burntMats(), root = new THREE.Group(); root.name = 'dressing:wall:burnt';
  const minF = h < 2 ? 0.78 : 0.6;
  for (let k = 0; k + 1 < points.length; k++) {
    const [ax, az] = points[k], [bx, bz] = points[k + 1], L = Math.hypot(bx - ax, bz - az);
    if (L < 1e-3) continue;
    const segs = Math.max(4, Math.round((L + width) / 0.45));
    // broken top: a wandering line (runs of level courses, gentle slopes) with a few deep bites where floors fell in
    const drop = [], deep = 1 - minF;
    let cur = R() * 0.12, target = cur;
    for (let i = 0; i <= segs; i++) {
      if (R() < 0.22) target = R() < 0.4 ? 0.45 * deep + R() * 0.55 * deep : R() * 0.2;
      cur += (target - cur) * (0.35 + R() * 0.3);
      drop.push(Math.min(deep, Math.max(0, cur + (R() - 0.5) * 0.03)));
    }
    const jag = (geo, top) => {
      const P = geo.attributes.position;
      for (let i = 0; i < P.count; i++) if (P.getY(i) > 0) {
        const t = Math.min(1, Math.max(0, P.getX(i) / (L + width) + 0.5));
        P.setY(i, top / 2 - top * Math.min(1 - minF, drop[Math.round(t * segs)]));
      }
      geo.computeVertexNormals();
      return geo;
    };
    const rot = -Math.atan2(bz - az, bx - ax), cx = (ax + bx) / 2, cz = (az + bz) / 2;
    const place = (m, y, off = 0) => { m.position.set(cx - (bz - az) / L * off, y, cz + (bx - ax) / L * off); m.rotation.y = rot; root.add(m); return m; };
    place(mesh(boxUV(jag(new THREE.BoxGeometry(L + width, h, width, segs, 1, 1), h).toNonIndexed(), 2.4), M.brick), h / 2);
    // plaster skins on both faces (rooms were on both sides of party walls), ragged lower than the brick
    for (const s of [-1, 1]) {
      const ph = h * (0.55 + R() * 0.2);
      const g = jag(new THREE.BoxGeometry(L + width - 0.3, ph, 0.03, segs, 1, 1), ph);
      place(mesh(boxUV(g.toNonIndexed(), 2), M.plaster), ph / 2, s * (width / 2 + 0.016));
      // soot licks above the window line: irregular patches, darkest at the broken top
      for (let d = -L / 2 + 0.3; d < L / 2 - 0.3; d += 0.7 + R() * 1.6) {
        if (R() < 0.35) continue;
        const pw = 0.5 + R() * 1.3, phh = 0.4 + R() * 0.8, t = Math.min(1, Math.max(0, (d + L / 2) / L));
        const top = h * (1 - Math.min(1 - minF, drop[Math.round(t * segs)])) - 0.05;
        const m = mesh(new THREE.BoxGeometry(pw, Math.min(phh, top - ph * 0.6), 0.02), M.soot, false);
        m.position.set(cx + (bx - ax) / L * d - (bz - az) / L * s * (width / 2 + 0.012), top - Math.min(phh, top - ph * 0.6) / 2,
          cz + (bz - az) / L * d + (bx - ax) / L * s * (width / 2 + 0.012));
        m.rotation.y = rot; root.add(m);
      }
    }
    if (h > 2.4) for (let d = 0.8; d < L - 0.4; d += 0.9 + R() * 0.6) { // charred joist stubs at the first floor
      const len = 0.3 + R() * 0.6, x = d - L / 2;
      const b = mesh(new THREE.BoxGeometry(0.12, 0.18, len), M.beam);
      b.position.set(cx + (bx - ax) / L * x + (bz - az) / L * -(width / 2 + len / 2), h * 0.8, cz + (bz - az) / L * x + (bx - ax) / L * (width / 2 + len / 2));
      b.rotation.y = rot; b.rotation.x = (R() - 0.5) * 0.3; root.add(b);
    }
    for (let q = 0; q < Math.round(L * 2.5); q++) { // broken bricks and plaster lumps at the foot (low: no cover)
      const sz = 0.08 + R() * 0.16, d = (R() - 0.5) * L, side = R() < 0.5 ? -1 : 1, off = side * (width / 2 + R() * 0.45);
      const bl = mesh(boulderGeometry(sz, sz * 0.5, sz * 0.8, Math.floor(R() * 1e9), 1), R() < 0.6 ? M.brick : M.rubble);
      bl.position.set(cx + (bx - ax) / L * d + (bz - az) / L * -off, 0, cz + (bz - az) / L * d + (bx - ax) / L * off);
      bl.rotation.y = R() * 6.3; root.add(bl);
    }
  }
  return consolidate(root);
}

/**
 * M8 art pass: a ruined mud-brick wall run (the Tell el Eisa plateau village): crumbled, rain-rounded crests about the
 * gameplay height (never far below it: the wall still blocks sight), the render surviving in patches low down, fallen
 * bricks slumped along both feet, the odd palm-log beam end left in the wall head.
 */
/** One sun-dried mud brick (≈ 34 × 17 × 9 cm, `half` = a broken half): squared, its corners chipped and rounded. */
function mudBrickGeometry(R, half = 1) {
  const geo = new THREE.BoxGeometry(0.34 * half, 0.09, 0.17), P = geo.attributes.position, off = new Map();
  for (let i = 0; i < P.count; i++) {
    const k = `${Math.sign(P.getX(i))}${Math.sign(P.getY(i))}${Math.sign(P.getZ(i))}`;
    if (!off.has(k)) off.set(k, [(R() - 0.5) * 0.05, (R() - 0.7) * 0.03, (R() - 0.5) * 0.04]);
    const o = off.get(k);
    P.setXYZ(i, P.getX(i) * (1 - Math.abs(o[0]) * 2) + o[0] * 0.3, P.getY(i) + o[1], P.getZ(i) + o[2] * 0.5);
  }
  geo.computeVertexNormals();
  return boxUV(geo, 1.6);
}

/**
 * M17 / M19 art pass: a shelled field wall of grey Mosan rubble stone (`ruined_stone_low`): a ragged crest about the
 * gameplay height (breaches down to half of it), a darker damp foot, moss on the crest and flat fallen stones along
 * both feet (under 0.14 m: they never stamp the walk grid beside the wall).
 */
function ruinedFieldWall(points, o, R) {
  const h = o.h, width = o.width, root = new THREE.Group(); root.name = 'dressing:wall:stone_ruin';
  const stone = dressingMaterial('stone'), moss = dressingMaterial('sod'), damp = dressingMaterial('rubble');
  for (let k = 0; k + 1 < points.length; k++) {
    const [ax, az] = points[k], [bx, bz] = points[k + 1], L = Math.hypot(bx - ax, bz - az);
    if (L < 1e-3) continue;
    const rot = -Math.atan2(bz - az, bx - ax), cx = (ax + bx) / 2, cz = (az + bz) / 2, Lw = L + width;
    const segs = Math.max(4, Math.round(Lw / 0.35));
    const crest = Array.from({ length: segs + 1 }, () => (R() < 0.18 ? -0.35 - R() * 0.15 : R() * 0.16 - 0.06));
    for (let i = 1; i < segs; i++) crest[i] = (crest[i - 1] + 2 * crest[i] + crest[i + 1]) / 4;
    const geo = new THREE.BoxGeometry(Lw, h, width, segs, 3, 1), P = geo.attributes.position;
    for (let i = 0; i < P.count; i++) {
      const t = P.getX(i) / Lw + 0.5, y = P.getY(i);
      if (y > h / 2 - 1e-3) { P.setY(i, h / 2 + h * crest[Math.round(t * segs)]); P.setZ(i, P.getZ(i) * (0.8 + R() * 0.12)); }
      else if (y > -h / 2 + 1e-3) P.setZ(i, P.getZ(i) * (0.96 + R() * 0.07)); // bulging rubble faces
    }
    geo.computeVertexNormals();
    const wall = mesh(boxUV(geo.toNonIndexed(), 1.6), stone); wall.position.set(cx, h / 2, cz); wall.rotation.y = rot; root.add(wall);
    const foot = mesh(boxUV(new THREE.BoxGeometry(Lw + 0.02, 0.32, width + 0.04), 1.4), damp);
    foot.position.set(cx, 0.16, cz); foot.rotation.y = rot; root.add(foot);
    const tx = Math.cos(-rot), tz = Math.sin(-rot), nx = -tz, nz = tx;
    for (let n = 0; n < Math.round(L * 0.8); n++) {   // moss cushions on the surviving crest
      const u = (R() - 0.5) * (L - 0.4), top = h + h * crest[Math.round((u / Lw + 0.5) * segs)];
      if (top < h * 0.8) continue;
      const m = mesh(boulderGeometry(0.35 + R() * 0.3, 0.06, width * 0.7, Math.floor(R() * 1e9), 1), moss);
      m.position.set(cx + tx * u, top - 0.02, cz + tz * u); m.rotation.y = rot; root.add(m);
    }
    for (let n = 0; n < Math.round(L * 1.4); n++) {   // flat fallen stones along both feet (kept low)
      const sd = R() < 0.5 ? -1 : 1, u = (R() - 0.5) * L, off = width / 2 + 0.1 + R() * 0.5, s = 0.14 + R() * 0.16;
      const b = mesh(boulderGeometry(s * 1.4, Math.min(0.12, s * 0.45), s, Math.floor(R() * 1e9), 1), stone);
      b.position.set(cx + tx * u + nx * sd * off, 0, cz + tz * u + nz * sd * off); b.rotation.y = R() * 6.3; root.add(b);
    }
  }
  return consolidate(root);
}

/**
 * M6 art pass (Masi, Finnmark): a grey granite rubble wall with a dressed coping, square piers every few metres and
 * an iron railing (round bars with spear points between two flat rails) making up the gameplay height (`stone_railing`).
 */
function stoneRailingWall(points, o, R, kind = 'stone') {
  // M18 art pass (`brick`): the Alsatian prison camp's walls, red brick to 1.2 m under a Vosges sandstone coping, brick
  // piers every ~3 m and a rusty iron railing above (dossier §5.2 `stockade_prison`)
  // M4 art pass (`plaster`): Stokkan's HQ wall, lime-rendered masonry on a dressed granite socle, granite coping and
  // pier caps, an iron railing above (dossier §4.1 `masonry_railing`)
  const brick = kind === 'brick', plaster = kind === 'plaster', h = o.h, width = o.width, root = new THREE.Group(); root.name = `dressing:wall:${kind}_railing`;
  const stone = dressingMaterial(brick ? 'brick' : plaster ? 'plasterRough' : 'fieldstone'), cope = dressingMaterial(brick ? 'sandstone' : 'granite'), damp = dressingMaterial(plaster ? 'granite' : 'rubble'), iron = dressingMaterial('castIron');
  const hb = Math.max(0.6, h - (brick ? 1.0 : plaster ? 1.1 : 0.75)), bars = [], bays = [];
  for (let k = 0; k + 1 < points.length; k++) {
    const [ax, az] = points[k], [bx, bz] = points[k + 1], L = Math.hypot(bx - ax, bz - az);
    if (L < 1e-3) continue;
    const tx = (bx - ax) / L, tz = (bz - az) / L;
    // brick: the run's free ends are flush (no body or pier past the end point: a run cut at a gate / hut stops at
    // its face, placement rule a); inner corners keep the half-width overlap that closes them
    const flush = brick || plaster;
    const eA = flush && k === 0 ? -0.04 : width / 2, eB = flush && k + 2 === points.length ? -0.04 : width / 2, sh = (eB - eA) / 2; // (−: the coping's overhang stays inside the end)
    const rot = -Math.atan2(bz - az, bx - ax), cx = (ax + bx) / 2 + tx * sh, cz = (az + bz) / 2 + tz * sh, Lw = L + eA + eB;
    const ph = flush ? (width + 0.16) / 2 + 0.06 : 0; // (the pier's pyramid cap overhangs its shaft by ~5 cm)
    const wall = mesh(boxUV(new THREE.BoxGeometry(Lw, hb, width), 1.6), stone); wall.position.set(cx, hb / 2, cz); wall.rotation.y = rot; root.add(wall);
    const fh = plaster ? 0.55 : 0.3; // the HQ wall stands on a dressed granite socle
    const foot = mesh(boxUV(new THREE.BoxGeometry(Lw + 0.04, fh, width + (plaster ? 0.1 : 0.05)), 1.4), damp); foot.position.set(cx, fh / 2, cz); foot.rotation.y = rot; root.add(foot);
    const cap = mesh(boxUV(new THREE.BoxGeometry(Lw + 0.06, 0.12, width + 0.1), 1.2), cope); cap.position.set(cx, hb + 0.06, cz); cap.rotation.y = rot; root.add(cap);
    const np = Math.max(1, Math.round(L / 3.2)), mx = (ax + bx) / 2, mz = (az + bz) / 2;
    const u0 = -L / 2 + (eA > 0 || !flush ? 0 : ph), u1 = L / 2 - (eB > 0 || !flush ? 0 : ph);
    bays.push({ mx, mz, tx, tz, u0, u1, np });
    for (let i = 0; i <= np; i++) {                    // piers with pyramid caps
      const u = u0 + ((u1 - u0) * i) / np, px = mx + tx * u, pz = mz + tz * u;
      const pier = mesh(boxUV(new THREE.BoxGeometry(width + 0.16, h - 0.08, width + 0.16), 1.4), stone); pier.position.set(px, (h - 0.08) / 2, pz); pier.rotation.y = rot; root.add(pier);
      const pc = mesh(new THREE.ConeGeometry((width + 0.24) * 0.72, 0.18, 4, 1), cope); pc.position.set(px, h + 0.01, pz); pc.rotation.y = rot + Math.PI / 4; root.add(pc);
    }
    for (const y of [hb + 0.2, h - 0.12]) {            // flat rails
      const r = mesh(new THREE.BoxGeometry(L - 2 * ph, 0.04, 0.02), iron); r.position.set(mx, y, mz); r.rotation.y = rot; root.add(r);
    }
    for (let u = -L / 2 + 0.2 + ph; u < L / 2 - 0.15 - ph; u += 0.15) {   // bars (one merged geometry per run below)
      const g = new THREE.CylinderGeometry(0.009, 0.009, h - hb - 0.1, 5); g.translate(mx + tx * u, hb + 0.06 + (h - hb - 0.1) / 2, mz + tz * u); bars.push(g);
      const sp = new THREE.ConeGeometry(0.02, 0.07, 4); sp.translate(mx + tx * u, h - 0.01, mz + tz * u); bars.push(sp);
    }
  }
  if (bars.length) root.add(mesh(mergeGeometries(bars.map((g) => g.toNonIndexed())), iron));
  for (const g of bars) g.dispose();
  consolidate(root);
  pierRails(root, iron, bays, hb, h, width);
  return root;
}

/**
 * M4 art pass (Stokkan): the HQ's inner fence of tarred vertical boards (0.18 m, narrow gaps, slightly uneven tops) nailed
 * to two rails on squared posts every ~2.4 m, a plank cap, raking braces on alternate posts (yard side, +normal).
 */
function boardFence(points, o, R) {
  const h = o.h, root = new THREE.Group(); root.name = 'dressing:wall:board_fence';
  const boards = [], posts = [], rails = [];
  const put = (arr, w, hh, d, x, y, z, rot, tilt = 0) => {
    const g = new THREE.BoxGeometry(w, hh, d).toNonIndexed();
    if (tilt) g.rotateZ(tilt);
    g.rotateY(rot); g.translate(x, y, z); arr.push(g);
  };
  for (let k = 0; k + 1 < points.length; k++) {
    const [ax, az] = points[k], [bx, bz] = points[k + 1], L = Math.hypot(bx - ax, bz - az);
    if (L < 1e-3) continue;
    const tx = (bx - ax) / L, tz = (bz - az) / L, nx = -tz, nz = tx, rot = -Math.atan2(bz - az, bx - ax);
    const at = (u, off) => [ax + tx * u + nx * off, az + tz * u + nz * off];
    for (let u = 0.1; u < L - 0.05; u += 0.2) {          // boards (0.18 m + 2 cm gap), tops ±4 cm
      const bh = h - 0.12 + (R() - 0.5) * 0.08, [x, z] = at(u, -0.03);
      put(boards, 0.18, bh, 0.035, x, bh / 2 + 0.04, z, rot);
    }
    const np = Math.max(1, Math.round(L / 2.4));
    for (let i = 0; i <= np; i++) {                     // posts + braces on alternate posts
      const u = (L * i) / np, [x, z] = at(u, 0.07);
      put(posts, 0.15, h + 0.08, 0.15, x, (h + 0.08) / 2, z, rot);
      if (i % 2 === 1 && i < np) {
        const [bx2, bz2] = at(u, 0.75);
        const dx = bx2 - x, dz = bz2 - z, len = Math.hypot(dx, dz, h * 0.6);
        const g = new THREE.BoxGeometry(0.1, len, 0.1).toNonIndexed();
        g.rotateX(Math.atan2(Math.hypot(dx, dz), h * 0.6)); g.rotateY(Math.atan2(-dx, -dz));
        g.translate((x + bx2) / 2, h * 0.3, (z + bz2) / 2); posts.push(g);
      }
    }
    for (const y of [0.45, h - 0.45]) { const [x, z] = at(L / 2, 0.035); put(rails, L, 0.12, 0.06, x, y, z, rot); }
    const [cx, cz] = at(L / 2, 0.02);
    put(rails, L + 0.1, 0.05, 0.24, cx, h - 0.02, cz, rot);  // plank cap
  }
  if (boards.length) root.add(mesh(boxUV(mergeGeometries(boards), 1.2), dressingMaterial('planks')));
  if (posts.length) root.add(mesh(boxUV(mergeGeometries(posts), 1.2), dressingMaterial('creosote')));
  if (rails.length) root.add(mesh(boxUV(mergeGeometries(rails), 1.6), dressingMaterial('beam')));
  for (const g of [...boards, ...posts, ...rails]) g.dispose();
  return dressYardFence(root, points, h, false, o.theater === 'snow');
}

/** Irregular flat patch outline (ShapeGeometry, local XY, centred), `n` jittered points. */
function blobShape(w, h, R, n = 9) {
  const sh = new THREE.Shape();
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, k = 0.72 + R() * 0.3;
    const x = Math.cos(a) * (w / 2) * k, y = Math.sin(a) * (h / 2) * k;
    if (i === 0) sh.moveTo(x, y); else sh.lineTo(x, y);
  }
  sh.closePath();
  return new THREE.ShapeGeometry(sh);
}

/**
 * M9 art pass: the camp's octagonal perimeter (dossier §5.2 `wall_mudbrick`, mud brick under a worn mud render).
 * A battered wall (the crest ~72 % of the foot's thickness) with a hand-rounded crown, a little plan wobble and a
 * ragged crest, an exposed mud-brick foot where the render has eroded, ragged patches of fallen render showing the
 * bricks on both faces, rain gullies under the crest and tapering buttresses on the inner face (`o.inside: [x, z]`, a
 * point inside the enclosure; default the left side) every ~7 m. The crest stays within 8 cm of the gameplay height
 * (the wire layer's concertina sits on it). Mesh only — the footprint is the run's own line.
 */
function campMudWall(points, o, R) {
  const h = o.h, width = o.width, root = new THREE.Group(); root.name = 'dressing:wall:mudbrick_camp';
  const render = dressingMaterial('adobe'), brick = dressingMaterial('mudbrick'), cope = dressingMaterial('mudCap');
  for (let k = 0; k + 1 < points.length; k++) {
    const [ax, az] = points[k], [bx, bz] = points[k + 1], L = Math.hypot(bx - ax, bz - az);
    if (L < 1e-3) continue;
    // each end runs on by half the foot's thickness (closed corners), except a free end at `o.flushAt` (a gate pier's
    // passage face: M10's N gate — the body stops there instead of standing in the passage)
    const flush = (q, end) => end && (o.flushAt || []).some(([fx, fz]) => Math.hypot(q[0] - fx, q[1] - fz) < 0.1);
    const eA = flush(points[k], k === 0) ? 0 : width * 0.45, eB = flush(points[k + 1], k + 2 === points.length) ? 0 : width * 0.45;
    const tx = (bx - ax) / L, tz = (bz - az) / L, nx = -tz, nz = tx; // local +z of the rotated box = (nx, nz)
    const rot = -Math.atan2(bz - az, bx - ax), cx = (ax + bx) / 2, cz = (az + bz) / 2, Lw = L + eA + eB;
    const ox = cx + tx * (eB - eA) / 2, oz = cz + tz * (eB - eA) / 2; // the body's centre (the ends' run-ons differ)
    const inSide = o.inside ? Math.sign((o.inside[0] - cx) * nx + (o.inside[1] - cz) * nz) || 1 : 1;
    const segs = Math.max(4, Math.round(Lw / 0.6)), ph = R() * 10;
    const geo = new THREE.BoxGeometry(Lw, h - 0.1, width, segs, 3, 1), P = geo.attributes.position;
    for (let i = 0; i < P.count; i++) {
      const u = P.getX(i) / Lw + 0.5, y = P.getY(i) + (h - 0.1) / 2, f = y / (h - 0.1);
      const wob = 0.035 * Math.sin(u * L * 0.9 + ph) + 0.02 * Math.sin(u * L * 2.3 + ph * 2);
      P.setZ(i, P.getZ(i) * (1 - 0.28 * f) + wob * (0.4 + f));
      if (f > 0.99) P.setY(i, P.getY(i) - R() * 0.05);
    }
    geo.computeVertexNormals();
    const wall = mesh(boxUV(geo.toNonIndexed(), 1.8), render); wall.position.set(ox, (h - 0.1) / 2, oz); wall.rotation.y = rot; root.add(wall);
    // hand-rounded crown: a low crowned cap along the crest
    const cg = new THREE.BoxGeometry(Lw, 0.16, width * 0.74, segs, 1, 2), C = cg.attributes.position;
    for (let i = 0; i < C.count; i++) {
      const u = C.getX(i) / Lw + 0.5, wob = 0.035 * Math.sin(u * L * 0.9 + ph) + 0.02 * Math.sin(u * L * 2.3 + ph * 2);
      if (C.getY(i) > 0) C.setZ(i, C.getZ(i) * (Math.abs(C.getZ(i)) > 1e-3 ? 0.45 : 1));
      C.setZ(i, C.getZ(i) + wob * 1.4);
    }
    cg.computeVertexNormals();
    const cap = mesh(boxUV(cg.toNonIndexed(), 1.4), cope); cap.position.set(ox, h - 0.09, oz); cap.rotation.y = rot; root.add(cap);
    // eroded foot: bare mud brick to ~0.45 m, slightly proud of the render
    const fh = 0.32 + R() * 0.16;
    const foot = mesh(boxUV(new THREE.BoxGeometry(Lw - 0.05, fh, width + 0.05), 1.6), brick); foot.position.set(ox, fh / 2, oz); foot.rotation.y = rot; root.add(foot);
    // fallen render: ragged brick patches on both faces, gullies under the crest
    const face = (sd, y) => width / 2 * (1 - 0.28 * y / h) + 0.012;
    const tilt = Math.atan2(0.28 * width / 2, h);
    for (let n = 0; n < Math.max(1, Math.round(L / 2.4)); n++) for (const sd of [-1, 1]) {
      if (R() < 0.35) continue;
      const pw = 0.5 + R() * 1.3, phh = 0.35 + R() * 0.9, u = (R() - 0.5) * (L - pw), y = 0.6 + R() * (h - 1.3);
      const pm = mesh(blobShape(pw, phh, R), brick, false); const off = face(sd, y);
      pm.position.set(cx + tx * u + nx * sd * off, y, cz + tz * u + nz * sd * off);
      pm.rotation.set(-tilt, rot + (sd < 0 ? Math.PI : 0), 0, 'YXZ'); root.add(pm);
    }
    for (let n = 0; n < Math.round(L / 3); n++) {
      const sd = R() < 0.5 ? -1 : 1, u = (R() - 0.5) * (L - 0.6), gh = 0.6 + R() * 0.8, y = h - 0.12 - gh / 2;
      const gm = mesh(blobShape(0.18 + R() * 0.12, gh, R, 7), brick, false); const off = face(sd, y) + 0.002;
      gm.position.set(cx + tx * u + nx * sd * off, y, cz + tz * u + nz * sd * off);
      gm.rotation.set(-tilt, rot + (sd < 0 ? Math.PI : 0), 0, 'YXZ'); root.add(gm);
    }
    // buttresses on the inner face, tapering to the crest
    const nb = Math.floor(L / 7);
    for (let n = 1; n <= nb; n++) {
      const u = -L / 2 + (L * n) / (nb + 1), bh = h * (0.78 + R() * 0.08);
      const bg = new THREE.BoxGeometry(0.7, bh, 0.55, 1, 2, 1), Bp = bg.attributes.position;
      for (let i = 0; i < Bp.count; i++) {
        const f = (Bp.getY(i) + bh / 2) / bh;
        if (Bp.getZ(i) > 0) Bp.setZ(i, Bp.getZ(i) - 0.5 * f * 0.9);
        Bp.setX(i, Bp.getX(i) * (1 - 0.18 * f));
      }
      bg.computeVertexNormals();
      const bt = mesh(boxUV(bg.toNonIndexed(), 1.6), render); const off = width / 2 * (1 - 0.28 * 0.4) - 0.05 + 0.275;
      bt.position.set(cx + tx * u + nx * inSide * off, bh / 2, cz + tz * u + nz * inSide * off);
      bt.rotation.y = rot + (inSide < 0 ? Math.PI : 0); root.add(bt);
    }
  }
  return consolidate(root);
}

function ruinedMudWall(points, o, R) {
  const h = o.h, width = o.width, root = new THREE.Group(); root.name = 'dressing:wall:mudbrick_ruin';
  const brick = dressingMaterial('mudbrick'), render = dressingMaterial('adobe'), palm = dressingMaterial('palmLog');
  for (let k = 0; k + 1 < points.length; k++) {
    const [ax, az] = points[k], [bx, bz] = points[k + 1], L = Math.hypot(bx - ax, bz - az);
    if (L < 1e-3) continue;
    const rot = -Math.atan2(bz - az, bx - ax), cx = (ax + bx) / 2, cz = (az + bz) / 2, Lw = L + width;
    const segs = Math.max(4, Math.round(Lw / 0.45));
    const crest = Array.from({ length: segs + 1 }, () => (R() < 0.25 ? -0.14 - R() * 0.1 : R() * 0.22 - 0.05));
    for (let i = 1; i < segs; i++) crest[i] = (crest[i - 1] + 2 * crest[i] + crest[i + 1]) / 4;
    const geo = new THREE.BoxGeometry(Lw, h, width, segs, 2, 1), P = geo.attributes.position;
    for (let i = 0; i < P.count; i++) {
      const t = P.getX(i) / Lw + 0.5, y = P.getY(i);
      if (y > 0) { P.setY(i, h / 2 + h * crest[Math.round(t * segs)]); P.setZ(i, P.getZ(i) * (0.78 + R() * 0.12)); }
      else if (y > -h / 2 + 1e-3) P.setZ(i, P.getZ(i) * (0.97 + R() * 0.05));
      if (Math.abs(P.getX(i)) > Lw / 2 - 1e-3 && y > 0) P.setX(i, P.getX(i) * (0.97 - R() * 0.05)); // eroded ends
    }
    geo.computeVertexNormals();
    const wall = mesh(boxUV(geo.toNonIndexed(), 1.6), brick); wall.position.set(cx, h / 2, cz); wall.rotation.y = rot; root.add(wall);
    const tx = Math.cos(-rot), tz = Math.sin(-rot), nx = -tz, nz = tx;
    // surviving render: patches on both faces, low down
    for (let n = 0; n < Math.max(1, Math.round(L / 2.2)); n++) for (const sd of [-1, 1]) {
      if (R() < 0.3) continue;
      const pw = 0.6 + R() * 1.4, ph = 0.5 + R() * Math.min(1.1, h * 0.5), u = (R() - 0.5) * (L - pw);
      const pl = mesh(boxUV(new THREE.BoxGeometry(pw, ph, 0.03), 1.4), render);
      pl.position.set(cx + tx * u + nx * sd * (width / 2 + 0.005), 0.15 + ph / 2 + R() * 0.3, cz + tz * u + nz * sd * (width / 2 + 0.005));
      pl.rotation.y = rot; root.add(pl);
    }
    // fallen bricks in small heaps along both feet (squared, chipped, some half bricks, a few on edge) and the odd
    // low slump of washed-down mud
    for (let n = 0; n < Math.round(L * 1.2); n++) {
      const sd = R() < 0.5 ? -1 : 1, u = (R() - 0.5) * L, off = width / 2 + 0.12 + R() * 0.45;
      const hx = cx + tx * u + nx * sd * off, hz = cz + tz * u + nz * sd * off, nb = 2 + Math.floor(R() * 4);
      for (let q = 0; q < nb; q++) {
        const b = mesh(mudBrickGeometry(R, R() < 0.3 ? 0.5 : 1), R() < 0.85 ? brick : render);
        const a = R() * 6.3, rr = R() * 0.32, up = q > 1 && R() < 0.5;
        b.position.set(hx + Math.cos(a) * rr, 0.045 + (up ? 0.09 : 0) + (q > 2 ? 0.08 : 0), hz + Math.sin(a) * rr);
        b.rotation.set((R() - 0.5) * 0.5 + (R() < 0.15 ? Math.PI / 2 : 0), R() * 6.3, (R() - 0.5) * 0.4);
        root.add(b);
      }
    }
    for (let n = 0; n < Math.round(L * 0.35); n++) {
      const sd = R() < 0.5 ? -1 : 1, u = (R() - 0.5) * L, off = width / 2 + 0.05 + R() * 0.2, s = 0.25 + R() * 0.25;
      const b = mesh(boulderGeometry(s * 1.6, s * 0.22, s, Math.floor(R() * 1e9), 1), render);
      b.position.set(cx + tx * u + nx * sd * off, 0.0, cz + tz * u + nz * sd * off); b.rotation.y = rot + (R() - 0.5) * 0.4; root.add(b);
    }
    // palm-log joist ends left in the wall head (and an empty socket where one rotted out)
    const nlog = L > 2 ? Math.min(3, Math.floor(L / 2.2)) : 0;
    for (let n = 0; n < nlog; n++) {
      if (R() < 0.35) continue;
      const u = (n + 0.5) / nlog * (L - 0.8) - (L - 0.8) / 2 + (R() - 0.5) * 0.4, top = h + h * crest[Math.round((u / Lw + 0.5) * segs)];
      if (top < 1.2) continue;
      const len = width + 0.5 + R() * 0.4, r0 = 0.1 + R() * 0.03;
      const lg = mesh(new THREE.CylinderGeometry(r0 * 0.92, r0, len, 8, 1), palm);
      lg.rotation.set(Math.PI / 2 + (R() - 0.5) * 0.12, 0, (R() - 0.5) * 0.1);
      const piv = new THREE.Group(); piv.add(lg); piv.rotation.y = rot;
      piv.position.set(cx + tx * u + nx * (R() - 0.5) * 0.2, top - 0.22 - R() * 0.12, cz + tz * u + nz * (R() - 0.5) * 0.2);
      root.add(piv);
    }
  }
  return consolidate(root);
}

/** Canvas ridge tent (w along local X, d across, h ridge height): low walls, sagging roof, guy ropes. */
export function buildTent(p) {
  const w = p.w ?? 4, d = p.d ?? 4, h = p.h ?? 2.2, hw = h * 0.36;
  const shape = new THREE.Shape([[-d / 2, 0], [d / 2, 0], [d / 2, hw], [0, h], [-d / 2, hw]].map(([x, y]) => new THREE.Vector2(x, y)));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: w, steps: 8, bevelEnabled: false });
  geo.translate(0, 0, -w / 2);
  geo.rotateY(Math.PI / 2);   // extrusion along X
  const P = geo.attributes.position;
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i), u = 1 - Math.pow((2 * x) / w, 2);
    if (y > hw * 0.5 && Math.abs(Math.abs(x) - w / 2) > 1e-3) P.setY(i, y - 0.09 * u * (y / h));   // canvas sags between the poles
    if (y > hw - 1e-3 && y < h - 1e-3 && Math.abs(z) > 1e-3) P.setZ(i, z * (1 + 0.04 * u));
  }
  geo.computeVertexNormals();
  boxUV(geo, 2.5);
  // step 4w: canvas panels billow between the poles (0 at the pole ends, ground seam and ridge; 1 mid-panel). A pure
  // function of position + welded directions: the wall/roof crease never opens.
  canvasAttributes(geo, (x, y) => Math.max(0, 1 - Math.pow((2 * x) / w, 2)) * Math.sin(Math.PI * Math.min(1, Math.max(0, y / h))));
  const g = new THREE.Group(); g.name = 'dressing:tent';
  const mat = applyFlap(dressingMaterial('canvas').clone()); // own instance per tent: per-object wind uniforms
  mat.side = THREE.DoubleSide;
  g.add(mesh(geo, mat));
  const rope = dressingMaterial('logsTarred');
  for (const sx of [-0.42, 0, 0.42]) for (const sz of [-1, 1]) {
    const a = new THREE.Vector3(sx * w, hw + 0.05, sz * d / 2), b = new THREE.Vector3(sx * w, 0, sz * (d / 2 + 1.1));
    const L = a.distanceTo(b), r = mesh(swayWeights(new THREE.CylinderGeometry(0.008, 0.008, L, 3), 0.3), applySway(rope), false);
    r.position.copy(a).add(b).multiplyScalar(0.5);
    r.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    g.add(r);
  }
  return consolidate(g);
}

/**
 * Ruins: 'wall_ruin' → a dry-stone wall stub with a broken, stepped top; anything else (rubble) → a low pile of
 * masonry blocks and stones.
 */
export function buildRuins(p) {
  const w = p.w ?? 4, d = p.d ?? 3, h = p.h ?? 1.2, R = rng(seedOf(p.id ?? `${p.x},${p.z}`));
  const g = new THREE.Group(); g.name = 'dressing:ruins';
  if (/ruins_mudbrick/.test(String(p.variant ?? ''))) { // M8 art pass: a low ruined mud-brick stub along local X
    const pts = [[-w / 2 + Math.min(d, 0.8) / 2, 0], [w / 2 - Math.min(d, 0.8) / 2, 0]];
    const r = ruinedMudWall(pts, { h, width: Math.min(d, 0.8) }, R);
    g.add(r);
    return ruinLook(consolidate(g), mudRuin(pts, { h, width: Math.min(d, 0.8), id: p.id ?? `${p.x},${p.z}`, theater: p.theater }));
  }
  if (/wall/.test(String(p.variant ?? ''))) {
    const segs = Math.max(4, Math.round(w / 0.7));
    const geo = new THREE.BoxGeometry(w, h, Math.min(d, 0.7), segs, 1, 1);
    const P = geo.attributes.position, drop = Array.from({ length: segs + 1 }, () => (R() < 0.35 ? R() * 0.65 : R() * 0.2));
    for (let i = 0; i < P.count; i++) if (P.getY(i) > 0) { const k = Math.round((P.getX(i) / w + 0.5) * segs); P.setY(i, h / 2 - h * drop[k]); }
    geo.computeVertexNormals();
    const wall = mesh(boxUV(geo, 1.6), dressingMaterial('stone'));
    wall.position.y = h / 2;
    g.add(wall);
  }
  const n = /wall/.test(String(p.variant ?? '')) ? Math.round(w / 2) : Math.max(4, Math.round(w * d * 0.8));
  for (let k = 0; k < n; k++) {
    const s = 0.18 + R() * 0.3;
    const b = mesh(boulderGeometry(s, s * (0.5 + R() * 0.4), s * (0.7 + R() * 0.5), Math.floor(R() * 1e9), 2), dressingMaterial(R() < 0.6 ? 'stone' : 'rockDark'));
    b.position.set((R() - 0.5) * w * 0.9, 0, (R() - 0.5) * d * (/wall/.test(String(p.variant ?? '')) ? 1.6 : 0.9));
    b.rotation.y = R() * 6.3;
    g.add(b);
  }
  return consolidate(g);
}

let BAG_GEO = null;
/** Original sandbag shape measured by the placement raster and ray tests. */
function bagGeometry() {
  if (BAG_GEO) return BAG_GEO;
  const g = new THREE.SphereGeometry(0.5, 12, 8);
  const P = g.attributes.position;
  for (let i = 0; i < P.count; i++) P.setXYZ(i, P.getX(i) * 0.58 * (1 + 0.12 * (1 - Math.abs(P.getY(i)) * 2)), Math.max(-0.075, Math.min(0.075, P.getY(i) * 0.2)), P.getZ(i) * 0.34);
  g.computeVertexNormals();
  return (BAG_GEO = g);
}

/** Sandbag wall: stacked, staggered courses along a straight run (w) or an MG ring (p.ring: r, arc°, centred on +X). */
export function buildSandbags(p, theater) {
  const seed = seedOf(p.id ?? `${p.x},${p.z}`), R = rng(seed);
  const h = p.h ?? 1, courses = Math.max(2, Math.round(h / 0.15));
  const ring = p.ring, arc = ((ring?.arc ?? 270) * Math.PI) / 180;
  const len = ring ? ring.r * arc : (p.w ?? 3);
  const n = Math.max(2, Math.round(len / 0.56));
  const M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(1, 1, 1), ps = new THREE.Vector3();
  const mats = [];
  for (let c = 0; c < courses; c++) {
    const inset = c * 0.035;   // courses step back a little
    for (let k = 0; k < n; k++) {
      const t = (k + (c % 2 ? 0.5 : 0) + 0.5) / n;
      if (t > 1) continue;
      let x, z, yaw;
      if (ring) { const a = -arc / 2 + arc * t, r = ring.r - inset * 0.5; x = Math.cos(a) * r; z = Math.sin(a) * r; yaw = -(a + Math.PI / 2); }
      else { x = -len / 2 + len * t; z = 0; yaw = 0; }
      e.set((R() - 0.5) * 0.08, yaw + (R() - 0.5) * 0.12, (R() - 0.5) * 0.08);
      mats.push(M.compose(ps.set(x, 0.075 + c * 0.145, z), q.setFromEuler(e), sc.set(0.95 + R() * 0.1, 1, 0.95 + R() * 0.1)).clone());
    }
  }
  const inst = new THREE.InstancedMesh(bagGeometry(), fieldCloth(theater), mats.length);
  mats.forEach((m, i) => inst.setMatrixAt(i, m));
  layCourse(inst, { n, courses, pitch: len / n, radius: ring?.r, seed });
  const g = new THREE.Group(); g.name = 'dressing:sandbags'; g.add(inst);
  return g;
}

import { TIMBER_CASE, timberCases } from './freight-cases.js';
import { freightFinish } from './freight.js';

/** Crates: stacked wooden crates; 'cable_drum' → wooden cable drum; 'timber_debris' → loose planks and beams. */
export function buildCrates(p) {
  const w = p.w ?? 2, d = p.d ?? 2, h = p.h ?? 1.1, R = rng(seedOf(p.id ?? `${p.x},${p.z}`)), v = String(p.variant ?? '');
  if (MEDINA_GOODS_RX.test(v)) return medinaLoads(consolidate(buildMedinaGoods(p)),p,R); // M12 art pass: carts, sacks, baskets (art/medina-kit.js)
  const g = new THREE.Group(); g.name = 'dressing:crates';
  const cases = TIMBER_CASE.test(v) ? [] : null;
  const wood = cases ? freightFinish('fir') : dressingMaterial('planks');
  if (/drum/.test(v)) {
    const r = Math.min(w, d, h) / 2;
    for (const s of [-1, 1]) {
      const disc = mesh(boxUV(new THREE.CylinderGeometry(r, r, 0.07, 20), 1.2), wood);
      disc.rotation.x = Math.PI / 2; disc.position.set(0, r, s * (r * 0.55)); g.add(disc);
    }
    const coil = mesh(new THREE.CylinderGeometry(r * 0.78, r * 0.78, r * 1.05, 20), dressingMaterial('logsTarred'));
    coil.rotation.x = Math.PI / 2; coil.position.y = r; g.add(coil);
    return consolidate(g);
  }
  if (/debris|timber|plank/.test(v)) {
    for (let k = 0; k < 9; k++) {
      const L = 1.2 + R() * (w - 0.4), t = 0.05 + R() * 0.1;
      const b = mesh(boxUV(new THREE.BoxGeometry(L, t, 0.2 + R() * 0.1), 1.5), wood);
      b.position.set((R() - 0.5) * w * 0.4, t / 2 + (k % 3) * 0.12, (R() - 0.5) * d * 0.6);
      b.rotation.set((R() - 0.5) * 0.3, R() * Math.PI, (R() - 0.5) * 0.2);
      g.add(b);
    }
    return consolidate(g);
  }
  // a stack: two or three crates on the ground, maybe one on top
  const n = w * d > 3 ? 3 : 2, cs = Math.min(w, d) * 0.55;
  for (let k = 0; k < n; k++) {
    const s = cs * (0.8 + R() * 0.25), top = k === 2 && h > cs * 1.3;
    const b = mesh(boxUV(new THREE.BoxGeometry(s, s * 0.8, s), 0.9), wood);
    b.position.set(top ? 0 : (k ? 1 : -1) * cs * 0.52, top ? cs * 0.8 + s * 0.4 : s * 0.4, top ? 0 : (R() - 0.5) * 0.3);
    b.rotation.y = (R() - 0.5) * 0.35;
    cases?.push({ x:b.position.x, z:b.position.z, rot:b.rotation.y, s, top, deck:top ? cs*.8 : 0 });
    g.add(b);
  }
  consolidate(g);
  return cases ? timberCases(g, cases, R) : g;
}

let PORCELAIN = null;
/** Electrical transformer on a concrete plinth: finned tank, three porcelain bushings. Other generators: a genset. */
export function buildGenerator(p) {
  const w = p.w ?? 2, d = p.d ?? 1.4, h = p.h ?? 1.2;
  if (/genset/.test(String(p.variant ?? ''))) return buildGenset(w, d, h);
  const g = new THREE.Group(); g.name = 'dressing:generator';
  const plinth = mesh(boxUV(new THREE.BoxGeometry(w, 0.25, d), 1.5), dressingMaterial('plinth'));
  plinth.position.y = 0.125; g.add(plinth);
  const steel = dressingMaterial('steel');
  const tw = w * 0.62, td = d * 0.55, th = (h - 0.25) * (/transformer/.test(String(p.variant ?? '')) ? 0.72 : 0.85);
  const tank = mesh(boxUV(new THREE.BoxGeometry(tw, th, td), 1.2), steel);
  tank.position.y = 0.25 + th / 2; g.add(tank);
  if (/transformer/.test(String(p.variant ?? ''))) {
    for (const s of [-1, 1]) for (let k = 0; k < 7; k++) {   // radiator fins
      const fin = mesh(new THREE.BoxGeometry(0.03, th * 0.85, 0.22), steel);
      fin.position.set(-tw / 2 + 0.1 + k * (tw - 0.2) / 6, 0.25 + th / 2, s * (td / 2 + 0.11)); g.add(fin);
    }
    const porcelain = PORCELAIN ||= new THREE.MeshStandardMaterial({ color: 0x5a3b2a, roughness: 0.35, name: 'dressing:porcelain' });
    for (let k = -1; k <= 1; k++) {
      const bush = mesh(new THREE.CylinderGeometry(0.05, 0.08, 0.45, 8), porcelain);
      bush.position.set(k * tw * 0.3, 0.25 + th + 0.22, 0); g.add(bush);
    }
  }
  return consolidate(g);
}

/**
 * Field generating set (variant `genset*`, M5 art pass: the radar's power) on timber skids: a steel base frame, the
 * engine block with a ribbed head and its radiator (grille bars), the dynamo and coupling, the day tank on saddles,
 * the exhaust with a rain cap, a switch box with a gauge, two jerrycans. Long axis x (w), height ≈ h.
 */
function buildGenset(w, d, h) {
  const g = new THREE.Group(); g.name = 'dressing:generator';
  const steel = dressingMaterial('steel'), iron = dressingMaterial('castIron'), galv = dressingMaterial('galv'), logs = dressingMaterial('logs');
  const box = (sx, sy, sz, m, x, y, z) => { const b = mesh(boxUV(new THREE.BoxGeometry(sx, sy, sz), 0.8), m); b.position.set(x, y, z); g.add(b); return b; };
  const cyl = (r0, r1, L, m, x, y, z, axis = 'y', seg = 14) => {
    const c = mesh(new THREE.CylinderGeometry(r0, r1, L, seg), m); c.position.set(x, y, z);
    if (axis === 'x') c.rotation.z = Math.PI / 2; else if (axis === 'z') c.rotation.x = Math.PI / 2;
    g.add(c); return c;
  };
  const L = w * 0.86, Z = d * 0.3, k = h / 1.2;                         // frame length, skid offset, height scale
  for (const s of [-1, 1]) box(L + 0.2, 0.16, 0.2, logs, 0, 0.08, s * Z);           // timber skids on the snow
  for (const s of [-1, 1]) box(L, 0.1, 0.07, steel, 0, 0.21, s * (Z - 0.02));       // channel rails
  for (const x of [-L / 2 + 0.1, 0, L / 2 - 0.1]) box(0.07, 0.06, Z * 2, steel, x, 0.19, 0); // cross members
  const y0 = 0.26, ex = -L * 0.2;                                        // engine centre x
  box(0.62, 0.52 * k, 0.5, steel, ex, y0 + 0.26 * k, 0);                 // crankcase / block
  box(0.56, 0.16 * k, 0.4, iron, ex, y0 + 0.6 * k, 0);                   // cylinder head
  for (let i = 0; i < 6; i++) box(0.035, 0.05, 0.46, iron, ex - 0.24 + i * 0.096, y0 + 0.7 * k, 0); // cooling ribs
  const rx = -L / 2 + 0.1;
  box(0.12, 0.66 * k, 0.6, iron, rx, y0 + 0.34 * k, 0);                  // radiator
  for (let i = 0; i < 7; i++) box(0.03, 0.03, 0.56, galv, rx - 0.07, y0 + (0.08 + i * 0.085) * k, 0); // grille bars
  box(0.18, 0.05, 0.14, galv, rx + 0.02, y0 + 0.7 * k, 0);               // filler cap neck
  cyl(0.2, 0.2, 0.12, iron, ex + 0.37, y0 + 0.3 * k, 0, 'x');           // coupling bell
  const ax = ex + 0.72;
  cyl(0.25, 0.25, 0.56, steel, ax, y0 + 0.3 * k, 0, 'x', 18);            // dynamo body
  cyl(0.18, 0.25, 0.08, iron, ax + 0.32, y0 + 0.3 * k, 0, 'x', 18);      // end shield
  for (const s of [-1, 1]) box(0.5, 0.05, 0.08, steel, ax, y0 + 0.05, s * 0.18);   // dynamo feet
  for (const s of [-1, 1]) box(0.06, 0.1, 0.34, steel, ex + 0.05 + s * 0.3, y0 + 0.84 * k, 0); // tank saddles
  cyl(0.15, 0.15, 0.82, steel, ex + 0.05, y0 + 0.98 * k, 0, 'x', 16);    // day tank
  cyl(0.04, 0.04, 0.08, galv, ex + 0.3, y0 + 1.15 * k, 0);               // tank cap
  cyl(0.035, 0.035, 0.55 * k, iron, ex + 0.12, y0 + 0.98 * k, -0.2);     // exhaust stack
  cyl(0.07, 0.05, 0.05, iron, ex + 0.12, y0 + 1.27 * k, -0.2);           // rain cap
  box(0.34, 0.42, 0.13, steel, ax + 0.05, y0 + 0.72 * k, d * 0.18);      // switch box
  cyl(0.05, 0.05, 0.02, galv, ax + 0.05, y0 + 0.8 * k, d * 0.18 + 0.07, 'z', 12); // gauge
  for (const [x, z, r] of [[L / 2 - 0.05, -d * 0.36, 0.2], [L / 2 - 0.15, -d * 0.36 + 0.2, -0.3]]) {
    box(0.34, 0.46, 0.16, steel, x, 0.23, z).rotation.y = r;              // jerrycans
  }
  return consolidate(g);
}

const _up = new THREE.Vector3(0, 1, 0);
/** Box beam from a to b (square section t), as a standalone geometry (for merging). */
function beam(a, b, t) {
  const d = new THREE.Vector3().subVectors(b, a), L = d.length();
  const g = new THREE.BoxGeometry(t, L, t);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(_up, d.normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return g;
}
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

/** Suspension insulator string of a pylon: hook link, 6 glass discs on a steel pin, the conductor clamp at the foot. */
export const PYLON_STRING = { len: 1.15, discs: 6, discR: 0.12, conductorR: 0.014 };

/**
 * Steel lattice tower (power pylon / radio mast): four tapering legs, X-bracing every ~2.2 m, two cross-arm levels
 * (pylons). Each arm is a pair of chords tied at its tips; a suspension insulator string hangs from the middle of each
 * tip tie and the conductor is fixed in the clamp at its foot: a `cable:<k>` node there (art/cable-attach.js), the
 * point the power lines are wired to. Steel = one merged mesh; the glass discs = one more (no shadow).
 */
export function buildLattice(p, { base = 3, top = 0.7, arms = true } = {}) {
  const H = p.h ?? 18, body = arms ? H * 0.82 : H;
  const half = (y) => (base + (top - base) * Math.min(1, y / body)) / 2;
  const parts = [], corner = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (const [cx, cz] of corner) parts.push(beam(V3(cx * half(0), 0, cz * half(0)), V3(cx * half(body), body, cz * half(body)), 0.1));
  const lv = Math.max(3, Math.round(body / 2.2));
  for (let k = 0; k < lv; k++) {
    const y0 = (body * k) / lv, y1 = (body * (k + 1)) / lv, a = half(y0), b = half(y1);
    for (let f = 0; f < 4; f++) {
      const [ax, az] = corner[f], [bx, bz] = corner[(f + 1) % 4];
      parts.push(beam(V3(ax * a, y0, az * a), V3(bx * b, y1, bz * b), 0.05), beam(V3(bx * a, y0, bz * a), V3(ax * b, y1, az * b), 0.05));
      parts.push(beam(V3(ax * b, y1, az * b), V3(bx * b, y1, bz * b), 0.06));
    }
  }
  const g = new THREE.Group(); g.name = 'dressing:lattice';
  const discs = [];
  if (arms) {
    const t = half(body), S = PYLON_STRING, chord = 0.09, tie = 0.07;
    parts.push(beam(V3(-t, body, -t), V3(0, H, 0), 0.08), beam(V3(t, body, t), V3(0, H, 0), 0.08), beam(V3(t, body, -t), V3(0, H, 0), 0.08), beam(V3(-t, body, t), V3(0, H, 0), 0.08));
    let k = 0;
    for (const [y, L] of [[H * 0.72, 3.4], [body, 2.6]]) {
      const hw = half(y);
      for (const sz of [-1, 1]) parts.push(beam(V3(-L, y, sz * hw), V3(L, y, sz * hw), chord), beam(V3(-L, y, 0), V3(-hw, y - 0.9, sz * hw), 0.05), beam(V3(L, y, 0), V3(hw, y - 0.9, sz * hw), 0.05));
      for (const x of [-L + 0.15, L - 0.15]) {
        parts.push(beam(V3(x, y, -hw), V3(x, y, hw), tie));                                     // tip tie: the string's hook
        const hook = y - tie / 2, foot = y - S.len;
        parts.push(new THREE.CylinderGeometry(0.022, 0.022, hook - foot, 6).translate(x, (hook + foot) / 2, 0)); // steel pin
        parts.push(new THREE.BoxGeometry(0.08, 0.1, 0.32).translate(x, foot, 0));                // conductor clamp (along the line)
        for (let d = 0; d < S.discs; d++) discs.push(new THREE.CylinderGeometry(S.discR, S.discR * 0.8, 0.05, 8).translate(x, hook - 0.17 - d * ((S.len - 0.36) / (S.discs - 1)), 0));
        addCableNode(g, k++, x, foot, 0, { r: S.conductorR });                                    // conductor fixing point
      }
    }
  }
  const geo = mergeGeometries(parts.map((q) => q.toNonIndexed()), false);
  geo.computeVertexNormals();
  boxUV(geo, 1.5);
  g.add(mesh(geo, dressingMaterial('galv')));
  if (discs.length) g.add(mesh(mergeGeometries(discs, false), insulatorGlass(), false));
  return g;
}

/** Pin insulator positions along a telegraph cross-arm (x), in wiring order: 2 wires = the outer pair. */
export const POLE_INSULATORS = [-0.62, 0.62, -0.25, 0.25];

/**
 * Creosoted telegraph pole: pole, cross-arm, braces and `p.wires` (1–4, default 4) glass pin insulators (one merged
 * mesh + the insulators). The wire lies in the groove under each insulator's crown: a `cable:<k>` node there.
 */
export function buildPole(p) {
  const H = p.h ?? 7, n = Math.max(1, Math.min(POLE_INSULATORS.length, Math.round(p.wires ?? POLE_INSULATORS.length)));
  const pole = new THREE.CylinderGeometry(0.1, 0.13, H + 0.4, 9); pole.translate(0, (H + 0.4) / 2 - 0.4, 0);
  const parts = [pole, beam(V3(-0.75, H - 0.45, 0.13), V3(0.75, H - 0.45, 0.13), 0.09), beam(V3(-0.4, H - 0.45, 0.13), V3(0, H - 0.95, 0.13), 0.04), beam(V3(0.4, H - 0.45, 0.13), V3(0, H - 0.95, 0.13), 0.04)];
  const geo = mergeGeometries(parts.map((g) => g.toNonIndexed()), false);
  geo.computeVertexNormals();
  boxUV(geo, 1.2);
  const g = new THREE.Group(); g.name = 'dressing:pole';
  g.add(mesh(geo, dressingMaterial('creosote')));
  const xs = POLE_INSULATORS.slice(0, n);
  const ins = mergeGeometries(xs.map((x) => new THREE.CylinderGeometry(0.035, 0.05, 0.12, 6).translate(x, H - 0.34, 0.13)), false);
  g.add(mesh(ins, insulatorGlass(), false));
  xs.forEach((x, k) => addCableNode(g, k, x, H - 0.3, 0.13));
  return g;
}

/**
 * Wall-mounted insulator rack for a building service drop: creosoted backing bar, steel brackets and `o.wires` (1–4,
 * default 4) glass pin insulators matching buildPole(), with a `cable:<k>` node in each groove. Local +Z points out of
 * the wall, local X runs along the wall.
 */
export function buildWallInsulators(o = {}) {
  const n = Math.max(1, Math.min(POLE_INSULATORS.length, Math.round(o.wires ?? POLE_INSULATORS.length)));
  const sp = o.span ?? 0.9;
  const xs = n === 1 ? [0] : Array.from({ length: n }, (_, k) => -sp / 2 + (sp * k) / (n - 1));
  const parts = [new THREE.BoxGeometry(sp + 0.24, 0.08, 0.06).translate(0, 0, 0.03)];
  for (const x of xs) parts.push(new THREE.CylinderGeometry(0.014, 0.014, 0.16, 5).rotateX(Math.PI / 2).translate(x, 0, 0.1));
  const geo = mergeGeometries(parts.map((g) => g.toNonIndexed()), false);
  geo.computeVertexNormals();
  boxUV(geo, 1.0);
  const g = new THREE.Group(); g.name = 'dressing:wall_insulators';
  g.add(mesh(geo, dressingMaterial('creosote')));
  const ins = mergeGeometries(xs.map((x) => new THREE.CylinderGeometry(0.032, 0.044, 0.1, 6).translate(x, 0.05, 0.16)), false);
  g.add(mesh(ins, insulatorGlass(), false));
  xs.forEach((x, k) => addCableNode(g, k, x, 0.08, 0.16));
  return g;
}
let GLASS = null;
/** Shared glass of the pin / suspension insulators. */
function insulatorGlass() {
  return (GLASS ||= new THREE.MeshStandardMaterial({ color: 0x6f8f86, roughness: 0.2, name: 'dressing:insulator' }));
}

/**
 * Timber wall-walk deck (mission `walkways` on a wall): plank deck strips [{ax, az, bx, bz, off, width, y}] (off =
 * across offset of the strip centre from the a→b line, left normal positive) on posts every ~2 m at the inner edge.
 * The strips are computed by the map builder so the deck stops at the wall's inner face (never through it).
 */
export function buildWalkDeck(strips) {
  const root = new THREE.Group(); root.name = 'dressing:walkway';
  const planks = dressingMaterial('planks'), posts = dressingMaterial('logsTarred');
  for (const s of strips) {
    const L = Math.hypot(s.bx - s.ax, s.bz - s.az);
    if (L < 0.2 || s.width < 0.2) continue;
    const tx = (s.bx - s.ax) / L, tz = (s.bz - s.az) / L, nx = -tz, nz = tx;
    const cx = (s.ax + s.bx) / 2 + nx * s.off, cz = (s.az + s.bz) / 2 + nz * s.off, rot = -Math.atan2(tz, tx);
    const deck = mesh(new THREE.BoxGeometry(L, 0.08, s.width), planks);
    deck.position.set(cx, s.y - 0.04, cz); deck.rotation.y = rot;
    root.add(deck);
    const n = Math.max(1, Math.round(L / 2));
    for (let k = 0; k <= n; k++) {
      const u = -L / 2 + 0.15 + ((L - 0.3) * k) / n, e = s.off + s.width / 2 - 0.1;
      const post = mesh(new THREE.BoxGeometry(0.14, s.y - 0.08, 0.14), posts);
      post.position.set((s.ax + s.bx) / 2 + tx * u + nx * e, (s.y - 0.08) / 2, (s.az + s.bz) / 2 + tz * u + nz * e);
      post.rotation.y = rot;
      root.add(post);
    }
  }
  return consolidate(root);
}
