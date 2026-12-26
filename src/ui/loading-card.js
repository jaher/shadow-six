/**
 * Field dispatch shown while a map loads. Only the selected operation requests
 * an image. Header, sketch and orders render before it is decoded.
 * @module ui/loading-card
 */
import { el } from './dom.js';
import { loadingPhotos } from './menu-model.js';
import { formatMissionDate } from './catalogue.js';
import { drawEurope } from './europe.js';
import { missionIntel } from './mission-intel.js';
import { operationSketch } from './operation-sketch.js';

const stages = {
  lighting: 'Setting the light', buildings: 'Buildings and cover', characters: 'Uniforms and equipment',
  vehicles: 'Vehicles', terrain: 'Terrain and water', units: 'Positioning the squad',
  finish: 'Preparing the first view', done: 'Final checks',
};

// Keep the print clear of people, vehicles and gun emplacements. On narrow
// screens the art runs along the top instead, with the print in its sky.
const foreground = new Set([
  'm00', 'm02', 'm03', 'm06', 'm07', 'm08', 'm10', 'm14', 'm15', 'm16', 'm17',
  'm18', 'b00', 'e03', 'e04', 'e05', 'e06', 'e08',
]);
const clearLeft = new Set([
  'm00', 'm01', 'm03', 'm05', 'm07', 'm09', 'm10', 'm11', 'm12', 'm14', 'm16', 'm18',
  'm19', 'm20', 'm21', 'b00', 'e01', 'e03', 'e04', 'e05', 'e06', 'e07',
]);

async function photograph(parent, def, c, id, mem) {
  const urls = loadingPhotos(def?.id ?? id, def?.theater || 'temperate');
  const cached = mem?.complete && mem.naturalWidth && urls.includes(mem.dataset?.url) ? mem.dataset.url : null;
  if (cached) {
    const base = el('img', 'exposed', parent);
    base.alt = '';
    base.src = cached;
  }
  for (const url of urls) {
    if (url === cached || !parent.isConnected) return;
    const image = new Image();
    image.alt = '';
    image.decoding = 'async';
    image.fetchPriority = 'high';
    image.src = url;
    try { await image.decode(); } catch { continue; }
    if (parent.isConnected) parent.append(image);
    return;
  }
  if (!parent.isConnected) return;
  const map = el('canvas', 'map', parent);
  map.width = 920;
  map.height = 740;
  drawEurope(map.getContext('2d'), map.width, map.height, c || def?.mapPos);
}

/** The progress label and fill always describe the same load. */
export function indicateLoad(view, fraction, stage, outcome = '') {
  const percent = Math.round(fraction * 100);
  const label = outcome || stages[stage] || 'Preparing the mission';
  if (view.stage.textContent !== label) view.stage.textContent = label;
  if (view.percent !== percent) {
    view.percent = percent;
    view.rule.setAttribute('aria-valuenow', String(percent));
    view.pct.textContent = 'LOADING ' + percent + '%';
  }
  const scale = fraction.toFixed(4);
  if (view.scale !== scale) {
    view.scale = scale;
    view.bar.style.transform = 'scaleX(' + scale + ')';
  }
}

export function renderDispatch(box, def, catalogue, info, number, backdrop, next) {
  const intel = missionIntel(def);
  const date = formatMissionDate(def?.date || catalogue?.date);
  const photo = el('div', 'dispatch-photo', box);
  void photograph(photo, def, catalogue, info.missionId, backdrop?.stillImg);
  const paper = el('div', 'dispatch-page', box);
  const head = el('div', 'dispatch-heading', paper);
  const brand = el('div', 'dispatch-unit', head);
  const emblem = el('img', null, brand);
  emblem.src = 'assets/ui/emblem.svg';
  emblem.alt = '';
  el('span', null, brand, 'Shadow Six');
  el('span', 'dispatch-campaign', head, def?.campaign === 'BCD' ? 'Lights Out' : 'Behind Enemy Lines');
  const main = el('div', 'dispatch-main', paper);
  const col = el('div', 'dispatch-copy', main);
  const meta = el('div', 'dispatch-meta', col);
  el('b', null, meta, number ? 'Mission ' + String(number).padStart(2, '0') : (def ? 'Training' : 'Field archive'));
  if (date) el('span', null, meta, date);
  const title = def?.title || catalogue?.title || info.title || 'Saved game';
  const h1 = el('h1', 'dispatch-title', col, title);
  h1.id = 'dispatch-title';
  if (title.length >= 19) h1.classList.add('long');
  if (def) {
    el('p', 'dispatch-place', col, catalogue?.place || def.place || def.subtitle);
    if (intel.text) el('p', 'dispatch-brief', col, intel.text);
    if (intel.orders.length) {
      const orders = el('ol', 'dispatch-orders', col);
      orders.setAttribute('aria-label', 'Mission objectives');
      for (const order of intel.orders) el('li', null, orders, order);
      const plot = el('figure', 'dispatch-plot', main);
      if (foreground.has(def.id)) plot.classList.add('dispatch-high');
      if (clearLeft.has(def.id)) plot.classList.add('dispatch-left');
      const sketch = el('canvas', null, plot);
      sketch.setAttribute('role', 'img');
      sketch.setAttribute('aria-label', 'Sketch of the mission area. Red circles mark key locations.');
      operationSketch(sketch, def, intel.marks);
      const caption = el('figcaption', null, plot);
      el('span', null, caption, 'Grid ' + def.size.join(' × ') + ' m');
      el('b', null, caption, 'N');
    }
  }
  const tipRow = el('div', 'dispatch-intel', paper);
  el('b', null, tipRow, 'Field tip');
  const tipHost = el('div', 'mk-tiphost', tipRow);
  const nt = el('button', 'mk-nexttip', tipRow, 'Next tip');
  nt.type = 'button';
  nt.setAttribute('aria-keyshortcuts', 'ArrowRight');
  nt.addEventListener('click', e => { e.stopPropagation(); next(); });
  const foot = el('div', 'mk-loadbar', paper);
  const rule = el('div', 'rule', foot);
  rule.setAttribute('role', 'progressbar');
  rule.setAttribute('aria-label', 'Mission loading progress');
  const bar = el('div', 'fill', rule);
  const pct = el('span', 'pct', foot);
  const stage = el('span', 'dispatch-stage', foot);
  stage.setAttribute('role', 'status');
  const size = el('span', 'mb', foot);
  const prompt = el('button', 'press', foot);
  prompt.type = 'button';
  const view = { rule, bar, pct, stage, size, prompt, tipHost };
  indicateLoad(view, 0);
  return view;
}

/** Keep the painted card above the first visible frame without taking input or delaying play. */
export function dissolveDispatch(card) {
  if (!card?.isConnected) return;
  card.inert = true;
  card.setAttribute('aria-hidden', 'true');
  card.removeAttribute('role');
  card.removeAttribute('aria-labelledby');
  card.querySelector('.dispatch-title')?.removeAttribute('id');
  card.className = 'mk-dispatch dispatch-out';
  document.body.append(card);
  setTimeout(() => card.remove(), 280);
}
