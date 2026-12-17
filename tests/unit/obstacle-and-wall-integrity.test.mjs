import { test, assert } from './lib.mjs';
import { NavGrid, T, B } from '../../src/world/grid.js';
import { hullRect, isSolidHull, bodyGap, moverShape, avoidMask } from '../../src/world/body-clearance.js';
import { Unit } from '../../src/entities/unit.js';
import { getMission } from '../../src/missions/index.js';

const ALL_29 = [
  ...Array.from({ length: 21 }, (_, i) => `m${String(i + 1).padStart(2, '0')}`),
  ...Array.from({ length: 8 }, (_, i) => `e${String(i + 1).padStart(2, '0')}`),
];

const BUILDING_TYPES = new Set([
  'house', 'flat_roof_house', 'barracks', 'hut', 'bunker', 'garrison', 'jail', 'prison',
  'tower', 'watchtower', 'shed', 'tank_shed', 'hangar', 'church', 'chapel_small', 'villa',
  'station', 'cable_car_station', 'warehouse', 'garage', 'mosque', 'watermill',
  'mine_building', 'control_shack', 'generator', 'trullo', 'trullo_ruin', 'masseria_house',
  'masseria_tower', 'masseria_roof', 'masseria_stable', 'cistern_tower', 'tent',
  'casemate_gun', 'drilling_rig', 'uboat_tower',
]);
const WALL_TYPES = new Set(['wall', 'castle_wall', 'sea_wall']);
// Documented architectural exceptions: interior/parapet walls built ON TOP of walkable building roofs (not crossing ground walls)
const ROOF_WALL_EXCEPTIONS = new Set([
  'm06:ruin_w:rw_n1', 'm06:ruin_w:rw_n2', 'm06:ruin_w:rw_w',
  'm12:arcade_house:arcade_parapet_1',
]);

const pt2 = (p) => (Array.isArray(p) ? p : [p.x, p.z]);

function structSDF(px, pz, s) {
  if (s.x == null) return Infinity;
  if (s.r && !s.w) return Math.hypot(px - s.x, pz - s.z) - s.r;
  if (s.w && s.d) {
    const rot = s.rot || 0, c = Math.cos(rot), sn = Math.sin(rot);
    const dx = px - s.x, dz = pz - s.z;
    const u = dx * c + dz * sn, v = -dx * sn + dz * c;
    const ax = Math.abs(u) - s.w / 2, az = Math.abs(v) - s.d / 2;
    return Math.hypot(Math.max(ax, 0), Math.max(az, 0)) + Math.min(Math.max(ax, az), 0);
  }
  return Infinity;
}

function segInsideLen(ax, az, bx, bz, s, inset = 0.35) {
  const L = Math.hypot(bx - ax, bz - az);
  if (L < 0.1) return 0;
  const steps = Math.max(4, Math.ceil(L / 0.2));
  let hits = 0;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    if (structSDF(ax + (bx - ax) * t, az + (bz - az) * t, s) < -inset) hits++;
  }
  return (hits / (steps + 1)) * L;
}

test('collision: solid building blocks approaches from all 4 cardinal sides and all 4 diagonal corners', () => {
  const grid = new NavGrid(40, 40, 0.5);
  grid.terrain.fill(T.GROUND);
  // 8×6 building centered at (20, 20): x ∈ [16, 24], z ∈ [17, 23]
  grid.fillOrientedRect(20, 20, 8, 6, 0, 'block', B.HIGH, 100001);
  const probes = [
    ['N', 20, 15.5, 20, 18.5],
    ['S', 20, 24.5, 20, 21.5],
    ['W', 14.5, 20, 17.5, 20],
    ['E', 25.5, 20, 22.5, 20],
    ['NW', 14.8, 15.8, 17.2, 18.2],
    ['NE', 25.2, 15.8, 22.8, 18.2],
    ['SW', 14.8, 24.2, 17.2, 21.8],
    ['SE', 25.2, 24.2, 22.8, 21.8],
  ];
  for (const [side, ox, oz, ix, iz] of probes) {
    assert.equal(grid.walkableAt(ox, oz), true, `${side} outside start is walkable`);
    assert.equal(grid.walkableAt(ix, iz), false, `${side} interior is blocked`);
    assert.equal(grid.walkableLine(ox, oz, ix, iz), false, `${side} approach blocked by building wall`);
  }
  // Rotated 45° building also blocks all 4 faces and corners
  const gridR = new NavGrid(40, 40, 0.5);
  gridR.terrain.fill(T.GROUND);
  gridR.fillOrientedRect(20, 20, 8, 6, Math.PI / 4, 'block', B.HIGH, 100002);
  assert.equal(gridR.walkableAt(20, 20), false, 'rotated building center blocked');
  assert.equal(gridR.walkableLine(14, 14, 26, 26), false, 'diagonal path across rotated building blocked');
  assert.equal(gridR.walkableLine(26, 14, 14, 26), false, 'anti-diagonal path across rotated building blocked');
});

