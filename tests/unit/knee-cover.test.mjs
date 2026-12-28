import { assert, test } from './lib.mjs';
import { MeshStandardMaterial, Quaternion, ShaderLib, Vector3 } from 'three';
import { eachCast } from './actor-fixture.mjs';
import { showPortrait } from '../../src/art/portrait.js';
import { fitGrip } from '../../src/art/field-grip.js';

test('M16 low cover transfers the unslung No. 4 through a knee and back to crawl', async () => {
  await eachCast(['sniper'], async (actor,id) => {
    const h=await actor(id,'m16');
    h.object.position.set(36.5,0,136.2);
    h.object.rotation.y=Math.PI+17.021*Math.PI/180;
    h.setLOD('LOD0');
    h.setAnim('crawl_idle',{fade:0,transition:false});
    for (let i=0;i<38;i++) h.update(1/60);
    showPortrait(h,id,true);
    const mat=new MeshStandardMaterial();
    const shader={uniforms:{},vertexShader:ShaderLib.standard.vertexShader};
    fitGrip(mat,h.parts.LOD0,h,id)(shader);
    const {gripWeight}=shader.uniforms;
    const now=new Quaternion(), last=new Quaternion(), head=new Vector3();
    const check=()=> {
      h.object.updateMatrixWorld(true);
      h.weapon.getWorldQuaternion(now);
      h.bones.Head.getWorldPosition(head);
    };
    check();
    const prior=head.clone(), point=new Vector3();
    try {
      // The action may choose prone aim before its target is recorded.
      h.setAnim('prone_aim',{loop:true,fade:.16});
      for (const [name,fade,steps] of [['kneel_shoot',.46,35],['kneel_shoot',.46,6],['crawl_idle',.42,42]]) {
        let lastHeight=h.weapon.getWorldPosition(point).y;
        h.setAnim(name,{fade,transition:false,loop:true,restart:false});
        h.aimPitch=name==='kneel_shoot' ? -1 : 0;
        for (let i=0;i<steps;i++) {
          last.copy(now);
          h.update(1/60);
          check();
          mat.onBeforeRender();
          const {x,y}=gripWeight.value, label=name+' '+i;
          assert.ok(Math.max(x,y)>.45,label+' open palms');
          assert.ok(now.angleTo(last)<.24,label+' reversal');
          assert.ok(head.distanceTo(prior)<.09,label+' head step');
          if (name==='crawl_idle') {
            const height=h.weapon.getWorldPosition(point).y;
            assert.ok(height<lastHeight+.004,label+' rising receiver after release');
            lastHeight=height;
          }
          prior.copy(head);
        }
      }
    } finally { mat.dispose(); }
  });
});
