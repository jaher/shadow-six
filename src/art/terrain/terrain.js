/**
 * createTerrain — asset-driven realistic ground (T-B).
 * Splat-blended CC0 photoscan layers with hex (stochastic) tiling, macro variation, height blending,
 * per-material deformable trails, 3D instanced grass + clutter, snow glints/sastrugi/falling snow, icy edges.
 * @module terrain-b/terrain
 */
import { SEINE_LEVEL, seineFloor } from '../m15-seine.js';
import { packNormals } from '../../engine/vertex-pack.js';
import { restoreChunkIndex } from '../../engine/chunking.js';
import { missionCarves } from './carve.js';
import * as THREE from 'three';
import { PALETTES, buildSplatG, splatAt, undulation, bumpField } from './terrain-layers.js';
import { due, runSliced } from '../../engine/slice.js';
import { planeGeometryG, applyMatrixToPositionsG, computeVertexNormalsG } from '../../engine/geometry-jobs.js';
import { winterTrackBed, trackSurface } from './track-bed.js';
import { slipGrade } from '../m16-slip.js';
import { snowControls } from '../../engine/snow-layers.js';
import { SNOW_LIGHT } from './snow-light.js';
import { COMMON, VERT_PARS, VERT_MAIN, VERT_WORLD, FRAG_MAIN, FRAG_ROUGH, FRAG_NORMAL, FRAG_AO, APRON_TRAIL, APRON_FLAT } from './terrain-glsl.js';
import { TrailSystem } from './trails.js';
import { pfbm } from './noise.js';
import { createGrassG, grassPalette } from './grass.js';
import { vegetationProfile, groundTint, swardOf } from './veg-profile.js';
const seasonTint = (veg, layer) => new THREE.Vector3(...groundTint(veg, layer));
import { placeScrub, nebkhaField, spawnClearance } from './scrub.js';
import { createSnowFx, addSnowCover } from './snowfx.js';
import { loadLayerArray } from './layer-image.js';
import { desertGravel } from './desert.js';
import { sessionCache as cache, dataKey } from '../../engine/asset-cache.js';
import { textureBytes } from '../../engine/scoped-assets.js';

export const WATER_DEPTH = { 5: -1.2, 6: -0.35 };
export const ICE_DEPTH = { 5: -0.06, 6: -0.04 }; // snow theater: frozen ponds sit just below the snow line (T-A)
const Z8 = [0, 0, 0, 0, 0, 0, 0, 0];
const TRAIL_PX = { low: 16, medium: 24, high: 32, ultra: 32 }; // trail RT texels per metre
// per-layer-name gameplay/trail response
// tau: trail life (s), vis: print visibility for AI, coh: cohesion (tread crispness; dry sand slumps)
const LAYER_INFO = {
  sand: { tau: 420, vis: 0.95, coh: 0.3 }, sand2: { tau: 420, vis: 0.95, coh: 0.3 }, wetsand: { tau: 900, vis: 0.9, coh: 0.85 },
  snow: { tau: 2400, vis: 1, coh: 0.9 }, snowold: { tau: 2400, vis: 0.95, coh: 0.85 }, snowpack: { tau: 1800, vis: 0.6, coh: 0.95 },
  mud: { tau: 1800, vis: 0.9, coh: 1 }, grass: { tau: 500, vis: 0.45, coh: 0.6 }, grassdry: { tau: 500, vis: 0.4, coh: 0.55 },
  dirt: { tau: 900, vis: 0.35, coh: 0.7 }, leaves: { tau: 600, vis: 0.3, coh: 0.4 }, gravel: { tau: 600, vis: 0.08, coh: 0.3 },
  road: { tau: 600, vis: 0.15, coh: 0.6 }, rock: { tau: 300, vis: 0.02, coh: 1 }, burnt: { tau: 600, vis: 0.4, coh: 0.5 },
  ice: { tau: 300, vis: 0.05, coh: 1 }, slush: { tau: 900, vis: 0.5, coh: 0.8 },
};

export const TERRAIN_QUALITY = {
  low: { hex: false, sparkle: 0.0, grassDensity: 0.35, grassBlades: 5, clutter: 0.4, snowFlakes: 3000, shadowsGrass: false },
  medium: { hex: true, sparkle: 1.0, grassDensity: 0.6, grassBlades: 7, clutter: 0.7, snowFlakes: 6000, shadowsGrass: false },
  high: { hex: true, sparkle: 1.0, grassDensity: 1.0, grassBlades: 9, clutter: 1.0, snowFlakes: 12000, shadowsGrass: true },
  ultra: { hex: true, sparkle: 1.0, grassDensity: 1.15, grassBlades: 10, clutter: 1.3, snowFlakes: 20000, shadowsGrass: true },
};

/*
 * Session-cache dispose callbacks live at module level: a callback created inside createTerrain would share that
 * function's closure context (trails → their onStep → the World), so a cached entry would keep the whole previous
 * mission alive until it is evicted.
 */
const disposeTexture = (t) => t.dispose();
const disposeSplatEntry = (v) => { v.tA.dispose(); v.tB.dispose(); };
const disposeHeightEntry = (v) => v.geo.dispose();

