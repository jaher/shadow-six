/** Front end only. Open the live cards and hit-test at layout edges, including
 * the gap between the touch hints. No campaign state is written. */
export const timeout = 150_000;

export default async function frontRoom(page, t) {
  await page.evaluate(async () => {
    const h = window.__game.game.hud;
    h.boot.hide();
    h.screens.openMain();
    await document.fonts.ready;
  });
  await page.waitForFunction(() => window.__game.game.hud.backdrop.ready);
  const active = (id) => page.waitForFunction((name) => window.__game.game.hud.kit.card?.dataset.card === name, id, { timeout: 6000 });
  await page.keyboard.press('m');
  await active('missionselect');
  await page.keyboard.press('Escape');
  await active('main');

  for (const [width, height, touch] of [[1440, 900, false], [884, 734, true], [344, 882, true], [568, 320, true], [320, 568, true]]) {
    await page.setViewportSize({ width, height });
    await page.evaluate((touch) => {
      document.querySelector('.rot-ok')?.click();
      document.documentElement.classList.toggle('mk-touch', touch);
      const h = window.__game.game.hud;
      h.kit._setDevice(touch ? 'touch' : 'kb');
      h.screens.openMain();
      h.kit.focus(1); // the unavailable Save row has an explanation above Mission Select
    }, touch);
    await page.waitForTimeout(510);
    const misses = await page.evaluate(() => {
      const card = window.__game.game.hud.kit.card, errors = [];
      const boxes = [];
      for (const e of card.querySelectorAll('.mk-row, .mk-hint, .mk-note, .mk-front-brand, .mk-title span, .mk-route, .mk-lastop')) {
        const r = e.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        const tag = e.textContent.trim();
        if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) errors.push('clipped ' + tag);
        if (e.tagName === 'BUTTON') {
          if (!e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))) errors.push('blocked ' + tag);
          if (document.documentElement.classList.contains('mk-touch') && r.height < 43.9) errors.push('short ' + tag);
        }
        for (const [text, b] of boxes) {
          if (Math.min(r.bottom, b.bottom) - Math.max(r.y, b.y) > 1 && Math.min(r.right, b.right) - Math.max(r.x, b.x) > 1)
            errors.push(tag + ' over ' + text);
        }
        boxes.push([tag, r]);
      }
      return errors.join(', ');
    });
    t.equal(misses, '', `${width}×${height} controls clear${misses && ' — ' + misses}`);
    if (!touch) {
      await page.locator('.mk-card:not(.leaving) [data-id="options"]').hover();
      t.equal(await page.evaluate(() => window.__game.game.hud.kit.card.querySelector('.mk-row.focus')?.dataset.id), 'options', 'moving the mouse refocuses a row');
    }
    await page.locator('.mk-card:not(.leaving) .mk-route').click();
    await active('missionselect');
    await page.keyboard.press('Escape');
    await active('main');
    await page.evaluate(() => window.__game.game.hud.menus.showOptions());
    await active('options');
    await page.waitForTimeout(350);
    await page.locator('.mk-card:not(.leaving) [data-id="volMaster"] .mk-label').click();
    await active('opt-SOUND');
    const help = await page.evaluate(() => {
      const card = window.__game.game.hud.kit.card;
      const list = card.querySelector('.mk-list').getBoundingClientRect();
      const info = card.querySelector('.mk-detail').getBoundingClientRect();
      return list.right <= info.left || list.bottom <= info.top;
    });
    t(help, `${width}×${height} sound descriptions clear of the volume sliders`);
    await page.keyboard.press('Escape');
    await active('options');
    await page.keyboard.press('End');
    const exit = await page.evaluate(() => {
      const k = window.__game.game.hud.kit;
      const b = k.top.els[k.top.focus], box = b.getBoundingClientRect();
      return b.querySelector('.mk-label').textContent === 'EXIT' &&
        b.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    });
    t(exit, `${width}×${height} scroll reaches Exit`);
    await page.keyboard.press('Escape');
    await active('main');
  }
}
