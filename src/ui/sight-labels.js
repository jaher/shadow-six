/** Client-space label layout for the live sight. The world and reticle never move to make room for text. */
const pad = 4;

/** Read the visible pane and HUD together before the cursor writes to the DOM.
 * The notebook animates, the bag changes sides, and touch has independent HUD scales. */
export function sightArea(hud, width = innerWidth, height = innerHeight) {
  const v = hud.game.cameraController, o = v._origin();
  const left = Math.max(0, o.left) + pad, right = Math.min(width, o.left + v.width) - pad;
  const top = Math.max(0, o.top, hud.topbar.root.getBoundingClientRect().bottom) + pad;
  const bottom = Math.min(height, o.top + v.height) - pad;
  const busy = [], touch = hud.touch;
  for (const el of [hud.messages.line, hud.right, hud.notebook.root, hud.bottom, hud.knapsack.transport,
    touch?.menu, touch?.cancel, touch?.rotL, touch?.rotR]) {
    if (!el || el.hidden) continue;
    // Messages.update dismisses the camera hint in this same frame, after these reads.
    if (el === hud.messages.line && el.dataset?.kind === 'camera-hint') continue;
    const b = el.getBoundingClientRect();
    if (b.right > left && b.left < right && b.bottom > top && b.top < bottom && b.width && b.height) busy.push(b);
  }
  return { left, right, top, bottom, busy };
}

/** The measured outside of the knurl is within 1.48 clear radii.
 * Preserve the familiar range above and name at right when there's room.
 * The range gets first choice and becomes an obstacle to the name. */
export function sightLabel(area, aim, radius, w, h, name = false) {
  const { left, right, top, bottom } = area;
  const busy = name && area.range ? [...area.busy, area.range] : area.busy;
  if (!w || !h || right-left < w || bottom-top < h) return null;
  const { x, y } = aim, edge = 1.48*radius + pad, gap = Math.max(edge, radius*(name ? 1.56 : 1.54));
  function fit(a, b) {
    const l = Math.max(left, Math.min(right-w, a)), t = Math.max(top, Math.min(bottom-h, b));
    const r = l+w, d = t+h;
    if (Math.max(l-x, x-r, 0)**2 + Math.max(t-y, y-d, 0)**2 < edge**2 - 1e-6) return null;
    for (const z of busy) {
      if (l < z.right+pad && r > z.left-pad && t < z.bottom+pad && d > z.top-pad) return null;
    }
    return { left:l, top:t, right:r, bottom:d };
  }
  const above = () => fit(x-w/2,y-gap-h) || fit(x-w/2,y-edge-h);
  const sides = () => fit(x+gap,y-h/2) || fit(x-gap-w,y-h/2);
  const direct = (name ? sides() || above() : above() || sides()) || fit(x-w/2,y+gap);
  if (direct) return direct;
  // Tight split views. Search free corners at pane and obstacle edges, closest first by distance.
  const xs = [x-w/2,left,right-w], ys = [y-h/2,top,bottom-h];
  for (const z of busy) {
    xs.push(z.left-w-pad,z.right+pad);
    ys.push(z.top-h-pad,z.bottom+pad);
  }
  let best = null, score = Infinity;
  for (const l of xs) for (const t of ys) {
    const p = fit(l,t);
    if (!p) continue;
    const dist = (p.left+w/2-x)**2 + (p.top+h/2-y)**2;
    if (dist < score) { best = p; score = dist; }
  }
  return best;
}
