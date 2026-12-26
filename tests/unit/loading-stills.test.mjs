/**
 * Per-operation illustrations (tools/ui/dispatch.mjs) and the theatre fallbacks.
 * Verify the container as well as the dimensions. An unfinalised RIFF can have
 * the expected dimensions yet silently fall back to the theatre still in Chrome.
 */
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { test, assert } from './lib.mjs';
import { MISSIONS } from '../../src/missions/index.js';
import { missionIntel } from '../../src/ui/mission-intel.js';
import { operationSketch } from '../../src/ui/operation-sketch.js';
import { LOADING_STILLS, STILL_THEATERS, loadingPhotos, theaterStillURL } from '../../src/ui/menu-model.js';

const ROOT = new URL('../../', import.meta.url);
/** WebP canvas size from the VP8 / VP8L / VP8X header. */
function webpSize(file) {
  const b = readFileSync(file);
  assert.equal(b.toString('ascii', 0, 4), 'RIFF');
  assert.equal(b.readUInt32LE(4) + 8, b.length, file.pathname);
  assert.equal(b.toString('ascii', 8, 12), 'WEBP');
  const kind = b.toString('ascii', 12, 16);
  if (kind === 'VP8X') return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
  if (kind === 'VP8L') { const v = b.readUInt32LE(21); return [1 + (v & 0x3fff), 1 + ((v >> 14) & 0x3fff)]; }
  return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff]; // VP8 (lossy)
}

test('loading stills: both campaigns and both training maps, unique 1260×1000 WebP ≤ 160 KiB', () => {
  const images = new Set();
  assert.equal(LOADING_STILLS.size, MISSIONS.length);
  for (const def of MISSIONS) {
    assert.ok(LOADING_STILLS.has(def.id), `${def.id} listed`);
    const url = loadingPhotos(def.id, def.theater)[0];
    assert.equal(url, `assets/ui/loading/${def.id}.webp`);
    const file = new URL(url, ROOT);
    images.add(createHash('sha256').update(readFileSync(file)).digest('hex'));
    assert.deepEqual(webpSize(file), [1260, 1000], `${def.id} size`);
    assert.ok(statSync(file).size <= 160 * 1024, `${def.id} ${(statSync(file).size / 1024).toFixed(0)} KB`);
  }
  assert.equal(images.size, MISSIONS.length);
});

test('loading stills: the chain falls back to the theatre still; no request for a mission without one', () => {
  assert.deepEqual(loadingPhotos('m03', 'snow'), ['assets/ui/loading/m03.webp', 'assets/ui/diorama/snow.webp']);
  assert.deepEqual(loadingPhotos('b00', 'temperate'), ['assets/ui/loading/b00.webp', 'assets/ui/diorama/temperate.webp']);
  assert.deepEqual(loadingPhotos('missing', 'snow'), ['assets/ui/diorama/snow.webp']);
  assert.deepEqual(loadingPhotos(null, 'night'), ['assets/ui/diorama/temperate.webp'], 'unknown theatre → temperate');
  for (const th of ['snow', 'temperate', 'desert', 'coast']) assert.ok(STILL_THEATERS.includes(th), th);
  for (const def of MISSIONS) assert.ok(STILL_THEATERS.includes(def.theater), `${def.id}: ${def.theater} has a backdrop still`);
});

test('dispatches: brief, orders and valid landmarks at the notebook scale, including mixed points', () => {
  for (const def of MISSIONS) {
    const { text, orders, marks } = missionIntel(def);
    assert.ok(text && orders.length && marks.length, def.id);
    const [w, d] = def.size;
    const rings = [];
    const ctx = new Proxy({}, {
      get: (o, k) => o[k] ?? ((...args) => {
        if (k === 'ellipse' && o.strokeStyle === '#982b19') rings.push(args.slice(0, 2));
        for (const v of args) if (typeof v === 'number') assert.ok(Number.isFinite(v), def.id + ' ' + k);
      }),
    });
    const canvas = { getContext: () => ctx };
    operationSketch(canvas, def, marks);
    const scale = 416 / Math.max(w, d);
    assert.equal(canvas.width, Math.round(w * scale) + 52);
    assert.equal(canvas.height, Math.round(d * scale) + 52);
    assert.deepEqual(rings, marks.map(pt => {
      assert.ok(pt && pt.x >= 0 && pt.x <= w && pt.z >= 0 && pt.z <= d, def.id);
      return [pt.x * scale, pt.z * scale];
    }));
  }
  assert.deepEqual(missionIntel(null), { text: '', orders: [], marks: [] });
});

test('loading stills: every theatre backdrop still exists, 1920×1080, ≤ 240 KB', () => {
  for (const th of STILL_THEATERS) {
    const file = new URL(theaterStillURL(th), ROOT);
    assert.deepEqual(webpSize(file), [1920, 1080], `${th} size`);
    assert.ok(statSync(file).size <= 240 * 1024, `${th} ${(statSync(file).size / 1024).toFixed(0)} KB`);
  }
});
