// No.4 Mk I(T) cheek, grip and heel sections in millimetres. The same
// contact profile is used in the eye, hero and tactical bands.
import { BufferGeometry, Float32BufferAttribute } from 'three';
import { skinIslands } from './body-kit.js';
import { contour } from './rifle-stock.js';

export const walnutStock = [
  [-341,-113,-18,19.4,18.6,22],[-299,-103,-16,20.1,19.6,24],
  [-226,-86,-9.5,20.8,20.4,25],[-173,-72,-3.6,20.2,19.8,23],
  [-151,-65,-2.4,19.5,19.1,20],[-132,-60.5,-5.2,18.8,18.3,18.5],
  [-121,-58.8,-5.6,18.2,16.9,17.5],
  ...[-109,-102,-78,-55,-35,-30].map(z=>{
    const y=-17+(z+75)*Math.tan(.35);
    return [z,y-25.44/Math.cos(.35),y+25.44/Math.cos(.35),17.94,16,16/Math.cos(.35)];
  }),
  [-22,-25.1,27.4,17.8,15.7,16]
];

export const buttPlate = [
  [-346,-111,-21,17.2,16.8,20],[-344,-113,-18,19.5,19,22],
  [-341,-113.1,-17.9,19.6,19,22]
];

const built = new WeakMap();

// The issued No.4 is a derivative of the Kar. Its 130 mm rectangular
// stock and separate cheek riser swept into the sleeve and face. Keep the
// sockets, action, barrel and atlas, replacing the four rear islands once.
export function tacticalNo4(source) {
  if (built.has(source)) return built.get(source);
  const { position:p, normal:n, uv:t } = source.attributes;
  if (!source.index || !p || !t || !n) return source;
  const part = skinIslands(source), omit = new Set();
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i);
    if (z < -.11 || (z < -.04 && p.getY(i) < -.02)) omit.add(part[i]);
  }
  if (omit.size !== 4) return source;
  const vertex = [], normal = [], uv = [], index = [];
  const remap = new Uint16Array(p.count);
  for (let i=0; i<p.count; i++) {
    if (omit.has(part[i])) continue;
    const x=p.getX(i), y=p.getY(i), z=p.getZ(i);
    // Raise the scope and the top of its mount to the existing sight line.
    const lens = y>.064;
    const tail = z<-.055 && y<.045;
    remap[i] = vertex.length / 3;
    vertex.push(x,y+(lens ? .010 : 0),tail ? -.046 : z);
    normal.push(n.getX(i),n.getY(i),n.getZ(i));
    uv.push(t.getX(i),t.getY(i));
  }
  for (const i of source.index.array) if (!omit.has(part[i])) index.push(remap[i]);

  // Use the interior of the same wood and steel atlas islands, with
  // longitudinal grain on the stock. The cap UVs follow the end face.
  function trim(sections, steel) {
    const base = vertex.length / 3;
    const piece = contour(sections,1,2,true);
    const { position:p, normal:n, uv:t } = piece.attributes;
    for (let i=0; i<p.count; i++) {
      const x=p.getX(i), y=p.getY(i), z=p.getZ(i);
      // Pitch the heel away from the blockier tactical clavicle.
      const k = Math.max(0,Math.min(1,(-z-226)/115));
      const pitch = .086, slope = pitch*k*k*(3-2*k);
      const nz = n.getZ(i)/(1-pitch*(y+113)*6*k*(1-k)/115);
      const nx = n.getX(i), ny = n.getY(i)-slope*nz;
      const len = Math.hypot(nx,ny,nz);
      vertex.push(x*.001,y*.001,(z+slope*(y+113))*.001);
      normal.push(nx/len,ny/len,nz/len);
      const cap = Math.abs(n.getZ(i)) > .999;
      if (steel && cap) uv.push(.854 + x*.0002, .507 + y*.0004);
      else if (steel) uv.push(.854 + (z+344)*.0005, .463 + .04*t.getX(i));
      else if (cap) uv.push(.571 + x*.0005, .518 + y*.0004);
      else uv.push(.546 + .05*t.getX(i), .445 + .000335*(z+341));
    }
    for (const i of piece.index.array) index.push(base+i);
  }
  trim([...walnutStock,[-12,-23.4,22.8,19.4,15,15],[29,-23.4,22.8,19.4,15,15]], false);
  trim(buttPlate, true);
  const dst = new BufferGeometry();
  dst.setAttribute('position',new Float32BufferAttribute(vertex,3));
  dst.setAttribute('normal',new Float32BufferAttribute(normal,3));
  dst.setAttribute('uv',new Float32BufferAttribute(uv,2));
  dst.setIndex(index);
  built.set(source,dst);
  return dst;
}
