/**
 * Software cursor layer (design-spec §5.3). Draws the context cursor over the game view (the native cursor is
 * hidden there; over the HUD the plain arrow is used). Sources, highest priority first:
 *  1. UI tool modes: 'track' (camera icon, 4 orange arrows), 'eye' (eye icon or Shift; blinks 2 Hz over an
 *     enemy), 'hand' (H: open hand with forbidden overlay → animated grab over something to take);
 *  2. the input's targeting ability (knife, pistol, scope, crosshair, syringe, cap, …) with the
 *     red forbidden overlay when `input.cursor === 'forbidden'`;
 *  3. hover context: with the Sapper selected, the grabbing hand over a placed charge (click → he takes it back, house
 *     rule recoverCharges); the eye over an enemy soldier (click → his vision cone, with or without men selected); with
 *     men selected: activation (operable thing), climbing pick (GB over a climbable), move.
 * Also shows the 0.6 s twin-star destination sparkle for 'ui:move-marker'.
 * From the shoulder the Sniper uses the depth-tested glass in render/shoulder-sight.js. This layer shows
 * a small range label above the weapon in that view, and the ordinary targeting pointer in an overview.
 */

import { perception } from '../ai/perception.js';
import { ABILITIES } from '../abilities/index.js';
import { inReach } from '../abilities/common.js';
import { el } from './dom.js';
import { CURSORS, FORBIDDEN, SPARKLE, cursorArt, spriteFor } from './cursor-sprites.js';
import { iconEntry, iconHTML } from './icon-art.js';
import { UI } from './ui-config.js';
import { boardingHint } from '../abilities/drive.js';
import { atShoulder, sightPoint } from '../render/shoulder-sight.js';
import { glassRadius, opticRadius } from '../render/scope-magnifier.js';
import { sightArea, sightLabel } from './sight-labels.js';
import { isTouchUI } from './touch.js';

const isView = (t) => !!t && (t.tagName === 'CANVAS' && !!t.closest?.('#view'));

const directed = (c, p) => p?.puppetOf === c && p.alive && !p.removed && !p.hidden && !p.vehicle;

/** Show the selected controller's man even when his room obscures him. With R armed, mark only
 * eligible targets. At overlaps a mark must resolve to the same object as a click at its centre. */
export function visitOrderTargets(input, visit, peopleOnly = false) {
  const w = input.world, a = input.targeting;
  if (!w?.rules?.puppet || !input.canOrder || input.mode) return;
  const cam = input.game.cameraController;
  if (!a) {
    for (const c of w.commandos) {
      const p = c.puppet;
      if (!p || !c.selected || !c.alive || !directed(c, p)) continue;
      const pt = cam.worldToScreen(p.x, (p.y || 0) + 1.9, p.z);
      if (pt.visible) visit('following', pt.x, pt.y, p);
    }
    return;
  }
  const c = a.commando;
  if (a.abilityId !== 'puppet' || !c?.selected || !c.alive) return;
  const p = c.puppet;
  const mark = (kind, e, y) => {
    const pt = cam.worldToScreen(e.x, (e.y || 0) + y, e.z);
    if (pt.visible && input.resolveTarget(a.def, pt.x, pt.y, c) === e) visit(kind, pt.x, pt.y, e);
  };
  if (!p) {
    for (const e of w.enemies) {
      if (e.ko === 'bound' && !e.hidden && !e.removed && a.def.canUse(c, e, w) === true) mark('control', e, 0.25);
    }
    return;
  }
  if (!directed(c, p)) return;
  mark('release', p, 0.9);
  if (peopleOnly) return;
  for (const e of w.interactables) {
    if (e.removed || e.hidden || !a.def.pickAtPoint(c, e)) continue;
    if (inReach(w, p, e, a.def.range, true) === true) mark('device', e, e.pickHeight ?? 0.9);
  }
}

