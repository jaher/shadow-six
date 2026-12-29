import { Vector3 } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { gameplayGeometry, setGameplayGeometry } from '../../src/engine/gameplay-geometry.js';
import { measureTop, planCells, planHull, lowSurfaces } from '../../src/world/placement-visual.js';
import { fitRailCylinders } from '../../src/art/rail-cylinder.js';
import { assert, test } from './lib.mjs';

const model = 'loco_br52_winter';
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
loader.register(() => ({name:'geometry-only',loadTexture:()=>Promise.resolve(null)}));

for (const lod of [0,2]) test('BR 52 LOD'+lod+' has closed round covers, smooth jackets and the original survey', async () => {
  const path = new URL('../../assets/models/vehicles/rail/'+model+(lod ? '_lod2' : '')+'.glb',import.meta.url);
  const {scene} = await loader.parseAsync(readGlbArrayBuffer(path),'');
  scene.updateMatrixWorld(true);
  const original = new Map();
  scene.traverse(m => { if (m.isMesh) original.set(m,m.geometry); });
  const body = [...original.keys()].find(m => m.geometry.attributes.position.count>2000);
  const g = body.geometry, paint = body.material, saved = g.attributes.position.array.slice();
  const authored = lod ? g.clone() : g;
  if (lod) setGameplayGeometry(g,authored); // preserve a prior winding correction
  const survey = () => [planCells(scene),planHull(scene),lowSurfaces(scene),
    measureTop(scene,1.25,3.75,0,1.45),measureTop(scene,-1.3,4.35,0,1.45)];
  const before = survey();
  assert.ok(before[3]>1);
  fitRailCylinders(scene,'loco_br52_dr',lod);
  assert.equal(body.geometry,g);
  fitRailCylinders(scene,model,lod);
  const drawn = body.geometry;
  assert.notEqual(drawn,g);
  assert.equal(body.material,paint);
  assert.deepEqual(survey(),before);
  assert.equal(gameplayGeometry(drawn),authored);
  assert.deepEqual(g.attributes.position.array,saved);
  fitRailCylinders(scene,model,lod);
  assert.equal(body.geometry,drawn);
  let count = 0;
  scene.traverse(m => {
    if (!m.isMesh) return;
    count++;
    if (m!==body) assert.equal(m.geometry,original.get(m));
  });
  assert.equal(count,original.size);
  for (const [key,a] of Object.entries(g.attributes)) {
    const b = drawn.attributes[key];
    assert.equal(a.itemSize,b.itemSize);
    assert.equal(a.normalized,b.normalized);
    assert.equal(a.array.constructor,b.array.constructor);
    assert.ok(b.array.every(Number.isFinite));
  }

  const {position,normal} = drawn.attributes, idx = drawn.index.array;
  const removed = lod ? 50 : 696, steps = lod ? 16 : 32;
  const start = g.index.count - 3*removed;
  assert.equal((idx.length-g.index.count)/3,lod ? 462 : 1608);
  // Weld positions across hard edges and texture seams. Every geometric
  // edge has exactly two incident faces with opposite winding.
  const edges = new Map(), covers = new Map();
  const point = i => new Vector3().fromBufferAttribute(position,i).applyMatrix4(body.matrixWorld);
  for (let i = start; i < idx.length; i += 3) {
    const corners = Array.from(idx.subarray(i,i+3));
    const [a,b,c] = corners.map(point);
    const face = b.sub(a).cross(c.sub(a)).normalize();
    const keys = [];
    for (const j of corners) {
      const p = point(j), n = new Vector3().fromBufferAttribute(normal,j).normalize();
      assert.ok(n.dot(face)>.95,'flat, degenerate or inverted triangle '+i/3);
      keys.push(new Vector3().fromBufferAttribute(position,j).toArray().join(','));
      const x = p.x-Math.sign(p.x)*1.08, y = p.y-.98, r = Math.hypot(x,y), z = p.z-3.75;
      assert.ok(r<.471 && Math.abs(z)<.681);
      if (Math.abs(Math.abs(z)-.68)<.001 && Math.abs(r-.22)<.001) {
        const id = Math.sign(p.x)+','+Math.sign(z);
        if (!covers.has(id)) covers.set(id,new Set());
        covers.get(id).add(keys.at(-1));
      }
      if (Math.abs(n.z)<.01) assert.ok((x*n.x+y*n.y)/r>.9999,'flat side normals');
    }
    for (let j = 0; j < 3; ++j) {
      const p = keys[j], q = keys[(j+1)%3];
      const edge = p<q ? p+'/'+q : q+'/'+p;
      const pair = edges.get(edge) || [0,0];
      pair[+(p<q)]++;
      edges.set(edge,pair);
    }
  }
  assert.equal(covers.size,4);
  for (const rim of covers.values()) assert.equal(rim.size,steps);
  for (const [edge,pair] of edges) assert.deepEqual(pair,[1,1],edge);
});
