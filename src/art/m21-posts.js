/** Fittings shared by the three Valhalla positions and the lookout.
 * Metres along the bore, up from its axis and across the stock. Merge
 * with the site's timber and steel. No individual screw draw calls. */
import { localFrame } from './castle-kit.js';
import { tube } from './field-guns.js';

function section(G, material, at, stations, tone) {
  let ring;
  for (const [u, y, ry, rz = ry, light = 1] of stations) {
    const next = Array.from({ length: 24 }, (_, k) => {
      const a = (k * Math.PI) / 12;
      return at(u, y + ry * Math.cos(a), rz * Math.sin(a));
    });
    if (ring)
      for (let i = 0; i < ring.length; i++) {
        const j = (i + 1) % ring.length;
        G.quad(material, ring[i], ring[j], next[j], next[i], tone * light);
      }
    ring = next;
  }
}

function jacket(G, at) {
  // Inset cooling ports. Curb and throat share a rim with the jacket
  // instead of a second layer of black polygons tangent to a cylinder.
  const r = 0.024,
    m = Math.PI / 8,
    pitch = 0.045;
  const polar = (u, a, d) => at(u, d * Math.cos(a), d * Math.sin(a));
  for (let k = 0; k < 8; k++) {
    const a = k * m * 2;
    for (let j = 0; j < 11; j++) {
      const u = 0.1975 + j * pitch;
      const rim = [],
        wall = [],
        bore = [];
      for (let i = 0; i < 8; i++) {
        const t = (i * Math.PI) / 4;
        const x = Math.cos(t),
          z = Math.sin(t);
        rim.push(polar(u + (Math.sign(Math.round(x)) * pitch) / 2, a + Math.round(z) * m, r));
        wall.push(polar(u + 0.009 * x, a + 0.283 * z, r));
        bore.push(polar(u + 0.008 * x, a + 0.27 * z, r - 0.003));
      }
      for (let i = 0; i < 8; i++) {
        const n = (i + 1) % 8;
        G.quad('blued', rim[n], rim[i], wall[i], wall[n], 1.51 + 0.13 * Math.cos(j * 13 + k));
        G.quad('blued', wall[n], wall[i], bore[i], bore[n], 2.18);
      }
      for (let i = 2; i < 8; i++) G.tri('blued', bore[0], bore[i], bore[i - 1], 0.12);
    }
  }
  section(
    G,
    'blued',
    at,
    [
      [0.67, 0, 0.024],
      [0.673, 0, 0.026, 0.026, 1.6],
      [0.715, 0, 0.026],
      [0.72, 0, 0.022],
      [0.752, 0, 0.022],
      [0.756, 0, 0.025, 0.025, 1.8],
      [0.765, 0, 0.025],
      [0.77, 0, 0.016],
      [0.815, 0, 0.016],
      [0.82, 0, 0.023],
      [0.865, 0, 0.023],
      [0.868, 0, 0.017],
      [0.887, 0, 0.015],
      [0.938, 0, 0.029],
      [0.95, 0, 0.029],
      [0.95, 0, 0.023, 0.023, 1.85],
      [0.89, 0, 0.007, 0.007, 0.44],
      [0.889, 0, 0.001, 0.001, 0.13],
    ],
    1.4
  );
  G.box('blued', ...at(0.72, 0.037), 0.027, 0.036, 0.012, at.heading, 1.38);
}

// A pair of sand-filled chocks folded over to form a low rest.
// Crown rises on both sides of the bearing, and dips under the load.
function rest(G, at, u0, depth, width, bottom, seat) {
  const power = (v) => Math.sign(v) * Math.abs(v) ** 0.58;
  const mid = (bottom + seat) / 2;
  const atRing = (j, k) => {
    const t = (k * Math.PI) / 12,
      a = (j * Math.PI) / 16;
    const l = power(Math.cos(a)),
      r = power(Math.sin(a));
    const across = r * power(Math.sin(t));
    const pinch = Math.sin(15 * l + 0.8) * Math.sin(t) * 0.055;
    const top = Math.max(0, Math.cos(t));
    const y =
      mid +
      (seat - bottom) * 0.5 * r * power(Math.cos(t)) * (1 + pinch) +
      0.021 * top * r * (1 - Math.exp(-26 * across * across));
    return at(u0 - 0.5 * l * depth, y, across * width * 0.5 * (1 + pinch));
  };
  // Carry the fine weave around the compressed cylinder. Put the
  // single wrap under the load, not on its crown.
  const uv = (j, k) => [2.15 * depth * (1 - power(Math.cos((j * Math.PI) / 16))), k / 15];
  for (let j = 0; j < 16; j++) {
    for (let k = -12; k < 12; k++) {
      const tone = 1 + 0.1 * Math.cos(((k + 0.5) * Math.PI) / 12);
      const a = atRing(j, k),
        b = atRing(j, k + 1),
        c = atRing(j + 1, k + 1),
        d = atRing(j + 1, k);
      if (j > 0) G.tri('burlap', a, b, c, tone, [uv(j, k), uv(j, k + 1), uv(j + 1, k + 1)]);
      if (j < 15) G.tri('burlap', a, c, d, tone, [uv(j, k), uv(j + 1, k + 1), uv(j + 1, k)]);
      if (Math.abs(k) === 6) tube(G, 'burlap', a, d, 0.0022, 0.0022, 6, 0.94);
    }
  }
}
function frame(x, h, z, face) {
  const c = Math.cos(face),
    s = Math.sin(face);
  const at = (u, y, across = 0) => [x + c * u - s * across, h + y, z + s * u + c * across];
  at.heading = face;
  return at;
}

