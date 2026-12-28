// HEAD_POSE_SAMPLES=16 node tests/unit/run.mjs head-fit
// Exhaustive mode tests the weapons against both helmet resolutions on
// every armed enemy rig. CI samples the most conspicuous size outliers.
import { test, assert } from './lib.mjs';
import { Matrix4, ShaderLib, Vector3 } from 'three';
import { MeshBVH } from '../../vendor/three-mesh-bvh/index.module.js';
import { readFileSync } from 'node:fs';
import { eachCast } from './actor-fixture.mjs';
import { actor as load, measure } from '../../tools/characters/measure-heads.mjs';
import { fitVisors } from '../../src/art/visor-cap.js';

const samples=Number(process.env.HEAD_POSE_SAMPLES);
const worst=['rifleman_v19','mg_v04','trooper_v00','afrika_v11','afrika_v02','officer_v01','sentry_v03'];

test('the largest and smallest heads keep a plausible scale and one hat across the merged LODs', async () => {
  await eachCast(worst, async (actor, id) => {
    const h = await actor(id);
    assert.ok(h._hgMerged,id);
    const shader={...ShaderLib.standard,uniforms:{}};
    h.parts.LOD1.material.onBeforeCompile(shader);
    assert.match(shader.vertexShader,/vShell = _mask/);
    assert.match(shader.fragmentShader,/vShell\.rgb\*s6Paint/);
    const m=h.parts.LOD2;
    h.setLOD('LOD2');
    assert.ok(m.visible && !h.parts.headgear.visible);
    h.show('headgear',false);
    const start=m.geometry.attributes.position.count;
    h.show('headgear',true);
    const { _mask:mask, skinIndex:joint, skinWeight:weight }=m.geometry.attributes;
    assert.ok(mask.count>start);
    for (let i=0;i<mask.count;i++) {
      assert.equal(mask.getW(i),Number(i>=start),id);
      if (i<start) continue;
      assert.equal(weight.getX(i),1);
      assert.equal(m.skeleton.bones[joint.getX(i)],h.bones.Head);
    }
    h.setLOD('LOD0');
    if (h.info.headgear.extras.includes('goggles')) {
      const surface=h._rt.issued.detail().attributes.capFinish;
      assert.ok(surface.array.some(value=>value>0));
    }
    const row=measure(h,id);
    const heads=row[6], [l2,l1,l0,portrait]=row.slice(10,14);
    assert.ok(heads>=6.8 && heads<=8.1, id+' at '+heads+' heads');
    assert.equal(l2,l1);
    assert.equal(l1,l0);
    assert.ok(Math.abs(l1-portrait)<4,id+' LOD jump');
    assert.ok(portrait<=(id==='afrika_v11' ? 282 : 260));
  });
});

test('the farmhand keeps his flat-cap cut at tactical distance', async () => {
  const id='prisoner_farmhand';
  const row=measure(await load(id),id);
  assert.ok(Math.abs(row[10]-row[13])<4);
});

test('gun and helmet clear one another when the soldier lies down and sights along the barrel', async () => {
  const {characters}=JSON.parse(readFileSync(new URL('../../assets/characters/manifest.json',import.meta.url)));
  const all=Object.keys(characters).filter(id=>characters[id].runtime==='enemies');
  await eachCast(samples ? all : worst, async (actor, id) => {
    const h = await actor(id,'m03');
    if (!h.weapon) return;
    fitVisors(h,id);
    const cap=h.parts.headgear, head=h.bones.Head;
    const inv=cap.skeleton.boneInverses[cap.skeleton.bones.indexOf(head)];
    const helmets=[new MeshBVH(cap.geometry.clone())];
    const detail=h._rt.issued?.detail || h.visor?.detail;
    if (detail) helmets.push(new MeshBVH(detail()));
    const weapon=new MeshBVH(h.weapon.geometry.clone());
    const local=new Matrix4();
    const clips=['crawl','prone_aim','prone_shoot','prone_shoot_smg'];
    // The MP40 folds back by the helmet in the first eighth of the
    // rise. Neither prone aim nor the two ends of the drop catch it.
    if (!samples && h.weaponName==='mp40') clips.push('get_up','go_prone');
    if (samples) clips.push('idle','walk','crouch_idle','climb','aim','stab','reload','die',
      'get_up','binoculars','shoot','crawl_idle','run','go_prone');
    for (const name of clips) {
      const count=samples || (name==='get_up' || name==='go_prone' ? 24 : 6);
      const action=h.setAnim(name,{fade:0,loop:false});
      action.paused=true;
      // Measure each clip independently of the previous carry transition.
      h._ho=null;
      for (let i=0;i<count;i++) {
        action.time=action.getClip().duration*i/count;
        h.update(1/60);
        h.object.updateMatrixWorld(true);
        h.object.traverse(o=>{
          if (o.isBone || o.isMesh) assert.ok(o.matrixWorld.elements.every(Number.isFinite),id+' '+o.name);
        });
        if (!h.weapon.visible) continue;
        local.copy(head.matrixWorld).multiply(inv).multiply(cap.bindMatrix).invert().multiply(h.weapon.matrixWorld);
        for (const helmet of helmets) {
          const overlap=helmet.bvhcast(weapon,local,{ intersectsTriangles:(a,b)=>a.intersectsTriangle(b) });
          assert.ok(!overlap,id+' helmet hit in '+name+' at '+i+'/'+count);
        }
      }
    }
  });
});

// Detect the muzzle passing through the sleeve and the stock through
// pouches as the pelvis twists. Use a private copy of the index because
// the BVH builder reorders triangles. Refit as the wearer moves.
test('slung barrel, magazine and butt clear the actual clothing, webbing and moving legs', async () => {
  const {characters}=JSON.parse(readFileSync(new URL('../../assets/characters/manifest.json',import.meta.url)));
  const cases=['rifleman_v12','rifleman_v28','mg_v04','trooper_v00','sentry_v06'];
  const all=Object.keys(characters).filter(id=>characters[id].runtime==='enemies' &&
    ['kar98k','mg34','mp40'].includes(characters[id].weapon?.primary));
  const count=Number(process.env.SLING_POSE_SAMPLES);
  const phases=count ? Array.from({length:count},(_,i)=>i/count) : [0,.19,.41,.75];
  const point=new Vector3(), local=new Matrix4();
  await eachCast(count ? all : cases, async (actor, id) => {
    const h = await actor(id);
    const wearer=h.parts.LOD0;
    assert.notEqual(h.posture.idle,'idle_hands_back',id);
    const body=new MeshBVH(wearer.geometry.clone());
    const gun=new MeshBVH(h.weapon.geometry.clone());
    const pos=body.geometry.attributes.position;
    for (const clip of ['idle','walk','run','crouch_idle','climb','stab','binoculars']) {
      const action=h.setAnim(clip,{fade:0,loop:false});
      action.paused=true;
      for (const phase of phases) {
        action.time=phase*action.getClip().duration;
        h.update(1/60);
        h.object.updateMatrixWorld(true);
        assert.ok(h.weapon.visible);
        for (let i=0;i<pos.count;i++) {
          wearer.getVertexPosition(i,point);
          pos.setXYZ(i,point.x,point.y,point.z);
        }
        body.refit();
        local.copy(wearer.matrixWorld).invert().multiply(h.weapon.matrixWorld);
        const overlap=body.bvhcast(gun,local,{intersectsTriangles:(a,b)=>a.intersectsTriangle(b)});
        assert.ok(!overlap,id+' sling hit in '+clip+' at '+phase);
      }
    }
  });
});
