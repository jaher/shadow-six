// Upper Valhalla galleries. Construct only the visible build. The inner
// ring goes in the wall batch so the very same radial cut opens BOTH skins.
// The inner drum, returns and lateral screens close the non-traversable
// gallery behind each opening, even on a tangent across the head of the tower.
import * as THREE from 'three';
import { clearGallery } from './castle-apertures.js';

export function lineGallery(G, x, z, radius, floor, face, half = false, glazed = false) {
  // World coordinates, collected only during the visible castle build.
  const outer = radius + 0.3;
  G.shadowReceivers?.push(new THREE.Box3(
    new THREE.Vector3(x - outer, floor - 0.2, z - outer),
    new THREE.Vector3(x + outer, floor + 2, z + outer),
  ));
  const arc = (half ? 1 : 2) * Math.PI;
  const n = half ? 26 : 48;
  const r = radius - 0.362;
  const base = floor + 0.042;
  const ceiling = floor + 1.71;
  const point = (i, y, d = r) => {
    const a = face + arc * (i / n - 0.5);
    return [x + d * Math.cos(a), y, z + d * Math.sin(a)];
  };
  if (glazed) clearGallery(G, x, z, r + 0.08, base - 0.01, ceiling + 0.01);
  for (let i = 0; i < n; i++) {
    const l = (i * r * arc) / n;
    const t = ((i + 1) * r * arc) / n;
    G.quadUV(
      'ashlar',
      point(i, base),
      point(i + 1, base),
      point(i + 1, ceiling),
      point(i, ceiling),
      [
        [l, base],
        [t, base],
        [t, ceiling],
        [l, ceiling],
      ],
      0.77
    );
    G.tri('oak', [x, base, z], point(i + 1, base), point(i, base), 1.32);
    G.tri('oak', [x, ceiling, z], point(i, ceiling), point(i + 1, ceiling), 0.87);
  }
  const stair = radius - 1.54;
  // A continuous course around the dark stair, instead of projecting
  // individual facets along alternating world axes. The keep's stair
  // screen carries a gathered draught curtain under the upper joists.
  const run = stair * arc;
  const period = 2 * Math.max(1, Math.round(run / 2));
  for (let i = 0; i < n; i += 2) {
    const l = (period * i) / n,
      t = (period * (i + 2)) / n;
    G.quadUV(
      'rubble',
      point(i, base, stair),
      point(i, ceiling, stair),
      point(i + 2, ceiling, stair),
      point(i + 2, base, stair),
      [
        [l, 0],
        [l, 1.67],
        [t, 1.67],
        [t, 0],
      ],
      // The stair can see only a small patch of sky through a port.
      // Baked-in cavity term for the unshadowed pass on Low, too.
      glazed ? 0.34 : 0.114
    );
  }
  if (half) G.quad('ashlar', point(0, base), point(0, ceiling), point(n, ceiling), point(n, base), 0.72);
  const bays = half ? 3 : 6;
  if (glazed) {
    const divisions = 24;
    const turn = (i, y, d) => [x + Math.cos(i) * d, y, z + Math.sin(i) * d];
    for (let k = 0; k < bays; k++) {
      const start = face + (k - 3) * 0.62;
      for (let i = 0; i < divisions; i++) {
        const cloth = (s, t) => {
          const a = start + s * 0.62;
          const ripple = Math.sin(8 * Math.PI * s + 0.73 * k + t * 0.85) * 0.012 + Math.cos(14 * s + t * 2 + k) * 0.006;
          const sag = 0.048 * Math.sin(s * Math.PI);
          return turn(a, base + 0.15 + t * (ceiling - base - 0.15) - (1 - t) * sag, stair + 0.085 + 0.017 * (1 - t) + ripple);
        };
        const a = i / divisions,
          b = (i + 1) / divisions;
        for (let j = 0; j < 2; j++) {
          const c = j / 2,
            d = (j + 1) / 2;
          // Six widths per canvas tile. Put the long seam and ties under
          // the joists, not through the middle of a pane.
          const uv = (x, y) => [((k + x) * 4) / 6, y * 1.5];
          G.quadUV(
            'canvas',
            cloth(a, c),
            cloth(a, d),
            cloth(b, d),
            cloth(b, c),
            [uv(a, c), uv(a, d), uv(b, d), uv(b, c)],
            0.52 + 0.05 * Math.sin(k * 4)
          );
        }
      }
    }
  }
  for (let i = 0; i <= bays; i++) {
    const a = face + (i - bays / 2) * (half ? 0.7 : 0.62);
    const joist = (h, y, w, t) =>
      G.box('oak', x + (Math.cos(a) * (stair + r)) / 2, y, z + (Math.sin(a) * (stair + r)) / 2, r - stair + 0.1, h, w, a, t, 0, {
        bottom: true,
      });
    joist(ceiling - base, (ceiling + base) / 2, 0.065, 0.91);
    joist(0.12, ceiling - 0.06, 0.165, 1.28);
  }
}

