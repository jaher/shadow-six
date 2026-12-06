/**
 * Debug level select thumbnails (src/debug/debug-thumbs.js; user 2026-12-05: "Screenshots in debug session should be
 * reassigned [and] retake[n]", then "retake the screenshots for each mission except the Paris burning one"): a tile
 * shows the shipped assets/ui/debug-thumbs/<id>.jpg (a curated showcase shot), else this build's live capture (the
 * fallback for a level without a shipped picture), else its colour; a level the shipped set covers is never captured
 * live; a capture without this build's stamp (every one from before the 2026-12-04 renumbering: a bare data URL under
 * the id its mission had then) is never shown, is deleted and is retaken; every level the select lists has a shipped
 * thumbnail of the right size, hash and weight, retaken by tools/ui/debug-thumbs.mjs from the views in
 * tools/ui/debug-thumbs-views.json (M15's picture is kept as it is).
 */
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { test, assert } from './lib.mjs';
import {
  THUMB_PREFIX, THUMB_W, THUMB_H, SHIPPED_DIR, SHIPPED_INDEX, thumbKey, currentBuild, thumbStamp, thumbRecord, isFresh,
  needsCapture, shippedUrl, tileSource, isStaleEntry, staleKeys, lookNeutral, cropRect, fetchShippedIndex,
} from '../../src/debug/debug-thumbs.js';
import { IDS_VERSION, RENUMBERED } from '../../src/core/mission-ids.js';
import { putThumb, getThumb, delThumb, dropThumbs, listThumbs } from '../../src/ui/thumbs.js';
import { DEFAULT_OPTIONS, groupMissions } from '../../src/debug/debug-options.js';
import { MISSIONS } from '../../src/missions/index.js';

const ROOT = new URL('../../', import.meta.url);
const JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ';
const S = thumbStamp('c39eae69aa');
const INDEX = { v: 1, ids: { m15: '0123456789', m16: 'abcdef0123' } };

test('debug thumbs: the stamp is the mission-ids version + the running build (a dev page load is its own build)', () => {
  assert.equal(IDS_VERSION, 2);
  assert.equal(thumbStamp('c39eae69aa'), 'ids2:c39eae69aa');
  assert.equal(currentBuild({ __SS_BUILD__: { v: 'c39eae69aa' } }), 'c39eae69aa', 'web build: its commit stamp');
  const dev = currentBuild({});
  assert.match(dev, /^dev-[a-z0-9]+$/, 'dev server: no build stamp');
  assert.equal(currentBuild({}), dev, 'the same for the whole page load');
  assert.notEqual(thumbStamp(dev), thumbStamp('c39eae69aa'));
  assert.equal(thumbKey('m15'), 'dbg:m15');
  assert.ok(thumbKey('e01').startsWith(THUMB_PREFIX));
});

test('debug thumbs: only a data URL carrying this build\'s stamp is fresh; anything else is retaken', () => {
  const rec = thumbRecord(JPEG, S, 1);
  assert.deepEqual(rec, { url: JPEG, stamp: S, at: 1 });
  assert.equal(isFresh(rec, S), true);
  assert.equal(needsCapture(rec, S), false);
  const stale = [
    [JPEG, 'a pre-renumbering capture: a bare data URL'],
    [thumbRecord(JPEG, 'ids2:0000000000'), 'another build'],
    [thumbRecord(JPEG, 'ids1:c39eae69aa'), 'the old ids'],
    [thumbRecord(JPEG, undefined), 'no stamp'],
    [thumbRecord('assets/x.jpg', S), 'not a data URL'],
    [thumbRecord('data:text/html;base64,AAAA', S), 'not an image'],
    [null, 'none'], [undefined, 'none'], [{}, 'empty'],
  ];
  for (const [r, why] of stale) {
    assert.equal(isFresh(r, S), false, why);
    assert.equal(needsCapture(r, S), true, why);
  }
  assert.equal(isFresh(rec, null), false, 'no current stamp: nothing is fresh');
});

