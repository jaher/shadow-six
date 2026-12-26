/** Open the lower cab of the intact Opel Blitz (cargo and tanker).
 * Model-space dimensions in tools/blender/vehicles/cars_moto/scripts/blitz.py.
 * Keep the original parts, hinge axes, seat sockets and measured hull. */
import * as THREE from 'three';
import { gameplayGeometry, setGameplayGeometry } from '../engine/gameplay-geometry.js';
import { softBox } from './surface.js';
import { nearer } from './detail-bands.js';
import { sheet } from './coachwork.js';

const black = 0x212122, seal = 0x33322c, steel = 0x928d80, bright = 0xc3c3b6;
const axis = new THREE.Vector3(0, 1, 0);
const sides = [-1, 1];
const empty = new THREE.BufferGeometry();
empty.setAttribute('position', new THREE.Float32BufferAttribute([], 3));

/** One indexed draw per moving part. Finish tags share a shader and a
 * packed wear field. 0 painted, 1 bare metal, 2 cloth, 3 polished. */
class Fittings {
  p = []; n = []; c = []; f = []; ix = [];

  constructor(close) { this.close = close; }

  add(g, tint, finish = 0) {
    const start = this.p.length / 3, col = new THREE.Color(tint);
    const { position: p, normal: n } = g.attributes;
    for (let i = 0; i < p.count; i++) {
      this.p.push(p.getX(i), p.getY(i), p.getZ(i));
      this.n.push(n.getX(i), n.getY(i), n.getZ(i));
      this.c.push(255 * col.r, 255 * col.g, 255 * col.b);
      this.f.push(finish);
    }
    const ix = g.index;
    for (let i = 0; i < ix.count; i++) this.ix.push(start + ix.getX(i));
  }

  box(col, at, size, r = .006, finish = 0, pitch = 0) {
    const bevel = Math.min(r, Math.min(...size) * .48);
    const g = !this.close && bevel <= .016 ? new THREE.BoxGeometry(...size)
      : softBox(...size, bevel, 0, this.close && r >= .04 ? 2 : 1);
    if (pitch) g.rotateX(pitch);
    this.add(g.translate(...at), col, finish);
  }

  rod(col, start, end, r, finish = 0, count = 10) {
    const d = new THREE.Vector3().fromArray(end).sub(new THREE.Vector3(...start));
    const g = new THREE.CylinderGeometry(r, r, d.length(), this.close ? count : Math.max(6, Math.floor(count / 2)));
    const mid = new THREE.Vector3(...start).addScaledVector(d, .5);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(axis, d.normalize()));
    this.add(g.translate(mid.x, mid.y, mid.z), col, finish);
  }

  geometry(frame) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Uint8BufferAttribute(this.c, 3, true));
    g.setAttribute('finish', new THREE.Uint8BufferAttribute(this.f, 1));
    g.setIndex(this.ix);
    return g.applyMatrix4(frame.matrixWorld.clone().invert());
  }

  mount(parent, material, label) {
    const g = this.geometry(parent);
    setGameplayGeometry(g, empty);
    const part = new THREE.Mesh(g, material);
    part.name = 'cab:' + label + (this.close ? ':near' : ':far');
    part.visible = !this.close;
    part.userData.clip = false;
    part.castShadow = part.receiveShadow = true;
    parent.add(part);
  }
}

