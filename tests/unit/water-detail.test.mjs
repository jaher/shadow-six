import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { test, assert } from './lib.mjs';
import { readPng } from './read-png.mjs';

const base = new URL('../../docs/materials/', import.meta.url);
const tile = new URL('../../assets/water/foam2.png', import.meta.url);

test('water detail keeps the original foam thresholds and packs the ice scan without another GPU map', () => {
  const original = readPng(new URL('foam-base.png', base)), field = readPng(tile);
  assert.deepEqual([field.w, field.h, field.bpp], [512, 512, 4]);
  assert.deepEqual([original.w, original.h, original.bpp], [512, 512, 3]);
  const delta = new Int32Array(256), alpha = new Set();
  for (let i = 0; i < field.w * field.h; i++) {
    delta[field.data[4*i]]++;
    delta[original.data[3*i]]--;
    if (field.data[4*i+1] !== original.data[3*i+1]) assert.fail('Coarse wake mask changed at ' + i);
    alpha.add(field.data[4*i+3]);
  }
  assert.deepEqual(delta, new Int32Array(256));
  assert.ok(Math.min(...alpha) >= 128 && alpha.size >= 124);
  for (const name of ['river-foam', 'river-ice']) {
    const record = JSON.parse(readFileSync(new URL('sources/' + name + '.json', base)));
    const input = readFileSync(new URL('sources/' + record.file, base));
    assert.equal(input.length, record.bytes);
    assert.equal(createHash('sha256').update(input).digest('hex'), record.sha256);
  }
});

test('foam, wind, turbulence and frost cross the wrap without a single bright line', () => {
  const { data, w, h, bpp } = readPng(tile);
  for (const step of [1, w]) for (let c = 0; c < bpp; c++) {
    let edge = 0, all = 0;
    for (let i = 0; i < w*h; i++) {
      const boundary = step === 1 ? i % w === 0 : i < w;
      const prev = i - step + (boundary ? step * (step === 1 ? w : h) : 0);
      const d = Math.abs(data[i*bpp+c] - data[prev*bpp+c]);
      all += d;
      if (boundary) edge += d;
    }
    const ratio = edge * (step === 1 ? w : h) / all;
    assert.ok(ratio <= 1.35, `wrap ${step} channel ${c} jumps ${ratio}× step`);
  }
});
