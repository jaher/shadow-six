#!/usr/bin/env node
/**
 * Retake the debug level select's shipped thumbnails (src/debug/debug-thumbs.js: a tile shows the shipped
 * assets/ui/debug-thumbs/<id>.jpg, else a live capture of this build, else its theater colour): a SHOWCASE shot per
 * level, its signature landmark or objective in the real game renderer, from the view stored for it in
 * tools/ui/debug-thumbs-views.json (id → { x, z, y, yaw, zoom, delay, free, keep, notes }), so a retake reproduces the
 * same pictures.
 *
 * Each level is played the way a tile tap plays it (?debug, default options: briefing skipped, as authored). At the
 * live capture's moment (2.5 s into play: DebugMode._captureThumb is hooked) the sim is held, or run on to `delay` s;
 * then the game camera (pitch 40°, the orthographic game view at 1920×1080) is put on the view: the subject (x, y, z)
 * at the screen centre (y: its height above the ground plane, metres; the ground point behind it along the view ray
 * becomes the camera target, clamped as the player's camera is unless `free`), `yaw` in degrees (the game's: 0 = BEL,
 * north up; + swings the camera east), `zoom` (1 = 40 CSS px/m). No UI goes into the frame: ground decals (selection
 * rings, cones, path, markers), the overlay scene, the x-ray silhouettes and the extraction zone's ring are hidden.
 * Once the textures still streaming in have landed, the frame's centred 16:9 crop is downsampled (Lanczos) to 480×270
 * and written as the JPEG of the highest quality under --budget bytes. A view with `keep: true` (m15, Paris Burning)
 * is never retaken: its jpg and thumbs.json entry stay as they are. A level with no view is shot at its start view (the
 * old behaviour) with a warning. thumbs.json lists every id with its content hash (the tiles' URLs carry it).
 *
 * The tile shows the picture cover-cropped to a 72 px band (styles in src/debug/debug-mode.js): at 1920×1080 a tile is
 * 146 px wide (the middle 88 % of the picture's height shows), on a 390×844 phone 171 px (the middle 75 %): the
 * subject is kept in the middle 70 % of the height; the top corners hold the tile's number and theater icon.
 *
 *   CHROME=<chromium wrapper> node tools/ui/debug-thumbs.mjs            every level of the select (keep: skipped)
 *   node tools/ui/debug-thumbs.mjs m16 m21                               just these (thumbs.json keeps the others)
 *   node tools/ui/debug-thumbs.mjs --probe=m16 --try='{"yaw":30}' --try='{"x":60,"z":64,"zoom":0.9}'
 *       framing trials: the level's view with each override (one load), saved under --raw as probe-<id>-<n>.png with a
 *       preview (probe-<id>-<n>-tile.jpg: the frame with the desktop / phone bands, and both tiles at 2×); no assets
 *   node tools/ui/debug-thumbs.mjs --plan=trials.json                    the same for several: { "<id>": [{...}, ...] }
 *   options: --raw=<dir> (full-size crops as PNG), --budget=24000 (bytes per jpg), --max-load=8 (wait while the
 *            1-min load average is above it: the GPU is shared), --width=1920 --height=1080 (the window)
 *
 * Needs python3 with Pillow (the downsample, the JPEG encode, the previews). One level at a time, one page each.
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
const VIEWS_FILE = join(ROOT, 'tools/ui/debug-thumbs-views.json');
const RAW = opt('raw', join(tmpdir(), 'shadow-six-debug-thumbs'));
const BUDGET = Number(opt('budget', 24000)) || 24000;
const MAX_LOAD = Number(opt('max-load', 8)) || 8;
const VP = { width: Number(opt('width', 1920)) || 1920, height: Number(opt('height', 1080)) || 1080 };
const W = 480, H = 270;
/** The tiles the select draws (CSS px wide × 72 high): desktop 1920×1080 and a 390×844 phone (measured). */
const TILES = { desktop: 146, phone: 171 };
/** The live capture's moment (src/debug/debug-thumbs.js THUMB_DELAY_MS), seconds of play. */
const MOMENT = 2.5;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(RAW, { recursive: true });

