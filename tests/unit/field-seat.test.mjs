import { gripShape } from './grip-shape.mjs';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { extendGrip, stockSeat, unpackGrip } from '../../src/art/stock-seat.js';
import { fitGrip, gripFrames } from '../../src/art/field-grip.js';
import { test, assert } from './lib.mjs';
import { Box3, MathUtils, MeshStandardMaterial, ShaderLib, Vector3, BufferGeometry, BufferAttribute, Matrix4, Quaternion } from 'three';
import { MeshBVH } from '../../vendor/three-mesh-bvh/index.module.js';
import { eachCast } from './actor-fixture.mjs';
import { showPortrait } from '../../src/art/portrait.js';
import { peopleCurves } from '../../src/art/curved-mesh.js';
import { limbUniforms } from '../../src/art/limb.js';
import { measureHand } from '../../src/art/knuckles.js';

const table=new URL('../../assets/characters/weapons/field-grip.bin',import.meta.url);
const read=()=>unpackGrip(new Uint8Array(gunzipSync(readFileSync(table))).buffer);

// Check both ends of the support hand's travel on the actual indexed
// body, plus the alternate right palm over the swivel while crawling.
test('No. 4 field grip keeps the ten pads seated on the stock and clear of the guard', async () => {
  await eachCast(['sniper'], async (actor,id) => {
    const h=await actor(id,'m11');
    h.rifleGrip=read();
    h.setLOD('LOD0');
    const a=h.setAnim('aim',{fade:0,loop:false});
    a.paused=true;
    a.time=.4*a.getClip().duration;
    for(let i=0;i<20;i++)h.update(1/60);
    h.object.updateMatrixWorld(true);
    const left=peopleCurves.remaining, body=h.parts.LOD0, original=body.geometry;
    const raw=original.attributes.position.count, source=h.rifleGrip.source;
    assert.equal(original.userData.wearerVertices,source);
    assert.ok(raw>source,'the issued braces are missing');
    function checkBraces(slots) {
      assert.ok(slots.array.subarray(source,raw).every(id=>id===0),'webbing bound to a fingertip');
    }
    try {
      let full;
      for(const room of [88000, 0]) {
        peopleCurves.remaining=room;
        showPortrait(h,id,true);
        const count=body.geometry.index.count;
        if (room) full=count;
        else assert.ok(count<full*.5,'selective fit must stay below half a full body');
        const slots=body.geometry.attributes.stockSlot;
        checkBraces(slots);
        if (room) {
          // Pressure entries on subdivided edges follow the new raw
          // vertex list. Check all IDs, including the first edge.
          const first=body.skeleton.bones.length*4;
          h.rifleGrip.ids.forEach((id,i)=>{
            const at=id<source ? id : id+raw-source;
            assert.equal(slots.getX(at),first+i);
          });
        }
        checkContacts(h,body);
        showPortrait(h,id,false);
        assert.equal(body.geometry,original);
        assert.equal(peopleCurves.remaining,room);
      }
      showPortrait(h,id,true,false,false,true);
      const small=body.geometry.attributes.stockSlot;
      assert.equal(small.count,raw);
      checkBraces(small);
      assert.equal(small.array.filter(Boolean).length,h.rifleGrip.ids.filter(i=>i<source).length);
      assert.ok(!original.attributes.stockSlot,'never write into a shared tactical mesh');
    } finally {
      showPortrait(h,id,false);
      peopleCurves.remaining=left;
    }
  });

  function checkContacts(h,body) {
    const {position,stockSlot:P}=body.geometry.attributes;
    const {tips}=measureHand(body);
    const field=h.portrait.held.mesh.geometry.clone().scale(1000,1000,1000);
    const stock=new MeshBVH(field);
    const indices=[],I=body.geometry.index.array,ids=[];
    const rest=new Vector3(),point=new Vector3();
    for (let i=0;i<P.count;i++) if(P.getX(i))ids.push(i);
    const hands=new Set(ids);
    for(let k=0;k<I.length;k+=3)if(hands.has(I[k])&&hands.has(I[k+1])&&hands.has(I[k+2]))indices.push(I[k],I[k+1],I[k+2]);
    assert.ok(indices.length>30000);
    assert.equal(ids.length,h.rifleGrip.ids.length);
    for(const [carry,shift] of [[false,-120],[false,-113],[false,-106],[true,-120]]) {
      const raw=gripFrames(body.skeleton,'no4_sniper',carry);
      const plate=extendGrip(raw,h.rifleGrip,carry);
      assert.ok(plate.length/16<=2048,'WebGL 2 minimum palette height');
      assert.deepEqual(plate.subarray(0,raw.length),raw);
      const seats=new Float64Array(10).fill(Infinity),verts=new BufferAttribute(new Float32Array(P.count*3),3);
      const normal=new BufferAttribute(new Float32Array(P.count*3),3);
      for(const i of ids) {
        rest.fromBufferAttribute(position,i).multiplyScalar(1000);
        const slot=P.getX(i)*4;
        assert.ok(slot>=raw.length&&slot+3<plate.length);
        const n=plate[slot+3];
        normal.setXYZ(i,(n&255)-128,((n>>>8)&255)-128,((n>>>16)&255)-128);
        point.fromArray(plate,slot).multiplyScalar(1000);
        const left=rest.x>0;
        if(left)point.z+=shift;
        verts.setXYZ(i,point.x,point.y,point.z);
        rest.x=Math.abs(rest.x);
        for(let j=0;j<5;++j)if(rest.distanceToSquared(tips[j])<400) {
          const pad=j+(left ? 5 : 0);
          seats[pad]=Math.min(seats[pad],stock.closestPointToPoint(point).distance);
        }
      }
      if (shift===-120) gripShape(carry?'carry':'field',indices,verts,position,normal,1000);
      for(const [i,d] of seats.entries())assert.ok(d>.75&&d<2.01,shift+' pad '+i+' clearance '+d);
      const geo=new BufferGeometry().setIndex(indices).setAttribute('position',verts);
      const bvh=new MeshBVH(geo);
      assert.ok(!bvh.bvhcast(stock,new Matrix4(),{intersectsTriangles:(a,b)=>a.intersectsTriangle(b)}),'penetration '+shift);
      geo.dispose();
    }
    field.dispose();
  }
});