export class CursorLayer {
  constructor(hud) {
    this.hud = hud;
    this.mode = null; // 'eye' | 'track' | 'hand' | null
    this.root = el('div', 'ui-cursor', document.body);
    this.sprite = el('div', 'spr', this.root);
    this.forb = el('div', 'forb', this.root);
    this.forb.innerHTML = iconHTML('cursor/forbidden') || FORBIDDEN;
    this.root.hidden = true;
    this.markers = [];
    this.orderPins = [];
    this.pos = { x: -1, y: -1, over: false };
    this.shift = false;
    this.current = 'arrow';
    this.lens = null; // scope magnifier DOM (ring, reticle, range), built on first use
    this._pre = null; // resolve() result computed for the magnifier earlier in this frame
    /** A scripted scope (setScripted): () => lens state ({x, y, radius, scale, target, range, flash…}) or null. */
    this.scripted = null;
    this._on(window, 'pointermove', (e) => {
      this.pos = { x: e.clientX, y: e.clientY, over: isView(e.target) };
    }, true);
    this._on(window, 'keydown', (e) => { if (e.key === 'Shift') this.shift = true; }, true);
    this._on(window, 'keyup', (e) => { if (e.key === 'Shift') this.shift = false; }, true);
    this._on(window, 'blur', () => { this.shift = false; });
    this._on(window, 'pointerdown', (e) => this._pointerDown(e), true);
    this._on(window, 'contextmenu', (e) => { if (this.mode && isView(e.target)) e.preventDefault(); }, true);
  }

  _on(t, type, fn, capture) {
    t.addEventListener(type, fn, capture);
    (this._offs ||= []).push(() => t.removeEventListener(type, fn, capture));
  }

  setMode(mode) {
    this.mode = mode || null;
    document.body.dataset.uiTool = this.mode || '';
    if (mode) this.hud.game.input?.cancelTargeting?.();
  }

  /** Entity under the pointer (via the input's picker), optionally filtered. */
  pick(filter) {
    if (!this.pos.over) return null;
    try {
      return this.hud.game.input?.pickEntity?.(this.pos.x, this.pos.y, filter) || null;
    } catch {
      return null;
    }
  }

  _pointerDown(e) {
    // CORE2 Input owns Shift+click (enemy → its cone; ground → game.probe: red ring + covering cone, §4.2/§5.2)
    if (!this.mode && e.shiftKey && e.button === 0 && typeof this.hud.game.probe === 'function') return;
    if (!this.mode && e.shiftKey && e.button === 0 && isView(e.target) && this.hud.playing && !this.hud.game.input?.targeting) {
      // §4.2 probe marker: Shift+click shows the cone of the first enemy whose cone covers that ground point
      if (this.hud.game.input?.canInspect === false) return; // §6.8
      const gp = this.hud.game.cameraController?.screenToGround?.(e.clientX, e.clientY);
      const en = gp && this.hud.world ? perception.probe(this.hud.world, gp.x, gp.z) : null;
      if (en) {
        e.stopPropagation();
        e.preventDefault();
        this.hud.game.toggleCone?.(en, true);
      }
      return;
    }
    if (!this.mode || !isView(e.target) || !this.hud.playing) return;
    // a finger may still pan / pinch with a tool armed: input/touch-game.js calls toolAt() on a TAP
    if (e.pointerType === 'touch' && this.hud.game.input?.touch?.enabled) return;
    e.stopPropagation();
    e.preventDefault();
    if (e.button === 2) return this.setMode(null); // right-click leaves the tool
    this.toolAt(e.clientX, e.clientY);
  }

  /** Use the armed UI tool (eye / track / hand) at a client point (a click, or a tap on a touch screen). */
  toolAt(x, y) {
    if (!this.mode || !this.hud.playing) return 'none';
    const g = this.hud.game;
    this.pos = { x, y, over: true };
    if (this.mode === 'eye') {
      if (g.input && g.input.canInspect === false) return 'refused'; // §6.8: no cone inspection while paused (faithful)
      const en = this.pick((q) => q.kind === 'enemy' && q.alive !== false);
      if (en) g.toggleCone?.(en);
      return en ? 'cone' : 'none';
    } else if (this.mode === 'track') {
      const u = this.pick((q) => (q.kind === 'enemy' || q.kind === 'commando' || q.kind === 'vehicle') && q.alive !== false);
      if (u) {
        this.hud.track(u);
        this.setMode(null);
      }
      return u ? 'track' : 'none';
    } else if (this.mode === 'hand') {
      const t = this.pick(grabbable);
      if (!t) this.hud.message('There is nothing to pick up there.', 'info');
      else this.hud.handOn(t);
      this.setMode(null);
      return t ? 'hand' : 'none';
    }
    return 'none';
  }

