/**
 * Sand-filled canvas for firing steps, windows and target feet. A row
 * has a common bearing surface and a limit on how far a bag can turn
 * between jambs or posts. The side facing the ground is always the sole.
 */
import { looseCanvas } from './earthworks.js';
import { smallStack } from './street-sacks.js';

export function course([x, z], floor, heading, length, width, height, rows = 1, fit = {}) {
  return smallStack({ x, z, heading, length, width, height, rows, floor: () => floor, ...fit });
}

export function dressLoad(group, label, bags) {
  const mesh = looseCanvas(bags, 'temperate');
  mesh.name = 'defence:' + label;
  group.add(mesh);
  return mesh;
}

/** The sacks run along the side slope, not the horizontal core of the
 * revetment. Keep the low edge clear of the posts. Stop the shorter
 * runs inside the returns, leaving a little earth showing in the mitre.
 * Local +x runs along the face and local +z climbs inwards. */
export function bankCourse(group, edge, base, rise, run, ends) {
  const [a, b] = ends;
  const inset = Math.min(run * 0.5, 0.24);
  const [x, z] = edge.at((a + b) / 2, -inset);
  const y = base + (rise * inset) / run;
  const bags = course([0, 0], 0, 0, b - a, 0.314, 0.159, 1, { seed: x * 1.1 + z * 4.7, settle: 0.54 });
  // Tails lie down the hip. Slight variations in fill and lean break
  // the repetition of a single course without lifting its underside.
  for (const bag of bags) {
    bag.form[3] *= 0.875 + bag.press[3] * 0.242;
    bag.y = bag.form[3] * 0.5;
    bag.twist[1] += 0.018 * bag.twist[3];
    bag.twist[0] += 0.072 * bag.twist[2];
  }
  for (const [end, sign] of [
    [bags[0], 1],
    [bags.at(-1), -1],
  ]) {
    end.twist[0] += sign * 0.26;
    end.twist[1] -= 0.022;
  }
  const mesh = dressLoad(group, 'berm', bags);
  mesh.rotation.set(-Math.atan2(rise, run), -edge.rot, 0, 'YXZ');
  mesh.position.set(x, y, z);
}
