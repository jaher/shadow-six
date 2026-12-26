/**
 * Intact road wheels and their fire-stripped rims. The five sections use the original dimensions in
 * tools/blender/vehicles/cars_moto/scripts. Keep every pivot, steering
 * parent, contact point, rig and measurement mesh in the exported GLB.
 */
import * as THREE from 'three';
import { gameplayGeometry, setGameplayGeometry } from '../engine/gameplay-geometry.js';
import { coarseIndex, refinement, samples } from './refinement.js';
import { prepareVehicleDetail } from './vehicle-lod.js';

const TAU = 2 * Math.PI;
// Rolling radius, bead radius, width, fasteners, mould number.
const wheels = [
  [.455, .254, .200, 6, 0], // Blitz 7.50-20
  [.400, .235, .165, 5, 1], // Horch
  [.345, .200, .165, 5, 2], // Traction
  [.335, .205, .140, 5, 3], // Kübelwagen
  [.360, .205, .160, 5, 4], // Willys
];
const steel = 1, chrome = 3, rubber = 4, tread = 5, paint = 6;
const rimFinish = 0x84837a;
const dark = 0x201f1e, side = 0x353433, sole = 0x2d2c2b, drum = 0x393630;
const variants = new WeakMap();

// The outward half-axis is local +X on the left, -X on the right.
// A positive angle runs clockwise on the lettering seen from the kerb.
class Wheel {
  p = []; c = []; f = []; uv = []; ix = []; representatives = []; weld = [];

  constructor(hub, spec, pigment) {
    [this.r, this.rim, this.width, this.count, this.type] = spec;
    this.centre = new THREE.Vector3().setFromMatrixPosition(hub.matrixWorld);
    this.sign = Math.sign(this.centre.x);
    this.pigment = pigment;
    this.y = this.z = this.offset = 0;
  }

  vertex(x, r, angle, tint, code, u, v, ao = 1) {
    const a = this.centre, s = this.sign, col = this.col ??= new THREE.Color();
    this.p.push(a.x + s * (this.offset + x), a.y + this.y + r*Math.cos(angle), a.z + this.z - s*r*Math.sin(angle));
    col.set(tint);
    const k = ao * 255;
    this.c.push(Math.round(k*col.r), Math.round(k*col.g), Math.round(k*col.b));
    this.f.push(code);
    this.uv.push(u, v);
  }

  // The duplicated seam vertices share normals but keep U=0 and U=1.
  // Coarse and fine indices coincide exactly before the extra loops open.
  grid(angular, profile, make, invert = false, rows) {
    const rings = [], stride = angular.length;
    let start = this.f.length;
    for (let j = 0; j < profile.length; j++) {
      const count = rows?.[j][1] === 0 ? 1 : stride;
      rings.push({ start, count });
      start += count;
    }
    const point = (j, i) => rings[j].start + (rings[j].count === 1 ? 0 : i);
    for (let j = 0; j < rings.length; j++) {
      const {start, count} = rings[j];
      for (let i = 0; i < count; i++) {
        make(i,j);
        this.representatives.push(point(profile[j], angular[i]));
      }
      if (count > 1) this.weld.push(start, start+count-1);
      if (!j) continue;
      for (let i = 1; i < stride; i++) {
        const p = point(j-1,i-1), q = point(j-1,i), r = point(j,i-1), n = point(j,i);
        if (p !== q) this.ix.push(p, invert ? r : q, invert ? q : r);
        if (r !== n) this.ix.push(q, invert ? r : n, invert ? n : r);
      }
    }
  }

  lathe(rows, segments, colour, code, stride = 3, profile = samples(rows.length-1,1)) {
    this.grid(samples(segments,stride), profile, (i,j) => {
      const [x,r,ao,tint] = rows[j];
      this.vertex(x, r, i*TAU/segments, tint ?? colour, code, i/segments, (r-this.rim)/(this.r-this.rim), ao);
    },false,rows);
  }

