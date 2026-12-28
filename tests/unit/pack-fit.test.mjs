// PACK_FIT_SAMPLES=20 node tests/unit/run.mjs pack-fit
// Exhaustive mode visits every authored and derived clip on the four
// pack rigs. CI checks the poses that came closest during the audit.
import { test, assert } from './lib.mjs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { MeshBVH } from '../../vendor/three-mesh-bvh/index.module.js';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { createCommando, equipCA } from '../../src/art/characters/commandos_a/ca_runtime.js';
import { createHumanoid } from '../../src/art/characters/commandos_b/charkit.js';
import { equip as equipB } from '../../src/art/characters/commandos_b/weapons.js';
import { stowSpade } from '../../src/art/characters/pack-fit.js';
import { addBodyClips } from '../../src/art/body-clips.js';
import { fieldKit } from '../../src/art/field-kit.js';

async function glb(name) {
  const path = new URL('../../assets/characters/' + name + '.glb', import.meta.url).pathname;
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(() => ({ name: 'no-textures', loadTexture: () => Promise.resolve(null) }));
  return loader.parseAsync(readGlbArrayBuffer(path), '');
}

function meta(gltf) {
  let data;
  gltf.scene.traverse(o => { data ??= o.userData.shadowSix; });
  return data;
}

async function library(first) {
  const g = await glb(first ? 'anims/base_anims' : 'anims/commando_anims');
  const { pelvisRest, clips } = meta(g);
  const lib = {
    clips: new Map(g.animations.map(c => [c.name, c])),
    meta: clips, srcPelvisRest: new THREE.Vector3(...pelvisRest),
  };
  if (first) {
    const ca = await glb('anims/ca_anims');
    for (const c of ca.animations) lib.clips.set(c.name,c);
    Object.assign(clips,meta(ca).clips);
    lib.clips.set('sprint',lib.clips.get('run'));
  }
  addBodyClips(lib);
  return lib;
}

// Refit a private copy. The BVH can reorder its own indices, never the model's.
function probe(mesh) {
  const g = new THREE.BufferGeometry();
  const p = mesh.geometry.attributes.position.clone();
  g.setAttribute('position', p);
  if (mesh.geometry.index) g.setIndex(mesh.geometry.index.clone());
  const bvh = new MeshBVH(g), point = new THREE.Vector3();
  return {
    bvh, matrix: mesh.matrixWorld,
    pose() {
      for (let i = 0; i < p.count; i++) {
        mesh.getVertexPosition(i,point);
        p.setXYZ(i,point.x,point.y,point.z);
      }
      bvh.refit();
    },
  };
}

function crosses(a,b) {
  const local = new THREE.Matrix4().copy(a.matrix).invert().multiply(b.matrix);
  return a.bvh.bvhcast(b.bvh,local, { intersectsTriangles: (x,y) => x.intersectsTriangle(y) });
}

function checkSpade(mesh, count) {
  const { position: p, skinIndex } = mesh.geometry.attributes;
  const before = p.clone();
  stowSpade(mesh);
  const once = p.clone();
  stowSpade(mesh);
  let moved = 0;
  for (let i = 0; i < p.count; i++) {
    assert.equal(p.getZ(i), once.getZ(i));
    if (p.getZ(i) === before.getZ(i)) continue;
    assert.equal(mesh.skeleton.bones[skinIndex.getX(i)].name,'spine_03');
    assert.ok(Math.abs(before.getY(i) - 1.28) > .03, 'pick cap must stay with its handle');
    moved++;
  }
  assert.equal(moved,count,'entire shovel');
}

const quick = { idle:0, walk:.2, climb:.5, throw:.2, carry_walk:.75, die:.5, aim_up:0,
  aim_down:0, reload:.25, stand_up:.25, stab:.55, crawl:.4, get_up:.2 };

