// TROUSER_STEPS=20 node tests/unit/run.mjs trouser-fit
import { readFileSync } from 'node:fs';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { fitTrousers } from '../../src/art/characters/trouser-fit.js';
import { Box3, BufferAttribute, BufferGeometry, DoubleSide, Matrix4, Ray, Vector3 } from 'three';
import { MeshBVH } from '../../vendor/three-mesh-bvh/index.module.js';
import { skinIslands } from '../../src/art/body-kit.js';
import { showPortrait } from '../../src/art/portrait.js';
import { assert, test } from './lib.mjs';
import { eachCast } from './actor-fixture.mjs';

const wearers = ['sniper','sapper','marine','greenberet','driver','driver_burns'];

test('the underlayers keep their winding and material assignments on all eighteen meshes', async () => {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(() => ({ name: 'geometry-only', loadTexture: () => Promise.resolve(null) }));
  const base = new URL('../../assets/characters/',import.meta.url);
  const { characters } = JSON.parse(readFileSync(new URL('manifest.json',base),'utf8'));
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), old = new Vector3(), now = new Vector3();
  function face(p, i, j, k, normal) {
    a.fromBufferAttribute(p,i);
    normal.crossVectors(b.fromBufferAttribute(p,j).sub(a),c.fromBufferAttribute(p,k).sub(a));
  }

  for (const id of wearers) {
    const gltf = await loader.parseAsync(readGlbArrayBuffer(new URL(characters[id].glb,base)),'');
    const tpl = { gltf, info: gltf.scene.userData.shadowSix };
    const meshes = ['LOD0','LOD1','LOD2'].map(l => gltf.scene.getObjectByName(l).geometry);
    const sources = meshes.map(g => g.clone());
    fitTrousers(tpl);
    for (const [level,g] of meshes.entries()) {
      const tag = id + ' LOD' + level, raw = sources[level];
      const p = raw.attributes.position, q = g.attributes.position, mask = raw.attributes._mask;
      assert.equal(q.count,p.count);
      for (const name of ['skinWeight','skinIndex','uv'])
        assert.deepEqual(g.attributes[name].array,raw.attributes[name].array,tag);
      const idx = raw.index.array, out = g.index.array;
      const hidden = i => id === 'greenberet' && mask.getX(i) > .5 && p.getY(i) < .16;
      let kept = 0;
      for (let f = 0; f < idx.length; f += 3) {
        const i = idx[f], j = idx[f+1], k = idx[f+2];
        if (hidden(i) && hidden(j) && hidden(k)) continue;
        assert.ok(i === out[kept++] && j === out[kept++] && k === out[kept++],tag);
        face(p,i,j,k,old);
        if (old.lengthSq() <= 1e-18) continue;
        face(q,i,j,k,now);
        assert.ok(old.dot(now)>0 && now.lengthSq()>.01*old.lengthSq(),tag + ' face ' + f/3);
      }
      assert.equal(out.length,kept);
      assert.equal(idx.length-kept,id === 'greenberet' ? 48 : 0);
      const fitted = q.array.slice();
      fitTrousers(tpl);
      assert.deepEqual(q.array,fitted,tag + ' changed on the next spawn');
    }
  }
});

