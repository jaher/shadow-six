/**
 * M15 Paris Burning, the Seine quays (canal-edges lane, user 12-06: "Edges of the canal need work, people seem to cross
 * them, there is a car crossing the edge etc"). The quay parapet stands a metre inland of the water the nav grid knows,
 * drawn only, so the walkers' route check (grid + colliders) let them stroll through it and along the coping outside
 * it, and cars, benches and stalls stood in it. In the running game, after the late solids are stamped:
 *  - every ground walker's route, point by point and every 0.2 m along it, keeps a body centre half a metre inside the
 *    parapet's inner face (art/m15-quays.js quayClear) and off the water;
 *  - 90 s of the walkers' own frame update (lanes, step-asides, the smoothing): no walker's body ever touches the parapet;
 *  - every street-furniture footprint the Paris art registers (cars, benches, stalls, bouquinistes, checkpoints, trees,
 *    planters ...) and every seated angler stays off the parapet, the coping and the water; no parked car stands on a lawn.
 */
export const timeout = 300_000;

export default async function m15QuayEdges(page, t) {
  page.setDefaultTimeout(280_000);
  await page.evaluate(() => window.__game.loadMission('m15'));
  await page.evaluate(() => Promise.resolve(window.__game.game.mapHandle?.ready).then(() => true));
  await page.waitForFunction(() => !!window.__game.game.world?._m15Civilians, null, { timeout: 120_000 });
  const r = await page.evaluate(async () => {
    const { quayOffset, quayClear, QUAY_PARAPET_HW, QUAY_WALK_CLEAR } = await import('/src/art/m15-quays.js');
    const g = window.__game.game, w = g.world, grid = w.grid, C = grid.cell;
    // A legacy set of uncoloured instances once drew over the four cut
    // chains, at exactly the same depths. Inspect the actual scene after
    // street batching, including the shelf hidden by the parapet.
    const { Raycaster, Vector3 } = await import('three');
    const banks = [];
    w._m15LivingCity.traverseVisible(o => {
      if (o.geometry && o.material?.name?.startsWith('paris:quay_')) banks.push(o);
    });
    const incomplete = banks.filter(o => !o.material.vertexColors ||
      o.geometry.attributes.color?.count !== o.geometry.attributes.position.count);
    // The shelf is 62 cm below the new waterline. Probe past it and
    // require the old depth to be clear as well as the new one unique.
    const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0), 0, 5);
    const depths = [];
    const scale = Math.hypot(37, 7.5);
    for (const x of [235.164, 238.076, 239.534, 241.342]) {
      for (const [off, level] of [[-.58, .35], [.36, .35], [1.32, .26], [2.28, -3.42]]) {
        ray.ray.origin.set(x + 7.5 * off / scale, 1.19, 107.5 + (x - 213) * 7.5 / 37 - 37 * off / scale);
        const hits = ray.intersectObjects(banks, false).map(h => h.point.y);
        if (hits.filter(y => Math.abs(y - level) < .001).length !== 1 || (off === 2.28 && hits.some(y => y > level + .001))) depths.push({ x, off, level, hits });
      }
    }
    const civ = w._m15Civilians;
    civ.revalidate?.();
    const water = (x, z) => { const i = Math.floor(x / C), j = Math.floor(z / C); if (!grid.inBounds(i, j)) return false; const k = grid.idx(i, j); return grid.terrain[k] === 5 && !grid.bridge[k]; };
    const s = (x, z) => quayOffset(x, z)?.s ?? -99;
    const bad = { route: [], walk: [], statics: [], anglers: [] };
    let ground = 0, moving = 0, minRoute = Infinity, minWalk = Infinity;
    for (const c of civ.list) {
      if (c.deckY != null) continue;
      ground++;
      if (!c.path) continue;
      moving++;
      const pts = c.path.pts;
      for (let i = 0; i < pts.length; i++) {
        const [ax, az] = pts[i], [bx, bz] = pts[Math.min(i + 1, pts.length - 1)];
        const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.2));
        for (let k = 0; k <= n; k++) {
          const x = ax + (bx - ax) * k / n, z = az + (bz - az) * k / n;
          minRoute = Math.min(minRoute, -s(x, z) - QUAY_PARAPET_HW);
          if (!quayClear(x, z) || water(x, z)) { if (bad.route.length < 20) bad.route.push(`civ${c.idx} ${x.toFixed(2)},${z.toFixed(2)} s ${s(x, z).toFixed(2)}`); break; }
        }
      }
    }
    // 90 s of the walkers' frame update at 60 fps
    const cam = g.cameraController.camera, dt = 1 / 60;
    for (let f = 0; f < 90 * 60; f++) {
      w.time += dt;
      w._onVisualFrame(dt, cam);
      if (f % 6) continue;
      for (const c of civ.list) {
        if (c.deckY != null) continue;
        const p = c.grp.position, face = -s(p.x, p.z) - QUAY_PARAPET_HW;
        minWalk = Math.min(minWalk, face);
        if (face < 0.25 && bad.walk.length < 20) bad.walk.push(`civ${c.idx} t ${w.time.toFixed(1)} ${p.x.toFixed(2)},${p.z.toFixed(2)} face ${face.toFixed(2)}`);
      }
    }
    // the furniture footprints (discs and boxes), sampled every 0.2 m
    for (const o of w._m15Colliders || []) {
      if (o.kind === 'skiff' || o.kind === 'barge' || o.onBridge) continue;
      const pts = [];
      if (o.hl != null) {
        const ch = Math.cos(o.h || 0), sh = Math.sin(o.h || 0), nu = Math.ceil(o.hl * 10), nv = Math.ceil(o.hw * 10);
        for (let a = -nu; a <= nu; a++) for (let b = -nv; b <= nv; b++) { const u = o.hl * a / nu, v = o.hw * b / nv; pts.push([o.x + u * ch - v * sh, o.z + u * sh + v * ch]); }
      } else {
        pts.push([o.x, o.z]);
        for (let a = 0; a < 24; a++) pts.push([o.x + Math.cos(a / 24 * 6.2832) * o.r, o.z + Math.sin(a / 24 * 6.2832) * o.r]);
      }
      const worst = Math.max(...pts.map(([x, z]) => s(x, z)));
      if (worst > -QUAY_PARAPET_HW || pts.some(([x, z]) => water(x, z))) bad.statics.push(`${o.kind}${o.asset ? ':' + o.asset : ''} ${o.x.toFixed(1)},${o.z.toFixed(1)} s ${worst.toFixed(2)}`);
    }
    // the parked cars keep off the lawn bays (some of the Champs-Élysées gardens' bays reach into its data carriageway)
    const lawns = w._m15LawnBoxes || [];
    for (const o of w._m15Colliders || []) {
      if (o.kind !== 'vehicle' || o.onBridge) continue;
      const ch = Math.cos(o.h || 0), sh = Math.sin(o.h || 0);
      for (let a = -4; a <= 4; a++) for (let b = -2; b <= 2; b++) {
        const u = o.hl * a / 4, v = o.hw * b / 2, x = o.x + u * ch - v * sh, z = o.z + u * sh + v * ch;
        const lb = lawns.find((L) => { const dx = x - L.cx, dz = z - L.cz; return Math.abs(dx * L.c - dz * L.s) < L.hw && Math.abs(dx * L.s + dz * L.c) < L.hd; });
        if (lb) { bad.statics.push(`car ${o.asset} ${o.x.toFixed(1)},${o.z.toFixed(1)} on a lawn bay`); a = 99; break; }
      }
    }
    for (const a of civ.anglers) {
      const p = a.grp.position;
      if (!quayClear(p.x, p.z)) bad.anglers.push(`${p.x.toFixed(1)},${p.z.toFixed(1)} s ${s(p.x, p.z).toFixed(2)}`);
    }
    return { bad, ground, moving, minRoute: +minRoute.toFixed(3), minWalk: +minWalk.toFixed(3), clear: QUAY_WALK_CLEAR, stats: civ.stats,
      depths, incomplete: incomplete.length };
  });
  t.log(`m15 quays: ${r.moving}/${r.ground} ground walkers moving, nearest route point ${r.minRoute} m inside the parapet face, nearest walker ${r.minWalk} m; stats ${JSON.stringify(r.stats)}`);
  t.ok(r.bad.route.length === 0, `walker routes cross the quay parapet: ${r.bad.route.join('; ')}`);
  t.ok(r.bad.walk.length === 0, `walkers touch the quay parapet: ${r.bad.walk.join('; ')}`);
  t.ok(r.bad.statics.length === 0, `street furniture on the quay parapet / over the water: ${r.bad.statics.join('; ')}`);
  t.ok(r.bad.anglers.length === 0, `anglers in the quay parapet: ${r.bad.anglers.join('; ')}`);
  t.ok(!r.incomplete, `${r.incomplete} uncoloured quay surfaces`);
  t.ok(!r.depths.length, `missing or duplicated bank surfaces: ${JSON.stringify(r.depths)}`);
  t.ok(r.moving >= r.ground * 0.9, `most ground walkers still walk (${r.moving}/${r.ground})`);
}
