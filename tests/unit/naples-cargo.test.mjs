import * as THREE from 'three';
import { test, near, assert } from './lib.mjs';
import { getMission } from '../../src/missions/index.js';
import { Geo } from '../../src/art/castle-kit.js';
import '../../src/art/naples-kit.js';
import { buildHandcart, buildStall, buildBarricade } from '../../src/art/e02-dressing.js';
import { LIFT } from '../../src/art/pavement/road-mesh.js';

const fixtures = [
  ['cart_marina', buildHandcart, 1.10],
  ['stall_marina', buildStall, 1.20],
  ['barr_crates_n', buildBarricade, .88],
  ['barr_crates_s', buildBarricade, .88],
];
const mission = getMission('e02');

function cargo(id, build) {
  const s = mission.structures.find(o => o.id === id);
  const G = new Geo('e02:props');
  build(G,s);
  const group = G.build('e02:props');
  const vertices = [];
  const c = Math.cos(s.rot), n = Math.sin(s.rot);
  for (const mesh of group.children) {
    const { position, normal, uv } = mesh.geometry.attributes;
    for (const attr of [position, normal, uv]) assert.ok(attr.array.every(Number.isFinite));
    for (let i=0; i<position.count; i++) {
      const x=position.getX(i)-s.x, z=position.getZ(i)-s.z;
      vertices.push({ x:x*c+z*n, y:position.getY(i), z:z*c-x*n, mat:mesh.name.split(':').at(-1) });
      if (i%3===2) {
        const [a,b,d] = [0,1,2].map(j => new THREE.Vector3().fromBufferAttribute(position,i-j));
        assert.ok(b.sub(a).cross(d.sub(a)).lengthSq() > 1e-12, 'zero area face in '+id);
      }
    }
  }
  return { s, vertices };
}

test('E02 lower quarter loads stay in their rotated blockers, rest on the setts and keep each old visible top', () => {
  for (const [id, fn, h] of fixtures) {
    const { s, vertices } = cargo(id, fn);
    assert.equal(s.level,'A');
    assert.ok(s.block > 0);
    assert.ok(vertices.every(p => Math.abs(p.x)<=s.w/2 && Math.abs(p.z)<=s.d/2),id);
    near(Math.min(...vertices.map(p=>p.y)), LIFT);
    near(Math.max(...vertices.map(p=>p.y)), h);
  }
});

test('E02 both cart wheels and shaft shoes bear on the stones, two bearings link axle to bed', () => {
  const { vertices } = cargo('cart_marina', buildHandcart);
  const r=(1-LIFT)/2, axis=r+LIFT;
  for (const k of [-1,1]) {
    const tyre = vertices.filter(p => p.mat==='np_iron' && k*p.z>.5 && Math.abs(Math.hypot(p.x+.30,p.y-axis)-r)<1e-5);
    assert.equal(new Set(tyre.map(p=>Math.atan2(p.y-axis,p.x+.30).toFixed(3))).size,40);
    near(Math.min(...tyre.map(p=>p.y)), LIFT);
    const shoe = vertices.filter(p => p.mat==='np_iron' && k*p.z>0 && p.x>1);
    near(Math.min(...shoe.map(p=>p.y)), LIFT);
    near(Math.max(...shoe.map(p=>p.y)), Math.min(...vertices.filter(p=>p.mat==='np_timber' && k*p.z>0 && p.x>1).map(p=>p.y)));
    const blocks = vertices.filter(p=>p.mat==='np_timber' && Math.abs(p.x+.30)<.09 && Math.abs(k*p.z-.33)<.07);
    near(Math.min(...blocks.map(p=>p.y)), axis+.027);
    near(Math.max(...blocks.map(p=>p.y)), .68);
  }
});

test('E02 both barricades carry their sack row on the fallen cupboard doors', () => {
  for (const [id, fn] of fixtures.slice(2)) {
    const { vertices } = cargo(id, fn);
    const wood = vertices.filter(p=>p.mat==='np_door');
    near(Math.min(...wood.map(p=>p.y)), LIFT);
    const high = vertices.filter(p=>p.mat==='np_sack' && p.y>.49);
    assert.ok(high.length);
    near(Math.max(...wood.map(p=>p.y)), Math.min(...high.map(p=>p.y)));
    for (const axis of ['x','z']) {
      const min=Math.min(...wood.map(p=>p[axis])), max=Math.max(...wood.map(p=>p[axis]));
      assert.ok(high.every(p=>p[axis]>min && p[axis]<max));
    }
  }
});
