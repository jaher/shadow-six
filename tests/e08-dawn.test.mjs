/**
 * LIGHTS OUT e08 "Lights Out": the dawn in the running game (art/e08-dawn.js; docs/expansion/e08.md §16). Review r4:
 * the old dawn darkened the map as the first-light clock ran down (the same views 15-23 % darker at t = 1450 s). Three
 * of the verifier's game-camera views — the flak point and the signal tower on the bluff, the S-boat at the quay —
 * drawn at the clock's start and at t = 1450 s on Hard (f ≈ 0.95): at first light each frame is lighter (mean luma
 * +20 % at least) and greyer (lower mean saturation, a smaller blue excess) than at 03:10. The clock at 1450 s is the
 * world's clock object standing at 50 s left (stepping the world there takes minutes; the clock → dawn mapping itself is
 * unit-tested, tests/unit/e08-dawn.test.mjs), held for a dozen frames so the grade's re-bake lands.
 */
export const timeout = 300_000;

const VIEWS = [['flak', 24, 80, 8, 2], ['tower', 56, 66, 8, 2], ['sboat', 92, 104, 1, 2]];

function measure(page, views) {
  return page.evaluate((views) => {
    const g = window.__game, G = g.game, C = G.cameraController, cam = C.camera, cv = G.renderer.domElement;
    const sw = 320, sh = Math.max(16, Math.round(320 * cv.height / cv.width));
    const c2 = document.createElement('canvas'); c2.width = sw; c2.height = sh;
    const ctx = c2.getContext('2d', { willReadFrequently: true });
    const out = {};
    for (const [name, x, z, y, zoom] of views) {
      C.setYaw(15); C.setZoom(zoom, true);
      // (the look-at pulled along the view so the point at height y sits in the middle of the frame)
      const v = cam.getWorldDirection(new (cam.position.constructor)());
      const hz = Math.hypot(v.x, v.z), off = y * hz / -v.y;
      C.centerOn(x + (v.x / hz) * off, z + (v.z / hz) * off, 0);
      for (let k = 0; k < 3; k++) g.render();
      ctx.drawImage(cv, 0, 0, sw, sh);
      const px = ctx.getImageData(0, 0, sw, sh).data;
      let r = 0, gg = 0, b = 0, s = 0;
      const n = px.length / 4;
      for (let k = 0; k < px.length; k += 4) {
        const R = px[k], Gc = px[k + 1], B = px[k + 2], mx = Math.max(R, Gc, B), mn = Math.min(R, Gc, B);
        r += R; gg += Gc; b += B; s += mx > 0 ? (mx - mn) / mx : 0;
      }
      r /= n; gg /= n; b /= n;
      out[name] = { r, g: gg, b, luma: 0.2126 * r + 0.7152 * gg + 0.0722 * b, sat: s / n };
    }
    return out;
  }, views);
}

export default async function e08Dawn(page, t) {
  const info = await page.evaluate(async () => {
    const g = window.__game;
    g.game.difficulty = 'hard';
    await g.loadMission('e08');
    g.start();
    for (let k = 0; k < 20; k++) g.step();
    const w = g.game.world, T = w.missionTimer, R = g.game.renderer;
    const glow = w.scene.getObjectByName('e08:first-light');
    return { T: T?.t ?? null, rem: T?.remaining ?? null, art: !!w._e08Art?.dawn, lut: R.lut?.id ?? null,
      sunI: R.sun.intensity, hemiI: R.hemi.intensity, env: R.scene.environmentIntensity, glowI: glow ? glow.intensity : null };
  });
  t.equal(info.T, 1500, 'Hard: the first-light clock runs 1500 s');
  t(info.art, 'the mission art carries its dawn');
  t.equal(info.lut, 'night', 'at 03:10 the night grade');
  t(info.glowI < 1e-4, `at 03:10 no first light over the far shore yet (${info.glowI})`); // (a third of a second into the clock)
  const night = await measure(page, VIEWS);
  const dawnState = await page.evaluate(() => {
    const g = window.__game, w = g.game.world;
    w.missionTimer = { label: 'FIRST LIGHT', t: 1500, remaining: 50, done: false };
    for (let k = 0; k < 12; k++) g.step(); // (four ticks of the grade's re-bake and some)
    const R = g.game.renderer, glow = w.scene.getObjectByName('e08:first-light');
    const d = glow.position.clone().sub(glow.target.position).normalize();
    return { lut: R.lut?.id ?? null, sunI: R.sun.intensity, hemiI: R.hemi.intensity, env: R.scene.environmentIntensity,
      glowI: glow.intensity, az: ((Math.atan2(d.x, -d.z) * 180 / Math.PI) + 360) % 360, el: Math.asin(d.y) * 180 / Math.PI };
  });
  t.equal(dawnState.lut, 'e08-dawn', 'at first light the dawn grade (night → temperate)');
  t(dawnState.sunI > info.sunI && dawnState.hemiI > info.hemiI && dawnState.env > info.env,
    `every light up at first light (key ${info.sunI.toFixed(2)} → ${dawnState.sunI.toFixed(2)}, sky ${info.hemiI.toFixed(2)} → ${dawnState.hemiI.toFixed(2)}, image ${info.env.toFixed(2)} → ${dawnState.env.toFixed(2)})`);
  t(dawnState.glowI > 0.9 && dawnState.az > 45 && dawnState.az < 90 && dawnState.el > 5 && dawnState.el < 20,
    `first light up in the low east-north-east (${dawnState.glowI.toFixed(2)} at azimuth ${dawnState.az.toFixed(0)}°, ${dawnState.el.toFixed(0)}° up)`);
  const dawn = await measure(page, VIEWS);
  for (const [name] of VIEWS) {
    const a = night[name], d = dawn[name];
    t.log(`${name}: 03:10 ${a.r.toFixed(1)}/${a.g.toFixed(1)}/${a.b.toFixed(1)} luma ${a.luma.toFixed(1)} sat ${a.sat.toFixed(3)} → t 1450 ${d.r.toFixed(1)}/${d.g.toFixed(1)}/${d.b.toFixed(1)} luma ${d.luma.toFixed(1)} sat ${d.sat.toFixed(3)}`);
    t(d.luma > 1.2 * a.luma, `${name}: lighter at first light (luma ${a.luma.toFixed(1)} → ${d.luma.toFixed(1)}, ×${(d.luma / a.luma).toFixed(2)})`);
    t(d.sat < a.sat, `${name}: greyer at first light (saturation ${a.sat.toFixed(3)} → ${d.sat.toFixed(3)})`);
    t(d.b - d.r < a.b - a.r, `${name}: less blue at first light (B−R ${(a.b - a.r).toFixed(1)} → ${(d.b - d.r).toFixed(1)})`);
  }
}
