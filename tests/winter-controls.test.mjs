/** Debug select. Winter layers are visual and can be restored in place mid-mission. */
export default async function winterControls(page, t) {
  await page.goto(new URL('?test=1&debug&preset=low', page.url()).href);
  await page.waitForFunction(() => window.__gameReady);
  const checks = await page.evaluate(async () => {
    const g = window.__game;
    const { SNOW_LAYERS, snowControls } = await import('/src/engine/snow-layers.js');
    await g.loadMission('m03');
    g.start();
    const G = g.game;
    await G.world.terrain.ready;
    const ground = G.world.terrain.terrain;
    const panel = G.debug.mode;
    panel.open();
    const group = document.querySelector('#dbg-select details.dbg-snow');
    group.querySelector('summary').click();
    const buttons = [...group.querySelectorAll('button[data-snow]')];
    const snow = G.world.scene.getObjectByName('snowfall');
    const shaders = () => G.renderer.renderer.info.programs.length;
    g.render();
    const start = G.world.time, n = shaders();
    const match = v => buttons.every(b =>
      b.getAttribute('aria-pressed') === String(!!v) && snowControls[b.dataset.snow].value === v);
    const on = match(1);
    for (const b of buttons) b.click();
    const off = match(0) && snow.material.uniforms.snowFall.value === 0;
    const tr = ground.trails;
    const clock = tr.time, fill = tr.fadeAcc;
    ground.update(.125, G.cameraRig.active.camera);
    const frozen = tr.time > clock && tr.fadeAcc === fill;
    g.render();
    panel.close();
    panel.open();
    for (const b of document.querySelectorAll('#dbg-select button[data-snow]')) {
      if (b.getAttribute('aria-pressed') === 'false') b.click();
    }
    panel.close();
    g.render();
    const restored = Object.values(snowControls).every(u => u.value === 1);
    return {
      keys: new Set(buttons.map(b => b.dataset.snow)).size === Object.keys(SNOW_LAYERS).length,
      on, off, frozen, restored, stopped: start === G.world.time, stable: n === shaders(),
    };
  });
  for (const [key, ok] of Object.entries(checks)) t.ok(ok, 'winter layers ' + key);
}
