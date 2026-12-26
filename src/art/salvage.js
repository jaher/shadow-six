/**
 * Fire-stripped coachwork. Restore the rolled lips of the lamps, grille
 * and exposed chassis in the close template. Every fitting joins the
 * original draw. The uncut, quantised glTF remains the measurement mesh.
 */
import * as THREE from 'three';
import { gameplayGeometry, setGameplayGeometry } from '../engine/gameplay-geometry.js';
import { softBox } from './surface.js';

// Centres of the two reflector necks, section radius, back and front
// planes (mm). Measure in the *damaged* model: both axles and body lean.
const blitz = [[628,1056,-692,1022],114,2550,2760];
const lamps = {
  citroen11_burnt: [[469,870,-531,839],114,1850,2070],
  horch901_burnt: [[668,921,-612,955],109,1958,2171],
  kubelwagen_burnt: [[588,805,-651,761],84,1470,1653],
  opel_blitz_tanker_burnt: blitz,
  opel_blitz_cargo_burnt: blitz,
  willys_mb_burnt: [[340,652,-279,676],84,1430,1542],
};
const blackout = {
  citroen11_burnt: [.599,.554,2.2],
  horch901_burnt: [.758,.537,2.273],
  kubelwagen_burnt: [.472,.682,1.644],
  opel_blitz_cargo_burnt: [.593,.835,2.61],
  opel_blitz_tanker_burnt: [.593,.835,2.61],
};
const vector = (x,y,z) => new THREE.Vector3(x,y,z);
const pressed = 8, lip = 9, hollow = 10, core = 12, stencil = 13;
const lathe = points => new THREE.LatheGeometry(points.map(([x,y]) => new THREE.Vector2(x,y)),40);
const box = (x,y,z,r) => softBox(x,y,z,r,0,1);
const pipe = (points,d,segments) => new THREE.TubeGeometry(
  new THREE.CatmullRomCurve3(points.map(p => vector(...p))),segments,d,8);

function bowls(parts, [xy,r,back,front]) {
  // Swaged rear section, retaining band, rolled edge and concave,
  // fire-dulled reflector. A broken filament holder is left in the bowl.
  const profiles = [
    [pressed, [[0,0],[.2,0],[.4,.037],[.6,.11],[.767,.23],[.89,.37],[.96,.5],
      [.99,.61],[1,.74],[.978,.765],[.94,.79],[.94,.93]]],
    [lip, [[.965,.72],[1,.74],[1.019,.764],[1.019,.79],[.995,.806],
      [.982,.82],[.982,.95],[.97,.98],[.938,1],[.884,1],[.85,.983],[.84,.937]]],
    [hollow, [[.86,.97],[.825,.913],[.76,.834],[.62,.737],[.42,.644],[.27,.61],[.09,.59],[0,.59]]],
    [pressed, [[.075,.56],[.12,.62],[.11,.715],[.09,.73],[.05,.73],[0,.7]]],
  ];
  for (let i=0; i<4; i+=2) {
    for (const [finish,section] of profiles) {
      const body = lathe(section.map(([a,b]) => [a*r/1000,b*(front-back)/1000]));
      body.rotateX(Math.PI/2).rotateZ(i ? -.1 : .08).rotateY(i ? -.025 : .014);
      parts.push([body.translate(xy[i]/1000,xy[i+1]/1000,back/1000),finish]);
    }
  }
}

function hood(parts, [x,y,z]) {
  const cover = lathe([[0,-.072],[.032,-.072],[.047,-.07],[.056,-.063],[.057,-.054],
    [.057,.011],[.059,.015],[.058,.019],[.054,.022],[.047,.022],[.042,.021],[0,.021]]);
  parts.push([cover.rotateX(Math.PI/2).translate(x,y,z),pressed]);
  parts.push([box(.125,.028,.055,.009).translate(x,y+.03,z+.035),pressed]);
}

