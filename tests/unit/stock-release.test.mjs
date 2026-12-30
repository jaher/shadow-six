// B00 ko_gb. The shoulder sling releases just as the Beret reaches
// full extension. A single shortest-arc turn sweeps through his head.
import { Group, Matrix4, Vector3, BufferGeometry, BufferAttribute } from 'three';
import { MeshBVH } from '../../vendor/three-mesh-bvh/index.module.js';
import { assert, test } from './lib.mjs';
import { withActors } from './actor-fixture.mjs';
import { seedKey } from '../../src/core/mission-ids.js';
import { showPortrait } from '../../src/art/portrait.js';
import { releaseWeapon } from '../../src/art/fallen-weapon.js';
import { knockOut } from '../../src/ai/bcd-enemy.js';

function posed(mesh) {
  const g = mesh.geometry, point = new Vector3();
  const pos = new BufferAttribute(new Float32Array(3 * g.attributes.position.count), 3);
  const body = new BufferGeometry().setAttribute('position', pos).setIndex(g.index);
  return () => {
    for (let i = 0; i < pos.count; i++) {
      mesh.getVertexPosition(i, point).applyMatrix4(mesh.matrixWorld);
      pos.setXYZ(i, point.x, point.y, point.z);
    }
    if (body.boundsTree) body.boundsTree.refit();
    else body.boundsTree = new MeshBVH(body, { indirect: true });
    body.computeBoundingBox();
    return body;
  };
}

test('B00 rifle clears the incoming fist and the Beret during its roll off the shoulder', withActors(async actor => {
  const h = await actor('rifleman_v28', seedKey('b00'), 'ko_gb'), c = await actor('greenberet');
  const scene = new Group(), root = new Group(), lead = new Group(), w = h.weapon;
  const world = { scene, time: 0, groundY: () => 0, events: { emit() {} } };
  const u = { world, x: 8, z: 11, alive: true, state: 'active', weapon: 'rifle', spawn: { heading: -Math.PI/2 } };
  const m = { root, real: { inner: h } };
  scene.add(root, lead); root.add(h.object); lead.add(c.object);
  // Recorded B00 origins after the approach, 60 Hz desktop field view.
  root.position.set(8, .00375553, 11); lead.position.set(8, -.01156465, 12.175);
  root.rotation.y = lead.rotation.y = Math.PI;
  for (const man of [h,c]) {
    // The runtime starts tactical before the near camera arrives.
    // The initial sling solve depends on that first weapon geometry.
    man.autoLOD(40);
    man.setAnim('idle', { fade: 0 });
    man.update(0);
    man.autoLOD(160);
    showPortrait(man, man.info.id, true);
    man.update(0);
    for (let i = 0; i < 26; i++) man.update(1/30);
    for (let i = 0; i < 8; i++) man.update(0);
  }
  const bodies = [posed(c.parts.LOD0), posed(c.parts.headgear)];
  const barrel = new MeshBVH(w.geometry, { indirect: true }), inverse = new Matrix4();
  for (let frame = 0; frame <= 88; frame++) {
    world.time = (frame+1)/60;
    if (frame === 10) c.setAnim('walk', { speed: 2.25 });
    if (frame === 32) c.setAnim('punch', { loop: false });
    if (frame === 50) { knockOut(u, c, world); h.setAnim('dead'); }
    if (frame === 67) c.setAnim('idle');
    h.update(1/60); c.update(1/60); scene.updateMatrixWorld(true);
    releaseWeapon(m,u,0); scene.updateMatrixWorld(true);
    if (frame < 32) continue;
    if (frame === 49) {
      const sling = w.getWorldPosition(new Vector3());
      assert.ok(sling.distanceTo(new Vector3(7.88129, 1.21661, 11.22152)) < .001, 'last armed frame');
    }
    if (frame === 50) {
      const fist = c.bones.hand_r.getWorldPosition(new Vector3());
      assert.ok(fist.distanceTo(new Vector3(8.09352, 1.49667, 11.39033)) < .001, 'punch at contact');
    }
    assert.ok(w.visible);
    inverse.copy(w.matrixWorld).invert();
    for (const pose of bodies) assert.ok(!barrel.intersectsGeometry(pose(), inverse), 'stock at ' + frame);
  }
  assert.ok(w.parent === scene);
}));
