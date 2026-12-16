/**
 * Debug VIDEO MODE walkthrough controls bar hide/restore (src/debug/walkthrough.js):
 * - clicking HIDE (`[data-act=hide]`), calling `setBarHidden(true)`, or pressing `KeyH` hides `#wt-bar`
 *   (timeline + buttons) and reveals the minimal `#wt-show` restore affordance;
 * - hiding closes `#wt-menu` if open, resets `--wt-card-shift`, frees `safeRect()` top space, and leaves
 *   playback running (not paused);
 * - clicking `#wt-show` or pressing `KeyH` again restores `#wt-bar` and hides `#wt-show`, with controls
 *   still working after restore;
 * - `settings.barHidden` carries over across reloads / jump-backs; `_release()` removes `#wt-show`.
 *   node tests/unit/run.mjs walkthrough-hide-bar
 */
import { test, assert } from './lib.mjs';
import { Walkthrough } from '../../src/debug/walkthrough.js';

/** Minimal DOM stub for Node CI (zero leaked globals); in a real browser DOM runs directly on `document`. */
function withDom(fn) {
  if (typeof document !== 'undefined') {
    const before = new Set([...document.body.children]);
    try { return fn(); } finally {
      for (const n of [...document.body.children]) if (!before.has(n)) n.remove();
      document.body.style.removeProperty('--wt-card-shift');
    }
  }
  const nodes = [];
  function mkEl(tag) {
    const attrs = new Map();
    const listeners = new Map();
    const classes = new Set();
    const styleProps = new Map();
    const node = {
      tagName: tag.toUpperCase(),
      id: '',
      className: '',
      textContent: '',
      hidden: false,
      type: '',
      title: '',
      dataset: {},
      children: [],
      parentNode: null,
      get isConnected() { return this.parentNode != null || this === body || this === head; },
      get lastChild() { return this.children[this.children.length - 1] || null; },
      style: {
        setProperty(k, v) { styleProps.set(k, String(v)); },
        getPropertyValue(k) { return styleProps.get(k) || ''; },
        removeProperty(k) { styleProps.delete(k); },
      },
      classList: {
        add(c) { classes.add(c); },
        remove(c) { classes.delete(c); },
        toggle(c, on) { const v = on === undefined ? !classes.has(c) : !!on; if (v) classes.add(c); else classes.delete(c); return v; },
        contains(c) { return classes.has(c); },
      },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      appendChild(c) {
        if (c.parentNode) c.remove();
        c.parentNode = this;
        this.children.push(c);
        return c;
      },
      append(...items) {
        for (const it of items) {
          if (typeof it === 'string') this.textContent += it;
          else if (it) this.appendChild(it);
        }
      },
      remove() {
        if (!this.parentNode) return;
        const i = this.parentNode.children.indexOf(this);
        if (i >= 0) this.parentNode.children.splice(i, 1);
        this.parentNode = null;
      },
      addEventListener(ev, cb) { (listeners.get(ev) || listeners.set(ev, []).get(ev)).push(cb); },
      removeEventListener(ev, cb) { const a = listeners.get(ev); if (a) { const i = a.indexOf(cb); if (i >= 0) a.splice(i, 1); } },
      click() {
        const ev = { stopPropagation() {}, preventDefault() {} };
        for (const cb of [...(listeners.get('click') || [])]) cb(ev);
      },
      focus() {},
      scrollIntoView() {},
      getBoundingClientRect() {
        if (this.hidden) return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
        if (this.id === 'wt-bar') return { left: 300, top: 52, right: 980, bottom: 156, width: 680, height: 104 };
        if (this.id === 'wt-show') return { left: 590, top: 52, right: 690, bottom: 80, width: 100, height: 28 };
        if (this.className.includes('hud-speaker-card')) return { left: 320, top: 56 + (parseFloat(body.style.getPropertyValue('--wt-card-shift')) || 0), right: 560, bottom: 116, width: 240, height: 60 };
        return { left: 0, top: 0, right: 200, bottom: 48, width: 200, height: 48 };
      },
      querySelector(sel) { return walk(this, (n) => matches(n, sel))[0] || null; },
      querySelectorAll(sel) { return walk(this, (n) => matches(n, sel)); },
    };
    nodes.push(node);
    return node;
  }
  function walk(root, pred, out = []) {
    for (const c of root.children) {
      if (pred(c)) out.push(c);
      walk(c, pred, out);
    }
    return out;
  }
  function matches(n, sel) {
    if (sel.startsWith('#')) return n.id === sel.slice(1);
    if (sel.startsWith('.')) return n.className.split(/\s+/).includes(sel.slice(1));
    const attr = sel.match(/^\[data-([a-z-]+)="?([^"\]]+)"?\]$/);
    if (attr) return n.dataset[attr[1]] === attr[2];
    if (sel === 'button') return n.tagName === 'BUTTON';
    return false;
  }
  const head = mkEl('head');
  const body = mkEl('body');
  const doc = {
    head,
    body,
    createElement: mkEl,
    getElementById(id) { return walk(head, (n) => n.id === id)[0] || walk(body, (n) => n.id === id)[0] || null; },
    querySelector(sel) { return body.querySelector(sel); },
  };
  const win = { addEventListener() {}, removeEventListener() {} };
  const added = ['document', 'window', 'innerWidth', 'innerHeight', 'getComputedStyle'];
  globalThis.document = doc;
  globalThis.window = win;
  globalThis.innerWidth = 1280;
  globalThis.innerHeight = 720;
  globalThis.getComputedStyle = (n) => ({ display: n.hidden ? 'none' : 'flex', visibility: 'visible' });
  try {
    return fn();
  } finally {
    for (const k of added) delete globalThis[k];
  }
}

