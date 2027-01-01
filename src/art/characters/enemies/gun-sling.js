// Leather from fore swivel to butt, passing two load-bearing points on
// the back of the uniform. During the draw the belt clears the anchors
// and hangs under the stock. Keep both ends on the moving weapon.
import * as THREE from 'three';
import { handoverPhase } from '../weapon-handover.js';
import { fibreMap, fibreShader } from '../../fibre-map.js';
import { swivel } from './issue-links.js';

function anchors(body, eyes, marine, tank) {
  const { position:p, skinIndex:b, _mask:mask } = body.geometry.attributes;
  // Lateral bearing and drop from the eye line. The last three guides
  // on the diving suit must land on the cylinders, clear of the coat.
  const rows = tank
    ? [[-.052,.235],[-.051,.300],[-.045,.355],[-.043,.421],[-.052,.47],[-.053,.557]]
    : marine
    ? [[-.051,.242],[-.028,.31],[-.021,.377],[-.027,.436],[-.042,.508],[-.063,.58]]
    : [[-.130,.193],[-.115,.241],[-.068,.32],[.010,.410],[.074,.51],[.112,.568]];
  const goals = rows.map(([x,d]) => ({x, y:eyes*(1-d/1.64), score:Infinity, vertex:-1}));
  for (let i=0; i<p.count; i++) {
    const x=p.getX(i), y=p.getY(i), z=p.getZ(i);
    if (z>-.020 || y<.88 || y>eyes-.116 || Math.abs(x)>.20 || mask.getX(i)>.5) continue;
    if (!/^(pelvis|spine_0[123]|neck_01|clavicle_[lr])$/.test(body.skeleton.bones[b.getX(i)].name)) continue;
    for (const a of goals) {
      const d=(a.x-x)**2+(a.y-y)**2;
      if (d>.009 || (tank && a.y<1.27 && z>-.134)) continue;
      const score=d+.038*z;
      if (score<a.score) { a.score=score; a.vertex=i; }
    }
  }
  return goals.map(q=>q.vertex);
}

function leather() {
  const mat=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.76,side:THREE.DoubleSide});
  mat.onBeforeCompile=sh=>{
    sh.uniforms.fibreMap={value:fibreMap()};
    sh.vertexShader='varying vec2 slingUV;\n'+sh.vertexShader.replace('#include <uv_vertex>',
      '#include <uv_vertex>\nslingUV=uv;');
    sh.fragmentShader='varying vec2 slingUV;\n'+fibreShader+sh.fragmentShader.replace('#include <normal_fragment_maps>',`
      #include <normal_fragment_maps>
      vec2 st=slingUV*vec2(1.,34.);
      vec4 leather=texture2D(fibreMap,st);
      float welt=1.-smoothstep(.012,.079,abs(abs(slingUV.x-.5)-.37));
      float stitch=welt*smoothstep(.12,.26,abs(fract(st.y*4.)-.5))*(1.-smoothstep(.06,.24,fwidth(st.y)));
      diffuseColor.rgb*=.77+.46*leather.b+.36*stitch;
      roughnessFactor+=.16*(leather.g-.5)-.14*welt;
      normal=bumped(normal,-vViewPosition,.00026*leather.b+.00046*stitch);
    `);
  };
  return mat;
}

const profile=[[-1,0],[-.89,1],[-.64,1.1],[.64,1.1],[.89,1],[1,0],[.89,-1],[-.89,-1]];
const section=[[-1,0],[-.49,.87],[-.09,.996],[.09,.996],[.49,.87],[1,0],[.49,-.87],[-.49,-.87]];
const cuts=4, cols=profile.length, rows=7*cuts+1;
const V=()=>new THREE.Vector3();
const rootInv=new THREE.Matrix4(), touch=V(), elbow=V(), pull=V(), pathPoint=V();
const axis=V(),side=V(),up=V(),dir=V(),local=new THREE.Matrix4(), free=V(), bend=V();

function belt() {
  const g=new THREE.BufferGeometry(), colors=[], uv=[], tri=[];
  const position=new THREE.BufferAttribute(new Float32Array(rows*cols*3),3).setUsage(THREE.DynamicDrawUsage);
  const leatherTint=new THREE.Color(0x76482d), brass=new THREE.Color(0xa48a56);
  for (let j=0; j<rows; j++) {
    const trim=j===cuts||j===rows-1-cuts;
    for (let i=0; i<cols; i++) {
      const a=j*cols+i, b=j*cols+(i+1)%cols;
      if (j) tri.push(a-cols,a,b-cols, a,b,b-cols);
      const [x,y]=profile[i], tint=trim?brass:leatherTint;
      const shade=.78+.14*y+.09*Math.abs(x);
      colors.push(tint.r*shade,tint.g*shade,tint.b*shade);
      uv.push(.5+.5*x,j/(rows-1));
    }
  }
  g.setAttribute('position',position);
  g.setAttribute('normal',position.clone());
  g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.setIndex(tri);
  const mesh=new THREE.Mesh(g,leather());
  mesh.name='prop_rifle_sling';
  mesh.userData.noXray=true;
  mesh.receiveShadow=true;
  mesh.frustumCulled=false;
  return { mesh, rail:Array.from({length:8},V), path:Array.from({length:rows},V) };
}

