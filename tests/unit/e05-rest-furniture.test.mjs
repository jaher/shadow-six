import { assert, test } from './lib.mjs';
import { ROOMS, SPOTS } from '../../src/missions/expansion/e05_cold_iron.js';
import { furnish } from '../../src/missions/scripts/e05-art.js';

function boxes(room, material) {
  const parts = [];
  furnish({ box(mat, x, y, z, w, h, d, rot) {
    if (mat !== material) return;
    if (rot === Math.PI / 2) [d, w] = [w, d];
    else assert.ok(!rot);
    const gap = (a, b) => Math.hypot(Math.max(0, Math.abs(a-x) - w/2), Math.max(0, Math.abs(b-z) - d/2));
    const r = room.room;
    assert.ok(x - w/2 > r.x0 + room.width && x + w/2 < r.x1 - room.width);
    assert.ok(z - d/2 > r.z0 + room.width && z + d/2 < r.z1 - room.width);
    // Open oak leaf. Reserve its full arc from the fixed jamb.
    const hinge = r.side === 'S' ? [r.at - r.gap/2, r.z1 - room.width - .08] : [r.x1 - room.width - .08, r.at - r.gap/2];
    assert.ok(gap(...hinge) > r.gap + .06);
    parts.push({ x, y, z, w, h, d, gap });
  } }, room.id, room.room, {});
  return parts;
}

test('E05 furniture leaves the switch, keeper and both return routes clear', () => {
  const chair = boxes(ROOMS.keeper, 'timber');
  assert.equal(chair.length, 6);
  for (const b of chair) {
    assert.ok(b.gap(60.168, 87.53) > .75 && b.gap(60.248, 88.627) > 1);
    assert.ok(b.gap(...SPOTS.switch) > 1);
  }
  const cases = boxes(ROOMS.magazine, 'canvas');
  assert.equal(cases.length, 5);
  for (const b of cases) {
    // Actual set-down centres, nearest carry sweeps at 196.83 and
    // 230.97 seconds, then the two waits after the party returns.
    for (const [x, z, reach] of [[81.941, 125.698, 1], [86.656, 125.717, 1],
      [82.307, 126.333, .96], [86.200, 126.390, .96], [86.6, 127.4, 1.1], [86.8, 128.6, 1.1]]) {
      assert.ok(b.gap(x, z) > reach, 'case at ' + b.x + ',' + b.z + ' in route');
    }
    assert.ok(b.gap(...SPOTS.hoistBottom) > 1.55);
    const base = b.y - b.h / 2;
    assert.ok(Math.abs(base - .03) < 1e-6 || cases.some(a =>
      a.x === b.x && a.z === b.z && a.w >= b.w && a.d >= b.d && Math.abs(a.y + a.h/2 - base) < 1e-6));
  }
});
