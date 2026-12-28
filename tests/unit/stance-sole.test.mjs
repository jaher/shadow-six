import { assert, test } from './lib.mjs';
import { LoopOnce } from 'three';
import { eachCast } from './actor-fixture.mjs';
import { skinnedMinY } from '../../src/art/characters/skin-min.js';

test('the boot clears the floor mid-swing, including between the 30 Hz knee keys', async () => {
  await eachCast(['winter_v02','rifleman_v31','grethe','driver','sniper','sentry_v03'], async (actor, id) => {
    const h = await actor(id);
    const mesh = h.parts.LOD0;
    const { skinIndex:j, skinWeight:w } = mesh.geometry.attributes;
    const list=[];
    for (let i=0;i<j.count;i++) {
      let k=0;
      for (let s=1;s<4;s++) if (w.getComponent(i,s)>w.getComponent(i,k)) k=s;
      const bone=mesh.skeleton.bones[j.getComponent(i,k)];
      if (/^(foot|ball)_[lr]$/.test(bone.name)) list.push(i);
    }
    assert.ok(list.length>0,id);
    for (const name of ['go_prone','get_up']) {
      h.mixer.stopAllAction();
      const clip=h.clip(name), action=h.mixer.clipAction(clip).setLoop(LoopOnce,1).play();
      action.clampWhenFinished = action.paused = true;
      for (let i=0;i<=Math.round(120*clip.duration);i++) {
        action.time=Math.min(i/120,clip.duration);
        h.mixer.update(0);
        h.object.updateMatrixWorld(true);
        const y=skinnedMinY(mesh,{list});
        assert.ok(y>-.01,[id,name,i,y].join(' '));
      }
    }
  });
});
