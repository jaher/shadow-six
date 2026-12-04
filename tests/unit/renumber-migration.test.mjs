/**
 * @renumber-skip (the records below are written on the OLD ids on purpose: they are what older versions stored)
 *
 * The BEL renumbering of 2026-12-04 (user: "Needs rename, its not m21 anymore", "And all m15+ ones too, rename"):
 * m21 → m15 Paris Burning, m15 → m16 The End of the Butcher … m20 → m21 Operation Valhalla (src/core/mission-ids.js,
 * tools/dev/renumber-bel-missions.mjs, docs/MISSION-IDS.md). What older versions stored must mean the same missions:
 *   - every password issued by any earlier version (here: all 60 codes master fc3c57b20 issued for slots 2–21 at three
 *     careers; the pre-Paris codec issued the same codes for slots 2–20) opens the same mission with the same career,
 *     and the same mission is still issued the same code;
 *   - careers v1 (before Paris joined the campaign) and v2 (fc3c57b20) load with the same missions open and the same
 *     current mission as fc3c57b20 loaded them (titles measured on fc3c57b20 with these very records), once;
 *   - quick / slot / auto saves (snapshot v1) and the profiles' last operation name the same mission;
 *   - the renumbering script maps only mission-id contexts, in one pass, and runs once.
 */
import { test, assert } from './lib.mjs';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RENUMBERED, LEGACY_ID, migrateMissionId, legacyId, seedKey, passwordSlot } from '../../src/core/mission-ids.js';
import { RENUMBER, mapLine, mapPath, mapText, mapPatch, mapFileContent, renumberTree, treeState } from '../../tools/dev/renumber-bel-missions.mjs';
import { Flow, CAREER_KEY, CAREER_VERSION } from '../../src/core/flow.js';
import { goldFrom } from '../../src/core/scoring.js';
import { decodePassword } from '../../src/core/passwords.js';
import { CAMPAIGNS, MISSIONS } from '../../src/missions/index.js';
import { BEL_ORDER } from '../../src/missions/bel-order.js';
import { migrateSnapshot, listSlots, restore, SAVE_VERSION, SLOT_KEY } from '../../src/save.js';
import { Profiles, PROFILES_KEY } from '../../src/ui/profiles.js';

/** The titles of the old ids (fc3c57b20 and every version before it). */
const OLD_TITLES = {
  m14: 'D-Day Kick Off', m15: 'The End of the Butcher', m16: 'Stop Wildfire', m17: 'Before Dawn',
  m18: 'The Force of Circumstance', m19: 'Frustrate Retaliation', m20: 'Operation Valhalla', m21: 'Paris Burning',
};
const title = (id) => MISSIONS.find((m) => m.id === id)?.title ?? null;
const fakeGame = () => ({ events: { on: () => () => {}, emit() {} } });
const belFlow = () => new Flow(fakeGame(), CAMPAIGNS.BEL, 'BEL');
const openTitles = (f) => CAMPAIGNS.BEL.filter((m) => f.unlocked(m.id)).map((m) => m.title);
const prefixTitles = (n) => CAMPAIGNS.BEL.slice(0, n).map((m) => m.title);

