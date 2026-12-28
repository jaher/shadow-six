import { test, assert } from './lib.mjs';
import { withActors } from './actor-fixture.mjs';
import * as THREE from 'three';
import { profile } from '../../src/art/face.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { nearHead } from '../../src/art/head-form.js';
import { smoothFace } from '../../src/art/face-smooth.js';
import { fibreMap } from '../../src/art/fibre-map.js';
import { beretGeometry } from '../../src/art/beret.js';
import { capShell } from '../../src/art/cap-shell.js';
import { fitWeapon } from '../../src/art/field-arms.js';
import { fitGrip } from '../../src/art/field-grip.js';
import { projectedBand, showPortrait } from '../../src/art/portrait.js';

test('perspective LOD budgets the close subject independently of distant soldiers', () => {
  assert.equal(projectedBand(3.6,210),160);
  assert.equal(projectedBand(6.5,440),64);
  assert.equal(projectedBand(12,440),36);
  assert.equal(projectedBand(40,440),18);
  assert.equal(projectedBand(-3,440),18);
  assert.equal(projectedBand(5.4,210,160),160);
  assert.equal(projectedBand(5.4,210,64),36);
});

test('portrait gear follows bones and exits without changing the shared tactical material', withActors(actor => {
  const spine = new THREE.Bone(), weapon = new THREE.Group();
  weapon.name = 'weapon_colt1911';
  const geometry = new THREE.BoxGeometry();
  geometry.setAttribute('_mask',geometry.attributes.position);
  const base = new THREE.MeshStandardMaterial();
  const mesh = new THREE.SkinnedMesh(geometry,base);
  mesh.bind(new THREE.Skeleton([spine]));
  const h = actor.own({ bones:{ spine_03:spine }, parts:{ LOD0:mesh }, weapon, info:{ eyeL:[.033,-.15,1.88] } }, 'greenberet');
  showPortrait(h,'greenberet',false);
  assert.equal(h.portrait,undefined);
  showPortrait(h,'greenberet',true);
  const near = mesh.material;
  assert.ok(near !== base);
  assert.equal(spine.children.length,1);
  assert.equal(weapon.children.length,1);
  showPortrait(h,'greenberet',false);
  assert.equal(mesh.material,base);
  assert.ok(h.portrait.kit.every(m => !m.visible));
  showPortrait(h,'greenberet',true);
  assert.equal(mesh.material,near);
  assert.equal(spine.children.length,1);
}));

test('close-up shader keeps Beret tailoring off other rigs and shares the tactical atlas', () => {
  const base = new THREE.MeshStandardMaterial({ map:new THREE.Texture() });
  base.onBeforeCompile = sh => { sh.fragmentShader = 'varying vec2 vS6Mask;\n' + sh.fragmentShader; };
  const make = id => {
    const mesh = new THREE.SkinnedMesh(new THREE.BoxGeometry(),base);
    mesh.geometry.setAttribute('_mask',mesh.geometry.attributes.position);
    mesh.bind(new THREE.Skeleton([]));
    const h = { bones:{}, parts:{ LOD0:mesh }, info:{ eyeL:[.033,-.15,1.88] } };
    showPortrait(h,id,true);
    const shader = { ...THREE.ShaderLib.standard, uniforms:{} };
    mesh.material.onBeforeCompile(shader);
    assert.equal(mesh.material.map,base.map);
    assert.ok(shader.vertexShader.includes('qFace'));
    assert.ok(!shader.fragmentShader.includes('// TAILOR'));
    const key = mesh.material.customProgramCacheKey();
    showPortrait(h,id,false);
    assert.equal(mesh.material,base);
    return { key, shader };
  };
  const beret = make('greenberet'), spy = make('spy');
  assert.notEqual(beret.key,spy.key);
  assert.ok(beret.shader.fragmentShader.includes('distanceToHem'));
  assert.ok(!spy.shader.fragmentShader.includes('distanceToHem'));
  assert.ok(!spy.shader.vertexShader.includes('float biceps'));
  assert.notEqual(beret.shader.uniforms.beard.value,spy.shader.uniforms.beard.value);
});

