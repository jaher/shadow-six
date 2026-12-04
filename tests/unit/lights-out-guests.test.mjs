/**
 * LIGHTS OUT guests, game side (Tonino Esposito, Grethe Holm "Lark"): clip mapping (Tonino's street throw, Grethe's
 * small talk), hand weapons and props, Grethe's uniform body from e06 on, the throw's release height, Help dossiers,
 * bark lines and the SMALL TALK label. The bodies themselves: tools/characters/guests (specs tonino / grethe / grethe_aux).
 */
import { readFileSync } from 'node:fs';
import { test, assert } from './lib.mjs';
import { mapAnim, actionWeapon, CARRY_WEAPON, weaponClass } from '../../src/art/unit-anim-map.js';
import { wearsUniform } from '../../src/art/humanoid-real.js';
import { releaseHeight, releaseAhead, Thrown, THROW_TIME } from '../../src/abilities/bcd-throw.js';
import { GUESTS } from '../../src/art/characters/guests/guestkit.js';
import { ABILITIES } from '../../src/abilities/registry.js';
import '../../src/abilities/bcd-guns.js';
import { GUEST_DOSSIERS, DOSSIERS } from '../../src/ui/help.js';
import { COMMANDO_LINES } from '../../src/ui/bark-lines.js';
import { itemDef } from '../../src/items.js';
import { LINES, RULES } from '../../src/audio/voice-lines.js';

const src = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

test('Tonino throws stones with his own street throw, and his packs too (his runtime alias of throw); the six keep theirs', () => {
  assert.deepEqual(mapAnim('throw', { role: 'tonino', actionId: 'stone' }), ['throw_stone', 'throw']);
  assert.deepEqual(mapAnim('throw', { role: 'tonino', actionId: 'cigarettes' }), ['throw']);
  assert.equal(GUESTS.tonino.alias.throw, 'throw_tonino', 'r13: his packs go with his own street throw (not the six\'s bowling throw)');
  assert.equal(GUESTS.tonino.alias.throw_stone, undefined, 'stones stay on throw_stone (the stone prop is bound to it)');
  assert.deepEqual(mapAnim('throw', { role: 'greenberet', actionId: 'stone' }), ['throw']);
});

