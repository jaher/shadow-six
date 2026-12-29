import * as THREE from 'three';
import { test, assert, near } from './lib.mjs';
import { SNOW_LAYERS, snowControls } from '../../src/engine/snow-layers.js';
import { horizon } from '../../src/engine/horizon.js';
import { terrainMaterial } from '../../src/art/terrain/terrain.js';
import { sheetTopMaterial } from '../../src/art/e06-ice.js';
import { addSnowCover, createSnowFx } from '../../src/art/terrain/snowfx.js';
import { TrailSystem } from '../../src/art/terrain/trails.js';

function patch(material) {
  const { vertexShader, fragmentShader } = THREE.ShaderLib.standard;
  const shader = { vertexShader, fragmentShader, uniforms: {} };
  material.onBeforeCompile(shader);
  return shader;
}

test('winter layers | shared shadowed glints on the ground and E06 wet ice, absent on summer ground', () => {
  const U = { tSplatA: { value: null }, uSnow: { value: [1, .9, .75, 0, .2, .3, 0, 0] } };
  const mats = [terrainMaterial(U), sheetTopMaterial(U)];
  for (const mat of mats) {
    const { fragmentShader: f, uniforms } = patch(mat);
    assert.equal(mat.defines.WINTER_SURFACE, 1);
    assert.equal(uniforms.snowGlints, snowControls.snowGlints);
    assert.ok(f.indexOf('void frostLight') >= 0 && f.indexOf('void frostLight') < f.indexOf('void main()'));
    assert.ok(f.indexOf('frostLight(vWPos') > f.indexOf('#include <lights_fragment_end>'));
    assert.ok(!f.includes('totalEmissiveRadiance += tbGlint'));
  }
  const summer = terrainMaterial({ uSnow: { value: Array(8).fill(0) } });
  assert.equal(summer.defines.WINTER_SURFACE, undefined);
  assert.equal(patch(summer).uniforms.snowSky, undefined);
  const prop = new THREE.MeshStandardMaterial();
  addSnowCover(prop);
  assert.equal(patch(prop).uniforms.snowCover, snowControls.snowCover);
  const sky = horizon(new THREE.Vector3(0, 1, 0));
  assert.equal(sky.material.uniforms.snowHalo, snowControls.snowHalo);
  assert.equal(new Set(Object.keys(SNOW_LAYERS).map(k => snowControls[k])).size, 12);
  for (const m of [...mats, summer, prop, sky.material]) m.dispose();
  sky.geometry.dispose();
});

function field(W, D, n) {
  const scene = new THREE.Scene();
  return createSnowFx({
    scene, W, D, gl: { domElement: { height: 720 } },
    opts: { seed: 453 }, heightAt: (x,z) => .125*x - .25*z,
  }, { snowFlakes: n });
}

test('spindrift | the height grid samples the rendered slopes at texel centres and stays below 129 KiB', () => {
  for (const [w, d] of [[80,100],[300,240],[243,89]]) {
    const fx = field(w, d, 6);
    const { uFieldHeight, uFieldUV } = fx.points().material.uniforms;
    const { width, height, data } = uFieldHeight.value.image;
    assert.ok(data.byteLength <= 128*1024);
    const [u,v,du,dv] = uFieldUV.value;
    for (const [x, z] of [[0, 0], [w, d], [w/3, d/3]]) {
      const i = Math.round((u*x+du)*width-.5), j = Math.round((v*z+dv)*height-.5);
      near(i, Math.round(x*(width-1)/w));
      near(j, Math.round(z*(height-1)/d));
      near(THREE.DataUtils.fromHalfFloat(data[i+j*width]), .125*i*w/(width-1) - .25*j*d/(height-1), .04);
    }
    let freed = 0;
    uFieldHeight.value.addEventListener('dispose', () => freed++);
    fx.dispose();
    assert.equal(freed, 1);
  }
});

test('snowfall | no reshuffle on quality change and no flake size jump when looking down', () => {
  const fx = field(180, 135, 48), first = fx.points(), U = first.material.uniforms;
  fx.setQuality({ snowFlakes: 48 });
  assert.equal(fx.points(), first);
  fx.setQuality({ snowFlakes: 280 });
  assert.equal(first.parent, null);
  assert.deepEqual(first.geometry.attributes.aSeed.array, fx.points().geometry.attributes.aSeed.array.slice(0,48*4));
  const camera = new THREE.PerspectiveCamera(60, 16/9, .1, 250);
  camera.position.set(35,8,38);
  for (const y of [0,7,18]) {
    camera.lookAt(35,y,30);
    fx.update(0,camera,1);
    near(U.uPxPerM.value, 360*Math.sqrt(3));
  }
  // In the first perspective frame the eye is still far above the field.
  // The box must include the target or the whole snowfall blinks out.
  camera.position.set(36, 320, 375);
  camera.lookAt(36, 0, 55);
  fx.update(0,camera,1);
  near(U.uOrigin.value.z + U.uBox.value.z/2, 55);
  camera.position.set(36, 1.6, 65);
  camera.lookAt(36, 1.6, 55);
  fx.update(0,camera,1);
  near(U.uOrigin.value.z + U.uBox.value.z/2, 55);
  const ortho = new THREE.OrthographicCamera(-25,25,15,-15,.1,250);
  fx.update(0,ortho,1);
  near(U.uPxPerM.value, 24);
  fx.dispose();
});

test('refill | freezing visual infill still advances the logical footprint clock', () => {
  const t = Object.assign(Object.create(TrailSystem.prototype), {
    gl: { getRenderTarget() {}, setRenderTarget() {} }, nBatch: 0,
    stats: {}, time: 0, fadeAcc: 0, fadeInterval: 6, timeScale: 2,
  });
  t.update(9,false);
  near(t.fadeAcc,0);
  near(t.time,9);
  t.update(.5,true);
  near(t.fadeAcc,1);
  near(t.time,9.5);
});
