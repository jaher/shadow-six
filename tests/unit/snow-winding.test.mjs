/**
 * Snow maps draw the released library GLBs exactly as master drew them (art/snow-winding.js; faces audit lane 3 round 3;
 * the snow look is frozen — user 2026-11-12 "Every time you change something about snow you mess up"): a sample of the
 * files with snow records, loaded as the game loads them on a snow map, prints byte for byte as master's file did
 * (tests/unit/fixtures/snow-winding-master.json, tools/art/snow-winding-check.mjs — which checks every file); loaded as
 * any other map does they draw the fixes (the negative control), and a record with one turned normal, one flip or the
 * bounds left out no longer rebuilds master. The libraries key a released file's template by the map's look.
 */
import { test, assert } from './lib.mjs';
import { readFileSync } from 'node:fs';
import { SNOW_WINDING_FILES } from '../../src/art/snow-winding-files.js';
import { SNOW_WINDING_MAPS, SNOW_RECORD, setWindingMap, windingKey, snowWindingFile } from '../../src/art/snow-winding.js';
import { loadAsGame, scenePrint, parseGlb } from '../../tools/art/snow-winding-print.mjs';
import { readGlb } from '../../tools/glb-io.mjs';

const MASTER = JSON.parse(readFileSync(new URL('./fixtures/snow-winding-master.json', import.meta.url), 'utf8')).files;
const asset = (rel) => new URL(`../../assets/models/${rel}`, import.meta.url);
const FILES = [...SNOW_WINDING_FILES].sort();
// the sample: the one file whose fix widened the bounds, files with turned handedness and records of master's own
// gameplay record, and every 9th file of the list
const SAMPLE = [...new Set(['vehicles/rail/railgun_k5_grey.glb', 'buildings/europe/church_village_b.glb', 'buildings/europe/house_halftimber_c_lod1.glb',
  'vehicles/cars_moto/r75_sidecar_grey_lod2.glb', ...FILES.filter((_, i) => i % 9 === 0)])];

test('snow-winding: every released file has master\'s prints, the maps are the snow guard\'s', () => {
  assert.ok(FILES.length >= 100, `files with snow records (${FILES.length})`);
  assert.deepEqual(Object.keys(MASTER).sort(), FILES, 'a master print per released file');
  const snow = JSON.parse(readFileSync(new URL('../../tools/art/glb-winding-snow.json', import.meta.url), 'utf8'));
  assert.deepEqual([...SNOW_WINDING_MAPS].sort(), [...snow.maps].sort(), 'the maps the tool held the snow look on');
  for (const f of SAMPLE) assert.ok(SNOW_WINDING_FILES.has(f), `${f} listed`);
});

test('snow-winding: on a snow map a released file loads as master\'s, byte for byte; elsewhere it draws the fixes', async () => {
  let meshes = 0, rebuilt = 0, fixed = 0;
  for (const rel of SAMPLE) {
    const snow = await loadAsGame(asset(rel), { snow: true }), plain = await loadAsGame(asset(rel));
    const a = scenePrint(snow.gltf.scene), p = scenePrint(plain.gltf.scene), m = MASTER[rel];
    assert.ok(snow.restored > 0, `${rel}: primitives rebuilt`);
    assert.deepEqual(a, m, `${rel}: every mesh as master's`);
    const nd = p.filter((h, i) => h !== m[i]).length;
    assert.ok(nd > 0, `${rel}: the other maps draw the fixes (negative control)`);
    meshes += m.length; rebuilt += snow.restored; fixed += nd;
  }
  assert.ok(rebuilt >= SAMPLE.length && fixed >= SAMPLE.length, `${SAMPLE.length} files, ${meshes} meshes, ${rebuilt} rebuilt`);
});

test('snow-winding: a record short of one turned normal, one flip or master\'s bounds does not rebuild master', async () => {
  const rel = 'vehicles/rail/railgun_k5_grey.glb', plain = readGlb(asset(rel));
  const jl = plain.readUInt32LE(12), json = JSON.parse(plain.subarray(20, 20 + jl).toString('utf8'));
  /** the file with one snow record changed by `edit` (the JSON chunk rewritten, the binary chunk as it is) */
  const withRecord = (edit) => {
    const J = JSON.parse(JSON.stringify(json));
    const p = J.meshes.flatMap((m) => m.primitives).find((q) => q.extras?.[SNOW_RECORD] && edit(q.extras[SNOW_RECORD], true));
    assert.ok(p, 'a record to break');
    edit(p.extras[SNOW_RECORD], false);
    let js = Buffer.from(JSON.stringify(J));
    if (js.length % 4) js = Buffer.concat([js, Buffer.alloc(4 - (js.length % 4), 0x20)]);
    const head = Buffer.from(plain.subarray(0, 20)), rest = plain.subarray(20 + jl);
    head.writeUInt32LE(js.length, 12); head.writeUInt32LE(20 + js.length + rest.length, 8);
    const b = Buffer.concat([head, js, rest]);
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
  };
  const good = scenePrint((await loadAsGame(asset(rel), { snow: true })).gltf.scene);
  assert.deepEqual(good, MASTER[rel], 'the shipped record rebuilds master');
  for (const [what, edit] of [
    ['a turned normal left out', (r, probe) => (probe ? r.nrm?.length > 0 : r.nrm.pop())],
    ['a flip left out', (r, probe) => (probe ? r.flip?.length > 0 : (r.flip = r.flip.slice(2)))],
    ['master\'s bounds left out', (r, probe) => (probe ? !!r.min : delete r.min)],
  ]) {
    const g = await parseGlb(withRecord(edit));
    const { restoreSnowWinding } = await import('../../src/art/snow-winding.js');
    const { registerAuthoredWinding } = await import('../../src/art/gameplay-winding.js');
    restoreSnowWinding(g); registerAuthoredWinding(g);
    assert.notDeepEqual(scenePrint(g.scene), MASTER[rel], `${what}: no longer master's`);
  }
});

test('snow-winding: a released file\'s template is keyed by the map\'s look', () => {
  const rel = FILES[0];
  try {
    setWindingMap('m01');
    assert.equal(windingKey(rel), '@snow', 'a snow map: a template of its own');
    assert.ok(snowWindingFile(rel), 'rebuilt as master\'s');
    assert.equal(windingKey('buildings/desert/house_flat_white_c.glb'), '', 'a file without records: one template');
    for (const id of ['m15', 'm08', 'e04', 'b00']) {
      setWindingMap(id);
      assert.equal(windingKey(rel), '', `${id}: the fixed file`);
      assert.ok(!snowWindingFile(rel), `${id}: drawn with its fixes`);
    }
  } finally { setWindingMap(null); }
});
