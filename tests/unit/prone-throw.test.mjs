import { BufferGeometry, Group, MathUtils, Matrix4, Quaternion, Vector3 } from 'three';
import { MeshBVH } from '../../vendor/three-mesh-bvh/index.module.js';
import { BoneGuard } from '../../src/art/pose-blend.js';
import { handFrame, palmPoint } from '../../src/art/characters/commandos_a/ca_ik.js';
import { proneLaunch, proneStock, proneThrow } from '../../src/art/prone-throw.js';
import { showPortrait } from '../../src/art/portrait.js';
import { eachCast } from './actor-fixture.mjs';
import { assert, test } from './lib.mjs';

// A belt pouch can touch the ground with the actual knee still in the air.
// Measure the trouser strip around each knee, the toes or fins, and the
// planted elbow and glove, in the grade under the live skinned vertices.
function contacts(h,body,ground,id,armed) {
  const mesh = h.parts.LOD0, si = mesh.geometry.attributes.skinIndex;
  const p = new Vector3(), near = [1,1,1,1,1,1];
  const knees = ['calf_l','calf_r'].map(k => body.worldToLocal(h.bones[k].getWorldPosition(p)).z);
  for (let i=0;i<si.count;i++) {
    const name = mesh.skeleton.bones[si.getX(i)].name, side = +name.endsWith('_r');
    const slot = /^(thigh|calf)_/.test(name) ? side : /^(foot|ball)_/.test(name) ? 2+side :
      !side && /^(upperarm|lowerarm)_/.test(name) ? 4 :
      !side && /^(hand|thumb|index|middle|ring|pinky)_/.test(name) ? 5 : -1;
    if (slot<0) continue;
    mesh.getVertexPosition(i,p).applyMatrix4(mesh.matrixWorld);
    const gap = p.y-ground(p.x,p.z);
    if (slot<2 && Math.abs(body.worldToLocal(p).z-knees[side])>.1) continue;
    near[slot] = Math.min(near[slot],gap);
  }
  for (const [i,gap] of near.entries()) {
    if (armed && i===5) assert.ok(gap>0,id+' left fingers below stock');
    else assert.ok(gap>=-.001 && gap<.01,
      id+' '+['left knee','right knee','left toe','right toe','elbow','palm'][i]+' gap '+gap);
  }
}

// Use the skinned fingers and the two cuffs, including the broad
// tactical triangles. The stock stays attached to its existing wrist.
function stockProbe(h,id) {
  const w = h.weapon, gun = new MeshBVH(w.geometry.clone());
  const relative = new Matrix4(), p = new Vector3();
  const arms = ['LOD0','LOD1','LOD2'].map(level => {
    const mesh = h.parts[level], {attributes,index} = mesh.geometry;
    const corners = [], points = attributes.position.clone();
    const names = mesh.skeleton.bones.map(o=>o.name);
    const limb = i=>names[attributes.skinIndex.getX(i)];
    for (let i=0;i<index.count;i+=3) {
      const tri = index.array.subarray(i,i+3);
      if (tri.every(j=>/^(hand|thumb|index|middle|ring|pinky|lowerarm|upperarm)_/.test(limb(j)))) corners.push(...tri);
    }
    const arm = new MeshBVH(new BufferGeometry().setAttribute('position',points).setIndex(corners));
    const vertices = new Set(corners);
    return (tick,side) => {
      const label = id+' '+level+' tick '+tick;
      const onBarrel = side==='_l' && h.weaponName==='thompson';
      let nearest = Infinity, palm = Infinity;
      relative.copy(w.matrixWorld).invert().multiply(mesh.matrixWorld);
      for (const j of vertices) {
        mesh.getVertexPosition(j,p).applyMatrix4(relative);
        points.setXYZ(j,p.x,p.y,p.z);
        const name = limb(j);
        if (side && name.endsWith(side) && !name.includes('arm')) {
          const hit = gun.closestPointToPoint(p,{},0,Math.min(nearest,.015));
          if (hit) nearest = Math.min(nearest,hit.distance);
          if (onBarrel && name==='hand_l' && p.z>.28 && p.z<.355) {
            const support = gun.closestPointToPoint(p,{},0,Math.min(palm,.01));
            if (support) palm = Math.min(palm,support.distance);
          }
        }
      }
      arm.refit();
      const cross = arm.bvhcast(gun,relative.identity(),{intersectsTriangles:(a,b)=>a.intersectsTriangle(b)});
      assert.ok(!cross,label+' crossed long gun');
      if (onBarrel) assert.ok(palm<.006,label+' left palm off fore-end '+palm);
      if (side) assert.ok(nearest<.009,label+' palm '+side+' gap '+nearest);
    };
  });
  return (tick,side,ground) => {
    const a = w.geometry.attributes.position;
    let gap = Infinity, reach = 0;
    const contact = new Vector3();
    for (let i=0;i<a.count;i++) {
      p.fromBufferAttribute(a,i).applyMatrix4(w.matrixWorld);
      const d = p.y-ground(p.x,p.z);
      gap = Math.min(gap,d);
      if (d<.004) {
        if (!reach) { contact.copy(p); reach = .0001; }
        else reach = Math.max(reach,p.distanceTo(contact));
      }
    }
    assert.ok(gap>=0,id+' stock in ground at '+tick);
    if (side) assert.ok(gap<.004 && reach>.28,id+' balanced on end at '+tick+' support '+reach);
    for (const check of arms) check(tick,side);
  };
}

