import { actor as load } from '../../tools/characters/measure-heads.mjs';
import { showPortrait } from '../../src/art/portrait.js';
import { releaseWeapons } from '../../src/art/field-arms.js';

// Each iteration owns only its own cast. The paired tests keep both
// actors until the assertions finish, even in an exhaustive knife sweep.
export function withActors(fn) {
  return async (...args) => {
    const held = [];
    const actor = async (id, ...options) => actor.own(await load(id, ...options), id);
    actor.own = (h, id) => {
      held.push({ h, id });
      return h;
    };
    try {
      return await fn(actor, ...args);
    } finally {
      for (const { h, id } of held.reverse()) release(h, id);
    }
  };
}

export async function eachCast(rows, fn) {
  const run = withActors(fn);
  for (const row of rows) await run(row);
}

function release(h, id) {
  if (h.parts && h.portrait?.active) showPortrait(h, id, false);
  h.visor?.dispose();
  h.uniform?.dispose();
  for (const layer of h.portrait?.layers || []) {
    layer.mat.dispose();
    layer.custom?.dispose();
  }
  for (const mesh of h.portrait?.kit || []) {
    mesh.removeFromParent();
    if (!mesh.userData.sharedGeometry) mesh.geometry.dispose();
    mesh.material.dispose();
  }
  releaseWeapons(h.portrait);
  h.mixer?.stopAllAction();
  h.mixer?.uncacheRoot(h.object);
  h.object?.removeFromParent();
}
