// Stonework is made in one local frame per opening, +Z towards the street.
// The base wall and dressed blocks share one surveyed, closed perimeter.
// Both the cut and the insert sit on the DRAWN side of castleFaces().
import { galleryLight } from './fort-gallery.js';
import { aperture } from './castle-apertures.js';
import { rng, seedOf } from './dressing.js';

const PI = Math.PI;
const chain = (n, f) => Array.from({ length: n }, (_, i) => f(i));

// Offsets of a circular or two-centred head. Keep both centres fixed
// while sweeping a moulding so even the crown has a constant section.
function contour(width, h, rise, roundel) {
  const r = width / 2;
  if (roundel)
    return (d) =>
      chain(48, (i) => {
        const a = (2 * PI * i) / 48;
        return [(r + d) * Math.cos(a), r + (r + d) * Math.sin(a)];
      });
  if (!rise)
    return (d) => [
      [-r - d, -d],
      [r + d, -d],
      [r + d, h + d],
      [-r - d, h + d],
    ];
  const R = (rise * rise + r * r) / (2 * r),
    c = R - r;
  return (d) => {
    const angle = Math.acos(c / (R + d));
    const right = chain(13, (i) => [Math.cos((angle * i) / 12) * (R + d) - c, h + (R + d) * Math.sin((angle * i) / 12)]);
    return [
      [-r - d, -d],
      [r + d, -d],
      ...right,
      ...right
        .slice(0, -1)
        .reverse()
        .map(([x, y]) => [-x, y]),
    ];
  };
}

