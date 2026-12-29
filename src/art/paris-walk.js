// Raised 1940s pavements. The renderer owns the chamfer, the finish
// and the height under a boot. Keep all collision queries on the GLB.
import { BufferAttribute, BufferGeometry, ShapeUtils, Vector2, Vector3 } from 'three';
import { gameplayGeometry, setGameplayGeometry } from '../engine/gameplay-geometry.js';
import { runSliced, due } from '../engine/slice.js';
import { outline } from './paris-curb.js';
import { footwayFinish } from './paris-walk-stone.js';

const depth = .996;
const runs = new WeakMap();

function inset(A, n, other) {
  return A.clone().addScaledVector(n.clone().add(other), -depth / (1 + n.dot(other)));
}

// Give each frontage a metric U along its own street, inward V, and
// straight-cut seams at the corners. The inner face runs under the walls.
function* lay(walk) {
  const old = walk.geometry, measured = gameplayGeometry(old);
  if (runs.has(old)) return;
  const edges = outline(walk);
  if (!edges?.length || !edges.every(e => e.a && e.b)) return;
  const matrix = walk.matrixWorld, local = matrix.clone().invert();
  const source = old.attributes;
  const positions = [], normals = [], tex = [], lay = [], indices = [];
  const v = new Vector3();
  function vertex(p, u, d, width, side, seed) {
    positions.push(...v.copy(p).applyMatrix4(local).toArray());
    normals.push(0, 1, 0);
    tex.push(u / 2.4 + Math.abs(seed) * .87, (seed > 0 ? .96 : .46) - d / 2.4);
    lay.push(u, d, width, side, seed);
  }
  // Retain the original foundation and sides. These faces are behind
  // the curb but still visible through the throat of a drain.
  const orig = new Map();
  function copy(i) {
    if (!orig.has(i)) {
      orig.set(i, positions.length/3);
      positions.push(...v.fromBufferAttribute(source.position, i).toArray());
      normals.push(...v.fromBufferAttribute(source.normal, i).toArray());
      tex.push(source.uv.getX(i), source.uv.getY(i));
      lay.push(.1,.65,1,1,-.1);
    }
    return orig.get(i);
  }
  const ids = old.index.array;
  for (let i = 0; i < ids.length; i += 3) {
    if (source.normal.getY(ids[i]) > .99) continue;
    indices.push(copy(ids[i]), copy(ids[i+1]), copy(ids[i+2]));
  }
  const seen = new Set();
  for (const e of edges) {
    if (seen.has(e)) continue;
    const ring = [], border = [];
    let r = e;
    do {
      border.push(inset(r.A, r.n, r.prev.n));
      ring.push(r);
      seen.add(r);
      r = r.next;
    } while (r !== e);
    const dice = Math.sin(e.A.x * 147.91 + e.A.z * 527.07) * 871.2;
    const seed = dice - Math.floor(dice);
    const material = (seed < .23 ? -1 : 1) * (.12 + .88*seed);
    for (let j = 0; j < ring.length; ++j) {
      const { A, B, u, L } = ring[j];
      const P = border[j], Q = border[(j+1)%ring.length];
      const start = v.subVectors(P,A).dot(u), end = v.subVectors(Q,A).dot(u);
      if (end <= start + .05) return;
      const i = positions.length / 3;
      vertex(A, 0, 0, L, 0, material);
      vertex(P, start, depth, end-start, 0, material);
      vertex(Q, end, depth, end-start, end-start, material);
      vertex(B, L, 0, L, L, material);
      indices.push(i, i+1, i+2, i, i+2, i+3);
    }
    const i = positions.length/3;
    // Inside the perimeter use the surveyed street grid. Keep two
    // real gradients under the shop doors, including in deep returns.
    for (const P of border) vertex(P, P.x, P.z, -1, 1, material);
    const cuts = ShapeUtils.triangulateShape(border.map(p => new Vector2(p.x, p.z)), []);
    for (const [a,b,c] of cuts) indices.push(i+a, i+c, i+b);
    if (due()) yield;
  }
  const draw = new BufferGeometry();
  draw.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  draw.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3));
  draw.setAttribute('uv', new BufferAttribute(new Float32Array(tex), 2));
  const cut = [], seeds = [];
  for (let i = 0; i < lay.length; i += 5) {
    cut.push(lay[i],lay[i+1],lay[i+2],lay[i+3]);
    seeds.push(lay[i+4]);
  }
  draw.setAttribute('cut',new BufferAttribute(new Float32Array(cut),4));
  draw.setAttribute('bed',new BufferAttribute(new Float32Array(seeds),1));
  draw.setIndex(indices);
  draw.boundingBox = old.boundingBox.clone();
  draw.boundingSphere = old.boundingSphere.clone();
  setGameplayGeometry(draw, measured);
  runs.set(draw,edges);
  walk.geometry = draw;
  walk.material = footwayFinish(true);
}

