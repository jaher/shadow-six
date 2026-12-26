/** Burnt road hulls must stay supported during the roll, including after restore. */
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { test, assert, near } from './lib.mjs';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { GLTFLoader } from '../../src/engine/glb-gzip.js';
import { headingToRotY } from '../../src/core/math.js';
import { PhysicsVisuals } from '../../src/render/physics-visuals.js';
import { setWreckRoll } from '../../src/render/wreck-rest.js';

const path = f => new URL('../../assets/models/vehicles/' + f, import.meta.url);
const models = JSON.parse(readFileSync(path('manifest.json'))).models;
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
loader.register(() => ({ name: 'geometry-only', loadTexture: () => Promise.resolve(null) }));

async function rig(id, def, heading) {
  const root = new THREE.Group(), lods = new Map(), object3d = new THREE.Group();
  object3d.position.set(84, 6, 17);
  object3d.rotation.y = headingToRotY(heading);
  object3d.add(root);
  for (const [i, file] of models[id].lods.entries()) {
    if (!file) continue;
    const { scene } = await loader.parseAsync(readGlbArrayBuffer(path(file)), '');
    root.add(scene);
    lods.set(i, scene);
  }
  const wreckInstance = { model: id, root, lods, lod: 0 };
  return { def, object3d, heading, destroyed: true, model: { visual: { wreckInstance } } };
}

const draw = (v, time) => PhysicsVisuals.prototype._vehicles({ time, vehicles: [v] });
const floor = group => {
  const box = new THREE.Box3();
  group.traverseVisible(o => { if (o.isMesh) box.expandByObject(o, true); });
  return box.min.y;
};

test('wreck rest: cooked road vehicles touch the plateau on both flanks and the roof, on every tick and LOD', async () => {
  let count = 0;
  for (const [id, model] of Object.entries(models)) {
    if (!model.destroyed || model.group !== 'cars_moto') continue;
    const v = await rig(id, { kind: 'land' }, 0.3);
    const wreck = v.model.visual.wreckInstance;
    for (const [i, group] of wreck.lods) {
      wreck.lod = i;
      draw(v, 0);
      group.traverseVisible(o => { if (o.isMesh) assert.doesNotMatch(o.material.name, /^veh:tar/); });
      if (id.startsWith('opel_blitz')) {
        const door = group.getObjectByName('door_r');
        v.object3d.rotation.y = 0;
        wreck.root.rotation.z = 0;
        wreck.root.position.set(0, 0, 0);
        v.object3d.updateMatrixWorld(true);
        assert.ok(new THREE.Box3().setFromObject(door, true).min.x > 84 - 1.14, 'door inside bed width');
        v.object3d.rotation.y = headingToRotY(v.heading);
      }
      for (const sign of [-1, 1]) {
        const impulse = Object.freeze({ dx: 0, dz: sign, t0: 0, ang: Math.PI });
        v.blastFlip = impulse;
        for (let tick = 0; tick <= 55; tick++) {
          draw(v, tick / 60);
          v.object3d.updateMatrixWorld(true);
          near(floor(group), 6, 0.002, id + ' LOD ' + i + ' tick ' + tick);
          near(wreck.root.rotation.x, 0);
          near(wreck.root.rotation.y, 0);
        }
        near(wreck.root.rotation.z, Math.PI * sign);
        v.blastFlip = { ...impulse, t0: -1000, ang: Math.PI / 2 };
        draw(v, 0);
        const p = wreck.root.position.clone();
        draw(v, 0);
        near(p.distanceTo(wreck.root.position), 0);
        near(wreck.root.rotation.z, Math.PI * sign / 2);
        v.object3d.updateMatrixWorld(true);
        near(floor(group), 6, 0.002, id + ' restored');
        near(v.object3d.position.y, 6);
      }
      count++;
    }
  }
  assert.ok(count >= 14);
});

test('wreck rest: rolling the Blitz moves only its own door once, never the parked wreck or inactive LOD', async () => {
  const v = await rig('opel_blitz_cargo_burnt', { kind: 'land' }, 0);
  const w = v.model.visual.wreckInstance;
  const door = lod => lod.getObjectByName('door_r').quaternion;
  const staticLorry = w.lods.get(0).clone(true);
  const parked = door(staticLorry).clone(), far = door(w.lods.get(2)).clone();
  draw(v, 0);
  draw(v, 1);
  near(door(w.lods.get(0)).angleTo(parked), 0.55);
  assert.ok(door(w.lods.get(2)).equals(far));
  assert.ok(door(staticLorry).equals(parked));
});

test('wreck rest: cargo lorry crossfade follows the LOD masks, including a reversal', async () => {
  const v = await rig('opel_blitz_cargo_burnt', { kind: 'land' }, 0);
  const w = v.model.visual.wreckInstance;
  const sample = () => { setWreckRoll(w, -Math.PI / 2); return w.root.position.y; };
  const high = sample();
  w.lod = 2;
  const low = sample();
  assert.ok(Math.abs(high - low) > 0.05);
  w.fading = true;
  for (const [lod, weight] of [[2, 0.8], [2, 0.3], [0, 0.3], [0, 0.7], [0, 1]]) {
    w.lod = lod;
    w.weight = weight;
    near(sample(), low + (high - low) * weight);
  }
});

test('wreck rest: head-on hits leave armour on its tracks, aircraft on their wheels and boats afloat', async () => {
  for (const [id, kind, armor] of [
    ['sdkfz251_c_burnt', 'land', 'light'], ['panzer3_j_burnt', 'land', 'heavy'],
    ['patrol_boat_burnt', 'boat'], ['fw_c30_autogiro_burnt', 'plane'],
  ]) {
    const v = await rig(id, { kind, armor }, 0);
    const wreck = v.model.visual.wreckInstance;
    v.blastFlip = { dx: 1, dz: 0, t0: 0, ang: Math.PI / 2 };
    v.blastRock = { dx: 0, dz: 1, t0: 0, dv: 8 };
    v.object3d.rotation.x = 0.03;
    v._rocked = true;
    draw(v, 0.2);
    near(v.object3d.rotation.x, 0);
    near(v.object3d.rotation.y, Math.PI / 2);
    assert.ok(Math.abs(wreck.root.rotation.z) <= 5 * Math.PI / 180);
    draw(v, 67);
    near(wreck.root.rotation.z, 0);
    if (kind === 'land') {
      v.object3d.updateMatrixWorld(true);
      near(floor(wreck.lods.get(0)), 6, 0.002, id);
    } else near(wreck.root.position.length(), 0);
  }
});