test('debug thumbs: tile source order — the shipped thumbnail, else this build\'s capture, else colour + icon', () => {
  const live = thumbRecord(JPEG, S);
  assert.deepEqual(tileSource(live, S, INDEX, 'm15'), { kind: 'shipped', url: `${SHIPPED_DIR}m15.jpg?h=0123456789` },
    'the curated picture wins over a capture of this very build');
  assert.deepEqual(tileSource(live, S, INDEX, 'e01'), { kind: 'live', url: JPEG }, 'no shipped one: the live capture');
  assert.deepEqual(tileSource(live, S, null, 'm15'), { kind: 'live', url: JPEG }, 'index unreadable: the live capture');
  assert.deepEqual(tileSource(thumbRecord(JPEG, 'ids2:old'), S, INDEX, 'm15'), { kind: 'shipped', url: `${SHIPPED_DIR}m15.jpg?h=0123456789` });
  assert.deepEqual(tileSource(JPEG, S, INDEX, 'm16'), { kind: 'shipped', url: `${SHIPPED_DIR}m16.jpg?h=abcdef0123` }, 'a legacy capture is never shown');
  assert.deepEqual(tileSource(null, S, INDEX, 'm16'), { kind: 'shipped', url: `${SHIPPED_DIR}m16.jpg?h=abcdef0123` });
  assert.deepEqual(tileSource(JPEG, S, INDEX, 'e01'), { kind: 'none', url: null }, 'no shipped one, a stale capture: colour + icon');
  assert.deepEqual(tileSource(thumbRecord(JPEG, 'ids2:old'), S, INDEX, 'e01'), { kind: 'none', url: null }, 'another build');
  assert.deepEqual(tileSource(null, S, null, 'm15'), { kind: 'none', url: null }, 'index unreadable, no capture');
});

test('debug thumbs: a level the shipped set covers is never captured live; one without is, once per build', () => {
  assert.equal(needsCapture(null, S, INDEX, 'm15'), false, 'shipped: no capture');
  assert.equal(needsCapture(JPEG, S, INDEX, 'm16'), false, 'shipped: a stale record is not retaken either');
  assert.equal(needsCapture(null, S, INDEX, 'e01'), true, 'not shipped: captured');
  assert.equal(needsCapture(thumbRecord(JPEG, 'ids2:old'), S, INDEX, 'e01'), true, 'not shipped, another build: retaken');
  assert.equal(needsCapture(thumbRecord(JPEG, S), S, INDEX, 'e01'), false, 'not shipped, this build\'s: kept');
  assert.equal(needsCapture(null, S, null, 'm15'), true, 'index unreadable: captured (the tile falls back to it)');
  assert.equal(needsCapture(null, S), true, 'no index, no id: the stamp alone decides');
});

test('debug thumbs: the pre-renumbering captures never show under today\'s ids', () => {
  // a browser that played every BEL level before 2026-12-04 holds dbg:m15 = The End of the Butcher, dbg:m21 = Paris …
  const index = { ids: Object.fromEntries(MISSIONS.map((m) => [m.id, 'feedfacecafe'])) };
  for (const oldId of Object.keys(RENUMBERED)) {
    const src = tileSource(`data:image/jpeg;base64,${oldId}`, S, index, oldId);
    assert.equal(src.kind, 'shipped', oldId);
    assert.equal(src.url, `${SHIPPED_DIR}${oldId}.jpg?h=feedfacecafe`);
  }
  assert.deepEqual(staleKeys(Object.keys(RENUMBERED).map((k) => [thumbKey(k), `data:image/jpeg;base64,${k}`]), S).sort(), Object.keys(RENUMBERED).map(thumbKey).sort());
});

test('debug thumbs: shipped URLs carry the content hash; odd ids / hashes give none', () => {
  assert.equal(shippedUrl(INDEX, 'm15'), 'assets/ui/debug-thumbs/m15.jpg?h=0123456789');
  assert.equal(shippedUrl(INDEX, 'm17'), null, 'not listed');
  assert.equal(shippedUrl({ ids: { '../x': 'abcdef' } }, '../x'), null);
  assert.equal(shippedUrl({ ids: { m01: 'not-a-hash' } }, 'm01'), null);
  assert.equal(shippedUrl({ ids: { m01: 12345678 } }, 'm01'), null);
  assert.equal(shippedUrl(null, 'm01'), null);
  assert.equal(shippedUrl({}, 'm01'), null);
});

