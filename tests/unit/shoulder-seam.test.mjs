import { BufferGeometry, Float32BufferAttribute, Matrix4, Vector3 } from 'three';
import { MeshBVH } from '../../vendor/three-mesh-bvh/index.module.js';
import { showPortrait } from '../../src/art/portrait.js';
import { eachCast } from './actor-fixture.mjs';
import { test, assert } from './lib.mjs';

// Check the visible stock against the animated cloth, including triangles
// spanning the two bones. Also bound the air gap in settled shooting poses.
function probe(mesh, gun) {
  const { position, skinIndex } = mesh.geometry.attributes;
  const ids = [], remap = new Map(), indices = [];
  const source = mesh.geometry.index.array;
  const shoulder = i => /^(spine_03|clavicle_r|upperarm_r|neck_01|Head)$/.test(mesh.skeleton.bones[skinIndex.getX(i)].name);
  for (let i = 0; i < source.length; i += 3) {
    if (!shoulder(source[i]) && !shoulder(source[i + 1]) && !shoulder(source[i + 2])) continue;
    for (let j = i; j < i + 3; j++) {
      const id = source[j];
      if (!remap.has(id)) remap.set(id, ids.push(id) - 1);
      indices.push(remap.get(id));
    }
  }
  const local = new Matrix4(), q = new Vector3();
  const points = new Float32BufferAttribute(ids.length * 3, 3);
  for (const [i, id] of ids.entries()) points.setXYZ(i, position.getX(id), position.getY(id), position.getZ(id));
  const cloth = new MeshBVH(new BufferGeometry().setAttribute('position', points).setIndex(indices));
  const stock = gun.geometry.clone();
  stock.boundsTree = new MeshBVH(stock);
  return (label, seated, gap = .006) => {
    for (const [i, id] of ids.entries()) {
      mesh.getVertexPosition(id, q);
      points.setXYZ(i, q.x, q.y, q.z);
    }
    cloth.refit();
    local.copy(mesh.matrixWorld).invert().multiply(gun.matrixWorld);
    assert.ok(!cloth.intersectsGeometry(stock, local), label + ' inside shoulder');
    if (seated) {
      const near = cloth.closestPointToGeometry(stock, local, {}, {}, .003, gap);
      assert.ok(near && near.distance < gap, label + ' clear of shoulder');
    }
  };
}

test('the No.4 bears on the jacket through recoil and clears the sleeve on release', async () => {
  await eachCast(['sniper'], async (actor, id) => {
    const h = await actor(id, 'm11');
    h.setLOD('LOD0');
    showPortrait(h, id, true);
    const check = probe(h.parts.LOD0, h.weapon);
    for (const [name, fade, frames, samples, pitch = 0] of [
      ['idle', 0, 20, []],
      ['kneel_shoot', .36, 32, [19, 20, 29], 22],
      ['idle', .32, 28, [0, 1]],
      ['go_prone', .28, 54, []],
      ['prone_aim', .28, 38, [11, 13, 14, 35]],
      ['prone_shoot', .06, 12, [7]],
      ['get_up', .25, 54, [0, 1, 2]],
      ['idle', .18, 30, []],
      ['aim', .22, 30, [27]],
      ['shoot', .12, 22, [5]],
      ['reload', .22, 64, [26, 45, 52]],
    ]) {
      h.setAnim(name, { fade, loop: name !== 'go_prone' && name !== 'get_up' });
      h.aimPitch = pitch;
      for (let i = 0; i < frames; ++i) {
        h.update(1 / 60);
        if (!samples.includes(i)) continue;
        h.object.updateMatrixWorld(true);
        check(name + ' ' + i, i >= fade * 60 && name !== 'get_up');
      }
    }
  });
});

test('pulling up mid-stride keeps the No.4 butt outside the right sleeve', async () => {
  await eachCast(['sniper'], async (actor, id) => {
    const h = await actor(id, 'm11');
    h.setLOD('LOD0');
    showPortrait(h, id, true);
    const check = probe(h.parts.LOD0, h.weapon);
    // The worst contacts were between 60 Hz frames near the end
    // of the outward arc, while the support shoulder trails the wrist.
    let count = 0;
    for (const [name, fade, frames] of [
      ['idle', 0, 20], ['kneel_shoot', .36, 32], ['idle', .32, 28],
      ['go_prone', .28, 54], ['crawl', .25, 64], ['prone_aim', .28, 16],
    ]) {
      h.setAnim(name, { fade, loop: name !== 'go_prone' });
      h.aimPitch = name === 'kneel_shoot' ? 22 : 0;
      for (let i = 0; i < frames * 3; ++i) {
        h.update(1 / 180);
        if (name !== 'prone_aim' || !(h.stockPhase > .82 && h.stockPhase < 1)) continue;
        h.object.updateMatrixWorld(true);
        check('support shoulder, stride 64, sample ' + i, false);
        ++count;
      }
    }
    assert.ok(count > 8, 'tested the late handover');
  });
});

test('the tactical No.4 clears the neck when a prone shot breaks into crawl', async () => {
  await eachCast(['sniper'], async (actor, id) => {
    const h = await actor(id, 'm11'), gun = h.weapon;
    const stock = gun.geometry;
    assert.ok(stock.index.count / 3 < 1050, 'tactical triangle budget');
    showPortrait(h, id, true);
    assert.notEqual(gun.geometry, stock);
    showPortrait(h, id, false);
    assert.equal(gun.geometry, stock);
    const shells = ['LOD0','LOD1','LOD2'].map(name => probe(h.parts[name], gun));
    for (const [name, fade, frames, samples, pitch] of [
      ['idle', 0, 32, []],
      ['kneel_shoot', .32, 76, [24, 55], 26],
      ['idle', .21, 52, []],
      ['go_prone', .08, 76, []],
      ['crawl', .1, 32, []],
      ['prone_aim', .16, 50, [47]],
      ['prone_shoot', .1, 36, [10, 18]],
      ['crawl', .14, 40, [1, 2, 3, 4]],
      ['prone_aim', .16, 50, [46]],
      ['get_up', .2, 80, [0, 9]],
    ]) {
      h.setAnim(name, { fade, loop: name !== 'go_prone' && name !== 'get_up' });
      h.aimPitch = pitch || 0;
      for (let i = 0; i < frames; i++) {
        h.update(1 / 120);
        if (!samples.includes(i)) continue;
        h.object.updateMatrixWorld(true);
        const seated = name === 'prone_aim' || name === 'prone_shoot' ||
          (name === 'kneel_shoot' && i === 55);
        shells.forEach((check, lod) => check(name + ' ' + i + ' LOD' + lod, seated, .015));
      }
    }
  });
});
