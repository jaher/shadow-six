/**
 * Paris Burning (m21) in its place in the BEL campaign (user, 2026-12-04: "place m21 in the right spot in the
 * campaign"): 22 August 1944, between D-Day Kick Off (m14, 25 May) and The End of the Butcher (m15, 26 August), so
 * campaign number 15 in the Normandy chapter; m15–m20 keep their ids and become Missions 16–21. Everything keyed to a
 * mission (passwords, careers, the rank gate, music) follows the id, not the number (src/missions/bel-order.js).
 */
import { test, assert } from './lib.mjs';
import { BEL_ORDER, belNumber, belMissionAt, RANK_GATED_MISSION } from '../../src/missions/bel-order.js';
import { MISSIONS, CAMPAIGNS } from '../../src/missions/index.js';
import { Flow, CAREER_KEY, CAREER_VERSION } from '../../src/core/flow.js';
import { encodePassword, decodePassword } from '../../src/core/passwords.js';
import { partialStars, rankIndex, goldFrom } from '../../src/core/scoring.js';
import { CONFIG } from '../../src/config.js';
import { BEL_CATALOGUE, catalogueEntry } from '../../src/ui/catalogue.js';
import { CHAPTERS, chapterOf, campaignTheme, startCueFor, briefingCueFor, missionNumber } from '../../src/audio/music-cues.js';
import { groupMissions, missionNumber as debugNumber } from '../../src/debug/debug-options.js';
import { briefingHeadline } from '../../src/ui/briefing-text.js';
import { EventBus } from '../../src/core/events.js';

const ORDER = ['m01', 'm02', 'm03', 'm04', 'm05', 'm06', 'm07', 'm08', 'm09', 'm10', 'm11', 'm12', 'm13', 'm14', 'm21', 'm15', 'm16',
  'm17', 'm18', 'm19', 'm20'];

function fakeGame(missions) {
  const events = new EventBus();
  return {
    events, state: 'title', world: null, missionDef: null,
    async loadMission(id) {
      this.missionDef = missions.find((m) => m.id === id);
      this.world = { id };
      this.state = 'briefing';
      events.emit('game:state', { from: 'title', to: 'briefing' });
      return this.world;
    },
    start() { this.state = 'playing'; events.emit('game:state', { from: 'briefing', to: 'playing' }); },
    quitToTitle() { this.world = null; this.state = 'title'; events.emit('game:state', { from: 'x', to: 'title' }); },
  };
}
const belFlow = () => { const g = fakeGame(CAMPAIGNS.BEL); return new Flow(g, CAMPAIGNS.BEL, 'BEL'); };
const perfect = { clock: 1, commandos: [{ role: 'greenberet', hp: 200, maxHp: 200 }], stats: {} };
const poor = { clock: 99999, commandos: [{ role: 'greenberet', hp: 1, maxHp: 200 }], stats: {} };

