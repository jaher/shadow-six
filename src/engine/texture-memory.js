/**
 * Texture memory: the page's copy of a texture's pixels goes once the GPU holds them.
 *
 * three keeps `texture.image` for as long as the Texture lives, only to upload it again (needsUpdate, a new sampler
 * variant of a shared image, a lost and restored context). For the GLB images that copy is an ImageBitmap — a full
 * RGBA decode, 4 MB per 1k map, 0.6–1.2 GB per mission — and for the terrain / vegetation layer arrays a Uint8Array
 * (32–48 MB each, also kept by the session cache). Here:
 *  - `EncodedBitmapLoader` (an ImageBitmapLoader that remembers each bitmap's encoded Blob) and the GLTFLoader plugin
 *    `keepEncodedImages` (installs it, watches the loaded scene's textures): after a texture's first upload its
 *    ImageBitmap is closed and `source.data` becomes an <img> of the same file bytes (the JPEG/PNG, ~5 % of the decode).
 *    three can upload from it again at any time — the browser decodes it on demand into the same pixels (no flip, no
 *    premultiply, no colour conversion on either path) and may discard that decode again; nothing re-decodes while the
 *    texture stays on the GPU.
 *  - `releaseDataAfterUpload(texture, reload)`: a data texture keeps only its size after the upload
 *    (`source.dataReady = false`: a later upload allocates without data); `reload()` fills it again after a restored
 *    WebGL context (`installTextureMemory(renderer)` listens for it) or whenever three had to upload it again (e.g.
 *    disposed by a cache eviction while something still draws it).
 * Only page memory changes: GPU memory, pixels and upload timing stay as they were.
 * @module engine/texture-memory
 */

import * as THREE from 'three';
import { COMPRESSED_HOOKS, compressTexture, keepImage } from './gpu-compress.js';
import { registerHdTexture } from './hd-textures.js';

const encoded = new WeakMap(); // ImageBitmap → Blob (its file bytes)
const contentKeyOf = new WeakMap(); // HTMLImageElement / ImageBitmap → content hash key (byteLength:h1:h2)
const sharedImgByContent = new Map(); // contentKey → WeakRef<HTMLImageElement>
const pendingImgByContent = new Map(); // contentKey → Promise<HTMLImageElement> (deduplicates concurrent GLB parses)
const sharedSrcByContent = new Map(); // contentKey → WeakRef<THREE.Source>
const sharedImgByUrl = new Map(); // resolved URL → WeakRef<HTMLImageElement>
const swapping = new WeakSet(); // sources whose <img> stand-in is loading
const watched = new WeakSet(); // textures with the release hook
const uploaded = new WeakSet(); // sources that have completed at least one GPU upload
const watchedBitmaps = new Set(); // WeakRef<Texture>: live watched textures that may still hold an ImageBitmap
const holding = new WeakSet(); // sources still holding a decoded copy that goes after their first upload
const reloadOf = new WeakMap(); // data texture → reload()
const released = new Set(); // WeakRef<Texture>: data textures whose array was dropped (reloaded on a restored context)
const listed = new WeakSet();
export const textureMemoryStats = {
  bitmapsReleased: 0, bitmapBytes: 0, dataReleased: 0, dataBytes: 0, reloaded: 0,
  compressedReleased: 0, compressedBytes: 0, compressedRefills: 0,
  dedupedImages: 0, dedupedSources: 0,
};

const hasBitmap = () => typeof ImageBitmap !== 'undefined';
const isBitmap = (x) => hasBitmap() && x instanceof ImageBitmap;

/** Fast 64-bit FNV-1a content fingerprint over raw encoded image bytes (lossless exact-match key). */
export function contentHashBytes(buf) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const len = u8.byteLength;
  let a = 0x811c9dc5 ^ len, b = 0x01000193 ^ (len * 2654435761);
  const n4 = len & ~3;
  const u32 = new Uint32Array(u8.buffer, u8.byteOffset, n4 >>> 2);
  for (let i = 0; i < u32.length; i++) {
    const x = u32[i];
    a = Math.imul(a ^ x, 0x01000193);
    b = Math.imul(b ^ ((x + 0x9e3779b9) | 0), 0x5bd1e995);
    b ^= b >>> 15;
  }
  for (let i = n4; i < len; i++) {
    a = Math.imul(a ^ u8[i], 0x01000193);
    b = Math.imul(b ^ (u8[i] + i), 0x5bd1e995);
  }
  // Include boundary bytes in key to make accidental collision astronomically impossible
  const h0 = len ? (u8[0] << 24) | (u8[len >> 1] << 16) | (u8[len - 1] << 8) | (u8[(len * 3) >> 2]) : 0;
  return `${len}:${(a >>> 0).toString(16)}:${(b >>> 0).toString(16)}:${(h0 >>> 0).toString(16)}`;
}