/** Layer strip → DataArrayTexture (art/terrain/layer-image.js; WebP strips, 2K ones as a 2-column grid). */
function loadArray(url, srgb, anisotropy, tile) {
  // session cache: a restart / the next mission in the theatre reuses the decoded, uploaded array (no decode,
  // no getImageData, no texture upload); freed when the cache evicts it
  const key = `layer:${url}|${tile || 0}|${srgb ? 1 : 0}|${anisotropy}`;
  return cache.memoAsync(key, () => loadLayerArray(url, { srgb, anisotropy, tile }).then((t) => { t.userData.cacheKey = key; return cache.retain(t); }), {
    bytes: textureBytes, dispose: (t) => t.dispose(),
  });
}

function* noiseTexture(size = 256) {
  const d = new Uint8Array(size * size * 4);
  // G: seed 207, rescaled to the old seed-202 statistics (mean 0.459, sd 0.132). Seed 202 ran ~1 sd darker along the
  // texture's border, so every lookup drew a dark grid at its repeat (5.3 m tussocks, 23 m macro): regular stripes
  // across meadows and dunes.
  const g = new Float32Array(size * size);
  let gm = 0, gs = 0;
  for (let k = 0; k < size * size; k++) {
    const v = pfbm(k % size, Math.floor(k / size), size, 3, 3, 207); g[k] = v; gm += v; gs += v * v;
    if (k % size === size - 1 && due()) yield;
  }
  gm /= size * size; gs = Math.sqrt(Math.max(1e-6, gs / (size * size) - gm * gm));
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const o = (j * size + i) * 4;
      d[o] = pfbm(i, j, size, 4, 4, 101) * 255;
      d[o + 1] = Math.max(0, Math.min(255, (0.459 + (g[j * size + i] - gm) / gs * 0.132) * 255));
      d[o + 2] = pfbm(i, j, size, 6, 3, 303) * 255;
      d[o + 3] = pfbm(i, j, size, 8, 5, 404) * 255;
    }
    if (due()) yield;
  }
  const t = new THREE.DataTexture(d, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** Bilinear sampler over a per-grid-cell Float32Array (cell centres). */
export function sampleCells(arr, grid) {
  const { cols, rows, cell } = grid;
  return (x, z) => {
    const fx = Math.min(cols - 1, Math.max(0, x / cell - 0.5)), fz = Math.min(rows - 1, Math.max(0, z / cell - 0.5));
    const i = Math.min(cols - 2, Math.floor(fx)), j = Math.min(rows - 2, Math.floor(fz)), tx = fx - i, tz = fz - j;
    const k = j * cols + i;
    return (arr[k] * (1 - tx) + arr[k + 1] * tx) * (1 - tz) + (arr[k + cols] * (1 - tx) + arr[k + cols + 1] * tx) * tz;
  };
}

/**
 * Signed distance (m, cell centres) to the edge of the cells where `pred(code)` holds: > 0 inside, < 0 outside.
 * 8-neighbour chamfer (exact on axes, ~3 % on diagonals); sampled bilinearly (sampleCells) its contours are smooth
 * lines instead of the 0.5 m cell staircase — used to carve river banks and shores.
 */
export function cellSignedDistance(grid, pred) {
  const { cols, rows, cell } = grid, N = cols * rows, INF = 1e9, d2 = cell * Math.SQRT2;
  const inside = new Uint8Array(N);
  for (let k = 0; k < N; k++) inside[k] = pred(grid.terrain[k]) ? 1 : 0;
  const run = (src) => { // distance from each cell to the nearest cell with src[k] = 0
    const d = new Float32Array(N);
    for (let k = 0; k < N; k++) d[k] = src[k] ? INF : 0;
    const rl = (k, q, c) => { if (d[q] + c < d[k]) d[k] = d[q] + c; };
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { const k = j * cols + i;
      if (i > 0) rl(k, k - 1, cell); if (j > 0) { rl(k, k - cols, cell); if (i > 0) rl(k, k - cols - 1, d2); if (i < cols - 1) rl(k, k - cols + 1, d2); } }
    for (let j = rows - 1; j >= 0; j--) for (let i = cols - 1; i >= 0; i--) { const k = j * cols + i;
      if (i < cols - 1) rl(k, k + 1, cell); if (j < rows - 1) { rl(k, k + cols, cell); if (i < cols - 1) rl(k, k + cols + 1, d2); if (i > 0) rl(k, k + cols - 1, d2); } }
    return d;
  };
  const din = run(inside), dout = run(inside.map((v) => 1 - v)), sd = new Float32Array(N);
  for (let k = 0; k < N; k++) sd[k] = inside[k] ? Math.min(din[k], 1e4) - cell / 2 : -(Math.min(dout[k], 1e4) - cell / 2);
  return smoothSigned(sd, inside, cols, rows);
}

/**
 * Bank smoothing of a cell signed distance: a ~1.5 m tent blur (three 3×3 box passes) evens out the staircase a
 * shallow-angled bank leaves in the cells (one 0.5 m jog every few metres reads as a sawtooth rim), while every
 * cell keeps its side of the line (inside ≥ +0.1, outside ≤ −0.1) so narrow channels and the nav grid's
 * wet/dry split stay where they are. Only the cells along the edge change (channel depths keep).
 */
function smoothSigned(sd, inside, cols, rows) {
  let a = sd, b = new Float32Array(a.length);
  for (let pass = 0; pass < 3; pass++) {
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { // horizontal 3-tap
      const k = j * cols + i;
      b[k] = (a[i > 0 ? k - 1 : k] + a[k] + a[i < cols - 1 ? k + 1 : k]) / 3;
    }
    const c = new Float32Array(a.length);
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { // vertical 3-tap
      const k = j * cols + i;
      c[k] = (b[j > 0 ? k - cols : k] + b[k] + b[j < rows - 1 ? k + cols : k]) / 3;
    }
    a = c;
  }
  for (let k = 0; k < a.length; k++) {
    const r = sd[k], t = Math.min(1, Math.max(0, (Math.abs(r) - 0.26) / 0.2)), v = a[k] + (r - a[k]) * t; // edge cells only
    a[k] = inside[k] ? Math.max(v, Math.min(r, 0.1)) : Math.min(v, Math.max(r, -0.1));
  }
  return a;
}

/**
 * Smooth carve of liquid water (m, <= 0) from the wet / deep signed distances: a bank slope down to the shallow
 * depth across the wet-cell edge, then a second slope into the deep channel. Land cells stay above the water
 * surface (-0.1 m) and wet cells below it, so the shoreline sits on the cell boundary but follows a smooth line.
 */
export function carveDepth(sdWet, sdDeep, depths = WATER_DEPTH) {
  const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const sh = depths[6], dp = depths[5];
  return sh * ss(-0.3, 0.45, sdWet) + (dp - sh) * ss(-0.25, 0.9, sdDeep);
}

/**
 * The ground material: MeshStandardMaterial + the splat / hex-tiling / trail shader chunks bound to the uniform set `U`
 * (createTerrain's; the scenery apron passes a copy sharing the layer arrays with its own splat maps and origin).
 */
export function terrainMaterial(U, key = 'terrainB', o = {}) {
  const mat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, color: 0xffffff });
  const winter = U.uSnow?.value.some(v => v > 0);
  if (winter) mat.defines.WINTER_SURFACE = 1;
  if (winter && o.bed) mat.defines.RAIL_VERGE = 1;
  if (U.tPan) mat.defines.DESERT_GRAVEL = 1;
  if (U.tBeds) mat.defines.DESERT_GORGE = 1;
  // o.apronTrails: the trail field is read from the map's targets along the road crossings (APRON_TRAIL)
  const tr = o.apronTrails ? (g) => g.replace(/texture\(tTrail, /g, 'apronTrail(').replace(/texture\(tFlat, /g, 'apronFlat(') : (g) => g;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    if (winter) Object.assign(sh.uniforms, snowControls);
    sh.vertexShader = VERT_PARS + (o.apronTrails ? APRON_TRAIL : '') + sh.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + tr(VERT_MAIN))
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n' + VERT_WORLD);
    sh.fragmentShader = COMMON + (o.apronTrails ? APRON_TRAIL + APRON_FLAT : '') + sh.fragmentShader
      .replace('#include <map_fragment>', tr(FRAG_MAIN))
      .replace('#include <roughnessmap_fragment>', FRAG_ROUGH)
      .replace('#include <normal_fragment_maps>', FRAG_NORMAL)
      .replace('void main() {', winter ? SNOW_LIGHT + '\nvoid main() {' : 'void main() {')
      .replace('#include <aomap_fragment>', FRAG_AO);
  };
  mat.customProgramCacheKey = () => key;
  return mat;
}