test('debug thumbs: the sweep drops stale dbg: records and ones the shipped set covers (save-slot thumbnails untouched)', async () => {
  const fresh = thumbRecord(JPEG, S);
  assert.equal(isStaleEntry('dbg:m15', JPEG, S), true);
  assert.equal(isStaleEntry('dbg:m15', fresh, S), false, 'no index: a capture of this build stays');
  assert.equal(isStaleEntry('dbg:m15', fresh, S, INDEX), true, 'shipped: never shown, so dropped');
  assert.equal(isStaleEntry('dbg:e01', fresh, S, INDEX), false, 'not shipped: this build\'s capture stays');
  assert.equal(isStaleEntry('slot0', JPEG, S), false, 'not a debug thumbnail');
  assert.equal(isStaleEntry('slot0', fresh, S, { ids: { slot0: 'abcdef0123' } }), false, 'not a debug thumbnail');
  assert.deepEqual(staleKeys([['dbg:m15', JPEG], ['dbg:m16', thumbRecord(JPEG, 'ids2:old')], ['dbg:m17', fresh], ['slot3', JPEG]], S), ['dbg:m15', 'dbg:m16']);
  assert.deepEqual(staleKeys([['dbg:m15', fresh], ['dbg:e01', fresh], ['dbg:e02', JPEG]], S, INDEX), ['dbg:m15', 'dbg:e02']);
  // ui/thumbs.js without IndexedDB (node): the in-memory store, same rules
  const keys = ['dbg:m15', 'dbg:m16', 'dbg:m17', 'dbg:e01', 'slot9'];
  try {
    await putThumb('dbg:m15', JPEG);
    await putThumb('dbg:m16', thumbRecord(JPEG, 'ids2:old'));
    await putThumb('dbg:m17', fresh);
    await putThumb('dbg:e01', fresh);
    await putThumb('slot9', JPEG);
    const gone = await dropThumbs(THUMB_PREFIX, (v, k) => isStaleEntry(k, v, S, { ids: { m17: 'abcdef0123' } }));
    assert.deepEqual(gone.sort(), ['dbg:m15', 'dbg:m16', 'dbg:m17']);
    assert.deepEqual((await listThumbs(THUMB_PREFIX)).map(([k]) => k), ['dbg:e01']);
    assert.equal(await getThumb('dbg:m15'), null);
    assert.equal(await getThumb('slot9'), JPEG, 'the save slot keeps its thumbnail');
    assert.deepEqual(await getThumb('dbg:e01'), fresh);
  } finally {
    for (const k of keys) await delThumb(k);
  }
});

test('debug thumbs: a capture only when the options leave the start as authored', () => {
  assert.equal(lookNeutral(DEFAULT_OPTIONS), true);
  assert.equal(lookNeutral({ ...DEFAULT_OPTIONS, invulnerable: true, noDetect: true, freeCamera: true, infoHud: false, timeScale: 2 }), true,
    'inspection toggles do not change the picture (a fast time scale is caught by the mission clock)');
  for (const o of [{ allCommandos: true }, { cones: true }, { timeOfDay: 'dusk' }, { weather: 'snow' }]) {
    assert.equal(lookNeutral({ ...DEFAULT_OPTIONS, ...o }), false, JSON.stringify(o));
  }
  assert.equal(lookNeutral(null), false);
});

test('debug thumbs: the capture is the centred 16:9 crop', () => {
  assert.equal(THUMB_W / THUMB_H, 16 / 9);
  assert.deepEqual(cropRect(1920, 1080), [0, 0, 1920, 1080]);
  assert.deepEqual(cropRect(1920, 1200), [0, 60, 1920, 1080]);
  assert.deepEqual(cropRect(2560, 1080), [320, 0, 1920, 1080]);
});

test('debug thumbs: the shipped index is read once the select asks; unreadable means none', async () => {
  const urls = [];
  const ok = (body) => async (u) => { urls.push(u); return { ok: true, json: async () => body }; };
  assert.deepEqual(await fetchShippedIndex(ok(INDEX)), INDEX);
  assert.deepEqual(urls, [SHIPPED_INDEX]);
  assert.equal(await fetchShippedIndex(async () => ({ ok: false, status: 404 })), null);
  assert.equal(await fetchShippedIndex(async () => { throw new Error('offline'); }), null);
  assert.equal(await fetchShippedIndex(ok({ v: 1 })), null);
  assert.equal(await fetchShippedIndex(async () => ({ ok: true, json: async () => { throw new SyntaxError('x'); } })), null);
});