/** Decode an encoded Blob into an <img> without pinning a 32-bit RGBA ImageBitmap in renderer RAM. */
function blobToImage(blob) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    const u = URL.createObjectURL(blob);
    img.onload = () => { URL.revokeObjectURL(u); resolve(img); };
    img.onerror = (e) => { URL.revokeObjectURL(u); reject(e); };
    img.src = u;
  });
}

/**
 * GLB image loader: keeps images as encoded <img> elements (instead of pinning hundreds of uncompressed 32-bit RGBA
 * ImageBitmaps in Chrome renderer RAM simultaneously — which spiked M10 Operation Icarus past 1.6 GB before first frame)
 * and content-deduplicates byte-identical embedded GLB textures across LODs, buildings, vehicles and characters.
 */
export class EncodedBitmapLoader extends THREE.ImageBitmapLoader {
  load(url, onLoad, onProgress, onError) {
    if (url === undefined) url = '';
    if (this.path !== undefined) url = this.path + url;
    url = this.manager.resolveURL(url);
    const scope = this;
    scope.manager.itemStart(url);
    const init = { credentials: this.crossOrigin === 'anonymous' ? 'same-origin' : 'include', headers: this.requestHeader };
    const useImg = typeof Image !== 'undefined' && typeof URL?.createObjectURL === 'function';
    fetch(url, init)
      .then((res) => res.blob())
      .then(async (blob) => {
        if (useImg) {
          const buf = await blob.arrayBuffer();
          const key = contentHashBytes(buf);
          const cached = sharedImgByContent.get(key)?.deref();
          if (cached && cached.complete && cached.naturalWidth > 0) {
            textureMemoryStats.dedupedImages++;
            return cached;
          }
          const inflight = pendingImgByContent.get(key);
          if (inflight) {
            textureMemoryStats.dedupedImages++;
            return inflight;
          }
          const p = blobToImage(blob).then((img) => {
            contentKeyOf.set(img, key);
            sharedImgByContent.set(key, new WeakRef(img));
            if (!url.startsWith('blob:') && !url.startsWith('data:')) sharedImgByUrl.set(url, new WeakRef(img));
            return img;
          }).finally(() => { pendingImgByContent.delete(key); });
          pendingImgByContent.set(key, p);
          return p;
        }
        const bmp = await createImageBitmap(blob, Object.assign({}, scope.options, { colorSpaceConversion: 'none' }));
        encoded.set(bmp, blob);
        return bmp;
      })
      .then((img) => { onLoad?.(img); scope.manager.itemEnd(url); })
      .catch((e) => { onError?.(e); scope.manager.itemError(url); scope.manager.itemEnd(url); });
  }
}

/** Deduplicate a texture's THREE.Source against any live source with the exact same encoded image content. */
export function deduplicateTextureSource(tex) {
  if (!tex?.isTexture || tex.isCompressedTexture || !tex.source) return tex;
  const key = contentKeyOf.get(tex.source.data);
  if (!key) return tex;
  const existing = sharedSrcByContent.get(key)?.deref();
  if (existing && existing !== tex.source && existing.data) {
    tex.source = existing;
    textureMemoryStats.dedupedSources++;
  } else {
    sharedSrcByContent.set(key, new WeakRef(tex.source));
  }
  return tex;
}

