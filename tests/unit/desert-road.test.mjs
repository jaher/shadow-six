/** M08 and M11. A continuous visible cut must leave measured positions unchanged. */
import { createHash } from 'node:crypto';
import * as THREE from 'three';
import { test, assert, near } from './lib.mjs';
import { terrainRamp, terrainRampChain } from '../../src/art/kit-terrain.js';
import { buildVisuals, rampJointPads } from '../../src/missions/scripts/m11.js';
import { plateauWear } from '../../src/art/terrain/desert.js';
import { gameplayGeometry } from '../../src/engine/gameplay-geometry.js';
import { roadDust, ruinedYard } from '../../src/art/terrain/hardpan.js';

const points = [[16.5, 57, 0], [8, 56.5, 2.4], [3, 50.5, 4.6], [4, 44.5, 6]];
const legs = points.slice(1).map((b, i) => ({ a: points[i], b, width: 5 }));
const pads = rampJointPads(legs);
const climb = () => terrainRampChain(legs, { side: 'sandstone', surface: 'sand', wear: { width: 3.6 }, pads });
const sides = [
  [[14,30,4], [15,44,0], 5, 'efbea274f94ad83d2ffb1b03c81eab13691d58580c7080460409a7ef902ff578'],
  [[66.2,17.4,4], [72,29,0], 3, '9098e1ae18a841bd35bf04962cef6e6599590947160cbe29ff8ce9f92609a158'],
];
const positionHash = (g) => {
  const measured = gameplayGeometry(g);
  assert.notEqual(g, measured);
  assert.equal(measured.index, null);
  return createHash('sha256').update(measured.attributes.position.array).digest('hex');
};

function checkBank(g) {
  const { position: p, normal: n, uv } = g.attributes;
  const ids = g.index.array;
  const a = new THREE.Vector3(), b = a.clone(), c = a.clone(), normal = a.clone();
  const count = new Map();
  // The only open boundaries are the rim itself, the buried foot and
  // the two shallow ends. There can be no open uprights at any corner.
  for (let i = 0; i < ids.length; i += 3) {
    a.fromBufferAttribute(p, ids[i]);
    b.fromBufferAttribute(p, ids[i+1]).sub(a);
    c.fromBufferAttribute(p, ids[i+2]).sub(a);
    b.cross(c);
    assert.ok(b.lengthSq() > 1e-14);
    for (let j = 0; j < 3; j++) {
      const u = ids[i+j], v = ids[i+(j+1)%3];
      assert.ok(normal.fromBufferAttribute(n, u).dot(b) > 0, 'reversed triangle at the turn');
      const key = Math.min(u,v)*p.count + Math.max(u,v);
      count.set(key, (count.get(key) || 0) + 1);
    }
  }
  for (const [key, incident] of count) {
    if (incident === 2) continue;
    assert.equal(incident, 1);
    const u = Math.floor(key / p.count), v = key % p.count;
    if (uv.getX(u) === uv.getX(v)) assert.ok(Math.max(p.getY(u), p.getY(v)) < .04, 'open vertical seam');
    else if (Math.min(p.getY(u), p.getY(v)) < 0) assert.ok(Math.max(p.getY(u), p.getY(v)) < -.3);
  }
  assert.ok(uv.array.every(Number.isFinite));
}

test('M11 turn shares every wall joint and preserves the original survey', () => {
  const [deck, bank] = climb().children;
  assert.equal(positionHash(deck.geometry), '0caf77be0ddb4eb79b86af69c563f18e2f6815aa7320eba37bcd2d998b596f55');
  assert.equal(positionHash(bank.geometry), '94c5122b81539cf9ea68bbd4d69918af5ac11fb170797a17c1059cdfed456bd8');
  checkBank(bank.geometry);
});

test('M11 centreline follows each leg within 1 cm and the truck has support at both ends of each pad', () => {
  const deck = climb().children[0];
  const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
  const height = (x, z) => {
    ray.ray.origin.set(x, 13, z);
    const hits = ray.intersectObject(deck);
    assert.ok(hits.length > 0, 'missing road under ' + [x,z]);
    return hits[0].point.y;
  };
  for (const { a, b } of legs) for (let j = 1; j < 22; j++) {
    const [x, z, y] = a.map((v, i) => v + j/22*(b[i]-v));
    near(height(x,z), y+.03, .01);
  }
  for (const { a, b, width } of pads) {
    const dx = b[0]-a[0], dz = b[1]-a[1], hw = .5*width / Math.hypot(dx,dz);
    for (const [x,z] of [a,b]) for (const d of [-hw, hw]) height(x - d*dz, z + d*dx);
  }
});

