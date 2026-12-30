/**
 * Notebook minimap (design-spec §6.4): a spiral-bound strip under the eye that unfolds leftward after a 0.25 s
 * hover (or a click) and folds back 0.4 s after the pointer leaves (no pinning). Shows the mission sketch with
 * the camera view (black rectangle), primary objectives (red circles), commandos (blue) and enemies (red dots).
 * Click = jump the view there; mouse wheel = zoom the sketch (it then scrolls with the camera). The folded corner
 * (or Ctrl+B) opens the Briefing Notes page, which pauses the game until any key or click.
 * With a finger or pen there is no hover: a tap opens it and it stays open, tapping inside the chart jumps and closes, a drag moves
 * the view and a pinch zooms the sketch (notebook-touch.js). On a touch screen the open notebook shrinks to the free
 * strip above the bag / hand / stance cluster (and the carry buttons), so nothing covers the map (fit(), --nbk).
 * @module ui/notebook
 */

import { forcedRuleLines } from '../core/house-rules.js';
import { el, tip } from './dom.js';
import { iconEntry, iconHTML, toolHTML, wireToolStates } from './icon-art.js';
import { drawSketch } from './sketch.js';
import { pageSize, survey, plot, readPlot, drawSurvey, drawReference } from './survey.js';
import { NotebookFingers, isFingerPointer } from './notebook-touch.js';
import { isTouchUI } from './touch.js';
import { UI } from './ui-config.js';
import { catalogueEntry, formatMissionDate } from './catalogue.js';

const RES = 2; // canvas px per ref px at the least (the overlay strokes below are sized for it)
const RES_MAX = 6; // the open page's drawn ref px × DPR, up to this (uiScale 3 at DPR 2)
const FIT_GAP = 6; // CSS px between the open page and the bag on a phone
const NB_MIN_K = 0.5;

