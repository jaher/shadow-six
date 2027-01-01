// A quiet alternating ring, followed by two softer steps on limestone.
// Observe only the current pose. No timers or simulation noise events.
import { quayBootWet } from '../art/m15-seine.js';

const previous = new WeakMap();

function sample(a, c, s, foot, support, side) {
  const zone = support?.zone;
  const wet = foot ? quayBootWet(foot) : null;
  if (s.wet != null && wet != null && wet !== s.wet) {
    a.playSfx(wet ? 'splash_in' : 'splash_out', c, {
      event: 'unit:climb', gain: wet ? .33 : .17, rate: wet ? 1.15 : 1.42,
    });
  }
  if (s.zone === 'moving' && !wet && (zone === 'rung' || zone === 'deck')) {
    const iron = zone === 'rung';
    a.playSfx(iron ? 'step_metal' : 'step_road', c, {
      event: 'unit:climb', gain: iron ? .46 : .62, rate: (iron ? 1.1 : .97) + side * .042,
    });
  }
  s.zone = zone;
  s.wet = wet;
}

export function quayFootfalls(a) {
  for (const c of a.world.commandos) {
    const rail = c._ladder;
    if (!rail?.link?.quay || !c.alive) continue;
    let last = previous.get(c);
    if (last?.rail !== rail) {
      last = { rail, left: {}, right: {} };
      previous.set(c, last);
    }
    const feet = c.model?._lc?.state?.feet, bones = c.model?.real?.inner?.bones;
    sample(a, c, last.left, bones?.foot_l, feet?.l, -1);
    sample(a, c, last.right, bones?.foot_r, feet?.r, 1);
  }
}
