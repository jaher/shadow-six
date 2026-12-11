#!/usr/bin/env node
/**
 * Snow maps draw the released library GLBs exactly as master drew them (art/snow-winding.js; the snow look is frozen:
 * user 2026-11-12 "Every time you change something about snow you mess up"). Every file that carries snow records
 * (src/art/snow-winding-files.js) is loaded as the game loads it (three's GLTFLoader, the meshopt decoder):
 *   on a snow map  — master's primitives rebuilt (restoreSnowWinding), the gameplay record registered: its print
 *                    (tools/art/snow-winding-print.mjs: index, attribute buffers, bounds, gameplay index — byte for byte)
 *                    must equal master's file's (tests/unit/fixtures/snow-winding-master.json);
 *   on any other map — the fixes drawn: its print must differ (the negative control).
 *
 *   node tools/art/snow-winding-check.mjs [files…]              check (exit 1 on any difference)
 *   node tools/art/snow-winding-check.mjs --write --master <ref> master's prints from the files at <git ref>
 */
import { register } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
register(pathToFileURL(join(ROOT, 'tests/unit/resolve-hooks.mjs')).href);
const { SNOW_WINDING_FILES } = await import(pathToFileURL(join(ROOT, 'src/art/snow-winding-files.js')).href);
const { loadAsGame, scenePrint } = await import(pathToFileURL(join(ROOT, 'tools/art/snow-winding-print.mjs')).href);
const { readGlb } = await import(pathToFileURL(join(ROOT, 'tools/glb-io.mjs')).href);

const argv = process.argv.slice(2);
const opt = (k) => { const i = argv.indexOf(`--${k}`); return i < 0 ? null : argv[i + 1]; };
const FIX = join(ROOT, 'tests/unit/fixtures/snow-winding-master.json');
const files = argv.filter((a, i) => !a.startsWith('--') && argv[i - 1] !== '--master');
const list = files.length ? files.map((f) => f.replace(/^assets\/models\//, '')) : [...SNOW_WINDING_FILES];

if (argv.includes('--write')) {
  const ref = opt('master');
  if (!ref) throw new Error('--write needs --master <git ref>');
  const out = { about: `prints of master's files (${ref}) as the game loads them: tools/art/snow-winding-check.mjs, tools/art/snow-winding-print.mjs`, files: {} };
  for (const rel of [...SNOW_WINDING_FILES].sort()) {
    const g = spawnSync('git', ['show', `${ref}:assets/models/${rel}`], { cwd: ROOT, maxBuffer: 1 << 30 });
    if (g.status !== 0) throw new Error(`${rel}: not at ${ref}`);
    const b = readGlb(g.stdout);
    const { gltf } = await loadAsGame(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
    out.files[rel] = scenePrint(gltf.scene);
  }
  writeFileSync(FIX, JSON.stringify(out, null, 0).replace(/\],"/g, '],\n"') + '\n');
  console.log(`${FIX}: ${Object.keys(out.files).length} files`);
  process.exit(0);
}

const want = JSON.parse(readFileSync(FIX, 'utf8')).files;
let bad = 0, meshes = 0, restored = 0, differ = 0;
for (const rel of list) {
  const path = join(ROOT, 'assets/models', rel);
  if (!want[rel]) { console.log(`MISSING ${rel}: no master print (run --write)`); bad++; continue; }
  const snow = await loadAsGame(path, { snow: true }), plain = await loadAsGame(path);
  const a = scenePrint(snow.gltf.scene), p = scenePrint(plain.gltf.scene), m = want[rel];
  meshes += m.length; restored += snow.restored;
  const diff = a.map((h, i) => (h !== m[i] ? i : -1)).filter((i) => i >= 0);
  const nd = p.filter((h, i) => h !== m[i]).length;
  differ += nd;
  if (a.length !== m.length || diff.length) { bad++; console.log(`DIFF ${rel}: ${diff.length} of ${m.length} meshes differ from master on a snow map (${diff.slice(0, 8).join(',')})`); }
  else if (!nd) { bad++; console.log(`SAME ${rel}: the other maps draw master's file too (no fix shipped?)`); }
}
console.log(`${list.length} files, ${meshes} meshes: on a snow map ${bad ? `${bad} files DIFFER` : 'every mesh = master byte for byte'} (${restored} primitives rebuilt); elsewhere ${differ} meshes draw the fixes`);
process.exit(bad ? 1 : 0);
