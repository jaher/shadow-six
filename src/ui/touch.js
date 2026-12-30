/**
 * Touch / phone support for the menus and full-screen UI (in-mission finger gestures on the map live in
 * input/touch-game.js); adds the in-mission MENU and CANCEL buttons. Detects a touch-first device, keeps `html.mk-touch` in sync with the last pointer type, stops the
 * page itself from pinch / double-tap zooming or showing long-press callouts over the UI, and shows a dismissible
 * "rotate to landscape" hint on very narrow portrait screens (the game stays usable underneath).
 * @module ui/touch
 */

/** A phone / tablet whose primary pointer is a finger (no hover, coarse pointer). */
export function touchFirst(win = globalThis) {
  try {
    const mm = (q) => !!win.matchMedia?.(q).matches;
    if (mm('(hover: none) and (pointer: coarse)')) return true;
    return (win.navigator?.maxTouchPoints || 0) > 0 && !mm('(pointer: fine)');
  } catch {
    return false;
  }
}

/** Is the UI in touch mode right now (html.mk-touch, set by installTouch)? */
export function isTouchUI() {
  return typeof document !== 'undefined' && !!document.documentElement?.classList.contains('mk-touch');
}

/** Prompt wording for "continue" on the title splash. */
export function pressPrompt(touch) {
  return touch ? 'TAP TO CONTINUE' : 'PRESS ANY KEY OR CLICK';
}

/** Is this a very narrow portrait screen (a phone held upright)? */
export function narrowPortrait(w, h) {
  return h > w && w < 600;
}

/** Finger-size HUD (html.mk-touch): CSS px a control should cover (Apple 44 pt / Android 48 dp). */
export const TOUCH_TARGET = 44;

/**
 * HUD scales for a touch screen. The desktop scale `u` shrinks the whole HUD to fit a 600-ref-px top bar into the
 * window width, which leaves finger-hostile 18–30 px controls on a phone held upright. With a finger:
 *   ut = the top bar (portraits + tool icons) and everything placed under it: as large as the bar's real content
 *        (n portraits + the icon row) allows in this width, never above the height-based scale `byH`;
 *   ub = the bag + hand cluster (bottom corner): at least ~1.15–1.2 so every item slot is finger sized.
 * Neither is ever below `u`. @returns {{ut: number, ub: number}}
 */
export function touchHudScales({ u, byH, w, h, men = 3 }) {
  // the bar: 8 + 65 ref px per portrait + the icon row (camera, lamp, eye, gaps: 144 ref px) + posture and ?,
  // which are TOUCH_TARGET px wide on a touch screen (styles/ui.css)
  const ut = Math.max(u, Math.min(byH, (w - 2 * TOUCH_TARGET) / (152 + 65 * Math.max(1, men))));
  const ub = Math.max(ut, Math.min(1.2, h / 340, w / 330));
  const r = (x) => Math.floor(x * 1000) / 1000;
  return { ut: r(ut), ub: r(ub) };
}

const ROTATE_KEY = 'shadowsix.rotate.dismissed';

/**
 * Wire the document for touch. `hud.kit` gets device = 'touch' whenever a finger is used anywhere on the page.
 * @param {object} hud
 * @returns {{menu: HTMLElement, hint: HTMLElement, update: () => void, dispose: () => void}}
 */
