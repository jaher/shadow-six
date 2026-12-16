/**
 * Collision integrity: no character (commando or enemy) may cross a wall, building, fence, closed gate, vehicle hull,
 * or sheer elevation drop (> MAX_STEP) — including when entering/leaving stairs (entities/stair-walk.js railPath),
 * steering at a moving slot, corner-curving, lane-dodging, or keeping apart from teammates (entities/unit.js).
 * Also verifies legitimate routes (stair flights, building door approaches, open gates) remain traversable.
 */
import { test, assert } from './lib.mjs';
import { loadGrid } from './mission-check.mjs';
import { MISSIONS } from '../../src/missions/index.js';
import { NavGrid, B, MAX_STEP } from '../../src/world/grid.js';
import { World } from '../../src/world/world.js';
import { findPath } from '../../src/world/pathfinding.js';
import { railPath } from '../../src/entities/stair-walk.js';
import { bodyGap, hullRect, isSolidHull } from '../../src/world/body-clearance.js';
import { doorPoint, navKeepPoints, stampVisualNav } from '../../src/world/map-builder.js';
import { standingCells, SNOW_WADE } from '../../src/world/placement-visual.js';
import * as THREE from 'three';
import { Commando } from '../../src/entities/commando.js';
import { Entity } from '../../src/entities/entity.js';
import '../../src/abilities/index.js';

function segmentCrossesSolid(g, ax, az, bx, bz, checkElev = true) {
  const L = Math.hypot(bx - ax, bz - az);
  const n = Math.max(1, Math.ceil(L / 0.1));
  let prevE = g.elevAt(ax, az);
  for (let k = 1; k < n; k++) {
    const t = k / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
    const c = g.worldToCell(x, z);
    if (!c || c.i < 0 || c.j < 0 || c.i >= g.cols || c.j >= g.rows) return `OOB(${x.toFixed(2)},${z.toFixed(2)})`;
    const idx = g.idx(c.i, c.j);
    if (g.block[idx] !== B.NONE) return `BLOCK(${g.block[idx]}) at (${x.toFixed(2)},${z.toFixed(2)})`;
    const e = g.elev[idx];
    if (checkElev && Math.abs(e - prevE) > MAX_STEP + 0.05) return `ELEV(${prevE.toFixed(2)}->${e.toFixed(2)}) at (${x.toFixed(2)},${z.toFixed(2)})`;
    prevE = e;
  }
  return null;
}

test('collision: railPath never crosses walls, parapets or ledges when approaching or leaving stairs across all missions', () => {
  const bad = [];
  for (const def of MISSIONS) {
    if (def.id === 'm00' || def.id === 'b00') continue;
    Entity.nextId = 1;
    const { world, grid: g } = loadGrid(def);
    const flights = world.stairs?.flights || [];
    if (!flights.length) continue;
    const u = new Commando({ role: 'green_beret', x: 1, z: 1 });
    u.world = world;
    for (const f of flights) {
      const ends = f.link ? [f.link.a, f.link.b] : [
        { x: f.ox + f.ux * (f.sFoot - 0.5), z: f.oz + f.uz * (f.sFoot - 0.5), y: f.levels[0] },
        { x: f.ox + f.ux * (f.sTop + 0.5), z: f.oz + f.uz * (f.sTop + 0.5), y: f.levels[f.levels.length - 1] },
      ];
      // Legitimate route: stair itself must be traversable end-to-end
      const direct = findPath(g, ends[0].x, ends[0].z, ends[1].x, ends[1].z, { taut: true, role: 'green_beret' });
      assert.ok(direct && direct.length >= 2, `${def.id} ${f.id}: stair must remain traversable end-to-end`);
      for (const [srcEnd, dstEnd] of [[ends[0], ends[1]], [ends[1], ends[0]]]) {
        for (let ang = 0; ang < 12; ang++) {
          const a = (ang / 12) * Math.PI * 2;
          for (const rad of [1.5, 3.0, 4.5]) {
            const sx = srcEnd.x + Math.cos(a) * rad, sz = srcEnd.z + Math.sin(a) * rad;
            if (!g.walkableAt(sx, sz)) continue;
            const sy = g.elevAt(sx, sz);
            if (Math.abs(sy - (srcEnd.y ?? 0)) > 0.6) continue;
            const raw = findPath(g, sx, sz, dstEnd.x, dstEnd.z, { taut: true, role: 'green_beret' });
            if (!raw || raw.length < 2) continue;
            u.x = sx; u.z = sz; u.y = sy;
            const rp = railPath(u, raw);
            for (let k = 1; k < rp.length; k++) {
              if (rp[k].link) continue;
              const hit = segmentCrossesSolid(g, rp[k - 1].x, rp[k - 1].z, rp[k].x, rp[k].z, !!f.link);
              if (hit) {
                bad.push(`${def.id} ${f.id} (${sx.toFixed(1)},${sz.toFixed(1)}) leg (${rp[k - 1].x.toFixed(2)},${rp[k - 1].z.toFixed(2)})->(${rp[k].x.toFixed(2)},${rp[k].z.toFixed(2)}): ${hit}`);
                break;
              }
            }
          }
        }
      }
    }
  }
  assert.deepEqual(bad, [], `railPath crossed walls/ledges:\n  ${bad.slice(0, 10).join('\n  ')}`);
});

