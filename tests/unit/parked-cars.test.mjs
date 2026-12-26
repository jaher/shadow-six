import * as THREE from 'three';
import { test, assert, near } from './lib.mjs';
import { parkedCars } from '../../src/art/parked-cars.js';
import { Coachwork, turned } from '../../src/art/coachwork.js';
import { refinement } from '../../src/art/refinement.js';
import { SceneryCurves } from '../../src/art/curved-mesh.js';

const extent = { horch901: [1.9, 4.9], opel_blitz_cargo: [2.4, 6.3],
  opel_blitz_tanker: [2.4, 6.3], citroen11: [1.9, 4.8], kubelwagen: [1.6, 3.8] };

const camera = scale => new THREE.OrthographicCamera(-480 / scale, 480 / scale, 270 / scale, -270 / scale);

test('Paris parking keeps every solid part inside the authored footprint, in metres', () => {
  const fleet = parkedCars();
  for (const [asset, [w, d]] of Object.entries(extent)) {
    const group = new THREE.Group();
    assert.ok(fleet.place(group, asset, 'grey_top'));
    fleet.frame(camera(120));
    const box = new THREE.Box3();
    let tyreCount = 0;
    group.updateMatrixWorld(true);
    group.traverseVisible(o => {
      if (!o.isMesh || o.name === 'veh:contact') return;
      // Test the actual vertices. The AABB of a tilted part can overstate
      // the space used at a corner.
      const p = o.geometry.attributes.position, v = new THREE.Vector3();
      const a = new THREE.Matrix4();
      if (o.isInstancedMesh && o.name === 'veh:tyre') tyreCount += o.count;
      for (let j = 0; j < (o.count || 1); j++) {
        if (o.isInstancedMesh) o.getMatrixAt(j, a);
        for (let i = 0; i < p.count; ++i) box.expandByPoint(v.fromBufferAttribute(p, i).applyMatrix4(a));
      }
      assert.ok(o.material.isMeshStandardMaterial);
      assert.equal(o.material.map.colorSpace, THREE.SRGBColorSpace);
      assert.equal(o.material.map.anisotropy, 8);
      assert.equal(o.material.aoMap, o.material.roughnessMap);
      assert.equal(o.material.roughnessMap, o.material.metalnessMap);
      for (const t of [o.material.normalMap, o.material.roughnessMap]) {
        assert.equal(t.colorSpace, THREE.NoColorSpace);
        assert.ok(t.generateMipmaps);
      }
    });
    assert.ok(box.min.x >= -w / 2 && box.max.x <= w / 2, asset + ' width ' + box.min.x + '..' + box.max.x);
    assert.ok(box.min.z >= -d / 2 && box.max.z <= d / 2, asset + ' length ' + box.min.z + '..' + box.max.z);
    near(box.min.y, 0);
    assert.equal(tyreCount, 4);
  }
  assert.equal(fleet.place(new THREE.Group(), 'rowboat', 'wood'), false);
  fleet.dispose();
});

test('Horch windows pass through glass, with no opaque canvas panels across the apertures', () => {
  const fleet = parkedCars(), group = new THREE.Group();
  fleet.place(group, 'horch901', 'grey_top');
  fleet.frame(camera(120));
  group.updateMatrixWorld(true);
  for (const side of [-1, 1]) for (const z of [-.793, -.087]) {
    const ray = new THREE.Raycaster(new THREE.Vector3(side * 2, 1.583, z), new THREE.Vector3(-side, 0, 0), 0, 1.26);
    const hits = ray.intersectObject(group);
    assert.ok(hits.length && hits.every(hit => hit.object.material.name === 'veh:glazing'));
    assert.equal(hits[0].object.material.depthWrite, false);
    assert.equal(hits[0].object.castShadow, false);
  }
  fleet.dispose();
});

test('parked cars share GPU buffers and place each wheel against its own stone', () => {
  const fleet = parkedCars(), a = new THREE.Group(), b = new THREE.Group();
  const world = { roads: { raiseAt: (x, z) => x > 0 && z > 0 ? .16 : 0 } };
  fleet.place(a, 'citroen11', 'grey', world);
  fleet.place(b, 'citroen11', 'grey');
  const tyre = a.getObjectByName('veh:tyre'), other = b.getObjectByName('veh:tyre');
  assert.equal(tyre.geometry, other.geometry);
  assert.equal(tyre.material, other.material);
  assert.notEqual(tyre.instanceMatrix, other.instanceMatrix);
  a.updateMatrixWorld(true);
  for (let j = 0; j < 4; j++) {
    const m = new THREE.Matrix4();
    tyre.getMatrixAt(j, m);
    const v = new THREE.Vector3().applyMatrix4(m).applyMatrix4(tyre.matrixWorld);
    near(v.y, world.roads.raiseAt(v.x, v.z) + .035);
  }
  let buffers = 0, textures = 0, instances = 0;
  tyre.geometry.addEventListener('dispose', () => buffers++);
  tyre.material.roughnessMap.addEventListener('dispose', () => textures++);
  for (const o of [tyre, other]) o.addEventListener('dispose', () => instances++);
  fleet.dispose();
  assert.deepEqual([buffers, textures, instances], [1, 1, 2]);
});

