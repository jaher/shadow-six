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
      // Two texels stand for a strand and the open diamond beside it.
      // Only first-person metal in front of the floor occludes the cone.
      const sight = new T.PerspectiveCamera(40, 1, .05, 15);
      sight.position.set(9.5, 1.55, 12);
      sight.up.set(0, 0, -1);
      sight.lookAt(9.5, 0, 12);
      const chain = new T.Group(), arm = { inside: 1 };
      w.game = { cameraController: { shoulder: arm }, mapHandle: {
        wire: { group: chain, parts: { panels: [{ a: [9, 12], b: [10, 12] }] } },
      } };
      const alpha = new T.DataTexture(new Uint8Array([0,0,0,255, 0,0,0,0]), 2, 1);
      alpha.needsUpdate = true;
      const fence = new T.Mesh(new T.PlaneGeometry(2, 2), new T.MeshBasicMaterial({ map: alpha }));
      fence.name = 'wire:chainlink';
      fence.rotation.x = -Math.PI / 2;
      chain.add(fence);
      const eye = new GroundDecalPass(decals, sight);
      const visibility = (height, inside) => {
        arm.inside = inside;
        fence.position.set(9.5, height, 12);
        chain.updateMatrixWorld(true);
        r.setRenderTarget(linear);
        r.render(scene, sight);
        eye.render(r, null, linear);
        const row = new Uint8Array(128 * 4);
        r.readRenderTargetPixels(linear, 64, 128, 128, 1, row);
        return [row[32 * 4 + 1], row[96 * 4 + 1]];
      };
      const open = visibility(.8, 0), strand = visibility(.8, 1), below = visibility(-.25, 1);
      const cleared = !eye.strands?.parent && !eye.strands?.geometry && !eye.strands?.material.uniforms.tWire.value;
      const overview = paint().every((v, i) => v === wake[i]);
      w.game = null;
      eye.dispose();
      fence.geometry.dispose();
      fence.material.dispose();
      alpha.dispose();

      return {
        open, strand, below, cleared, overview, lazy, stable, stencilStable, seam, edge, reused, restored, released, awake: at(wake, 9.5), gl: r.getContext().getError(),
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
  const { open, strand, below } = check;
  t(open[0] && open[1] && !strand[0] && strand[1] === open[1], 'the eye sees the warning through the opening only');
  t(below[0] === open[0] && check.overview && check.cleared, 'wire behind ground and tactical retain the full warning');
  t(check.released && check.awake === check.spot, 'release idle targets then redraw without a blank frame');
  t(check.lazy && check.reused && check.restored && !check.gl, 'state restored, buffers allocated on demand and reused');
}