  tyre() {
    const {r, rim, type} = this, w = this.width/2;
    const h = r-rim, street = type === 2;
    // The bead is buried under the rolled steel lip. Both shoulders
    // tuck into the tread, which has its own continuous polar strip.
    const wall = [
      [.73,-.025,.35], [.91,.018,.49], [1,.09,.74], [1.08,.218,.93],
      [1.147,.40,1], [1.156,.52,1], [1.14,.645,1], [1.092,.745,.92],
      [.996,.835,.85], [.825,.917,.76], [.58,.937,.62],
    ].map(([a,b,c])=>[w*a,rim+h*b,c]);
    const section = wall.concat(wall.slice().reverse().map(([a,b,c])=>[-a,b,c]));
    this.lathe(section,96,side,rubber,3,[0,0,2,2,5,5,5,7,7,9,10,11,12,12,14,14,16,16,16,19,19,21]);

    // Each shoulder has a tread strip. Stagger the blocks half a pitch
    // and cant the outer edges. Civilian tyres have a narrower groove.
    const blocks = street ? 40 : type === 4 ? 24 : 28, n = blocks*6;
    const relief = street ? .006 : type === 1 ? .018 : .014;
    const steps = [0,.267,.311,.35,.467,.52], cut = [0,0,.17,1,1,.17];
    const bands = [[1.02,.796],[.94,.905],[.816,.979],[.69,.994],[.26,1],[.084,.996],[0,.964]];
    const sparse = Array.from({length:n+1},(_,i)=>6*Math.round(i/6));
    for (const s of [1,-1]) {
      this.grid(sparse,[0,1,2,2,4,4,6],(i,j)=>{
        const [a,b] = bands[j], u = i%6;
        const shift = type === 4 ? .035*a : (street ? -.22 : .40) * a;
        const phase = (Math.floor(i/6) + steps[u] + shift + (s < 0 ? Math.min(.5, .8*a) : 0))/blocks;
        const depth = j === 6 ? 0 : cut[u]*Math.min(1,.3+j*.38);
        this.vertex(w*s*a,rim+h*b-relief*depth,TAU*phase,sole,tread,phase,a*s,.99-.78*depth);
      },s<0);
    }
  }

  // The bead of a burnt tyre hangs off its seat in places. A thin
  // waved loop replaces the straight black segments around the rim.
  wire() {
    const start = this.f.length, n = 72, bands = 6;
    this.grid(samples(n,3), samples(bands,2), (i,j) => {
      const a = TAU*i/n, t = TAU*j/bands;
      const lift = (.5+.5*Math.cos(a)) * (.009+.007*Math.sin(3*a+this.sign));
      const x = this.width*.419 + .004*Math.cos(t) + .003*Math.sin(a*5);
      const r = this.rim*1.001 + lift + .004*Math.sin(t);
      this.vertex(x,r,a,drum,11,i/n,j/bands);
    });
    for (let i=0;i<=n;i++) this.weld.push(start+i,start+i+bands*(n+1));
  }

  // One sector of the web. Sweep a rolled vent down from the annulus
  // into the brake drum, matching the rim loops on both long edges.
  vent(i, face) {
    const a = TAU/this.count, w = this.width/2;
    const short = [0,0,2,4,4];
    const edge = [...samples(12,3).slice(0,-1),...short.map(n => n+12)];
    const around = edge.slice(0,-1).concat(edge.map(n => n+16));
    const sections = [
      [.88,0,0,1], [.88,.261,.107,1], [.867,.233,.096,.89],
      [.82,.219,.09,.56], [.63,.211,.086,.25], [.53,.20,.08,.16],
    ];
    this.grid(around,[0,1,1,3,3,5],(n,j)=>{
      const [x, width, height, ao] = sections[j];
      const u = Math.min(1,(n%16)/12), v = Math.max(0, (n%16-12)/4);
      const edgeAngle = (i+(n%32 < 16 ? u : 1-u))*a;
      const radius = .58+.22*(n%32 < 16 ? v : 1-v);
      const t = TAU*(n-14)/32;
      const angle = j ? a*(i+.5)+width*Math.cos(t) : edgeAngle;
      const r = j ? .69+height*Math.sin(t) : radius;
      this.vertex(x*w, this.rim*r, angle, j>=4 ? dark : face, paint, 0, 0, ao);
    });
  }

