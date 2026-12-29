// BOOT_SWEEP=all node tests/unit/run.mjs boot-shaft
import { readFileSync } from 'node:fs';
import { Box3, BufferAttribute, BufferGeometry, DoubleSide, Ray, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { MeshBVH } from '../../vendor/three-mesh-bvh/index.module.js';
import { skinIslands } from '../../src/art/body-kit.js';
import { createHumanoid } from '../../src/art/characters/commandos_b/charkit.js';
import { fitBoots } from '../../src/art/characters/boot-fit.js';
import { fitShafts } from '../../src/art/characters/boot-shaft.js';
import { showPortrait } from '../../src/art/portrait.js';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { assert, test } from './lib.mjs';
import { eachCast } from './actor-fixture.mjs';

const base = new URL('../../assets/characters/', import.meta.url);
const { characters } = JSON.parse(readFileSync(new URL('manifest.json', base)));
const full = process.env.BOOT_SWEEP === 'all';
const ids = full ? Object.keys(characters).filter(id =>
  /^(rifleman|engineer|sentry|mg|winter|trooper|sergeant|afrika)_v/.test(id) && id !== 'afrika_v05')
  : ['rifleman_v30', 'rifleman_v20', 'engineer_v05', 'sentry_v03', 'afrika_v09'];

test('field trousers tuck into both shafts without disturbing leather, weights, seams or winding', async () => {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(() => ({ name: 'geometry-only', loadTexture: () => Promise.resolve(null) }));
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), before = new Vector3(), after = new Vector3();
  function face(p, i, j, k, result) {
    a.fromBufferAttribute(p, i);
    result.crossVectors(b.fromBufferAttribute(p, j).sub(a), c.fromBufferAttribute(p, k).sub(a));
  }
  for (const id of ids) {
    const gltf = await loader.parseAsync(readGlbArrayBuffer(new URL(characters[id].glb, base)), '');
    const meshes = [0, 1, 2].map(l => gltf.scene.getObjectByName('LOD' + l).geometry);
    const original = meshes.map(g => g.clone());
    fitShafts({ gltf });
    for (const [l, g] of meshes.entries()) {
      const raw = original[l], tag = id + ' LOD' + l, index = g.index.array;
      const p = raw.attributes.position, q = g.attributes.position;
      assert.deepEqual(index, raw.index.array, tag);
      for (const attr of ['skinWeight', 'skinIndex', 'uv', '_mask'])
        assert.deepEqual(g.attributes[attr].array, raw.attributes[attr].array, tag);
      let moved = 0;
      for (let i = 0; i < p.count; ++i) {
        if (a.fromBufferAttribute(p, i).equals(b.fromBufferAttribute(q, i))) continue;
        moved++;
        assert.ok(raw.attributes._mask.getY(i) > .5 && a.y === b.y && a.y > (id.startsWith('afrika') ? .145 : .30) && a.y < .55, tag);
        assert.ok(Math.abs(c.fromBufferAttribute(g.attributes.normal, i).length() - 1) < .02, tag);
      }
      assert.ok(moved > 30, tag);
      for (let t = 0; t < index.length; t += 3) {
        const i = index[t], j = index[t+1], k = index[t+2];
        face(p, i, j, k, before);
        if (before.lengthSq() < 1e-18) continue;
        face(q, i, j, k, after);
        assert.ok(before.dot(after) > 0 && after.lengthSq() > .01 * before.lengthSq(), tag + ' face ' + t/3);
      }
    }
    const first = meshes.map(g => g.attributes.position.array.slice());
    fitShafts({ gltf });
    for (const [l, g] of meshes.entries()) assert.deepEqual(g.attributes.position.array, first[l]);
  }
});

