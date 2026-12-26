/**
 * Roll the burnt model inside the suspension frame. Its local +Z points along the chassis.
 * Keep the occupant sockets, ground scorch and simulation footprint out of this transform.
 */
import * as THREE from 'three';
import { convexHull } from '../world/placement-geom.js';

const sections = new WeakMap();

// Only points on the XY silhouette can touch the road during a roll. Collapse each
// 2 mm column to its two extrema before sorting, so a detailed wreck costs one
// vertex walk on first use, then a few dot products per frame. Read through the
// node matrices (quantised glTF, often with a translated and scaled mesh).
function section({ root, model }, lod) {
  if (sections.has(lod)) return sections.get(lod);
  // The burnt Blitz door is baked 36° open. Leave it ajar so the truck
  // cannot balance on the handle. Touch only this rolling instance, never
  // the shared template used to measure M07's static wreck_rf.
  if (model === 'opel_blitz_cargo_burnt' || model === 'opel_blitz_tanker_burnt')
    lod.getObjectByName('door_r')?.rotateY(-0.55);
  lod.updateWorldMatrix(true, true);
  const inv = root.matrixWorld.clone().invert(), m = new THREE.Matrix4(), p = new THREE.Vector3();
  const columns = new Map();
  let top = -Infinity, bottom = Infinity;
  lod.traverse((o) => {
    if (!o.isMesh || !o.visible) return;
    // Hide the flat tyre stains on the rolling mesh. The separate ground
    // decal stays horizontal even when the vehicle comes to rest on its roof.
    if (/^veh:tar(_halo)?$/.test(o.material.name)) { o.visible = false; return; }
    m.multiplyMatrices(inv, o.matrixWorld);
    const pos = o.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i).applyMatrix4(m);
      const x = p.x, y = p.y, key = Math.round(x * 500);
      top = Math.max(top, y);
      bottom = Math.min(bottom, y);
      const pair = columns.get(key);
      if (!pair) columns.set(key, [[x, y], [x, y]]);
      else if (y < pair[0][1]) { pair[0][0] = x; pair[0][1] = y; }
      else if (y > pair[1][1]) { pair[1][0] = x; pair[1][1] = y; }
    }
  });
  const data = { hull: convexHull([...columns.values()].flat()), centre: columns.size ? (top + bottom) * 0.5 : 0 };
  sections.set(lod, data);
  return data;
}

function lift(data, s, c) {
  let low = Infinity;
  for (let i = 0; i < data.hull.length; i++) {
    const p = data.hull[i];
    low = Math.min(low, s * p[0] + c * p[1]);
  }
  return data.hull.length ? -low : 0;
}

export function setWreckRoll(wreck, angle) {
  const { root, lods, lod, fading, weight } = wreck;
  const active = lods.get(lod);
  if (!active) return;
  const s = Math.sin(angle), c = Math.cos(angle);
  const data = section(wreck, active);
  let y = lift(data, s, c), centre = data.centre;
  if (fading) {
    // Match the same near/far mask as vehicle-lod. A simplified mirror or
    // wheel may end a few centimetres short of its full-detail counterpart.
    const other = section(wreck, lods.get(lod === 0 ? 2 : 0));
    const fraction = lod === 0 ? 1 - weight : weight;
    y += (lift(other, s, c) - y) * fraction;
    centre += (other.centre - centre) * fraction;
  }
  root.rotation.z = angle;
  root.position.set(s * centre, y, 0);
}