// The original loft is solid all the way to the window sills. Match its
// four cross sections in metres, never exporter triangle numbers. Also
// remove the boxes replaced by pressed vents and the instrument surround.
function lower(p) {
  const x = Math.abs(p.x), z = p.z;
  return x > .865 && x < .955 && (Math.abs(p.y - .92) < .006 || (p.y > 1.532 && p.y < 1.646))
    && ((z > .024 && z < .056) || Math.abs(z - 1.30) < .006 || Math.abs(z - 1.39) < .006);
}
function dash(p) {
  return Math.abs(Math.abs(p.x) - .89) < .006 && p.y > 1.625 && p.y < 1.735 && p.z > .893 && p.z < 1.186;
}
function louvre(p) {
  return Math.abs(Math.abs(p.x) - .428) < .014 && p.y > 1.065 && p.y < 1.375 && p.z > 1.689 && p.z < 2.43;
}
function mirror(p) {
  return Math.abs(p.x) > .939 && p.y > 1.729 && p.y < 2.047 && p.z > 1.27 && p.z < 1.5;
}
function lining(p) {
  return Math.abs(Math.abs(p.x) - .95) < .004 && p.y > 2.016 && p.y < 2.036 && p.z < 1.325;
}
function instruments(p) {
  return p.y > 1.65 && p.y < 1.75 && p.z > .887 && p.z < .905;
}
function wipers(p) {
  return p.y > 1.846 && p.y < 2.032 && p.z > 1.35 && p.z < 1.4;
}

// Crown and turned-under edges of the two sweeps in blitz.py. Restrict
// the cut to the profile stations so it misses the lamp and chassis.
const widthStations = [.43,.44,.61,.84,.96,1.005,1.015,1.003,.995,.95,.45];
function frontWing(p) {
  const x = Math.abs(p.x);
  if (p.z < 1.045 || p.z > 2.985 || p.y < .514 || p.y > 1.053) return false;
  if (!widthStations.some(w => Math.abs(w-x) < .001)) return false;
  const r = Math.hypot(p.y-.455,p.z-2.39);
  return (r > .476 && r < .605) || (p.z < 1.48 && (p.z < 1.069 || p.z > 1.32 || x > .46) && p.y < .76 && p.y > .53);
}
function rearWing(p) {
  const r = Math.hypot(p.y-.455,p.z+1.21);
  return p.y>.63 && r>.531 && r<.574 &&
    Math.abs(Math.abs(Math.abs(p.x)-.82)-.275)<.006;
}
function towEye(p) {
  return p.z>2.97 && p.y<.509 && Math.abs(Math.abs(p.x)-.62)<.017;
}

function wheelArch(b, s, front, paint) {
  const z = front ? 2.39 : -1.21, r = front ? .56 : .57;
  const nodes = [];
  if (front) nodes.push(new THREE.Vector3(0,.53,2.945));
  for (let i=0; i<=12; ++i) {
    const a = (front ? 168-128*i/12 : 160-140*i/12) * Math.PI/180;
    nodes.push(new THREE.Vector3(0,.455+r*Math.sin(a),z-r*Math.cos(a)));
  }
  if (front) nodes.push(new THREE.Vector3(0,.72,1.39),new THREE.Vector3(0,.62,1.06));
  const turns = b.close ? (front ? 58 : 38) : (front ? 18 : 14);
  const line = new THREE.CatmullRomCurve3(nodes).getSpacedPoints(turns);
  // Across the crown, over the return, back along the underside.
  const section = front ? [
    [.43,-.006],[.51,.017],[.653,.033],[.81,.034],[.91,.02],[.965,.005],
    [.993,-.008],[1.006,-.021],[1.011,-.04],[1.014,-.059],[1.012,-.067],
    [1.007,-.07],[1.001,-.068],[.998,-.062],[.993,-.038],[.986,-.023],
    [.969,-.014],[.905,.006],[.813,.02],[.65,.018],[.525,.004],[.43,-.02],
  ] : [
    [.54,-.028],[.544,-.012],[.552,-.004],[.579,0],[.81,.009],[1.047,0],
    [1.081,-.005],[1.092,-.012],[1.098,-.023],[1.1,-.031],[1.098,-.035],
    [1.091,-.037],[1.081,-.026],[1.06,-.017],[.81,-.005],[.568,-.018],[.551,-.032],
  ];
  const profile = b.close ? section : section.filter((_,i) =>
    (front ? [0,2,4,6,10,13,15,18,21] : [0,2,4,6,9,11,13,16]).includes(i));
  if (s<0) profile.reverse();
  const width = profile.length;
  const path = line.map((a,j) => {
    const t = line[Math.min(turns,j+1)].clone().sub(line[Math.max(0,j-1)]).normalize();
    return profile.map(([x,h]) => [s*x,a.y-h*t.z,a.z+h*t.y]);
  });
  b.add(sheet(width,turns,(u,v,i,j) => [...path[j][i%width],u,v],true),paint);
  const faces = THREE.ShapeUtils.triangulateShape(profile.map(([x,y]) => new THREE.Vector2(s*x,y)),[]);
  for (const j of [0,turns]) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(path[j].flat(),3));
    const indices = faces.flat();
    g.setIndex(j ? indices.reverse() : indices);
    g.computeVertexNormals();
    b.add(g,paint);
  }
}