test('collision: unit movement hard-guard blocks steering and step crossings through walls, buildings, fences and sheer ledges', () => {
  const w = new World({ size: [20, 20] });
  const g = w.grid;
  // Vertical B.HIGH wall at x = 9.5..10.5, z = 2..18
  g.fillRect(9.5, 2, 1.0, 16, 'block', B.HIGH);
  // Vertical fence at x = 13.5..14.5, z = 2..18
  g.fillRect(13.5, 2, 1.0, 16, 'block', B.FENCE);
  // Raised deck at x = 2..6, z = 2..8 (elev 4.0) with sheer drop to 0
  g.fillRect(2, 2, 4, 6, 'elev', 4.0);

  const u = new Commando({ role: 'green_beret', x: 8.8, z: 10 });
  w.add(u);
  assert.ok(g.walkableAt(8.8, 10) && !g.walkableAt(10.0, 10), 'wall setup');
  // Attempt to steer straight through the wall at x = 9.5..10.5
  u.path = [{ x: 11.5, z: 10, steer: true }];
  u.pathIndex = 0;
  for (let i = 0; i < 120; i++) u.update(1 / 60);
  assert.ok(u.x < 9.5, `steering must not cross B.HIGH wall (x=${u.x.toFixed(2)})`);

  // Attempt to steer straight through the fence at x = 13.5..14.5
  u.x = 12.8; u.z = 10; u.path = [{ x: 15.5, z: 10, steer: true }]; u.pathIndex = 0;
  for (let i = 0; i < 120; i++) u.update(1 / 60);
  assert.ok(u.x < 13.5, `steering must not cross B.FENCE (x=${u.x.toFixed(2)})`);

  // Attempt to walk off the sheer 4 m deck edge without stairs/ladder
  u.x = 5.4; u.z = 5; u.y = 4.0; u.path = [{ x: 7.5, z: 5, steer: true }]; u.pathIndex = 0;
  for (let i = 0; i < 120; i++) u.update(1 / 60);
  assert.ok(u.x <= 6.01, `unit must not walk off 4 m sheer ledge (x=${u.x.toFixed(2)})`);
});

