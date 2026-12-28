import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { test, near, assert } from './lib.mjs';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { fitLoadBearings } from '../../src/art/load-bearings.js';
import { applyAssetFixups } from '../../src/art/building-fixups.js';
import { registerAuthoredWinding } from '../../src/art/gameplay-winding.js';
import { gameplayGeometry } from '../../src/engine/gameplay-geometry.js';

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
loader.register(() => ({ name:'geometryOnly', loadTexture: async () => null }));
const file = rel => new URL('../../assets/models/'+rel, import.meta.url);

async function load(set, name, level) {
  const meta=JSON.parse(readFileSync(file('buildings/manifest-'+set+'.json'))).assets[name];
  const bytes=readGlbArrayBuffer(file(meta.lods[level].url));
  const gltf=await loader.parseAsync(bytes,'');
  registerAuthoredWinding(gltf);
  const scene=gltf.scene, originals=new Map();
  scene.traverse(o=>{ if(o.isMesh) originals.set(o,gameplayGeometry(o.geometry)); });
  applyAssetFixups(scene,name,level);
  assert.equal(fitLoadBearings(scene,name,level),false,'seating a second time must leave the bags unchanged');
  scene.updateMatrixWorld(true);
  const points=[];
  for (const [o,geometry] of originals) {
    assert.equal(gameplayGeometry(o.geometry),geometry);
    const pos=o.geometry.attributes.position;
    for (let i=0; i<pos.count; i++) {
      const p=new THREE.Vector3().fromBufferAttribute(pos,i).applyMatrix4(o.matrixWorld);
      points.push({ ...p, mat:o.material.name.split('~')[0] });
    }
  }
  return points;
}

test('artillery pallets and mixed dock loads keep the 100 mm skids and the 35 mm deck in all three levels', async () => {
  for (const [set, prefix, variants] of [['atlantic-wall','battery_stores_','abc'],['le-havre','dock_cargo_','ef']]) {
    for (const key of variants) for (let i=0; i<3; i++) {
      const name=prefix+key, points=await load(set,name,i);
      const boards=points.filter(p=>p.mat==='kit:timber_grey');
      // The far F mesh shares the case material with its pallet.
      const deck=boards.length ? boards : points.filter(p=>p.x<0 && p.z>0 && p.y<.136);
      for (const h of [0,.1,.135]) {
        assert.ok(deck.some(p=>Math.abs(p.y-h)<.0002),name+' level '+i+' y '+h);
      }
      assert.ok(boards.every(p=>[0,.1,.135].some(h=>Math.abs(p.y-h)<.0002)),name);
      if (name==='battery_stores_a') {
        const lid=points.filter(p=>p.mat==='kit:canvas' && p.y>1.359);
        near(Math.min(...lid.map(p=>p.y)),1.36,.0002);
      }
    }
  }
});

test('the two sack courses meet above the ground and E retains its stencil mesh', async () => {
  for (const name of ['dock_cargo_e','dock_cargo_f']) for (let i=0; i<3; i++) {
    const q=await load('le-havre',name,i);
    const e=name.endsWith('_e');
    const bags=q.filter(p=>e ? p.x<-.09 && p.z>.65 && p.y<.51 : p.x<-.05 && p.z<-.47);
    near(Math.min(...bags.map(p=>p.y)),0,.0002);
    assert.ok(bags.filter(p=>Math.abs(p.y-.18)<.0002).length>=8,name+' LOD'+i);
    assert.ok(bags.some(p=>p.y>.31));
    if (e && i<2) assert.ok(q.some(p=>p.mat==='kit:decals'));
  }
});
