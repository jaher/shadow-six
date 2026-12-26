#!/usr/bin/env node
/**
 * Repack the 31 dispatch illustrations. FFMPEG may point to an alternative
 * build with libwebp. See docs/materials/README.md for source provenance.
 * node tools/ui/dispatch.mjs [--out=/tmp/dispatch] [m03 m11 ...]
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LOADING_STILLS } from '../../src/ui/menu-model.js';

const source = fileURLToPath(new URL('../../docs/materials/dispatch/', import.meta.url));
const args = process.argv.slice(2);
const out = args.find(s => s.startsWith('--out='))?.slice(6)
  || fileURLToPath(new URL('../../assets/ui/loading/', import.meta.url));
const ids = args.filter(s => !s.startsWith('--out='));
const maxBytes = 160 * 1024;

function encode(path, quality, sigma) {
  const resize = 'scale=1260:1000:force_original_aspect_ratio=increase:flags=bicubic,crop=1260:1000';
  // Highly detailed foliage can force WebP into conspicuous macroblocking.
  // Attenuate only the finest grain before dropping below quality 65.
  const filter = sigma ? resize + ',gblur=sigma=' + sigma + ':steps=3' : resize;
  const { error, status, stdout, stderr } = spawnSync(process.env.FFMPEG || 'ffmpeg', [
    '-v', 'error', '-i', path, '-frames:v', '1', '-filter_threads', '1',
    '-vf', filter,
    '-pix_fmt', 'yuv420p', '-c:v', 'libwebp', '-compression_level', '6',
    '-quality', String(quality), '-f', 'image2pipe', 'pipe:1',
  ], { maxBuffer: 4 * 1024 * 1024 });
  if (error) throw error;
  if (status || stdout.toString('ascii', 8, 12) !== 'WEBP') throw Error(path + ' ' + stderr);
  // image2pipe carries libwebp's complete RIFF. The webp muxer needs a seekable file.
  if (stdout.toString('ascii', 0, 4) !== 'RIFF' || stdout.readUInt32LE(4) !== stdout.length - 8) {
    throw Error('Incomplete WebP ' + path);
  }
  return stdout;
}

mkdirSync(out, { recursive: true });
for (const id of ids.length ? ids : LOADING_STILLS) {
  if (!LOADING_STILLS.has(id)) throw Error('Unknown mission ' + id);
  const meta = JSON.parse(readFileSync(join(source, id + '.json'), 'utf8'));
  const path = join(source, id + '.webp');
  if (createHash('sha256').update(readFileSync(path)).digest('hex') !== meta.master.sha256) {
    throw Error('Master digest mismatch ' + id);
  }
  let quality = 85;
  let file = encode(path, quality);
  while (file.length > maxBytes && quality > 65) file = encode(path, quality -= 4);
  for (const sigma of [.3, .45, .6, .75, .88]) {
    if (file.length <= maxBytes) break;
    file = encode(path, quality, sigma);
  }
  if (file.length > maxBytes) throw Error(id + ' exceeds 160 KiB');
  console.log(id, file.length, quality);
  writeFileSync(join(out, id + '.webp'), file);
}