// Work in spine space so the gun and webbing follow the last swim stroke
// and ladder correction after the mixer has stopped writing bones.
function marineSling(h,strap,w,body,sockets) {
  const {rail}=strap;
  rootInv.copy(h.bones.spine_03.matrixWorld).invert();
  local.multiplyMatrices(rootInv,w.matrixWorld);
  rail[0].fromArray(sockets[0]).applyMatrix4(local);
  rail[7].fromArray(sockets[1]).applyMatrix4(local);
  // Use the actual distance off the hooks during draws and re-stow.
  // Animation weights alone don't include a mid-draw change of grip.
  const gap=h.harpoonBed ? Math.max(
    touch.fromArray(sockets[0]).applyMatrix4(h.harpoonBed).distanceTo(rail[0]),
    touch.fromArray(sockets[1]).applyMatrix4(h.harpoonBed).distanceTo(rail[7])) : 1;
  const tank=h.info.id==='marine_diver';
  const released=THREE.MathUtils.smoothstep(gap,.006,.138);
  axis.setFromMatrixColumn(local,0).normalize();
  bend.setFromMatrixColumn(local,1).normalize();
  local.multiplyMatrices(rootInv,body.matrixWorld);
  for (let k=1;k<7;k++) {
    const c=rail[k], t=k/7, i=strap.points[k-1];
    free.lerpVectors(rail[0],rail[7],t).addScaledVector(bend,.046*Math.sin(Math.PI*t));
    if (i<0 || released===1) { c.copy(free); continue; }
    c.fromBufferAttribute(body.geometry.attributes.position,i);
    c.z-=k===1 ? .011 : k===6 ? .014 : tank && k===3 ? .058 : .026;
    body.applyBoneTransform(i,c);
    c.applyMatrix4(local).lerp(free,released);
  }
  writeStrap(strap,false);
}

function pose(h, strap, slip, falling) {
  const { mesh, rail }=strap;
  const w=h.weapon, sockets=swivel[h.weaponName], body=h.parts.LOD0;
  mesh.visible=!!(w?.visible && sockets && h.portrait?.active && body.visible);
  if (!mesh.visible) return;
  if (strap.body!==body.geometry) {
    strap.body=body.geometry;
    strap.points=anchors(body,h.info.eyeL[2],strap.marine,h.info.id==='marine_diver');
  }
  if (strap.marine) return marineSling(h,strap,w,body,sockets);
  rail[0].fromArray(sockets[0]).applyMatrix4(w.matrix);
  rail[7].fromArray(sockets[1]).applyMatrix4(w.matrix);
  local.copy(h.object.matrixWorld).invert().multiply(body.matrixWorld);
  let seated=h.slingSeat || 0;
  const transfer=h._ho;
  if (transfer?.from) {
    if (transfer.from!==strap.from) strap.source=strap.last ?? seated;
    seated=THREE.MathUtils.lerp(strap.source,seated,handoverPhase(transfer));
  }
  if (slip!==undefined) seated=slip;
  strap.from=transfer?.from;
  strap.last=seated;
  // Only a hand taking the stock should peel the belt over the
  // upper arm. Once released, both ends pull it clear of the coat.
  const hooked=falling ? seated : THREE.MathUtils.smoothstep(seated,.43,1);
  // The loop bears on the sleeve until the fist takes the stock. Pull
  // the second knot onto the outside of the upper arm before the rest
  // comes taut. Keeping it on the torso stretched the strap to 2 m.
  const peel=falling ? 0 : 1-seated, load=THREE.MathUtils.smoothstep(seated,.29,.55);
  const over=THREE.MathUtils.smoothstep(peel,.085,.23)*load;
  const shoulder=THREE.MathUtils.smoothstep(peel,.085,.171)*load;
  const step=THREE.MathUtils.smoothstep;
  const release=step(peel,.14,.23)*load;
  const outward=.015*step(peel,0,.062);
  const lift=.21*4*seated*peel + .04*step(peel,0,.10)*(1-step(peel,.145,.31));
  if (over>0) {
    rootInv.copy(h.object.matrixWorld).invert();
    touch.setFromMatrixPosition(h.bones.upperarm_r.matrixWorld).applyMatrix4(rootInv);
    elbow.setFromMatrixPosition(h.bones.lowerarm_r.matrixWorld).applyMatrix4(rootInv);
    touch.lerp(elbow,THREE.MathUtils.smoothstep(peel,0,.62)*.6);
    pull.lerpVectors(rail[0],rail[7],.38).sub(touch).normalize();
    touch.addScaledVector(pull,.056);
  }
  axis.setFromMatrixColumn(w.matrix,0).normalize();
  bend.setFromMatrixColumn(w.matrix,1).normalize();
  for (let k=1; k<7; k++) {
    const center=rail[k],i=strap.points[k-1];
    const t=k/7;
    free.lerpVectors(rail[0],rail[7],t).addScaledVector(bend,-.109*Math.sin(Math.PI*t));
    free.y=Math.max(.018,free.y-.023*Math.sin(Math.PI*t));
    if (i<0 || !seated) { center.copy(free); continue; }
    center.fromBufferAttribute(body.geometry.attributes.position,i);
    center.z-=(k===1 || k===6) ? .001 : .005;
    // Peel clear of the roll and mess tin before passing the elbow.
    const pin=!falling && k===1 ? THREE.MathUtils.smoothstep(seated,.32,.55) : 0;
    center.x+=outward*step(k,2,5);
    center.z-=lift*(1-pin);
    body.applyBoneTransform(i,center);
    center.applyMatrix4(local).lerp(free,(1-hooked)*(1-pin));
    if (falling) {
      // The freed loop swings around the receiver on the swivel side.
      center.addScaledVector(axis,.087*4*seated*(1-seated)*Math.sin(Math.PI*t));
    } else if (over>0) {
      if (k<=2) pathPoint.lerpVectors(rail[0],touch,k/2);
      else pathPoint.lerpVectors(touch,rail[7],(k-2)/5);
      // Keep the shoulder end on the coat until the next loop
      // catches the upper arm. The loose tail clears the tin lid.
      center.lerp(pathPoint,k===1 ? release : k===2 ? shoulder : over);
      if (k>=3 && k<6) center.z-=.019*over;
    }
  }
  writeStrap(strap,h._wKey==='drop' || slip===0);
}

