// Exercise the game poses on the shipped Marine and boat at the
// frame of the fold, hiss, surge, release and an oblique pickup.
// Build the tree on private indices. A BVH reorders its input triangles.
import { Group, Scene, BufferGeometry, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { MeshBVH } from '../../vendor/three-mesh-bvh/index.module.js';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { withActors } from './actor-fixture.mjs';
import { assert, near, test } from './lib.mjs';
import { BoneGuard } from '../../src/art/pose-blend.js';
import { headingToRotY } from '../../src/core/math.js';
import { raftTimes } from '../../src/abilities/raft-actions.js';
import { raftActionsFrame, releaseRaftActions } from '../../src/art/raft-actions.js';
import { raftPaddleFix } from '../../src/art/paddle.js';
import { raftFloorFix } from '../../src/art/raft-hull.js';
import { dressRaft } from '../../src/art/raft-fabric.js';
import { atRaft, raftView } from '../../src/render/eye-raft.js';
import { gameplayGeometry } from '../../src/engine/gameplay-geometry.js';

async function boat() {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(() => ({ name: 'geometry-only', loadTexture: () => Promise.resolve(null) }));
  const data = readGlbArrayBuffer('assets/models/vehicles/naval/raft_deployed.glb');
  const { scene } = await loader.parseAsync(data, '');
  const object3d = new Group();
  object3d.add(scene);
  raftFloorFix(object3d);
  raftPaddleFix(object3d);
  const nearTube = object3d.getObjectByName('mesh_0');
  const original = gameplayGeometry(nearTube.geometry);
  dressRaft(object3d);
  assert.notEqual(nearTube.geometry, original);
  assert.equal(gameplayGeometry(nearTube.geometry), original);
  const root = new Group(),
    body = new Group();
  root.add(body);
  body.name = 'body';
  body.add(object3d);
  const nodes = new Map();
  object3d.traverse((o) => {
    if (/_lod[1-9]$/.test(o.name)) o.visible = false;
    if (/paddle_[rl]$/.test(o.name)) nodes.set(o.name, { o, start: o.position.clone(), q: o.quaternion.clone() });
  });
  const visual = {
    object3d,
    posePart(n, q, f) {
      const v = nodes.get(n);
      v.o.position.copy(v.start);
      v.o.quaternion.copy(v.q);
      if (f) v.o.position.add(f);
      if (q) v.o.quaternion.multiply(q);
    },
    showPart(n, v) {
      nodes.get(n).o.visible = v;
    },
  };
  return { root, visual, body, library: true, isReady: true, update() {} };
}

function contact(mesh) {
  const copy = new BufferGeometry();
  const p = mesh.geometry.attributes.position.clone();
  copy.setAttribute('position', p);
  copy.setIndex(mesh.geometry.index.clone());
  const tree = new MeshBVH(copy),
    v = new Vector3();
  return (t, objects) => {
    for (let i = 0; i < p.count; ++i) {
      mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
      p.setXYZ(i, v.x, v.y, v.z);
    }
    tree.refit();
    const hits = [];
    for (const root of objects) {
      root?.traverseVisible((o) => {
        if (!o.isMesh) return;
        const g = new BufferGeometry();
        g.setAttribute('position', o.geometry.attributes.position);
        if (o.geometry.index) g.setIndex(o.geometry.index.clone());
        g.boundsTree = new MeshBVH(g);
        if (tree.intersectsGeometry(g, o.matrixWorld)) hits.push(o.name);
      });
    }
    assert.deepEqual(hits, [], 'intersecting at ' + t + ' s: ' + hits.join(', '));
  };
}

function testGun(h, load) {
  let count = 0;
  h.weapon.traverseVisible((g) => {
    if (!g.isMesh) return;
    const geo = new BufferGeometry();
    geo.setAttribute('position', g.geometry.attributes.position);
    if (g.geometry.index) geo.setIndex(g.geometry.index.clone());
    const tree = new MeshBVH(geo);
    load.traverseVisible((o) => {
      if (!o.isMesh) return;
      const local = g.matrixWorld.clone().invert().multiply(o.matrixWorld);
      assert.ok(!tree.intersectsGeometry(o.geometry, local), 'harpoon through the folded boat');
      count++;
    });
  });
  return count;
}

async function site(actor, pack) {
  const h = await actor('marine'),
    root = new Group(),
    b = new Group(),
    scene = new Scene();
  scene.add(root);
  root.add(b);
  b.add(h.object);
  const m = { root, real: { inner: h }, characterId: 'marine', _guard: new BoneGuard(), _body: () => b };
  const a = (m.unit = {
    role: 'diver',
    alive: true,
    has: () => true,
    stance: 'stand',
    model: m,
    heading: 0,
    x: 0,
    z: 0,
    y: 0,
  });
  const model = await boat(),
    x = pack ? 0.169 : 1.4;
  root.rotation.y = headingToRotY(0);
  root.position.y = pack ? -0.35 : -0.015;
  model.root.position.x = x;
  model.root.rotation.y = headingToRotY(pack ? 1.51 : 0);
  scene.add(model.root);
  const world = (a.world = {
    time: 0,
    scene,
    commandos: [a],
    groundY: () => 0,
    water: { level: -0.1, sample: () => ({ level: -0.1 }) },
    terrain: { real: true, terrain: {}, surfaceAt: () => (pack ? -0.35 : 0), heightAt: () => root.position.y },
  });
  const from = { x: 0, z: 0, h: 0 },
    L = { x, z: 0, heading: 0 };
  const vis = pack ? {} : { model, now: null };
  const rec = { a, t0: 0, T: raftTimes(pack ? 'pack' : 'deploy'), kind: pack ? 'pack' : 'inflate', from, L, vis };
  if (pack) rec.raft = { model, x, z: 0 };
  world.raftActs = [rec];
  a.currentActionId = pack ? 'hand' : 'raft';
  h.setAnim('idle', { fade: 0, transition: false });
  const probe = contact(h.parts.LOD0);
  const ticks = pack
    ? [0, 8, 16, 24, 34, 48, 64, 86, 112, 131, 143, 167, 184, 199, 206]
    : [0, 20, 33, 36, 62, 72, 78, 81, 87, 97, 109, 117, 134, 214];
  let grip = null;
  for (const i of ticks) {
    m._guard.restore();
    model.body.position.set(0, -0.08, 0);
    model.body.rotation.set(0, 0, 0);
    world.time = i / 60;
    if (pack && world.time >= rec.T.gone) {
      rec.gone = world.time;
      rec.raft.removed = true;
    }
    h.update(1 / 60);
    scene.updateMatrixWorld(true);
    raftActionsFrame(world);
    scene.updateMatrixWorld(true);
    assert.equal(atRaft(a), rec);
    assert.equal(rec.vis.now, world.time);
    const kit = vis.inflator;
    const packObject = a._raftPack?.obj;
    if (packObject?.visible) testGun(h, packObject);
    probe(world.time, [model.root, kit?.root, packObject?.visible ? packObject : null]);
    if (!pack && (i === 81 || i === 87)) {
      assert.ok(kit?.root.visible);
      const hand = h.bones.middle_01_l.getWorldPosition(new Vector3());
      assert.ok(hand.distanceTo(kit.peg.position) < 0.07);
      const length = kit.plate.position.distanceTo(kit.peg.position);
      if (!grip) grip = length;
      else assert.ok(length > grip + 0.06, 'cord must come under tension');
      assert.ok(m._raftHandErr.l < 0.008 && m._raftHandErr.r < 0.008, JSON.stringify(m._raftHandErr));
    }
  }
  releaseRaftActions(world);
  assert.equal(atRaft(a), null);
  assert.equal(vis.inflator.root.parent, null);
  m._guard.restore();
}

test(
  'Marine clears both folded panels, valve and blade during a launch and M03 pickup',
  withActors(async (actor) => {
    await site(actor, false);
    await site(actor, true);
  })
);

// Fully dressed actors own the slung gun. Reusing its motion for
// the boat would disturb the draw from prone. Exercise the handoff
// and both rigs, including the previous bad arm swing and hip flex.
test(
  'boat rides clear of the sleeve, hip, diving gear and harpoon in motion',
  withActors(async (actor) => {
    for (const id of ['marine', 'marine_diver']) {
      const h = await actor(id),
        scene = new Scene(),
        root = new Group();
      scene.add(root);
      root.add(h.object);
      const m = { root, real: { inner: h }, characterId: id };
      const a = { model: m, role: 'diver', alive: true, has: () => true };
      const world = { scene, time: 0, commandos: [a] };
      const dry = id === 'marine';
      const clips = dry
        ? {
            idle: [12],
            walk: [11, 73],
            run: [3, 53],
            go_prone: [5, 10, 19],
            crawl: [28],
            prone_aim: [14],
            get_up: [11, 20],
            idleAgain: [16],
            reload: [23],
          }
        : { idle: [12], swim: [48, 73], dive: [22, 53], swim_idle: [17] };
      const probe = contact(h.parts.LOD0);
      let checks = 0;
      for (const [step, ticks] of Object.entries(clips)) {
        const action = step === 'idleAgain' ? 'idle' : step;
        const drop = action === 'go_prone' || action === 'get_up';
        assert.ok(h.clip(action), action);
        h.setAnim(action, { fade: world.time ? (drop ? 0.08 : 0.2) : 0, loop: !drop });
        const frames = Math.max(36, Math.min(85, Math.ceil(60 * h.clip(action).duration)));
        for (let j = 0; j < frames; ++j) {
          h.update(1 / 60);
          world.time += 1 / 60;
          if (!ticks.includes(j)) continue;
          scene.updateMatrixWorld(true);
          raftActionsFrame(world);
          const load = a._raftPack.obj;
          assert.ok(load.visible && load.parent === h.bones.spine_01);
          probe(world.time, [load]);
          checks += testGun(h, load);
        }
      }
      assert.ok(checks > 0);
    }
  })
);

test('the close view follows only its own Marine and respects wall clearance and cancellation', () => {
  const a = { role: 'diver', world: { time: 1 } },
    u = { x: 5, y: 0, z: 12 };
  const rec = { a, kind: 'inflate', t0: 0, T: raftTimes('deploy'), from: { h: 0 } };
  a.world.raftActs = [rec];
  const arm = { unit: a, yaw: -1.5, eye: 0 };
  const lens = new Vector3(5, 1.5, 12);
  near(raftView(arm, lens, u, 0.2, 0.21), 0.2);
  near(lens.y, 1.5);
  assert.equal(atRaft({ ...a }), null);
  arm.eye = 1;
  assert.ok(raftView(arm, lens, u, 0.2, 0.21) > 1.4);
  near(lens.x, 5.21);
  near(arm.contactYaw, -Math.PI / 2);
  rec.cancelled = 0.5;
  near(raftView(arm, lens, u, 0.2, 0.21), 0.2);
  rec.superseded = true;
  assert.equal(atRaft(a), null);
  rec.superseded = false;
  a.vehicle = {};
  assert.equal(atRaft(a), null);
});
