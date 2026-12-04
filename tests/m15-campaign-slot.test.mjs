/**
 * Paris Burning (m15) in its place in the BEL campaign (user, 2026-12-04: "place m21 in the right spot in the
 * campaign", its id before the renumbering of the same day): the map table pins it 15th, in the Normandy chapter between D-Day Kick Off and The End of the Butcher,
 * and the real game goes from D-Day Kick Off's debrief, (N)EXT MISSION, to Paris's briefing ("Mission 15"), then from
 * Paris's debrief to The End of the Butcher's ("Mission 16"). Unit side: tests/unit/bel-campaign-order.test.mjs.
 * M15_SHOTS=<dir> saves the map table, the debriefs and the briefings there (JPEG).
 */
import { join } from 'node:path';
import { mkdirSync } from 'node:fs';

export const timeout = 900_000; // three mission loads, Paris among them

const SHOTS = process.env.M15_SHOTS || '';
const shot = async (page, t, name, clip = null) => {
  if (!SHOTS) return t.shot(name);
  mkdirSync(SHOTS, { recursive: true });
  return page.screenshot({ path: join(SHOTS, `${name}.jpg`), type: 'jpeg', quality: 82, ...(clip ? { clip } : null) });
};
const key = (page, code) => page.evaluate((c) => {
  const k = c === 'Escape' ? 'Escape' : c === 'Space' ? ' ' : c.replace(/^(Key|Digit)/, '').toLowerCase();
  document.body.dispatchEvent(new KeyboardEvent('keydown', { code: c, key: k, bubbles: true, cancelable: true }));
  window.__game.render();
}, code);
const briefing = (page) => page.evaluate(() => {
  const G = window.__game.game, b = document.querySelector('.ui-briefing');
  return { id: G.missionDef?.id, state: G.state, kicker: b?.querySelector('.head .kicker')?.textContent || '', title: b?.querySelector('.title')?.getAttribute('aria-label') || '' };
});

/** Play `id` to a win from its briefing and open the debrief: its footer and password. */
async function winToDebrief(page) {
  await key(page, 'Escape'); // part 1 → the Colonel's tour
  await key(page, 'Escape'); // → playing
  await page.waitForFunction(() => window.__game.game.state === 'playing', null, { timeout: 20_000 });
  await page.evaluate(() => {
    const G = window.__game.game;
    G.world.clock = 120;
    G._endMission(true, 'objectives complete');
    window.__game.render();
  });
  await key(page, 'Space'); // the win card → the debrief
  await page.waitForTimeout(300);
  return page.evaluate(() => {
    const e = document.querySelector('.ui-end');
    return {
      debrief: /debrief/.test(e?.className || ''),
      buttons: [...e.querySelectorAll('.mk-footer .mk-row')].map((b) => b.textContent),
      next: window.__game.game.hud.nextMissionId(),
      password: window.__game.game.flow.last?.password || '',
    };
  });
}

