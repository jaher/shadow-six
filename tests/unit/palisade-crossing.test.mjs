import * as THREE from 'three';
import { test, assert, near } from './lib.mjs';
import { getMission } from '../../src/missions/index.js';
import { buildWall } from '../../src/art/dressing.js';
import { collectParts, measureFrame } from '../../src/art/ladder-frame.js';
import { ladderPace } from '../../src/art/ladder-climb.js';
import { Parts, buildWireRun } from '../../src/art/wire-obstacles.js';

function frame(link, group) {
  group.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(link.a.x, link.a.y + 2, link.a.z), new THREE.Vector3(6, 7, 6));
  return measureFrame(link, collectParts(group, box, new Set()));
}

function camp() {
  const m = getMission('m02');
  const def = m.structures.find(o => o.id === 'camp_wall');
  const wall = buildWall(def.segments[0], { ...def, theater: 'snow' });
  const ladder = m.ladders.find(o => o.id === 'ladder_sw');
  const end = ([x, z, y]) => ({ x, y, z });
  const links = [
    { id: 3, kind: 'climb', a: end(m.climbLinks[0].a), b: end(m.climbLinks[0].b) },
    { id: 4, kind: 'ladder', a: end([ladder.x, ladder.z, ladder.y]), b: end(ladder.top), enabled: !ladder.raised },
  ];
  return { wall, links };
}

test('M02: both stakes at the lowered camp ladder count toward the vault above the wall walk', () => {
  const { wall, links: [, ladder] } = camp();
  const f = frame(ladder, wall);
  assert.equal(f.H, 2.2);
  assert.ok(f.over > 3.1 && f.over < 3.25 && f.topClear);
  const pace = ladderPace({ ladderFrames: new Map([[ladder.id, f]]) }, ladder);
  assert.ok(pace.vault);
  assert.equal(pace.n, 9);
  assert.ok(pace.nat < 6.5);
});

test('Rampart: require a bearing on both sides of the gap, clear of narrow trim', () => {
  const link = { kind: 'ladder', a: { x: 0, y: 0, z: 0 }, b: { x: 0, y: 2.2, z: 1.1 } };
  const crest = (marks, depth = .28) => {
    const wall = new THREE.Group();
    const box = (x, y, w, h, d) => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d));
      b.position.set(x, y, .59);
      wall.add(b);
    };
    box(0, 1.35, 7, 2.7, .28);
    for (const x of marks) box(x, 2.89, .173, .4, depth);
    return frame(link, wall).over;
  };
  for (const marks of [[], [.14], [-.14], [-.22, .22]]) near(crest(marks), 2.7, 1e-5);
  near(crest([-.14, .14], .02), 2.7, 1e-5);
  near(crest([-.14, .14]), 3.09, 1e-5);
});

test('M02: end the coping on paired brackets at both access points, keep the barrier below', () => {
  const { wall, links } = camp();
  const { type, points, def, coping } = wall.userData.wireRun;
  const run = (links) => buildWireRun(type, points, def, { parts: new Parts(), coping, links });
  const closed = run([]);
  const open = run(links);
  assert.deepEqual(open.P.guards, closed.P.guards);
  assert.equal(open.brackets.filter(b => b.stop || b.start).length, 4);
  for (const link of links) {
    const { d } = open.run.project(link.a.x, link.a.z);
    const L = open.brackets.findLast(b => b.d < d);
    const R = open.brackets.find(b => b.d > d);
    assert.ok(L.stop && R.start && d - L.d >= .63 && R.d - d >= .63);
    for (const b of [L, R]) {
      assert.ok(coping.stakes.some(s => s.x === b.x && s.z === b.z));
      for (const p of Object.values(b.pts).flat()) {
        const joins = open.P.items.filter(({ path }) => [path[0], path.at(-1)].some(end =>
          Math.hypot(...p.map((x, i) => x - end[i])) < 1e-6));
        assert.equal(joins.filter(it => !it.barbs).length, 1, 'one loop on the arm');
        assert.equal(joins.filter(it => it.barbs).length, 1, 'one loaded strand at that loop');
      }
    }
    for (const part of open.P.items) {
      const arc = part.path.map(p => open.run.project(p[0], p[2]).d);
      assert.ok(Math.max(...arc) <= d - .58 || Math.min(...arc) >= d + .58, 'clear of wire, straps and returns');
    }
  }
  const l = links[0];
  const second = { ...l, a: { ...l.a, x: l.a.x + .78 }, b: { ...l.b, x: l.b.x + .78 } };
  const paired = run([l, second]).brackets;
  assert.deepEqual(run([second, l]).brackets, paired);
  assert.equal(paired.filter(b => b.stop || b.start).length, 2);
  const unrelated = links.map(l => ({ ...l, walk: 'stairs' }));
  assert.deepEqual(run(unrelated).brackets, closed.brackets);
});