// Inspect the skinned cuffs with a different segmentation from the fitter.
// A ray out from each hidden point must meet the boot wall on the same leg.
function pair(mesh, high = false) {
  const g = mesh.geometry, p = g.attributes.position, index = g.index.array, v = new Vector3();
  const roots = skinIslands(g), boxes = new Map();
  for (let i = 0; i < p.count; i++) {
    if (!boxes.has(roots[i])) boxes.set(roots[i], new Box3());
    boxes.get(roots[i]).expandByPoint(v.fromBufferAttribute(p, i));
  }
  const boots = [...boxes].filter(([, b]) => b.min.y < .01 && (high ? b.max.y > .4 && b.max.y < .51 : b.max.y > .17 && b.max.y < .46));
  const pants = [...boxes].find(([, b]) => b.min.y > (high ? .31 : .145) && b.min.y < (high ? .48 : .40) && b.max.y > .75)?.[0];
  assert.ok(pants !== undefined && boots.length === 2);
  const used = new Set(), points = new BufferAttribute(new Float32Array(3 * p.count), 3);
  const legs = boots.map(([key, b]) => {
    // Test the buried edge only. The riding opening has a raised
    // outside seam and a lower cut across the back of the knee.
    const cutoff = b.max.y - (high ? .016 : .025);
    const right = b.min.x < 0, side = right ? 'r' : 'l', hidden = [], faces = [];
    for (let i = 0; i < p.count; i++) {
      if (roots[i] === key || roots[i] === pants) {
        if (roots[i] === pants && (p.getX(i) < 0) === right && p.getY(i) < cutoff) {
          hidden.push(i);
          used.add(i);
        }
        if (roots[i] === key) {
          used.add(i);
          v.fromBufferAttribute(p, i).toArray(points.array, 3*i);
        }
      }
    }
    for (let t = 0; t < index.length; t += 3)
      if (roots[index[t]] === key) faces.push(index[t], index[t+1], index[t+2]);
    assert.ok(hidden.length >= 10 && faces.length, 'sampled rim ' + side + ' ' + hidden.length);
    return { side, hidden, tree: new MeshBVH(new BufferGeometry().setAttribute('position', points).setIndex(faces)) };
  });
  const foot = new Vector3(), axis = new Vector3(), ray = new Ray();
  return (h, tag) => {
    for (const i of used) mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld).toArray(points.array, 3*i);
    for (const { side, hidden, tree } of legs) {
      tree.refit();
      foot.setFromMatrixPosition(h.bones['foot_' + side].matrixWorld);
      axis.setFromMatrixPosition(h.bones['calf_' + side].matrixWorld).sub(foot).normalize();
      for (const i of hidden) {
        ray.origin.fromBufferAttribute(points, i);
        ray.direction.copy(ray.origin).sub(foot);
        ray.direction.addScaledVector(axis, -axis.dot(ray.direction)).normalize();
        assert.ok(tree.raycastFirst(ray, DoubleSide, .001, .15), tag + ' ' + side + ' exposed ' + i);
      }
    }
  };
}

test('M21 e67 and other field boots cover the cloth through a stride and deep knee bends', async () => {
  const clips = full ? ['idle', 'walk', 'run', 'crawl', 'prone_aim', 'kneel_shoot', 'get_up'] : ['idle', 'walk', 'crawl'];
  await eachCast(ids, async (actor, id) => {
    const h = await actor(id, 'm21', 'e67');
    for (const level of [0, 1, 2, 3]) {
      const name = 'LOD' + level % 3;
      h.setLOD(name);
      if (level === 3) showPortrait(h, id, true);
      const inspect = pair(h.parts[name]);
      for (const clip of clips) {
        const action = h.setAnim(clip, { fade: 0, loop: false, transition: false });
        action.paused = true;
        action.time = .38 * action.getClip().duration;
        h.update(1/60);
        h.object.updateMatrixWorld(true);
        inspect(h, [id,level,clip].join(' '));
      }
    }
  });
});

test('M11 tropical cuffs stay tucked while the left boot flexes under the shin', async () => {
  await eachCast(ids.filter(id => id.startsWith('afrika_')), async (actor, id) => {
    const h = await actor(id, 'm11');
    for (const level of [0, 1, 2, 3]) {
      const name = 'LOD' + level % 3;
      h.setLOD(name);
      if (level === 3) showPortrait(h, id, true);
      const inspect = pair(h.parts[name]);
      // Reproduce the held costume shot and sample the deepest flexion.
      for (const [clip, t] of [['crawl', .60], ['go_prone', .46], ['go_prone', .4775]]) {
        const action = h.setAnim(clip, { fade: 0, loop: false });
        action.paused = true;
        action.time = t * action.getClip().duration;
        for (let tick = 0; tick < 20; tick++) h.update(1/60);
        h.object.updateMatrixWorld(true);
        inspect(h, [id, level, clip, t].join(' '));
      }
    }
  });
});

