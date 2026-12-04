/**
 * LIGHTS OUT mission 8: painted canvas textures for the mission's own weathered pieces (review r3: "smooth, untextured
 * primitives", "a smooth, unweathered pale cylinder") — the flak point's cast concrete, the S-boat's painted hull and
 * works, the coal lighter's riveted plates. Each is painted once per page on a canvas (seeded: the same picture every
 * load) and kept for the session, its GPU copy freed when a mission unloads (engine/texture-memory). Outside a browser
 * (node: unit tests, the headless runs) every texture is null and the materials fall back to a plain colour.
 * @module art/e08-paint
 */
import * as THREE from 'three';
import { rng } from './dressing.js';
import { releaseGpuOnUnload } from '../engine/texture-memory.js';

const HAS_DOM = typeof document !== 'undefined';
const TEX = new Map();

/** A canvas texture `key` (w × h px) painted by `paint(ctx, w, h, R)` (R: a seeded random in [0, 1)); null in node. */
export function canvasTexture(key, w, h, paint, { repeat = true, srgb = true } = {}) {
  if (!HAS_DOM) return null;
  if (TEX.has(key)) return TEX.get(key);
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  paint(ctx, w, h, rng(hashKey(key)));
  const t = new THREE.CanvasTexture(cv);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.anisotropy = 8; t.name = `e08:${key}`;
  TEX.set(key, releaseGpuOnUnload(t));
  return t;
}
const hashKey = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };

/** rgba() string. */
export const rgba = (r, g, b, a = 1) => `rgba(${r | 0},${g | 0},${b | 0},${a})`;

/** Per-pixel grain (± amp of 255) and a few octaves of soft value noise (± blot), multiplied into what is painted. */
export function grain(ctx, w, h, R, { amp = 10, blot = 0, scale = 64 } = {}) {
  const img = ctx.getImageData(0, 0, w, h), d = img.data;
  // (the blotch field: a coarse random lattice, bilinear, two octaves; wraps at the canvas edges)
  const lat = (n) => { const cw = Math.max(2, Math.round(w / n)), ch = Math.max(2, Math.round(h / n)), a = new Float32Array(cw * ch); for (let i = 0; i < a.length; i++) a[i] = R() * 2 - 1; return { cw, ch, a }; };
  const L1 = blot ? lat(scale) : null, L2 = blot ? lat(scale / 3) : null;
  const sample = (L, x, y) => {
    const fx = (x / w) * L.cw, fy = (y / h) * L.ch, i0 = Math.floor(fx), j0 = Math.floor(fy), tx = fx - i0, ty = fy - j0;
    const at = (i, j) => L.a[((j % L.ch) + L.ch) % L.ch * L.cw + (((i % L.cw) + L.cw) % L.cw)];
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    return at(i0, j0) * (1 - sx) * (1 - sy) + at(i0 + 1, j0) * sx * (1 - sy) + at(i0, j0 + 1) * (1 - sx) * sy + at(i0 + 1, j0 + 1) * sx * sy;
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = (y * w + x) * 4;
    const m = blot ? 1 + blot * (0.7 * sample(L1, x, y) + 0.3 * sample(L2, x, y)) : 1, n = (R() - 0.5) * 2 * amp;
    d[k] = Math.max(0, Math.min(255, d[k] * m + n)); d[k + 1] = Math.max(0, Math.min(255, d[k + 1] * m + n)); d[k + 2] = Math.max(0, Math.min(255, d[k + 2] * m + n));
  }
  ctx.putImageData(img, 0, 0);
}

/** A run down from (x, y) — rain, rust, salt: `len` px long, `w0` px wide at its head, fading and wandering as it
 * falls; drawn twice when it crosses a wrapping edge (`wrapW`: the canvas width, 0: none). */
export function streak(ctx, x, y, w0, len, col, R, { wrapW = 0, wander = 0.6, taper = 0.6 } = {}) {
  const draw = (ox) => {
    let cx = x + ox;
    const steps = Math.max(4, Math.round(len / 3));
    for (let s = 0; s < steps; s++) {
      const t = s / steps, yy = y + t * len, a = (1 - t) ** 1.3 * (0.75 + 0.25 * R());
      const ww = Math.max(0.6, w0 * (1 - taper * t) * (0.8 + 0.4 * R()));
      cx += (R() - 0.5) * wander;
      ctx.fillStyle = col(a); ctx.fillRect(cx - ww / 2, yy, ww, len / steps + 1);
    }
  };
  draw(0);
  if (wrapW && x < w0 * 3) draw(wrapW);
  if (wrapW && x > wrapW - w0 * 3) draw(-wrapW);
}

/** A ragged blob (a spall, a stain): an irregular polygon round (x, y), mean radius r px, `n` lobes. */
export function blob(ctx, x, y, r, R, { n = 9, rough = 0.45, sx = 1, sy = 1 } = {}) {
  ctx.beginPath();
  const ph = R() * 6.3, pts = Math.max(8, n * 2);
  for (let k = 0; k <= pts; k++) {
    const a = (k / pts) * Math.PI * 2, rr = r * (1 - rough * 0.5 + rough * (0.5 * Math.sin(a * 3 + ph) * 0.5 + 0.5 * R()));
    const px = x + Math.cos(a) * rr * sx, py = y + Math.sin(a) * rr * sy;
    if (k) ctx.lineTo(px, py); else ctx.moveTo(px, py);
  }
  ctx.closePath();
}

/** A soft round smudge (radial gradient) of colour `c` ([r, g, b]) and peak alpha `a`. */
export function smudge(ctx, x, y, r, c, a, { sx = 1, sy = 1 } = {}) {
  ctx.save(); ctx.translate(x, y); ctx.scale(sx, sy);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
  g.addColorStop(0, rgba(c[0], c[1], c[2], a)); g.addColorStop(1, rgba(c[0], c[1], c[2], 0));
  ctx.fillStyle = g; ctx.fillRect(-r, -r, r * 2, r * 2);
  ctx.restore();
}

/** A crack: a wandering dark line from (x, y), `len` px, heading `ang`, branching once in a while. */
export function crack(ctx, x, y, len, ang, R, a = 0.5, depth = 0) {
  ctx.strokeStyle = rgba(30, 29, 27, a); ctx.lineWidth = depth ? 0.8 : 1.3;
  ctx.beginPath(); ctx.moveTo(x, y);
  let px = x, py = y;
  for (let s = 0; s < len; s += 4) {
    ang += (R() - 0.5) * 0.8; px += Math.cos(ang) * 4; py += Math.sin(ang) * 4; ctx.lineTo(px, py);
    if (depth < 1 && R() < 0.05) { ctx.stroke(); crack(ctx, px, py, len * 0.4, ang + (R() - 0.5) * 2, R, a * 0.8, depth + 1); ctx.strokeStyle = rgba(30, 29, 27, a); ctx.lineWidth = depth ? 0.8 : 1.3; ctx.beginPath(); ctx.moveTo(px, py); }
  }
  ctx.stroke();
}
