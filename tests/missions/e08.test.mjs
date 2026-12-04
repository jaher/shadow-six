/**
 * LIGHTS OUT e08 "Lights Out" (docs/expansion/e08.md): the registration and the counts, then the design's acceptance
 * list (§15) on the real mission, headless (tools/solutions/headless.mjs, the plain build):
 *   - an alarm in the school or the harbour before Ansbach is bound fails the mission (the S-boat sails); the same alarm
 *     after he is cuffed does not (negative control), nor an alarm at the gate;
 *   - first light fails the mission with Ansbach free (he walks to his boat at the warning) and not with him bound;
 *     Easy has 200 s more;
 *   - the Sapper's charge at the S-boat's engine hatch wrecks her: Ansbach is safe even free;
 *   - the Gestapo at the duty room's door: a man from the west (the court) is out of both cones and fists one of them;
 *     a man coming from the north along the tower's face is seen (negative control);
 *   - Ansbach on strings walks past the gangway sentry; the controller seen, the strings are lost;
 *   - the flying boat spawns only after o3 and o4 (not after one of them), waits 60 s (Easy 90 s) at the mole's end, then
 *     the mission fails; the signal deck raises the school 20 s (Easy 40 s) after she lands unless both men are down;
 *     the beacon sentry raises the harbour when she stops unless he is held or down;
 *   - Tonino is playable when a commando reaches him and not before; the gang walks to its hut when both guards are down
 *     (not with one);
 *   - Grethe's small talk holds the parade sentry and is refused on the Gestapo chief;
 *   - the case (o2), the losses (Ansbach, Grethe, Tonino), and a quick load that keeps the script's state.
 * Run with the unit suite: node tests/unit/run.mjs e08
 */
import { test, assert } from '../unit/lib.mjs';
import { headlessMission } from '../../tools/solutions/headless.mjs';
import { getMission } from '../../src/missions/index.js';
import { validateMission, normalizeMission } from '../../src/missions/schema.js';
import { knockOut, cuff, takePuppet } from '../../src/ai/bcd-enemy.js';
import { canSee } from '../../src/ai/perception.js';
import { spawnInventory } from '../../src/items.js';
import { restoreWorld } from '../../src/save.js';
import { Entity } from '../../src/entities/entity.js';
import { ansbachSafe, E08_FAIL } from '../../src/missions/scripts/e08.js';
import { FLYING_BOAT, IT_HUT, SBOAT_HATCH, Y } from '../../src/missions/scripts/e08-layout.js';

const SAILED = 'ANSBACH HAS SAILED FOR NORWAY.';

/** A fresh headless e08 (Hard unless `easy`), its set pieces initialised; `keep`: only these enemies stay. */
function sim({ easy = false, keep = null } = {}) {
  const s = headlessMission('e08', { difficulty: easy ? 'easy' : 'hard' });
  const w = s.world, log = [];
  if (keep) for (const e of [...w.enemies]) if (!keep.includes(e.tag)) w.remove(e);
  for (const ev of ['alarm:zone', 'mission:alarmFail', 'mission:timer', 'enemy:flee', 'unit:freed', 'enemy:distracted', 'bcd:puppet', 'message'])
    w.events.on(ev, (p) => log.push({ ev, p, t: w.time }));
  const run = (sec, until = null) => { const n = Math.round(sec / s.dt); for (let k = 0; k < n; k++) { s.step(); if (until?.()) return true; } return false; };
  run(0.2);
  return { ...s, w, log, run, get: (t) => w.enemies.find((e) => e.tag === t), c: (r) => w.commandos.find((c) => c.role === r) };
}
/** Put a unit somewhere (on the bluff with `y`), standing still. */
const put = (u, x, z, y = 0) => { u.x = x; u.z = z; u.y = y; u.stop?.(); u.path = null; };
/** Everyone out of the way: the team stays in the reeds at its start (nobody looks there). */
const parkTeam = (s) => { void s; };
const bind = (s, e, by = s.c('greenberet')) => { knockOut(e, by, s.w); cuff(e, by, s.w); };
const alarms = (s) => s.log.filter((l) => l.ev === 'alarm:zone');
const obj = (s, id) => s.w.objectives.find((o) => o.id === id);
/** o3 and o4 done (lights out, the flak silent): the flying boat's conditions. */
const clearForBoat = (s) => {
  for (const id of ['fk1', 'fk2', 'fk3', 'fkg']) { const e = s.get(id); if (e) e.die?.('script', null); }
  const o3 = obj(s, 'o3'); o3.done = true; s.w.events.emit('objective:update', { objective: o3 });
};
const boat = (s) => s.w.byId('sunderland');

