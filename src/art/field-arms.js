// Near-only display meshes for the standard commando weapons, in the local
// frame of weapons.glb. All existing grip, sling and effect sockets stay put.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { softBox } from './surface.js';
import { fibreMap, fibreShader } from './fibre-map.js';

const { PI } = Math;
const gunmetal=0x474b4b, blue=0x373d41, chrome=0x868580, oxidised=0x262b2e;
const walnut=0x774527, polished=0x915731, bore=0x101214;

function steelAndWalnut() {
  const mat = new THREE.MeshStandardMaterial({ vertexColors:true });
  mat.customProgramCacheKey = ()=>'worn-steel-and-walnut';
  mat.onBeforeCompile = sh=>{
    sh.uniforms.fibreMap = {value:fibreMap()};
    const frame = 'varying vec3 steelPos, steelNormal; varying vec2 finish;\n';
    sh.vertexShader = frame+'attribute vec2 alloy;\n'+sh.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\nsteelPos=position; steelNormal=normal; finish=alloy;');
    sh.fragmentShader = fibreShader+frame+sh.fragmentShader.replace('#include <normal_fragment_maps>',`
      #include <normal_fragment_maps>
      vec3 w=projectionWeight(steelNormal);
      vec4 flaws=triplanarFibre(steelPos*7.8,w);
      vec4 fine=triplanarFibre(steelPos*45.,w);
      float pit=fine.b-.5;
      float rub=smoothstep(.22,.63,fine.a+flaws.a+finish.y*(.5+.67*pit));
      float height;
      if (finish.x>2.5) {
        // A convex coated objective and eyepiece under a recessed black lip.
        float rim=smoothstep(.009,.020,length(steelPos.xy-vec2(0.,.095)));
        diffuseColor.rgb*=.71-.53*rim;
        roughnessFactor=.095+.081*rim+.051*pit;
        metalnessFactor=.25;
        height=pit*.000004;
      } else if (finish.x>.5) {
        // Walnut stock runs along the barrel. Turn the grain down the grip.
        vec3 p=finish.x>1.5 ? steelPos.xzy : steelPos;
        vec2 uv=vec2(p.y+.61*p.x+.004*sin(49.*p.z)+.006*flaws.b,p.z);
        float grain=texture2D(fibreMap,uv*vec2(13.,3.)).r-.5;
        diffuseColor.rgb *= max(.3,.59+.82*flaws.b+1.3*grain+.45*pit);
        diffuseColor.rgb += vec3(.119,.067,.027)*rub;
        metalnessFactor=0.;
        roughnessFactor=.37+.23*flaws.b+.13*rub+.19*grain;
        height=grain*.00023+pit*.00014-.00016*rub;
      } else {
        float coat=flaws.b-.5;
        diffuseColor.rgb*=1.+.88*coat+.61*pit;
        diffuseColor.rgb+=vec3(.19,.17,.14)*rub;
        metalnessFactor=.68+.27*rub;
        roughnessFactor=.42+.21*pit+.29*coat-.13*rub;
        height=.00008*pit-.00014*rub;
      }
      normal=bumped(normal,-vViewPosition,height);
    `);
  };
  return mat;
}