  /** Sprite id + forbidden flag for the current frame. */
  resolve() {
    const g = this.hud.game, input = g.input, w = this.hud.world;
    const now = this.hud.clock;
    if (!this.pos.over || !this.hud.playing) return { id: 'arrow', native: true };
    // Shift is part of the drag chord. Holding it through the click still orders a drag.
    const mode = this.mode || (this.shift && input?.targeting?.abilityId !== 'drag' ? 'eye' : null);
    if (mode === 'track') return { id: 'track' };
    if (mode === 'eye') {
      const on = !!this.pick((q) => q.kind === 'enemy' && q.alive !== false);
      return { id: 'eye', blink: on && Math.floor(now * UI.eyeBlinkHz * 2) % 2 === 1 };
    }
    if (mode === 'hand') {
      const t = this.pick(grabbable);
      // a placed charge: only a selected Sapper may take it back (house rule recoverCharges)
      const ok = t && (t.interactKind !== 'bomb' || (w?.commandos || []).some((c) => c.selected && c.alive && ABILITIES.takeCharge?.canUse?.(c, t, w) === true));
      return ok ? { id: Math.floor(now * 4) % 2 ? 'grab' : 'hand' } : { id: 'hand', forbidden: true };
    }
    const tg = input?.targeting;
    if (tg) {
      let id = spriteFor(tg.def?.cursor && tg.def.cursor !== 'target' ? tg.def.cursor : tg.abilityId);
      if (id === 'scope' && !atShoulder(g.cameraController)) id = 'target';
      if (id === 'fist') id = fistVariant(tg.abilityId); // BCD knock-outs: bare fist, the Driver's blackjack, the Spy's pad
      return { id, forbidden: input.cursor === 'forbidden' };
    }
    // over a placed charge with the Sapper selected (house rule recoverCharges): the grabbing hand — a click sends him to
    // take it back (engine/input.js chargeAt; the same order as H on it); refused (forbidden overlay) when he can't now
    const ch = input?.chargeAt?.(this.pos.x, this.pos.y);
    if (ch) {
      const ok = ABILITIES.takeCharge?.canUse?.(ch.sapper, ch.charge, w);
      return ok === true ? { id: Math.floor(now * 4) % 2 ? 'grab' : 'hand' } : { id: 'hand', forbidden: true };
    }
    // over an enemy soldier with no item armed: the eye — a click shows his vision cone (user 2026-10-07 "there should
    // be an eye icon, when mouse is positioned over a soldier (the same way there is for knife, gun, etc)").
    // Refused (forbidden overlay) where cone inspection is (§6.8 paused).
    if (this.pick((q) => q.kind === 'enemy' && q.alive !== false)) return { id: 'eye', look: true, forbidden: input?.canInspect === false };
    const sel = w?.commandos.filter((c) => c.selected && c.alive) || [];
    if (!sel.length) return { id: 'arrow', native: true };
    // (a charge is no lever: without the Sapper a click on it only walks there)
    const hover = this.pick((q) => (q.kind === 'interactable' && q.interactKind !== 'bomb') || q.kind === 'vehicle');
    if (hover) {
      if (hover.climbable || hover.type === 'climbable') return sel.some((c) => c.role === 'greenberet') ? { id: 'climb' } : { id: 'climb', forbidden: true };
      // a vehicle nobody selected may get into (the Marine must board the raft first, full, crewed): refused cursor
      if (hover.kind === 'vehicle') { const h = boardingHint(hover, sel, w); return { id: 'activate', forbidden: !!h && !h.ok }; }
      return { id: 'activate' };
    }
    return { id: 'move' };
  }

  /**
   * A scripted scope instead of the pointer's (video mode's Sniper before a shot: debug/walkthrough-scope.js): `fn` is
   * read once per drawn frame, while the frame is drawn, and returns the lens state (lensState's shape, plus `scale` of
   * the ring and `flash`) or null (no scope this frame). null: the pointer's cursor again.
   * @param {(() => object|null)|null} fn
   */
  setScripted(fn) {
    this.scripted = typeof fn === 'function' ? fn : null;
    if (!this.scripted) { this.root.classList.remove('scripted'); this._lens = null; }
  }

