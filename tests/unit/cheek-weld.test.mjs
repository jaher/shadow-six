// Exercise the shipped movement, not a static shoulder proxy. Run with
// SHOULDER_HZ=120 for a dense pass through the reversible drawing arcs.
import { assert, test } from './lib.mjs';
import { UnitModel } from '../../src/art/unit-model.js';
import { Line3, Object3D, Matrix4, MeshStandardMaterial, Quaternion, ShaderLib, Vector3 } from 'three';
import { MeshBVH } from '../../vendor/three-mesh-bvh/index.module.js';
import { eachCast } from './actor-fixture.mjs';
import { showPortrait } from '../../src/art/portrait.js';
import { fitGrip } from '../../src/art/field-grip.js';

const Hz = Number(process.env.SHOULDER_HZ);
const drivers = ['driver', 'driver_burns'];
const longGuns = ['sniper', 'marine', 'marine_diver', ...drivers];
const turn = (mesh, bone) => {
  const rig = mesh.skeleton;
  const index = rig.bones.indexOf(bone);
  const matrix = bone.matrixWorld.clone().multiply(rig.boneInverses[index]);
  return new Quaternion().setFromRotationMatrix(matrix).normalize();
};

test('the eye keeps the sight and both wrist pivots meet across elevations', async () => {
  await eachCast(longGuns, async (actor, id) => {
    const h = await actor(id);
    showPortrait(h, id, true);
    const { bones, weapon } = h, body = h.parts.LOD0;
    h.object.position.set(21, .37, -5);
    h.object.rotation.y = .73;
    const mat = new MeshStandardMaterial();
    const shader = { uniforms: {}, vertexShader: ShaderLib.standard.vertexShader };
    fitGrip(mat, body, h, id)(shader);
    const { pivot, target, gripWeight } = shader.uniforms;
    const sight = drivers.includes(id) ? new Vector3(0, .080, -.221)
      : id === 'sniper' ? new Vector3(0, .095, -.198) : new Vector3(0, .103, -.096);
    for (const clip of ['aim', 'kneel_shoot', 'reload']) {
      const action = h.setAnim(clip, { fade: 0, loop: false });
      action.paused = true;
      for (const pitch of clip === 'kneel_shoot' ? [-22, -8, 0, 8, 22] : [0]) {
        h.aimPitch = pitch;
        for (const phase of [.01, .4, .75]) {
          action.time = action.getClip().duration * phase;
          h.update(1 / 60);
          h.object.updateMatrixWorld(true);
          const label = [id, clip, pitch, phase].join(' ');
          const eye = h._eyeInHead.clone().applyMatrix4(bones.Head.matrixWorld);
          assert.ok(weapon.worldToLocal(eye).distanceTo(sight) < .003, label + ' eye');
          const neck = turn(body, bones.neck_01), face = turn(body, bones.Head);
          assert.ok(neck.angleTo(face) < .74, label + ' jaw twist');
          mat.onBeforeRender();
          for (const i of [0, 1]) {
            assert.ok(gripWeight.value.getComponent(i) > .98, label + ' grip');
            assert.ok(pivot.value[i].distanceTo(target.value[i]) < .004, label + ' wrist ' + i);
          }
        }
      }
    }
    mat.dispose();
  });
});


// A drawing stock can clear every joint yet still catch the cloth between
// them. Refit on skinned vertices and classify contact by the three corners.
function moving(mesh, buttEnd = null) {
  const bvh = new MeshBVH(mesh.geometry.clone());
  const { position, skinIndex } = bvh.geometry.attributes;
  const indices = bvh.geometry.index, point = new Vector3();
  const touch = new Line3();
  const bone = i => mesh.skeleton.bones[skinIndex.getX(indices.getX(i))].name;
  return (gun, rifle, label) => {
    for (let i = 0; i < position.count; i++) {
      mesh.getVertexPosition(i, point);
      position.setXYZ(i, point.x, point.y, point.z);
    }
    bvh.refit();
    const local = new Matrix4().copy(mesh.matrixWorld).invert().multiply(rifle.matrixWorld);
    const inv = buttEnd == null ? null : local.clone().invert();
    // The BVH walker is non-reentrant. Let it release its traversal
    // stacks before reporting a contact to the test runner.
    let crossing;
    bvh.bvhcast(gun, local, {
      intersectsTriangles(a, b, i) {
        if (!a.intersectsTriangle(b, touch)) return false;
        const j = i * 3, joint = bone(j + 1) === bone(j + 2) ? bone(j + 1) : bone(j);
        // Only the rear of a braced stock may seat in the shoulder.
        if (inv && /^(upperarm_r|clavicle_r|spine_03)$/.test(joint)) {
          touch.applyMatrix4(inv);
          if (Math.max(touch.start.z, touch.end.z) < buttEnd) return false;
          crossing = 'deep stock ' + joint;
          return true;
        }
        // The butt meets the shooting shoulder and fingers close around the stock.
        if (/^(?:spine_03|(?:hand|thumb|index|middle|ring|pinky)_.*)$/.test(joint)) return false;
        crossing = joint;
        return true;
      },
    });
    assert.ok(!crossing, label + ' ' + crossing);
  };
}