test('prone side throws keep a loaded forearm and knees through the last held tick, even on a bank',async () => {
  await eachCast(['sapper','greenberet','sniper','driver','driver_burns','marine','marine_diver',
    'spy','spy_disguise','grethe','grethe_aux','tonino'],async (actor,id) => {
    const h = await actor(id), b = h.bones, root = new Group(), body = new Group();
    const long = ['sniper','driver','driver_burns','marine','marine_diver'].includes(id);
    body.add(h.object);
    root.add(body);
    h.setAnim(h.guest?.alias?.crawl_idle || (long ? 'crawl_idle' : 'crawl_idle_unarmed'),{fade:0});
    h.update(.2);
    root.updateMatrixWorld(true);
    const hand = b.hand_r, guard = new BoneGuard(), out = new Vector3();
    const part = { anchor:hand.worldToLocal(palmPoint(b,'r',-1,id==='sapper' ? .049 : .031)) };
    const grade = (x,z) => .08*(x-10)-.127*(z-10);
    // The step probe already pitches and lifts the outer root on a bank.
    // Only the guarded visual child may compensate during the throw.
    root.position.set(10,.078,10);
    const m = {real:{inner:h},unit:{},root,_guard:guard,_body:()=>body,_proneGround:()=>({groundY:grade})};
    const n = id==='sapper' ? 41 : 23;
    const verify = long && stockProbe(h,id);
    const parked = long && h.weapon.position.clone();
    const pos = name=>b[name].getWorldPosition(new Vector3());
    let prev, prior, release;
    for (let i=1;i<=n+(long ? 31 : 17);i++) {
      const phase = Math.min(i/n,1), age = Math.max(0,i-n)/60;
      const yaw = 2.53*MathUtils.smoothstep(phase,0,.84);
      root.rotation.set(-.052,yaw,0,'YXZ');
      root.updateMatrixWorld(true);
      const before = root.matrixWorld.clone();
      const expected = proneLaunch(m,new Vector3());
      const weight = MathUtils.smoothstep(phase,0,.25)*(1-MathUtils.smoothstep(age,.26,.56));
      proneThrow(m,part,phase,age,weight,out);
      if (verify) {
        h.object.updateMatrixWorld(true);
        proneStock(m,phase,1-MathUtils.smoothstep(age,.426,.56));
        if (i===n || i===n+23) verify(i,i===n ? '_l' : '_r',grade);
        if (i===3 || i===n+27 || i===n+30) verify(i,null,grade);
      }
      const w = pos('hand_r'), e = pos('lowerarm_r');
      const palm = pos('middle_01_r').sub(w), fore = w.clone().sub(e);
      const local = body.worldToLocal(w.clone());
      const rotation = body.getWorldQuaternion(new Quaternion()).invert().multiply(hand.getWorldQuaternion(new Quaternion()));
      if (i>=Math.ceil(n*.27)) {
        assert.ok(body.worldToLocal(pos('Head')).y<.38,id+' rose from crawl');
        assert.ok(palm.angleTo(fore)<Math.PI/3,id+' overbent the wrist');
        assert.ok(Math.abs(fore.length()-hand.position.length())<1e-5,id+' stretched the forearm');
        if (prev) {
          assert.ok(local.distanceTo(prev)<.13,id+' hand jumped '+i);
          assert.ok(rotation.angleTo(prior)<.48,id+' wrist flipped '+i);
        }
        prev=local;
        prior=rotation;
      }
      if (i===Math.round(.6*n) || i===n) contacts(h,body,grade,id,long);
      if (i===n) {
        release = hand.localToWorld(part.anchor.clone());
        assert.ok(release.distanceTo(expected)<.001,id+' missed visual launch');
      }
      if (i>=n) assert.ok(out.distanceTo(release)<.001,id+' drifting launch after release');
      assert.ok(root.matrixWorld.equals(before),id+' changed root');
      guard.restore();
      if (long) assert.ok(h.weapon.position.equals(parked) && h.weapon.parent===hand,id+' leaked stock');
      assert.ok(body.position.length()<1e-6 && Math.abs(body.quaternion.w-1)<1e-6,id+' leaked grade');
    }
  });
});

