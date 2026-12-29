
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { BufferGeometry, Matrix4, MeshStandardMaterial, Quaternion, ShaderLib, Vector3 } from 'three';
import { MeshBVH } from '../../vendor/three-mesh-bvh/index.module.js';
import { fitGrip } from '../../src/art/field-grip.js';
import { showPortrait } from '../../src/art/portrait.js';
import { unpackGrip } from '../../src/art/stock-seat.js';
import { eachCast } from './actor-fixture.mjs';
import { assert, test } from './lib.mjs';

// The incoming sleeve used to pass through the skull even while both
// palm anchors were correct. Check the posed body itself: the tactical
// pose is independent of the extra finger and cloth detail on approach.
function avoidFace(mesh) {
  const {attributes:a,index}=mesh.geometry;
  const area=name=>mesh.skeleton.bones.findIndex(b=>b.name===name);
  const head=area('Head'), upper=area('upperarm_l'), fore=area('lowerarm_l');
  const points=a.position.clone(), selected=new Set(), next=new Vector3();
  const part=include=>{
    const faces=[];
    for (let i=0;i<index.count;i+=3) {
      const x=index.getX(i), y=index.getX(i+1), z=index.getX(i+2);
      if (!(include(x)&&include(y)&&include(z))) continue;
      faces.push(x,y,z);
      selected.add(x).add(y).add(z);
    }
    assert.ok(faces.length>100,'missing skinned surface');
    return new MeshBVH(new BufferGeometry().setAttribute('position',points).setIndex(faces));
  };
  const face=part(i=>a.skinIndex.getX(i)===head);
  const cloth=part(i=>a._mask.getY(i)>.5 &&
    (a.skinIndex.getX(i)===upper || a.skinIndex.getX(i)===fore));
  const trunk=new Set(mesh.skeleton.bones.flatMap((b,i)=>
    /^(spine|pelvis)/.test(b.name) ? [i] : []));
  const tunic=part(i=>a._mask.getY(i)>.5 && trunk.has(a.skinIndex.getX(i)));
  const identity=new Matrix4();
  return (label,receive)=>{
    for (const i of selected) {
      mesh.getVertexPosition(i,next);
      points.setXYZ(i,next.x,next.y,next.z);
    }
    if (receive) {
      tunic.refit();
      const clearance=tunic.closestPointToPoint(receive).distance;
      assert.ok(clearance>.047,label+' palm into the tunic '+clearance);
    }
    face.refit();
    cloth.refit();
    const hit=face.bvhcast(cloth,identity,{intersectsTriangles:(a,b)=>a.intersectsTriangle(b)});
    assert.ok(!hit,label+' sleeve caught the face');
  };
}