/** A browser-like localStorage for the length of `fn` (the global is put back as it was). */
function withStorage(seed, fn) {
  const was = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const m = new Map(Object.entries(seed));
  const ls = { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
  Object.defineProperty(globalThis, 'localStorage', { value: ls, configurable: true, writable: true });
  const done = () => { if (was) Object.defineProperty(globalThis, 'localStorage', was); else delete globalThis.localStorage; };
  try {
    const r = fn(m, ls);
    if (r && typeof r.then === 'function') return r.finally(done);
    done();
    return r;
  } catch (err) { done(); throw err; }
}

test('renumbering table: the script and the game agree; a bijection of m15–m21; every old id names the same mission', () => {
  assert.deepEqual({ ...RENUMBER }, { ...RENUMBERED });
  assert.deepEqual(RENUMBERED, { m21: 'm15', m15: 'm16', m16: 'm17', m17: 'm18', m18: 'm19', m19: 'm20', m20: 'm21' });
  assert.deepEqual(Object.keys(RENUMBERED).sort(), Object.values(RENUMBERED).sort(), 'the same seven ids, permuted');
  for (const [o, n] of Object.entries(RENUMBERED)) {
    assert.equal(title(n), OLD_TITLES[o], `${o} → ${n}: ${OLD_TITLES[o]}`);
    assert.equal(LEGACY_ID[n], o);
  }
  assert.equal(title('m14'), OLD_TITLES.m14, 'm01–m14 keep their ids');
  // ids are campaign numbers again
  BEL_ORDER.forEach((id, i) => assert.equal(id, `m${String(i + 1).padStart(2, '0')}`));
  assert.equal(belFlow().numberOf('m15'), 15);
  assert.equal(CAREER_VERSION, 3);
  assert.equal(SAVE_VERSION, 2);
});

test('mission-ids helpers: migrate, legacy id, seed key, password slot', () => {
  assert.equal(migrateMissionId('m21'), 'm15');
  assert.equal(migrateMissionId('m15'), 'm16');
  assert.equal(migrateMissionId('m20'), 'm21');
  for (const id of ['m00', 'm01', 'm14', 'b00', 'e01', 'e08', '', null, undefined, 7]) assert.equal(migrateMissionId(id), id);
  assert.equal(legacyId('m15'), 'm21');
  assert.equal(legacyId('m21'), 'm20');
  assert.equal(legacyId('m07'), 'm07');
  // seeds take the id the mission had: the leading id only, never a later token, never a longer number
  assert.equal(seedKey('m15'), 'm21');
  assert.equal(seedKey('m16:e12'), 'm15:e12');
  assert.equal(seedKey('m21:moat'), 'm20:moat');
  assert.equal(seedKey('m19|house_3'), 'm18|house_3');
  assert.equal(seedKey('m17:m16:x'), 'm16:m16:x');
  assert.equal(seedKey('m150'), 'm150');
  assert.equal(seedKey('m07:e1'), 'm07:e1');
  assert.equal(seedKey('e03:tent'), 'e03:tent');
  assert.equal(seedKey(0), 0);
  // §8.3 slots: the old id's number
  assert.deepEqual(BEL_ORDER.map(passwordSlot), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 21, 15, 16, 17, 18, 19, 20]);
  assert.equal(passwordSlot('e01'), 0);
});