/** After `texture`'s upload: swap its ImageBitmap for an <img> of the same bytes, then close the bitmap. */
function afterUpload(texture) {
  const src = texture.source, bmp = src?.data;
  if (!isBitmap(bmp) || swapping.has(src) || typeof Image === 'undefined') return;
  const blob = encoded.get(bmp);
  if (!blob) return;
  swapping.add(src);
  const img = new Image();
  img.decoding = 'async';
  const u = URL.createObjectURL(blob);
  const done = (ok) => {
    URL.revokeObjectURL(u);
    swapping.delete(src);
    // a newer image in the meantime (or a failed stand-in): keep whatever is there
    if (!ok || src.data !== bmp || img.naturalWidth !== bmp.width || img.naturalHeight !== bmp.height) return;
    src.data = img; // same version: nothing is uploaded again
    holding.delete(src);
    textureMemoryStats.bitmapsReleased++;
    textureMemoryStats.bitmapBytes += bmp.width * bmp.height * 4;
    encoded.delete(bmp);
    bmp.close();
  };
  img.onload = () => done(true);
  img.onerror = () => done(false);
  img.src = u;
}

/** Release `texture`'s decoded image after its first upload (idempotent; only images from EncodedBitmapLoader). */
export function watchTexture(texture) {
  if (!texture?.isTexture || watched.has(texture) || !encoded.has(texture.source?.data)) return texture;
  watched.add(texture);
  holding.add(texture.source);
  watchedBitmaps.add(new WeakRef(texture));
  const prev = texture.onUpdate;
  texture.onUpdate = function (t) { prev?.call(this, t); uploaded.add(t.source); afterUpload(t); };
  return texture;
}

/**
 * Swap a watched texture's decoded ImageBitmap for an encoded <img> stand-in without uploading it to the GPU.
 * Frees the uncompressed RGBA decode in RAM while keeping the original file bytes ready for Three.js's first upload.
 */
export function releaseBitmapToImg(texture) {
  if (!texture?.isTexture) return;
  afterUpload(texture);
}

/**
 * Release every still-decoded ImageBitmap not referenced by a visible object under `root` (hidden LOD1/LOD2, staged
 * ruins, off-scene templates, un-drawn variants): each becomes its encoded <img> stand-in so it holds ~5 % of the RAM
 * and occupies 0 GPU bytes until drawn. Visible objects keep their exact ImageBitmap until their first GPU upload
 * (when `afterUpload` closes it), guaranteeing bit-identical pixels.
 */
export function releaseIdleBitmaps(root = null) {
  let visibleSources = null;
  if (root) {
    visibleSources = new Set();
    const walk = (o) => {
      if (!o || o.visible === false) return;
      for (const m of o.material ? [].concat(o.material) : []) {
        for (const k of TEX_KEYS) { const t = m[k]; if (t?.isTexture && t.source) visibleSources.add(t.source); }
        if (m.uniforms) for (const u of Object.values(m.uniforms)) { const t = u?.value; if (t?.isTexture && t.source) visibleSources.add(t.source); }
      }
      if (o.children) for (let i = 0; i < o.children.length; i++) walk(o.children[i]);
    };
    walk(root);
  }
  let n = 0;
  for (const ref of [...watchedBitmaps]) {
    const t = ref.deref();
    if (!t || !isBitmap(t.source?.data)) { watchedBitmaps.delete(ref); continue; }
    if (visibleSources && visibleSources.has(t.source)) continue;
    afterUpload(t);
    n++;
  }
  return n;
}

/** Watch every texture of the materials under `root` (a loaded glTF scene). */
export function watchScene(root) {
  root?.traverse?.((o) => {
    for (const m of o.material ? [].concat(o.material) : []) for (const k in m) if (m[k]?.isTexture) watchTexture(m[k]);
  });
  return root;
}

/**
 * GLTFLoader plugin: `loader.register(keepEncodedImages)`. Decodes images with EncodedBitmapLoader (where the parser
 * would use an ImageBitmapLoader) and watches the textures of the parsed scenes.
 */
export function keepEncodedImages(parser) {
  const l = parser.textureLoader;
  if (l?.isImageBitmapLoader && !(l instanceof EncodedBitmapLoader) && typeof Blob !== 'undefined') {
    const e = new EncodedBitmapLoader(l.manager);
    e.setCrossOrigin(l.crossOrigin);
    e.setRequestHeader(l.requestHeader);
    e.setOptions(l.options);
    if (l.path !== undefined) e.setPath(l.path);
    parser.textureLoader = e;
  }
  // GPU compression (engine/gpu-compress.js): every texture the parser makes goes through loadTextureImage; it is
  // compressed there, before any material holds it, in the colour space its material slots give it
  const load = parser.loadTextureImage;
  if (typeof load === 'function' && !parser._ssCompress) {
    parser._ssCompress = true;
    parser.loadTextureImage = function (textureIndex, sourceIndex, loader) {
      return load.call(this, textureIndex, sourceIndex, loader).then((tex) => {
        deduplicateTextureSource(tex);
        const out = compressGltfTexture(parser, tex, textureIndex);
        noteHdTier(parser, tex, textureIndex); // (its colour space is set; its compression has not run yet)
        return out;
      });
    };
  }
  return {
    name: 'SHADOW_keep_encoded_images',
    afterRoot(result) {
      watchScene(result.scene);
      for (const s of result.scenes || []) if (s !== result.scene) watchScene(s);
      setTimeout(() => releaseGltfParser(parser), 0); // once the loader has handed the result over
    },
  };
}

