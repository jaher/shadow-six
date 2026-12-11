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
 *   node tools/art/glb-winding.mjs --release-snow --authored <git ref> [paths…] [--dry]   round 3: in an asset a snow map draws,
 *       the changes the snow guard held back added to the shipped file, with the record that rebuilds the shipped
 *       (master's) file on a snow map (src/art/snow-winding.js; writes src/art/snow-winding-files.js); see SNOW below
 *   node tools/art/glb-winding.mjs --twin-ao [paths…] [--dry]   the twins of glb-winding-twins.json `aoOutside` assets read
 *       their baked AO from outside their part (glb-winding-core.mjs twinAoPairs; python3 + PIL decodes the AO image)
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
 * SNOW (round 3, `--release-snow`): the shipped files are shared by every map, so the snow guard's holds cost every map
 * its fixes (vehicles 1315 → 801 visible defects where round 1 had 79). An asset a snow map draws now ships them: the
 * authored file analysed without the snow guard, the shipped file's own turns and twins kept as the base (fileState →
 * analyse `lock`), the different-material guard as everywhere; per changed primitive the snow record of the shipped
 * file (glb-winding-core.mjs writeSnowRecords, verified exact by verifySnowRecords) — the snow maps rebuild it at load,
 * value for value (tests/unit/snow-winding.test.mjs, tools/art/snow-winding-check.mjs).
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
/** Asset → materials every triangle of which gets a twin (`twinAll`: rows of small open shells seen as slivers). */
const TWIN_ALL = new Map((TWINS_JSON.twinAll || []).map((t) => [t.asset, new Set(t.mats)]));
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

/**
 * Assets the load nudges (NUDGE_BAKED) whose nudge does not part every flush pair a fix makes (the after-load scan of
 * round 2's verify: the destroyed Maas truss's LOD1 deck ends, cobblestone turned flush with steel, 0.021 -> 0.367 m2 —
 * M19 after the demolition): guarded as any asset the load does not part.
 */
const GUARD_TOO = new Set(['bridge_truss_maas_destroyed', 'house_halftimber_d']); // (and the M21 bk_e ridge tiles' twins, round 3)
const guardToo = (rel) => /(^|\/)buildings\/|(^|\/)bridges\//.test(rel) && GUARD_TOO.has(basename(rel, '.glb').replace(/_lod\d$/, ''));