// ------------------------------------------------------------------ registration

test('e08: LIGHTS OUT slot 8, valid on Easy and Hard; 46 / 57 men and six internees; all six and both guests', () => {
  const d = getMission('e08');
  assert.equal(d.campaign, 'BCD'); assert.equal(d.number, 8); assert.equal(d.title, 'Lights Out');
  for (const difficulty of ['easy', 'hard']) {
    const m = normalizeMission(d, { quiet: true, difficulty });
    const v = validateMission(m);
    assert.deepEqual([v.errors ?? [], v.warnings ?? []].flat(), [], `${difficulty}: validateMission`);
    const men = m.enemies.filter((e) => e.soldierType !== 'pow');
    assert.equal(men.length, difficulty === 'easy' ? 46 : 57, `${difficulty}: men`);
    assert.equal(m.enemies.length - men.length, 6, `${difficulty}: the coal gang`);
    assert.equal(m.timer.t, difficulty === 'easy' ? 1700 : 1500, `${difficulty}: first light`);
    assert.equal(m.flyingBoatWait, difficulty === 'easy' ? 90 : 60, `${difficulty}: the flying boat's wait`);
    assert.equal(m.towerAlarmDelay, difficulty === 'easy' ? 40 : 20, `${difficulty}: the signal deck's alarm`);
    assert.equal(m.par.time, difficulty === 'easy' ? 1380 : 1260, `${difficulty}: par`);
  }
  assert.deepEqual(d.commandos.map((c) => c.role).sort(), ['diver', 'driver', 'greenberet', 'grethe', 'sapper', 'sniper', 'spy', 'tonino']);
  assert.ok(d.commandos.find((c) => c.role === 'tonino').joinsAt, 'Tonino is reached on the coal quay');
  const sap = spawnInventory('sapper', d.commandos.find((c) => c.role === 'sapper').inventory, 'BCD');
  assert.equal(sap.timeBomb, 2); assert.ok(!sap.remoteBomb, 'time bombs only (the kit never mixes them)');
  assert.equal(d.objectives.length, 6);
  assert.deepEqual(d.extraction.spawnWhen, ['o3', 'o4']);
  assert.deepEqual(d.extraction.requires, ['o1', 'o2', 'o5']);
});

// ------------------------------------------------------------------ the S-boat sails (alarmFail + unless)

test('e08 alarm: the school or the harbour raising the alarm with Ansbach free sails the S-boat; bound, it does not; the gate never does', () => {
  for (const zone of ['z_school', 'z_harbour']) {
    { const s = sim(); parkTeam(s);
      s.w.alarm.raise(zone, 'seen', 80, 60);
      assert.ok(s.run(2, () => !!s.w.scriptFail), `${zone}: the mission fails`);
      assert.equal(s.w.scriptFail, SAILED);
      assert.ok(s.log.some((l) => l.ev === 'mission:alarmFail'), `${zone}: the cast-off is dressed`); }
    { const s = sim(); parkTeam(s);
      bind(s, s.get('ansbach'));
      assert.ok(ansbachSafe(s.w), 'cuffed: safe');
      s.w.alarm.raise(zone, 'seen', 80, 60);
      s.run(5);
      assert.ok(alarms(s).length, `${zone}: the alarm is up`);
      assert.ok(!s.w.scriptFail, `${zone}: no fail with Ansbach in cuffs (${s.w.scriptFail})`); }
  }
  { const s = sim(); parkTeam(s);
    s.w.alarm.raise('z_gate', 'seen', 90, 14);
    s.run(5);
    assert.ok(alarms(s).some((l) => l.p.zone === 'z_gate'), 'the gate raises its own alarm');
    assert.ok(!s.w.scriptFail, 'the gate is not the school'); }
  { const s = sim(); parkTeam(s); // knocked out but not cuffed: his staff would carry him aboard
    knockOut(s.get('ansbach'), s.c('greenberet'), s.w);
    assert.ok(!ansbachSafe(s.w), 'stunned is not safe');
    s.w.alarm.raise('z_school', 'seen', 80, 60);
    assert.ok(s.run(2, () => !!s.w.scriptFail), 'stunned and uncuffed: she sails'); }
});

