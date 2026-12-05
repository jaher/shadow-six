/**
 * The debug level select's thumbnails (debug/debug-mode.js): where a tile's picture comes from, when a live capture is
 * (re)taken, which stored captures are stale. Pure rules plus two small canvas helpers (nothing runs at import), so the
 * rules are unit-tested in node (tests/unit/debug-thumbs.test.mjs).
 *
 * A tile shows, in this order:
 *   1. the live capture of that level when it is stamped with the running build: IndexedDB 'shadowsix-ui' / 'thumbs'
 *      (ui/thumbs.js), key `dbg:<id>`, value { url: 'data:image/jpeg…', stamp: 'ids2:<build>', at };
 *   2. else the shipped thumbnail assets/ui/debug-thumbs/<id>.jpg, listed with its content hash in thumbs.json there
 *      (tools/ui/debug-thumbs.mjs retakes the whole set from the real game: run it when the art changes);
 *   3. else the theater colour and icon.
 * The shipped index and pictures are fetched only when the select opens.
 *
 * The stamp is `ids<IDS_VERSION>:<build>` (core/mission-ids.js IDS_VERSION: 2 since the renumbering of 2026-12-04).
 * build: the web build's commit (window.__SS_BUILD__.v, engine/deploy-check.js), so every deploy retakes; on the dev
 * server, which has no build stamp and draws whatever the tree holds after any edit, `dev-<random per page load>`: a
 * capture there counts for the page load that took it. A record without the current stamp is never shown and is
 * retaken on the next debug play of that level; the select's first opening deletes them. Every capture made before the
 * renumbering is one (a bare data URL, filed under the id its mission had then: tile M15 would have shown The End of
 * the Butcher), and is dropped, never moved: nothing in it says which ids it was filed under.
 *
 * A live capture is taken 2.5 s into a debug play (THUMB_DELAY_MS, real time; the frame right after a render, while the
 * drawing buffer is still the frame's) of a level whose stored capture is not this build's, when the play looks like
 * a normal start: no solution replay or video mode, no time of day / wind override, no extra commandos, no forced
 * vision cones, and the mission clock still under THUMB_MAX_CLOCK (not a loaded save, not a fast time scale).
 * @module debug/debug-thumbs
 */

import { IDS_VERSION } from '../core/mission-ids.js';
import { runningBuild } from '../engine/deploy-check.js';

/** IndexedDB key prefix of the live captures (ui/thumbs.js store, beside the save slots' `slot<i>`). */
export const THUMB_PREFIX = 'dbg:';
/** Capture size: 2× the 240×135 the tile was designed for (the tile is 72 px high and 150+ px wide, background cover). */
export const THUMB_W = 480;
export const THUMB_H = 270;
/** Real time from the mission's load to the live capture (the map has settled). */
export const THUMB_DELAY_MS = 2500;
/** A capture only while the mission clock (game seconds) is still this young: not a loaded save, not ×2 / ×4 time. */
export const THUMB_MAX_CLOCK = 4;
/** JPEG quality of a live capture (≈ 15–30 KB at 480×270). */
export const THUMB_QUALITY = 0.72;
/** The shipped set (tools/ui/debug-thumbs.mjs): <id>.jpg + thumbs.json { v, size, ids: { <id>: <sha1 prefix> } }. */
export const SHIPPED_DIR = 'assets/ui/debug-thumbs/';
export const SHIPPED_INDEX = `${SHIPPED_DIR}thumbs.json`;

const DEV_BUILD = `dev-${Math.random().toString(36).slice(2, 10)}`;
const SAFE_ID = /^[a-z0-9_-]+$/i;

/** IndexedDB key of a level's live capture. */
export const thumbKey = (id) => `${THUMB_PREFIX}${id}`;

/** The running build: the web build's commit, else this page load's dev id (the dev server has no build stamp). */
export function currentBuild(g = globalThis) {
  return runningBuild(g) || DEV_BUILD;
}

/** Stamp of a live capture made by `build` on today's mission ids. */
export function thumbStamp(build = currentBuild()) {
  return `ids${IDS_VERSION}:${build}`;
}

/** The stored value of a live capture. */
export function thumbRecord(url, stamp, at = Date.now()) {
  return { url, stamp, at };
}

