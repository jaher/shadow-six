import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { test, assert, near } from './lib.mjs';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { cabDetail, fitLorryCab } from '../../src/art/lorry-cab.js';
import { paintWear, panelCoordinates } from '../../src/art/vehicle-finish.js';
import { controls, wheelGrip } from '../../src/art/cab-pose.js';
import { nudgeCoplanar } from '../../src/art/coplanar-nudge.js';
import { gameplayGeometry } from '../../src/engine/gameplay-geometry.js';

test('lorry cab: all six intact truck variants open, measurement meshes and rig unchanged', async () => {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(() => ({ name: 'geometryOnly', loadTexture: async () => null }));
  for (const style of ['cargo', 'tanker']) for (const paint of ['winter', 'grey', 'dak']) {
    const id = `opel_blitz_${style}_${paint}`;
    const bytes = readGlbArrayBuffer(`assets/models/vehicles/cars_moto/${id}.glb`);
    const { scene } = await loader.parseAsync(bytes, '');
    if (style === 'cargo') nudgeCoplanar(scene);
    const before = new Map();
    scene.traverse(o => {
      if (o.isMesh) before.set(o, { drawn: o.geometry.index.count, measured: gameplayGeometry(o.geometry) });
    });
    fitLorryCab(scene, id);
    let removed = 0;
    for (const [o, source] of before) {
      assert.equal(gameplayGeometry(o.geometry), source.measured);
      removed += Math.max(0, source.drawn-o.geometry.index.count);
    }
    // The original cab, plus each side's front wing, rear wing and tow eye.
    assert.equal(removed, (514 + 2*(412+128+80))*3, id);
    // Do not cut the chassis crossmember behind the running boards.
    let crossmember = 0;
    for (const [o] of before) {
      const { index, attributes } = o.geometry, v = new THREE.Vector3();
      for (const i of index.array) {
        v.fromBufferAttribute(attributes.position, i).applyMatrix4(o.matrixWorld);
        if (Math.abs(Math.abs(v.x)-.43)<.001 && Math.abs(Math.abs(v.z-1.11)-.04)<.001
            && Math.abs(Math.abs(v.y-.68)-.06)<.001) ++crossmember;
      }
    }
    assert.equal(crossmember, 12*3);
    const batch = [];
    scene.traverse(o => {
      if (!o.isMesh || before.has(o)) return;
      batch.push(o);
      assert.equal(gameplayGeometry(o.geometry).attributes.position.count, 0);
      assert.equal(o.userData.clip, false);
      assert.ok(o.geometry.attributes.normal.array.every(Number.isFinite));
      assert.ok(o.geometry.index.array.every(i => i < o.geometry.attributes.position.count));
    });
    assert.equal(batch.length, 6);
    assert.equal(scene.getObjectByName('cab:left:near').parent.name, 'door_l');
    assert.equal(scene.getObjectByName('cab:right:far').parent.name, 'door_r');
    const view = cabDetail(scene);
    const cam = new THREE.OrthographicCamera();
    const show = px => {
      cam.projectionMatrix.elements[5] = px/480;
      view(cam);
      assert.equal(batch.filter(o => o.visible).length, 3);
      return batch.filter(o => o.visible).reduce((n, o) => n+o.geometry.index.count, 0);
    };
    const far = show(36), close = show(52);
    // Retain the original cab budget separately. Each side adds two
    // sweeps with caps and a tow eye, in the existing cab draw.
    const runningGear = (front, rear, eye) => {
      const wing = ([turns, width]) => turns*width*2 + (width-2)*2;
      return 2*3*(wing(front) + wing(rear) + eye[0]*eye[1]*2);
    };
    const nearCab = close - runningGear([58,22], [38,17], [10,32]);
    const farCab = far - runningGear([18,9], [14,8], [6,12]);
    assert.ok(farCab < nearCab/2 && nearCab < 17000*3);
    assert.ok(far < close/2 && far < 8700*3 && close < 25500*3);
    for (const px of [41, 43, 41, 42]) assert.equal(show(px), close);
    for (const px of [39, 43, 41, 42]) assert.equal(show(px), far);
    const other = scene.clone();
    cabDetail(other)(new THREE.OrthographicCamera());
    assert.equal(other.getObjectByName('cab:left:near').visible, true);
    assert.equal(scene.getObjectByName('cab:left:near').visible, false);
  }
});

test('coachwork: packed grain is deterministic linear RGBA with shared mips and registered wear', () => {
  const t = paintWear(), a = t.image.data;
  assert.equal(t.colorSpace, THREE.NoColorSpace);
  assert.equal(a.byteLength, 256*256*4);
  assert.equal(t.minFilter, THREE.LinearMipmapLinearFilter);
  assert.equal(t.wrapT, THREE.RepeatWrapping);
  assert.ok(t.generateMipmaps && t.anisotropy >= 4);
  assert.deepEqual(paintWear().image.data, a);
  let n = 0, cut = 0, plain = 0;
  for (let i = 0; i < a.length; i += 4) {
    if (a[i+2] > 128) { cut += a[i+3]; n++; }
    else plain += a[i+3];
  }
  assert.ok(n > 40 && n < 2500);
  assert.ok(cut/n + 35 < plain/(a.length/4-n));
  const g = new THREE.BoxGeometry(1300, 2100, 470);
  const frame = new THREE.Matrix4().makeScale(.00038, .00038, .00038).setPosition(.953, 1.301, .766);
  panelCoordinates(g, frame);
  const { position, panel } = g.attributes;
  for (let i = 0; i < position.count; i++) {
    const p = new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(frame);
    const b = new THREE.Vector3().fromBufferAttribute(panel, i).divideScalar(4096);
    assert.ok(b.distanceTo(p) < .00022);
  }
});

test('cab pose: both grips stay on the actual wheel plane, unrigged vehicles have no overlay', () => {
  assert.equal(controls('sdkfz251', 1), null);
  const wheel = { axis: [0, .8924, -.4512], pivot: [.45, 1.62, .84] };
  const n = new THREE.Vector3(...wheel.axis).normalize();
  const { radius } = controls('opel_blitz_tanker_grey', 1.30);
  for (const sign of [1, -1]) for (let k = -10; k <= 10; k++) {
    const { point, tangent, palm } = wheelGrip(wheel, radius, sign, .069*k);
    const dir = point.sub(new THREE.Vector3(...wheel.pivot));
    near(dir.length(), .23);
    near(n.dot(dir), 0);
    near(tangent.dot(dir), 0);
    near(tangent.dot(palm), 0);
    assert.ok(dir.x*sign > .10 && palm.dot(n) < -.7);
  }
});
