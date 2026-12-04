/**
 * Top bar (design-spec §6.1–6.3): portraits packed from the left at a 65 ref-px pitch (frame 62×44, face 40×40,
 * recessed 9×37 health slot with a 6×34 rgb(104,0,0) fill draining from the top, skull at HP 0, softened grey
 * when unselected (full colour for the selected man, brass frame), state glyphs), warning flashes (§6.2), the
 * talking-portrait slot + speaker card (§6.3) and the right-hand icons: "?", movie camera (tracking), eye (cone
 * tool) and the siren lamp (the stance toggle lives at the bottom, left of the hand: stance-button.js).
 * @module ui/topbar
 */

import { getPortraitURL, portraitPhotoURL, onPortraitPhotos } from '../art/portraits.js';
import { TalkingPortraits } from './talking-portraits.js';
import { perception } from '../ai/perception.js';
import { CONFIG } from '../config.js';
import { el, fromHTML, tip } from './dom.js';
import { GLYPHS, EYE_SVG } from './icons.js';
import { applyToolState, iconEntry, iconHTML, toolHTML, wireToolStates } from './icon-art.js';
import { EyeAnimator } from './eye-anim.js';
import { UI } from './ui-config.js';
import { ROLE_NAMES } from './catalogue.js';
import { CommandoWarnings } from './bcd-ui.js';

/** BCD guests' selection keys (bcd-plan §2; engine/input.js commandoForKey). */
const BCD_GUEST_KEY = Object.freeze({ tonino: 7, grethe: 8 });

/** Portrait state glyph for a commando (§6.1 table). */
export function portraitGlyph(c) {
  // bodies-design §C.5 / §C.7: a downed man shows how he is moved; a transporter how he moves a man
  if (c.downed || c.state === 'carried') {
    if (c.state === 'carried' && c.carriedBy) return c.carriedBy.carryMode === 'drag' ? 'dragged' : 'carried';
    if (c.downed) return 'downed';
  }
  if (c.carrying && c.carrying.kind !== 'interactable') return c.carryMode === 'drag' ? 'dragging' : 'carrying';
  if (c.state === 'jailed' || c.state === 'captured') return 'bars';
  if (c.state === 'inVehicle' || c.vehicle) return 'vehicle';
  if (c.buried) return 'shovel'; // before 'house': a buried man's state is 'hidden' too
  if (c.state === 'hidden' || c.hidden) return 'house';
  if (c.underwater || c.stance === 'dive') return 'bubbles';
  return '';
}

export class TopBar {
  /** @param {import('./hud.js').HUD} hud */
  constructor(hud) {
    this.hud = hud;
    this.root = el('div', 'hud-topbar', hud.root);
    this.row = el('div', 'hud-portraits', this.root);
    this.icons = el('div', 'hud-icons', this.root);
    this.card = el('div', 'hud-speaker-card', hud.root);
    this.card.hidden = true;
    this.cardImg = el('img', null, this.card);
    this.cardName = el('span', 'name', this.card);
    this.cardMouth = el('i', 'mouth', this.card);
    this.cards = new Map(); // unit → {p, ...}
    this.warn = new Map(); // unit id → {kind, until}
    this._seenT = 0;
    this._seen = new Set();
    this._buildIcons();
  }

