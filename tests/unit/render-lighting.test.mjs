/** Renderer lighting + grade pure helpers (design-spec §2.4, realism-pipeline §1.1.5 / §3.4). */
import { test, assert, near } from './lib.mjs';
import { existsSync, readFileSync } from 'node:fs';
import * as THREE from 'three';
import { THEATER_LIGHTING, HDRI, resolveLighting, resolveHdriId, kelvinToColor, analyzeHDR, autoEnvIntensity, SUN_AZIMUTH_NW } from '../../src/engine/lighting.js';
import { GRADES, gradeColor, bakeLUTData, gradeToCube } from '../../src/engine/grade.js';
import { MANIFEST } from '../../src/engine/manifest.js';
import { MISSIONS } from '../../src/missions/index.js';

const ROOT = new URL('../../', import.meta.url);

test('every theater lights from the NW (screen upper-left, shadows fall down-right)', () => {
  for (const [k, L] of Object.entries(THEATER_LIGHTING)) assert.equal(L.sunAzimuth, SUN_AZIMUTH_NW, k);
  assert.equal(SUN_AZIMUTH_NW, 315);
});

test('mission lighting keys map onto the renderer (M1: 15°, 6000 K, overcast → snow HDRI, fog 150, norway LUT)', () => {
  const L = resolveLighting('snow', { sunElevDeg: 15, sunAzimuthDeg: 315, kelvin: 6000, hdri: 'overcast', fog: 150, lut: 'norway' });
  assert.equal(L.sunElevation, 15);
  assert.equal(L.sunAzimuth, 315);
  assert.equal(L.hdriId, 'overcast_snow');
  assert.equal(L.hdriUrl, HDRI.overcast_snow.url);
  assert.equal(L.lut, 'norway');
  assert.equal(L.fog.far, 600);
  assert.ok(L.autoEnv);
  // null fields keep the theater default; false turns fog off
  const D = resolveLighting('desert', { fog: null, lut: null, hdri: null });
  assert.equal(D.hdriId, 'desert_noon');
  assert.equal(D.lut, 'desert');
  assert.deepEqual(D.fog, THEATER_LIGHTING.desert.fog);
  assert.equal(resolveLighting('temperate', { fog: false }).fog, null);
  assert.equal(resolveHdriId('overcast', 'temperate'), 'overcast_temperate');
  assert.equal(resolveHdriId('nope', 'snow'), null);
});

test('every mission lighting block resolves (hdri + lut known)', () => {
  for (const m of MISSIONS) {
    const L = resolveLighting(m.theater || 'temperate', m.lighting || null);
    assert.ok(Number.isFinite(L.sunElevation) && L.sunElevation > 0, `${m.id} elevation`);
    if (L.hdri) assert.ok(L.hdriId, `${m.id}: hdri "${L.hdri}" resolves`);
    assert.ok(GRADES[L.lut] || String(L.lut).endsWith('.cube'), `${m.id}: lut "${L.lut}" known`);
  }
});

test('kelvinToColor: 6500 K ≈ white, lower is warmer, higher is bluer', () => {
  const w = kelvinToColor(6500);
  assert.ok(w.r > 0.95 && w.g > 0.9 && w.b > 0.88, JSON.stringify(w));
  const warm = kelvinToColor(3500), cold = kelvinToColor(9000);
  assert.ok(warm.r / warm.b > 1.5);
  assert.ok(cold.b >= cold.r);
});

test('HDRIs: vendored 1k files exist, are in the manifest and credited', () => {
  const credits = readFileSync(new URL('CREDITS.md', ROOT), 'utf8');
  for (const [id, h] of Object.entries(HDRI)) {
    assert.ok(existsSync(new URL('assets/' + h.url, ROOT)), h.url);
    assert.equal(MANIFEST.hdr[id]?.url, h.url, `manifest hdr.${id}`);
    assert.ok(credits.includes(h.url.split('/').pop()), `CREDITS lists ${h.url}`);
  }
});

test('analyzeHDR clamps the sun (idempotent), auto fill gives a 4:1 sun:sky for skyFrac 0.2', () => {
  const w = 64, h = 32, data = new Float32Array(w * h * 4);
  for (let i = 0; i < w * h; i++) { data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = 1; data[i * 4 + 3] = 1; }
  const sun = (8 * w + 16) * 4;
  data[sun] = data[sun + 1] = data[sun + 2] = 5000;
  data[4] = NaN;
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.FloatType);
  const a = analyzeHDR(tex, 24);
  assert.equal(a.clamped, 1);
  near(data[sun], 24, 1e-3);
  assert.equal(data[4], 0, 'NaN texel zeroed');
  near(a.E1, Math.PI + 0.12, 0.05); // uniform radiance 1 → irradiance π, plus the clamped sun texel
  assert.equal(analyzeHDR(tex), a);
  const env = autoEnvIntensity({ sunIntensity: 3, sunElevation: 90, skyFrac: 0.2 }, a);
  near(env * a.E1, 0.75, 1e-6); // sky = 0.25 × sun
});

