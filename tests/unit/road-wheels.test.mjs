import { readdirSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { test, assert, near } from './lib.mjs';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { gameplayGeometry } from '../../src/engine/gameplay-geometry.js';
import { fitRoadWheels, wheelDetail } from '../../src/art/road-wheels.js';
import { panelCoordinates } from '../../src/art/vehicle-finish.js';
import { ContactShadows } from '../../src/render/contact-shadows.js';

const dir = 'assets/models/vehicles/cars_moto';
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
loader.register(() => ({ name: 'geometryOnly', loadTexture: async () => null }));

async function rig(model) {
  const { scene } = await loader.parseAsync(readGlbArrayBuffer(dir+'/'+model+'.glb'), '');
  const original = new Map();
  scene.traverse(o => { if (o.isMesh) original.set(o, o.geometry); });
  const finish = fitRoadWheels(scene, model);
  scene.traverse(o => {
    if (o.material?.name === 'veh:wheel') panelCoordinates(o.geometry,o.matrixWorld);
  });
  finish();
  return { scene, original };
}

test('road wheels: 18 intact paint variants, tyre contact, axle dimensions and original measurements', async () => {
  const files = readdirSync(dir).filter(s => s.endsWith('.glb') && !/burnt|lod|r75/.test(s));
  assert.equal(files.length,18);
  for (const file of files) {
    const {scene,original} = await rig(file.slice(0,-4));
    const detail = wheelDetail(scene), cam = new THREE.OrthographicCamera();
    const p = new THREE.Vector3(), hub = p.clone(), meshes = [];
    let high = 0;
    for (const [o,g] of original) {
      assert.equal(gameplayGeometry(o.geometry),g);
      if (o.material.name !== 'veh:wheel') continue;
      meshes.push(o);
      const {position,normal,panel,coarsePoint,coarseNormal} = o.geometry.attributes;
      high += o.geometry.index.count/3;
      assert.ok(o.customDepthMaterial && o.userData.aoMaterial);
      const node = o.parent.parent;
      hub.setFromMatrixPosition(node.matrixWorld);
      let min=Infinity, radius=0, left=Infinity, right=-Infinity;
      for (let i=0; i<position.count; i++) {
        p.fromBufferAttribute(position,i).applyMatrix4(o.matrixWorld);
        min = Math.min(min,p.y);
        radius = Math.max(radius,Math.hypot(p.y-hub.y,p.z-hub.z));
        left = Math.min(left,p.x); right = Math.max(right,p.x);
        near(p.x,panel.getX(i)/4096,.00013);
        near(p.fromBufferAttribute(normal,i).length(),1,.0001);
        near(p.fromBufferAttribute(coarseNormal,i).length(),1,.008);
        assert.ok(Number.isFinite(coarsePoint.getX(i)));
      }
      near((left+right)/2,hub.x,.026);
      if (panel.getW(0)===4 && node.name.startsWith('wheel_')) {
        near(radius,hub.y,.00001);
        near(min,0,.001);
        if (/opel/.test(file) && node.name.startsWith('wheel_r')) assert.ok(right-left>.46);
      }
    }
    assert.equal(meshes.length, /horch/.test(file) ? 12 : 8);
    const view = px => {
      cam.projectionMatrix.elements[5] = px/270;
      detail(cam);
      return meshes.reduce((n,o) => n+o.geometry.index.count/3,0);
    };
    const low = view(42);
    assert.ok(low < high*.20 && low < 16000 && high < 87000);
    for (const o of meshes) {
      const g = o.geometry, {position,coarsePoint,uv,coarseUV} = g.attributes;
      assert.equal(gameplayGeometry(g),original.get(o));
      for (const i of new Set(g.index.array)) {
        // An index change can never move a surviving point or a UV seam.
        near(position.getX(i),coarsePoint.getX(i));
        near(position.getY(i),coarsePoint.getY(i));
        near(position.getZ(i),coarsePoint.getZ(i));
        near(uv.getX(i),coarseUV.getX(i)); near(uv.getY(i),coarseUV.getY(i));
      }
    }
    for (const n of [57,61,62.9,55]) assert.equal(view(n),low);
    for (const n of [64,61,55,54.1,58]) assert.equal(view(n),high);
    assert.equal(view(53),low);
    assert.equal(fitRoadWheels(scene,'citroen11_burnt'),undefined);
  }
});

test('turning and spinning at a boundary never swings the detail origin around the axle', async () => {
  const {scene} = await rig('opel_blitz_cargo_grey');
  const camera = new THREE.PerspectiveCamera(60,16/9,.02,250);
  const shell = scene.clone(), view = wheelDetail(shell);
  const hub = shell.getObjectByName('wheel_fl'), mesh = hub.children[0].children[0];
  const px = n => {
    shell.position.z = -270*camera.projectionMatrix.elements[5]/n-hub.position.z;
    shell.updateMatrixWorld(true);
    view(camera);
    return mesh.geometry;
  };
  for (const start of [20,120]) {
    const initial = px(start);
    for (let i = 0; i < 64; ++i) {
      hub.rotation.set(i*.21,Math.sin(i*.19)*.54,0,'YXZ');
      assert.equal(px(58),initial);
    }
  }
});

test('contact patch follows the axle under steering and fades on lift and hiding', () => {
  const shadow = new ContactShadows(), hub = new THREE.Group();
  hub.name = 'wheel_fl'; hub.position.set(2,.455,3);
  const socket = new THREE.Object3D(), body = new THREE.Group();
  socket.position.set(0,-.455,0);
  hub.add(socket);
  body.add(hub);
  const v = {object3d:new THREE.Group(),vehicleKind:'land',def:{size:[4,2]},heading:0,
    model:{visual:{meta:{group:'cars_moto'}},contacts:[{object:socket,width:.2}]}};
  const w = {vehicles:[v],enemies:[],commandos:[],groundY:()=>0};
  function patch(phase, steer) {
    hub.rotation.set(phase,steer,0,'YXZ');
    body.updateMatrixWorld();
    shadow.update(w,v);
    const m = new THREE.Matrix4();
    shadow.getMatrixAt(1,m);
    return m.elements;
  }
  const a = patch(0,.25);
  assert.equal(shadow.count,2);
  assert.deepEqual(a,patch(1.78,.25));
  near(a[12],2); near(a[14],3);
  assert.notDeepEqual(a,patch(0,-.25));
  body.position.y += .3;
  patch(0,0);
  assert.equal(shadow.count,1);
  v.hidden = true;
  patch(0,0);
  assert.equal(shadow.count,0);
  shadow.geometry.dispose(); shadow.material.dispose(); shadow.dispose();
});