  _buildIcons() {
    const h = this.hud;
    const i = this.icons;
    this.help = wireToolStates(tip(iconEntry('tool/help') ? fromHTML(`<button class="hud-icon hud-help">${toolHTML('tool/help')}<span class="lbl">?</span></button>`, null, i) : el('button', 'hud-icon hud-help', i, '?'), 'HELP (F1)'));
    this.help.addEventListener('click', () => h.menus.showHelp());
    this.camera = wireToolStates(tip(fromHTML(`<button class="hud-icon hud-camera">${toolHTML('tool/camera') || GLYPHS.camera}</button>`, null, i), 'TRACKING CAMERA'));
    this.camera.addEventListener('click', () => h.cursor.setMode(h.cursor.mode === 'track' ? null : 'track'));
    const lamp = iconEntry('tool/lamp.off') ? iconHTML('tool/lamp.off', { v: 'off' }) + iconHTML('tool/lamp.on', { v: 'on' }) : GLYPHS.lamp;
    this.lamp = tip(fromHTML(`<div class="hud-icon hud-lamp">${lamp}</div>`, null, i), 'ALARM');
    // the eye blinks (§6.1): the closed-lid render fades over the open eye and its state variants
    const eye = iconEntry('tool/eye.open') ? toolHTML('tool/eye.open') + iconHTML('tool/eye.closed', { cls: 'lid' }) : EYE_SVG;
    this.eye = wireToolStates(tip(fromHTML(`<button class="hud-icon hud-eye">${eye}</button>`, null, i), 'EYE: SHOW A VISION CONE'));
    this.eye.addEventListener('click', () => h.cursor.setMode(h.cursor.mode === 'eye' ? null : 'eye'));
    // the rendered eye lives: blinks, saccades, dilates under the pointer, looks at the cursor while armed (eye-anim.js)
    if (iconEntry('tool/eye.open')) {
      this.eyeAnim = new EyeAnimator(this.eye, { reducedMotion: () => !!h.kit?.reducedMotion, armed: () => h.cursor?.mode === 'eye' });
      this.eyeAnim.refresh(h.scale || 1);
    }
    this.eye.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      h.hideCones();
    });
    for (const b of i.querySelectorAll('button')) b.type = 'button';
    // a mission clock (`timer`, missions/setpieces.js: e08's FIRST LIGHT): its label and the time left, first in the row
    this.clock = el('div', 'hud-clock', null);
    i.insertBefore(this.clock, i.firstChild);
    this.clockLabel = el('span', 'lbl', this.clock);
    this.clockTime = el('span', 'time', this.clock);
    this.clock.hidden = true;
    this._clockSig = '';
  }

  /** The mission clock (world.missionTimer): shown while it runs, red in its warning stretch. */
  _updateClock(w) {
    const T = w?.missionTimer;
    const on = !!T && !T.done;
    const s = on ? Math.max(0, Math.ceil(T.remaining)) : 0;
    const warn = on && T.warn > 0 && T.remaining <= T.warn;
    const sig = on ? `${T.label}|${s}|${warn ? 1 : 0}` : '';
    if (sig === this._clockSig) return;
    this._clockSig = sig;
    this.clock.hidden = !on;
    if (!on) return;
    this.clockLabel.textContent = T.label;
    this.clockTime.textContent = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
    this.clock.classList.toggle('warn', warn);
  }

  /** (Re)build portraits for the world's commandos (then guests). */
  build(world) {
    this.row.replaceChildren();
    this.cards.clear();
    this.warn.clear();
    this.cardUnit = null; // (the last speaker of the previous mission: a unit holds its whole world)
    const order = CONFIG.units.selectOrder || [];
    // guests after the six: the BEL `guest` role and the BCD guests (bcd-plan §1.8: Tonino on key 7, Grethe on 8)
    const isGuest = (c) => (c.role === 'guest' || c.guest || order.indexOf(c.role) < 0 ? 1 : 0);
    const list = [...(world?.commandos || [])].sort((a, b) => isGuest(a) - isGuest(b) || (order.indexOf(a.role) - order.indexOf(b.role))
      || ((BCD_GUEST_KEY[a.role] ?? 9) - (BCD_GUEST_KEY[b.role] ?? 9)));
    for (const c of list) {
      const p = el('div', 'hud-portrait', this.row);
      p.dataset.unitId = String(c.id);
      p.dataset.role = c.role;
      tip(p, `${(ROLE_NAMES[c.role] || c.name || 'Guest').toUpperCase()}${c.nickname ? ` "${c.nickname.toUpperCase()}"` : ''}`);
      const face = el('div', 'face', p);
      const img = el('img', null, face);
      img.alt = c.nickname || c.role;
      img.src = getPortraitURL(c.role, { size: 80 });
      const mouth = el('i', 'mouth', face);
      const skull = fromHTML(`<div class="skull">${iconHTML('stamp/skull', { mult: 2.5 }) || GLYPHS.skull}</div>`, null, face);
      const glyph = el('div', 'glyph', face);
      // §C.7 bleed-out ring + seconds (downed) and the green revive ring (while a medic works on him)
      const ring = fromHTML(`<svg class="downed-ring" viewBox="0 0 40 40" aria-hidden="true"><circle class="bleed" cx="20" cy="20" r="17" pathLength="1"/><circle class="rev" cx="20" cy="20" r="13" pathLength="1"/></svg>`, null, face);
      const secs = el('span', 'downed-secs', face);
      const slot = el('div', 'hud-portrait-slot', face); // §6.3 talking-portrait host (cross-team hook)
      slot.dataset.unitId = String(c.id);
      const hp = el('div', 'hp', p);
      const fill = el('i', null, hp);
      const key = order.indexOf(c.role);
      el('span', 'key', p, key >= 0 ? String(key + 1) : String((world?.rules?.guests && BCD_GUEST_KEY[c.role]) || 7));
      p.addEventListener('click', (e) => this.hud.selectFromPortrait(c, e));
      // `procedural`: built from the drawn stub because no photo still was registered yet — the refresh below
      // swaps in the photo when the manifest lands (a failed first probe no longer leaves the stub forever).
      this.cards.set(c, { p, img, fill, skull, glyph, slot, mouth, ring, secs, sig: '', glyphKey: '', procedural: !portraitPhotoURL(c.role) });
    }
    // A portrait built from the stub gets its photo when the stills register (late manifest, or a retry after a
    // failed first probe at boot): refresh only stub-built cards, never an img the talking-portrait attach has
    // already pointed at a poster / downed still (those are URLs, and the refresh would clobber the state).
    this._photoUnsub?.();
    this._photoUnsub = onPortraitPhotos((role) => this._refreshPortraitPhoto(role));
    if ([...this.cards.values()].some((r) => r.procedural)) {
      TalkingPortraits.probe({ base: this.hud.portraitsBase }); // no-op when resolved, shared promise when in flight, re-fetch when the first one failed
    }
  }

  /** Swap a stub-built portrait for its registered photo still (no-op when none, or already the poster). */
  _refreshPortraitPhoto(role) {
    const url = portraitPhotoURL(role);
    if (!url) return;
    for (const [c, r] of this.cards) {
      if (c.role !== role || !r.procedural || !r.img) continue;
      if (r.img.getAttribute('src') !== url) r.img.src = url;
      r.procedural = false;
    }
  }

  /** Release the photo-registration subscription (HUD.dispose). */
  dispose() {
    this._photoUnsub?.();
    this._photoUnsub = null;
  }

  portraitSlot(unitId) {
    for (const [c, r] of this.cards) if (c.id === unitId) return r.slot;
    return null;
  }

  portraitEl(unitId) {
    for (const [c, r] of this.cards) if (c.id === unitId) return r.p;
    return null;
  }

  /** Event-driven warning (ui:warning / unit:held / shot at). */
  flag(unit, kind, ttl = UI.warningTTL) {
    if (!unit) return;
    const now = this.hud.clock;
    const cur = this.warn.get(unit.id);
    const rank = { seen: 1, hurt: 2, held: 2 };
    if (cur && cur.until > now && rank[cur.kind] > rank[kind]) return;
    this.warn.set(unit.id, { kind, until: now + ttl });
  }

  /**
   * §C.7 downed portrait: desaturated, red pulsing frame (1 Hz; 2 Hz under the hurry mark), bleed-out ring + seconds,
   * green revive ring while a medic works on him.
   */
  _downedRing(c, r, down) {
    r.down = down;
    r.p.classList.toggle('downed', down);
    if (!down) { r.secs.textContent = ''; return; }
    const P = CONFIG.bodies.downed, t = Math.max(0, c.downed.t);
    r.p.classList.toggle('hurry', t <= P.hurry);
    r.ring.style.setProperty('--left', (t / P.bleedOut).toFixed(4));
    const rv = c.reviving ? Math.min(1, c.reviving.t / (c.reviving.dur || P.revive)) : 0;
    r.ring.style.setProperty('--rev', rv.toFixed(4));
    r.p.classList.toggle('reviving', rv > 0);
    const txt = String(Math.ceil(t));
    if (r.secs.textContent !== txt) r.secs.textContent = txt;
  }

  /** Commandos currently seen by any enemy (§6.2 blue glow; band rule via perception.canSee). */
  _computeSeen(world) {
    this._seen.clear();
    for (const c of world.commandos) {
      if (!c.alive || c.isVisibleToEnemies === false) continue;
      for (const e of world.enemies) {
        if (!e.alive || !e.vision) continue;
        let r = 'none';
        try {
          r = perception.canSee(e, c, world);
        } catch {
          r = 'none';
        }
        if (r !== 'none') {
          this._seen.add(c.id);
          break;
        }
      }
    }
  }

  /** Speaking animation for `unit` over `dur` seconds (§6.3 placeholder: mouth/level animation). */
  speak(unit, dur, level = 1) {
    const r = [...this.cards].find(([c]) => c === unit || c.id === unit?.id)?.[1];
    if (!r) return false;
    r.talkUntil = this.hud.clock + dur;
    r.p.classList.add('talking');
    r.p.style.setProperty('--talk', String(Math.max(0.3, Math.min(1, level))));
    this.cardImg.src = r.img.src;
    this.cardName.textContent = (ROLE_NAMES[unit.role] || unit.nickname || '').toUpperCase();
    this.cardUnit = unit;
    this.cardUntil = this.hud.clock + dur + UI.speakerLinger;
    // (from inside a sim tick the card is placed — and shown — by the next update: reading the layout after the tick's DOM
    // writes forces a whole layout mid-tick; shown before it is placed, it would sit a frame at the last speaker's place)
    if (this.hud.game?.inStep) { this._cardAt = r.p; return true; }
    this._cardAt = null;
    this._showCard(r.p);
    return true;
  }

  /** The speaker card at its portrait `p`, shown; then the HUD's onSpeakerCard hook (video mode keeps it off its bar). */
  _showCard(p) {
    this.card.style.left = `${p.offsetLeft}px`;
    this.card.hidden = false;
    this.card.classList.add('on');
    this.hud.onSpeakerCard?.();
  }

  /** Armed tool (eye / camera mode on) → its "active" render. */
  _armed(btn, on) {
    if (btn.classList.contains('armed') === on) return;
    btn.classList.toggle('armed', on);
    applyToolState(btn);
  }

  update(dt) {
    const hud = this.hud, w = hud.world, now = hud.clock;
    if (this._cardAt) { const p = this._cardAt; this._cardAt = null; if (this.cardUntil) this._showCard(p); }
    if (!w) return;
    const warnOn = hud.options.warnings;
    this._seenT -= dt;
    if (warnOn && this._seenT <= 0) {
      this._seenT = 0.2;
      this._computeSeen(w);
    }
    // BCD "Commando Warnings" (docs/bcd-plan.md §1.11): blue while seen, red flash while attacked (shots, hits)
    if (w.rules?.commandoWarnings && this._bcdWarn?.world !== w) { this._bcdWarn?.dispose(); this._bcdWarn = new CommandoWarnings(w); }
    for (const [c, r] of this.cards) {
      const f = Math.max(0, Math.min(1, c.hp / c.maxHp));
      const down = !!(c.alive && c.downed);
      const dead = !c.alive || (c.hp <= 0 && !down);
      const ev = this.warn.get(c.id);
      let warn = '';
      if (warnOn && !dead) {
        if (c.held || (ev && ev.until > now && (ev.kind === 'held' || ev.kind === 'hurt'))) warn = 'held';
        else if (this._seen.has(c.id) || (ev && ev.until > now && ev.kind === 'seen')) warn = 'seen';
        const bcd = this._bcdWarn?.world === w ? this._bcdWarn.state(c, warnOn) : null;
        if (bcd === 'red') warn = 'held';
        else if (bcd === 'blue' && !warn) warn = 'seen';
      }
      const g = dead ? '' : portraitGlyph(c);
      if (down || r.down) this._downedRing(c, r, down);
      const sig = `${Math.round(f * 34)}|${c.selected ? 1 : 0}|${dead ? 1 : 0}|${warn}|${g}`;
      if (sig !== r.sig) {
        r.sig = sig;
        r.fill.style.setProperty('--hp', f.toFixed(3)); // drains from the top, anchored at the bottom
        r.p.dataset.hp = f.toFixed(3);
        r.p.classList.toggle('selected', !!c.selected);
        r.p.classList.toggle('dead', dead);
        r.p.classList.toggle('warn-seen', warn === 'seen');
        r.p.classList.toggle('warn-held', warn === 'held');
        if (g !== r.glyphKey) {
          r.glyphKey = g;
          r.glyph.innerHTML = g ? iconHTML(`stamp/${g}`, { mult: g === 'bars' ? 2.5 : 1 }) || GLYPHS[g] : '';
          r.p.dataset.glyph = g;
        }
      }
      if (r.talkUntil && now > r.talkUntil) {
        r.talkUntil = 0;
        r.p.classList.remove('talking');
      }
    }
    if (this.cardUntil && now > this.cardUntil) {
      this.cardUntil = 0;
      this.card.classList.remove('on');
      this.card.hidden = true;
      this.hud.onSpeakerCard?.();
    }
    this.lamp.classList.toggle('on', !!(w.alarm?.lamp ?? w.alarm?.active));
    this._updateClock(w);
    this._armed(this.eye, hud.cursor.mode === 'eye');
    this.eyeAnim?.tick();
    this._armed(this.camera, hud.cursor.mode === 'track');
  }
}
