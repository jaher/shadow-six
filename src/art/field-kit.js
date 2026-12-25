// Bind-space kit in metres. Merge each rigid assembly once, including the hardware.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function assembly(parent, name, build, transform, metalness = .08) {
  const pieces = [];
  function box(x,y,z,w,h,d,color,r=0) {
    const n = r >= .03 ? 9 : r >= .008 ? 7 : r ? 5 : 1;
    const g = new THREE.BoxGeometry(w,h,d,n,n,n);
    const p = g.attributes.position;
    const rgb = new Float32Array(p.count*3), tint = new THREE.Color(color);
    const v = new THREE.Vector3(), core = v.clone();
    const half = new THREE.Vector3(w,h,d).multiplyScalar(.5).subScalar(r);
    // Map an odd grid onto a rounded box. Only the centre quad spans the
    // flat panel, leaving the remaining subdivisions for the curved hem.
    const axis = x => Math.sign(x)*Math.max(0,(Math.abs(x)*n-1)/(n-1));
    for (let i=0; i<p.count; i++) {
      if (r) {
        v.fromBufferAttribute(p,i);
        core.set(Math.sign(v.x),Math.sign(v.y),Math.sign(v.z)).multiply(half);
        v.set(axis(2*v.x/w),axis(2*v.y/h),axis(2*v.z/d)).normalize();
        g.attributes.normal.setXYZ(i,v.x,v.y,v.z);
        v.multiplyScalar(r).add(core);
        p.setXYZ(i,v.x,v.y,v.z);
      }
      tint.clone().multiplyScalar(.89+.22*p.getY(i)/h).toArray(rgb,i*3);
    }
    g.setAttribute('color',new THREE.BufferAttribute(rgb,3));
    pieces.push(g.translate(x,y,z));
  }
  function muzzle(radius,z,color) {
    const g = new THREE.CylinderGeometry(radius,radius,.002,24);
    const rgb = new Float32Array(g.attributes.position.count*3), tint = new THREE.Color(color);
    for (let i=0; i<rgb.length; i+=3) tint.toArray(rgb,i);
    g.setAttribute('color',new THREE.BufferAttribute(rgb,3));
    pieces.push(g.rotateX(Math.PI/2).translate(0,.025,z));
  }
  build(box,muzzle);
  const geometry = mergeGeometries(pieces);
  if (transform) geometry.applyMatrix4(transform);
  const mesh = new THREE.Mesh(geometry,new THREE.MeshStandardMaterial({
    vertexColors:true, roughness: metalness > .5 ? .38 : .88, metalness,
  }));
  mesh.name = name;
  mesh.userData.noXray = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

export function fieldKit(h,id) {
  const kit = [];
  const sk = h.parts.LOD0.skeleton, spine = h.bones.spine_03;
  const index = sk.bones.indexOf(spine);
  if (index >= 0 && ['greenberet','sapper','driver','sniper'].includes(id)) {
    const canvas = id === 'sapper' ? 0x766246 : 0x626043;
    const olive = 0x454834, tape = 0x898061, dark = 0x302e23, brass = 0xbca36c;
    const matrix = sk.boneInverses[index].clone().multiply(h.parts.LOD0.bindMatrix);
    const height = h.info.eyeL[2]*.759;
    kit.push(assembly(spine,'Field haversack',box=>{
      box(0,height,-.157,.30,.324,.15,olive,.032);
      box(0,height+.086,-.203,.313,.14,.079,canvas,.024);
      box(0,height+.033,-.238,.284,.009,.006,tape);
      for (const s of [-1,1]) {
        const x = s*.077;
        box(x,height-.076,-.234,.137,.143,.081,canvas,.018);
        box(x,height-.04,-.264,.142,.059,.036,olive,.009);
        box(x,height+.09,-.242,.034,.152,.01,tape);
        box(x,height-.057,-.281,.029,.11,.009,tape);
        box(x,height-.041,-.288,.041,.03,.007,brass,.003);
        box(x,height-.041,-.292,.029,.02,.004,dark);
        box(x,height-.041,-.295,.026,.005,.003,brass);
        for (let i=0;i<3;i++) box(x,height-.072-i*.012,-.286,.006,.005,.002,dark);
      }
      box(0,height+.195,-.161,.347,.098,.101,0x787566,.042);
      for (const s of [-1,1]) box(.1*s,height+.195,-.161,.028,.106,.11,dark,.009);
    },matrix));
  }
  return kit;
}

// Equipping creates a fresh weapon root. Reuse the same detail mesh on re-equip.
export function fitSlide(h) {
  const p = h.portrait;
  const pistol = h.weapon;
  if (pistol?.name === 'weapon_colt1911') {
    if (p.slide) { pistol.add(p.slide); return; }
    p.slide = assembly(pistol,'Slide and sights',(box,muzzle)=>{
      box(0,.026,.07,.029,.027,.199,0x515660,.003);
      box(0,.043,.154,.003,.008,.01,0x252630);
      for (const s of [-1,1]) {
        box(.006*s,.043,-.019,.006,.008,.013,0x252630);
        for (let i=0;i<8;i++) box(.0146*s,.025,-.023+.004*i,.001,.022,.002,0x272931);
      }
      muzzle(.0085,.171,0x777a7e);
      muzzle(.0056,.1714,0x121317);
    },null,.7);
    p.slide.visible = p.active;
    p.kit.push(p.slide);
  }
}