// Turning a drawn palm is separate from sliding it onto the small.
// At intermediate zoom this particular hand was opening a second time.
test('trigger reach starts at the wrist and keeps its angle through detail fades', () => {
  const pose=stockSeat({bindMatrixInverse:new Matrix4()});
  const sh={uniforms:{},vertexShader:''};
  pose.shader(sh);
  const {seatFrame,seatFit,seatPath}=sh.uniforms;
  const h={weapon:{matrixWorld:new Matrix4()},drawGrip:[.56,0]};
  const q=new Quaternion().setFromAxisAngle(new Vector3(0,1,0),3);
  const pivot=new Vector3(1,.1,-.04),target=new Vector3(1,0,0);
  function draw(closure,detail) {
    pose.reset();
    pose.start(h,false,detail);
    pose.fit(0,h,false,closure*detail,pivot,target,new Matrix4(),q,
      {matrixWorld:new Matrix4().makeTranslation(.85,.1,-.09)});
    return seatFrame.value[0];
  }
  const r=draw(0,1);
  assert.ok(pivot.clone().applyMatrix4(r).distanceTo(pivot)<1e-6);
  const early=new Quaternion().setFromRotationMatrix(r);
  assert.ok(early.angleTo(q)>.1 && early.angleTo(q)<2.9);
  // A raised arm cannot close over wood still beyond its reach.
  target.y=-.32;
  draw(0,1);
  assert.equal(seatFit.value.x,0);
  target.y=0;
  h.drawGrip[0]=1;
  for(const t of [1,.6,.2,.01]) {
    const m=draw(1,t);
    assert.equal(seatPath.value.y,t);
    assert.equal(seatFit.value.x,1);
    assert.ok(pivot.clone().applyMatrix4(m).distanceTo(target)<1e-6);
    assert.ok(new Quaternion().setFromRotationMatrix(m).angleTo(q)<1e-6);
  }
  draw(1,0);
  assert.equal(seatFit.value.x,0);
});

