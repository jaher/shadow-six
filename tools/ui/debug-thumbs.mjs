#!/usr/bin/env node
/**
 * Retake the debug level select's shipped thumbnails (src/debug/debug-thumbs.js: a tile shows this build's live
 * capture, else assets/ui/debug-thumbs/<id>.jpg, else its theater colour): every mission the select lists, played in
 * the real game the way a tile tap plays it (?debug, default options: briefing skipped, as authored), caught at the
 * live capture's own moment (2.5 s into play: DebugMode._captureThumb is hooked, the sim is held there), then, once
 * the textures still streaming in have landed, the frame's centred 16:9 crop is saved, downsampled (Lanczos) to
 * 480×270 and written as a JPEG of the highest quality that stays under --budget bytes. thumbs.json lists every id with
 * its content hash (the tiles' URLs carry it, so a retaken picture is never served from an old cache).
 *
 * Run it when the art changes, and commit the jpgs + thumbs.json (tests/unit/debug-thumbs.test.mjs checks that every
 * listed mission has one, of the right size and hash):
 *
 *   CHROME=<chromium wrapper> node tools/ui/debug-thumbs.mjs            every mission of the select
 *   node tools/ui/debug-thumbs.mjs m15 m16                               just these (thumbs.json keeps the others)
 *   options: --raw=<dir> (keep the full-size crops as PNG), --budget=24000 (bytes per jpg), --max-load=8 (wait while the
 *            1-min load average is above it: the GPU is shared), --width=1920 --height=1080 (the window)
 *
 * Needs python3 with Pillow (the downsample and the JPEG encode). One mission at a time, one page each.
 */
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir, loadavg } from 'node:os';
import { spawnSync, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { startHarness, ROOT } from '../../tests/harness.mjs';

const args = process.argv.slice(2);
const opt = (k, d = null) => { const a = args.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const names = args.filter((x) => !x.startsWith('--'));
const OUT = join(ROOT, 'assets/ui/debug-thumbs');
const RAW = opt('raw', join(tmpdir(), 'shadow-six-debug-thumbs'));
const BUDGET = Number(opt('budget', 24000)) || 24000;
const MAX_LOAD = Number(opt('max-load', 8)) || 8;
const VP = { width: Number(opt('width', 1920)) || 1920, height: Number(opt('height', 1080)) || 1080 };
const W = 480, H = 270;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(OUT, { recursive: true });
mkdirSync(RAW, { recursive: true });

/** Downsample + encode: the highest JPEG quality (92 → 40) whose file fits the budget. Prints "<quality> <bytes>". */
const ENCODE = `
import os, sys
from PIL import Image
src, dst, w, h, budget = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5])
im = Image.open(src).convert('RGB').resize((w, h), Image.LANCZOS)
best = None
for q in range(92, 38, -2):
    im.save(dst, 'JPEG', quality=q, optimize=True, progressive=True)
    n = os.path.getsize(dst)
    best = (q, n)
    if n <= budget:
        break
print(best[0], best[1])
`;

async function waitForLoad() {
  for (let k = 0; loadavg()[0] > MAX_LOAD && k < 40; k++) {
    if (k === 0) console.log(`  load ${loadavg()[0].toFixed(1)} > ${MAX_LOAD}: waiting`);
    await sleep(15000);
  }
}

const gitShort = (() => { try { return execFileSync('git', ['rev-parse', '--short=9', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim(); } catch { return null; } })();
const h = await startHarness({ viewport: VP });
const done = [];
try {
  // the select's levels, in its order
  const probe = await h.newPage(VP);
  await probe.goto(`${h.url}/index.html?debug`);
  await probe.waitForFunction(() => document.body.dataset.ready === '1' && !!window.shadowSix?.debug?.mode, null, { timeout: 120000 });
  const order = await probe.evaluate(() => window.shadowSix.debug.mode.order());
  const titles = await probe.evaluate(() => Object.fromEntries(window.shadowSix.debug.mode.missions().map((m) => [m.id, m.title])));
  await probe.close();
  const ids = names.length ? order.filter((id) => names.includes(id)) : order;
  if (names.length && ids.length !== names.length) console.warn('not in the select:', names.filter((n) => !order.includes(n)).join(' '));
  console.log(`${ids.length} of ${order.length} levels: ${ids.join(' ')}`);

  for (const id of ids) {
    await waitForLoad();
    const t0 = Date.now();
    let png = null, moment = null;
    for (let attempt = 1; !png && attempt <= 3; attempt++) {
      const page = await h.newPage(VP);
      try {
        await page.goto(`${h.url}/index.html?debug`);
        await page.waitForFunction(() => document.body.dataset.ready === '1' && !!window.shadowSix?.debug?.mode, null, { timeout: 120000 });
        // the live capture's moment, taken over: hold the sim right there instead of grabbing the 480×270 copy
        await page.evaluate((id) => {
          const g = window.shadowSix, mode = g.debug.mode;
          mode._captureThumb = (at) => { window.__thumbMoment = { id: at, clock: g.world?.clock ?? null }; g.timeScale = 0; };
          mode.launch(id);
        }, id);
        await page.waitForFunction(() => !!window.__thumbMoment, null, { timeout: 240000, polling: 100 });
        moment = await page.evaluate(() => window.__thumbMoment);
        if (moment.id !== id) throw new Error(`captured ${moment.id}, wanted ${id}`);
        // whatever is still streaming in (HD upgrades, background decodes) lands before the picture: up to 60 s
        await page.evaluate(async () => {
          const [hd, tm] = await Promise.all([import('/src/engine/hd-textures.js'), import('/src/engine/texture-memory.js')]);
          const t1 = performance.now() + 60000;
          while (performance.now() < t1 && (hd.pendingHdTextures().length || tm.texturesLoading())) await new Promise((r) => setTimeout(r, 250));
          await new Promise((r) => setTimeout(r, 800));
        });
        const url = await page.evaluate(() => {
          const g = window.shadowSix;
          g.render(0, 1, true); // (the drawing buffer is this frame's until the task ends)
          const src = g.renderer.domElement;
          const s = Math.min(src.width / 16, src.height / 9), sw = Math.round(16 * s), sh = Math.round(9 * s);
          const c = document.createElement('canvas');
          c.width = sw;
          c.height = sh;
          c.getContext('2d').drawImage(src, Math.round((src.width - sw) / 2), Math.round((src.height - sh) / 2), sw, sh, 0, 0, sw, sh);
          return c.toDataURL('image/png');
        });
        png = Buffer.from(url.split(',')[1], 'base64');
      } catch (e) {
        console.warn(`  ${id}: attempt ${attempt} failed: ${String(e.message || e).slice(0, 200)}`, h.errors(page).slice(0, 2).join(' | ').slice(0, 300));
        await sleep(5000 * attempt);
      } finally {
        await page.close().catch(() => {});
      }
    }
    if (!png) { console.error(`  ${id}: no picture`); process.exitCode = 1; continue; }
    const raw = join(RAW, `${id}.png`);
    writeFileSync(raw, png);
    const out = join(OUT, `${id}.jpg`);
    const r = spawnSync('python3', ['-c', ENCODE, raw, out, String(W), String(H), String(BUDGET)], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`encode ${id}: ${r.stderr || r.stdout}`);
    const [q, bytes] = r.stdout.trim().split(/\s+/).map(Number);
    done.push(id);
    console.log(`  ${id} ${titles[id] || ''}: clock ${moment?.clock?.toFixed?.(2)} s, q${q}, ${bytes} B (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  }

  // thumbs.json: every listed level with its file's hash (kept for the ones not retaken this run)
  const P = join(OUT, 'thumbs.json');
  const old = existsSync(P) ? JSON.parse(readFileSync(P, 'utf8')) : {};
  const idx = { v: 1, size: [W, H], ids: {}, taken: {} };
  for (const id of order) {
    const f = join(OUT, `${id}.jpg`);
    if (!existsSync(f)) continue;
    idx.ids[id] = createHash('sha1').update(readFileSync(f)).digest('hex').slice(0, 10);
    idx.taken[id] = done.includes(id) ? gitShort : old.taken?.[id] ?? null;
  }
  writeFileSync(P, JSON.stringify(idx, null, 1) + '\n');
  console.log(`thumbs.json: ${Object.keys(idx.ids).length} thumbnails (${done.length} retaken)`);
} finally {
  await h.close();
}