test('e08 S-boat: the Sapper\'s time bomb at the engine hatch wrecks her; Ansbach is then safe even free, and an alarm costs no mission', () => {
  const s = sim({ keep: ['ansbach'] }), sap = s.c('sapper');
  parkTeam(s);
  put(sap, SBOAT_HATCH.x, 99.2); // on the quay's edge beside the engine-room hatch
  assert.ok(!ansbachSafe(s.w));
  assert.ok(sap.issue({ type: 'ability', id: 'timeBomb' }), `the Sapper sets his charge (${sap.lastRefusal?.text ?? ''})`);
  assert.ok(s.run(6, () => s.w.interactables.some((i) => i.interactKind === 'bomb' && i.placed)), 'set');
  put(sap, 40, 89);
  assert.ok(s.run(30, () => ansbachSafe(s.w)), 'the blast wrecks the S-boat');
  assert.ok(s.get('ansbach').alive && !s.get('ansbach').ko, 'Ansbach is free');
  s.w.alarm.raise('z_harbour', 'seen', 90, 98);
  s.run(3);
  assert.ok(!s.w.scriptFail, `no boat, no sailing (${s.w.scriptFail})`);
});

// ------------------------------------------------------------------ first light

test('e08 first light: at 25:00 (Hard) the S-boat sails with a free Ansbach, who walks down to her at the warning; bound, the clock runs out harmlessly', () => {
  { const s = sim({ keep: ['ansbach'] }), a = s.get('ansbach');
    parkTeam(s);
    assert.equal(s.w.missionTimer.label, 'FIRST LIGHT');
    s.run(1375);
    assert.ok(!s.w.scriptFail);
    assert.ok(Math.hypot(a.x - 56, a.z - 66) < 1, 'he waits in his duty room until the warning');
    s.run(30);
    assert.ok(s.log.some((l) => l.ev === 'mission:timer' && l.p.warn), 'the warning');
    assert.ok(Math.hypot(a.x - 56, a.z - 66) > 6, `he has left the duty room (${a.x.toFixed(1)},${a.z.toFixed(1)})`);
    assert.ok(s.run(120, () => !!s.w.scriptFail), 'first light');
    assert.equal(s.w.scriptFail, SAILED);
    assert.ok(s.w.time >= 1499.9 && s.w.time <= 1500.2, `at 1500 s (${s.w.time.toFixed(2)})`); }
  { const s = sim({ keep: ['ansbach'] }), a = s.get('ansbach');
    parkTeam(s);
    bind(s, a);
    s.run(1520);
    assert.ok(!s.w.scriptFail, `bound: no fail (${s.w.scriptFail})`);
    assert.ok(s.log.some((l) => l.ev === 'mission:timer' && l.p.expired && l.p.held), 'the clock ran out, held');
    assert.ok(Math.hypot(a.x - 56, a.z - 66) < 1, 'he lies where he was cuffed'); }
});

// ------------------------------------------------------------------ the Gestapo at the main door

test('e08 Gestapo at the door: from the west (the court) the Green Beret is in neither cone and fists ge1; from the north along the tower\'s face he is seen', () => {
  { const s = sim({ keep: ['ge1', 'ge2', 'ansbach', 'sf1', 'sf2'] }), gb = s.c('greenberet'), ge1 = s.get('ge1'), ge2 = s.get('ge2');
    parkTeam(s);
    put(gb, 44.2, 66.2, Y);
    s.run(0.2);
    assert.equal(canSee(ge1, gb, s.w), 'none', 'ge1 (looking north) does not see him');
    assert.equal(canSee(ge2, gb, s.w), 'none', 'ge2 (looking south) does not see him');
    assert.ok(gb.issue({ type: 'ability', id: 'knockoutFist', target: ge1 }), `fist ge1 (${gb.lastRefusal?.text ?? ''})`);
    assert.ok(s.run(10, () => ge1.ko === 'stunned'), 'ge1 is out');
    assert.ok(!alarms(s).length && !s.w.scriptFail, 'unseen, no alarm'); }
  { const s = sim({ keep: ['ge1', 'ge2', 'ansbach', 'sf1', 'sf2'] }), gb = s.c('greenberet'), ge1 = s.get('ge1');
    parkTeam(s);
    put(gb, 49.4, 59.4, Y); // north of the door in the court, along the tower's face: ge1 looks straight at him
    s.run(0.2);
    assert.notEqual(canSee(ge1, gb, s.w), 'none', 'ge1 sees a man coming from the north'); }
});

