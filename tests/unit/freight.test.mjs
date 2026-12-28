import * as THREE from 'three';
import { test, assert } from './lib.mjs';
import { gameplayGeometry } from '../../src/engine/gameplay-geometry.js';
import { getMission } from '../../src/missions/index.js';
import { buildCrates } from '../../src/art/dressing.js';
import { caseLayout } from '../../src/art/freight-cases.js';
import { buildExplosiveDrum, buildDrumCluster } from '../../src/art/kit-props.js';
import { buildFuelDrumStack } from '../../src/art/fuel-drums.js';

test('freight: grounded low stack and a level bridge over unequal cases', () => {
  const boxes = [
    {x:-.572,z:0,rot:.15,s:1.13}, {x:.572,z:.09,rot:-.16,s:.95}, {x:.572,z:-.1,rot:.17,s:1.09},
  ];
  const low = caseLayout(boxes);
  const span = q => (q.w*Math.abs(Math.sin(q.rot)) + q.d*Math.cos(q.rot))/2;
  assert.ok(low[1].z+span(low[1]) < low[2].z-span(low[2]));
  const high = caseLayout([...boxes.slice(0,2), {x:0,z:0,s:1.09,rot:0,top:true,deck:.88}]);
  assert.equal(high[0].h,high[2].y);
  assert.equal(high[1].h,high[2].y);
  const piece = buildCrates({w:2,d:2,h:1.2,id:'crates_stair'});
  assert.equal(piece.children.length,1);
  const drawn = piece.children[0].geometry;
  assert.ok(drawn.index && drawn.attributes.color.normalized);
  const measured = gameplayGeometry(drawn);
  assert.equal(measured.attributes.position.count,3*12*3);
  assert.equal(measured.index,null);
  const scripted = buildCrates({variant:'paris_custom'});
  const original = scripted.children[0].geometry;
  assert.equal(gameplayGeometry(original),original);
});

test('freight: carryable drum lots vary the fittings and wear, reuse their geometry and keep one measurement', () => {
  const lots = new Set();
  for (let seed = 0; seed < 18; seed++) {
    const d = buildExplosiveDrum('fuel_explosive', seed).children[0];
    lots.add(d.geometry);
    assert.equal(d.rotation.y, .6);
    const g = [...lots][0];
    assert.deepEqual(gameplayGeometry(d.geometry).attributes.position.array, gameplayGeometry(g).attributes.position.array);
    if (seed % 6) {
      assert.notEqual(d.geometry.attributes.uv.getX(0), g.attributes.uv.getX(0));
      assert.notDeepEqual(d.geometry.attributes.position.array, g.attributes.position.array);
    }
  }
  assert.equal(lots.size, 6);
});

test('freight: a shared carryable drum has curved shoulders and a continuous two-turn seam', () => {
  const mesh = buildExplosiveDrum('fuel_explosive').children[0];
  const g = mesh.geometry;
  assert.equal(g,buildExplosiveDrum('fuel_explosive').children[0].geometry);
  assert.equal(gameplayGeometry(g).attributes.position.count,992*3);
  const {position:p,normal:n,uv} = g.attributes;
  const seam = [];
  for (let i=0; i<p.count; i++) {
    if (Math.abs(p.getY(i)-.237)>.0001) continue;
    const radial = (n.getX(i)*p.getX(i) + n.getZ(i)*p.getZ(i)) / Math.hypot(p.getX(i),p.getZ(i));
    assert.ok(radial>.99);
    if (Math.abs(p.getX(i))<1e-5 && p.getZ(i)>0) seam.push(uv.getX(i));
  }
  assert.deepEqual(seam,[0,2]);
  // The tie wraps across the tops and down the outside. It must leave
  // the two interiors clear, even in the centre of M08's rack.
  const rack = buildExplosiveDrum('barrel_rack');
  const tie = rack.children.find(o=>gameplayGeometry(o.geometry).attributes.position.count===36);
  const a = tie.geometry.attributes.position;
  for (let i=2; i<a.count; i+=2) for (const z of [-.32,.32]) {
    const y0 = a.getY(i-2)-1.327, z0 = a.getZ(i-2)-z, dy = a.getY(i)-a.getY(i-2), dz = a.getZ(i)-a.getZ(i-2);
    const t = Math.max(0, Math.min(1, -(y0*dy+z0*dz)/(dy*dy+dz*dz)));
    assert.ok(Math.hypot(y0+t*dy,z0+t*dz)>.282);
  }
});

test('freight: M08 drum rows and rolling hoops bear directly on timber', () => {
  const src = getMission('m08').structures.find(s=>s.id==='drums_w1');
  const g = buildFuelDrumStack({...src,tiers:2,red:false});
  const wood = g.children.at(-1);
  const ray = new THREE.Raycaster(new THREE.Vector3(),new THREE.Vector3(0,-1,0),0,.002);
  const touches = new Set();
  for (const drum of g.children.slice(0,-1)) {
    const p = drum.geometry.attributes.position;
    for (let i=0; i<p.count; i++) {
      const x=p.getX(i), y=p.getY(i), z=p.getZ(i);
      if (![.073,1.003,1.923].some(h=>Math.abs(y-h)<1e-5)) continue;
      // 10 x 11 rack, with only the exposed perimeter and selected
      // interior drums below. Horizontal drums stand on the new crossbars.
      const key = y>1.9 ? 'loose:'+x.toFixed(2)
        : [Math.round((x+2.855)/.63), Math.round((z+3.384)/(7.4/11)), Math.round(y)].join('/');
      if (touches.has(key)) continue;
      ray.ray.origin.set(x,y+.001,z);
      if (ray.intersectObject(wood,false).length) touches.add(key);
    }
  }
  assert.equal(touches.size,151);
});


test('freight: body solids keep the explicit top of every prop class', () => {
  const props = [
    buildDrumCluster({id:'drums_corr', variant:'inert_stack'}),
    buildCrates({id:'crates_c1', variant:'crates_big', w:2.5, d:2.5, h:2}),
    buildFuelDrumStack({id:'drums_camp', w:3, d:1.4}),
    buildFuelDrumStack({id:'yard_drums', w:1.8, d:1.2}),
  ];
  for (const group of props) {
    let top = -Infinity;
    for (const mesh of group.children) {
      const prior = gameplayGeometry(mesh.geometry);
      prior.computeBoundingBox();
      top = Math.max(top, prior.boundingBox.max.y);
    }
    assert.equal(new THREE.Box3().setFromObject(group).max.y, top, group.name);
  }
});
