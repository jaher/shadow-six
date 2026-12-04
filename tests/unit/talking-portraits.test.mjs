/**
 * Talking portraits (docs/talking-portraits.md; design-spec §6.3): the shipped 256 px clip set covers every
 * recorded commando line (primary + urgent alt take) of the audio pack, voice paths resolve to the audio pack's
 * byte-identical files, size budget; clip choice for barks (recorded take id, alt take, text fallback, silent
 * lines, enemies), theater grade, the photo-still registry and the no-DOM fallback.
 */
import { readFileSync, existsSync, statSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, assert } from './lib.mjs';
import { TalkingPortraits, ROLE_TO_CHAR, OUTFIT_CHAR, UNIFORM_CHAR, charForUnit, charForSpawn, themeFor, KEY_LINES, nextLine, ownVoiceGate, OWN_VOICE_CD } from '../../src/ui/talking-portraits.js';
import { registerPortraitPhoto, portraitPhotoURL, getPortraitURL, onPortraitPhotos } from '../../src/art/portraits.js';
import { LINES } from '../../src/audio/voice-lines.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../assets');
const P = join(ROOT, 'portraits');
const man = JSON.parse(readFileSync(join(P, 'manifest.json'), 'utf8'));
const vox = JSON.parse(readFileSync(join(ROOT, 'audio/voice/lines.json'), 'utf8'));
const ROLES = ['greenberet', 'sniper', 'diver', 'sapper', 'driver', 'spy', 'tonino', 'grethe']; // the six + LIGHTS OUT guests (keys 7 / 8)
const du = (d) => readdirSync(d, { withFileTypes: true }).reduce((n, f) => n + (f.isDirectory() ? du(join(d, f.name)) : statSync(join(d, f.name)).size), 0);
const files256 = (clip) => ['webm', 'mp4', 'jpg'].map((x) => join(P, `${clip.replace('{size}', '256')}.${x}`));

test('portraits: every commando and guest role maps to a character with idle + talk loop + poster', () => {
  for (const r of ROLES) {
    const c = ROLE_TO_CHAR[r], e = man.characters[c];
    assert.ok(e, `${r} -> ${c}`);
    assert.equal(e.game_id, r);
    for (const k of ['idle', 'talk_loop']) for (const f of files256(e[k].clip)) assert.ok(existsSync(f) && statSync(f).size > 500, f);
    assert.ok(existsSync(join(P, e.poster.replace('{size}', '256'))));
  }
  assert.deepEqual(man.sizes, [256]);
});

test('portraits: every rendered take has its clip (primary + urgent alt); other recorded lines use the talk loop', () => {
  let n = 0, loop = 0;
  const core = new Set(Object.values(KEY_LINES).flat());
  for (const l of vox.lines) {
    const c = ROLE_TO_CHAR[l.speaker]; if (!c) continue; // German guards have no portrait
    const x = man.characters[c].lines[l.rec];
    if (!x) { assert.ok(!core.has(l.rec), `${l.speaker}/${l.rec}: core line needs a clip`); loop++; continue; } // voices v2 flavour/pain take
    assert.equal(x.text, l.text, `${l.speaker}/${l.rec}: clip rendered from the subtitle text`);
    for (const f of files256(x.clip)) assert.ok(existsSync(f), f);
    if (l.alt) { assert.ok(x.alt, `${l.speaker}/${l.rec}: alt clip`); for (const f of files256(x.alt.clip)) assert.ok(existsSync(f), f); n++; }
    n++;
  }
  assert.ok(n >= 96, `${n} takes covered`);
  // …every rendered clip is a line of the pack, and every core (KEY_LINES) line in LINES has its clip
  for (const e of Object.values(man.characters)) for (const r of Object.keys(e.lines)) assert.ok(vox.lines.some((l) => l.speaker === e.game_id && l.rec === r), `${e.game_id}/${r} in the pack`);
  for (const r of ROLES) for (const k of ['select', 'ack_move', 'ack_act', 'hurt']) for (const l of LINES[r][k].filter((x) => core.has(x.rec))) {
    assert.ok(man.characters[ROLE_TO_CHAR[r]].lines[l.rec], `${r}.${k}: ${l.rec}`);
  }
});

