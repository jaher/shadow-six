/** Load the painted siding and exercise both legs of the berth alarm.
 * Check the live draw, including the UVs used to read the footprint field. */
export default async function winterRail(page,t) {
  const result = await page.evaluate(async () => {
    const g = window.__game, G = g.game;
    G.stop();
    await g.loadMission('e06');
    g.start();
    await G.world.terrain.ready;
    const W = G.world, scene = W.scene;
    const loco = scene.getObjectByName('e06:skin:shunter');
    const wagon = scene.getObjectByName('e06:skin:wag_n');
    const s = W.byId('shunter'), w = W.byId('wag_n');
    const tread = new Set();
    // The quay already has a level bed. Only M04/M07 need to displace
    // their snow lattice towards the low sleepers (winter-rail-grade).
    let winter = false, level = true;
    scene.traverse(o => {
      const m = o.material;
      if (m?.defines?.WINTER_SURFACE) {
        winter = true;
        if (m.defines.RAIL_VERGE || o.geometry.attributes.verge) level = false;
      }
      if (m?.name?.startsWith('track:bed:') || m?.name?.startsWith('track:wood:')) tread.add(m);
    });
    const trail = G.world.terrain.terrain.trails.rtDef?.texture;
    const contact = trail && Array.from(tread).every(m => {
      const sh = { uniforms:{}, fragmentShader:'', vertexShader:'' };
      m.onBeforeCompile(sh,G.renderer.renderer);
      const u = sh.uniforms;
      return u.railHistory.value === trail
        && Math.abs(u.railScale.value.x*W.grid.width-1)<1e-6
        && Math.abs(u.railScale.value.y*W.grid.depth-1)<1e-6;
    });
    const wheel = model => model.wheels.instanceMatrix.array[6];
    const frame = () => G.render(1/30,1);
    frame();
    const hanging = wagon.drawbar.rotation.x < -1;
    const parked = wheel(wagon), ready = wheel(loco), ride = s.z, hold = w.z;
    W.alarm.raise('z_berth','seen',168,90);
    for (let i=0;i<630;i++) G.step(1/60);
    frame();
    const first = [wheel(loco),wheel(wagon),s.z,w.z];
    for (let i=0;i<108;i++) G.step(1/60);
    frame();
    const coupled = hanging && Math.abs(wagon.drawbar.rotation.x)<1e-4
      && w.z>hold && s.z>first[2] && wheel(wagon)!==parked;
    const { Vector3 } = await import('three');
    const eye = wagon.drawbar.localToWorld(new Vector3(0,0,-.88));
    const hook = loco.localToWorld(new Vector3(0,1,3.8));
    const latched = eye.distanceTo(hook)<.015;
    const drive = Math.abs(loco.rods.position.z-.15*wheel(loco))<1e-6;
    const aligned = [loco,wagon].every(m => Math.abs(m.parent.position.y + m.position.y) < 1e-6);
    return {winter, level, tracks:tread.size>=2, contact, turned:first[0]!==ready && first[2]<ride,
      held:first[1]===parked && first[3]===hold, coupled, latched, drive, aligned};
  });
  for (const [key, ok] of Object.entries(result)) t.ok(ok,'E06 winter rail '+key);
}
