/** The setting determines the fence. Keep changes above ground visual only. */
import * as THREE from 'three';
import { PLATEAU_Y } from '../../src/missions/scripts/m08.js';
import { buildWall } from '../../src/art/dressing.js';
import { buildFenceKit } from '../../src/art/kit-props.js';
import { gameplayGeometry } from '../../src/engine/gameplay-geometry.js';
import { addSnowCover } from '../../src/art/terrain/snowfx.js';
import { buildWireLayer, buildWireRun, Parts } from '../../src/art/wire-obstacles.js';
import { getMission } from '../../src/missions/index.js';
import { edgeStructureRuns } from '../../src/world/edge-extend.js';
import { test, assert, near } from './lib.mjs';

test('stockades | rough-cut ends by log cabins, reinforced perimeters only at the camps', () => {
  for (const [mid,id] of [['m02','sw_wall'],['m02','camp_wall'],['m03','camp_wall'],['m20','pal_s2']]) {
    const def = getMission(mid).structures.find(s => s.id === id);
    const secured = id !== 'sw_wall';
    for (const pts of def.segments || [def.points]) {
      const wall = mid === 'm20' ? buildFenceKit(pts,def) : buildWall(pts,{...def, theater:'snow'});
      const inst = wall.getObjectByName('palisade');
      const { position, normal } = inst.geometry.attributes;
      const meshes = [];
      wall.traverse(o => { if (o.isMesh) meshes.push(o); });
      assert.ok(meshes.length <= 3, mid+' / '+id+' exceeded three draws');
      const contact = meshes.find(m => m.geometry.hasAttribute('fitting'));
      assert.equal(!!contact,secured);
      assert.equal(!!wall.userData.wireRun,secured);
      if (contact) {
        const geo = contact.geometry, mask = geo.attributes.fitting;
        assert.notEqual(gameplayGeometry(geo), geo);
        const index = geo.index.array;
        let covered = 0;
        for (let i=0; i<index.length; i+=3) {
          const iron = mask.getX(index[i]);
          assert.equal(iron,mask.getX(index[i+1]));
          assert.equal(iron,mask.getX(index[i+2]));
          covered += iron;
        }
        assert.ok(covered > 0 && 3*covered < index.length);
        const material = contact.material.clone();
        material.onBeforeCompile = contact.material.onBeforeCompile;
        addSnowCover(material);
        const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
        material.onBeforeCompile(shader);
        for (const term of ['strapBase, vMapUv','strapNormal, vNormalMapUv',
          'fittingArm.g','fittingArm.r','fittingArm.b','metalnessFactor *= 1.0 - scCov']) {
          assert.ok(shader.fragmentShader.includes(term), term);
        }
        material.dispose();
        const { type,points,def, coping } = wall.userData.wireRun;
        assert.equal(type,'coping_bracket');
        const parts = new Parts();
        const C = buildWireRun(type,points,def,{ parts,coping });
        assert.ok(C.brackets.length >= 2);
        assert.ok(parts.inst.get('angleThin').length >= 3*C.brackets.length);
        // M02's existing standing barrier is preserved. Added details
        // on the other two camps must never mark cells as occupied.
        assert.equal(parts.guards.length,mid === 'm02' ? 1 : 0);
      }
      let wide = 0;
      for (let i=0; i<position.count; ++i) {
        if (normal.getY(i) < .98) continue;
        assert.ok(Math.hypot(position.getX(i),position.getZ(i)) > .73);
        wide++;
      }
      assert.ok(wide >= 12, 'sawn end grain on every instance');
    }
  }
});

