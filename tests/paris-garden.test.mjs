/** The market is built after the park. A missing handoff can otherwise leave a
 * playable scene with either the entire park or the florist silently missing. */
export const timeout = 540_000;

export default async function parisGarden(page, t) {
  const report = await page.evaluate(async () => {
    const api = window.__game, game = api.game;
    game.stop();
    api.setPreset('low');
    await api.loadMission('m21');
    await game.mapHandle.ready;
    api.start();
    game.advance(.1);
    const w = game.world, v = game.cameraController;
    const groups = (root, material) => {
      const result = [];
      root.traverse(o => {
        if (o.isInstancedMesh && o.material?.name === material) result.push(o);
      });
      return result;
    };
    const stalls = groups(w._m21LivingCity, 'paris:bouquet');
    const beds = groups(w._m21GroundDressing, 'paris:bouquet');
    const leaves = groups(w._m21GroundDressing, 'paris:shoots');
    // The walkable border between two Champ de Mars parterres.
    const x = 123.397, z = 209.779;
    const u = w.commandos.find(c => c.role === 'greenberet');
    game.input.select([u]);
    u.y = w.grid.surfaceY(x, z);
    u.setPosition(x, z, Math.atan2(213.67 - z, 118.52 - x));
    v.setYaw(135);
    v.setZoom(2);
    v.centerOn(x, z);
    const counts = [];
    for (const step of [0, 1, -1]) {
      if (step) v.zoomStep(step);
      game.render(.6, 1);
      counts.push(leaves.filter(o => o.visible).length);
    }
    return {
      walkable: w.grid.walkableAt(x, z), stalls: stalls.length, beds: beds.length,
      batches: leaves.length, counts,
      shared: stalls.every(o => o.geometry === beds[0]?.geometry && o.material === beds[0]?.material),
    };
  });
  t(report.walkable, 'park camera is on open ground');
  t(report.stalls === 9 && report.beds > 0 && report.shared, 'all market bouquets share the park flower buffers');
  const [before, near, after] = report.counts;
  t(near > 0 && near < report.batches, 'only nearby hedges draw individual shoots');
  t(before === 0 && after === 0, 'no outer shoots are submitted in either tactical frame');
}
