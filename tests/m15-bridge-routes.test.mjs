/**
 * M15, after the Paris art swap, standing-visual remeasurement and street
 * furniture stamps. A connected land mass is insufficient. An order between
 * two landings must cross their own bridge, not the next bridge upstream.
 * planFrom is the player's ordinary move planner, with body clearance. This
 * probe issues no orders, moves no units and never rewrites a grid cell.
 */
export const timeout = 300_000;

// Also callable as page.evaluate(probeSeine) after the first M15 mission tick.
export function probeSeine() {
  const w = window.__game.game.world, g = w.grid;
  const unit = w.commandos.find(c => c.role === 'greenberet'), boat = w.byId('pboat');
  const failures = [], rows = [];
  const check = (ok, text) => { if (!ok) failures.push(text); };
  const LOW = 1, HIGH = 2; // NavGrid B
  const ids = ['pont_iena', 'pont_alma', 'pont_alexandre', 'pont_concorde', 'pont_cite', 'pont_neuf', 'pont_change', 'pont_double'];
  // Local cross-street offsets at the two approaches, 1.4 m beyond the deck.
  // Leave the checkpoint bunkers, Royal sandbags and Double benches solid.
  const lanes = { pont_alma: [-2, 0], pont_alexandre: [0, 1.25], pont_cite: [0, -2.75], pont_double: [1.9, 0] };
  // 334012ee, hard solution F3. Recorded 60 Hz (x,z,heading) at both mouths
  // and under each crown. The hull travels west, Concorde first.
  const escape = {
    pont_concorde: [[217.88181,97.38121,3.05734], [213.85448,97.72133,3.05734], [209.82715,98.06144,3.05734]],
    pont_alexandre: [[181.38737,100.47074,3.05223], [177.40333,100.82772,3.05223], [173.41929,101.18471,3.05223]],
    pont_alma: [[119.92473,111.32646,2.89926], [116.04161,112.28634,2.89926], [112.15241,113.22068,2.91675]],
    pont_iena: [[60.60522,159.72308,2.12181], [58.51101,163.13105,2.12181], [56.41680,166.53903,2.12181]],
  };
  check(w._m15GridCollidersStamped && w._m15BridgeDecks?.length === 8, 'missing late Paris geometry');
  check(boat._m15HullStamp && Math.abs(boat.object3d.position.y + 2.75) < .001, 'launch render root');
  check(boat.def.size[0] === 11.4 && boat.def.size[1] === 3.06, 'launch must have the full Paris hull');
  check(boat._poseFree(boat.x, boat.z, boat.heading, null, 0), 'launch mooring');
  const cars = w._m15Colliders.filter(o => o.kind === 'vehicle' && o.onBridge);
  check(cars.length === 13, 'expected 13 deck vehicles');
  for (const car of cars) {
    const { x, z } = car;
    check(g.blockAt(x, z) === HIGH && !g.walkableAt(x, z), 'deck vehicle grid ' + x + ',' + z);
    check(w.bodySolids.list.some(o => !o.gone && o.R.x === x && o.R.z === z &&
      o.R.hl === car.hl && o.R.hw === car.hw && o.R.h === car.h), 'deck vehicle hull ' + x + ',' + z);
  }
  for (const id of ids) {
    const { owner, def: d } = w.structures.get(id);
    const a = d.w / 2, b = d.d / 2, c = Math.cos(d.rot), s = Math.sin(d.rot);
    const p = (u, v) => [d.x + u * c - v * s, d.z + u * s + v * c];
    const [l, r] = lanes[id] || [0, 0];
    const ends = [p(-a - 1.4, l), p(a + 1.4, r)];
    const lengths = [];
    for (const dir of [0, 1]) {
      const from = ends[dir], to = ends[1 - dir], tag = id + (dir ? ' reverse' : ' forward');
      check(g.walkableAt(...from), tag + ' approach');
      const path = unit.planFrom(...from, ...to);
      if (!(path?.length > 1)) { failures.push(tag + ' no path'); continue; }
      let len = 0, local = true, clear = true;
      let [x, z] = from;
      for (const q of path) {
        const dist = Math.hypot(q.x - x, q.z - z);
        len += dist;
        if (q.link || !g.walkableLine(x, z, q.x, q.z)) clear = false;
        const n = Math.max(1, Math.ceil(dist / .15));
        for (let i = 0; i <= n; i++) {
          const px = x + (q.x - x) * i / n, pz = z + (q.z - z) * i / n;
          const dx = px - d.x, dz = pz - d.z;
          const u = dx * c + dz * s, v = dz * c - dx * s;
          const k = g.idx(Math.floor(px / g.cell), Math.floor(pz / g.cell));
          if (Math.abs(v) > b - .3 || Math.abs(u) > a + 2) local = false;
          if (Math.abs(u) < a - .4 && (!g.bridge[k] || g.owner[k] !== owner)) local = false;
          if (!g.walkableAt(px, pz) || g.solidAt(px, pz)) clear = false;
        }
        x = q.x; z = q.z;
      }
      check(Math.hypot(x - to[0], z - to[1]) < .35, tag + ' missed landing');
      check(local && len < 1.15 * Math.hypot(...from.map((n, i) => n - to[i])), tag + ' detour ' + len.toFixed(2));
      check(clear, tag + ' blocked step');
      lengths.push(+len.toFixed(2));
    }
    for (const side of [-1, 1]) {
      const rail = g.rectCells(...p(0, side * (b + .25)), d.w - 1, .5, d.rot);
      check(rail.length && rail.every(k => g.block[k] === LOW && g.owner[k] === owner), id + ' rail ' + side);
      // Water alone cannot make this pass. A swimmer still cannot cross a
      // rail. It hides a low target while allowing sight over the coping.
      let sealed = true, over = 0;
      for (let i = -40; i <= 40; i++) {
        const u = (a - .75) * i / 40;
        const line = [...p(u, side * (b - .8)), ...p(u, side * (b + 1.2))];
        if (g.walkableLine(...line, { swim: true }) || g.lineOfSight(...line, { dynamic: false, targetLow: true })) sealed = false;
        if (g.lineOfSight(...line, { dynamic: false })) over++;
      }
      check(sealed && over > 60, id + ' cover ' + side);
      // The original LOW strip stops half a metre short. The new solid
      // end posts must close the returns even where the banks are dry.
      for (const end of [-1, 1]) {
        let gap = false;
        for (let i = 0; i < 15; i++) {
          const u = end * (a - .025 - i * .05);
          for (const skew of [-.75, 0, .75]) {
            if (g.walkableLine(...p(u + skew, side * (b - .85)), ...p(u - skew, side * (b + .85)), { swim: true })) gap = true;
          }
        }
        check(!gap, id + ' return ' + side + '/' + end);
      }
    }
    // Neuf straddles the tip of the island. A full hull turned across that
    // dry spur must still be rejected. Other centre poses are in open water.
    const fits = boat._poseFree(d.x, d.z, d.rot + Math.PI / 2, null, 0);
    check(fits === (id !== 'pont_neuf'), id + ' water or island bank');
    for (const pose of escape[id] || []) check(boat._poseFree(...pose, null, .05), id + ' escape ' + pose);
    rows.push({ id, lengths, escape: escape[id]?.length || 0 });
  }
  return { failures, rows };
}

export default async function m15BridgeRoutes(page, t) {
  page.setDefaultTimeout(280_000);
  await page.evaluate(async () => {
    const api = window.__game;
    await api.loadMission('m15');
    await api.game.mapHandle.ready;
    api.start();
    // The first 20 Hz mission tick installs the 11.4 m launch collision hull.
    for (let k = 0; k < 4; k++) api.game.step(api.CONFIG.sim.dt);
  });
  const result = await page.evaluate(probeSeine);
  t.log('M15 routes ' + JSON.stringify(result.rows));
  t.equal(result.failures.length, 0, result.failures.join(' | '));
}