test('Sniper keeps a seated hand through the turn from carry to trigger and back', async()=>{
  await eachCast(['sniper'],async (actor,id)=>{
    const h=await actor(id,'m11');
    const file=new URL('../../assets/characters/weapons/field-grip.bin',import.meta.url);
    h.rifleGrip=unpackGrip(new Uint8Array(gunzipSync(readFileSync(file))).buffer);
    h.setLOD('LOD0');
    showPortrait(h,id,true);
    const mat=new MeshStandardMaterial();
    const shader={...ShaderLib.standard,uniforms:{}};
    try {
      fitGrip(mat,h.parts.LOD0,h,id)(shader);
      const U=shader.uniforms;
      const body=h.parts.LOD0, skin=body.skeleton;
      const rest=bone=>new Vector3().setFromMatrixPosition(
        skin.boneInverses[skin.bones.indexOf(bone)].clone().invert());
      const wrist=rest(h.bones.hand_r), elbow=rest(h.bones.lowerarm_r);
      const check=avoidFace(body);
      let inspected=0;
      // At 60 Hz a frame can land on either side of the pass. Include
      // the instant both palms close on the wood between those frames.
      const hz=180;
      let received=0, returned=0;
      const passages=new Set();
      for(const [clip,fade,frames] of [
        ['idle',0,20], ['kneel_shoot',.36,32], ['idle',.32,28],
        ['go_prone',.28,54], ['prone_aim',.28,38], ['prone_shoot',.06,12], ['get_up',.25,54],
      ]) {
        h.setAnim(clip,{fade,loop:!['go_prone','get_up'].includes(clip)});
        h.aimPitch=clip==='kneel_shoot'?22:0;
        let previous, lastCuff, lastSupport, lastHead, lastRoll;
        for(let i=0;i<frames*hz/60;i++) {
          h.update(1/hz);
          h.object.updateMatrixWorld(true);
          if (h.stockPhase>.06 && h.stockPhase<.72) {
            // Measure the palm along the middle metacarpal. Finger curl
            // hides a wrist fold when measured at the fingertip instead.
            const world=b=>b.getWorldPosition(new Vector3());
            const joint=world(h.bones.hand_l);
            const fore=joint.clone().sub(world(h.bones.lowerarm_l));
            const palm=world(h.bones.middle_01_l).sub(joint);
            assert.ok(fore.angleTo(palm)<1.10,clip+' support wrist folded at '+i);
          }
          if (h.stockPhase>.20 && h.stockPhase<.94) {
            mat.onBeforeRender();
            const label=clip+' sleeve at '+i;
            // The near hand turns around the stock independently of the
            // bones. A short pressure blend used to turn 35° in one tick.
            if (U.seatFit.value.y>.98 && h.stockPhase<.65) {
              const frame=new Matrix4().extractRotation(U.seatFrame.value[1]);
              const roll=new Quaternion().setFromRotationMatrix(frame);
              if (lastRoll) assert.ok(lastRoll.angleTo(roll)<.24,label+' palm roll');
              lastRoll=roll;
            }
            // Actual palm base in mesh space after the support pose
            // and the pass around the other cuff have been applied.
            const receiving=h.stockPhase>.425 && h.stockPhase<.555;
            const heel=receiving && U.seatWrist.value[1].clone()
              .applyMatrix4(U.seatFrame.value[1]).add(U.seatArc.value[1]);
            check(label,heel);
            if (clip==='prone_aim' && h.stockPhase>.87) {
              const gap=U.target.value[1].distanceTo(U.pivot.value[1]);
              assert.ok(gap<.052,label+' fore-end beyond reach '+gap);
            }
            // A tight shoulder roll can clear the cloth yet jerk the
            // face over 8 cm in one 180 Hz sample without changing gaze.
            const skull=h.bones.Head.getWorldPosition(new Vector3());
            if (lastHead) assert.ok(skull.distanceTo(lastHead)<.032,label+' head travel');
            lastHead=skull;
            assert.ok(U.sleeveMix.value>.999,label+' inactive');
            const cuff=wrist.clone().applyMatrix4(U.sleeveFore.value);
            const shoulderSide=elbow.clone().applyMatrix4(U.sleeveUpper.value);
            const wristSide=elbow.clone().applyMatrix4(U.sleeveFore.value);
            assert.ok(shoulderSide.distanceTo(wristSide)<.001,label+' elbow split');
            // A separate handover arc moves the skinned vertices after
            // the skeleton. The cuff must follow that same pressure pose.
            const pressure=U.seatFit.value.x;
            const palm=new Vector3().setFromMatrixPosition(h.bones.hand_r.matrixWorld)
              .applyMatrix4(body.bindMatrixInverse);
            if (pressure) palm.lerp(U.seatWrist.value[0].clone()
              .applyMatrix4(U.seatFrame.value[0]),pressure);
            palm.addScaledVector(U.seatArc.value[0],U.seatFit.value.z>.5?pressure:1)
              .applyMatrix4(body.matrixWorld);
            assert.ok(cuff.distanceTo(palm)<.001,label+' hand detached');
            if (h.stockPhase>.74) {
              if (lastCuff) assert.ok(lastCuff.distanceTo(cuff)<.06,label+' snap');
              lastCuff=cuff;
              inspected++;
            }
          }
          if (h.stockPhase>.65 && h.stockPhase<.88) {
            // The right wrist used to turn its palm over between two
            // frames while the support hand was carrying the rifle.
            const q=h.weapon.getWorldQuaternion(new Quaternion()).invert()
              .multiply(h.bones.hand_r.getWorldQuaternion(new Quaternion()));
            if (previous) {
              assert.ok(q.angleTo(previous)<.5,clip+' wrist snap at '+i);
            }
            previous=q;
            if (h.stockPhase>.83 && h.stockPhase<.87) {
              mat.onBeforeRender();
              assert.ok(U.seatArc.value[0].length()>.04 && U.gripWeight.value.y>.8,
                clip+' no room for the thumb beneath the optic');
              passages.add(clip);
            }
          }
          if (clip==='get_up' && h.stockPhase>.20 && h.stockPhase<.26) {
            // While the free palm leaves the wood the old wrist was bent
            // through the sleeve and the fingertips could dip below ground.
            const world=b=>b.getWorldPosition(new Vector3());
            const heel=world(h.bones.hand_l), tip=world(h.bones.middle_03_l);
            const fore=heel.clone().sub(world(h.bones.lowerarm_l));
            const hand=tip.clone().sub(heel);
            assert.ok(hand.length()>.15 && fore.angleTo(hand)<1.34,'support wrist folded '+i);
            assert.ok(tip.y>world(h.object).y+.048,'support hand under ground '+i);
          }
          if (!(h.stockPhase>.28 && h.stockPhase<.73)) continue;
          mat.onBeforeRender();
          const p=h.stockPhase;
          const {x,y}=U.gripWeight.value;
          const [dr,dl]=U.target.value.map((t,j)=>t.distanceTo(U.pivot.value[j]));
          const label=clip+' '+i;
          // A high grip weight alone can hide an airborne weapon if
          // the shader has already opened the carrying hand underneath.
          const lift=U.seatArc.value[0].length();
          const supported=x>.94 && dr<.025 && lift<.025 || y>.45 && dl<.09;
          assert.ok(supported,label+' no palm supporting the rifle');
          // Entering reach used to close the supporting hand from fully
          // open to a fist between neighbouring 180 Hz samples.
          if (p<.58) {
            const pressure=U.seatFit.value.y;
            if (lastSupport!=null) {
              assert.ok(Math.abs(lastSupport-pressure)<.44,label+' support palm snap');
            }
            lastSupport=pressure;
          }
          // Keep the carrying pads on their original section of wood
          // while the support wrist comes in from below.
          if (p>.33 && p<.46) assert.ok(Math.abs(h.handShift)<.001,label+' early swivel slide');
          if (p>.43 && p<.49) {
            assert.ok(U.seatSupport.value && U.seatFit.value.y>.99,label+' left palm unprepared');
            assert.ok(Math.abs(h.handShift)<.06,label+' carrying fingers reached the other palm');
            // At this crossing the left index used to disappear into
            // the right sleeve before coming up against the fore-end.
            if (p>.44 && p<.46) {
              const side=new Vector3().setFromMatrixColumn(U.seatGun.value,0).normalize();
              const space=U.seatArc.value[1].dot(side);
              assert.ok(space>.058 && space<.072,label+' off hand crossing the cuff');
            }
            if (clip==='prone_aim') received++;
            if (clip==='get_up') returned++;
          }
          if (p>.61 && p<.66) {
            assert.ok(lift>.11 && y>.8,label+' wrist under the other hand');
          }
        }
      }
      assert.ok(inspected>=16,'both wrist releases sampled');
      assert.ok(passages.size===2,'both approaches under the sight sampled');
      assert.ok(received>=2 && returned>=2,'both handovers sampled');
    } finally { mat.dispose(); }
  });
});

