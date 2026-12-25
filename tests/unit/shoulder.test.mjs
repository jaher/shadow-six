import { test, assert, near } from './lib.mjs';
import * as THREE from 'three';
import { Shoulder, armLimit } from '../../src/engine/shoulder.js';
import { projectedBand } from '../../src/art/portrait.js';
import { restingIdle } from '../../src/art/humanoid-real.js';

const view = { azimuth: 0, elevation: .7, target: new THREE.Vector3(), distance: 150,
  pxPerMeter: () => 80, width: 960, height: 540 };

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