test('raise and lower without sweeping the cheek or snapping level on release', async () => {
  const rate = Hz || 60;
  for (const id of Hz ? longGuns : ['sniper', 'marine', 'driver', 'driver_burns']) {
    await eachCast(Hz ? [false, true] : [id === 'marine' || id === 'driver_burns'], async (actor, near) => {
      const h = await actor(id);
      if (near) showPortrait(h, id, true);
      const body = h.parts.LOD0, check = moving(body, drivers.includes(id) ? -.22 : null);
      const gun = new MeshBVH(h.weapon.geometry.clone());
      let face = null;
      for (const pitch of Hz ? [-22, 0, 22] : [id === 'marine' ? -22 : 22]) {
        for (const [name, duration] of [['idle', 0], ['kneel_shoot', .36], ['idle', .32]]) {
          h.setAnim(name, { fade: duration, loop: true });
          h.aimPitch = name === 'kneel_shoot' ? pitch : 0;
          for (let tick = 0; tick < Math.ceil((duration + .15) * rate); tick++) {
            h.update(1 / rate);
            h.object.updateMatrixWorld(true);
            const label = [id, near, name, pitch, tick].join(' ');
            const next = turn(body, h.bones.Head);
            if (face) assert.ok(next.angleTo(face) * rate < 7, label + ' sharp turn');
            face = next;
            if (Hz || (tick === 0 || tick === 12 || tick % 5 === 4)) check(gun, h.weapon, label);
          }
        }
      }
    });
  }
});

test('the Sniper clears the raised shoulder between 60 Hz keys, in both directions', async () => {
  await eachCast(['sniper'], async (actor, id) => {
    const h = await actor(id);
    showPortrait(h, id, true);
    const check = moving(h.parts.LOD0);
    const gun = new MeshBVH(h.weapon.geometry.clone());
    for (const [clip, fade, first, last] of [['idle',0,0,18], ['kneel_shoot',.36,34,62], ['idle',.32,0,9]]) {
      h.setAnim(clip, { fade, loop:true });
      h.aimPitch = clip === 'kneel_shoot' ? 22 : 0;
      for (let tick=0; tick<last; ++tick) {
        h.update(1/120);
        h.object.updateMatrixWorld(true);
        if (tick>=first) check(gun,h.weapon,id+' '+clip+' '+tick);
      }
    }
  });
});

async function restSequence(sequence, duration, actors = ['sniper', 'marine', 'marine_diver'], guardStock = 0) {
  const every = Number(process.env.PRONE_FIT_HZ), hz = every || 60;
  for (const id of actors) {
    const driver = drivers.includes(id);
    const close = driver ? (id === 'driver') === (duration > .2)
      : duration > .2 ? id !== 'marine' : id !== 'sniper';
    await eachCast(every ? [false, true] : [close], async (actor, near) => {
      const h = await actor(id);
      if (near) showPortrait(h, id, true);
      h.guardStock = guardStock;
      const { weapon, bones } = h, body = h.parts.LOD0;
      const check = moving(body, driver ? -.22 : id === 'sniper' ? -.27 : -.18);
      const tactical = driver && !near ? moving(h.parts.LOD2, -.22) : null;
      const gun = new MeshBVH(weapon.geometry.clone());
      const sight = driver ? new Vector3(0, .080, -.227) : id === 'sniper' ? new Vector3(0, .095, -.221)
        : new Vector3(0, .103, id === 'marine' ? -.096 : -.113);
      const mat = new MeshStandardMaterial();
      const shader = { uniforms: {}, vertexShader: ShaderLib.standard.vertexShader };
      fitGrip(mat, body, h, id)(shader);
      const { pivot, target, gripWeight } = shader.uniforms;
      const point = new Vector3();
      let prev = null, lastTransition = false;
      for (const name of sequence) {
        // UnitModel plays and retimes these transitions for the Driver.
        // The Sniper and Marine queue theirs in their animation runtime.
        const down = name === 'go_prone', up = name === 'get_up', transition = down || up;
        const seconds = down ? .5 : .6;
        const timeScale = transition ? h.clip(name).duration / seconds : 1;
        const fade = down ? .08 : up || lastTransition ? .1 : prev ? .2 : 0;
        h.setAnim(name, { loop: !transition, timeScale, fade });
        const ticks = Math.ceil(hz * (transition ? seconds - .08 : fade + duration));
        lastTransition = transition;
        for (let tick = 1; tick <= ticks; ++tick) {
          h.update(1 / hz);
          h.object.updateMatrixWorld(true);
          const label = [id, near, name, tick].join(' ');
          const face = turn(body, bones.Head);
          if (prev) assert.ok(face.angleTo(prev) * hz < 12, label + ' head snap');
          prev = face;
          if (!(every || [1, 3, 6, 11, 15, 27, 35, ticks].includes(tick))) continue;
          check(gun, weapon, label);
          if (tactical) tactical(gun, weapon, label + ' low');
          let low = Infinity, side = Infinity;
          const local = h.object.matrixWorld.clone().invert().multiply(weapon.matrixWorld);
          for (let i = 0; i < weapon.geometry.attributes.position.count; ++i) {
            low = Math.min(low, weapon.getVertexPosition(i, point).applyMatrix4(local).y);
            side = Math.min(side, point.x);
          }
          assert.ok(low >= 0, label + ' below floor by ' + (-low));
          if (guardStock && name === 'crawl_idle' && tick === ticks)
            assert.ok(side > -.54, label + ' stock crossing the crawl lane ' + side);
          if (transition || h._clipName !== name || tick < .35 * hz || name === 'idle') continue;
          const aiming = name.startsWith('prone_');
          mat.onBeforeRender();
          if (aiming) {
            const eye = h._eyeInHead.clone().applyMatrix4(bones.Head.matrixWorld);
            assert.ok(weapon.worldToLocal(eye).distanceTo(sight) < .003, label + ' eye');
          }
          for (let i = 0; i < (aiming ? 2 : 1); ++i) {
            assert.ok(gripWeight.value.getComponent(i) > .98, label + ' grip');
            assert.ok(pivot.value[i].distanceTo(target.value[i]) < .004, label + ' wrist ' + i);
          }
        }
      }
      mat.dispose();
    });
  }
}

