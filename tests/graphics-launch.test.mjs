/** The real boot entry must be usable before Three, even when both GPU requests fail. */
export default async function graphicsLaunch(page, t) {
  await page.setViewportSize({ width: 751, height: 330 });
  await page.addInitScript(() => {
    const create = HTMLCanvasElement.prototype.getContext;
    window.testSurface = { allow: false, attempts: [], opened: new Set() };
    HTMLCanvasElement.prototype.getContext = function (type, attributes) {
      if (type === 'webgl2') {
        const s = window.testSurface;
        s.attempts.push(attributes?.powerPreference);
        if (!s.allow) return null;
        s.opened.add(this);
      }
      return create.apply(this, arguments);
    };
    Object.defineProperty(navigator, 'gpu', { value: { requestAdapter: async () => null } });
  });
  const url = new URL(page.url());
  url.hash = 'graphics';
  url.searchParams.set('preset', 'medium');
  await page.goto(url.href);
  const form = page.locator('.graphics-setup');
  await form.waitFor({ state: 'visible' });
  t.equal(await page.evaluate(() => window.testSurface.attempts.length), 0, 'no probe context on entry');
  t.equal(await form.locator('[name=quality]').inputValue(), 'medium', 'URL quality shown');
  await form.locator('button').click();
  await form.locator('.graphics-warning').waitFor();
  t.equal(await page.evaluate(() => window.testSurface.attempts.join(',')), 'high-performance,default', 'system retry');
  t.equal(await page.locator('#view canvas').count(), 0, 'no partial game');
  t(await form.evaluate(e => e.scrollWidth <= e.clientWidth && e.scrollHeight <= e.clientHeight), 'controls fit the cover display');
  await form.locator('[name=renderer]').selectOption('webgl2');
  await form.locator('[name=quality]').selectOption('low');
  await page.evaluate(() => { window.testSurface.allow = true; });
  await form.locator('button').click();
  await page.waitForFunction(() => document.body.dataset.ready === '1');
  const state = await page.evaluate(() => {
    const g = window.shadowSix;
    return {
      quality: g.renderer.presetName,
      stencil: g.renderer.renderer.getContext().getContextAttributes().stencil,
      surface: window.testSurface.opened.has(g.renderer.domElement),
      opened: window.testSurface.opened.size,
    };
  });
  t.equal(state.quality, 'low', 'retry overrides preset for this launch');
  t.equal(state.opened, 1, 'one WebGL context');
  t(state.stencil && state.surface, 'the same canvas carries the split-screen stencil buffer');
  t.equal(await form.count(), 0, 'panel removed on success');
  t.equal(await page.locator('#view canvas').count(), 1, 'one game canvas');
}