test('No. 4 supporting sleeve follows the palm around the fore-end in both directions', async () => {
  await eachCast(['sniper'], async (actor,id) => {
    const h=await actor(id,'m11');
    h.rifleGrip=read();
    h.setLOD('LOD0');
    showPortrait(h,id,true);
    const body=h.parts.LOD0, skin=body.skeleton;
    const bind=bone=>new Vector3().setFromMatrixPosition(
      skin.boneInverses[skin.bones.indexOf(bone)].clone().invert());
    const wrist=bind(h.bones.hand_l), elbow=bind(h.bones.lowerarm_l);
    const material=new MeshStandardMaterial();
    const sh={...ShaderLib.standard,uniforms:{}};
    try {
      fitGrip(material,body,h,id)(sh);
      const u=sh.uniforms;
      for (const hz of [60,180]) {
        const seen=new Set();
        for (const [clip,ticks] of [['idle',83],['crawl',119],['prone_aim',84],['crawl',119],['prone_aim',84],['get_up',120]]) {
          h.setAnim(clip,{loop:true,fade:clip==='idle' ? 0 : .2});
          const n=Math.round(ticks*hz/180);
          for (let i=0;i<n;i++) {
            h.update(1/hz);
            h.object.updateMatrixWorld(true);
            if (!(h.stockPhase>.40 && h.stockPhase<.50)) continue;
            material.onBeforeRender();
            const label=clip+' '+hz+' Hz '+i;
            const palm=u.seatWrist.value[1].clone().applyMatrix4(u.seatFrame.value[1])
              .add(u.seatArc.value[1]).applyMatrix4(body.matrixWorld);
            // At full pressure the correction must follow the same
            // wrist arc as the palm. Translating just the cloth near
            // the cuff folded it more than 4 cm back through itself.
            const fore=u.supportFore?.value;
            assert.ok(fore && u.supportMix.value>.99,label+' unsupported cuff');
            const gap=wrist.clone().applyMatrix4(fore).distanceTo(palm);
            const split=elbow.clone().applyMatrix4(fore).distanceTo(elbow.clone().applyMatrix4(u.supportUpper.value));
            assert.ok(gap<.001,label+' wrist detached from cuff');
            assert.ok(split<.001,label+' split at elbow');
            seen.add(clip);
          }
        }
        assert.equal(seen.size,3,'tested approach, return and rise');
      }
    } finally { material.dispose(); }
  });
});

// During the last half of the hand-over the visible pressure-fit hand
// moves fore along the wood, away from the magazine. The original
// sleeve solver followed the hidden wrist and left the arm uncovered.
test('M11 No. 4 cuff follows the pressure wrist past the magazine', async () => {
  await eachCast(['sniper'], async (actor,id) => {
    const h=await actor(id,'m11');
    h.rifleGrip=read();
    h.setLOD('LOD0');
    showPortrait(h,id,true);
    const body=h.parts.LOD0, skin=body.skeleton;
    const rest=bone=>new Vector3().setFromMatrixPosition(
      skin.boneInverses[skin.bones.indexOf(bone)].clone().invert());
    const wrist=rest(h.bones.hand_l), elbow=rest(h.bones.lowerarm_l);
    const material=new MeshStandardMaterial(), shader={...ShaderLib.standard,uniforms:{}};
    try {
      fitGrip(material,body,h,id)(shader);
      const u=shader.uniforms;
      for (const hz of [180,60,30,24]) {
        const seen=new Set();
        for (const [stage,clip] of ['idle','crawl','prone_aim','crawl','prone_aim','idle'].entries()) {
          h.setAnim(clip,{loop:true,fade:stage ? .2 : 0});
          const count=Math.ceil((stage ? .66 : .46)*hz);
          for (let i=0;i<count;i++) {
            h.update(1/hz);
            h.object.updateMatrixWorld(true);
            if (stage<2 || !(h.stockPhase>.70 && h.stockPhase<.90)) continue;
            material.onBeforeRender();
            const label=clip+' '+hz+' Hz '+i;
            const palm=u.seatWrist.value[1].clone();
            // The underside of the visible heel lies 6 mm behind the
            // wrist in bind space. Use the same -44..21 mm palm ramp.
            palm.z+=.63*u.seatMove.value.w;
            palm.applyMatrix4(u.seatFrame.value[1]).add(u.seatArc.value[1]).applyMatrix4(body.matrixWorld);
            const fore=u.supportFore.value, cuff=wrist.clone().applyMatrix4(fore);
            const joint=elbow.clone().applyMatrix4(fore);
            assert.ok(u.supportMix.value>.99,label+' cuff abandoned before release');
            assert.ok(cuff.distanceTo(palm)<.035,label+' extended wrist exposed');
            assert.ok(joint.distanceTo(cuff)<wrist.distanceTo(elbow)*1.19,label+' forearm overextended');
            const upper=elbow.clone().applyMatrix4(u.supportUpper.value);
            assert.ok(joint.distanceTo(upper)<.001,label+' sleeve split at elbow');
            seen.add(stage);
          }
        }
        assert.equal(seen.size,4,'both approaches, crawl and rise at '+hz+' Hz');
      }
    } finally { material.dispose(); }
  });
});

