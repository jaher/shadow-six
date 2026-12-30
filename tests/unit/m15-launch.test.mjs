import { assert, near, test } from './lib.mjs';
import { Vehicle } from '../../src/entities/vehicle.js';
import { World } from '../../src/world/world.js';
import { buildMap } from '../../src/world/map-builder.js';
import { parisBridge } from '../../src/art/paris-bridges.js';
import { launchClearance } from '../../src/missions/scripts/m15-launch.js';
import M15 from '../../src/missions/m15_paris_burning.js';

const spans = M15.structures.filter(d => d.type === 'bridge').map(parisBridge);
const guard = launchClearance(M15.structures);
const iena = spans.find(b => b.id === 'pont_iena');

// Local u runs bank to bank, v runs downstream.
function pose(b, u, v, turn = 0) {
  return [b.x + u*b.c - v*b.s, b.z + u*b.s + v*b.c, Math.atan2(b.c, -b.s) + turn];
}

test('M15 launch: fit the channel, reject piers, abutments and off-axis wheelhouse strikes', () => {
  assert.equal(spans.length, 8);
  for (const b of spans) {
    const p = pose(b, 0, -12);
    assert.ok(guard.straight(...p, 24), b.id);
    for (const sign of [-1, 1]) {
      assert.ok(guard.depth(...pose(b, sign * (b.hw - .2), 0)) > 0, b.id);
      if (b.pier) assert.ok(guard.depth(...pose(b, sign * b.pier, b.hd)) > 0, b.id);
    }
  }
  assert.ok(3.3 + 1.53 < iena.radius); // hull fits at the waterline
  assert.ok(guard.depth(...pose(iena, 3.3, 0)) > 0); // but a light hits the arch
  assert.equal(guard.depth(...pose(iena, 2.6, 0)), 0);
});

test('M15 launch: endpoint poses alone miss the bow on a turn, preserve wrapping and a saved escape', () => {
  const start = pose(iena, 0, 0), reverse = pose(iena, 0, 0, Math.PI);
  assert.equal(guard.depth(...start), 0);
  assert.equal(guard.depth(...reverse), 0);
  assert.equal(guard.clear(...start, ...reverse), false);
  const b = spans.find(s => s.id === 'pont_concorde');
  assert.ok(guard.clear(b.x, b.z, Math.PI - .02, b.x, b.z, -Math.PI + .02));
  const old = pose(iena, 3.3, 3);
  assert.ok(guard.depth(...old) > 0);
  assert.ok(guard.straight(...old, 8));
  assert.equal(guard.clear(...old, ...pose(iena, 3.5, 3)), false);
});

test('M15 drive: 60 Hz escape orders, then a blocked crossing still leaves a clear course', () => {
  const w = new World({ size: M15.size, mission: M15 });
  buildMap(w, M15, { meshes: false });
  const boat = w.add(new Vehicle(M15.vehicles.find(v => v.id === 'pboat')));
  w.runBelTicks(.05); // install the real mission wrappers after spawn
  assert.ok(boat._m15HullStamp);

  // Cursor targets and their first tick in the 5,964-sample hard solution.
  const inputs = new Map([
    [836, [213.8, 97.8]], [965, [177.4, 100.8]], [1842, [142, 104]],
    [2695, [116, 112.5]], [3374, [108.3, 114.2]], [3563, [100, 116]],
    [3767, [86, 126.5]], [4213, [58, 162.4]], [5334, [42, 190]],
  ]);
  for (let i = 0; i < 5964; i++) {
    if (inputs.has(i)) assert.ok(boat.driveTo(...inputs.get(i), false), 'order ' + i);
    if (i >= 836) {
      assert.ok(boat.goal, 'stopped on ' + i);
      boat._updateDrive(1 / 60);
    }
    assert.equal(guard.depth(boat.x, boat.z, boat.heading), 0, 'strike on ' + i);
  }
  near(boat.x, 48.27993836);
  near(boat.z, 179.78043505);
  near(boat.heading, 2.12181054);

  // At this actual water pose the base grid alone lets the bow into stone.
  const pier = pose(iena, -5.35, -4.25);
  assert.ok(Vehicle.prototype._poseFree.call(boat, ...pier, null, 0));
  assert.equal(boat._poseFree(...pier, null, 0), false);
  boat.stop();
  const start = pose(iena, 3.3, -13);
  [boat.x, boat.z, boat.heading] = start;
  const [bx, bz] = pose(iena, 3.3, 13), [tx, tz] = pose(iena, 0, 7);
  assert.equal(boat.canDriveTo(bx, bz), false);
  assert.equal(boat.driveTo(bx, bz, true), false);
  assert.deepEqual([boat.x, boat.z, boat.heading], start);
  // Old saves already have a strict goal. They bypass the click handler.
  boat._restoreDrive({ goal: { x: bx, z: bz, strict: true }, speed: 2, maxSpeed: boat.def.fast });
  boat._updateDrive(1 / 60);
  assert.equal(boat.goal, null);
  assert.deepEqual([boat.x, boat.z, boat.heading], start);
  assert.ok(boat.driveTo(tx, tz, true));
  for (let i = 0; i < 720 && boat.goal; i++) boat._updateDrive(1 / 60);
  assert.ok(Math.hypot(boat.x - tx, boat.z - tz) < .3);
});
