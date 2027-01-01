// Keep the visible Marine off the bed as the soles rotate into fins.
// A pelvis depth alone cannot bound a leg half way between two poses.
import { Matrix4, Vector3 } from 'three';
import { visitSkin } from './characters/skin-min.js';
import { pavedPoint } from './pavement/footing.js';

const points = new WeakMap();
const identity = new Matrix4(), change = new Vector3();

// Support vertices for each bone, selected once on the actual body
// (including the toes, tips of the fins and the breathing bag). The
// order of the bind axes differs between suits, so use all octants.
export function bedSamples(mesh) {
  const geometry = mesh.geometry;
  let list = points.get(geometry);
  if (list) return list;
  const { position: p, skinIndex: b } = geometry.attributes;
  const extremes = [], shell = new Set(), cells = new Set();
  // A grid alone misses the breathing bag, bent sleeves and the edges of the fins.
  const fine = mesh.skeleton.bones.map(b => /^(spine_03|(lowerarm|foot|ball)_[lr])$/.test(b.name));
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const id = b.getX(i);
    const v = Math.round(x*40)*65536+Math.round(y*40)*256+Math.round(z*40);
    if (fine[id] || !cells.has(v)) { cells.add(v); shell.add(i); }
    const set = extremes[id] ||= new Array(27);
    let j = 0;
    for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) for (let w = -1; w <= 1; w++, j++) {
      if (!u && !v && !w) continue;
      const d = x*u + y*v + z*w;
      if (!set[j] || d > set[j].d) set[j] = { d, i };
    }
  }
  const corners = new Set(extremes.flat().map(p => p.i));
  for (const i of corners) shell.add(i);
  list = { all:Uint32Array.from(shell), hull:Uint32Array.from(corners) };
  points.set(geometry, list);
  return list;
}

export function bedY(world, x, z, y) {
  return world.roads?.net ? pavedPoint(world, x, z, y) : y;
}

export function clearBed(h, world, level, seat = 0, horizontal = false) {
  const t = world.terrain, body = h.parts?.LOD0;
  if (!t?.surfaceAt || !body?.isSkinnedMesh) return;
  const pb = h.bones.pelvis;
  h.object.updateWorldMatrix(true,true);
  body.updateMatrixWorld(true);
  // The 25 mm cells can miss a fold or the end of a bent fin by
  // several mm. Allow for that when buoyant, less on a planted boot.
  const gap = horizontal ? .012 : .004;
  let lift = -seat;
  visitSkin(body, identity, bedSamples(body).all, (x, y, z) => {
    // Include points that can enter the bed during the requested drop.
    if (y >= level + .24 - lift + gap) return;
    const bed = bedY(world, x, z, t.surfaceAt(x, z));
    if (bed < level + .24) lift = Math.max(lift, bed + gap - y);
  });
  if (lift) {
    change.setFromMatrixPosition(pb.matrixWorld);
    change.y += lift;
    pb.position.copy(pb.parent.worldToLocal(change));
  }
}
