import * as THREE from 'three';
import { test, assert, near } from './lib.mjs';
import { getMission } from '../../src/missions/index.js';
import { RoadIndex, normalizeRoadNetwork } from '../../src/world/roads.js';
import { LIFT } from '../../src/art/pavement/road-mesh.js';
import { parisFreight } from '../../src/art/freight-paris.js';

test('Paris freight stays within its street colliders and clear of the raised kerbs', () => {
  const roads = new RoadIndex(normalizeRoadNetwork(getMission('m15')),440,240);
  const cargo = parisFreight({roads}), root = new THREE.Group(), circles = [];
  for (const key of ['hq','ammo','yard','quay']) cargo.add(root,circles,key);
  assert.equal(circles.length,30);
  assert.deepEqual(circles[10],[354,146.5,.9]);
  root.updateMatrixWorld(true);
  const q = new THREE.Vector3();
  root.children.forEach((g,i) => {
    const [x,z,r] = circles[i];
    for (const m of g.children) {
      const p = m.geometry.attributes.position;
      for (let j=0; j<p.count; j++) {
        q.fromBufferAttribute(p,j).applyMatrix4(m.matrixWorld);
        assert.ok(Math.hypot(q.x-x,q.z-z) < r);
        if (p.getY(j)>.2) continue;
        const floor = Math.max(.016,LIFT + (roads.at(q.x,q.z)?.raise ?? -.028));
        assert.ok(q.y>=floor-1e-5);
        if (Math.abs(p.getY(j))<1e-6) near(q.y,floor,1e-5);
      }
    }
  });
  cargo.dispose();
});

test('Paris freight refinement drops only fully collapsed triangles below the deadband', () => {
  const cargo = parisFreight({}), root = new THREE.Group();
  cargo.add(root,[],'quay');
  const camera = new THREE.OrthographicCamera(-1,1,1,-1,.1,100);
  const mesh = root.children[0].children[0];
  const frame = ppm => {
    camera.zoom = ppm/270;
    camera.updateProjectionMatrix();
    cargo.frame(camera);
    return mesh.geometry;
  };
  const high = frame(100);
  assert.equal(frame(31),high);
  const low = frame(29);
  assert.ok(low.index.count < high.index.count*.65);
  assert.equal(frame(34),low);
  assert.equal(frame(36),high);
  const p = high.attributes.coarsePoint;
  const same = (a,b) => p.getX(a)===p.getX(b) && p.getY(a)===p.getY(b) && p.getZ(a)===p.getZ(b);
  let n=0;
  for (let i=0; i<high.index.count; i+=3) {
    const a = high.index.getX(i), b = high.index.getX(i+1), c = high.index.getX(i+2);
    if (same(a,b) || same(b,c) || same(c,a)) continue;
    for (const j of [a,b,c]) assert.ok(same(j,low.index.getX(n++)));
  }
  assert.equal(n,low.index.count);
  cargo.dispose();
});
