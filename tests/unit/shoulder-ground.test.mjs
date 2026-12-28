import assert from 'node:assert/strict';
import { test } from './lib.mjs';
import { armLimit } from '../../src/engine/shoulder.js';

test('shoulder: M21 rear terrace stays out of the lens at the 4m shooting position', () => {
  const grid = { cell: 0.5, blockAt: () => false, elevAt: (x) => x < 56 ? 7 : 4 };
  const back = (z, eye) => armLimit(grid, 57.5, z, -1, 0, eye, 0.22);
  for (let z = 42; z < 46; z += 0.005) {
    const boom = back(z, 5.55);
    assert.ok(Math.abs(boom - 1.27) < 1e-8);
    assert.equal(back(z, 7.8), 3.6);
  }
});