export function lookout(G, wall, mid, h) {
  const [x, z] = wall.at(mid, -0.144);
  const at = frame(x, h, z, Math.atan2(wall.n[1], wall.n[0]));
  jacket(G, at);
  section(
    G,
    'blued',
    at,
    [
      [0.154, 0, 0.033],
      [0.167, 0, 0.033],
      [0.175, 0, 0.024],
    ],
    1.22
  );
  rest(G, at, 0.376, 0.168, 0.159, -0.08, -0.021);
}

/** Load-bearing feet come from the actual coping or the cloth under
 * the weapon. The wall gun has a rear strut to the masonry, the yard
 * gun rests with the heel of its stock on the bags. */
export function postGun(G, x, y, z, face, feet, sill) {
  const at = frame(x, y, z, face);
  const box = (u, h, v, w, d, t, light = 1) => G.box('blued', ...at(u, h, v), w, d, t, face, light);
  jacket(G, at);
  section(
    G,
    'blued',
    at,
    [
      [-0.16, 0, 0.031],
      [-0.15, 0, 0.038],
      [0.145, 0, 0.038],
      [0.15, 0, 0.04],
      [0.174, 0, 0.04],
      [0.179, 0, 0.022],
    ],
    1.23
  );
  box(-0.004, 0.035, 0, 0.217, 0.027, 0.072, 1.32);
  box(0.015, 0.05, 0, 0.118, 0.007, 0.045, 1.68);
  box(-0.068, 0.007, -0.039, 0.143, 0.013, 0.015, 1.3);
  box(-0.045, -0.021, 0.047, 0.16, 0.033, 0.054, 1.33);
  // A turned walnut shoulder piece with a slim wrist and steel cap.
  section(
    G,
    'timber',
    at,
    [
      [-0.373, -0.047, 0.056, 0.021],
      [-0.327, -0.043, 0.057, 0.025],
      [-0.291, -0.037, 0.05, 0.023],
      [-0.24, -0.02, 0.032, 0.021],
      [-0.21, -0.009, 0.024, 0.019],
      [-0.164, -0.005, 0.022, 0.019],
      [-0.148, 0, 0.027, 0.022],
    ],
    1.5
  );
  section(
    G,
    'blued',
    at,
    [
      [-0.385, -0.047, 0.001],
      [-0.379, -0.047, 0.054, 0.021],
      [-0.371, -0.047, 0.057, 0.022],
    ],
    1.23
  );
  tube(G, 'timber', at(-0.105, -0.02), at(-0.129, -0.119), 0.023, 0.019, 18, 1.14);
  tube(G, 'blued', at(-0.127, -0.116), at(-0.13, -0.124), 0.021, 0.02, 18, 1.02);
  const handle = [at(-0.108, -0.083), at(-0.046, -0.076), at(-0.031, -0.064), at(-0.024, -0.031)];
  for (let i = 1; i < handle.length; i++) tube(G, 'blued', handle[i - 1], handle[i], 0.004, 0.004, 10, 1.2);
  // Round feed drum and its sprung lips.
  for (const [a, b, r, t] of [
    [-0.173, -0.073, 0.073, 0.86],
    [-0.174, -0.164, 0.075, 1.28],
    [-0.082, -0.072, 0.075, 1.28],
  ]) {
    tube(G, 'lacquer', at(0.001, -0.042, a), at(0.001, -0.042, b), r, r, 24, t);
  }
  for (const end of [-0.174, -0.072]) {
    const face = (k) =>
      at(0.001 + 0.075 * Math.cos((k * Math.PI) / 12), -0.042 + 0.075 * Math.sin((k * Math.PI) / 12), end);
    for (let k = 0; k < 24; k++)
      G.tri('lacquer', at(0.001, -0.042, end), face(k), face(k + (end < -0.1 ? -1 : 1)), 0.94);
    G.box('lacquer', ...at(0.002, -0.027, end), 0.096, 0.015, 0.009, at.heading, 1.3);
  }
  box(0.014, 0.016, -0.063, 0.086, 0.024, 0.067, 1.41);

  // Feed-cover hinge pin, stock ferrule and the raised edges of the
  // receiver. Catch grazing light rather than baking highlights.
  section(
    G,
    'blued',
    at,
    [
      [-0.178, -0.004, 0.025, 0.022],
      [-0.176, -0.004, 0.028, 0.024, 1.72],
      [-0.157, -0.001, 0.028, 0.024],
    ],
    1.53
  );
  box(0.005, 0.046, 0, 0.208, 0.005, 0.078, 2.04);
  for (const sign of [-1, 1]) {
    const P = (u, h, v) => at(u, h, v * sign);
    box(0.038, 0.017, sign * 0.036, 0.182, 0.006, 0.009, 2.12);
    for (const x of [-0.094, 0.11]) {
      const C = P(x, 0.033, 0.039);
      tube(G, 'blued', P(x, 0.033, 0.03), C, 0.0065, 0.0065, 12, 2);
      for (let i = 0; i < 12; i++) {
        const rim = (k) =>
          P(x + 0.0065 * Math.cos((k * Math.PI) / 6), 0.033 + 0.0065 * Math.sin((k * Math.PI) / 6), 0.039);
        G.tri('blued', C, rim(i), rim(i + sign), 2.18);
      }
    }
  }
  const joint = sill ? 0.686 : 0.412;
  section(
    G,
    'lacquer',
    at,
    [
      [joint - 0.023, 0, 0.022],
      [joint - 0.019, 0, 0.033],
      [joint + 0.019, 0, 0.033],
      [joint + 0.023, 0, 0.022],
    ],
    1.5
  );
  box(joint, -0.029, 0, 0.026, 0.034, 0.066, 1.32);
  for (const [along, across, h] of feet) {
    const pivot = at(joint, -0.028, Math.sign(across) * 0.024);
    const end = at(along, h - y + 0.008, across);
    const sleeve = end.map((v, i) => 0.42 * v + 0.58 * pivot[i]);
    tube(G, 'blued', pivot, sleeve, 0.014, 0.012, 16, 1.47);
    tube(G, 'lacquer', sleeve, end, 0.011, 0.009, 16, 1.27);
    box(along, h - y + 0.006, across, 0.053, 0.014, 0.036, 1.37);
  }
  if (sill) {
    tube(G, 'lacquer', at(0.463, -0.01), at(0.402, -0.314), 0.012, 0.013, 16, 1.28);
    box(0.402, -0.315, 0, 0.084, 0.018, 0.078, 1.56);
  } else rest(G, at, -0.334, 0.185, 0.2, -0.195, -0.098);
}

