import { assert, near, test } from './lib.mjs';
import { Commando } from '../../src/entities/commando.js';
import { World } from '../../src/world/world.js';
import { buildMap } from '../../src/world/map-builder.js';
import { T } from '../../src/world/grid.js';
import { walkFromKeys } from '../../src/engine/key-walk.js';
import { syntheticFrame } from '../../src/art/ladder-frame.js';
import { SEINE_LEVEL, seineFlight } from '../../src/art/m15-seine.js';
import M15 from '../../src/missions/m15_paris_burning.js';

function river() {
  const w = new World({ size: M15.size, mission: M15 });
  buildMap(w, M15, { meshes: false });
  const u = w.add(new Commando({ role: 'diver', ...w.grid.quayLadders.get(136).a }));
  w.runBelTicks(.05);
  return { g: w.grid, w, u };
}

function advance(u, count) {
  for (let i = 0; i < count; i++) {
    u.world.tick++;
    u.world.time += 1/60;
    u.update(1/60);
  }
}

test('Seine: no flat shortcuts between water and street, including beyond bridge cuts and on both islands', () => {
  const { g } = river();
  const swimmer = { swim: true };
  const wet = k => !g.bridge[k] && (g.terrain[k] === T.WATER || g.terrain[k] === T.SHALLOW);
  const open = new Set();
  for (let j = 0; j < g.rows; j++) for (let i = 0; i < g.cols; i++) {
    if (!wet(g.idx(i, j)) || !g.isWalkable(i, j, swimmer)) continue;
    for (const [di, dj] of [[-1,0],[1,0],[0,-1],[0,1]]) {
      if (!g.isWalkable(i+di, j+dj) || wet(g.idx(i+di, j+dj))) continue;
      const f = seineFlight((i+.5)*g.cell, (j+.5)*g.cell, 1.5);
      assert.ok(f, 'unprotected edge ' + [i, j, di, dj]);
      open.add(f);
    }
  }
  assert.equal(open.size, 3);
  assert.ok(!g.walkableLine(237.547, 97.835, 238.6, 93.388, swimmer));
});

test('Seine: each iron gives the Marine a usable two-way crossing and a grip above the coping', () => {
  const { g, u } = river();
  assert.equal(g.quayLadders.size, 38);
  for (const [id, l] of g.quayLadders) {
    assert.ok(g.linkAllowed(l, 'diver'));
    assert.ok(!g.linkAllowed(l, 'sniper'));
    assert.equal(l.quay.station, id);
    const f = syntheticFrame(l);
    assert.equal(f.source, 'quay');
    assert.ok(f.H > 4 && f.railTop > f.H + .8 && f.foot.y < SEINE_LEVEL - 1);
    near(f.rungs[1] - f.rungs[0], l.quay.pitch);
    for (const up of [true, false]) {
      const from = up ? l.a : l.b, to = up ? l.b : l.a;
      u.setPosition(from.x, from.z);
      u.stance = up ? 'swim' : 'stand';
      assert.ok(u.issue({ type: 'move', x: to.x, z: to.z }));
      advance(u, 60);
      assert.equal(u._ladder?.link, l, 'station ' + id);
      assert.equal(u._ladder.up, up);
      advance(u, 480);
      near(u.x, to.x); near(u.z, to.z); near(u.y, 0);
      assert.equal(u.stance, up ? 'stand' : 'swim');
    }
  }
});

test('Seine: direct movement enters a facing ladder, release and reload finish on the same side', () => {
  const { g, u, w } = river(), l = g.quayLadders.get(136);
  const queue = [];
  const input = { game: { state: 'playing', enqueue: f => queue.push(f) }, world: w, canOrder: true,
    held: new Set(['KeyW']), selection: [u], orderMove: (x, z) => queue.push(() => u.issue({ type: 'move', x, z })) };
  u.selected = true;
  for (const up of [true, false]) {
    const from = up ? l.a : l.b, to = up ? l.b : l.a;
    const shoulder = { unit: u, viewYaw: () => Math.atan2(from.x - to.x, from.z - to.z) };
    u.setPosition(from.x, from.z);
    u.stance = up ? 'swim' : 'stand';
    const step = () => {
      walkFromKeys(input, 1/60, shoulder);
      while (queue.length) queue.shift()();
      advance(u, 1);
    };
    input.held.add('KeyW');
    for (let i = 0; i < 62; i++) step();
    input.held.clear();
    step();
    for (const t of [0, 155]) {
      advance(u, t);
      const climb = u._ladder;
      assert.equal(climb?.link, l);
      const d = JSON.parse(JSON.stringify(u.serialize()));
      u.deserialize(d);
      near(u._ladder.s, climb.s); near(u._ladder.rise, climb.rise);
      near(u.x, d.x); near(u.z, d.z);
      assert.equal(u._ladder.up, up);
    }
    advance(u, 290);
    near(u.x, to.x); near(u.z, to.z);
    assert.equal(u._ladder, null);
  }
  u.diving = true;
  assert.ok(u.pathQuery().noLinks);
});
