/** Welded pen mesh. Keep each authored box as the geometry measured by play. */
import * as THREE from 'three';
import { setGameplayGeometry } from '../engine/gameplay-geometry.js';
import { scopedMemo } from '../engine/scoped-assets.js';
import { ironFinish } from './wire-stock.js';

const finishes = new Map();
function finish() {
  return scopedMemo('wire:pen', finishes, 'stock', () => {
    const m = ironFinish('pen',false);
    m.name = 'wire:pen';
    m.vertexColors = true;
    m.userData.dressing = true;
    return m;
  }, { free: m => m.dispose() });
}

// Profile stations are radius, height relative to the member centre,
// and the contact darkening in the rolled lip or behind a socket.
export function penStock(mesh, kind, phase) {
  const reference = mesh.geometry, { width, height } = reference.parameters;
  const horizontal = kind === 'rail' || kind === 'strand';
  const half = (horizontal ? width : height)/2;
  const pos = [], uv = [], color = [], normal = [], index = [];
  function tube(n, stations) {
    let v = phase, prev;
    // Use section tangents for the normals. Otherwise the long tube
    // outweighs a narrow lip and the UV seam dents the silhouette.
    const slopes = stations.slice(1).map(([r,y],i) =>
      new THREE.Vector2(y-stations[i][1],stations[i][0]-r).normalize());
    for (const [j,station] of stations.entries()) {
      const [r,y,value=1] = station;
      const t = slopes[Math.max(0,j-1)].clone().add(slopes[Math.min(slopes.length-1,j)]).normalize();
      const k = pos.length/3;
      if (prev) v += Math.hypot(r-prev.r,y-prev.y)/.30;
      for (let i=0; i<=n; i++) {
        const a = 2*Math.PI*(i%n)/n, sx = Math.sin(a), sz = Math.cos(a);
        pos.push(sx*r,y,sz*r);
        normal.push(sx*t.x,t.y,sz*t.x);
        uv.push(phase + i/n + .13*v,v);
        color.push(value,value,value);
        if (prev && i) {
          const q = k+i;
          index.push(q-n-2,q-n-1,q-1, q-n-1,q,q-1);
        }
      }
      prev = {r,y};
    }
  }
  if (kind === 'socket') {
    // Two perpendicular sides used to draw identical corner posts.
    // The second side now supplies the clamp at each rail joint.
    for (const y of [.08-half,half-.05]) tube(16, [
      [.037,y-.028,.36],[.047,y-.027,.57],[.050,y-.023],[.050,y+.023],[.047,y+.027],[.037,y+.028,.42],
    ]);
  } else if (kind === 'post') {
    tube(16, [
      [.041,-half-.024,.42],[.041,-half+.18,.88],[.041,half-.024],
      [.045,half-.019],[.045,half-.009],[.041,half-.003],[.036,half],
      [.032,half-.005,.68],[.032,half-.015,.33],[.032,half-.15,.08],
    ]);
  } else if (kind === 'rail') tube(12, [[.026,-half],[.026,half]]);
  else {
    // The vertical stays seat in both rails. The two runs overlap by
    // 3 mm at their welds instead of presenting coplanar square faces.
    const stay = kind === 'stay';
    tube(8, [[.0055,-half+(stay ? .08 : 0),.79],[.0055,half+(stay ? .05 : 0),.79]]);
  }
  const g = new THREE.BufferGeometry();
  g.name = 'pen:'+kind;
  g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.setAttribute('color',new THREE.Float32BufferAttribute(color,3));
  g.setIndex(index);
  g.setAttribute('normal',new THREE.Float32BufferAttribute(normal,3));
  if (horizontal) g.rotateZ(-Math.PI/2);
  if (kind === 'stay' || kind === 'strand') g.translate(0,0,kind === 'stay' ? .004 : -.004);
  setGameplayGeometry(g,reference);
  mesh.geometry = g;
  mesh.material = finish();
  return mesh;
}
