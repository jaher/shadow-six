// Bind-space kit in metres. Merge each rigid assembly once, including the hardware.
import { chestKit } from './chest-kit.js';
import { haversack } from './haversack.js';

export function fieldKit(h,id,weather,detail,compact = false) {
  const kit = [];
  const sk = h.parts.LOD0.skeleton, spine = h.bones.spine_03;
  const index = sk.bones.indexOf(spine);
  if (index >= 0 && ['greenberet','sapper','driver','sniper'].includes(id)) {
    const matrix = sk.boneInverses[index].clone().multiply(h.parts.LOD0.bindMatrix);
    const height = h.info.eyeL[2]*.759;
    kit.push(haversack(spine,matrix,height,id === 'sapper',weather,detail,compact));
    if (id === 'sapper' && !compact) kit.push(chestKit(spine,matrix));
  }
  return kit;
}