/**
 * Drop what a glTF parser keeps of the parsed file once its scene exists: the GLB's binary chunk, the raw buffers /
 * views / accessors the meshes were built from (the meshes keep their own arrays) and its texture / image promises.
 * Libraries keep load results (`gltf.parser` with them) to clone characters and props from — without this, every
 * loaded GLB stayed in page memory (M1: ~16 MB). The parser itself, its JSON and associations stay usable.
 * @param {object} parser a GLTFParser after its parse
 */
export function releaseGltfParser(parser) {
  if (!parser) return;
  parser.cache?.removeAll?.();
  const bin = parser.extensions?.KHR_binary_glTF;
  if (bin) bin.body = null;
  parser.sourceCache = {};
  parser.textureCache = {};
}

/**
 * A texture whose glTF entry names an HD tier (`extras.hd`, relative to the GLB: tools/perf/char_tex_tiers.py) is
 * registered for its upgrade after the loading screen (engine/hd-textures.js).
 */
function noteHdTier(parser, tex, textureIndex) {
  const x = parser.json?.textures?.[textureIndex]?.extras;
  if (!x?.hd || !tex?.isTexture) return;
  let url = null;
  try { url = new URL(x.hd, new URL(parser.options?.path || '', typeof location !== 'undefined' ? location.href : undefined)).href; } catch { return; }
  registerHdTexture(tex, url, { size: Array.isArray(x.hdSize) ? x.hdSize : null });
}

/** glTF material slots sampled as sRGB colour (everything else is linear data: normals, ORM, masks…). */
const SRGB_SLOTS = new Set(['baseColorTexture', 'emissiveTexture', 'diffuseTexture', 'specularGlossinessTexture', 'specularColorTexture', 'sheenColorTexture']);

/** Colour space of each texture index of a glTF from the slots that use it ('mixed' when used both ways). */
export function gltfColorSpaces(json) {
  const out = new Map();
  const note = (info, slot) => {
    if (!info || typeof info.index !== 'number') return;
    const cs = SRGB_SLOTS.has(slot) ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    const prev = out.get(info.index);
    out.set(info.index, prev === undefined || prev === cs ? cs : 'mixed');
  };
  const walk = (o, depth) => {
    if (!o || typeof o !== 'object' || depth > 4) return;
    for (const [k, v] of Object.entries(o)) {
      if (k.endsWith('Texture') && v && typeof v.index === 'number') note(v, k);
      else if (v && typeof v === 'object') walk(v, depth + 1);
    }
  };
  for (const m of json?.materials || []) walk(m, 0);
  return out;
}

/** Compress a texture the glTF parser just made (its sampler set, its colour space from the material slots). */
function compressGltfTexture(parser, tex, textureIndex) {
  if (!tex?.isTexture || tex.isCompressedTexture) return tex;
  const spaces = (parser._ssSpaces ||= gltfColorSpaces(parser.json));
  const cs = spaces.get(textureIndex);
  // unreferenced, or sampled both as colour and as data: stays a plain texture — and its image stays open for it even
  // when a sibling texture of the same image goes compressed
  if (cs === undefined || cs === 'mixed') { keepImage(tex.source); return tex; }
  tex.colorSpace = cs; // assignTexture sets the same value later; the mip chain depends on it
  const img = tex.image;
  const blob = isBitmap(img) ? encoded.get(img) : null;
  const o = blob
    ? { reload: () => createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }) }
    : (typeof HTMLImageElement !== 'undefined' && img instanceof HTMLImageElement) ? { reload: () => Promise.resolve(img) } : {};
  return compressTexture(tex, o);
}

