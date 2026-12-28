
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { MeshStandardMaterial, ShaderLib } from 'three';
import { fitGrip } from '../../src/art/field-grip.js';
import { showPortrait } from '../../src/art/portrait.js';
import { unpackGrip } from '../../src/art/stock-seat.js';
import { eachCast } from './actor-fixture.mjs';
import { assert, test } from './lib.mjs';

test('Sniper keeps a seated hand through the turn from carry to trigger and back', async()=>{
  await eachCast(['sniper'],async (actor,id)=>{
    const h=await actor(id,'m11');
    const file=new URL('../../assets/characters/weapons/field-grip.bin',import.meta.url);
    h.rifleGrip=unpackGrip(new Uint8Array(gunzipSync(readFileSync(file))).buffer);
    h.setLOD('LOD0');
    showPortrait(h,id,true);
    const mat=new MeshStandardMaterial();
    const shader={...ShaderLib.standard,uniforms:{}};
    try {
      fitGrip(mat,h.parts.LOD0,h,id)(shader);
      const U=shader.uniforms;
      // At 60 Hz a frame can land on either side of the pass. Include
      // the instant both palms close on the wood between those frames.
      const hz=180;
      let received=0, returned=0;
      for(const [clip,fade,frames] of [
        ['idle',0,20], ['kneel_shoot',.36,32], ['idle',.32,28],
        ['go_prone',.28,54], ['prone_aim',.28,38], ['prone_shoot',.06,12], ['get_up',.25,54],
      ]) {
        h.setAnim(clip,{fade,loop:!['go_prone','get_up'].includes(clip)});
        h.aimPitch=clip==='kneel_shoot'?22:0;
        for(let i=0;i<frames*hz/60;i++) {
          h.update(1/hz);
          h.object.updateMatrixWorld(true);
          if (!(h.stockPhase>.28 && h.stockPhase<.73)) continue;
          mat.onBeforeRender();
          const p=h.stockPhase;
          const {x,y}=U.gripWeight.value;
          const [dr,dl]=U.target.value.map((t,j)=>t.distanceTo(U.pivot.value[j]));
          const label=clip+' '+i;
          // A high grip weight alone can hide an airborne weapon if
          // the shader has already opened the carrying hand underneath.
          const lift=U.seatArc.value[0].length();
          const supported=x>.94 && dr<.025 && lift<.025 || y>.45 && dl<.09;
          assert.ok(supported,label+' no palm supporting the rifle');
          if (p>.43 && p<.49) {
            assert.ok(Math.abs(h.handShift)<.06,label+' carrying fingers reached the other palm');
            if (clip==='prone_aim') received++;
            if (clip==='get_up') returned++;
          }
          if (p>.61 && p<.66) {
            assert.ok(lift>.11 && y>.8,label+' wrist under the other hand');
          }
        }
      }
      assert.ok(received>=2 && returned>=2,'both handovers sampled');
    } finally { mat.dispose(); }
  });
});
