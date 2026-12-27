/** Three descents through the E08 bluff. One graded mesh from
 * the turf, through the landing and out under the foot of each cutting. */
import * as THREE from 'three';
import { makeFlight, levelAt, lineAt } from '../../world/stairs.js';
import { quarryStone } from './quarry.js';
import { vnoise } from './noise.js';

const { smoothstep, clamp } = THREE.MathUtils;
const rill = (d, radius) => Math.exp(-d*d / (radius*radius));

export function harbourRoad(way, head, terrain) {
  const { a: [x0, z0, y0], b: [, end], width } = way;
  const length = end - z0, grade = y0 / length;
  const half = width / 2;
  const first = head[0][1] - z0, last = length + .44;
  const nx = Math.ceil(width * 12), nz = Math.ceil((last-first)*16);
  const stride = nx+1;
  const ground = (x,z) => terrain?.surfaceAt?.(x,z) ?? 0;
  const pos = [], uv = [], colors = [], indices = [];

  for (let j = 0; j <= nz; j++) {
    const s = first + (last-first)*j/nz, z = z0+s;
    const down = clamp(s, 0, length);
    const along = s + down * (Math.hypot(grade, 1)-1);
    const apron = smoothstep(s, -.52, .63);
    const foot = smoothstep(s, length-.6, last);
    // Flatten the grade into the head and soften the break at the foot.
    const start = smoothstep(s + .36, 0, .72);
    const toe = smoothstep(s, length-.36, length+.36);
    const rise = y0 - grade * (s*start + (length-s)*toe);
    for (let i = 0; i <= nx; i++) {
      const u = i/nx, d = width*(u-.5), x = x0+d, edge = half-Math.abs(d);
      const grit = vnoise(x*4, z*4, 9) - .5, run = vnoise(x*1.3, z*.9, 13) - .5;
      const stain = vnoise(x*.67, z*.47, 10);
      const gutter = 1 - smoothstep(edge, 0, .31 + .14*run);
      const cap = smoothstep(s, first, first+.48+.52*stain);
      // Wheels polish a pair of low lines and knock dirt into the joints.
      // Water collects along the two walls and in the deeper sections.
      const rut = rill(Math.abs(d + .11*Math.sin(s*.66) + .08*run) - .84, .23);
      const wash = .5 + .5*vnoise(x*3, z*.74, 4);
      const y = .052*(1 - (d/half)**2) - .048*rut*wash - .018*gutter + run*.026 + grit*.012;
      const tint = .94 - .54*gutter - .33*rut + run*.33 + .18*grit;
      // Lift over grass and sink into the actual triangle at the toe,
      // keeping the top free of parallel overlapping patches.
      const offset = (.005 + .027*cap) * (1-foot) + y*apron*(1-foot)
        + foot * (ground(x,z) - .043);
      pos.push(x, rise + offset, z);
      const tile = 2.34;
      uv.push((d + .032*run)/tile, (-along + y*.41)/tile);
      const c = tint * (.68 + .61*stain) * (1 - .33*foot);
      colors.push(c, c*(.95 + .06*stain), c*(.79 + .22*stain - .11*gutter));
      if (i && j) {
        const k = j*stride+i;
        indices.push(k-stride-1,k-1,k-stride, k-stride,k-1,k);
      }
    }
  }

  const mesh = surface('e08:road-ramp', 'setts', pos, uv, colors, indices);
  const geometry = mesh.geometry.attributes.position;

  // Query the actual triangle. The same diagonal and positions drive
  // boots, path lines, shadows and the visible grade.
  function height(x,z) {
    const u = clamp((x-x0+half)/width*nx, 0, nx), v = clamp((z-z0-first)/(last-first)*nz, 0, nz);
    const i = Math.min(nx-1, Math.floor(u)), j = Math.min(nz-1, Math.floor(v));
    const k = i + stride*j, a = u-i, b = v-j;
    const h = geometry.getY(k+1)*a + geometry.getY(k+stride)*b;
    const y = a+b <= 1 ? h + geometry.getY(k)*(1-a-b)
      : geometry.getY(k+1)*(1-b) + geometry.getY(k+stride)*(1-a) + geometry.getY(k+stride+1)*(a+b-1);
    return z < z0 ? Math.max(y0+.015, y) : z < end-.6 ? y : Math.max(y, ground(x,z));
  }
  function support(x,z,level) {
    return z >= z0+first && z <= z0+last && Math.abs(x-x0) < half+.04 &&
      Math.abs(height(x,z) - level) < .6 ? height : null;
  }
  return { mesh, height, support };
}

function surface(name, stone, pos, uv, colors, indices) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, quarryStone(stone));
  mesh.receiveShadow = true;
  mesh.name = name;
  return mesh;
}