// ------------------------------------------------------------------ the puppet

test('e08 puppet: Ansbach on strings walks past the gangway sentry unremarked; the controller seen, the strings are lost', () => {
  const s = sim({ keep: ['ansbach', 'sb2', 'sh1'] }), gb = s.c('greenberet'), a = s.get('ansbach'), sh1 = s.get('sh1');
  bind(s, a);
  // carried down: Ansbach on the quay's back west of the gangway, the Green Beret east of the boat sheds, behind sh1
  put(a, 76, 95); put(gb, 70, 92.2);
  s.run(0.2);
  assert.deepEqual(s.w.enemies.filter((e) => e.alive && e.vision && canSee(e, gb, s.w) !== 'none').map((e) => e.tag), [], 'nobody sees the controller');
  assert.ok(takePuppet(a, gb, s.w), 'on strings');
  // he walks east along the quay past the gangway in short legs; the Green Beret keeps 6 m behind him on the quay's back
  for (const x of [84, 92, 100, 106]) {
    put(gb, a.x - 3, 92.2);
    assert.ok(gb.issue({ type: 'move', x, z: 95.5 }), `walk him to x ${x}`);
    assert.ok(s.run(15, () => Math.abs(a.x - x) < 0.6), `he reaches x ${x} (${a.x.toFixed(1)})`);
    assert.ok(a.puppetOf === gb, `still on strings at x ${x}`);
  }
  assert.ok(!alarms(s).length && !s.w.scriptFail, 'an Oberst walking to his boat: nothing to see');
  // the Green Beret steps out in front of the shed sentry: control lost
  put(gb, sh1.x, sh1.z + 5);
  s.run(2);
  assert.ok(a.puppetOf !== gb, 'the strings are lost');
});

// ------------------------------------------------------------------ the flying boat

test('e08 flying boat: she comes only after the lights are out and the flak is silent; she waits 60 s at the mole (Easy 90 s), then the mission fails', () => {
  { const s = sim({ keep: ['ansbach', 'fk1', 'fk2', 'fk3', 'fkg'] }); parkTeam(s); bind(s, s.get('ansbach'));
    const o3 = obj(s, 'o3'); o3.done = true; s.w.events.emit('objective:update', { objective: o3 });
    s.run(20);
    assert.ok(!obj(s, 'o4').done, 'the flak still manned');
    assert.ok(!boat(s), 'o3 alone: no flying boat'); }
  { const s = sim({ keep: ['ansbach', 'fk1', 'fk2', 'fk3', 'fkg'] }); parkTeam(s); bind(s, s.get('ansbach'));
    for (const id of ['fk1', 'fk2', 'fk3', 'fkg']) s.get(id)?.die?.('script', null);
    s.run(20);
    assert.ok(obj(s, 'o4').done, 'o4 done');
    assert.ok(!boat(s), 'o4 alone: no flying boat'); }
  for (const easy of [false, true]) {
    const s = sim({ easy, keep: ['ansbach', 'fk1', 'fk2', 'fk3'] }); parkTeam(s); bind(s, s.get('ansbach'));
    clearForBoat(s);
    assert.ok(s.run(10, () => !!boat(s)), 'both: she comes');
    const v = boat(s);
    assert.ok(s.run(120, () => Math.hypot(v.x - FLYING_BOAT.stop.x, v.z - FLYING_BOAT.stop.z) < 2.5 && !v.path && !v.goal), 'she stops at the mole\'s end');
    const t0 = s.w.time, wait = easy ? 90 : 60;
    assert.ok(s.run(wait + 5, () => !!s.w.scriptFail), `${easy ? 'Easy' : 'Hard'}: she has to go`);
    assert.equal(s.w.scriptFail, E08_FAIL.boat);
    const dt = s.w.time - t0;
    assert.ok(dt > wait - 0.5 && dt < wait + 1, `after ${wait} s (${dt.toFixed(1)})`);
  }
});

