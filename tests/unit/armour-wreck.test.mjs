import { readdirSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { test, assert, near } from './lib.mjs';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { gameplayGeometry } from '../../src/engine/gameplay-geometry.js';
import { armourDamage, armourWreck } from '../../src/art/armour-wreck.js';
import { vehicleFinish } from '../../src/art/vehicle-finish.js';
import { Plate } from '../../src/art/armour-plate.js';

const dir = 'assets/models/vehicles/armour/';
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
loader.register(() => ({ name: 'geometryOnly', loadTexture: async () => null }));

test('armour wrecks: all seven models keep original meshes for navigation, including ice and repair static models', async () => {
  const files = readdirSync(dir).filter(f=>/^(panzer|sdkfz2).*_burnt(_lod2)?\.glb$/.test(f));
  assert.equal(files.length,14);
  const v = new THREE.Vector3(), axis = new THREE.Vector3(1,0,0);
  const supports = new Map();
  for (const f of files) {
    const model = f.split('.')[0].replace('_lod2',''), fine = !f.includes('lod2');
    assert.ok(armourWreck(model), f);
    const {scene} = await loader.parseAsync(readGlbArrayBuffer(dir+f),'');
    const original = new Map();
    scene.updateMatrixWorld(true);
    scene.traverse(o => {
      if (o.isMesh) original.set(o, [o.geometry, o.matrixWorld.clone()]);
    });
    armourDamage(scene,model,fine);
    vehicleFinish(scene,model,[]);
    let tris = 0, lowest = Infinity, error = 0;
    const materials = new Set();
    for (const [o,[source,transform]] of original) {
      const g = o.geometry;
      assert.equal(gameplayGeometry(g),source,f);
      assert.ok(o.matrixWorld.equals(transform),o.name);
      assert.equal(o.material.name,'veh:armourShell');
      materials.add(o.material);
      const {position,normal,panel,color} = g.attributes;
      assert.equal(position.count,panel.count);
      assert.ok(color.normalized && color.count===normal.count);
      tris += g.index.count/3;
      let bottom = Infinity;
      for (let i=0; i<position.count; i++) {
        v.fromBufferAttribute(position,i).applyMatrix4(transform);
        error = Math.max(error,Math.abs(v.x-panel.getX(i)/4096),Math.abs(v.y-panel.getY(i)/4096),Math.abs(v.z-panel.getZ(i)/4096));
        lowest = Math.min(lowest,v.y);
        bottom = Math.min(bottom,v.y);
        if (!Number.isFinite(v.fromBufferAttribute(normal,i).lengthSq())) assert.fail(f+' invalid normal');
      }
      const name = o.parent.name;
      if (/^track_|^wheel_F/.test(name) || (model.startsWith('sdkfz231') && /^wheel_/.test(name))) {
        const k = model + '/' + name;
        assert.ok(bottom<=-.023 && bottom>=-.0271,k+' support '+bottom);
        if (supports.has(k)) near(bottom,supports.get(k),.0001);
        supports.set(k,bottom);
      }
      if (o.parent.name==='turret') assert.ok(color.getX(0)>.4,f+' missing exposure');
      if (o.parent.name==='hull' && model.startsWith('panzer')) {
        const small = model.startsWith('panzer2'), long = model.startsWith('panzer4');
        const w = small ? .93 : long ? 1.14 : 1.17;
        const aim = new THREE.Vector3(-w-.5,(small ? .815 : .965)+.281,long ? -.9 : -.36);
        const hit = new THREE.Raycaster(aim,axis).intersectObject(o,false)[0];
        assert.ok(hit && hit.distance>.63 && hit.distance<.68,f+' shot trap '+hit?.distance);
      }
    }
    assert.ok(error<=.000123,f+' mapping error '+error);
    assert.ok(lowest>=-.036 && lowest<=-.012,f+' road height '+lowest);
    assert.ok(tris>1000 && tris <= (fine?60000:6500),f+' budget '+tris);
    assert.equal(materials.size,1,f);
  }
  assert.equal(supports.size,22);
});

test('armour wrecks: intact vehicles, field pieces and unrelated wrecks pass through', () => {
  for (const model of ['panzer4_g','panzer4_g_dak','sdkfz251_c','flak88_burnt','horch901_burnt','toString']) {
    assert.equal(armourWreck(model),false);
    const o = new THREE.Mesh(), {geometry,material} = o;
    armourDamage(o,model,true);
    assert.equal(o.geometry,geometry);
    assert.equal(o.material,material);
  }
});

test('armour wrecks: closed hubs have single shared poles, no degenerate fan triangles', () => {
  const m = new Plate(new THREE.Mesh(), true);
  m.turn([0,0,0],[0,0,1],[[0,0,.7],[0,.3,.5],[.5,.3,.5],[.5,0,.7]],16);
  assert.equal(m.p.length/3,34);
  assert.equal(m.tri.length/3,64);
  m.mesh.updateMatrixWorld(true);
  m.install(new THREE.MeshStandardMaterial());
  const g=m.mesh.geometry;
  for (const [i,z] of [[0,-1],[33,1]]) near(g.attributes.normal.getZ(i),z,1e-6);
});
