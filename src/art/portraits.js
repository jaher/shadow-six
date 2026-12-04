/**
 * Owned by ART (see docs/ARCHITECTURE.md). Commando portraits: the photo stills of the talking-portrait set
 * (registered at runtime by ui/talking-portraits.js from assets/portraits/manifest.json), with procedural canvas
 * portraits (a shaded head silhouette with the role's headgear on a coloured backdrop) as the fallback and for
 * the disguised / dead variants.
 * @module art/portraits
 */

const ROLE_LOOK = {
  greenberet: { bg: '#34402a', skin: '#c49373', hat: '#2f6b2f', hatShape: 'beret', label: 'GB' },
  sniper: { bg: '#4a4330', skin: '#d2a386', hat: '#6b5a3a', hatShape: 'cap', label: 'SN' },
  diver: { bg: '#23323a', skin: '#c9977a', hat: '#1c1c1c', hatShape: 'hood', label: 'MA' },
  sapper: { bg: '#3f3f2e', skin: '#c08d6e', hat: '#4a4f3a', hatShape: 'helmet', label: 'SA' },
  driver: { bg: '#4d4032', skin: '#cf9f80', hat: '#3f3a30', hatShape: 'cap', label: 'DR' },
  spy: { bg: '#2d2e35', skin: '#d6ab90', hat: '#2a2a2e', hatShape: 'peaked', label: 'SP' },
  // LIGHTS OUT guests (until their photo stills register): Tonino's pale cap pushed back over black curls on a wine
  // jumper; Grethe's cornflower cotton kerchief over a chestnut front roll on a petrol coat
  tonino: { bg: '#3a3324', skin: '#b98662', hat: '#a79a7c', hatShape: 'flatcap', label: 'TE', body: '#4a1c1e', hair: '#16120f' },
  grethe: { bg: '#2b3340', skin: '#dcb6a3', hat: '#5e76a0', hatShape: 'kerchief', label: 'LK', body: '#264349', hair: '#4e2b17' },
};

/** Headgear of the two guests (several fills: hair under the cap / kerchief). */
function guestHeadgear(ctx, s, L, shape) {
  const blob = (x, y, rx, ry, rot = 0, a0 = 0, a1 = Math.PI * 2) => { ctx.beginPath(); ctx.ellipse(s * x, s * y, s * rx, s * ry, rot, a0, a1); ctx.fill(); };
  if (shape === 'flatcap') {   // Tonino: curls spill round a sun-bleached flat cap worn pushed back
    ctx.fillStyle = L.hair;
    blob(0.5, 0.36, 0.215, 0.1, 0, Math.PI * 0.92, Math.PI * 2.08);
    for (const [x, y, r] of [[0.33, 0.37, 0.045], [0.41, 0.395, 0.04], [0.5, 0.405, 0.036], [0.59, 0.395, 0.04], [0.67, 0.37, 0.045]]) blob(x, y, r, r);
    ctx.fillStyle = L.hat;
    blob(0.53, 0.275, 0.23, 0.075, 0.1);
    blob(0.47, 0.32, 0.15, 0.03, 0.05, 0, Math.PI);
    return;
  }
  // Grethe: the chestnut front roll under a cornflower kerchief tied behind (the knot shows past the jaw)
  ctx.fillStyle = L.hair;
  blob(0.5, 0.34, 0.175, 0.048);
  ctx.fillStyle = L.hat;
  blob(0.5, 0.335, 0.228, 0.175, 0, Math.PI * 1.02, Math.PI * 1.98);
  blob(0.71, 0.49, 0.045, 0.03, 0.6);
}

/**
 * Draw a portrait into a 2D canvas context.
 * @param {CanvasRenderingContext2D} ctx
 * @param {string} role
 * @param {{size?:number, disguised?:boolean, dead?:boolean}} [opts]
 */