test('portraits: the uniformed Lark has her own set (by her model; by spawn + mission for the prefetch)', () => {
  const C = man.characters, aux = C.grethe_aux;
  assert.ok(aux, 'grethe_aux set');
  assert.equal(aux.game_id, 'grethe');                                   // her lines, her voice: only the face differs
  for (const k of ['idle', 'talk_loop']) for (const f of files256(aux[k].clip)) assert.ok(existsSync(f) && statSync(f).size > 500, f);
  assert.ok(aux.idle.clip.startsWith('grethe_aux/') && aux.poster.startsWith('grethe_aux/'));
  assert.deepEqual(Object.keys(aux.lines).sort(), Object.keys(C.grethe.lines).sort());
  for (const k of ['still', 'downed']) { const f = aux.pain?.[k]; assert.ok(f && f.startsWith('grethe_aux/') && existsSync(join(P, f.replace('{size}', '256'))), `aux pain.${k}`); }
  assert.equal(aux.pain.flinch.length, C.grethe.pain.flinch.length);
  const keys = (e) => Object.values(e.lines).flatMap((x) => [x.key, x.alt?.key]).filter(Boolean);
  assert.equal(keys(aux).filter((k) => keys(C.grethe).includes(k)).length, 0, 'cache keys are the set\'s own');
  // by the model the unit wears (humanoid-real characterId) ...
  assert.equal(charForUnit({ role: 'grethe', model: { characterId: 'grethe_aux' } }, C), 'grethe_aux');
  assert.equal(charForUnit({ role: 'grethe', model: { characterId: 'grethe' } }, C), 'grethe');
  assert.equal(charForUnit({ role: 'grethe' }, C), 'grethe');
  assert.equal(charForUnit({ role: 'grethe', model: { characterId: 'grethe_aux' } }, { grethe: C.grethe }), 'grethe', 'no set: her role\'s');
  assert.equal(charForUnit({ role: 'sniper', model: { characterId: 'sniper' } }, C), 'sniper');
  // ... and before the units exist, by the rule that dresses the model (character manifest roles.grethe)
  const R = JSON.parse(readFileSync(join(ROOT, 'characters/manifest.json'), 'utf8')).roles.grethe;
  assert.equal(R.uniform, UNIFORM_CHAR.grethe.char); assert.equal(R.uniformFrom ?? 6, UNIFORM_CHAR.grethe.from);
  assert.equal(OUTFIT_CHAR[R.uniform], 'grethe_aux');
  assert.equal(charForSpawn({ role: 'grethe' }, 'e05_cold_iron', C), 'grethe');
  assert.equal(charForSpawn({ role: 'grethe' }, 'e06', C), 'grethe_aux');
  assert.equal(charForSpawn({ role: 'grethe' }, 'e08_lights_out', C), 'grethe_aux');
  assert.equal(charForSpawn({ role: 'grethe', outfit: 'civilian' }, 'e08', C), 'grethe');
  assert.equal(charForSpawn({ role: 'grethe', outfit: 'uniform' }, 'b00', C), 'grethe_aux');
  assert.equal(charForSpawn({ role: 'tonino' }, 'e08', C), 'tonino');
  assert.equal(charForSpawn({ role: 'diver' }, 'm07', C), 'marine');
  // a bark from her: her uniformed face; the role's photo still follows the set the mission dresses her in
  const { tp, calls } = rig();
  assert.equal(tp._charOf({ speaker: 'grethe', unit: { role: 'grethe', model: { characterId: 'grethe_aux' } } }), 'grethe_aux');
  assert.equal(tp._charOf({ speaker: 'grethe', unit: { role: 'grethe', model: { characterId: 'grethe' } } }), 'grethe');
  assert.equal(tp._charOf({ speaker: 'grethe' }), 'grethe');
  const rec = Object.keys(aux.lines)[0];
  tp._bark({ speaker: 'grethe', rec, take: 'primary', unit: { role: 'grethe', model: { characterId: 'grethe_aux' } } });
  assert.equal(calls.at(-1)?.char, 'grethe_aux'); assert.equal(calls.at(-1)?.clip, aux.lines[rec].clip);
  TalkingPortraits.photosFor(man, 'b/', 256, [['grethe', 'grethe_aux']]);
  assert.equal(portraitPhotoURL('grethe'), `b/${aux.poster.replace('{size}', '256')}`);
  TalkingPortraits.photosFor(man, 'b/', 256, [['grethe', 'grethe']]);
  assert.equal(portraitPhotoURL('grethe'), `b/${C.grethe.poster.replace('{size}', '256')}`);
  registerPortraitPhoto('grethe', null);
});

