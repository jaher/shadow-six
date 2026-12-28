// The original enemy variants draw height, width and head morphs separately.
// Fit on the neutral skin once. Keep the Head joint's pivot, facial UVs, hat,
// eyes and animation tracks together through all three skinned meshes.
import { measureCap } from '../visor-cap.js';

const cache = new WeakMap();
const { abs, max, tanh } = Math;

export function measureHead(geometry, eye) {
  if (!geometry || !eye) return null;
  if (cache.has(geometry)) return cache.get(geometry);
  const fit = measureCap(geometry, eye[2]);
  if (!fit) return null;
  const { position, _mask: mask } = geometry.attributes;
  // Lower edge of the jaw on the front centreline. The neck, kit, hands
  // and beard shell can all extend below it. Dimensions in millimetres.
  let chin = 0;
  for (let i=0; i<position.count; i++) {
    if (abs(position.getX(i)) > .022 || position.getZ(i) < -eye[1]-.029 ||
        mask.getX(i) < .5) continue;
    const below = eye[2]-position.getY(i);
    if (below<.165) chin = max(chin, below*1000);
  }
  if (chin<75) return null;
  const width = (fit.rx-5)*2, length = fit.top-12+chin;
  // Keep the centre of the ensemble close to one head in 7.4 and allow
  // the individual skulls to vary on either side. A soft limit preserves
  // differences between soldiers at the tails of the distribution.
  const stature = 1000*eye[2]+fit.top-12;
  const typical = stature/7.4, temple = 152*Math.sqrt(stature/1740);
  const sx = (temple+10*tanh((width-temple)/14))/width;
  const sy = (typical+11*tanh((length-typical)/22))/length;
  const head = { ...fit, width, length, chin, sx, sy };
  cache.set(geometry,head);
  return head;
}

// Keep each repeated actor's deterministic variation. A second unrestricted
// random scale here used to compound the extremes already in each mesh.
export function squadHeadScale(mesh, eye, jitter) {
  const head = measureHead(mesh?.geometry, eye);
  if (!head) return jitter;
  return [head.sx*(1+.45*(jitter[0]-1)),head.sy*(1+.48*(jitter[1]-1)),jitter[2]];
}
