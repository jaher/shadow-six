// Compiègne. The solution uses both low entrances to W2. Its instructions,
// collision cells and time do not depend on the displayed bed.
import { Group, Matrix4, Vector3 } from 'three';
import { test, assert, near } from './lib.mjs';
import { eachCast } from './actor-fixture.mjs';
import m16, { S1, S2 } from '../../src/missions/m16_the_end_of_the_butcher.js';
import { normalizeRoadNetwork } from '../../src/world/roads.js';
import { buildPavement } from '../../src/art/pavement/index.js';
import { registerFooting, pavedPoint } from '../../src/art/pavement/footing.js';
import { slipGrade, landing } from '../../src/art/m16-slip.js';
import { swimFrame, shownSubmerged, waterColumn } from '../../src/art/swim-pose.js';
import { visitSkin } from '../../src/art/characters/skin-min.js';
import { BoneGuard } from '../../src/art/pose-blend.js';
import { showPortrait } from '../../src/art/portrait.js';
import { proneGround } from '../../src/art/prone-ground.js';
import { ContactShadows } from '../../src/render/contact-shadows.js';

function basin() {
  const net = normalizeRoadNetwork(m16);
  const cols = 220, rows = 320;
  const grid = { cols, rows, cell:.5, terrain:new Uint8Array(cols*rows).fill(6), bridge: new Uint8Array(cols*rows) };
  const terrain = { heightAt:()=>-.4, surfaceAt:(x,z)=>slipGrade(x,z,-.4) };
  return { grid, roads:{ net }, mission:m16, terrain };
}

test('Both slips descend from their real street edges. The coping and tilted setts carry weight', () => {
  const w = basin(), net = w.roads.net;
  const before = JSON.stringify(net.areas);
  const p = buildPavement(net, { heightAt:w.terrain.heightAt });
  try {
    assert.equal(JSON.stringify(net.areas),before);
    assert.equal(slipGrade(13,118,-.8),-.8);
    assert.equal(landing(70,118),null);
    for (const [a,b] of [[S1[0],S1[1]], [S2[1],S2[2]]]) {
      const x=(a[0]+b[0])*.5, z=(a[1]+b[1])*.5;
      const r=landing(x,z);
      near(r.d,0,1e-8);
      const bank = pavedPoint(w,x-.16*r.nx,z-.16*r.nz,0);
      assert.ok(bank>.04 && bank<.057, 'rounded crown above the 35 mm paving');
      let last=bank;
      for (let i=1;i<=150;i++) {
        const u=x+r.nx*i/100, v=z+r.nz*i/100;
        const c=waterColumn(w,u,v);
        near(c.level,-.1);
        assert.ok(c.bed<=last+.001 && c.bed>last-.072, 'continuous slip at '+i);
        last=c.bed;
      }
      assert.ok(last<-.28);
    }
    const x=48.761, z=119.859;
    assert.ok(waterColumn(w,x,z).bed<-1, 'room to push off at the east landing');
    w.grid.bridge[Math.floor(z*2)*w.grid.cols+Math.floor(x*2)]=1;
    assert.equal(waterColumn(w,x,z),null);
  } finally { p.dispose(); }
});

test('The fine footing index returns the same stone and iron heights at both slips', () => {
  const w = basin(), p = buildPavement(w.roads.net, { heightAt:w.terrain.heightAt });
  const coarse = basin();
  const deck = p.group.children.filter(o=>o.userData.pavement);
  const trim = deck.filter(o=>o.geometry.userData.fineFooting);
  assert.equal(trim.length,4);
  for (const o of trim) o.geometry.userData.fineFooting=false;
  const release = registerFooting(coarse.roads.net,{children:deck});
  try {
    for (const o of trim) {
      const a=o.geometry.attributes.position;
      for (let i=0;i<a.count;i+=13) {
        const x=a.getX(i), z=a.getZ(i);
        for (const [u,v] of [[x,z],[Math.round(20*x)/20,Math.round(20*z)/20]]) {
          const floor=w.terrain.surfaceAt(u,v);
          near(pavedPoint(w,u,v,floor),pavedPoint(coarse,u,v,floor),1e-8);
        }
      }
    }
  } finally { release(); p.dispose(); }
});