export function splatTexture(arr, w, h) {
  const t = new THREE.DataTexture(arr, w, h, THREE.RGBAFormat);
  t.minFilter = THREE.LinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = false;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.needsUpdate = true;
  return t;
}

/**
 * @param {THREE.WebGLRenderer|{renderer:THREE.WebGLRenderer, sun?:THREE.DirectionalLight}} renderer project Renderer or raw WebGLRenderer
 * @param {THREE.Scene} scene
 * @param {import('../../world/grid.js').NavGrid} grid
 * @param {'desert'|'temperate'|'snow'|'coast'|'night'} theater
 * @param {{quality?:string, assetBase?:string, seed?:number, segPerM?:number, trailPxPerM?:number,
 *   paint?:(x:number,z:number,w:Float32Array)=>void, grass?:boolean, clutter?:boolean, snowfall?:number,
 *   wind?:{x:number,z:number}, onTrail?:Function}} [opts]
 * @returns {Promise<{mesh:THREE.Mesh, trails:TrailSystem, update:(dt:number,camera?:THREE.Camera)=>void,
 *   stampTrail:(kind:string,x:number,z:number,heading:number,params?:object)=>object,
 *   queryTrails:(x:number,z:number,r:number,o?:object)=>object[], heightAt:(x:number,z:number)=>number,
 *   surfaceAt:(x:number,z:number)=>number, materialAt:(x:number,z:number)=>object, setQuality:(q:string)=>void, dispose:()=>void}>}
 */