function traction(parts) {
  // The nose tapers in plan, leans back nine degrees and is canted
  // with the damaged suspension. Follow the original double chevron.
  const nose = (x,y) => [x-.033*y-.004, y-.128+x*.032,
    2.223-(y-.47)*.128-.032*Math.abs(x)/(.31-(y-.47)*.09)];
  for (const s of [-1,1]) {
    const line = (a,d,steps=15) => parts.push([pipe(a.map(([x,y])=>nose(s*x,y)),d,steps),lip]);
    const grille = new THREE.PlaneGeometry(1,1,2,4), p = grille.attributes.position;
    for (let i=0;i<p.count;i++) {
      const y = .704+p.getY(i)*.47;
      const [x,h,z] = nose((p.getX(i)+.5)*s*(.312-(y-.47)*.09),y);
      p.setXYZ(i,x,h,z-.016);
    }
    if (s<0) grille.index.array.reverse();
    grille.computeVertexNormals();
    parts.push([grille,core]);
    line([[0,.463],[.274,.463],[.306,.482],[.307,.522],[.27,.889],[.255,.928],[.211,.937],[0,.946]],.013,32);
    for (let i=0;i<6;i++) {
      const h = .5+i*.042;
      parts.push([pipe([0,s*(.3-(h-.47)*.09)].map(x=>{
        const p = nose(x,h);
        p[2] -= .009;
        return p;
      }),.005,2),pressed]);
    }
    for (const h of [.74,.83]) line([[0,h+.075],[.111,h+.044],[.271,h]],.008,6);
  }
  parts.push([pipe([[-.034,.816,2.16],[-.033,.845,1.707],[-.037,.883,1.107],[-.038,.89,.729]],.008,18),lip]);
  numberPlate(parts);
}

// Worn pressed fleet number on the original tag bracket. Put the
// lettering into the draw instead of a second coplanar plate decal.
function numberPlate(parts) {
  const put = (g,code) => parts.push([g.rotateZ(.032).translate(-.01,.205,2.34),code]);
  put(box(.45,.112,.023,.01),core);
  for (const x of [-.201,.201]) put(new THREE.SphereGeometry(.007,12,6).translate(x,0,.01),lip);
  const digits = [
    [[-2,2],[0,3],[2,1.5],[1.4,0],[-2,-3],[2,-3]],
    [[1.6,1.8],[.6,2.8],[-1,2.5],[-1.9,1],[-1,-.5],[.65,-.6],[1.7,0],[1.7,2],[1.4,-1],[-1.2,-3]],
    [[0,0],[1.7,1],[1.5,2.5],[0,3],[-1.7,2],[-1.4,.8],[1.5,-.8],[1.7,-2],[0,-3],[-1.6,-2.6],[-1.8,-1],[0,0]],
    [[1.1,-3],[1.1,3],[-2,-1],[2,-1]],
    [[-1,1.6],[.6,3],[.6,-3]],
  ];
  digits.forEach((a,i) => put(pipe(a.map(([x,y])=>[(i-2)*.069+x*.011,y*.011,.011]),.005,a.length*3),stencil));
}
function underbody(parts) {
  // Resist the twisting load between the Horch frame rails. Give the
  // exhaust a pair of straps and the transmission a pressed sump.
  const add = (g, x,y,z, finish=pressed) => {
    g.translate(x,y,z).rotateZ(-.026).rotateX(-.017);
    parts.push([g,finish]);
  };
  const strap = [.93,-.43,-1.16];
  for (const s of [-1,1]) {
    add(box(.068,.038,3.93,.009),s*.407+.016,.228,.016);
    for (const z of strap) {
      add(box(.097,.033,.19,.01),s*.407+.016,.199,z);
      for (const d of [-1,1]) add(new THREE.CylinderGeometry(.014,.016,.012,12),s*.407+.016,.18,z+.067*d,lip);
    }
    const rail = [[s*.43,.37,-1.7],[s*.41,.281,-.91],[s*.195,.323,.28],[s*.432,.35,1.32]];
    add(pipe(rail,.021,26),0,0,0);
    add(pipe(rail,.005,26),-.033,-.005,0,lip);
  }
  add(box(.42,.24,.53,.065),.013,.294,1.062);
  add(box(.449,.022,.53,.011),.013,.224,1.062,lip);
  for (let i=-3; i<=3; i++) add(box(.018,.024,.34,.009),i*.043+.013,.169,1.062);
  for (const z of [-1.27,-.89]) {
    add(new THREE.TorusGeometry(.092,.009,8,24),-.287,.283,z,lip);
    add(box(.18,.027,.035,.011),-.312,.213,z);
  }
  add(box(.873,.081,.079,.017),.016,.316,-.58);
  add(box(.857,.066,.085,.015),.015,.309,.492);
}