test('parked geometry collapses to the same vertices and UVs, with no index chatter', () => {
  const fleet = parkedCars(), group = new THREE.Group();
  fleet.place(group, 'horch901', 'grey_top');
  const mesh = group.getObjectByName('veh:enamel'), trim = group.getObjectByName('coachwork:trim');
  const low = mesh.geometry;
  for (const scale of [20, 31, 34, 32, 34.9]) {
    fleet.frame(camera(scale));
    assert.equal(mesh.geometry, low);
    assert.equal(trim.visible, false);
  }
  fleet.frame(camera(36));
  const high = mesh.geometry;
  assert.ok(high.index.count > low.index.count * 3);
  assert.equal(high.attributes.position, low.attributes.position);
  const { position, coarsePoint, uv, coarseUV } = high.attributes;
  for (const i of low.index.array) {
    near(new THREE.Vector3().fromBufferAttribute(position, i).distanceTo(new THREE.Vector3().fromBufferAttribute(coarsePoint, i)), 0);
    near(uv.getX(i), coarseUV.getX(i));
    near(uv.getY(i), coarseUV.getY(i));
  }
  for (const scale of [100, 38, 34, 31, 33, 30.1]) {
    fleet.frame(camera(scale));
    assert.equal(mesh.geometry, high);
    assert.equal(trim.visible, true);
  }
  fleet.frame(camera(29));
  assert.equal(mesh.geometry, low);
  const lod = refinement(), perspective = new THREE.PerspectiveCamera(60, 16 / 9, .1, 200);
  lod.frame(perspective);
  const pos = new THREE.Vector3(0, 0, -14); // 33.4 px/m at the reference height
  assert.ok(lod.active(pos, true));
  assert.ok(!lod.active(pos, false));
  lod.dispose();
  fleet.dispose();
});

test('turned casing closes around an integer texture period with continuous normals', () => {
  const g = turned([[-.04, .36], [0, .4], [.06, .38]], 4, .6, 48);
  const { position, normal, uv } = g.attributes;
  for (let j = 0; j < 3; j++) {
    const a = j * 49, b = a + 48;
    for (const attr of [position, normal]) {
      near(new THREE.Vector3().fromBufferAttribute(attr, a).distanceTo(new THREE.Vector3().fromBufferAttribute(attr, b)), 0);
    }
    near(uv.getX(b) - uv.getX(a), 4);
    near(uv.getY(a), uv.getY(b));
  }
  near((uv.getY(49) - uv.getY(0)) * .6, Math.hypot(.04, .04));
});

test('the timber grain wraps continuously around all four sides of each board', () => {
  for (const size of [[.07, .148, 3.222], [2.067, .148, .066], [.07, 1.11, .148]]) {
    const axis = size.indexOf(Math.max(...size));
    const b = new Coachwork();
    b.box('timber', 0xffffff, [0, 0, 0], size, .008);
    const { position: p, normal: n, uv } = b.parts.get('timber')[0].attributes;
    const seen = new Map();
    let joins = 0;
    for (let i = 0; i < p.count; ++i) {
      if (Math.floor(i * 3 / p.count) === axis) continue; // end grain
      const key = new THREE.Vector3().fromBufferAttribute(p, i).toArray().map(x => x.toFixed(5)).join(',');
      near((uv.getX(i) - .5) * .36, p.getComponent(i, axis));
      if (seen.has(key)) {
        const j = seen.get(key), dv = uv.getY(i) - uv.getY(j);
        near(dv, Math.round(dv));
        near(new THREE.Vector3().fromBufferAttribute(n, i).dot(new THREE.Vector3().fromBufferAttribute(n, j)), 1);
        ++joins;
      }
      seen.set(key, i);
    }
    assert.equal(joins, 16);
  }
});