export function fitParisWalk(root, file) {
  if (!/^paris_ilots_(west|central|east)\.glb$/.test(file)) return;
  root.updateMatrixWorld(true);
  let walk;
  root.traverse(m => {
    if (m.isMesh && /^(paris:)?(paris_)?sidewalk_pave$/.test(m.material.name)) walk = m;
  });
  if (walk) return runSliced(lay(walk));
}

// Measure the same edge the mason cut, including each clipped corner.
// Signed transverse distance along a run, radial at a round turn and
// distance to the diagonal between the two outer tips at a cut turn.
function across(e, x, z, d, l) {
  if (l >= 0 && l <= e.L) return d;
  const start = l < 0, other = (start ? e.prev : e.next).n;
  const P = start ? e.A : e.B;
  const m = other.x * (x-P.x) + other.z * (z-P.z);
  if (m + d < 0) return -Math.hypot(x-P.x,z-P.z);
  if (!(start ? e.a : e.b).cut) return Math.max(m,d);
  const trim = .09 * Math.abs(e.u.dot(other));
  return Math.max(m, d, (m+d-trim) / (1+e.n.dot(other)));
}

// The nearest edge owns a corner. A radial extension of each rectangle
// would wrongly continue the curb around the back and into the building.
function walkHeight(edges, x, z, point, boot) {
  let best = 2.75*2.75, edge, q;
  for (let j = 0; j < edges.length; ++j) {
    const e = edges[j], dx = x - e.A.x, dz = z - e.A.z;
    const d = e.n.x * dx + e.n.z * dz;
    if (d*d >= best) continue;
    const l = e.u.x * dx + e.u.z * dz;
    const end = Math.max(0,-l,l-e.L), dist = d*d + end*end;
    if (dist >= best) continue;
    edge = e;
    q = across(e, x, z, d, l);
    best = dist;
  }
  if (!edge) return null;
  // A sole rolls over the last few millimetres at the inside edge.
  if (q < -.006) {
    if (!boot || q <= -.051) return edge.A.y;
    const t = (q+.051)/.045;
    return edge.A.y + (edge.a.lip.y-edge.A.y)*t*t*(3-2*t);
  }
  const lip = edge.a.lip.y - Math.max(0, Math.min(.012, q-.213));
  if (q <= .225) return lip;
  if (q > .487) {
    if (edge.grade && x >= 292 && x <= 318 && z >= 141 && z <= 159) return .057;
    return .016;
  }
  let channel = .038 - .002 * (q-.225) / .262;
  if (edge.grade) {
    const s = (x-edge.A.x)*edge.u.x + (z-edge.A.z)*edge.u.z;
    const g = edge.grade;
    let i = 1;
    while (i+1 < g.length && s > g[i].s) ++i;
    const a = g[i-1], b = g[i], t = Math.min(1,Math.max(0,(s-a.s)/(b.s-a.s)));
    channel += a.y + (b.y-a.y) * (a.y > b.y ? Math.max(0,2*t-1) : Math.min(1,2*t));
  }
  if (point || q >= .405) return channel;
  // Root support extends half a step beyond the edge. Individual boots
  // and tyres request point heights, so they still reach the gutter.
  const t = Math.max(0,(.405-q)/.18);
  return channel + t*t*(3-2*t)*(lip-channel);
}

const binKey = (x, z) => Math.floor(x/6) * 1024 + Math.floor(z/6);

export function addFootways(world, group) {
  const bins = new Map(), prior = world.drawGroundY;
  group.traverse(m => {
    const edges = runs.get(m.geometry);
    if (!edges) return;
    for (const e of edges) {
      const { A, B } = e;
      for (let x = Math.floor((Math.min(A.x,B.x)-2.75)/6); x <= Math.floor((Math.max(A.x,B.x)+2.75)/6); ++x) {
        for (let z = Math.floor((Math.min(A.z,B.z)-2.75)/6); z <= Math.floor((Math.max(A.z,B.z)+2.75)/6); ++z) {
          const id = x*1024+z;
          if (!bins.has(id)) bins.set(id, []);
          bins.get(id).push(e);
        }
      }
    }
  });
  if (!bins.size) return;
  function street(x, z, point, boot = false) {
    const near = bins.get(binKey(x, z));
    return near ? walkHeight(near, x, z, point, boot) : null;
  }
  world.footwayY = (x,z,point) => street(x,z,point,true);
  world.drawGroundY = (x, z, point = false) => {
    const h = prior(x, z, point), s = street(x, z, point);
    return s == null ? h : Math.max(h, s);
  };
}
