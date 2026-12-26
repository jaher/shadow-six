/** The tanker in M11. Step the visual suspension and steering in place
 * with the game clock stopped, then measure the posed driver in cab space. */
export const timeout = 210_000;

export default async function (page, t) {
  const r = await page.evaluate(async () => {
    const g = window.__game, game = g.game, dt = 1 / 60;
    const { Vector3 } = await import('three');
    const { gripPoint } = await import('/src/art/boat-crew.js');
    await g.loadMission('m11');
    g.start(); game.stop(); g.advance(.1);
    const v = game.world.byId('tanker'), cam = game.cameraController;
    await v.model.ready;
    cam.setZoom(2);
    cam.zoomStep(1);
    const frame = v.model.visual.object3d, sh = cam.shoulder;
    const source = sh.frame;
    let dist = 2;
    sh.frame = function (...args) {
      source.apply(this, args);
      const p = frame.localToWorld(new Vector3(0, 1.7, .7));
      this.camera.position.copy(p).add(new Vector3(dist, 0, 0));
      this.camera.lookAt(p);
      this.camera.updateMatrixWorld();
    };
    game.render(.62, 1);
    const f = v._crewFig.figures[0];
    await f.m.ready;
    game.render(.62, 1);
    const rim = v.model.meta?.parts?.find(p => p.kind === 'steering_wheel');
    const axis = new Vector3(...rim.axis).normalize(), hub = new Vector3(...rim.pivot);
    const B = f.m.real.inner.bones;
    const near = frame.getObjectByName('cab:shell:near'), far = frame.getObjectByName('cab:shell:far');
    const initial = { cab: near.visible && !far.visible, detail: !!f.m.real.inner.portrait?.active };
    const grips = [], hands = [];
    v.arcDrive = true;
    for (const k of [0, -.24, .24, 0]) {
      v.steerK = k;
      for (let i = 0; i < 30; i++) {
        v.model.update(dt, v);
        game.render(dt, 1);
        for (const side of ['l', 'r']) {
          const p = frame.worldToLocal(gripPoint(B, side)).sub(hub);
          grips.push(Math.hypot(p.dot(axis), p.length()-.23));
          if (side === 'l') hands.push(p.y);
        }
      }
    }
    const heights = ['foot_l', 'foot_r', 'Head'].map(key => frame.worldToLocal(B[key].getWorldPosition(new Vector3())).y);
    const shape = a => Math.max(...a) - Math.min(...a);
    dist = 65;
    game.render(dt, 1);
    const distant = { cab: far.visible && !near.visible, detail: !!f.m.real.inner.portrait?.active };
    dist = 2;
    game.render(dt, 1);
    const returned = near.visible && !far.visible && !!f.m.real.inner.portrait?.active;
    cam.zoomStep(-1);
    game.render(.7, 1);
    return { initial, distant, returned, heights, grips: grips.length, travel: shape(hands),
      worst: Math.max(...grips), tactical: !cam.shoulder };
  });
  t.log(JSON.stringify(r));
  t.ok(r.initial.cab && r.initial.detail, 'cab and driver both use near geometry, even far from world origin');
  t.ok(r.grips === 240 && r.worst < .012, 'both grip points within 12 mm of the turning rim');
  t.ok(r.travel > .1, 'driver turns the wheel');
  t.ok(r.heights.slice(0, 2).every(h => h > 1.03 && h < 1.12), 'both ankles above the footboard');
  t.ok(r.heights[2] > 1.78 && r.heights[2] < 2, 'head between windscreen sill and roof');
  t.ok(r.distant.cab && !r.distant.detail && r.returned && r.tactical, 'only one set of fittings visible per distance and return to tactical');
}