// every code master fc3c57b20 issued for BEL slots 2–21 at three careers: [code, stars, rank, the mission it opened there]
const CODES = [['THHCG', 0, 0, 'A Quiet Blow-Up'], ['Y=SDY', 0, 0, 'Reverse Engineering'], ['8FEDG', 0, 0, 'Restore Pride'], ['RASAW', 0, 0, 'Blind Justice'],
  ['DZ2BE', 0, 0, 'Menace of the Leopold'], ['AN5F2', 0, 0, 'Chase of the Wolves'], ['N+UEJ', 0, 0, 'Pyrotechnics'], ['3SB9U', 0, 0, 'A Courtesy Call'],
  ['TCQ9C', 0, 0, 'Operation Icarus'], ['Y6LG4', 0, 0, 'In the Soup'], ['8L7GL', 0, 0, 'Up on the Roof'], ['R5Z7S', 0, 0, 'David and Goliath'],
  ['DU98A', 0, 0, 'D-Day Kick Off'], ['AT-H6', 0, 0, 'The End of the Butcher'], ['N4NHN', 0, 0, 'Stop Wildfire'], ['KMJ6Q', 0, 0, 'Before Dawn'],
  ['78X68', 0, 0, 'The Force of Circumstance'], ['GBDK8', 0, 0, 'Frustrate Retaliation'], ['UQ*JQ', 0, 0, 'Operation Valhalla'], ['79LLC', 0, 0, 'Paris Burning'],
  ['F+GCS', 3, 5, 'A Quiet Blow-Up'], ['4MTDN', 3, 5, 'Reverse Engineering'], ['LZED6', 3, 5, 'Restore Pride'], ['HTRA8', 3, 5, 'Blind Justice'],
  ['=E2BQ', 3, 5, 'Menace of the Leopold'], ['J56FQ', 3, 5, 'Chase of the Wolves'], ['-HVE8', 3, 5, 'Pyrotechnics'], ['Y+9HT', 3, 5, 'A Courtesy Call'],
  ['CCZGB', 3, 5, 'Operation Icarus'], ['KH*97', 3, 5, 'In the Soup'], ['35DAP', 3, 5, 'Up on the Roof'], ['ALQJV', 3, 5, 'David and Goliath'],
  ['SYBJD', 3, 5, 'D-Day Kick Off'], ['5ZM85', 3, 5, 'The End of the Butcher'], ['RL-8M', 3, 5, 'Stop Wildfire'], ['B2J62', 3, 5, 'Before Dawn'],
  ['XRW6J', 3, 5, 'The Force of Circumstance'], ['QWDKW', 3, 5, 'Frustrate Retaliation'], ['47=JE', 3, 5, 'Operation Valhalla'], ['YF=5B', 3, 5, 'Paris Burning'],
  ['PSBCX', 17, 9, 'A Quiet Blow-Up'], ['*UYDH', 17, 9, 'Reverse Engineering'], ['C6LDZ', 17, 9, 'Restore Pride'], ['MKLAD', 17, 9, 'Blind Justice'],
  ['96ZAV', 17, 9, 'Menace of the Leopold'], ['EDBFK', 17, 9, 'Chase of the Wolves'], ['SS-E3', 17, 9, 'Pyrotechnics'], ['+-59B', 17, 9, 'A Courtesy Call'],
  ['PMJ9T', 17, 9, 'Operation Icarus'], ['*ZRGM', 17, 9, 'In the Soup'], ['CBDG5', 17, 9, 'Up on the Roof'], ['MET79', 17, 9, 'David and Goliath'],
  ['9=38R', 17, 9, 'D-Day Kick Off'], ['EJ4JP', 17, 9, 'The End of the Butcher'], ['SXTH7', 17, 9, 'Stop Wildfire'], ['FWC67', 17, 9, 'Before Dawn'],
  ['3HR6P', 17, 9, 'The Force of Circumstance'], ['L2KKR', 17, 9, 'Frustrate Retaliation'], ['YF6K9', 17, 9, 'Operation Valhalla'], ['3JELT', 17, 9, 'Paris Burning']];

test('§8.3: every code issued before the renumbering opens the same mission with the same career, and is issued again', () => {
  assert.equal(CODES.length, 60);
  for (const [code, stars, rank, want] of CODES) {
    const f = belFlow();
    const id = f.enterPassword(code);
    assert.equal(title(id), want, `${code} opens ${want}`);
    assert.equal(f.gold, goldFrom(rank, stars), `${code}: the career it carries`);
    assert.deepEqual(openTitles(f), prefixTitles(f.numberOf(id)), `${code}: every mission up to ${want} open, none after`);
    // the same mission, same career: the same code (a code whose stars / rank are not the canonical pair of its gold is
    // issued in its canonical form, as on fc3c57b20: then the slot is what must not change)
    const again = f.passwordFor(id);
    if (stars < 8) assert.equal(again, code, `${want} is still issued ${code}`);
    else assert.equal(decodePassword(again).mission, decodePassword(code).mission, `${want}: the same slot`);
    // lower case and O / I typed for 0 / 1 still read
    assert.equal(belFlow().enterPassword(code.toLowerCase()), id);
  }
});

