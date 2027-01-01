/** Paris freight. Loads share geometry within one mission. Only the
 * rendering moves at a raised kerb. Navigation still uses each original
 * circular pitch, including the extra room for the men to pass. */
import * as THREE from 'three';
import { coarseIndex, refinement } from './refinement.js';
import { rng } from './dressing.js';
import { LIFT } from './pavement/road-mesh.js';
import { Freight, freightFinish } from './freight.js';
import { appendCases } from './freight-cases.js';
import { appendCask } from './freight-cask.js';
import { drum } from './freight-drums.js';

// [centre X, centre Z, yaw, optional scale, dX, dZ]. The first two
// values and the zone radius are the original street colliders.
const sites = {
  hq: { radius:.95, poses:[
    [248.4, 88.0, 0.5], [271.6, 88.2, -0.5],
    [248.5, 79.4, 0.0], [255.2, 79.4, 0.1], [267.8, 79.4, -0.1], [272.4, 79.4, 0.0],
  ]},
  ammo: { radius:.92, poses:[
    [271.2, 82.6, -0.03, 0.98],
    [261.2, 79.4, -0.15],
    [254.2, 88.0,  0.20],
  ]},
  quay: { radius:.90, poses:[
    [354.0, 146.5, 0.95, .96, -.027, .048], [384.0, 164.5, 0.36], [414.0, 176.5, 0.30], [432.0, 182.0, 0.30],
    [  8.0, 210.0, -2.08], [ 20.0, 195.0, -2.08], [ 34.0, 176.0, -0.96],
    [ 96.0, 105.5, -0.40], [124.0,  96.5, -0.22], [140.0,  92.5, -0.16], [156.0,  90.0, -0.12],
    [202.0, 109.8,  0.06], [215.8, 110.2,  0.12], [234.5, 115.0,  0.24], [248.5, 121.0, -.06, .92, 0, -.165],
    [250.5,  96.0, -.06, .88, 0, -.165], [260.0,  98.4, -.14, .96, 0, -.11], [270.0, 101.0, .02],
    [ 27.0, 184.5, -0.96],
    [289.2, 103.8,  0.22],
  ]},
  yard: { radius:.90, poses:[[251.8, 80.1, 0]] },
};

const loads = {
  watch: [
    {x:-.44,y:0,z:0,w:.86,d:.70,h:.72,rot:0},
    {x:.44,y:0,z:0,w:.86,d:.70,h:.72,rot:0},
    {x:0,y:.72,z:0,w:.91,d:.66,h:.68,rot:-.08},
  ],
  lawn: [0,1,2].map(i => ({x:0,y:.47*i,z:0,w:.78,d:.64,h:.47,rot:0})),
  parvis: [{x:0,y:0,z:0,w:.92,d:.76,h:.68,rot:0}],
  quay: [
    {x:-.309,y:0,z:0,w:.94,d:.66,h:.78,rot:0},
    {x:-.31,y:.78,z:0,w:.76,d:.53,h:.56,rot:.12},
  ],
  hq: [
    {x:-.425,y:0,z:0,w:.825,d:.74,h:.74,rot:0},
    {x:.425,y:0,z:0,w:.825,d:.74,h:.74,rot:0},
    {x:0,y:.74,z:0,w:.86,d:.64,h:.54,rot:.10},
  ],
  ammo: [
    {x:-.29,y:0,z:0,w:1.02,d:.74,h:.72,rot:0},
    {x:-.29,y:.72,z:0,w:.74,d:.48,h:.36,rot:-.08},
  ],
  yard: [
    {x:0,y:0,z:0,w:1.47,d:.96,h:.78,rot:0},
    {x:.1,y:.78,z:0,w:.95,d:.72,h:.56,rot:.16},
  ],
};

// Ropes and nail heads shrink to a fraction of a pixel. Collapse those
// triangles on the same colour, depth and AO schedule as the parked cars.
class Cargo extends Freight {
  coarse = [];
  board(x,y,z,w,h,d,axis,shade,iron) {
    const start = this.p.length/3;
    super.board(x,y,z,w,h,d,axis,shade,iron);
    if (iron && h<.018) for (let i=start; i<this.p.length/3; i++) this.coarse[i] = start;
  }
}

