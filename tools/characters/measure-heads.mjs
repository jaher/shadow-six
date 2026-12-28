// CPU geometry checks. From the repository root, run
// node tools/characters/measure-heads.mjs > docs/materials/proportions.tsv
// Append rig IDs for a subset. The tabular report goes to stdout only.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { readGlbArrayBuffer } from '../glb-io.mjs';
import { patchShading } from '../../src/art/characters/pipeline/charkit.js';
import { spawnSquadMember } from '../../src/art/characters/commandos_b/squadkit.js';
import { createCommando, equipCA } from '../../src/art/characters/commandos_a/ca_runtime.js';
import { createHumanoid } from '../../src/art/characters/commandos_b/charkit.js';
import { equip } from '../../src/art/characters/commandos_b/weapons.js';
import { createGuest } from '../../src/art/characters/guests/guestkit.js';
import { fitUniform } from '../../src/art/squad-uniform.js';
import { fitVisors } from '../../src/art/visor-cap.js';
import { showPortrait } from '../../src/art/portrait.js';

const base = new URL('../../assets/characters/',import.meta.url);
const { characters,runtimes } = JSON.parse(readFileSync(new URL('manifest.json',base)));
const load = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
load.register(() => ({ name:'geometry-only', loadTexture:()=>Promise.resolve(null) }));
const glb = path => load.parseAsync(readGlbArrayBuffer(new URL(path,base)),'');
const libraries = new Map();
async function library(runtime) {
  if (libraries.has(runtime)) return libraries.get(runtime);
  const { anims,weapons } = runtimes[runtime];
  const lib = { clips:new Map(),meta:{} };
  for (const name of anims) {
    const gltf = await glb(name.split(' ')[0]);
    let data;
    gltf.scene.traverse(o => { if (o.userData.shadowSix?.clips) data=o.userData.shadowSix; });
    if (!lib.gltf) {
      lib.gltf=gltf;
      if (data?.pelvisRest) lib.srcPelvisRest=new THREE.Vector3(...data.pelvisRest);
    }
    for (const clip of gltf.animations) {
      if (name.includes('(fill)') && lib.clips.has(clip.name)) continue;
      lib.clips.set(clip.name,clip);
      lib.meta[clip.name]=data?.clips[clip.name] || {};
    }
  }
  const props=await glb(weapons);
  lib.weapons=Object.fromEntries(props.scene.children.map(root=>[root.name,{root}]));
  libraries.set(runtime,lib);
  return lib;
}

export async function actor(id,mission='cast',spawn=id) {
  const { glb:path,runtime,group,weapon }=characters[id];
  const gltf=await glb(path), info=gltf.scene.userData.shadowSix;
  const tpl={gltf,info,url:path,_clipCache:new Map()};
  const lib=await library(runtime), primary=weapon?.primary;
  if (runtime==='enemies') {
    gltf.scene.traverse(o=>{ if (o.isMesh && o.geometry.attributes._mask) patchShading(o.material); });
    const E={ lib, templates:new Map([[id,Promise.resolve(tpl)]]), runtime:new Map(), weapons:lib.weapons };
    return spawnSquadMember(E,mission,{id:spawn},{id},{extras:false});
  }
  if (runtime==='guests') {
    const h=createGuest(tpl,lib,{id});
    if (info.headgear?.type==='flat_cap') fitUniform(h,id);
    return h;
  }
  const a=runtime==='commandos_a', h=(a ? createCommando : createHumanoid)(tpl,lib);
  if (primary && lib.weapons[primary]) (a ? equipCA : equip)(h,lib.weapons,primary);
  if (group==='commandos') fitUniform(h,id);
  return h;
}

// Measure in the skeleton's rest frame. Shoulder span uses the relaxed
// deltoids in idle instead of the T-pose shoulder width or the held rifle.
// Register landmarks on the unmodified skin. Exclude the ear shells,
// eyebrows, hair, hat and facial hair. The diver wears an integral hood.
function landmarks(h,hood) {
  const mesh=h.parts.LOD0, sk=mesh.skeleton;
  const {position:p,skinIndex:j,skinWeight:w,_mask:m}=mesh.geometry.attributes;
  const [,,eye]=h.info.eyeL;
  const joint=name=>new THREE.Vector3().setFromMatrixPosition(
    sk.boneInverses[sk.bones.indexOf(h.bones[name])].clone().invert());
  const arm=joint('upperarm_l'),neck=joint('neck_01');
  let top=-1,chin=-1,temple=-1,nape=-1,sole=0;
  const shoulders=[];
  for (let i=0;i<p.count;i++) {
    const x=Math.abs(p.getX(i)),y=p.getY(i),z=p.getZ(i);
    const primary=sk.bones[j.getX(i)].name;
    if (y<p.getY(sole)) sole=i;
    if (Math.abs(x-Math.abs(arm.x))<.09 && Math.abs(y-arm.y)<.064 &&
        Math.abs(z-arm.z)<.08 && /arm|clavicle|spine/.test(primary)) shoulders.push(i);
    if (x>.11 || m.getX(i)<.5 && !hood) continue;
    if (Math.abs(y-neck.y-.006)<.013 && (nape<0 || x>Math.abs(p.getX(nape)))) nape=i;
    if (primary!=='Head' || w.getX(i)<.5) continue;
    if (y>eye+.014 && (temple<0 || x>Math.abs(p.getX(temple)))) temple=i;
    if (top<0 || y>p.getY(top)) top=i;
    if (x<.022 && z>-h.info.eyeL[1]-.029 && y>eye-.165 && (chin<0 || y<p.getY(chin))) chin=i;
  }
  for (const index of [top,chin,temple]) assert.ok(index>=0,h.info.id+' head landmarks');
  return {mesh,top,chin,temple,nape,sole,shoulders};
}

