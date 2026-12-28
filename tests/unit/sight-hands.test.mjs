import { gripShape } from './grip-shape.mjs';
// Both meshes are the ones used on screen. The first-person pose shares
// rest-space measurements, never the live body's visibility, clock or rig.
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { MeshBVH } from '../../vendor/three-mesh-bvh/index.module.js';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { GLTFLoader } from '../../src/engine/glb-gzip.js';
import { fitWeapon, releaseWeapons, sightRifle } from '../../src/art/field-arms.js';
import { makeSightHands } from '../../tools/art/sight-fit.mjs';
import { displaySightHands } from '../../src/art/sight-hands.js';
import { measureHand } from '../../src/art/knuckles.js';
import { unpackAssembly } from '../../src/art/sight-bake.js';
import { test, assert } from './lib.mjs';

async function read(name) {
  const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(()=>({name:'geometry-only',loadTexture:()=>Promise.resolve(null)}));
  const src=new URL('../../assets/characters/'+name+'.glb',import.meta.url);
  return loader.parseAsync(readGlbArrayBuffer(src),'');
}
const stored=async()=>unpackAssembly(await read('weapons/sight-hands')).hands;

test('sight hands reproduce the active Sniper geometry in order without posing the real actor',async()=>{
  const {scene}=await read('commandos/sniper');
  const actor=scene.getObjectByName('LOD0'), {geometry,skeleton}=actor;
  skeleton.bones.find(b=>b.name==='hand_l').rotation.y+=.37;
  scene.updateMatrixWorld(true);
  const before=skeleton.bones.map(b=>b.matrixWorld.clone());
  const made=makeSightHands(actor), shown=displaySightHands(actor,await stored());
  assert.equal(shown.isMesh,true);
  assert.equal(shown.parent,null);
  const a=made.geometry,b=shown.geometry;
  assert.notEqual(b,geometry);
  gripShape('sight',b.index.array,b.attributes.position,b.attributes.cloth,b.attributes.normal);
  assert.deepEqual(a.index.array,b.index.array,'triangle and winding order');
  for(const [name,tol] of [['position',1/128],['faceDir',1/254],['normal',1/254],['cloth',1/32]]) {
    const src=a.attributes[name], dst=b.attributes[name];
    assert.equal(src.count,dst.count);
    let max=0;
    for(let i=0;i<src.count;i++) for(let j=0;j<src.itemSize;j++)
      max=Math.max(max,Math.abs(src.getComponent(i,j)-dst.getComponent(i,j)));
    assert.ok(max<=tol+1e-6,name+' delta '+max);
  }
  for(const mesh of [shown,made]) {
    mesh.material.dispose();
    mesh.geometry.dispose();
  }
  scene.updateMatrixWorld(true);
  assert.equal(geometry,actor.geometry);
  for(const [i,b] of skeleton.bones.entries()) assert.ok(b.matrixWorld.equals(before[i]),b.name);
});

for(const eye of [false,true]) test('support and trigger hand fit the No. 4 without gun or self intersections at '+(eye?'eyepiece':'field scale'),async()=>{
  const g=await stored(), P=g.attributes.position, I=g.index.array;
  const portrait={active:true}, weapon=new THREE.Group();
  weapon.name='weapon_no4_sniper';
  fitWeapon({weapon,portrait});
  const sight=eye?sightRifle(unpackAssembly(await read('weapons/sight-hands')).gun):null;
  const barrel=(sight||portrait.held.mesh).geometry.clone().scale(1000,1000,1000);
  const hands=new MeshBVH(g,{indirect:true}), gun=new MeshBVH(barrel,{indirect:true});
  const identity=new THREE.Matrix4();
  assert.ok(!hands.bvhcast(gun,identity,{intersectsTriangles:(a,b)=>a.intersectsTriangle(b)}),'through stock or trigger');
  assert.ok(!hands.bvhcast(hands,identity,{intersectsTriangles(a,b,i,j) {
    if (i>=j) return false;
    const m=hands.resolveTriangleIndex(i)*3,n=hands.resolveTriangleIndex(j)*3;
    for(let x=0;x<3;x++) for(let y=0;y<3;y++) if(I[m+x]===I[n+y]) return false;
    return a.intersectsTriangle(b);
  }}),'through palm or another finger');

  const body=(await read('commandos/sniper')).scene.getObjectByName('LOD0');
  const {tips}=measureHand(body);
  const padRange=new Float64Array(10).fill(Infinity);
  const point=new THREE.Vector3(), rest=new THREE.Vector3(), close=[0,0,0];
  for(let i=0;i<P.count;i++) {
    if(g.attributes.cloth.getW(i)!==0) continue;
    point.fromBufferAttribute(P,i);
    const {distance}=gun.closestPointToPoint(point);
    assert.ok(distance>.8,'insufficient tolerance');
    if(distance<2) close[point.z>130?0:point.z>-4?1:2]++;
    // A wrist or palm can be seated while individual fingers float.
    // Probe each distal pad on the exported grip, including the far side.
    rest.fromBufferAttribute(g.attributes.cloth,i);
    const side=rest.x>0 ? 5 : 0;
    rest.x=Math.abs(rest.x);
    for(let j=0;j<5;j++) if(rest.distanceToSquared(tips[j])<20*20) {
      padRange[j+side]=Math.min(distance,padRange[j+side]);
    }
  }
  assert.ok(Math.min(...close)>10,'support, finger and right palm must all sit on stock or guard');
  for (const [i,gap] of padRange.entries()) assert.ok(gap<2,'pad '+i+' stands '+gap+' mm off gun');
  g.dispose();
  barrel.dispose();
  releaseWeapons(portrait);
  sight?.geometry.dispose();
  sight?.material.dispose();
});

test('sight wrists are closed, only distant upper sleeves may leave an open edge',async()=>{
  const g=await stored(), P=g.attributes.position, I=g.index.array;
  const rims=new Map();
  for(let i=0;i<I.length;i++) {
    const a=I[i],b=I[i+(i%3===2?-2:1)];
    if(!rims.delete(b*P.count+a)) rims.set(a*P.count+b,a);
  }
  const points=Array.from(rims.values(),i=>new THREE.Vector3().fromBufferAttribute(P,i));
  for(const i of rims.values()) assert.ok(g.attributes.cloth.getZ(i)>340 && g.attributes.cloth.getW(i)>0);
  const camera=new THREE.PerspectiveCamera(68,16/9,1,2000);
  for(const x of [35,60]) for(const y of [93,117]) for(const z of [-285,-352]) {
    camera.position.set(x,y,z);
    camera.lookAt(0,95,-101);
    camera.updateMatrixWorld();
    for(const p of points) {
      const q=p.clone().project(camera);
      assert.ok(q.z>1||q.z< -1||q.y< -1.2,'visible end of sleeve');
    }
  }
  g.dispose();
});
