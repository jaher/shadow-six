import * as THREE from 'three';
import { assert, near, test } from './lib.mjs';
import { getMission } from '../../src/missions/index.js';
import { buildExtraProp } from '../../src/art/props-extra.js';
import { gameplayGeometry } from '../../src/engine/gameplay-geometry.js';

for (const [id,posts,sockets,measured] of [['m18',22,2,1848],['m20',17,4,1476]]) {
  test(id+' pen: one upright per corner, welded stays and the original geometry for play', () => {
    const p = getMission(id).structures.find(s => s.id === 'pen');
    const { object3d } = buildExtraProp('prison_pen',p,{ missionId:id });
    object3d.updateMatrixWorld(true);
    const unique = new Set(), clamps = [], materials = new Set();
    let tris = 0, stays = 0;
    object3d.traverse(m => {
      if (!m.isMesh) return;
      const g = m.geometry, ref = gameplayGeometry(g);
      assert.ok(ref.type === 'BoxGeometry' && ref !== g);
      tris += ref.index.count/3;
      materials.add(m.material);
      const k = new THREE.Vector3().setFromMatrixPosition(m.matrixWorld).toArray().map(n => n.toFixed(5)).join();
      if (g.name === 'pen:post') {
        assert.ok(!unique.has(k), 'two live posts overlap');
        unique.add(k);
      } else if (g.name === 'pen:socket') clamps.push(k);
      else if (g.name === 'pen:stay') {
        g.computeBoundingBox();
        near(g.boundingBox.min.y + m.position.y,.08);
        near(g.boundingBox.max.y + m.position.y,p.h-.05);
        stays++;
      }
      const { position, normal, uv } = g.attributes;
      for (let i=0; i<g.index.count; i+=3) {
        const ids = [i,i+1,i+2].map(t => g.index.getX(t));
        const [a,b,c] = ids.map(j => new THREE.Vector3().fromBufferAttribute(position,j));
        const n = b.sub(a).cross(c.sub(a)).normalize();
        for (const j of ids) assert.ok(n.dot(new THREE.Vector3().fromBufferAttribute(normal,j)) > 0);
        const [u,v,w] = ids.map(j => new THREE.Vector2().fromBufferAttribute(uv,j));
        assert.ok(Math.abs(v.sub(u).cross(w.sub(u))) > 1e-9);
      }
    });
    assert.equal(tris,measured);
    assert.equal(unique.size,posts);
    assert.equal(clamps.length,sockets);
    assert.ok(clamps.every(k => unique.has(k)));
    assert.ok(stays > 40);
    assert.equal(materials.size,1);
  });
}
