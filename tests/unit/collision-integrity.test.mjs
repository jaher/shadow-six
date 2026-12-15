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
import { doorPoint } from '../../src/world/map-builder.js';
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