test('e08 flying boat: the signal deck raises the school 20 s after she lands (Easy 40 s) unless both men are down', () => {
  for (const easy of [false, true]) {
    const s = sim({ easy, keep: ['ansbach', 'fk1', 'fk2', 'fk3', 'tw1', 'tw2'] }); parkTeam(s); bind(s, s.get('ansbach'));
    clearForBoat(s);
    assert.ok(s.run(10, () => !!boat(s)));
    const v = boat(s);
    assert.ok(s.run(100, () => v.x <= FLYING_BOAT.land.x), 'she lands');
    const t0 = s.w.time, delay = easy ? 40 : 20;
    assert.ok(s.run(delay + 3, () => alarms(s).some((l) => l.p.zone === 'z_school')), `${easy ? 'Easy' : 'Hard'}: the school alarm`);
    const dt = s.w.time - t0;
    assert.ok(dt > delay - 0.6 && dt < delay + 0.6, `${delay} s after the landing (${dt.toFixed(1)})`);
    assert.ok(!s.w.scriptFail, 'Ansbach is held: the alarm costs no mission');
  }
  { const s = sim({ keep: ['ansbach', 'fk1', 'fk2', 'fk3', 'tw1', 'tw2'] }); parkTeam(s); bind(s, s.get('ansbach'));
    s.get('tw1').die('script', null); bind(s, s.get('tw2'));
    clearForBoat(s);
    assert.ok(s.run(10, () => !!boat(s)));
    s.run(45);
    assert.ok(!alarms(s).some((l) => l.p.zone === 'z_school'), 'both down: no alarm'); }
});

test('e08 flying boat: the beacon sentry raises the harbour when she stops beside him, unless held by small talk or down', () => {
  const arrive = (s) => { clearForBoat(s); assert.ok(s.run(10, () => !!boat(s))); const v = boat(s); return s.run(120, () => !v.path && !v.goal && Math.hypot(v.x - FLYING_BOAT.stop.x, v.z - FLYING_BOAT.stop.z) < 2.5); };
  { const s = sim({ keep: ['ansbach', 'fk1', 'fk2', 'fk3', 'm2'] }); parkTeam(s); bind(s, s.get('ansbach'));
    assert.ok(arrive(s), 'she stops');
    assert.ok(s.run(2, () => alarms(s).some((l) => l.p.zone === 'z_harbour')), 'm2 shouts at once'); }
  { const s = sim({ keep: ['ansbach', 'fk1', 'fk2', 'fk3', 'm2'] }); parkTeam(s); bind(s, s.get('ansbach'));
    bind(s, s.get('m2'));
    assert.ok(arrive(s), 'she stops');
    s.run(10);
    assert.ok(!alarms(s).length, 'm2 down: quiet'); }
  { const s = sim({ keep: ['ansbach', 'fk1', 'fk2', 'fk3', 'm2'] }), gr = s.c('grethe'), m2 = s.get('m2'); parkTeam(s); bind(s, s.get('ansbach'));
    put(gr, m2.x - 1.2, m2.z - 2.6);
    assert.ok(gr.issue({ type: 'ability', id: 'lipstick', target: m2 }), `small talk (${gr.lastRefusal?.text ?? ''})`);
    assert.ok(s.run(3, () => m2.brain?.state === 'LIPSTICK'), 'he turns to her');
    assert.ok(arrive(s), 'she stops');
    s.run(10);
    assert.equal(m2.brain.state, 'LIPSTICK', 'still talking');
    assert.ok(!alarms(s).length, 'held: quiet'); }
});

// ------------------------------------------------------------------ the coal quay

