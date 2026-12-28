/** Drive the canvas and keyboard, with fixed simulation ticks between inputs. */
export const timeout = 300_000;

export default async function keyWalk(page, t) {
  await page.evaluate(async () => {
    const api = window.__game, g = api.game;
    g.stop();
    await api.loadMission('m01');
    api.start();
    g.renderer.domElement.focus();
    g.cameraRig.setYaw(0);
    const u = g.input.selection[0], v = g.cameraController;
    v.setZoom(2);
    v.centerOn(u.x, u.z);
    g.render(.6);
  });
  const step = n => page.evaluate(n => {
    const g = window.__game.game, u = g.input.selection[0], v = g.cameraController;
    for (let i = 0; i < n; i++) g.step();
    g.render(n/60, 1);
    return { x: u.x, z: u.z, moving: !!u.moveTarget, eye: v.shoulder?.mix, centre: v.target.x };
  }, n);
  const first = await step(2);
  await page.keyboard.down('ArrowUp');
  const walked = await step(24);
  t(walked.z < first.z - .45, 'tactical arrows walk the selected commando');
  t.near(walked.centre, first.centre, .005, 'no camera pan during an arrow order');
  await page.keyboard.up('ArrowUp');
  t(!(await step(2)).moving, 'release cancels the short step');
  await page.keyboard.press('NumpadAdd');
  t.equal((await step(36)).eye, 1, 'zoom enters the shoulder view');
  await page.keyboard.down('ArrowUp');
  const forward = await step(26);
  t(forward.z < walked.z - .5, 'Up walks forward in the shoulder view');
  await page.keyboard.down('ArrowRight');
  const diag = await step(19);
  t(diag.x > forward.x + .25 && diag.z < forward.z - .25, 'two arrows walk diagonally');
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  const stopped = await step(2);
  t(!stopped.moving, 'loss of focus stops the step');
  await page.keyboard.up('ArrowRight');
  await page.keyboard.up('ArrowUp');
  await page.keyboard.press('NumpadSubtract');
  t(!(await step(36)).eye, 'return to the tactical camera');
  const target = await page.evaluate(() => {
    const g = window.__game.game, u = g.input.selection[0];
    return g.cameraController.worldToScreen(u.x + 1.6, u.y, u.z);
  });
  await page.keyboard.down('ArrowUp');
  await step(5);
  await page.mouse.click(target.x, target.y);
  await step(8);
  await page.keyboard.up('ArrowUp');
  const click = await step(28);
  t(click.x > stopped.x + .6, 'a real click takes over and outlives keyup');
}
