import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import * as THREE from 'three';
import { test, assert } from './lib.mjs';
import { townBeret } from '../../src/art/beret.js';
import { showPortrait } from '../../src/art/portrait.js';
import { fitWeapon, releaseWeapons } from '../../src/art/field-arms.js';

for (const [tile, inputs, limit] of [
  ['field-grain', ['hair', 'skin', 'wool'], 256*256*4],
  ['knuckle', ['knuckle', 'hand-contact52'], 100*1024],
  ['armoury', ['walnut52', 'bluing52'], 120*1024],
]) test(tile+' fits its lossless tile budget and its input records match the scans', () => {
  const file = readFileSync(new URL('../../assets/characters/tex/'+tile+'.webp',import.meta.url));
  assert.equal(file.toString('ascii',8,16),'WEBPVP8L');
  assert.equal(file[20],0x2f);
  const bits = file.readUInt32LE(21);
  assert.equal((bits & 16383)+1,256);
  assert.equal(((bits >>> 14) & 16383)+1,256);
  if (tile !== 'knuckle') assert.ok(bits & (1<<28)); // perfusion or steel scratches
  assert.ok(file.length < limit);
  for (const name of inputs) {
    const root = new URL('../../docs/materials/sources/',import.meta.url);
    const meta = JSON.parse(readFileSync(new URL(name+'.json',root)));
    const png = readFileSync(new URL(name+'.png',root));
    assert.equal(meta.bytes,png.length);
    assert.equal(meta.sha256,createHash('sha256').update(png).digest('hex'));
    assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[1024,1024]);
  }
});

test('the nine issued weapons have a close finish and release it on zoom-out without moving the muzzle', () => {
  for (const id of ['kar98k','mp40','mg34','luger','colt1911','thompson','walther_p38','no4_sniper','harpoon_gun']) {
    const weapon=new THREE.Group(), socket=new THREE.Object3D();
    weapon.name='weapon_'+id;
    socket.name='muzzle';
    socket.position.set(.001,.024,.2);
    weapon.add(socket);
    const h={weapon,portrait:{active:true}};
    fitWeapon(h);
    const near=h.portrait.held?.mesh;
    assert.ok(near?.isMesh,id);
    assert.ok(near.material.isMeshStandardMaterial,id);
    const g=near.geometry;
    assert.equal(g.attributes.alloy.count,g.attributes.position.count);
    assert.ok(g.attributes.alloy.array.every(Number.isFinite));
    h.portrait.active=false;
    fitWeapon(h);
    assert.deepEqual(weapon.children,[socket]);
    assert.deepEqual(socket.position.toArray(),[.001,.024,.2]);
    releaseWeapons(h.portrait);
  }
});

test('the cap keeps a procedural fallback and a single material without the optional scan', () => {
  const mat = townBeret();
  const sh = {...THREE.ShaderLib.standard,uniforms:{}};
  mat.onBeforeCompile(sh);
  assert.ok(sh.uniforms.fibreMap.value.isTexture);
  assert.equal(sh.uniforms.fieldGrain,undefined);
  assert.ok(!sh.fragmentShader.includes('#define FIELD_GRAIN'));
  assert.equal(mat.map,null);
  assert.equal(mat.normalMap,null);
  assert.equal(mat.metalness,0);
  mat.dispose();
});

test('tailored closures stay on the smock and battledress including the later Driver', () => {
  const base = new THREE.MeshStandardMaterial();
  base.onBeforeCompile = sh => { sh.fragmentShader = 'varying vec2 vS6Mask;\n'+sh.fragmentShader; };
  for (const [id,cut] of [['sniper',1],['driver',2],['driver_burns',2],['spy',0],['officer_v05',0]]) {
    const g = new THREE.BoxGeometry();
    g.setAttribute('_mask',g.attributes.position);
    const mesh = new THREE.SkinnedMesh(g,base);
    mesh.bind(new THREE.Skeleton([]));
    const h = { bones:{}, parts:{LOD0:mesh}, info:{id,eyeL:[.03,-.14,1.72]} };
    showPortrait(h,id,true);
    const sh = {...THREE.ShaderLib.standard,uniforms:{}};
    mesh.material.onBeforeCompile(sh);
    assert.equal(sh.uniforms.fieldCut.value,cut);
    assert.equal(sh.uniforms.detailWeight,h.portrait.intensity);
    showPortrait(h,id,false);
    assert.equal(mesh.material,base);
    assert.equal(mesh.geometry,g);
    h.portrait.layers[0].mat.dispose();
    g.dispose();
  }
  base.dispose();
});