export default async function m15CampaignSlot(page, t) {
  // ---- the map table: a career that has reached Paris (its own password)
  const opened = await page.evaluate(() => {
    const G = window.__game.game, f = G.flows.BEL, s = G.hud.screens;
    const id = f.enterPassword(f.passwordFor('m15'));
    s.openSinglePlayer();
    s.kit.activate(0); // BEHIND ENEMY LINES
    return id;
  });
  await page.waitForFunction(() => document.querySelector('.mk-host .mk-card:not(.leaving) .mk-title')?.textContent === 'BEHIND ENEMY LINES', null, { timeout: 10_000 });
  const bel = await page.evaluate(() => {
    const kit = window.__game.game.hud.kit, cc = document.querySelector('.mk-host .mk-card:not(.leaving)');
    const rows = [...cc.querySelectorAll('.mk-list .mk-row')].map((r) => r.textContent);
    kit.activate(rows.findIndex((r) => /MISSION SELECT/.test(r))); // MISSION SELECT
    return { rows, cards: [...document.querySelectorAll('.mk-host .mk-card')].map((c) => `${c.dataset.card}:${c.className}`) };
  });
  t.log(JSON.stringify(bel));
  await page.waitForSelector('.mk-maptable .mk-mapsheet .mk-pin', { state: 'attached', timeout: 10_000 });
  const mt = await page.evaluate((opened) => {
    const cc = document.querySelector('.mk-maptable');
    const pins = [...cc.querySelectorAll('.mk-mapsheet .mk-pin')];
    return {
      opened,
      on: cc.querySelector('.mk-tabbtn.on')?.dataset.campaign,
      ids: pins.map((b) => b.dataset.id).join(),
      nums: pins.map((b) => b.querySelector('.mk-pinnum')?.textContent).join(),
      states: Object.fromEntries(pins.map((b) => [b.dataset.id, ['next', 'reached', 'locked'].find((k) => b.classList.contains(k)) || ''])),
      card: cc.querySelector('.mk-mapcard')?.textContent || '',
    };
  }, opened);
  t.log(JSON.stringify(mt).slice(0, 600));
  t.equal(mt.opened, 'm15', 'the Paris password opens Paris');
  t.equal(mt.on, 'BEL');
  t.equal(mt.ids, 'm01,m02,m03,m04,m05,m06,m07,m08,m09,m10,m11,m12,m13,m14,m15,m16,m17,m18,m19,m20,m21', 'Paris pinned 15th');
  t.equal(mt.nums, Array.from({ length: 21 }, (_, i) => i + 1).join(), 'numbers 1–21 in campaign order');
  t.equal(mt.states.m15, 'next', 'Paris is the next mission (the red flag)');
  t.equal(mt.states.m14, 'reached');
  t.equal(mt.states.m16, 'locked', 'The End of the Butcher waits for Paris');
  t(/^MISSION 15\s*Paris Burning/i.test(mt.card), `the typed card: ${mt.card.slice(0, 60)}`);
  await page.waitForTimeout(700); // the sheet's slide-in
  await shot(page, t, 'maptable-paris-15');
  const sheet = await page.evaluate(() => {
    const r = document.querySelector('.mk-maptable .mk-mapsheet').getBoundingClientRect();
    return { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) };
  });
  if (SHOTS && sheet.width > 0) await shot(page, t, 'maptable-sheet', sheet);
  // focus The End of the Butcher: Mission 16, same Normandy chapter
  const m16 = await page.evaluate(() => {
    const kit = window.__game.game.hud.kit;
    kit.focus(kit.top.rows.findIndex((r) => r.id === 'm16'));
    return document.querySelector('.mk-maptable .mk-mapcard')?.textContent || '';
  });
  t(/^MISSION 16\s*The End of the Butcher/i.test(m16), `m16's card: ${m16.slice(0, 60)}`);
  await key(page, 'Escape');

  // ---- D-Day Kick Off's debrief → (N)EXT MISSION → Paris's briefing
  await page.evaluate(() => window.__game.game.hud.startMission('m14'));
  await page.waitForFunction(() => window.__game.game.state === 'briefing' && window.__game.game.missionDef?.id === 'm14', null, { timeout: 240_000 });
  t.equal((await briefing(page)).kicker, 'Mission 14');
  let d = await winToDebrief(page);
  t.log(JSON.stringify(d));
  t(d.debrief, 'M14 debrief');
  t.equal(d.next, 'm15', 'after D-Day Kick Off comes Paris Burning');
  t(d.buttons.includes('(N)EXT MISSION') && !d.buttons.includes('(E)PILOGUE'), `M14 debrief footer: ${d.buttons.join(' | ')}`);
  t.equal(await page.evaluate((code) => {
    const f = window.__game.game.flows.BEL, x = new f.constructor(null, f.missions, 'BEL');
    return x.enterPassword(code);
  }, d.password), 'm15', 'M14\'s password opens Paris');
  await shot(page, t, 'debrief-m14-next');
  await key(page, 'KeyN');
  await page.waitForFunction(() => window.__game.game.state === 'briefing' && window.__game.game.missionDef?.id === 'm15'
    && !!document.querySelector('.ui-briefing .head .kicker')?.textContent, null, { timeout: 400_000 }); // (after the loading screen)
  let b = await briefing(page);
  t.log(JSON.stringify(b));
  t.equal(b.kicker, 'Mission 15', 'Paris\'s briefing reads Mission 15');
  t.equal(b.title, 'Paris Burning');
  await page.waitForTimeout(600);
  await shot(page, t, 'briefing-m15-mission15');

  // ---- Paris's debrief → (N)EXT MISSION → The End of the Butcher's briefing
  d = await winToDebrief(page);
  t.log(JSON.stringify(d));
  t.equal(d.next, 'm16', 'after Paris Burning comes The End of the Butcher');
  t(d.buttons.includes('(N)EXT MISSION'), `Paris debrief footer: ${d.buttons.join(' | ')}`);
  t.equal(await page.evaluate((code) => {
    const f = window.__game.game.flows.BEL, x = new f.constructor(null, f.missions, 'BEL');
    return x.enterPassword(code);
  }, d.password), 'm16', 'Paris\'s password opens The End of the Butcher');
  await shot(page, t, 'debrief-m15-next');
  await key(page, 'KeyN');
  await page.waitForFunction(() => window.__game.game.state === 'briefing' && window.__game.game.missionDef?.id === 'm16'
    && !!document.querySelector('.ui-briefing .head .kicker')?.textContent, null, { timeout: 400_000 }); // (after the loading screen)
  b = await briefing(page);
  t.log(JSON.stringify(b));
  t.equal(b.kicker, 'Mission 16', 'The End of the Butcher is Mission 16');
  t.equal(b.title, 'The End of the Butcher');
  await page.waitForTimeout(600);
  await shot(page, t, 'briefing-m16-mission16');
}