// The Thompson used to start and finish upside down. At rest only a
// pinky was close to the muzzle and the near drum cut into the ground.
test('both Drivers roll the Thompson onto its side and brace the barrel on either weapon mesh',async () => {
  await eachCast(['driver','driver_burns'],async (actor,id) => {
    const h = await actor(id), w = h.weapon, root = new Group(), body = new Group();
    body.add(h.object);
    root.add(body);
    h.setAnim('crawl_idle',{fade:0});
    h.update(.2);
    root.updateMatrixWorld(true);
    const guard = new BoneGuard(), out = new Vector3(), hand = h.bones.hand_r;
    const part = {anchor:hand.worldToLocal(palmPoint(h.bones,'r',-1,.031))};
    const grade = ()=>0;
    const m = {real:{inner:h},unit:{},root,_guard:guard,_body:()=>body,_proneGround:()=>({groundY:grade})};
    for (const near of [false,true]) {
      showPortrait(h,id,near);
      const verify = stockProbe(h,id);
      for (const i of [0,2.5,3,4,23,46,48.6,52,53,54,55,56,57]) {
        const phase = Math.min(i/23,1), age = Math.max(0,i-23)/60;
        const weight = MathUtils.smoothstep(phase,0,.25)*(1-MathUtils.smoothstep(age,.26,.56));
        if (i) proneThrow(m,part,phase,age,weight,out);
        h.object.updateMatrixWorld(true);
        proneStock(m,phase,1-MathUtils.smoothstep(age,.426,.56));
        verify(i,i===23 ? '_l' : i===46 ? '_r' : null,grade);
        // Once the support fingers leave the tube the near shader
        // needs its right wrist inside the fitted grip radius.
        if (i>=53) {
          const wrist = w.worldToLocal(hand.getWorldPosition(new Vector3()));
          assert.ok(wrist.distanceTo(new Vector3(-.101,-.022,.187))<.04,
            id+' hand left a moving Thompson at '+i);
        }
        const side = new Vector3(1,0,0).transformDirection(w.matrixWorld);
        assert.ok(side.y<-.93,id+' rolled past its side at '+i);
        if (i===23 || i===46) {
          const {n} = handFrame(h.bones,'l',1);
          assert.ok(side.dot(n)>.9,id+' support hand facing away from the barrel');
          const tip = h.bones.middle_03_l.getWorldPosition(new Vector3());
          assert.ok(tip.distanceTo(h.bones.hand_l.getWorldPosition(new Vector3()))>.14,
            id+' held a closed fist above the barrel');
        }
        guard.restore();
      }
    }
  });
});