  /**
   * Scope magnifier input for this frame (game.render calls it right after the world frame, before the HUD
   * update): null unless the sniper scope cursor is up over the game view. Valid shot → the enemy under the
   * cursor is passed for the highlight. Touch: a finger's pointer moves set `pos` like the mouse's (the listener in the
   * constructor takes every pointer type), so the lens is where the finger is, and stays where it last was.
   * @returns {{x:number, y:number, radius:number, bad:boolean, target:any, time:number, sway:boolean, range:number|null}|null}
   */
  lensState() {
    this.sightArea = null;
    let sc = null;
    try { sc = this.scripted?.() || null; } catch { sc = null; }
    // Keep the sight cue running under the flight for a quick follow-up
    // shot, without drawing a second magnified view over the round.
    if (this.hud.game?.cameraController?.bulletCam?.mix) {
      this._pre = { native: true };
      return (this._lens = null);
    }
    // Keep stepping the director's aim cue in all views. Only a settled
    // shoulder camera should ever put a gun between the viewer and the map.
    if (sc && !atShoulder(this.hud.game.cameraController)) {
      this._pre = { native: true };
      return (this._lens = null);
    }
    if (sc) { this._pre = { id: 'scope', scripted: true }; return (this._lens = sc); }
    const r = (this._pre = this.resolve());
    if (r.id !== 'scope' || r.native) return (this._lens = null);
    const input = this.hud.game.input, tg = input?.targeting;
    // a finger does not hover (Input leaves touch pointers' moves alone) and the map pans under a parked one: the shot's
    // valid / no-shot state (dimmed glass, NO SHOT, no highlight) is read from where the scope is, this frame
    if (isTouchUI() && input?.targetCursorAt) r.forbidden = input.targetCursorAt(this.pos.x, this.pos.y) === 'forbidden';
    let target = null;
    try { target = tg ? input.resolveTarget?.(tg.def, this.pos.x, this.pos.y, tg.commando) || null : null; } catch { target = null; }
    const game = this.hud.game;
    const aim = !r.forbidden && sightPoint(game.cameraController, game.world, target);
    const c = tg?.commando;
    const gp = target || this.hud.game.cameraController?.screenToGround?.(this.pos.x, this.pos.y);
    const range = c && gp ? Math.hypot(gp.x - c.x, gp.z - c.z) : null;
    // Read chrome with the camera projection, before the HUD starts its DOM writes.
    if (this.hud.root && atShoulder(game.cameraController)) this.sightArea = sightArea(this.hud);
    return (this._lens = {
      x: aim?.x ?? this.pos.x, y: aim?.y ?? this.pos.y, area: this.sightArea,
      radius: Math.max(34, Math.min(innerHeight * .111, glassRadius(this.hud.scale || 1) * 1.24)),
      bad: !!r.forbidden, target: target?.kind === 'enemy' ? target : null, range,
      time: this.hud.clock || 0, sway: !this.hud.kit?.reducedMotion,
    });
  }

  /**
   * Aim point from a source that is not a pointer event (the video capture's, a gamepad): the scope, its magnifier and
   * the hover cursors all read `pos`, so this is the whole API. (A finger needs none of it: its pointer moves set `pos`.)
   * @param {number} x client px @param {number} y client px
   */
  setAim(x, y, over = true) {
    this.pos = { x, y, over: !!over };
  }

  /** Only the text belongs in the HUD. */
  _lensDom() {
    const s = this.hud.scale || 1;
    if (this.lens?.scale === s) return this.lens;
    this.lens?.root.remove();
    const root = el('div', 'lens', this.root);
    const rng = el('div', 'rng', root);
    this.lens = { root, rng, text: '', scale: s };
    return this.lens;
  }

