import * as THREE from 'three';
import { test, assert } from './lib.mjs';
import { getMission } from '../../src/missions/index.js';
import { collectParts, castEntry } from '../../src/art/ladder-frame.js';
import { planClimb } from '../../src/art/wall-climb.js';

test('M08: both hands and both feet can use all four cliff faces, right up to the crest', () => {
  const m = getMission('m08'), scene = new THREE.Group();
  const end = ([x, z, y]) => ({ x, y, z });
  const links = m.climbLinks.map(l => ({ id: l.id, kind: 'climb', a: end(l.a), b: end(l.b) }));
  assert.equal(links.length, 4);
  const [width, depth] = m.size;
  m.script.visuals({ width, depth, scene, grid: { links }, structures: new Map() });
  scene.updateMatrixWorld(true);
  for (const link of links) {
    const box = new THREE.Box3().setFromPoints([link.a, link.b]).expandByScalar(2.5);
    const parts = collectParts(scene, box, new Set());
    const climb = planClimb(link, 'ba', parts);
    assert.equal(climb.kind, 'up', link.id);
    const { F } = climb.segs[0];
    const ray = new THREE.Vector3(F.fx, 0, F.fz);
    const start = new THREE.Vector3(), offset = [];
    // Cast from clear air. Starting at the predicted handhold would
    // miss the back of the old overhang, 60 cm in front of the hands.
    for (let i = 12; i <= 158; i++) for (let j = -4; j <= 4; j++) {
      const y = i * .025, w = j * .08;
      start.set(F.foot.x + F.lx * w, y, F.foot.z + F.lz * w);
      const distance = castEntry(parts, start, ray, F.hd + 1.7);
      assert.ok(distance != null, link.id + ' open seam at ' + start.toArray());
      offset.push(F.s0 + F.k * y - distance);
    }
    const first = Math.min(...offset), last = Math.max(...offset);
    assert.ok(first > -.12 && last <= 0, link.id + ' surface outside reach ' + [first, last]);
    assert.ok(last - first > .01, link.id + ' lost its rock relief');
  }
});