function workshop(G, pos, n, y, outline, depth, reach) {
  const [x, z] = pos,
    [a, b] = n;
  const P = (u, v, w) => [x + b * u + a * w, y + v, z - a * u + b * w];
  const B = aperture(G, pos, n, y, outline, depth, reach);
  function box(mat, u, v, w, du, dv, dw, t = 1) {
    const corners = [];
    for (const y of [-dv / 2, dv / 2]) {
      for (const [x, z] of [
        [-1, -1],
        [-1, 1],
        [1, 1],
        [1, -1],
      ])
        corners.push(P(u + (x * du) / 2, v + y, w + (z * dw) / 2));
    }
    B.hexa(mat, corners, t, { bottom: true });
  }
  const R = rng(seedOf([x, z, y].map((k) => Math.round(k * 100)).join('/')));

  // A bedded section in the local x,y plane. Offset 'd' increases
  // towards the outside. Between profiles the stone turns in depth.
  function run(mat, start, end, l, r, k) {
    const [s, t] = start,
      [p, q] = end;
    const A = P(...s, l),
      D = P(...t, l),
      B0 = P(...p, r),
      C = P(...q, r);
    B.quad(mat, A, B0, C, D, k);
  }
  const mix = (a, b, t) => [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];

  function course(mat, profile, perimeter, dressed = false) {
    const rings = profile.map(([d]) => perimeter(d));
    const path = rings[0];
    for (let i = 0; i < path.length; i++) {
      const j = (i + 1) % path.length;
      const dv = Math.abs(path[i][1] - path[j][1]);
      const blocks = dressed ? Math.max(1, Math.round(dv / 0.39)) : 1;
      const stops = chain(blocks, (t) => (t ? (t + 0.21 * (R() - 0.5)) / blocks : 0));
      stops.push(1);
      const arch = dressed && path.length > 4 && dv < 0.32;
      const joint = dressed && (blocks > 1 || arch);
      const spread = Math.hypot(path[i][0] - path[j][0], dv);
      const bevel = joint ? Math.min(0.16, 0.006 / Math.max(0.03, spread)) : 0;
      // Keep the concentric arch mouldings in register. Four voussoirs
      // per quadrant, recessed hairlines rather than separate solid wedges.
      const jointAt = (k) => arch && (path.length === 48 ? k % 4 === 0 : k > 2 && k < path.length - 1 && (k - 2) % 3 === 0);
      const section = (f, g, inset = 0, sink = 0, tone = 1) => {
        for (let m = 1; m < rings.length; m++) {
          const strip = (h) => [mix(rings[h][i], rings[h][j], f), mix(rings[h][i], rings[h][j], g)];
          const l = profile[m - 1][1],
            r = profile[m][1];
          const a = strip(m - 1),
            b = strip(m);
          if (inset === sink) run(mat, a, b, l + sink, r + sink, tone * profile[m][2]);
          else
            B.quad(
              mat,
              P(...a[0], l + inset),
              P(...b[0], r + inset),
              P(...b[1], r + sink),
              P(...a[1], l + sink),
              tone * profile[m][2]
            );
        }
      };
      for (let k = 0; k < blocks; k++) {
        const f = stops[k],
          g = stops[k + 1];
        const t = dressed ? 0.89 + 0.21 * R() : 1;
        if (jointAt(i) || jointAt(i + 1)) {
          // Let the colour fall into a narrow contact line on the face.
          const t0 = jointAt(i) ? bevel : 0,
            t1 = jointAt(i + 1) ? bevel : 0;
          if (t0) section(0, t0, -0.0035, 0, 0.55);
          section(t0, 1 - t1, 0, 0, t);
          if (t1) section(1 - t1, 1, 0, -0.0035, 0.52);
          continue;
        }
        const left = k > 0 ? bevel : 0;
        const right = k < blocks - 1 ? bevel : 0;
        if (left) section(f, f + left, -0.0045, 0, 0.51);
        section(f + left, g - right, 0, 0, t);
        if (right) section(g - right, g, 0, -0.0045, 0.56);
      }
    }
  }

  function pane(path, w, h, z0, style) {
    // An exact binary fraction keeps the cell hash stable under perspective interpolation.
    const key = style + Math.round((0.035 + R() * 0.93) * 8192) / 8192;
    const uv = ([x, y]) => [x / w + 0.5, y / h, w, h, key];
    const glass = style !== null;
    for (let i = 1; i < path.length - 1; i++) {
      const a = path[0],
        b = path[i],
        c = path[i + 1];
      // The reverse is seen from the gatehouse recesses and dormers.
      B.tri('iron', P(...a, z0 - 0.002), P(...c, z0 - 0.002), P(...b, z0 - 0.002), 0.34);
      B.tri(
        glass ? 'leaded' : 'iron',
        P(...a, z0),
        P(...b, z0),
        P(...c, z0),
        glass ? 1 : 0.14,
        glass ? [uv(a), uv(b), uv(c)] : null
      );
    }
  }
  // Store absorption at low points and underside returns on the two
  // existing material batches. The next window starts where this one ends.
  function bed() {
    for (const key of ['iron', 'dressed']) {
      const m = B.parts.get(key);
      if (!m) continue;
      const damp = (m.damp ??= []);
      for (let i = damp.length; i < m.tone.length; i++) {
        const v = m.pos[3 * i + 1] - y;
        const w = (m.pos[3 * i] - x) * a + (m.pos[3 * i + 2] - z) * b;
        damp.push(Math.round(255 * Math.min(1, 0.69 * Math.exp(-Math.abs(v) * 3.65) + 0.22 * Math.max(0, -w / depth))));
      }
    }
    return B;
  }
  return { B, P, R, box, course, pane, bed };
}

// Cross-loops have a concave mouth. The subtraction is the union of
// two rectangles, the carved return is a single continuous profile.
function loop(G, pos, n, y, w, h, opts) {
  const { cross = 0, reach = 0.14, depth = 0.24, foot = 0.12 } = opts;
  const a = w / 2,
    b = h * 0.498,
    r = 0.067;
  const vertical = contour(w, h);
  const ring = cross
    ? (d) => {
        const u = a + d,
          v = cross / 2 + d,
          l = b - r - d,
          k = b + r + d;
        return [
          [-u, -d],
          [u, -d],
          [u, l],
          [v, l],
          [v, k],
          [u, k],
          [u, h + d],
          [-u, h + d],
          [-u, k],
          [-v, k],
          [-v, l],
          [-u, l],
        ];
      }
    : vertical;
  if (cross)
    aperture(
      G,
      pos,
      n,
      y,
      contour(cross, 2 * r)(0).map(([u, v]) => [u, b - r + v]),
      depth,
      reach
    );
  const { box, course, pane, bed } = workshop(G, pos, n, y, vertical(0), depth, reach);
  const back = 0.84 * depth;
  course(
    'dressed',
    [
      [0, -back],
      [-0.011, -0.061, 0.44],
      [0, 0.012, 0.71],
      [0.026, 0.041, 0.88],
      [foot - 0.014, 0.05, 0.94],
      [foot, 0.034, 0.81],
      [foot, -reach, 0.68],
    ],
    ring
  );
  pane(vertical(0), w, h, -back, null);
  if (cross) {
    for (const s of [-1, 1]) {
      const dx = (cross - w) / 2;
      pane(
        contour(dx, 2 * r)(0).map(([u, v]) => [u + s * (a + dx / 2), b - r + v]),
        cross,
        h,
        -back,
        null
      );
    }
  } else if (h > 0.68) box('dressed', 0, -foot * 0.58, 0.065, w + foot * 2.51, foot, 0.098, 0.84);
  bed();
}