/** [width, height] of a baseline / progressive JPEG (its SOF marker). */
function jpegSize(b) {
  assert.equal(b.readUInt16BE(0), 0xffd8, 'JPEG SOI');
  for (let i = 2; i + 9 < b.length;) {
    if (b[i] !== 0xff) { i++; continue; }
    const m = b[i + 1];
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
    i += 2 + b.readUInt16BE(i + 2);
  }
  return null;
}

test('debug thumbs: every level the select lists has a shipped thumbnail (480×270 JPEG, ≤ 25 KB, hash in thumbs.json)', () => {
  const dir = new URL(SHIPPED_DIR, ROOT);
  const index = JSON.parse(readFileSync(new URL(SHIPPED_INDEX, ROOT), 'utf8'));
  assert.deepEqual(index.size, [THUMB_W, THUMB_H]);
  const listed = groupMissions(MISSIONS).flatMap((g) => g.missions.map((m) => m.id));
  assert.ok(listed.length >= 31, `${listed.length} levels`);
  let total = 0;
  for (const id of listed) {
    assert.ok(index.ids[id], `${id}: no shipped thumbnail (run: node tools/ui/debug-thumbs.mjs ${id}, commit the jpg + thumbs.json)`);
    const f = new URL(`${id}.jpg`, dir);
    assert.ok(existsSync(f), `${id}.jpg missing`);
    const b = readFileSync(f);
    assert.equal(createHash('sha1').update(b).digest('hex').slice(0, 10), index.ids[id], `${id}: thumbs.json hash is not the file's (rerun the tool)`);
    assert.deepEqual(jpegSize(b), [THUMB_W, THUMB_H], `${id} size`);
    assert.ok(b.length <= 25 * 1024, `${id}.jpg ${(b.length / 1024).toFixed(1)} KB > 25 KB`);
    assert.equal(shippedUrl(index, id), `${SHIPPED_DIR}${id}.jpg?h=${index.ids[id]}`);
    total += statSync(f).size;
  }
  assert.deepEqual(Object.keys(index.ids).filter((id) => !listed.includes(id)), [], 'thumbs.json lists no level the select does not');
  const files = readdirSync(dir).filter((f) => f.endsWith('.jpg')).map((f) => f.slice(0, -4));
  assert.deepEqual(files.filter((id) => !listed.includes(id)), [], 'no orphan jpg');
  assert.ok(total < 1e6, `the set stays small: ${(total / 1024).toFixed(0)} KB`);
});

test('debug thumbs: every level has its showcase view stored (tools/ui/debug-thumbs-views.json); M15 Paris Burning is kept', () => {
  const views = JSON.parse(readFileSync(new URL('tools/ui/debug-thumbs-views.json', ROOT), 'utf8'));
  const index = JSON.parse(readFileSync(new URL(SHIPPED_INDEX, ROOT), 'utf8'));
  const listed = groupMissions(MISSIONS).flatMap((g) => g.missions.map((m) => m.id));
  const size = Object.fromEntries(MISSIONS.map((m) => [m.id, m.size]));
  for (const id of listed) {
    const v = views[id];
    assert.ok(v && typeof v === 'object', `${id}: no view (the tool would shoot its start view)`);
    assert.ok(typeof v.notes === 'string' && v.notes.length > 10, `${id}: say what the view shows`);
    if (v.keep) continue;
    for (const k of ['x', 'z', 'yaw', 'zoom']) assert.ok(Number.isFinite(v[k]), `${id}.${k}`);
    assert.ok(v.zoom >= 0.5 && v.zoom <= 2, `${id}: zoom ${v.zoom} (the player's 0.5–2)`);
    assert.ok(v.x >= 0 && v.z >= 0 && v.x <= size[id][0] && v.z <= size[id][1], `${id}: the subject (${v.x}, ${v.z}) is on the map`);
    if (v.delay != null) assert.ok(v.delay >= 2.5 && v.delay <= 60, `${id}: delay ${v.delay} s`);
  }
  assert.deepEqual(Object.keys(views).filter((k) => !k.startsWith('_') && !listed.includes(k)), [], 'no view of a level the select does not list');
  // user 2026-12-05: "retake the screenshots for each mission except the Paris burning one": its picture stays this one
  assert.equal(views.m15.keep, true, 'M15 is never retaken');
  assert.equal(index.ids.m15, '92460603df', 'M15\'s shipped picture is the one the user kept');
  assert.equal(index.taken.m15, '581899c1f');
});