function cut(mesh, tests) {
  const g = mesh.geometry, ix = g.index;
  const P = g.attributes.position, a = new THREE.Vector3(), b = a.clone(), c = a.clone();
  const indices = [];
  const point = (out, i) => out.fromBufferAttribute(P, ix.getX(i)).applyMatrix4(mesh.matrixWorld);
  for (let i = 0; i < ix.count; i += 3) {
    point(a, i); point(b, i + 1); point(c, i + 2);
    if (!tests.some(test => test(a) && test(b) && test(c))) indices.push(ix.getX(i), ix.getX(i + 1), ix.getX(i + 2));
  }
  if (indices.length === ix.count) return;
  const drawn = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(g.attributes)) drawn.setAttribute(name, attr);
  drawn.setIndex(indices);
  setGameplayGeometry(drawn, gameplayGeometry(g));
  mesh.geometry = drawn;
}

function cab(b, paint, dark) {
  b.box(dark, [0, .939, .713], [1.893, .049, 1.359], .017);
  b.box(seal, [0, .967, .85], [1.77, .012, 1.015], .004);
  b.box(dark, [0, 1.28, .073], [1.87, .75, .073], .02);
  b.box(paint, [0, 1.28, 1.354], [1.88, .735, .091], .037);
  b.box(dark, [0, 1.299, 1.299], [1.765, .658, .032], .015);
  b.box(black, [0, 1.041, 1.025], [.29, .175, .62], .077);
  b.box(0x383426, [0, 1.18, .511], [1.7, .213, .55], .085, 2);
  b.box(0x514438, [0, 1.20, .551], [1.73, .118, .516], .057, 2);
  // Head lining, instrument panel and the shadow under the lip of the dash.
  b.add(sheet(b.close ? 16 : 8, b.close ? 12 : 6,(u, v) => {
    const rise = (1 - (2*u - 1)**10) * (1 - (2*v - 1)**10);
    return [1.886*(u - .5), 2.021 + .116*rise, .034 + 1.276*v, u, v];
  }), 0x423c33, 2);
  b.box(dark, [0, 2.057, 1.261], [1.792, .058, .104], .014);
  b.box(dark, [0, 2.066, .108], [1.854, .054, .147], .012);
  b.box(dark, [0, 1.608, 1.245], [1.825, .162, .223], .044);
  b.box(0x494436, [0, 1.685, 1.21], [1.79, .047, .23], .018);
  b.box(black, [0, 1.666, 1.1], [1.76, .018, .021]);
  b.rod(0x322e24, [0, 1.05, .939], [.045, 1.409, .823], .017, 1);
  b.add(new THREE.SphereGeometry(.038, b.close ? 16 : 8, b.close ? 10 : 5).translate(.045, 1.411, .823), black);
  b.rod(steel, [.45, 1.61, .845], [.45, .977, 1.165], .028, 1, 16);
  b.rod(seal, [.45, .958, 1.172], [.45, 1.021, 1.143], .048, 0, 18);
  for (const x of [.304, .445, .595]) {
    b.rod(steel, [x, 1.05, 1.316], [x, 1.012, 1.24], .011, 1);
    b.box(seal, [x, 1.009, 1.234], [.086, .022, .093], .008, 0, -.36);
  }
  for (const x of [.566, .435, .311, -.25]) {
    const r = x === .435 ? .061 : .039;
    b.rod(steel, [x, 1.608, 1.128], [x, 1.608, 1.119], r, 1, 24);
    b.rod(black, [x, 1.608, 1.117], [x, 1.608, 1.11], r*.87, 0, 24);
    // Thin ivory indicia, stamped over the dial rather than through it.
    for (let i = -5; i <= 5; ++i) {
      const c = Math.cos(.44*i)*r, s = Math.sin(.44*i)*r;
      const h = i % 2 === 0 ? .62 : .69;
      b.add(sheet(1, 1,(a, d) => {
        const v = .8+(h-.8)*d, u = .056*(a-.5);
        return [x + u*c + v*s, 1.608 + v*c - u*s, 1.109, a, d];
      }), 0xece1cc);
    }
    const a = 1.35*Math.cos(18*x);
    b.rod(0xe6b576, [x, 1.608, 1.107], [x+.67*r*Math.sin(a), 1.608+.67*r*Math.cos(a), 1.107], .0021);
    b.rod(bright, [x, 1.608, 1.107], [x, 1.608, 1.104], .005, 1);
  }
  for (const x of [.023, .089, .155]) {
    b.rod(steel, [x, 1.595, 1.143], [x, 1.595, 1.078], .008, 1);
    b.rod(black, [x, 1.595, 1.093], [x, 1.595, 1.077], .017);
  }
  for (const s of sides) {
    const x = s*.893;
    b.box(paint, [x, 1.281, .164], [.113, .723, .245], .028);
    b.box(paint, [x, 1.28, 1.315], [.113, .724, .132], .026);
    b.box(paint, [s*.951, .933, .715], [.032, .028, 1.314], .011);
    b.box(seal, [s*.943, .956, .769], [.032, .024, .945]);
    // Rails around the inner roof. Their lower edge follows the door.
    b.box(dark, [s*.895, 2.057, .686], [.113, .06, 1.232], .026);
    b.rod(paint, [s*.951, 2.075, .079], [s*.951, 2.075, 1.295], .014);
    b.box(paint, [s*.879, 1.825, 1.353], [.105, .432, .061], .023, 0, -.21);
    b.box(dark, [s*.921, 1.842, 1.283], [.052, .42, .12], .017, 0, -.09);
  }
}

