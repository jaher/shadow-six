/**
 * The Sapper's bear trap (design-spec §3.3), modelled as a real long-spring jaw trap (user 2026-10-07 "the trap needs
 * to look more realistic, now it looks like a circle"): a cross bar with the round pan and its dog in the middle, two
 * serrated steel jaws hinged on the bar ends, a leaf spring on each side whose eye rides the jaw ends, a chain from the
 * bar to a ring stake driven into the ground.
 *   set   — jaws open flat, springs pressed down, half sunk in the theater's ground (snow / sand / earth): a scuffed
 *           mound covers the bar, the springs and the chain, only the jaw rims and teeth show through;
 *   sprung — jaws stand up shut, teeth interlocked, springs open, the cover kicked off.
 * `setSprung(t)` blends 0 (set) → 1 (sprung); `setGround(theater)` tints the cover. Trap length ≈ 0.95 m, jaw spread
 * 0.36 m (trigger radius 0.5 m, CONFIG.abilities.trap). Local frame: bar along x, jaws open towards ±z, y up.
 * @module art/bear-trap
 */

import * as THREE from 'three';
import { softBox } from './surface.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { finishTrap, markTrap } from './trap-finish.js';

const R = 0.18; // jaw radius (m)
const JAW_Y = 0.03; // hinge height over the ground
const TEETH = 9; // per jaw
const GROUND = {
  snow: { color: 0xeef1f5, rough: 0.95 },
  desert: { color: 0xc9b089, rough: 1 },
  coast: { color: 0xb7a98c, rough: 1 },
  temperate: { color: 0x5b4b36, rough: 1 },
};

const M = {};
function mats() {
  if (M.steel) return M;
  M.steel = new THREE.MeshStandardMaterial({ color: 0x424848, roughness: 0.55, metalness: 0.75, name: 'trap:steel' });
  M.rust = new THREE.MeshStandardMaterial({ color: 0x51473c, roughness: 0.85, metalness: 0.35, name: 'trap:rust' });
  M.teeth = new THREE.MeshStandardMaterial({ color: 0x8f8d80, roughness: 0.4, metalness: 0.85, name: 'trap:teeth' });
  M.wood = new THREE.MeshStandardMaterial({ color: 0x5e4630, roughness: 0.9, name: 'trap:stake' });
  for (const m of [M.steel,M.rust,M.teeth]) finishTrap(m);
  for (const m of Object.values(M)) m.userData.shared = true;
  return M;
}

/** Half ring (θ 0..π) in the xz-plane on z ≥ 0 side, as a tube of radius `tube`. */
function halfRing(r, tube) {
  const g = new THREE.TorusGeometry(r, tube, 12, 48, Math.PI);
  // A forged strap with radiused edges and a slightly hammered face.
  // Form the section before folding the halves up on their hinges.
  const {position:p, normal:n}=g.attributes;
  for (let i=0;i<p.count;i++) {
    const a=Math.atan2(p.getY(i),p.getX(i)), x=Math.cos(a), y=Math.sin(a);
    const v=Math.atan2(p.getZ(i),Math.hypot(p.getX(i),p.getY(i))-r);
    const c=Math.cos(v), d=Math.sin(v);
    const sr=r+c*(tube*.38+.0048/Math.max(.53,Math.abs(c)))+.00038*Math.sin(19*a);
    p.setXYZ(i,sr*x,sr*y,d*(tube*.44+.007/Math.max(.53,Math.abs(d))));
    const w=1/Math.hypot(c**3,d**3);
    n.setXYZ(i,w*c**3*x,w*c**3*y,w*d**3);
  }
  g.rotateX(Math.PI / 2); // torus lies in xy → xz (θ from +x towards +z): the arc on +z
  return g;
}

