import * as THREE from 'three';
import { test, assert, near } from './lib.mjs';
import { nearer, tacticalBand, crowdLod, portraitRadius } from '../../src/art/detail-bands.js';
import { fitUniform } from '../../src/art/squad-uniform.js';
import { portraitReady, showPortrait } from '../../src/art/portrait.js';
import { peopleCurves } from '../../src/art/curved-mesh.js';
import { clearHeadCache } from '../../src/art/head-form.js';
import { eachCast, withActors } from './actor-fixture.mjs';

test('a rifle camera reuses a prepared target only with the matching face and curve budget', withActors(async actor => {
  const id='sentry_v07', h=await actor(id,'m04','e2');
  h.setLOD('LOD0');
  const source=h.parts.LOD0.geometry, before=peopleCurves.remaining;
  assert.equal(portraitReady(h,id),false);
  showPortrait(h,id,true);
  const fitted=h.parts.LOD0.geometry;
  showPortrait(h,id,false);
  assert.equal(peopleCurves.remaining,before);
  assert.equal(h.parts.LOD0.geometry,source);
  assert.equal(portraitReady(h,id),true);
  try {
    peopleCurves.remaining=0;
    assert.equal(portraitReady(h,id),false);
  } finally { peopleCurves.remaining=before; }
  showPortrait(h,id,true);
  assert.equal(h.parts.LOD0.geometry,fitted);
  showPortrait(h,id,false);
  clearHeadCache();
  assert.equal(portraitReady(h,id),false);
}));

test('cold passing targets retain the detailed gear, materials, face motion and native skinning until release', async () => {
  await eachCast(['sentry_v07','afrika_v04','sentry_v06'], async (actor,id)=>{
    const h=await actor(id), before=peopleCurves.remaining;
    h.setLOD('LOD0');
    const mesh=h.parts.LOD0, source=mesh.geometry, mat=mesh.material;
    const indices=source.index.array.slice(), vertices=source.attributes.position.array.slice();
    showPortrait(h,id,true,false,false,true);
    const quick=mesh.geometry, nearMat=mesh.material;
    assert.notEqual(quick,source);
    assert.notEqual(nearMat,mat);
    assert.equal(quick.index.count,source.index.count);
    assert.deepEqual(quick.attributes.skinIndex.array,source.attributes.skinIndex.array);
    assert.deepEqual(quick.attributes.skinWeight.array,source.attributes.skinWeight.array);
    assert.ok(quick.attributes.faceShift.array.some((v,i)=>i%4===3&&v>0),'working eyelids');
    assert.ok(quick.attributes.faceTurn.array.some((v,i)=>i%4===3&&v>0),'working jaw');
    assert.equal(peopleCurves.remaining,before);
    const cap=h.parts.headgear?.geometry, gun=h.portrait.held?.mesh;
    showPortrait(h,id,true,false,false,true);
    assert.equal(mesh.geometry,quick);
    // Lens handoff to an already near shoulder without leaving LOD0.
    showPortrait(h,id,true);
    assert.notEqual(mesh.geometry,quick);
    assert.ok(mesh.geometry.index.count>source.index.count);
    assert.equal(mesh.material,nearMat);
    assert.equal(h.parts.headgear?.geometry,cap);
    assert.equal(h.portrait.held?.mesh,gun);
    showPortrait(h,id,false);
    assert.equal(peopleCurves.remaining,before);
    assert.equal(mesh.geometry,source);
    assert.equal(mesh.material,mat);
    assert.deepEqual(source.index.array,indices);
    assert.deepEqual(source.attributes.position.array,vertices);
    clearHeadCache();
  });
});

test('tactical geometry, belts and idle cadence hold through reversals and follow multi-step jumps', () => {
  for (const [edge, low, high] of [[28,18,36],[40,36,40],[50,40,50],[60,50,64]]) {
    let band = tacticalBand(edge-5);
    assert.equal(band,low);
    band = tacticalBand(edge,band);
    for (let i = 0; i < 24; i++) {
      band = tacticalBand(edge + (i%2 ? -1 : 1),band);
      assert.equal(band,high);
    }
    assert.equal(tacticalBand(edge-6,band),low);
  }
  assert.equal(tacticalBand(80,18),64);
  assert.equal(tacticalBand(15,160),18);
});

test('building and vehicle thresholds retain either approach direction throughout the deadband', () => {
  for (const edge of [.4,.75,.8]) {
    for (const fine of [false,true]) {
      let state = nearer(edge*(fine ? 1.1 : .9),edge);
      for (let i = 0; i < 24; i++) {
        state = nearer(edge*(i%2 ? .96 : 1.04),edge,state);
        assert.equal(state,fine);
      }
      assert.equal(nearer(edge*(fine ? .94 : 1.06),edge,state),!fine);
    }
  }
});

test('Paris pedestrians use individual view depths and retain the tactical scale on entry', () => {
  const camera = new THREE.PerspectiveCamera(90,16/9,.1,2000);
  const position = new THREE.Vector3(0,0,-4);
  assert.equal(crowdLod(camera,position),'LOD0');
  position.z = -18;
  assert.equal(crowdLod(camera,position),'LOD1');
  position.x = 26;
  assert.equal(crowdLod(camera,position),'LOD1');
  position.z = -45;
  assert.equal(crowdLod(camera,position),'LOD2');
  const map = new THREE.OrthographicCamera(-16,16,9,-9,.1,2000);
  for (const [edge,coarse,fine] of [[22,'LOD2','LOD1'],[45,'LOD1','LOD0']]) {
    for (const factor of [.98,1.02]) {
      const span = 960 / (edge*factor);
      position.z = -span/2;
      map.zoom = 18/span;
      map.updateProjectionMatrix();
      for (const band of [coarse,fine]) {
        assert.equal(crowdLod(map,position,band),band);
        assert.equal(crowdLod(camera,position,band),band);
      }
    }
  }
});