/**
 * Compress a texture from a TextureLoader / <img> (not yet drawn) in place; an upload without its released levels
 * (another sampler, a restored context) encodes them again from the same <img>.
 * @returns {Promise<THREE.Texture>}
 */
export function compressImageTexture(tex) {
  const img = tex?.image;
  const o = (typeof HTMLImageElement !== 'undefined' && img instanceof HTMLImageElement) ? { reload: () => Promise.resolve(img) } : {};
  return compressTexture(tex, o);
}

/**
 * TextureLoader.load() for material maps: the texture comes back at once (set its wrap / colour space / flipY / filters
 * now) and its image goes to the GPU compressed (engine/gpu-compress.js) — it stays un-uploaded (version 0) until then,
 * so no uncompressed copy is ever made. Without BC7 / ASTC it is a plain image texture, as before.
 * @param {string} url @param {(t: THREE.Texture) => void} [onLoad] @param {(e: unknown) => void} [onError]
 * @returns {THREE.Texture}
 */
export function loadCompressedTexture(url, onLoad, onError) {
  const t = new THREE.Texture(), base = t.source;
  let settle;
  trackTextureLoad(new Promise((ok) => { settle = ok; }));
  const finish = (img) => {
    // An HD upload can win the race with a slow first image.
    if (t.source !== base) { settle(); onLoad?.(t); return; }
    t.image = img;
    compressImageTexture(t).then(() => {
      if (!t.isCompressedTexture) t.needsUpdate = true;
      settle();
      onLoad?.(t);
    }, settle);
  };
  let absUrl = url;
  try { if (typeof location !== 'undefined') absUrl = new URL(url, location.href).href; } catch {}
  const cached = sharedImgByUrl.get(absUrl)?.deref();
  if (cached && cached.complete && cached.naturalWidth > 0) {
    textureMemoryStats.dedupedImages++;
    Promise.resolve().then(() => finish(cached));
    return t;
  }
  new THREE.ImageLoader().load(url, (img) => {
    if (absUrl && !absUrl.startsWith('blob:') && !absUrl.startsWith('data:')) sharedImgByUrl.set(absUrl, new WeakRef(img));
    finish(img);
  }, undefined, (e) => { settle(); if (onError) onError(e); else console.error('[texture-memory] load', url, e); });
  return t;
}

// ------------------------------------------------------------------ textures loading in the background

/**
 * Background texture loads (loadCompressedTexture, trackTextureLoad): a material holds the Texture at once, but until
 * its image is decoded and compressed (version 0) three draws it as an empty texture — the surface comes out dark.
 * A mission load waits for them before its loading screen closes (texturesLoaded): the first view never shows one.
 */
const loading = new Set();

/**
 * Count a background texture load until `done` settles (its texture can then be drawn: uploaded at its next use).
 * @template T @param {Promise<T>} done @returns {Promise<T>}
 */
export function trackTextureLoad(done) {
  loading.add(done);
  const drop = () => { loading.delete(done); };
  done.then(drop, drop);
  return done;
}

/** Background texture loads still running. */
export function texturesLoading() { return loading.size; }

/**
 * Resolve once every background texture load started so far — and any they start meanwhile — has settled, or after
 * `timeout` ms. Waits on promises only: the page stays responsive meanwhile.
 * @param {number} [timeout] @returns {Promise<boolean>} false: some still loading at the timeout
 */
export async function texturesLoaded(timeout = 20000) {
  const end = performance.now() + timeout;
  while (loading.size) {
    const left = end - performance.now();
    if (left <= 0) return false;
    let timer;
    await Promise.race([Promise.allSettled([...loading]), new Promise((ok) => { timer = setTimeout(ok, left); })]);
    clearTimeout(timer);
  }
  return true;
}

// ------------------------------------------------------------------ compressed textures (engine/gpu-compress.js)

const compressedInfo = new WeakMap(); // Source → { reload, waiting: Set<Texture>, refilling, listed }

COMPRESSED_HOOKS.track = (source, { reload, drop = false }) => {
  compressedInfo.set(source, { reload, drop, waiting: new Set(), refilling: null, listed: false });
  holding.add(source); // TextureWarmer uploads it early; its levels leave page memory after that upload
};