for (const id of ['greenberet','sniper','driver','sapper']) {
  test(id + ' pack clears the skinned body and slung weapon across zoom bands', async () => {
    const first = id === 'greenberet' || id === 'sniper';
    const gltf = await glb('commandos/'+id);
    const lib = await library(first);
    const h = (first ? createCommando : createHumanoid)({ gltf, info:meta(gltf), _clipCache:new Map() },lib);
    if (id === 'greenberet') [168,87,20].forEach((n,i) => checkSpade(h.parts['LOD'+i],n));
    // Stress the stowed position even on clips which normally free the sling.
    const name = { sniper:'no4_sniper', driver:'thompson' }[id], guns = [];
    if (name) {
      const props = await glb(first ? 'weapons/weapons' : 'weapons/weapons_b');
      const root = props.scene.getObjectByName(name);
      (first ? equipCA : equipB)(h, { [name]:{root} }, name, {clip:'idle'});
      assert.equal(h.weapon.parent, h.bones.spine_03);
      h.weapon.traverse(o => { if (o.isMesh) guns.push(probe(o)); });
      assert.ok(guns.length);
    }
    const steps = Number(process.env.PACK_FIT_SAMPLES);
    const kit = [true,false].map(compact => fieldKit(h,id,null,null,compact));
    assert.ok(kit[0][0].geometry.index.count / 3 < 2800, id + " tactical budget");
    const [regular, close] = kit.map(parts => probe(parts[0]));
    const bodies = ['LOD0','LOD1','LOD2'].map(name => probe(h.parts[name]));
    if (h.parts.headgear) bodies.push(probe(h.parts.headgear));
    for (const clip of steps ? lib.clips.keys() : Object.keys(quick)) {
      const c = h.clip(clip), action = h.mixer.clipAction(c);
      action.play();
      action.paused = true;
      for (let k = 0; k < (steps || 1); k++) {
        const phase = steps ? k/steps : quick[clip];
        action.time = phase*c.duration;
        h.mixer.update(0);
        h.object.updateMatrixWorld(true);
        for (const [i,body] of bodies.entries()) {
          const label = id+' '+clip+' at '+phase+' part '+i;
          body.pose();
          assert.ok(!crosses(body, regular), label+' compact');
          if (i === 0 || i === 3) assert.ok(!crosses(body, close), label+' detailed');
          for (const gun of guns) assert.ok(!crosses(body,gun),label+' gun');
        }
        for (const gun of guns) assert.ok(!crosses(regular,gun) && !crosses(close,gun), 'sling '+clip);
      }
      action.stop();
    }
    if (name) {
      const sweep = ['idle','aim','shoot','idle','reload','idle','crawl','prone_aim','get_up','idle'];
      for (const clip of sweep) {
        h.setAnim(clip, {fade:.2});
        for (let k = 0; k < 24; k++) {
          h.update(1/30);
          h.object.updateMatrixWorld(true);
          for (const gun of guns) assert.ok(!crosses(regular,gun) && !crosses(close,gun),
            'drawing through pack at '+clip+' frame '+k);
        }
      }
    }
    for (const mesh of kit.flat()) mesh.material.dispose();
  });
}

// The late Driver has just the medic bag on his right hip. The old
// shoulder position cut the bottom of the stock off inside that bag,
// which shares the pelvis skin with the trousers.
test('the scarred Driver carries the Thompson clear of the medic bag and coat', async () => {
  const id = 'driver_burns', gltf = await glb('commandos/' + id);
  const lib = await library(false), kit = await glb('weapons/weapons_b');
  const h = createHumanoid({ gltf, info:meta(gltf), _clipCache:new Map() }, lib);
  assert.equal(fieldKit(h,id,null,null).length, 0, 'no additional field pack');
  const root = kit.scene.getObjectByName('thompson');
  equipB(h, { thompson:{root} }, 'thompson', {clip:'idle'});
  const gun = probe(h.weapon);
  const bodies = ['LOD0','LOD1','LOD2','headgear'].map(name => probe(h.parts[name]));
  const down = ['downed_fall','downed_idle','downed_crawl','being_dragged','carried'];
  for (const clip of down) {
    h.setAnim(clip, {fade:0});
    h.update(0);
    assert.ok(!h.weapon.visible, 'unarmed during ' + clip);
  }
  const samples = Number(process.env.PACK_FIT_SAMPLES);
  const duty = { idle:0, walk:.38, run:.59, climb:.5, stand_up:.17, crouch_idle:.21, drive:.34, sit:.29 };
  for (const clip of samples ? lib.clips.keys() : Object.keys(duty)) {
    const action = h.setAnim(clip, {fade:0});
    action.paused = true;
    if (!(clip in duty) && (h.weapon.parent !== h.bones.spine_03 || !h.weapon.visible)) continue;
    assert.ok(h.weapon.visible && h.weapon.parent === h.bones.spine_03, 'slung in ' + clip);
    for (let i = 0; i < (samples || 1); ++i) {
      action.time = (samples ? i/samples : duty[clip]) * action.getClip().duration;
      h.update(0);
      h.object.updateMatrixWorld(true);
      for (const [lod, body] of bodies.entries()) {
        body.pose();
        assert.ok(!crosses(body,gun), [id, clip, i, lod].join(' '));
      }
    }
  }
});
