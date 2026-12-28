import * as THREE from 'three';
import { test, assert, near } from './lib.mjs';
import { buildE01Prop } from '../../src/art/e01-kit.js';
import { gameplayGeometry } from '../../src/engine/gameplay-geometry.js';
import { getMission } from '../../src/missions/index.js';
import { planHull } from '../../src/world/placement-visual.js';
import { minAreaRect } from '../../src/world/body-clearance.js';

test('E01 stacks fit the original collision and land both sides of each bridge case on battens', () => {
  const yards = getMission('e01').structures.filter(q => q.variant==='packing_cases');
  assert.equal(yards.length,3);
  for (const p of yards) {
    const cases = buildE01Prop(p);
    const {x,z,h,hl,hw} = minAreaRect(planHull(cases));
    const c = Math.cos(h), s = Math.sin(h);
    let top = 0;
    for (const m of cases.children) {
      const old = gameplayGeometry(m.geometry).attributes.position;
      for (let i=0; i<old.count; i++) top = Math.max(top,old.getY(i));
      const v = m.geometry.attributes.position;
      for (let i=0; i<v.count; i++) {
        const u=v.getX(i)-x, t=v.getZ(i)-z;
        assert.ok(Math.abs(u*c+t*s)<=hl && Math.abs(t*c-u*s)<=hw);
      }
    }
    const box = new THREE.Box3().setFromObject(cases,true);
    near(box.min.y,0);
    assert.equal(box.max.y,top);

    const ray = new THREE.Raycaster(undefined,undefined,0,.002);
    const touch = (x,z,sign) => {
      ray.ray.direction.set(0,sign,0);
      ray.ray.origin.set(x,.5-.001*sign,z);
      return ray.intersectObject(cases).some(q => Math.abs(q.point.y-.5)<1e-5);
    };
    const angle = h + (hl<hw ? Math.PI/2 : 0), a = Math.cos(angle), b = Math.sin(angle);
    const rows = p.w>2 ? 2 : 1;
    for (let j=0; j<rows; j++) {
      const k = j - .5*(rows-1);
      const u0 = k*2*Math.max(hl,hw)/(rows+1), v0 = k*2*Math.min(hl,hw)/rows;
      for (const sign of [-1,1]) for (const v of [v0-.13,v0+.13]) {
        const hit = [.14,.18,.22].some(offset => {
          const u = u0 + sign*offset;
          const xx = x+a*u-b*v, zz = z+b*u+a*v;
          return touch(xx,zz,1) && touch(xx,zz,-1);
        });
        assert.ok(hit,p.id);
      }
    }
  }
});
