/** A continuous rock face under a worn road. The old independent
 * panels flared on different axes at corners, leaving gaps at the foot.
 * Keep the crest on the road and share an entire column at every bend. */
import * as THREE from 'three';
import { fbm } from '../dressing.js';

const smooth = THREE.MathUtils.smoothstep;

/** [x,z,elevation] from the foot along one edge, over the closed
 * summit and back to the foot. The mouth of the road stays open. */
export function cutBank(rim, batter) {
  const edge = [];
  let run = 0, height = 0;
  for (let i = 1; i < rim.length; i++) {
    const [x, z, y] = rim[i - 1], [bx, bz, by] = rim[i];
    const len = Math.hypot(bx - x, bz - z);
    if (len < .0001) continue;
    const n = Math.ceil(len / .16);
    for (let k = 0; k < n; k++) {
      const t = k / n;
      edge.push([x + (bx - x)*t, z + (bz - z)*t, y + (by - y)*t, run + len*t]);
    }
    run += len;
    height = Math.max(height, y, by);
  }
  edge.push([...rim.at(-1), run]);

  // Use a chord through the bend instead of the normal of either panel.
  // Convolve unit edge normals *without* renormalising near a hairpin.
  // This eases the flare at narrow returns around the landing pads.
  const rows = Math.ceil(height / .17) + 3, stride = rows + 1;
  const pos = [], col = [], uv = [], index = [];
  for (let i = 0; i < edge.length; i++) {
    const [x, z, y, s] = edge[i];
    const a = edge[Math.max(0, i - 5)], b = edge[Math.min(edge.length - 1, i + 5)];
    const nx = (a[1] - b[1]) / (b[3] - a[3]), nz = (b[0] - a[0]) / (b[3] - a[3]);
    const dip = .16 * fbm(s * .39, .5, .5, 147, 2);
    const ledge = .128 + .073*fbm(s*.75, .3, 1.4, 155, 3);
    const joint = smooth(.07, .48, fbm(s * 1.48, .5, 1.5, 193, 2));
    const fade = smooth(.04, .91, y);
    for (let j = 0; j <= rows; j++) {
      // More rings at the eroded lip. A short return under the ground
      // hides the lower edge even where the sand dips below the datum.
      const t = j / rows, depth = (.36 + y)*t*(.4 + .6*t);
      const h = y - depth, bed = h + dip;
      const grain = fbm(s*1.77, bed*2.06, .5, 735, 2);
      const strata = fbm(s*.38, bed*4.8, .5, 327, 2);
      const cut = smooth(.03, .35, depth);
      const lip = ledge * Math.sqrt(1 - Math.max(0, 1 - depth/.22)**2);
      const relief = .101*strata + .108*grain - .097*joint;
      const out = fade * (lip + Math.min(.32, depth*batter) + cut*relief);
      const ao = (.74 + .26*smooth(0, .45, h)) * (1 - .19*joint*cut);
      const warm = ao * (1.18 + .22*strata + .19*grain + .28*(1-cut));
      pos.push(x + out*nx, h, z + out*nz);
      col.push(warm, warm*.95, warm*.88);
      uv.push(s / 4, (bed + (1-cut)*.06*fade) / 4);
      if (i && j) {
        const q = i*stride + j;
        index.push(q-stride-1, q-stride, q-1, q-1, q-stride, q);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

const lerp = (a, b, t) => a.map((v, i) => v + t*(b[i] - v));
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Trim the visible plateau where the last run enters its outline.
 * Cut just inside both rails so that the shoulders cover the joint.
 * Never replace the level polygon used by the walkways. */
export function rampMouth(poly, { a, b, width }) {
  const length = dist(a, b);
  const dx = (b[0]-a[0])/length, dz = (b[1]-a[1])/length;
  const side = ([x,z]) => (z-b[1])*dx - (x-b[0])*dz;
  const along = ([x,z]) => (x-b[0])*dx + (z-b[1])*dz;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i+1) % poly.length];
    const half = Math.sign(side(p)) * (width/2 - .09);
    if (side(p)*side(q) >= 0 || Math.min(Math.abs(side(p)), Math.abs(side(q))) < Math.abs(half)) continue;
    const at = (s) => lerp(p, q, (s-side(p))/(side(q)-side(p)));
    const end = (s) => [b[0] - .22*dx - s*dz, b[1] - .22*dz + s*dx];
    const c = at(half), d = at(-half);
    if (Math.min(along(c), along(d)) <= -length || Math.max(along(c), along(d)) >= -.22) continue;
    return [...poly.slice(0,i+1), c, end(half), end(-half), d, ...poly.slice(i+1)];
  }
  return poly;
}

/** Pair stations along the two edges of a turn. The landing has two
 * outside corners but just one inside. Split the inside into a short
 * arc so the paving can turn through the joint without folding. */
export function bendStations(at, inner, outer, incoming, outgoing, left) {
  const step = (dir, d) => [inner[0] + d*dir[0], inner[1] + d*dir[1], inner[2]];
  const pair = (a, b) => left ? [a, b] : [b, a];
  if (outer.length === 3) return [pair(inner, outer[1])];
  const p = lerp(at, outer[1], 1.06), q = lerp(at, outer[2], 1.06);
  p[2] = q[2] = inner[2];
  return [pair(step(incoming, -.72), p), pair(inner, lerp(p, q, .5)), pair(step(outgoing, .72), q)];
}

// Heights belong to the grade along each authored leg. Interpolating
// them from the two rails would tip the road across a wide landing.
function roadHeight(centre, x, z) {
  let d = Infinity, h = 0;
  for (let k = 1; k < centre.length; k++) {
    const [a, b, y] = centre[k-1], [c, e, w] = centre[k];
    const dx = c - a, dz = e - b;
    const t = THREE.MathUtils.clamp(((x-a)*dx + (z-b)*dz) / (dx*dx + dz*dz), 0, 1);
    const r = Math.hypot(a + t*dx - x, b + t*dz - z);
    const f = smooth(d-r, -.43, .43);
    h += f * (y + t*(w-y) - h);
    d = Math.min(r, d);
  }
  return h + .03;
}

/** One indexed sheet, including the landings. Chaikin subdivision of
 * paired rails keeps the head and foot registered with their roads. */
export function cutRoad(stations, centre, colour, tile) {
  const a0 = centre.at(-2), b0 = centre.at(-1);
  const dx = (b0[0]-a0[0])/dist(a0,b0), dz = (b0[1]-a0[1])/dist(a0,b0);
  let rails = stations;
  for (let i = 0; i < 3; i++) {
    const round = [rails[0]];
    for (let k = 1; k < rails.length; k++) {
      const [a, b] = rails[k-1], [c, d] = rails[k];
      if (k > 1) round.push([lerp(a, c, .25), lerp(b, d, .25)]);
      if (k < rails.length-1) round.push([lerp(a, c, .75), lerp(b, d, .75)]);
    }
    round.push(rails.at(-1));
    rails = round;
  }

  const pos = [], uv = [], col = [], index = [], left = [], right = [], head = [];
  const n = Math.ceil(dist(...rails[0]) / .13);
  function row(a, b, end) {
    const base = pos.length / 3;
    for (let i = 0; i <= n; i++) {
      const t = i/n, [u, v] = lerp(a, b, t);
      const h = roadHeight(centre, u, v);
      const verge = smooth(.71, 1.07, Math.abs(2*t-1));
      const drift = fbm(u*1.4, .4, v*1.4, 99, 2);
      const roll = verge * smooth(.05, 1, h) * smooth(centre.at(-1)[2] - h, 0, .52);
      const spill = roll * (t-.5) * (.072 + .066*drift);
      const x = u + spill*(b[0]-a[0]), z = v + spill*(b[1]-a[1]);
      // The ramp is raised 3 cm and the plateau sits 2 cm below its
      // surveyed level. Bury the last row under the plateau's gravel.
      const run = (b0[0]-u)*dx + (b0[1]-v)*dz;
      const settle = .058 * smooth(.31-run, 0, .31);
      const y = h - roll * (.198 + .125*drift) - settle;
      if (!i) left.push([x, z, y]);
      else if (i === n) right.push([x, z, y]);
      else if (end) head.push([x, z, y]);
      pos.push(x, y, z);
      col.push(...colour(x, z));
      uv.push(x/tile, z/tile);
      if (base && i) {
        const q = base+i;
        index.push(q-n-2, q-1, q-n-1, q-1, q, q-n-1);
      }
    }
  }
  row(...rails[0], false);
  for (let k = 1; k < rails.length; k++) {
    const [a, b] = rails[k-1], [c, d] = rails[k];
    const steps = Math.ceil(Math.max(dist(a,c), dist(b,d))/.16);
    for (let j = 1; j <= steps; j++) {
      row(lerp(a,c,j/steps), lerp(b,d,j/steps), k === rails.length-1 && j === steps);
    }
  }
  const top = new THREE.BufferGeometry();
  top.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  top.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  top.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  top.setIndex(index);
  top.computeVertexNormals();
  return { top, rim: left.concat(head, right.reverse()) };
}
