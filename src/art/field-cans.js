/** Twenty-litre pressed steel cans. The upper row bears on the three
 * flattened grip rails at 470 mm. The filler sits below that plane.
 * These share the drum maps and batch, with coordinates in metres. */
import * as THREE from 'three';
import { softBox } from './surface.js';
import { Freight } from './freight.js';

const tile = .89, white = new THREE.Color(.8, .8, .8);
let form;
function press() {
  const b = new Freight();
  const shell = softBox(.344, .412, .165, .031, tile).translate(0, .206, 0);
  const { position:p, normal:n, uv } = shell.attributes;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), shoulder = p.getY(i) > .30 && x < -.068;
    const y = p.getY(i) + (shoulder ? .46 * (x + .068) : 0);
    const nx = n.getX(i) - (shoulder ? .46 * n.getY(i) : 0), ny = n.getY(i), nz = n.getZ(i);
    const l = Math.hypot(nx, ny, nz);
    const vertical = Math.abs(uv.getY(i) - .5 - (p.getY(i)-.206)/tile) < 1e-5;
    const v = vertical ? .5 + (y-.206)/tile : uv.getY(i);
    b.vertex(x, y, z, nx/l, ny/l, nz/l, uv.getX(i), v, white,
      (y < .015 ? .57 : y < .045 ? .78 : 1) + .16 * Math.abs(nx * nz));
  }
  b.index.push(...shell.index.array);

  // Sweep the same rolled section for the hand grips and shallow pressed X
  // ribs. The last ring on either end turns into the sheet, no open caps.
  function rail(path, r, shade) {
    let dist = 0;
    for (let i = 0; i < path.length; i++) {
      const [x,y,z] = path[i], a = path[i-1] ?? path[i], c = path[i+1] ?? path[i];
      const dx = c[0]-a[0], dy = c[1]-a[1], l = Math.hypot(dx, dy);
      dist += Math.hypot(x-a[0], y-a[1], z-a[2]);
      for (let j = 0; j <= 8; j++) {
        const t = j * Math.PI / 4, nx = -dy / l * Math.cos(t), ny = dx / l * Math.cos(t), nz = Math.sin(t);
        const k = b.vertex(x+r*nx, y+r*ny, z+r*nz, nx, ny, nz, .51 + dist/tile, .55 + r*t/tile, white, shade);
        if (i && j) b.quad(k-10, k-9, k, k-1);
      }
    }
  }
  for (const z of [-.044, 0, .044]) {
    rail([[-.083,.393],[-.073,.437],[-.066,.451],[-.054,.458],[-.038,.46],[-.029,.46],
      [.086,.46],[.096,.46],[.112,.458],[.124,.451],[.131,.437],[.141,.392]].map(([x,y]) => [x,y,z]), .01, 1.07);
  }
  for (const side of [-1,1]) for (const s of [-1,1]) for (const t of [-1,1]) {
    rail([[.019,.020,.073],[.032,.034,.081],[.109,.118,.081],[.122,.132,.073]]
      .map(([x,y,z]) => [s*x,.19+t*y,side*z]), .008, .93);
  }

  // Tilt the rolled spout and locking cap with the sloping shoulder.
  function port(g, lift, shade) {
    const start = b.p.length / 3;
    const { position:p, normal:n, uv } = g.attributes;
    if (g.type === 'CylinderGeometry') for (let i = 0; i < p.count; i++) {
      if (Math.abs(n.getY(i)) > .7) uv.setXY(i, .5+p.getX(i)/tile, .5-p.getZ(i)/tile);
      else uv.setXY(i, .5+.23*uv.getX(i), .5+p.getY(i)/tile);
    }
    g.translate(0, lift, 0).rotateZ(Math.atan(.46)).translate(-.11, .39268, 0);
    for (let i = 0; i < p.count; i++) {
      b.vertex(p.getX(i), p.getY(i), p.getZ(i), n.getX(i), n.getY(i), n.getZ(i),
        uv.getX(i), uv.getY(i), white, shade);
    }
    for (const k of g.index.array) b.index.push(start+k);
  }
  port(new THREE.CylinderGeometry(.03,.033,.025,16), .008, .57);
  port(new THREE.CylinderGeometry(.036,.036,.012,16), .025, .91);
  port(softBox(.068,.012,.021,.004,tile,1), .036, .66);
  return b;
}

export function fieldCan(batch, x, y, z, rot, paint, phase) {
  const b = form ??= press(), c = Math.cos(rot), s = Math.sin(rot), start = batch.p.length / 3;
  const tint = new THREE.Color(paint).multiplyScalar(1.74);
  for (let i = 0, j = 0; i < b.p.length; i += 3, j += 2) {
    const p = b.p, n = b.n;
    batch.vertex(x+c*p[i]-s*p[i+2], y+p[i+1], z+s*p[i]+c*p[i+2], c*n[i]-s*n[i+2], n[i+1], s*n[i]+c*n[i+2],
      phase + b.uv[j], phase*.47 + b.uv[j+1], tint, b.colour[i]/255);
  }
  for (const k of b.index) batch.index.push(start+k);
}