test('the Sniper opens his free hand and sweeps it clear of the muzzle while crawling', async()=>{
  await eachCast(['sniper'],async actor=>{
    const h=await actor('sniper','m11');
    showPortrait(h,'sniper',true);
    const mesh=h.parts.LOD0;
    const {position,_mask}=mesh.geometry.attributes;
    const skin=[];
    for (let i=0;i<position.count;i++) {
      if (position.getX(i)>.4 && _mask.getX(i)>.5) skin.push(i);
    }
    assert.ok(skin.length>100,'no left hand vertices');
    const p=new Vector3(), inv=new Matrix4(), last=new Vector3();
    const base=new Vector3(), tip=new Vector3();
    let moved=false, closest=Infinity, neckGap=Infinity;
    for (const [clip,frames,fade] of [
      ['crawl_idle',18,0], ['crawl',72,.25], ['prone_turn_l',45,.22],
      ['prone_turn_r',45,.22], ['crawl_idle',18,.22],
    ]) {
      h.setAnim(clip,{loop:true,transition:false,fade});
      for (let i=0;i<frames;i++) {
        h.update(1/60);
        h.object.updateMatrixWorld(true);
        const label=clip+' '+i;
        if (clip==='crawl') {
          h.bones.index_01_r.getWorldPosition(tip);
          h.bones.neck_01.getWorldPosition(base);
          neckGap=Math.min(neckGap,tip.distanceTo(base));
        }
        h.bones.middle_03_l.getWorldPosition(tip);
        h.bones.hand_l.getWorldPosition(base);
        assert.ok(tip.distanceTo(base)>.15,label+' curled through the palm');
        if (moved) assert.ok(last.distanceTo(tip)<.075,label+' wrist snap');
        moved=true;
        last.copy(tip);
        inv.copy(h.weapon.matrixWorld).invert();
        let floor=Infinity;
        for (const k of skin) {
          mesh.getVertexPosition(k,p).applyMatrix4(mesh.matrixWorld);
          floor=Math.min(floor,p.y);
          p.applyMatrix4(inv);
          const dz=Math.max(0,.38-p.z,p.z-.83);
          closest=Math.min(closest,p.x*p.x+p.y*p.y+dz*dz);
        }
        assert.ok(floor>=0,label+' hand sank '+floor);
      }
    }
    assert.ok(neckGap>.135 && neckGap<.165,'carrying hand against the collar '+neckGap);
    assert.ok(closest>.025**2 && closest<.075**2,'hand over the barrel '+Math.sqrt(closest));
  });
});