/** A browser-like localStorage for the length of `fn` (the global is put back as it was). */
async function withStorage(seed, fn) {
  const was = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const m = new Map(Object.entries(seed));
  const ls = { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
  Object.defineProperty(globalThis, 'localStorage', { value: ls, configurable: true, writable: true });
  try { return await fn(m); } finally {
    if (was) Object.defineProperty(globalThis, 'localStorage', was); else delete globalThis.localStorage;
  }
}

test('BEL catalogue: 21 missions in chronological campaign order, Paris Burning (m21) 15th, between D-Day Kick Off and The End of the Butcher', () => {
  assert.deepEqual([...BEL_ORDER], ORDER);
  assert.deepEqual(CAMPAIGNS.BEL.map((m) => m.id), ORDER, 'the campaign list is the BEL order');
  assert.deepEqual(MISSIONS.filter((m) => m.campaign === 'BEL' && m.id !== 'm00').map((m) => m.id), ORDER, 'MISSIONS lists them in the same order');
  assert.deepEqual(BEL_CATALOGUE.map((c) => c.id), ORDER, 'the menus list them in the same order');
  assert.deepEqual(BEL_CATALOGUE.map((c) => c.n), ORDER.map((_, i) => i + 1), 'numbered 1–21');
  for (const c of BEL_CATALOGUE) assert.equal(c.title, MISSIONS.find((m) => m.id === c.id).title, `${c.id}: catalogue title = def title`);
  // chronological: every mission's date is on or after the one before it
  const dates = CAMPAIGNS.BEL.map((m) => m.date || null);
  for (let i = 1; i < ORDER.length; i++) if (dates[i] && dates[i - 1]) assert.ok(dates[i] >= dates[i - 1], `${ORDER[i]} (${dates[i]}) after ${ORDER[i - 1]} (${dates[i - 1]})`);
  const paris = CAMPAIGNS.BEL.find((m) => m.id === 'm21');
  assert.equal(paris.date, '1944-08-22');
  assert.ok(!paris.standalone && paris.number == null, 'Paris is a campaign mission, numbered by its place (no bonus flag, no own number)');
  assert.equal(catalogueEntry('m21').n, 15);
  assert.equal(catalogueEntry('m15').n, 16);
  assert.equal(catalogueEntry('m20').n, 21);
  assert.equal(belNumber('m21'), 15);
  assert.equal(belNumber('m00'), 0);
  assert.equal(belNumber('e01'), 0);
  assert.equal(belMissionAt(15), 'm21');
  assert.equal(belMissionAt(21), 'm20');
  assert.equal(belMissionAt(22), null);
});

test('BEL numbering: numberOf follows the campaign (m21 → 15, m15 → 16, m20 → 21), byNumber is its inverse, ids unchanged', () => {
  const f = belFlow();
  assert.equal(f.numberOf('m14'), 14);
  assert.equal(f.numberOf('m21'), 15);
  assert.equal(f.numberOf('m15'), 16);
  assert.equal(f.numberOf('m19'), 20);
  assert.equal(f.numberOf('m20'), 21);
  assert.equal(f.numberOf('m00'), 0, 'the sandbox is no campaign mission');
  ORDER.forEach((id, i) => {
    assert.equal(f.numberOf(id), i + 1, id);
    assert.equal(f.byNumber(i + 1).id, id, `byNumber(${i + 1})`);
  });
  assert.equal(f.byNumber(22), null);
  // what the player reads: the briefing's title card, the debug level select
  assert.match(briefingHeadline(MISSIONS.find((m) => m.id === 'm21')), /^Mission 15\. Paris Burning\. /);
  assert.match(briefingHeadline(MISSIONS.find((m) => m.id === 'm15')), /^Mission 16\. The End of the Butcher\. /);
  assert.match(briefingHeadline(MISSIONS.find((m) => m.id === 'm20')), /^Mission 21\. Operation Valhalla\. /);
  const bel = groupMissions(MISSIONS).find((g) => g.id === 'BEL');
  assert.deepEqual(bel.missions.map((m) => m.id), ORDER, 'debug level select: BEL in campaign order');
  assert.deepEqual(bel.missions.map((m) => m.n), ORDER.map((_, i) => i + 1));
  assert.equal(debugNumber({ id: 'e03', number: 3, campaign: 'BCD' }), 3, 'LIGHTS OUT keeps its own numbers');
});

test('BEL progression: m14 → m21 → m15 → … → m19, then Operation Valhalla (m20) behind the Captain gate, then the epilogue', async () => {
  const f = belFlow();
  const chain = ORDER.map((id) => f.nextMissionId(id));
  assert.deepEqual(chain, [...ORDER.slice(1), null], 'each mission leads to the next in campaign order; m20 ends it');
  assert.equal(f.nextMissionId('m14'), 'm21');
  assert.equal(f.nextMissionId('m21'), 'm15');
  assert.equal(f.nextMissionId('m19'), 'm20');
  assert.equal(f.nextMissionId('m20'), null);
  // a real career: win every mission from M1 in turn; Paris is locked until D-Day Kick Off is won
  const missions = CAMPAIGNS.BEL;
  assert.ok(f.unlocked('m01') && !f.unlocked('m21') && !f.unlocked('m15'), 'Paris is no longer an always-open bonus mission');
  await f.startMission('m01');
  for (const id of ORDER.slice(0, -2)) { // m01 … m18, perfect runs (Captain long before the gate)
    assert.equal(f.current, id);
    f.begin();
    const out = f.onMissionEnd(true, perfect, missions.find((m) => m.id === id));
    const nid = f.nextMissionId(id);
    assert.ok(f.unlocked(nid), `${id} won → ${nid} open`);
    assert.equal(decodePassword(out.password).mission, +nid.slice(1), `${id}'s debrief password opens ${nid} (its id's slot)`);
    if (id === 'm14') assert.ok(!f.unlocked('m15'), 'winning D-Day Kick Off opens Paris, not The End of the Butcher');
    await f.next();
    assert.equal(f.current, nid, `NEXT MISSION after ${id} briefs ${nid}`);
    assert.equal(f.state, 'briefing');
  }
  assert.equal(f.current, 'm19');
  const g = f.onMissionEnd(true, perfect, missions.find((m) => m.id === 'm19'));
  assert.ok(rankIndex(f.gold) >= CONFIG.mission.m20MinRank);
  assert.ok(f.unlocked('m20') && !g.epilogue);
  await f.next();
  assert.equal(f.current, 'm20', 'a Captain goes on to Operation Valhalla');
  f.onMissionEnd(true, perfect, missions.find((m) => m.id === 'm20'));
  assert.equal(await f.next(), null);
  assert.equal(f.state, 'epilogue', 'after Operation Valhalla: the epilogue');
});

test('§8.2 rank gate is keyed to Operation Valhalla (id m20), not to a campaign number', async () => {
  assert.equal(RANK_GATED_MISSION, 'm20');
  const f = belFlow();
  assert.ok(f.rankGated('m20') && !f.rankGated('m19') && !f.rankGated('m21'));
  // Lieutenant + 5 after M19: Operation Valhalla stays shut, the campaign ends with the epilogue
  f.enterPassword(encodePassword('BEL', 19, 5, 4));
  assert.ok(f.unlocked('m19') && f.unlocked('m21') && !f.unlocked('m20'));
  f.current = 'm19';
  const out = f.onMissionEnd(true, poor, CAMPAIGNS.BEL.find((m) => m.id === 'm19'));
  assert.ok(rankIndex(f.gold) < CONFIG.mission.m20MinRank);
  assert.equal(out.epilogue, true);
  assert.equal(out.password, null);
  assert.ok(!f.unlocked('m20'));
  assert.equal(await f.next(), null);
  assert.equal(f.state, 'epilogue');
  // the mission numbered 20 (m19) is not gated: a Lieutenant who wins m18 goes on to it
  const f2 = belFlow();
  f2.enterPassword(encodePassword('BEL', 18, 0, 0));
  const o2 = f2.onMissionEnd(true, poor, CAMPAIGNS.BEL.find((m) => m.id === 'm18'));
  assert.ok(f2.unlocked('m19') && !o2.epilogue, 'Frustrate Retaliation (number 20) opens for a Lance-Corporal');
  // the Valhalla password always opens it, whatever the rank
  const f3 = belFlow();
  assert.equal(f3.enterPassword(encodePassword('BEL', 20, 0, 0)), 'm20');
  assert.ok(ORDER.every((id) => f3.unlocked(id)), 'and every mission before it, Paris included');
});

test('§8.3 passwords: every code opens the mission it opened before Paris joined (by id), Paris has its own', () => {
  // codes from the pre-Paris codec (master e8d4a6d4a, passwords.js unchanged since): slot = the id's number
  const OLD = { THHCG: ['m02', 0, 0], '7VEBX': ['m07', 2, 3], 34884: ['m14', 4, 4], '5ZM85': ['m15', 3, 5], LTMH8: ['m16', 1, 6],
    '6NEKW': ['m19', 5, 4], XDL74: ['m20', 0, 5], 'UQ*JQ': ['m20', 0, 0] };
  for (const [code, [id, stars, rank]] of Object.entries(OLD)) {
    const f = belFlow();
    assert.equal(f.enterPassword(code), id, `${code} still opens ${id}`);
    assert.equal(f.gold, goldFrom(rank, stars), `${code} restores the career`);
    assert.equal(f.passwordFor(id), code, `${id} is still issued ${code}`);
  }
  // every BEL mission from M2 has a code of its own, one per id, and it round-trips
  const f = belFlow();
  f.gold = 33;
  const seen = new Map();
  for (const id of ORDER.slice(1)) {
    const code = f.passwordFor(id);
    assert.ok(code && !seen.has(code), `${id}: a code of its own`);
    seen.set(code, id);
    assert.equal(f.passwordFor(f.numberOf(id)), code, `${id}: by campaign number too`);
    const g = belFlow();
    assert.equal(g.enterPassword(code), id);
    assert.ok(ORDER.slice(0, ORDER.indexOf(id) + 1).every((x) => g.unlocked(x)), `${id}: every mission before it opens`);
    assert.ok(ORDER.slice(ORDER.indexOf(id) + 1).every((x) => !g.unlocked(x)), `${id}: none after it`);
  }
  assert.equal(f.passwordFor('m01'), null, 'none for mission 1');
  assert.equal(f.passwordFor('m00'), null, 'none for the sandbox');
  const paris = f.passwordFor('m21');
  assert.deepEqual(decodePassword(paris), { campaign: 'BEL', mission: 21, stars: partialStars(33), rank: rankIndex(33) });
  assert.equal(belFlow().enterPassword(paris), 'm21');
  assert.equal(encodePassword('BEL', 22, 0, 0), null);
  // the Paris slot (seq 40) is clear of LIGHTS OUT's codes, Easy included
  for (let n = 1; n <= 10; n++) for (const d of ['easy', 'hard']) {
    const c = encodePassword('BCD', n, 0, 6, d);
    if (c) assert.equal(decodePassword(c).campaign, 'BCD');
  }
  assert.equal(belFlow().enterPassword(encodePassword('BCD', 1 + 1, 0, 6)), null, 'a LIGHTS OUT code is no BEL code');
});

test('career save from before Paris joined (v1): no progress lost, nothing opened too early, Paris added past it', async () => {
  const key = `${CAREER_KEY}.BEL`;
  const load = (rec) => withStorage({ [key]: JSON.stringify(rec) }, (m) => {
    const f = new Flow(fakeGame(CAMPAIGNS.BEL), CAMPAIGNS.BEL, 'BEL', { persist: true });
    f.saveCareer();
    return { f, saved: JSON.parse(m.get(key)) };
  });
  // reached The End of the Butcher (m15) before: Paris (now before it) opens too
  const a = await load({ campaign: 'BEL', gold: 41, unlocked: ['m01', 'm02', 'm03', 'm04', 'm05', 'm06', 'm07', 'm08', 'm09', 'm10', 'm11', 'm12', 'm13', 'm14', 'm15'], current: 'm15' });
  assert.equal(a.f.gold, 41);
  assert.equal(a.f.current, 'm15');
  assert.ok(ORDER.slice(0, 16).every((id) => a.f.unlocked(id)), 'm01–m14, Paris and m15 open');
  assert.ok(!a.f.unlocked('m16'), 'nothing after it');
  assert.equal(a.saved.v, CAREER_VERSION, 'saved again in the new format');
  assert.ok(a.saved.unlocked.includes('m21'));
  // further on (m18): Paris opens as well
  const b = await load({ campaign: 'BEL', gold: 50, unlocked: [...ORDER.filter((id) => id !== 'm21' && +id.slice(1) <= 18)], current: 'm18' });
  assert.ok(b.f.unlocked('m21') && b.f.unlocked('m18') && !b.f.unlocked('m19'));
  // only as far as D-Day Kick Off: Paris stays shut (it opens when M14 is won), and so does everything after it
  const c = await load({ campaign: 'BEL', gold: 30, unlocked: ORDER.slice(0, 14), current: 'm21' });
  assert.ok(c.f.unlocked('m14') && !c.f.unlocked('m21') && !c.f.unlocked('m15'), 'a bonus-era Paris play opens nothing');
  assert.equal(c.f.nextMissionId('m14'), 'm21');
  const d = await load({ campaign: 'BEL', gold: 3, unlocked: ['m01', 'm02'] });
  assert.deepEqual(ORDER.filter((id) => d.f.unlocked(id)), ['m01', 'm02'], 'an early career is unchanged');
  // the finished campaign (old saves had m21 after m20): all 21 open
  const e = await load({ campaign: 'BEL', gold: 60, unlocked: [...ORDER], current: 'm20' });
  assert.ok(ORDER.every((id) => e.f.unlocked(id)));
  // a v2 record is taken as it is (no migration): Paris locked unless listed
  const v2 = await load({ v: 2, campaign: 'BEL', gold: 41, unlocked: ORDER.filter((id) => id !== 'm21' && +id.slice(1) <= 15) });
  assert.ok(!v2.f.unlocked('m21'), 'the migration only runs on old records');
  // a LIGHTS OUT career is never touched by it
  const lo = new Flow(fakeGame([]), [{ id: 'e01', number: 1 }, { id: 'e02', number: 2 }], 'BCD');
  lo.deserialize({ campaign: 'BCD', gold: 36, unlocked: ['e01', 'e02'] });
  assert.deepEqual([...lo._unlocked].sort(), ['e01', 'e02']);
});

test('music: Paris Burning plays in the Normandy chapter; chapters tile the campaign by number', () => {
  assert.equal(chapterOf('m21').id, 'normandy');
  assert.equal(chapterOf({ id: 'm21', theater: 'temperate' }).id, 'normandy', 'the chapter, not the temperate terrain, decides');
  assert.equal(campaignTheme(catalogueEntry('m21')), 'campaign_normandy');
  assert.equal(startCueFor({ id: 'm21' }), 'start_3');
  assert.deepEqual(CHAPTERS.find((c) => c.id === 'normandy').missions, ['m13', 'm14', 'm21', 'm15']);
  assert.deepEqual(CHAPTERS.flatMap((c) => c.missions), ORDER, 'every BEL mission in exactly one chapter, in order');
  assert.deepEqual(CHAPTERS.map((c) => [c.from, c.to]), [[1, 7], [8, 12], [13, 16], [17, 19], [20, 21]]);
  for (const c of CHAPTERS) for (const id of c.missions) assert.equal(chapterOf(id), c, id);
  assert.equal(missionNumber('m21'), 15);
  assert.equal(missionNumber('m15'), 16);
  assert.equal(missionNumber({ id: 'm20' }), 21);
  // the three briefing loops rotate through the campaign as played: no two missions in a row share one
  for (let i = 1; i < ORDER.length; i++) assert.notEqual(briefingCueFor({ id: ORDER[i] }), briefingCueFor({ id: ORDER[i - 1] }), `${ORDER[i - 1]} → ${ORDER[i]}`);
  // the map table's prefetch (catalogue entry) and the briefing (def) pick the same loop
  for (const c of BEL_CATALOGUE) assert.equal(briefingCueFor(c), briefingCueFor(MISSIONS.find((m) => m.id === c.id)), c.id);
});
