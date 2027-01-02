import * as THREE from 'three';
import { test, assert, near } from './lib.mjs';
import { Selection } from '../../src/render/selection.js';
import { unitClimbTrack } from '../../src/world/placement.js';

function scene(grid, groundY = () => 0) {
  const c = { selected: true, alive: true, stance: 'stand', object3d: new THREE.Group(), pathIndex: 0 };
  const w = { grid, commandos: [c], events: { on: () => () => {} }, groundY };
  const s = new Selection(new THREE.Scene());
  s.attach(w);
  s.pulseT = 3;
  return { c, w, s };
}

function trace(s) {
  const geo = s.pathLines[0].geometry, { position: p, lineDistance: d } = geo.attributes;
  assert.equal(s.pathLines[0].children[0].geometry, geo);
  const points = [];
  let distance = 0;
  for (let i = 0; i < geo.drawRange.count; i++) {
    const q = new THREE.Vector3().fromBufferAttribute(p, i);
    if (i) distance += points.at(-1).distanceTo(q);
    near(d.getX(i), distance, 1e-4);
    points.push(q);
  }
  return points;
}

test('Valhalla • painted and x-ray selection stay on the landing, across a storey boundary', () => {
  // The ledge is 20 m up. Just across the edge, grid datum and relief change together.
  const { s, c, w } = scene({ elevAt: x => x < 0 ? 0 : 20 }, x => x < 0 ? 13.66 : .05 * x);
  c.object3d.position.y = 20;
  s.update(0);
  const ring = s.rings[0], p = ring.geometry.attributes.position;
  assert.equal(ring.geometry, ring.children[0].geometry);
  const shape = () => Array.from({ length: p.count }, (_, i) => p.getY(i));
  const first = shape(), version = p.version;
  near(ring.position.y, 20.01);
  assert(Math.max(...first) > .02 && Math.min(...first) >= -.001);
  s.update(0);
  assert.equal(p.version, version);
  s.clickEffect(0, 0);
  const click = s.clickEffects[0].mesh.geometry.attributes.position;
  for (let i = 0; i < click.count; i++) assert(Math.abs(click.getY(i) - 20.04) < .07);

  c._ladder = {};
  c.object3d.position.y = 22;
  s.update(0);
  assert(shape().every(y => y === 0));
  // A climb and its landing can share the same plan position.
  c._ladder = null;
  c.object3d.position.y = 20;
  s.update(0);
  assert.deepEqual(shape(), first);

  // A rising road on its own support must still have a real slope.
  const grade = (x, z) => 21 + z * .39;
  w.shelfRoadAt = (x, z, y) => y >= 21 ? grade : null;
  c.object3d.position.y = 21;
  s.update(0);
  for (let i = 0; i < p.count; i++) near(p.getY(i), .39 * p.getZ(i), 1e-5);
  s.dispose();
});

test('A two-stage ladder preview keeps the deck and the dashed distance in both directions after load', () => {
  const a = { x: 25.1, y: 13, z: 63.5 }, b = { x: 25.1, y: 20, z: 60.5 };
  const d = { x: 27.8, y: 26, z: 58 };
  const ladder = id => ({ id, kind: 'ladder' });
  const { s, c } = scene({ elevAt: (x, z) => z < 60 ? 0 : 13 }, (x, z) => x > 27.7 ? .10 : 0);
  c.object3d.position.set(a.x, 13, a.z);
  c.path = [{ ...b, link: ladder(4) }, { ...d, link: ladder(5) }];
  s.update(0);
  const p = trace(s);
  assert(p.some(v => Math.abs(v.y - 20.08) < 1e-5));
  for (let i = 1; i < p.length; i++) assert(p[i].y >= p[i - 1].y);
  near(p.at(-1).y, 26.18, 1e-5);
  const buf = s.pathLines[0].geometry.attributes.lineDistance;
  c.path = [{ ...b, link: ladder(5) }, { ...a, link: ladder(4) }];
  c.object3d.position.set(26.5, 23, 59.2);
  s.update(0);
  const q = trace(s);
  near(q[0].y, 23.08, 1e-5);
  for (let i = 1; i < q.length; i++) assert(q[i].y <= q[i - 1].y && q[i - 1].distanceTo(q[i]) < 1.001);
  near(q.at(-1).y, 13.08, 1e-5);
  assert.equal(s.pathLines[0].geometry.attributes.lineDistance, buf);
  s.dispose();
});

