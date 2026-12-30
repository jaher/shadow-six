// Check the shipped, quantised poses in weapon space. This uses the same
// BVH and mesh decoder as the renderer, without running the offline fit.
import { DoubleSide, Matrix4, PerspectiveCamera, Ray, Vector3 } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { MeshBVH } from '../../vendor/three-mesh-bvh/index.module.js';
import { GLTFLoader } from '../../src/engine/glb-gzip.js';
import { unpackAssembly } from '../../src/art/sight-bake.js';
import { measureHand } from '../../src/art/knuckles.js';
import { readGlbArrayBuffer } from '../../tools/glb-io.mjs';
import { chargeWeapon } from '../../src/art/demolition-charge.js';
import { dressCharge } from '../../src/art/charge-wrap.js';
import { toolGeometry, reference } from '../../tools/art/eye-tools.mjs';
import { aimField, cuffEdges } from '../../src/render/field-eye.js';
import { forearm } from '../../src/art/bare-grip.js';
import { gripShape } from './grip-shape.mjs';
import { assert, test } from './lib.mjs';

const characters = new URL('../../assets/characters/',import.meta.url);
async function read(path) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(() => ({name:'geometry-only',loadTexture:() => Promise.resolve(null)}));
  return loader.parseAsync(readGlbArrayBuffer(new URL(path+'.glb',characters)),'');
}

// At the extreme corners of a wide split the far elbow can cross the
// bottom plane even though the bore and every fingertip are correct.
function checkAim(name,hands) {
  const axis=({lee_enfield:.0585,harpoon_gun:.058,thompson:.03})[name] || .024;
  const eye=new PerspectiveCamera(2*Math.atan(.56)*180/Math.PI,2.66,.008,1.6);
  const edges=cuffEdges(hands);
  const bottom=new Vector3(), zero=new Vector3();
  assert.ok(edges.length >= 40);
  for (const range of [1,8,30]) for(let i=-8;i<=8;i++) for(let j=-5;j<=5;j++) {
    const x=i*.186,y=j*.112;
    aimField(eye,name,x,y,range,edges);
    eye.updateMatrixWorld();
    zero.set(0,axis,Math.max(8,range)).project(eye);
    assert.ok(Math.abs(zero.x-x/(2.66*.56))<1e-7 && Math.abs(zero.y-y/.56)<1e-7);
    bottom.set(0,1,-.56).applyQuaternion(eye.quaternion);
    const b=bottom.dot(eye.position);
    let nearest=-Infinity;
    for(const tip of edges) nearest=Math.max(nearest,bottom.dot(tip)-b);
    assert.ok(nearest<-.002,name+' open arm at '+[x,y,range,nearest]);
  }
}

function checkRims(g,count) {
  const {position,cloth}=g.attributes, index=g.index.array;
  const edges=new Map(), n=position.count;
  for(let i=0;i<index.length;i++) {
    const a=index[i], b=index[i+(i%3===2?-2:1)];
    if(!edges.delete(b*n+a))edges.set(a*n+b,a);
  }
  assert.equal(edges.size,count*40);
  for(const i of edges.values()) assert.ok(cloth.getW(i)>0 && cloth.getZ(i)>340,'open edge in the hand or cuff');
}