function cutLamp(g, matrix, [xy,r,back,front]) {
  // Retain the mounting arms and crossbar. All three corners of a
  // triangle have to belong to the *same* shell to be removed.
  const p = g.attributes.position, mask = new Int8Array(p.count), v = new THREE.Vector3();
  for (let j=0;j<p.count;j++) {
    v.fromBufferAttribute(p,j).applyMatrix4(matrix).multiplyScalar(1000);
    if (v.z < back-1 || v.z > front+60) continue;
    const side = v.x < 0 ? 2 : 0;
    if (Math.hypot(v.x-xy[side],v.y-xy[side+1]) < r+8) mask[j] = side+1;
  }
  const ix = [], src = g.index.array;
  for (let j=0;j<src.length;j+=3) {
    const a=src[j],b=src[j+1],c=src[j+2];
    if (mask[a] && mask[a]===mask[b] && mask[b]===mask[c]) continue;
    ix.push(a,b,c);
  }
  return ix;
}

// Copy the original shell once. The new oxide shading uses metric
// positions, so there is no new UV chart or extra draw for these details.
function append(target, matrix, parts) {
  const inv = matrix.clone().invert(), ix = Array.from(target.index.array);
  const items = [[target,0],...parts];
  const count = items.reduce((n,[g])=>n+g.attributes.position.count,0);
  const data = [
    new THREE.Float32BufferAttribute(count*3,3),
    new THREE.Int8BufferAttribute(count*3,3,true),
    new THREE.Uint8BufferAttribute(count*3,3,true),
    new THREE.Uint8BufferAttribute(count,1),
  ];
  const [p,n,c,code] = data;
  let j=0;
  for (const [g,finish] of items) {
    if (finish) {
      g.applyMatrix4(inv);
      for (const i of g.index.array) ix.push(i+j);
    }
    const {position,normal,color} = g.attributes;
    for (let k=0;k<position.count;k++,j++) {
      p.setXYZ(j,position.getX(k),position.getY(k),position.getZ(k));
      n.setXYZ(j,normal.getX(k),normal.getY(k),normal.getZ(k));
      if (color) c.setXYZ(j,color.getX(k),color.getY(k),color.getZ(k));
      else c.setXYZ(j,.08,.06,.055);
      code.setX(j,finish);
    }
  }
  for (const k of Object.keys(target.attributes)) target.deleteAttribute(k);
  target.setAttribute('position',p).setAttribute('normal',n).setAttribute('color',c).setAttribute('finish',code);
  target.setIndex(ix);
  target.computeBoundingBox();
  target.computeBoundingSphere();
}

export function fitWreckPanels(scene, model) {
  const spec = lamps[model];
  if (!spec) return;
  scene.updateMatrixWorld(true);
  const parts = [];
  bowls(parts,spec);
  if (blackout[model]) hood(parts,blackout[model]);
  if (model==='citroen11_burnt') traction(parts);
  if (model==='horch901_burnt') underbody(parts);
  const main = scene.getObjectByName('main');
  main?.traverse(o=>{
    if (!o.isMesh || !/^(kit:veh_wreck|veh:(chrome|soot|amber))$/.test(o.material.name)) return;
    const g = o.geometry, ix = cutLamp(g,o.matrixWorld,spec);
    const body = o.material.name==='kit:veh_wreck';
    if (!body && ix.length===g.index.count) return;
    const skin = new THREE.BufferGeometry();
    for (const [name,a] of Object.entries(g.attributes)) skin.setAttribute(name,a);
    skin.setIndex(ix);
    if (body) append(skin,o.matrixWorld,parts);
    setGameplayGeometry(skin,gameplayGeometry(g));
    o.geometry = skin;
  });
}