// Wrought square bar with four rounded-off corners. Both ends socket
// into the stone. The collars seat proud of the reveal, the rivet
// heads sit over the horizontal straps.
function grille({ B, P, box, R }, w, h, mullion) {
  const count = mullion ? 4 : Math.max(2, Math.floor(w / 0.233));
  const r = 0.015 + 0.002 * R(),
    z = -0.044;
  const centres = chain(count, (i) => w * ((i + 1) / (count + 1) - 0.5));
  for (const u of centres) {
    const corners = [
      [1, 0.62],
      [0.62, 1],
      [-0.62, 1],
      [-1, 0.62],
      [-1, -0.62],
      [-0.62, -1],
      [0.62, -1],
      [1, -0.62],
    ];
    const p = (i, y) => P(u + corners[i][0] * r, y, z + corners[i][1] * r);
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8;
      B.quad('iron', p(i, -0.005), p(i, h + 0.005), p(j, h + 0.005), p(j, -0.005), i % 2 ? 0.95 : 1.28);
    }
    for (const y of [0, h]) box('iron', u, y, z, 0.06, 0.041, 0.067, 1.02);
  }
  for (const v of [0.22, 0.78]) {
    for (const u of [-w / 2, w / 2]) box('iron', u, h * v, z + r + 0.006, 0.044, 0.075, 0.042, 0.87);
    box('iron', 0, h * v, z + r + 0.006, w + 0.006, 0.035, 0.014, 1.23);
    for (const u of centres) {
      const head = (t, y) => P(u + t * 0.012, h * v + y * 0.012, z + r + 0.012);
      const tip = P(u, h * v, z + r + 0.022);
      for (let k = 0; k < 8; k++) {
        const a = (PI * k) / 4,
          b = a + PI / 4;
        B.tri('iron', head(Math.cos(a), Math.sin(a)), head(Math.cos(b), Math.sin(b)), tip, 1.51);
      }
    }
  }
}

// Riveted hinge straps, with the free edge swung a little off the
// wall. All the furniture follows that rotation (including the pins).
function shutter({ B, P, R }, side, w, h) {
  const a = 0.064 + R() * 0.25,
    c = Math.cos(a),
    s = Math.sin(a),
    l = w * 0.51;
  const point = (u, v, z) => P(side * (w * 0.5 + 0.083 + c * u - z * s), v - u * 0.019, 0.105 + s * u + z * c);
  const band = (mat, u, v, z, du, dv, dz, t) => {
    const corners = [];
    for (const dy of [-dv / 2, dv / 2]) {
      for (const [x, d] of [
        [-1, -1],
        [-1, 1],
        [1, 1],
        [1, -1],
      ])
        corners.push(point(u + (side * x * du) / 2, v + dy, z + (d * dz) / 2));
    }
    B.hexa(mat, corners, t, { bottom: true });
  };
  for (let i = 0; i < 3; i++) band('oak', (l * (i + 0.5)) / 3, h / 2, 0, l / 3 - 0.002, h - R() * 0.008, 0.035, 2.23 + 0.87 * R());
  // A return fillet catches sky on the worn, outward-facing corners.
  for (const u of [0.004, l - 0.004]) band('oak', u, h * 0.499, 0.0175, 0.006, h - 0.012, 0.0026, 3.53);
  for (const v of [h * 0.19, h * 0.81]) {
    band('iron', l * 0.39, v, 0.023, l * 0.84, 0.049, 0.017, 1.16);
    band('iron', -0.001, v, -0.034, 0.034, 0.057, 0.153, 0.84);
    for (const u of [0.16, 0.68]) band('iron', l * u, v, 0.033, 0.018, 0.018, 0.012, 0.73);
  }
}

