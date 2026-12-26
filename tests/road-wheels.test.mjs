/** M11 tanker. Exercise the visual rig without advancing the simulation. */
export const timeout = 210_000;

export default async function (page,t) {
  const r = await page.evaluate(async () => {
    const api = window.__game, game = api.game;
    const {Vector3} = await import('three');
    await api.loadMission('m11');
    api.start(); game.stop(); api.advance(.1);
    const subject = game.world.byId('tanker'), rig = game.cameraController;
    await subject.model.ready;
    const visual = subject.model.visual, inst = visual._inst();
    const wheel = inst.parts.get('wheel_fl'), hub = wheel.nodes[0], rear = inst.parts.get('wheel_rl');
    const tyre = hub.children[0].children.find(o => o.geometry.attributes.panel.getW(0)===4);
    const renderer = game.renderer.renderer, info = renderer.info, gl = renderer.getContext();
    rig.setZoom(2);
    rig.zoomStep(1);
    const follow = rig.shoulder, view = follow.frame;
    const center = hub.getWorldPosition(new Vector3());
    let metres = 1.55;
    follow.frame = function(...args) {
      view.apply(this,args);
      const cam = this.camera;
      cam.position.copy(center).addScaledVector(new Vector3(.35,0,-.93675),metres);
      cam.lookAt(center);
      cam.updateMatrixWorld();
    };
    const draw = d => { metres = d; game.render(.4,1); return tyre.geometry.index.count; };
    const high = draw(1.55), low = draw(18);
    const count = () => [info.memory.geometries,info.memory.textures,info.programs.length];
    const speed = wheel.def.radius*Math.PI*2;
    draw(1.55);
    const start = wheel.angle;
    let slip=0, pivot=0, angle=0, rearSteer=0;
    const v = new Vector3();
    for (let i = 0; i<60; ++i) {
      visual.update(1/60,{speed,steer:1});
      game.render(1/60,1);
      slip = Math.max(slip,Math.abs(wheel.angle-start-(i+1)*Math.PI/30));
      pivot = Math.max(pivot,center.distanceTo(hub.getWorldPosition(v)));
      rearSteer = Math.max(rearSteer,Math.abs(v.set(1,0,0).applyQuaternion(rear.nodes[0].quaternion).z));
      angle = Math.asin(-v.set(1,0,0).applyQuaternion(hub.quaternion).z);
    }
    visual.update(0,{speed:0,steer:0});
    const trip = () => [draw(1.55),draw(18),draw(1.55)];
    // Allow both views to settle, including the delayed scene effects.
    for (let i=0; i<6; ++i) trip();
    const before = count();
    let wrong = 0;
    for (let i=0; i<16; i++) {
      const [a,b,c] = trip();
      if (a!==high || b!==low || c!==high) wrong++;
    }
    const after = count();
    const dep = !!tyre.customDepthMaterial && !!tyre.userData.aoMaterial;
    const result = {high,low,slip,pivot,angle,rearSteer,before,after,wrong,dep,gl:gl.getError()};
    delete follow.frame;
    return result;
  });
  t.log(JSON.stringify(r));
  t.ok(r.low < r.high*.24 && !r.wrong,'same settled index sets on all 16 return trips');
  t.ok(r.slip<1e-6 && r.pivot<1e-6,'one revolution per circumference around the axle');
  t.near(r.angle,35*Math.PI/180,1e-6,'front steering');
  t.near(r.rearSteer,0,1e-6,'rear axle stays straight');
  t.ok(r.dep && !r.gl,'wheel depth and normal passes, clean GL context');
  t.ok(r.after.every((n,i)=> n <= r.before[i]),'no growth in geometry, textures or programs');
  await t.shot('road-wheels-m11');
}