export class Notebook {
  constructor(hud, parent) {
    this.hud = hud;
    this.root = el('div', 'hud-notebook', parent);
    this.spiral = el('div', 'spiral', this.root);
    this.page = el('div', 'page', this.root);
    if (iconEntry('tool/notebook')) { // rendered binding (steel coil + tucked pencil) and paper page, like the other tools
      this.root.classList.add('rendered');
      this.spiral.innerHTML = toolHTML('tool/notebook');
      wireToolStates(this.spiral);
      if (iconEntry('tool/notebook.page')) this.page.insertAdjacentHTML('afterbegin', iconHTML('tool/notebook.page', { cls: 'paper' }));
    }
    this.cv = el('canvas', 'sketch', this.page);
    this.ov = el('canvas', 'marks', this.page);
    this._sizeCanvases(RES);
    this.corner = tip(el('button', 'corner', this.root), 'BRIEFING NOTES (CTRL+B)');
    this.corner.type = 'button';
    this.zoom = 1;
    this.open = false;
    this._hoverT = null;
    this._leaveT = null;
    this._paper = null; // cached sketch canvas at full map size
    // desktop hover (a mouse); a finger or pen fires these on touch down / up, so they are ignored (taps toggle)
    this.root.addEventListener('pointerenter', (e) => {
      if (isFingerPointer(e)) return;
      clearTimeout(this._leaveT);
      this._hoverT = setTimeout(() => this.setOpen(true), UI.notebook.openDelay * 1000);
    });
    this.root.addEventListener('pointerleave', (e) => {
      if (isFingerPointer(e)) return;
      clearTimeout(this._hoverT);
      this._leaveT = setTimeout(() => this.setOpen(false), UI.notebook.closeDelay * 1000);
    });
    this.spiral.addEventListener('click', (e) => {
      if (this._fingerClick(e)) return;
      this.setOpen(!this.open);
    });
    this.page.addEventListener('click', (e) => {
      if (this._fingerClick(e)) return;
      if (!this.open) return this.setOpen(true);
      const p = this.toWorld(e);
      if (p) hud.game.cameraController?.centerOn(p.x, p.z);
    });
    this.page.addEventListener('pointermove', e => {
      if (!isFingerPointer(e)) this.pointer = { clientX: e.clientX, clientY: e.clientY };
    });
    this.page.addEventListener('pointerleave', () => { this.pointer = null; });
    this._wireFingers();
    this.page.addEventListener('wheel', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.setZoom(this.zoom * (e.deltaY < 0 ? 1.5 : 1 / 1.5));
    }, { passive: false });
    this.corner.addEventListener('click', (e) => {
      e.stopPropagation();
      this.showNotes();
    });
    this.notes = el('div', 'ui-notes', hud.root);
    this.notes.hidden = true;
    this.notes.addEventListener('click', () => this.hideNotes());
  }

  /** Fingers / pen: tap toggles, drag moves the view, pinch zooms (notebook-touch.js). */
  _wireFingers() {
    this.fingers = new NotebookFingers();
    this._fingerT = -Infinity; // performance.now() of the last finger event on the notebook
    const act = (list) => {
      for (const a of list) {
        if (a.type === 'open') this.setOpen(true);
        else if (a.type === 'close') this.setOpen(false);
        else if (a.type === 'zoom') this.setZoom(this.zoom * a.k);
        else if (a.type === 'pan') this.panView(a.dx, a.dy);
      }
    };
    const mine = (e) => isFingerPointer(e) && this.fingers.ptrs.has(e.pointerId);
    this.root.addEventListener('pointerdown', (e) => {
      if (!isFingerPointer(e) || this.corner.contains(e.target)) return; // the dog-ear stays a plain button
      this._fingerT = performance.now();
      this.pointer = null;
      clearTimeout(this._hoverT);
      clearTimeout(this._leaveT);
      e.preventDefault();
      try { this.root.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
      act(this.fingers.down(e.pointerId, e.clientX, e.clientY, this.open));
    });
    this.root.addEventListener('pointermove', (e) => {
      if (!mine(e)) return;
      act(this.fingers.move(e.pointerId, e.clientX, e.clientY, this.open));
    });
    this.root.addEventListener('pointerup', (e) => {
      if (!mine(e)) return;
      this._fingerT = performance.now();
      const actions = this.fingers.up(e.pointerId, e.clientX, e.clientY, this.open);
      if (actions.some(a => a.type === 'close')) {
        const p = this.toWorld(e);
        if (p) this.hud.game.cameraController?.centerOn(p.x, p.z);
      }
      act(actions);
    });
    const cancel = (e) => { if (mine(e)) act(this.fingers.cancel(e.pointerId)); };
    this.root.addEventListener('pointercancel', cancel);
    this.root.addEventListener('lostpointercapture', cancel);
  }

  /** The click a finger / pen tap leaves behind: already handled on pointerup. */
  _fingerClick(e) {
    return isFingerPointer(e) || performance.now() - this._fingerT < 800;
  }

  /** Drag on the open sketch: horizontal drag is flipped (drag left = view east; square moves opposite the finger horizontally); vertical stays direct. */
  panView(dxPx, dyPx) {
    const r = this.page.getBoundingClientRect();
    const cam = this.hud.game.cameraController;
    if (!r.width || !r.height || !cam?.panBy) return;
    const v = this.window(r);
    if (cam.tracking) cam.untrack(); // the finger takes the camera back (as a drag on the map does)
    cam.panBy(-dxPx / v.scale, dyPx / v.scale);
  }

  setZoom(z) {
    this.zoom = Math.max(1, Math.min(4, z));
    this.root.dataset.zoom = this.zoom.toFixed(2);
  }

  setOpen(on) {
    if (this.open === on) return;
    this.open = on;
    this.pointer = null;
    if (on) this.fit();
    else this._reservePaper(0);
    this.root.classList.toggle('open', on);
    if (on) {
      this._sizeCanvases();
      this.redraw();
    }
  }

  /** Leave the message line the free part of the play area, even during a long objective announcement. */
  _reservePaper(width) {
    if (width === this._reserved) return;
    this._reserved = width;
    const style = this.hud.messages?.line.style;
    if (width) style?.setProperty('--book-space', String(width));
    else style?.removeProperty('--book-space');
  }

  /**
   * Canvas px per ref px for the open page: the size it is drawn at (the paper follows the mission’s open
   * size, × --u / --ut and the touch fit --nbk) × DPR, never below RES. A fixed 2 left the map upscaled 1.5× on a 3×
   * phone and 2× on a 4K-at-200 % screen (blurry sketch, soft dots). Resizes both canvases when it changes.
   */
  _sizeCanvases(res) {
    const [ow, oh] = this.paperSize || UI.notebook.open;
    if (!res) {
      const paper = this.page?.querySelector?.(':scope > .ico.paper');
      const k = (paper?.clientWidth || 0) / (ow - 6) || (this.hud.scale || 1) * (Number(this._k) || 1);
      const dpr = typeof devicePixelRatio === 'number' && devicePixelRatio > 0 ? devicePixelRatio : 1;
      res = Math.max(RES, Math.min(RES_MAX, Math.ceil(k * dpr * 4) / 4));
    }
    const width = Math.round(ow * res), height = Math.round(oh * res);
    if (this.cv.width === width && this.cv.height === height) return false;
    for (const c of [this.cv, this.ov]) {
      c.width = width;
      c.height = height;
    }
    this._win = null; // the sketch must be drawn again
    return true;
  }

  /**
   * Touch screens: the open size factor --nbk (styles/ui.css) so the open page ends FIT_GAP px above the highest
   * bottom-right control under its column (a phone in landscape has ~200 px between the bar and the bag). 1 on
   * desktop or when there is room; never below NB_MIN_K. Reads layout only while open.
   */
  fit() {
    let k = 1;
    const touch = isTouchUI();
    const s = (touch && parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ut'))) || this.hud.scale || 1;
    const [ow, oh] = UI.notebook.open;
    const limit = 0.41 * window.innerWidth;
    if (touch) {
      const r = this.root.getBoundingClientRect();
      const left = r.right - Math.max(ow * s, Math.min(244 * s, limit));
      let top = Infinity;
      // With a left-handed pack the fixed TURN controls move under this column too.
      const { bottom, touch: pads, knapsack } = this.hud;
      const controls = bottom?.children || [];
      for (const e of knapsack?.left && pads ? [...controls, pads.rotL, pads.rotR] : controls) {
        if (!e || e.hidden) continue;
        const b = e.getBoundingClientRect();
        if (b.width && b.height && b.right > left && b.left < r.right) top = Math.min(top, b.top);
      }
      if (r.height && Number.isFinite(top)) k = Math.max(NB_MIN_K, Math.min(1, (top - FIT_GAP - r.top) / (oh * s)));
    }
    const v = k.toFixed(3);
    const size = pageSize(this.def?.size || [60, 60], UI.notebook.open, limit / (s * Number(v)));
    this._reservePaper(size[0] * Number(v) + 2); // including the right inset, in the same HUD units
    if (size[0] !== this.paperSize?.[0] || size[1] !== this.paperSize?.[1]) {
      this.paperSize = size;
      this.root.style.setProperty('--nbw', String(size[0]));
      this.root.style.setProperty('--nbh', String(size[1]));
    }
    if (v !== this._k) {
      this._k = v;
      if (k === 1) this.root.style.removeProperty('--nbk');
      else this.root.style.setProperty('--nbk', v);
    }
  }

  /** Cache ink north-up at the mission aspect. Limit the raster to the old 4× allocation. */
  build(def) {
    this.def = def;
    this.zoom = 1;
    const [W, D] = def.size;
    const [ow, oh] = UI.notebook.open;
    const scale = Math.min(ow / W, oh / D) * 4;
    const paper = document.createElement('canvas');
    paper.width = Math.ceil(W * scale);
    paper.height = Math.ceil(D * scale);
    drawSketch(paper.getContext('2d'), def, paper.width, paper.height, this.hud.world);
    this._paper = paper;
    this._win = null;
    if (this.open) this.redraw();
  }

  window(rect = this.page.getBoundingClientRect()) {
    return survey(this.def?.size || [60, 60], this.zoom, this.hud.game.cameraController?.target, rect);
  }

  toWorld(e, r = this.page.getBoundingClientRect(), v = this.window(r)) {
    if (!r.width || !r.height) return null;
    return readPlot(v, e.clientX - r.left, e.clientY - r.top);
  }

  /** Draw in displayed CSS pixels, correcting each axis for CSS layout, DPR and canvas rounding. */
  _context(canvas, v) {
    const ctx = canvas.getContext('2d');
    ctx.setTransform(canvas.width / v.width, 0, 0, canvas.height / v.height, 0, 0);
    ctx.clearRect(0, 0, v.width, v.height);
    return ctx;
  }

  redraw(v = this.window()) {
    if (!v.width || !v.height || !this._paper || !this.def) return;
    const ctx = this._context(this.cv, v);
    const [W, D] = this.def.size;
    const kx = this._paper.width / W, kz = this._paper.height / D;
    ctx.drawImage(this._paper, v.x0 * kx, v.z0 * kz, v.w * kx, v.d * kz, v.left, v.top, v.w * v.scale, v.d * v.scale);
    drawSurvey(ctx, v, this.def.size);
    this._win = v;
  }

  /** Overlays share the same projection and clip as the cached survey. */
  update() {
    const w = this.hud.world;
    if (!w || !this.open || !this.def) return;
    this.fit(); // a resize / rotation, or the carry buttons came up
    this._sizeCanvases();
    const rect = this.page.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const v = this.window(rect), prev = this._win;
    if (!prev || v.width !== prev.width || v.height !== prev.height || v.scale !== prev.scale ||
        v.x0 !== prev.x0 || v.z0 !== prev.z0) this.redraw(v);
    const ctx = this._context(this.ov, v);
    const cw = v.w * v.scale, ch = v.d * v.scale, q = v.unit / 18;
    const map = (x, z) => plot(v, x, z);
    const cursor = this.pointer && this.toWorld(this.pointer, rect, v);
    drawReference(ctx, v, this.def.size, cursor || this.hud.game.cameraController?.target, cursor);
    ctx.save();
    ctx.beginPath();
    ctx.rect(v.left, v.top, cw, ch);
    ctx.clip();
    // Live vehicles (tanks, trucks, boats, planes, trains, emplacements) in exact world heading
    this._drawVehicles(ctx, w.vehicles || [], map, v, cw, ch, q);
    const fp = this.hud.game.cameraController?.groundFootprint?.(0) || [];
    if (fp.length === 4) {
      ctx.lineJoin = 'round';
      ctx.beginPath();
      fp.forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo'](...map(p.x, p.z)));
      ctx.closePath();
      ctx.strokeStyle = 'rgba(255,244,211,0.7)';
      ctx.lineWidth = 4 * q;
      ctx.stroke();
      ctx.strokeStyle = '#101e24';
      ctx.lineWidth = 2.3 * q;
      ctx.stroke();
    }
    ctx.strokeStyle = '#b01818';
    ctx.lineWidth = 2.5 * q;
    for (const p of this.objectivePoints(w)) {
      ctx.beginPath();
      ctx.arc(...map(p.x, p.z), 9 * q, 0, Math.PI * 2);
      ctx.stroke();
    }
    const dot = (list, color, r) => {
      ctx.fillStyle = color;
      ctx.strokeStyle = 'rgba(245,238,220,0.85)';
      ctx.lineWidth = 1.0 * q;
      for (const u of list) {
        if (u.alive === false || u.removed || u.state === 'inVehicle') continue;
        ctx.beginPath();
        ctx.arc(...map(u.x, u.z), r * q, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    };
    dot(w.enemies || [], '#c41e1e', 3);
    dot((w.commandos || []).filter((c) => !c.downed), '#1d4fd8', 4);
    // bodies-design §C.7: a pulsing red dot for a downed man
    const down = (w.commandos || []).filter((c) => c.downed && c.alive);
    if (down.length) dot(down, `rgba(214, 30, 22, ${(0.55 + 0.45 * Math.abs(Math.sin((w.time || 0) * Math.PI))).toFixed(2)})`, 5);
    ctx.restore();
  }

  /** Draw live/parked vehicles on the overlay canvas so dynamic hulls (tanks, boats, planes, trains) stay accurate. */
  _drawVehicles(ctx, vehicles, map, v, cw, ch, q) {
    if (!vehicles.length) return;
    const minLenM = (3.4 * q) * (v.w / cw);
    const minWidM = (2.0 * q) * (v.d / ch);
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (const veh of vehicles) {
      if (!veh || veh.removed || veh.hiddenRail || veh.x == null || veh.z == null) continue;
      const sz = veh.def?.size || [4.2, 2.0];
      const len = Math.max(sz[0], minLenM), wid = Math.max(sz[1], minWidM);
      const rot = veh.heading || 0, c = Math.cos(rot), s = Math.sin(rot);
      const pt = (lx, lz) => map(veh.x + lx * c - lz * s, veh.z + lx * s + lz * c);
      const fill = veh.destroyed ? 'rgba(72,48,38,0.62)' : 'rgba(46,56,48,0.84)';
      const stroke = 'rgba(24,22,18,0.92)';
      if (veh.vehicleKind === 'plane') {
        const nose = pt(len * 0.5, 0), tail = pt(-len * 0.5, 0);
        const wL = pt(len * 0.08, -wid * 0.5), wR = pt(len * 0.08, wid * 0.5);
        const tL = pt(-len * 0.42, -wid * 0.2), tR = pt(-len * 0.42, wid * 0.2);
        ctx.strokeStyle = stroke;
        ctx.lineWidth = Math.max(1.8 * q, 2.0);
        ctx.beginPath();
        ctx.moveTo(nose[0], nose[1]); ctx.lineTo(tail[0], tail[1]);
        ctx.moveTo(wL[0], wL[1]); ctx.lineTo(wR[0], wR[1]);
        ctx.stroke();
        ctx.lineWidth = Math.max(1.1 * q, 1.2);
        ctx.beginPath();
        ctx.moveTo(tL[0], tL[1]); ctx.lineTo(tR[0], tR[1]);
        ctx.stroke();
      } else if (veh.vehicleKind === 'boat') {
        const hw = len / 2, hd = wid / 2;
        const hull = [pt(hw, 0), pt(hw * 0.35, -hd), pt(-hw, -hd * 0.8), pt(-hw, hd * 0.8), pt(hw * 0.35, hd)];
        ctx.fillStyle = fill;
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 1.0 * q;
        ctx.beginPath();
        hull.forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo'](p[0], p[1]));
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (veh.vehicleKind === 'emplacement') {
        const [cx, cy] = map(veh.x, veh.z);
        const [tx, ty] = pt(len * 0.75, 0);
        ctx.fillStyle = fill;
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 1.1 * q;
        ctx.beginPath();
        ctx.arc(cx, cy, 2.2 * q, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(cx, cy); ctx.lineTo(tx, ty);
        ctx.stroke();
      } else {
        const hw = len / 2, hd = wid / 2;
        const box = [pt(-hw, -hd), pt(hw, -hd), pt(hw, hd), pt(-hw, hd)];
        ctx.fillStyle = fill;
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 1.0 * q;
        ctx.beginPath();
        box.forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo'](p[0], p[1]));
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        if (veh.def?.turret) {
          const [cx, cy] = map(veh.x, veh.z);
          const [bx, by] = pt(hw * 1.35, 0);
          ctx.beginPath();
          ctx.moveTo(cx, cy); ctx.lineTo(bx, by);
          ctx.stroke();
        }
      }
    }
    ctx.restore();
  }

  objectivePoints(w) {
    const out = [];
    const structs = this.def?.structures || [];
    for (const o of w.objectives || this.def?.objectives || []) {
      if (o.done || o.hidden || o.required === false) continue;
      for (const id of o.targets || []) {
        const s = structs.find((q) => q.id === id) || w.interactables?.find?.((q) => q.id === id || q.tag === id);
        if (s && s.x != null) out.push({ x: s.x, z: s.z });
      }
      if (o.type === 'escape' && w.extraction) out.push(w.extraction);
    }
    return out;
  }

  // ----------------------------------------------------------- Briefing Notes (§6.4 folded corner)

  showNotes() {
    const g = this.hud.game;
    if (!this.def) return;
    this._resume = g.state === 'playing';
    if (this._resume) g.pause(true);
    this.hud.menus?.suppressPauseCard(true);
    const c = catalogueEntry(this.def) || {};
    this.notes.replaceChildren();
    // S17: the spiral notebook (stained olive paper, red labels, "- " ink bullets, ticks on completed objectives)
    const pad = el('div', 'nb-pad', this.notes);
    pad.classList.toggle('rm', !!this.hud.kit?.reducedMotion);
    const loops = Array.from({ length: 30 }, (_, i) => `<g transform="translate(${10 + i * 20} 0)"><path d="M0 22 C0 4 10 4 10 14" fill="none" stroke="#0c0c0a" stroke-width="3.2" stroke-linecap="round"/><path d="M1.2 19 C1.5 7 8.5 7 9 13" fill="none" stroke="#9a9a92" stroke-width="1" stroke-linecap="round" opacity=".7"/><ellipse cx="5" cy="23.5" rx="3.3" ry="2.2" fill="#15150f"/></g>`).join('');
    pad.insertAdjacentHTML('beforeend', `<svg class="nb-spiral" viewBox="0 0 610 28" preserveAspectRatio="none" aria-hidden="true"><defs><filter id="nb-ink" x="-2%" y="-20%" width="104%" height="140%"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" seed="4"/><feDisplacementMap in="SourceGraphic" scale="0.6"/><feMorphology operator="dilate" radius=".25"/></filter></defs>${loops}</svg>`);
    const page = el('div', 'ruled nb-paper', pad);
    const head = el('dl', 'head', page);
    for (const [k, v] of [['DATE', formatMissionDate(this.def.date || c.date) || '—'], ['LOCATION', this.def.location || c.place || '—'], ['MISSION', (this.def.title || '').toUpperCase()]]) {
      el('dt', null, head, `${k}:`);
      el('dd', null, head, String(v).toUpperCase());
    }
    const seen = (this._ticked ||= new Set());
    const ul = el('ul', 'obj', page);
    for (const o of this.hud.world?.objectives || this.def.objectives || []) {
      if (o.hidden) continue;
      const li = el('li', o.done ? 'done' : o.failed ? 'failed' : '', ul);
      el('span', 'txt', li, String(o.text).toUpperCase());
      if (o.done) {
        li.insertAdjacentHTML('beforeend', '<svg class="tick" viewBox="0 0 24 20" aria-hidden="true"><path pathLength="100" d="M2 11 L9 17 L22 2"/></svg>');
        const key = o.id ?? o.text;
        if (seen.has(key)) li.classList.add('seen');
        seen.add(key);
      } else if (o.failed) el('span', 'cross', li, '✕');
    }
    const hints = this.def.briefing?.hints || this.def.hints || [];
    if (hints.length) {
      const hl = el('ul', 'hints', page);
      for (const h of hints) el('li', null, hl, String(h).toUpperCase());
    } else if (this.def.briefing?.text) el('p', 'hint', page, this.def.briefing.text);
    const rules = forcedRuleLines(this.def); // forced house rules (bodies-design §0.3)
    if (rules.length) {
      const rl = el('ul', 'hints rules', page);
      for (const r of rules) el('li', null, rl, r.toUpperCase());
    }
    [...page.querySelectorAll('li, dd, .hint')].forEach((n, i) => n.style.setProperty('--rot', `${(((i * 37) % 7) - 3) * 0.1}deg`));
    el('p', 'close', this.notes, 'ANY KEY / CLICK CLOSES');
    this.hud.sound?.play('paper');
    this.notes.hidden = false;
  }

  get notesOpen() {
    return !this.notes.hidden;
  }

  hideNotes() {
    if (this.notes.hidden) return;
    this.notes.hidden = true;
    this.hud.menus?.suppressPauseCard(false);
    if (this._resume) this.hud.game.pause(false);
    this._resume = false;
  }
}