  metal() {
    const {rim:r,type,pigment:body,count} = this, w = this.width*.5;
    const bright = type === 2 && !this.stripped, face = bright ? 0xaaa495 : body;
    const n = 12*count;
    this.lathe([
      [-w*.79,0,.26,dark],[-w*.8,r*.88,.23,dark],[-w*.65,r*.95,.63],
      [w*.68,r*.971,.55],[w*.93,r*1.01,.71],[w*.96,r*1.024,.86],
      [w*.986,r*1.022,1,rimFinish],[w*.995,r*.995,1],[w*.95,r*.972,.83],
      [w*.8,r*.958,.55],[w*.6,r*.923,.27],[w*.57,r*.867,.4],
      [w*.70,r*.835,.9],[w*.84,r*.822,1],[w*.88,r*.8,1],
    ].reverse(),n,face,paint,3,[0,0,2,3,3,5,6,6,8,this.stripped ? 9 : 8,10,10,12,12,14]);
    this.lathe([[w*.82,0,.4],[w*.81,r*.24,.43],[w*.74,r*.30,.47],
      [w*.74,r*.50,.61],[w*.81,r*.55,.89],[w*.88,r*.58,1]],n,face,paint,3,[0,0,2,3,3,5]);
    for (let i=0; i<count; ++i) this.vent(i,face);
    for (let i=0; !bright && i<count; ++i) {
      const a = i*TAU/count;

      this.y = .409*r*Math.cos(a); this.z = -.409*r*this.sign*Math.sin(a);
      const rad = type===0 ? .016 : .014;
      this.lathe([[w*.74+.006,0],[w*.74+.006,rad*1.41],[w*.74+.003,rad*1.56],
        [w*.74-.002,rad*1.62,.42]],24,drum,steel,3,[0,1,1,3]);
      this.lathe([[w*.74+.025,0,.54],[w*.74+.025,rad*.68,1],[w*.74+.022,rad],
        [w*.74+.008,rad,.76],[w*.74+.005,rad*.9,.53]],6,0x908575,steel,1,[0,0,2,4,4]);
    }
    this.y = this.z = 0;
    if (bright) {
      this.lathe([[1.21*w,0],[1.19*w,.17*r],[1.15*w,.32*r],[1.02*w,.458*r],
        [.957*w,.49*r],[.945*w,.54*r],[.88*w,.55*r],[.73*w,.52*r,.44]],64,0xd4d4ca,chrome,3);
    } else {
      this.lathe([[1.125*w,0,.94],[1.12*w,.115*r,1],[1.1*w,.15*r,.89],[1.05*w,.163*r,.78],
        [.96*w,.165*r,.29],[.95*w,.209*r,1,rimFinish],[.905*w,.22*r,.57],[.88*w,.254*r,.86],
        [.853*w,.28*r],[.775*w,.31*r,.67],[.716*w,.32*r,.4]],48,body,paint,3,[0,0,2,2,4,5,6,7,7,9,10]);
    }
  }

  finish(mesh) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(this.p,3));
    g.setAttribute('uv',new THREE.Float32BufferAttribute(this.uv,2));
    g.setAttribute('color',new THREE.Uint8BufferAttribute(this.c,3,true));
    g.setAttribute('finish',new THREE.Uint8BufferAttribute(this.f,1));
    g.setIndex(this.ix);
    g.computeVertexNormals();
    const a = g.attributes.normal, v = new THREE.Vector3(), w = new THREE.Vector3();
    for(let k=0;k<this.weld.length;k+=2){
      const i=this.weld[k],j=this.weld[k+1];
      v.fromBufferAttribute(a,i).add(w.fromBufferAttribute(a,j)).normalize();
      a.setXYZ(i,v.x,v.y,v.z);
      a.setXYZ(j,v.x,v.y,v.z);
    }
    g.applyMatrix4(mesh.matrixWorld.clone().invert());
    g.userData.representatives = this.representatives;
    const low = coarseIndex(g,[g]);
    delete g.userData.representatives;
    return { high:g, low };
  }
}

function specFor(model) {
  if (model.startsWith('opel_blitz_')) return wheels[0];
  if (model.startsWith('horch901_')) return wheels[1];
  if (model.startsWith('citroen11_')) return wheels[2];
  if (model.startsWith('kubelwagen_')) return wheels[3];
  if (model.startsWith('willys_mb_')) return wheels[4];
}