function baffle({ B, P, R }, w, h, rise, back, skip = 0) {
  const count = Math.max(2, Math.round((h + rise - 0.045) / 0.145));
  const d = (h + rise - 0.045) / count;
  for (let i = 0; i < count; i++) {
    const y = 0.016 + i * d;
    if (y < skip) continue;
    const a = w * 0.5,
      k = Math.max(0, y + d - h);
    const r = Math.sqrt(Math.max(0, a * a - k * k)) - 0.005;
    if (r <= 0.01) continue;
    const p = (u, v, z) => P(u, y + v * d, -back + z * back);
    B.hexa(
      'oak',
      [
        p(-r, 0.82, 0.12),
        p(-r, 0, 0.91),
        p(r, 0, 0.91),
        p(r, 0.82, 0.12),
        p(-r, 0.99, 0.12),
        p(-r, 0.17, 0.91),
        p(r, 0.17, 0.91),
        p(r, 0.99, 0.12),
      ],
      0.78 + R() * 0.29,
      { bottom: true }
    );
  }
}

function dress(G, pos, n, y, w, h, opts) {
  if (opts.gallery) {
    const edge = contour(w, h);
    return galleryLight(workshop(G, pos, n, y, edge(0), 0.54, 0.14), edge, opts.glazed);
  }
  if (opts.loop) return loop(G, pos, n, y, w, h, opts);
  const {
    rise = 0,
    roundel = false,
    depth = 0.225,
    reach = 0.14,
    wood = false,
    abbey = false,
    barred = false,
    mullion = false,
    transom = false,
    louvre = false,
    casing = wood ? 0.08 : 0.145,
    sill = true,
  } = opts;
  const profile = contour(w, h, rise, roundel);
  const paneH = roundel ? w : h + rise;
  const frame = workshop(G, pos, n, y, profile(0), depth, reach);
  const { box, course, pane, R } = frame;
  const back = depth * 0.89;
  const firstOak = frame.B.parts.get('oak')?.tone.length ?? 0;
  const fixing = wood ? 'oak' : 'dressed';
  const rebate = Math.min(0.033, w * 0.063);
  const edge = wood ? 0.037 : 0.071;
  const seat = Math.min(back * 0.73, 0.085);

  course(
    fixing,
    [
      [-0.009, -back - 0.011],
      [-0.009, -seat, 0.56],
      [0, edge * 0.49, 0.74],
      [casing * 0.23, edge * 0.93, 0.91],
      [casing * 0.4, edge, 0.99],
      [casing - 0.014, edge + 0.003, 1.06],
      [casing, edge - 0.012, 0.86],
      [casing, -reach, 0.7],
    ],
    profile,
    !wood
  );
  if (!louvre) {
    course(
      wood ? 'oak' : 'iron',
      [
        [-rebate, -back - 0.008],
        [-rebate, -back + 0.017, 0.81],
        [-rebate * 0.71, -back + 0.024, 1.22],
        [0, -back + 0.024, 0.95],
      ],
      profile
    );
  }
  pane(profile(0), w, paneH, -back, louvre ? null : abbey ? 2 : wood || opts.square ? 1 : 0);

  // A drip course projects beyond the wall. A dark soffit steps back
  // from its lip. On timber lights the sill doubles as the hinge seat.
  if (!roundel && sill) {
    const dw = w + casing * 2;
    box(fixing, 0, -casing * 0.55, edge + 0.017, dw + 0.069, casing * 0.89, 0.113, 0.92);
    box(fixing, 0, -casing * 0.29, edge + 0.068, dw + 0.093, casing * 0.39, 0.079, 1.04);
  }
  const finish = () => {
    const plank = frame.B.parts.get('oak')?.tone;
    if (plank) for (let j = firstOak; j < plank.length; j++) plank[j] *= 1.72;
    return frame.bed();
  };
  if (louvre) {
    for (const s of [-1, 1]) box('oak', s * (w / 2 - 0.014), h / 2, -back * 0.5, 0.025, h, back, 0.71);
    baffle(frame, w, h, rise, back, opts.skip);
    return finish();
  }
  if (roundel) {
    // The west tower has a small cusped rose in its leadwork. In the
    // bailey a four-lobed stone light stands ahead of the diamond quarries.
    const lobes = opts.rose ? 4 : 6;
    const tracery = (d) =>
      chain(72, (i) => {
        const a = (2 * PI * i) / 72,
          h = 0.5 + 0.5 * Math.cos(lobes * (a - PI * 0.5));
        const r = w * (0.224 + 0.19 * Math.sqrt(h)) + d;
        return [r * Math.cos(a), w / 2 + r * Math.sin(a)];
      });
    course(
      opts.rose ? 'dressed' : 'iron',
      [
        [0, -back],
        [0, -0.089, 0.72],
        [0.012, -0.076, 1.11],
        [0.034, -0.078, 1.06],
        [0.043, -0.089, 0.93],
        [0.043, -back, 0.81],
      ],
      tracery
    );
    if (!opts.rose) {
      for (let k = 0; k < lobes; k++) {
        const a = PI / 2 + ((k + 0.5) * 2 * PI) / lobes,
          x = Math.cos(a),
          y = Math.sin(a);
        const p = (u, v, z) => frame.P(u * x - y * v, w / 2 + u * y + x * v, z);
        frame.B.hexa(
          'iron',
          [
            p(0.226, -0.011, -back),
            p(0.226, -0.011, -0.1),
            p(w / 2 - 0.015, -0.011, -0.1),
            p(w / 2 - 0.015, -0.011, -back),
            p(0.226, 0.011, -back),
            p(0.226, 0.011, -0.1),
            p(w / 2 - 0.015, 0.011, -0.1),
            p(w / 2 - 0.015, 0.011, -back),
          ],
          0.98,
          { bottom: true }
        );
      }
    }
    return finish();
  }
  if (mullion) {
    const r = wood ? 0.027 : 0.047;
    box(fixing, 0, h * 0.5, -back * 0.43, r * 2, h, back * 1.1, 0.9);
    box(fixing, 0, h * 0.5, back * 0.155, r * 1.35, h, back * 0.122, 1.11);
  }
  if (transom) box(fixing, 0, h * 0.63, -back * 0.51, w, 0.075, back * 0.96, 0.96);
  if (opts.shutter) shutter(frame, opts.shutter, w, h);
  const bars = Math.max(0, Math.ceil(h / 0.59) - 1);
  for (let i = 1; i <= bars; i++) {
    const y = (h * i) / (bars + 1);
    if (transom && Math.abs(y - 0.63 * h) < 0.094) continue;
    box('iron', 0, y, -back + 0.022, w - 0.012, 0.021, 0.019, 0.94);
  }
  if (barred) {
    grille(frame, w, h, mullion);
  } else if (wood && !opts.shutter) {
    box('iron', w * 0.31, 0.07, -back + 0.037, 0.086, 0.034, 0.025, 0.86);
    // Keep the catch on the iron latch batch. Even a 19 mm part
    // otherwise extends the drawbridge chains' bounds across the castle.
    box('iron', w * 0.32, 0.084, -back + 0.05, 0.019, 0.076, 0.02, 0.82);
  }
  return finish();
}