test('The close projection follows the posed climber between links, without moving him', () => {
  const { s, c } = scene({ elevAt: () => 0 });
  const bone = (x, y) => ({ matrixWorld: new THREE.Matrix4().makeTranslation(x, y, 4) });
  c.object3d.position.set(2, 3, 4);
  c.model = { _lc: { w: 1 }, real: { inner: { bones: {
    pelvis: bone(2.8, 5), ball_l: bone(2.7, 4.28), ball_r: bone(2.8, 4.035)
  } } } };
  s.update(0);
  const ring = s.rings[0];
  near(ring.position.x, 2.8);
  near(ring.position.y, 4.01);
  c.model._lc.w = .5;
  s.update(0);
  near(ring.position.x, 2.4);
  c.model._lc = null;
  s.update(0);
  near(ring.position.x, 2);
  assert.deepEqual(c.object3d.position.toArray(), [2, 3, 4]);
  s.dispose();
});

test('A climb preview clears the wall, keeps the drop both ways and follows a changing gorge bed', () => {
  const a = { x: 1, y: 0, z: 1 }, b = { x: 8, y: 0, z: 1 };
  const grid = {
    cell: 1, cols: 10, rows: 3, block: new Uint8Array(30), blockTop: new Float32Array(30),
    version: 1, links: [{ id: 2, a, b }]
  };
  grid.block[13] = 1;
  grid.blockTop[13] = 2;
  const { s, c, w } = scene(grid, x => Math.min(0, Math.abs(x - 6) - 1));
  for (const [start, dest] of [[a, b], [b, a]]) {
    const wp = { ...dest, link: { id: 2, kind: 'climb' } };
    c.path = [wp];
    c.object3d.position.set(start.x, start.y, start.z);
    c._climb = null;
    s.update(0);
    const v = trace(s);
    assert(v.some(p => p.x > 3 && p.x < 4 && p.y > 2));
    assert(v.some(p => p.y < -.6));
    const T = unitClimbTrack(w, start, wp);
    c._climb = { wp, T, x: start.x, z: start.z, s: T.L * .93 };
    c.object3d.position.x += (dest.x - start.x) * .93;
    s.update(0);
    assert(trace(s).every(p => p.y < .2));
  }
  s.dispose();
});

test('Desert plateau • dashes turn onto the measured rock and stop at the boot, both ways', () => {
  // The footholds are east of the walk segment. The destination lies west
  // of the crest. A straight interpolation would point at the next building.
  const a = { x: 61, y: 0, z: 63.5 }, b = { x: 60.25, y: 6, z: 60.25 };
  const { s, c, w } = scene({ elevAt: () => 0, links: [{ id: 9, a, b }] });
  const F = { foot: a, top: b, fx: .6, fz: -.8, k: 0, s0: 2.11, over: 6 };
  w.climbFrames = new Map();
  const bone = y => ({ matrixWorld: new THREE.Matrix4().makeTranslation(62, y, 62.2) });
  for (const [dir, up] of [['ab', true], ['ba', false]]) {
    w.climbFrames.set('9:' + dir, { segs: [{ F, T: { up } }] });
    const start = up ? a : b, to = up ? b : a, wp = { ...to, link: { kind: 'climb', id: 9 } };
    c.path = [wp];
    c._climb = null;
    c.model = null;
    c.object3d.position.copy(start);
    s.update(0);
    const line = trace(s);
    assert(line.some(p => p.x > 62 && p.y > .5 && p.y < 5.5));
    for (let i = 1; i < line.length; i++) assert(line[i - 1].distanceTo(line[i]) <= 1.0001);
    c._climb = { wp, T: {} };
    c.object3d.position.set(60.7, 3, 62);
    c.model = { _lc: { w: 1, F }, real: { inner: { bones: {
      pelvis: bone(4), ball_l: bone(3.035), ball_r: bone(3.27)
    } } } };
    s.update(0);
    const cut = trace(s);
    assert(cut.every(p => up ? p.y >= 3.079 : p.y <= 3.081));
    near(cut.at(-1).y, to.y + .08);
    // The command is unchanged, but its x-ray dashes must not cross
    // the chest while rising or the heel when coming back down.
    c.model._lc.C = { up };
    c.model._lc.state = { onRungs: 1 };
    s.update(0);
    const clear = trace(s);
    assert(clear.every(p => up ? p.y > 4.95 : p.y < 2.7));
    near(clear.at(-1).y, to.y + .08);
    c.model._lc.state = { feet: { l: { zone: 'deck' }, r: { zone: 'deck' } } };
    c.model.real.inner.bones.ball_l = bone(6);
    c.model.real.inner.bones.ball_r = bone(6);
    s.update(0);
    near(s.rings[0].position.y, 6.01);
    assert.deepEqual(c.object3d.position.toArray(), [60.7, 3, 62]);
  }
  s.detach();
  assert.equal(s._footings.size, 0);
  assert.deepEqual(s.rings[0].userData, {});
  s.dispose();
});