const VIEWS = Object.fromEntries(Object.entries(JSON.parse(readFileSync(VIEWS_FILE, 'utf8'))).filter(([k]) => !k.startsWith('_')));
const probe = opt('probe');
const tries = args.filter((x) => x.startsWith('--try=')).map((x) => JSON.parse(x.slice(6)));
const plan = opt('plan');
/** Framing trials { id: [override, ...] } (no assets written), or null: retake the set. */
const trials = plan ? JSON.parse(readFileSync(plan, 'utf8')) : probe ? { [probe]: tries.length ? tries : [{}] } : null;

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

/**
 * A trial's preview: the 480×270 picture with the band each tile shows (desktop yellow, phone cyan), and the two tiles
 * themselves at 2× (cover-cropped exactly as the select's CSS does), side by side.
 */
const PREVIEW = `
import sys
from PIL import Image, ImageDraw
src, dst, label, wd, wp = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4]), int(sys.argv[5])
im = Image.open(src).convert('RGB').resize((480, 270), Image.LANCZOS)
def tile(w, h=72, k=2):
    s = max(w / 480, h / 270); iw, ih = round(480 * s), round(270 * s)
    t = im.resize((iw, ih), Image.LANCZOS)
    x0, y0 = (iw - w) // 2, (ih - h) // 2
    return t.crop((x0, y0, x0 + w, y0 + h)).resize((w * k, h * k), Image.LANCZOS)
full = im.copy(); d = ImageDraw.Draw(full)
for w, col in ((wd, (255, 210, 60)), (wp, (60, 220, 255))):
    vis = 72 / (w * 270 / 480) * 270; y0 = (270 - vis) / 2
    d.rectangle((1, y0, 478, 270 - y0), outline=col, width=2)
td, tp = tile(wd), tile(wp)
out = Image.new('RGB', (480 + 12 + max(td.width, tp.width), max(270, td.height + tp.height + 40) + 18), (20, 22, 24))
out.paste(full, (0, 18)); out.paste(td, (492, 18)); out.paste(tp, (492, 18 + td.height + 22))
d = ImageDraw.Draw(out)
d.text((4, 3), label, fill=(240, 240, 240))
d.text((492, 3), f'desktop {wd}x72', fill=(255, 210, 60)); d.text((492, 18 + td.height + 6), f'phone {wp}x72', fill=(60, 220, 255))
out.save(dst, 'JPEG', quality=88)
`;

async function waitForLoad() {
  for (let k = 0; loadavg()[0] > MAX_LOAD && k < 40; k++) {
    if (k === 0) console.log(`  load ${loadavg()[0].toFixed(1)} > ${MAX_LOAD}: waiting`);
    await sleep(15000);
  }
}

/**
 * Page side: put the game camera on `view` and take every piece of UI out of the frame. Returns where the camera
 * ended up (target after the clamp, yaw, zoom) and the subject's screen position.
 */
function poseInPage(view) {
  const g = window.shadowSix, rig = g.cameraRig, R = g.renderer, def = g.missionDef;
  rig.reset?.();
  for (const v of rig.views) v.untrack?.();
  if (view.free) for (const v of rig.views) { v.cfg.boundsMargin = Math.max(def.size[0], def.size[1]); v.setBounds(def.size[0], def.size[1]); }
  if (Number.isFinite(view.yaw)) rig.setYaw(view.yaw);
  const v = rig.active;
  if (Number.isFinite(view.zoom)) v.setZoom(view.zoom);
  let want = null;
  if (Number.isFinite(view.x) && Number.isFinite(view.z)) {
    // the subject (x, y, z) at the screen centre: the ground point behind it along the view ray is the target
    const k = (view.y || 0) / Math.tan(v.elevation);
    want = [view.x - k * Math.sin(v.azimuth), view.z - k * Math.cos(v.azimuth)];
    v.setState({ x: want[0], z: want[1] });
  }
  rig.enabled = false; // no edge scroll / keys / turn while the frame settles
  R.decalScene.visible = false; // selection rings, cones, path preview, move markers, noise rings
  R.overlayScene.visible = false;
  if (R.passes?.xray) R.passes.xray.enabled = false; // the units' silhouettes behind walls
  // the extraction zone's green ring (a gameplay marker on the ground, not part of the place)
  for (const it of [g.world?.extraction, ...(g.world?.interactables || [])]) {
    if (it?.interactKind === 'extraction' && it.object3d) it.object3d.visible = false;
  }
  const p = Number.isFinite(view.x) ? v.worldToView(view.x, view.y || 0, view.z) : null;
  return {
    target: [+v.target.x.toFixed(2), +v.target.z.toFixed(2)], want: want && want.map((n) => +n.toFixed(2)),
    yaw: +v.yawDeg.toFixed(1), zoom: +v.zoom.toFixed(3), subject: p && [Math.round(p.x), Math.round(p.y)],
  };
}

