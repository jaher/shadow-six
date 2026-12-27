// Bind-space kit in metres. Merge each rigid assembly once, including the hardware.
import { chestKit } from './chest-kit.js';
import { haversack } from './haversack.js';
import { packFrame } from './characters/pack-fit.js';

export function fieldKit(h,id,weather,detail,compact = false) {
  const kit = [];
  const spine = h.bones.spine_03, frame = packFrame(h,id);
  if (frame) {
    kit.push(haversack(spine,frame,id,weather,detail,compact));
    if (id === 'sapper' && !compact) {
      const mesh = h.parts.LOD0, sk = mesh.skeleton;
      const matrix = sk.boneInverses[sk.bones.indexOf(spine)].clone().multiply(mesh.bindMatrix);
      kit.push(chestKit(spine,matrix));
    }
  }
  return kit;
}