// A legal grip can still leave a thin neck between sleeve and hand.
// Section the decoded skin perpendicular to the fitted forearm. Measure
// from the turned lip instead of the asset origin or posed fingertips.
function wristSpan(g) {
  const {position:p,cloth}=g.attributes, index=g.index.array;
  const a=new Vector3(),b=a.clone();
  function ring(h) {
    const c=new Vector3();
    let n=0;
    for(let i=0;i<p.count;i++) if(cloth.getW(i)>0 && cloth.getZ(i)===h) {
      c.add(a.fromBufferAttribute(p,i)); n++;
    }
    assert.ok(n>0);
    return c.divideScalar(n);
  }
  const cuff=ring(20), axis=ring(120).sub(cuff).normalize();
  const x=new Vector3(0,0,1).cross(axis).normalize(), y=axis.clone().cross(x);
  for (const h of [-55,-38,-15]) {
    const cut=[];
    for (let j=0;j<index.length;j++) {
      const i=index[j], k=index[j%3===2?j-2:j+1];
      if (cloth.getW(i)||cloth.getW(k)) continue;
      const s=a.fromBufferAttribute(p,i).sub(cuff).dot(axis)-h;
      const t=b.fromBufferAttribute(p,k).sub(cuff).dot(axis)-h;
      if (s<=0 && t>0) cut.push(a.clone().lerp(b,s/(s-t)));
    }
    for (const d of [x,y,x.clone().add(y).normalize(),x.clone().sub(y).normalize()]) {
      const q=cut.map(v=>v.dot(d)), span=Math.max(...q)-Math.min(...q);
      assert.ok(span>35 && span<55,'syringe wrist section at '+h+' mm spans '+span);
    }
  }
}

function checkClearance(hands,tool,index,name) {
  const identity=new Matrix4();
  assert.ok(!hands.bvhcast(tool,identity,{intersectsTriangles:(a,b)=>a.intersectsTriangle(b)}),name+' through tool');
  assert.ok(!hands.bvhcast(hands,identity,{intersectsTriangles(a,b,i,j) {
    if(i>=j)return false;
    const m=hands.resolveTriangleIndex(i)*3,n=hands.resolveTriangleIndex(j)*3;
    for(let x=0;x<3;x++) for(let y=0;y<3;y++) if(index[m+x]===index[n+y]) return false;
    return a.intersectsTriangle(b);
  }}),name+' through another finger, palm or cuff');
}