/**
 * Short-sward ground layer (terrain-glsl uTurf): the turf colours come from the grass tufts' own palette for the
 * season (meadow lush tip / dry tip), so the ground between the tufts is the same grass, not a darker paint.
 */
function turfUniforms(veg, on) {
  const pal = grassPalette(veg), m = 0; // archetype 0 = meadow
  const a = pal.uGRoot[m].clone().lerp(pal.uGTip[m], 0.62), b = pal.uDRoot[m].clone().lerp(pal.uDTip[m], 0.7);
  const t = veg.src === 'temperate' || veg.src === 'coast' ? 1 : 0;
  return { uTurf: { value: new THREE.Vector4(on ? t : 0, Math.min(1, veg.dry ?? 0), 0, 0) }, uTurfA: { value: a }, uTurfB: { value: b } };
}

/** The layer strips' source theatre (a palette may borrow another theatre's strips). */
const stripSource = (theater) => (PALETTES[theater] || PALETTES.temperate).sourceTheater || (PALETTES[theater] ? theater : 'temperate');
const TERRAIN_BASE = () => new URL('../../../assets/terrain/', import.meta.url).href;
const resSuffix = (res) => (res >= 2048 ? '_2k' : res <= 512 ? '_512' : '');

/**
 * The layer strips createTerrain loads first for a theatre at a texture resolution (albedo, normal, data), so a
 * mission load can download them ahead (engine/early-fetch.js; art/terrain.js terrainTexRes gives the resolution).
 * @param {string} theater @param {number} texRes 512 | 1024 | 2048 @returns {string[]}
 */
export function terrainLayerUrls(theater = 'temperate', texRes = 1024, base = TERRAIN_BASE()) {
  const src = stripSource(theater), r = texRes >= 2048 ? 2048 : texRes > 0 && texRes <= 512 ? 512 : 1024;
  return [`${base}${src}_albedo${resSuffix(r)}.webp`, `${base}${src}_normal${resSuffix(r)}.webp`, r <= 512 ? `${base}${src}_data_512.webp` : `${base}${src}_data.webp`]
    .filter((u) => !cache.hasPrefix(`layer:${u}|`)); // decoded already (this page's last mission): no fetch will come
}