/** Two worn 20 cm risers for each of the old 40 cm navigation strips.
 * The bend around each lip follows the same stone grain as its riser.
 * Distances in the UVs are measured along the unfolded stair surface. */
export function stoneFlight(way, head) {
  const { a: [x0, z0, y0], b: [bx,bz], width, steps } = way;
  const east = bx !== x0;
  // The first lip meets the quay landing. At the shore the line of the
  // first tread is centred on the start of the cut through the bluff.
  const end = east ? bx : bz;
  const start = east ? x0 - (bx-x0)/(4*steps-1) : z0;
  const first = head[0][east ? 0 : 1];
  const length = end-start, n = steps*2, step = length/n, rise = (y0+.027)/n;
  const flight = makeFlight({
    id: east ? 'quay' : 'shore', kind: 'stone', ox: bx, oz: bz,
    ux: east ? -1 : 0, uz: east ? 0 : -1, w: width,
    risers: Array.from({ length: n }, (_,i) => (i+.5)*step),
    levels: Array.from({ length: n+1 }, (_,i) => i*rise),
  });
  const pos = [], uv = [], colors = [], indices = [];

  const nx = 32, stride = nx+1;
  const row = (z, h, lap, dark, lip) => {
    const index = pos.length/3;
    for (let i = 0; i <= nx; i++) {
      const d = width*(i/nx-.5), x = (east ? -z0 : x0)+d;
      const grain = vnoise(x*6, z*2.8, 43) - .5;
      const seam = vnoise(x*1.7, z*1.2, 41);
      const border = smoothstep(Math.abs(d), .96, width/2);
      const chips = (grain*.032 + .023*(seam-.5)) * lip;
      const line = d + .16*Math.sin(.66*z);
      const wear = rill(line, .79);
      const breakage = border * (.055*grain + .045*(seam-.65));
      const py = h + breakage + .011*grain - .006*wear + .35*chips;
      const px = x + Math.sign(d)*border*(.13*seam + .023*grain - .024 + (east && d > 0 ? .15 : 0));
      pos.push(px, py, z + chips);
      uv.push(px/1.8, -(lap+chips)/1.8);
      const k = dark * (.42+.26*wear-.21*border+.27*seam+.22*grain);
      colors.push(k, k*(1+.13*border), k*(.93+.06*seam));
      if (i && index) {
        const a = index+i;
        indices.push(a-stride-1,a-1,a-stride, a-stride,a-1,a);
      }
    }
  };
  row(first, y0+.027, 0, .75, 0);
  for (let j = 0; j < n; j++) {
    const z = end-flight.risers[n-1-j], h = flight.levels[n-j], t = z-first + j*rise;
    row(z-step*.41, h, t-step*.41, 1, 0);
    row(z-.068, h, t-.068, 1.08, .76);
    row(z-.025, h-.004, t-.025, 1.14, 1);
    row(z-.009, h-.013, t-.007, .98, 1);
    row(z, h-.036, t+.019, .87, 1);
    row(z+.006, h-rise+.033, t+rise-.056, .7, .74);
    row(z+.019, h-rise+.009, t+rise-.024, .55, .65);
    row(z+.063, h-rise, t+rise+.054, .81, .41);
  }
  // Close both cheeks below the spine. The outside turns into the
  // eroded spur and is buried in the cliff higher up.
  const endIndex = pos.length/3;
  for (const side of [0, nx]) {
    for (let i = side; i < endIndex; i += stride) {
      const k = pos.length/3, x = pos[3*i], y = pos[3*i+1], z = pos[3*i+2];
      pos.push(x,y,z, x + (side ? .09 : -.09),y-.65,z);
      uv.push((z-start)/1.8,y/1.8, (z-start)/1.8,(y-.65)/1.8);
      colors.push(.51,.49,.44, .31,.33,.27);
      if (i === side) continue;
      if (!side) indices.push(k-2,k-1,k, k,k-1,k+1);
      else indices.push(k-1,k-2,k, k-1,k,k+1);
    }
  }
  const mesh = surface(east ? 'e08:flight-treads' : 'e08:shore-walk', 'granodiorite', pos, uv, colors, indices);
  if (east) mesh.geometry.rotateY(Math.PI/2);
  const line = (x,z) => lineAt(flight, end - (east ? x : z));
  line.flight = flight;
  function support(x,z,level) {
    const along = east ? x : z, across = east ? z-z0 : x-x0;
    return Math.abs(across) <= width/2+.04 && along >= first && along <= end+.28 &&
      Math.abs(line(x,z)-level) <= .6 ? line : null;
  }
  return { mesh, flight, height: (x,z) => levelAt(flight, end - (east ? x : z)), support };
}
