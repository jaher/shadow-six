/** Repair station at the end of the practice bank. The soil and
 * wheelbarrow share the existing batches and the old measured footprint. */
import { tube } from './field-guns.js';
import { segBox } from './castle-kit.js';

export function throwHeap(G, x, z) {
  // One continuous surface where a few shovelfuls have fallen to the
  // right. Hollow out the slope below the blade. Project the grain
  // down the heap so a change in the normal never cuts a UV seam.
  const point = (i, n) => {
    const a = (n * Math.PI) / 28;
    const t = i / 17;
    const r =
      t *
      (0.727 +
        0.019 * Math.sin(7 * a) +
        0.022 * Math.cos(3 * a) +
        0.021 * Math.sin(11 * a) +
        0.18 * Math.max(0, Math.cos(a - 2.6)) ** 10);
    const u = r * Math.cos(a) + 0.083 * (1 - t),
      v = r * Math.sin(a) - 0.06 * (1 - t);
    const dip = Math.exp(-((u + 0.28) ** 2 * 43 + (v + 0.01) ** 2 * 24));
    const slip = Math.exp(-((u + 0.51) ** 2 * 34 + (v - 0.35) ** 2 * 55));
    const h =
      (1 - t * t) ** 1.6 * (0.538 - 0.146 * dip) +
      0.127 * slip +
      0.033 * Math.sin(13 * u + 1.7) * Math.cos(11 * v) * Math.sin(t * Math.PI) -
      0.014 * t;
    return [x + u, h, z + v];
  };
  const tri = (a, b, c, shade) =>
    G.tri(
      'sand',
      a,
      b,
      c,
      shade,
      [a, b, c].map((p) => [1.7 * p[0], 1.7 * p[2]])
    );
  for (let j = 0; j < 56; j++) {
    for (let i = 0; i < 17; i++) {
      const a = point(i, j),
        b = point(i, j + 1),
        c = point(i + 1, j + 1),
        d = point(i + 1, j);
      const light = 1.23 - 0.34 * (i / 17) ** 2;
      if (i > 0) tri(a, b, c, light);
      tri(a, c, d, light);
    }
  }
}

export function rangeBarrow(G, B) {
  const at = (u, h, w) => {
    const [x, z] = B.at(u, w);
    return [x, h, z];
  };
  // Rolled lip and the two faces of the sloped steel pan.
  const tray = (i, w, d, y) => {
    const angle = (i * Math.PI) / 20;
    const side = (t) => Math.sign(t) * Math.abs(t) ** 0.39;
    const u = side(Math.cos(angle));
    return at(u * w, y + 0.019 * u, side(Math.sin(angle)) * d);
  };
  const profile = [
    [0.28, 0.191, 0.333],
    [0.32, 0.216, 0.356],
    [0.405, 0.31, 0.573],
    [0.407, 0.314, 0.578],
    [0.409, 0.315, 0.588],
    [0.408, 0.31, 0.595],
    [0.398, 0.303, 0.595],
    [0.394, 0.301, 0.585],
    [0.308, 0.205, 0.363],
    [0.267, 0.183, 0.345],
  ];
  for (let i = 0; i < 40; i++) {
    for (let k = 1; k < profile.length; k++) {
      const a = profile[k - 1],
        b = profile[k];
      G.quad(
        k >= 4 && k < 8 ? 'blued' : 'lacquer',
        tray(i, ...a),
        tray(i, ...b),
        tray(i + 1, ...b),
        tray(i + 1, ...a),
        k >= 4 && k < 8 ? 2.2 : k >= 8 ? 0.93 : 1.32
      );
    }
    G.tri('lacquer', at(0, 0.333, 0), tray(i, ...profile[0]), tray(i + 1, ...profile[0]), 0.8);
    G.tri('lacquer', at(0, 0.345, 0), tray(i + 1, ...profile.at(-1)), tray(i, ...profile.at(-1)), 0.77);
  }
  // Thin steel wheel with a continuous tyre, rim, hub, spokes and axle.
  const wheel = (i, r, d) =>
    at(0.563 + r * Math.cos((i * Math.PI) / 20), 0.198 + r * Math.sin((i * Math.PI) / 20), d);
  const rim = [
    [0.161, -0.028],
    [0.188, -0.031],
    [0.195, -0.027],
    [0.2, -0.014],
    [0.2, 0.014],
    [0.195, 0.027],
    [0.188, 0.031],
    [0.161, 0.028],
    [0.161, -0.028],
  ];
  for (let i = 0; i < 40; i++)
    for (let k = 1; k < rim.length; k++) {
      const a = rim[k - 1],
        b = rim[k];
      G.quad(
        k < 2 || k > 6 ? 'blued' : 'rubber',
        wheel(i, ...a),
        wheel(i + 1, ...a),
        wheel(i + 1, ...b),
        wheel(i, ...b),
        k < 2 || k > 6 ? 1.73 : 2.9
      );
    }
  for (let i = 0; i < 10; i++)
    tube(G, 'blued', wheel(i * 4, 0.018, 0), wheel(i * 4, 0.166, i % 2 ? 0.012 : -0.012), 0.009, 0.006, 8, 1.7);
  tube(G, 'blued', wheel(0, 0, -0.177), wheel(0, 0, 0.177), 0.017, 0.017, 16, 1.76);
  tube(G, 'blued', wheel(0, 0, -0.06), wheel(0, 0, 0.06), 0.037, 0.037, 16, 1.3);
  for (const s of [-1, 1]) {
    const a = wheel(0, 0, s * 0.136),
      b = at(-0.317, 0.296, s * 0.162),
      c = at(-0.945, 0.422, s * 0.236);
    tube(G, 'timber', a, b, 0.029, 0.037, 10, 1.43);
    tube(G, 'timber', b, c, 0.037, 0.018, 10, 1.21);
    tube(G, 'timber', at(-0.763, 0.386, s * 0.215), c, 0.023, 0.023, 16, 1.6);
    tube(G, 'blued', b, at(-0.349, 0.018, s * 0.209), 0.018, 0.017, 12, 1.48);
    tube(G, 'blued', at(-0.349, 0.018, s * 0.209), at(-0.075, 0.269, s * 0.155), 0.014, 0.014, 12, 1.52);
    tube(G, 'blued', at(0.266, 0.232, s * 0.149), at(0.266, 0.346, s * 0.149), 0.022, 0.022, 10, 1.17);
    segBox(G, 'blued', B, -0.387, -0.304, s * 0.209 - 0.03, s * 0.209 + 0.03, -0.005, 0.018, 1.32);
  }
}

