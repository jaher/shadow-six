/** Short stacks on street furniture. Defensive positions with authored
 * body and sight geometry use layCourse in earthworks.js instead. */
import { looseCanvas } from './earthworks.js';

// x,z are the midpoint of a straight run or the centre of a circular arc.
// Heading is measured along the row from +X towards +Z. Seed by position,
// so adding a pile in one district cannot change a seam in another.
export function smallStack({ x, z, heading, length, width, height, rows, radius = 0, floor,
  seed = 1.1 * x + 4.7 * z, pieces, settle = 1 }) {
  const phase = seed % 37;
  const n = pieces ?? Math.max(1, Math.round(length / 0.55));
  const step = height / rows;
  const loose = n === 1;
  const bearer = loose ? 0.14 + Math.sin(seed * 2.31) * 0.065 : 0;
  const bags = [];
  for (let i = 0; i < rows; i++) {
    const r = radius ? radius - i * 0.0175 : 0;
    const roll = seed + i * 21.7;
    // Rake the ends inwards under the loose last row. Every joint is
    // picked once, including the occasional short return at the end.
    const pitch = length / n;
    const inset = loose ? (i === 0 ? -0.016 : 0.021 + 0.025 * Math.cos(seed))
      : Math.min(length * 0.04, i * 0.014);
    let a = -length * 0.5 + inset + 0.019 * Math.sin(roll);
    for (let j = 0; j < n; j++) {
      const p = roll * 3.73 + j * 23.63;
      const bias = (i % 2 ? 0.144 : -0.138) + 0.077 * Math.sin(p) + 0.049 * Math.cos(p * 3.14);
      const b = j === n - 1 ? length * 0.5 - inset + 0.023 * Math.cos(roll) : pitch * (j + 1 - n * 0.5 + bias);
      const s = (a + b) * 0.5;
      const u = radius ? s / radius : 0;
      const tangent = heading - u + (loose ? (i === 0 ? -0.54 : 1) * bearer * settle : 0);
      const X = x + (r ? -r * Math.sin(tangent) : s * Math.cos(heading));
      const Z = z + (r ? r * Math.cos(tangent) : s * Math.sin(heading));
      const half = 0.5 * (b - a) * (radius ? r / radius : 1) + 0.007;
      const turn = Math.cos(0.96 * p) > 0 ? 1 : -1;
      const fill = 0.52 + 0.46 * Math.sin(5.076 * p);
      const spread = 1 - (loose ? 0.224 : 0.153) * i / Math.max(1, rows - 1) + 0.11 * fill;
      // Keep the course-wide bearing coordinate s through a change of
      // radius. The lower layers spread, and the exposed top can twist.
      bags.push({
        x: X, z: Z, y: floor(X, Z) + (i + 0.5) * step,
        bed: [-half, half, r ? -1 / r : 0, s],
        form: [Math.cos(tangent), Math.sin(tangent), phase + i * 1.91, step],
        press: [i / rows, (i + 1) / rows, turn * width / 0.33 * spread, fill],
        twist: [Math.sin(13.3 * p) * (loose ? 0.22 : 0.129) * settle, 0.018 * Math.cos(4.4 * p) * settle,
          Math.sin(1.41 * p), Math.cos(8.23 * p)],
      });
      a = b;
    }
  }
  return bags;
}

export function streetSacks(ground, shade) {
  const blocks = new Map();
  function add(x, z, heading, length, width, height, rows, radius = 0, floor = ground) {
    const key = Math.floor(x / 32) + '/' + Math.floor(z / 32);
    if (!blocks.has(key)) blocks.set(key, []);
    const items = smallStack({ x, z, heading, length, width, height, rows, radius, floor });
    for (const item of items) {
      if (item.press[0] !== 0) break;
      const [c, s] = item.form;
      shade.add(item.x, item.z, Math.atan2(s, c), item.y - item.form[3] * 0.5,
        item.bed[1] - item.bed[0], 0.334 * Math.abs(item.press[2]));
    }
    blocks.get(key).push(...items);
  }
  function finish(parent) {
    for (const [district, bags] of blocks) {
      const mesh = looseCanvas(bags, 'temperate');
      mesh.name = 'paris:sandbags:' + district;
      parent.add(mesh);
    }
  }
  return { add, finish };
}