/** Paired lids and the inset handles facing the open side of the post. */
export function postBoxes(G, n) {
  const F = localFrame(n.x, n.z, n.face);
  for (const sign of [-1, 1]) {
    const [x, z] = F.at(-0.23, sign * 0.525);
    const face = n.face + sign * 0.14;
    const at = frame(x, n.y, z, face);
    const box = (mat, u, y, v, w, h, d, tone) => G.box(mat, ...at(u, y, v), w, h, d, face, tone);
    box('lacquer', 0, 0.106, 0, 0.356, 0.212, 0.174, 1.12 + sign * 0.167);
    box('blued', 0, 0.213, 0, 0.357, 0.006, 0.176, 0.9);
    box('lacquer', 0, 0.228, 0, 0.364, 0.025, 0.182, 1.21);
    for (const s of [-1, 1]) {
      for (const k of [-1, 1]) box('lacquer', k * 0.122, 0.112, s * 0.087, 0.012, 0.15, 0.009, 1.12);
      box('blued', s * 0.18, 0.192, 0, 0.012, 0.088, 0.05, 1.29);
      box('lacquer', s * 0.186, 0.179, 0, 0.009, 0.017, 0.068, 1.4);
      box('blued', -0.032, 0.243, s * 0.057, 0.035, 0.008, 0.018, 1.52);
    }
    tube(G, 'blued', at(-0.032, 0.25, -0.063), at(-0.032, 0.25, 0.063), 0.007, 0.007, 12, 1.56);
  }
}