// A face with a fillet cut back to an inset rear. Use the local board or
// stone axes for the grain, including when the shutter has been hoisted.
function block(B, P, mat, x0, x1, y0, y1, back, front, bevel, tone, u, v) {
  const ring = (z, d) => [
    [x0 + d, y0 + d, z],
    [x1 - d, y0 + d, z],
    [x1 - d, y1 - d, z],
    [x0 + d, y1 - d, z],
  ];
  const inset = ring(front, bevel),
    edge = ring(front - bevel, 0),
    base = ring(back, 0);
  // timber_grey has nine vertical boards. One continuous strip per
  // member, with long grain running *along* the rails, not through them.
  const wood = mat === 'oak';
  const rail = x1 - x0 > y1 - y0;
  const index = 1 + ((Math.floor(u * 9) % 8) + 8) % 8;
  // The foot of board six has a torn label. Cut from the clean run
  // above it, keeping the entire board and all three maps in register.
  const start = index === 6 ? 0.69 + v * 0.18 : v;
  function surface([x, y]) {
    if (!wood) return [x + u, y + v];
    const across = rail ? y - (y1 + y0) / 2 : x - (x0 + x1) / 2;
    const along = rail ? -x : y;
    return [((index + 0.036) * 1.6) / 9 + across * 0.79, start + along];
  }
  const face = (points, k) => B.quadUV(mat, ...points.map((p) => P(...p)), points.map(surface), k);
  face(inset, tone);
  face(base.slice().reverse(), tone * 0.85);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    face([edge[i], edge[j], inset[j], inset[i]], 1.09 * tone);
    const side = [base[i], base[j], edge[j], edge[i]];
    // Turn the grain into the long edges. Show the end plate on short faces.
    const uv = side.map(([x, y, z]) => surface([x + (i % 2 ? z : 0), y + (i % 2 ? 0 : z)]));
    B.quadUV(mat, ...side.map((p) => P(...p)), uv, 0.88 * tone);
  }
}

