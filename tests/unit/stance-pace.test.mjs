import { assert, test } from './lib.mjs';
import { LoopOnce, Vector3 } from 'three';
import { withActors, eachCast } from './actor-fixture.mjs';
import { seedKey } from '../../src/core/mission-ids.js';

test('M15 e5 rises from the planted palms without a one-key spine release', withActors(async actor => {
  const h = await actor('sentry_v03',seedKey('m15'),'e5');
  h.object.rotation.y = Math.PI/2;
  h.setAnim('crawl_idle',{fade:0});
  for (let i=0;i<35;i++) h.update(1/60);
  h.setAnim('get_up',{loop:false,fade:.1,timeScale:h.clip('get_up').duration/.6});
  let prev;
  for (let i=161;i<=196;i++) {
    h.update(1/60);
    h.object.updateMatrixWorld(true);
    const p = new Vector3().setFromMatrixPosition(h.bones.Head.matrixWorld);
    if (prev) assert.ok(p.distanceTo(prev)<.095, 'M15 e5 jump at '+i);
    prev=p;
  }
  assert.ok(prev.y>1.48,'never stood up');
}));

test('rise and drop preserve the clock and limit head travel across rig families', async () => {
  await eachCast(['greenberet','sniper','driver','general_schleper','mg_v04','winter_v02','grethe'], async (actor, id) => {
    const h = await actor(id);
    for (const [name,duration] of [['get_up',.6],['go_prone',.5]]) {
      const clip = h.clip(name);
      assert.ok(Math.abs(clip.duration-duration)<1e-6);
      assert.equal(h.clip(name),clip);
      for (const t of clip.tracks) {
        assert.equal(t.times[0],0);
        assert.equal(t.times.at(-1),clip.duration);
        assert.ok(t.times.every((x,i)=>!i||x>t.times[i-1]));
      }
      h.mixer.stopAllAction();
      const action = h.mixer.clipAction(clip).setLoop(LoopOnce,1).play();
      action.clampWhenFinished = action.paused = true;
      let prev;
      for (let tick=0;tick<=Math.round(60*duration);tick++) {
        action.time=Math.min(tick/60,clip.duration);
        h.mixer.update(0);
        const p=h.bones.Head.getWorldPosition(new Vector3());
        if (prev) assert.ok(p.distanceTo(prev)<.095, [id,name,tick].join(' '));
        prev=p;
      }
    }
  });
});
