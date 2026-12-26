/** Real depth occlusion in front of, behind and inside a short-lived blast volume. */
export default async function blastCloud(page, t) {
  const result = await page.evaluate(async () => {
    const T = await import('three');
    const { createVfx } = await import('/src/render/vfx/index.js');
    const { MODE } = await import('/src/render/vfx/pool.js');
    const game = window.__game.game;
    game.stop();
    const renderer = game.renderer.renderer, prev = renderer.getRenderTarget();
    const w = 192, h = 128;
    const scene = new T.Scene();
    scene.background = new T.Color(0);
    const wall = new T.Mesh(new T.PlaneGeometry(30, 30), new T.MeshBasicMaterial({ color: 0 }));
    scene.add(wall);
    const camera = new T.PerspectiveCamera(44, w / h, 0.05, 60);
    const v = createVfx(scene, camera, renderer, { quality: 'low' });
    const rt = new T.WebGLRenderTarget(w, h);
    rt.depthTexture = new T.DepthTexture(w, h);
    v.depthProvider = () => rt.depthTexture;
    const pixels = new Uint8Array(w * h * 4);
    function draw(z) {
      wall.position.z = z;
      v.camera.updateMatrixWorld();
      v.frame();
      renderer.setRenderTarget(rt);
      renderer.render(scene, v.camera);
      v.pass.render(renderer, null, rt);
      renderer.readRenderTargetPixels(rt, 0, 0, w, h, pixels);
      let light = 0;
      for (let i = 0; i < pixels.length; i += 4) light += pixels[i];
      return light;
    }
    try {
      v.emit({ mode: MODE.BURST, x: 0, y: 0, z: -8, s0: 8, s1: 8, temp: 0.65, life: 4, seed: 0.2 });
      v.advance(0.16);
      const views = [camera, new T.OrthographicCamera(-5, 5, 3, -3, 0.05, 60)].map(cam => {
        v.camera = cam;
        return [draw(-1), draw(-8), draw(-14), draw(-24)];
      });
      v.camera = camera;
      camera.position.z = -8;
      const inside = draw(-13);
      for (let i = 0; i < 16; i++) v.advance(0.25);
      const faded = draw(-13);
      v.addShake(1, new T.Vector3(0, 0, -90));
      const distant = v.shake;
      v.addShake(3, camera.position);
      const near = v.shake;
      v.clear();
      return { views, inside, faded, distant, near, cleared: v.shake, error: renderer.getContext().getError() };
    } finally {
      renderer.setRenderTarget(prev);
      rt.dispose();
      v.dispose();
      wall.geometry.dispose();
      wall.material.dispose();
    }
  });
  for (const [blocked, partial, full, farther] of result.views) {
    t(blocked === 0 && partial > 0 && full > partial, 'solid geometry shortens the visible path through the cloud');
    t(full === farther, 'moving geometry behind the volume leaves the fire unchanged');
  }
  t(result.inside > 0 && result.faded === 0, 'cloud remains visible at the eye, then disperses');
  t(result.distant === 0 && result.near > 0 && result.near < 0.5 && !result.cleared, 'bounded local camera impulse');
  t(!result.error, 'no GL error');
}
