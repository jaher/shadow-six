/**
 * LIGHTS OUT mission 8 "Lights Out": the dawn (docs/expansion/e08.md §13 "first light"; design §1 lighting, §9 "Dawn
 * lerp"). Over the first-light clock the night rig — the mission's own lifted moon rig: a cold moon high in the north-
 * west, the dark blue sky fill, the moon's fill thrown back from the south-east, the 'night' grade — goes over to grey
 * first light: the sky fill lifts and goes grey, the moon's light loses its blue under the brightening sky, a glow
 * comes up over the far shore in the low east-north-east (where the sun, 2° under the horizon at 04:40, will rise:
 * 3400 K, greyed — light without shadows, as before sunrise: the moon's shadows only wash out, nothing sweeps across
 * the harbour), the moon's fill lifts and greys, the image light and the Noor's reflections brighten, the fog pales and
 * thins, and the grade moves from 'night' to 'temperate'. Every key ends brighter and greyer than it starts: a frame at
 * first light is lighter than the same view at 03:10, never darker (review r4: the dawn targets sat below the lifted
 * night rig and the map darkened as the clock ran down).
 * Pure (THREE maths and data only): the art (e08-dressing.js) applies dawnRig() to the renderer every tick, and the
 * unit tests read it in node.
 * @module art/e08-dawn
 */
import * as THREE from 'three';
import { kelvinToColor } from '../engine/lighting.js';
import { GRADES } from '../engine/grade.js';

/**
 * Where the lerp ends. `shape`: the clock's elapsed share is raised to it (a slow start, the light coming faster towards
 * the end). `key`: the engine's key light (the moon, its shadows; its direction kept) at first light — colour and
 * intensity. `glow`: the first light over the far shore — a shadowless light from compass azimuth / elevation `az` / `el`
 * (°), its colour (`kelvin`, or a `color` hex, greyed by `grey` towards white), its intensity (none at 03:10). `hemi`:
 * the sky fill's sky / ground colours and intensity. `fill`: the moon's shadowless fill (art: e08:moon-fill) — colour and
 * intensity. `env`: the image-based light's intensity. `exposure`: null keeps the mission's. `fog`: colour and the far
 * distance as a multiple of the night's. `grade`: the GRADES id the night grade blends to (`gradeMix` of the way: 1 =
 * all the way). `water`: the Noor's sky
 * reflection (`env`) and sky light (`sky`) as multiples of the night's.
 */
export const E08_DAWN = Object.freeze({
  shape: 1.4,
  key: Object.freeze({ color: 0xd4d9e2, I: 1.3 }),
  glow: Object.freeze({ az: 66, el: 12, kelvin: 3400, grey: 0.45, I: 1.0 }),
  hemi: Object.freeze({ sky: 0x9ea8b8, ground: 0x45444a, I: 1.7 }),
  fill: Object.freeze({ color: 0xc4c6cb, I: 1.8 }),
  env: 1.7,
  exposure: null,
  fog: Object.freeze({ color: 0x737a85, far: 1.25 }),
  // (three quarters of the way to 'temperate': the night's cold not quite gone before the sun is up — all the way,
  // the daylight grade's warm balance turned the grey first light sepia)
  grade: 'temperate', gradeMix: 0.75,
  water: Object.freeze({ env: 2.2, sky: 2.6 }),
});

/** A mutable copy of the key (the art keeps one; the media probes tune it in place). */
export function dawnKey(D = E08_DAWN) {
  const out = {};
  for (const [k, v] of Object.entries(D)) out[k] = v && typeof v === 'object' ? { ...v } : v;
  return out;
}

/**
 * The dawn's progress 0..1 from the mission clock ({t, remaining}: world.missionTimer): (elapsed share)^shape; 0 with
 * no clock, 1 once it has run out (held: the clock stops at 0 and the dawn stays come).
 */
export function dawnFactor(timer, shape = E08_DAWN.shape) {
  if (!timer || !(timer.t > 0)) return 0;
  const e = Math.min(1, Math.max(0, 1 - (timer.remaining ?? timer.t) / timer.t));
  return e ** shape;
}

/** Compass azimuth / elevation (°) → the unit vector towards the light (north = −Z, east = +X: renderer.setSun). */
export function lightDir(azDeg, elDeg, out = new THREE.Vector3()) {
  const az = THREE.MathUtils.degToRad(azDeg), el = THREE.MathUtils.degToRad(elDeg);
  return out.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).normalize();
}

const GRADE_DEFAULTS = { wb: [1, 1, 1], lift: [0, 0, 0], gain: [1, 1, 1], gamma: 1, contrast: 1, saturation: 1, shadowTint: [0, 0, 0], highlightTint: [0, 0, 0], vibrance: 0 };

