/**
 * Marks on raised hardpan. These surfaces are above the terrain splat,
 * so use the same three-metre gravel and world UVs as the adjoining road.
 * One feathered layer for the whole yard, one batch for loose spalls.
 */
import * as THREE from 'three';
import { boulderGeometry, fbm, rng } from '../dressing.js';
import { desertSurface } from './desert.js';

const smooth = THREE.MathUtils.smoothstep;

function sheet() {
  const p = [], uv = [], c = [], idx = [];
  return {
    add(x, y, z, k, alpha) {
      p.push(x, y, z);
      uv.push(x/3, z/3);
      c.push(k, k*.91, k*.83, alpha);
    },
    quad(stride) {
      const b = p.length / 3 - 1;
      idx.push(b-stride-1, b-stride, b-1, b-1, b-stride, b);
    },
    mesh() {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setAttribute('color', new THREE.Float32BufferAttribute(c, 4));
      g.setIndex(idx);
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, desertSurface('skirt'));
      m.name = 'kit:hardpan_wear';
      m.receiveShadow = true;
      m.renderOrder = -1;
      return m;
    },
  };
}

// Follow each rut separately. A thin edge of kicked-up dust catches
// light on one side of the compressed strip.
function ruts(layer, line, elevation, width) {
  const path = new THREE.CatmullRomCurve3(line.map(([x, z]) => new THREE.Vector3(x, 0, z)));
  const length = path.getLength(), n = Math.ceil(length / .128);
  const cross = [[-.37, .73, 0], [-.14, .34, .5], [-.09, .26, .8],
    [.053, .33, .81], [.108, .4, .53], [.166, 1.43, .7], [.27, 1.12, 0]];
  for (const side of [-1, 1]) for (let j = 0; j <= n; j++) {
    const a = path.getPointAt(j/n), d = path.getTangentAt(j/n);
    const s = length*j/n, f = smooth(s, 0, .38)*smooth(length-s, 0, 1.6);
    const turn = .044*fbm(s, 4, 2, 17, 2);
    for (let k = 0; k < cross.length; k++) {
      const [offset, tint, alpha] = cross[k], v = turn + side*width + offset;
      const x = a.x - d.z*v, z = a.z + d.x*v;
      const wear = .62 + .44*fbm(x*3, 4.4, z*3, 721, 3);
      layer.add(x, elevation(x, z), z, tint, f*alpha*wear);
      if (k && j) layer.quad(cross.length);
    }
  }
}

/** The stained apron immediately beyond the low end of the road. */
export function roadDust(a, b, ground) {
  const layer = sheet();
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const dx = (a[0]-b[0])/len, dz = (a[1]-b[1])/len;
  // Fan out past the toe. Carry the road's colour and ruts over the
  // separate valley surface until the wind mixes them back into sand.
  const height = (x, z) => (ground?.(x, z) || 0) + .016;
  const n = 40;
  for (let i = 0; i <= 23; i++) for (let j = 0; j <= n; j++) {
    const s = i*.13 - .08, offset = (j/n-.5)*6.1, v = Math.abs(offset);
    const x = a[0] + s*dx - offset*dz, z = a[1] + s*dz + offset*dx;
    const f = fbm(x*2.2, .3, z*2.2, 192, 3);
    const k = .61 - .17*Math.exp(-(((v-1.08)/.31)**2)) + .34*smooth(v, 1.65, 2.37);
    const mix = smooth(v, 2.31, 3) + smooth(s, 0, 2.55+f);
    layer.add(x, height(x,z), z, k + .075*f, Math.max(0, 1-mix));
    if (i && j) layer.quad(n+1);
  }
  ruts(layer, [a, [a[0] + dx*3.7, a[1] + dz*3.7]], height, 1.08);
  return layer.mesh();
}

/** Spall sizes follow the wall base. No stones out in the wheel tracks. */
export function ruinedYard(walls, lane, height) {
  const layer = sheet(), random = rng(917);
  const gravel = new THREE.Group();
  gravel.name = 'kit:hardpan';
  const pos = [], col = [], uv = [], ids = [];
  const chips = Array.from({ length: 7 }, (_, i) => boulderGeometry(1, .39, .72, 9137 + i, 1));
  function chip(x, z) {
    const g = chips[Math.floor(random()*chips.length)], p = g.attributes.position;
    const base = pos.length/3;
    const r = .03 + random()**2 * .102, tilt = 6.28*random();
    const co = Math.cos(tilt), si = Math.sin(tilt), tint = .89 + .82*random();
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i)*r, v = p.getZ(i)*r, y = (p.getY(i)-.09)*r;
      const k = tint*(.47 + .68*smooth(y/r, -.08, .37));
      pos.push(x + co*u - si*v, height + y, z + si*u + co*v);
      col.push(k, k*.98, k*.95);
      uv.push((x+u)/4, (z+v+y*.64)/4);
    }
    for (const i of g.index.array) ids.push(i+base);
  }
  const cross = [[-1.98,0], [-1.17,.34], [-.68,.74], [-.41,.93], [0,.93],
    [.41,.93], [.68,.74], [1.17,.34], [1.98,0]];
  for (const wall of walls) for (let j = 1; j < wall.length; j++) {
    const [ax, az] = wall[j-1], [bx, bz] = wall[j];
    const length = Math.hypot(bx-ax, bz-az);
    const dx = (bx-ax)/length, dz = (bz-az)/length;
    const rows = Math.ceil((length+2.4)/.19);
    for (let i = 0; i <= rows; i++) {
      const s = i/rows*(length+2.4) - 1.2;
      const end = smooth(Math.min(s, length-s), -1.2, .16);
      for (let k = 0; k < cross.length; k++) {
        const [t, alpha] = cross[k];
        const v = t * (.97 + .28*fbm(s*1.4, ax, t, 5672, 2));
        const x = ax + dx*s - dz*v, z = az + dz*s + dx*v;
        const wash = fbm(x*1.71, .7, z*1.71, 181, 3);
        const light = smooth(Math.abs(t), .36, 1.58);
        layer.add(x, height+.005, z, .21 + .45*light, alpha*end*(.93+.22*wash));
        if (i && k) layer.quad(cross.length);
      }
      if (end > .6 && random() < .106) {
        const v = (random() < .5 ? -1 : 1)*(.71+.63*random());
        for (let q = 0; q < 3; q++) chip(ax + dx*s - dz*v + .52*(random()-.5), az + dz*s + dx*v + .52*(random()-.5));
      }
    }
  }
  ruts(layer, lane, () => height+.006, .82);
  gravel.add(layer.mesh());
  for (const geo of chips) geo.dispose();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(ids);
  g.computeVertexNormals();
  const stones = new THREE.Mesh(g, desertSurface('face'));
  stones.name = 'kit:hardpan_spall';
  stones.receiveShadow = true;
  gravel.add(stones);
  return gravel;
}