// The socket, shaft and Y of the grip all live on one pitched axis.
// Expose the folded blade shoulder above the soil, not a detached lip.
export function spade(G, blade, end) {
  const v = end.map((x, i) => x - blade[i]),
    L = Math.hypot(...v);
  const d = v.map((x) => x / L);
  const len = Math.hypot(d[0], d[2]),
    u = [-d[2] / len, 0, d[0] / len];
  const n = [d[1] * u[2], d[2] * u[0] - d[0] * u[2], -d[1] * u[0]];
  const at = (x, y, z = 0) => blade.map((p, i) => p + x * u[i] + y * d[i] + z * n[i]);
  const bar = (material, a, b, r, t, shade) => tube(G, material, a, b, r, t, 16, shade);
  const lip = (x, y, f) => at(0.106 * x, y, 0.027 * x * x + f * 0.003);
  for (let j = 0; j < 12; j++) {
    const a = j / 6 - 1,
      b = a + 1 / 6;
    for (const side of [1, -1]) {
      const p = [lip(a, -0.182, side), lip(b, -0.182, side), lip(b, 0.079, side), lip(a, 0.079, side)];
      if (side > 0) p.reverse();
      G.quad('blued', ...p, 1.54);
    }
    G.quad('blued', lip(a, 0.079, -1), lip(b, 0.079, -1), lip(b, 0.079, 1), lip(a, 0.079, 1), 1.98);
  }
  bar('blued', at(0, 0.047), at(0, 0.19), 0.035, 0.022, 1.5);
  bar('blued', at(0, 0.182), at(0, 0.197), 0.025, 0.025, 2.04);
  // Fit the whole Y grip within the former haft. The top of its
  // six-sided end ring is also the height used for rifle clearance.
  const radius = 0.018;
  const grip = L + (0.02 * len * Math.sin(Math.PI / 3) - radius) / d[1];
  bar('timber', at(0, 0.163), at(0, grip - 0.121), 0.022, 0.019, 1.51);
  bar('blued', at(0, grip - 0.164), at(0, grip - 0.098), 0.021, 0.022, 1.79);
  for (const s of [-1, 1]) {
    bar('blued', at(s * 0.009, grip - 0.122), at(s * 0.061, grip - 0.054), 0.012, 0.01, 1.58);
    bar('blued', at(s * 0.061, grip - 0.054), at(s * 0.064, grip + 0.003), 0.01, 0.014, 1.68);
  }
  bar('timber', at(-0.066, grip), at(0.066, grip), radius, radius, 1.6);
}