  update() {
    const r = this._pre || this.resolve();
    this._pre = null;
    if (r.scripted && this._lens?.scripted) { this._scriptedUpdate(this._lens); this._markers(); return; }
    if (this.root.classList.contains('scripted')) { this.root.classList.remove('scripted'); this.current = null; }
    const show = !r.native;
    this.root.hidden = !show;
    document.body.classList.toggle('ui-softcursor', show);
    if (show) {
      if (this.current !== r.id || this._scale !== (this.hud.scale || 1)) {
        this.current = r.id;
        this._sprite(r.id === 'scope' ? 'target' : r.id);
      }
      const scope = r.id === 'scope';
      this.root.classList.toggle('bad', !!r.forbidden);
      this.forb.hidden = !r.forbidden || (scope && !!this.hud.game.scopeMagnifier?.stats.settled); // the shader draws the prohibition mark
      this.root.classList.toggle('blink', !!r.blink);
      this._lensUpdate(scope);
      const p = scope && this._lens && this.hud.game.scopeMagnifier?.stats?.settled ? this._lens : this.pos;
      this.root.style.transform = `translate(${p.x}px, ${p.y}px)`;
    } else {
      this.current = 'arrow';
      this._lensUpdate(false);
    }
    this._markers();
  }

  /** The scripted scope (setScripted) at its own point and scale; the pointer's soft cursor is not drawn meanwhile. */
  _scriptedUpdate(L) {
    this.root.hidden = false;
    this.root.classList.add('scripted');
    if (this.current !== 'scope' || this._scale !== (this.hud.scale || 1)) { this.current = 'scope'; this._sprite('target'); }
    this.root.classList.remove('bad', 'blink');
    this.forb.hidden = true;
    this._lensUpdate(true);
    const k = Number.isFinite(L.scale) && L.scale > 0 ? L.scale : 1;
    this.root.style.transform = `translate(${L.x}px, ${L.y}px)${k !== 1 ? ` scale(${k.toFixed(3)})` : ''}`;
  }

  /** The live glass carries the wire and no-shot mark. Keep only the distance label in the HUD. */
  _lensUpdate(scope) {
    const L = this._lens, on = !!(scope && L && this.hud.game.scopeMagnifier?.stats?.settled);
    // A slow stream keeps the ordinary target pointer usable. Never
    // show a detached reticle or a flat gun while the pose is in flight.
    if (scope) this.root.dataset.cursor = on ? 'scope' : 'target';
    this.root.classList.toggle('lens', on);
    if (!on) {
      if (this.lens) this.lens.root.hidden = true;
      return;
    }
    const d = this._lensDom();
    const radius = opticRadius(this.hud.game.cameraController, L.radius);
    d.root.style.setProperty('--glass', radius+'px');
    d.root.hidden = false;
    const m = L.range == null ? '' : `${Math.round(L.range)} m`;
    const text = L.bad && L.target ? `NO SHOT${m ? ` · ${m}` : ''}` : m;
    if (text !== d.text) {
      d.rng.textContent = d.text = text;
      d.width = d.rng.offsetWidth;
      d.height = d.rng.offsetHeight;
    }
    const a = this.sightArea;
    const p = a && sightLabel(a, L, radius, d.width, d.height);
    if (a) { a.radius = radius; a.range = p; }
    // Scripted footage retains its own scale and original CSS placement.
    d.rng.style.visibility = a && !p ? 'hidden' : '';
    d.rng.style.left = p ? `calc(50% + ${p.left + d.width/2 - L.x}px)` : '';
    d.rng.style.top = p ? `calc(50% + ${p.bottom - L.y}px)` : '';
  }