/** Is `rec` a live capture of this build (a JPEG / PNG data URL carrying `stamp`)? A bare data URL never is. */
export function isFresh(rec, stamp) {
  return !!rec && typeof rec === 'object' && typeof stamp === 'string' && rec.stamp === stamp
    && typeof rec.url === 'string' && /^data:image\/(jpeg|png|webp);/.test(rec.url);
}

/** Does a debug play of the level with stored capture `rec` retake it? */
export function needsCapture(rec, stamp) {
  return !isFresh(rec, stamp);
}

/** URL of the shipped thumbnail of `id` in the shipped `index` (its content hash busts the HTTP cache), or null. */
export function shippedUrl(index, id) {
  const h = index && typeof index.ids === 'object' && index.ids ? index.ids[id] : null;
  if (typeof id !== 'string' || !SAFE_ID.test(id) || typeof h !== 'string' || !/^[0-9a-f]{6,40}$/.test(h)) return null;
  return `${SHIPPED_DIR}${id}.jpg?h=${h}`;
}

/**
 * The picture of a tile: this build's live capture, else the shipped thumbnail, else none (colour + icon).
 * @returns {{kind: 'live'|'shipped'|'none', url: string|null}}
 */
export function tileSource(rec, stamp, index, id) {
  if (isFresh(rec, stamp)) return { kind: 'live', url: rec.url };
  const url = shippedUrl(index, id);
  return url ? { kind: 'shipped', url } : { kind: 'none', url: null };
}

/** Should the store's entry `key` → `value` go (a `dbg:` record without the current stamp)? */
export function isStaleEntry(key, value, stamp) {
  return typeof key === 'string' && key.startsWith(THUMB_PREFIX) && !isFresh(value, stamp);
}

/** Keys of `entries` ([key, value] pairs) that are stale `dbg:` records. */
export function staleKeys(entries, stamp) {
  const out = [];
  for (const [k, v] of entries || []) if (isStaleEntry(k, v, stamp)) out.push(k);
  return out;
}

/** Do the debug options leave the start looking as authored (the capture then stands for the level)? */
export function lookNeutral(o) {
  return !!o && !o.allCommandos && !o.cones && (o.timeOfDay ?? 'mission') === 'mission' && (o.weather ?? 'mission') === 'mission';
}

/** Source rectangle [x, y, w, h] of the centred `w`:`h` crop of a W×H frame. */
export function cropRect(W, H, w = THUMB_W, h = THUMB_H) {
  const s = Math.min(W / w, H / h);
  return [(W - w * s) / 2, (H - h * s) / 2, w * s, h * s];
}

/**
 * The centred 16:9 crop of `src` (the game canvas, right after a render) drawn into a new w×h canvas, or null.
 * One drawImage (a GPU copy on an accelerated 2D canvas): no WebGL program, no readback here.
 */
export function grabFrame(src, w = THUMB_W, h = THUMB_H, doc = globalThis.document) {
  if (!src?.width || !src?.height || !doc?.createElement) return null;
  const c = doc.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const [sx, sy, sw, sh] = cropRect(src.width, src.height, w, h);
  ctx.drawImage(src, sx, sy, sw, sh, 0, 0, w, h);
  return c;
}

/**
 * JPEG data URL of `canvas`, encoded off the frame (toBlob: the browser snapshots the canvas now and encodes it in
 * idle time; the data URL is read asynchronously). Resolves null on any failure.
 */
export function encodeThumb(canvas, quality = THUMB_QUALITY) {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => {
        if (!blob) return resolve(null);
        const r = new FileReader();
        r.onload = () => resolve(typeof r.result === 'string' ? r.result : null);
        r.onerror = () => resolve(null);
        r.readAsDataURL(blob);
      }, 'image/jpeg', quality);
    } catch {
      resolve(null);
    }
  });
}

/** The shipped index (thumbs.json), or null when it cannot be read (the tiles then keep colour + icon). */
export async function fetchShippedIndex(fetchFn = globalThis.fetch) {
  try {
    const res = await fetchFn(SHIPPED_INDEX);
    if (!res?.ok) return null;
    const j = await res.json();
    return j && typeof j.ids === 'object' && j.ids ? j : null;
  } catch {
    return null;
  }
}