/** Page side: the frame drawn now, its centred 16:9 crop as a PNG data URL. */
function grabInPage() {
  const g = window.shadowSix;
  g.render(0, 1, true); // (the drawing buffer is this frame's until the task ends)
  const src = g.renderer.domElement;
  const s = Math.min(src.width / 16, src.height / 9), sw = Math.round(16 * s), sh = Math.round(9 * s);
  const c = document.createElement('canvas');
  c.width = sw;
  c.height = sh;
  c.getContext('2d').drawImage(src, Math.round((src.width - sw) / 2), Math.round((src.height - sh) / 2), sw, sh, 0, 0, sw, sh);
  return c.toDataURL('image/png');
}

/** Page side: wait for whatever is still streaming in (HD upgrades, background decodes), up to 60 s, then settle. */
async function settleInPage(ms) {
  const [hd, tm] = await Promise.all([import('/src/engine/hd-textures.js'), import('/src/engine/texture-memory.js')]);
  const t1 = performance.now() + 60000;
  await new Promise((r) => setTimeout(r, 400));
  while (performance.now() < t1 && (hd.pendingHdTextures().length || tm.texturesLoading())) await new Promise((r) => setTimeout(r, 250));
  await new Promise((r) => setTimeout(r, ms));
}

/**
 * One load of `id`, then one picture per view of `views` (PNG buffers + where each one was taken from).
 * @returns {Promise<{shots: {png: Buffer, at: object}[], clock: number}>}
 */
async function shootLevel(h, id, views) {
  let lastErr = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const page = await h.newPage(VP);
    try {
      await page.goto(`${h.url}/index.html?debug`);
      await page.waitForFunction(() => document.body.dataset.ready === '1' && !!window.shadowSix?.debug?.mode, null, { timeout: 120000 });
      // the live capture's moment, taken over: hold the sim right there instead of grabbing the 480×270 copy
      await page.evaluate((id) => {
        const g = window.shadowSix, mode = g.debug.mode;
        mode._captureThumb = (at) => { window.__thumbMoment = { id: at, clock: g.world?.clock ?? null }; g.timeScale = 0; };
        mode._scheduleThumb = function () { // (every level is captured here, whatever the shipped index says)
          const id = this.game?.missionDef?.id;
          this._thumbAt = performance.now() + 2500;
          this._thumbFor = id;
        };
        mode.launch(id);
      }, id);
      await page.waitForFunction(() => !!window.__thumbMoment, null, { timeout: 240000, polling: 100 });
      const moment = await page.evaluate(() => window.__thumbMoment);
      if (moment.id !== id) throw new Error(`captured ${moment.id}, wanted ${id}`);
      const shots = [];
      let clock = moment.clock ?? 0;
      for (const view of views) {
        const delay = Number.isFinite(view.delay) ? view.delay : MOMENT;
        const run = Math.max(0, delay - MOMENT) - Math.max(0, clock - (moment.clock ?? 0));
        if (run > 0.05) { // play on (sim seconds) to the view's moment, then hold again
          await page.evaluate((until) => { window.shadowSix.timeScale = 1; window.__thumbUntil = until; }, clock + run);
          await page.waitForFunction(() => (window.shadowSix.world?.clock ?? 0) >= window.__thumbUntil, null, { timeout: 120000, polling: 50 });
          clock = await page.evaluate(() => { const g = window.shadowSix; g.timeScale = 0; return g.world.clock; });
        }
        const at = await page.evaluate(poseInPage, view);
        await page.evaluate(settleInPage, 1500);
        const url = await page.evaluate(grabInPage);
        shots.push({ png: Buffer.from(url.split(',')[1], 'base64'), at: { ...at, clock: +clock.toFixed(2) } });
      }
      await page.close().catch(() => {});
      return { shots, clock };
    } catch (e) {
      lastErr = e;
      console.warn(`  ${id}: attempt ${attempt} failed: ${String(e.message || e).slice(0, 200)}`, h.errors(page).slice(0, 2).join(' | ').slice(0, 300));
      await page.close().catch(() => {});
      await sleep(5000 * attempt);
    }
  }
  throw lastErr || new Error(`${id}: no picture`);
}

