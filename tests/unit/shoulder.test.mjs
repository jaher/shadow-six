import { test, assert, near } from './lib.mjs';
import * as THREE from 'three';
import { Shoulder, armLimit } from '../../src/engine/shoulder.js';
import { CameraController } from '../../src/engine/camera.js';
import { fitViewFog, HAZE_RANGE } from '../../src/engine/horizon.js';
import { projectedBand } from '../../src/art/portrait.js';
import { restingIdle } from '../../src/art/humanoid-real.js';

const view = { azimuth: 0, elevation: .7, target: new THREE.Vector3(), distance: 150,
  pxPerMeter: () => 80, width: 960, height: 540 };

test('the lens follows prone and kneeling stances smoothly, without changing the horizontal arm', () => {
  const grid = { blockAt: () => 0 };
  const sample = hz => {
    const player = { x:0, z:0, y:2, stance:'crawl' };
    const f = new Shoulder(player,view);
    f.frame(view,.55,grid);
    near(f.focus.y,2.79);
    const x = f.focus.x, z = f.focus.z;
    let y = f.focus.y;
    const step = () => {
      f.frame(view,1/hz,grid);
      assert.ok(Math.abs(f.focus.y-y)*hz < 3.4);
      y = f.focus.y;
      near(f.focus.x,x); near(f.focus.z,z);
    };
    player.kneeling = true;
    for (let j=0; j<hz; j++) step();
    near(y,3.17,.001);
    player.kneeling = false;
    for (let j=0; j<hz/6; j++) step();
    const down = y;
    player.stance = 'stand';
    for (let j=0; j<hz/6; j++) step();
    const up = y;
    for (let j=0; j<hz; j++) step();
    near(y,3.55,.001);
    assert.ok(up > down && down > 2.79);
    return up;
  };
  near(sample(24),sample(120));
});

test('a subject outside the clamped map view comes into frame early without changing the saved target', () => {
  const f = new Shoulder({x:12,z:0},view);
  f.frame(view,.275,{blockAt:()=>0});
  assert.ok(f.focus.x > 11);
  assert.deepEqual(view.target.toArray(),[0,0,0]);
  const point = new THREE.Vector3(12,1.55,0).project(f.camera);
  assert.ok(Math.abs(point.x)<.5 && Math.abs(point.y)<.5);
});

test('the first dolly frame keeps a roof and a ground corner within half a pixel of their tactical positions', () => {
  const v = new CameraController({ config: { yawDeg: 0 } });
  v.resize(1280, 720);
  v.setBounds(200, 200);
  v.setZoom(2);
  v.centerOn(100, 100);
  const points = [[107, 4, 104], [93, 0, 95]];
  const start = points.map(p => v.worldToView(...p));
  const f = v.shoulder = new Shoulder({ x: 100, z: 100 }, v);
  f.frame(v, .00055, { blockAt: () => 0 });
  for (const [i, p] of points.entries()) {
    const q = v.worldToView(...p);
    assert.ok(q.visible && Math.hypot(q.x - start[i].x, q.y - start[i].y) < .5);
  }
});

test('the shadow footprint stays continuous as the camera passes below the treetops', () => {
  for (const [width, height] of [[1280, 720], [360, 740]]) {
    const v = new CameraController();
    v.resize(width, height);
    v.setBounds(200, 200);
    v.setZoom(2);
    v.centerOn(100, 100);
    const f = v.shoulder = new Shoulder({ x: 100, z: 100 }, v);
    const grid = { blockAt: () => 0 };
    let previous = v.groundFootprint(16);
    for (let i = 1; i <= 1000; i++) {
      f.frame(v, .00055, grid);
      const points = v.groundFootprint(16);
      assert.equal(points.length, 4);
      for (const [j, p] of points.entries()) {
        assert.ok(Math.hypot(p.x - previous[j].x, p.z - previous[j].z) < 1);
      }
      previous = points;
    }
  }
});