function checkFit(name,g,weapon,tips,count) {
  const {position,cloth,normal}=g.attributes, index=g.index.array;
  gripShape(name,index,position,cloth,normal,1,count===1);
  checkRims(g,count);
  if (name==='syringe') wristSpan(g);
  if (['colt1911','walther_p38','beretta','harpoon_gun','thompson','lee_enfield'].includes(name)) checkAim(name,g);
  const hands=new MeshBVH(g,{indirect:true}), tool=new MeshBVH(weapon,{indirect:true});
  // Sample across the former daylight gaps with a ray through the
  // centre of each support on the decoded display mesh.
  function support(y,z) {
    const side=new Ray(new Vector3(-40,y,z),new Vector3(1,0,0));
    assert.ok(tool.raycastFirst(side,DoubleSide),name+' detached fitting at '+y+','+z);
  }
  if (name==='thompson') support(54.25,-45);
  if (name==='harpoon_gun') {
    support(9,36);
    for (const z of [174,629]) support(51,z);
  }
  if (name==='lee_enfield') {
    weapon.computeBoundingBox();
    assert.ok(weapon.boundingBox.max.y<67,'telescope or mount left on Driver rifle');
    const first=(x,y)=>tool.raycastFirst(new Ray(new Vector3(x,y,-433),new Vector3(0,0,1)),DoubleSide)?.point;
    assert.equal(first(0,59),undefined,'foresight masked');
    assert.ok(Math.abs(first(4,58.5).z-6)<1,'missing backsight');
    assert.ok(Math.abs(first(0,57.5).z-788)<1,'aperture closed or blade missing');
  }
  checkClearance(hands,tool,index,name);
  if (name==='syringe') {
    const {position:p}=g.attributes, rest=g.morphAttributes.position[0];
    const pressed=p.clone(), readyNormal=g.morphAttributes.normal[0], mixed=readyNormal.clone();
    const u=new Vector3(), v=u.clone();
    // A straight blend can shear the small finger through the socket
    // or fold the thumb through its own pad on the way to the tool.
    for (let step=1;step<=8;step++) {
      for (let i=0;i<p.array.length;i++) {
        p.array[i]=pressed.array[i]+(rest.array[i]-pressed.array[i])*step/8;
      }
      // Match the GPU's absolute position and normal morphs. Separation
      // alone can miss a severely pinched web or folded fingertip.
      for (let i=0;i<p.count;i++) {
        u.fromBufferAttribute(normal,i).lerp(v.fromBufferAttribute(readyNormal,i),step/8);
        mixed.setXYZ(i,u.x,u.y,u.z);
      }
      const pose=name+' wrist roll '+step;
      gripShape(pose,index,p,cloth,mixed,1,true);
      hands.refit();
      checkClearance(hands,tool,index,pose);
    }
    p.copy(pressed);
    hands.refit();
  }
  const p=new Vector3(),rest=new Vector3(),nearest={};
  const pads=new Float64Array(5*count).fill(Infinity);
  const contacts=new Uint32Array(count);
  for(let i=0;i<position.count;i++) {
    if(cloth.getW(i))continue;
    p.fromBufferAttribute(position,i);
    const h=tool.closestPointToPoint(p,nearest,0,name==='stone'?40:12);
    if(!h)continue;
    assert.ok(h.distance>.8,name+' insufficient contact margin');
    rest.fromBufferAttribute(cloth,i);
    const side=rest.x>0 ? 1:0;
    rest.x=Math.abs(rest.x);
    if(h.distance<2)contacts[side]++;
    for(let k=0;k<5;k++) if(rest.distanceToSquared(tips[k])<400) {
      const j=k+side*5;
      pads[j]=Math.min(pads[j],h.distance);
    }
  }
  for(const n of contacts)assert.ok(n>20,name+' unsupported palm');
  for(const [j,gap] of pads.entries()) {
    // The Spy holds the glass and plunger. Keep her little finger curled
    // clear of the needle, as the socket extends beyond the short barrel.
    if(name==='syringe' && j===3)assert.ok(gap>5 && gap<10,name+' finger by needle');
    else if(name==='stone' && (j===2||j===3)) {
      // A three-point grip. Ring and little fingers curl underneath.
      const lo=j===2?7:25;
      assert.ok(gap>lo && gap<lo+8,name+' curl of digit '+j);
    } else assert.ok(gap<2,name+' pad '+j+' is '+gap+' mm away');
  }
  if(process.env.GRIP_METRICS) console.log(name,'contacts',...contacts,'pads',...pads.map(n=>Math.round(n*100)/100));
}

const items=['no4_sniper','lee_enfield','harpoon_gun','thompson','colt1911','walther_p38','beretta',
  'knife','stone','cig_pack','mills_bomb','wire_cutters','syringe','time_bomb','remote_bomb'];
for(const name of items) test('First-person grip stays connected and seated on '+name,async()=>{
  const rifle=name==='no4_sniper', charge=name==='time_bomb'||name==='remote_bomb';
  const file=rifle?'sight-hands':'eye-'+(charge?'time_bomb':name);
  const {hands,gun,landmarks}=unpackAssembly(await read('weapons/'+file));
  let tips;
  if(rifle) {
    const {scene}=await read('commandos/sniper');
    tips=measureHand(scene.getObjectByName('LOD0')).tips;
  } else {
    assert.equal(landmarks.length,12);
    tips=landmarks.slice(7).map(p=>new Vector3(...p));
  }
  // The two charge props share a hand bake. Test both real bodies and
  // the translucent syringe, in the same millimetres as the hand mesh.
  const weapon=charge ? reference(dressCharge(chargeWeapon(name.split('_')[0]).root)) :
    name==='syringe'?toolGeometry(name):gun.scale(1000,1000,1000);
  const arms=rifle||name==='lee_enfield'||name==='harpoon_gun'||name==='thompson'||charge?2:1;
  checkFit(name,hands,weapon,tips,arms);
  if (['knife','colt1911','stone','cig_pack'].includes(name)) {
    forearm(hands);
    checkFit(name,hands,weapon,tips,arms);
  }
  if(weapon!==gun)weapon.dispose();
  hands.dispose();gun.dispose();
});
