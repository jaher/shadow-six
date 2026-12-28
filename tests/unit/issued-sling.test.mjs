import { assert, test } from './lib.mjs';
import { Box3, BufferGeometry, DoubleSide, Matrix4, Ray, ShaderLib, Vector3 } from 'three';
import { MeshBVH } from '../../vendor/three-mesh-bvh/index.module.js';
import { skinIslands } from '../../src/art/body-kit.js';
import { eachCast } from './actor-fixture.mjs';
import { releaseWeapons } from '../../src/art/field-arms.js';
import { seedKey } from '../../src/core/mission-ids.js';
import { showPortrait } from '../../src/art/portrait.js';
import { swivel } from '../../src/art/characters/enemies/issue-links.js';
import { proneGrip } from '../../src/art/characters/prone-grips.js';

const cast = ['sentry_v03', 'mg_v04', 'trooper_v03'];

// Weld identical positions at normal and UV splits. A receiver, stock or
// leg can be manufactured separately but its surface must meet its mount.
function assembly(w) {
  const src = w.geometry, p = src.attributes.position.clone(), q = new Vector3();
  const roots = skinIslands(src), items = new Map();
  for (let i = 0; i < p.count; i++) {
    w.getVertexPosition(i, q);
    p.setXYZ(i, q.x, q.y, q.z);
    if (!items.has(roots[i])) items.set(roots[i], { index:[], box:new Box3() });
    items.get(roots[i]).box.expandByPoint(q);
  }
  for (const i of src.index.array) items.get(roots[i]).index.push(i);
  const parts = [...items.values()];
  for (const part of parts) {
    part.g = new BufferGeometry().setAttribute('position', p).setIndex(part.index);
    part.g.boundsTree = new MeshBVH(part.g);
  }
  const ray = new Ray(new Vector3(), new Vector3(.55, .87, .36).normalize()), identity = new Matrix4();
  function within(a, b) {
    ray.origin.fromBufferAttribute(p, b.index[0]);
    if (!a.box.containsPoint(ray.origin)) return false;
    const hit = a.g.boundsTree.raycastFirst(ray, DoubleSide);
    return hit && hit.face.normal.dot(ray.direction) > 0;
  }
  const queue = [parts.pop()];
  for (const a of queue) {
    const halo = a.box.clone().expandByScalar(.00005);
    for (let j = parts.length - 1; j >= 0; j--) {
      const b = parts[j];
      if (!halo.intersectsBox(b.box)) continue;
      if (a.g.boundsTree.closestPointToGeometry(b.g, identity, {}, null, .00005, .00006)
          || within(a, b) || within(b, a)) queue.push(...parts.splice(j, 1));
    }
  }
  assert.equal(parts.length, 0, w.name + ' detached hardware');
}

test('stock, receiver, sights and both MG feet stay attached in both geometry bands', async () => {
  await eachCast(cast, async (actor, id) => {
    const h = await actor(id);
    const w = h.weapon, base = w.geometry;
    for (const near of [false, true]) {
      showPortrait(h, id, near);
      assert.equal(w.geometry !== base, near);
      if (w.morphTargetInfluences) {
        assert.equal(w.geometry.morphTargetsRelative, true);
        for (const a of [0, -.5, -1.05]) {
          w.morphTargetInfluences[0] = Math.cos(a) - 1;
          w.morphTargetInfluences[1] = Math.sin(a);
          assembly(w);
        }
      } else assembly(w);
    }
    showPortrait(h, id, false);
    assert.equal(w.geometry, base);
    assert.equal(h.portrait.sling.mesh.visible, false);
    releaseWeapons(h.portrait);
  });
});

test('instant run to crawl cuts carry the gun with the fist on the first sample', async () => {
  await eachCast(cast, async (actor, id) => {
    const h = await actor(id);
    const w = h.weapon;
    for (const near of [false, true]) {
      showPortrait(h, id, near);
      h.setAnim('run', { fade:0 });
      h.update(1/60);
      const a = h.setAnim('crawl', { fade:0 });
      a.paused = true;
      const grip = proneGrip('crawl', h.weaponName, w.userData.sockets);
      for (let i = 0; i < 6; i++) {
        a.time = a.getClip().duration * i/6;
        h.update(1/60);
        h.object.updateMatrixWorld(true);
        const target = h.bones['hand_' + grip.hand].matrixWorld.clone().multiply(grip.local);
        const gap = new Vector3().setFromMatrixPosition(w.matrixWorld)
          .distanceTo(new Vector3().setFromMatrixPosition(target));
        assert.ok(gap < .0001, id + ' crawl ' + i + ' gun gap ' + gap);
      }
    }
    showPortrait(h, id, false);
    releaseWeapons(h.portrait);
  });
});

