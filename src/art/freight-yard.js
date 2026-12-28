/** E01. Repack the scattered cases inside their measured oriented footprint.
 * Three cases use two ground positions, eight use a double row of three. */
import { minAreaRect } from '../world/body-clearance.js';
import { convexHull } from '../world/placement-geom.js';
import { Freight, freightFinish } from './freight.js';
import { appendCases } from './freight-cases.js';

export function stackedCases(group, parts, R) {
  const points = [];
  let top = 0;
  for (const m of group.children) {
    const p = m.geometry.attributes.position;
    for (let i=0; i<p.count; i++) {
      points.push([p.getX(i),p.getZ(i)]);
      top = Math.max(top,p.getY(i));
    }
  }
  const {x,z,h,hl,hw} = minAreaRect(convexHull(points));
  const angle = h + (hl < hw ? Math.PI/2 : 0);
  const c = Math.cos(angle), s = Math.sin(angle);
  const rows = parts.length===8 ? 2 : 1, cols = rows+1;
  const dx = 2*Math.max(hl,hw)/cols, dz = 2*Math.min(hl,hw)/rows;
  const deck = .5;
  const cases = parts.map((_,i) => {
    const raised = i >= cols*rows;
    const u = raised ? (i-cols*rows-.5*(rows-1))*dx : (i%cols-.5*(cols-1))*dx;
    const v = ((raised ? i-cols*rows : Math.floor(i/cols)) - .5*(rows-1))*dz;
    return {
      x:x+c*u-s*v, z:z+s*u+c*v, rot:-angle + (raised ? .035 : 0),
      y:raised ? deck : 0, h:raised ? top-deck : deck,
      w:raised ? 1.16*dx : dx-.022, d:Math.min(dz-.025,.86)*(raised ? .87 : 1),
    };
  });
  // Preserve the old batches and therefore the measured case footprints.
  for (const m of group.children) {
    const batch = new Freight();
    appendCases(batch, cases.filter((_,i) => parts[i].material===m.material), R);
    if (m.material.color.getHex()===0x5c5a42) {
      for (let j=0; j<batch.colour.length; j+=3) {
        batch.colour[j] *= .48;
        batch.colour[j+1] *= .72;
        batch.colour[j+2] *= .59;
      }
    }
    batch.finish(m);
    m.material = freightFinish('fir');
  }
  return group;
}
