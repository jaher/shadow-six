import { BufferAttribute, BufferGeometry, Vector3 } from 'three';
import { gameplayGeometry, setGameplayGeometry } from '../engine/gameplay-geometry.js';
import { due, runSliced } from '../engine/slice.js';
export { curbStone } from './pavement/dressed-curb.js';

// Each raised walk has one vertical quad per curb stone run. Use the
// shared ends of its upper edges, before any visual sidewalk treatment.
// The old boxes have a 15 mm air gap along the walk and crossed ends.
const outlines = new WeakMap();
export function outline(walk, count) {
  const known = outlines.get(walk);
  if (known) return count == null || known.length === count ? known : undefined;
  const g = gameplayGeometry(walk.geometry), p = g.attributes.position, ids = g.index?.array;
  if (!ids) return;
  const start = new Map(), end = new Map(), edges = [];
  const key = i => p.getX(i) + '/' + p.getZ(i);
  const point = i => new Vector3().fromBufferAttribute(p, i).applyMatrix4(walk.matrixWorld);
  for (let i = 0; i < ids.length; i += 3) {
    const a = ids[i + 1], b = ids[i + 2];
    if (p.getY(a) !== p.getY(b) || p.getY(a) <= p.getY(ids[i])) continue;
    const A = point(a), B = point(b), L = A.distanceTo(B);
    if (L < 1.8 || A.y < .16 || A.y > .19 || start.has(key(a)) || end.has(key(b))) return;
    const u = B.clone().sub(A).divideScalar(L);
    const edge = { A, B, u, n: new Vector3(u.z, 0, -u.x), L };
    edges.push(edge);
    start.set(key(a), edge);
    end.set(key(b), edge);
  }
  if (!edges.length || (count != null && edges.length !== count)) return;
  for (const [k, e] of start) {
    const prev = end.get(k);
    if (!prev || e.n.dot(prev.n) < -.5) return;
    e.prev = prev;
    prev.next = e;
  }
  outlines.set(walk, edges);
  return edges;
}

// At a square or acute corner clip the toe back to a short diagonal
// instead of leaving two intersecting boxes. Shallow bends use one mitre.
function joint(P, n, other, u, sign, y) {
  const dot = n.dot(other), m = n.clone().add(other).divideScalar(1 + dot);
  const cut = dot < .85;
  const at = (offset, h) => {
    const v = P.clone().setY(h);
    if (offset < 0 || !cut) return v.addScaledVector(m, offset);
    return v.addScaledVector(n, offset).addScaledVector(u, sign * .09);
  };
  return {
    cut, back: at(-.006, y), lip: at(.213, y), nose: at(.225, y - .012),
    base: at(.225, -.014), bed: at(-.006, -.014),
  };
}

function* dress(curb, walk) {
  const old = curb.geometry, measured = gameplayGeometry(old), M = curb.matrixWorld.elements;
  if (old === measured || old.index?.count !== measured.index?.count || !old.index ||
      M[0] !== M[5] || M[5] !== M[10] || M[5] <= 0) return;
  const edges = outline(walk, old.index.count / 36);
  if (!edges?.length) return;
  const top = old.boundingBox.max.y * M[5] + M[13];
  for (const e of edges) {
    e.a = joint(e.A, e.n, e.prev.n, e.u, -1, top);
    e.b = joint(e.B, e.n, e.next.n, e.u, 1, top);
    // Two 75 cm blocks per tile. Leave a half block before the
    // first joint at each turn. Carry the exact phase over the arris.
    e.tiles = Math.max(1, Math.round(e.L / 1.5));
    e.a.du = e.a.cut ? e.a.lip.clone().sub(e.a.back).dot(e.u) * e.tiles / e.L : 0;
    e.b.du = e.b.cut ? e.b.lip.clone().sub(e.b.back).dot(e.u) * e.tiles / e.L : 0;
  }
  if (due()) yield;
  const pos = [], uv = [], normal = [], index = [];
  const N = new Vector3(), T = new Vector3();
  function face(...points) {
    const i = pos.length / 3;
    N.subVectors(points[1][0], points[0][0]).cross(T.subVectors(points[2][0], points[0][0])).normalize();
    for (const [p, u, v] of points) {
      pos.push((p.x - M[12]) / M[0], (p.y - M[13]) / M[5], (p.z - M[14]) / M[10]);
      uv.push(u, v);
      normal.push(Math.round(N.x * 127), Math.round(N.y * 127), Math.round(N.z * 127));
    }
    index.push(i, i + 1, i + 2);
    if (points.length === 4) index.push(i, i + 2, i + 3);
  }
  function front(a, b, u, v) {
    face([a.lip,u,.52], [b.lip,v,.52], [b.nose,v,.485], [a.nose,u,.485]);
    face([a.nose,u,.485], [b.nose,v,.485], [b.base,v,.07], [a.base,u,.07]);
  }
  for (const e of edges) {
    const { a, b, tiles } = e, c = e.next.a;
    const l = .25, r = .25 + tiles, u = l + a.du, v = r + b.du;
    face([a.back,l,.96], [b.back,r,.96], [b.lip,v,.52], [a.lip,u,.52]);
    front(a, b, u, v);
    face([a.base,u,.07], [b.base,v,.07], [b.bed,r,0], [a.bed,l,0]);
    face([a.bed,l,0], [b.bed,r,0], [b.back,r,.96], [a.back,l,.96]);
    if (b.cut) {
      const w = r + c.du;
      face([b.back,r,.96], [c.lip,w,.52], [b.lip,v,.52]);
      front(b, c, v, w);
      face([b.bed,r,0], [b.base,v,.07], [c.base,w,.07]);
    }
    if (due()) yield;
  }
  const draw = new BufferGeometry();
  draw.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  draw.setAttribute('normal', new BufferAttribute(new Int8Array(normal), 3, true));
  draw.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  draw.setIndex(index);
  draw.boundingBox = old.boundingBox.clone();
  draw.boundingSphere = old.boundingSphere.clone();
  setGameplayGeometry(draw, measured);
  curb.geometry = draw;
}

export function fitParisCurbs(root, file) {
  if (!/^paris_ilots_(west|central|east)\.glb$/.test(file)) return;
  let curb, walk;
  root.traverse(m => {
    if (!m.isMesh) return;
    if (/^(paris:)?stone_curb$/.test(m.material.name)) curb = m;
    if (/^(paris:)?(paris_)?sidewalk_pave$/.test(m.material.name)) walk = m;
  });
  if (!curb || !walk) return;
  root.updateMatrixWorld(true);
  return runSliced(dress(curb, walk));
}