// career records as older versions stored them, and what master fc3c57b20 made of each (measured there)
const OLD = ['m01', 'm02', 'm03', 'm04', 'm05', 'm06', 'm07', 'm08', 'm09', 'm10', 'm11', 'm12', 'm13', 'm14'];
const CAREERS = [
  // v1 (no `v`): Paris was an always-open bonus mission numbered 21
  [{ campaign: 'BEL', gold: 41, unlocked: [...OLD, 'm15'], current: 'm15' }, 'The End of the Butcher', 16],
  [{ campaign: 'BEL', gold: 50, unlocked: [...OLD, 'm15', 'm16', 'm17', 'm18'], current: 'm18' }, 'The Force of Circumstance', 19],
  [{ campaign: 'BEL', gold: 30, unlocked: [...OLD], current: 'm21' }, 'Paris Burning', 14],
  [{ campaign: 'BEL', gold: 3, unlocked: ['m01', 'm02'] }, null, 2],
  [{ campaign: 'BEL', gold: 60, unlocked: [...OLD, 'm15', 'm16', 'm17', 'm18', 'm19', 'm20', 'm21'], current: 'm20' }, 'Operation Valhalla', 21],
  [{ campaign: 'BEL', gold: 33, unlocked: [...OLD, 'm21'], current: 'm21' }, 'Paris Burning', 15],
  // v2 (fc3c57b20: Paris in the campaign at number 15, the ids unchanged)
  [{ v: 2, campaign: 'BEL', gold: 41, unlocked: [...OLD, 'm21', 'm15'], current: 'm15' }, 'The End of the Butcher', 16],
  [{ v: 2, campaign: 'BEL', gold: 36, unlocked: [...OLD, 'm21'], current: 'm21' }, 'Paris Burning', 15],
  [{ v: 2, campaign: 'BEL', gold: 60, unlocked: [...OLD, 'm21', 'm15', 'm16', 'm17', 'm18', 'm19', 'm20'], current: 'm20' }, 'Operation Valhalla', 21],
  [{ v: 2, campaign: 'BEL', gold: 29, unlocked: [...OLD, 'm21', 'm15', 'm16', 'm17', 'm18', 'm19'], current: 'm19' }, 'Frustrate Retaliation', 20],
  [{ v: 2, campaign: 'BEL', gold: 20, unlocked: [...OLD], current: 'm14' }, 'D-Day Kick Off', 14],
];

test('careers v1 and v2 load with the same missions open and the same current mission as before, migrated once', () => {
  const key = `${CAREER_KEY}.BEL`;
  for (const [rec, current, open] of CAREERS) {
    const tag = `${rec.v ? 'v2' : 'v1'} ${rec.unlocked.at(-1)}`;
    withStorage({ [key]: JSON.stringify(rec) }, (m) => {
      const f = new Flow(fakeGame(), CAMPAIGNS.BEL, 'BEL', { persist: true });
      assert.equal(f.gold, rec.gold, `${tag}: gold`);
      assert.equal(f.current ? title(f.current) : null, current, `${tag}: current mission`);
      assert.deepEqual(openTitles(f), prefixTitles(open), `${tag}: the ${open} first missions open, as on fc3c57b20`);
      f.saveCareer();
      const saved = JSON.parse(m.get(key));
      assert.equal(saved.v, 3, `${tag}: written back on today's ids`);
      // exactly once: the record as written back loads to the same career, and writes back unchanged
      const g = new Flow(fakeGame(), CAMPAIGNS.BEL, 'BEL', { persist: true });
      assert.deepEqual(openTitles(g), openTitles(f), `${tag}: a second load changes nothing`);
      assert.equal(g.current, f.current);
      g.saveCareer();
      assert.deepEqual(JSON.parse(m.get(key)), saved);
    });
  }
  // a v2 career inside a save game (snapshot.flow) goes through the same deserialize
  const f = belFlow();
  f.deserialize(CAREERS[6][0]);
  assert.equal(title(f.current), 'The End of the Butcher');
});

const snap = (mission, extra = {}) => ({ v: 1, mission, campaign: 'BEL', savedAt: 1, world: { clock: 61 }, flow: { v: 2, campaign: 'BEL', gold: 41, unlocked: [...OLD, 'm21', 'm15'], current: mission }, ...extra });

