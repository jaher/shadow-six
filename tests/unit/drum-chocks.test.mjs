import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { test, near, assert } from './lib.mjs';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { applyAssetFixups, DROP_LODS, KEEP_FINE_LOD } from '../../src/art/building-fixups.js';
import { registerAuthoredWinding } from '../../src/art/gameplay-winding.js';
import { gameplayGeometry } from '../../src/engine/gameplay-geometry.js';

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
loader.register(() => ({ name:'geometryOnly', loadTexture: async () => null }));
const file = rel => new URL('../../assets/models/'+rel, import.meta.url);
const { assets } = JSON.parse(readFileSync(file('buildings/manifest-oldenburg.json')));

async function load(name, level) {
  const gltf=await loader.parseAsync(readGlbArrayBuffer(file(assets[name].lods[level].url)), '');
  registerAuthoredWinding(gltf);
  const original=new Map(), root=gltf.scene;
  root.traverse(o => { if (o.isMesh) original.set(o,gameplayGeometry(o.geometry)); });
  assert.ok(applyAssetFixups(root,name,level).includes('drum-chocks'));
  root.updateMatrixWorld(true);
  for (const [o,g] of original) assert.equal(gameplayGeometry(o.geometry),g);
  return tag => [...original.keys()].filter(o=>o.material.name.startsWith('kit:'+tag));
}

function points(mesh) {
  const pos=mesh.geometry.attributes.position;
  return Array.from({length:pos.count}, (_,i) =>
    new THREE.Vector3().fromBufferAttribute(pos,i).applyMatrix4(mesh.matrixWorld));
}

// Intersect the actual upper shells with the bearing plane. Check every
// crossing of a triangle edge, including the narrower rolling hoops.
function shellFloor(steel,x,z) {
  let y=Infinity;
  for (const o of steel) {
    const p=points(o), ix=o.geometry.index;
    for (let i=0; i<ix.count; i+=3) for (let j=0; j<3; j++) {
      const a=p[ix.getX(i+j)], b=p[ix.getX(i+(j+1)%3)];
      if (Math.min(a.y,b.y)<1 || Math.max(a.y,b.y)<1.03 || a.x===b.x) continue;
      const t=(x-a.x)/(b.x-a.x);
      if (t>=0 && t<=1 && Math.abs(a.z+(b.z-a.z)*t-z)<.46) y=Math.min(y,a.y+(b.y-a.y)*t);
    }
  }
  return y;
}

test('M20 conveyor: all sixteen timbers span standing lids and touch the upper drums on each LOD', async () => {
  const ray=new THREE.Raycaster();
  for (const level of [0,1,2]) {
    const find=await load('drum_stack_de',level), steel=find('paint_metal');
    const [beam]=find('timber_beam~7f705b');
    const vertices=points(beam);
    for (const attr of Object.values(beam.geometry.attributes)) assert.ok(attr.array.every(Number.isFinite));
    for (const [lane,x] of [-.54,-.16,.16,.54].entries()) for (const z of [-1.39,-.43,.585,1.575]) {
      const member=vertices.filter(p => Math.abs(p.x-x)<.08 && Math.abs(p.z-z)<.46);
      const top=Math.max(...member.filter(p=>Math.abs(p.x-x)<.0001).map(p=>p.y));
      near(top,shellFloor(steel,x,z),.0001);
      const base=Math.min(...member.map(p=>p.y));
      near(base,1.02,.0001);
      let contact=0;
      for (let j=-4; j<=4; j++) {
        ray.ray.origin.set(x+(lane%2 ? .034 : -.034),base+.003,z+j*.1);
        ray.ray.direction.set(0,-1,0);
        const hit=ray.intersectObjects(steel,false)[0];
        if (hit && Math.abs(hit.point.y-base)<.0002) contact++;
      }
      assert.ok(contact>=2,'insufficient bearing at '+[level,x,z]);
    }
  }
});

test('M20 receiver: both sleepers carry the shell and its inspection neck enters the wall', async () => {
  assert.equal(DROP_LODS.rust_tank_de, undefined);
  assert.ok(KEEP_FINE_LOD.has('rust_tank_de'));
  const find=await load('rust_tank_de',0);
  const [shell]=find('paint_metal'), [metal]=find('cast_iron'), [feet]=find('timber_creosote');
  const bottom=Math.min(...points(shell).map(p=>p.y));
  for (const sign of [-1,1]) {
    const leg=points(feet).filter(p=>p.z*sign>0);
    near(Math.min(...leg.map(p=>p.y)),0,.0001);
    near(Math.max(...leg.map(p=>p.y)),bottom,.0001);
  }
  const neck=points(metal).filter(p=>p.y>1.14 && p.y<1.46 && p.z>.65);
  const ray=new THREE.Raycaster(new THREE.Vector3(-.37,1.3,2),new THREE.Vector3(0,0,-1));
  const wall=ray.intersectObject(shell)[0].point.z;
  assert.ok(Math.min(...neck.map(p=>p.z))<wall);
  assert.ok(Math.max(...neck.map(p=>p.z))>wall+.1);
});