// Scribed sill, head and independent jamb stones. The reveal turns in
// towards a smaller throat. In section the sill pitches away to the drip.
function masonry(frame, contour) {
  const { B, P, course, R } = frame;
  course(
    'dressed',
    [
      [0.078, -0.318, 0.78],
      [0.078, -0.39, 0.8],
      [0.066, -0.403, 0.91],
      [0.021, -0.403, 0.82],
      [0.003, -0.384, 0.78],
      [-0.012, -0.23, 0.73],
      [-0.012, -0.051, 0.91],
      [0.004, -0.002, 1.02],
      [0.016, 0.004, 1.08],
      [0.044, 0.004, 0.92],
      [0.045, -0.08, 0.88],
    ],
    contour
  );
  const stone = (l, r, b, t, out, d, k) => {
    // Sink the ends into the curve. Hand-dressed edges wander a few
    // millimetres in depth, without changing the load-bearing seats.
    const draw = R() * 0.021 - 0.01,
      roll = R() * 0.014 - 0.007;
    const face = (x, y, z) => P(x, y, z - 0.168 * x * x + draw * x + roll * y);
    block(B, face, 'dressed', l, r, b, t, -0.08, out, d, k, R() * 2, R() * 2);
  };
  const s = R() * 0.02;
  stone(-0.343 - s, 0.364 - s, -0.119, -0.009, 0.059, 0.016, 0.97);
  stone(-0.351, 0.355, 0.559, 0.713, 0.025, 0.012, 1.02);
  for (const sign of [-1, 1]) {
    const j = 0.19 + 0.14 * R();
    const jamb = (a, b) => {
      const inner = sign * 0.22,
        outer = sign * (0.319 + R() * 0.013);
      stone(Math.min(inner, outer), Math.max(inner, outer), a, b, 0.014 + 0.008 * R(), 0.007 + R() * 0.004, 0.79 + R() * 0.31);
    };
    jamb(-0.01, j);
    jamb(j, 0.56);
  }
}

// An upper-pivot oak mantlet, raised *into* the tower under the lintel.
// Rails and battens use the leaf frame too. The stay ends are pinned to
// the actual hinge-side strap and masonry, independent of the opening angle.
function shutter({ B, P, box, R }) {
  // Keep some shelters shut and the watchful ones raised high enough
  // to see the foot of the curtain from under the leaf.
  const lift = R();
  const angle = lift < 0.2 ? 0.008 : lift < 0.32 ? 0.47 : 1.49 + lift * 0.27;
  const c = Math.cos(angle),
    s = Math.sin(angle);
  const pivot = -0.456,
    y = 0.526;
  const leaf = (x, h, d) => P(x, y + h * c - d * s, pivot + d * c + h * s);
  const u = R() * 1.6,
    v = R() * 1.6;
  const seam = 0.046 + 0.04 * R();
  const edges = [-0.208, -seam, 0.061 + 0.023 * R(), 0.208];
  for (let i = 0; i < 3; i++)
    block(
      B,
      leaf,
      'oak',
      edges[i],
      edges[i + 1],
      -0.515 + 0.005 * R(),
      -0.011,
      -0.018,
      0.014,
      0.004,
      2.76 + R() * 1.09,
      u + i * 0.24,
      v
    );
  const band = (l, r, b, t, d, e, tone) => block(B, leaf, 'iron', l, r, b, t, d, e, 0.0018, tone, 0, 0);
  const axle = (l, r, cy, w, radius) => {
    const p = (u, i) => P(u, cy + radius * Math.sin((i * Math.PI) / 4), w + radius * Math.cos((i * Math.PI) / 4));
    for (let i = 0; i < 8; i++) B.quad('iron', p(l, i), p(r, i), p(r, i + 1), p(l, i + 1), 1.65);
  };
  axle(-0.248, 0.248, y, pivot, 0.018);
  for (const sign of [-1, 1]) {
    const x = 0.123 * sign;
    box('iron', 0.239 * sign, y, pivot + 0.032, 0.037, 0.101, 0.088, 1.35);
    box('iron', 0.239 * sign, y + 0.05, pivot + 0.046, 0.051, 0.047, 0.079, 1.52);
    band(x - 0.015, x + 0.015, -0.147, 0.004, 0.013, 0.022, 1.25);
    for (const h of [-0.049, -0.119]) boxAt(B, leaf, x, h, 0.024, 0.013, 0.013, 0.006, 1.22);
  }
  for (const h of [-0.096, -0.436]) {
    block(B, leaf, 'oak', -0.201, 0.201, h - 0.024, h + 0.024, -0.045, -0.017, 0.004, 3.18, u + 1.9 * h, v);
    for (const x of [-0.158, 0.017, 0.154]) boxAt(B, leaf, x, h, -0.048, 0.015, 0.015, 0.009, 1.63);
  }
  // The lowered leaf bears on timber stops at the cheeks. Its iron
  // keeper bridges the edge. A propping bar would foul the lower ledge.
  if (lift < 0.2) {
    for (const sign of [-1, 1]) box('oak', sign * 0.211, 0.261, -0.417, 0.061, 0.47, 0.05, 2.64);
    box('oak', 0, 0.005, -0.417, 0.46, 0.046, 0.055, 2.66);
    box('iron', 0.215, 0.087, -0.496, 0.116, 0.022, 0.037, 1.44);
    box('iron', 0.25, 0.087, -0.448, 0.029, 0.055, 0.098, 1.18);
    return;
  }
  const side = R() > 0.5 ? 1 : -1;
  const endY = y - 0.398 * c,
    endW = pivot - 0.398 * s;
  const dy = endY - 0.047,
    dw = endW + 0.43,
    scale = 0.007 / Math.hypot(dy, dw);
  // A turned bar from a masonry shoe to the outside edge of the board.
  const q = (x, h, w) =>
    P(side * x, (h > 0 ? endY : 0.047) - w * dw * scale * side, (h > 0 ? endW : -0.43) + w * dy * scale * side);
  boxAt(B, q, 0.211, 0, 0, 0.026, 2, 2, 2.31);
  boxAt(B, leaf, 0.198 * side, -0.398, 0.01, 0.052, 0.028, 0.022, 1.65);
  box('iron', side * 0.225, 0.047, -0.419, 0.048, 0.06, 0.058, 0.83);
}