function screen(b, s) {
  const point = (x, y, out) => [s*x, y, 1.349 - (y-1.84)*.1915 + out];
  const rail = (col, x, y, u, v, d, r, m) => b.rod(col, point(x, y, d), point(u, v, d), r, m);
  // Two compressed rubber seals, with an inset lip along the glass.
  for (const x of [.037, .824]) rail(black, x, 1.645, x, 2.036, .006, .013);
  for (const y of [1.643, 2.034]) rail(seal, .03, y, .83, y, .008, .012);
  rail(steel, .046, 1.648, .814, 1.648, .014, .004, 1);
  rail(black, .334, 1.687, .734, 1.781, .016, .007);
  rail(steel, .357, 1.699, .708, 1.781, .024, .0046, 1);
  rail(steel, .315, 2.024, .53, 1.734, .035, .008, 1);
  b.rod(black, point(.315, 2.021, .019), point(.315, 2.021, .048), .018, 0, 16);
}

function door(parent, s, paint, dark, material, close) {
  const b = new Fittings(close), outside = .97*s;
  b.box(dark, [s*.936, 1.311, .767], [.029, .669, .927], .013);
  b.box(0x4e493c, [s*.921, 1.327, .766], [.018, .471, .733], .008, 2);
  b.box(0x443b2d, [s*.891, 1.344, .675], [.072, .066, .339], .023, 2);
  for (const z of [.329, 1.21]) b.rod(seal, [s*.951, 1.675, z], [s*.951, 2.04, z], .012);
  for (const y of [1.68, 2.033]) b.rod(seal, [s*.956, y, .315], [s*.956, y, 1.23], .014);
  b.box(paint, [s*.953, 1.665, .768], [.052, .028, .932], .012);
  b.box(paint, [s*.975, 1.604, .766], [.035, .054, .934], .017);
  b.rod(steel, [s*.99, 1.624, .311], [s*.99, 1.624, 1.213], .004, 1);
  // Deep pressed recess and a turned handle over the existing latch.
  b.box(dark, [s*.967, 1.549, .386], [.009, .061, .19], .004);
  b.rod(steel, [s*.967, 1.55, .452], [s*.999, 1.55, .452], .023, 1, 18);
  b.rod(bright, [s*.997, 1.55, .452], [s*.997, 1.55, .316], .0127, 1, 16);
  b.rod(black, [s*.956, 1.478, .45], [s*.974, 1.478, .45], .016, 0, 16);
  b.rod(steel, [s*.974, 1.478, .45], [s*.978, 1.478, .45], .011, 1, 16);
  for (const y of [1.041, 1.464]) {
    b.box(dark, [outside, y, 1.218], [.03, .066, .065]);
    b.rod(paint, [s*.976, y-.043, 1.251], [s*.976, y+.043, 1.251], .014, 0, 14);
  }
  b.mount(parent, material, s > 0 ? 'left' : 'right');
}