test('fog at the focus clears monotonically, from the authored harbour, desert and Paris ranges to the shoulder', () => {
  for (const spec of [{ near: 0, far: 560 }, { near: 0, far: 880 }, { near: 280, far: 920 }]) {
    const fog = {};
    let last = THREE.MathUtils.smoothstep(0, spec.near - 60, spec.far);
    const f = new Shoulder({ x: 0, z: 0 }, view);
    for (let i = 0; i <= 100; i++) {
      const t = THREE.MathUtils.smoothstep(i / 100, 0, 1);
      f.mix = i / 100;
      f.frame(view, 0, { blockAt: () => 0 });
      const d = i ? f.camera.position.distanceTo(f.focus) : view.distance;
      const clip = f.camera.far;
      fitViewFog(fog, spec, d, t, clip);
      assert.ok(fog.far > fog.near);
      if (!i) {
        near(fog.near - d, spec.near - 60);
        near(fog.far - d, spec.far);
      }
      if (i) assert.ok(fog.far < clip);
      const weight = THREE.MathUtils.smoothstep(d, fog.near, fog.far);
      assert.ok(weight <= last + 1e-10);
      last = weight;
    }
    near(fog.near, 3.6 + 7);
    near(fog.far, 3.6 + HAZE_RANGE);
  }
});

test('Paris truck corner at z=175 stays clear of the offset camera along the whole film orbit', () => {
  const f = new Shoulder({ x: 106, z: 175 }, view);
  const grid = { cell: .5, blockAt: (x,z) => x >= 107.5 && z >= 175 };
  for (let i = 0; i < 120; i++) {
    const k = Math.sin(i * Math.PI / 119);
    f.yaw = Math.PI / 2 + .18 * k;
    f.pitch = .22 + .05 * k;
    f.frame(view, i ? 1/24 : .6, grid);
    near(f.camera.position.distanceTo(f.focus), 3.6);
    near(Math.hypot(f.focus.x - 106, f.focus.z - 175), .576);
  }
});

test('a side wall catches the lens, approach tracks centimetres and release is frame-rate independent', () => {
  const wall = { cell: .5, blockAt: (x,z) => z >= 2 };
  near(armLimit(wall, 0, 0, .16, 1) - armLimit(wall, 0, .01, .16, 1), .01);
  assert.ok(armLimit({ cell: .5, blockAt: x => x > .5 }, 0, 0, .16, 1) < .5 / .16);
  const clear = { blockAt: () => 0 };
  const sample = (hz) => {
    const f = new Shoulder({ x: 0, z: 0 }, view);
    f.frame(view, .6, clear);
    f.frame(view, 1/hz, wall);
    assert.ok(f.camera.position.z < 2);
    const hit = f.boom;
    f.frame(view, 0, clear);
    near(f.boom, hit);
    for (let i = 0; i < hz / 4; i++) {
      const old = f.boom;
      f.frame(view, 1/hz, clear);
      assert.ok(f.boom > old && f.boom < 3.6);
    }
    return f.boom;
  };
  near(sample(24), sample(60));
});

test('in a narrow passage the camera rises above the pack and stays on the near side of the wall', () => {
  const f = new Shoulder({ x: 0, z: .44 }, view);
  f.frame(view, .6, { cell: .5, blockAt: (x,z) => z >= .5 });
  assert.ok(f.camera.position.y > 2 && f.camera.position.z < .5);
});

test('M03 snow wall: the short lens frames the beret and the approach without crossing cover', () => {
  const grid = { cell: .5, blockAt: (x, z) => z >= 7 };
  const u = { x: 103.5, z: 6.75, y: 0 };
  for (const width of [360, 960, 1280]) {
    const f = new Shoulder(u, view);
    f.yaw = -Math.PI / 18;
    f.frame({ ...view, width }, .6, grid);
    const cam = f.camera;
    assert.ok(f.boom < .03 && cam.position.z < 7);
    for (const point of [new THREE.Vector3(u.x, 1.8, u.z + .2), new THREE.Vector3(u.x + .52, 1.3, u.z - 2.95)]) {
      point.project(cam);
      assert.ok(Math.abs(point.x) < 1 && Math.abs(point.y) < 1 && Math.abs(point.z) < 1);
    }
    const corner = new THREE.Vector3(1, 1, -1).unproject(cam);
    const middle = new THREE.Vector3(0, 0, -1).unproject(cam);
    assert.ok(corner.distanceTo(middle) <= .090001);
  }
});