/** The ground the rasteriser puts under an asset: a building stands at grade (3 cm under y = 0: a floor laid at grade still shows), a bridge or vehicle on its lowest point. */
const groundOpts = (rel) => ({ ...(/(^|\/)buildings\//.test(rel) ? { groundY: -0.03 } : {}), fine: FINE.has(basename(rel, '.glb').replace(/_lod\d$/, '')), noUp: onSnowMap(rel), coplanarGuard: !SEPARATED(rel) || guardToo(rel),
  ...(TWIN_ALL.has(basename(rel, '.glb').replace(/_lod\d$/, '')) ? { twinAll: (pr) => TWIN_ALL.get(basename(rel, '.glb').replace(/_lod\d$/, '')).has(pr.matName) } : {}) });

function listGlbs(paths) {
  const out = [];
  const walk = (p) => {
    const st = statSync(p);
    if (st.isDirectory()) { for (const f of readdirSync(p).sort()) walk(join(p, f)); } else if (p.endsWith('.glb')) out.push(p);
  };
  for (const p of paths) walk(resolve(p));
  return out;
}

async function work(file, mode, extraHold, authored, flagDry = false) {
  const W = await import('./glb-winding-core.mjs');
  const { readGlb } = await import('../glb-io.mjs');
  await W.ready;
  const rel = relative(ROOT, file);
  const plain = readGlb(file);
  const doc = new W.Doc(plain);
  const snowMats = (doc.json.materials || []).map((m) => m.name || '').filter((n) => SNOW_MAT.test(n));
  const heldWhy = HOLD.test(rel) ? (/paris/.test(rel) ? 'paris' : /house_bombed/.test(rel) ? 'bombed' : 'snow asset') : snowMats.length ? `snow material (${snowMats.slice(0, 2).join(', ')})` : extraHold && new RegExp(extraHold).test(rel) ? 'hold' : '';
  if (mode === 'release') {
    const res = { file: rel, held: heldWhy || null, tris: 0, twins: 0 };
    // the snow guard's holds released (an asset a snow map draws): its file = master's (the shipped one) + the changes
    // the snow guard held back, and the record that rebuilds master's file on a snow map (art/snow-winding.js)
    if (!onSnowMap(rel) || heldWhy) { res.release = heldWhy ? 'held' : 'no snow map'; return res; }
    if (!authored) throw new Error('--release-snow needs --authored <git ref of the authored assets>');
    if ((doc.json.meshes || []).some((m) => m.primitives.some((q) => q.extras?.[W.SNOW_RECORD]))) { res.release = 'released before'; return res; }
    const g = spawnSync('git', ['show', `${authored}:${rel}`], { cwd: ROOT, maxBuffer: 1 << 30 });
    if (g.status !== 0) { res.release = 'no authored file'; return res; }
    const A = new W.Doc(readGlb(g.stdout));
    let lock;
    try { lock = W.fileState(doc); } catch (e) { res.release = `skipped: ${e.message}`; return res; }
    const want = TWINS.get(basename(rel, '.glb').replace(/_lod\d$/, ''));
    // (what it releases lies flush with no other face of the file at all — any material, the load's nudge or not: the
    // texpass saw a released twin flush with paint of its own material, its texture offset, on M15's Opel lorries)
    const ra = W.analyse(A, { ...groundOpts(rel), noUp: false, lock, twinMats: (pr) => !!want?.has(pr.matName), coplanarGuard: true, coplanarAny: true });
    const { flips: df, closes: dc } = ra.delta;
    res.relFlips = [...df.values()].reduce((s, x) => s + x.size, 0); res.relTwins = [...dc.values()].reduce((s, x) => s + x.size, 0);
    res.guarded = ra.held.reduce((a, h) => { a[h.why] = (a[h.why] || 0) + h.tris; return a; }, {});
    if (!res.relFlips && !res.relTwins) { res.release = 'nothing to release'; return res; }
    let out;
    try { out = W.applyFixes(doc, df, dc); } catch (e) { res.release = `skipped: ${e.message}`; return res; }
    const d2 = new W.Doc(out.glb), diff = W.diffDocs(doc, d2, dc, out.dups);
    res.diff = { swapped: diff.swapped, negN: diff.negN, negW: diff.negW, twins: diff.twins, other: diff.other.length };
    if (diff.other.length || diff.swapped !== out.stats.tris || diff.twins !== out.stats.closedTris) throw new Error(`${rel}: verify failed ${JSON.stringify(diff).slice(0, 400)}`);
    const d3 = new W.Doc(W.writeRecords(A, d2).glb), sn = W.writeSnowRecords(doc, d3, out), d4 = new W.Doc(sn.glb);
    const bad = W.verifySnowRecords(doc, d4);
    if (bad.length) throw new Error(`${rel}: the snow record does not rebuild master: ${bad.slice(0, 6).join('; ')}`);
    res.snowPrims = sn.n; res.release = 'released'; res.bytes = [plain.length, sn.glb.length];
    if (!flagDry) { writeFileSync(file, sn.glb); res.written = true; }
    return res;
  }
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
  parentPort.on('message', async ({ file, mode, hold, authored, dry }) => {
    try { parentPort.postMessage({ ok: true, res: await work(file, mode, hold, authored, dry) }); } catch (e) { parentPort.postMessage({ ok: false, file, err: String(e?.stack || e).slice(0, 800) }); }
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
  if (flag('twin-ao')) {
    // the twins of aoOutside assets (tools/art/glb-winding-twins.json) read their baked AO from outside their part
    const W = await import('./glb-winding-core.mjs');
    const { readGlb } = await import('../glb-io.mjs');
    await W.ready;
    const ps = argv.filter((a) => !a.startsWith('--'));
    const want = new Set(TWINS_JSON.aoOutside || []);
    const files = listGlbs(ps.length ? ps : [join(ROOT, 'assets/models')]).filter((f) => ps.length || want.has(basename(f, '.glb').replace(/_lod\d$/, '')));
    const written = [];
    for (const file of files) {
      const doc = new W.Doc(readGlb(file));
      // the occlusion image decoded to 8-bit grey (python3 + PIL: node has no image decoder here)
      const imgs = new Map();
      const ao = (ti) => {
        const si = doc.json.textures[ti].source;
        if (imgs.has(si)) return imgs.get(si);
        const im = doc.json.images[si];
        const bytes = im.bufferView != null ? doc.bin.subarray(doc.json.bufferViews[im.bufferView].byteOffset || 0, (doc.json.bufferViews[im.bufferView].byteOffset || 0) + doc.json.bufferViews[im.bufferView].byteLength) : readFileSync(resolve(dirname(file), im.uri));
        const py = spawnSync('python3', ['-I', '-c', 'import sys,io\nfrom PIL import Image\nim=Image.open(io.BytesIO(sys.stdin.buffer.read())).convert("L")\nsys.stdout.buffer.write(im.size[0].to_bytes(4,"little")+im.size[1].to_bytes(4,"little")+im.tobytes())'], { input: bytes, maxBuffer: 1 << 28 });
        if (py.status !== 0) throw new Error(`${file}: the occlusion image did not decode (python3 + PIL): ${py.stderr}`);
        const b = py.stdout, r = { w: b.readUInt32LE(0), h: b.readUInt32LE(4), px: new Uint8Array(b.buffer, b.byteOffset + 8, b.length - 8) };
        imgs.set(si, r);
        return r;
      };
      // the faces baked black painted with a lit neighbour's texel (the AO image re-encoded: python3 + PIL), then the
      // twins still on a dark texel and the open slab edges read the painted image
      const rp = W.aoRepaint(doc, { ao }), images = new Map();
      for (const [ti, O] of rp) {
        const im = doc.json.images[doc.json.textures[ti].source];
        if (im.bufferView == null) throw new Error(`${file}: the AO image is not embedded`);
        const fmt = /png/.test(im.mimeType || '') ? 'PNG' : 'JPEG';
        // (a JPEG keeps the original's quantization tables: the same quality, about the same bytes)
        const bv = doc.json.bufferViews[im.bufferView], orig = doc.bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength);
        const py = spawnSync('python3', ['-I', '-c', 'import sys,io\nfrom PIL import Image\nw=int(sys.argv[1]);h=int(sys.argv[2]);fmt=sys.argv[3];n=int(sys.argv[4])\nd=sys.stdin.buffer.read();o=Image.open(io.BytesIO(d[:n]))\nim=Image.frombytes("L",(w,h),d[n:])\nb=io.BytesIO();im.save(b,fmt,**({"qtables":o.quantization} if fmt=="JPEG" else {"optimize":True}))\nsys.stdout.buffer.write(b.getvalue())', String(O.w), String(O.h), fmt, String(orig.length)], { input: Buffer.concat([orig, Buffer.from(O.px)]), maxBuffer: 1 << 28 });
        if (py.status !== 0) throw new Error(`${file}: the AO image did not encode: ${py.stderr}`);
        images.set(im.bufferView, py.stdout);
        imgs.set(doc.json.textures[ti].source, { w: O.w, h: O.h, px: O.px });
      }
      const cp = W.twinAoPairs(doc, { ao }), caps = W.slabCaps(doc, { ao });
      const rel = relative(ROOT, file);
      for (const [ti, O] of rp) console.log(`AO ${rel} texture ${ti}: ${O.faces} faces baked black painted (${O.pixels} texels)`);
      for (const [k, l] of caps) console.log(`CAPS ${rel} ${k}: ${l.length} open slab edges closed`);
      for (const [k, x] of cp) console.log(`TWIN-AO ${rel} ${k}: ${x.dark} of ${x.patches} twin patches still on dark texels, ${x.values.length} vertices read a lit texel${x.unmatched ? `, ${x.unmatched} without a lit face near` : ''}`);
      if (!cp.size && !caps.size && !images.size) continue;
      const out = W.applyFixes(doc, new Map(), new Map(), cp, caps, images), d2 = new W.Doc(out.glb);
      // verify: every accessor as it was but the copied TEXCOORD_1 values, which are their sources' exactly
      const diff = W.diffDocs(doc, d2), prs = W.primitives(doc), uvAcc = new Map();
      for (const [k, x] of cp) { const pr = prs.find((q) => `${q.mesh}:${q.prim}` === k); uvAcc.set(pr.p.attributes.TEXCOORD_1, new Map(x.values)); }
      // (caps: their primitives' accessors grew — every cap vertex a copy of its corner's position, the index longer by
      // two triangles a cap; checked below)
      const capAcc = new Set([...caps.keys()].flatMap((k) => { const pr = prs.find((q) => `${q.mesh}:${q.prim}` === k); return [...Object.values(pr.p.attributes), pr.p.indices]; }));
      const other = diff.other.filter((o) => ![...uvAcc.keys(), ...capAcc].some((ai) => o.startsWith(`accessor ${ai} `)));
      for (const [k, l] of caps) {
        const pr = prs.find((q) => `${q.mesh}:${q.prim}` === k), A = doc.accessor(pr.p.attributes.POSITION), B = d2.accessor(pr.p.attributes.POSITION);
        const IA = doc.accessor(pr.p.indices), IB = d2.accessor(pr.p.indices);
        if (IB.count !== IA.count + l.length * 6) other.push(`${k}: cap index count`);
        for (let e = 0; e < A.count; e++) for (let c = 0; c < 3; c++) if (A.rawGet(e, c) !== B.rawGet(e, c)) { other.push(`${k}: position ${e} moved`); break; }
        for (let i = 0; i < IA.count; i++) if (IA.get(i, 0) !== IB.get(i, 0)) { other.push(`${k}: index ${i} changed`); break; }
        l.forEach((q, n) => q.verts.forEach((v, j) => { const w = IB.get(IA.count + n * 6 + [0, 1, 2, 5][j], 0); for (let c = 0; c < 3; c++) if (B.rawGet(w, c) !== A.rawGet(v, c)) other.push(`${k}: cap ${n} corner ${j}`); }));
      }
      for (const [ai, to] of uvAcc) {
        const A = doc.accessor(ai), B = d2.accessor(ai);
        for (let e = 0; e < A.count; e++) for (let c = 0; c < A.n; c++) {
          const want = to.has(e) ? to.get(e)[c] : A.rawGet(e, c), got = B.rawGet(e, c);
          if (to.has(e) ? Math.abs(got - want) > 3e-7 : got !== want) other.push(`accessor ${ai} element ${e}.${c}: ${got} vs ${want}`);
        }
        // (a vertex of the file: the AO coordinate only — gameplay measures positions, the record is untouched)
        const rec = prs.find((q) => q.p.attributes.TEXCOORD_1 === ai).p.extras?.[W.RECORD];
        if (!rec) other.push(`accessor ${ai}: no record`);
      }
      if (other.length || diff.swapped || diff.negN) throw new Error(`${rel}: --twin-ao changed more than the twins' AO coordinates: ${JSON.stringify(other.slice(0, 4))}`);
      if (!flag('dry')) { writeFileSync(file, out.glb); written.push(file); }
    }
    if (written.length) { const g = spawnSync(process.execPath, [join(ROOT, 'tools/perf/glb_gzip.mjs'), ...written], { stdio: 'inherit' }); if (g.status !== 0) process.exit(1); }
    process.exit(0);
  }
  const mode = flag('fix') ? 'fix' : flag('check') ? 'check' : flag('record') ? 'record' : flag('release-snow') ? 'release' : 'scan';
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
      const feed = () => { if (next >= files.length) { w.terminate(); return; } w.postMessage({ file: files[next++], mode, hold, authored: opt('authored', null), dry: flag('dry') }); };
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
  if (mode === 'release') for (const r of results.filter((x) => x.release && x.release !== 'no snow map')) console.log(`RELEASE ${r.file}: ${r.release}${r.relFlips != null ? ` +${r.relFlips} turned +${r.relTwins} twinned, ${r.snowPrims || 0} snow records` : ''}${Object.keys(r.guarded || {}).length ? ` held ${JSON.stringify(r.guarded)}` : ''}`);
  for (const e of errors) console.log(`ERROR ${e.file || ''} ${e.err}`);
  console.log(`${files.length} files: ${changed.length} ${mode === 'fix' ? 'fixed' : 'to fix'} (${changed.reduce((s, r) => s + r.tris, 0)} triangles flipped, ${changed.reduce((s, r) => s + r.twins, 0)} twinned), ${held.length} held, ${errors.length} errors`);
  const rep = opt('report', null);
  if (rep) writeFileSync(rep, JSON.stringify({ mode, files: files.length, results, errors }, null, 1));
  if (mode === 'fix' || mode === 'record' || mode === 'release') {
    const written = results.filter((r) => r.written).map((r) => join(ROOT, r.file));
    if (written.length) {
      const g = spawnSync(process.execPath, [join(ROOT, 'tools/perf/glb_gzip.mjs'), ...written], { stdio: 'inherit' });
      if (g.status !== 0) { console.error('glb_gzip failed'); process.exit(1); }
    }
  }
  // the files a snow map draws as master did (src/art/snow-winding-files.js: the libraries key their templates by it)
  let listBad = false;
  if ((mode === 'release' && !flag('dry')) || mode === 'check') {
    const { glbJson } = await import('../glb-io.mjs');
    const have = listGlbs([join(ROOT, 'assets/models')]).filter((f) => (glbJson(f).meshes || []).some((m) => m.primitives.some((q) => q.extras?.shadowSnowWinding)))
      .map((f) => relative(join(ROOT, 'assets/models'), f)).sort();
    const out = join(ROOT, 'src/art/snow-winding-files.js'), was = readFileSync(out, 'utf8');
    const txt = was.replace(/new Set\(\[[\s\S]*?\]\);/, `new Set([\n${have.map((f) => `  '${f}',`).join('\n')}\n]);`);
    if (mode === 'release') { if (txt !== was) writeFileSync(out, txt); console.log(`src/art/snow-winding-files.js: ${have.length} files`); }
    else if (txt !== was) { listBad = true; console.log(`STALE src/art/snow-winding-files.js: ${have.length} files carry snow records (run --release-snow)`); }
  }
  process.exit(errors.length || listBad || (mode === 'check' && changed.length) ? 1 : 0);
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
