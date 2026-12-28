// The old decimator sometimes retained a lid or tie with no case below,
// and the cart's bed and spokes with no wheel rim. Inspect what the game
// loads, including the manifest URLs and the compressed triangle streams.
import { readFileSync } from 'node:fs';
import { test, assert } from './lib.mjs';
import { readGlb } from '../../tools/glb-io.mjs';
import { Doc, init } from '../../tools/art/glb-winding-core.mjs';

const url = rel => new URL('../../assets/models/'+rel,import.meta.url);
const groups = {
  'le-havre': {dock_cargo_a:[2], dock_cargo_b:[5], dock_cargo_c:[4], dock_cargo_d:[2], dock_cargo_e:[5,4], dock_cargo_f:[5,3]},
  'bab-el-qattara': {ammo_boxes_bq_a:[3,1], ammo_boxes_bq_b:[4,3], drum_dump_yellow_bq:[4]},
  maradah: {crate_stack_ms_d:[3], drum_stack_ms:[2]},
  masi: {handcart_wood:[3,1]},
};

function mesh(lod) {
  const glb = readGlb(url(lod.url)), doc = new Doc(glb);
  const node = doc.json.nodes.find(n => n.mesh===0);
  const parts = doc.json.meshes[0].primitives, vertices = [];
  const decals = doc.json.meshes.slice(1).flatMap(m=>m.primitives).reduce((n,p)=>n+doc.json.accessors[p.indices].count/3,0);
  for (const p of parts) {
    const pos = doc.accessor(p.attributes.POSITION), ind = doc.accessor(p.indices);
    const v = Array.from({length:pos.count},(_,i) => node.scale.map((s,j) => node.translation[j]+pos.get(i,j)*s));
    for (let i=0; i<ind.count; i++) vertices.push(v[ind.get(i,0)]);
  }
  return {vertices,decals,bytes:glb.length,draws:parts.length};
}

// Orthographic silhouettes sampled at tactical size. Same camera and scale
// for both levels, no back-face or lighting dependence.
function coverage(high,low,angle) {
  const u = Math.cos(angle), v = Math.sin(angle);
  const project = ([x,y,z]) => [u*x-v*z, y-.45*(v*x+u*z)];
  const radius = Math.max(...high.map(p => Math.max(...project(p).map(Math.abs))));
  const mask = new Uint8Array(48*48);
  for (const [which,vertices] of [high,low].entries()) {
    const pts = vertices.map(p => project(p).map(k => 23.5+k*23/radius));
    for (let i=0; i<pts.length; i+=3) {
      const [ax,ay]=pts[i], [bx,by]=pts[i+1], [cx,cy]=pts[i+2];
      for (let y=Math.ceil(Math.min(ay,by,cy)); y<=Math.max(ay,by,cy); y++) {
        for (let x=Math.ceil(Math.min(ax,bx,cx)); x<=Math.max(ax,bx,cx); x++) {
          const a = (bx-ax)*(y-ay)-(by-ay)*(x-ax);
          const b = (cx-bx)*(y-by)-(cy-by)*(x-bx);
          const c = (ax-cx)*(y-cy)-(ay-cy)*(x-cx);
          if (Math.min(a,b,c)>=0 || Math.max(a,b,c)<=0) mask[y*48+x] |= 1<<which;
        }
      }
    }
  }
  return mask.filter(t=>t===3).length / mask.filter(Boolean).length;
}

test('freight LODs keep their floor contact, shape and draw budget', async () => {
  await init();
  for (const [catalogue,models] of Object.entries(groups)) {
    const {assets} = JSON.parse(readFileSync(url('buildings/manifest-'+catalogue+'.json'),'utf8'));
    for (const [name,caps] of Object.entries(models)) {
      const {lods} = assets[name], high=mesh(lods[0]).vertices;
      for (const [i,limit] of caps.entries()) {
        const lod = lods[3-caps.length+i], {file}=lod;
        const {vertices,draws,bytes,decals} = mesh(lod);
        assert.equal(lod.bytes,bytes,file+' byte metadata');
        assert.equal(lod.tris,vertices.length/3 + decals,file+' triangle metadata');
        assert.ok(draws<=limit && vertices.length<high.length,file+' budget');
        assert.ok(vertices.some(p => Math.abs(p[1])<.001),file+' floor');
        if (name==='handcart_wood') {
          for (const side of [-1,1]) {
            const tyre = vertices.filter(([x,y,z]) => side*z>.56 && Math.abs(Math.hypot(x-.2,y-.45)-.45)<.001);
            assert.ok(tyre.some(q=>q[1]<.001) && tyre.some(q=>q[1]>.899),file+' rim contact');
          }
        }
        const score = [0,.48,Math.PI/2,2.4].reduce((s,a)=>s+coverage(high,vertices,a),0)/4;
        assert.ok(score>.835,file+' silhouette '+score.toFixed(3));
      }
    }
  }
});