/** Two grades (engine/grade.js params) blended `t` of the way from `a` to `b` (missing keys at their defaults). */
export function lerpGrade(a, b, t, out = {}) {
  for (const k of Object.keys(GRADE_DEFAULTS)) {
    const d = GRADE_DEFAULTS[k], x = a?.[k] ?? d, y = b?.[k] ?? d;
    if (Array.isArray(d)) { const o = (out[k] ||= [0, 0, 0]); for (let i = 0; i < 3; i++) o[i] = x[i] + (y[i] - x[i]) * t; } else out[k] = x + (y - x) * t;
  }
  return out;
}

const lerp = (a, b, t) => a + (b - a) * t;
const _wht = new THREE.Color(1, 1, 1);

/** A colour from a `{kelvin | color, grey}` spec (cached on `out` by key). */
function specColor(spec, out, slot) {
  const key = `${spec.color ?? spec.kelvin}/${spec.grey ?? 0}`, c = (out[slot] ||= new THREE.Color());
  if (out[`${slot}_k`] !== key) {
    (spec.color != null ? c.setHex(spec.color) : c.copy(kelvinToColor(spec.kelvin))).lerp(_wht, spec.grey ?? 0);
    out[`${slot}_k`] = key;
  }
  return c;
}

/**
 * The rig at dawn progress `f` (0 = the night as the mission set it, 1 = first light). `night`: the start values as read
 * from the scene — {sunI, sunC, sunDir, hemiI, hemiC, hemiG, fillI, fillC, env, exposure, fog, far, grade}. Colours are
 * THREE.Color (linear), directions unit THREE.Vector3; `grade` is engine/grade.js params. Writes into `out` (reused).
 * The key keeps the moon's direction (its shadows stay where they were and fade under the sky); the glow's direction
 * is fixed in the east-north-east, its light growing from none.
 */
export function dawnRig(night, f, D = E08_DAWN, out = {}) {
  const k = Math.min(1, Math.max(0, f));
  const K = D.key, G = D.glow, H = D.hemi, F = D.fill;
  out.sunI = lerp(night.sunI, K.I, k);
  out.sunC = (out.sunC ||= new THREE.Color()).copy(night.sunC).lerp(specColor(K, out, '_keyC'), k);
  out.sunDir = (out.sunDir ||= new THREE.Vector3()).copy(night.sunDir);
  out.glowI = G.I * k;
  out.glowC = specColor(G, out, '_glowC');
  out.glowDir = lightDir(G.az, G.el, (out.glowDir ||= new THREE.Vector3()));
  out.hemiI = lerp(night.hemiI, H.I, k);
  out.hemiC = (out.hemiC ||= new THREE.Color()).copy(night.hemiC).lerp((out._hs ||= new THREE.Color()).setHex(H.sky), k);
  out.hemiG = (out.hemiG ||= new THREE.Color()).copy(night.hemiG).lerp((out._hg ||= new THREE.Color()).setHex(H.ground), k);
  out.fillI = lerp(night.fillI, F.I, k);
  out.fillC = (out.fillC ||= new THREE.Color()).copy(night.fillC).lerp((out._fc ||= new THREE.Color()).setHex(F.color), k);
  out.env = lerp(night.env, D.env, k);
  out.exposure = D.exposure == null ? night.exposure : lerp(night.exposure, D.exposure, k);
  out.fog = night.fog ? (out.fog ||= new THREE.Color()).copy(night.fog).lerp((out._fg ||= new THREE.Color()).setHex(D.fog.color), k) : null;
  out.far = night.far == null ? null : lerp(night.far, night.far * D.fog.far, k);
  out.grade = lerpGrade(night.grade, GRADES[D.grade] || GRADES.temperate, k * (D.gradeMix ?? 1), (out.grade ||= {}));
  out.waterEnv = lerp(1, D.water.env, k);
  out.waterSky = lerp(1, D.water.sky, k);
  out.f = k;
  return out;
}

/**
 * A light level for the rig (a proxy for how bright the map reads: the mean of what an up-facing patch of ground and a
 * wall facing the camera (south) receive — the key's and the glow's share on each by their angles, the sky fill's, the
 * fill's at its low south-east angle, the image light's), in linear luminance. The unit tests hold it rising all
 * through the dawn. `fillDir` the fill's unit direction (towards the light).
 */
export function rigLevel(r, fillDir) {
  const lum = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  const up = new THREE.Vector3(0, 1, 0), south = new THREE.Vector3(0, 0, 1);
  const recv = (n) => {
    const key = lum(r.sunC) * r.sunI * Math.max(0, r.sunDir.dot(n));
    const glow = r.glowC ? lum(r.glowC) * r.glowI * Math.max(0, r.glowDir.dot(n)) : 0;
    const t = 0.5 + 0.5 * n.y; // three's hemisphere light: mix(ground, sky, 0.5 + 0.5 n·up)
    const hemi = (lum(r.hemiG) * (1 - t) + lum(r.hemiC) * t) * r.hemiI;
    const fill = lum(r.fillC) * r.fillI * Math.max(0, fillDir.dot(n));
    return key + glow + hemi + fill + 0.1 * r.env;
  };
  return 0.5 * (recv(up) + recv(south));
}
