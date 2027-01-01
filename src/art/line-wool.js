// A fitted shell over the clothesline's 7 by 9 Verlet particles.
// The tear-away pins and the wrist solver still address the coarse cage.
// Each component shares one draw and follows it in the shadow pass too.
import * as THREE from 'three';
import { scopedMemo, textureBytes, pendingTextureBytes } from '../engine/scoped-assets.js';
import { sessionCache } from '../engine/asset-cache.js';
import { loadCompressedTexture } from '../engine/texture-memory.js';
import { VerletCloth } from './cloth.js';

const root = new URL('../../assets/textures/field/', import.meta.url).href;
const scans = new Map(),
  finishes = new Map();

function wool(channel) {
  return scopedMemo(
    'laundry:map',
    scans,
    channel,
    () => {
      const url = root + 'laundry_' + channel + '.webp';
      const t = loadCompressedTexture(url, (img) =>
        sessionCache.updateBytes('laundry:map:' + channel, textureBytes(img))
      );
      t.name = url;
      if (channel === 'diff') t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      return t;
    },
    { bytes: pendingTextureBytes, free: (t) => t.dispose() }
  );
}

export function uniformMaterial(name) {
  return scopedMemo(
    'laundry:wool',
    finishes,
    name,
    () => {
      const m = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide });
      m.name = 'laundry_' + name;
      if (typeof document !== 'undefined') {
        // Undyed undershirt uses the plain swatch cut across the grain.
        if (name === 'shirt') m.color.setRGB(3.92, 3.13, 3.88);
        m.map = wool('diff');
        m.normalMap = wool('nor');
        m.metalnessMap = m.roughnessMap = m.aoMap = wool('arm');
        m.metalness = 1;
      } else m.color.setHex(0x6b6f5f);
      return m;
    },
    { free: (m) => m.dispose() }
  );
}

// Pattern coordinates, in mm, align all three images in materials/laundry.py.
export function lineUV(x, y, piece) {
  if (piece === 'shirt') return [54 + y * 0.513, 724 + x * 0.513];
  if (piece === 'tunic') return [8 + 0.88 * x, 8 + 0.88 * y];
  if (piece === 'trousers') return [574 + 0.88 * x, 8 + 0.88 * y];
  if (piece === 'band') return [567 + 172 * x, 871 + 142 * y];
  if (piece === 'peak') return [763 + 155 * x, 871 + 142 * y];
  if (piece === 'pin') return [943 + 65 * x, 871 + 142 * y];
  return [9 + 533 * x, 718 + 293 * y];
}

// Interpolate smoothly through each pin. Clamp the two neighbours at the
// outer edge so a quick pull cannot extrapolate the hem past the palm.
function basis(t, n) {
  const p = THREE.MathUtils.clamp(t, 0, 1) * (n - 1),
    i = Math.floor(p),
    s = p - i;
  const a = 0.5 * s * (1 - s);
  const w = [-a * (1 - s), 1 - s * s * (3 - 2 * s) + a * s, s * s * (3 - 2 * s) + a * (1 - s), -a * s];
  return w.map((k, j) => [Math.max(0, Math.min(n - 1, i + j - 1)), k]);
}

const { sin, cos, PI } = Math;
const cut = new Map();

