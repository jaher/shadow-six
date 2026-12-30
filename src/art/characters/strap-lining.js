// The 4 mm shoulder webbing has separate UV islands for the outside,
// edge and lining. The exporter split twisted quads on opposite diagonals.
// Retriangulate a piercing lining to match its outer neighbour.
import { Ray, Vector3 } from 'three';

const fitted = new WeakSet();

export function fitStraps(tpl) {
  // Only the tropical and engineer 30/36 mm braces use this cut.
  // Do not interfere with the wider folded-back winter collar.
  if (!/^(afrika_v|engineer_v)/.test(tpl.info?.id) || fitted.has(tpl)) return;
  fitted.add(tpl);
  const g = tpl.gltf.scene.getObjectByName('LOD0')?.geometry;
  const p = g?.attributes.position, mask = g?.attributes._mask, index = g?.index?.array;
  if (!p || !mask || !index) return;
  const line = new Ray(), hit = new Vector3();
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), d = new Vector3();
  const read = (point, i) => point.fromBufferAttribute(p, index[i]);
  function opposite(i,j) {
    const gap = read(a,i).distanceToSquared(read(b,j));
    return gap > .0039**2 && gap < .0041**2;
  }
  for (let i=0; i+17 < index.length; i+=3) {
    const x = index[i], y = index[i+1], z = index[i+2], w = index[i+5];
    if (index[i+3]!==x || index[i+4]!==z || p.getY(x)<1.29 || mask.getY(x)<.5) continue;
    // Two inner triangles, two binding triangles, two outer triangles.
    const j = i+12;
    if (index[j+3]!==index[j] || index[j+4]!==index[j+2]) continue;
    if (!opposite(i,j+1) || !opposite(i+1,j) || !opposite(i+2,j+5) || !opposite(i+5,j+2)) continue;
    read(a,j); read(b,j+1); read(c,j+2); read(d,j+5);
    read(line.origin,i);
    const lengthSq = read(line.direction,i+2).sub(line.origin).lengthSq();
    line.direction.normalize();
    if (!(line.intersectTriangle(a,b,c,false,hit) || line.intersectTriangle(a,c,d,false,hit))
        || line.origin.distanceToSquared(hit) >= lengthSq) continue;
    index.set([y,z,w, y,w,x],i);
  }
}