test('near clothing and hair share a small, linear, filtered atlas', () => {
  const map = fibreMap();
  assert.equal(map,fibreMap());
  assert.equal(map.colorSpace,THREE.NoColorSpace);
  assert.equal(map.image.data.byteLength,256*256*4);
  assert.equal(map.wrapS,THREE.RepeatWrapping);
  assert.equal(map.wrapT,THREE.RepeatWrapping);
  assert.equal(map.minFilter,THREE.LinearMipmapLinearFilter);
  assert.ok(map.generateMipmaps && map.anisotropy>=4);
  for (let i=0;i<4;i++) {
    const values = new Set();
    for (let j=i;j<map.image.data.length;j+=4) values.add(map.image.data[j]);
    assert.ok(values.size>100);
  }
});

test('rolled hat brims follow the head bone on rigs with differing bone orders', () => {
  const cap = {skeleton:new THREE.Skeleton([new THREE.Bone(),new THREE.Bone()])};
  assert.equal(beretGeometry(cap,1.68),null);
  assert.equal(capShell(cap,1.68,'mk3'),null);
  cap.skeleton.bones[1].name='Head';
  for (const type of ['mk3','camo_cap','flat_cap','beret']) {
    const g=type==='beret' ? beretGeometry(cap,1.68) : capShell(cap,1.68,type);
    const {position,normal,skinIndex,skinWeight}=g.attributes;
    assert.ok(position.array.every(Number.isFinite) && normal.array.every(Number.isFinite));
    assert.ok(position.count>800 && g.index.count<40000);
    assert.ok(g.index.array.every(i=>i<position.count));
    for (let i=0;i<position.count;i++) {
      assert.equal(skinIndex.getX(i),1);
      assert.equal(skinWeight.getX(i),1);
    }
    g.dispose();
  }
});

test('near gun swaps and returns keep the original muzzle, visibility and render resources', withActors(actor => {
  const h = actor.own({ portrait:{ active:true } });
  for (const kind of ['colt1911','walther_p38','no4_sniper','harpoon_gun','thompson']) {
    const w=h.weapon=new THREE.Mesh(), muzzle=new THREE.Object3D();
    w.userData.sockets={muzzle};
    w.add(muzzle);
    w.name='weapon_'+kind;
    w.position.set(6,7,8);
    muzzle.position.set(0,.028,.83);
    const start=muzzle.getWorldPosition(new THREE.Vector3());
    const {material,geometry}=w;
    w.visible=false;
    fitWeapon(h);
    const near=w.geometry;
    assert.notEqual(near,geometry);
    assert.ok(near.attributes.normal.array.every(Number.isFinite));
    assert.ok(near.attributes.position.array.every(Number.isFinite));
    assert.equal(w.visible,false);
    assert.deepEqual(start,w.userData.sockets.muzzle.getWorldPosition(new THREE.Vector3()));
    h.weapon=null;
    fitWeapon(h);
    assert.equal(w.material,material);
    assert.equal(w.geometry,geometry);
    h.weapon=w;
    fitWeapon(h);
    assert.equal(w.geometry,near);
    h.portrait.active=false;
    fitWeapon(h);
    assert.equal(w.geometry,geometry);
    h.portrait.active=true;
  }
  assert.equal(h.portrait.weapons.size,5);
}));