test('grades: neutral is identity, theater grades stay low-saturation and in range', () => {
  const o = gradeColor([0.3, 0.5, 0.7], GRADES.neutral);
  near(o[0], 0.3, 1e-9); near(o[2], 0.7, 1e-9);
  for (const [id, g] of Object.entries(GRADES)) {
    const red = gradeColor([0.8, 0.2, 0.2], g);
    const s = (Math.max(...red) - Math.min(...red)) / Math.max(...red);
    assert.ok(s <= 0.76, `${id}: tames saturated red (${s.toFixed(2)})`);
    const grey = gradeColor([0.46, 0.46, 0.46], g);
    for (const v of grey) assert.ok(v > 0.35 && v < 0.6, `${id}: mid grey stays mid (${grey})`);
  }
});

test('LUT lattice: N³ RGBA8, red fastest; .cube export matches the lattice', () => {
  const N = 8, d = bakeLUTData(GRADES.neutral, N);
  assert.equal(d.length, N * N * N * 4);
  assert.equal(d[4], Math.round(255 / 7)); // (r=1,g=0,b=0)
  assert.equal(d[(N * N) * 4 + 2], Math.round(255 / 7)); // (0,0,1)
  const cube = gradeToCube(GRADES.norway, 5).trim().split('\n');
  assert.ok(cube.includes('LUT_3D_SIZE 5'));
  assert.equal(cube.filter((l) => /^[\d.]+ [\d.]+ [\d.]+$/.test(l)).length, 125);
});

test('baked .cube files in assets/luts match engine/grade.js (re-run tools/render/bake-luts.mjs)', () => {
  for (const id of Object.keys(GRADES)) {
    const u = new URL(`assets/luts/${id}.cube`, ROOT);
    assert.ok(existsSync(u), `assets/luts/${id}.cube`);
    assert.equal(readFileSync(u, 'utf8'), gradeToCube(GRADES[id], 17, `SHADOW SIX ${id}`), `${id}.cube is stale`);
  }
});

test('horizon shares mission fog, restores tactical depth and reuses one mesh', async () => {
  const { Renderer } = await import('../../src/engine/renderer.js');
  const { horizon } = await import('../../src/engine/horizon.js');
  const sky = horizon(new THREE.Vector3(1, 1, 0).normalize());
  const r = Object.create(Renderer.prototype);
  r.horizon = sky;
  r.scene = new THREE.Scene();
  r.passes = { ao: { enabled: true } };
  r.setFog({ color: 0x839cab, near: 0, far: 540 });
  const fog = r.scene.fog, before = [fog.near, fog.far];
  const camera = new THREE.PerspectiveCamera(50, 1, .08, 223.6);
  camera.position.set(3, 4, 5);
  const view = { camera, shoulder: { mix: 1, focus: new THREE.Vector3(3, 4, 1.4) } };
  const u = sky.material.uniforms;
  for (const theater of ['desert', 'night', 'snow', 'coast']) {
    r.theater = resolveLighting(theater);
    r.updateHorizon(view, 35);
    assert.equal(u.dry.value, Number(theater === 'desert'));
    assert.equal(u.peaks.value, Number(theater === 'snow'));
    assert.equal(u.night.value, Number(theater === 'night'));
    assert.equal(u.elapsed.value, 35);
  }
  assert.ok(sky.visible && sky.position.equals(camera.position));
  assert.ok(sky.material.uniforms.haze.value.equals(fog.color));
  assert.ok(!r.passes.ao.enabled && fog.near > 0 && fog.far < camera.far);
  r.updateHorizon({});
  assert.ok(!sky.visible && r.passes.ao.enabled);
  assert.ok(r.horizon === sky);
  near(fog.near, before[0]);
  near(fog.far, before[1]);
  sky.geometry.dispose();
  sky.material.dispose();
});