test('e08 coal quay: Tonino is playable when a commando reaches him, not before; the gang walks to its hut when both guards are down, not with one', () => {
  { const s = sim({ keep: ['ansbach'] }), to = s.c('tonino'), dr = s.c('driver'); parkTeam(s);
    s.run(5);
    assert.equal(to.state, 'jailed', 'not before');
    assert.ok(!obj(s, 'o5').done);
    put(dr, 162, 99.5);
    assert.ok(s.run(2, () => to.state === 'active'), 'reached: he joins');
    assert.ok(obj(s, 'o5').done, 'o5'); }
  { const s = sim({ keep: ['cq1', 'cq2', 'pow1', 'pow2', 'pow3', 'pow4', 'pow5', 'pow6'] }); parkTeam(s);
    bind(s, s.get('cq1'));
    s.run(10);
    assert.ok(!s.log.some((l) => l.ev === 'enemy:flee'), 'one guard still up: they shovel on');
    bind(s, s.get('cq2'));
    s.run(40);
    const pows = s.w.enemies.filter((e) => e.soldierType === 'pow');
    assert.equal(pows.length, 6);
    for (const p of pows) assert.ok(Math.hypot(p.x - IT_HUT.x, p.z - (IT_HUT.z + IT_HUT.d / 2 + 1.4)) < 7, `${p.tag} at the hut (${p.x.toFixed(1)},${p.z.toFixed(1)})`);
    assert.ok(!alarms(s).length, 'no alarm'); }
});

// ------------------------------------------------------------------ Grethe

test('e08 small talk: Grethe holds the parade sentry; the Gestapo chief will not talk to her', () => {
  const s = sim({ keep: ['so1', 'ge5', 'ansbach'] }), gr = s.c('grethe'), so1 = s.get('so1'), ge5 = s.get('ge5');
  parkTeam(s);
  put(gr, so1.x - 2.5, so1.z - 3, Y);
  assert.ok(gr.issue({ type: 'ability', id: 'lipstick', target: so1 }), `small talk with so1 (${gr.lastRefusal?.text ?? ''})`);
  assert.ok(s.run(3, () => so1.brain?.state === 'LIPSTICK'), 'so1 turns to her');
  s.run(10);
  assert.equal(so1.brain.state, 'LIPSTICK', 'and stays');
  put(gr, ge5.x - 3, ge5.z + 2, Y);
  s.run(0.5);
  assert.ok(!gr.issue({ type: 'ability', id: 'lipstick', target: ge5 }), 'the Gestapo will not be talked round');
});

// ------------------------------------------------------------------ the case, the losses

test('e08 case: a commando takes the key-table case off the map table (o2); Ansbach, Grethe or Tonino killed fails the mission', () => {
  { const s = sim({ keep: ['ansbach'] }), spy = s.c('spy');
    parkTeam(s);
    bind(s, s.get('ansbach'));
    const cs = s.w.interactables.find((i) => i.tag === 'case');
    assert.ok(cs, 'the case lies on the table');
    put(spy, cs.x + 1.4, cs.z + 0.6, Y);
    assert.ok(spy.issue({ type: 'ability', id: 'hand', target: cs }), `the Spy takes it (${spy.lastRefusal?.text ?? ''})`);
    assert.ok(s.run(6, () => obj(s, 'o2').done), 'o2');
    assert.ok(spy.documents?.includes('case'), 'in his hands'); }
  for (const [who, msg] of [['ansbach', E08_FAIL.ansbach], ['grethe', E08_FAIL.grethe], ['tonino', E08_FAIL.tonino]]) {
    const s = sim({ keep: ['ansbach'] }); parkTeam(s);
    const u = who === 'ansbach' ? s.get('ansbach') : s.c(who);
    u.die('script', null);
    assert.ok(s.run(1, () => !!s.w.scriptFail), `${who} killed: fail`);
    assert.equal(s.w.scriptFail, msg);
  }
});

// ------------------------------------------------------------------ save / load

/** A quick save of `s` loaded into a freshly built e08, as save.js does (World.serialize, the id counter, the AI). */
function reload(s, easy = false) {
  const w = s.w;
  const S = JSON.parse(JSON.stringify({ ...w.serialize(), nextId: Entity.nextId, ai: w.ai?.serialize?.() ?? null }));
  const A = JSON.parse(JSON.stringify(w.alarm?.serialize?.() ?? null));
  const s2 = headlessMission('e08', { difficulty: easy ? 'easy' : 'hard' });
  const w2 = s2.world;
  restoreWorld(w2, S);
  if (A) w2.alarm.deserialize(A);
  w2.setpieces.prime();
  const run = (sec, until = null) => { for (let k = 0, n = Math.round(sec / s2.dt); k < n; k++) { s2.step(); if (until?.()) return true; } return false; };
  return { ...s2, w: w2, run, get: (t) => w2.enemies.find((e) => e.tag === t), c: (r) => w2.commandos.find((c) => c.role === r) };
}