const mm = n=>Math.round(n*1000);
function stature(l) {
  const {mesh,top,temple,chin,nape,sole}=l, p=mesh.geometry.attributes.position;
  const v=new THREE.Vector3();
  function size(point) {
    const head=point(top).y;
    const length=head-point(chin).y;
    return [((head-point(sole).y)/length).toFixed(2), mm(length),
      mm(2*Math.abs(point(temple).x)),nape<0 ? '-' : mm(2*Math.abs(point(nape).x))];
  }
  return [...size(i=>v.fromBufferAttribute(p,i)), ...size(i=>mesh.getVertexPosition(i,v))];
}

function brim(h,lod) {
  const hat=h.parts.headgear;
  if (!hat?.isSkinnedMesh) return '-';
  let mesh=hat, first=0;
  if (lod && h._hgMerged) {
    h.setLOD(lod);
    if (!hat.visible) {
      mesh=h.parts[lod];
      h.show('headgear',false);
      first=mesh.geometry.attributes.position.count;
      h.show('headgear',true);
    }
  }
  mesh.updateMatrixWorld(true);
  const box=new THREE.Box3(), point=new THREE.Vector3();
  for (let i=first;i<mesh.geometry.attributes.position.count;i++) box.expandByPoint(mesh.getVertexPosition(i,point));
  h.setLOD('LOD0');
  return mm(box.getSize(point).x);
}


// The body can curl and foreshorten dramatically in these clips. Check
// calibrated head length in its moving frame. Exclude root scale so the
// deterministic per-person height and shoulder jitter cancel out.
const poses=['idle','walk','run','crouch_idle','crawl','climb','aim','stab','reload','die','get_up'];
function motion(h,{mesh,top,chin,shoulders}) {
  const lo=new THREE.Vector3(),hi=new THREE.Vector3(),axis=new THREE.Vector3();
  let span=0,drift=0,initial=0,frames=0;
  for (const name of poses) {
    const action=h.setAnim(name,{fade:0,loop:false});
    if (!action) continue;
    action.paused=true;
    for (const f of [0,.19,.41,.55,.76,.97]) {
      action.time=f*action.getClip().duration;
      h.update(1/60);
      h.object.updateMatrixWorld(true);
      h.object.traverse(o => {
        if (o.isBone || o.isMesh) assert.ok(o.matrixWorld.elements.every(Number.isFinite),h.info.id+' '+o.name);
      });
      if (!frames) {
        const arm=s=>h.object.worldToLocal(h.bones['upperarm_'+s].getWorldPosition(new THREE.Vector3()));
        axis.copy(arm('l')).sub(arm('r')).normalize();
        let min=Infinity,max=-Infinity;
        for (const i of shoulders) {
          const x=mesh.getVertexPosition(i,hi).dot(axis);
          min=Math.min(min,x);
          max=Math.max(max,x);
        }
        span=mm(max-min);
      }
      const length=mesh.getVertexPosition(top,hi).distanceTo(mesh.getVertexPosition(chin,lo));
      if (!frames) initial=length;
      drift=Math.max(drift,Math.abs(length-initial));
      frames++;
    }
  }
  return [span,frames,(1000*drift).toFixed(2)];
}

export function measure(h,id) {
  fitVisors(h,id);
  const hood=id==='marine_diver', type=hood?'hood':h.info.headgear?.type||'none';
  const l=landmarks(h,hood);
  h.object.updateMatrixWorld(true);
  const size=stature(l);
  const gear=[brim(h,'LOD2'),brim(h,'LOD1'),brim(h)];
  showPortrait(h,id,true);
  gear.push(brim(h));
  showPortrait(h,id,false);
  const sample=motion(h,l);
  const result=[id,type,...size,...gear,...sample];
  h.visor?.dispose();
  h.uniform?.dispose();
  return result;
}

function review(row) {
  const [,type,raw,,,,heads,,,,l2,,,near,shoulders,,drift]=row;
  const flags=[];
  if (heads<6.8 || heads>8.1) flags.push('stature');
  if (type==='hood') flags.push('hood included');
  if (Math.abs(l2-near)>5) flags.push('brim changes');
  if (near/shoulders>.55) flags.push('wide brim');
  if (drift>10) flags.push('jaw weighting');
  if (flags.length) return flags.join(', ');
  if (type==='officer_cap') return 'check visor';
  if (type==='m35' || type==='pith') return 'check rim';
  if (Math.abs(heads-raw)>.5) return 'check collar';
  return 'check pose';
}

if (import.meta.main) {
  const ids=process.argv.slice(2);
  for (const id of ids) assert.ok(characters[id],id);
  console.log('Rig\tHeadgear\tRawHeads\tRawLength\tRawTemple\tRawNeck\tHeads\tLength\tTemple\tNeck\tLOD2\tLOD1\tLOD0\tClose\tShoulders\tSamples\tJawDelta\tReview');
  for (const [id,C] of Object.entries(characters)) {
    if (ids.length && !ids.includes(id)) continue;
    if (C.runtime==='animals' || C.runtime==='dogs') {
      console.log([id,...Array(16).fill('-'),'nonhuman'].join('\t'));
      continue;
    }
    const row=measure(await actor(id),id);
    console.log([...row,review(row)].join('\t'));
  }
}