test('sling presses the coat at both ends and stays on both swivels through draw, prone transfer and drop', async () => {
  await eachCast([...cast, 'rifleman_v26', 'winter_v02', 'afrika_v02'], async (actor, id) => {
    const h = await actor(id);
    const w = h.weapon, b = h.parts.LOD0;
    showPortrait(h, id, true);
    const s = h.portrait.sling, eyes = swivel[h.weaponName];
    const shader = { uniforms:{}, vertexShader:ShaderLib.standard.vertexShader, fragmentShader:ShaderLib.standard.fragmentShader };
    s.mesh.material.onBeforeCompile(shader);
    assert.ok(shader.fragmentShader.includes('float stitch'));
    const prev = new Vector3();
    let frames = 0;
    for (const [clip, ticks, fade, duration] of [
      ['idle', 16, 0], ['aim', 24, .35], ['shoot', 10], ['idle', 24, .35],
      ['go_prone', 25, .08, .5], ['crawl', 30, .08], ['prone_aim', 26], ['dead_prone', 24],
    ]) {
      h.setAnim(clip, { fade, timeScale:duration ? h.clip(clip).duration/duration : 1 });
      for (let i = 0; i < ticks; ++i) {
        h.update(1/60);
        h.object.updateMatrixWorld(true);
        assert.ok(s.mesh.visible);
        for (const [k, a] of [[0, 0], [7, 1]]) {
          const socket = new Vector3().fromArray(eyes[a]).applyMatrix4(w.matrix);
          assert.ok(socket.distanceTo(s.rail[k]) < .0001, id + ' ' + clip + ' strap detached');
        }
        if (frames && (clip === 'aim' || clip === 'idle')) {
          assert.ok(s.rail[0].distanceTo(prev) < .17, id + ' ' + clip + ' abrupt half-turn');
        }
        prev.copy(s.rail[0]);
        if (clip === 'idle' && ticks - i < 4) {
          for (const j of [0, 5]) {
            const body = b.getVertexPosition(s.points[j], new Vector3()).applyMatrix4(b.matrixWorld);
            const strap = s.rail[j+1].clone().applyMatrix4(h.object.matrixWorld);
            assert.ok(body.distanceTo(strap) < .002, id + ' missed coat');
          }
        }
        frames++;
      }
    }
    h._mountedGun = true;
    h.update(1/60);
    assert.equal(w.visible, false);
    assert.equal(s.mesh.visible, false);
    showPortrait(h, id, false);
    releaseWeapons(h.portrait);
  });
});

test('issued long guns share their batches but not their sling vertices or hinge pose', async () => {
  await eachCast(cast, async (actor, id) => {
    const a = await actor(id, 'm03', 'e1');
    const b = await actor(id, 'm03', 'e2');
    showPortrait(a, id, true);
    showPortrait(b, id, true);
    const g = a.weapon.geometry;
    assert.equal(b.weapon.geometry, g);
    assert.equal(b.weapon.material, a.weapon.material);
    assert.notEqual(b.portrait.sling.mesh.geometry, a.portrait.sling.mesh.geometry);
    if (id === 'mg_v04') {
      assert.notEqual(a.weapon.morphTargetInfluences, b.weapon.morphTargetInfluences);
      a.weapon.morphTargetInfluences[1] = -.75;
      assert.equal(b.weapon.morphTargetInfluences[1], 0);
    }
    let released = 0;
    const count = () => released++;
    g.addEventListener('dispose', count);
    for (let i = 0; i < 15; i++) {
      showPortrait(a, id, false);
      showPortrait(a, id, true);
      assert.equal(a.weapon.geometry, g);
    }
    showPortrait(a, id, false);
    releaseWeapons(a.portrait);
    releaseWeapons(a.portrait);
    assert.equal(released, 0);
    assert.equal(b.weapon.geometry, g);
    assert.equal(a.portrait.weapons.size, 0);
    showPortrait(b, id, false);
    releaseWeapons(b.portrait);
    assert.equal(b.portrait.weapons.size, 0);
    // Other unit tests may still have an instance of this gun alive.
    g.removeEventListener('dispose', count);
  });
});

test('the sling keeps one shoulder arc when the incoming fist crosses a half turn', async () => {
  const roles = [
    ['sentry_v03', 'm15', 'e5'], ['rifleman_v21', 'm14', 'e5'],
    ['sentry_v07', 'm03', 'e11'], ['mg_v04', 'm03', 'e10'],
  ];
  await eachCast(roles, async (actor, [id, map, key]) => {
    const h = await actor(id, seedKey(map), key);
    showPortrait(h, id, true);
    h.setAnim('idle', { fade:0 });
    for (let i=0; i<24; i++) h.update(1/120);
    const prev = h.portrait.sling.rail[0].clone();
    h.setAnim('go_prone', { loop:false, fade:.08, timeScale:h.clip('go_prone').duration/.5 });
    for (let i=0; i<32; i++) {
      h.update(1/120);
      const eye = h.portrait.sling.rail[0];
      assert.ok(eye.distanceTo(prev) < .155, [id, i, eye.distanceTo(prev)].join(' '));
      prev.copy(eye);
    }
  });
});