test('the rifle grip follows the outgoing hold weight and leaves the animated wrist untouched', () => {
  const bones=[];
  const add=(name,x,y,z)=>{
    const b=new THREE.Bone();
    b.name=name;
    b.position.set(x,y,z);
    b.updateMatrixWorld();
    bones.push(b);
  };
  for (const side of ['r','l']) {
    const sign=side==='r'?-1:1;
    add('lowerarm_'+side,.36*sign,1.2,0);
    add('hand_'+side,.62*sign,1.06,0);
    for (const [i,d] of ['index','middle','ring','pinky','thumb'].entries()) {
      for (const [k,n] of ['01','02','03','04_leaf'].entries()) {
        add(d+'_'+n+'_'+side,sign*(.72+k*.023),1.06,.022*i);
      }
    }
  }
  const sk=new THREE.Skeleton(bones), w=new THREE.Mesh(), mat=new THREE.MeshStandardMaterial();
  w.name='weapon_no4_sniper';
  w.rotation.y=2.4;
  w.updateMatrixWorld();
  const hand=sk.getBoneByName('hand_r'), original=hand.matrixWorld.clone();
  const h={weapon:w,aimW:1,_clipName:'kneel_shoot'};
  const sh={uniforms:{},vertexShader:THREE.ShaderLib.standard.vertexShader};
  assert.equal(fitGrip(mat,{skeleton:new THREE.Skeleton([])},h,'sniper'),null);
  fitGrip(mat,{skeleton:sk},h,'sniper')(sh);
  mat.onBeforeRender();
  const u=sh.uniforms;
  assert.deepEqual(u.gripWeight.value.toArray(),[1,1]);
  for (const q of u.turn.value) assert.ok(Math.abs(q.length()-1)<1e-5);
  assert.ok(u.holdPalette.value.image.data.every(Number.isFinite));
  h._clipName='idle';
  h.aimW=.8;
  mat.onBeforeRender();
  assert.ok(u.gripWeight.value.x>0 && u.gripWeight.value.x<1);
  h.aimW=.5;
  mat.onBeforeRender();
  assert.deepEqual(u.gripWeight.value.toArray(),[0,0]);
  assert.ok(original.equals(hand.matrixWorld));
  const firing=u.holdPalette.value;
  h._clipName='crawl_idle';
  mat.onBeforeRender();
  const carrying=u.holdPalette.value;
  assert.notEqual(carrying,firing);
  assert.ok(carrying.image.data.every(Number.isFinite));
  // An outgoing weapon is too far to grab. At the sling socket the
  // prone soldier carries it in his right hand and crawls with the left.
  assert.deepEqual(u.gripWeight.value.toArray(),[0,0]);
  w.rotation.y=0;
  w.position.copy(hand.position).sub(new THREE.Vector3(-.006,-.076,.381));
  w.updateMatrixWorld();
  for (const clip of ['crawl_idle','crawl','prone_turn_l','prone_turn_r']) {
    h._clipName=clip;
    mat.onBeforeRender();
    assert.deepEqual(u.gripWeight.value.toArray(),[1,0]);
    assert.equal(u.holdPalette.value,carrying);
    assert.ok(original.equals(hand.matrixWorld));
  }
  h._clipName='prone_aim';
  mat.onBeforeRender();
  assert.deepEqual(u.gripWeight.value.toArray(),[1,1]);
  assert.equal(u.holdPalette.value,firing);
  let released=0,unloaded=0;
  firing.addEventListener('dispose',()=>released++);
  carrying.addEventListener('dispose',()=>unloaded++);
  mat.dispose();
  assert.equal(released,1);
  assert.equal(unloaded,1);
});

test('portrait landmarks fit the skin, ignoring equipment and inner mouth vertices', () => {
  const g = new THREE.BufferGeometry();
  const attr = data => new THREE.Float32BufferAttribute(data,3);
  g.setAttribute('position',attr([0,1.651,.173, .003,1.626,.16, .002,1.628,.161, 0,1.620,.147, 0,1.616,.16]));
  g.setAttribute('normal',attr([0,-1,0, 0,1,0, 0,-1,0, 0,-1,0, 0,1,0]));
  g.setAttribute('_mask',attr([1,0,0, 1,0,0, 1,0,0, 1,0,0, 0,1,0]));
  const fit=profile(g,[.032,-.14,1.7],'sniper');
  assert.ok(Math.abs(fit.x-49)<.001 && Math.abs(fit.y-73)<.001);
  const guest=profile(g,[.032,-.14,1.4],'prisoner_oldman');
  assert.ok(guest.toArray().every(Number.isFinite));
});

test('face smoothing joins normals on paired UV seams without moving a skin or touching the shared buffer', () => {
  const g=new THREE.BufferGeometry();
  const attr=data=>new THREE.Float32BufferAttribute(data,3);
  g.setAttribute('position',attr([0,1.7,.1, .01,1.7,.1, 0,1.69,.1, 0,1.7,.1, -.01,1.7,.1, 0,1.71,.1]));
  g.setAttribute('normal',attr([0,0,1, .6,0,.8, .6,0,.8, 0,0,1, 0,0,1, 0,0,1]));
  g.setAttribute('_mask',attr(Array.from({length:18},(_,i)=>Number(i%3===0))));
  g.setIndex([0,1,2,3,4,5]);
  const geo=smoothFace(g,1.7);
  const {position,normal}=geo.attributes;
  assert.equal(position,g.attributes.position);
  assert.equal(g.attributes.normal.getX(0),0);
  assert.ok(normal.getX(0)>0);
  assert.equal(normal.getX(0),normal.getX(3));
  for (let i=0;i<6;i++) assert.ok(Math.abs(new THREE.Vector3().fromBufferAttribute(normal,i).length()-1)<.01);
});