// Fit the shared template before vehicleFinish registers its material
// coordinates. The GLB's dequantization transform lives below the pivot.
export function fitRoadWheels(root, model) {
  const spec = specFor(model);
  if (!spec) return;
  const pigment = model.endsWith('winter') ? 0xb3b4ad : model.includes('_dak') ? 0x9b835b
    : model.endsWith('_od') ? 0x5c613d : 0x6e7374;
  const stripped = model.endsWith('_burnt');
  const material = new THREE.MeshStandardMaterial({ name: stripped ? 'kit:veh_wreck' : 'veh:wheel', vertexColors: true });
  const parts = [], forms = new Map();
  let pivot;
  root.updateMatrixWorld(true);
  root.traverse(hub => {
    if (!/^(wheel_[fr][lr]|spare_[lr])$/.test(hub.name)) return;
    const meshes = [];
    hub.traverse(o => { if (o.isMesh) meshes.push(o); });
    const expected = stripped ? 'kit:veh_wreck' : 'veh:tyre';
    if (meshes.length !== 2 || !meshes.some(o => o.material.name === expected)) return;
    const twin = spec === wheels[0] && hub.name.startsWith('wheel_r');
    for (const mesh of meshes) {
      const b = new Wheel(hub, spec, stripped ? 0x625243 : pigment);
      if (stripped) {
        b.stripped = true;
        // The wreck already sits down on the axles. Let the rolled bead
        // reach the ground, including the small lean of a damaged axle.
        if (hub.name.startsWith('wheel_')) b.rim = b.centre.y / 1.024;
      }
      const build = mesh.material.name === 'veh:tyre' ? 'tyre'
        : stripped && mesh.material.name === 'veh:soot' ? 'wire' : 'metal';
      // Same-side wheels (including the Horch spares) have identical
      // dequantisation transforms. Only the panel and measurement differ.
      const key = build + b.sign + (twin ? 'pair' : '') + '/' + b.rim;
      let form = forms.get(key);
      if (!form) {
        if (twin) b.offset = .125;
        b[build]();
        if (twin) {
          b.sign *= -1;
          b[build]();
        }
        form = b.finish(mesh);
        forms.set(key, form);
      }
      const high = new THREE.BufferGeometry();
      for (const [k,a] of Object.entries(form.high.attributes)) high.setAttribute(k,a);
      high.setIndex(form.high.index);
      setGameplayGeometry(high,gameplayGeometry(mesh.geometry));
      mesh.geometry = high;
      pivot ??= b.centre.applyMatrix4(mesh.matrixWorld.clone().invert());
      const scale = mesh.matrixWorld.elements[0];
      if (stripped) material.userData.rolled = scale;
      else material.userData.mould = { type: b.type, scale };
      mesh.material = material;
      parts.push({ mesh, index:form.low.index });
    }
  });
  if (!parts.length) return;
  return () => {
    // Share both sets of indices and the plane across instances, while
    // allowing the mesh on each wheel to select its own index buffer.
    // Only refine a tread at 68-173 px/m in the 540-line reference.
    // The 54/63 px/m index change stays inside the fully collapsed band.
    // Even at the tightest tactical scale (9 m high), stripped rims
    // stay below 30 in this reference. They use the collapsed indices
    // after returning from perspective as well as on first entry.
    const detail = refinement(pivot,stripped ? 252 : 300), refined = detail.apply(material);
    prepareVehicleDetail(detail);
    parts[0].mesh.geometry.addEventListener('dispose', detail.dispose);
    for (const {mesh, index} of parts) {
      const high = mesh.geometry, low = new THREE.BufferGeometry();
      for (const [k,a] of Object.entries(high.attributes)) low.setAttribute(k,a);
      low.setIndex(index);
      setGameplayGeometry(low, gameplayGeometry(high));
      const info = { high, low, detail, pivot };
      variants.set(high,info);
      variants.set(low,info);
      high.addEventListener('dispose', () => low.dispose());
      mesh.material = refined;
    }
  };
}

export function wheelDetail(lod) {
  const list = [];
  lod.traverse(o => {
    const info = variants.get(o.geometry);
    if (!info) return;
    o.customDepthMaterial = info.detail.shadow;
    o.userData.aoMaterial = info.detail.normal;
    list.push({ o, ...info });
  });
  if (!list.length) return;
  const at = new THREE.Vector3(), {detail} = list[0];
  return camera => {
    detail.frame(camera);
    for (const {o,high,low,pivot} of list) {
      at.copy(pivot).applyMatrix4(o.matrixWorld);
      o.geometry = detail.active(at,o.geometry === high) ? high : low;
    }
  };
}
