/**
 * Create the actual game surface. Checking window.WebGL2RenderingContext
 * misses blocked drivers, exhausted context slots and remote browsers.
 * The world, tactical overlays and post chain currently require WebGL 2.
 */
export const GRAPHICS_MODES = ['auto', 'webgl2', 'low-power'];
export const GRAPHICS_QUALITY = ['low', 'medium', 'high', 'ultra'];

export function startupChoices(params) {
  const renderer = params.get('renderer');
  const preset = params.get('preset');
  return {
    mode: GRAPHICS_MODES.includes(renderer) ? renderer : 'auto',
    quality: GRAPHICS_QUALITY.includes(preset) ? preset : 'auto',
    setup: params.has('graphics') || renderer === 'webgpu',
  };
}

/**
 * Use WebGL 2 with the browser's default GPU if the dedicated one fails.
 * Keep the stencil buffer for split-screen vision cones. A weak GPU or
 * a successful software renderer is a supported way to play.
 */
export function openSurface({ mode, preserveDrawingBuffer = false }, create = () => document.createElement('canvas')) {
  const preferences = mode === 'webgl2' ? ['default'] :
    [mode === 'low-power' ? 'low-power' : 'high-performance', 'default'];
  let reason = 'blocked';
  for (const powerPreference of preferences) {
    const canvas = create();
    let gl;
    try {
      // Match WebGLRenderer. Pass this same canvas to Three with its usual
      // alpha option, so its clear alpha and restore handlers stay intact.
      gl = canvas.getContext('webgl2', {
        alpha: true, premultipliedAlpha: true, depth: true, stencil: true, antialias: false,
        powerPreference, preserveDrawingBuffer, failIfMajorPerformanceCaveat: false,
      });
      if (!gl) continue;
      const actual = gl.getContextAttributes();
      const lost = !actual || gl.isContextLost();
      if (!lost && actual.depth && actual.stencil) {
        return { canvas, powerPreference, fallback: powerPreference !== preferences[0] };
      }
      reason = lost ? 'lost' : 'buffers';
    } catch {
      // Private or policy-restricted browsers may throw on getContext.
    }
    if (gl) {
      try { gl.getExtension('WEBGL_lose_context')?.loseContext(); } catch { /* lost during setup */ }
    }
  }
  return { reason };
}

/**
 * Optional device diagnostic, never on the mission load path. Do not ask
 * for a device if a late adapter arrives after the time limit. Release a
 * late device even when the player has already continued into the game.
 */
export async function checkWebGPU(browser, timeoutMs = 1800) {
  let timer;
  let expired = false;
  async function probe() {
    let device;
    let stage = 'adapter';
    try {
      const gpu = browser?.gpu;
      if (!gpu?.requestAdapter) return 'unavailable';
      const adapter = await gpu.requestAdapter();
      if (expired) return 'timeout';
      if (!adapter?.requestDevice) return 'adapter';
      stage = 'device';
      device = await adapter.requestDevice();
      return device?.queue ? 'ready' : 'device';
    } catch {
      return stage;
    } finally {
      try { device?.destroy(); } catch { /* already lost */ }
    }
  }
  try {
    return await Promise.race([
      probe(),
      new Promise((resolve) => { timer = setTimeout(() => resolve('timeout'), timeoutMs); }),
    ]);
  } finally {
    expired = true;
    clearTimeout(timer);
  }
}
