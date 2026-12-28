// node tools/art/bake-field-grip.mjs [--check]
// The two close-up poses share the same measured hands as the eyepiece.
// Keep only the hand vertices, in the original body's subdivision order.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from '../../src/engine/glb-gzip.js';
import { readGlbArrayBuffer } from '../glb-io.mjs';
import { curvedMesh } from '../../src/art/curved-mesh.js';
import { stockSkin } from '../../src/art/sight-hands.js';

const model=new URL('../../assets/characters/commandos/sniper.glb',import.meta.url);
const output=new URL('../../assets/characters/weapons/field-grip.bin',import.meta.url);
const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
loader.register(()=>({name:'geometry-only',loadTexture:()=>Promise.resolve(null)}));
const {scene}=await loader.parseAsync(readGlbArrayBuffer(model),'');
const actor=scene.getObjectByName('LOD0'), g=actor.geometry, fine=curvedMesh(g,.0045);
const map=new Map();
function match(corners,result) {
  for(let i=0;i<corners.length;i++) if(corners[i]>=0) map.set(i,corners[i]);
  // Tangent-plane subdivision splits each source triangle into four.
  // A UV seam can have several body indices and only one fingertip.
  const src=g.index.array, body=fine.index.array, points=result.index.array;
  let j=0;
  for(let i=0;i<src.length;i+=3) {
    const a=corners[src[i]],b=corners[src[i+1]],c=corners[src[i+2]];
    if(a<0||b<0||c<0||a===b||b===c||c===a)continue;
    for(const k of [1,5,2]) map.set(body[4*i+k],points[j+k]);
    j+=12;
  }
  assert.equal(j,points.length);
}
const hold=stockSkin(actor,g,false,match), carry=stockSkin(actor,g,true);
assert.deepEqual(hold.index.array,carry.index.array);
const right=[], left=[];
for(const i of [...map.keys()].sort((a,b)=>a-b))
  (fine.attributes.position.getX(i)<0 ? right : left).push(i);
const ids=new Uint16Array([...right,...left]);
assert.ok(Math.max(...map.keys())<65536 && ids.length<65536);
const header=new Uint16Array([1,g.attributes.position.count,ids.length,right.length]);
const plate=ids.length+right.length;
const p=new Uint8Array(plate*6), n=new Uint8Array(plate*3);
for(let i=0;i<plate;i++) {
  const sleeve=i>=ids.length;
  const k=map.get(ids[sleeve?i-ids.length:i]);
  const {position,normal}=(sleeve?carry:hold).attributes;
  for(let a=0;a<3;a++) {
    const q=Math.round((position.getComponent(k,a)-(sleeve&&a===2?391:0))*64);
    assert.ok(Math.abs(q)<=32767);
    // Separate high bytes. Most are constant along a phalanx.
    p[2*a*plate+i]=q;
    p[(2*a+1)*plate+i]=q>>8;
    n[3*i+a]=Math.round(normal.getComponent(k,a)*127)+128;
  }
}
for(let i=ids.length-1;i>0;--i)ids[i]-=ids[i-1];
const raw=Buffer.concat([header,ids,p,n].map(a=>Buffer.from(a.buffer)));
if(process.argv.includes('--check'))assert.deepEqual(gunzipSync(readFileSync(output)),raw);
else writeFileSync(output,gzipSync(raw,{level:9}));
console.log(ids.length+' slots, '+right.length+' alternate grips, '+readFileSync(output).length+' bytes');
