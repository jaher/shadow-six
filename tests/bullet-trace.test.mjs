/** Exercise the compiled shaders and the real FX depth copy, independently of any one mission's skyline. */
export default async function bulletTrace(page, t) {
  const result = await page.evaluate(async () => {
    const T = await import('three');
    const { createVfx } = await import('/src/render/vfx/index.js');
    const game = window.__game.game;
    game.stop();
    const renderer = game.renderer.renderer, prev = renderer.getRenderTarget();
    const w = 256, h = 128;
    const scene = new T.Scene();
    scene.background = new T.Color(0);
    const wall = new T.Mesh(new T.PlaneGeometry(0.65, 3), new T.MeshBasicMaterial({ color: 0 }));
    wall.position.z = -3;
    scene.add(wall);
    const view = new T.PerspectiveCamera(42, w / h, 0.05, 60);
    const v = createVfx(scene, view, renderer, { quality: 'low' });
    const rt = new T.WebGLRenderTarget(w, h);
    rt.depthTexture = new T.DepthTexture(w, h);
    v.depthProvider = () => rt.depthTexture;
    const pixels = new Uint8Array(w * h * 4);
    function draw() {
      v.frame();
      renderer.setRenderTarget(rt);
      renderer.render(scene, v.camera);
      v.pass.render(renderer, null, rt);
      renderer.readRenderTargetPixels(rt, 0, 0, w, h, pixels);
      let left = 0, centre = 0, right = 0;
      for (let i = 0; i < w * h; i++) {
        if (pixels[i * 4] < 4) continue;
        const x = i % w - w / 2;
        if (x < -30) left++;
        if (Math.abs(x) <= 4) centre++;
        if (x > 30) right++;
      }
      return { left, centre, right };
    }
    try {
      v.spawn('tracer', new T.Vector3(-4, 0, -7), { to: new T.Vector3(4, 0, -9), weapon: 'sniper', seed: 7 });
      v.advance(0.15);
      const perspective = draw();
      v.camera = new T.OrthographicCamera(-6, 6, 3, -3, 0.05, 60);
      const tactical = draw();
      for (let i = 0; i < 4; i++) v.advance(0.25);
      const faded = draw();
      // A distant map origin must not inflate the minimum footprint of the same gun flash.
      v.camera = view;
      wall.visible = false;
      const flashes = [0, 200].map((x) => {
        v.clear();
        view.position.x = x;
        v.spawn('muzzle_flash', new T.Vector3(x + 2, 0, -7), { tracer: false, seed: 42 });
        return draw();
      });
      return { perspective, tactical, faded, flashes, error: renderer.getContext().getError() };
    } finally {
      renderer.setRenderTarget(prev);
      rt.dispose();
      v.dispose();
      wall.geometry.dispose();
      wall.material.dispose();
    }
  });
  for (const view of ['perspective', 'tactical']) {
    const p = result[view];
    t(p.left > 20 && p.right > 20 && p.centre === 0, view + ' trace visible only on either side of the wall');
  }
  t(Object.values(result.faded).every(n => !n), 'the wake dissipates');
  const [a, b] = result.flashes;
  t(a.right > 10 && Math.abs(a.right - b.right) < 5 && !b.left, 'flash size independent of world origin');
  t(!result.error, 'no depth feedback or GL error');
}
