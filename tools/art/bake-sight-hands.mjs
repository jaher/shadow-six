/** Reproduce with node tools/art/bake-sight-hands.mjs [--check].
 * Uses the shipped Sniper's actual weights, positions and relative bone lengths.
 * Keep element order. Only quantize to sub-pixel precision in the gun frame. */
import assert from 'node:assert/strict';
import { DoubleSide, Float32BufferAttribute, Ray, Vector3 } from 'three';
import { MeshBVH } from '../../vendor/three-mesh-bvh/index.module.js';
import { sightRifle } from '../../src/art/field-arms.js';
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { MeshoptEncoder } from 'meshoptimizer';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from '../../src/engine/glb-gzip.js';
import { readGlbArrayBuffer } from '../glb-io.mjs';
import { makeSightHands } from './sight-fit.mjs';
import { measureHand } from '../../src/art/knuckles.js';
import { toolGeometry,toolHands } from './eye-tools.mjs';
import { gripFor } from './eye-grip.mjs';
import { unpackAssembly } from '../../src/art/sight-bake.js';

const model=new URL('../../assets/characters/commandos/sniper.glb',import.meta.url);

// Hemisphere visibility in the pose. Neither a world light nor an
// environment is baked into the albedo. Smooth contact in the cuff,
// under the thumb and between the receiver and its mounts on all tiers.
function occlusion(hands,rifle) {
  const solids = [hands,rifle].map(g=>new MeshBVH(g,{indirect:true}));
  const p=new Vector3(),n=new Vector3(),a=new Vector3(),b=new Vector3();
  const ray = new Ray(), up = new Vector3(0,1,0),side = new Vector3(1,0,0);
  const count=32;
  const samples=Array.from({length:count},(_,i)=>{
    const phi=i*2.399963229728653, t=(i+.5)/count;
    return [Math.cos(phi)*Math.sqrt(t),Math.sin(phi)*Math.sqrt(t),Math.sqrt(1-t)];
  });
  for (const g of [hands,rifle]) {
    const {position,normal}=g.attributes;
    const visibility=new Float32Array(position.count);
    for(let i=0;i<position.count;i++) {
      p.fromBufferAttribute(position,i);
      n.fromBufferAttribute(normal,i).normalize();
      a.crossVectors(n,Math.abs(n.y)<.8?up:side).normalize();
      b.crossVectors(n,a);
      ray.origin.copy(p).addScaledVector(n,.21);
      let blocked=0;
      for (const [x,y,z] of samples) {
        ray.direction.copy(n).multiplyScalar(z).addScaledVector(a,x).addScaledVector(b,y);
        let d=38;
        for(const solid of solids) {
          const hit=solid.raycastFirst(ray,DoubleSide,.12,d);
          if(hit)d=hit.distance;
        }
        blocked+=(1-d/38)**2;
      }
      visibility[i]=1-blocked/count;
    }
    g.setAttribute('access',new Float32BufferAttribute(visibility,1));
  }
}

function combine(g, names) {
  const a=names.map(name=>g.attributes[name]);
  const out=[];
  for(let i=0;i<a[0].count;i++)for(const item of a)
    for(let j=0;j<item.itemSize;j++)out.push(item.getComponent(i,j));
  return new Float32BufferAttribute(out,out.length/a[0].count);
}

function bake(g, rifle, bind) {
  const ext='EXT_meshopt_compression', required=[ext,'KHR_mesh_quantization'];
  const bin={byteLength:0}, decoded={byteLength:0,extensions:{[ext]:{fallback:true}}};
  const chunks=[], bufferViews=[], accessors=[];
  function bytes(attr, scale, packedNormal=false) {
    const {count}=attr, vertex=!!scale, stride=vertex?(packedNormal?4:8):2;
    const data=vertex?(packedNormal?new Int8Array(4*count):new Int16Array(4*count)):Uint16Array.from(attr.array);
    const acc={bufferView:bufferViews.length,count,type:vertex?('VEC'+attr.itemSize):'SCALAR',
      componentType:vertex?(packedNormal?5120:5122):5123};
    if(packedNormal) acc.normalized=true;
    if(attr===g.attributes.position || attr===rifle.attributes.position) { acc.min=[Infinity,Infinity,Infinity]; acc.max=acc.min.map(v=>-v); }
    if(vertex) for(let i=0;i<count;i++) for(let k=0;k<attr.itemSize;k++) {
      const value=Math.round(attr.getComponent(i,k)*scale[k]);
      data[i*4+k]=value;
      if(data[i*4+k]!==value) throw Error('packing range');
      if(acc.min) {
        acc.min[k]=Math.min(acc.min[k],value);
        acc.max[k]=Math.max(acc.max[k],value);
      }
    }
    const mode=vertex?'ATTRIBUTES':'INDICES'; // don't rotate triangle corners
    const blob=MeshoptEncoder.encodeGltfBuffer(new Uint8Array(data.buffer),count,stride,mode);
    const desc={buffer:0,byteOffset:bin.byteLength,byteLength:blob.length,byteStride:stride,count,mode};
    const view={buffer:1,byteOffset:decoded.byteLength,byteLength:data.byteLength,extensions:{[ext]:desc}};
    if(vertex) view.byteStride=stride;
    bufferViews.push(view);
    const pad=(-blob.length)&3;
    chunks.push(blob,Buffer.alloc(pad));
    bin.byteLength+=blob.length+pad;
    decoded.byteLength+=data.byteLength;
    return accessors.push(acc)-1;
  }
  const a=g.attributes, normal=[127,127,127];
  const attributes={POSITION:bytes(a.position,[64,64,64]),NORMAL:bytes(a.normal,normal,true),
    _CLOTH:bytes(a.cloth,[16,16,64,16384]),_FACEDIR:bytes(combine(g,['faceDir','access']),[127,127,127,127],true)};
  if(a.carry) attributes._CARRY=bytes(a.carry,[64,64,64]);
  const primitive={attributes,indices:bytes(g.index)};
  const s=rifle.attributes;
  const gun={attributes:{
    POSITION:bytes(s.position,[32,32,32]),NORMAL:bytes(s.normal,normal,true),
    _STEEL:bytes(combine(rifle,['color','access']),[127,127,127,127],true),
    _ALLOY:bytes(s.alloy,[1024,1024])
  },indices:bytes(rifle.index)};
  const raw=Buffer.from(JSON.stringify({
    asset:{version:'2.0',generator:'Shadow Six bake-sight-hands.mjs'},
    extensionsUsed:required,extensionsRequired:required,scene:0,scenes:[{nodes:[0,1]}],
    nodes:[{name:'SniperHands',extras:bind,mesh:0,scale:[1/64,1/64,1/64]}, {name:'No4',mesh:1,scale:[1/32000,1/32000,1/32000]}],
    meshes:[{primitives:[primitive]},{primitives:[gun]}],buffers:[bin,decoded],bufferViews,accessors,
  }));
  const meta=Buffer.concat([raw,Buffer.alloc((-raw.length)&3,32)]);
  const header=Buffer.alloc(20), chunk=Buffer.alloc(8);
  header.write('glTF'); header.writeUInt32LE(2,4);
  header.writeUInt32LE(28+meta.length+bin.byteLength,8);
  header.writeUInt32LE(meta.length,12); header.write('JSON',16);
  chunk.writeUInt32LE(bin.byteLength); chunk.write('BIN\0',4);
  return gzipSync(Buffer.concat([header,meta,chunk,...chunks]),{level:9});
}