test('portraits: voice paths resolve (audio pack, identical files) and the set fits its budget', () => {
  for (const e of Object.values(man.characters)) for (const x of Object.values(e.lines)) for (const y of [x, x.alt].filter(Boolean)) {
    for (const k of ['voice', 'voice_m4a']) assert.ok(existsSync(join(P, y[k])), `${y[k]}`);
    assert.ok(y.lead > 0 && y.voice_seconds > 0.3 && y.seconds > y.voice_seconds, `${y.clip} timing`);
  }
  // 10 MB per six characters (the six's set: 9.2 MB): the budget scales with the cast, so each guest's set must stay as
  // lean as a commando's (LIGHTS OUT: Tonino 1.5 MB, Lark 1.1 MB)
  const mb = du(P) / 1048576, cap = 10 * Object.keys(man.characters).length / 6;
  assert.ok(mb < cap, `assets/portraits ${mb.toFixed(2)} MB < ${cap.toFixed(1)} MB`);
  assert.ok(existsSync(join(P, 'LICENSES.json')));
  const credits = readFileSync(join(ROOT, '../CREDITS.md'), 'utf8');
  assert.match(credits, /LivePortrait/);
});

function rig({ pack = true } = {}) {
  const tp = new TalkingPortraits({ events: null, audio: { engine: { voiceSpeakers: new Set(pack ? ROLES : []) } } });
  tp.man = man; tp.ok = true;
  const calls = [];
  tp._play = (unit, char, entry, o) => calls.push({ char, clip: entry?.clip || 'talk_loop', dur: o.dur });
  return { tp, calls };
}

test('portraits: bark -> exact clip of the take heard (rec, alt), text fallback, silent / enemy lines ignored', () => {
  const { tp, calls } = rig();
  const sap = { id: 4, role: 'sapper', kind: 'commando', alive: true };
  tp._bark({ unit: sap, speaker: 'sapper', line: 'ack_move', text: 'On my way.', rec: 'on_my_way', take: 'primary', duration: 1.2 });
  tp._bark({ unit: sap, speaker: 'sapper', line: 'hurt', text: "I'm hit!", rec: 'i_m_hit', take: 'alt', duration: 0.9 });
  tp._bark({ unit: sap, speaker: 'sapper', line: 'select', text: 'Ready.' }); // no rec: text match
  tp._bark({ unit: sap, speaker: 'sapper', line: 'cant', text: 'Wrong tool for that.', duration: 1.4 }); // pack: silent
  tp._bark({ unit: { role: 'soldier', kind: 'enemy' }, speaker: 'ger', line: 'ger_halt', text: 'Halt!' });
  tp._bark({ unit: sap, speaker: 'sapper', line: 'ack_move', text: 'On my way.', rec: 'on_my_way', suppressed: true });
  assert.deepEqual(calls.map((c) => c.clip), ['sapper/on_my_way_{size}', 'sapper/i_m_hit_alt_{size}', 'sapper/ready_{size}']);
  // placeholder voices (no recorded pack): unrendered lines use the generic talk loop for the line's duration
  const b = rig({ pack: false });
  b.tp._bark({ unit: sap, speaker: 'sapper', line: 'cant', text: 'Wrong tool for that.', duration: 1.4 });
  assert.deepEqual(b.calls, [{ char: 'sapper', clip: 'talk_loop', dur: 1.4 }]);
  const alt = tp.entryFor('spy', { rec: 'on_my_way', take: 'alt' });
  const pri = man.characters.spy.lines.on_my_way;
  assert.ok(alt.clip !== pri.clip && alt.voice_seconds !== pri.voice_seconds && /alt/.test(alt.voice), 'alt take has its own clip + timing');
});

test('portraits: theater grade, photo registry, no-DOM fallback', async () => {
  assert.equal(themeFor({ theater: 'snow' }), 'snow');
  assert.equal(themeFor({ theater: 'desert' }), 'desert');
  assert.equal(themeFor({ theater: 'temperate' }), 'europe');
  assert.equal(themeFor({ theater: 'snow', lighting: { sunElevDeg: -8 } }), 'night');
  registerPortraitPhoto('sapper', 'assets/portraits/sapper/idle_256.jpg');
  assert.equal(portraitPhotoURL('sapper'), 'assets/portraits/sapper/idle_256.jpg');
  assert.equal(getPortraitURL('sapper'), ''); // outside the browser
  registerPortraitPhoto('sapper', null);
  assert.equal(portraitPhotoURL('sapper'), null);
  const tp = new TalkingPortraits({ events: null });
  assert.equal(await tp.load([{ id: 1, role: 'spy' }]), false);
  assert.equal(tp.ok, false);
});