test('M10 wall: keep both ends of a crawling soldier in frame without tracking his turn', () => {
  const grid = { cell: .5, blockAt: (x, z) => z >= 1 };
  for (const pitch of [.04, .22, .65]) {
    const u = { x: 0, z: 0, stance: 'crawl', heading: 0 };
    const f = new Shoulder(u, view);
    f.pitch = pitch;
    f.frame(view, .6, grid);
    for (const z of [-.84, .84]) {
      const p = new THREE.Vector3(0, .34, z).project(f.camera);
      assert.ok(Math.abs(p.x) < 1 && Math.abs(p.y) < 1 && Math.abs(p.z) < 1);
    }
    const eye = f.camera.position.clone();
    u.heading = Math.PI;
    f.frame(view, 1/60, grid);
    near(eye.distanceTo(f.camera.position), 0);
  }
});

test('M16 post and M15 yard: a slow orbit through a rear corner never snaps the camera to the pivot', () => {
  const post = { cell: .5, blockAt: (x, z) => x >= 24 && x < 24.5 && z >= 35.5 && z < 36 };
  const yard = { cell: .5, blockAt: (x, z) => x >= 255.5 && x < 256.5 && z >= 89.5 && z < 91 };
  for (const [grid, x, z] of [[post, 24.5, 35.5], [yard, 255.4, 90]]) {
    const f = new Shoulder({ x, z }, view);
    for (let i = 0; i <= 3600; i++) {
      f.yaw = i * Math.PI / 1800;
      const s = Math.sin(f.yaw), c = Math.cos(f.yaw), back = Math.cos(f.pitch);
      const dx = s * back + c * .16, dz = c * back - s * .16;
      const last = f.boom;
      f.frame(view, i ? 1/60 : .6, grid);
      const eye = f.camera.position;
      near(eye.x, x + dx * f.boom);
      near(eye.z, z + dz * f.boom);
      assert.ok(!grid.blockAt(eye.x, eye.z));
      if (i) assert.ok(Math.abs(last - f.boom) < .1);
    }
  }
});

test('a camera facing away from a wall holds full length across the joins between cells', () => {
  const grid = { cell: .5, blockAt: x => x < 0 };
  for (const x of [0, .001, .05, .2]) {
    for (let j = 0; j <= 200; j++) near(armLimit(grid, x, j/100, 1, 0), 3.6);
  }
});

test('the shoulder subject keeps its mesh band across pixel-density fluctuations', () => {
  let band = 160;
  for (const focal of [190, 540, 255, 218]) {
    band = projectedBand(3.6, focal, band);
    assert.equal(band, 160);
  }
  for (const [initial, threshold] of [[64, 60], [36, 28]]) {
    band = initial;
    for (const px of [threshold-1, threshold+1, threshold-2]) {
      band = projectedBand(10, px * 10, band);
      assert.equal(band, initial);
    }
  }
});

test('the resting cycle closes the seam, preserves rotation length and leaves the source intact', () => {
  const source = new THREE.AnimationClip('idle', 2.5, [
    new THREE.VectorKeyframeTrack('pelvis.position', [0,1,2.5], [0,1,0, 0,.98,0, 0,.99,0]),
    new THREE.QuaternionKeyframeTrack('Head.quaternion', [0,1,2.5], [0,0,0,1, .6,0,0,.8, .6,0,0,.8]),
  ]);
  const idle = restingIdle(source);
  near(idle.duration, 7.5);
  near(source.tracks[0].times[1], 1);
  near(source.tracks[0].values[4], .98);
  near(idle.tracks[0].values[4], .9968);
  near(idle.tracks[0].values[7], 1);
  const q = new THREE.Quaternion().fromArray(idle.tracks[1].values, 4);
  near(q.length(), 1);
  assert.ok(q.x > 0 && q.x < .15);
  near(idle.tracks[1].values[11], 1);
});
