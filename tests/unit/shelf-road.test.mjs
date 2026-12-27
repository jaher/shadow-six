/** The village lip used to cover the sloping lane by more than 60 cm.
 * Raycast the visible meshes, not the walkways also used for pathfinding. */
import * as THREE from 'three';
import { MeshBVH } from '../../vendor/three-mesh-bvh/index.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { createCommando } from '../../src/art/characters/commandos_a/ca_runtime.js';
import { BoneGuard } from '../../src/art/pose-blend.js';
import { shelfGait, solePoints } from '../../src/art/stair-gait.js';
import { getMission } from '../../src/missions/index.js';
import { findPath } from '../../src/world/pathfinding.js';
import { Unit } from '../../src/entities/unit.js';
import { loadGrid } from './mission-check.mjs';
import { test, assert } from './lib.mjs';

const cases = {
  m08: [[14,30,4,15,44,5], [66.2,17.4,4,72,29,3]],
  m10: [[73,49,5,67.5,64,5]],
};

for (const [id, roads] of Object.entries(cases)) test(id + ': a continuous, supported cut and a walker following it', async () => {
  const m = getMission(id), { grid } = loadGrid(m);
  const scene = new THREE.Scene(), w = { scene, grid, groundY: () => 0, terrain: { surfaceAt: () => 0 } };
  const elev = grid.elev.slice(), blocks = grid.block.slice();
  await m.script.visuals(w);
  assert.deepEqual(grid.elev, elev);
  assert.deepEqual(grid.block, blocks);

  const faces = [];
  scene.traverse(o => {
    if (o.isMesh && !o.material.transparent && (o.name === 'kit:scarp_top' ||
        o.parent?.name === 'kit:ramp' && o.name !== 'kit:ramp_stones')) {
      faces.push(new MeshBVH(o.geometry, { indirect: true }));
    }
  });
  assert.ok(faces.length >= 1 + 2 * roads.length);
  const ray = new THREE.Ray(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
  const walker = new Unit({ role: 'sniper', model: { root: new THREE.Group() } });
  walker.world = w;
  for (const [ax, az, y, bx, bz, width] of roads) {
    const len = Math.hypot(bx-ax, bz-az), dx = (bx-ax)/len, dz = (bz-az)/len;
    for (const [from, to] of [[[ax,az], [bx,bz]], [[bx,bz], [ax,az]]]) {
      const path = findPath(grid, ...from, ...to, { role: 'sniper' });
      assert.ok(path?.length && path.length < len*3, 'both ways, no detour via another pass');
    }
    const at = (s, d) => [ax + s*dx - d*dz, az + s*dz + d*dx];
    const cell = (x, z) => { const { i, j } = grid.worldToCell(x,z); return grid.idx(i,j); };
    for (const sign of [-1, 1]) {
      const half = sign*width/2;
      const i = cell(...at(len/2, half-sign*.5)), j = cell(...at(len/2, half+sign*.5));
      assert.ok(!grid.canStep(i, j), 'no crossing the bank');
    }
    assert.equal(w.shelfRoadAt(...at(len/2,0), 0), null, 'no projection from below');
    for (const d of [0, width/2-.45, .45-width/2]) {
      walker.setPosition(ax - d*dz, az + d*dx);
      walker.y = grid.elevAt(walker.x, walker.z);
      let prev;
      for (let i = 0; i <= Math.floor(len*20); i++) {
        const s = i*.05, [x,z] = at(s,d);
        ray.origin.set(x, y+1, z);
        let top = -Infinity;
        for (const face of faces) {
          const hit = face.raycastFirst(ray, THREE.DoubleSide);
          if (hit) top = Math.max(top, hit.point.y);
        }
        assert.ok(Math.abs(top - y*(1-s/len)) < .03, `${ax} at ${s}/${d} high, low or missing: ${top}`);
        if (i) assert.ok(Math.abs(top-prev) < .02, 'ledge');
        prev = top;
        walker.savePrev();
        walker.x = x; walker.z = z;
        const level = grid.surfaceY(x,z);
        walker.y = level;
        walker.syncTransform(.5);
        const p = walker.object3d.position;
        assert.ok(Math.abs(p.y-top) < .012, 'rendered feet follow the interpolated grade');
        assert.equal(walker.y, level, 'simulation keeps its height');
      }
    }
  }
});

test('M08 boots retain contact through LOD and repeated, paused poses', async () => {
  const load = async name => {
    const path = new URL('../../assets/characters/' + name + '.glb', import.meta.url).pathname;
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    loader.register(() => ({ name: 'no-textures', loadTexture: () => Promise.resolve(null) }));
    const gltf = await loader.parseAsync(readGlbArrayBuffer(path), '');
    let info;
    gltf.scene.traverse(o => { info ??= o.userData.shadowSix; });
    return { gltf, info, _clipCache: new Map() };
  };
  const rig = await load('commandos/greenberet'), anim = await load('anims/base_anims');
  const h = createCommando(rig, {
    clips: new Map(anim.gltf.animations.map(c => [c.name,c])),
    meta: anim.info.clips, srcPelvisRest: new THREE.Vector3(...anim.info.pelvisRest),
  });
  const root = new THREE.Group(), body = new THREE.Group(), guard = new BoneGuard();
  root.add(body); body.add(h.object);
  const height = (x,z) => .285*z;
  const unit = { world: { shelfRoadAt: () => height }, alive: true, stance: 'stand' };
  const model = { unit, root, real: { inner: h }, _body: () => body };
  const clip = h.clip('walk'), action = h.mixer.clipAction(clip);
  action.play(); action.paused = true;
  const pt = new THREE.Vector3();
  for (const f of [.21,.45,.65,.83]) {
    action.time = f * clip.duration;
    h.mixer.update(0);
    let last;
    for (const lod of ['LOD0','LOD2','LOD1','LOD0']) {
      h.setLOD(lod);
      root.updateMatrixWorld(true);
      assert.ok(shelfGait(model, guard));
      // A zoom can also replace the geometry on the very same skinned
      // mesh. A cached vertex number could now be an elbow or out of range.
      const sole = h.rampSole_l, geo = { sole_l: sole };
      const mesh0 = sole[0].m, original = mesh0.geometry;
      const before = solePoints(h.bones, 'l', geo);
      try {
        mesh0.geometry = new THREE.BufferGeometry();
        const after = solePoints(h.bones, 'l', geo);
        assert.equal(after.length, 3);
        for (let i = 0; i < after.length; i++) assert.ok(after[i].distanceTo(before[i]) < 1e-6);
      } finally {
        mesh0.geometry = original;
      }
      // Compare the real boot vertices to the ground, independent of
      // the three probes used for inverse kinematics.
      const mesh = h.parts[lod], att = mesh.geometry.attributes;
      let min = Infinity;
      for (let i = 0; i < att.position.count; i++) {
        if (!/^(foot|ball)/.test(mesh.skeleton.bones[att.skinIndex.getX(i)].name)) continue;
        mesh.getVertexPosition(i, pt).applyMatrix4(mesh.matrixWorld);
        min = Math.min(min, pt.y-height(pt.x,pt.z));
      }
      assert.ok(Math.abs(min) < .03, `${lod} contact ${min} at phase ${f}`);
      const ankle = h.bones.foot_l.getWorldPosition(new THREE.Vector3());
      if (last) assert.ok(ankle.distanceTo(last) < .00001, 'drift in a held pose');
      last = ankle;
      guard.restore();
      assert.equal(body.position.y,0);
    }
  }
});
