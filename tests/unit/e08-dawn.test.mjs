/**
 * LIGHTS OUT e08 "Lights Out": the dawn (art/e08-dawn.js; docs/expansion/e08.md §13). The rig starts as the mission's
 * own night rig, ends at grey first light, and gets lighter and greyer all the way (review r4: the old dawn targets sat
 * below the lifted night rig and the map darkened by 15-23 % as the clock ran down — the negative control below).
 */
import { test, assert } from './lib.mjs';
import * as THREE from 'three';
import { resolveLighting } from '../../src/engine/lighting.js';
import { GRADES, gradeFor, bakeLUTData } from '../../src/engine/grade.js';
import { E08_DAWN, dawnKey, dawnFactor, dawnRig, lerpGrade, lightDir, rigLevel } from '../../src/art/e08-dawn.js';
import E08 from '../../src/missions/expansion/e08_lights_out.js';

/** The night as the game sets it for e08 (renderer.setTheater of the mission's lighting; the art's moon fill). */
function e08Night() {
  const L = resolveLighting(E08.theater, E08.lighting);
  return {
    sunI: L.sunIntensity, sunC: new THREE.Color(L.sunColor), sunDir: lightDir(L.sunAzimuth, L.sunElevation),
    hemiI: L.hemiIntensity, hemiC: new THREE.Color(L.hemiSky), hemiG: new THREE.Color(L.hemiGround),
    fillI: 1.3, fillC: new THREE.Color(0xbfc0c8), env: L.envIntensity, exposure: L.exposure,
    fog: new THREE.Color(L.fog.color), far: L.fog.far, grade: gradeFor(L.lut), az: L.sunAzimuth,
  };
}
const fillDirOf = (night) => lightDir(night.az + 180, 12); // (art: the moon's fill from the opposite side, 12° up)
const lum = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
const sat = (c) => { const mx = Math.max(c.r, c.g, c.b); return mx > 0 ? (mx - Math.min(c.r, c.g, c.b)) / mx : 0; };
const azEl = (d) => [(THREE.MathUtils.radToDeg(Math.atan2(d.x, -d.z)) + 360) % 360, THREE.MathUtils.radToDeg(Math.asin(d.y))];

test('e08 dawn: the clock → 0 at 03:10, 1 at first light, rising, held at 1 once it has run out', () => {
  assert.equal(dawnFactor(null), 0);
  assert.equal(dawnFactor({ t: 1500, remaining: 1500 }), 0);
  assert.equal(dawnFactor({ t: 1500, remaining: 0 }), 1);
  let prev = -1;
  for (let r = 1500; r >= 0; r -= 50) { const f = dawnFactor({ t: 1500, remaining: r }); assert.ok(f > prev, `rising at remaining ${r}`); prev = f; }
  assert.ok(Math.abs(dawnFactor({ t: 1500, remaining: 50 }) - 0.954) < 0.002, 't = 1450 s on Hard: f ≈ 0.95');
});

test('e08 dawn: at the clock\'s start the rig is the night exactly (the mission opens as it did)', () => {
  const N = e08Night(), r = dawnRig(N, 0);
  assert.equal(r.sunI, N.sunI); assert.equal(r.hemiI, N.hemiI); assert.equal(r.fillI, N.fillI); assert.equal(r.env, N.env);
  assert.equal(r.exposure, N.exposure); assert.equal(r.far, N.far);
  for (const k of ['sunC', 'hemiC', 'hemiG', 'fillC', 'fog']) assert.ok(r[k].equals(N[k]), k);
  assert.ok(r.sunDir.distanceTo(N.sunDir) < 1e-9, 'key direction');
  assert.equal(r.glowI, 0, 'no first light yet');
  assert.deepEqual(bakeLUTData(r.grade, 17), bakeLUTData(GRADES.night, 17), 'grade = night');
});

