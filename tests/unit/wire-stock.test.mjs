import * as THREE from 'three';
import { test, assert, near } from './lib.mjs';
import { buildWireLayer, buildWireRun, panelGeometry, Parts } from '../../src/art/wire-obstacles.js';
import { rolledSections } from '../../src/art/wire-stock.js';

test('wire stock: bracket touches the strand and every rolled face has a valid winding, normal and UV', () => {
  const sections = rolledSections();
  const probe = new THREE.Raycaster(new THREE.Vector3(0,.5,1), new THREE.Vector3(0,0,-1));
  const plate = new THREE.Mesh(sections.angle);
  near(probe.intersectObject(plate)[0].point.z,.06);
  assert.equal(sections.angle, sections.angleThin);
  for (const g of new Set(Object.values(sections))) {
    const { position, uv, normal } = g.attributes;
    for (let i=0; i<g.index.count; i+=3) {
      const ids = [i,i+1,i+2].map(k => g.index.getX(k));
      const [a,b,c] = ids.map(k => new THREE.Vector3().fromBufferAttribute(position,k));
      const n = b.sub(a).cross(c.sub(a)).normalize();
      for (const k of ids) assert.ok(n.dot(new THREE.Vector3().fromBufferAttribute(normal,k)) > .69);
      const [u,v,w] = ids.map(k => new THREE.Vector2().fromBufferAttribute(uv,k));
      assert.ok(Math.abs(v.sub(u).cross(w.sub(u))) > 1e-8);
    }
    g.dispose();
  }
  plate.material.dispose();
});

test('wire stock: each span and snipped panel share the run UV origin, sockets stay level on a raised grade', () => {
  const parts = new Parts();
  buildWireRun('chainlink', [[0,0],[10,0]], { type:'fence', h:2.5, electric:true },
    { parts, groundAt:x=>4+.12*x, runKey:'s' });
  let count = 0;
  for (const m of parts.inst.get('insulator')) {
    const a = new THREE.Vector3().applyMatrix4(m), b = new THREE.Vector3(0,1,0).applyMatrix4(m);
    if (Math.hypot(a.x-b.x,a.z-b.z) < .08) continue;
    near(a.y,b.y); near(a.distanceTo(b),.10);
    count++;
  }
  assert.equal(count,16);
  const g = panelGeometry(parts.panels, new Map([['s',[[3.2,4.8]]]]));
  const { position, uv } = g.attributes;
  for (let i=0; i<position.count; i++) near(uv.getX(i)*.11, position.getX(i),1e-5);
  g.dispose();
});

test('wire stock: timber and iron stay distinct and clipping gaps preserve the shared weave', () => {
  const root = new THREE.Group();
  for (const [z,type] of [[0,'chainlink'],[3,'knife_rest'],[6,'hedgehog_belt']]) {
    const g = new THREE.Group();
    g.userData.wireRun = { type, points:[[0,z],[8,z]], def:{ id:type, type:'fence', h:2.2 } };
    root.add(g);
  }
  const h = buildWireLayer(root,{ theater:'snow' });
  try {
    const mat = key => h.group.getObjectByName('wire:'+key).material;
    assert.ok(mat('ibeam').metalness > .5);
    assert.equal(mat('beam').metalness,0);
    const { map, normalMap } = mat('chainlink');
    assert.equal(map.colorSpace, THREE.SRGBColorSpace);
    assert.equal(normalMap.colorSpace, THREE.NoColorSpace);
    assert.ok(normalMap.generateMipmaps && normalMap.anisotropy >= 4);
    h.gaps.set('chainlink#0', [[3,4]]); h.rebuild();
    assert.equal(mat('chainlink').map,map);
    assert.equal(mat('chainlink').normalMap,normalMap);
  } finally { h.dispose(); }
});
