import { test, assert } from './lib.mjs';
import { Matrix4 } from 'three';
import { MeshBVH } from '../../vendor/three-mesh-bvh/index.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { spawnSquadMember } from '../../src/art/characters/commandos_b/squadkit.js';
import { fixLibMeta } from '../../src/art/characters/enemies/enemy_runtime.js';

async function glb(name) {
  const file = new URL('../../assets/characters/' + name + '.glb', import.meta.url);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(() => ({ name:'geometry-only', loadTexture:() => Promise.resolve(null) }));
  return loader.parseAsync(readGlbArrayBuffer(file), '');
}

// Two actors from one template share the contact probes. Each actor
// supplies his own skinned back, even if another one drew first.
test('a slung weapon stays on its own wearer when a second soldier of the same type turns or walks away', async () => {
  const gltf = await glb('anims/base_anims');
  const lib = fixLibMeta({ gltf, clips:new Map(gltf.animations.map(c => [c.name,c])), meta:{} });
  const props = await glb('weapons/weapons');
  const weapons = Object.fromEntries(props.scene.children.map(root => [root.name,{root}]));
  const E = { lib, weapons, templates:new Map(), runtime:new Map() };
  for (const id of ['rifleman_v19','trooper_v00','afrika_v11','mg_v04']) {
    const model = await glb('enemies/' + id);
    const info = model.scene.userData.shadowSix;
    E.templates.set(id, Promise.resolve({ gltf:model, info, _clipCache:new Map() }));
    async function spawn(name) {
      const h = await spawnSquadMember(E,'m03',{id:name},{id},{posture:false, extras:false});
      const action = h.setAnim('idle',{fade:0});
      action.paused = true;
      action.time = .1;
      h.update(0);
      return h;
    }
    const a = await spawn('e1'), b = await spawn('e2');
    assert.equal(a._rt,b._rt);
    assert.notEqual(a.parts.LOD0.skeleton,b.parts.LOD0.skeleton);
    assert.ok(b.weapon.visible && Number.isFinite(b.slingShift));
    const rest = b.weapon.position.clone();
    for (const z of [12,-11,0]) {
      a.object.position.z = z;
      a.object.rotation.y = z*.1;
      a.update(0);
      b.update(0);
      const delta = b.weapon.position.distanceTo(rest);
      assert.ok(delta < 1e-6, id + ' other sling moved by ' + delta + ' m');
    }
  }
});

// Check the actual weapon triangles, not the distance to a joint. The
// MG's receiver and the rifle barrel touched the swept-back helmet skirt.
test('a slung barrel clears the helmet through the stride, crouch and climb', async () => {
  const gltf = await glb('anims/base_anims');
  const lib = fixLibMeta({ gltf, clips:new Map(gltf.animations.map(c => [c.name,c])), meta:{} });
  const props = await glb('weapons/weapons');
  const weapons = Object.fromEntries(props.scene.children.map(root => [root.name,{root}]));
  const E = { lib, weapons, templates:new Map(), runtime:new Map() };
  for (const id of ['mg_v04','rifleman_v00','afrika_v11']) {
    const model = await glb('enemies/' + id);
    const info = model.scene.userData.shadowSix;
    E.templates.set(id, Promise.resolve({ gltf:model, info, _clipCache:new Map() }));
    const h = await spawnSquadMember(E,'m03',{id},{id},{extras:false});
    const cap = h.parts.headgear, head = h.bones.Head;
    const inv = cap.skeleton.boneInverses[cap.skeleton.bones.indexOf(head)];
    const bvh = new MeshBVH(cap.geometry.clone());
    const barrel = new MeshBVH(h.weapon.geometry.clone());
    const local = new Matrix4();
    for (const pose of ['idle','walk','run','crouch_idle','climb','stab']) {
      const action = h.setAnim(pose,{fade:0});
      action.paused = true;
      for (const phase of [0,.24,.38,.53,.71,.86]) {
        action.time = phase*action.getClip().duration;
        h.update(1/60);
        h.object.updateMatrixWorld(true);
        assert.ok(h.weapon.visible);
        local.copy(head.matrixWorld).multiply(inv).multiply(cap.bindMatrix).invert().multiply(h.weapon.matrixWorld);
        const hit = bvh.bvhcast(barrel,local,{intersectsTriangles:(a,b) => a.intersectsTriangle(b)});
        assert.ok(!hit, id + ' helmet hit in ' + pose + ' at ' + phase);
      }
    }
  }
});