test('e08 dawn: every key ends brighter and greyer than the lifted night rig (review r4)', () => {
  const N = e08Night(), D = E08_DAWN, r = dawnRig(N, 1);
  assert.ok(D.key.I > N.sunI, `key ${D.key.I} > night ${N.sunI}`);
  assert.ok(D.hemi.I >= N.hemiI, `sky fill ${D.hemi.I} >= night ${N.hemiI}`);
  assert.ok(D.fill.I > N.fillI, `fill ${D.fill.I} > night ${N.fillI}`);
  assert.ok(D.env >= N.env, `image light ${D.env} >= night ${N.env}`);
  assert.ok(lum(r.hemiC) > 2 * lum(N.hemiC), 'the sky fill much lighter');
  assert.ok(sat(r.hemiC) < 0.5 * sat(N.hemiC), `the sky fill greyer (saturation ${sat(N.hemiC).toFixed(2)} → ${sat(r.hemiC).toFixed(2)})`);
  assert.ok(lum(r.fillC) > lum(N.fillC) && sat(r.fillC) < sat(N.fillC), 'the fill lighter and greyer');
  assert.ok(lum(r.fog) > 4 * lum(N.fog) && sat(r.fog) < 0.5 * sat(N.fog), 'the fog lighter and greyer');
  assert.ok(r.far > N.far, 'the fog thinner');
  assert.ok(sat(r.sunC) < 0.5 * sat(N.sunC), 'the moon\'s cold light greys under the sky');
  assert.ok(D.glow.I > 0 && r.glowC.r > r.glowC.g && r.glowC.g > r.glowC.b, 'the first light warm (3400 K, greyed)');
  assert.ok(sat(r.glowC) < 0.5, 'and greyed, not orange');
  // the grade goes over towards 'temperate' (design §1): three quarters of the way, its cold balance mostly gone
  assert.ok(D.gradeMix >= 0.7 && D.gradeMix <= 1, 'most of the way to temperate');
  assert.deepEqual(bakeLUTData(r.grade, 17), bakeLUTData(lerpGrade(GRADES.night, GRADES.temperate, D.gradeMix), 17), 'grade = night → temperate');
  const gr = r.grade, gn = GRADES.night, gt = GRADES.temperate;
  assert.ok(gr.wb[2] < gn.wb[2] && gr.wb[2] - gt.wb[2] < 0.3 * (gn.wb[2] - gt.wb[2]), 'the night\'s blue push mostly gone');
});

test('e08 dawn: first light in the low east-north-east (design: the sun 2° under the horizon there, 3400 K); the moon\'s shadows stay put', () => {
  const N = e08Night();
  const [az0, el0] = azEl(N.sunDir);
  assert.ok(Math.abs(az0 - 315) < 1e-6 && Math.abs(el0 - 42) < 1e-6, 'the night key is the mission\'s moon (NW, 42°)');
  for (const f of [0, 0.3, 0.7, 1]) {
    const r = dawnRig(N, f), [az, el] = azEl(r.glowDir);
    assert.ok(az > 45 && az < 90 && el > 5 && el < 20, `first light low in the ENE (az ${az.toFixed(1)}, el ${el.toFixed(1)})`);
    assert.ok(r.sunDir.distanceTo(N.sunDir) < 1e-9, `the shadow-casting key keeps the moon's direction at f ${f} (no shadow sweeps across the harbour)`);
  }
  let prev = -1;
  for (let i = 0; i <= 20; i++) { const g = dawnRig(N, i / 20).glowI; assert.ok(g > prev, 'the first light grows all the way'); prev = g; }
});

test('e08 dawn: the light level rises all through the dawn and ends well above the night', () => {
  const N = e08Night(), fd = fillDirOf(N);
  const l0 = rigLevel(dawnRig(N, 0), fd);
  let prev = l0;
  for (let i = 1; i <= 40; i++) { const l = rigLevel(dawnRig(N, i / 40), fd); assert.ok(l > prev, `rising at f ${i / 40}: ${l} > ${prev}`); prev = l; }
  assert.ok(prev / l0 > 1.4, `first light ${prev.toFixed(3)} vs night ${l0.toFixed(3)}: x${(prev / l0).toFixed(2)}`);
});

test('e08 dawn: negative control — the r4 targets (sun 1.1 warm, sky fill 0.55, fill ×0.5) darken the map', () => {
  const N = e08Night(), fd = fillDirOf(N);
  const old = { ...dawnKey(), key: { color: 0xd8b8b0, grey: 0, I: 1.1 }, glow: { ...dawnKey().glow, I: 0 }, hemi: { sky: 0x8a8ea0, ground: N.hemiG.getHex(), I: 0.55 },
    fill: { color: 0xbfc0c8, I: 0.65 }, env: N.env };
  assert.ok(rigLevel(dawnRig(N, 0.954, old), fd) < rigLevel(dawnRig(N, 0), fd), 'the old dawn reads darker than the night (what the test above guards)');
});

test('e08 dawn: the blended grade bakes a few slices at a time to the whole lattice', () => {
  const g = lerpGrade(GRADES.night, GRADES.temperate, 0.37);
  const whole = bakeLUTData(g, 32), sliced = new Uint8Array(32 ** 3 * 4);
  for (let b = 0; b < 32; b += 8) bakeLUTData(g, 32, sliced, b, b + 8);
  assert.deepEqual(sliced, whole);
});