/** One jaw: the serrated half ring, its teeth pointing up (+y local) — they face the other jaw once shut. */
function makeJaw(side) {
  const m = mats();
  const jaw = new THREE.Group();
  jaw.name = side > 0 ? 'trap_jaw_a' : 'trap_jaw_b';
  const rim = new THREE.Mesh(halfRing(R, 0.014), m.steel);
  rim.scale.z = side;
  rim.castShadow = true;
  jaw.add(rim);
  // The teeth seat in the forged band. Stagger the opposing rows.
  const tg = new THREE.ConeGeometry(0.016, 0.045, 16, 2);
  tg.scale(.66,.91,.86);
  // Broad-rooted chisels forged into the rim, with a blunted edge.
  const {position:p}=tg.attributes;
  for(let i=0;i<p.count;i++) if (Math.abs(p.getY(i))<.001)
    p.setXYZ(i,p.getX(i)*.74,0,p.getZ(i)*1.42);
  tg.computeVertexNormals();
  tg.translate(0,.0203,0);
  tg.rotateZ(0.35); // raked inwards (local +x = radially out once turned to its place on the jaw)
  for (let k = 0; k < TEETH; k++) {
    const th = (Math.PI * (k + .5 + side*.19)) / TEETH;
    const t = new THREE.Mesh(tg, m.teeth);
    const rr = R-.0024+.0017*Math.sin(7*th+side);
    t.position.set(Math.cos(th) * rr, 0.008, Math.sin(th) * rr * side);
    t.rotation.y = -th * side; // local +x radially outwards
    t.castShadow = true;
    jaw.add(t);
  }
  return jaw;
}

// Rolled sheet with a wider, curled shoulder by the hinge. The two
// bearing flats keep the skin contact patch and clearance under load.
function springStrip(side,top) {
  const steps=13, g=new THREE.BoxGeometry(1,1,1,steps,3,3);
  const {position:p,normal:n}=g.attributes;
  const radius=.0022, half=top ? .14:.15, depth=top ? .025:.0275;
  const v=new THREE.Vector3();
  for(let i=0;i<p.count;i++){
    const x=2*steps*p.getX(i), y=6*p.getY(i), z=6*p.getZ(i);
    const end=Math.sign(x), up=Math.sign(y), edge=Math.sign(z);
    v.set(Math.abs(x)>steps-1?end:0,Math.abs(y)>2?up:0,Math.abs(z)>2?edge:0).normalize();
    const span=THREE.MathUtils.clamp(x/(steps-2),-1,1)*(half-radius)+v.x*radius;
    const at=(top ? .33:.32)+side*span;
    const bend=1-THREE.MathUtils.smoothstep(at,.19,.238);
    const roll=THREE.MathUtils.smoothstep(at,.378,.47);
    const rise=top ? .0068:0, t=THREE.MathUtils.clamp((at-.19)/.048,0,1);
    const dz=(depth-radius)*edge*(1+.46*bend-.11*roll)+v.z*radius;
    p.setXYZ(i,span,up*(.005-radius)+v.y*radius+rise*bend,dz);
    const slope=(rise*v.y+depth*edge*.46*v.z)*6*t*(1-t)/.048;
    v.x+=side*slope;
    v.normalize();
    n.setXYZ(i,v.x,v.y,v.z);
  }
  return g;
}

/** A long leaf spring on one side (sx = ±1): two leaves from the jaw end out to the bent tail, the eye on the jaws. */
function makeSpring(sx) {
  const m = mats();
  const g = new THREE.Group();
  g.name = sx > 0 ? 'trap_spring_e' : 'trap_spring_w';
  const L = 0.3;
  const lower = new THREE.Mesh(springStrip(sx,false), m.steel);
  lower.position.set(sx * (R + L / 2 - 0.01), 0.006, 0);
  lower.castShadow = true;
  const upper = new THREE.Group(); // pivots at the tail: lifts as the spring opens
  upper.name = 'trap_leaf';
  upper.position.set(sx * (R + L - 0.01), 0.012, 0);
  const leaf = new THREE.Mesh(springStrip(sx,true), m.steel);
  leaf.position.set(-sx * (L / 2 - 0.01), 0.004, 0);
  leaf.castShadow = true;
  upper.add(leaf);
  // the bent tail joining the two leaves
  const tail = new THREE.Mesh(new THREE.TorusGeometry(0.008, 0.005, 8, 12, Math.PI), m.steel);
  tail.geometry.scale(1,1,4.9);
  tail.rotation.z = sx > 0 ? -Math.PI / 2 : Math.PI / 2;
  // Both ends of the bend seat in the leaves at their common tail.
  tail.position.set(sx * (R + L - 0.013), 0.012, 0);
  // the eye: a flat loop round both jaw ends at the hinge
  const eye = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.007, 8, 22), m.steel);
  eye.rotation.y = Math.PI / 2;
  eye.position.set(sx * (R + 0.012), JAW_Y, 0);
  eye.name = 'trap_eye';
  g.add(lower, upper, tail, eye);
  return g;
}

