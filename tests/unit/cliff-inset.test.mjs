import { test, assert } from './lib.mjs';
import { getMission } from '../../src/missions/index.js';
import { buildStructure } from '../../src/world/map-builder.js';
import { lowSurfaces } from '../../src/world/placement-visual.js';
import { gameplayGeometry } from '../../src/engine/gameplay-geometry.js';

// These maps hide their cliff under the mission's own scenery. The simulation
// still measures its triangles for ground heights and standing clearance.
function cliff(mid, id) {
  const mission = getMission(mid), def = mission.structures.find((s) => s.id === id);
  const [width, depth] = mission.size;
  const ctx = { world: { width, depth }, theater: mission.theater, hidden: new Set(mission.script.hides) };
  return buildStructure(def, ctx).object3d;
}

for (const [mid, id] of [['m11', 'crater'], ['m05', 'summit'], ['m08', 'plateau']]) {
  test(`${mid} ${id} keeps the same collision triangles across browser edge-length roundoff`, () => {
    const baseline = cliff(mid, id), hypot = Math.hypot;
    let alternate;
    try {
      // This other rounding reproduces the Firefox crater on Node. Restore
      // the builtin immediately after one synchronous build, even on error.
      Math.hypot = (...v) => v.length === 2 ? Math.sqrt(v[0] * v[0] + v[1] * v[1]) : hypot(...v);
      alternate = cliff(mid, id);
    } finally {
      Math.hypot = hypot;
    }
    const mesh = (o) => gameplayGeometry(o.getObjectByProperty('isMesh', true).geometry);
    const a = mesh(baseline), b = mesh(alternate);
    assert.ok(a.attributes.position.count > 100);
    assert.deepEqual(b.attributes.position.array, a.attributes.position.array);
    assert.deepEqual(b.index.array, a.index.array, 'same diagonals across the cap');
    if (mid === 'm11') {
      const sample = (o) => lowSurfaces(o, { maxY: 0.8, cell: 0.2 });
      assert.deepEqual(sample(alternate), sample(baseline));
    }
  });
}