const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
loader.register(()=>({name:'geometry-only',loadTexture:()=>Promise.resolve(null)}));
const parse=src=>loader.parseAsync(readGlbArrayBuffer(src),'');
const rig=(await parse(model)).scene.getObjectByName('LOD0');
// One file per grip. A match can visit the default map without opening
// any of the close poses, even on a squad mission.
const index=process.argv.indexOf('--grip');
const name=index<0 ? 'no4_sniper' : process.argv[index+1];
const scope=name==='no4_sniper';
const no4=scope||name==='lee_enfield';
const leaf=scope?'sight-hands':('eye-'+name);
const output=new URL('../../assets/characters/weapons/'+leaf+'.glb',import.meta.url);
const tool=['knife','syringe','wire_cutters','mills_bomb','time_bomb','stone','cig_pack'].includes(name);
const posed=no4 ? makeSightHands(rig).geometry : tool ? toolHands(rig,name) : gripFor(rig,name);
const {palm,up,roots,tips}=measureHand(rig);
const bind=scope?undefined:{landmarks:[palm,up,...roots,...tips].map(v=>v.toArray())};
await MeshoptEncoder.ready;
const rifle=tool ? toolGeometry(name) : sightRifle(null,name).geometry.scale(1000,1000,1000);
if(!no4) {
  // Relax the last millimetre against the actual screw heads, swivel
  // and guard. Leave a margin for the quantised render meshes.
  const tree=new MeshBVH(rifle,{indirect:true}), p=new Vector3();
  for(const P of [posed.attributes.position,posed.attributes.carry]) {
    if(!P) continue;
    for(let n=0;n<4;n++) for(let i=0;i<P.count;i++) {
      p.fromBufferAttribute(P,i);
      const hit=tree.closestPointToPoint(p,{},0,1.12);
      if(!hit || hit.distance >= 1.12) continue;
      p.sub(hit.point).setLength(1.12).add(hit.point);
      P.setXYZ(i,p.x,p.y,p.z);
    }
  }
  posed.computeVertexNormals();
}
occlusion(posed,rifle);
const result=bake(posed,rifle,bind), reload=unpackAssembly(await parse(result));
assert.deepEqual(reload.hands.index.array,posed.index.array);
assert.deepEqual(reload.gun.index.array,rifle.index.array);
for(const [source,decoded,scale] of [[posed,reload.hands,64],[rifle,reload.gun,32]]) {
  const p=source.attributes.position.array,q=decoded.attributes.position.array;
  let max=0;
  for(let i=0;i<p.length;i++) max=Math.max(max,Math.abs(p[i]-q[i]*(source===posed?1:1000)));
  assert.ok(max<=.5/scale+.0001,'coordinate precision');
  console.log(source.index.count/3+' triangles, max coordinate error '+max+' mm');
}
if(process.argv.includes('--check')) {
  const old=unpackAssembly(await parse(output));
  for(const key of ['gun','hands']) {
    assert.deepEqual(old[key].index.array,reload[key].index.array);
    assert.deepEqual(old[key].morphAttributes.position?.[0].array,reload[key].morphAttributes.position?.[0].array);
    for(const [name,b] of Object.entries(reload[key].attributes)) {
      assert.deepEqual(old[key].attributes[name].array,b.array,key+' '+name);
    }
  }
} else writeFileSync(output,result);
console.log(readFileSync(output).byteLength+' bytes');
