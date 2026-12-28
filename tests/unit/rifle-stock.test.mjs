import { DoubleSide, Group, Ray, Vector3 } from 'three';
import { MeshBVH } from '../../vendor/three-mesh-bvh/index.module.js';
import { fitWeapon, releaseWeapons, sightRifle } from '../../src/art/field-arms.js';
import { test, assert } from './lib.mjs';

for (const kind of ['kar98k','no4_sniper','sight']) {
  test(kind+' has a continuous walnut wrist and open trigger bow', () => {
    const portrait={active:true}, weapon=new Group();
    weapon.name='weapon_'+kind;
    const sight=kind==='sight'?sightRifle():null;
    try {
      if (!sight) fitWeapon({portrait,weapon});
      const g=(sight||portrait.held.mesh).geometry;
      const gun=new MeshBVH(g,{indirect:true});
      const ray=new Ray(new Vector3(),new Vector3(0,-1,0));
      const wood=hit=>g.attributes.alloy.getX(hit.face.a)===1;
      // Pass the same small probe through the butt, comb and small.
      // Two crossing shells or an unjoined wrist give extra hits or none.
      for(const x of [-.0061,.0073]) {
        let last;
        for(let z=-334;z<=-35;z++) {
          ray.origin.set(x,.3,(z+.17)*.001);
          const hit=gun.raycast(ray,DoubleSide).filter(wood).sort((a,b)=>a.distance-b.distance);
          assert.equal(hit.length,2,'wood surfaces at '+z);
          const edge=hit.map(h=>h.point.y);
          if (last) for (let i=0;i<2;i++)
            assert.ok(Math.abs(last[i]-edge[i])<.0017,'step at '+z);
          last=edge;
        }
      }
      // The index needs a clear path through the guard on both sides.
      ray.direction.set(1,0,0);
      for(const y of [-.03,-.035]) {
        ray.origin.set(-.08,y,-.002);
        assert.equal(gun.raycastFirst(ray,DoubleSide),null,'sealed trigger aperture');
      }
    } finally {
      releaseWeapons(portrait);
      sight?.geometry.dispose();
      sight?.material.dispose();
    }
  });
}
