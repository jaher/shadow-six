import * as THREE from 'three';
import { assert, near, test } from './lib.mjs';
import { syntheticFrame, collectParts, _debug } from '../../src/art/ladder-frame.js';
import { endShift, ladderEndShift } from '../../src/art/ladder-climb.js';

function walk({ side = 1, width = 1, height = 2, depth = .66 } = {}) {
  const F = syntheticFrame({ id: 1, a: { x: 0, y: 0, z: 0 }, b: { x: 0, y: 2, z: .8 } });
  const group = new THREE.Group();
  function box(x, y, z, w, h, d) {
    const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d));
    o.position.set(x, y, z);
    group.add(o);
  }
  if (side) box(side * .4, 1.98, .7, 1.2, .04, .6);
  box(0, 2 + height / 2, .4 + depth + .2, width, height, .4);
  group.updateMatrixWorld(true);
  const parts = collectParts(group, new THREE.Box3().setFromObject(group), new Set());
  F.source = 'drawn';
  F.deck = true;
  F.landing = _debug.landingRoom(parts, F);
  return F;
}

test('tank walk: face along the supported grating and leave room for a head at the top', () => {
  for (const side of [-1, 1]) {
    const F = walk({ side });
    near(F.landing.o, -.26, 1e-5);
    near(F.landing.x, side, 1e-5);
    const w = { ladderFrames: new Map([[1, F]]) };
    const draw = ladderEndShift(w, 0, 2, .8);
    near(draw.z, -.14, 1e-5);
    near(draw.weight, 1, 1e-5);
    // At ground level the pre-existing rung clearance still applies.
    const ordinary = { ladderFrames: new Map([[1, walk({ width: .08 })]]) };
    assert.deepEqual(ladderEndShift(w, 0, 0, .8), ladderEndShift(ordinary, 0, 0, .8));
    assert.equal(ladderEndShift(w, 2, 2, .8), null);
    assert.equal(F.top.z, .8);
  }
});

test('tank walk: no turn for a cable, a low rail, a broad landing or a missing floor', () => {
  for (const opts of [{ width: .08 }, { height: 1.2 }, { depth: 1.14 }, { side: 0 }]) {
    const F = walk(opts);
    assert.equal(F.landing, undefined);
    assert.equal(endShift(F, 'top'), null);
  }
});