function boxAt(B, P, x, y, z, w, h, d, tone) {
  const p = (a, b, c) => P(x + (a * w) / 2, y + (b * h) / 2, z + (c * d) / 2);
  B.hexa(
    'iron',
    [p(-1, -1, -1), p(-1, -1, 1), p(1, -1, 1), p(1, -1, -1), p(-1, 1, -1), p(-1, 1, 1), p(1, 1, 1), p(1, 1, -1)],
    tone,
    { bottom: true }
  );
}

// Six roundels in an oak rebate in the sheltered headquarters. The
// transparent surface has no filler plate or parallax room behind it.
function casement({ B, P, R, box }) {
  // Join rails into full-height stiles. Both members lap the glass.
  // Pegs fasten the corners of each through joint.
  for (const s of [-1, 1]) {
    const a = s > 0 ? 0.14 : -0.212;
    const b = s > 0 ? 0.212 : -0.14;
    const lo = s > 0 ? 0.485 : -0.003;
    const hi = s > 0 ? 0.553 : 0.065;
    block(B, P, 'oak', a, b, -0.003, 0.553, -0.279, -0.15, 0.006, 2.86 + R() * 0.39, R(), R());
    block(B, P, 'oak', -0.14, 0.14, lo, hi, -0.279, -0.15, 0.005, 3.01 + R() * 0.43, R(), R());
    for (const h of [0.031, 0.518]) box('iron', s * 0.172, h, -0.149, 0.011, 0.011, 0.009, 1.74);
  }
  const corners = [
    [-0.141, 0.064],
    [0.141, 0.064],
    [0.141, 0.486],
    [-0.141, 0.486],
  ];
  const seed = Math.round(R() * 8192) / 8192;
  B.quadUV(
    'roundels',
    ...corners.map(([x, y]) => P(x, y, -0.22)),
    corners.map(([x, y]) => [0.5 + x / 0.28, (y - 0.065) / 0.42, 0.28, 0.42, seed])
  );
  for (const h of [0.205, 0.345]) {
    box('iron', 0, h, -0.207, 0.303, 0.007, 0.009, 1.84);
    for (const x of [-0.127, -0.068, 0.068, 0.127]) box('iron', x, h, -0.21, 0.006, 0.014, 0.021, 2.03);
  }
}

export function galleryLight(frame, contour, glazed) {
  masonry(frame, contour);
  if (glazed) casement(frame);
  else shutter(frame);
  return frame.bed();
}
