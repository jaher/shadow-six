/**
 * Back-face / see-through detector (tools/art/faces-page.mjs, CLI tools/art/faces.mjs) on a tiny synthetic scene at the
 * game camera (orthographic, pitch 40, zoom 2), from the default yaw and from behind (yaw 200). User: "check there are
 * no missing surfaces or we see triangles from the back and see through objects".
 *   flagged:      an open box (top missing: its inner faces are back faces) and a quad with inverted winding;
 *   not flagged:  a correct closed box, a DoubleSide leaf card turned away (counted as allowed), and a two-sided sheet
 *                 built from two coincident opposite single-sided quads (the polygon offset keeps the back one behind).
 * The see-through pass must agree (the back faces drawn change what the player sees: visible share ~1), and the
 * ray-cast description must find a triangle facing away from the camera.
 */
export const timeout = 120_000;

export default async (page, t) => {
  for (const yaw of [15, 200]) {
    const r = await page.evaluate(async (yaw) => {
      const F = await import('/tools/art/faces-page.mjs');
      return F.synthetic(window.__game.game.renderer.renderer, { yaw });
    }, yaw);
    const p = r.per;
    t.log(`yaw ${yaw}: ${JSON.stringify(p)}; faults ${JSON.stringify(r.faults.map((f) => [f.name, f.px, f.visible]))}`);
    t((p.open_box?.fault ?? 0) > 2000, `yaw ${yaw}: the open box's inner faces are flagged (${p.open_box?.fault} px)`);
    t((p.open_box?.front ?? 0) > 2000, `yaw ${yaw}: the open box's outer walls stay front faces`);
    t((p.inverted_quad?.fault ?? 0) > 2000 && !p.inverted_quad?.front, `yaw ${yaw}: the inverted quad is all back face (${JSON.stringify(p.inverted_quad)})`);
    t((p.closed_box?.front ?? 0) > 2000 && !p.closed_box?.fault, `yaw ${yaw}: the closed box has no back face seen (${JSON.stringify(p.closed_box)})`);
    t((p.leaf_card?.allowed ?? 0) > 2000 && !p.leaf_card?.fault, `yaw ${yaw}: the DoubleSide leaf card is allowed, not a fault (${JSON.stringify(p.leaf_card)})`);
    t((p.sheet_front?.front ?? 0) > 2000 && !p.sheet_front?.fault && !p.sheet_back?.fault, `yaw ${yaw}: the two-quad sheet shows its front only (${JSON.stringify([p.sheet_front, p.sheet_back])})`);
    t(!p.ground?.fault, `yaw ${yaw}: the ground has no fault`);
    const names = r.faults.map((f) => f.name).sort();
    t.equal(JSON.stringify(names), JSON.stringify(['inverted_quad', 'open_box']), `yaw ${yaw}: exactly the two broken objects form fault clusters`);
    for (const f of r.faults) t(f.visible > 0.9, `yaw ${yaw}: ${f.name}: the see-through pass agrees (visible share ${f.visible})`);
    t(r.voidPx === 0, `yaw ${yaw}: no void (${r.voidPx} px)`);
    for (const [i, d] of r.describe.entries()) t(d && d.facing > 0.3, `yaw ${yaw}: ${r.faults[i].name}: the ray-cast triangle faces away from the camera (${JSON.stringify(d)})`);
  }
};