test('collision: closed gates block movement across them; building footprints block interiors while doors stay reachable', () => {
  const bad = [];
  for (const def of MISSIONS) {
    if (def.id === 'm00' || def.id === 'b00') continue;
    Entity.nextId = 1;
    const { world, grid: g } = loadGrid(def);
    for (const s of def.structures || []) {
      if (s.type === 'gate' && s.open === false) {
        if (g.walkableAt(s.x, s.z)) bad.push(`${def.id}: closed gate ${s.id} walkable at centre (${s.x},${s.z})`);
      }
      if (s.enterable && s.w >= 4 && s.d >= 4 && !s.points && s.block !== 0) {
        if (g.walkableAt(s.x, s.z) && g.elevAt(s.x, s.z) < 0.5) {
          bad.push(`${def.id}: enterable building ${s.id} ground interior walkable at (${s.x},${s.z})`);
        }
        const dp = Array.isArray(s.door) ? { x: s.door[0], z: s.door[1] } : doorPoint(s);
        if (dp && !g.walkableAt(dp.x, dp.z)) {
          let ok = false;
          for (const [dx, dz] of [[0, 0], [0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5], [1.0, 0], [-1.0, 0], [0, 1.0], [0, -1.0]]) {
            if (g.walkableAt(dp.x + dx, dp.z + dz)) { ok = true; break; }
          }
          if (!ok) bad.push(`${def.id}: door of ${s.id} unreachable near (${dp.x.toFixed(1)},${dp.z.toFixed(1)})`);
        }
      }
    }
    // Solid land vehicles must produce negative bodyGap inside their hull
    for (const v of world.vehicles || []) {
      if (!isSolidHull(v)) continue;
      const R = hullRect(v);
      const gap = bodyGap(world, R.x, R.z, 0, 'stand');
      if (gap >= 0) bad.push(`${def.id}: vehicle ${v.id} missing solid hull clearance (gap=${gap.toFixed(2)})`);
    }
  }
  assert.deepEqual(bad, [], `collision integrity failures:\n  ${bad.slice(0, 15).join('\n  ')}`);
});

test('collision: stampVisualNav stamps lifted plateau structures (stairs/porches/props) at their own elevation without touching other levels', () => {
  const w = new World({ size: [24, 24] });
  const g = w.grid;
  // Raised summit plateau (elev 16) at x = 4..18, z = 4..18; surrounding ground at elev 0
  g.fillRect(4, 4, 14, 14, 'elev', 16);

  // Lifted barracks porch/stairs + deep snowbank + shallow wadeable snow on the elev=16 plateau (M05 Blind Justice class)
  const grp = new THREE.Group();
  grp.position.set(10, 16, 10);
  const stairs = new THREE.Mesh(new THREE.BoxGeometry(2.0, 1.1, 1.4), new THREE.MeshBasicMaterial({ name: 'timber_steps' }));
  stairs.position.set(0, 0.55, 2.2); // world x=9..11, z=11.5..12.9, y=16.0..17.1
  const deepSnow = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.9, 1.2), new THREE.MeshBasicMaterial({ name: 'kit:snow' }));
  deepSnow.position.set(2.5, 0.45, 2.2); // world x=11.7..13.3, z=11.6..12.8, y=16.0..16.9 (> SNOW_WADE)
  const thinSnow = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.2, 1.2), new THREE.MeshBasicMaterial({ name: 'kit:snow' }));
  thinSnow.position.set(-2.5, 0.1, 2.2); // world x=6.7..8.3, z=11.6..12.8, y=16.0..16.2 (< SNOW_WADE)
  grp.add(stairs, deepSnow, thinSnow);
  grp.updateMatrixWorld(true);

  const built = [{ owner: 100001, type: 'barracks', def: { id: 'g3_barracks', type: 'barracks', x: 10, z: 10, w: 4, d: 3 }, object3d: grp }];
  const res = stampVisualNav(w, built, [[5, 5], [16, 16]]);
  assert.ok(res.cells > 0, 'lifted structure must stamp visual nav cells on its plateau');
  assert.ok(!g.walkableAt(10.0, 12.2), 'lifted barracks stairs/porch must block walking across them');
  assert.ok(!g.walkableAt(12.5, 12.2), 'deep snowbank (> SNOW_WADE) on plateau must block walking');
  assert.ok(g.walkableAt(7.5, 12.2), 'shallow snow (< SNOW_WADE) on plateau must stay wadeable');
  assert.ok(g.walkableAt(10.0, 2.0), 'ground level outside plateau must remain untouched');
});

