/**
 * Mission loading, including saved games, the direct route and the normal briefing.
 * A cold load shows the dispatch immediately. A warm restart has a short fade and
 * only reveals the dispatch if the rebuild is slow. Neither path waits for art.
 * @module ui/loading
 */

import { hasQuickSave, quickLoad as storeQuickLoad, loadSlot as storeLoadSlot, loadAutoSave, SAVE_KEY, AUTOSAVE_KEY, migrateSnapshot } from '../save.js';
import { el } from './dom.js';
import { dissolveDispatch, indicateLoad, renderDispatch } from './loading-card.js';
import { easeProgress, pickTip } from './menu-model.js';
import { catalogueEntry } from './catalogue.js';
import { TIPS, loadSeen, markSeen } from './tips.js';
import { getMission } from '../missions/index.js';
import { isTouchUI } from './touch.js';
import { sessionCache } from '../engine/asset-cache.js';
import { DownloadMeter, formatDownload } from '../engine/download-meter.js';
import { loadScreenDown } from '../engine/post-load.js';

/**
 * A warm (cached) reload taking longer than this shows the loading card after all. Restarts take ~0.6–1 s on a desktop
 * (more on a busy machine or a phone): a short black fade reads as instant, a card flashing up for a few frames does not.
 */
const WARM_CARD_MS = 1500;
/** The loading card stays up at least this long once shown (a late warm card closes as soon as that is met). */
const CARD_MIN_MS = 400;

// Look up the same migrated id as the save reader. In-memory saves may not
// have persistent metadata, in which case keep the generic title.
function savedMission(key) {
  try { return migrateSnapshot(JSON.parse(localStorage.getItem(key) || 'null'))?.mission; }
  catch { return null; }
}

export class Loading {
  constructor(hud) {
    this.hud = hud;
    this.active = false;
    this.seen = loadSeen();
  }