test('a prone rifle clears a passing squadmate and can still roll past the cheek', async () => {
  const root = new Object3D(), h = {};
  root.position.set(38, 0, 1);
  const u = { alive:true, stance:'crawl', y:0 };
  const peer = { alive:true, stance:'crawl', x:36.64, z:1.37, y:0 };
  u.world = { commandos:[u, peer] };
  const model = { root, real:{ inner:h }, unit:u, clip:'crawl_idle' };
  const update = dt => UnitModel.prototype._aimRifle.call(model, dt);
  update(1/60);
  assert.equal(h.guardStock, 1);
  peer.y = 3;
  update(1/60);
  assert.ok(h.guardStock > .6 && h.guardStock < 1, 'ease out when the lane opens');
  update(.8);
  assert.equal(h.guardStock, 0, 'another floor');
  peer.y = 0;
  root.rotation.y = Math.PI;
  update(.8);
  assert.equal(h.guardStock, 0, 'behind the Sniper');
  // The prone turn can still be catching up with the simulation.
  model._pg = { visYaw:0 };
  update(.8);
  assert.ok(h.guardStock > .99);
  await restSequence(['idle', 'crawl_idle', 'prone_aim', 'prone_shoot', 'crawl_idle'], .48, ['sniper'], h.guardStock);
});

test('prone carry, shoot and rise keep the eye, wrists, stock and floor aligned', async () => {
  await restSequence(['idle', 'crawl', 'prone_aim', 'prone_shoot', 'crawl_idle', 'idle'], .46);
});

test('changing aim during a crawl and rising straight from aim clear the cheek and sleeve', async () => {
  await restSequence(['idle', 'crawl', 'prone_aim', 'crawl', 'prone_aim', 'idle'], .1);
});

test('the Thompson clears the right sleeve and shoulder through repeated SMG recoil', async () => {
  await eachCast(drivers, async (actor, id) => {
    const h = await actor(id);
    showPortrait(h, id, true);
    const check = moving(h.parts.LOD0, -.22);
    const gun = new MeshBVH(h.weapon.geometry.clone());
    for (const name of ['idle', 'aim', 'shoot', 'aim', 'kneel_shoot', 'reload', 'idle']) {
      const fade = name === 'idle' && !h.animClip ? 0 : .2;
      h.setAnim(name, { loop:true, fade });
      const rate = Hz || 30;
      for (let k = 1; k <= Math.ceil(rate * (fade + .34)); ++k) {
        h.update(1 / rate);
        h.object.updateMatrixWorld(true);
        if (Hz || k % 4 === 2) check(gun, h.weapon, [id, name, k].join(' '));
      }
    }
  });
});

test('both Driver loadouts keep the Thompson above the ground and outside the face and sleeves', async () => {
  await restSequence(['idle', 'go_prone', 'crawl', 'crawl_idle', 'prone_aim', 'prone_shoot_smg', 'crawl_idle', 'get_up', 'idle'], .46, drivers);
  await restSequence(['idle', 'go_prone', 'crawl', 'prone_aim', 'crawl', 'prone_aim', 'get_up', 'idle'], .1, drivers);
});