test('Sniper scoops below the carrying hand when interrupted mid-crawl', async()=>{
  await eachCast(['sniper'],async actor=>{
    const h=await actor('sniper','m11');
    const left=new Vector3(), right=new Vector3();
    const check=avoidFace(h.parts.LOD0);
    let passed=0;
    for (const stride of [24,48]) {
      for (const [clip,frames,fade] of [
        ['crawl_idle',20,0],['crawl',stride,.25],['prone_aim',14,.28],
      ]) {
        h.setAnim(clip,{fade,loop:true,transition:false});
        for (let i=0;i<3*frames;i++) {
          h.update(1/180);
          h.object.updateMatrixWorld(true);
          if (clip==='prone_aim' && h.stockPhase>.22 && h.stockPhase<.84) check('stride '+stride+' frame '+i);
          if (clip!=='prone_aim'||!(h.stockPhase>.30 && h.stockPhase<.34)) continue;
          // One palm length of clearance before the knuckles curl up
          // against the stock. Earlier the two palms crossed here.
          h.bones.hand_l.getWorldPosition(left);
          h.bones.hand_r.getWorldPosition(right);
          assert.ok(left.distanceTo(right)>.195,'hands crossed at stride '+stride);
          passed++;
        }
      }
    }
    assert.equal(passed,2,'sampled both interruptions');
  });
});

// Exercise the rapid draw and return, including the pack behind the
// rifle. The wrist reaching the socket doesn't guarantee its fingertips
// took the long way around the side of the canvas bag.
test('Sniper reaches around his pack on the draw and after reloading', async () => {
  await eachCast(['sniper'], async (actor,id) => {
    const h=await actor(id);
    h.setLOD('LOD0');
    const mesh=h.parts.LOD0,pack=h.uniform.kit[0];
    const {attributes:a,index}=mesh.geometry;
    const names=mesh.skeleton.bones.map(b=>b.name);
    const hand=i=>/^(lowerarm|hand|thumb_\d+|index_\d+|middle_\d+|ring_\d+|pinky_\d+)_r$/.test(names[a.skinIndex.getX(i)]);
    const ids=[];
    for(let i=0;i<index.count;i+=3) {
      const tri=index.array.subarray(i,i+3);
      if(tri.some(hand)) ids.push(...tri);
    }
    assert.ok(ids.length>100);
    const palm=new BufferGeometry().setAttribute('position',a.position.clone()).setIndex(ids);
    const fingers=new MeshBVH(palm),bag=new MeshBVH(pack.geometry.clone());
    const points=new Set(ids),v=new Vector3(),local=new Matrix4(),identity=new Matrix4();
    const schedule=[['idle',.18,0],['walk',.5,.18],['run',.75,.15],['idle',.25,.2],
      ['aim',.45,.18],['shoot',.24,.13],['reload',.65,.2],['idle',.3,.2]];
    for(const [name,duration,fade] of schedule) {
      if(!h.setAnim(name,{fade,loop:true,transition:false})) continue;
      for(let tick=0;tick<Math.round(duration*60);tick++) {
        h.update(1/60);
        h.object.updateMatrixWorld(true);
        if((name!=='aim'&&name!=='idle')||tick>12) continue;
        local.copy(pack.matrixWorld).invert().multiply(mesh.matrixWorld);
        for(const i of points) {
          mesh.getVertexPosition(i,v).applyMatrix4(local);
          palm.attributes.position.setXYZ(i,v.x,v.y,v.z);
        }
        fingers.refit();
        const hit=fingers.bvhcast(bag,identity,{intersectsTriangles:(a,b)=>a.intersectsTriangle(b)});
        assert.ok(!hit,`right hand in pack on ${name} frame ${tick}`);
      }
    }
  });
});