export function light(G, F, u, y, w, h, opts = {}) {
  const n = F.n.map((v) => v * (opts.sign ?? 1));
  return dress(G, F.at(u, opts.plane ?? 0), n, y, w, h, opts);
}

export function radialLight(G, x, z, r, a, y, w, h, opts) {
  const n = [Math.cos(a), Math.sin(a)];
  dress(G, [x + n[0] * r, z + n[1] * r], n, y, w, h, opts);
}

export function pairedLight(G, F, u, y, w, h, abbey) {
  let B;
  for (const side of [-1, 1]) {
    B = light(G, F, u + side * (w / 2 + 0.071), y, w, h, { rise: w * 0.98, casing: 0.069, abbey, sill: false });
  }
  // Seat both stones under the pair. Close the overhang underneath,
  // where the default ground-standing Geo.box would leave an open face.
  const sill = (v, W, H, D, tone) => {
    const corners = [];
    for (const sign of [-1, 1])
      for (const [a, b] of [
        [-1, -1],
        [-1, 1],
        [1, 1],
        [1, -1],
      ]) {
        const k = F.t[0] * F.n[1] - F.t[1] * F.n[0] < 0 ? -1 : 1;
        const [x, z] = F.at(u + (k * a * W) / 2, 0.025 + (b * D) / 2);
        corners.push([x, y + v + (sign * H) / 2, z]);
      }
    B.hexa('dressed', corners, tone, { bottom: true });
  };
  sill(-0.081, w * 2 + 0.49, 0.163, 0.23, 0.95);
  sill(-0.035, w * 2 + 0.54, 0.072, 0.31, 1.04);
}