function writeStrap({mesh,rail,path,marine},onFloor) {
  // A cubic corner keeps the belt continuous through shoulder rotation.
  for (let i=0; i<rows; i++) {
    const j=Math.min(6,Math.floor(i/cuts)),t=i/cuts-j;
    const a=rail[Math.max(0,j-1)],b=rail[j],c=rail[j+1],d=rail[Math.min(7,j+2)];
    const f=t*t, s=f*t;
    path[i].copy(b).multiplyScalar(1-2.5*f+1.5*s).addScaledVector(c,.5*t+2*f-1.5*s)
      .addScaledVector(a,-.5*t+f-.5*s).addScaledVector(d,-.5*f+.5*s);
    if (marine) {
      // Keep tension across the long end spans. A free cubic here can
      // send the strap through the jacket on either side of the buckle.
      path[i].lerp(free.lerpVectors(b,c,t),.69);
      if (j===6) path[i].addScaledVector(bend,.014 * 4*t*(1-t));
    }
  }
  if (marine) {
    // Ease the folds on either side of the brass slides. Pin the ends.
    for (let i=1;i<rows-1;i++) {
      if (i===1) pull.copy(path[0]);
      free.copy(path[i]);
      path[i].lerp(pathPoint.lerpVectors(pull,path[i+1],.5),.42);
      pull.copy(free);
    }
  }
  const {position:p,normal:n}=mesh.geometry.attributes;
  if (onFloor) {
    // Where the gun rests on its side, the leather cannot fall through
    // the ground. Limit the curve inside the end swivels only.
    for (let i=1;i<rows-1;i++) path[i].y=Math.max(.017,path[i].y);
  }
  for (let i=0; i<rows; i++) {
    const c=path[i];
    dir.subVectors(path[Math.min(rows-1,i+1)],path[Math.max(0,i-1)]).normalize();
    side.copy(axis).addScaledVector(dir,-dir.dot(axis));
    if (side.lengthSq()<1e-8) side.crossVectors(dir,bend);
    side.normalize();
    up.crossVectors(dir,side);
    const width=i===cuts || i===rows-1-cuts ? .018 : .014;
    for(let j=0;j<cols;j++) {
      const [x,y]=profile[j];
      free.copy(c).addScaledVector(side,x*width).addScaledVector(up,.002*y);
      p.setXYZ(cols*i+j,free.x,free.y,free.z);
      const [sx,sy]=section[j];
      free.copy(side).multiplyScalar(sx).addScaledVector(up,sy);
      n.setXYZ(cols*i+j,free.x,free.y,free.z);
    }
  }
  p.needsUpdate=true;
  n.needsUpdate=true;
}

export function showSling(h) {
  const p=h.portrait;
  if (!p.sling) {
    const marine=h.weaponName==='harpoon_gun' && h._caRig;
    if (!p.active || !swivel[h.weaponName] || !(h._wpost || marine)) return;
    p.sling=belt();
    p.sling.marine=marine;
    if (marine) p.sling.mesh.material.color.setHex(0xbab4a7);
    (marine?h.bones.spine_03:h.object).add(p.sling.mesh);
    (p.weapons ||= new Map()).set('sling',p.sling.mesh);
    p.sling.update=(seat, falling)=>pose(h,p.sling,seat,falling);
  }
  if (p.active) {
    p.updateSling=p.sling.update;
    p.updateSling();
  } else {
    p.updateSling=null;
    p.sling.mesh.visible=false;
    p.sling.body=p.sling.from=p.sling.last=null;
  }
}
