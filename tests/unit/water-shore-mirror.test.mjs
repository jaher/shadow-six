import { assert, test } from './lib.mjs';
import { buildWater, waterBodyDescriptors } from '../../src/art/water.js';
import { waterBodiesFromGrid } from '../../src/art/water/grid.js';
import { MISSIONS } from '../../src/missions/index.js';
import { T } from '../../src/world/grid.js';

test('shore mirrors use the bank field and the mission’s authored distortion', () => {
  const grid = { cols: 20, rows: 12, cell: .5, terrain: new Uint8Array(240).fill(T.WATER) };
  const shore = { wetAt: () => 1, margin: 4 };
  const module = { waterBodiesFromGrid, createWater: () => ({ addBody: o => ({ o }) }) };
  function body(water = {}, field = shore) {
    const r = buildWater({ renderer: {} }, {}, grid, { water }, 'temperate', { module, shore: field });
    return r.bodies[0].o;
  }
  const paris = MISSIONS.find(m => m.id === 'm15').water;
  assert.equal(body(paris).reflDistort, paris.reflDistort);
  assert.equal(body().sdf, shore.wetAt);
  assert.equal(body().reflUnbias, true);
  assert.equal(body({ reflUnbias: false }).reflUnbias, false);
  assert.equal(body({ reflDistort: 0 }).reflDistort, 0);
  assert.equal(body({}, null).reflUnbias, undefined);
  const plain = waterBodyDescriptors(grid, {}, 'temperate', waterBodiesFromGrid);
  assert.ok(plain.every(d => d.reflUnbias === undefined));
});