export function installTouch(hud) {
  const doc = document, root = doc.documentElement;
  const offs = [];
  const on = (t, type, fn, opt) => { t.addEventListener(type, fn, opt); offs.push(() => t.removeEventListener(type, fn, opt)); };
  const setTouch = (v) => {
    root.classList.toggle('mk-touch', v);
    if (v) hud.kit?._setDevice?.('touch');
  };
  if (touchFirst()) setTouch(true);
  on(window, 'pointerdown', (e) => {
    if (e.pointerType === 'touch' || e.pointerType === 'pen') setTouch(true);
    else if (e.pointerType === 'mouse') root.classList.remove('mk-touch');
  }, { capture: true, passive: true });
  // iOS Safari ignores user-scalable=no: block its pinch gestures on the page (the game view does its own zoom)
  on(doc, 'gesturestart', (e) => e.preventDefault(), { passive: false });
  // two-finger pinch over the menus / HUD must not zoom the page
  on(doc, 'touchmove', (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
  // long-press callouts / the context menu over UI chrome (inputs keep theirs)
  on(doc, 'contextmenu', (e) => {
    if (root.classList.contains('mk-touch') && !/^(INPUT|TEXTAREA)$/.test(e.target?.tagName || '')) e.preventDefault();
  });
  // the rotate hint
  const hint = doc.createElement('div');
  hint.className = 'rot-hint';
  hint.hidden = true;
  hint.setAttribute('role', 'note');
  hint.innerHTML = '<div class="rot-box"><div class="rot-ico" aria-hidden="true"></div><p>SHADOW SIX plays best in <b>landscape</b>.</p>'
    + '<p class="sub">Turn your phone sideways.</p><button type="button" class="rot-ok">CONTINUE IN PORTRAIT</button></div>';
  (hud.root || doc.body).appendChild(hint);
  let dismissed = false;
  try { dismissed = sessionStorage.getItem(ROTATE_KEY) === '1'; } catch { /* private mode */ }
  const update = () => {
    hint.hidden = dismissed || !root.classList.contains('mk-touch') || !narrowPortrait(innerWidth, innerHeight);
  };
  const dismiss = (e) => {
    e?.stopPropagation();
    e?.preventDefault();
    dismissed = true;
    try { sessionStorage.setItem(ROTATE_KEY, '1'); } catch { /* private mode */ }
    update();
  };
  hint.addEventListener('click', dismiss);
  hint.addEventListener('pointerdown', (e) => e.stopPropagation());
  on(window, 'resize', update);
  on(window, 'orientationchange', update);
  on(window, 'pointerdown', () => setTimeout(update, 0), { capture: true, passive: true });
  update();
  // in a mission a finger has no Esc: a MENU button (top-right) opens the in-mission menu (pause / save / load / options)
  const menu = doc.createElement('button');
  menu.type = 'button';
  menu.className = 'touch-menu';
  menu.hidden = true;
  menu.setAttribute('aria-label', 'Menu');
  menu.innerHTML = '<i></i><i></i><i></i><span>MENU</span>';
  menu.addEventListener('click', (e) => {
    e.stopPropagation();
    // what Esc does in a mission (hud.js): the first press skips the escape truck's drive-off (§7.6); otherwise any
    // armed ability / cursor tool is dropped and the in-mission menu opens
    if (hud.game?.skipExtraction?.()) return;
    if (hud.game?.input?.targeting) hud.game.input.cancelTargeting?.();
    if (hud.cursor?.mode) hud.cursor.setMode(null);
    hud.menus?.showEsc?.();
  });
  menu.addEventListener('pointerdown', (e) => e.stopPropagation());
  (hud.root || doc.body).appendChild(menu);
  // no right button on a phone: CANCEL puts the armed item / tool away, or cancels the men's context action
  // (drop the body, stand up from the snow, holster) — exactly a right-click (Input.rightClick)
  const cancel = doc.createElement('button');
  cancel.type = 'button';
  cancel.className = 'touch-cancel';
  cancel.hidden = true;
  cancel.setAttribute('aria-label', 'Cancel');
  cancel.innerHTML = '<b aria-hidden="true">\u2715</b><span>CANCEL</span>';
  cancel.addEventListener('click', (e) => {
    e.stopPropagation();
    if (hud.cursor?.mode) hud.cursor.setMode(null);
    else hud.game?.input?.rightClick?.();
  });
  cancel.addEventListener('pointerdown', (e) => e.stopPropagation());
  (hud.root || doc.body).appendChild(cancel);
  // hold-to-rotate: TURN buttons in the bottom-left stack (above CANCEL). A finger on one never pans or
  // pinches: the buttons are not the canvas and not TouchGame HUD_CHROME, so the gesture classifier never
  // sees the finger; each button eats its own pointer events and only flips the rig's rotate hold state
  // (CameraRig.touchRotate), which turns the view while held and stops on release.
  const mkRot = (side, glyph, label) => {
    const b = doc.createElement('button');
    b.type = 'button';
    b.className = `touch-rot ${side}`;
    b.hidden = true;
    b.setAttribute('aria-label', label);
    b.innerHTML = `<b aria-hidden="true">${glyph}</b><span>TURN</span>`;
    const set = (down) => {
      hud.game?.cameraRig?.touchRotate(side, down);
      b.classList.toggle('on', down);
    };
    b.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); set(true); });
    const off = (e) => { e.stopPropagation(); set(false); };
    b.addEventListener('pointerup', off);
    b.addEventListener('pointercancel', off);
    b.addEventListener('pointerleave', off);
    b.addEventListener('click', (e) => e.stopPropagation());
    (hud.root || doc.body).appendChild(b);
    return b;
  };
  const rotL = mkRot('l', '\u21BA', 'Turn camera left');
  const rotR = mkRot('r', '\u21BB', 'Turn camera right');
  return {
    menu,
    cancel,
    rotL,
    rotR,
    hint,
    /** Per frame (HUD.update): the MENU button only while a mission is on screen with no card over it. */
    update() {
      const g = hud.game;
      const show = root.classList.contains('mk-touch') && !!g?.world && (g.state === 'playing' || g.state === 'paused')
        && !hud.kit?.active && !hud.briefing?.active && !hud.debrief?.active && !hud.boot?.active && !hud.loading?.active;
      if (menu.hidden === show) menu.hidden = !show;
      if (rotL.hidden === show) rotL.hidden = !show;
      if (rotR.hidden === show) rotR.hidden = !show;
      if (!show) { // a card opened / the mission ended mid-hold: never leave the camera turning
        hud.game?.cameraRig?.touchRotate('l', false);
        hud.game?.cameraRig?.touchRotate('r', false);
        rotL.classList.remove('on');
        rotR.classList.remove('on');
      }
      const inp = g?.input;
      const sel = show && inp ? inp.selection : [];
      const tool = !!inp?.targeting || !!inp?.mode || !!hud.cursor?.mode;
      const held = !!inp?.canOrder && sel.some(c => c.puppet);
      const busy = show && !!inp && (tool || held || sel.some(c => c.armed || c.carrying || c.buried));
      if (cancel.hidden === busy) cancel.hidden = !busy;
      // §3.4: with only a buried Green Beret to cancel, the button says what it does: DIG OUT (= right-click, rises)
      const dig = busy && !tool && !held && sel.some(c => c.buried) && !sel.some(c => c.armed || c.carrying);
      const release = held && !tool && sel.length === 1 && !sel[0].armed;
      if (cancel.classList.contains('dig') !== dig || cancel.classList.contains('release') !== release) {
        cancel.classList.toggle('dig', dig);
        cancel.classList.toggle('release', release);
        const label = dig ? 'Dig out' : release ? 'Release' : 'Cancel';
        cancel.innerHTML = `<b aria-hidden="true">${dig ? '\u25B2' : '\u2715'}</b><span>${label.toUpperCase()}</span>`;
        cancel.setAttribute('aria-label', release ? 'Release captive' : label);
      }
    },
    dispose() { offs.forEach((f) => f()); hint.remove(); menu.remove(); cancel.remove(); rotL.remove(); rotR.remove(); },
  };
}