export async function createTerrain(renderer, scene, grid, theater = 'temperate', opts = {}) {
  const gl = renderer.isWebGLRenderer ? renderer : renderer.renderer;
  const P = PALETTES[theater] || PALETTES.temperate;
  const src = stripSource(theater);
  const base = opts.assetBase || TERRAIN_BASE();
  const aniso = Math.min(8, gl.capabilities.getMaxAnisotropy());
  const W = grid.width, D = grid.depth;
  const windDir = new THREE.Vector2(opts.wind?.x ?? 1, opts.wind?.z ?? 0.25).normalize();

  // texRes 2048 (ultra): 2K albedo + normal arrays (`*_2k.webp`, 2 x 4 grid), 1K data; 512 (art/terrain.js
  // terrainTexRes: 'low', and 'medium' / 'high' where the palette allows): `*_512.webp` albedo, normal and data.
  // A missing 2K / 512 file falls back to 1K.
  const sfx = resSuffix;
  const loadRes = (res) => Promise.all([
    loadArray(`${base}${src}_albedo${sfx(res)}.webp`, true, aniso, res),
    loadArray(`${base}${src}_normal${sfx(res)}.webp`, false, aniso, res),
  ]);
  const norm = (r) => (r >= 2048 ? 2048 : r > 0 && r <= 512 ? 512 : 1024);
  let texRes = norm(opts.texRes);
  const dataUrl = `${base}${src}_data.webp`;
  const loadData = (res) => (res <= 512 ? loadArray(`${base}${src}_data_512.webp`, false, aniso).catch(() => loadArray(dataUrl, false, aniso)) : loadArray(dataUrl, false, aniso));
  let [pair, tDat] = await Promise.all([
    loadRes(texRes).catch(() => { texRes = 1024; return loadRes(1024); }),
    loadData(texRes),
  ]);
  let [tAlb, tNor] = pair;
  // session cache: the splat and the heightfield are pure functions of the grid's terrain codes + these options, so
  // a restart / reload of the mission reuses them (and their uploaded textures / buffers)
  const gridKey = dataKey((h) => { h.num(grid.cols); h.num(grid.rows); h.num(grid.cell); h.words(new Uint8Array(grid.terrain.buffer, grid.terrain.byteOffset, grid.terrain.byteLength)); });
  // a mission paint hook is a function: cacheable only with its identity (`paintKey`, e.g. the road network's hash)
  const splatKey = opts.paint && opts.paintKey == null ? null : `terrain:splat:${gridKey}:${theater}:${opts.seed || 7}:${opts.splatRes || 4}:${opts.featherM ?? 1.5}:${opts.splatBlur ?? 0.5}:${!!opts.frozenWater}:${opts.paint ? opts.paintKey : '-'}`;
  // (the heavy builds below run as sliced jobs — engine/slice.js — with the same results: the page keeps drawing)
  const makeSplat = function* makeSplat() {
    const sp = yield* buildSplatG(grid, theater, opts);
    return { splat: sp, tA: splatTexture(sp.a, sp.w, sp.h), tB: splatTexture(sp.b, sp.w, sp.h) };
  };
  const SP = await runSliced(splatKey ? cache.memoGen(splatKey, function* () { const v = yield* makeSplat(); cache.retain(v.tA); cache.retain(v.tB); return v; }, {
    bytes: (v) => v.splat.a.length * 2 + v.splat.f32.byteLength, dispose: disposeSplatEntry,
  }) : makeSplat());
  const splat = SP.splat, tSplatA = SP.tA, tSplatB = SP.tB;
  const tNoise = await runSliced(cache.memoGen('terrain:noise256b', function* () { return cache.retain(yield* noiseTexture()); }, { bytes: 256 * 256 * 4 * 1.34, dispose: disposeTexture }));

  // ---- geometry: undulating heightfield, water cells sunk -----------------------------------------
  const seg = opts.segPerM || 4;
  const sx = Math.round(W * seg), sz = Math.round(D * seg);
  // game integration: flatten the undulation under / around structures, raised decks, bridges and water
  // (buildFlatMask), and carve liquid water even in the snow theatre unless the mission's water is frozen
  const frozen = src === 'snow' && !!opts.frozenWater;
  const flatAt = opts.flatMask ? sampleCells(opts.flatMask, grid) : null;
  // banks follow the continuous shore field (world/shore-field.js: smooth mission shapes, sub-cell) when given,
  // else the bilinear cell signed distance
  const wetAt = opts.shore ? opts.shore.wetAt : sampleCells(cellSignedDistance(grid, (t) => t === 5 || t === 6), grid);
  const deepAt = opts.shore ? opts.shore.deepAt : sampleCells(cellSignedDistance(grid, (t) => t === 5), grid);
  const depths = frozen ? ICE_DEPTH : WATER_DEPTH;
  // docs/vegetation.md §3.2: desert scrub is planned before the heightfield so each plant's nebkha (sand mound with a
  // downwind tail) is real terrain: the plant sits in the ground, units walk over it, shadows fall on it
  const veg = vegetationProfile(opts.mission || null, theater, src);
  let scrubPlan = null, mound = null;
  if (veg.scrub && opts.grass !== false && opts.clutter !== false) {
    const L = (n) => P.layers.indexOf(n), w8 = new Float32Array(8);
    const iRoad = L('road'), iRock = L('rock'), iDirt = L('dirt'), iDry = L('grassdry'), iMud = L('mud');
    const road = (x, z) => (splatAt(splat, x, z, w8), w8[iRoad]);
    const clearOfSpawns = spawnClearance(opts.mission || null);
    const cellFree = (x, z) => {
      const i0 = Math.floor(x / grid.cell), j0 = Math.floor(z / grid.cell);
      for (let j = j0 - 3; j <= j0 + 3; j++) for (let i = i0 - 3; i <= i0 + 3; i++) {
        if (i < 0 || j < 0 || i >= grid.cols || j >= grid.rows) return false;
        const k = j * grid.cols + i;
        if (grid.block[k] || grid.bridge[k] || grid.owner[k] || grid.elev[k] > 0) return false;
      }
      return true;
    };
    scrubPlan = placeScrub({
      W, D,
      runoff: (x, z) => {
        splatAt(splat, x, z, w8);
        const here = w8[iDirt] * 0.5 + w8[iDry] + w8[iMud];
        let verge = 0; for (const [dx, dz] of [[2.5, 0], [-2.5, 0], [0, 2.5], [0, -2.5]]) verge = Math.max(verge, road(x + dx, z + dz));
        splatAt(splat, x, z, w8);
        return Math.min(1, here + verge * (1 - w8[iRoad]) * 0.6);
      },
      open: (x, z) => {
        if (opts.exclude && opts.exclude(x, z)) return false;
        splatAt(splat, x, z, w8);
        if (w8[iRoad] > 0.25 || w8[iRock] > 0.5) return false;
        if (wetAt(x, z) > -1.5) return false;
        if (flatAt && flatAt(x, z) > 0.6) return false; // plants may stand near pads / roads; their mounds fade out there
        if (!clearOfSpawns(x, z)) return false;
        return cellFree(x, z);
      },
    }, { density: opts.scrubDensity ?? 1, seed: (opts.seed || 7) * 131 });
  }
  // the mission's own desert bushes (art/terrain.js scrubHero): hero archetypes on their mounds; ambient plants give way
  const heroes = opts.scrubHeroes || [];
  if (heroes.length && opts.grass !== false) {
    scrubPlan = (scrubPlan || []).filter((p) => !heroes.some((h) => Math.abs(h.x - p.x) < 4 && Math.hypot(h.x - p.x, h.z - p.z) < 0.6 + h.s * 0.9));
    scrubPlan.push(...heroes);
  }
  if (scrubPlan) mound = nebkhaField(scrubPlan, { x: windDir.x, y: windDir.y });
  // the nebkha mounds are part of the heightfield: key the cached geometry by the plan's mounds
  const moundKey = scrubPlan ? dataKey((h) => { for (const p of scrubPlan) { h.num(p.x); h.num(p.z); h.num(p.s); h.num(p.mound); } }) : '-';
  // dry wadis / gullies cut into the heightfield (art/terrain/carve.js, mission `carves`)
  const dryCarve = missionCarves(opts.mission || null);
  // the mission's own landforms (`groundRelief`: knolls and hollows, LIGHTS OUT e05's heath): added to the undulation
  // before the flattening (pads, roads, structures stay level), faded out from 3.5 m to 0.5 m off the water (no bank step)
  const reliefList = opts.mission?.groundRelief || null, relief = bumpField(reliefList);
  const reliefKey = relief ? dataKey((h) => { for (const b of reliefList) { h.num(b.x); h.num(b.z); h.num(b.r); h.num(b.h); } }) : '-';
  const bed = winterTrackBed(opts.mission, grid, sx, sz, wetAt);
  const paris = opts.mission?.id === 'm15';
  const canal = opts.mission?.id === 'm16';
  const geoKey = `terrain:height:${gridKey}:${W}:${D}:${seg}:${src}:${opts.seed || 7}:${frozen}:${dryCarve ? dataKey((h) => h.str(dryCarve.key)) : '-'}:${opts.flatMask ? dataKey((h) => h.floats(opts.flatMask)) : '-'}:${moundKey}:${windDir.x.toFixed(4)}:${windDir.y.toFixed(4)}:${reliefKey}:${bed?.key ?? '-'}${paris ? ':seine' + SEINE_LEVEL : ''}`;
  const { geo, hgt } = await runSliced(cache.memoGen(canal ? geoKey + ':slips' : geoKey, function* () {
    // = new THREE.PlaneGeometry(W, D, sx, sz).rotateX(-π/2).translate(W/2, 0, D/2), built a row at a time
    const geo = yield* planeGeometryG(W, D, sx, sz);
    yield* applyMatrixToPositionsG(geo, new THREE.Matrix4().makeRotationX(-Math.PI / 2));
    yield* applyMatrixToPositionsG(geo, new THREE.Matrix4().makeTranslation(W / 2, 0, D / 2));
    const pos = geo.attributes.position;
    const hgt = new Float32Array(pos.count);
    for (let v = 0; v < pos.count; v++) {
      if (v % (sx + 1) === 0 && due()) yield;
      const x = pos.getX(v), z = pos.getZ(v);
      let y = undulation(src, x, z, opts.seed || 7);
      if (relief) { const r = relief(x, z); if (r) y += r * Math.min(1, Math.max(0, (-wetAt(x, z) - 0.5) / 3)); } // (wetAt saturates ~4 m inland)
      if (flatAt) y *= 1 - flatAt(x, z);
      if (mound) y += mound(x, z) * (flatAt ? Math.max(0, 1 - flatAt(x, z) * 25) : 1); // footprints stay level
      const sdW = wetAt(x, z);
      if (sdW > -0.4) { // near / in water: smooth banks (bilinear signed distance, no cell staircase)
        const wmin = carveDepth(sdW, deepAt(x, z), depths);
        const w = Math.min(1, Math.max(0, (sdW + 0.4) / 0.4));
        const carved = frozen ? wmin + y * 0.02 : Math.min(y * 0.3, 0) + wmin; // flat ice sheet / carved bed
        y = y * (1 - w) + carved * w;
      }
      if (dryCarve) y += dryCarve.at(x, z);
      hgt[v] = y; // original simulation, collision and save height
      pos.setY(v, paris ? seineFloor(x, z, y, sdW) : canal ? slipGrade(x, z, y) : bed ? bed.drawY(v, y) : y);
    }
    yield* computeVertexNormalsG(geo);
    // what the material reads, compactly (engine/vertex-pack.js): its shader maps world xz itself (no uv: 8 bytes a
    // vertex), normals as normalized Int16 × 4 (8 instead of 12 bytes) — before chunking, which shares these attributes
    geo.deleteAttribute('uv');
    if (bed) geo.setAttribute('verge', new THREE.BufferAttribute(bed.weight, 1, true));
    packNormals(THREE, geo);
    if (due()) yield;
    // chunked into rows of ≤ 65,536 vertices with 16-bit indices (engine/chunking.js); the whole index is rebuilt for
    // whoever draws it whole (restoreChunkIndex below: the water bakes of a restart)
    geo.userData.chunk16 = { maxRowM: (Math.floor(65536 / (sx + 1)) - 1) / seg, dropIndex: true };
    geo.computeBoundingBox();
    if (due()) yield;
    geo.computeBoundingSphere();
    cache.retain(geo);
    return { geo, hgt };
  }, { bytes: (v) => v.hgt.byteLength + v.geo.attributes.position.array.byteLength + v.geo.attributes.normal.array.byteLength + (v.geo.attributes.verge?.array.byteLength || 0), dispose: disposeHeightEntry }));
  restoreChunkIndex(geo); // (a cached geometry chunked by the last load: drawn whole until this load chunks it)

  // ---- material ----------------------------------------------------------------------------------
  const layerInfo = P.layers.map((n) => LAYER_INFO[n] || { tau: 600, vis: 0.3 });
  const U = {
    tAlb: { value: tAlb }, tNor: { value: tNor }, tDat: { value: tDat },
    tSplatA: { value: tSplatA }, tSplatB: { value: tSplatB }, tNoise: { value: tNoise }, tTrail: { value: null }, tFlat: { value: null },
    uMap: { value: new THREE.Vector4(W, D, 1 / W, 1 / D) }, uOrigin: { value: new THREE.Vector2(0, 0) }, uTrailTexel: { value: new THREE.Vector2() },
    uTile: { value: P.tile.map((t) => 1 / t) }, uSoft: { value: P.soft.slice() }, uWet: { value: P.wet.slice() },
    uDunes: { value: src === 'desert' ? 1 : 0 },
    ...(src === 'desert' && typeof document !== 'undefined' ? desertGravel(dryCarve) : {}),
    uSnow: { value: P.snow.slice() }, uGrass: { value: P.grass.slice() }, uIce: { value: (P.ice || Z8).slice() }, uSlush: { value: (P.slush || Z8).slice() },
    uTintL: { value: (P.tint || []).concat(Array(8).fill([1, 1, 1])).slice(0, 8).map((t, k) => new THREE.Vector3(...t).multiply(seasonTint(veg, P.layers[k]))) }, uGrassShade: { value: opts.grass === false ? 0 : 1 }, uSward: { value: new THREE.Vector2(...swardOf(veg, opts.mission?.date)) }, ...turfUniforms(veg, opts.grass !== false), uMeadowMacro: { value: veg.src === 'temperate' ? 1 : 0 }, uDebug: { value: opts.debugTrail ? 1 : 0 }, uHexScale: { value: 1 / 1.6 }, uMacro: { value: 1 }, uSparkle: { value: 1 },
    uHexOn: { value: 1 }, uSunDirW: { value: new THREE.Vector3(0.3, 0.8, 0.5).normalize() },
    uWind: { value: windDir }, uTime: { value: 0 },
  };
  const mat = terrainMaterial(U, 'terrainB', { bed: !!bed });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'terrainB';
  mesh.receiveShadow = true;
  scene.add(mesh);

  // ---- surface queries + trails ----------------------------------------------------------------------
  const tmpW = new Float32Array(8);
  function materialAt(x, z) {
    splatAt(splat, x, z, tmpW);
    let soft = 0, wet = 0, vis = 0, tau = 0, best = 0, bi = 0, snow = 0, coh = 0;
    for (let k = 0; k < 8; k++) {
      const w = tmpW[k];
      soft += w * P.soft[k]; wet += w * P.wet[k]; snow += w * P.snow[k];
      vis += w * layerInfo[k].vis; tau += w * layerInfo[k].tau; coh += w * (layerInfo[k].coh ?? 0.7);
      if (w > best) { best = w; bi = k; }
    }
    return { name: P.layers[bi], soft, wet, snow, coh, visible: vis, tau, weights: tmpW };
  }
  const trails = new TrailSystem(gl, {
    width: W, depth: D, pxPerM: opts.trailPxPerM || TRAIL_PX[opts.quality] || 32, splatA: tSplatA, splatB: tSplatB,
    tau: layerInfo.map((l) => l.tau), materialAt, onSpray: opts.onSpray,
  });
  U.tTrail.value = trails.texture;
  U.tFlat.value = trails.flatTexture;
  U.uTrailTexel.value.copy(trails.texel);

  function heightAt(x, z) {
    const fx = Math.min(sx - 1e-3, Math.max(0, (x / W) * sx)), fz = Math.min(sz - 1e-3, Math.max(0, (z / D) * sz));
    const i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j, r = sx + 1;
    const a = hgt[j * r + i], b = hgt[j * r + i + 1], c = hgt[(j + 1) * r + i], d = hgt[(j + 1) * r + i + 1];
    return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz;
  }
  /**
   * The drawn surface itself: the height on the mesh triangle under (x, z) (PlaneGeometry splits every quad along
   * its (i, j+1)–(i+1, j) diagonal), where heightAt blends the four corners. Up to |a − b − c + d| / 4 apart on a
   * curved bank: what a hull resting on the ground is fitted to (art/boat-rest.js).
   */
  function surfaceAt(x, z) {
    const fx = Math.min(sx - 1e-3, Math.max(0, (x / W) * sx)), fz = Math.min(sz - 1e-3, Math.max(0, (z / D) * sz));
    const i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j, r = sx + 1;
    const a = hgt[j * r + i], b = hgt[j * r + i + 1], c = hgt[(j + 1) * r + i], d = hgt[(j + 1) * r + i + 1];
    return tx + tz <= 1 ? a + (b - a) * tx + (c - a) * tz : d + (c - d) * (1 - tx) + (b - d) * (1 - tz);
  }

  const riverbed = paris || canal ? trackSurface(geo.attributes.position, grid, sx, sz, hgt) : null;
  const trackY = bed ? trackSurface(geo.attributes.position, grid, sx, sz, hgt) : null;

  // ---- grass, clutter, weather -------------------------------------------------------------------------
  let quality = TERRAIN_QUALITY[opts.quality] ? opts.quality : 'high';
  const ctx = { gl, scene, sun: renderer.sun || null, grid, theater, src, P, splat, W, D, heightAt, materialAt, trails, windDir, tNoise, opts, addSnowCover, waterSD: wetAt, deepSD: deepAt, veg, scrubPlan };
  // Stones use the visible river bed, not the unchanged gameplay height.
  // The delta is zero on all untouched triangles, including dry streets.
  if (riverbed) ctx.heightAt = (x, z) => heightAt(x, z) + riverbed(x, z, true);
  const grass = opts.grass === false ? null : await runSliced(createGrassG(ctx, TERRAIN_QUALITY[quality]));
  // (falling snow in the snow theatre unless the mission's sky is clear: `snowfall: 0`)
  const snowfx = (src === 'snow' && opts.snowfall !== 0) || opts.snowfall > 0 ? createSnowFx(ctx, TERRAIN_QUALITY[quality]) : null;

  const _sun = new THREE.Vector3();
  let time = 0;
  function syncSun() {
    const sun = renderer.sun || scene.getObjectByProperty('isDirectionalLight', true);
    if (!sun) return;
    _sun.copy(sun.position).sub(sun.target.position).normalize();
    U.uSunDirW.value.copy(_sun);
  }

  function setQuality(q) {
    if (!TERRAIN_QUALITY[q]) return;
    quality = q;
    const Q = TERRAIN_QUALITY[q];
    U.uHexOn.value = Q.hex ? 1 : 0;
    U.uSparkle.value = Q.sparkle;
    grass?.setQuality(Q);
    snowfx?.setQuality(Q);
  }
  setQuality(quality);

  return {
    mesh, trails, splat, grass, snowfx, uniforms: U, heightAt, surfaceAt: riverbed ?? trackY ?? surfaceAt, trackY, materialAt, segPerM: seg, src, seed: opts.seed || 7, frozen,
    update(dt, camera) {
      time += dt;
      U.uTime.value = time;
      syncSun();
      trails.update(dt, src !== 'snow' || snowControls.snowRefill.value);
      grass?.update(dt, camera, time);
      snowfx?.update(dt, camera, time);
    },
    stampTrail(kind, x, z, heading, params) {
      const info = trails.stamp(kind, x, z, heading, params);
      if (opts.onTrail) opts.onTrail(kind, x, z, info);
      return info;
    },
    queryTrails(x, z, r, o) { return trails.query(x, z, r, o); },
    /** Gameplay record without a visual stamp (see game-adapter.js 'footprint' wiring). */
    recordTrail(kind, x, z, heading, id, extra) { return trails.record(kind, x, z, heading, id, extra); },
    /**
     * Pre-age a road / track at mission start: `passes` vehicles driven along the polyline with lateral wander,
     * plus optional foot traffic. No gameplay records are written. Gives slush on snow roads, puddled ruts on muddy
     * roads, and worn wheel lines on desert pistes.
     * @param {number[][]} pts polyline [[x, z], …] @param {{passes?:number, spread?:number, type?:string, walkers?:number, seed?:number}} [o]
     */
    preTrample(pts, o = {}) { trails.preTrample(pts, o); },
    /** preTrample() as a sliced job (engine/slice.js). */
    *preTrampleG(pts, o = {}) { yield* trails.preTrampleG(pts, o); },
    setQuality,
    get quality() { return quality; },
    get texRes() { return texRes; },
    /**
     * Swap the albedo/normal arrays to 512, 1K or 2K (async; keeps the current ones until the new pair decodes).
     * `prepare(textures)` (optional, async): runs on the new arrays before they are swapped in — the HD queue uploads
     * them there, one per pause, so the first frame that draws them does not upload three whole arrays at once (M5's
     * walkthrough: 23 ms of compressedTexSubImage3D in the first frame of play, after the job finished on the title card).
     */
    async setTextureRes(res, { prepare = null } = {}) {
      res = norm(res);
      if (res === texRes) return texRes;
      const want = res;
      texRes = res;
      try {
        const [[a, n], d] = await Promise.all([loadRes(want), loadData(want)]);
        if (prepare && texRes === want) await prepare(d !== tDat ? [a, n, d] : [a, n]);
        if (texRes !== want) { cache.release(a); cache.release(n); if (d !== tDat) cache.release(d); return texRes; }
        const prevAlb = tAlb, prevNor = tNor, prevDat = tDat;
        tAlb = a; tNor = n; U.tAlb.value = a; U.tNor.value = n;
        if (d !== prevDat) { tDat = d; U.tDat.value = d; }
        // Evict superseded lower-res layer arrays from sessionCache so they do not stay pinned on GPU for the mission
        const dropOld = (oldT, newT) => {
          if (!oldT || oldT === newT) return;
          const k = oldT.userData?.cacheKey;
          if (k && cache.has(k)) cache.delete(k);
          else cache.release(oldT);
        };
        dropOld(prevAlb, a); dropOld(prevNor, n); dropOld(prevDat, d);
      } catch (e) { texRes = 1024; }
      return texRes;
    },
    dispose() {
      scene.remove(mesh);
      cache.release(geo); mat.dispose();
      [tAlb, tNor, tDat, tSplatA, tSplatB, tNoise].forEach((t) => cache.release(t));
      trails.dispose(); grass?.dispose(); snowfx?.dispose();
    },
  };
}
