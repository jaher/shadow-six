// Palm contact by itself misses an uncomfortable bend at the cuff.
// Trace the skinned wrist and two middle knuckles in bind coordinates,
// then compare that ray to the visible forearm on the shipped poses.
import { Vector3 } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from '../../src/engine/glb-gzip.js';
import { unpackAssembly } from '../../src/art/sight-bake.js';
import { measureHand } from '../../src/art/knuckles.js';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { assert, test } from './lib.mjs';

async function read(path) {
  const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(()=>({name:'geometry-only',loadTexture:()=>Promise.resolve(null)}));
  const file=new URL('../../assets/characters/'+path+'.glb',import.meta.url);
  return loader.parseAsync(readGlbArrayBuffer(file),'');
}

function examine(name,geometry,bind,rifle) {
  const {position,cloth}=geometry.attributes;
  let skin=0;
  while (skin<cloth.count && !cloth.getW(skin)) skin++;
  const sides=(cloth.count-skin)/(40*63);
  assert.ok(sides===1 || sides===2,name+' sleeve layout');
  for (let side=0;side<sides;side++) {
    const left=sides===2 && !side;
    const label=name+(left?' support':' trigger');
    const p=new Vector3();
    const ring=n=>{
      const base=skin+side*40*63+n*40, centre=new Vector3();
      for (let i=0;i<40;i++) centre.add(p.fromBufferAttribute(position,base+i));
      return centre.divideScalar(40);
    };
    // Average a small neighbourhood on both surfaces of the hand so
    // skin thickness need not be inferred from the nearest vertex.
    function trace(joint,radius) {
      const centre=new Vector3();
      let total=0;
      for(let i=0;i<skin;i++) {
        p.fromBufferAttribute(cloth,i);
        if ((p.x>0)!==left) continue;
        p.x=Math.abs(p.x);
        const weight=Math.exp(-p.distanceToSquared(joint)/(radius*radius));
        centre.addScaledVector(p.fromBufferAttribute(position,i),weight);
        total+=weight;
      }
      assert.ok(total>0,label+' missing landmark');
      return centre.divideScalar(total);
    }
    const wrist=trace(bind.palm,13);
    const palm=trace(bind.roots[1],11).lerp(trace(bind.roots[2],11),.5).sub(wrist);
    const span=bind.roots[1].clone().lerp(bind.roots[2],.5).distanceTo(bind.palm);
    const mouth=ring(6), axis=ring(62).sub(mouth).normalize();
    const bent=palm.angleTo(axis.clone().negate())*180/Math.PI;
    // Compare the open inner fold with the support of the visible skin
    // in the same section. An average diameter can miss an off-centre
    // wrist with a gap on one side and buried cloth on the other.
    const section=[];
    for(let i=0;i<skin;i++) {
      if ((cloth.getX(i)>0)!==left) continue;
      p.fromBufferAttribute(position,i).sub(mouth);
      if(Math.abs(p.dot(axis))<5) section.push(p.clone());
    }
    let snug=Infinity, loose=-Infinity;
    const inner=skin+(side*63+4)*40;
    for(let i=0;i<40;i++){
      p.fromBufferAttribute(position,inner+i).sub(mouth);
      p.addScaledVector(axis,-p.dot(axis));
      const radius=p.length();
      p.normalize();
      let span=0;
      for(const point of section) span=Math.max(span,p.dot(point));
      snug=Math.min(snug,radius-span);
      loose=Math.max(loose,radius-span);
    }
    assert.ok(snug>1.2 && loose<7,label+' cuff ease '+snug+' to '+loose+' mm');
    // A profile measure of the silhouette, not a bone rotation. The
    // scoped and iron-sight grips both used to fold back through 78°.
    if(process.env.GRIP_METRICS) console.log(label,'wrist',bent.toFixed(1),'span',palm.length().toFixed(1),'cuff',snug.toFixed(1),loose.toFixed(1));
    assert.ok(bent<(rifle?45:55),label+' wrist profile '+bent);
    if(rifle)assert.ok(palm.length()>span*.85 && palm.length()<span*1.12,label+' shortened palm');
  }
}

test('first-person wrist follows the forearm through each held grip',async()=>{
  const {scene}=await read('commandos/sniper');
  const bind=measureHand(scene.getObjectByName('LOD0'));
  // Time and remote charges use the same palm geometry.
  const items=['sight-hands',...['lee_enfield','thompson','harpoon_gun','beretta',
    'colt1911','walther_p38','knife','mills_bomb','cig_pack','stone','syringe',
    'wire_cutters','time_bomb'].map(id=>'eye-'+id)];
  for(const name of items) {
    const {hands,gun}=unpackAssembly(await read('weapons/'+name));
    try {
      examine(name,hands,bind,name==='sight-hands'||name==='eye-lee_enfield');
      if(name==='eye-syringe') {
        // A cuff that clears both ends can still pinch halfway through
        // pronation. Use the same absolute position blend as the eye rig.
        const p=hands.attributes.position, rest=hands.morphAttributes.position[0];
        const full=p.array.slice();
        for(let j=1;j<=60;j++) {
          for(let i=0;i<full.length;i++) p.array[i]=full[i]+(rest.array[i]-full[i])*j/60;
          examine('syringe at roll '+j,hands,bind,false);
        }
      }
    } finally {
      hands.dispose();
      gun.dispose();
    }
  }
});