// A texture can take a new HD source while a sibling still needs this
// source's levels. Only samplers still bound to it can finish that upload.
function hasWaiters(source, info) {
  for (const w of info.waiting) if (w.source !== source) info.waiting.delete(w);
  return info.waiting.size > 0;
}

/**
 * After three uploaded a compressed texture: the first upload with its levels drops them (unless another texture of
 * the same image still waits for them, or they could not be made again); an upload without them (a sampler variant,
 * a restored context) encodes them again and uploads every texture that waited.
 */
COMPRESSED_HOOKS.upload = (t) => {
  const s = t.source, info = compressedInfo.get(s);
  if (!info) return;
  if (s.dataReady) {
    info.waiting.delete(t);
    if (hasWaiters(s, info) || (!info.reload && !info.drop)) return; // drop: nothing can make it again (a baked target)
    let bytes = 0;
    for (const m of t.mipmaps || []) { bytes += m.data?.byteLength || 0; m.data = null; }
    s.dataReady = false;
    holding.delete(s);
    textureMemoryStats.compressedReleased++;
    textureMemoryStats.compressedBytes += bytes;
    if (!info.listed) { info.listed = true; released.add(new WeakRef(t)); }
  } else {
    info.waiting.add(t);
    refillCompressed(t, info);
  }
};

const refills = new Set(); // compressed levels being made again

/** Resolves once no compressed texture is being encoded again (tests: a restored context has come back). */
export async function compressedRefillsIdle() {
  while (refills.size) await Promise.all([...refills]);
}

function refillCompressed(t, info) {
  if (info.refilling || !info.reload) return info.refilling || Promise.resolve();
  const { source, mipmaps } = t;
  info.refilling = Promise.resolve().then(info.reload).then((levels) => {
    if (!levels?.length || !hasWaiters(source, info)) return;
    mipmaps.forEach((m, i) => { m.data = levels[i]; });
    source.dataReady = true;
    for (const w of info.waiting) w.needsUpdate = true;
    textureMemoryStats.compressedRefills++;
  }).catch((err) => console.warn('[texture-memory] compressed reload failed', err)).finally(() => { info.refilling = null; refills.delete(p); });
  const p = info.refilling;
  refills.add(p);
  return p;
}

/**
 * Drop a data texture's pixel array after its first upload (it keeps its size; `source.dataReady = false`).
 * `reload()` → Promise<{data}> (e.g. the same decode again) refills it when a lost WebGL context is restored.
 */
export function releaseDataAfterUpload(texture, reload) {
  if (!texture?.isTexture) return texture;
  holding.add(texture.source);
  if (reload) reloadOf.set(texture, reload);
  const prev = texture.onUpdate;
  texture.onUpdate = function (t) {
    prev?.call(this, t);
    const s = t.source, d = s.data;
    // uploaded again without its array (disposed by a cache eviction while still drawn, or a lost context): three
    // allocated it empty — decode the array again and upload it (a moment of a blank texture instead of a lasting one)
    if (!s.dataReady && reload && !refilling.has(s)) { refill(t); return; }
    if (!d?.data || !s.dataReady) return;
    textureMemoryStats.dataReleased++;
    textureMemoryStats.dataBytes += d.data.byteLength;
    s.data = { width: d.width, height: d.height, depth: d.depth, data: null };
    s.dataReady = false;
    holding.delete(s);
    if (reload && !listed.has(t)) { listed.add(t); released.add(new WeakRef(t)); }
  };
  return texture;
}

/**
 * `to` took `from`'s image in place (engine/hd-textures.js: a layer array's full-size copy): its reload after a
 * restored context is now `from`'s (the same strip at that size).
 */
export function takeReload(to, from) {
  const r = reloadOf.get(from);
  if (r) reloadOf.set(to, r);
  if (to?.source) holding.add(to.source);
}

const refilling = new WeakSet(); // sources being decoded again

/** Decode a released data texture's array again and upload it. */
function refill(t) {
  const s = t.source, reload = reloadOf.get(t);
  if (!reload || refilling.has(s) || s.dataReady) return Promise.resolve();
  refilling.add(s);
  return Promise.resolve().then(reload).then((img) => {
    const data = img?.data ?? img?.image?.data;
    if (!data) return;
    s.data = { width: s.data.width, height: s.data.height, depth: s.data.depth, data };
    s.dataReady = true;
    t.needsUpdate = true; // texture + source version: uploads again, then releases again (the hook stays on it)
    textureMemoryStats.reloaded++;
  }).catch((err) => console.warn('[texture-memory] reload failed', err)).finally(() => refilling.delete(s));
}

