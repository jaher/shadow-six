import * as THREE from 'three';
import { test, assert, near } from './lib.mjs';
import { aimLensCamera, ScopeMagnifier, SCOPE } from '../../src/render/scope-magnifier.js';

function close(w, h, fov, offset) {
  const camera = new THREE.PerspectiveCamera(fov, w/h, .08, 116);
  camera.position.set(214.3, 2.32, 75);
  camera.lookAt(226, 1.54, 63);
  camera.updateMatrixWorld();
  if (offset) camera.setViewOffset(w*1.75,h*1.7,w*.15,h*.38,w,h);
  return { width:w, height:h, camera, _origin:()=>({left:28,top:41}), pxPerMeter:()=>80 };
}

// A world point seen at the specified CSS pixel at eye distance z.
function at(view,x,y,z) {
  const cam = view.camera, { left,top } = view._origin();
  const c = new THREE.Vector3(2*(x-left)/view.width-1,1-2*(y-top)/view.height,0);
  c.applyMatrix4(cam.projectionMatrixInverse);
  return c.multiplyScalar(-z/c.z).applyMatrix4(cam.matrixWorld);
}

test('scope: off-centre shoulder shots stay on the same ray at all ranges, through zoom, sway and shifted viewports', () => {
  const lens = new THREE.PerspectiveCamera();
  const radius = 36, sway = { x:1.75, y:-2.5 };
  for (const args of [[1280,720,50.35,false],[720,886,36,true],[1830,946,67,true]]) {
    const v = close(...args), x = v.width*.67, y = v.height*.35;
    aimLensCamera(lens, v.camera, v, x,y,radius,sway);
    for (const z of [2,5,10,15,30,45]) {
      for (const [dx,dy] of [[0,0],[18,0],[-4,9],[0,-18]]) {
        const pixel = at(v,x+sway.x+dx,y+sway.y+dy,z).project(lens);
        near(pixel.x*radius,dx*SCOPE.magnification);
        near(pixel.y*radius,-dy*SCOPE.magnification);
        assert.ok(pixel.z > -1 && pixel.z < 1);
      }
    }
  }
});

test('scope: the reuse margin preserves projection. A moving eye, new zoom or return to tactical requires a fresh lens', () => {
  const r = { renderer: { getPixelRatio:()=>1 }, scene: new THREE.Scene() };
  const scope = new ScopeMagnifier(r);
  const v = close(1280,720,50.35,false), state = { x:760,y:374,radius:36 };
  let draws = 0;
  scope._renderWorld = () => {
    if (scope.camera.isPerspectiveCamera) {
      const rim = at(v,state.x+18,state.y,30).project(scope.camera);
      near(rim.x,1/(1+SCOPE.margin));
    }
    draws++;
    return 1;
  };
  scope._composite = () => {};
  const show = () => {
    scope._ema = 1;
    scope._emaReuse = .02;
    assert.ok(scope.frame(state,{view:v}));
  };
  show();
  assert.equal(draws,1);
  near(at(v,state.x+18,state.y,30).project(scope.camera).x,1);
  state.x += 3;
  show();
  assert.equal(draws,1);
  const uv = scope.quad.material.uniforms.uC.value;
  near(uv.x, .5+3/(36*(1+SCOPE.margin)));
  near(uv.y,.5);
  v.camera.position.x += .015;
  v.camera.updateMatrixWorld();
  show();
  assert.equal(draws,2);
  v.camera.fov -= 2;
  v.camera.updateProjectionMatrix();
  show();
  assert.equal(draws,3);
  const main = v.camera;
  v.camera = new THREE.OrthographicCamera(-8,8,4.5,-4.5,.01,240);
  show();
  assert.equal(draws,4);
  assert.ok(scope.camera.isOrthographicCamera);
  v.camera = main;
  show();
  assert.equal(draws,5);
  scope.dispose();
});
