/**
 * The display check must work without a GPU or a live Game. The regular
 * launch never waits for the panel, the photo or the optional WebGPU test.
 */
import { el } from './dom.js';
import { loadingPhotos } from './menu-model.js';
import { checkWebGPU, openSurface, startupChoices } from '../engine/startup-graphics.js';

const errors = {
  blocked: 'WebGL 2 couldn’t start. Close other 3D tabs or enable graphics acceleration in the browser and try again.',
  buffers: 'The map needs depth and stencil buffers. Try the system GPU or a different browser.',
  lost: 'Graphics memory was lost while opening the display. Close other 3D tabs, choose Low and try again.',
};
const deviceStatus = {
  unavailable: 'WebGPU unavailable',
  adapter: 'No WebGPU adapter',
  device: 'WebGPU device unavailable',
  ready: 'WebGPU device available',
  timeout: 'WebGPU check timed out',
};

function selector(parent, label, name, values, selected) {
  const row = el('label', 'graphics-field', parent);
  el('span', '', row, label);
  const select = el('select', '', row);
  select.name = name;
  for (const [value, text] of values) el('option', '', select, text).value = value;
  select.value = selected;
  return select;
}

function setup(initial, mission, preserveDrawingBuffer, reason) {
  const section = el('section', 'screen graphics-setup', document.getElementById('app'));
  section.setAttribute('aria-labelledby', 'graphics-title');
  const panel = el('div', 'graphics-panel', section);
  const plate = el('div', 'graphics-plate', panel);
  // A known mission id selects its existing dispatch. Plain CSS is enough
  // for diagnosis on a restricted browser with the picture blocked.
  const photo = el('img', '', plate);
  photo.alt = '';
  photo.onerror = () => photo.remove();
  photo.src = loadingPhotos(mission || 'm15')[0];
  const form = el('form', 'graphics-options', panel);
  el('div', 'graphics-call', form, 'SHADOW SIX');
  el('h1', '', form, 'Graphics setup').id = 'graphics-title';
  const message = el('p', 'graphics-report', form);
  message.setAttribute('role', 'status');
  const renderer = selector(form, 'Renderer', 'renderer', [
    ['auto', 'WebGL 2 · Prefer fast GPU'],
    ['webgl2', 'WebGL 2 · System default'],
    ['low-power', 'WebGL 2 · Power saver'],
  ], initial.mode);
  const preset = selector(form, 'Quality', 'quality', [
    ['auto', 'Auto'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra'],
  ], initial.quality);
  const status = el('p', 'graphics-probe', form, 'Checking graphics support…');
  status.setAttribute('aria-live', 'polite');
  const submit = el('button', '', form, 'Continue');
  submit.type = 'submit';

  function update(problem) {
    message.textContent = problem ? errors[problem] : 'Choose a GPU preference and quality for this session. Saved settings stay unchanged.';
    form.classList.toggle('graphics-warning', !!problem);
    if (problem) {
      submit.textContent = 'Try again';
      message.tabIndex = -1;
      message.focus({ preventScroll: true });
      section.scrollTop = 0;
    } else renderer.focus();
  }
  update(reason);
  checkWebGPU(navigator).then((state) => {
    if (section.isConnected) status.textContent = deviceStatus[state] + '. Only WebGL 2 is required.';
  });
  return new Promise((resolve) => {
    form.onsubmit = (e) => {
      e.preventDefault();
      const surface = openSurface({ mode: renderer.value, preserveDrawingBuffer });
      if (!surface.canvas) { update(surface.reason); return; }
      section.remove();
      resolve({ ...surface, quality: preset.value });
    };
  });
}

export function prepareGraphics(params, preserveDrawingBuffer) {
  const choices = startupChoices(params);
  const link = document.getElementById('graphics-link');
  if (link) link.remove();
  const viaLink = location.hash === '#graphics';
  let failure;
  if (!viaLink && !choices.setup) {
    const first = openSurface({ mode: choices.mode, preserveDrawingBuffer });
    if (first.canvas) return { ...first, quality: choices.quality };
    failure = first.reason;
  }
  if (viaLink) {
    try { history.replaceState(history.state, '', location.pathname + location.search); } catch { /* file view */ }
  }
  return setup(choices, params.get('mission'), preserveDrawingBuffer, failure);
}
