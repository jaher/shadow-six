/** M04's gentle grade must survive the chunker and meet both ends of
 * the trestle. The player still walks on the original gameplay heights. */
export default async function winterRailGrade(page,t) {
  const result = await page.evaluate(async () => {
    const g = window.__game, G = g.game;
    G.stop();
    await g.loadMission('m04');
    g.start();
    const W = G.world;
    await W.terrain.ready;
    const command = W.byId('train');
    let banks = 0, aligned = true, dry = false, cut = false, edge = false;
    W.scene.traverse(o => {
      if (!o.material?.defines?.RAIL_VERGE) return;
      banks++;
      const {verge,position} = o.geometry.attributes;
      aligned &&= verge?.normalized && position.count === verge.count;
      for (let i=0;i<(verge?.count ?? 0);i++) {
        const w = verge.getX(i);
        if (w===1) cut = true;
        else if (w===0) dry = true;
        else if (w>0 && w<1) edge = true;
      }
    });
    G.cameraController.centerOn(123,119);
    G.render(1/30,1);
    for (let i=0;i<1200;i++) G.step(1/60);
    G.render(1/30,1);
    const tick = [W.time,command.x,command.z];
    G.render(1/30,1);
    return {banks:banks>0, aligned, dry, cut, edge, crossing:Math.abs(command.x-123)<2,
      stable:tick[0]===W.time && tick[1]===command.x && tick[2]===command.z};
  });
  for (const [key,ok] of Object.entries(result)) t.ok(ok,'M04 winter rail '+key);
}