export function drawPortrait(ctx, role, opts = {}) {
  const s = opts.size ?? ctx.canvas.width;
  const L = ROLE_LOOK[role] || ROLE_LOOK.greenberet;
  const g = ctx.createLinearGradient(0, 0, 0, s);
  g.addColorStop(0, L.bg);
  g.addColorStop(1, '#111');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  // shoulders
  ctx.fillStyle = opts.disguised ? '#6a6e66' : (L.body || '#3b3f2c');
  ctx.beginPath();
  ctx.ellipse(s / 2, s * 1.02, s * 0.45, s * 0.3, 0, Math.PI, 0);
  ctx.fill();
  // head
  const hg = ctx.createRadialGradient(s * 0.44, s * 0.45, s * 0.04, s / 2, s * 0.5, s * 0.26);
  hg.addColorStop(0, L.skin);
  hg.addColorStop(1, '#5a3d2c');
  ctx.fillStyle = hg;
  ctx.beginPath();
  ctx.ellipse(s / 2, s * 0.52, s * 0.2, s * 0.25, 0, 0, Math.PI * 2);
  ctx.fill();
  // eyes
  ctx.fillStyle = '#1a1512';
  ctx.fillRect(s * 0.4, s * 0.5, s * 0.06, s * 0.025);
  ctx.fillRect(s * 0.54, s * 0.5, s * 0.06, s * 0.025);
  // headgear
  ctx.fillStyle = opts.disguised ? '#3a3d3a' : L.hat;
  const shape = opts.disguised ? 'peaked' : L.hatShape;
  if (shape === 'flatcap' || shape === 'kerchief') guestHeadgear(ctx, s, L, shape);
  ctx.beginPath();
  if (shape === 'flatcap' || shape === 'kerchief') { /* drawn above */ }
  else if (shape === 'beret') ctx.ellipse(s * 0.46, s * 0.33, s * 0.24, s * 0.09, -0.2, 0, Math.PI * 2);
  else if (shape === 'helmet') ctx.ellipse(s / 2, s * 0.36, s * 0.25, s * 0.16, 0, Math.PI, 0);
  else if (shape === 'hood') ctx.ellipse(s / 2, s * 0.42, s * 0.24, s * 0.2, 0, Math.PI * 0.95, Math.PI * 0.05);
  else if (shape === 'peaked') { ctx.ellipse(s / 2, s * 0.32, s * 0.24, s * 0.08, 0, 0, Math.PI * 2); ctx.rect(s * 0.3, s * 0.34, s * 0.4, s * 0.04); }
  else ctx.ellipse(s / 2, s * 0.34, s * 0.21, s * 0.08, 0, Math.PI, 0);
  ctx.fill();
  // label
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.font = `bold ${Math.round(s * 0.14)}px sans-serif`;
  ctx.fillText(L.label, s * 0.06, s * 0.18);
  if (opts.dead) {
    ctx.fillStyle = 'rgba(80,0,0,0.55)';
    ctx.fillRect(0, 0, s, s);
  }
}

const _cache = new Map();
const _photos = new Map(); // role -> photo still URL (talking-portrait poster frames, docs/talking-portraits.md)
const _photoListeners = new Set(); // fn(role, url): a photo still was registered (ui/topbar.js refreshes stub-built portraits)

/**
 * Subscribe to photo-still registration: `fn(role, url)` runs whenever a character's photo still is
 * registered (ui/talking-portraits.js probe(), including a retry after a failed first fetch). The top bar
 * uses it to swap in the photo for any portrait that was built from the procedural stub before the
 * manifest arrived. Returns an unsubscribe function.
 * @param {(role: string, url: string) => void} fn
 */
export function onPortraitPhotos(fn) {
  _photoListeners.add(fn);
  return () => _photoListeners.delete(fn);
}

/**
 * Register a photo still for `role` (ui/talking-portraits.js does this from assets/portraits/manifest.json).
 * getPortraitURL then returns it for the plain variant; the procedural portrait stays the fallback.
 * @param {string} role game role id ('greenberet', 'diver', …)
 * @param {string|null} url image URL (null unregisters)
 */
export function registerPortraitPhoto(role, url) {
  if (url) {
    _photos.set(role, url);
    for (const fn of _photoListeners) fn(role, url);
  } else _photos.delete(role);
}

/** Registered photo still for `role`, or null. */
export function portraitPhotoURL(role) {
  return _photos.get(role) || null;
}

/** Procedural portrait bitmap: `size` × this, at most PORTRAIT_MAX_PX (the photo portraits are 256 px). */
export const PORTRAIT_SUPERSAMPLE = 3;
export const PORTRAIT_MAX_PX = 384;

/**
 * Portrait as a data URL (cached per role/size/variant). Returns '' outside the browser.
 * @param {string} role
 * @param {{size?:number, disguised?:boolean, dead?:boolean, procedural?:boolean}} [opts]
 */
export function getPortraitURL(role, opts = {}) {
  if (typeof document === 'undefined') return '';
  if (!opts.disguised && !opts.dead && !opts.procedural && _photos.has(role)) return _photos.get(role);
  const size = opts.size ?? 96;
  const key = `${role}|${size}|${!!opts.disguised}|${!!opts.dead}`;
  if (_cache.has(key)) return _cache.get(key);
  // `size` is the HUD's nominal px (the 40-ref-px face at uiScale 2); the bitmap carries PORTRAIT_SUPERSAMPLE × that so
  // the face stays sharp at uiScale 3 or on a 2-3× screen (a size-px canvas there was upscaled 1.5-3×: pixelated)
  const px = Math.min(PORTRAIT_MAX_PX, Math.round(size * PORTRAIT_SUPERSAMPLE));
  const c = document.createElement('canvas');
  c.width = c.height = px;
  const ctx = c.getContext('2d');
  ctx.scale(px / size, px / size);
  drawPortrait(ctx, role, { ...opts, size });
  const url = c.toDataURL('image/png');
  _cache.set(key, url);
  return url;
}

export default getPortraitURL;