const gitShort = (() => { try { return execFileSync('git', ['rev-parse', '--short=9', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim(); } catch { return null; } })();
const h = await startHarness({ viewport: VP });
const done = [];
try {
  // the select's levels, in its order
  const probePage = await h.newPage(VP);
  await probePage.goto(`${h.url}/index.html?debug`);
  await probePage.waitForFunction(() => document.body.dataset.ready === '1' && !!window.shadowSix?.debug?.mode, null, { timeout: 120000 });
  const order = await probePage.evaluate(() => window.shadowSix.debug.mode.order());
  const titles = await probePage.evaluate(() => Object.fromEntries(window.shadowSix.debug.mode.missions().map((m) => [m.id, m.title])));
  await probePage.close();

  if (trials) {
    for (const [id, list] of Object.entries(trials)) {
      if (!order.includes(id)) { console.warn(`${id}: not in the select`); continue; }
      await waitForLoad();
      const t0 = Date.now();
      const views = list.map((t) => ({ ...(VIEWS[id] || {}), ...t }));
      const { shots } = await shootLevel(h, id, views);
      shots.forEach((s, i) => {
        const raw = join(RAW, `probe-${id}-${i}.png`);
        writeFileSync(raw, s.png);
        const v = views[i];
        const label = `${id} #${i} x${v.x} z${v.z}${v.y ? ` y${v.y}` : ''} yaw${v.yaw} zoom${v.zoom}${v.delay ? ` t${v.delay}` : ''} -> target ${s.at.target} subject@${s.at.subject}`;
        const r = spawnSync('python3', ['-c', PREVIEW, raw, join(RAW, `probe-${id}-${i}-tile.jpg`), label, String(TILES.desktop), String(TILES.phone)], { encoding: 'utf8' });
        if (r.status !== 0) console.warn(r.stderr);
        console.log(`  ${label}`);
      });
      console.log(`${id}: ${shots.length} trials (${((Date.now() - t0) / 1000).toFixed(0)} s) → ${RAW}/probe-${id}-*.png`);
    }
  } else {
    const ids = names.length ? order.filter((id) => names.includes(id)) : order;
    if (names.length && ids.length !== names.length) console.warn('not in the select:', names.filter((n) => !order.includes(n)).join(' '));
    console.log(`${ids.length} of ${order.length} levels: ${ids.join(' ')}`);
    for (const id of ids) {
      const view = VIEWS[id];
      if (view?.keep) { console.log(`  ${id} ${titles[id] || ''}: keep (its picture is never retaken)`); continue; }
      if (!view) console.warn(`  ${id}: no view in ${VIEWS_FILE}: its start view`);
      await waitForLoad();
      const t0 = Date.now();
      let shot;
      try {
        shot = (await shootLevel(h, id, [view || {}])).shots[0];
      } catch (e) {
        console.error(`  ${id}: no picture (${String(e.message || e).slice(0, 200)})`);
        process.exitCode = 1;
        continue;
      }
      const raw = join(RAW, `${id}.png`);
      writeFileSync(raw, shot.png);
      const out = join(OUT, `${id}.jpg`);
      const r = spawnSync('python3', ['-c', ENCODE, raw, out, String(W), String(H), String(BUDGET)], { encoding: 'utf8' });
      if (r.status !== 0) throw new Error(`encode ${id}: ${r.stderr || r.stdout}`);
      const [q, bytes] = r.stdout.trim().split(/\s+/).map(Number);
      done.push(id);
      const moved = shot.at.want && Math.hypot(shot.at.want[0] - shot.at.target[0], shot.at.want[1] - shot.at.target[1]) > 0.05;
      console.log(`  ${id} ${titles[id] || ''}: target ${shot.at.target}${moved ? ` (wanted ${shot.at.want}: clamped)` : ''} yaw ${shot.at.yaw} zoom ${shot.at.zoom}, clock ${shot.at.clock} s, q${q}, ${bytes} B (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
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
  }
} finally {
  await h.close();
}