test('Paris parking bays clear lamps and parapets without removing a solid', async () => {
  const { parisTraffic } = await import('../../src/art/m15-paris.js');
  const p = parisTraffic(), before = JSON.stringify(p.vehiclePlacements);
  assert.equal(p.vehiclePlacements.length, 136); // master kerb-parking fleet (m15-cars), 2 dropped vs graphics 138
  assert.equal(p.vehiclePlacements.filter(row => row[5] != null).length, 13);
  assert.ok(p.occupied(195.02, 63.84)); // master kerb-parked kubelwagen centre
  assert.ok(p.occupied(136, 62));
  assert.ok(!p.occupied(136.44, 62.1, .18));
  assert.ok(p.landing(383, 147, 2.2, -Math.atan2(12, 28)));
  assert.ok(!p.landing(380, 148, 1.1, 0));
  assert.ok(!p.spaceForSeat({ x: 370, z: 136.2, ry: 0 }));
  assert.equal(p.posts.length, 0);
  assert.ok(!p.spaceForSeat({ x: 13, z: 190, ry: 0 }));
  assert.ok(p.posts.length > 0);
  for (const { x, z } of p.posts) {
    assert.ok(Math.hypot(x - 13, z - 190) + .11 < .72);
    assert.ok(!p.occupied(x, z, .105));
  }
  assert.equal(JSON.stringify(p.vehiclePlacements), before);
});

test('tyre support samples the tread, raised paving, shader clipping and a landing', async () => {
  const { seatTyres } = await import('../../src/art/tyre-contact.js');
  const pavement = new THREE.Group(), holder = new THREE.Group();
  const add = (x, height, z) => {
    const geo = new THREE.PlaneGeometry(.4, .4).rotateX(-Math.PI / 2).translate(x, height, z);
    const m = new THREE.Mesh(geo);
    m.userData.pavement = true;
    pavement.add(m);
    return geo;
  };
  add(1, .2, .36);
  add(-1, .046, 0);
  const clip = add(-1, .23, 0);
  clip.setAttribute('aPave', new THREE.Float32BufferAttribute(new Float32Array(16).fill(-1), 4));
  const stone = new THREE.Mesh(new THREE.BoxGeometry(1, .12, 2));
  stone.position.set(1, .29, -2);
  stone.rotation.y = 1;
  const wheels = [1, -1].flatMap(x => [0, -2].map(z => ({ x, z })));
  const car = { userData: { radius: .4 } };
  seatTyres(pavement, null, [{ car, holder, wheels }], [stone]);
  assert.ok(wheels[0].h > .15 && wheels[0].h < .17);
  near(wheels[1].h, .35);
  near(wheels[2].h, .046);
  near(wheels[3].h, .016);
});

test('the scenery subdivision pass leaves the spare tyre under its own LOD control', () => {
  const fleet = parkedCars(), group = new THREE.Group(), pool = new SceneryCurves();
  fleet.place(group, 'horch901', 'grey_top');
  const spare = group.getObjectByName('veh:tyre'), original = spare.geometry;
  assert.ok(original.attributes.coarsePoint && !spare.isInstancedMesh);
  pool.enter(group);
  pool.update(new THREE.Vector3(1, 0, 0));
  assert.equal(spare.geometry, original);
  fleet.frame(camera(110));
  assert.notEqual(spare.geometry, original);
  pool.clear();
  fleet.frame(camera(25));
  assert.equal(spare.geometry, original);
  fleet.dispose();
});

test('the short saloon clears the unmodified Wallace fountain and keeps its wheels on the kerb', async () => {
  const { PARIS_GLB_SWAPS } = await import('../../src/art/m15-paris.js');
  assert.deepEqual(PARIS_GLB_SWAPS.find(([id]) => id === 'wallace_2')[2], {});
  const fleet = parkedCars(), holder = new THREE.Group(), yaw = -.18;
  holder.position.set(369.5, 0, 136.5);
  holder.rotation.y = Math.PI / 2 - yaw;
  const world = { roads: { raiseAt: x => x > 370 ? .09 : 0 } };
  fleet.place(holder, 'citroen11', 'grey', world);
  fleet.frame(camera(120));
  holder.updateMatrixWorld(true);
  const v = new THREE.Vector3(), a = new THREE.Matrix4(), front = new THREE.Vector3(Math.cos(yaw), 0, Math.sin(yaw));
  const center = new THREE.Vector3(369.5, 0, 136.5);
  const limit = new THREE.Vector3(372, 0, 136).sub(center).dot(front) - .52;
  let tyres = 0;
  holder.traverseVisible(o => {
    if (!o.isMesh || o.name === 'veh:contact') return;
    const p = o.geometry.attributes.position;
    for (let j = 0; j < (o.count || 1); ++j) {
      a.identity();
      if (o.isInstancedMesh) o.getMatrixAt(j, a);
      if (o.isInstancedMesh && o.name === 'veh:tyre') {
        ++tyres;
        v.set(0, 0, 0).applyMatrix4(a).applyMatrix4(o.matrixWorld);
        near(v.y, world.roads.raiseAt(v.x) + .035);
      }
      for (let k = 0; k < p.count; ++k) {
        v.fromBufferAttribute(p, k).applyMatrix4(a).applyMatrix4(o.matrixWorld);
        const d = v.sub(center).dot(front);
        assert.ok(d < limit - .09 && d >= -2.4);
      }
    }
  });
  assert.equal(tyres, 4);
  fleet.dispose();
});