/** Chain (alternating oval links) from (x0, z0) to (x1, z1) a hair over the ground, and the ring stake at the end. */
function makeChain(x0, z0, x1, z1) {
  const m = mats();
  const g = new THREE.Group();
  g.name = 'trap_chain';
  const n = 7, link = new THREE.TorusGeometry(0.018, 0.0045, 8, 16);
  link.scale(1.6, 1, 1);
  const a = Math.atan2(z1 - z0, x1 - x0);
  for (let k = 0; k < n; k++) {
    const t = (k + 0.5) / n;
    const l = new THREE.Mesh(link, m.rust);
    l.position.set(x0 + (x1 - x0) * t, 0.008 + 0.004 * Math.sin(t * 9), z0 + (z1 - z0) * t);
    l.rotation.set(k % 2 ? Math.PI / 2 : 0.25, -a, 0, 'YXZ');
    l.castShadow = true;
    g.add(l);
  }
  const stake = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.008, 0.16, 16), m.wood);
  stake.position.set(x1, 0.03, z1);
  stake.rotation.z = 0.25;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.005, 8, 18), m.rust);
  // Seat the eye in the head of the tilted peg, along its own axis.
  ring.position.set(0, 0.099, 0).applyQuaternion(stake.quaternion).add(stake.position);
  ring.rotation.set(0, a, stake.rotation.z, 'ZXY');
  g.add(stake, ring);
  return g;
}

/** Ground cover (snow / sand / earth) over the bar, springs and chain: a scuffed low mound + loose clumps. */
function makeCover() {
  const g = new THREE.Group();
  g.name = 'trap_cover';
  const mat = new THREE.MeshStandardMaterial({ color: GROUND.snow.color, roughness: GROUND.snow.rough, name: 'trap:cover', transparent:true, depthWrite:false });
  finishTrap(mat,true);
  const mound = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 13, 0, Math.PI * 2, 0, Math.PI / 2), mat);
  mound.scale.set(0.46, 0.03, 0.27); // top at 3 cm: the jaw rims (3–4.4 cm), the pan and the teeth (to 7 cm) show through
  // scuffed, not a turned dish: every vertex jittered (fixed pattern), the rim sunk into the ground
  const mp = mound.geometry.attributes.position;
  for (let i = 0; i < mp.count; i++) {
    const x = mp.getX(i), y = mp.getY(i), z = mp.getZ(i), n = Math.sin(x * 9.1 + z * 4.3) * 0.5 + Math.sin(x * 3.7 - z * 11.9) * 0.5;
    mp.setXYZ(i, x * (1 + 0.16 * n), y * (.82 + .24*Math.abs(n) + .09*Math.sin(23*x+26*z)*Math.cos(17*z-11*x)) - .33 * (1 - y), z * (1 + 0.16 * Math.sin(z * 7 + x * 5)));
  }
  mound.geometry.computeVertexNormals();
  mound.receiveShadow = true;
  mound.name = 'trap_mound';
  g.add(mound);
  const clump = new THREE.SphereGeometry(1, 11, 7);
  // loose clumps over the springs and across the jaw rims: the ring never reads as a clean circle
  const spots = [[0.32, 0.08, 0.06], [-0.36, -0.06, 0.05], [0.42, -0.1, 0.04], [0.15, 0.13, 0.05], [-0.17, -0.07, 0.045], [-0.06, 0.18, 0.04], [0.09, -0.17, 0.05], [-0.2, 0.25, 0.035]];
  for (const [x, z, r] of spots) {
    const c = new THREE.Mesh(clump, mat);
    c.position.set(x, .008, z);
    c.scale.set(r, r * .48, r * .76);
    c.receiveShadow = true;
    g.add(c);
  }
  return g;
}