  /**
   * Show the screen, run `work()` (a Promise), then wait for a key (or continue after 400 ms when `auto`).
   * @param {{missionId?:string|number, title?:string, auto?:boolean, brief?:boolean, direct?:boolean}} info brief: open the briefing after
   * @param {() => Promise<any>} work
   */
  async run(info, work) {
    const hud = this.hud, kit = hud.kit;
    const def = getMission(info.missionId);
    const id = def?.id ?? info.missionId;
    const c = catalogueEntry(id) || {};
    const n = hud.game.flow?.numberOf(id) || c.n;
    let shown = 0, target = 0, raf = 0, last = 0, tipT = 0, done = false, cont = null, real = null, dlAt = 0, dlShown = '';
    let view, size, card;
    const dlMeter = new DownloadMeter(); // the figures line's tracker, fed by every progress event
    const offProgress = hud.game.events?.on?.('mission:progress', (e) => { real = e; dlMeter.note(e.dlBytes ?? e.bytes ?? 0, e.dlTotal ?? null); });
    const tipOf = () => pickTip(TIPS, { theater: def?.theater, mission: id, seen: this.seen, rnd: Math.random() });
    const showTip = (first) => {
      const t = tipOf();
      if (!t || !view) return;
      markSeen(this.seen, t.id);
      const tip = el('div', 'mk-tip');
      el('p', 'mk-typed', tip, t.text);
      view.tipHost.replaceChildren(tip);
      if (!first) {
        kit.sound.play('paper');
        if (!kit.reducedMotion) tip.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 180 });
      }
      tipT = 0;
    };
    const tick = (now) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.1, (now - (last || now)) / 1000);
      last = now;
      // Unknown progress stays at zero. Reserve the last step for the bounded
      // portrait and audio wait. Work cannot run ahead of actual stage events.
      if (real) target = Math.max(target, Math.min(0.97, real.p));
      // the size line: live download figures (MB down / to go · smoothed bandwidth · ETA, engine/download-meter.js)
      // while bytes are moving — repainted at ~4 Hz, textContent only; a cache-served load keeps the plain counter
      if (size && real?.bytes && real.files && real.cached >= real.files * 0.9) size.textContent = `${(real.bytes / 1e6).toFixed(1)} MB · FROM CACHE`;
      else if (size && dlMeter.bytes > 0 && now - dlAt >= 250) {
        dlAt = now;
        const s = formatDownload(dlMeter);
        if (s !== dlShown) { dlShown = s; size.textContent = s; }
      }
      else if (size && warm && !real?.bytes) size.textContent = 'FROM CACHE';
      shown = easeProgress(shown, target, dt);
      indicateLoad(view, shown, real?.stage);
      tipT += dt;
      if (tipT > 8) showTip(false);
    };
    // warm: this mission's assets are in the session cache (restart, quick load, load of the same mission). The card
    // only appears if the rebuild turns out slow; otherwise a short fade covers the swap (no loading screen).
    const warm = !!id && sessionCache.missions.includes(id);
    let opened = false, veil = null;
    this.active = true;
    this.lastRun = { warm, card: false };
    const openCard = () => {
      if (opened) return;
      opened = performance.now() || 1;
      veil?.remove(); // a slow warm load: the card replaces the fade
      this.lastRun.card = true;
      kit.open({
        id: 'loading', bg: 'paper', className: 'mk-loading mk-dispatch', scrim: false, hints: false,
        render: (box, _menu, element) => {
          card = element;
          card.setAttribute('aria-labelledby', 'dispatch-title');
          view = renderDispatch(box, def, c, info, n, hud.backdrop, () => showTip(false));
          size = view.size;
          showTip(true);
        },
        onKey: (e) => {
          if (e.code === 'ArrowRight' || e.code === 'BracketRight') { showTip(false); return true; }
          if (done && cont) cont();
          return true;
        },
        onBack: () => { if (done && cont) cont(); return true; },
        onClick: () => { if (done && cont) cont(); },
      }, { reset: true });
      hud.backdrop?.setMode('paper');
      raf = requestAnimationFrame(tick);
    };
    let slow = 0;
    if (warm) {
      veil = el('div', 'mk-veil', document.body);
      veil.style.cssText = 'position:fixed;inset:0;background:#000;opacity:0;transition:opacity .12s linear;z-index:9000;pointer-events:none';
      void veil.offsetWidth;
      veil.style.opacity = '1';
      slow = setTimeout(openCard, WARM_CARD_MS);
    } else openCard();
    let result;
    try {
      await new Promise((r) => setTimeout(r, warm ? 120 : 30)); // first paint (or the fade) before the heavy work
      result = await work();
      if (result && !info.direct) await this.settle(warm && !opened ? 2000 : 6000);
    } catch (err) {
      console.warn('[loading] failed', err);
      result = false;
    }
    clearTimeout(slow);
    if (!opened) {
      // instant: no card, no key prompt — lift the fade over the rebuilt mission (or its briefing)
      offProgress?.();
      this.active = false;
      if (result && info.brief && hud.game.state === 'briefing' && hud.def) hud.briefing.open(hud.def);
      loadScreenDown(); // what waited for the loading screen (engine/post-load.js) starts now
      const v = veil;
      v.style.opacity = '0';
      setTimeout(() => v.remove(), 160);
      return result;
    }
    veil?.remove();
    cancelAnimationFrame(raf);
    done = true;
    indicateLoad(view, result ? 1 : shown, null, result ? 'Ready' : 'Load failed');
    await new Promise((resolve) => {
      cont = resolve;
      // A cold load holds 100% for a moment. A late warm card only stays
      // until it has been up CARD_MIN_MS.
      if (info.auto !== false || !result) setTimeout(resolve, (warm || info.direct) ? Math.max(0, CARD_MIN_MS - (performance.now() - opened)) : CARD_MIN_MS);
      else {
        view.prompt.textContent = isTouchUI() ? 'Tap to continue' : 'Press any key';
        size.hidden = true;
      }
    });
    if (result && !kit.reducedMotion) dissolveDispatch(card);
    offProgress?.();
    this.active = false;
    kit.close();
    hud.backdrop?.setMode('off');
    if (result && info.brief && hud.game.state === 'briefing' && hud.def) hud.briefing.open(hud.def);
    // what waited for the loading screen starts now, while the briefing is read: the bodies' HD textures, the spoken
    // lines, the portraits' talking clips (engine/post-load.js)
    loadScreenDown();
    return result;
  }

  /** After the world is built: the talking portraits and the mission's decoded sounds (each bounded, never fails). */
  async settle(ms = 6000) {
    const hud = this.hud, a = hud.game.audio;
    const jobs = [hud.portraitsReady, a?.engine ? a.preloading : null].filter(Boolean).map((p) => Promise.resolve(p).catch(() => null));
    if (!jobs.length) return;
    let timer;
    await Promise.race([Promise.all(jobs), new Promise((ok) => { timer = setTimeout(ok, ms); })]);
    clearTimeout(timer);
  }

  /** MISSION SELECT → "(S)TART WITHOUT BRIEFING". */
  async startDirect(id) {
    const hud = this.hud;
    hud.closeAll();
    // no briefing: the loaded mission passes through 'briefing' — keep the music silent until the start stinger
    const ok = await this.run({ missionId: id, auto: false }, () => (hud.game.flow ? hud.game.flow.startMission(id) : hud.game.loadMission(id))
      .then(() => { hud.game.audio?.music?.(null); return true; }));
    if (!ok) return hud.game.quitToTitle?.();
    hud.briefing.close();
    hud.game.flow ? hud.game.flow.begin() : hud.game.start();
  }

  async loadSlot(i, s) {
    this.hud.menus.close(false);
    const ok = await this.run({ missionId: s?.mission, title: s?.name }, () => storeLoadSlot(this.hud.game, i));
    this.hud.message(ok ? 'GAME LOADED.' : 'LOAD FAILED.', ok ? 'info' : 'warn');
    if (!ok && !this.hud.world) this.hud.screens.openMain();
    return ok;
  }

  async quickLoad() {
    if (!hasQuickSave()) return false;
    this.hud.menus.close(false);
    const mission = savedMission(SAVE_KEY);
    const ok = await this.run({ missionId: mission ?? this.hud.def?.id, title: 'QUICK SAVE' }, () => storeQuickLoad(this.hud.game));
    if (!ok && !this.hud.world) this.hud.screens.openMain();
    return ok;
  }

  async autoLoad() {
    this.hud.menus.close(false);
    const ok = await this.run({ missionId: savedMission(AUTOSAVE_KEY), title: 'AUTOSAVE' }, () => loadAutoSave(this.hud.game));
    if (!ok && !this.hud.world) this.hud.screens.openMain();
    return ok;
  }

  /** RESTART MISSION (confirmed): reload and brief again. */
  async restart() {
    const id = this.hud.def?.id ?? this.hud.game.missionDef?.id;
    if (id == null) return;
    this.hud.menus.close(false);
    await this.hud.startMission(id);
  }
}