// Test the middle of the drop as well as the two settled poses. The
// unloaded knuckles can fold through the wrist in just two 180 Hz
// samples. Once carrying, the visible palm follows the swivel frame.
test('No. 4 descends with the forearm as the Sniper drops to a crawl', async () => {
  await eachCast(['sniper'], async (actor,id) => {
    const h=await actor(id);
    const hand=h.bones.hand_r, elbow=h.bones.lowerarm_r, middle=h.bones.middle_01_r;
    const wrist=new Vector3(),fore=new Vector3(),axis=new Vector3(),frame=new Matrix4();
    const turn=new Quaternion(),previous=new Quaternion();
    let free=0, carrying=0;
    h.setAnim('idle',{transition:false});
    for(let i=0;i<30;i++) h.update(1/60);
    hand.getWorldQuaternion(previous);
    h.setAnim('go_prone',{loop:false,transition:false,fade:.28});
    for(let i=0;i<68;i++) {
      h.update(1/180);
      h.object.updateMatrixWorld(true);
      hand.getWorldPosition(wrist);
      fore.subVectors(wrist,elbow.getWorldPosition(axis)).normalize();
      hand.getWorldQuaternion(turn);
      assert.ok(previous.angleTo(turn)<1.25,'palm flipped '+i);
      previous.copy(turn);
      if(i<=17) {
        middle.getWorldPosition(axis).sub(wrist);
        assert.ok(fore.angleTo(axis)<Math.PI*.55,'free wrist '+i);
        ++free;
      } else if(i>=36&&h.swivelGrip) {
        frame.multiplyMatrices(h.weapon.matrixWorld,h.swivelGrip);
        // Centre of the four knuckle pads relative to the stock wrist.
        axis.set(49,28,84).transformDirection(frame);
        assert.ok(fore.dot(axis)>0,'carrying wrist reversed '+i);
        ++carrying;
      }
    }
    assert.equal(free,18);
    assert.equal(carrying,32);
  });
});

// At handset frame rates a shoulder draw used to turn the wrist the
// better part of half a revolution between two consecutive samples.
test('the Sniper puts a palm around the pack before turning up to aim', async () => {
  await eachCast(['sniper'], async (actor,id) => {
    const h=await actor(id), hand=h.bones.hand_r;
    h.setAnim('idle',{transition:false});
    for(let i=0;i<24;i++) h.update(1/60);
    const previous=hand.getWorldQuaternion(new Quaternion()), next=new Quaternion();
    for(const [action,fade] of [['aim',.36],['idle',.32]]) {
      assert.ok(h.setAnim(action,{loop:true,transition:false,fade}));
      for(let i=0;i<12;++i) {
        h.update(1/24);
        h.object.updateMatrixWorld(true);
        hand.getWorldQuaternion(next);
        assert.ok(previous.angleTo(next)<2.55,action+' wrist snap '+i);
        previous.copy(next);
      }
    }
  });
});

// The simplified tactical body has a wider triangle between the
// heel of the palm and the sleeve. Check every budget as the elbow
// rounds the stock, well before the shooting shoulder takes over.
test('the No. 4 fore-end clears the right cuff through the swivel', async () => {
  await eachCast(['sniper'], async (actor,id) => {
    const h=await actor(id), rifle=new MeshBVH(h.weapon.geometry.clone());
    const p=new Vector3(), gun=new Matrix4();
    const check=['LOD0','LOD1','LOD2'].map(level => {
      const mesh=h.parts[level], {attributes:a,index}=mesh.geometry;
      const fore=mesh.skeleton.bones.findIndex(b=>b.name==='lowerarm_r');
      const sleeve=[];
      for(let i=0;i<index.count;i+=3) {
        const tri=index.array.subarray(i,i+3);
        let corners=0;
        for(const j of tri) if(a.skinIndex.getX(j)===fore) ++corners;
        if(corners>=2) sleeve.push(...tri);
      }
      const vertices=new Set(sleeve);
      assert.ok(vertices.size>10,level+' missing forearm');
      const points=a.position.clone();
      const bvh=new MeshBVH(new BufferGeometry().setAttribute('position',points).setIndex(sleeve));
      return tick=>{
        for(const i of vertices) {
          mesh.getVertexPosition(i,p);
          points.setXYZ(i,p.x,p.y,p.z);
        }
        bvh.refit();
        gun.copy(mesh.matrixWorld).invert().multiply(h.weapon.matrixWorld);
        const hit=bvh.bvhcast(rifle,gun,{intersectsTriangles:(a,b)=>a.intersectsTriangle(b)});
        assert.ok(!hit,level+' right cuff in fore-end at '+tick);
      };
    });
    h.setAnim('idle',{fade:0,loop:true});
    for(let i=0;i<18;++i) h.update(1/180);
    h.setAnim('crawl',{fade:.2,loop:true});
    for(let tick=1;tick<=66;++tick) {
      h.update(1/180);
      if(tick<34) continue;
      h.object.updateMatrixWorld(true);
      for(const verify of check) verify(tick);
    }
  });
});