  /** Show sprite `id`: the rendered cursor (+ its blink / out-of-range frame), else the SVG sketch. */
  _sprite(id) {
    const art = cursorArt(id) || (!CURSORS[id] && cursorArt('target'));
    // cursors are 32 ref px, scaled with the HUD (review: a fixed 32-CSS-px cursor was half the HUD's
    // scale at 1080p and a third of it at 4K)
    const s = (this._scale = this.hud.scale || 1);
    const k = (UI.cursorSize / 32) * s;
    this.root.dataset.cursor = id;
    this.root.style.setProperty('--cs', String(s));
    if (art) {
      this.sprite.innerHTML = iconHTML(art.art, { fb: `cursor/${id}`, scale: s }) + (art.alt ? iconHTML(art.alt, { cls: 'alt', scale: s }) : '');
      this.root.style.setProperty('--cw', `${art.box[0] * k}px`);
      this.root.style.setProperty('--ch', `${art.box[1] * k}px`);
      this.root.style.setProperty('--hx', `${art.hot[0] * k}px`);
      this.root.style.setProperty('--hy', `${art.hot[1] * k}px`);
      return;
    }
    const spec = CURSORS[id] || CURSORS.target;
    const size = (spec.size || UI.cursorSize) * s;
    this.sprite.innerHTML = spec.svg;
    this.root.style.setProperty('--cw', `${size}px`);
    this.root.style.setProperty('--ch', `${size}px`);
    this.root.style.setProperty('--hx', `${(spec.hot[0] / (spec.size || 32)) * size}px`);
    this.root.style.setProperty('--hy', `${(spec.hot[1] / (spec.size || 32)) * size}px`);
  }

  /** §5.3 destination sparkle at a world point for 0.6 s (two rendered frames, BEL ESTRELLA1/2). */
  marker(x, z) {
    const m = el('div', 'ui-sparkle', this.hud.root);
    m.innerHTML = iconEntry('cursor/sparkle.a') ? iconHTML('cursor/sparkle.a', { fb: 'cursor/sparkle' }) + iconHTML('cursor/sparkle.b', { cls: 'alt', fb: 'cursor/sparkle' }) : SPARKLE;
    this.markers.push({ m, x, z, until: this.hud.clock + UI.moveMarkerTime });
  }

  _showOrders() {
    return this.hud.game.input?.world?.rules?.puppet && !this.mode && !this._lens && !this.scripted;
  }

  // Only people with a valid HUD cue participate. Recheck eligibility at draw
  // time so a release, lost sight or new selection retires the outline immediately.
  orderRoots() {
    const roots = this._orderRoots ||= [];
    roots.length = 0;
    if (this._showOrders()) {
      visitOrderTargets(this.hud.game.input, (_kind, _x, _y, e) => {
        if (e.object3d && !e.scripted?.noXray) roots.push(e.object3d);
      }, true);
    }
    return roots;
  }

  _markers() {
    const now = this.hud.clock;
    // The E05 gatehouse obscures the keeper and his bridge switch even with the roof raised.
    // Let normal projection, LOS and picking win. These marks never intercept input.
    const pins = this.orderPins;
    let n = 0;
    if (this._showOrders()) {
      visitOrderTargets(this.hud.game.input, (mark, x, y) => {
        const elmt = pins[n] ||= el('div', 'hud-order-pin', this.hud.root);
        if (elmt.dataset.mark !== mark) elmt.dataset.mark = mark;
        elmt.style.transform = `translate(${x}px, ${y}px)`;
        if (elmt.hidden) elmt.hidden = false;
        n++;
      });
    }
    for (let i = n; i < pins.length; i++) if (!pins[i].hidden) pins[i].hidden = true;
    this.markers = this.markers.filter((k) => {
      if (now > k.until) {
        k.m.remove();
        return false;
      }
      const p = this.hud.game.cameraController?.worldToScreen?.(k.x, 0, k.z);
      if (p) k.m.style.transform = `translate(${p.x}px, ${p.y}px)`;
      k.m.classList.toggle('alt', Math.floor(now * 10) % 2 === 0);
      return true;
    });
  }

  dispose() {
    for (const off of this._offs || []) off();
    this.root.remove();
    for (const pin of this.orderPins) pin.remove();
    document.body.classList.remove('ui-softcursor');
  }
}

/** Knock-out cursor per BCD ability (rendered fist variants). */
export function fistVariant(abilityId = '') {
  if (/club|blackjack/i.test(abilityId)) return 'fist.blackjack';
  if (/chloro/i.test(abilityId)) return 'fist.chloroform';
  return 'fist';
}

/** Things the hand can take or operate (§5.3 pick-up hand). */
export function grabbable(q) {
  if (q.kind === 'interactable') return q.type !== 'climbable';
  if (q.kind === 'enemy' || q.kind === 'commando') return q.alive === false || q.state === 'stunned' || q.state === 'bound';
  return false;
}