test('Fins clear the slope. Repeating the last use tick keeps the Marine visible', async () => {
  const w=basin(), p=buildPavement(w.roads.net, {heightAt:w.terrain.heightAt});
  try {
    await eachCast(['marine','marine_diver'], async (actor,id)=>{
      const h=await actor(id), root=new Group();
      root.add(h.object);
      root.position.set(48.761,-1,119.859);
      root.rotation.y=3.56;
      const u={ world:w, alive:true, stance:'crawl', currentActionId:'dive', currentAction:{t:0,dur:1.5} };
      const m={ unit:u, root, real:{inner:h}, anim:'use' };
      const posed=new Vector3(), body=h.parts.LOD0;
      const hands={};
      for (let tick=0;tick<=97;tick++) {
        if (tick<90) u.currentAction.t=tick/60;
        else Object.assign(u,{currentActionId:null,currentAction:null,stance:'dive',diving:true,underwater:true});
        if (tick>90) m.anim='swim_idle';
        root.updateMatrixWorld(true);
        assert.ok(swimFrame(m,1/60));
        if (tick>=90) {
          for (let i=0;i<3;i++) {
            swimFrame(m,0);
            assert.ok(shownSubmerged(m),id+' visible at '+tick);
            assert.equal(m._swim.mode,'dive');
          }
        }
        if (tick>=35) for (const s of ['hand_l','hand_r']) {
          const v=h.bones[s].getWorldPosition(new Vector3());
          if (hands[s]) assert.ok(v.distanceTo(hands[s])<.17,id+' '+s+' jump '+tick);
          hands[s]=v;
        }
        if (tick>=40 && tick%5===0) {
          root.updateMatrixWorld(true);
          let min=Infinity;
          for (let i=0;i<body.geometry.attributes.position.count;i++) {
            body.getVertexPosition(i,posed).applyMatrix4(body.matrixWorld);
            const {x,y,z}=posed;
            if(y<.1) min=Math.min(min,y-pavedPoint(w,x,z,w.terrain.surfaceAt(x,z)));
          }
          assert.ok(min>=-.006,id+' through the bed '+min+' at '+tick);
        }
      }
    });
  } finally { p.dispose(); }
});

test('The fast equipment spring stays bounded at 20 Hz and across a slow frame', async () => {
  await eachCast(['marine'],async (actor,id)=>{
    const h=await actor(id), root=new Group(), world=basin();
    root.add(h.object);
    root.position.set(48.761,-1,119.859);
    const u={world,alive:true,stance:'crawl',currentActionId:'dive',currentAction:{t:0,dur:1.5}};
    const m={unit:u,root,real:{inner:h},anim:'use'};
    while (u.currentAction.t<1.5) {
      const dt=u.currentAction.t>.56 && u.currentAction.t<.65 ? .18 : .05;
      u.currentAction.t+=dt;
      root.updateMatrixWorld(true);
      swimFrame(m,dt);
      assert.ok(m._swim.y<.3 && m._swim.y>-1.2,'pelvis height '+m._swim.y);
    }
  });
});