function turned(section,steps=24) {
  return new THREE.LatheGeometry(section.map(([r,h])=>new THREE.Vector2(r*.001,h*.001)),steps);
}

// Join pieces which never move relative to one another. Keep the two
// rims separate so the mirrored half retains its reversed winding.
function batchTrap(parent,pieces) {
  const inv=parent.matrixWorld.clone().invert();
  const parts=pieces.map(o=>{
    const g=o.geometry.applyMatrix4(o.matrixWorld).applyMatrix4(inv);
    o.removeFromParent();
    return g;
  });
  const mesh=new THREE.Mesh(mergeGeometries(parts),pieces[0].material);
  mesh.castShadow=pieces[0].castShadow;
  mesh.receiveShadow=true;
  parent.add(mesh);
}
function assemble(body,cover,jaws,springs) {
  batchTrap(body,[...body.children,...springs.flatMap(o=>o.children)].filter(o=>o.isMesh && !o.name));
  for (const jaw of jaws) batchTrap(jaw,jaw.children.filter(o=>o.material.name==='trap:teeth'));
  batchTrap(cover,[...cover.children]);
  const chain=body.getObjectByName('trap_chain');
  // Rest points are the contacts between links. Keep the last bend
  // free so the weight hangs down while the long run takes up slack.
  const pieces=chain.children.slice();
  const elbow=new THREE.Group(), peg=new THREE.Group();
  elbow.name='trap_links';
  peg.name='trap_peg';
  elbow.position.lerpVectors(pieces[2].position,pieces[3].position,.5);
  peg.position.copy(pieces[7].position);
  peg.position.y=.012;
  chain.add(elbow,peg);
  chain.updateWorldMatrix(true,true);
  batchTrap(chain,pieces.slice(0,3));
  batchTrap(elbow,pieces.slice(3,7));
  peg.attach(pieces[7]);
  peg.attach(pieces[8]);
  elbow.attach(peg);
  const pivot=new THREE.Group();
  pivot.name='trap_tail';
  pivot.position.set(-.473,0,.005);
  chain.position.copy(pivot.position).negate();
  pivot.add(chain);
  body.add(pivot);
}
function forge(compact) {
  const m = mats();
  const root = new THREE.Group();
  root.name = 'bear_trap';
  const body = new THREE.Group();
  body.name = 'trap_body';
  root.add(body);
  // cross bar (the jaws' hinge axle) and the pan with its dog
  const bar = new THREE.Mesh(softBox(2*R+.06,.012,.03,.002,0,1), m.steel);
  bar.position.y = 0.012;
  // Dished stamping, raised lip and a visible turned boss underneath.
  const pan = new THREE.Mesh(turned([
    [0,-4],[53,-4],[62,-3],[65,-1],[65,2],[63,4],
    [61,4],[57,2],[54,2],[53,1],[50,2],[0,2],
  ],48),m.rust);
  pan.position.y = 0.032; // the pan sits up in the middle of the open jaws
  pan.name = 'trap_pan';
  const dog = new THREE.Mesh(softBox(.014,.005,.091,.002,0,2), m.steel);
  dog.position.set(.04,.036,.058);
  dog.rotation.y = 0.3;
  for (const p of [bar, pan, dog]) p.castShadow = true;
  body.add(bar, pan, dog);
  const boss=new THREE.Mesh(turned([[0,6],[14,6],[14,18],[10,22],[10,29],[0,29]]),m.steel);
  body.add(boss);
  const tab=new THREE.Mesh(softBox(.034,.011,.115,.003,0,1),m.steel);
  tab.position.set(.053,.0125,.058);
  body.add(tab);
  const barrel=new THREE.Mesh(new THREE.CylinderGeometry(.012,.012,.033,20),m.steel);
  barrel.rotation.z=Math.PI/2;
  barrel.position.set(.053,.026,.101);
  body.add(barrel);
  const cap=turned([[0,0],[8,0],[8,2],[7,4],[5,5],[0,5]],16);
  for (const sign of [-1,1]) {
    const plate=new THREE.Mesh(softBox(.034,.032,.046,.007,0,2),m.steel);
    plate.position.set(sign*.164,.021,0);
    const hub=new THREE.Mesh(new THREE.CylinderGeometry(.015,.015,.044,24),m.steel);
    hub.position.set(sign*.177,.03,0);
    hub.rotation.z=Math.PI/2;
    const pin=new THREE.Mesh(cap,m.steel);
    pin.rotation.z=-sign*Math.PI/2;
    pin.position.set(sign*.198,.03,0);
    const rivet=new THREE.Mesh(cap,m.steel);
    rivet.position.set(sign*.137,.018,0);
    body.add(plate,hub,pin,rivet);
  }
  // jaws on the hinge axle (x axis at JAW_Y)
  const hinge = new THREE.Group();
  hinge.position.y = JAW_Y;
  const ja = makeJaw(1), jb = makeJaw(-1);
  hinge.add(ja, jb);
  body.add(hinge);
  const se = makeSpring(1), sw = makeSpring(-1);
  body.add(se, sw);
  body.add(makeChain(-(R + 0.3), 0.01, -(R + 0.42), 0.26)); // from the west spring's tail to the stake
  const cover = makeCover();
  root.add(cover);
  markTrap(root);
  if (compact) {
    assemble(body,cover,[ja,jb],[se,sw]);
    root.traverse(o=>{ if (o.isMesh) o.geometry.userData.shared=true; });
  }
  return root;
}

