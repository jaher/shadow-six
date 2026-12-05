/**
 * Feet vs the drawn craters (faces audit, terrain lane fix round 1). The crater kit (art/kit-terrain.js buildCraterKit)
 * draws a heightfield laid on the terrain; the ground the units stand on is the terrain handle's groundY with the same
 * profile added (art/crater-shape.js craterReliefField). Over every crater of every mission that has one (M6, M10, M11,
 * M19), on a polar grid of walkable points over the drawn sheet (its body and fading skirt), the drawn surface (ray-cast
 * on the sheet) against:
 *   - world.groundY (+ grid elevation): what Entity.syncTransform stands a man's feet on,
 *   - world.lyingY (+ grid elevation): what a man lying down / a corpse is laid on (art/corpse-ground.js),
 * |difference| p95 ≤ 0.06 m and max ≤ 0.15 m per crater. Before the fix the feet rode the old invisible lathe bowl at the
 * structure's y = 0: up to 0.41 m over the drawn crater or 0.38 m buried in its lip. Points within a stride of another
 * structure's drawn surface (M10 crater_1's plane wreck: its wings are a step the feet ring climbs) are left out and
 * counted; each crater keeps hundreds of points.
 */
export const timeout = 600_000;

const MISSIONS = ['m06', 'm10', 'm11', 'm19'];

export default async (page, t) => {
  for (const mid of MISSIONS) {
    const res = await page.evaluate(async (m) => {
      const THREE = await import('three');
      const g = window.__game, G = g.game;
      await g.loadMission(m); g.start();
      await G.mapHandle?.ready;
      for (let i = 0; i < 5; i++) g.step();
      const w = G.world, grid = w.grid, rc = new THREE.Raycaster(), down = new THREE.Vector3(0, -1, 0), o = new THREE.Vector3();
      const out = [];
      for (const [id, s] of w.structures) {
        if (s.def?.type !== 'crater') continue;
        const root = s.object3d; root.updateMatrixWorld(true);
        const sheet = [];
        root.traverse((q) => {
          if (!q.isMesh) return;
          if (q.geometry?.userData?.craterSheet) {
            const geo = q.geometry.clone(); geo.setDrawRange(0, q.geometry.userData.craterSheet * 3);
            const mm = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })); mm.matrixAutoUpdate = false; mm.matrixWorld.copy(q.matrixWorld); sheet.push(mm);
          } else if (q.name === 'kit:crater_skirt') sheet.push(q);
        });
        const d = s.def, r = d.r ?? 3, cx = d.x, cz = d.z, R = (w.terrain?.craterRelief?.circles || []).find((c) => c.x === cx && c.z === cz)?.R ?? r * 1.8;
        // the other structures' meshes near this crater (their drawn surfaces: a step the feet ring climbs)
        const others = [], box = new THREE.Box3(), cb = new THREE.Box3(new THREE.Vector3(cx - R - 1, -50, cz - R - 1), new THREE.Vector3(cx + R + 1, 50, cz + R + 1));
        for (const [oid, os] of w.structures) {
          if (oid === id || !os.object3d) continue;
          os.object3d.traverse((q) => { if (q.isMesh && q.visible !== false && !q.isInstancedMesh) { box.setFromObject(q); if (box.intersectsBox(cb)) others.push(q); } });
        }
        const hitY = (list, x, z) => { o.set(x, 60, z); rc.set(o, down); const h = rc.intersectObjects(list, false)[0]; return h ? h.point.y : null; };
        const fd = [], ld = [];
        let skipped = 0, n = 0, worstF = null, worstL = null;
        for (let k = 0; k < 96; k++) for (let f = 0; f <= R / r; f += 0.04) {
          if (f === 0 && k) continue;
          const a = (k / 96) * Math.PI * 2, x = cx + Math.cos(a) * r * f, z = cz + Math.sin(a) * r * f;
          if (!grid.walkableAt(x, z)) continue;
          const y = hitY(sheet, x, z);
          if (y == null) continue;
          let near = false;
          if (others.length) {
            for (let q = 0; q <= 8 && !near; q++) {
              const qa = (q / 8) * Math.PI * 2, rr = q ? 0.55 : 0, oy = hitY(others, x + Math.cos(qa) * rr, z + Math.sin(qa) * rr);
              if (oy != null && oy > y - 0.3) near = true;
            }
          }
          if (near) { skipped++; continue; }
          const e = grid.elevAt(x, z) || 0, feet = w.groundY(x, z) + e, lying = (w.lyingY ? w.lyingY(x, z) : w.groundY(x, z)) + e;
          fd.push(Math.abs(feet - y)); ld.push(Math.abs(lying - y)); n++;
          if (!worstF || Math.abs(feet - y) > worstF[0]) worstF = [Math.abs(feet - y), +x.toFixed(2), +z.toFixed(2)];
          if (!worstL || Math.abs(lying - y) > worstL[0]) worstL = [Math.abs(lying - y), +x.toFixed(2), +z.toFixed(2)];
        }
        const q = (arr, p) => { const s2 = [...arr].sort((u, v) => u - v); return s2.length ? s2[Math.min(s2.length - 1, Math.floor(p * s2.length))] : NaN; };
        out.push({ id, r, n, skipped, feetP95: q(fd, 0.95), feetMax: q(fd, 1), lyingP95: q(ld, 0.95), lyingMax: q(ld, 1), worstF, worstL });
      }
      return out;
    }, mid);
    t(res.length > 0, `${mid}: craters found (${res.length})`);
    for (const c of res) {
      t.log(`${mid} ${c.id} r${c.r}: ${c.n} points (${c.skipped} beside another structure); feet p95 ${c.feetP95.toFixed(3)} max ${c.feetMax.toFixed(3)} at ${JSON.stringify(c.worstF)}; lying p95 ${c.lyingP95.toFixed(3)} max ${c.lyingMax.toFixed(3)}`);
      t(c.n >= 200, `${mid} ${c.id}: ${c.n} walkable points measured over the drawn crater`);
      t(c.feetP95 <= 0.06 && c.feetMax <= 0.15, `${mid} ${c.id}: feet on the drawn crater (p95 ${c.feetP95.toFixed(3)}, max ${c.feetMax.toFixed(3)} m)`);
      t(c.lyingP95 <= 0.06 && c.lyingMax <= 0.15, `${mid} ${c.id}: a man lying down on the drawn crater (p95 ${c.lyingP95.toFixed(3)}, max ${c.lyingMax.toFixed(3)} m)`);
    }
  }
};
