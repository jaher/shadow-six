import { CanvasTexture, SRGBColorSpace } from 'three';
import { due, runSliced } from '../engine/slice.js';

const W = 256, H = 512;

/** One complete shutter. Colour bytes here are sRGB. The height field drives
 * the normal map, including the lower recessed panel and inclined louvres. */
export function paintShutter(hex, seed, paint, normal) {
  const red = hex >>> 16, green = (hex >>> 8) & 255, blue = hex & 255;
  const height = new Float32Array(W * H);
  const grain = new Float32Array(W);
  function noise() {
    seed = Math.imul(seed, 1664525) + 1013904223 | 0;
    return (seed >>> 0) / 4294967296 - .5;
  }
  for (let x = 0; x < W; x++) grain[x] = noise() * .072;
  for (let y = 0; y < H; y++) {
    const slat = (y - 36) % 22;
    const strap = Math.min(Math.abs(y - 68), Math.abs(y - 444));
    for (let x = 0; x < W; x++) {
      const i = x + W * y, k = i * 4;
      const grit = noise();
      const edge = Math.min(x - 2, 253 - x, y - 4, 507 - y);
      const side = Math.min(x - 31, 224 - x);
      const top = Math.min(side, y - 30, 239 - y);
      const lower = Math.min(side, y - 272, 481 - y);
      const bevel = Math.max(top, lower);
      let h = Math.min(0, (edge - 4) * .35), shade = 1 + grain[x] + grit * .048;
      if (bevel > 0) {
        h = -Math.min(2, bevel * .42);
        if (bevel <= 6) shade *= .94 - .039 * bevel;
        else if (top > 0) {
          // Nine slats. Keep the shadow in the upper joint and leave the
          // lower lip to catch the sun in the normal map.
          h = -2.2 + slat * .082;
          shade *= slat < 3 ? .55 + slat * .09 : .83 + slat * .008;
        } else {
          const join = Math.min(Math.abs(x - 98), Math.abs(x - 157));
          h += Math.max(0, Math.min(1.2, (lower - 12) * .33));
          shade *= lower < 13 ? .72 + .018 * (lower - 6) : .96;
          if (lower > 15 && join < 2) { h -= .72; shade *= .77; }
        }
      }
      if (edge < 4) shade *= .84;
      else if (edge < 7 && grit > .24) shade *= 1.14;
      if (y > 455) shade *= 1 - (y - 455) * .002;
      // Painted iron hinge straps across the jamb stile, with pin heads.
      if (x > 6 && x < 54 && strap <= 6 - .06 * (x - 6)) {
        const dx = Math.min(Math.abs(x - 16), Math.abs(x - 42));
        const head = strap * strap + dx * dx < 8;
        shade = head ? 1 : .54 + grit * .13;
        h = head ? 1.42 : .82;
        paint[k] = 60 * shade; paint[k + 1] = 65 * shade; paint[k + 2] = 63 * shade;
      } else {
        paint[k] = red * shade; paint[k + 1] = green * shade; paint[k + 2] = blue * shade;
      }
      paint[k + 3] = 255;
      height[i] = h + grain[x] * .5 + grit * .025;
    }
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = x + y * W, k = i * 4;
    // Canvas Y runs down, tangent V up.
    const nx = x && x < W - 1 ? (height[i - 1] - height[i + 1]) * .39 : 0;
    const ny = y && y < H - 1 ? (height[i + W] - height[i - W]) * .39 : 0;
    const s = 127 / Math.sqrt(1 + nx * nx + ny * ny);
    normal[k] = 128 + nx * s; normal[k + 1] = 128 + ny * s; normal[k + 2] = 128 + s; normal[k + 3] = 255;
  }
}

export function makeParisShutterPBR(hex, seed) {
  if (typeof document === 'undefined') return {};
  function sheet() {
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d'), image = ctx.createImageData(W, H);
    const texture = new CanvasTexture(canvas);
    texture.anisotropy = 8;
    return { image, texture, ctx };
  }
  const paint = sheet(), normal = sheet();
  paintShutter(hex, seed, paint.image.data, normal.image.data);
  for (const s of [paint, normal]) s.ctx.putImageData(s.image, 0, 0);
  paint.texture.colorSpace = SRGBColorSpace;
  return { map: paint.texture, normalMap: normal.texture };
}

// Each pair comprises two indexed boxes in build_exact_paris.py. The broad
// faces are BR TR TL BR TL BL. Reflect U around the window, keeping both
// hinges next to the jamb even on a rotated or slightly open shutter.
function* fitPairUVs(g) {
  const { position: p, uv } = g.attributes, index = g.index?.array;
  if (!index || !p || !uv || index.length % 72) return;
  function face(i, l, r) {
    uv.setXY(index[i], r, .01);
    uv.setXY(index[i + 1], r, .99);
    uv.setXY(index[i + 2], l, .99);
    uv.setXY(index[i + 5], l, .01);
  }
  for (let i = 0; i < index.length; i += 36) {
    if ((i & 1023) === 0 && due()) yield;
    const partner = i % 72 ? i - 36 : i + 36;
    const a = index[i + 6], b = index[i + 8], c = index[partner + 6], d = index[partner + 8];
    const dx = p.getX(c) + p.getX(d) - p.getX(a) - p.getX(b);
    const dz = p.getZ(c) + p.getZ(d) - p.getZ(a) - p.getZ(b);
    const right = dx * (p.getX(a) - p.getX(b)) + dz * (p.getZ(a) - p.getZ(b)) > 0;
    const l = right ? .99 : .01;
    face(i + 6, l, 1 - l);
    face(i + 18, 1 - l, l);
    // Use the outer unbroken stile on narrow edges and caps. Shared
    // vertices on adjacent leaves must agree, even on the concealed faces.
    face(i, .90, .96);
    face(i + 12, .90, .96);
    for (let j = i + 24; j < i + 36; j++) {
      const k = index[j];
      uv.setXY(k, .93 + .028 * p.getX(k), .5 + .41 * p.getZ(k));
    }
  }
  uv.needsUpdate = true;
}

/** Once per template after the coplanar plan. No change to the leaf angles
 * or the original boxes, including those with shared corner vertices. */
export function fitParisShutters(root, file) {
  if (!file.startsWith('paris_ilots_') && !file.startsWith('haussmann_')) return;
  const shutters = [];
  root.traverse(m => {
    if (m.isMesh && /^(?:paris:)?(?:wood_shutter|shutter_(?:blue|cream|charcoal))$/.test(m.material?.name)) shutters.push(m.geometry);
  });
  if (shutters.length) return runSliced((function* () {
    for (const g of shutters) yield* fitPairUVs(g);
  })());
}