/** A restored context lost every GPU copy: refill the released data textures (images re-upload by themselves). */
export async function reloadReleased() {
  const jobs = [];
  for (const ref of [...released]) {
    const t = ref.deref();
    if (!t) { released.delete(ref); continue; }
    const info = t.isCompressedTexture ? compressedInfo.get(t.source) : null;
    if (info) { if (!t.source.dataReady) { info.waiting.add(t); jobs.push(refillCompressed(t, info)); } continue; }
    jobs.push(refill(t));
  }
  await Promise.all(jobs);
}

/** Data textures currently released (alive). */
export function releasedDataTextures() {
  const out = [];
  for (const ref of released) { const t = ref.deref(); if (t) out.push(t); else released.delete(ref); }
  return out;
}

// ------------------------------------------------------------------ module-cached textures across missions

const UNLOAD_RELEASE = new Set();
/**
 * A texture a module keeps for the whole session (a procedural canvas, a shared water map): its GPU copy is freed when
 * a mission unloads (`releaseUnloadTextures`, Game.unloadMission) and comes back from the kept image on its next use —
 * so a map one mission drew does not stay on the GPU through every later mission. @returns {THREE.Texture} tex
 */
export function releaseGpuOnUnload(tex) {
  if (tex?.isTexture) UNLOAD_RELEASE.add(tex);
  return tex;
}

/** Free the GPU copies of the textures registered with releaseGpuOnUnload (their images stay). @returns {number} */
export function releaseUnloadTextures() {
  for (const t of UNLOAD_RELEASE) t.dispose();
  return UNLOAD_RELEASE.size;
}

/** Listen for a restored WebGL context on the renderer's canvas. @returns {() => void} uninstall */
export function installTextureMemory(renderer) {
  const el = renderer?.domElement;
  if (!el?.addEventListener) return () => {};
  const on = () => { reloadReleased(); };
  el.addEventListener('webglcontextrestored', on);
  return () => el.removeEventListener('webglcontextrestored', on);
}

const TEX_KEYS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'alphaMap', 'emissiveMap', 'bumpMap', 'displacementMap', 'lightMap', 'specularMap'];

/**
 * Uploads, a few per frame, the textures under a root whose page copy still waits for their first draw (objects off
 * screen, hidden parts): once on the GPU that copy goes, and the first pan onto them does not stall a frame on an
 * upload. Game queues the mission's scene when it has loaded (the briefing) and steps it every drawn frame.
 */
export class TextureWarmer {
  constructor(renderer) { this.renderer = renderer; this.queue = []; this.done = 0; }

  /** Queue every texture on visible objects under `root` still needing an upload (hidden LODs / wrecks stay off GPU). */
  add(root) {
    const seen = new Set(this.queue);
    const needs = (t) => t?.isTexture && !seen.has(t) && (holding.has(t.source) || (watched.has(t) && !uploaded.has(t.source)));
    const take = (t) => { if (needs(t)) { seen.add(t); this.queue.push(t); } };
    const walk = (o) => {
      if (!o || o.visible === false) return;
      for (const m of o.material ? [].concat(o.material) : []) {
        for (const k of TEX_KEYS) take(m[k]);
        for (const u of Object.values(m.uniforms || {})) take(u?.value);
      }
      if (o.children) for (let i = 0; i < o.children.length; i++) walk(o.children[i]);
    };
    walk(root);
    return this.queue.length;
  }

  clear() { this.queue.length = 0; }

  /** Upload queued textures for up to `budgetMs` (at least one). @returns {number} left */
  step(budgetMs = 3) {
    const r = this.renderer;
    if (!this.queue.length || !r?.initTexture) return this.queue.length;
    const t0 = performance.now();
    while (this.queue.length) {
      const t = this.queue.shift();
      if (!holding.has(t.source) && uploaded.has(t.source)) continue; // already uploaded (drawn, or a sibling clone was)
      try { r.initTexture(t); this.done++; } catch (e) { console.warn('[texture-memory] upload failed', e); }
      if (performance.now() - t0 >= budgetMs) break;
    }
    return this.queue.length;
  }
}
