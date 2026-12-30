// The M10 pickup exposed two independent covers over the first-person rig.
// Use mission data and the real prop builder, including both sources of loose masonry.
import * as THREE from 'three';
import { MISSIONS } from '../../src/missions/index.js';
import { buildProp } from '../../src/art/props.js';
import { drapeOnGround } from '../../src/art/kit-terrain.js';
import { standingCells } from '../../src/world/placement-visual.js';
import { test, assert } from './lib.mjs';

const mission = MISSIONS.find(m => m.id === 'm10');
const trenches = mission.structures.filter(s => s.type === 'trench');
const props = [...trenches, mission.structures.find(s => s.id === 'rw1')];
const load = (s) => buildProp(s.type, s, { theater: 'desert', world: { mission } });

test('trench: both banks face up, keep the floor open and follow grade including the bags', () => {
  assert.equal(trenches.length, 4);
  for (const s of trenches) {
    const { object3d: proxy } = load(s);
    const g = proxy.children.find(c => c.userData.drape);
    assert.ok(proxy.userData.navProxy && g.userData.clip === false);
    assert.ok(g.userData.drape);
    const bank = g.children.find(c => c.material?.name === 'kit:track:sand');
    const bags = g.children.find(c => c.isInstancedMesh);
    const before = bank.geometry.attributes.position.clone(), p = bank.geometry.attributes.position;
    const mats = bags.instanceMatrix.array.slice();
    const bag = bags.geometry.attributes.position.array.slice();
    const floor = (x, z) => -.128 + .027*(x-13) + .012*(z-56);
    assert.ok(drapeOnGround(g, floor) >= 3);
    assert.equal(drapeOnGround(g, floor), 0);
    for (let i = 0; i < p.count; ++i) {
      const x = p.getX(i), z = p.getZ(i);
      assert.ok(Math.abs(p.getY(i) - before.getY(i) - floor(x,z)) < 1e-5);
      assert.ok(bank.geometry.attributes.normal.getY(i) > .4);
    }
    for (let i = 12; i < mats.length; i += 16) {
      assert.ok(Math.abs(mats[i+1] + floor(mats[i], mats[i+2]) - bags.instanceMatrix.array[i+1]) < 1e-5);
    }
    assert.deepEqual(bags.geometry.attributes.position.array, bag);
    const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0,-1,0));
    for (let k = 1; k < s.points.length; ++k) {
      const [x,z] = s.points[k-1], [u,v] = s.points[k];
      for (let j = .22; j <= .8; j += .07) {
        ray.ray.origin.set(x + j*(u-x), 1, z + j*(v-z));
        assert.equal(ray.intersectObject(bank).length, 0, s.id);
      }
    }
  }
});

test('trench: M10 prone bodies and Sapper reach stay above the visible floor and clear of the ruin', () => {
  const trench = load(trenches[0]).object3d.children.find(c => c.userData.drape);
  const { object3d: run, footprints } = load(props.at(-1));
  const wall = run.children.find(c => c.userData.drape);
  assert.ok(wall && wall.userData.clip === false);
  assert.deepEqual(footprints, buildProp('wall', props.at(-1), { theater: 'desert' }).footprints);
  const floor = () => -.128;
  const skin = wall.children.find(m => m.name.endsWith(':skin')).geometry.attributes.position;
  const plaster = skin.array.slice();
  for (const g of [trench, wall]) drapeOnGround(g, floor);
  const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0,-1,0));
  assert.deepEqual(skin.array, plaster);
  const u = mission.commandos.filter(c => c.stance === 'crawl');
  assert.equal(u.length, 4);
  for (const c of u) {
    const sapper = c.role === 'sapper';
    for (let x = c.x-1; x < c.x+(sapper ? 2.1 : 1.13); x += .14) {
      for (let z = c.z-.35; z < c.z+(sapper ? 1.1 : .35); z += .12) {
        ray.ray.origin.set(x, 1, z);
        const hit = ray.intersectObjects([trench, wall])[0];
        assert.ok(!hit || hit.point.y < floor()+.003, `covered at ${x}, ${z} by ${hit?.object.name}`);
      }
    }
  }
});


test('trench: no pinholes through the wall end seen from the M10 retrieval', () => {
  const wall = load(props.at(-1)).object3d.children.find(c => c.userData.drape);
  drapeOnGround(wall, () => -.128);
  const core = wall.children.find(c => c.name.endsWith(':masonry'));
  // f270, looking up across the corner just as the steel clears the sand.
  const camera = new THREE.PerspectiveCamera(60, 16/9, .01, 50);
  camera.position.set(11.955, .17174, 56.00534);
  camera.quaternion.set(.020595, .932038, .053651, -.357776).normalize();
  camera.updateMatrixWorld();
  const ray = new THREE.Raycaster(), point = new THREE.Vector2();
  for (let i = 672; i < 790; i += 2) for (let j = 5; j < 330; j += 23) {
    ray.setFromCamera(point.set(i/640 - 1, 1 - j/360), camera);
    assert.ok(ray.intersectObject(core).length, `daylight at ${i}, ${j}`);
  }
});

// At .25 m on flat ground (including samples outside M10's bounds).
test('trench: the prone and falling body stamps retain the authored banks after dressing', () => {
  const counts = [503, 658, 588, 690];
  for (const [i, s] of trenches.entries()) {
    const g = load(s).object3d, drawn = g.children.find(c => c.userData.drape);
    const sample = () => standingCells(g, () => 0, { cell: .25, lo: .15, hi: 1.2 });
    const cells = sample();
    assert.equal(cells.size, counts[i]);
    const hidden = g.children.filter(c => c.userData.navProxy);
    assert.ok(hidden.length && hidden.every(c => !c.material.visible && !c.castShadow));
    drapeOnGround(drawn, (x, z) => .025*x - .013*z);
    assert.deepEqual(sample(), cells);
    drawn.removeFromParent();
    assert.deepEqual(sample(), cells);
  }
});
