/** Exercise the real fragment shaders, colour blend, depth and stencil with known ground pixels. */
export default async function conePixels(page, t) {
  const check = await page.evaluate(async () => {
    const T = await import('three');
    const { World } = await import('/src/world/world.js');
    const { B } = await import('/src/world/grid.js');
    const { VisionCone } = await import('/src/render/vision-cone.js');
    const { GroundDecalPass } = await import('/src/render/cone-pass.js');
    const game = window.__game.game;
    game.stop();
    const r = game.renderer.renderer, prev = r.getRenderTarget(), auto = r.autoClear;
    const w = new World({ size: [24, 24] });
    const scene = new T.Scene(), decals = new T.Scene();
    scene.background = new T.Color(0);
    const cam = new T.OrthographicCamera(-8, 8, 8, -8, 0.1, 30);
    cam.position.set(12, 15, 12);
    cam.up.set(0, 0, -1);
    cam.lookAt(12, 0, 12);
    const pass = new GroundDecalPass(decals, cam);
    const material = new T.MeshBasicMaterial({ color: 0 });
    const ground = new T.Mesh(new T.PlaneGeometry(18, 18), material);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(12, 0, 12);
    // A visible obstacle independent of the sight grid.
    const box = new T.Mesh(new T.BoxGeometry(1, 2, 1), material);
    box.position.set(11, 1, 12);
    scene.add(ground, box);
    const n = 256, linear = new T.WebGLRenderTarget(n, n);
    linear.depthTexture = new T.DepthTexture(n, n);
    const direct = new T.WebGLRenderTarget(n, n, { stencilBuffer: true });
    const cones = [];
    function add(x, heading = 0) {
      const c = new VisionCone({
        kind: 'enemy', alive: true, x, z: 12, heading, world: w,
        vision: { near: 4, far: 8, fov: Math.PI / 2 },
      }, w);
      c.update();
      cones.push(c);
      decals.add(c.group);
      return c;
    }
    // Green channel on a black ground. Every pixel covers 1/16 m.
    const at = (p, x, z = 12) => p[4 * ((n - 1 - Math.floor((z - 4) * 16)) * n + Math.floor((x - 4) * 16)) + 1];
    function paint(rt = linear) {
      r.autoClear = true;
      r.setRenderTarget(rt);
      r.render(scene, cam);
      pass.render(r, null, rt);
      const p = new Uint8Array(4 * n * n);
      r.readRenderTargetPixels(rt, 0, 0, n, n, p);
      return p;
    }
    try {
      paint();
      const lazy = !pass.mask;
      const a = add(8);
      const one = paint();
      const edge = Array.from({ length: 9 }, (_, i) => at(one, 10, 10 + (i - 4) / 16));
      const stencil = paint(direct);
      add(8);
      const two = paint(), twoDirect = paint(direct);
      const stable = one.every((v, i) => v === two[i]);
      const stencilStable = stencil.every((v, i) => v === twoDirect[i]);
      const b = add(16, -Math.PI);
      const union = paint();
      decals.children.reverse();
      b.enemy.heading = Math.PI;
      b.update();
      const reversed = paint();
      const seam = union.reduce((err, v, i) => Math.max(err, Math.abs(v - reversed[i])), 0);
      b.group.visible = false;
      a.highlight = true;
      a.update();
      const lit = paint();
      const stamp = pass.floor;
      w.grid.fillRect(9, 11, 1, 2, 'block', B.HIGH);
      const covered = paint();
      w.grid.fillRect(9, 11, 1, 2, 'block', B.NONE);
      const clear = paint();
      const reused = pass.floor === stamp;
      const restored = a.group.visible && !b.group.visible && pass.shared.tDepth.value == null && r.autoClear;
      for (const c of cones) c.group.visible = false;
      const gone = paint();
      let released = false;
      pass.mask.addEventListener('dispose', () => { released = true; });
      for (let i = 1; i < 240; i++) pass.render(r, null, linear);
      a.group.visible = true;
      const wake = paint();
      return {
        lazy, stable, stencilStable, seam, edge, reused, restored, released, awake: at(wake, 9.5), gl: r.getContext().getError(),
        near: at(one, 9.5), far: at(one, 13), apex: at(one, 8.25), behind: at(one, 7.75),
        outside: at(one, 16.1), box: at(one, 11), overlap: at(union, 13), spot: at(lit, 9.5),
        wall: at(covered, 9.5), reopened: at(clear, 9.5), hidden: at(gone, 9.5), direct: at(stencil, 9.5),
      };
    } finally {
      r.autoClear = auto;
      r.setRenderTarget(prev);
      pass.dispose();
      for (const c of cones) c.dispose();
      linear.dispose();
      direct.dispose();
      ground.geometry.dispose();
      box.geometry.dispose();
      material.dispose();
    }
  });
  t.log('cone pixels', JSON.stringify(check));
  const { near, far, apex, behind, box, outside, edge, direct } = check;
  t(near > far && far > 0 && apex === near && !behind && !outside, 'bands, apex and reach agree with the guard');
  t(!box && !check.wall && check.reopened === check.spot && !check.hidden, 'solid depth, changed cells and hidden sectors');
  t(edge[0] === 0 && edge[8] === near && edge.some(x => x > 0 && x < near), 'fractional aperture coverage');
  t(check.stable && check.overlap === near && check.seam <= 1, 'union wins independent of order across the yaw seam');
  t(check.spot > near && direct > 0 && check.stencilStable, 'spotter highlight and direct stencil path');
  t(check.released && check.awake === check.spot, 'release idle targets then redraw without a blank frame');
  t(check.lazy && check.reused && check.restored && !check.gl, 'state restored, buffers allocated on demand and reused');
}
