import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { BufferGeometry, Matrix4, Vector3 } from 'three';
import { MeshBVH } from '../../vendor/three-mesh-bvh/index.module.js';
import { showPortrait } from '../../src/art/portrait.js';
import { unpackGrip } from '../../src/art/stock-seat.js';
import { eachCast } from './actor-fixture.mjs';
import { assert, test } from './lib.mjs';

// The first few frames use the freely skinned hand, before the stock
// closes onto the palm. Sample the curved mesh in millimetres to keep
// the thumb and palm triangles well above the BVH coplanarity epsilon.
test('No. 4 supporting thumb clears its web on the crawl stroke', async () => {
  await eachCast(['sniper'], async (actor,id) => {
    const h=await actor(id,'m11');
    const file=new URL('../../assets/characters/weapons/field-grip.bin',import.meta.url);
    h.rifleGrip=unpackGrip(new Uint8Array(gunzipSync(readFileSync(file))).buffer);
    h.setLOD('LOD0');
    showPortrait(h,id,true);
    const mesh=h.parts.LOD0, {attributes:a,index}=mesh.geometry;
    const points=a.position.clone(), selected=new Set();
    function patch(name) {
      const bone=mesh.skeleton.bones.findIndex(b=>b.name===name);
      const faces=[];
      const use=i=>a._mask.getX(i)>.5 && a.skinIndex.getX(i)===bone;
      for (let i=0;i<index.count;i+=3) {
        const x=index.getX(i), y=index.getX(i+1), z=index.getX(i+2);
        if (use(x)&&use(y)&&use(z)) {
          faces.push(x,y,z);
          selected.add(x).add(y).add(z);
        }
      }
      assert.ok(faces.length>60,name+' missing patch');
      return new BufferGeometry().setAttribute('position',points).setIndex(faces);
    }
    const palm=patch('hand_l'), thumb=patch('thumb_02_l');
    const aTree=new MeshBVH(palm), bTree=new MeshBVH(thumb);
    const p=new Vector3(), identity=new Matrix4();
    let seen=0;
    try {
      for (const [clip,ticks] of [['idle',83],['crawl',119],['prone_aim',10]]) {
        h.setAnim(clip,{loop:true,fade:clip==='idle' ? 0 : .2});
        for (let i=0;i<ticks;i++) {
          h.update(1/180);
          if (clip!=='prone_aim' || h.stockPhase<.08) continue;
          h.object.updateMatrixWorld(true);
          for (const j of selected) {
            mesh.getVertexPosition(j,p).multiplyScalar(1000);
            points.setXYZ(j,p.x,p.y,p.z);
          }
          aTree.refit();
          bTree.refit();
          const hit=aTree.bvhcast(bTree,identity,{intersectsTriangles:(a,b)=>a.intersectsTriangle(b)});
          assert.ok(!hit,'thumb entered palm at '+i);
          seen++;
        }
      }
      assert.equal(seen,3);
    } finally {
      palm.dispose();
      thumb.dispose();
    }
  });
});
