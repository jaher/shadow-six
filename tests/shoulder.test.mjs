/** Exercise the real canvas handlers. Drive frames explicitly for slow software WebGL. */
export const timeout = 540_000;

export default async function shoulder(page, t) {
  await page.setViewportSize({ width: 840, height: 550 });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  const touch = (type, ...xs) => cdp.send('Input.dispatchTouchEvent', {
    type, touchPoints: xs.map((x, id) => ({ x, y: 260, id })),
  });
  const pinch = async (from, to) => {
    await touch('touchStart', 420 - from);
    await touch('touchStart', 420 - from, 420 + from);
    for (let i = 1; i <= 4; i++) {
      const d = from + (to - from) * i / 4;
      await touch('touchMove', 420 - d, 420 + d);
    }
    await touch('touchEnd');
  };
  const before = await page.evaluate(async () => {
    const api = window.__game, g = api.game;
    g.stop();
    api.setPreset('medium');
    await api.loadMission('m01');
    api.start();
    g.cameraController.setZoom(2);
    g.render(.6);
    return [g.renderer.scene.fog.near, g.renderer.scene.fog.far];
  });
  const state = () => page.evaluate(() => {
    const g = window.__game.game;
    g.render(.6);
    const { camera, horizon, scene } = g.renderer;
    const u = g.input.selection[0];
    return { yaw: g.cameraController.shoulder?.yaw, eye: g.cameraController.shoulder?.eye, sky: horizon.visible,
      perspective: camera.isPerspectiveCamera, x: u.x, z: u.z, fog: [scene.fog.near, scene.fog.far] };
  });
  await pinch(70, 120);
  const inside = await state();
  t(inside.sky && inside.perspective, 'spread enters perspective');
  t(inside.fog[1] < before[1], 'fog follows the shorter lens distance');
  const idle = await page.evaluate(() => {
    const api = window.__game, g = api.game, u = g.input.selection[0];
    const { mixer, bones } = u.model.real.inner;
    const start = mixer.time;
    api.advance(.05);
    const head = bones.Head.matrixWorld.clone();
    for (const dt of [.1,.02,.09,.033]) g.render(dt);
    return { elapsed: mixer.time - start, same: head.equals(bones.Head.matrixWorld) };
  });
  t(idle.same && Math.abs(idle.elapsed - .05) < 1e-6, 'capture repaints hold the pose at the same simulation time');
  await touch('touchStart', 400);
  await touch('touchMove', 440);
  await touch('touchMove', 480);
  await touch('touchEnd');
  t(Math.abs((await state()).yaw - inside.yaw) > .1, 'one finger orbits');
  await page.keyboard.down('w');
  const error = await page.evaluate(() => {
    const api = window.__game, g = api.game;
    api.advance(.8);
    api.step();
    g.render(1/90, .25);
    const f = g.cameraController.shoulder, p = f.unit.object3d.position;
    // Dotting with the view direction cancels the lateral offset.
    return Math.abs((f.focus.x-p.x)*Math.sin(f.yaw) + (f.focus.z-p.z)*Math.cos(f.yaw));
  });
  t(error < 1e-6, 'focus follows the interpolated model between ticks');
  await page.keyboard.up('w');
  const moved = await state();
  t(Math.hypot(moved.x - inside.x, moved.z - inside.z) > .4, 'W moves the commando');
  await pinch(70, 120);
  const first = await state();
  t(first.perspective && first.eye === 1, 'second spread reaches the eyes');
  const grip = await page.evaluate(async () => {
    const g = window.__game.game, arm = g.cameraController.shoulder;
    const field = g.eyeCarry;
    await Promise.all([...field.parts.values()].map(p=>p.loading));
    g.render(.24);
    return {
      held:arm.held, up:arm.raise, error:g.renderer.renderer.getContext().getError(),
      own:g.input.selection[0]===arm.unit,
      geometry:field.hands?.geometry?.attributes?.position.count
    };
  });
  t(grip.own && grip.held && grip.up === 1 && grip.geometry > 2000 && !grip.error, 'the selected unit has a rendered hand pose');
  await page.keyboard.down('ArrowDown');
  await page.evaluate(() => window.__game.advance(.50));
  await page.keyboard.up('ArrowDown');
  const back = await state();
  t(back.eye === 1 && Math.hypot(back.x-first.x,back.z-first.z)>.2, 'arrows move in first person');
  await pinch(110, 80);
  const reverse = await state();
  t(reverse.perspective && reverse.eye === 0, 'one pinch returns to the shoulder');
  await pinch(110, 80);
  const outside = await state();
  t(!outside.sky && !outside.perspective, 'pinch returns to tactical');
  t(outside.fog.every((n, i) => n === before[i]), 'tactical fog restored');

  const high = await page.evaluate(() => {
    const api = window.__game, g = api.game, v = g.cameraController;
    api.setPreset('high');
    v.setZoom(2);
    const r = g.renderer, ao = r.passes.ao;
    const depth = ao.normalRenderTarget.depthTexture;
    const tactical = [r.sun.shadow.radius, r.sun.shadow.bias];
    v.zoomStep(1);
    g.render(.6);
    const direct = ao.enabled && !ao.needsSwap && ao.depthTexture !== depth &&
      r.sun.shadow.radius < tactical[0] && r.sun.shadow.bias > tactical[1];
    v.zoomStep(-1);
    g.render(.6);
    return {
      direct, error: r.renderer.getContext().getError(),
      restored: ao.needsSwap && ao.depthTexture === depth &&
        r.sun.shadow.radius === tactical[0] && r.sun.shadow.bias === tactical[1],
    };
  });
  t(high.direct && high.restored && !high.error, 'High contact shading changes projection and restores the tactical passes');
}