test('near heads share refined ear and nose edges, then release the last skinned copy', () => {
  const g=new THREE.BufferGeometry();
  const vertices=[.09,1.70,.043, .078,1.67,.047, .071,1.68,.087,
    -.072,1.70,.043, -.068,1.67,.047, -.06,1.68,.087,
    0,1.666,.179, .01,1.659,.174, .04,1.67,.152, .05,1.678,.149];
  const n=vertices.length/3;
  g.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  g.setAttribute('normal',new THREE.Float32BufferAttribute(Array.from({length:n*3},(_,i)=>+(i%3===2)),3));
  const all=Array.from({length:n*4},(_,i)=>+(i%4===0));
  g.setAttribute('_mask',new THREE.Uint8BufferAttribute(all.map(x=>255*x),4,true));
  g.setAttribute('skinIndex',new THREE.Uint16BufferAttribute(all.map(x=>x*8),4));
  g.setAttribute('skinWeight',new THREE.Uint8BufferAttribute(all.map(x=>255*x),4,true));
  g.setIndex([0,1,2,3,5,4,6,7,8,8,7,9]);
  const eye=[.032,-.14,1.7], first={geometry:g}, second={geometry:g};
  for (const m of [first,second,first]) nearHead(m,eye,true);
  const patch=first.geometry;
  assert.notEqual(patch,g);
  assert.equal(second.geometry,patch);
  const {position,normal,skinIndex,skinWeight,_mask}=patch.attributes;
  assert.ok(patch.index.array.every(i=>i<position.count));
  assert.ok(position.array.every(Number.isFinite));
  const sides=[0,0], v=new THREE.Vector3();
  for (let i=n;i<position.count;i++) {
    assert.equal(skinIndex.getX(i),8);
    assert.equal(skinWeight.getX(i),1);
    assert.equal(_mask.getZ(i),0);
    if (position.getZ(i)<.1) {
      sides[+(position.getX(i)>0)]++;
      assert.ok(Math.abs(v.fromBufferAttribute(normal,i).length()-1)<.01);
    }
  }
  assert.deepEqual(sides,[3,3]);
  assert.ok(position.count>n+sides[0]+sides[1]);
  let freed=0;
  patch.addEventListener('dispose',()=>freed++);
  nearHead(first,eye,false);
  assert.equal(first.geometry,g);
  assert.equal(freed,0);
  nearHead(second,eye,false);
  assert.equal(freed,1);
  assert.equal(g.attributes.position.count,n);
  assert.equal(g.index.count,12);
});

test('the narrow sentry, Spy in uniform and civilian get both ears, the diver keeps his hood', async () => {
  const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(()=>({name:'skip-textures',loadTexture:()=>Promise.resolve(null)}));
  const ids=['enemies/sentry_v02','commandos/spy_disguise','guests/prisoner_clerk','commandos/marine_diver'];
  for (const id of ids) {
    const file=new URL('../../assets/characters/'+id+'.glb',import.meta.url);
    const {scene}=await loader.parseAsync(readGlbArrayBuffer(file.pathname),'');
    const mesh=scene.getObjectByName('LOD0');
    const {eyeL}=scene.userData.shadowSix;
    const source=mesh.geometry;
    nearHead(mesh,eyeL,true);
    const {position,_mask,skinIndex}=mesh.geometry.attributes;
    const sides=[0,0];
    // No second shell. The original rim stays within 3 mm of its bind
    // position and retains the artist's UV, tint and attachment.
    const a=new THREE.Vector3(), b=new THREE.Vector3();
    for (let i=0;i<source.attributes.position.count;i++) {
      const delta=a.fromBufferAttribute(source.attributes.position,i).distanceTo(b.fromBufferAttribute(position,i));
      assert.ok(delta<.003,id);
      assert.equal(mesh.geometry.attributes.uv.getX(i),source.attributes.uv.getX(i));
      assert.equal(mesh.geometry.attributes.uv.getY(i),source.attributes.uv.getY(i));
    }
    for (let i=source.attributes.position.count;i<position.count;i++) {
      if (position.getZ(i)>.085 || Math.abs(position.getX(i))<.05 || _mask.getX(i)<.5) continue;
      assert.ok(/^(Head|neck_01)$/.test(mesh.skeleton.bones[skinIndex.getX(i)].name),id);
      sides[+(position.getX(i)>0)]++;
    }
    if (id.endsWith('_diver')) assert.deepEqual(sides,[0,0]);
    else assert.ok(sides.every(count=>count>50),id);
    assert.ok(position.count>source.attributes.position.count+sides[0]+sides[1],id);
    nearHead(mesh,eyeL,false);
    assert.equal(mesh.geometry,source);
  }
});