// Build a binding once for each pattern. Only the writable positions
// and their normals belong to an individual garment.
function pattern(kind, nx, ny) {
  const jacket = kind === 'tunic',
    shirt = kind === 'shirt',
    w = shirt ? 550 : jacket ? 620 : 500,
    h = shirt ? 700 : jacket ? 780 : 950;
  const uv = [],
    index = [],
    binding = [],
    weight = [],
    roll = [],
    depth = [];
  function vertex(x, y, z, coords) {
    const u = x / w,
      v = y / h;
    const a = basis(u, nx),
      b = basis(v, ny);
    for (const [l, wy] of b)
      for (const [k, wx] of a) {
        binding.push((l * nx + k) * 3);
        weight.push(wx * wy);
      }
    uv.push(coords[0] / 1024, 1 - coords[1] / 1024);
    // Bend the outer folds over the thick elbow end. The inner row
    // bears the load while the outer surface clears the sleeve seam.
    roll.push(0.027 * (1 - 0.69 * u) * Math.exp(-sq(8 * (v - 0.5))));
    depth.push(z * 0.001);
  }
  function patch(cols, rows, sign, place) {
    const first = depth.length;
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i <= cols; i++) {
        place(i / cols, j / rows);
        if (!i || !j) continue;
        const a = first + (j - 1) * (cols + 1) + i - 1,
          b = a + 1,
          c = a + cols + 1,
          d = c + 1;
        if (sign > 0) index.push(a, c, b, b, c, d);
        else index.push(a, b, c, b, d, c);
      }
  }
  // Both sides meet at rolled hems. Pinned across the shoulders, the
  // folds fan out from each peg and deepen towards the hanging edge.
  const sq = (x) => x * x;
  function fabric(x, y) {
    const u = x / w,
      v = y / h;
    const twill = sin(26 * u + v * 2) + 0.44 * sin(63 * u + sin(v * 8)) + 0.22 * sin(99 * u + v * 4);
    const d = Math.min(u, 1 - u);
    const fan = 4.5 * sin((27 * d) / (v + 0.4) + 2 * sin(v * 6)) * Math.exp(-sq((v - 0.18) * 5));
    return (twill * (4 + 3 * v) + fan + 3.8 * sin(16 * v + u * 8) * sin(3 * u)) * (1 - Math.exp(-v * 19));
  }
  function width(y) {
    const v = y / h;
    return 215 + 18 * v - 17 * Math.exp(-sq((v - 0.55) * 5));
  }
  function turnUp(u, v) {
    return Math.sqrt(Math.max(0, sin(u * PI) * sin(v * PI)));
  }
  function front(x, y) {
    const v = y / h;
    return fabric(x, y) + 22 * turnUp(0.5 + (0.5 * (x - 310)) / width(y), v);
  }
  // Round the rim of the fastener. On the back it seats into the cloth.
  function button(x, y, z, radius) {
    patch(16, 4, 1, (u, v) => {
      const r = radius * [0.83, 1, 0.95, 0.74, 0.001][Math.round(v * 4)];
      const a = u * PI * 2;
      const sx = r * cos(a),
        sy = r * sin(a);
      vertex(
        x + sx,
        y + sy,
        front(x + sx, y + sy) + z + [-3, 1, 3, 4.6, 5.4][Math.round(v * 4)],
        lineUV(0.5 + sx / 22, 0.5 + sy / 22, 'pin')
      );
    });
  }
  function panel(cols, rows, point) {
    for (const sign of [1, -1])
      patch(cols, rows, sign, (u, v) => {
        const [x, y, r] = point(u, v);
        const taper = turnUp(u, v);
        const z = fabric(x, y) + sign * r * taper;
        vertex(x, y, z, sign > 0 || shirt ? lineUV(x, y, kind) : lineUV(x / w, y / h));
      });
  }
  if (shirt) {
    // The shirt left on the line is the first thing seen on return
    // from the change. Give both the placket and the back yoke relief.
    const half = (y) => 191 + 12 * cos(0.0092 * y) - 16 * sin(0.005 * y);
    panel(23, 32, (u, v) => {
      const y = v * (h - 11 + 10 * sin(PI * u) ** 2);
      return [275 + (2 * u - 1) * half(y), y, 18];
    });
    for (const s of [-1, 1])
      panel(9, 16, (u, v) => {
        const x = 214 + v * 10 + (2 * u - 1) * (61 - 11 * v);
        return [275 + s * x, v * (277 + 13 * sin(u * PI)), 34];
      });
    const yoke = (x, y) => fabric(x, y) + 18 * turnUp(0.5 + (0.5 * (x - 275)) / half(y), y / h);
    for (const s of [-1, 1]) {
      patch(13, 8, s, (u, v) => {
        const x = 275 + s * (4 + 86 * u + v * (34 + 8 * u)),
          y = 2 + 20 * u + v * (102 - 45 * u);
        vertex(x, y, yoke(x, y) + 6 + 16 * turnUp(u, v), lineUV(x, y, kind));
      });
      patch(17, 7, -s, (u, v) => {
        const x = 275 + s * u * half(v * 97),
          y = v * (91 + 15 * u);
        vertex(x, y, 2 * fabric(x, y) - yoke(x, y) - 1 - 5 * turnUp(u, v), lineUV(x, y, kind));
      });
    }
    patch(4, 17, 1, (u, v) => {
      const x = 258 + 32 * u,
        y = 4 + 233 * v;
      vertex(x, y, yoke(x, y) + 3 + 1.8 * sin(PI * u), lineUV(x, y, kind));
    });
    for (const y of [48, 119, 190]) {
      patch(12, 4, 1, (u, v) => {
        const r = 7 * [0.9, 1, 0.85, 0.74, 0.001][Math.round(v * 4)];
        const x = 275 + r * cos(PI * u * 2),
          sy = y + r * sin(PI * u * 2);
        vertex(
          x,
          sy,
          yoke(x, sy) + 4 + v * 5,
          lineUV(0.77 + (0.19 * r * cos(PI * u * 2)) / 7, 0.5 + (0.18 * r * sin(PI * u * 2)) / 7, 'peak')
        );
      });
    }
  } else if (jacket) {
    panel(24, 40, (u, v) => {
      const x = (u * 2 - 1) * width(v * h);
      return [310 + x, 780 * v + 5 * Math.sin(11 * u) * v, 22];
    });
    for (const s of [-1, 1]) {
      // Cuffs taper away from the shoulder. Fold the inner edge over
      // the coat at the waist so there is cloth under the sleeve.
      panel(9, 24, (u, v) => {
        const x = s * (251 - 6 * v) + (u * 2 - 1) * (59 - 5 * v);
        return [310 + x, 530 * v + v * s * 12 * (u - 0.5), 35];
      });
      // Carry the scallop below the flap and keep the throat of each
      // pleat in the lighter part of the fold.
      for (const [a, b, span] of [
        [55, 179, 139],
        [46, 481, 166],
      ]) {
        patch(15, 5, s, (u, v) => {
          const x = 310 + s * (a + span * (1.04 * u - 0.02));
          const scallop = 42 - 5 * sin(PI * u) ** 2 + 21 * Math.exp(-sq((u - 0.5) * 6.3));
          const y = b - 11 + v * (11 + scallop);
          const z = front(x, y) + 1 + 6 * Math.sin(v * 1.96) + 1.6 * sin(u * 3 * PI);
          vertex(x, y, z, lineUV(x, y, kind));
        });
        button(310 + s * (a + span / 2), b + 34, 6, 9);
      }
      patch(12, 4, s, (u, v) => {
        const x = 310 + s * (105 + 109 * u + 9 * Math.abs(2 * v - 1)),
          y = 11 + v * 29 + u * 14;
        vertex(x, y, front(x, y) + 4 + 3.5 * turnUp(u, v), lineUV(x, y, kind));
      });
      button(310 + s * 121, 28, 6, 8);
      // Two turned-down wool points, a rounded fold and a return edge.
      patch(9, 9, s, (u, v) => {
        const x = 310 + s * (5 + 76 * u + v * (43 + 9 * u));
        const y = 1 + 17 * u + v * (97 - 55 * u);
        const lift = sin(PI * v * 0.86) * 15 + 10 * u * v;
        vertex(x, y, front(x, y) + 3 + lift, lineUV(u, v, 'band'));
      });
    }
    for (let i = 0; i < 5; i++) button(308, 116 + 108 * i, 0, 10);
  } else {
    panel(24, 11, (u, v) => [250 + (u * 2 - 1) * (250 - 11 * v), 267 * v, 17]);
    for (const s of [-1, 1])
      panel(13, 29, (u, v) => {
        const x = 250 + s * (118 + 4 * v) + (u * 2 - 1) * (120 - 41 * v);
        return [x, 263 + 680 * v + v * 4 * cos(u * PI), 23];
      });
  }
  const shape = {
    loader: Uint16Array.from(binding),
    weight: Float32Array.from(weight),
    offset: Float32Array.from(depth),
    roll: Float32Array.from(roll),
    uv: Float32Array.from(uv),
    index: Uint16Array.from(index),
  };
  cut.set(kind, shape);
  return shape;
}

