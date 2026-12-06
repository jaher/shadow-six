/**
 * Debug level select thumbnails in the real game (src/debug/debug-thumbs.js; user 2026-12-05: "Screenshots in debug
 * session should be reassigned [and] retake[n]", then "retake the screenshots for each mission except the Paris
 * burning one": every level ships a curated showcase picture, which a live capture must never replace):
 *   - a tile shows the shipped assets/ui/debug-thumbs/<id>.jpg, even over a live capture of this very build; a debug
 *     play of a level the shipped set covers takes no capture (and fetches no picture, only the small index);
 *   - a level without a shipped picture (a dev / test map: simulated here by taking m00 out of the page's index) is
 *     captured 2.5 s into a debug play when its record is not this build's (cheap: one drawImage and the toBlob call
 *     on the main thread), and its tile shows that capture; a capture of this build is not retaken;
 *   - captures from before the 2026-12-04 renumbering (bare data URLs: dbg:m15 holds The End of the Butcher), from
 *     another build, or of a level the shipped set covers are never shown, and the select's first opening deletes them.
 */
export const timeout = 150000;

/** IndexedDB 'shadowsix-ui' / 'thumbs' (src/ui/thumbs.js) from the page: put entries, or read every dbg: record. */
async function idb(page, put = null) {
  return page.evaluate(async (put) => {
    const db = await new Promise((res, rej) => {
      const r = indexedDB.open('shadowsix-ui', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('thumbs');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    try {
      if (put) {
        await new Promise((res, rej) => {
          const tx = db.transaction('thumbs', 'readwrite');
          for (const [k, v] of put) tx.objectStore('thumbs').put(v, k);
          tx.oncomplete = res;
          tx.onerror = () => rej(tx.error);
        });
        return null;
      }
      return await new Promise((res) => {
        const out = {};
        const rq = db.transaction('thumbs').objectStore('thumbs').openCursor();
        rq.onsuccess = () => {
          const c = rq.result;
          if (!c) return res(out);
          if (String(c.key).startsWith('dbg:')) out[c.key] = typeof c.value === 'string' ? { legacy: true } : { stamp: c.value?.stamp, at: c.value?.at, url: String(c.value?.url).slice(0, 23) };
          c.continue();
        };
      });
    } finally {
      db.close();
    }
  }, put);
}

export default async function debugThumbs(page, t) {
  const url = t.harness.url;
  const T0 = Date.now();
  const step = (n) => t.log(`${n} @${((Date.now() - T0) / 1000).toFixed(1)} s`);
  const thumbReqs = [];
  page.on('request', (r) => { if (/\/debug-thumbs\//.test(r.url())) thumbReqs.push(r.url()); });
  const pics = () => thumbReqs.filter((u) => /\.jpg/.test(u));
  const playing = (id) => page.waitForFunction((id) => window.shadowSix?.state === 'playing' && window.shadowSix.missionDef?.id === id
    && !window.shadowSix.debug.mode._launching, id, { timeout: 70000 });

  step('1. old captures');
  // what an older session left: a capture from before the renumbering (a bare data URL filed under the old id), one
  // from another build, and a bare one for the level about to be played
  const legacy = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 240; c.height = 135;
    const x = c.getContext('2d');
    x.fillStyle = '#b01010'; x.fillRect(0, 0, 240, 135);
    x.fillStyle = '#fff'; x.font = 'bold 22px sans-serif'; x.fillText('OLD CAPTURE', 40, 75);
    return c.toDataURL('image/jpeg', 0.7);
  });
  await idb(page, [['dbg:m15', legacy], ['dbg:m16', { url: legacy, stamp: 'ids2:0000000000', at: 1 }], ['dbg:m00', legacy]]);

  step('2. debug play (deep link) of a level with a shipped picture: no capture, no picture fetched');
  await page.goto(`${url}/index.html?debug&mission=m00`);
  await playing('m00');
  const stamp = await page.evaluate(() => window.shadowSix.debug.mode.thumbStamp);
  const build = await page.evaluate(() => window.__SS_BUILD__?.v ?? null);
  t(build ? stamp === `ids2:${build}` : /^ids2:dev-[a-z0-9]+$/.test(stamp), `stamp: the web build's commit, or one per dev page load (${stamp})`);
  await page.waitForTimeout(4000); // (past the capture's 2.5 s)
  let store = await idb(page);
  t(store['dbg:m00']?.legacy, `m00 (shipped) is not captured: its record is still the old one (${JSON.stringify(store['dbg:m00'])})`);
  t(thumbReqs.some((u) => /thumbs\.json/.test(u)), 'the play asked the shipped index');
  t.equal(pics().length, 0, `no shipped picture fetched before the select opens (${pics().slice(0, 3)})`);
  // a capture of this very build of a shipped level (an older version of the game kept capturing every level)
  await idb(page, [['dbg:m16', { url: legacy, stamp, at: 2 }]]);

  step('3. a level without a shipped picture: captured, with this build\'s stamp');
  const index = await page.evaluate(async () => {
    const m = window.shadowSix.debug.mode;
    const real = await m._shippedThumbs();
    const ids = { ...real.ids };
    delete ids.m00; // (as a dev / test map the shipped set does not cover)
    m._thumbIndex = Promise.resolve({ ...real, ids });
    return real;
  });
  t(index?.ids?.m00 && index.ids.m15, 'the shipped index lists m00 and m15');
  await page.evaluate(() => window.shadowSix.debug.mode.launch('m00', { instant: true }));
  let rec = null;
  for (let k = 0; k < 40 && rec?.stamp !== stamp; k++) { await page.waitForTimeout(250); rec = (await idb(page))['dbg:m00']; }
  t(rec?.stamp === stamp && rec.url.startsWith('data:image/jpeg;base64'), `m00 (not shipped) captured with this build's stamp (${JSON.stringify(rec)})`);
  const ms = await page.evaluate(() => window.shadowSix.debug.mode.lastThumbMs);
  t.log(`capture main-thread ${ms?.toFixed(2)} ms`);
  t(ms != null && ms < 16, `the capture is cheap (${ms} ms main thread)`);
  t.equal(pics().length, 0, 'still no shipped picture fetched');
  const before = await idb(page);
  t(before['dbg:m15']?.legacy && before['dbg:m16']?.stamp === stamp, 'the old records are still there before the select opens');

  step('4. select: the shipped picture, else this build\'s capture; old and covered records dropped');
  await page.keyboard.press('F10');
  await page.waitForFunction(() => {
    const th = [...document.querySelectorAll('#dbg-select .dbg-thumb')];
    return th.length > 20 && th.every((x) => x.dataset.thumb);
  }, null, { timeout: 15000 });
  const tiles = await page.evaluate(() => [...document.querySelectorAll('#dbg-select .dbg-tile')].map((b) => {
    const th = b.querySelector('.dbg-thumb');
    return { id: b.dataset.mission, kind: th.dataset.thumb, bg: th.style.backgroundImage };
  }));
  const m00 = tiles.find((x) => x.id === 'm00');
  t(m00?.kind === 'live' && m00.bg.startsWith('url("data:image/jpeg'), `m00 (not shipped) shows its live capture (${m00?.kind})`);
  const bad = tiles.filter((x) => x.id !== 'm00' && (x.kind !== 'shipped' || !x.bg.includes(`debug-thumbs/${x.id}.jpg?h=`)));
  t(!bad.length, `every other tile shows its own shipped thumbnail (${bad.map((x) => `${x.id}:${x.kind}`).join(' ')})`);
  t(!tiles.find((x) => x.id === 'm16').bg.includes('data:'), 'm16: the shipped picture wins over a capture of this build');
  t(!tiles.find((x) => x.id === 'm15').bg.includes('data:'), 'm15: the old capture is not shown');
  t(tiles.find((x) => x.id === 'm15').bg.includes(`m15.jpg?h=${index.ids.m15}`), 'm15 shows its kept picture');
  const sizes = await page.evaluate((urls) => Promise.all(urls.map((u) => new Promise((res) => {
    const i = new Image();
    i.onload = () => res([u, i.naturalWidth, i.naturalHeight]);
    i.onerror = () => res([u, 0, 0]);
    i.src = u;
  }))), tiles.filter((x) => x.kind === 'shipped').map((x) => /url\("(.+)"\)/.exec(x.bg)[1]));
  const broken = sizes.filter(([, w, h]) => w !== 480 || h !== 270);
  t(!broken.length, `every shipped thumbnail loads at 480×270 (${broken.map((x) => x.join(' ')).join(', ')})`);
  t(pics().length > 0, `the select fetched the pictures (${thumbReqs.length})`);
  const swept = await page.evaluate(() => window.shadowSix.debug.mode.thumbSweep);
  t(swept.includes('dbg:m15') && swept.includes('dbg:m16') && !swept.includes('dbg:m00'), `the stale and covered records are deleted (${swept})`);
  const after = await idb(page);
  t(!after['dbg:m15'] && !after['dbg:m16'] && after['dbg:m00']?.stamp === stamp, `store after the sweep: ${Object.keys(after)}`);
  await t.shot('debug-thumbs-select');

  step('5. a new build: the next debug play retakes; a current capture is not retaken');
  await page.evaluate(() => { const m = window.shadowSix.debug.mode; m.close(); m.thumbStamp = 'ids2:nextbuild00'; });
  await page.evaluate(() => window.shadowSix.debug.mode.launch('m00', { instant: true }));
  rec = null;
  for (let k = 0; k < 40 && rec?.stamp !== 'ids2:nextbuild00'; k++) { await page.waitForTimeout(250); rec = (await idb(page))['dbg:m00']; }
  t(rec?.stamp === 'ids2:nextbuild00', `retaken under the new stamp (${JSON.stringify(rec)})`);
  await page.evaluate(() => window.shadowSix.debug.mode.launch('m00', { instant: true }));
  await playing('m00');
  await page.waitForTimeout(3500);
  const again = (await idb(page))['dbg:m00'];
  t(again?.at === rec.at, `a capture of this build is kept, not retaken (${rec.at} → ${again?.at})`);

  step('6. options that change the look take no capture');
  await page.evaluate(() => { const m = window.shadowSix.debug.mode; m.thumbStamp = 'ids2:nextbuild01'; m.setOption('timeOfDay', 'dusk'); });
  await page.evaluate(() => window.shadowSix.debug.mode.launch('m00', { instant: true }));
  await playing('m00');
  await page.waitForTimeout(3500);
  const dusk = (await idb(page))['dbg:m00'];
  t(dusk?.stamp === 'ids2:nextbuild00', `no capture at dusk (${dusk?.stamp})`);
  await page.evaluate(() => localStorage.removeItem('shadowsix.debug.options'));
}
