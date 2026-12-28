/**
 * Mixed cargo E/F and the artillery stores used air gaps in the skid,
 * deck boards and bags. Work in kit metres before the footprint fit.
 * Keep the original measured positions and winding at every quality.
 */
import * as THREE from 'three';
import { gameplayGeometry, setGameplayGeometry } from '../engine/gameplay-geometry.js';

const fitted = new WeakSet();

// The two courses of soft sacks have distinct height ranges. Compress
// the bottoms and crowns against a common plane but keep the side folds.
export function sackHeight(y) {
  if (y < .206) return Math.max(0, Math.min(.18, (y - .018) * 1.53));
  return .18 + Math.max(0, y - .272) * 1.34;
}

export function fitLoadBearings(root, name, lod) {
  const dock = name === 'dock_cargo_e' || name === 'dock_cargo_f';
  if (dock && lod !== 0) return false; // Both lower models use the same bearing heights at export.
  if (!dock && !/^battery_stores_[abc]$/.test(name)) return false;
  root.updateMatrixWorld(true);
  let changed = false;
  root.traverse(mesh => {
    if (!mesh.isMesh || fitted.has(mesh.geometry)) return;
    const tag = mesh.material?.name?.split('~')[0];
    const sacks = dock && tag === 'kit:burlap_bag';
    const cover = name === 'battery_stores_a' && tag === 'kit:canvas';
    if (!sacks && !cover && tag !== 'kit:timber_grey') return;
    const src = mesh.geometry, p = src.attributes.position, tr = mesh.matrixWorld.elements;
    const grid = tr[5], y0 = tr[13];
    if (!(p.array instanceof Uint16Array) || p.normalized || grid <= 0 || grid > .001) return;
    const drawn = new THREE.BufferGeometry();
    const pos = new THREE.Uint16BufferAttribute(p.count * 3, 3);
    for (let i=0; i<p.count; i++) {
      const y = y0 + p.getY(i) * grid;
      // The intact three runners finish at 100 mm, the load starts at 135 mm.
      let h;
      if (sacks) h = sackHeight(y);
      // The separate canvas lid floated 10 mm above the tallest case
      // and stopped just short of joining its hanging end flap.
      else if (cover) h = (Math.abs(y - 1.37) < .001 || y > 1.40) ? y-.01 : y;
      else h = y < .105 ? y : y < .12 ? .100 : .135;
      pos.setXYZ(i, p.getX(i), Math.round((h - y0) / grid), p.getZ(i));
    }
    Object.assign(drawn.attributes, src.attributes);
    drawn.setAttribute('position',pos);
    drawn.setIndex(src.index);
    setGameplayGeometry(drawn, gameplayGeometry(src));
    fitted.add(drawn);
    mesh.geometry = drawn;
    changed = true;
  });
  return changed;
}