test('output grades sRGB once, keeps the Low path single-sample and unbinds stale LUTs', async () => {
  const { filmOutput, setFilm } = await import('../../src/engine/film.js');
  for (const sharpen of [false,true]) {
    const pass = filmOutput(sharpen), u = pass.uniforms;
    const glsl = pass.material.fragmentShader;
    assert.equal(pass.material.glslVersion, THREE.GLSL3);
    assert.ok(glsl.indexOf('AgXToneMapping(') < glsl.indexOf('sRGBTransferOETF('));
    assert.ok(glsl.indexOf('sRGBTransferOETF(') < glsl.indexOf('texture(gradeMap,'));
    assert.equal(glsl.match(/texture\(\s*tDiffuse/g).length, sharpen ? 5 : 1);
    pass.setSize(1000, 500);
    near(u.pixelStep.value.y, .002);
    const texture = new THREE.Data3DTexture();
    setFilm(pass, resolveLighting('night'), { texture, size:17, intensity:.6 }, false);
    assert.equal(u.gradeMap.value,texture);
    near(u.gradeStep.value,1/17);
    near(u.gradeMix.value,.6);
    assert.ok(!u.film.value && u.moon.value);
    setFilm(pass, resolveLighting('snow'), null, true);
    assert.ok(!u.moon.value && u.film.value);
    assert.equal(u.gradeMap.value,null);
    assert.equal(u.gradeMix.value,0);
    pass.dispose();
  }
});

test('Paris haze stays ordered during both zoom directions and clears before the shoulder far plane', async () => {
  const { Renderer } = await import('../../src/engine/renderer.js');
  const { horizon, HAZE_RANGE } = await import('../../src/engine/horizon.js');
  const { Shoulder } = await import('../../src/engine/shoulder.js');
  const r = Object.create(Renderer.prototype);
  r.horizon = horizon(new THREE.Vector3(1, 1, 0).normalize());
  r.scene = new THREE.Scene();
  r.passes = {};
  r.setFog({ color:0x98b6d0, near:280, far:920 });
  const fog = r.scene.fog, start = [fog.near, fog.far];
  const view = { azimuth:0, elevation:.7, target:new THREE.Vector3(), distance:150,
    pxPerMeter:()=>80, width:900, height:600 };
  const shoulder = view.shoulder = new Shoulder({ x:0, z:0 }, view);
  view.camera = shoulder.camera;
  for (const leaving of [false,true]) {
    shoulder.leaving = leaving;
    for (let i=0; i<61; i++) {
      shoulder.frame(view, .55/60, { blockAt:()=>false });
      r.updateHorizon(view);
      assert.ok(fog.near < fog.far);
      if (shoulder.mix) assert.ok(fog.far < view.camera.far);
    }
    if (!leaving) {
      near(fog.far, 3.6 + HAZE_RANGE);
      near(view.camera.far - fog.far, 6);
    }
  }
  assert.deepEqual([fog.near,fog.far], start);
  r.horizon.geometry.dispose();
  r.horizon.material.dispose();
});

test('shoulder GTAO uses current world depth and returns the normal pass to its own target', async () => {
  const { AlphaAwareGTAOPass } = await import('../../src/engine/gtao-alpha.js');
  const camera = new THREE.OrthographicCamera();
  const pass = new AlphaAwareGTAOPass(new THREE.Scene(), camera, 4, 4);
  const normal = pass.normalRenderTarget, preset = { aoRadius: .9, aoBlend: .9 };
  const a = { depthTexture: new THREE.DepthTexture(4, 4) };
  const b = { depthTexture: new THREE.DepthTexture(4, 4) };
  let normals = 0, draws = 0, dest;
  pass._renderNormals = () => ++normals;
  pass._renderPass = (renderer, mat, target) => { draws++; dest = target; };
  for (const mix of [.3, 1]) {
    const read = mix === 1 ? a : b;
    pass.setShoulder(mix, preset);
    pass.render(null, read === a ? b : a, read);
    assert.equal(pass.needsSwap, false);
    assert.equal(dest, read);
    assert.equal(pass.gtaoMaterial.defines.PERSPECTIVE_CAMERA, 1);
    for (const mat of [pass.gtaoMaterial, pass.pdMaterial]) {
      assert.equal(mat.defines.NORMAL_VECTOR_TYPE, 0);
      assert.equal(mat.uniforms.tDepth.value, read.depthTexture);
    }
  }
  assert.equal(normals, 0);
  assert.equal(draws, 6);
  assert.ok(pass.gtaoMaterial.uniforms.radius.value < .4);
  pass.setShoulder(0, preset);
  pass.render(null, a, b);
  assert.equal(normals, 1);
  assert.equal(pass.needsSwap, true);
  assert.equal(dest, a);
  assert.equal(pass.gtaoMaterial.defines.PERSPECTIVE_CAMERA, 0);
  assert.equal(pass.gtaoMaterial.defines.NORMAL_VECTOR_TYPE, 1);
  assert.equal(pass.normalRenderTarget, normal);
  assert.equal(pass.depthTexture, normal.depthTexture);
  near(pass.gtaoMaterial.uniforms.radius.value, .9);
  near(pass.blendIntensity, .9);
  pass.dispose();
});

test('Trap support follows the planted palm on a slope and clears the frame on lift', async () => {
  const { ContactShadows } = await import('../../src/render/contact-shadows.js');
  const shadow = new ContactShadows();
  const bone = (x,y,z) => ({matrixWorld:new THREE.Matrix4().makeTranslation(x,y,z)});
  const bones = {hand_l:bone(.4,.054,.5),middle_03_l:bone(.4,.066,.67)};
  const model = {real:{inner:{bones}}, _trapWork:{low:true,weight:1}};
  const op = {object3d:new THREE.Group(), alive:true, heading:0, isLow:true, model};
  const world = {commandos:[op], enemies:[], vehicles:[], groundY:(x,z)=>.08*z-.03*x};
  shadow.update(world,op,0);
  assert.equal(shadow.count,1);
  shadow.update(world,op,1);
  assert.equal(shadow.count,2);
  const mat = new THREE.Matrix4();
  shadow.getMatrixAt(0,mat);
  near(mat.elements[1]/mat.elements[2],.08);
  near(mat.elements[9]/mat.elements[8],-.03);
  const press = shadow.geometry.attributes.opacity.getX(0);
  assert.ok(press>.7);
  model._trapWork.weight=.5;
  shadow.update(world,op,1);
  near(shadow.geometry.attributes.opacity.getX(0),.5*press);
  shadow.update(world,op,1,{bend:1});
  assert.equal(shadow.count,1);
  world.groundY=(x,z)=>z<.52?-.24:0;
  shadow.update(world,op,1);
  assert.equal(shadow.count,1);
  world.groundY=()=>0;
  bones.middle_03_l=bone(.4,.45,.67);
  shadow.update(world,op,1);
  assert.equal(shadow.count,1);
});

test('The late spring shadow eases out with the guard’s recovering leg',async()=>{
  const {ContactShadows}=await import('../../src/render/contact-shadows.js');
  const shade=new ContactShadows();
  const bone=x=>({matrixWorld:new THREE.Matrix4().makeTranslation(x,.079,0)});
  const bones={foot_r:bone(0),ball_r:bone(.155)};
  const model={real:{inner:{bones}},_trapRest:{death:4}};
  const guard={object3d:new THREE.Group(),alive:false,model,state:'dead'};
  const hero={object3d:new THREE.Group()};
  const world={time:4.95,commandos:[],enemies:[guard],vehicles:[],groundY:()=>0};
  shade.update(world,hero);
  assert.equal(shade.count,0);
  world.time=5.23;
  shade.update(world,hero);
  assert.equal(shade.count,1);
  const full=shade.geometry.attributes.opacity.getX(0);
  assert.ok(full>.7);
  model._trapRest.off=1.23;
  world.time+=.08;
  shade.update(world,hero);
  near(shade.geometry.attributes.opacity.getX(0),.5*full);
  model._trapRest={recoil:{}};
  shade.update(world,hero);
  assert.equal(shade.count,0);
});

test('boot contacts follow the posed sole and fade on lift, without showing hidden soldiers', async () => {
  const { ContactShadows } = await import('../../src/render/contact-shadows.js');
  const shadows = new ContactShadows();
  const bone = (y, z) => ({ matrixWorld: new THREE.Matrix4().makeTranslation(0, y, z) });
  const bones = { foot_l: bone(.08, 0), ball_l: bone(.02, .14) };
  const soldier = { object3d: new THREE.Group(), heading: 0, alive: true, model: { real: { inner: { bones } } } };
  const world = { commandos: [soldier], enemies: [{ ...soldier, hidden: true }], vehicles: [], groundY: (x, z) => z * .1 };
  shadows.update(world);
  assert.equal(shadows.count, 1);
  shadows.update(world, soldier);
  assert.equal(shadows.count, 2);
  const m = new THREE.Matrix4();
  shadows.getMatrixAt(1, m);
  near(m.elements[0], 0);
  near(m.elements[1] / m.elements[2], .1);
  assert.ok(m.elements[14] > 0 && m.elements[14] < .14);
  const contact = shadows.geometry.attributes.opacity.getX(1);
  shadows.update(world, soldier, 1, { bend: .06 });
  near(shadows.geometry.attributes.opacity.getX(1), contact * .5);
  shadows.update(world, soldier, 1, { bend: 1 });
  assert.equal(shadows.count, 1);
  shadows.update(world, soldier, 1, { bend: 0 });
  assert.equal(shadows.count, 2);
  near(shadows.geometry.attributes.opacity.getX(1), contact);
  bones.ball_l = bone(.5, .14);
  shadows.update(world, soldier);
  assert.equal(shadows.count, 1);
  soldier.carriedBy = {};
  shadows.update(world, soldier);
  assert.equal(shadows.count, 0);
  shadows.material.dispose();
  shadows.geometry.dispose();
  shadows.dispose();
});
