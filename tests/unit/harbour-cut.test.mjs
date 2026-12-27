/** E08. Measure the drawn surface and the navigation strips independently. */
import * as THREE from 'three';
import { MeshBVH } from '../../vendor/three-mesh-bvh/index.module.js';
import { getMission } from '../../src/missions/index.js';
import { ROAD_RAMP, ROAD_HEAD, QUAY_HEAD, QUAY_RUN, SHORE_HEAD, SHORE_PATH, RETAINERS, Y } from '../../src/missions/scripts/e08-layout.js';
import { harbourRoad, stoneFlight } from '../../src/art/terrain/harbour-cut.js';
import { stoneStep } from '../../src/art/stair-gait.js';
import { flightWorld, levelIndex } from '../../src/world/stairs.js';
import { findPath } from '../../src/world/pathfinding.js';
import { loadGrid } from './mission-check.mjs';
import { test, assert } from './lib.mjs';

function measure(mesh) {
  const tree = new MeshBVH(mesh.geometry, { indirect: true });
  const ray = new THREE.Ray(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
  return (x,z) => {
    ray.origin.set(x, 12, z);
    const hit = tree.raycastFirst(ray, THREE.FrontSide);
    assert.ok(hit, `uncovered ground at ${x},${z}`);
    return hit.point.y;
  };
}

test('E08 the two bluff cuts reach the terrace, the quay turn is level and the parapets stay solid', () => {
  const { grid: g } = loadGrid(getMission('e08'));
  for (const {a: [x,z], width} of [ROAD_RAMP, SHORE_PATH]) {
    for (let d = -width/2+.25; d < width/2; d += .5) {
      assert.equal(g.elevAt(x+d, z-.15), Y, 'no missing row at the lip');
    }
    for (const [a,b] of [[-.6,.9],[.9,-.6]]) {
      const path = findPath(g, x,z+a, x,z+b, { role: 'sniper' });
      assert.equal(path?.length, 2, 'a direct path through the mouth');
    }
  }
  for (const { points: [[x,start], [,end]], h } of RETAINERS) {
    for (let z = start+.25; z < end; z += .5) {
      const {i,j} = g.worldToCell(x,z), k = g.idx(i,j);
      assert.ok(g.blockAt(x,z));
      assert.equal(g.sightTop(k,{heightOf: () => h-Y}), h);
    }
  }
  for (let x = 79.75; x < 81.5; x += .5) {
    for (let z = 85.25; z < 88.5; z += .5) assert.equal(g.elevAt(x,z), Y);
  }
  for (const [a,b] of [[[80,84],[98,87.3]], [[98,87.3],[80,84]]]) {
    const path = findPath(g, ...a, ...b, { role: 'spy' });
    assert.ok(path?.length && path.length < 60, 'no detour to the road');
  }
});

test('E08 road tyre lines have relief and the support query follows the paved triangles', () => {
  const { mesh, height, support } = harbourRoad(ROAD_RAMP, ROAD_HEAD, null);
  const cast = measure(mesh);
  const { a: [x,z], b: [,end] } = ROAD_RAMP;
  assert.equal(support(x,z+5,0), null, 'not projected from below');
  let rut = 0;
  for (let j = 0; j <= 400; j++) {
    const at = z + (end-z)*j/400;
    for (const d of [-2.29,-.87,.03,1.27,2.13]) {
      const y = cast(x+d,at);
      assert.ok(Math.abs(Math.max(0,y)-height(x+d,at)) < .00001, 'track or beach, whichever is higher, at ' + [x+d,at,y,height(x+d,at)]);
    }
    rut += height(x,at) - (height(x-.84,at)+height(x+.84,at))/2;
  }
  assert.ok(rut/401 > .02, 'raised centre');
});

for (const [way, head, label] of [[SHORE_PATH,SHORE_HEAD,'shore'],[QUAY_RUN,QUAY_HEAD,'quay']]) {
  test('E08 ' + label + ' every foothold has a physical stone and the swing connects adjacent plants', () => {
    const { mesh, flight: f, height, support } = stoneFlight(way,head);
    const cast = measure(mesh);
    assert.equal(f.risers.length, 40);
    assert.ok(f.rise < .21);
    for (let k = 1; k <= f.risers.length; k++) {
      const s = f.risers[k-1]+.5*f.tread;
      for (const v of [-.68,0,.68]) {
        const {x,z} = flightWorld(f,s,v);
        assert.ok(Math.abs(height(x,z)-cast(x,z)) < .016);
        assert.equal(support(x,z,f.levels[k]).flight,f);
      }
    }
    for (const stride of [1,2]) for (const side of [0,1]) {
      let last;
      for (let i = 0; i < 4000; i++) {
        const a = stoneStep(f, i*f.tread/100, side, stride);
        if (a.planted) {
          assert.equal(a.y, f.levels[levelIndex(f,a.s)]);
          if (last?.planted) assert.equal(last.s, a.s);
        }
        if (last) assert.ok(Math.abs(a.s-last.s)<.021 && Math.abs(a.y-last.y)<.021);
        last = a;
      }
    }
  });
}