test('saves (snapshot v1: quick, slot, auto, exported) name the same mission on today\'s ids, once', async () => {
  for (const [o, n] of Object.entries(RENUMBERED)) {
    const s = migrateSnapshot(snap(o));
    assert.equal(s.v, SAVE_VERSION);
    assert.equal(s.mission, n, `a save of ${OLD_TITLES[o]} (${o}) loads ${n}`);
    assert.equal(title(s.mission), OLD_TITLES[o]);
    assert.equal(migrateSnapshot(s), s, 'a v2 snapshot is taken as it is (no second mapping)');
  }
  for (const id of ['m03', 'm14', 'e02', 'b00', 'm00']) assert.equal(migrateSnapshot(snap(id)).mission, id);
  assert.equal(migrateSnapshot(null), null);
  // the slot directory (menus) reads stored v1 slots on today's ids
  await withStorage({ [`${SLOT_KEY}0`]: JSON.stringify(snap('m21', { name: 'Paris' })), [`${SLOT_KEY}3`]: JSON.stringify(snap('m15', { name: 'Butcher' })) }, () => {
    const l = listSlots();
    assert.equal(l[0].mission, 'm15');
    assert.equal(l[3].mission, 'm16');
    assert.equal(l[1], null);
  });
  // a load rebuilds the mission by its new id, and the career inside the save comes back on today's ids
  let asked = null;
  const game = { state: 'title', loadMission: async (id) => { asked = id; throw new Error('stop here'); }, cameraController: {}, flow: belFlow() };
  await assert.rejects(() => restore(game, snap('m20')), /stop here/);
  assert.equal(asked, 'm21', 'a save of Operation Valhalla (m20) loads m21');
  await assert.rejects(() => restore(game, migrateSnapshot(snap('m21'))), /stop here/);
  assert.equal(asked, 'm15');
});

test('profiles: the last operation of a profile stored before the renumbering names the same mission, once', () => {
  const rec = { list: [{ name: 'ANNA', created: 1, last: { missionId: 'm15', title: 'The End of the Butcher', n: 16 } }, { name: 'BEN', created: 2, last: { missionId: 'm07' } }, { name: 'CAL', created: 3, last: null }], current: 'ANNA', firstRunDone: true };
  withStorage({ [PROFILES_KEY]: JSON.stringify(rec) }, (m, ls) => {
    const p = new Profiles(ls);
    assert.equal(p.last.missionId, 'm16');
    assert.equal(title(p.last.missionId), 'The End of the Butcher');
    assert.equal(p.list[1].last.missionId, 'm07');
    p.save();
    const saved = JSON.parse(m.get(PROFILES_KEY));
    assert.equal(saved.ids, 2);
    assert.equal(saved.list[0].last.missionId, 'm16');
    const q = new Profiles(ls);
    assert.equal(q.last.missionId, 'm16', 'read again: not mapped a second time');
    q.setLast({ missionId: 'm15', title: 'Paris Burning', n: 15 });
    assert.equal(new Profiles(ls).last.missionId, 'm15', 'a last operation written today stays as written');
  });
});