test('collision: standingCells applies SNOW_WADE relative to elevated walking surfaces', () => {
  const grp = new THREE.Group();
  grp.position.set(8, 16, 8);
  const lowSnow = new THREE.Mesh(new THREE.BoxGeometry(1.0, Math.max(0.1, SNOW_WADE - 0.1), 1.0), new THREE.MeshBasicMaterial({ name: 'kit:snow' }));
  lowSnow.position.set(0, (SNOW_WADE - 0.1) / 2, 0);
  const highSnow = new THREE.Mesh(new THREE.BoxGeometry(1.0, SNOW_WADE + 0.5, 1.0), new THREE.MeshBasicMaterial({ name: 'kit:snow' }));
  highSnow.position.set(3, (SNOW_WADE + 0.5) / 2, 0);
  grp.add(lowSnow, highSnow);
  grp.updateMatrixWorld(true);

  const cells = standingCells(grp, () => 16, { cell: 0.25, wade: SNOW_WADE });
  const key = (x, z) => `${Math.floor(x / 0.25)},${Math.floor(z / 0.25)}`;
  assert.ok(!cells.has(key(8.0, 8.0)), 'snow below SNOW_WADE above elev=16 must not be marked standing');
  assert.ok(cells.has(key(11.0, 8.0)), 'snow above SNOW_WADE above elev=16 must be marked standing');
});

test('collision: per-mission solid collider fixes (M05 summit dressing, M10 truck_barr, M11 bowser_y, E07 press/press_gen) and explicit array doors', () => {
  const byId = Object.fromEntries(MISSIONS.map((m) => [m.id, m]));
  // M05 Blind Justice summit dressing props block movement and are cut from summit plateau walks
  const { grid: g5 } = loadGrid(byId.m05);
  for (const id of ['gen_radar', 'crates_top', 'logs_barr']) {
    const s = byId.m05.structures.find((x) => x.id === id);
    assert.ok(s && s.block >= 1, `m05 ${id} must have block >= 1`);
    assert.ok(!g5.walkableAt(s.x, s.z), `m05 ${id} footprint at (${s.x},${s.z}) must not be walkable`);
  }
  // M10 truck_barr & M11 parked decor vehicles (bowser_y, kw_e) block movement
  assert.equal(byId.m10.structures.find((x) => x.id === 'truck_barr')?.block, 2, 'm10 truck_barr must have block: 2');
  assert.equal(byId.m11.structures.find((x) => x.id === 'bowser_y')?.block, 2, 'm11 bowser_y must have block: 2');
  assert.ok((byId.m11.structures.find((x) => x.id === 'kw_e')?.block ?? 0) >= 1, 'm11 kw_e must have block >= 1');
  // E07 press aligned to visual printing press (71.0, 154.0) + press_gen at (73.2, 158.4)
  const e7press = byId.e07.structures.find((x) => x.id === 'press');
  const e7gen = byId.e07.structures.find((x) => x.id === 'press_gen');
  assert.ok(e7press && Math.hypot(e7press.x - 71.0, e7press.z - 154.0) < 0.2, 'e07 press collider must align with visual press');
  assert.ok(e7gen && Math.hypot(e7gen.x - 73.2, e7gen.z - 158.4) < 0.2, 'e07 press_gen collider must exist at visual generator');
  // navKeepPoints honors explicit [x, z] door coordinates (e.g. M12 sn_hut)
  const fakeWorld = { grid: new NavGrid(20, 20, 0.5) };
  const keeps = navKeepPoints(fakeWorld, [{ def: { id: 'sn_hut', enterable: true, x: 53, z: 15.5, w: 5, d: 5, door: [50.2, 15.5] } }]);
  assert.ok(keeps.some(([kx, kz]) => Math.hypot(kx - 50.2, kz - 15.5) < 0.05), 'navKeepPoints must preserve explicit [x, z] door');
});
