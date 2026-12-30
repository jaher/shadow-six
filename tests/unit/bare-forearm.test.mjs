// A bare arm must keep the ring phase of its own cut skin. Using the
// smock seam as the starting angle used to pinch a turned wrist inward.
import { Vector3 } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from '../../src/engine/glb-gzip.js';
import { unpackAssembly } from '../../src/art/sight-bake.js';
import { forearm } from '../../src/art/bare-grip.js';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { assert, test } from './lib.mjs';

function wrist(g,item) {
  const n=40, rings=63, p=g.attributes.position;
  const base=p.count-n*rings, offset=g.index.count-6*n*rings;
  const cut=i=>g.index.getX(offset+6*i+1);
  function section(j) {
    const ring=Array.from({length:n},(_,i)=>new Vector3().fromBufferAttribute(p,
      j<0 ? cut(i) : base+j*n+i));
    const centre=ring.reduce((c,v)=>c.add(v),new Vector3()).divideScalar(n);
    for (const x of ring) x.sub(centre);
    return {centre,ring};
  }
  const root=section(-1);
  const axis=section(62).centre.sub(root.centre).normalize();
  function circle({ring}) {
    let area=0;
    const a=new Vector3();
    for (let i=0;i<n;i++) {
      const v=ring[i];
      v.addScaledVector(axis,-axis.dot(v));
      area+=a.crossVectors(v,ring[(i+1)%n]).dot(axis)*.5;
    }
    return Math.abs(area);
  }

  const start=circle(root);
  for (let j=0;j<8;j++) {
    const s=section(j),area=circle(s);
    assert.ok(area>=start*.98,item+' wrist collapsed at section '+j);
    for(let i=0;i<n;i++) {
      const v=s.ring[i];
      assert.ok(v.angleTo(root.ring[i])<.40,item+' sleeve twist on bare arm');
      assert.ok(v.angleTo(s.ring[(i+1)%n])<.30,item+' stretched rim');
    }
  }
  // A gradual flare into the forearm, reaching its widest point
  // proximal to the wrist rather than right at the rolled cuff.
  const wrist=circle(section(6)),muscle=circle(section(30));
  assert.ok(wrist>start*1.2 && wrist<start*1.8,item+' wrist fit');
  assert.ok(muscle>wrist*1.7 && muscle<wrist*3,item+' forearm taper');
}

test('first-person bare wrists retain volume across grips and roll angles',async()=>{
  const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  // Probe every available one-hand cut, including the Spy's reversed
  // loop as an extreme fixture. The issued outfits stay unchanged.
  for (const id of ['colt1911','knife','stone','mills_bomb','cig_pack','syringe',
      'wire_cutters','walther_p38','beretta']) {
    const src=new URL('../../assets/characters/weapons/eye-'+id+'.glb',import.meta.url);
    const {hands,gun}=unpackAssembly(await loader.parseAsync(readGlbArrayBuffer(src),''));
    try {
      if(id==='syringe') {
        // The wrist cut loses the most area part of the way through
        // the roll. Check all the in-between poses before the press.
        const p=hands.attributes.position, rest=hands.morphAttributes.position[0];
        for(let j=1;j<=60;j++) {
          const pose=hands.clone(), q=pose.attributes.position;
          for(let i=0;i<p.array.length;i++) q.array[i]=p.array[i]+(rest.array[i]-p.array[i])*j/60;
          forearm(pose);
          wrist(pose,id+' roll '+j);
          pose.dispose();
        }
      }
      forearm(hands);
      wrist(hands,id);
    } finally {
      gun.dispose(); hands.dispose();
    }
  }
});