// Merge the rigid parts into one indexed batch per weapon. Work in mm.
function weaponGeometry(name) {
  const pieces=[];
  function add(g,hex,wood=0,polish=0) {
    const {position:p,normal:n}=g.attributes, color=[], finish=[], c=new THREE.Color(hex);
    for (let i=0; i<p.count; i++) {
      const bevel=1-Math.max(Math.abs(n.getX(i)),Math.abs(n.getY(i)),Math.abs(n.getZ(i)));
      color.push(c.r,c.g,c.b);
      finish.push(wood,polish<0 ? Math.min(1,bevel*2.34) : polish);
    }
    g.setAttribute('color',new THREE.Float32BufferAttribute(color,3));
    g.setAttribute('alloy',new THREE.Float32BufferAttribute(finish,2));
    pieces.push(g);
  }
  function block(x,y,z,w,h,d,r,color,wood=0,tilt=0) {
    add(softBox(w,h,d,r,0,r>=4?3:r>=2?2:1).rotateX(tilt).translate(x,y,z),color,wood,-1);
  }
  function drum(x,y,z,r,d,color,side=false) {
    const g=new THREE.CylinderGeometry(r,r,d,32);
    if (side) g.rotateZ(PI/2); else g.rotateX(PI/2);
    add(g.translate(x,y,z),color);
  }
  function wire(section,r,color) {
    const path=new THREE.CatmullRomCurve3(section.map(([y,z])=>new THREE.Vector3(0,y,z)));
    add(new THREE.TubeGeometry(path,section.length*4,r,10).scale(1.92,1,1),color);
  }
  function muzzle(y,z,r) {
    add(new THREE.TorusGeometry(r-.85,.86,10,32).translate(0,y,z-1),chrome,0,.53);
    drum(0,y,z-1.8,r-1.1,1,bore);
  }
  function grip(y,z,wood=true) {
    block(0,y,z,25,96,43,8,blue,0,.218);
    for (const side of [-1,1]) {
      block(12*side,y,z,6.6,84,37,3,wood?walnut:oxidised,wood?2:0,.218);
      for (const end of [-1,1]) {
        drum(15.45*side,y+end*29,z+end*6,3.5,1,chrome,true);
        block(15.95*side,y+end*29,z+end*6,.5,.62,5,.24,bore,0,-.55);
      }
    }
    block(0,y-47,z-11,29,6,46,2.6,gunmetal);
    wire([[y+17,z+21],[y+13,z+55],[y+21,z+72],[y+45,z+73],[y+49,z+59]],2.2,gunmetal);
    wire([[y+47,z+39],[y+32,z+35],[y+24,z+41]],2.6,chrome);
  }
  function rearSight(y,z) {
    block(0,y,z,24,5,14,1.4,blue);
    for (const s of [-1,1]) block(s*7,y+3.4,z,8,8,14,1.5,gunmetal);
  }
  if (name==='weapon_colt1911'||name==='weapon_walther_p38') {
    const colt=name==='weapon_colt1911';
    const end=colt?166:111;
    grip(-41,0,colt);
    block(0,7,50,26,16,158,4,blue);
    block(0,21,(end-30)/2,29,25,end+30,5,gunmetal);
    drum(0,30,(end-30)/2,10,end+29,gunmetal);
    block(0,35,51,16,9,41,2,chrome);
    for (const s of [-1,1]) {
      for (let i=0;i<10;i++) block(14.43*s,21,-25+i*3.33,.77,17,1.64,.32,oxidised,0,.2);
      block(14.31*s,28,55,1.2,11,39,.58,oxidised);
      block(14.83*s,29,53,1.7,9,33,.77,chrome);
      block(14*s,9,12,4,4,43,1.76,blue);
      drum(s*15,6,27,4,2.7,chrome,true);
    }
    drum(0,24,135,8.4,66.8,colt ? chrome : blue);
    muzzle(24,170,8.4);
    if (colt) drum(0,12,165,5.4,6,oxidised);
    rearSight(40,-17);
    block(0,colt?42:36,155,3.8,colt?7:14,12,1.4,blue);
    drum(0,28,-31,6.7,10,blue,true);
    drum(0,28,-31,3,10.3,bore,true);
  } else if (name==='weapon_thompson') {
    block(0,-51,-210,42,76,222,18,walnut,1,-.25);
    block(0,-77,-318,40,105,10,4,blue);
    block(0,-17,-77,41,48,120,13,polished,1,-.08);
    grip(-33,0);
    block(0,26,56,44,48,260,4,gunmetal);
    block(0,1,49,38,18,191,5,blue);
    block(0,51,-28,34,6,81,2,blue);
    rearSight(57,-45);
    drum(0,29,-61,6,54,blue,true);
    drum(0,30,330,12,288,gunmetal);
    for (let i=0; i<13; i++) drum(0,30,198+i*7,14,3,blue);
    drum(0,30,456,16,45,oxidised);
    for(let i=0;i<4;i++) drum(0,30,447+i*7,16.3,3.5,bore);
    muzzle(30,480,11);
    block(0,49,431,6,24,16,2,blue);
    block(0,1,279,37,37,171,13,walnut,1);
    block(0,-38,240,36,87,49,15,polished,2,-.18);
    drum(0,-62,125,64,49,blue,true);
    for (const s of [-1,1]) {
      for (const r of [58,47,21]) add(new THREE.TorusGeometry(r,2,8,36).rotateY(PI/2).translate(24*s,-62,125),gunmetal);
      drum(25*s,-62,125,10,8,gunmetal,true);
      block(29*s,-62,125,6,11,56,2,chrome,0,.24);
      block(22*s,30,39,2,15,81,.9,oxidised);
      drum(s*26,30,7,6,15,chrome,true);
    }
  } else if (name==='weapon_no4_sniper') {
    block(0,-52,-233,40,83,225,18,walnut,1,-.12);
    block(0,-67,-340,38,102,11,4,gunmetal);
    block(0,-17,-75,36,51,132,16,walnut,1,-.35);
    block(0,0,78,39,47,217,15,polished,1);
    block(0,-22,89,34,58,85,6,blue);
    block(0,3,429,40,47,573,16,walnut,1);
    // Front sling swivel at the existing sling_f socket. The hand
    // reaches for this fitting while crawling, well ahead of the bolt.
    block(0,-21,450,18,9,17,3,blue);
    drum(0,-25,450,4,30,gunmetal,true);
    const loop=[[-14,-25],[-15,-37],[-11,-40],[11,-40],[15,-37],[14,-25]];
    const path=new THREE.CatmullRomCurve3(loop.map(([x,y])=>new THREE.Vector3(x,y,450)));
    add(new THREE.TubeGeometry(path,24,2.1,10),gunmetal);
    drum(0,28,482,13,693,blue);
    drum(0,29,73,19,211,gunmetal);
    for(const z of [174,292,589,706])block(0,8,z,43,65,18,14,gunmetal);
    block(0,43,793,5,20,17,2,gunmetal);
    muzzle(28,830,12.6);
    for(const z of [14,146]) {
      block(0,65,z,24,56,19,5,blue);
      drum(0,95,z,21,22,gunmetal);
      for (const s of [-1,1]) {
        drum(s*12,63,z,5,5,chrome,true);
        block(s*14.4,63,z,1,1.1,8,.4,oxidised,0,.29);
      }
    }
    drum(0,95,83,16,300,blue);
    block(0,95,80,37,35,35,6,blue);
    for (const [r,h,d] of [[14,19,6],[11,23,8],[15,28,6],[13,32,2]]) {
      add(new THREE.CylinderGeometry(r,r,d,32).translate(0,95+h,80),gunmetal);
      drum(-h,95,80,r,d,gunmetal,true);
    }
    for (let i=0;i<20;i++) {
      const a=i*PI/10;
      add(new THREE.CylinderGeometry(.68,.68,5,6).translate(14.8*Math.sin(a),123,80+14.8*Math.cos(a)),chrome);
    }
    for (const z of [-69,213]) {
      const sign=Math.sign(z);
      drum(0,95,z-sign*6,22,54,gunmetal);
      for (const d of [23,26,29,32]) {
        add(new THREE.TorusGeometry(21.3,1.79,8,32).translate(0,95,z+sign*d),d===32 ? blue : oxidised);
      }
      add(new THREE.SphereGeometry(20.8,40,20).scale(1,1,.23).translate(0,95,z+sign*23),0x19435a,3);
    }
    drum(-31,42,19,7,51,gunmetal,true);
    add(new THREE.SphereGeometry(13,20,14).translate(-55,42,19),chrome);
    wire([[-15,-16],[-41,-23],[-52,-8],[-50,28],[-21,52]],3.6,blue);
    wire([[-20,12],[-30,9],[-40,15]],2.8,gunmetal);
    block(0,-49,89,36,6,87,2,gunmetal);
    for (const s of [-1,1]) {
      block(s*17,-35,91,2,13,69,.93,gunmetal);
      for (const z of [169,290,587,704]) drum(s*21,6,z,4,4,chrome,true);
    }
  } else if (name==='weapon_harpoon_gun') {
    block(0,0,-119,31,35,253,14,walnut,1);
    block(0,0,-244,33,80,12,5,oxidised);
    grip(-41,0,false);
    drum(0,30,324,17,649,gunmetal);
    drum(0,58,363,5.2,650,chrome);
    for(const z of [24,174,362,629]) drum(0,30,z,20,15,blue);
    block(0,4,307,36,48,165,15,walnut,1);
    for (const s of [-1,1]) drum(14*s,48,362,5,569,oxidised);
    add(new THREE.ConeGeometry(9,34,24).rotateX(PI*.5).translate(0,58,673),chrome);
  } else return null;
  return mergeGeometries(pieces).scale(.001,.001,.001);
}

// The runtime may replace the root mid-pose. Restore the old visual before
// attaching to a new root, never edit its visibility, transform or children.
export function fitWeapon(h) {
  const p=h.portrait, w=p.active ? h.weapon : null;
  const prev=p.held;
  if (prev && w===prev.root) return;
  if (prev) {
    if (prev.root.isMesh) {
      prev.root.geometry=prev.base;
      prev.root.material=prev.original;
    } else prev.mesh.removeFromParent();
    p.held=null;
  }
  if (!w) return;
  if (!p.weapons) p.weapons=new Map();
  let mesh=p.weapons.get(w.name);
  if (!mesh) {
    const g=weaponGeometry(w.name);
    if (!g) return;
    mesh=new THREE.Mesh(g,steelAndWalnut());
    mesh.name='Finish '+w.name;
    mesh.receiveShadow=true;
    mesh.userData.noXray=true;
    p.weapons.set(w.name,mesh);
  }
  p.held={root:w,mesh,base:w.geometry,original:w.material};
  if (w.isMesh) {
    w.geometry=mesh.geometry;
    w.material=mesh.material;
  } else w.add(mesh);
}
