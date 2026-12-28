// HIP_STEPS=48 node tests/unit/run.mjs hip-bags
import { Box3, BufferGeometry, Line3, Matrix4, Vector3 } from 'three';
import { MeshBVH } from '../../vendor/three-mesh-bvh/index.module.js';
import { skinIslands } from '../../src/art/body-kit.js';
import { fitHipBag } from '../../src/art/characters/hip-bags.js';
import { showPortrait } from '../../src/art/portrait.js';
import { assert, test } from './lib.mjs';
import { eachCast } from './actor-fixture.mjs';

const quick = { idle:[.4], walk:[.36], run:[0,.45,.475], go_prone:[.6],
  crawl:[0,.2,.6], get_up:[.4], stand_up:[0,.25], die:[.56] };

// A belt touches its wearer and the flap overlaps the bag. Evaluate
// the exposed quarter of the actual skinned shell against the rest of
// the uniform. Check both web loops separately at their sewn ends.
function probe(mesh, expected) {
  const { geometry:g, skeleton:sk } = mesh, { position, skinIndex } = g.attributes;
  const joint = sk.bones.find(b => b.name === 'pelvis_case');
  assert.ok(joint);
  const roots = skinIslands(g), islands = new Map(), point = new Vector3();
  for (let i = 0; i < position.count; i++) {
    const root = roots[i];
    if (!islands.has(root)) islands.set(root,{ box:new Box3(), count:0 });
    const piece = islands.get(root), bone = sk.bones[skinIndex.getX(i)];
    if (bone === joint) piece.bag = true;
    if (bone.name === 'spine_01_loops') piece.loop = true;
    piece.box.expandByPoint(point.fromBufferAttribute(position,i));
    piece.count++;
  }
  const parts = [...islands.values()];
  const bag = parts.filter(p => p.bag && !p.loop), loops = parts.filter(p => p.loop);
  assert.equal(loops.length,2);
  if (expected) assert.equal(bag.reduce((n,p) => n+p.count,0),expected,'all case pieces moved together');
  const belt = parts.find(({box}) => box.min.y > 1 && box.max.y < 1.16 &&
    box.max.x - box.min.x > .31 && box.max.z - box.min.z > .19);
  assert.ok(belt);
  // BVH construction can sort indices. Share only a private array of skinned points.
  const points = position.clone(), triangles = { body:[], belt:[], case:[], near:[], far:[] };
  const indices = g.index.array;
  for (let i = 0; i < indices.length; i += 3) {
    const part = islands.get(roots[indices[i]]);
    const key = part.loop ? (part === loops[0] ? 'near' : 'far') : part.bag ? 'case' : 'body';
    const face = indices.subarray(i,i+3);
    triangles[key].push(...face);
    if (part === belt) triangles.belt.push(...face);
  }
  const trees = {};
  for (const [key,list] of Object.entries(triangles)) {
    trees[key] = new MeshBVH(new BufferGeometry().setAttribute('position',points).setIndex(list));
  }
  const identity = new Matrix4(), inverse = new Matrix4(), line = new Line3();
  const crosses = (a,b) => a.bvhcast(b,identity,{ intersectsTriangles:(p,q) => p.intersectsTriangle(q) });
  return label => {
    for (let i = 0; i < points.count; i++) {
      mesh.getVertexPosition(i,point).applyMatrix4(mesh.matrixWorld);
      points.setXYZ(i,point.x,point.y,point.z);
    }
    for (const tree of Object.values(trees)) tree.refit();
    inverse.copy(joint.matrixWorld).invert();
    for (const i of triangles.case) assert.ok(points.getY(i) >= 0, label+' below floor');
    const cut = trees.case.bvhcast(trees.body,identity,{ intersectsTriangles(p,q) {
      if (!p.intersectsTriangle(q,line,true)) return false;
      return Math.max(line.start.applyMatrix4(inverse).z,line.end.applyMatrix4(inverse).z) > .022;
    } });
    assert.ok(!cut,label+' clothing through case');
    for (const tab of [trees.near, trees.far]) {
      assert.ok(crosses(tab,trees.belt),label+' loose belt tab');
      assert.ok(crosses(tab,trees.case),label+' detached flap tab');
    }
  };
}

test('the satchel and both medical cases hang from the belt and clear the bent leg and floor', async () => {
  await eachCast(['sapper','driver','driver_burns'],async (actor,id) => {
    const h = await actor(id), steps = Number(process.env.HIP_STEPS);
    const counts = id === 'sapper' ? [300,153,64] : [240,141,54];
    for (const level of [0,1,2,3]) {
      const name = 'LOD'+(level%3);
      h.setLOD(name);
      if (level === 3) showPortrait(h,id,true);
      const check = probe(h.parts[name],counts[level]);
      for (const [clip,phases] of Object.entries(quick)) {
        const a = h.setAnim(clip,{fade:0,loop:false});
        a.paused = true;
        for (const t of steps ? Array.from({length:steps},(_,i)=>i/steps) : phases) {
          a.time = t*a.getClip().duration;
          h.update(1/60);
          h.object.updateMatrixWorld(true);
          check([id,level,clip,t].join(' '));
        }
      }
    }
  });
});

test('unmounting restores all three body meshes and the original skin palette', async () => {
  await eachCast(['driver','sapper'], async (actor,id) => {
    const h = await actor(id);
    h.uniform.dispose();
    h.uniform = null;
    const meshes = [h.parts.LOD0,h.parts.LOD1,h.parts.LOD2];
    const saved = meshes.map(m => ({
      geometry:m.geometry, bones:m.skeleton.bones, matrices:m.skeleton.boneMatrices,
      inverses:m.skeleton.boneInverses, indices:m.geometry.attributes.skinIndex.array.slice(),
    }));
    for (let repeat = 0; repeat < 2; repeat++) {
      const detach = fitHipBag(h,id);
      let released = 0;
      for (const [i,m] of meshes.entries()) {
        m.geometry.addEventListener('dispose', () => released++);
        assert.notEqual(m.geometry,saved[i].geometry);
        assert.equal(m.skeleton.bones.length,saved[i].bones.length+2);
        assert.deepEqual(saved[i].geometry.attributes.skinIndex.array,saved[i].indices);
      }
      const sk = meshes[0].skeleton;
      sk.computeBoneTexture();
      detach();
      assert.equal(released,3);
      assert.equal(sk.boneTexture,null);
      for (const [i,m] of meshes.entries()) {
        assert.equal(m.geometry,saved[i].geometry);
        assert.equal(m.skeleton.bones,saved[i].bones);
        assert.equal(m.skeleton.boneInverses,saved[i].inverses);
        assert.equal(m.skeleton.boneMatrices,saved[i].matrices);
      }
      assert.ok(!h.bones.pelvis.children.some(b => b.name === 'pelvis_case' || b.name === 'spine_01_loops'));
    }
  });
});
