// Drawn timber bridges of Valhalla. M21 retains the measured kit spans
// for the patrols and the tank. See joinLaid in castle-faces.
import { Geo, localFrame, segBox } from './castle-kit.js';
import { deckBoards } from './bridge-deck.js';

// Lantern stands on the cap, on a flared foot. The cage is open between
// its uprights. The old solid iron core completely enclosed the glazing.
function lantern(g, f, u, w) {
  const [x, z] = f.at(u, w);
  const pier = (mat, size, lo, hi, tone) =>
    g.box(mat, x, (lo + hi) / 2, z, size, hi - lo, size, f.rot, tone, 0, { bottom: true });
  pier('ashlar', 0.8, -0.2, 2.18, 0.97);
  pier('dressed', 0.95, 2.18, 2.33, 1.05);
  const foot = (y, a, b, h, m = 'iron', sides = 16) => {
    g.cyl(m, x, y, z, a, b, h, sides, 0.86);
    const p = (i) => [x + a * Math.cos((2 * Math.PI * i) / sides), y, z + a * Math.sin((2 * Math.PI * i) / sides)];
    for (let i = 1; i < sides - 1; i++) g.tri(m, p(0), p(i), p(i + 1), 0.61);
  };
  foot(2.33, 0.148, 0.144, 0.055);
  foot(2.385, 0.125, 0.055, 0.107);
  foot(2.492, 0.055, 0.169, 0.08);
  foot(2.572, 0.184, 0.184, 0.032);
  foot(2.604, 0.15, 0.185, 0.395, 'lanternGlass', 8);
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const at = (r, y, side) => [
      x + r * Math.cos(a) - side * Math.sin(a),
      y,
      z + r * Math.sin(a) + side * Math.cos(a),
    ];
    const ring = (r, y) => [
      at(r - 0.009, y, -0.013),
      at(r - 0.009, y, 0.013),
      at(r + 0.009, y, 0.013),
      at(r + 0.009, y, -0.013),
    ];
    g.hexa('iron', [...ring(0.154, 2.604), ...ring(0.189, 2.999)], 0.95, { bottom: true });
  }
  foot(2.999, 0.224, 0.224, 0.034);
  foot(3.033, 0.26, 0.067, 0.178);
  foot(3.211, 0.045, 0.027, 0.039);
}

export function trestleBridge(o, gate) {
  const g = new Geo(o.seed);
  const half = o.d / 2,
    L = o.w / 2;
  const F = localFrame(o.x, o.z, o.rot);
  const plankEnd = L + 0.6,
    start = gate?.uApron ?? -plankEnd;
  const bank = gate?.uFace ?? -L;
  const at = (u, w, y) => [o.x + u * F.t[0] + w * F.n[0], y, o.z + u * F.t[1] + w * F.n[1]];
  const box = (mat, a, b, w, width, lo, hi, tone) =>
    segBox(g, mat, F, a, b, w - width * 0.5, w + width * 0.5, lo, hi, tone, { bottom: true });
  deckBoards(g, at, start, plankEnd, half, 0.04, 0.14);
  // Only two joists fit on the footbridge. Its inner and outer pairs
  // used to occupy exactly the same space.
  const beams = half > 1.3 ? [half - 0.3, 0.6] : [half - 0.3];
  for (const s of [-1, 1]) {
    const post = s * (half - 0.094);
    for (const c of beams) box('timber', start, plankEnd, s * c, 0.26, -0.48, -0.1, 0.75);
    for (const u of [-L / 3, L / 3]) {
      for (const c of beams) {
        box('timber', u - 0.132, u + 0.132, s * c, 0.264, -1.7, -0.72, 0.61);
      }
      // Iron dogs hold the joists down on the bearer.
      box('iron', u - 0.048, u + 0.048, s * (half - 0.3), 0.278, -0.505, -0.127, 0.85);
    }
    const a = bank + 0.09,
      b = L - 0.09,
      n = Math.ceil((b - a) / 1.51),
      stride = (b - a) / n;
    for (let i = 0; i <= n; i++) {
      const u = a + i * stride;
      box('timber', u - 0.088, u + 0.088, post, 0.176, 0.04, 1.057, 0.78 + 0.14 * g.R());
      box('iron', u - 0.096, u + 0.096, post, 0.189, 0.081, 0.139, 0.86);
      if (i) box('timber', u - stride + 0.088, u - 0.088, post, 0.098, 0.55, 0.655, 0.9);
      const [x, z] = F.at(u, post);
      g.cyl('iron', x, 1.2, z, 0.024, 0.018, 0.008, 10, 1);
    }
    box('timber', bank, L, post, 0.169, 1.057, 1.2, 0.98);
    if (o.lanterns) lantern(g, F, L + 0.8, s * (half + 0.95));
  }
  for (const u of [-L / 3, L / 3]) {
    box('timber', u - 0.158, u + 0.158, 0, o.d, -0.72, -0.48, 0.82);
    box('timber', u - 0.1, u + 0.1, 0, o.d - 0.3, -1.28, -1.07, 0.64);
  }
  for (const u of [start, plankEnd]) {
    const a = u === start ? u - 0.84 : u - 0.96;
    box('rubble', a, a + 1.8, 0, o.d + 0.74, -1.7, -0.48, 0.79);
    // The transverse end stones and the individual joists touch. Do
    // not let a rib of sky show between a threshold and the stringers.
    const lo = u === start ? a : u,
      hi = u === start ? u : a + 1.8;
    box('rubble', lo, hi, 0, o.d + 0.72, -0.48, -0.1, 0.94);
  }
  return g.build('bridge', { ground: 0, damp: 0.4, moss: 0.28 });
}