function bonnet(b, s, paint, dark) {
  // The rear-facing mouths of the seven pressed slots taper back into
  // the bonnet. Round the top and bottom into the sheet on the same arc.
  for (let i = 0; i < 7; i++) {
    const z = 1.73 + .11*i;
    b.add(sheet(b.close ? 6 : 3, b.close ? 20 : 10,(u, v) => {
      const a = ((s > 0 ? 1-v : v)-.5)*Math.PI;
      const bulge = (1-u*u)*(1-Math.pow(Math.abs(Math.sin(a)), 5));
      return [s*(.414 + .033*bulge), 1.227 + .162*Math.sin(a),
        z-.038 + .009*(1-Math.cos(a)) + u*.083, u, v];
    }), paint.clone().multiplyScalar(.68));
    b.add(sheet(1, b.close ? 20 : 10,(u, v)=> {
      const a = ((s > 0 ? 1-v : v)-.5)*Math.PI;
      const bulge = u*(1-Math.pow(Math.abs(Math.sin(a)), 5));
      return [s*(.415 + .031*bulge), 1.227 + .162*Math.sin(a),
        z-.035 + .009*(1-Math.cos(a)), u, v];
    }), black);
  }
  // Seal the join between bonnet and footwell. Rolled sheet, a hinge
  // strip, an over-centre catch at each end and fasteners for the cowl.
  b.box(dark, [.42*s, .777, 1.594], [.041, .352, 1.102], .016);
  b.rod(dark, [.418*s, 1.406, 1.38], [.418*s, 1.406, 2.788], .009);
  b.rod(paint, [.427*s, .996, 1.389], [.427*s, .996, 2.768], .011);
  for (const z of [1.537, 2.589]) {
    b.rod(steel, [.424*s, .944, z], [.424*s, 1.067, z], .009, 1);
    b.rod(black, [.436*s, .958, z-.026], [.436*s, .958, z+.026], .012);
    b.box(steel, [.422*s, 1.07, z], [.022, .022, .05], .005, 1);
  }
  // Holder and silvered inner face of the wing mirror.
  b.rod(steel, [.916*s, 1.743, 1.312], [1.181*s, 1.889, 1.428], .012, 1);
  b.rod(steel, [1.181*s, 1.881, 1.428], [1.181*s, 1.917, 1.428], .013, 1);
  b.rod(black, [.884*s, 1.746, 1.313], [.961*s, 1.746, 1.313], .023);
  for (const [depth, w, h, length, tint, type] of [
    [0, .166, .151, .039, steel, 1], [-.018, .152, .137, .011, black, 0], [-.023, .142, .127, .01, bright, 3]
  ]) {
    const piece = softBox(w, h, length, .34*length, .5, 1);
    b.add(piece.translate(0, 0, depth).rotateY(s*.26).translate(1.181*s, 1.98, 1.428), tint, type);
  }
}

