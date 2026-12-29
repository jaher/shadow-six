import { assert, test } from './lib.mjs';
import { BufferGeometry, ShaderLib, Vector3 } from 'three';
import { MeshBVH } from '../../vendor/three-mesh-bvh/index.module.js';
import { eachCast } from './actor-fixture.mjs';
import { showPortrait } from '../../src/art/portrait.js';
import { releaseWeapons } from '../../src/art/field-arms.js';
import { fieldItem } from '../../src/art/characters/commandos_b/squad-carry.js';
import { addExtras } from '../../src/art/characters/commandos_b/squad_extras.js';
import { seedKey } from '../../src/core/mission-ids.js';

test('issued kit reuses three assemblies and one finish with the character fibre atlas', () => {
  const m = fieldItem('shovel').material, all = new Set();
  const shader = { uniforms:{}, vertexShader:ShaderLib.standard.vertexShader, fragmentShader:ShaderLib.standard.fragmentShader };
  m.onBeforeCompile(shader);
  assert.ok(shader.vertexShader.includes('itemPos=position'));
  assert.ok(shader.fragmentShader.includes('triplanarFibre(itemPos'));
  assert.ok(shader.uniforms.fibreMap.value.isDataTexture);
  let total = 0;
  for (const kind of ['mess_tin', 'zeltbahn', 'shovel']) {
    const a = fieldItem(kind), b = fieldItem(kind);
    assert.notEqual(a, b);
    assert.equal(a.geometry, b.geometry);
    assert.equal(a.material, m);
    for (const x of a.geometry.getAttribute('itemKind').array) all.add(x);
    total += a.geometry.index.count / 3;
  }
  assert.equal(all.size, 4);
  assert.ok(total < 1600);
});


test('the folded gas cape shares the cloth finish and a closed, rounded 100 × 75 mm shell', () => {
  const cape=fieldItem('gas_cape'), g=cape.geometry;
  assert.equal(g,fieldItem('gas_cape').geometry);
  assert.equal(cape.material,fieldItem('mess_tin').material);
  assert.ok(g.index.count<=512*3);
  g.computeBoundingBox();
  const v=g.boundingBox.getSize(new Vector3());
  assert.ok(v.distanceTo(new Vector3(.100,.075,.030))<.001);
  const {position:p,normal:n,itemKind:kind}=g.attributes;
  assert.ok(kind.array.includes(2));
  const a=new Vector3(), b=new Vector3(), c=new Vector3();
  const open=new Set();
  for (let i=0;i<g.index.count;i+=3) {
    const f=[g.index.getX(i),g.index.getX(i+1),g.index.getX(i+2)];
    if (kind.getX(f[0])!==0) continue;
    a.fromBufferAttribute(p,f[0]);
    b.fromBufferAttribute(p,f[1]);
    c.fromBufferAttribute(p,f[2]);
    assert.ok(b.sub(a).cross(c.sub(a)).lengthSq()>1e-16);
    for (let j=0;j<3;j++) {
      const from=f[j], to=f[(j+1)%3];
      assert.ok(Math.abs(a.fromBufferAttribute(n,from).length()-1)<1e-5);
      assert.ok(!open.has(from+'/'+to),'same winding');
      if (!open.delete(to+'/'+from)) open.add(from+'/'+to);
    }
  }
  assert.equal(open.size,0,'exposed edge');
});

// Isolate the index buffer before BVH construction, since shared geometry
// belongs to all soldiers. Refit the sling and hinged bipod each sample.
function shape(mesh,bones) {
  const geom = new BufferGeometry().setAttribute('position',mesh.geometry.attributes.position.clone())
    .setIndex(mesh.geometry.index.clone());
  if (bones) {
    const {skinWeight,skinIndex}=mesh.geometry.attributes, faces=[];
    const take=Array.from({length:skinWeight.count},(_,i)=>{
      let c=0;
      for (let k=1;k<4;k++) if (skinWeight.getComponent(i,k)>skinWeight.getComponent(i,c)) c=k;
      return bones.test(mesh.skeleton.bones[skinIndex.getComponent(i,c)].name);
    });
    for (let j=0;j<geom.index.count;j+=3) {
      const a=geom.index.getX(j), b=geom.index.getX(j+1), c=geom.index.getX(j+2);
      if (take[a] && take[b] && take[c]) faces.push(a,b,c);
    }
    geom.setIndex(faces);
  }
  const tree = geom.boundsTree = new MeshBVH(geom), point = new Vector3();
  return { mesh, tree, update() {
    const p = geom.attributes.position;
    for (let i=0;i<p.count;i++) {
      mesh.getVertexPosition(i,point);
      p.setXYZ(i,point.x,point.y,point.z);
    }
    tree.refit();
    tree.getBoundingBox(geom.boundingBox);
  } };
}

function touches(a,b) {
  // The trigger is near the hand throughout aim. During a draw the
  // strap can take the load on the arm or the coat instead.
  const tx = a.mesh.matrixWorld.clone().invert().multiply(b.mesh.matrixWorld);
  return crosses(a,b) || a.tree.closestPointToGeometry(b.tree.geometry,tx,{},null,.0005,.01)?.distance<=.01;
}

