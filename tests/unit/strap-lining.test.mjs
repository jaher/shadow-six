import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { ExtendedTriangle } from '../../vendor/three-mesh-bvh/index.module.js';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { fitStraps } from '../../src/art/characters/strap-lining.js';
import { curvedMesh } from '../../src/art/curved-mesh.js';
import { test, assert } from './lib.mjs';

// Two inside triangles and their two corresponding exterior triangles,
// four faces later in the source. Test every triangle pair independently,
// including the subdivisions that interpolate across the hidden diagonal.
function clearance(g, face, scale) {
  const p=g.attributes.position, index=g.index.array;
  function piece(f) {
    return Array.from({ length:2*scale }, (_,j) => {
      const t=new ExtendedTriangle();
      t.points.forEach((v,k) => v.fromBufferAttribute(p,index[3*(scale*f+j)+k]));
      return t;
    });
  }
  const lining=piece(face), outside=piece(face+4);
  let gap=Infinity;
  for (const a of lining) for (const b of outside)
    gap=Math.min(gap,a.distanceToTriangle(b));
  return gap;
}

test('shoulder bindings keep the shell clear of the lining on ordinary and close uniforms', async () => {
  const load=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  load.register(() => ({ name:'geometry-only',loadTexture:()=>Promise.resolve(null) }));
  // M11 e_g1 during the front injection, and the folded Engineer strap above the breast.
  for (const [id,face] of [['afrika_v06',9941],['engineer_v01',9590]]) {
    const file=new URL('../../assets/characters/enemies/'+id+'.glb',import.meta.url);
    const gltf=await load.parseAsync(readGlbArrayBuffer(file),'');
    const mesh=gltf.scene.getObjectByName('LOD0'), g=mesh.geometry, old=g.clone();
    const tpl={ gltf,info:gltf.scene.userData.shadowSix };
    assert.equal(clearance(g,face,1),0,id+' control');
    fitStraps(tpl);
    assert.ok(clearance(g,face,1)>.002,id+' folded shell');
    const near=curvedMesh(g,.0045);
    assert.notEqual(near,g);
    assert.ok(clearance(near,face,4)>.002,id+' close lining');
    assert.equal(g.index.count,old.index.count);
    const start=3*(face+4);
    assert.deepEqual(g.index.array.slice(start,start+6),old.index.array.slice(start,start+6));
    for (const key of ['position','normal','uv','skinIndex','skinWeight','_mask'])
      assert.deepEqual(g.attributes[key].array,old.attributes[key].array,key);
    const corrected=g.index.array.slice();
    fitStraps(tpl);
    assert.deepEqual(g.index.array,corrected);
  }
});