test('snow | every post has a rounded cap in the shared drift draw', () => {
  for (const id of ['camp_wall','sw_wall']) {
    const def = getMission('m02').structures.find(o => o.id === id);
    const wall = buildWall(def.segments[0],{ ...def, theater:'snow' });
    const snow = wall.getObjectByName('fence:drift');
    const posts = wall.getObjectByName('palisade');
    assert.equal(snow.userData.clip,false);
    const { position, normal } = snow.geometry.attributes;
    const point = new THREE.Vector3(), m = new THREE.Matrix4(), centre = new THREE.Vector3();
    for (let i=0; i<posts.count; i++) {
      posts.getMatrixAt(i,m);
      centre.set(0,1,0).applyMatrix4(m);
      const peak = 37*i+36;
      point.fromBufferAttribute(position,peak).sub(centre);
      assert.ok(Math.hypot(point.x,point.z) < .03 && point.y > .015 && point.y < .15);
      assert.ok(normal.getY(peak) > .95);
      m.invert();
      for (let j=peak-36; j<peak-24; j++) {
        point.fromBufferAttribute(position,j).applyMatrix4(m);
        assert.ok(point.y < 1 && Math.hypot(point.x,point.z) < .8);
      }
    }
  }
});

test('mesh | one concrete seat per outside pipe, none on the transformers or kennel', () => {
  const groundAt = (x,z) => 3.2 + .11*x - .025*z;
  const A = [[1,1],[10,1]], B = [[10,1],[10,7]];
  for (const housing of [{}, { variant:'square' }, { kennel:true }]) {
    const parts = new Parts();
    for (const points of [A,B]) {
      buildWireRun('chainlink',points,{ h:2.2, type:'fence', ...housing },{ parts,groundAt });
    }
    const mats = parts.inst.get('footing') || [];
    assert.equal(mats.length,housing.variant || housing.kennel ? 0 : 6);
    let joint = 0;
    for (const m of mats) {
      const [x,y,z] = new THREE.Vector3().setFromMatrixPosition(m).toArray();
      near(y,groundAt(x,z),.0001);
      near(m.elements[5],1);
      if (x === 10 && z === 1) joint++;
    }
    if (mats.length) assert.equal(joint,1);
  }
});

test('wire | coil, cut ends and projected shadow respect the gun shelf and the lower field in one batch', () => {
  const m = getMission('m08'), root = new THREE.Group();
  const def = m.structures.find(s => s.id === 'wire_gun');
  for (const s of [def,{ ...def, id:'field', points:[[54,48],[60,48]] }]) {
    const layer = new THREE.Group();
    layer.userData.wireRun = { points:s.points, type:'concertina', def:s };
    root.add(layer);
  }
  const h = buildWireLayer(root,{ missionId:m.id, theater:'desert' });
  try {
    const check = () => {
      const { position, aMat } = h.group.getObjectByName('wire:strands:desert').geometry.attributes;
      let low = 0, high = 0, seated = 0;
      for (let i=0; i<position.count; ++i) {
        const shelf = position.getZ(i) < 30;
        if (shelf) high++; else low++;
        const base = shelf ? PLATEAU_Y - .02 : 0;
        if (shelf && Math.abs(position.getY(i) - base - .0026) < 1e-5) seated++;
        near(aMat.getZ(i),base,.001);
        assert.ok(position.getY(i) >= base-.001 && position.getY(i) < base+2);
      }
      assert.ok(low>0 && high>0 && seated>0);
      const mat = h.group.getObjectByName('wire:shadow:desert').material;
      near(mat.userData.wire.uWireShelf.value.x,3.98,.0001);
    };
    check();
    h.gaps.set('wire_gun#0', [[2,3.5]]);
    h.rebuild();
    check();
  } finally { h.dispose(); }
});

test('wire | no elevated belts over the low scenery apron outside the M10 airfield', () => {
  const m = getMission('m10');
  const R = edgeStructureRuns(m.structures, ...m.size, 102);
  assert.ok(!R.some(r => r.def.id.startsWith('belt_rim')));
  const root = new THREE.Group();
  for (const def of m.structures.filter(s => s.id.startsWith('belt_rim'))) {
    const layer = new THREE.Group();
    layer.userData.wireRun = { points:def.points, type:'double_apron', def };
    root.add(layer);
  }
  const h = buildWireLayer(root,{ missionId:m.id, theater:'desert' });
  try {
    assert.equal(h.runs.length,2);
    const { aMat } = h.group.getObjectByName('wire:strands:desert').geometry.attributes;
    assert.ok(aMat.count>200);
    for(let i=0; i<aMat.count; ++i) near(aMat.getZ(i),4.98,.0001);
  } finally { h.dispose(); }
});