test('M11 plateau does not form a step across the two wheel lines or the road centre', () => {
  // Preserve the actual west edge at z=46. The old shelf crossed the
  // last 1.5 m of the grade with a 30 cm step, hidden in plan view.
  const poly = [[0,13],[18,13],[18,52],[10,46],[0,46]];
  const scene = new THREE.Scene();
  const tracks = [{ points: [[4,44.5],[12,42],[22,38]], width: 4, y: 6 }];
  buildVisuals({ scene }, { levels: [{ poly, y: 6 }], ramps: legs, rampPads: pads, tracks });
  assert.deepEqual(poly, [[0,13],[18,13],[18,52],[10,46],[0,46]]);
  const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0,-1,0));
  const { a, b } = legs.at(-1);
  const d = Math.hypot(b[0]-a[0], b[1]-a[1]);
  const dx = (b[0]-a[0])/d, dz = (b[1]-a[1])/d;
  scene.updateMatrixWorld();
  for (const wheel of [-1.1, 0, 1.1]) {
    let prev;
    for (let j = -46; j <= 32; j++) {
      const s = j*.05;
      ray.ray.origin.set(b[0] + dx*s - dz*wheel, 10, b[1] + dz*s + dx*wheel);
      const hit = ray.intersectObject(scene, true)[0];
      assert.ok(hit, 'open gap at ' + [wheel,s]);
      const y = hit.point.y;
      if (prev !== undefined) assert.ok(Math.abs(prev-y) < .026, 'lip at ' + [wheel,s,prev,y]);
      near(y, 6 + Math.min(0,s)*1.4/d, .04);
      prev = y;
    }
  }
});

test('Wheel marks are a continuous single-channel field across the turn, without raised crossing strips', () => {
  const road = { width: 4, points: [[2,22],[10,22],[14,21],[14,13]] };
  const t = plateauWear([road]), b = plateauWear([road,road]);
  assert.equal(t.format, THREE.RedFormat);
  assert.ok(t.generateMipmaps && t.image.data.byteLength < 700000);
  assert.deepEqual(t.image.data, b.image.data);
  const sample = (x,z) => t.image.data[Math.floor(z*10)*t.image.width + Math.floor(x*10)];
  for (const [x,z] of road.points) assert.ok(sample(x,z) > 250);
  assert.ok(sample(5,22) > sample(5,23) && sample(5,23) > sample(5,24));
  assert.equal(sample(5,25),0);
  t.dispose(); b.dispose();
});

test('M08 both straight cuts keep the old measurement triangles and join the worn verge', () => {
  for (const [a,b,w,hash] of sides) {
    const ramp = terrainRamp(a,b,w,{ top: 'gravel', side: 'rockOchre', faceUp: true });
    const bank = ramp.children.at(-1).geometry;
    assert.equal(positionHash(bank), hash);
    checkBank(bank);
    const p = ramp.children[0].geometry.attributes.position;
    const same = new Set();
    for (let j = 0; j < p.count; j++) same.add([p.getX(j),p.getY(j),p.getZ(j)].join());
    const { position: q, uv } = bank.attributes;
    let joined = 0;
    for (let j = 0; j < q.count; j++) {
      if (j && uv.getX(j) === uv.getX(j-1)) continue;
      if (same.has([q.getX(j),q.getY(j),q.getZ(j)].join())) joined++;
    }
    assert.ok(joined >= 2*Math.round(Math.hypot(b[0]-a[0], b[1]-a[1])/.15), 'every verge station touches');
  }
});

test('M11 fan and both tracks sit over the foot, facing up with finite alpha', () => {
  const g = roadDust(legs[0].a, legs[0].b).geometry;
  const { position: p, color, normal } = g.attributes;
  assert.equal(color.itemSize, 4);
  assert.ok(color.array.every(Number.isFinite));
  for (let i = 0; i < p.count; i++) {
    assert.ok(normal.getY(i) > .99);
    assert.ok(Math.abs(p.getZ(i)-57) < 3.4);
    assert.ok(p.getX(i) > 16 && p.getX(i) < 21);
    assert.ok(color.getW(i) >= 0 && color.getW(i) <= 1);
  }
});

test('Hardpan wear uses two shared draws, deterministic scatter and world-locked gravel', () => {
  const yard = () => ruinedYard([[[3,4],[13,4],[13,17]]], [[4,6],[4,18]], 3.98);
  const a = yard(), b = yard();
  assert.equal(a.children.length, 2);
  const { position: p, uv } = a.children[0].geometry.attributes;
  for (let i = 0; i < p.count; i++) {
    near(uv.getX(i), p.getX(i)/3);
    near(uv.getY(i), p.getZ(i)/3);
  }
  for (const [i,m] of a.children.entries()) {
    assert.equal(m.material, b.children[i].material);
    assert.deepEqual(m.geometry.attributes.position.array, b.children[i].geometry.attributes.position.array);
  }
});