test('one pack per wearer at either distance, same mount, reusable meshes and a bounded distant silhouette', () => {
  const material = new THREE.MeshStandardMaterial();
  function wearer() {
    const spine = new THREE.Bone();
    spine.name = 'spine_03';
    spine.position.set(.05,.44,-.017);
    spine.updateMatrixWorld();
    const g = new THREE.BoxGeometry();
    g.setAttribute('_mask',g.attributes.position);
    const mesh = new THREE.SkinnedMesh(g,material);
    mesh.bind(new THREE.Skeleton([spine]));
    const h = { parts:{ LOD0:mesh }, info:{ eyeL:[.033,-.15,1.88] }, bones:{ spine_03:spine } };
    fitUniform(h,'greenberet');
    return h;
  }
  const h = wearer(), other = wearer();
  const small = h.uniform.kit[0];
  assert.equal(small.geometry,other.uniform.kit[0].geometry);
  assert.ok(small.visible && small.geometry.index.count/3 < 2800);
  assert.equal(small.material.map,null);
  assert.ok(!small.geometry.attributes.tailoring);
  showPortrait(h,'greenberet',true);
  const full = h.portrait.kit[0];
  assert.equal(full.parent,small.parent);
  small.updateMatrix(); full.updateMatrix();
  assert.ok(full.matrix.equals(small.matrix));
  small.geometry.computeBoundingBox(); full.geometry.computeBoundingBox();
  for (const end of ['min','max']) for (const axis of ['x','y','z']) {
    near(small.geometry.boundingBox[end][axis],full.geometry.boundingBox[end][axis],.008);
  }
  for (let i=0; i<16; i++) for (const detail of [true,false]) {
    showPortrait(h,'greenberet',detail);
    assert.equal(small.visible,!detail);
    assert.equal(full.visible,detail);
    assert.equal(full.parent.children.length,2);
  }
  let disposals = 0;
  small.geometry.addEventListener('dispose',()=>disposals++);
  h.uniform.dispose();
  small.material.dispose(); // repeat cleanup must not release the other instance
  assert.equal(disposals,0);
  other.uniform.dispose();
  assert.equal(disposals,1);
  assert.equal(h.parts.LOD0.material,material);
  full.material.dispose();
  for (const layer of h.portrait.layers) layer.mat.dispose();
});

test('the cap keeps its crown height, follows the cloth ramp and restores its source mesh on release', () => {
  for (const [id,type] of [['greenberet','beret'],['sapper','mk3'],['driver_burns','camo_cap'],['spy','flat_cap']]) {
    const material = new THREE.MeshStandardMaterial();
    const head = new THREE.Bone();
    head.name = 'Head';
    const skeleton = new THREE.Skeleton([head]);
    const g = new THREE.BoxGeometry();
    g.setAttribute('_mask',g.attributes.position);
    const mesh = new THREE.SkinnedMesh(g,material), cap = new THREE.SkinnedMesh(g,material);
    mesh.bind(skeleton);
    cap.bind(skeleton);
    const h = { parts:{ LOD0:mesh, headgear:cap }, info:{ eyeL:[.033,-.15,1.69],headgear:{type} }, bones:{} };
    fitUniform(h,id);
    const low = cap.geometry, base = cap.material;
    assert.notEqual(low,g);
    showPortrait(h,id,true);
    const close = cap.geometry;
    assert.ok(close.index.count > low.index.count);
    low.computeBoundingBox();
    close.computeBoundingBox();
    for (const end of ['min','max']) for (const axis of ['x','y','z']) {
      near(low.boundingBox[end][axis],close.boundingBox[end][axis],.003);
    }
    const shader = { ...THREE.ShaderLib.standard, uniforms:{} };
    cap.material.onBeforeCompile(shader);
    assert.equal(shader.uniforms.capDetail,h.portrait.intensity);
    showPortrait(h,id,false);
    assert.equal(cap.material,base);
    assert.equal(cap.geometry,low);
    h.uniform.dispose();
    assert.equal(cap.material,material);
    assert.equal(cap.geometry,g);
    for (const layer of h.portrait.layers) layer.mat.dispose();
    close.dispose();
    g.dispose();
    material.dispose();
  }
});

test('M02 timed charge keeps two nearby portraits through the dip without promoting off-screen arrivals', () => {
  // First-person camera at rest and at maximum lean. The two neighbours
  // are over the Sapper's left shoulder. A third is too far from the lens.
  const eye = new THREE.PerspectiveCamera(2*Math.atan(.56)*180/Math.PI,16/9,.045,120);
  const frustum = new THREE.Frustum();
  const place = (pose) => {
    eye.position.fromArray(pose);
    eye.quaternion.fromArray(pose,3).normalize();
    eye.updateMatrixWorld();
    frustum.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(eye.projectionMatrix,eye.matrixWorldInverse));
  };
  const keeps = (x,previous,placing,passing=false) => frustum.intersectsSphere(new THREE.Sphere(
    new THREE.Vector3(x,.9,117),portraitRadius(previous,placing,passing)));
  place([20.8796,1.6992,116.8341,-.0546,.3081,.0177,.9496]);
  for (const x of [15,18]) assert.ok(keeps(x,18,false));
  place([21.1882,.7262,116.6788,-.4578,.4627,.3046,.6954]);
  for (const x of [15,18]) {
    assert.ok(keeps(x,160,true));
    assert.ok(!keeps(x,18,true));
    assert.ok(!keeps(x,160,true,true));
    assert.ok(!keeps(x,160,false));
  }
  assert.ok(!keeps(12,160,true));
});