test('collision: vehicles (land, rail, grounded plane) & drums block on raised plateaus without cross-level bleed', () => {
  const grid = new NavGrid(60, 60, 0.5);
  grid.terrain.fill(T.GROUND);
  grid.fillRect(0, 0, 30, 60, 'elev', 6); // west half = y=6 plateau, east half = y=0 valley

  const truckPlateau = { x: 15, z: 20, y: 6, heading: 0, def: { kind: 'land', size: [6.3, 2.4] }, vehicleType: 'truck' };
  const planePlateau = { x: 15, z: 38, y: 6, heading: 0, def: { kind: 'plane', size: [10, 12] }, vehicleType: 'ju52' };
  const flyingPlane = { x: 15, z: 48, y: 6, heading: 0, airborne: true, def: { kind: 'plane', size: [10, 12] }, vehicleType: 'ju52' };
  const drumPlateau = { interactKind: 'barrel', x: 22, z: 20, y: 6 };
  const world = { grid, vehicles: [truckPlateau, planePlateau, flyingPlane], interactables: [drumPlateau] };

  assert.equal(isSolidHull(truckPlateau), true, 'land vehicle is solid hull');
  assert.equal(isSolidHull(planePlateau), true, 'grounded plane is solid hull');
  assert.equal(isSolidHull(flyingPlane), false, 'airborne plane is not solid hull');
  assert.ok(moverShape(drumPlateau), 'drum on raised plateau (y=6) produces solid moverShape');

  // Same elevation (y=6): truck, plane fuselage, and drum all block!
  assert.ok(bodyGap(world, 15, 20, 0, 'stand', null, 6) < 0, 'truck blocks unit on y=6 plateau');
  assert.ok(bodyGap(world, 15, 38, 0, 'stand', null, 6) < 0, 'grounded Ju-52 fuselage blocks unit on y=6 plateau');
  assert.ok(bodyGap(world, 22, 20, 0, 'stand', null, 6) < 0, 'barrel blocks unit on y=6 plateau');
  // Plane fuselage half-width clamped so cabin-door approach 3 m abeam under wing stays clear
  assert.ok(bodyGap(world, 15, 41.2, 0, 'stand', null, 6) > 0, 'cabin door approach beside Ju-52 fuselage stays clear');

  // Different elevation (y=0 below y=6 plateau): zero false cross-level blocking!
  assert.equal(bodyGap(world, 15, 20, 0, 'stand', null, 0), Infinity, 'y=6 truck does not block y=0 unit below');
  assert.equal(bodyGap(world, 15, 38, 0, 'stand', null, 0), Infinity, 'y=6 plane does not block y=0 unit below');
  assert.equal(bodyGap(world, 22, 20, 0, 'stand', null, 0), Infinity, 'y=6 drum does not block y=0 unit below');

  // avoidMask respects elevation: stamps plateau cells (y=6), not lower cells
  const mask = avoidMask(world, 0.3);
  const cTruck = grid.worldToCell(15, 20);
  assert.equal(mask[grid.idx(cTruck.i, cTruck.j)], 1, 'avoidMask marks elevated truck on plateau');
  const R = hullRect(planePlateau);
  assert.ok(R.hw <= 1.65 && R.y0 === 6, 'plane hullRect records fuselage half-width and y0');

  // Unit._guardBody enforces vehicle collision on y=6 plateau (regression for old `this.y > 1` skip!)
  const u = new Unit({ faction: 'player', role: 'greenberet', x: 10.5, z: 20, y: 6, model: { root: { userData: {}, position: { set() {} }, rotation: { y: 0 }, visible: true } } });
  u.world = world;
  u.heading = 0;
  u._keepBodyPrev();
  // Step straight east into the truck hull on the y=6 plateau
  u.x = 12.2;
  u._guardBody(0.05);
  assert.ok(bodyGap(world, u.x, u.z, u.heading, u.stance, null, u.y) >= 0, '_guardBody blocks unit from stepping into y=6 truck');
});

test('placement: no ground wall crosses through any building footprint across all 29 missions', () => {
  const violations = [];
  for (const id of ALL_29) {
    const def = getMission(id);
    const structs = def.structures || [];
    const buildings = structs.filter((s) => BUILDING_TYPES.has(s.type) && s.block !== 0 && !s.deck);
    const walls = structs.filter((s) => WALL_TYPES.has(s.type));
    for (const w of walls) {
      const runs = w.segments ? w.segments.map((r) => r.map(pt2)) : w.points ? [w.points.map(pt2)] : [];
      for (const b of buildings) {
        if (b.x == null) continue;
        const key = `${id}:${b.id}:${w.id}`;
        if (ROOF_WALL_EXCEPTIONS.has(key)) continue;
        const allow = (Array.isArray(b.clipAllow) && b.clipAllow.includes(w.id))
          || (Array.isArray(w.clipAllow) && w.clipAllow.includes(b.id));
        if (allow) continue;
        for (const run of runs) {
          for (let k = 0; k + 1 < run.length; k++) {
            const len = segInsideLen(run[k][0], run[k][1], run[k + 1][0], run[k + 1][1], b, 0.35);
            if (len >= 0.6) violations.push(`${key} (${len.toFixed(2)} m inside)`);
          }
        }
      }
    }
  }
  assert.deepEqual(violations, [], `buildings crossing walls: ${violations.join(', ')}`);
});
