/**
 * The debug level select's thumbnails (debug/debug-mode.js): where a tile's picture comes from, when a live capture is
 * (re)taken, which stored captures are stale. Pure rules plus two small canvas helpers (nothing runs at import), so the
 * rules are unit-tested in node (tests/unit/debug-thumbs.test.mjs).
 *
 * A tile shows, in this order:
 *   1. the shipped thumbnail assets/ui/debug-thumbs/<id>.jpg, listed with its content hash in thumbs.json there: a
 *      curated showcase shot of the level's landmark or objective (tools/ui/debug-thumbs.mjs retakes the set from the
 *      real game, each level from the view stored for it in tools/ui/debug-thumbs-views.json);
 *   2. else the live capture of that level when it is stamped with the running build: IndexedDB 'shadowsix-ui' /
 *      'thumbs' (ui/thumbs.js), key `dbg:<id>`, value { url: 'data:image/jpeg…', stamp: 'ids2:<build>', at } — the
 *      fallback for a level that has no shipped picture (a dev / test map, a level added since the last retake);
 *   3. else the theater colour and icon.
 * The shipped index (thumbs.json, ~1.5 KB) is fetched once a page needs it: when the select opens, or when a debug play
 * asks whether its level needs a live capture; the pictures only when the select opens.
 *
 * The stamp is `ids<IDS_VERSION>:<build>` (core/mission-ids.js IDS_VERSION: 2 since the renumbering of 2026-12-04).
 * build: the web build's commit (window.__SS_BUILD__.v, engine/deploy-check.js), so every deploy retakes; on the dev
 * server, which has no build stamp and draws whatever the tree holds after any edit, `dev-<random per page load>`: a
 * capture there counts for the page load that took it. A record without the current stamp is never shown and is
 * retaken on the next debug play of that level; a record of a level the shipped set covers is never shown either. The
 * select's first opening deletes both kinds. Every capture made before the renumbering is stale (a bare data URL, filed
 * under the id its mission had then: tile M15 would have shown The End of the Butcher), and is dropped, never moved:
 * nothing in it says which ids it was filed under.
 *
 * A live capture is taken 2.5 s into a debug play (THUMB_DELAY_MS, real time; the frame right after a render, while the
 * drawing buffer is still the frame's) of a level with no shipped thumbnail whose stored capture is not this build's,
 * when the play looks like a normal start: no solution replay or video mode, no time of day / wind override, no extra
 * commandos, no forced vision cones, and the mission clock still under THUMB_MAX_CLOCK (not a loaded save, not a fast
 * time scale).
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

/**
 * Does a debug play of level `id` (stored capture `rec`) take a live capture? Not when the shipped `index` has a
 * picture of it (that one is shown), nor when `rec` is already this build's.
 */
export function needsCapture(rec, stamp, index = null, id = null) {
  return !shippedUrl(index, id) && !isFresh(rec, stamp);
}

/** URL of the shipped thumbnail of `id` in the shipped `index` (its content hash busts the HTTP cache), or null. */
export function shippedUrl(index, id) {
  const h = index && typeof index.ids === 'object' && index.ids ? index.ids[id] : null;
  if (typeof id !== 'string' || !SAFE_ID.test(id) || typeof h !== 'string' || !/^[0-9a-f]{6,40}$/.test(h)) return null;
  return `${SHIPPED_DIR}${id}.jpg?h=${h}`;
}

/**
 * The picture of a tile: the shipped thumbnail (the curated showcase shot), else this build's live capture, else none
 * (colour + icon).
 * @returns {{kind: 'live'|'shipped'|'none', url: string|null}}
 */
export function tileSource(rec, stamp, index, id) {
  const url = shippedUrl(index, id);
  if (url) return { kind: 'shipped', url };
  if (isFresh(rec, stamp)) return { kind: 'live', url: rec.url };
  return { kind: 'none', url: null };
}

/**
 * Should the store's entry `key` → `value` go? A `dbg:` record without the current stamp, or one of a level the shipped
 * `index` covers (never shown). Without an index (unreadable) only the first kind.
 */
export function isStaleEntry(key, value, stamp, index = null) {
  return typeof key === 'string' && key.startsWith(THUMB_PREFIX)
    && (!isFresh(value, stamp) || !!shippedUrl(index, key.slice(THUMB_PREFIX.length)));
}

/** Keys of `entries` ([key, value] pairs) that are stale `dbg:` records (see isStaleEntry). */
export function staleKeys(entries, stamp, index = null) {
  const out = [];
  for (const [k, v] of entries || []) if (isStaleEntry(k, v, stamp, index)) out.push(k);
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

/** The shipped index (thumbs.json), or null when it cannot be read (the tiles then show live captures, or colour + icon). */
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