// Entering aim twice in the same crawl samples a different source
// pose on the second pull. The old wrist crossed 180 degrees on both.
test('the right hand keeps its roll when a moving crawl resumes aim', async () => {
  await eachCast(['sniper'], async (actor,id) => {
    const h=await actor(id), hand=h.bones.hand_r;
    const prev=new Quaternion(), next=new Quaternion();
    for(const [name,fade] of [['idle',0],['crawl',.2],['prone_aim',.2],['crawl',.2],['prone_aim',.2]]) {
      h.setAnim(name,{fade,loop:true});
      for(let tick=0;tick<Math.ceil(180*(.46+fade));++tick) {
        h.update(1/180);
        hand.getWorldQuaternion(next);
        if(fade) assert.ok(next.angleTo(prev)<.86,name+' palm reversal at '+tick);
        prev.copy(next);
      }
    }
  });
});

// A rapid aim while drawing the No.4 used to snap the right wrist
// from the pack-side grip to a planted elbow on the next frame.
test('aim can interrupt the drop without reversing the hand on the swivel', async () => {
  await eachCast([47,55], async (actor, delay) => {
    const h = await actor('sniper'), hand = h.bones.hand_r;
    const advance = n => { for (let i=0; i<n; ++i) h.update(1/180); };
    h.setAnim('idle', { fade: 0, loop: true });
    advance(18);
    h.setAnim('crawl', { fade: .2, loop: true });
    advance(delay);
    assert.equal(h._clipName, 'go_prone');
    const prev = hand.getWorldQuaternion(new Quaternion()), next = new Quaternion();
    h.setAnim('prone_aim', { fade: .2, loop: true });
    for (let tick=0; tick<54; ++tick) {
      h.update(1/180);
      hand.getWorldQuaternion(next);
      assert.ok(next.angleTo(prev) < .65, 'interrupted at '+delay+', tick '+tick);
      prev.copy(next);
    }
    assert.equal(h._clipName, 'prone_aim');
  });
});

// A tap releases the stock before it ever reaches the far hand. Resume
// from that fractional grip on both strokes, even after just one tick.
test('releasing and retaking prone aim preserves the current handover', async () => {
  await eachCast([1, 7, 14], async (actor, delay) => {
    const h = await actor('sniper');
    const hands = [h.bones.hand_l, h.bones.hand_r];
    const advance = (clip,n) => {
      h.setAnim(clip,{fade:clip==='idle' ? 0 : .2, loop:true});
      for (let i=0; i<n; ++i) h.update(1/60);
      h.object.updateMatrixWorld(true);
    };
    advance('idle',24);
    advance('crawl',53);
    advance('prone_aim',delay);
    for (const clip of ['crawl','prone_aim']) {
      const from = h.stockPhase;
      const palms = hands.map(hand => hand.getWorldPosition(new Vector3()));
      advance(clip,1);
      assert.ok(from > 0 && from < 1 && h.stockPhase != null, clip+' at '+delay);
      assert.ok(Math.abs(h.stockPhase-from) < .02, clip+' grip jumped after '+delay);
      for (const [i,hand] of hands.entries()) {
        const travel = palms[i].distanceTo(hand.getWorldPosition(new Vector3()));
        assert.ok(travel < .11, hand.name+' moved '+travel+' on '+clip+' after '+delay);
      }
      if (clip==='crawl') for (let i=1; i<delay; ++i) h.update(1/60);
    }
  });
});
