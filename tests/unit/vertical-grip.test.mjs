import { BufferGeometry, Matrix4, Vector3 } from 'three';
import { MeshBVH } from '../../vendor/three-mesh-bvh/index.module.js';
import { fitWeapon } from '../../src/art/field-arms.js';
import { gripFrames } from '../../src/art/field-grip.js';
import { showPortrait } from '../../src/art/portrait.js';
import { eachCast } from './actor-fixture.mjs';
import { assert, test } from './lib.mjs';

// Skin each pad into the gun frame as in the close-detail vertex shader.
// A wrist pivot alone cannot catch a thumb through the drum or an index
// finger pinching through the bow of the trigger guard.
function checkHand(body, gun, side, carrying) {
  const { skeleton, geometry, bindMatrix } = body;
  const { position, skinIndex, skinWeight } = geometry.attributes;
  const pose = gripFrames(skeleton, 'thompson', carrying);
  const frames = skeleton.bones.map((_,i) => new Matrix4().fromArray(pose, i*16));
  const surface = position.clone(), faces = [], pads = new Map(), hand = new Set();
  const point = new Vector3(), p = point.clone(), base = point.clone();
  for (let i=0; i<position.count; ++i) {
    const name = skeleton.bones[skinIndex.getX(i)].name;
    if (!/^(hand|thumb|index|middle|ring|pinky)_/.test(name) || !name.endsWith(side)) continue;
    const key = name.split('_')[0];
    base.fromBufferAttribute(position,i).applyMatrix4(bindMatrix);
    point.set(0,0,0);
    for (let c=0; c<4; ++c) {
      const weight = skinWeight.getComponent(i,c);
      if (weight) point.addScaledVector(p.copy(base).applyMatrix4(frames[skinIndex.getComponent(i,c)]),weight);
    }
    surface.setXYZ(i,point.x,point.y,point.z);
    hand.add(i);
    const d = gun.closestPointToPoint(point,{}).distance;
    pads.set(key, Math.min(d, pads.get(key) ?? Infinity));
  }
  const index = geometry.index.array;
  for (let i=0; i<index.length; i+=3) {
    if (hand.has(index[i]) && hand.has(index[i+1]) && hand.has(index[i+2])) {
      faces.push(index[i],index[i+1],index[i+2]);
    }
  }
  assert.ok(faces.length>10000);
  assert.equal(pads.size,6);
  for (const [pad,d] of pads) assert.ok(d<.003,side+' '+pad+' floats by '+d);
  const skin = new MeshBVH(new BufferGeometry().setAttribute('position',surface).setIndex(faces));
  const hit = skin.bvhcast(gun,new Matrix4(),{intersectsTriangles:(a,b) => a.intersectsTriangle(b)});
  assert.ok(!hit,side+' penetrates the Thompson, carry '+carrying);
}

test('the Driver reaches the fixed vertical grip without sliding into the drum', async () => {
  await eachCast(['driver','driver_burns'], async (actor,id) => {
    const h = await actor(id,'m11');
    showPortrait(h,id,true);
    h.setLOD('LOD0');
    fitWeapon(h);
    const gun = new MeshBVH(h.weapon.geometry.clone());
    for (const pose of ['aim','shoot','kneel_shoot','prone_aim','prone_shoot_smg']) {
      assert.ok(h.setAnim(pose,{fade:0,loop:true}));
      for (let i=0; i<58; ++i) h.update(1/60);
      assert.equal(h.weaponName,'thompson');
      assert.ok(Math.abs(h.foreEndSlide) < .001, pose+' slid off the handle');
      const wrist = h.bones.hand_l.getWorldPosition(new Vector3());
      h.weapon.worldToLocal(wrist);
      const seat = new Vector3(.074,-.068,.141);
      assert.ok(wrist.distanceTo(seat)<.004, pose+' missed support wrist');
    }
    checkHand(h.parts.LOD0,gun,'l',false);
    checkHand(h.parts.LOD0,gun,'r',false);
    checkHand(h.parts.LOD0,gun,'r',true);
  });
});