test('renumber script: maps mission-id contexts in one pass, keeps branches, SVG, data and history', () => {
  // one pass: m15 → m16 and m16 → m17 in the same line never meet
  assert.equal(mapLine("const ORDER = ['m14', 'm21', 'm15', 'm16'];"), "const ORDER = ['m14', 'm15', 'm16', 'm17'];");
  assert.equal(mapLine('M15 and M20: M15’s canal, M16/M18 201 × 150'), 'M16 and M21: M16’s canal, M17/M19 201 × 150');
  // names built on the ids, paths, test names
  assert.equal(mapLine('world._m21Charges = buildM17Art(m19Sim, M20_DRESSING, atgunM20, sentry_box_m20, CONFIG.mission.m20MinRank);'),
    'world._m15Charges = buildM18Art(m20Sim, M21_DRESSING, atgunM21, sentry_box_m21, CONFIG.mission.m21MinRank);');
  assert.equal(mapLine("import { x } from './scripts/m17-art.js'; // tests/edges-void-m15.test.mjs, navcache/m20.json, narration/m21/p0.ogg"),
    "import { x } from './scripts/m18-art.js'; // tests/edges-void-m16.test.mjs, navcache/m21.json, narration/m15/p0.ogg");
  // kept: other numbers and words, branch names, other checkouts, research sources, SVG path data, base64 runs
  for (const keep of ['m14 m150 m1 xm15 perm16 snorm16 e15 E20 M22 m22', '(sol/m20-v2, art2/m16, perf/m19, fix/m21-x, feat/m17)',
    'commandos-wt-m20sol commandos-shots/m20castle/tools/a.js commandos-shots/x/m21/y', '| eggie (`eggie/m15.txt`) |',
    '<path d="M16 12v10M11 17h10" stroke="#000"/><path d="M15.5 8.5a5 5"/>', `"data":"H4sIAAAAAAAAA+3c23LbMAxFUXFG1v9/cqdO0+jCCwAekGB89mOt0CsYOrbk2vvOGGOm16/m15+m21AAAAAAAAAAAAAAA"`,
    'm21 renumber:keep']) assert.equal(mapLine(keep), keep, keep);
  assert.equal(mapLine('M20 1 / 0.6 k'), 'M21 1 / 0.6 k', 'numbers after a mission in prose are no SVG');
  assert.equal(mapText('@renumber-skip m21\nm15'), '@renumber-skip m21\nm15');
  assert.equal(mapText('a m21\r\nb m15\n'), 'a m15\r\nb m16\n');
  // paths
  assert.equal(mapPath('src/missions/m15_the_end_of_the_butcher.js'), 'src/missions/m16_the_end_of_the_butcher.js');
  assert.equal(mapPath('assets/audio/narration/m21/p0.ogg'), 'assets/audio/narration/m15/p0.ogg');
  assert.equal(mapPath('tools/blender/europe/q_m19.txt'), 'tools/blender/europe/q_m20.txt');
  assert.equal(mapPath('tools/art/intersection-allow.m20.json'), 'tools/art/intersection-allow.m21.json');
  assert.equal(mapPath('src/missions/m14_d_day_kick_off.js'), 'src/missions/m14_d_day_kick_off.js');
  // file rules: history and assets keep their bytes, the narration index and the navcache header are mapped
  assert.equal(mapFileContent('docs/PROGRESS.md', Buffer.from('m21')), null);
  assert.equal(mapFileContent('assets/characters/guests/x.sidecar.json', Buffer.from('"M17 prisoner"')), null);
  assert.equal(mapFileContent('assets/audio/narration/manifest.json', Buffer.from('"m21": ["narration/m21/p0.ogg"]')), '"m15": ["narration/m15/p0.ogg"]');
  assert.equal(mapFileContent('assets/audio/music/CREDITS.md', Buffer.from('Normandy (M13–M15)')), 'Normandy (M13–M16)');
  assert.equal(mapFileContent('tools/solutions/navcache/m18.json', Buffer.from('{"mission":"m17","grid":"AAm17+m17/"}')), '{"mission":"m18","grid":"AAm17+m17/"}');
  assert.equal(mapFileContent('x.bin', Buffer.from([0x6d, 0x31, 0x35, 0])), null);
  // patches made on the old ids
  const patch = ['From 0123456789012345678901234567890123456789 Mon Sep 17 00:00:00 2001', 'Subject: [PATCH] m21: tweak', '',
    'diff --git a/src/art/m21-paris.js b/src/art/m21-paris.js', 'index 1..2 100644', '--- a/src/art/m21-paris.js', '+++ b/src/art/m21-paris.js',
    '@@ -1,2 +1,2 @@', " world._m21Charges = 1; // M15's", "-const id = 'm21';", "+const id = 'm21'; // m20", '-- ', '2.43.0', ''].join('\n');
  const out = mapPatch(patch).split('\n');
  assert.equal(out[1], 'Subject: [PATCH] m21: tweak', 'the message is history');
  assert.equal(out[3], 'diff --git a/src/art/m15-paris.js b/src/art/m15-paris.js');
  assert.equal(out[5], '--- a/src/art/m15-paris.js');
  assert.equal(out[8], " world._m15Charges = 1; // M16's");
  assert.equal(out[9], "-const id = 'm15';");
  assert.equal(out[10], "+const id = 'm15'; // m21");
});