// The fitted skin could double back below the magazine even with the
// skeleton, contact pads and sleeve in the right places. Slice its actual
// edges across the wrist and measure the centres in the stock frame.
test('No. 4 supporting wrist continues smoothly from the cuff into the seated palm', async () => {
  await eachCast(['sniper'], async (actor,id)=>{
    const h=await actor(id,'m11');
    h.rifleGrip=read();
    h.setLOD('LOD0');
    showPortrait(h,id,true);
    const mesh=h.parts.LOD0, {index,attributes:{position,stockSlot}}=mesh.geometry;
    const {wristRoot,elbowRoot}=limbUniforms(mesh);
    const axis=wristRoot.value.clone().sub(elbowRoot.value).normalize();
    const material=new MeshStandardMaterial(), shader={...ShaderLib.standard,uniforms:{}};
    try {
      fitGrip(material,mesh,h,id)(shader);
      const u=shader.uniforms;
      for (const clip of ['aim','kneel_shoot','prone_aim','prone_shoot']) {
        const action=h.setAnim(clip,{fade:0,loop:false});
        action.paused=true;
        action.time=.4*action.getClip().duration;
        for(let i=0;i<20;i++) h.update(1/60);
        h.object.updateMatrixWorld(true);
        material.onBeforeRender();
        assert.equal(u.seatFit.value.y,1,clip+' support missing');
        const data=u.holdPalette.value.image.data, centre=u.seatWrist.value[1];
        const cuts=[-23,-12,0,12,24,34,45], boxes=cuts.map(()=>new Box3());
        const verts=[];
        for(let i=0;i<position.count;i++) {
          const slot=stockSlot.getX(i);
          if (!slot || position.getX(i)<0) continue;
          const p=new Vector3().fromBufferAttribute(position,i).multiplyScalar(1000);
          const a=p.sub(wristRoot.value).dot(axis);
          // Match the support side's hidden rim and slide in stock-seat.
          const k=1-MathUtils.smoothstep(a,-46,14);
          const turn=u.seatArm.value[1];
          const roll=new Quaternion(turn.x*k,turn.y*k,turn.z*k,1+k*(turn.w-1)).normalize();
          const r=1-.26*k*(1-MathUtils.smoothstep(a,-35,-18));
          p.fromArray(data,slot*4).sub(centre).applyQuaternion(roll).multiplyScalar(r)
            .add(centre).addScaledVector(u.seatRim.value[1],k);
          p.z+=u.seatMove.value.w*MathUtils.smoothstep(a,-44,21);
          verts[i]={a,p};
        }
        const point=new Vector3();
        for(let i=0;i<index.count;i+=3) for(let j=0;j<3;j++) {
          const l=verts[index.getX(i+j)], r=verts[index.getX(i+(j+1)%3)];
          if (!l || !r || l.a>=r.a) continue;
          cuts.forEach((d,k)=>{
            if (l.a<d && d<=r.a)
              boxes[k].expandByPoint(point.lerpVectors(l.p,r.p,(d-l.a)/(r.a-l.a)));
          });
        }
        assert.ok(boxes.every(b=>!b.isEmpty()),clip+' incomplete wrist');
        const centres=boxes.map(b=>b.getCenter(new Vector3()));
        const line=centres.at(-1).clone().sub(centres[0]).normalize();
        const miss=Math.max(...centres.map(c=>c.clone().sub(centres[0]).projectOnPlane(line).length()));
        assert.ok(miss<.005,clip+' wrist kink '+miss);
      }
    } finally { material.dispose(); }
  });
});