test('e08 save/load: a quick load keeps the case, the gang sent home and the flying boat\'s clock (she still leaves on time)', () => {
  const s = sim({ keep: ['ansbach', 'fk1', 'fk2', 'fk3', 'cq1', 'cq2', 'pow1', 'pow2', 'pow3', 'pow4', 'pow5', 'pow6'] }); parkTeam(s);
  bind(s, s.get('ansbach'));
  // the Green Beret takes the case off the map table: it stays in his hands through the load (not back on the table,
  // not gone)
  const gb = s.c('greenberet'), cs = s.w.interactables.find((i) => i.tag === 'case');
  put(gb, cs.x + 1.4, cs.z + 0.6, Y);
  assert.ok(gb.issue({ type: 'ability', id: 'hand', target: cs }), `the Green Beret takes the case (${gb.lastRefusal?.text ?? ''})`);
  assert.ok(s.run(6, () => obj(s, 'o2').done), 'o2');
  assert.deepEqual(gb.documents, ['case'], 'the case in his hands before the save');
  bind(s, s.get('cq1')); bind(s, s.get('cq2'));
  s.run(2);
  assert.ok(s.w._e08.gangFled, 'the gang was sent home');
  clearForBoat(s);
  const v = () => boat(s);
  assert.ok(s.run(120, () => s.w._e08.stopT != null), 'she stopped at the mole');
  const stopT = s.w._e08.stopT;
  s.run(20);
  const L = reload(s);
  assert.deepEqual(L.c('greenberet').documents, ['case'], 'the case is still in the Green Beret\'s hands after the load');
  for (const r of ['sniper', 'diver', 'sapper', 'driver', 'spy']) assert.ok(!L.c(r).documents?.length, `${r} has no papers`);
  const cs2 = L.w.interactables.find((i) => i.tag === 'case');
  assert.equal(cs2.takenBy, L.c('greenberet').id, 'the table stays empty: the case is his');
  assert.ok(obj(L, 'o2').done, 'o2 stays done');
  assert.equal(L.w._e08.gangFled, true, 'the gang stays sent home');
  assert.equal(L.w._e08.stopT, stopT, 'her clock is kept');
  assert.ok(L.w.byId('sunderland'), 'she is still there');
  assert.ok(L.run(45, () => !!L.w.scriptFail), 'and leaves on time after the load');
  assert.ok(Math.abs(L.w.time - (stopT + 60)) < 1, `at stop + 60 s (${(L.w.time - stopT).toFixed(1)})`);
  void v;
});

test('e08 save/load: the cadets\' parade file plays on tick for tick after a quick load (the leader\'s halt where his walk ended is kept)', () => {
  // (the parade's first corner (60, 40) lies on the flagstones' edge: the planner ends his walk 0.6 m short of it, and
  // that end counts as the corner reached — a load that forgot it re-planned the walk for a tick, and the file fell a
  // step behind the unloaded game)
  const s = sim({ keep: ['cp1', 'cp2', 'cp3'] }); parkTeam(s);
  const files = (S) => ['cp1', 'cp2', 'cp3'].map((t) => { const e = S.get(t); return [e.x, e.z, e.heading]; });
  // play to a moment just before the leader's halt at the parade's north-west corner ends, then save
  assert.ok(s.run(400, () => { const b = s.get('cp1').brain; return b.routeIndex === 0 && b.atWait === false && !s.get('cp1').isMoving && b._wpGoal; }), 'the leader at the corner where his walk ended');
  const L = reload(s);
  for (let k = 0; k < 60 * 60; k++) {
    s.run(1 / 60); L.run(1 / 60);
    const a = files(s), b = files(L);
    if (JSON.stringify(a) !== JSON.stringify(b)) assert.fail(`the file parts from the unloaded game ${(k + 1) / 60} s after the load: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`);
  }
});