// The hand stage and the ground entity share their buffers, as on the
// radio. Only the scuff material and the moving joints belong to one
// instance. Never re-forge a mesh on the ability completion tick.
let fixture;
/**
 * @param {{theater?: string, heading?: number, compact?: boolean}} [o]
 * @returns {THREE.Group} with userData.setSprung(t 0..1) and setGround(theater)
 */
export function makeBearTrap(o = {}) {
  const root=o.compact ? (fixture ||= forge(true)).clone() : forge(false);
  const body=root.getObjectByName('trap_body');
  const ja=body.getObjectByName('trap_jaw_a'), jb=body.getObjectByName('trap_jaw_b');
  const se=body.getObjectByName('trap_spring_e'), sw=body.getObjectByName('trap_spring_w');
  for(const spring of [se,sw]) {
    spring.userData.upper=spring.getObjectByName('trap_leaf');
    spring.userData.eye=spring.getObjectByName('trap_eye');
  }
  const pan=body.getObjectByName('trap_pan'), cover=root.getObjectByName('trap_cover');
  if(o.compact) {
    const scuff=cover.children[0];
    scuff.material=scuff.material.clone();
    finishTrap(scuff.material,true);
  }
  cover.userData.mat=cover.children[0].material;
  body.rotation.y = o.heading ?? 0;
  const U = root.userData;
  U.jaws = [ja, jb];
  U.springs = [se, sw];
  U.cover = cover;
  U.tail=body.getObjectByName('trap_tail');
  U.links=body.getObjectByName('trap_links');
  U.peg=body.getObjectByName('trap_peg');
  U.setSprung = (t) => {
    t = Math.max(0, Math.min(1, t));
    U.sprung = t;
    const a = (Math.PI / 2) * (1 - (1 - t) ** 3) * 0.97; // ease-out snap; shut a hair short of vertical (teeth meet)
    ja.rotation.x = -a; ja.position.z = 0.006 * t;
    jb.rotation.x = a; jb.position.z = -0.006 * t;
    for (const s of U.springs) {
      const sx = s === se ? 1 : -1;
      s.userData.upper.rotation.z = -sx * .125 * t; // the upper leaf springs open
      s.userData.eye.position.set(sx * (R + 0.012 + 0.002 * t), JAW_Y + 0.035 * t, 0); // the eye rides up the jaw heels
    }
    cover.visible = !U.paved && t < 0.5; // kicked off when it snaps
    pan.position.y = 0.032 - 0.012 * t;
  };
  U.setGround = (theater) => {
    const gnd = GROUND[theater] || GROUND.temperate;
    cover.userData.mat.color.setHex(gnd.color);
    cover.userData.mat.roughness = gnd.rough;
    U.theater = theater;
  };
  U.setGround(o.theater || 'snow');
  U.setSprung(0);
  return root;
}

/** Sizes for tests: jaw radius / hinge height / teeth per jaw. */
export const BEAR_TRAP = { R, JAW_Y, TEETH };
