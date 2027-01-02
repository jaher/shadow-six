// Exercise the actual directional shadow camera in metres. The gallery
// projects above the normal 16 m caster slice and, on the parapet, an
// apparently centred window can leave the sun map at one end of a turn.
import { Box3, DirectionalLight, PerspectiveCamera, Vector3 } from 'three';
import { Renderer } from '../../src/engine/renderer.js';
import { CameraController } from '../../src/engine/camera.js';
import { test, assert, near } from './lib.mjs';

const keep = new Box3(new Vector3(2.35, 29.4, 56.05), new Vector3(9.45, 31.6, 63.15));
const edge = new Vector3(7.76, 30.96, 62.27);

function rig(view, ...others) {
  const views = [view, ...others];
  return { views, active: view, count: views.length, groundFootprint: y => views.flatMap(v => v.groundFootprint(y)) };
}

function sun() {
  const r = Object.create(Renderer.prototype);
  r.preset = { shadows: true, shadowRadius: 1.5, shadowMapSize: 1024 };
  r.shadowCasterHeight = 16;
  r.sun = new DirectionalLight();
  r.sunDir = new Vector3();
  r.mapCenter = new Vector3();
  r.setMapBounds(157, 162);
  r.setSun(200, 15);
  return r;
}

function margin(r, p) {
  const c = r.sun.shadow.camera;
  r.sun.shadow.updateMatrices(r.sun);
  const q = p.clone().project(c);
  assert.ok(Math.abs(q.z) < 1);
  return (1 - Math.max(Math.abs(q.x), Math.abs(q.y))) * (c.right - c.left) / 2;
}

function view(eye, focus, actor = true) {
  const camera = new PerspectiveCamera(58.72, 16 / 9, 0.028, 420);
  camera.position.copy(eye);
  camera.lookAt(focus);
  camera.updateMatrixWorld(true);
  const lens = actor ? { mix: 1, focus } : null;
  return { camera, nearView: lens, shoulder: lens, groundFootprint: CameraController.prototype.groundFootprint };
}

test('Valhalla sun • the Spy can turn under the high windows without losing their shadows', () => {
  const r = sun();
  let minimum = Infinity;
  for (let i = 0; i <= 80; i++) {
    const u = (40 - Math.abs(i - 40)) / 40;
    const eye = new Vector3(16.207 - 0.041*u, 14.573, 70.523 + 0.061*u);
    const v = view(eye, new Vector3(14.68 - 0.469*u, 17.472, 69.032 + 0.695*u));
    const seen = edge.clone().project(v.camera);
    assert.ok(Math.abs(seen.x) < 0.6 && Math.abs(seen.y) < 0.5);
    const frame = rig(v);
    r.fitShadowToView(frame);
    minimum = Math.min(minimum, margin(r, edge));
    r.fitShadowToView(frame, [keep]);
    for (const p of [edge, keep.min, keep.max, eye])
      assert.ok(margin(r, p) > 1.7, 'lost the protected edge at ' + i);
  }
  assert.ok(minimum < -3, 'control no longer reproduces a missed lintel');
});

test('Valhalla sun • upper galleries keep finite shadows through the horizon and a full upward tilt', () => {
  const r = sun();
  const lens = new Vector3(1.644, 30.55, 59.18);
  const wall = new Vector3(5.67, 30.54, 53);
  for (const lift of [0, -1, 1, 90, -0.2]) {
    const v = view(lens, new Vector3(2.78, 30.55 + lift, 58.63), false);
    const fit = rig(v);
    for (const y of [0,16]) assert.equal(fit.groundFootprint(y).length, 4);
    r.fitShadowToView(fit, [keep]);
    assert.ok(margin(r, wall) > 1.7);
    assert.ok(margin(r, lens) > 0.2);
    const s = r.sun.shadow.camera;
    assert.ok(s.right - s.left < 100 && s.near < s.far);
  }
});

test('Valhalla sun • combine both views without resizing for distant receivers or leaking between missions', () => {
  const r = sun();
  const a = view(new Vector3(16.17, 14.57, 70.58), new Vector3(14.21, 17.47, 69.73));
  const b = new CameraController();
  b.resize(768, 864);
  b.setBounds(157, 162);
  b.centerOn(135, 128);
  const fit = (views, extras) => {
    r.fitShadowToView(views, extras);
    const c = r.sun.shadow.camera;
    return [c.left, c.bottom, c.right, c.top, c.near, c.far];
  };
  const far = fit(rig(b));
  assert.deepEqual(fit(rig(b), [keep]), far);
  const both = fit(rig(a, b), [keep]);
  assert.ok(margin(r, edge) > 1.5);
  const swapped = fit(rig(b, a), [keep]);
  for (let i=0; i<6; i++) near(both[i], swapped[i], 1e-6);
  assert.deepEqual(fit(rig(b)), far);
});

const donjon = new Box3(new Vector3(2.8, 25, 36.3), new Vector3(21.2, 38, 54.7));

test('Valhalla sun • steady texel pitch on a tight turn under the west eaves', () => {
  const r = sun();
  let width;
  for (let i = 0; i <= 96; i++) {
    const u = (48 - Math.abs(i - 48)) / 48;
    const eye = new Vector3(1.55 + u * .195, 30.556 - .015 * u, 59.025 + .28 * u);
    const v = view(eye, new Vector3(2.77, 30.526, 58.59), false);
    v.camera.fov = 44;
    v.camera.updateProjectionMatrix();
    r.fitShadowToView(rig(v), [donjon, keep]);
    const s = r.sun.shadow.camera;
    const w = s.right - s.left;
    assert.ok(w < 64, 'unnecessarily broad fit at the window');
    near(w, (width ??= w), 1e-6);
  }
});

test('Valhalla sun • corner rays must not cut off a distant aim point or the church roof', () => {
  const r = sun();
  for (const [x, y, z, yaw, range, eyeY] of [
    [110.982, 8.525, 122.171, 1.245, 35, 1.65],
    [108.6, 24.18, 47.81, 1.1, 4, 23.17],
    [28.443, 20.25, 54.552, -1.818, 4, 18.75],
  ]) {
    const goal = new Vector3(x, y, z);
    const eye = new Vector3(x + range * Math.sin(yaw), eyeY, z + range * Math.cos(yaw));
    const v = view(eye, goal);
    v.nearView.focus = eye.clone().lerp(goal, 2.2 / range);
    r.fitShadowToView(rig(v), [donjon, keep]);
    assert.ok(margin(r, goal) > 1.7);
  }
});
