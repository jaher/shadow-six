import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { test, assert, near } from './lib.mjs';
import { gameplayGeometry } from '../../src/engine/gameplay-geometry.js';
import { fitWreckPanels } from '../../src/art/salvage.js';
import { fitRoadWheels, wheelDetail } from '../../src/art/road-wheels.js';
import { vehicleFinish } from '../../src/art/vehicle-finish.js';
import { settleStaticWreck, wreckShadows } from '../../src/art/wreck-fit.js';

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
loader.register(() => ({ name: 'geometryOnly', loadTexture: async () => null }));
const folder = 'assets/models/vehicles/cars_moto/';
const point = new THREE.Vector3();

async function load(model, suffix = '') {
  const {scene} = await loader.parseAsync(readGlbArrayBuffer(folder+model+suffix+'.glb'),'');
  const original = new Map();
  scene.traverse(o => { if (o.isMesh) original.set(o, o.geometry); });
  if (!suffix) fitWreckPanels(scene,model);
  const finish = !suffix && fitRoadWheels(scene,model);
  vehicleFinish(scene,model,[]);
  if (finish) finish();
  return { scene, original };
}

test('salvage preserves the measured shell and brings bare steel to the road across detail bands', async () => {
  for (const id of ['citroen11','horch901','opel_blitz_cargo','opel_blitz_tanker','kubelwagen','willys_mb']) {
    const {scene,original} = await load(id+'_burnt');
    const camera = new THREE.OrthographicCamera(-1,1,1,-1,.01,90), view = wheelDetail(scene);
    let high;
    for (const zoom of [1,2/9,1]) {
      camera.zoom = zoom;
      camera.updateProjectionMatrix();
      view(camera);
      let rims = 0, faces = 0, reflectors = 0;
      for (const [o,g] of original) {
        assert.equal(gameplayGeometry(o.geometry),g);
        const {position,panel,coarsePoint} = o.geometry.attributes;
        const index = o.geometry.index.array;
        faces += index.length/3;
        if (o.material.name !== 'kit:veh_wreck') continue;
        assert.equal(panel.count,position.count);
        const rolling = /^wheel_[fr][lr]$/.test(o.parent.parent.name);
        let low = Infinity;
        for (let j = 0; j < index.length; ++j) {
          const k = index[j];
          point.fromBufferAttribute(position,k).applyMatrix4(o.matrixWorld);
          near(panel.getX(k)/4096,point.x,.00013);
          near(panel.getY(k)/4096,point.y,.00013);
          near(panel.getZ(k)/4096,point.z,.00013);
          if (panel.getW(k)===10) reflectors++;
          if (rolling && panel.getW(k)===6) {
            assert.ok(coarsePoint && o.customDepthMaterial && o.userData.aoMaterial);
            low = Math.min(low,point.y);
          }
        }
        if (low<Infinity) { near(low,0,.00001); rims++; }
      }
      assert.equal(rims,4);
      assert.ok(reflectors >= 2*40*3);
      if (!high) high = faces;
      assert.ok(high < 64000);
      if (zoom===1) assert.equal(faces,high);
      else assert.ok(faces < high*.6);
    }
  }
});

test('salvage folds only the inverted Horch and respects packed vertex stride and both supports', async () => {
  const model = 'horch901_burnt';
  const meta = JSON.parse(readFileSync(folder+model+'.json','utf8'));
  const holder = new THREE.Group(), flip = new THREE.Group(), lods = new Map();
  const untouched = new Map(), world = { roads:{covers:()=>true} };
  let cleanup = 0;
  for (const i of [0,2]) {
    const {scene} = await load(model,i ? '_lod2' : '');
    scene.traverse(o => { if (o.isMesh) untouched.set(o,o.geometry); });
    lods.set(i,scene);
    flip.add(scene);
  }
  holder.add(flip);
  holder.rotation.y = .47;
  holder.position.set(29,0,136.5);
  flip.rotation.z = Math.PI;
  const wreck = {model,meta,lods};
  settleStaticWreck(wreck,holder,flip,world,{x:29,z:136.5});
  holder.updateMatrixWorld(true);
  near(holder.position.y,.035);
  assert.equal(wreckShadows(world).length,1);
  const relative = new THREE.Matrix4();
  for (const [i,lod] of lods) {
    const inverse = lod.matrixWorld.clone().invert();
    let front = Infinity, rear = Infinity;
    lod.traverse(o => {
      if (!o.isMesh) return;
      const g = o.geometry, raw = untouched.get(o);
      assert.equal(gameplayGeometry(g),gameplayGeometry(raw));
      if (/^veh:tar/.test(o.material.name)) { assert.equal(o.visible,false); return; }
      if (g !== raw) {
        g.addEventListener('dispose',()=>cleanup--);
        cleanup++;
      }
      relative.multiplyMatrices(inverse,o.matrixWorld);
      const p = g.attributes.position, old = raw.attributes.position;
      for (let j=0;j<p.count;j++) {
        point.fromBufferAttribute(old,j).applyMatrix4(relative);
        if (point.y<1) {
          near(p.getX(j),old.getX(j)); near(p.getY(j),old.getY(j)); near(p.getZ(j),old.getZ(j));
        }
        const z = point.z;
        point.fromBufferAttribute(p,j).applyMatrix4(o.matrixWorld);
        const gap = point.y - holder.position.y;
        assert.ok(gap > -.001);
        if (z>1.8) front = Math.min(front,gap);
        if (z<-1.45) rear = Math.min(rear,gap);
      }
    });
    near(front,0,.002,'front '+i);
    near(rear,0,.002,'rear '+i);
  }
  assert.ok(cleanup);
  wreck.dispose();
  assert.equal(cleanup,0);
});
