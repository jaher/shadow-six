#!/usr/bin/env node
/**
 * Winding repair of the shipped library GLBs (faces audit stage 2, lane 3: user "look at scenery from multiple angles
 * and check there are no missing surfaces or we see triangles from the back and see through objects"). The kit's
 * mirrored shutter / door leaves (tools/blender/kit/blender/kit_arch.py _place_leaf, fixed there too), library parts
 * (parapet copings, roof sheets, girders, hatches, gables) and vehicle parts (wagon end walls, conning towers, rims)
 * that were exported inside-out: their triangles turned the right way round, nothing else touched
 * (tools/art/glb-winding-core.mjs: what is inverted, how it is fixed, how the file is verified).
 *
 *   node tools/art/glb-winding.mjs --scan [paths…] [--report out.json] [--jobs N]   what would change (default: assets/models)
 *   node tools/art/glb-winding.mjs --fix [paths…] [--report out.json] [--jobs N]    fix in place (plain GLB written, then
 *                                                                                   gzip-wrapped by tools/perf/glb_gzip.mjs)
 *   node tools/art/glb-winding.mjs --check [paths…]                                 exit 1 when a file would still change
 *   node tools/art/glb-winding.mjs --record --authored <git ref> [paths…]           (re)write the authored winding's record
 *       (glTF extras of every changed primitive: what gameplay measures, src/art/gameplay-winding.js) against the
 *       authored files at <ref>; --fix keeps it (a file fixed before needs --authored too)
 *   node tools/art/glb-winding.mjs --image <file.glb> <out.png> [pitch:yaw …]      review: as is | flipped marked | fixed
 *
 * TWINS: a sheet the game shows from both sides (a brace, a rail a LOD reduced to one triangle, a skirt's edge) gets a
 * reversed twin where tools/art/glb-winding-twins.json names its asset and material (the faces audit saw it from behind
 * in a mission): the analysis's triangles seen from behind and their neighbours.
 * HELD (never changed, listed in the report): the snow assets (*_snow) and any file with a snow material — the winter
 * vehicles' snow_soft layers among them — (the snow look is
 * frozen: user 2026-11-12 "Every time you change something about snow you mess up"), Paris (assets/models/buildings/
 * paris: its own art pass) and the bombed shells (house_bombed_*: the cloth / ruin lane). `--hold <regex>` adds to it.
 * GUARDS (glb-winding-core.mjs analyse → guardChanges; a patch is held whole, the report's `guarded`): in an asset a
 * snow map draws (tools/art/glb-winding-snow.json: m01-m07, e03, e06, e07, measured by loading them) no roof part is
 * changed and nothing else is turned or twinned to face UP — the props' snow is drawn by normal (art/terrain.js
 * coverPropsWithSnow) and a roof part that faced away and was never drawn shows on the snow roof (e06
 * house_halftimber_c's loose roof tile); and no face is
 * turned or twinned into one plane with a same-facing face of ANOTHER material it overlaps (user 2026-12-05 "No two
 * coplanar surfaces with different texture") — but in the assets the load parts on every map (SEPARATED below).
 * LODs are analysed on their own (each file decides from its own geometry).
 */
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve, dirname, relative, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { spawnSync } from 'node:child_process';
import { deflateSync } from 'node:zlib';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const HOLD = /(^|\/)buildings\/paris\/|(^|\/)house_bombed|_snow(_lod\d)?\.glb$/;
const SNOW_MAT = /snow/i;
/** The faces the game shows from both sides (the faces audit found them seen from behind): asset → materials. */
const TWINS_JSON = JSON.parse(readFileSync(join(ROOT, 'tools/art/glb-winding-twins.json'), 'utf8'));
const TWINS = new Map(TWINS_JSON.twins.map((t) => [t.asset, new Set(t.mats)]));
/** Assets analysed at ≤ 3 cm a pixel (thin parts the default 640 px view of a big asset loses). */
const FINE = new Set(TWINS_JSON.fine || []);
/** Assets drawn on a snow map (tools/art/glb-winding-snow.json): nothing in them is turned to face up. */
const SNOW = JSON.parse(readFileSync(join(ROOT, 'tools/art/glb-winding-snow.json'), 'utf8'));
const SNOW_B = new Set(SNOW.buildings), SNOW_V = new Set(SNOW.vehicles);
const onSnowMap = (rel) => { const n = basename(rel, '.glb').replace(/_lod\d$/, ''); return /(^|\/)vehicles\//.test(rel) ? SNOW_V.has(n) : SNOW_B.has(n); };

/**
 * Assets whose coplanar faces the load sets apart on every map (art/building-fixups.js NUDGE_ASSETS, NUDGE_BAKED,
 * COPLANAR_SPLIT; art/vehicle-library.js NUDGE_MODELS): a face turned flush with another material there is parted at
 * load (the nudge plans are baked again after a fix), so the coplanar guard leaves them out. (Read from the sources:
 * the workers have no import map for 'three'.)
 */
const SEPARATED = (() => {
  const src = (f) => readFileSync(join(ROOT, f), 'utf8').replace(/\/\/[^\n]*/g, '');
  const bf = src('src/art/building-fixups.js'), names = new Set();
  for (const k of ['NUDGE_ASSETS', 'NUDGE_BAKED']) {
    const m = new RegExp(`export const ${k} = new Set\\(\\[([\\s\\S]*?)\\]\\);`).exec(bf);
    if (!m) throw new Error(`building-fixups.js: no ${k}`);
    for (const x of m[1].matchAll(/'([a-z0-9_]+)'/g)) names.add(x[1]);
  }
  const cs = /export const COPLANAR_SPLIT = new Map\(\[([\s\S]*?)\]\);/.exec(bf);
  if (!cs) throw new Error('building-fixups.js: no COPLANAR_SPLIT');
  for (const x of cs[1].matchAll(/\[\s*'([a-z0-9_]+)'\s*,/g)) names.add(x[1]);
  const vm = /const NUDGE_MODELS = (\/.*\/);/.exec(src('src/art/vehicle-library.js'));
  if (!vm) throw new Error('vehicle-library.js: no NUDGE_MODELS');
  const vrx = new RegExp(vm[1].slice(1, -1));
  return (rel) => { const n = basename(rel, '.glb').replace(/_lod\d$/, ''); return /(^|\/)vehicles\//.test(rel) ? vrx.test(n) : names.has(n); };
})();

/** The ground the rasteriser puts under an asset: a building stands at grade (3 cm under y = 0: a floor laid at grade still shows), a bridge or vehicle on its lowest point. */
const groundOpts = (rel) => ({ ...(/(^|\/)buildings\//.test(rel) ? { groundY: -0.03 } : {}), fine: FINE.has(basename(rel, '.glb').replace(/_lod\d$/, '')), noUp: onSnowMap(rel), coplanarGuard: !SEPARATED(rel) });

function listGlbs(paths) {
  const out = [];
  const walk = (p) => {
    const st = statSync(p);
    if (st.isDirectory()) { for (const f of readdirSync(p).sort()) walk(join(p, f)); } else if (p.endsWith('.glb')) out.push(p);
  };
  for (const p of paths) walk(resolve(p));
  return out;
}

async function work(file, mode, extraHold, authored) {
  const W = await import('./glb-winding-core.mjs');
  const { readGlb } = await import('../glb-io.mjs');
  await W.ready;
  const rel = relative(ROOT, file);
  const plain = readGlb(file);
  const doc = new W.Doc(plain);
  const snowMats = (doc.json.materials || []).map((m) => m.name || '').filter((n) => SNOW_MAT.test(n));
  const heldWhy = HOLD.test(rel) ? (/paris/.test(rel) ? 'paris' : /house_bombed/.test(rel) ? 'bombed' : 'snow asset') : snowMats.length ? `snow material (${snowMats.slice(0, 2).join(', ')})` : extraHold && new RegExp(extraHold).test(rel) ? 'hold' : '';
  const r = W.analyse(doc, groundOpts(rel));
  let tris = 0, ctris = 0;
  for (const s of r.flips.values()) tris += s.size;
  for (const s of r.closes.values()) ctris += s.size;
  const rows = r.report.flatMap((p) => p.rows.map((x) => ({ prim: p.prim, mat: p.mat, ...x })));
  const res = {
    file: rel, held: heldWhy || null, tris, ctris, prims: r.flips.size,
    closeMats: [...new Set(rows.filter((x) => x.verdict === 'close').map((x) => x.mat))],
    flipPatches: rows.filter((x) => x.verdict === 'flip').length,
    closed: rows.filter((x) => x.verdict === 'flip' && x.kind === 'closed').length,
    open: rows.filter((x) => x.verdict === 'flip' && x.kind !== 'closed').length,
    backBefore: rows.filter((x) => x.verdict === 'flip').reduce((s, x) => s + x.bNow, 0),
    backAfter: rows.filter((x) => x.verdict === 'flip').reduce((s, x) => s + x.bAfter, 0),
    mats: [...new Set(rows.filter((x) => x.verdict === 'flip').map((x) => x.mat))],
    keep: rows.filter((x) => /^keep/.test(x.verdict)).map((x) => `${x.mat} ${x.verdict} ${x.kind} n${x.n} f${x.fNow} b${x.bNow}`),
    guarded: (r.held || []).reduce((a, h) => { a[h.why] = (a[h.why] || 0) + h.tris; return a; }, {}),
    reports: rows.filter((x) => /^report/.test(x.verdict)).map((x) => `${x.mat} ${x.verdict} ${x.kind} tris${x.tris} f${x.fNow} b${x.bNow}`).slice(0, 12),
  };
  // twins only where the game shows the other side (tools/art/glb-winding-twins.json: asset → materials, any LOD)
  const want = TWINS.get(basename(rel, '.glb').replace(/_lod\d$/, ''));
  const closes = new Map();
  if (want) for (const [k, set] of r.closes) { const pr = r.prims.find((q) => `${q.mesh}:${q.prim}` === k); if (pr && want.has(pr.matName)) closes.set(k, set); }
  res.twins = [...closes.values()].reduce((s, x) => s + x.size, 0);
  const hasRecord = (doc.json.meshes || []).some((m) => m.primitives.some((q) => q.extras?.[W.RECORD]));
  if (mode === 'record' && !heldWhy) {
    // the authored winding gameplay measures (src/art/gameplay-winding.js), against the authored file in git
    const g = spawnSync('git', ['show', `${authored}:${rel}`], { cwd: ROOT, maxBuffer: 1 << 30 });
    if (g.status !== 0) { res.record = 'no authored file'; return res; }
    const master = new W.Doc(readGlb(g.stdout));
    if (Buffer.compare(readGlb(g.stdout), plain) === 0) { res.record = 'unchanged'; return res; }
    const out = W.writeRecords(master, doc);
    res.record = `${out.n} primitives`;
    const d2 = new W.Doc(out.glb);
    const diff = W.diffDocs(doc, d2);
    if (diff.other.length || diff.swapped || diff.negN) throw new Error(`${rel}: the record changed more than the JSON`);
    if (Buffer.compare(out.glb, plain)) { writeFileSync(file, out.glb); res.written = true; }
    return res;
  }
  if (mode === 'fix' && (tris || closes.size) && !heldWhy) {
    // (a file fixed before carries the authored winding's record: it is refreshed against the authored file)
    if (hasRecord && !authored) throw new Error(`${rel}: fixed before — pass --authored <git ref of the authored assets> to refresh its gameplay record`);
    const out = W.applyFixes(doc, r.flips, closes);
    const d2 = new W.Doc(out.glb);
    const diff = W.diffDocs(doc, d2, closes, out.dups);
    res.applied = out.stats; res.diff = { swapped: diff.swapped, rotated: diff.rotated, negN: diff.negN, negW: diff.negW, twins: diff.twins, other: diff.other.length };
    if (diff.other.length || diff.swapped !== out.stats.tris || diff.twins !== out.stats.closedTris) throw new Error(`${rel}: verify failed ${JSON.stringify(diff).slice(0, 400)}`);
    const again = W.analyse(d2, groundOpts(rel));
    let left = 0; for (const s of again.flips.values()) left += s.size;
    res.left = left;
    const g = hasRecord ? spawnSync('git', ['show', `${authored}:${rel}`], { cwd: ROOT, maxBuffer: 1 << 30 }) : null;
    const rec = W.writeRecords(hasRecord ? new W.Doc(readGlb(g.stdout)) : doc, d2);
    res.bytes = [plain.length, rec.glb.length];
    writeFileSync(file, rec.glb);
    res.written = true;
  }
  return res;
}

if (!isMainThread) {
  parentPort.on('message', async ({ file, mode, hold, authored }) => {
    try { parentPort.postMessage({ ok: true, res: await work(file, mode, hold, authored) }); } catch (e) { parentPort.postMessage({ ok: false, file, err: String(e?.stack || e).slice(0, 800) }); }
  });
} else {
  const argv = process.argv.slice(2);
  const flag = (k) => argv.includes(`--${k}`);
  const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i < 0 ? d : argv[i + 1]; };
  if (flag('image')) {
    const i = argv.indexOf('--image');
    const [f, out, ...rest] = argv.slice(i + 1);
    const vs = rest.filter((a, k) => !a.startsWith('--') && !['--size', '--center', '--radius'].includes(rest[k - 1]));
    const center = opt('center', null)?.split(',').map(Number), radius = opt('radius', null) != null ? +opt('radius') : undefined;
    const W = await import('./glb-winding-core.mjs');
    const { readGlb } = await import('../glb-io.mjs');
    await W.ready;
    const doc = new W.Doc(readGlb(f));
    const rel0 = relative(ROOT, resolve(f)), r = W.analyse(doc, groundOpts(rel0));
    const want = TWINS.get(basename(rel0, '.glb').replace(/_lod\d$/, ''));
    for (const k of [...r.closes.keys()]) { const pr = r.prims.find((q) => `${q.mesh}:${q.prim}` === k); if (!want || !pr || !want.has(pr.matName)) r.closes.delete(k); }
    const views = (vs.length ? vs : ['40:15', '40:195']).map((s) => s.split(':').map(Number));
    const S = +opt('size', 420), cols = 3, img = new Uint8Array(S * cols * S * views.length * 3);
    views.forEach(([pitch, yaw], row) => [{}, { mark: true }, { after: true }].forEach((m, c) => {
      const im = W.reviewImage(doc, { pitch, yaw, flips: r.flips, closes: r.closes, res: S, center, radius, ...m });
      for (let y = 0; y < S; y++) img.set(im.rgb.subarray(y * S * 3, (y + 1) * S * 3), ((row * S + y) * S * cols + c * S) * 3);
    }));
    writeFileSync(out, png(S * cols, S * views.length, img));
    console.log(`${out}: ${[...r.flips.values()].reduce((s, x) => s + x.size, 0)} triangles flipped, ${[...r.closes.values()].reduce((s, x) => s + x.size, 0)} twinned`);
    process.exit(0);
  }
  const mode = flag('fix') ? 'fix' : flag('check') ? 'check' : flag('record') ? 'record' : 'scan';
  const paths = argv.filter((a, i) => !a.startsWith('--') && !['--report', '--jobs', '--hold', '--authored'].includes(argv[i - 1]));
  const files = listGlbs(paths.length ? paths : [join(ROOT, 'assets/models')]);
  const jobs = Math.max(1, Math.min(+opt('jobs', Math.max(1, Math.floor(availableParallelism() / 3))), files.length));
  const hold = opt('hold', null);
  const results = [], errors = [];
  let next = 0, done = 0;
  await new Promise((resolveAll) => {
    let live = 0;
    const spawn = () => {
      const w = new Worker(fileURLToPath(import.meta.url));
      live++;
      const feed = () => { if (next >= files.length) { w.terminate(); return; } w.postMessage({ file: files[next++], mode, hold, authored: opt('authored', null) }); };
      w.on('message', (m) => {
        done++;
        if (m.ok) results.push(m.res); else errors.push(m);
        if (done % 50 === 0) process.stderr.write(`\r${done}/${files.length}`);
        feed();
      });
      w.on('exit', () => { if (--live === 0) resolveAll(); });
      w.on('error', (e) => errors.push({ err: String(e) }));
      feed();
    };
    for (let i = 0; i < jobs; i++) spawn();
  });
  process.stderr.write('\n');
  results.sort((a, b) => a.file.localeCompare(b.file));
  const changed = results.filter((r) => (r.tris || r.twins) && !r.held), held = results.filter((r) => (r.tris || r.twins) && r.held);
  for (const r of changed) console.log(`${mode === 'fix' ? 'FIXED' : 'FLIP '} ${r.file}: ${r.tris} tris, ${r.closed} closed + ${r.open} open patches, ${r.twins} twinned, back px ${r.backBefore} -> ${r.backAfter} [${r.mats.slice(0, 4).join(', ')}]${r.diff ? ` verify swapped ${r.diff.swapped} twins ${r.diff.twins} negN ${r.diff.negN} negW ${r.diff.negW} copied ${r.applied.dupVerts || 0} left ${r.left}` : ''}`);
  for (const r of held) console.log(`HELD  ${r.file} (${r.held}): would flip ${r.tris} tris [${r.mats.slice(0, 4).join(', ')}]`);
  if (mode === 'record') for (const r of results.filter((x) => x.written)) console.log(`RECORD ${r.file}: ${r.record}`);
  for (const e of errors) console.log(`ERROR ${e.file || ''} ${e.err}`);
  console.log(`${files.length} files: ${changed.length} ${mode === 'fix' ? 'fixed' : 'to fix'} (${changed.reduce((s, r) => s + r.tris, 0)} triangles flipped, ${changed.reduce((s, r) => s + r.twins, 0)} twinned), ${held.length} held, ${errors.length} errors`);
  const rep = opt('report', null);
  if (rep) writeFileSync(rep, JSON.stringify({ mode, files: files.length, results, errors }, null, 1));
  if (mode === 'fix' || mode === 'record') {
    const written = results.filter((r) => r.written).map((r) => join(ROOT, r.file));
    if (written.length) {
      const g = spawnSync(process.execPath, [join(ROOT, 'tools/perf/glb_gzip.mjs'), ...written], { stdio: 'inherit' });
      if (g.status !== 0) { console.error('glb_gzip failed'); process.exit(1); }
    }
  }
  process.exit(errors.length || (mode === 'check' && changed.length) ? 1 : 0);
}

function png(w, h, rgb) {
  const crcT = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
  const crc = (b) => { let c = -1; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) Buffer.from(rgb.buffer, rgb.byteOffset + y * w * 3, w * 3).copy(raw, y * (w * 3 + 1) + 1);
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