function probe(mesh, id) {
  const g = mesh.geometry, p = g.attributes.position, index = g.index.array;
  const roots = skinIslands(g), bounds = new Map(), v = new Vector3();
  for (let i = 0; i < p.count; i++) {
    const k = roots[i];
    if (!bounds.has(k)) bounds.set(k, new Box3());
    bounds.get(k).expandByPoint(v.fromBufferAttribute(p, i));
  }
  const pieces = [...bounds];
  const trousers = pieces.find(([,b]) => b.min.y > .15 && b.min.y < .20 && b.max.y > 1)?.[0];
  const gaiters = pieces.filter(([,b]) => b.min.y > .05 && b.min.y < .10 && b.max.y > .20 && b.max.y < .24);
  const boots = pieces.filter(([,b]) => b.min.y < .01 && b.max.y > .10 && b.max.y < .15);
  assert.ok(trousers != null && gaiters.length === 2 && boots.length === 2);
  // Use welded components as an independent check on the template
  // index runs. No seam detail may bleed onto the gaiters or boots.
  const mask = g.attributes._mask;
  for (let i = 0; i < p.count; ++i) {
    const z = mask.getZ(i);
    if (roots[i] === trousers) assert.ok(Math.abs(z-.5) < .01);
    else if (gaiters.some(([key]) => key === roots[i])) assert.equal(z,0);
  }
  const long = id === 'sniper' || id === 'sapper';
  const coat = pieces.find(([,b]) => b.min.y > .7 && b.min.y < .84 && b.max.y > 1.4)?.[0];
  if (long) assert.ok(coat != null);
  if (id === 'sniper') {
    for (let i = 0; i < p.count; ++i) {
      if (roots[i] === coat) assert.equal(mask.getZ(i),1);
      else if (mask.getY(i) > .5) assert.ok(mask.getZ(i)<.8);
    }
  }

  const used = new Set(), pos = new BufferAttribute(new Float32Array(3 * p.count), 3);
  const tree = accept => {
    const list = [];
    for (let i = 0; i < index.length; i += 3) {
      const a = index[i], b = index[i + 1], c = index[i + 2];
      if (!accept(roots[a], a, b, c)) continue;
      list.push(a, b, c);
      for (const k of [a, b, c]) {
        v.fromBufferAttribute(p, k).toArray(pos.array, 3 * k);
        used.add(k);
      }
    }
    assert.ok(list.length);
    return new MeshBVH(new BufferGeometry().setAttribute('position', pos).setIndex(list));
  };
  // Check the posterior of the smock itself, clear of the side vent.
  // A thigh folded against the chest is a different contact pair.
  const rear = (a,b,c) => Math.min(p.getY(a),p.getY(b),p.getY(c)) > .90 &&
    Math.max(p.getY(a),p.getY(b),p.getY(c)) < 1.18 && Math.max(p.getZ(a),p.getZ(b),p.getZ(c)) < .04;
  const seat = long && tree((k,a,b,c) => k === coat && rear(a,b,c));
  const lining = long && tree((k,a,b,c) => k === trousers && rear(a,b,c));
  const legs = gaiters.map(([key,b]) => {
    const side = b.min.x < 0 ? 'r' : 'l', right = side === 'r';
    const boot = boots.find(([,shoe]) => (shoe.min.x < 0) === right)[0];
    const cuff = tree(k => k === key), ends = [], skin = [];
    for (let i = 0; i < p.count; i++) {
      if ((p.getX(i) < 0) !== right) continue;
      if (id === 'greenberet' && p.getY(i) < .20 && g.attributes._mask.getX(i) > .5) skin.push(i);
      if ((roots[i] === trousers && p.getY(i) < .19) ||
          (id === 'sniper' && roots[i] === boot && p.getY(i) > .118)) ends.push(i);
    }
    assert.ok(ends.length > 5);
    if (id === 'greenberet') {
      assert.equal(skin.length, right ? 0 : 18);
      assert.ok(skin.every(i => !index.includes(i)), 'ankle skin still drawn');
    }
    const shell = skin.length && tree(k => k === key || k === boot);
    return { side, ends, cuff, skin, shell };
  });
  const identity = new Matrix4(), axis = new Vector3(), foot = new Vector3(), ray = new Ray();
  return (h, label) => {
    for (const i of used) mesh.getVertexPosition(i,v).applyMatrix4(mesh.matrixWorld).toArray(pos.array,3*i);
    if (long) {
      seat.refit();
      lining.refit();
      assert.ok(!seat.intersectsGeometry(lining.geometry, identity), label + ' seat');
    }
    // At each hidden edge, project outwards from the shin. The outer
    // face must cover both ends, even as the ankle flexes in the crawl.
    for (const { side, ends, cuff, skin, shell } of legs) {
      // The two discarded ankle patches are still present in the
      // vertex data. Sight through their centre from the M02 shoulder
      // camera and require leather or gaiter at the opening.
      if (shell) {
        shell.refit();
        ray.origin.set(2.321,1.576,-2.700);
        ray.direction.set(0,0,0);
        for (const i of skin) ray.direction.add(mesh.getVertexPosition(i,v).applyMatrix4(mesh.matrixWorld));
        ray.direction.multiplyScalar(1/skin.length).sub(ray.origin);
        const depth = ray.direction.length();
        ray.direction.normalize();
        assert.ok(shell.raycastFirst(ray,DoubleSide,0,depth+.065), label + ' open shoe');
      }
      cuff.refit();
      foot.setFromMatrixPosition(h.bones['foot_' + side].matrixWorld);
      axis.setFromMatrixPosition(h.bones['calf_' + side].matrixWorld).sub(foot).normalize();
      for (const i of ends) {
        mesh.getVertexPosition(i,ray.origin).applyMatrix4(mesh.matrixWorld);
        ray.direction.copy(ray.origin).sub(foot);
        ray.direction.addScaledVector(axis,-ray.direction.dot(axis)).normalize();
        assert.ok(cuff.raycastFirst(ray,DoubleSide,0,.1), label + ' open gaiter ' + i);
      }
    }
  };
}

test('the long uniforms cover the seat and the gaiters keep their overlap through the stride', async () => {
  const steps = Number(process.env.TROUSER_STEPS);
  const poses = {idle:[.1], run:[0,.375], go_prone:[.375,.6], crawl:[.6], crawl_knife:[.2], stab:[.4],
    kneel_shoot:[.8], prone_aim:[.4], get_up:[.6]};
  await eachCast(wearers, async (actor,id) => {
    const h = await actor(id);
    for (const level of [0,1,2,3]) {
      const name = 'LOD' + (level % 3);
      h.setLOD(name);
      if (level === 3) showPortrait(h,id,true);
      const check = probe(h.parts[name],id);
      for (const [clip,phases] of Object.entries(poses)) {
        const a = h.setAnim(clip,{fade:0,loop:false,transition:false});
        a.paused = true;
        for (const t of steps ? Array.from({length:steps},(_,i) => i/steps) : phases) {
          a.time = t * a.getClip().duration;
          h.update(1/60);
          h.object.updateMatrixWorld(true);
          check(h,[id,level,clip,t].join(' '));
        }
      }
    }
  });
});