test('The Marine braces on each dry lip and clears the setts with skin and harpoon in both directions', async () => {
  const w = basin();
  // The graded apron meets a street at grade zero. Keep the original
  // coverage grid and lay the actual coping and paving triangles on it.
  w.terrain = { heightAt:()=>0, surfaceAt:(x,z)=>slipGrade(x,z,0) };
  const deck = buildPavement(w.roads.net, {heightAt:w.terrain.heightAt});
  const groundY = (x,z) => pavedPoint(w,x,z,w.terrain.surfaceAt(x,z));
  try {
    for (const [side,x,z,yaw] of [['east',50.05735,120.47059,1.08084],['west',28.48,98.58,Math.PI]]) {
      await eachCast(['marine','marine_diver'], async (actor,id) => {
        const h = await actor(id), body = h.parts.LOD0, root = new Group(), tilt = new Group();
        const unit = { world:w, alive:true, model:null, stance:'stand', object3d:root };
        const model = unit.model = { unit, root, real:{inner:h}, anim:'idle' };
        const guard = new BoneGuard(), state = {}, origin = new Matrix4(), v = new Vector3();
        const hand = body.skeleton.bones.findIndex(b => b.name === 'hand_l');
        const index = body.geometry.attributes.skinIndex;
        const shadows = new ContactShadows();
        showPortrait(h,id,true);
        root.add(tilt);
        tilt.add(h.object);
        root.position.set(x,groundY(x,z),z);
        root.rotation.y = yaw;
        h.trDur = {go_prone:.5,get_up:.6};
        const label = id+' '+side+' ';
        let planted = 0;
        try {
          for (const [anim,n] of [['idle',30],['crawl_idle',48],['idle',55]]) {
            guard.restore();
            h.setAnim(anim,{loop:true,fade:.12});
            model.anim = anim;
            unit.stance = anim === 'crawl_idle' ? 'crawl' : 'stand';
            for (let i = 0; i < n; i++) {
              guard.restore();
              unit._stanceT = n === 30 ? 0 : Math.max(0,(n === 48 ? .5 : .6)-i/60);
              h.update(1/60);
              root.updateMatrixWorld(true);
              const prone = h._clipName === 'crawl_idle';
              if (prone || state.visYaw != null) {
                proneGround(state,{root,body:tilt,bones:h.bones,dt:1/60,prone,moving:false,groundY});
              }
              assert.ok(swimFrame(model,1/60,guard));
              if (n === 30) continue;
              root.updateMatrixWorld(true);
              // Independently visit every vertex, including the undersides
              // of the sleeve, breathing bag and both ends of the weapon.
              let j = -1, least = Infinity, palm = Infinity;
              visitSkin(body,origin,null,(px,y,pz) => {
                ++j;
                if (y > .36) return;
                const gap = y-groundY(px,pz);
                least = Math.min(least,gap);
                if (index.getX(j) === hand) palm = Math.min(palm,gap);
              });
              assert.ok(least >= -.001 && least <= .006,label+anim+' skin '+i+' '+least);
              if (h._clipName === 'go_prone' && i <= 18 && palm < .018) {
                planted++;
                shadows.count = 0;
                shadows._unit(w,unit,1);
                assert.ok(shadows.count > 0,label+'dry hand over water cell');
                unit.underwater = true;
                shadows.count = 0;
                shadows._unit(w,unit,1);
                assert.equal(shadows.count,0,label+'submerged');
                unit.underwater = false;
              }
              const pos = h.weapon.geometry.attributes.position;
              for (let k = 0; k < pos.count; k++) {
                v.fromBufferAttribute(pos,k).applyMatrix4(h.weapon.matrixWorld);
                if (v.y < .22 && v.y < groundY(v.x,v.z)) assert.fail(label+anim+' muzzle '+i);
              }
            }
          }
          assert.ok(planted >= 2,label+'missed the plant');
        } finally {
          shadows.geometry.dispose();
          shadows.material.dispose();
          shadows.dispose();
        }
      });
    }
  } finally { deck.dispose(); }
});

test('A redraw at a turn or on rising cannot finish the slope blend', () => {
  const root = new Group(), body = new Group(), state = {};
  root.add(body);
  const o = { root,body,bones:{},prone:true,dt:1/60,moving:false,groundY:(x,z)=>.35*x+.5*z };
  // Only exercise the ground frame here. No limb solver is needed.
  const fit = () => proneGround(state,o);
  fit();
  root.rotation.y = .9;
  const tick = fit();
  assert.notEqual(tick.turnDir,0);
  const held = () => {
    const q = body.quaternion.clone(), at = body.position.clone();
    const r = proneGround(state,{...o,dt:0});
    near(q.angleTo(body.quaternion),0,1e-7);
    near(at.distanceTo(body.position),0,1e-8);
    return r;
  };
  assert.equal(held().turnDir,tick.turnDir);
  o.prone = false;
  assert.ok(fit().active);
  assert.ok(held().active);
});