test('renumber script: a whole checkout once (two phases, git follows the moves), then a no-op', () => {
  const dir = mkdtempSync(join(tmpdir(), 'renumber-'));
  const git = (...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    git('init', '-q', '-b', 'main');
    git('config', 'user.email', 't@example.invalid'); git('config', 'user.name', 't');
    const BODY = Array.from({ length: 12 }, (_, i) => `// line ${i} of the mission: the same before and after\n`).join('');
    const put = (p, s) => { mkdirSync(join(dir, p, '..'), { recursive: true }); writeFileSync(join(dir, p), s); };
    put('src/missions/m21_paris_burning.js', `export default { id: 'm21', title: 'Paris Burning' };\n${BODY}`);
    put('src/missions/m15_the_end_of_the_butcher.js', `export default { id: 'm15', title: 'The End of the Butcher' };\n${BODY}`);
    put('src/missions/m20_operation_valhalla.js', `export default { id: 'm20', title: 'Operation Valhalla' };\n${BODY}`);
    put('src/missions/index.js', "import m15 from './m15_the_end_of_the_butcher.js';\nimport m20 from './m20_operation_valhalla.js';\nimport m21 from './m21_paris_burning.js';\n");
    put('docs/PROGRESS.md', '- 12-03 m21 imported\n');
    put('assets/audio/narration/m21/p0.ogg', 'OggS\0m21');
    git('add', '-A'); git('commit', '-q', '-m', 'old ids');
    assert.equal(treeState(dir), 'old');
    renumberTree(dir, { commit: true, log: () => {} });
    assert.equal(treeState(dir), 'new');
    assert.equal(readFileSync(join(dir, 'src/missions/m15_paris_burning.js'), 'utf8').split('\n')[0], "export default { id: 'm15', title: 'Paris Burning' };");
    assert.equal(readFileSync(join(dir, 'src/missions/m16_the_end_of_the_butcher.js'), 'utf8').split('\n')[0], "export default { id: 'm16', title: 'The End of the Butcher' };");
    assert.equal(readFileSync(join(dir, 'src/missions/m21_operation_valhalla.js'), 'utf8').split('\n')[0], "export default { id: 'm21', title: 'Operation Valhalla' };");
    assert.equal(readFileSync(join(dir, 'src/missions/index.js'), 'utf8'), "import m16 from './m16_the_end_of_the_butcher.js';\nimport m21 from './m21_operation_valhalla.js';\nimport m15 from './m15_paris_burning.js';\n");
    assert.equal(readFileSync(join(dir, 'docs/PROGRESS.md'), 'utf8'), '- 12-03 m21 imported\n', 'history untouched');
    assert.equal(readFileSync(join(dir, 'assets/audio/narration/m15/p0.ogg'), 'utf8'), 'OggS\0m21', 'asset bytes untouched');
    assert.ok(!existsSync(join(dir, 'src/missions/m21_paris_burning.js')) && !existsSync(join(dir, 'assets/audio/narration/m21')));
    // two commits; each move is a rename git sees (no file appears "modified" into another mission)
    assert.match(git('log', '--format=%B', '-1'), /Renumber-Bel-Missions: 2\/2/);
    const moves = git('show', '-M', '--name-status', '--format=', 'HEAD').trim().split('\n');
    assert.ok(moves.every((l) => /^R\d+\t/.test(l) || /^M\tsrc\/missions\/index\.js$/.test(l)), moves.join(' | '));
    // a second run changes nothing
    const head = git('rev-parse', 'HEAD');
    renumberTree(dir, { commit: true, log: () => {} });
    assert.equal(git('rev-parse', 'HEAD'), head);
    assert.equal(git('status', '--porcelain'), '');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