const riders = ['general_schleper', 'spy_disguise', 'officer_v00', 'officer_v01',
  'officer_v02', 'officer_v03', 'officer_v04', 'officer_v05'];

test('riding shafts flex below the kneecap without twisting shut or moving the sole', async () => {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(() => ({ name: 'geometry-only', loadTexture: () => Promise.resolve(null) }));
  const load = async id => ({ gltf: await loader.parseAsync(readGlbArrayBuffer(new URL(characters[id].glb, base)), ''), info: { id } });
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), before = new Vector3(), after = new Vector3();
  function face(p, i, j, k, result) {
    a.fromBufferAttribute(p, i);
    result.crossVectors(b.fromBufferAttribute(p, j).sub(a), c.fromBufferAttribute(p, k).sub(a));
  }
  for (const id of riders) {
    const tpl = await load(id);
    // The disguise constructor fits the toe too. Isolate the shaft by
    // comparing it to the same already-fitted shoe.
    fitBoots(tpl);
    const meshes = [0, 1, 2].map(l => tpl.gltf.scene.getObjectByName('LOD' + l));
    const raw = meshes.map(m => m.geometry.clone());
    if (id === 'spy_disguise') {
      const h = createHumanoid(await load('spy'), {}, { disguise: tpl });
      h.setDisguise(true);
      assert.ok(h.parts['disguise:LOD0'].visible && !h.parts.LOD0.visible);
    } else fitShafts(tpl);
    for (const [l, m] of meshes.entries()) {
      const g = m.geometry, tag = id + ' LOD' + l, idx = g.index.array;
      const { position: p, skinWeight: w, skinIndex: j, normal: n, _mask: mask } = g.attributes;
      const q = raw[l].attributes.position;
      for (const attr of ['uv', '_mask']) assert.deepEqual(g.attributes[attr].array, raw[l].attributes[attr].array, tag);
      assert.deepEqual(idx, raw[l].index.array, tag);
      let boots = 0;
      for (let i = 0; i < p.count; ++i) {
        if (a.fromBufferAttribute(p, i).equals(b.fromBufferAttribute(q, i))) continue;
        assert.ok(b.y > .30 && b.y < .69 && Math.abs(c.fromBufferAttribute(n, i).length() - 1) < .02, tag);
        assert.ok(Math.abs(w.getX(i) + w.getY(i) - 1) < .001, tag);
        if (!mask.getX(i) && !mask.getY(i)) {
          assert.equal(m.skeleton.bones[j.getX(i)].name, 'calf_' + (a.x < 0 ? 'r' : 'l'), tag);
          assert.equal(w.getX(i), 1, tag);
          boots++;
        }
      }
      assert.ok(boots > 10, tag);
      for (let t = 0; t < idx.length; t += 3) {
        const i = idx[t], j = idx[t+1], k = idx[t+2];
        face(q, i, j, k, before);
        if (before.lengthSq() < 1e-18) continue;
        face(p, i, j, k, after);
        assert.ok(before.dot(after) > 0 && after.lengthSq() > .01 * before.lengthSq(), tag + ' face ' + t/3);
      }
      const first = p.array.slice();
      fitShafts(tpl);
      assert.deepEqual(p.array, first, tag);
    }
  }
});

test('riding boot hems stay inside through a steep knee bend at all body detail levels', async () => {
  await eachCast(full ? riders : riders.slice(0, 3), async (actor, id) => {
    const h = await actor(id);
    for (const level of [0, 1, 2, 3]) {
      const name = 'LOD' + level % 3;
      h.setLOD(name);
      if (level === 3) showPortrait(h, id, true);
      const inspect = pair(h.parts[name], true);
      for (const clip of ['idle', 'go_prone', 'kneel_shoot', 'get_up']) {
        const action = h.setAnim(clip, { fade: 0, loop: false, transition: false });
        action.paused = true;
        action.time = .4225 * action.getClip().duration;
        h.update(1/60);
        h.object.updateMatrixWorld(true);
        inspect(h, [id,level,clip].join(' '));
      }
    }
  });
});
