/**
 * One Texture per external image across the building and vehicle libraries (perf/gpu-memory). Both draw shared
 * library maps from their GLBs (cast_iron, timber_grey, timber_creosote…); each kept its own Map, so a map a building
 * and a vehicle both used went to the GPU twice (~180 MB summed over the 22 missions on desktop high). The key is
 * everything the upload depends on: the final image URL (after the alias / tier rewrites), the glTF sampler's
 * parameters and the colour space the GLB's material slots give the map — the same key is the same GPU image.
 *
 * Lifetime: one session-cache entry per map (`libtex:<key>`, engine/scoped-assets.js), a dependency of every LOD
 * scene that uses it (`parser.shadowLibKeys`): freed once no kept mission draws a GLB that uses it.
 * @module art/lib-textures
 */
import { scoped, touch, textureBytes } from '../engine/scoped-assets.js';
import { gltfColorSpaces } from '../engine/texture-memory.js';
import { registerHdTexture } from '../engine/hd-textures.js';

const CACHE = new Map(); // key → Promise<Texture>
const PENDING_HD = new Set(); // cache keys currently at a smaller start tier waiting for their HD swap
const SHARED = new Set(); // the shared texture objects
const SHARED_SRC = new Set(); // …and their images (glTF clones of a shared texture draw the same GPU image)

/** The shared texture object itself (it has its own cache entry: a scene's disposal leaves it alone). */
export const isLibTexture = (t) => SHARED.has(t);
/** A shared texture or a clone of one (same GPU image: not counted in a scene's bytes). */
export const isLibImage = (t) => !!t && SHARED_SRC.has(t.source);

/** Image indices a glTF samples through a texture GLTFLoader clones (KHR_texture_transform, a uv set other than 0). */
export function gltfClonedImages(json) {
  const out = new Set();
  const walk = (o, depth) => {
    if (!o || typeof o !== 'object' || depth > 5) return;
    for (const [k, v] of Object.entries(o)) {
      if (k.endsWith('Texture') && v && typeof v.index === 'number') {
        if (v.extensions?.KHR_texture_transform || v.texCoord > 0) { const s = json.textures?.[v.index]?.source; if (s != null) out.add(s); }
      } else if (v && typeof v === 'object') walk(v, depth + 1);
    }
  };
  for (const m of json?.materials || []) walk(m, 0);
  return out;
}

/** Cache key of glTF texture `index` whose image resolves to `url`. */
export function libTextureKey(parser, index, url) {
  const json = parser.json, def = json.textures[index], s = (json.samplers || [])[def.sampler] || {};
  const cs = (parser._ssSpaces ||= gltfColorSpaces(json)).get(index) ?? '-';
  return `${url}|${s.magFilter ?? '-'},${s.minFilter ?? '-'},${s.wrapS ?? '-'},${s.wrapT ?? '-'}|${cs}`;
}

/**
 * The shared Texture for glTF texture `index` (loaded through this parser the first time anybody needs it); its cache
 * entry becomes a dependency of the parser's scene. For a GLTFLoader plugin's `loadTexture`.
 * Keyed by `cacheUrl` (the final full-resolution URL) so a building that starts at a smaller tier (`hdUrl`) and a
 * vehicle / building that asks for the full tier share one GPU texture instead of uploading two copies. A caller whose
 * GLB clones the texture (`cloned`: KHR_texture_transform / uv > 0) never shares an entry still waiting for its HD swap.
 * @returns {Promise<import('three').Texture>}
 */
export function sharedLibTexture(parser, index, url, { cacheUrl = url, hdUrl = null, cloned = false } = {}) {
  let key = libTextureKey(parser, index, cacheUrl);
  // A cloned consumer (KHR_texture_transform) must not clone a half-size start-tier texture while its HD swap is pending
  if (cloned && !hdUrl && PENDING_HD.has(key)) key = libTextureKey(parser, index, `${cacheUrl}#full`);
  const ck = 'libtex:' + key;
  let p = CACHE.get(key);
  if (!p) {
    p = parser.loadTextureImage(index, parser.json.textures[index].source, parser.textureLoader);
    CACHE.set(key, p);
    if (hdUrl) PENDING_HD.add(key);
    p.then((t) => {
      if (!t || CACHE.get(key) !== p) return;
      SHARED.add(t); SHARED_SRC.add(t.source);
      scoped(ck, t, { bytes: textureBytes(t), free: (tt) => {
        if (CACHE.get(key) === p) CACHE.delete(key);
        PENDING_HD.delete(key);
        SHARED.delete(tt); SHARED_SRC.delete(tt.source);
        tt.dispose();
      } });
      if (hdUrl) registerHdTexture(t, hdUrl, { onSwap: (tex, old) => { PENDING_HD.delete(key); libTextureSwapped(tex, old); } });
    }, () => { if (CACHE.get(key) === p) { CACHE.delete(key); PENDING_HD.delete(key); } });
  } else touch(ck);
  (parser.shadowLibKeys ||= new Set()).add(ck);
  return p;
}

/** A shared texture took a new image in place (engine/hd-textures.js: its full size after the loading screen). */
export function libTextureSwapped(tex, oldSource) {
  if (!SHARED.has(tex)) return;
  SHARED_SRC.delete(oldSource);
  SHARED_SRC.add(tex.source);
}

/** Shared textures currently cached (tests / tools). */
export const libTextureCount = () => CACHE.size;