test('Grethe\'s small talk: a step-in clip, then the held conversation loop while a soldier looks (luring)', () => {
  assert.deepEqual(mapAnim('smalltalk', { role: 'grethe' }), ['smalltalk', 'talk', 'idle']);
  assert.deepEqual(mapAnim('idle', { role: 'grethe', luring: true }), ['smalltalk_idle', 'idle']);
  assert.deepEqual(mapAnim('idle', { role: 'grethe', luring: false }), ['idle']);
  assert.deepEqual(mapAnim('walk', { role: 'grethe', luring: true }), ['walk'], 'she walks normally while luring');
  assert.equal(ABILITIES.lipstick.label, 'Small talk', 'the D ability reads SMALL TALK (internal id stays lipstick)');
  assert.equal(itemDef('lipstick').label, 'Small talk', 'the knapsack item reads SMALL TALK too');
  assert.ok(/def wristwatch\(\)/.test(src('tools/blender/icons/models/tools.py')) && /lipstick = wristwatch/.test(src('tools/blender/icons/models/tools.py')),
    'the knapsack icon (item/lipstick, kit/lipstick) is her wristwatch, not a lipstick');
  assert.ok(/playAction\?\.\('smalltalk'/.test(src('src/abilities/bcd-guns.js')), 'the ability plays the step-in');
});

test('a soldier answers Lark\'s small talk as a young woman ("Fräulein"), not as the Spy\'s officer', () => {
  const g = LINES.ger.ger_smalltalk;
  assert.ok(g.length >= 3 && g.every((l) => l.gloss && !/Herr|Offizier|Hauptmann|Befehl/.test(l.text)), 'no officer address');
  assert.ok(RULES.ger_smalltalk, 'anti-spam rule');
  assert.ok(/e\.lipstick \? 'ger_smalltalk' : 'ger_distracted'/.test(src('src/audio/event-map.js')), 'the reply follows the lure');
});

test('hands: guests carry nothing; Grethe\'s pocket pistol comes out of the bag only for the Q shot', () => {
  assert.equal(CARRY_WEAPON.tonino, null);
  assert.equal(CARRY_WEAPON.grethe, null);
  assert.equal(actionWeapon('grethe', 'beretta'), 'beretta');
  assert.equal(weaponClass('beretta'), 'pistol', 'prone: she crawls unarmed and aims with the prone pistol clips');
  assert.deepEqual(mapAnim('aim', { stance: 'crawl', weapon: 'beretta' })[0], 'prone_pistol_aim');
  const w = src('src/art/characters/guests/weapons.js');
  assert.ok(/stone: \['throw_stone'\]/.test(w) && /cig_pack: \['throw', 'throw_lark', 'throw_lark_aux', 'throw_tonino'\]/.test(w), 'guest props bound to their throw clips');
  const meta = JSON.parse(src('assets/characters/anims/guest_anims.json'));
  const th = meta.throw_stone, hide = +w.match(/stone: \{ hideAfter: ([\d.]+),/)[1];
  assert.ok(Math.abs(hide * th.duration - th.release) <= 0.03, `the stone leaves the hand at the release (${(hide * th.duration).toFixed(2)} s vs ${th.release} s)`);
  const by = w.match(/hideAfterBy: \{ ([^}]*) \}/)[1];
  for (const c of ['throw_lark', 'throw_lark_aux', 'throw_tonino']) {
    const f = +by.match(new RegExp(`${c}: ([\\d.]+)`))[1];
    assert.ok(Math.abs(f * meta[c].duration - meta[c].release) <= 0.03, `the pack leaves the hand at ${c}'s release`);
  }
  const hr = src('src/art/humanoid-real.js');
  assert.ok(/equip: \(h, w\) => GW\.equip\(h, gW, w\)/.test(hr) && /prop: \(h, n\) => GW\.equipProp\(h, gW, n\)/.test(hr), 'guests runtime can hold weapons and props');
});

test('Grethe wears the signals auxiliary\'s grey from e06 on (after Hammerø); spawns can override', () => {
  const r = { default: 'grethe', uniform: 'grethe_aux' };
  assert.equal(wearsUniform(r, { missionId: 'e05' }), false, 'e05: held for questioning in her own clothes');
  assert.equal(wearsUniform(r, { missionId: 'e06' }), true);
  assert.equal(wearsUniform(r, { missionId: 'e08' }), true);
  assert.equal(wearsUniform(r, { missionId: 'b00' }), false, 'the sandbox shows her civilian look');
  assert.equal(wearsUniform(r, { missionId: 'm06' }), false, 'base campaign ids never switch');
  assert.equal(wearsUniform(r, { missionId: 'e02', outfit: 'uniform' }), true);
  assert.equal(wearsUniform(r, { missionId: 'e08', outfit: 'civilian' }), false);
  assert.equal(wearsUniform({ ...r, uniformFrom: 8 }, { missionId: 'e06' }), false, 'uniformFrom moves the switch');
});

test('Tonino\'s over-arm throw: the stone leaves his raised hand ahead of him and still lands on the spot (visual only)', () => {
  assert.equal(releaseHeight({ role: 'tonino' }), 1.55);
  assert.equal(releaseHeight({ role: 'spy' }), 1.4);
  assert.equal(releaseHeight(null), 1.4);
  assert.equal(releaseAhead({ role: 'spy' }), 0, 'the six unchanged');
  let landed = null;
  const st = new Thrown({ from: { x: 2, z: 3 }, to: { x: 2, z: 13 }, thrower: { role: 'tonino' }, flight: 0.6, what: 'stone', onLand: (x, z) => { landed = [x, z]; } });
  st.world = { events: { emit() {} }, removeLater() {} };
  assert.ok(Math.abs(st.x - 2) < 1e-9 && Math.abs(st.z - 3.3) < 1e-9 && st.y === 1.55, 'leaves the hand 0.3 m ahead, above his head');
  for (let i = 0; i < 12; i++) st.update(0.05);
  assert.deepEqual(landed.map((v) => +v.toFixed(6)), [2, 13], 'lands exactly on the target after its flight');
  const close = new Thrown({ from: { x: 0, z: 0 }, to: { x: 0.4, z: 0 }, thrower: { role: 'tonino' }, flight: 0.6, what: 'stone' });
  assert.equal(close.x, 0, 'no shift for a target closer than two hand-lengths');
});

test('the guests\' clips: the throw releases on the sim\'s THROW_TIME and plays out; Lark runs and walks her own short steps', () => {
  const meta = JSON.parse(src('assets/characters/anims/guest_anims.json'));
  const th = meta.throw_stone;
  assert.ok(th.duration >= 0.8 && th.duration <= 1.0, `throw_stone ${th.duration} s (a readable throw: 0.8-1.0 s)`);
  assert.ok(Math.abs(th.release - THROW_TIME) <= 0.03, `release ${th.release} s vs THROW_TIME ${THROW_TIME} s`);
  const um = src('src/art/unit-model.js');
  assert.ok(/PLAY_OUT = new Set\(\['throw_stone', 'throw_tonino', 'throw_lark', 'throw_lark_aux'\]\)/.test(um), 'the throw clips (his and Lark\'s) play to their end (only an idle waits)');
  for (const c of ['throw_tonino', 'throw_lark', 'throw_lark_aux']) {
    const tl = meta[c];
    assert.ok(tl && tl.duration >= 0.8 && tl.duration <= 1.0 && Math.abs(tl.release - THROW_TIME) <= 0.03, `${c} ${tl && tl.duration} s, release ${tl && tl.release} s`);
  }
  assert.equal(GUESTS.grethe.alias.throw, 'throw_lark'); assert.equal(GUESTS.grethe_aux.alias.throw, 'throw_lark_aux', 'the uniformed Lark tosses with her hips square');
  const run = meta.run_lark;
  assert.ok(run && run.loop && run.groundSpeed > 3 && run.groundSpeed < 4.5, 'run_lark is a looping gait with its ground speed');
  assert.ok(60 * run.groundSpeed / run.spm <= 1.1, `Lark's step ${(60 * run.groundSpeed / run.spm).toFixed(2)} m (the six: 1.35 m)`);
  for (const id of ['grethe', 'grethe_aux']) assert.equal(GUESTS[id].alias.run, 'run_lark', `${id} runs run_lark`);
  assert.equal(GUESTS.tonino.alias.run, undefined, 'Tonino keeps the six\'s run');
  assert.ok(src('src/art/characters/guests/ground.js').includes("'run_lark'"), 'run_lark lifts the boots out of the ground like every gait');
  // verify-r2: both Larks walked with the six's long military stride (walk_fast: 0.84 m steps at 158/min)
  const walk = meta.walk_lark;
  assert.ok(walk && walk.loop && walk.loco && walk.groundSpeed >= 2 && walk.groundSpeed <= 2.4, 'walk_lark is a looping gait at the walking speed');
  const step = 60 * walk.groundSpeed / walk.spm;
  assert.ok(step <= 0.78 && step >= 0.65, `Lark's walking step ${step.toFixed(2)} m (the six's walk_fast: 0.84 m)`);
  // r17 (verify-r11 #1): each Lark walks with her left hand kept out of her own bag (the aux bag rides higher)
  assert.equal(GUESTS.grethe.alias.walk, 'walk_lark', 'grethe walks walk_lark');
  assert.equal(GUESTS.grethe_aux.alias.walk, 'walk_lark_aux', 'grethe_aux walks walk_lark_aux');
  const wa = meta.walk_lark_aux;
  assert.ok(wa && wa.loop && wa.loco && wa.groundSpeed === walk.groundSpeed && wa.spm === walk.spm, 'walk_lark_aux is walk_lark\'s gait');
  for (const nm of ['walk_lark', 'walk_lark_aux']) assert.ok(src('src/art/characters/guests/ground.js').includes(`'${nm}'`), `${nm} lifts the shoes out of the ground like every gait`);
  // r17 (verify-r11 #1b): Tonino walks the six's gaits with his left arm a little out of his stone pouch: walk -> walk_tonino,
  // picked by speed like the six's walk (charkit VARIANTS: walk_tonino | walk_fast_tonino)
  assert.equal(GUESTS.tonino.alias.walk, 'walk_tonino', 'Tonino walks walk_tonino');
  for (const nm of ['walk_tonino', 'walk_fast_tonino']) {
    assert.ok(meta[nm] && meta[nm].loop, `${nm} is a looping gait`);
    assert.ok(src('src/art/characters/guests/ground.js').includes(`'${nm}'`), `${nm} lifts the boots out of the ground`);
  }
  assert.ok(meta.walk_fast_tonino.loco && meta.walk_fast_tonino.groundSpeed >= 2, 'walk_fast_tonino keeps the six\'s walk_fast ground speed');
  assert.ok(/walk_tonino: \[\['walk_tonino', 1\.45\], \['walk_fast_tonino', 1e9\]\]/.test(src('src/art/characters/guests/charkit.js')), 'walk_tonino picks its gait by speed like walk');
});

test('the guests\' idles: Lark\'s hand on her own bag (one set per outfit), Tonino\'s fists on his hips (r17, verify-r11 #1)', () => {
  const meta = JSON.parse(src('assets/characters/anims/guest_anims.json'));
  for (const [id, sfx] of [['grethe', ''], ['grethe_aux', '_aux']]) {
    const A = GUESTS[id].alias;
    if (sfx) for (const [k, v] of Object.entries({ idle: 'idle_grethe_aux', crouch_idle: 'crouch_idle_lark_aux', smalltalk: 'smalltalk_aux', smalltalk_idle: 'smalltalk_idle_aux', crouch_walk: 'crouch_walk_lark_aux' })) assert.equal(A[k], v, `${id} ${k} -> ${v}`);
    else assert.equal(A.idle, 'idle_grethe');
    for (const nm of ['idle_grethe', 'smalltalk_idle', 'crouch_idle_lark']) assert.ok(meta[nm + sfx] && meta[nm + sfx].loop, `${nm + sfx} loops`);
    assert.equal(meta['smalltalk' + sfx].next, 'smalltalk_idle' + sfx, `smalltalk${sfx} goes on with her own held conversation`);
  }
  assert.equal(GUESTS.tonino.alias.idle, 'idle_tonino');
  // r17: Tonino crouches with his right hand beside his bare knee, not with the thumb in his thigh (lo_clips limbclear)
  assert.equal(GUESTS.tonino.alias.crouch_idle, 'crouch_idle_tonino');
  assert.ok(meta.crouch_idle_tonino && meta.crouch_idle_tonino.loop, 'crouch_idle_tonino loops');
  const ground = src('src/art/characters/guests/ground.js');
  for (const nm of ['idle_grethe_aux', 'smalltalk_aux', 'smalltalk_idle_aux', 'crouch_idle_lark_aux', 'crouch_walk_lark_aux', 'crouch_idle_tonino']) assert.ok(ground.includes(`'${nm}'`), `${nm} grounded`);
  // r20 (verify-r14's prone check): dying from the crawl Tonino plays his own takes of die_prone / dead_prone (his left
  // hand off his cap) under the library names, so they stay prone clips (prone fit, grounding, weapon drop by name)
  assert.deepEqual(GUESTS.tonino.clipOverride, { die_prone: 'die_prone_tonino', dead_prone: 'dead_prone_tonino' });
  for (const [nm, base] of [['die_prone_tonino', 'die_prone'], ['dead_prone_tonino', 'dead_prone']]) {
    assert.ok(meta[nm] && meta[nm].prone && meta[nm].guest === 'tonino', `${nm} is Tonino's prone clip`);
    assert.equal(meta[nm].duration, meta[base].duration, `${nm} keeps ${base}'s timing`);
    assert.equal(!!meta[nm].loop, !!meta[base].loop, `${nm} loops like ${base}`);
  }
  assert.ok(/tpl\.clipOverride && tpl\.clipOverride\[name\]/.test(src('src/art/characters/guests/charkit.js')), 'charkit adapts the override under the library name');
  for (const id of ['grethe', 'grethe_aux']) assert.ok(!GUESTS[id].clipOverride, `${id} keeps the library's prone death`);
});

test('Help: the guests\' dossiers (keys 7 / 8) with kit icons that exist; bark lines in their own voices', () => {
  assert.deepEqual(GUEST_DOSSIERS.map((d) => [d.role, d.no]), [['tonino', 7], ['grethe', 8]]);
  assert.equal(DOSSIERS.length, 6, 'the six stay the base dossiers');
  const icons = src('src/ui/icon-manifest.js');
  for (const d of GUEST_DOSSIERS) for (const k of d.kit) assert.ok(icons.includes(`'item/${k}'`), `${d.role} kit icon ${k}`);
  assert.ok(!GUEST_DOSSIERS[1].kit.includes('lipstick'), 'no lipstick: her lure is small talk');
  for (const role of ['tonino', 'grethe']) {
    for (const k of ['select', 'ack_move', 'ack_act', 'cant', 'hurt', 'spotted', 'death']) assert.ok(COMMANDO_LINES[role][k]?.length, `${role}.${k}`);
  }
});

test('manifest roles for the guests, when the bodies are in (tonino; grethe + its uniform variant)', () => {
  const m = JSON.parse(src('assets/characters/manifest.json'));
  if (!m.roles.tonino) return;   // bodies land with the Blender lane (tools/characters/guests)
  assert.equal(m.roles.tonino.default, 'tonino');
  assert.equal(m.roles.grethe.default, 'grethe');
  for (const id of ['tonino', 'grethe']) assert.equal(m.characters[id].runtime, 'guests', `${id} on the guests runtime (tied / follow / prone transitions)`);
  if (m.roles.grethe.uniform) assert.ok(m.characters[m.roles.grethe.uniform], 'uniform body exists');
});

// r11 (verify-r6 #1-#3): Lark's own throw, fall and crawl - the six's clips spread her knees through a 1943 skirt
test('Lark plays her own throw, fall and crawl (guestkit LARK_ALIAS, ownDie)', async () => {
  const { readFileSync } = await import('node:fs');
  const g = readFileSync(new URL('../../src/art/characters/guests/guestkit.js', import.meta.url), 'utf8');
  for (const [from, to] of [['throw_stone', 'throw_lark'], ['die', 'die_lark'], ['dead', 'dead_lark'], ['crawl', 'crawl_lark'], ['crawl_idle', 'crawl_idle_lark']]) {
    assert.ok(new RegExp(`${from}: '${to}'`).test(g), `LARK_ALIAS maps ${from} -> ${to}`);
  }
  assert.ok(/grethe: \{[^}]*ownDie: true/.test(g) && /grethe_aux: \{[^}]*ownDie: true/.test(g), 'both Larks skip die_run (its stumble spreads the knees)');
  const lib = JSON.parse(readFileSync(new URL('../../assets/characters/anims/guest_anims.json', import.meta.url), 'utf8'));
  const names = JSON.stringify(lib);
  for (const c of ['throw_lark', 'throw_lark_aux', 'die_lark', 'dead_lark', 'crawl_lark', 'crawl_idle_lark']) assert.ok(names.includes(`"${c}"`), `${c} shipped in guest_anims`);
});
