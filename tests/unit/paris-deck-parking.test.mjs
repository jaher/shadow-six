import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { test, assert, near } from './lib.mjs';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import mission from '../../src/missions/m15_paris_burning.js';
import { parisTraffic } from '../../src/art/m15-paris.js';
import { parkedCars } from '../../src/art/parked-cars.js';
import { bridgeLevel, parisBridge, parisDeckAt } from '../../src/art/paris-bridges.js';
import { seatParisCar } from '../../src/art/paris-deck-parking.js';

const decks = mission.structures.filter(s => s.type === 'bridge').map(parisBridge);
const camera = scale => new THREE.OrthographicCamera(-480 / scale, 480 / scale, 270 / scale, -270 / scale);

// Only referenced vertices count. The near and far tyres share a position
// buffer but use different indices. Exclude spares from the contact count.
function check(holder, br, row, dimensions, far) {
  const [asset, x, z, heading] = row;
  const [length, width] = dimensions;
  const tag = [br.id, asset, far ? 'far' : 'near'].join(' ');
  const c = Math.cos(heading), s = Math.sin(heading);
  const p = new THREE.Vector3(), m = new THREE.Matrix4(), local = new THREE.Matrix4();
  let wheels = 0, stamps = 0, margin = Infinity, rail = Infinity, kerb = Infinity;
  holder.updateMatrixWorld(true);
  holder.traverseVisible(o => {
    if (!o.isMesh) return;
    const { index, attributes } = o.geometry;
    const stamp = o.name === 'veh:contact';
    const wheel = o.isInstancedMesh || o.parent.parent.name.startsWith('wheel_');
    const tyre = wheel && o.material.name === 'veh:tyre';
    for (let i = 0; i < (o.count || 1); i++) {
      if (o.isInstancedMesh) o.getMatrixAt(i, local);
      else local.identity();
      m.multiplyMatrices(o.matrixWorld, local);
      let lo = Infinity, hi = -Infinity;
      for (const j of index.array) {
        p.fromBufferAttribute(attributes.position, j).applyMatrix4(m);
        const u = (p.x - br.x) * br.c + (p.z - br.z) * br.s;
        const h = p.y - bridgeLevel(br, u);
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
        if (stamp) continue;
        const edge = br.hd - Math.abs((p.z - br.z) * br.c - (p.x - br.x) * br.s);
        rail = Math.min(rail, edge);
        if (h < .08) kerb = Math.min(kerb, edge - br.walk);
        margin = Math.min(margin,
          length / 2 - Math.abs((p.x - x) * c + (p.z - z) * s),
          width / 2 - Math.abs((p.z - z) * c - (p.x - x) * s));
      }
      if (stamp) {
        assert.ok(lo > .003 && hi < .010, tag + ' contact shade ' + lo + '..' + hi);
        stamps++;
      } else if (tyre) {
        near(lo, 0, far && asset === 'r75_sidecar' ? .003 : .0001, tag + ' tread');
        wheels++;
      } else if (wheel) {
        // Check the metal rim in model space, including the R75's coarse front wheel.
        assert.ok(lo / holder.scale.y > .10, tag + ' low rim ' + lo);
      } else assert.ok(lo > .13, tag + ' low chassis ' + lo);
    }
  });
  assert.ok(margin >= 0, tag + ' OBB margin ' + margin);
  assert.ok(rail > .50 && kerb > .10, tag + ' rail ' + rail + ' kerb ' + kerb);
  assert.equal(wheels, asset === 'r75_sidecar' ? 3 : 4, tag);
  assert.equal(stamps, asset === 'r75_sidecar' ? 0 : 5, tag);
}

test('Paris bridges support all 50 tyres at both LODs without changing a parking footprint', async () => {
  const { vehiclePlacements, VEHICLE_OBB_DIMS } = parisTraffic();
  const rows = vehiclePlacements.filter(row => row[5] === true);
  assert.equal(rows.length, 13);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(() => ({ name: 'geometryOnly', loadTexture: async () => null }));
  const bikes = [];
  for (const suffix of ['', '_lod2']) {
    const path = 'assets/models/vehicles/cars_moto/r75_sidecar_grey' + suffix + '.glb';
    bikes.push((await loader.parseAsync(readGlbArrayBuffer(path), '')).scene);
  }

  const fleet = parkedCars(), scales = new Map();
  let releases = 0;
  for (const row of rows) {
    const [asset, x, z, heading, paint] = row;
    const br = decks.find(b => parisDeckAt([b], x, z) != null);
    const holder = new THREE.Group();
    holder.position.set(x, .04, z);
    holder.rotation.y = Math.PI / 2 - heading;
    const coach = fleet.place(holder, asset, paint);
    const release = seatParisCar(holder, decks, asset);
    assert.deepEqual([holder.position.x, holder.position.z], [x, z]);
    const nose = new THREE.Vector3(0, 0, 1).applyQuaternion(holder.quaternion).setY(0).normalize();
    near(nose.x, Math.cos(heading));
    near(nose.z, Math.sin(heading));
    if (!scales.has(asset)) scales.set(asset, holder.scale.x);
    assert.ok(holder.scale.x >= .94 && holder.scale.x <= 1);
    assert.deepEqual(holder.scale.toArray(), Array(3).fill(scales.get(asset)));
    if (coach) {
      const shade = holder.getObjectByName('veh:contact');
      shade.geometry.addEventListener('dispose', () => releases++);
    }
    for (const far of [false, true]) {
      if (!coach) holder.clear().add(bikes[Number(far)]);
      fleet.frame(camera(far ? 25 : 120));
      check(holder, br, row, VEHICLE_OBB_DIMS[asset], far);
    }
    release?.();
  }
  assert.equal(releases, 11);
  fleet.dispose();
});

test('Paris deck placement keeps the authored datum when an axle is off the deck', () => {
  const br = decks[0], holder = new THREE.Group();
  holder.position.set(br.x + br.c * br.reach, .31, br.z + br.s * br.reach);
  holder.rotation.y = Math.atan2(br.c, br.s);
  holder.updateMatrix();
  const initial = holder.matrix.clone();
  seatParisCar(holder, [br], 'r75_sidecar');
  holder.updateMatrix();
  assert.deepEqual(holder.matrix, initial);
});
