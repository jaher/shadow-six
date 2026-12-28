// Check the finished gun too. The No.4 stock and the bolt housing have a
// different cross section from the original GLB used at tactical distance.
import { Matrix4 } from 'three';
import { MeshBVH } from '../../vendor/three-mesh-bvh/index.module.js';
import { assert, test } from './lib.mjs';
import { eachCast } from './actor-fixture.mjs';
import { showPortrait } from '../../src/art/portrait.js';

// Front of each quick-release pad in the haversack frame. A single close
// point against the buckle leaves a long rifle hanging in space above it.
function gap(mesh, h, gun, local) {
  const g = mesh.geometry.clone();
  const p = g.attributes.position, index = g.index.array, subset = [];
  const within = i => Math.abs(p.getY(i) - h) < .018 && p.getX(i) < -.033 && p.getZ(i) < -.2;
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i], b = index[i+1], c = index[i+2];
    if (within(a) && within(b) && within(c)) subset.push(a,b,c);
  }
  assert.ok(subset.length);
  g.setIndex(subset);
  const nearest = {};
  new MeshBVH(g).closestPointToGeometry(gun, local, nearest);
  return nearest.distance;
}

const hz = Number(process.env.MOUNT_HZ) || 30;
const changes = ['idle', 'aim', 'shoot', 'idle', 'reload', 'idle', 'crawl', 'prone_aim', 'get_up', 'idle'];
test('the two sling pads reach the stock at both distances and clear it through draw and return', async () => {
  await eachCast(['sniper','driver'], async (actor, id) => {
    const h = await actor(id);
    for (const close of [false,true]) {
      showPortrait(h,id,close);
      h.setAnim('idle',{fade:0});
      h.update(0);
      h.object.updateMatrixWorld(true);
      const pack = (close ? h.portrait : h.uniform).kit[0], w = h.weapon;
      const bag = new MeshBVH(pack.geometry.clone()), gun = w.geometry.clone();
      gun.boundsTree = new MeshBVH(gun);
      const local = new Matrix4().copy(pack.matrixWorld).invert().multiply(w.matrixWorld);
      const label = id + (close ? ' shoulder ' : ' tactical ');
      for (const seat of [-.002,.192]) {
        const distance = gap(pack, seat, gun, local);
        assert.ok(distance > 0 && distance < (id === 'sniper' ? .0055 : .014), label + seat + ' gap ' + distance);
      }
      for (const name of changes) {
        h.setAnim(name,{fade:.2});
        for (let k=0; k < hz*.8; ++k) {
          h.update(1/hz);
          h.object.updateMatrixWorld(true);
          if (!w.visible) continue;
          local.copy(pack.matrixWorld).invert().multiply(w.matrixWorld);
          const overlap = bag.bvhcast(gun.boundsTree,local,{intersectsTriangles:(a,b)=>a.intersectsTriangle(b)});
          assert.ok(!overlap, label + name + ' frame ' + k);
        }
      }
    }
  });
});