export class UniformCloth extends VerletCloth {
  constructor(cage, options, kind) {
    super(cage.attributes, options);
    this.stepY = kind === 'tunic' ? 0.78 / (this.ny - 1) : 0.95 / (this.ny - 1);
    this.binding = cut.get(kind) ?? pattern(kind, this.nx, this.ny);
    const { uv, index, offset } = this.binding;
    const g = (this.surface = new THREE.BufferGeometry());
    g.setIndex(new THREE.BufferAttribute(index, 1));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array(offset.length * 3), 3).setUsage(THREE.DynamicDrawUsage)
    );
    g.boundingSphere = cage.boundingSphere;
    this.write();
    g.attributes.normal.setUsage(THREE.DynamicDrawUsage);
  }

  // Crouching and side-stepping move an elbow much faster than a loose
  // hem can settle. Treat the supported fabric as a fold over that arm.
  // The row on the sleeve still belongs to the grab rig. Keep a little
  // motion in the two free ends, with more play nearer the hem.
  foldOnArm(elbow, wrist, layer, amount) {
    this.support = amount;
    const guide = (this.fold ||= new Float32Array(this.x.length));
    const acrossX = wrist.z - elbow.z;
    const acrossZ = elbow.x - wrist.x;
    const width = Math.max(0.04, Math.hypot(acrossX, acrossZ));
    const mid = Math.floor(this.ny / 2);
    for (let j = 0, k = 0; j < this.ny; j++) {
      const d = Math.abs(j - mid),
        side = Math.sign(j - mid);
      const drop = d === 0 ? 0 : 0.058 + (d - 1) * (this.stepY - 0.009);
      for (let i = 0; i < this.nx; i++) {
        const u = 0.12 + (0.76 * i) / (this.nx - 1);
        const ripple = sin(i * 3.92 + d * 0.46 + layer * 54);
        const spread = (side * (0.093 + layer + 0.003 * d + 0.008 * ripple)) / width;
        const fan = ((u - 0.5) * 0.13 * d) / mid;
        guide[k++] = THREE.MathUtils.lerp(elbow.x, wrist.x, u + fan) + spread * acrossX;
        guide[k++] =
          THREE.MathUtils.lerp(elbow.y, wrist.y, u) +
          0.061 +
          layer -
          drop +
          0.004 * ripple +
          ((0.006 * cos(u * 9) + 0.014 * sin(u * 3 + side)) * d) / 2;
        guide[k++] = THREE.MathUtils.lerp(elbow.z, wrist.z, u + fan) + spread * acrossZ;
      }
    }
  }
  // Guide the hanging fabric around the cap while her free hand
  // pulls the waistband loose. Drop the pressure continuously as
  // the two legs are brought together over the sleeve.
  shield(center, hand, side, strength, handWeight) {
    this.hand = hand;
    this.handWeight = handWeight;
    this.cap = center;
    this.side = side;
    this.pressure = strength;
  }
  // The solver carries the weight on the palm. Extend the small flap
  // above each load point to where the thumb traps it against the index.
  pinch(k, delta, amount) {
    const grips = (this.grips ||= new Map());
    grips.set(k, delta.clampLength(0, 0.078).multiplyScalar(amount));
  }
  reset() {
    this.grips = null;
    this.pressure = 0;
    this.support = 0;
    super.reset();
  }

  _step(h, W, G, gust) {
    super._step(h, W, G, gust);
    const { inv, x, px, fold } = this;
    if (this.shelter) {
      // The other side of a sheet cannot swing through the wearer.
      // Ease the constraint towards the pegs without injecting speed.
      const side = Math.sign(this.shelter);
      for (let i = 0; i < inv.length; i++) {
        if (!inv[i]) continue;
        const k = 3 * i + 2,
          pull = Math.min(1, Math.floor(i / this.nx) / 2);
        const shift = Math.max(0, x[k] * side - 0.046) * this.shelter * pull;
        x[k] -= shift;
        px[k] -= shift;
      }
    }
    if (this.pressure) {
      const { cap, side } = this;
      for (let i = 0; i < inv.length; i++) {
        if (!inv[i]) continue;
        const k = i * 3;
        const w = (x[k] - cap.x) / 0.221,
          v = (x[k + 1] - cap.y - 0.022) / 0.19;
        const r2 = w * w + v * v;
        const r = 0.226 * Math.sqrt(Math.max(0, 1 - r2));
        let shift = r > 0 ? Math.min(0, side * (cap.z - x[k + 2]) - r) * this.pressure : 0;
        // The cloth must also pass behind the knuckles, except for
        // the pin actually grabbed. Ease the edge around the cuff.
        if (this.hand) {
          const a = (x[k] - this.hand.x) / 0.24,
            b = (x[k + 1] - this.hand.y + 0.078) / 0.294;
          const s = 1 - a * a - b * b;
          if (s > 0)
            shift = Math.min(
              shift,
              Math.min(0, side * (this.hand.z - x[k + 2]) - 0.116 * Math.sqrt(s)) * this.handWeight
            );
        }
        shift *= side;
        x[k + 2] += shift;
        px[k + 2] += shift;
      }
    }
    if (!this.support) return;
    for (let j = 0; j < inv.length; j++) {
      if (!inv[j]) continue;
      const play = 0.006 + 0.004 * Math.abs(Math.floor(j / this.nx) - Math.floor(this.ny / 2));
      const k = j * 3;
      for (let a = k; a < k + 3; a++) {
        const error = fold[a] - x[a];
        const shift = (error - THREE.MathUtils.clamp(error * 0.1, -play, play)) * this.support;
        x[a] += shift;
        px[a] += shift;
      }
    }
  }

  _write() {
    super._write();
    const { loader, weight, offset, roll } = this.binding;
    const g = this.surface,
      p = g.attributes.position.array;
    const x = this.pos.array,
      n = this.nor.array;
    const thickness = 1 - 0.41 * (this.support || 0);
    const grip = this.grips;
    if (grip)
      for (const [i, v] of grip) {
        x[i * 3] += v.x;
        x[i * 3 + 1] += v.y;
        x[i * 3 + 2] += v.z;
      }
    for (let i = 0, q = 0; i < offset.length; i++) {
      let a = 0,
        b = 0,
        c = 0;
      const d = offset[i] * thickness;
      for (let j = 0; j < 16; j++, q++) {
        const k = loader[q],
          f = weight[q];
        a += (x[k] + d * n[k]) * f;
        b += (x[k + 1] + d * n[k + 1]) * f;
        c += (x[k + 2] + d * n[k + 2]) * f;
      }
      p[3 * i] = a;
      p[3 * i + 1] = b + roll[i] * (this.support || 0);
      p[3 * i + 2] = c;
    }
    if (grip) for (const i of grip.keys()) x.set(this.x.subarray(i * 3, i * 3 + 3), i * 3);
    g.attributes.position.needsUpdate = true;
    g.computeVertexNormals();
  }
}