test('portraits: photo registration notifies subscribers (top-bar refresh)', () => {
  const seen = [];
  const unsub = onPortraitPhotos((role, url) => seen.push([role, url]));
  registerPortraitPhoto('driver', 'assets/portraits/driver/idle_256.jpg');
  assert.deepEqual(seen, [['driver', 'assets/portraits/driver/idle_256.jpg']]);
  registerPortraitPhoto('driver', null); // unregistration is silent
  assert.deepEqual(seen, [['driver', 'assets/portraits/driver/idle_256.jpg']]);
  unsub();
  registerPortraitPhoto('driver', 'assets/portraits/driver/idle_256.jpg');
  assert.deepEqual(seen, [['driver', 'assets/portraits/driver/idle_256.jpg']]);
  registerPortraitPhoto('driver', null);
});

test('portraits: probe retries after a failed fetch (no poisoned cache)', async () => {
  let calls = 0;
  const fakeFetch = async () => {
    calls++;
    if (calls === 1) return { ok: false, status: 503 };
    return { ok: true, json: async () => man };
  };
  assert.equal(await TalkingPortraits.probe({ base: 'test-retry/', fetch: fakeFetch }), null);
  assert.equal(calls, 1);
  const got = await TalkingPortraits.probe({ base: 'test-retry/', fetch: fakeFetch });
  assert.equal(calls, 2);
  assert.ok(got && got.version === man.version);
  assert.equal(portraitPhotoURL('greenberet'), 'test-retry/green_beret/idle_256.jpg');
  for (const r of ROLES) registerPortraitPhoto(r, null);
});

test('portraits: own-voice line rotation starts at "yes_sir", never repeats back to back, covers every line', () => {
  assert.equal(KEY_LINES.select[0], 'yes_sir');
  assert.equal(nextLine([], null), null);
  assert.equal(nextLine(['only'], 'only'), 'only');
  const seen = [];
  let prev;
  for (let i = 0; i < 7; i++) { prev = nextLine(KEY_LINES.select, prev); seen.push(prev); }
  assert.equal(seen[0], 'yes_sir');
  for (let i = 1; i < seen.length; i++) assert.notEqual(seen[i], seen[i - 1], `repeat at ${i}`);
  assert.deepEqual([...new Set(seen)].sort(), [...KEY_LINES.select].sort());
  assert.equal(nextLine(KEY_LINES.ack_move, 'not-a-line'), KEY_LINES.ack_move[0], 'unknown previous -> first');
  // every rotated line is rendered for every character
  for (const c of Object.values(man.characters)) for (const k of ['select', 'ack_move', 'ack_act']) for (const n of KEY_LINES[k]) assert.ok(c.lines[n], `${c.game_id}: ${n}`);
});

test('portraits: own-voice cooldowns: rapid re-selection of the same man stays quiet, a new man always speaks', () => {
  const last = new Map(), a = { id: 1 }, b = { id: 2 };
  assert.ok(ownVoiceGate(last, a, 'select', 0));
  assert.ok(!ownVoiceGate(last, a, 'select', 1), 'same man, inside the select cooldown');
  assert.ok(ownVoiceGate(last, b, 'select', 1.05), 'new man speaks at once');
  assert.ok(ownVoiceGate(last, a, 'select', 1.7), 'back to the first man (someone else spoke since): speaks');
  assert.ok(!ownVoiceGate(last, a, 'select', 2.5), 'him again: quiet');
  assert.ok(ownVoiceGate(last, a, 'select', 1.7 + OWN_VOICE_CD.select + 0.01), 'after the cooldown');
  assert.ok(ownVoiceGate(last, a, 'ack_move', 1.7 + OWN_VOICE_CD.select + 0.7), 'an order after a selection: short gap only');
  assert.ok(!ownVoiceGate(last, a, 'ack_move', 1.7 + OWN_VOICE_CD.select + 0.9), 'order spam: 0.6 s gap');
});