function crosses(a,b) {
  const tx = a.mesh.matrixWorld.clone().invert().multiply(b.mesh.matrixWorld);
  return a.tree.bvhcast(b.tree,tx,{ intersectsTriangles:(x,y)=>x.intersectsTriangle(y) });
}

test('real issued combinations clear both sling and weapon on the way to aim, prone and back', async () => {
  const slots = [
    ['rifleman_v27','m02','e1',2], ['sentry_v03','m15','e5',1], ['sentry_v05','m15','e9',2], ['mg_v04','m03','e10',2],
    ['winter_v02','m07','g22',2], ['afrika_v02','m11','e1',2], ['sentry_v02','m01','e3',1],
  ];
  await eachCast(slots, async (actor, [id,m,key,n]) => {
    const h = await actor(id,seedKey(m),key);
    addExtras(h,h.squadJitter,h.info);
    showPortrait(h,id,true);
    const kit = [], rifle = shape(h.weapon), sling = shape(h.portrait.sling.mesh);
    const palms = shape(h.parts.LOD0,/^(hand|thumb|index|middle|ring|pinky)/);
    const coat = shape(h.parts.LOD0,/^(spine|clavicle|upperarm|lowerarm)/);
    h.object.traverse(o=>{ if (o.isMesh && o.name.startsWith('Pack ')) kit.push(shape(o)); });
    assert.equal(kit.length,n,id);
    const cape=kit.find(x=>x.mesh.name==='Pack gas_cape');
    if (id==='rifleman_v27') assert.equal(cape?.mesh.parent,h.bones.spine_03);
    for (const [clip,ticks,fade,duration] of [
      ['idle',12,0], ['walk',40,.2], ['idle',16,.2], ['aim',28,.35], ['shoot',12], ['idle',25,.35],
      ['go_prone',25,.08,.5], ['crawl',24,.08], ['prone_aim',26], ['get_up',31,.1,.6], ['idle',25,.08],
    ]) {
      const action=h.setAnim(clip,{ fade, speed:clip==='walk'?.9:undefined, timeScale:duration?h.clip(clip).duration/duration:1 });
      assert.ok(action,clip);
      for (let i=0;i<ticks;i++) {
        h.update(1/60);
        h.object.updateMatrixWorld(true);
        if (h.weapon.morphTargetInfluences) rifle.update();
        sling.update();
        if ((clip==='aim' && [4,7,11].includes(i)) ||
            (['go_prone','prone_aim','get_up'].includes(clip) && [3,6,9].includes(i)) ||
            (clip==='idle' && ticks===25 && [5,9,12].includes(i))) {
          palms.update();
          coat.update();
          if (cape) {
            assert.ok(touches(cape,coat),[id,clip,i,'unseated cape'].join(' '));
            assert.ok(!crosses(cape,palms),[id,clip,i,'hand through cape'].join(' '));
          }
          assert.ok(touches(palms,rifle) || touches(palms,sling) || touches(coat,sling),
            [id,clip,i,'unsupported rifle'].join(' '));
        }
        for (const [j,x] of kit.entries()) {
          const note = [id,clip,i,x.mesh.name].join(' ');
          assert.ok(!crosses(x,rifle),note+' through weapon');
          assert.ok(!crosses(x,sling),note+' through sling');
          for (let k=0;k<j;k++) assert.ok(!crosses(x,kit[k]),note+' through other kit');
        }
      }
    }
    showPortrait(h,id,false);
    releaseWeapons(h.portrait);
  });
});

test('the full prone stance change clears the tin and bedroll, including the last step up', async () => {
  const roles = [
    ['rifleman_v02','m14','e_g3r'], ['mg_v04','m04','e37'],
    ['trooper_v04','m01','e12'], ['winter_v04','m02','e2'],
  ];
  await eachCast(roles, async (actor, [id, map, key]) => {
    const h = await actor(id, seedKey(map), key);
    addExtras(h, h.squadJitter, h.info);
    showPortrait(h, id, true);
    const gear = [], gun = shape(h.weapon), sling = shape(h.portrait.sling.mesh);
    h.object.traverse(o => { if (o.isMesh && o.name.startsWith('Pack ')) gear.push(shape(o)); });
    assert.ok(gear.length > 0);
    for (const [clip, frames, fade, duration] of [
      ['idle', 24, 0], ['go_prone', 60, .08, .5], ['crawl', 30, .08],
      ['get_up', 72, .10, .6], ['idle', 36, .08],
    ]) {
      h.setAnim(clip, { loop:!duration, fade, timeScale:duration ? h.clip(clip).duration/duration : 1 });
      for (let i=0; i<frames; i++) {
        h.update(1/120);
        h.object.updateMatrixWorld(true);
        if (h.weapon.morphTargetInfluences) gun.update();
        sling.update();
        for (const item of gear) {
          const note = [id, clip, i, item.mesh.name].join(' ');
          assert.ok(!crosses(item, gun), note+' through gun');
          assert.ok(!crosses(item, sling), note+' through sling');
        }
      }
    }
  });
});
