import { Group, Matrix4 } from 'three';
import { test, assert } from './lib.mjs';
import { B, NavGrid } from '../../src/world/grid.js';
import { landingTurn } from '../../src/art/transport-pose.js';
import { ContactShadows } from '../../src/render/contact-shadows.js';

test('A shoulder landing needs room for the head and both boots, including after a reload', () => {
  const grid = new NavGrid(16, 16, .25);
  for (const downed of [true, false]) {
    const spot = { x: 8, z: 8, heading: 0 };
    const unit = { ...spot, downed, world: { grid } };
    const model = { unit };
    const st = { kind: 'putDown', spot, carrier: { y: 0 } };
    grid.block.fill(0);
    grid.elev.fill(0);
    const open = landingTurn(model, st);
    assert.ok(downed ? open < -1.4 : open > 1.4);
    assert.equal(landingTurn(model, { ...st, kind: 'release' }), 0);
    unit.carryDrop = { how: 'gentle', mode: 'shoulder' };
    assert.equal(landingTurn(model), open);
    unit.carryDrop = { how: 'shot', mode: 'shoulder' };
    assert.equal(landingTurn(model), 0);
    for (const edge of [grid.block, grid.elev]) {
      for (const sign of [-1, 1]) {
        edge.fill(0);
        const row = Math.floor((8 + sign * .88) / grid.cell);
        edge.fill(edge === grid.block ? B.HIGH : 1, row * grid.cols, (row + 1) * grid.cols);
        assert.equal(landingTurn(model, { ...st, spot: { ...spot } }), 0);
        unit.carryDrop = { how: 'gentle', mode: 'shoulder' };
        assert.equal(landingTurn(model), 0);
      }
      edge.fill(0);
    }
  }
});

test('Close support shadows follow the visible heel and sleeve through a release without marking a raised leg', () => {
  const contact = new ContactShadows();
  const actor = { object3d: new Group() };
  const world = { groundY: x => .02 * x, commandos: [], enemies: [], vehicles: [] };
  const joint = (x, y) => ({ matrixWorld: new Matrix4().makeTranslation(x, y, 0) });
  const bones = {
    foot_l: joint(1, .095), ball_l: joint(1.1, .175),
    foot_r: joint(.6, .6), ball_r: joint(.8, .7),
    lowerarm_l: joint(.3, .067), hand_l: joint(.05, .072),
  };
  const body = { state: 'carried', alive: false, carriedBy: actor, object3d: new Group(), model: { real: { inner: { bones } } } };
  world.enemies.push(body);
  try {
    contact.update(world, actor, 1);
    assert.equal(contact.count, 2);
    const m = new Matrix4();
    contact.getMatrixAt(0, m);
    assert.ok(Math.abs(m.elements[12] - 1.01) < .001);
    assert.ok(Math.abs(m.elements[13] - .0262) < .001);
    body.state = 'dead';
    body.carriedBy = null;
    contact.update(world, actor, 1);
    assert.equal(contact.count, 2);
    contact.update(world, actor, 0);
    assert.equal(contact.count, 0);
    body.buried = true;
    contact.update(world, actor, 1);
    assert.equal(contact.count, 0);
  } finally {
    contact.dispose();
    contact.geometry.dispose();
    contact.material.dispose();
  }
});
