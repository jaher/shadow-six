#!/usr/bin/env node
/** Rebuild small freight meshes from their own complete structural parts.
 * Run from the checkout with node tools/art/freight-lods.mjs OUTPUT.
 * The high model is the geometry source. The previous lower levels provide
 * their smaller AO atlas and palette. No external image files are loaded.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, basename } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { sackHeight } from '../../src/art/load-bearings.js';
import { MeshoptSimplifier } from 'meshoptimizer';
import { readCargo, replaceParts } from './cargo-buffers.mjs';

await MeshoptSimplifier.ready;
const out = process.argv[2];
if (!out) throw new Error('Expected a separate output directory');
const levels = new Map([
  ['handcart_wood', [1,2]], ['crate_stack_ms_d',[2]], ['drum_stack_ms',[2]],
  ['dock_cargo_a',[2]], ['dock_cargo_b',[2]], ['dock_cargo_c',[2]], ['dock_cargo_d',[2]],
  ['dock_cargo_e',[1,2]], ['dock_cargo_f',[1,2]],
  ['drum_dump_yellow_bq',[2]], ['ammo_boxes_bq_a',[1,2]], ['ammo_boxes_bq_b',[1,2]],
]);

// Weld only for finding connected parts. The actual UV/tangent splits
// stay in the original vertex stream, including the AO unwrap.
function parts({attrs, index}, node) {
  const ids = attrs.POSITION.map((_, i) => i), weld = new Map();
  const find = i => ids[i]===i ? i : (ids[i] = find(ids[i]));
  attrs.POSITION.forEach((p, i) => {
    const k = p.join(',');
    if (!weld.has(k)) weld.set(k, i);
    ids[i] = weld.get(k);
  });
  for (let i=0; i<index.length; i+=3) {
    const a = find(index[i]);
    ids[find(index[i+1])] = a;
    ids[find(index[i+2])] = a;
  }
  const groups = new Map();
  for (const i of index) {
    const key = find(i);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(i);
  }
  return [...groups.values()].map(indices => {
    const lo = [Infinity,Infinity,Infinity], hi = [-Infinity,-Infinity,-Infinity];
    for (const i of indices) for (let j=0; j<3; j++) {
      const p = node.translation[j] + attrs.POSITION[i][j]*node.scale[j];
      lo[j] = Math.min(lo[j],p); hi[j] = Math.max(hi[j],p);
    }
    return {lo,hi,indices,size:hi.map((v,j) => v-lo[j])};
  });
}

// Hulls, pallets and skids survive together. Small iron copings, nail
// heads and freestanding ropes can go once they are sub-pixel.
function mixed(name) { return name==='dock_cargo_e' || name==='dock_cargo_f'; }

function retain(name, mat, q, level) {
  const [w,h,d] = q.size, [a,b,c] = [...q.size].sort((a,b) => a-b);
  if (name==='handcart_wood') return mat>0 && c>.48;
  if (name==='crate_stack_ms_d') return mat===0 || a>.15 || mat===4 || mat===5;
  if (name==='drum_stack_ms') return mat===0 || a>.27;
  if (name==='drum_dump_yellow_bq') return mat===0 || mat===3 || mat===5 || a>.16;
  if (name.startsWith('ammo_boxes')) return a>.10 || (level===1 && b>.28 && c>.4);
  if (mixed(name) && mat===1) return level===1 || (a>.096 && b>.35);
  if (mat===0 || mat===4 || mat===5) return true;
  if (mat===3) return a>.5;
  return mat===1 && q.lo[1]>.27 && a>.076 && h<.13 && b>.8 && c>1;
}

function reskin(source,target) {
  const [a,b] = [source,target].map(m => m.pbrMetallicRoughness?.baseColorFactor ?? [1,1,1]);
  return ([r,g,b0,alpha=255]) => [r,g,b0].map((v,i) => Math.min(255,Math.round(v*a[i]/Math.max(.01,b[i])))).concat(alpha);
}

function rebuild(master,old,name,level) {
  const target = old.parts.map(p => ({ material:p.material, index:[], vertices:[] }));
  const mats = target.map(q=>old.json.materials[q.material]);
  const add = (b,v) => { b.index.push(b.vertices.length); b.vertices.push(v); };
  for (const [mat,p] of master.parts.entries()) {
    const material = master.json.materials[p.material], tag = material.name.split('~')[0];
    const match = mats.findIndex(q => q.name===material.name);
    const same = mats.findIndex(q => q.name.split('~')[0]===tag);
    const batch = target[match] ?? target[same] ?? target[0];
    const paint = reskin(material, old.json.materials[batch.material]);
    const a = p.attrs, node = master.node, grid = node.scale[0];
    const packed = a.POSITION.flat();
    for (const q of parts(p,node)) {
      if (!retain(name,mat,q,level)) continue;
      let indices = q.indices;
      if (tag==='kit:burlap_bag' && indices.length>72 && (!mixed(name) || level===2)) {
        [indices] = MeshoptSimplifier.simplify(new Uint32Array(indices),new Float32Array(packed),3,72,.2,['Permissive','Sparse']);
      }
      const sack = tag==='kit:burlap_bag';
      if (sack) {
        const ys = Array.from(indices,i=>a.POSITION[i][1]*grid+node.translation[1]);
        q.lo[1] = Math.min(...ys);
        q.hi[1] = Math.max(...ys);
      }
      const map = new Map();
      for (const i of indices) {
        if (map.has(i)) { batch.index.push(map.get(i)); continue; }
        map.set(i,batch.vertices.length);
        const pos = a.POSITION[i].slice(), y = node.translation[1]+grid*pos[1];
        function align(to) { pos[1] = Math.round((to-node.translation[1])/grid); }
        if (name==='handcart_wood' && mat>1) {
          // The crowbar crossed the sack. Rest it on the end board,
          // with the load seated to one side within the bed.
          align(y-q.lo[1]+.645);
          pos[2] += Math.round((mat===2 ? .26 : -.068)/grid);
          if (mat===3) pos[0] += Math.round(.076/grid);
        }
        if (name==='drum_stack_ms' && mat===1 && q.lo[1]>.18) {
          align(y-(q.lo[1]>.99 ? .015 : .005));
        }
        if (name==='drum_dump_yellow_bq' && mat===0 && q.size[1]<.04) align(y<.11 ? .09 : .125);
        if (name.startsWith('ammo_boxes') && q.size[0]>.53 && q.size[2]>.45 && q.size[1]>.33 && q.size[1]<.44) {
          const row = Math.round(q.lo[1]/.37);
          align(.37*row + (y>q.lo[1]+.15 ? .37 : 0));
        }
        if (name==='ammo_boxes_bq_a' && mat===3 && q.lo[1]>.475 && q.size[1]>.4) align(y-.01);
        if (sack && mixed(name)) align(sackHeight(y));
        else if (sack) {
          // The three rows settle onto the pallet. Keep the original
          // bulging sides but give adjacent bags a broad contact patch.
          const row = Math.round((q.lo[1]-.112)/.22);
          const t = (y-q.lo[1])/(q.hi[1]-q.lo[1]);
          if (row===1) pos[0] += Math.round(.16 / grid);
          align(.135+.192*row+.2*Math.max(0,Math.min(1,(t-.165)/.67)));
        }
        if (name==='crate_stack_ms_d' && mat>=1 && mat<=3 && q.lo[1]>.96) {
          align(y - (q.lo[1]>1.5 ? .04 : .02));
        }
        if (name.startsWith('dock_cargo_') && mat===4 && q.size[1]<.05) {
          align(y < .12 ? .1 : .135);
        }
        add(batch, { p:pos, n:a.NORMAL[i], uv:a.TEXCOORD_0[i], ao:a.TEXCOORD_1[i],
          t:a.TANGENT[i], c:paint(a.COLOR_0?.[i] ?? [255,255,255,255]) });
      }
    }
  }
  if (name==='handcart_wood') wheelset(target[0],master.node,level);
  return replaceParts(old,master,target);
}

const base = 'assets/models/buildings';
const changed = new Map();
for (const path of readdirSync(base,{recursive:true}).sort()) {
  const name = basename(path,'.glb');
  if (!levels.has(name)) continue;
  const master = readCargo(join(base,path));
  for (const i of levels.get(name)) {
    const file = join(base,dirname(path),name+'_lod'+i+'.glb');
    const recode = rebuild(master,readCargo(file,true),name,i);
    // Historical dock exports include snow winding records tested against
    // their original triangle arrays. Keep those source files intact.
    const dst = /^dock_cargo_[abcde]$/.test(name) ? file.replace('_lod2.glb','_load_lod2.glb') : file;
    mkdirSync(dirname(join(out,dst)),{recursive:true});
    writeFileSync(join(out,dst),recode);
    const bytes = gunzipSync(recode).length;
    const { parts: loads, decals } = readCargo(join(out,dst),true);
    const tris = [...loads, ...decals].reduce((n,q) => n+q.index.length/3,0);
    const meta = {file:basename(dst),tris,bytes};
    changed.set(basename(file),meta);
    changed.set(basename(dst),meta);
    console.log(dst,recode.length);
  }
}
// Refresh just the changed lods entries, leaving the original JSON layout,
// source byte counts, measured bounds, nav data and all other levels intact.
for (const path of readdirSync(base,{recursive:true}).sort()) {
  if (!path.endsWith('.kit.json') && !/^manifest.*[.]json$/.test(path)) continue;
  const file = join(base,path), old = readFileSync(file,'utf8');
  let touched = false;
  const updated = old.replace(/"lods":\[[^\]]*\]/g, block => {
    const rows = JSON.parse('{'+block+'}').lods;
    let edit = false;
    for (const row of rows) {
      const meta = changed.get(row.file);
      if (!meta) continue;
      touched = edit = true;
      if (row.url) row.url = row.url.replace(row.file,meta.file);
      Object.assign(row,meta);
    }
    return edit ? '"lods":'+JSON.stringify(rows) : block;
  });
  if (touched) writeFileSync(join(out,file),updated);
}

// The original wheel's tiny individual felloe segments were culled
// separately. Join the ring before simplifying. Both rims land on y=0.
function wheelset(batch, node, level) {
  const mix = (p,d,t) => p.map((v,i) => v + d[i]*t);
  const sub = (a,b) => a.map((v,i) => v-b[i]);
  const unit = a => a.map(v => v/Math.hypot(...a));
  const snorm = a => unit(a).map(v => Math.round(127*v));
  const cross = ([a,b,c],[d,e,f]) => [b*f-c*e,c*d-a*f,a*e-b*d];
  const ao = batch.vertices[0].ao;
  function quad(a,b,c,d,shade) {
    const u = sub(b,a), v = sub(d,a), base = batch.vertices.length;
    const t = snorm(u).concat(127), n = snorm(cross(u,v)), color = [shade,shade,shade,255];
    for (const [i,point] of [a,b,c,d].entries()) {
      const uv = [i===1 || i===2 ? Math.hypot(...u) : 0,i>=2 ? Math.hypot(...v) : 0];
      const p = point.map((x,k) => Math.round((x-node.translation[k])/node.scale[k]));
      batch.vertices.push({p,n,uv,t,ao,c:color});
    }
    batch.index.push(base,base+1,base+2,base,base+2,base+3);
  }
  const X=[1,0,0], Y=[0,1,0], Z=[0,0,1];
  function block(p,sizes,shade,rotation=0) {
    const c = Math.cos(rotation), s = Math.sin(rotation);
    const axes = rotation ? [[c,s,0],[-s,c,0],Z] : [X,Y,Z];
    for (let a=0; a<3; a++) for (const sign of [-1,1]) {
      const u=(a+1)%3, v=(a+2)%3;
      const center = mix(p,axes[a],sizes[a]*sign*.5);
      const corner = (i,j) => mix(mix(center,axes[u],sizes[u]*i*.5),axes[v],sizes[v]*j*sign*.5);
      quad(corner(-1,-1),corner(1,-1),corner(1,1),corner(-1,1),shade);
    }
  }
  const steps = level===1 ? 20 : 12, spokes = level===1 ? 5 : 4;
  for (const side of [-1,1]) {
    const z = side*.62;
    block([.2,.54,side*.38],[.14,.11,.10],104);
    block([.2,.45,z],[.112,.112,.166],91);
    for (let k=0; k<spokes; k++) block([.2,.45,z],[.81,.039,.036],156,k*Math.PI/spokes);
    const p = (j,r,h) => [.2+r*Math.cos(j*2*Math.PI/steps),.45+r*Math.sin(j*2*Math.PI/steps),z+h*.035];
    for (let j=0; j<steps; j++) {
      const a=p(j,.45,-1),b=p(j+1,.45,-1),c=p(j+1,.45,1),d=p(j,.45,1);
      const A=p(j,.39,-1),B=p(j+1,.39,-1),C=p(j+1,.39,1),D=p(j,.39,1);
      quad(a,b,c,d,94); quad(B,A,D,C,79); quad(A,B,b,a,143); quad(D,d,c,C,143);
    }
  }
}