// Replace only the rendered rim, keeping the animated exporter pivot.
function steering(root, material) {
  const target = root.getObjectByName('steering_wheel')?.getObjectByProperty('isMesh', true);
  if (!target) return;
  const b = new Fittings(true), centre = new THREE.Vector3(.45, 1.62, .84);
  const n = new THREE.Vector3(0, .89, -.45).normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
  const place = (x, y, z) => new THREE.Vector3(x, y, z).applyQuaternion(q).add(centre).toArray();
  b.add(new THREE.TorusGeometry(.23, .014, 10, 56).applyQuaternion(q).translate(...centre.toArray()), 0x282523);
  for (const a of [-.48, 1.62, 3.72]) {
    b.rod(0x33302a, place(0, 0, -.01), place(.23*Math.cos(a), .23*Math.sin(a), 0), .009);
  }
  b.rod(black, place(0, 0, -.053), place(0, 0, .022), .043, 0, 24);
  b.rod(steel, place(0, 0, .02), place(0, 0, .025), .039, 1, 24);
  b.rod(black, place(0, 0, .021), place(0, 0, .031), .034, 0, 24);
  const g = b.geometry(target);
  setGameplayGeometry(g, gameplayGeometry(target.geometry));
  target.geometry = g;
  target.material = material;
}

export function fitLorryCab(root, model) {
  if (!/^opel_blitz_(cargo|tanker)_(grey|winter|dak)$/.test(model)) return;
  root.updateMatrixWorld(true);
  const left = root.getObjectByName('door_l'), right = root.getObjectByName('door_r');
  if (!left || !right) return;
  const snow = model.endsWith('winter'), desert = model.endsWith('dak');
  const paint = new THREE.Color(snow ? 0xb8b9af : desert ? 0x81653d : 0x5c6264);
  const dark = snow ? 0x54595b : desert ? 0x574534 : 0x303334;
  root.traverse(o => {
    if (!o.isMesh || o.geometry.index?.count < 450) return;
    if (/veh_paint|limewash/.test(o.material.name)) cut(o, [lower, lining, dash, louvre, mirror, frontWing, rearWing, towEye]);
    else if (o.material.name === 'veh:black') cut(o, [instruments, wipers]);
  });
  const m = new THREE.MeshStandardMaterial({ name: 'cab:fittings', vertexColors: true });
  for (const close of [true, false]) {
    const body = new Fittings(close);
    cab(body, paint, dark);
    for (const s of sides) {
      wheelArch(body, s, true, paint);
      wheelArch(body, s, false, paint);
      body.add(new THREE.TorusGeometry(.05,.015,close ? 10 : 6,close ? 32 : 12)
        .rotateY(Math.PI/2).translate(s*.62,.44,3.04), dark, 1);
      screen(body, s);
      door(s > 0 ? left : right, s, paint, dark, m, close);
      bonnet(body, s, paint, dark);
    }
    body.mount(root, m, 'shell');
  }
  steering(root, m);
}

// Thin edge rounds subtend less than a quarter pixel at the boundary.
// Keep both sets of indices on the template, drawing only one (including
// in the shadow and reflection passes). Decide for each instance in the
// main camera, never from pixel ratio or dynamic resolution.
export function cabDetail(lod) {
  const fine = [], coarse = [];
  lod.traverse(o => {
    if (o.name.startsWith('cab:')) (o.name.endsWith(':near') ? fine : coarse).push(o);
  });
  let close;
  return camera => {
    let px = 480 * camera.projectionMatrix.elements[5];
    if (camera.isPerspectiveCamera) {
      const e = camera.matrixWorldInverse.elements, m = lod.matrixWorld.elements;
      const depth = -(e[2]*m[12] + e[6]*(m[13]+1.6) + e[10]*m[14] + e[14]);
      px /= Math.max(.25, depth);
    }
    const wanted = nearer(px, 42, close);
    if (close === wanted) return;
    close = wanted;
    for (const o of fine) o.visible = close;
    for (const o of coarse) o.visible = !close;
  };
}