function assembly(kind, seed, lift, lows) {
  const group = new THREE.Group(), batch = new Cargo(), R = rng(seed);
  group.name = 'paris:freight:' + kind;
  function add(geometry, set) {
    const m = new THREE.Mesh(geometry,freightFinish(set));
    m.castShadow = m.receiveShadow = true;
    group.add(m);
  }
  appendCases(batch,loads[kind],R);
  if (kind==='quay') {
    const first = batch.p.length;
    for (const z of [-.293,.293]) appendCask(batch,batch,.51,z,.276,.84,R()*2*Math.PI,12);
    // At Quai de Montebello the casks and cases sit either side of
    // the edge of the paved carriageway, on two different surfaces.
    if (lift) for (let i=first+1; i<batch.p.length; i+=3) batch.p[i] += lift;
  }
  const high = batch.geometry();
  const count = high.attributes.position.count;
  high.userData.representatives = Uint32Array.from({length:count},(_,i)=>batch.coarse[i] ?? i);
  const low = coarseIndex(high,[high]);
  delete high.userData.representatives;
  lows.set(high,low);
  add(high,'fir');
  if (kind==='ammo') {
    const tank = new Freight();
    drum(tank,new THREE.Matrix4().makeTranslation(.55,0,.04),0x596047,24);
    add(tank.geometry(),'drum');
  }
  return group;
}

export function parisFreight(world) {
  const prefabs = new Map(), lows = new Map(), batches = [], lod = refinement();
  const ground = (x,z) => {
    const raised = world.roads?.at(x,z);
    // The macroscopic cobble sheet is 16 mm above undressed terrain.
    return Math.max(.012,(world.terrain?.groundY?.(x,z) || 0) + Math.max(.016, raised ? LIFT+raised.raise : 0),
      world.drawGroundY?.(x,z,true) || 0);
  };
  function place(kind,x,z,yaw,scale=1,dx=0,dz=0) {
    x += dx; z += dz;
    const c = Math.cos(yaw)*scale, s = Math.sin(yaw)*scale;
    const y = kind==='quay' ? ground(x-.309*c,z+.309*s) : ground(x,z);
    const dy = kind==='quay' ? (ground(x+.51*c,z-.51*s)-y) / scale : 0;
    const lift = Math.abs(dy)>.005 ? dy : 0;
    const seed = 441 + Math.abs(Math.round(x*3+z*11))%3;
    const key = kind+'|'+seed+'|'+lift;
    if (!prefabs.has(key)) prefabs.set(key,assembly(kind,seed,lift,lows));
    const group = prefabs.get(key).clone();
    group.position.set(x,y,z);
    group.rotation.y = yaw;
    group.scale.setScalar(scale);
    const mesh = group.children[0], high = mesh.geometry, low = lows.get(high);
    mesh.material = lod.apply(mesh.material);
    mesh.customDepthMaterial = lod.shadow;
    mesh.userData.aoMaterial = lod.normal;
    batches.push({position:group.position,mesh,high,low});
    return group;
  }
  function add(parent, colliders, kind) {
    const {poses, radius} = sites[kind];
    for (const p of poses) {
      parent.add(place(kind,...p));
      colliders.push([p[0], p[1], radius]);
    }
  }
  function frame(camera) {
    lod.frame(camera);
    for (const b of batches) b.mesh.geometry = lod.active(b.position,b.mesh.geometry===b.high) ? b.high : b.low;
  }
  function dispose() {
    for (const [high,low] of lows) { high.dispose(); low.dispose(); }
    lod.dispose();
  }
  // The circular colliders of the fortified sites above are unchanged.
  // Street dressing has its own placements. The Concorde stack sits just
  // inside the carriageway. At the park, stand three cases on one side
  // of the raised curb instead of bridging the lawn and promenade.
  function post(parent, x, z, turn, site) {
    // The lawn tree is at (190.5,118), within half a metre of the old
    // case centres. Shift the full stack onto the turf beside the trunk.
    const c = Math.cos(turn), s = Math.sin(turn), u = site==='lawn' ? 1.51 : 0;
    const w = site==='kerb' ? 0 : site==='parvis' ? -.2 : site==='lawn' ? .12 : -.27;
    const kind = site==='lawn' || site==='parvis' ? site : 'watch';
    parent.add(place(kind, x+c*u-s*w, z+s*u+c*w, -turn));
  }
  return {add, frame, dispose, post, ground};
}