/** Construct a Walkthrough with just enough stubs to build and exercise its UI without running a full mission. */
function makeWalkthrough(opts = {}) {
  const world = {
    time: 12.5,
    tick: 750,
    commandos: [],
    enemies: [],
    interactables: [],
    objectives: [],
    events: { on: () => () => {} },
  };
  const game = {
    world,
    state: 'playing',
    missionDef: { id: 'm05', title: 'Blind Justice' },
    cameraController: { width: 1280, height: 720, rect: { x: 0, y: 0 } },
    cameraRig: { hudTop: () => 48 },
    hud: {},
    renderer: null,
  };
  const sol = { id: 'm05', stages: [{ id: 'A', title: 'Opening' }], run: async () => {} };
  const wt = new Walkthrough(game, sol, null, { intro: false, ...opts });
  wt._buildUi();
  return wt;
}

test('walkthrough bar hide/restore: button click hides #wt-bar, shows #wt-show, keeps playback unpaused, and restores cleanly', () => withDom(() => {
  const speaker = document.createElement('div');
  speaker.className = 'hud-speaker-card';
  document.body.appendChild(speaker);

  const wt = makeWalkthrough();
  try {
    const bar = document.getElementById('wt-bar');
    const show = document.getElementById('wt-show');
    assert.ok(bar, '#wt-bar built');
    assert.ok(show, '#wt-show built');
    assert.equal(wt.barHidden, false);
    assert.equal(bar.hidden, false);
    assert.equal(show.hidden, true);
    assert.equal(bar.dataset.hidden, '0');

    // Open chapters menu before hiding to verify hiding dismisses it too
    wt._showMenu(true);
    assert.ok(document.getElementById('wt-menu'), 'chapters menu opened');

    // Click HIDE button inside #wt-bar
    const hideBtn = bar.querySelector('[data-act=hide]');
    assert.ok(hideBtn, 'HIDE button exists in #wt-bar');
    assert.ok(hideBtn.title.includes('(H)'), 'HIDE tooltip documents H shortcut');
    hideBtn.click();

    assert.equal(wt.barHidden, true);
    assert.equal(bar.hidden, true, '#wt-bar hidden');
    assert.equal(show.hidden, false, '#wt-show restore affordance visible');
    assert.equal(bar.dataset.hidden, '1');
    assert.equal(wt._menu, null, 'open chapters menu closed on hide');
    assert.equal(document.getElementById('wt-menu'), null);
    assert.equal(wt.paused, false, 'hiding does not pause playback');
    assert.equal(wt.settings.barHidden, true, 'settings carries barHidden across reload/jump-back');

    // Speaker card shift clears when bar is hidden
    const shiftWhenHidden = parseFloat(document.body.style.getPropertyValue('--wt-card-shift')) || 0;
    assert.equal(shiftWhenHidden, 0, '--wt-card-shift cleared when bar is hidden');

    // safeRect reclaims top space when bar is hidden
    const safeHidden = wt.safeRect();

    // Click #wt-show to restore
    assert.ok(show.title.includes('(H)'), 'restore button tooltip documents H shortcut');
    show.click();
    assert.equal(wt.barHidden, false);
    assert.equal(bar.hidden, false, '#wt-bar restored');
    assert.equal(show.hidden, true, '#wt-show hidden again');
    assert.equal(bar.dataset.hidden, '0');
    assert.equal(wt.settings.barHidden, false);

    // Controls still work after restore
    const playBtn = bar.querySelector('[data-act=play]');
    assert.ok(playBtn, 'play/pause button present after restore');
    playBtn.click();
    assert.equal(wt.paused, true, 'pause button works after restore');
    playBtn.click();
    assert.equal(wt.paused, false, 'resume button works after restore');

    // safeRect respects restored bar height (y >= hidden safeRect y)
    const safeShown = wt.safeRect();
    assert.ok(safeShown.y >= safeHidden.y, `safeRect top (${safeShown.y}) >= hidden (${safeHidden.y})`);
  } finally {
    wt._release();
  }
  assert.equal(document.getElementById('wt-bar'), null, '_release removes #wt-bar');
  assert.equal(document.getElementById('wt-show'), null, '_release removes #wt-show');
}));

test('walkthrough bar hide/restore: KeyH toggles bar cleanly and barHidden option starts hidden', () => withDom(() => {
  const wt = makeWalkthrough({ barHidden: true });
  try {
    const bar = document.getElementById('wt-bar');
    const show = document.getElementById('wt-show');
    assert.equal(wt.barHidden, true);
    assert.equal(bar.hidden, true, 'starts hidden when barHidden: true');
    assert.equal(show.hidden, false, 'restore pill shown when starting hidden');

    // KeyH toggles back to shown
    assert.equal(wt.key({ code: 'KeyH', repeat: false }), true, 'KeyH consumed');
    assert.equal(wt.barHidden, false);
    assert.equal(bar.hidden, false);
    assert.equal(show.hidden, true);

    // Repeated keydown is ignored (no flicker)
    assert.equal(wt.key({ code: 'KeyH', repeat: true }), true, 'repeat KeyH consumed without toggling');
    assert.equal(wt.barHidden, false);

    // KeyH again hides
    assert.equal(wt.key({ code: 'KeyH', repeat: false }), true);
    assert.equal(wt.barHidden, true);
    assert.equal(bar.hidden, true);
    assert.equal(show.hidden, false);

    // Ctrl+H is not swallowed
    assert.equal(wt.key({ code: 'KeyH', ctrlKey: true, repeat: false }), false);
    assert.equal(wt.barHidden, true);
  } finally {
    wt._release();
  }
}));
