/** Parked road vehicles for Paris. Proportions, pivots and period fittings
 * follow the project's cars_moto models (vehicle left +X, forward +Z).
 * No moving parts, sockets, navigation, obstruction or damage state here. */
import * as THREE from 'three';
import { Coachwork, coachMaterials, sheet, tile, turned } from './coachwork.js';
import { refinement } from './refinement.js';
import { LIFT } from './pavement/road-mesh.js';
import { seatTyres } from './tyre-contact.js';

const signs = [-1, 1], tau = 2 * Math.PI;
const slate = 0x515d61, steel = 0xa2a199, alloy = 0xe3e0cc, black = 0x292c2f;
const coal = 0x3a4143, tan = 0xb49b75, trim = 0x847151, pane = 0x5d818d;

/** One axisymmetric rubber casing. The four tread repeats meet at the
 * upper centre. Bead, dished centre, outer rim, boss and nuts are separate. */
function wheel(body, side, x, y, z, radius, colour) {
  const k = radius / .4, axis = side * Math.PI / 2;
  const mount = (kind, tint, profile, turns, n) => {
    const part = turned(profile, turns, .601, n).scale(k, k, k);
    body.add(kind, part.rotateY(axis).translate(x * side, y, z), tint);
  };
  mount('rubber', 0xffffff, [
    [-.07, .228], [-.075, .256], [-.09, .295], [-.098, .336], [-.094, .366],
    [-.084, .383], [-.068, .395], [-.044, .399], [0, .4], [.044, .399], [.068, .395],
    [.084, .383], [.094, .366], [.098, .336], [.09, .295], [.075, .256], [.07, .228],
  ], 4, 56);
  mount('paint', colour, [
    [-.076, .23], [.062, .23], [.077, .238], [.085, .233], [.086, .221],
    [.073, .213], [.041, .205], [.036, .18], [.048, .161], [.072, .139],
  ], 2, 40);
  const disc = (kind, c, a, b, r, n, dy = 0, dz = 0) => {
    const point = t => [(x + t * k) * side, y + dy * k, z + dz * k];
    body.rod(kind, c, point(a), point(b), r * k, n);
  };
  disc('paint', black, -.079, -.046, .232, 32);
  disc('paint', colour, -.056, .073, .148, 32);
  disc('paint', black, .071, .081, .099, 28);
  mount('metal', steel, [[.076, .085], [.097, .087], [.114, .079], [.127, .062], [.13, .051]], 1, 32);
  disc('metal', steel, .116, .13, .053, 28);
  for (let i = 0; i < 6; i++) {
    const u = Math.cos(i * tau / 6), v = Math.sin(i * tau / 6);
    disc('fine', black, .037, .049, .022, 16, .18 * u, .18 * v);
    disc('polished', alloy, .071, .102, .014, 8, .118 * u, .118 * v);
  }
}

/** Stamped wing with an undercut rolled edge. Follow the crown in actual
 * metres along both axes so the curved ends have the same finish. */
function wing(body, side, x, y, z, radius, half, colour, arch = 3.18) {
  const lip = [[-1, -.038], [-.97, -.01], [-.79, .014], [-.4, .027], [0, .034],
    [.48, .029], [.78, .017], [.91, .005], [.98, -.013], [1, -.036],
    [.992, -.05], [.97, -.054], [.94, -.042], [.89, -.019], [.75, 0], [0, .012], [-1, -.054]];
  const length = [0];
  for (let i = 1; i < lip.length; i++) {
    length.push(length[i - 1] + Math.hypot((lip[i][0] - lip[i - 1][0]) * half, lip[i][1] - lip[i - 1][1]));
  }
  const g = sheet(36, lip.length - 1, (u, v, i, j) => {
    const angle = side * arch * (u - .5), [offset, h] = lip[j];
    return [side * (x + half * offset), y + Math.cos(angle) * (radius + h),
      z + Math.sin(angle) * (radius + h), u * arch * radius / tile, length[j] / tile];
  });
  body.add('paint', g, colour);
}

function runningGear(body, colour, radius, front, rear, track, backTrack, width) {
  body.radius = radius;
  body.axles = [[track, front], [backTrack, rear]];
  body.wheels = new Coachwork();
  wheel(body.wheels, 1, 0, radius, 0, radius, colour);
  for (const side of signs) {
    wing(body, side, track, radius, front, radius * 1.31, width, colour);
    wing(body, side, backTrack, radius, rear, radius * 1.27, width, colour, 2.95);
    body.box('paint', coal, [.4 * side, radius * 1.35, 0], [.11, .17, front - rear + .85]);
  }
  for (const z of [front, rear]) {
    body.rod('paint', black, [-.74, radius, z], [.74, radius, z], .059);
    body.box('paint', coal, [0, radius, z], [.36, .21, .26], .06);
  }
}

function headlamp(body, x, y, z, radius, feet, colour) {
  const r = radius;
  body.rod('paint', coal, [x, feet, z - .045], [x, y, z - .045], .022);
  const cup = (kind, c, profile) => {
    const g = turned(profile.map(([a, b]) => [a * r, b * r]), 1, tile, 32);
    body.add(kind, g.translate(x, y, z), c);
  };
  cup('paint', colour, [[-1.4, .03], [-1.32, .5], [-1.1, .81], [-.7, .98], [-.24, 1], [0, .98]]);
  cup('metal', alloy, [[-.22, 1.01], [0, 1.03], [.095, .98], [.11, .9], [.03, .84]]);
  body.rod('metal', 0xfff6bf, [x, y, z - .035], [x, y, z + .002], .89 * r, 32);
  // Fluting behind the convex glass. It catches light without an emissive bulb.
  for (let i = -5; i <= 5; i++) {
    const dx = i * .14 * r, h = Math.sqrt((r * .84) ** 2 - dx * dx);
    body.rod('polished', i % 2 ? steel : alloy, [x + dx, y - h, z + .002], [x + dx, y + h, z + .002], .003, 6);
  }
  cup('glass', 0xfff5d8, [[.04, .9], [.14, .74], [.19, .5], [.21, .003]]);
}

// One alphabet for the whole fleet. A plate is a strip of glyph quads.
// The continuous first UV channel keeps the enamel relief in metres.
// Only the tiny second UV buffer needs individual registration numbers.
const alphabet = '0123456789WHRM ';
function plate(body, m, text, x, y, z, facing) {
  const w = .44, h = .116;
  body.box('paint', black, [x, y, z], [w, h, .017], .006);
  if (typeof document === 'undefined') return;
  if (!m.registration) {
    const image = document.createElement('canvas');
    image.width = 192;
    image.height = 384;
    const ctx = image.getContext('2d');
    ctx.fillStyle = '#eae2cd';
    ctx.fillRect(0, 0, image.width, image.height);
    ctx.fillStyle = '#171b1b';
    ctx.font = 'bold 62px sans-serif';
    ctx.textAlign = 'center';
    for (let i = 0; i < alphabet.length; ++i) {
      ctx.fillText(alphabet[i], 24 + (i % 4) * 48, 70 + Math.floor(i / 4) * 96, 38);
    }
    const map = new THREE.CanvasTexture(image);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    map.channel = 1;
    m.registration = new THREE.MeshStandardMaterial().copy(m.paint);
    m.registration.map = map;
    m.registration.name = 'veh:registration';
    m.registration.polygonOffset = true;
    m.registration.polygonOffsetFactor = m.registration.polygonOffsetUnits = -1;
  }
  body.registration = text;
  const step = (w - .012) / text.length;
  for (let j = 0; j < text.length; ++j) {
    const part = new THREE.PlaneGeometry(step, h - .011);
    const u = (j - (text.length - 1) / 2) * step;
    const uv = part.attributes.uv;
    for (let i = 0; i < 4; ++i) {
      uv.setXY(i, (u + uv.getX(i) * step) / tile, uv.getY(i) * (h - .011) / tile);
    }
    if (facing < 0) part.rotateY(Math.PI);
    body.add('registration', part.translate(x + facing * u, y, z + facing * .0089), 0xffffff);
  }
}

function register(car, serial) {
  const plate = car.getObjectByName('veh:registration');
  if (!plate) return;
  const text = car.userData.registration.replace(/\d{4,}/, n =>
    String((Number(n) + serial * 139) % (10 ** n.length)).padStart(n.length, '0'));
  const g = plate.geometry.clone();
  const uv = new THREE.BufferAttribute(new Float32Array(2 * g.attributes.position.count), 2);
  for (let i = 0; i < uv.count; ++i) {
    const j = alphabet.indexOf(text[(i >> 2) % text.length]);
    const u = (j % 4) + (i % 2 ? .97 : .03), v = 3 - Math.floor(j / 4) + (i & 2 ? .03 : .97);
    uv.setXY(i, u * .25, v * .25);
  }
  plate.geometry = g.setAttribute('uv1', uv);
  plate.castShadow = false;
}

function steering(body, x, y, z) {
  const centre = [x, y, z];
  body.rod('paint', coal, [x, y - .24, z + .28], centre, .027);
  const ring = new THREE.TorusGeometry(.202, .014, 10, 42);
  const uv = ring.attributes.uv;
  for (let j = 0; j < uv.count; j++) uv.setXY(j, uv.getX(j) * 2, uv.getY(j) * .16);
  body.add('paint', ring.rotateX(.73).translate(...centre), black);
  for (let i = 0; i < 3; i++) {
    const a = tau * (i / 3 - .25);
    body.rod('metal', steel, centre, [x + .2 * Math.cos(a), y + .149 * Math.sin(a), z + .133 * Math.sin(a)], .009);
  }
  body.rod('metal', alloy, [x, y - .01, z + .01], [x, y + .03, z - .03], .048, 24);
}

/** Split windscreen. Glazing is a single sheet inside a gasket, sloped at
 * the same angle as the frame. Wiper blades clear the glass by 6 mm. */
function windscreen(body, colour, w, y, z, h, lean) {
  const angle = -Math.atan2(lean, h), centre = [0, y + h * .5, z - lean * .5];
  const height = Math.hypot(h, lean);
  const glass = new THREE.PlaneGeometry(w * 2, height);
  glass.attributes.uv.array.set([0, height / tile, 2 * w / tile, height / tile, 0, 0, 2 * w / tile, 0]);
  body.add('glass', glass.rotateX(angle).translate(...centre), pane);
  for (const i of [-1, 0, 1]) {
    body.box('paint', colour, [i * w, centre[1], centre[2]], [i ? .054 : .028, height + .02, .042], .009, angle);
  }
  for (const j of [0, 1]) body.box('paint', colour, [0, y + j * h, z - j * lean], [w * 2 + .038, .046, .054]);
  for (const s of signs) {
    const end = (dx, t) => [dx * s * w, y + t * h, z - t * lean + .012];
    body.rod('paint', black, end(.68, .98), end(.47, .37), .008);
    body.rod('paint', coal, end(.21, .45), end(.73, .29), .011);
  }
}

function door(body, side, colour, x, y, z, height, width) {
  body.box('paint', black, [x * side, y, z], [.044, height, width], .014);
  body.box('paint', colour, [(x + .024) * side, y, z], [.037, height - .014, width - .014], .017);
  body.box('paint', colour, [(x + .043) * side, y + height * .34, z], [.024, .022, width - .022], .01);
  const p = (d, h, a) => [side * (x + d), y + h * height, z + a * width];
  body.box('paint', black, p(.043, .19, -.34), [.018, .043, .13], .009);
  body.rod('metal', alloy, p(.076, .19, -.41), p(.076, .19, -.23), .012);
  body.rod('metal', alloy, p(.041, .19, -.26), p(.076, .19, -.26), .015);
  for (const dy of [-.27, .28]) {
    body.box('fine', coal, p(.044, dy, .47), [.025, .03, .056], .007);
    body.rod('polished', steel, p(.063, dy - .042, .49), p(.063, dy + .042, .49), .009);
  }
}

function mirrors(body, x, y, z) {
  for (const side of signs) {
    const px = x * side;
    body.rod('metal', steel, [px * .87, y - .155, z - .125], [px, y, z], .012);
    body.rod('paint', coal, [px, y, z - .009], [px, y, z + .011], .07, 24);
    body.rod('metal', alloy, [px, y, z - .008], [px, y, z - .014], .063, 24);
  }
}

// No second directional shadow. Ground the underbody on the chassis
// plane, and each tyre separately at its own suspension height.
function contact(b, m, width, length) {
  if (!m.contact) {
    const n = 64, buffer = new Uint8Array(n * n * 4);
    for (let i = 0; i < n * n; ++i) {
      const x = (i % n + .5) / n - .5, y = (Math.floor(i / n) + .5) / n - .5;
      buffer[i * 4 + 3] = 231 * Math.exp(-((x * 3.26) ** 4 + (y * 3.26) ** 4));
    }
    const map = new THREE.DataTexture(buffer, n, n);
    map.generateMipmaps = true;
    map.minFilter = THREE.LinearMipmapLinearFilter;
    map.magFilter = THREE.LinearFilter;
    map.needsUpdate = true;
    m.contact = new THREE.MeshBasicMaterial({
      map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
      polygonOffsetUnits: -3, name: 'veh:contact',
    });
    m.underbody = m.contact.clone();
    m.underbody.opacity = .59;
  }
  const patch = (w, h) => new THREE.PlaneGeometry(w, h).rotateX(-Math.PI / 2).translate(0, .006, 0);
  b.add('underbody', patch(width * 1.5, length * 1.464), 0xffffff);
  b.wheels.add('contact', patch(.55, .733), 0xffffff);
}

function staffTop(b) {
  // A stretched field hood. The skin sags between the three support bows.
  const front = .619, rear = -1.88, depth = front - rear, width = .84;
  const canopy = (u, t) => {
    const x = 2 * u - 1;
    const roll = Math.pow(x, 8);
    const sag = Math.sin(3 * Math.PI * t) ** 2;
    const crease = .004 * Math.sin(x * 29 + t * 14) * roll;
    const y = 1.884 + .077 * Math.sin(t * Math.PI) - .015 * sag - .047 * x * x - .086 * roll + crease;
    return [width * x * (1 - sag * .008), y, front - depth * t, 2 * width * u / tile, depth * t / tile];
  };
  b.add('canvas', sheet(36, 30, canopy), tan);
  // Lapped lip seals the windscreen and forms the visor.
  b.add('canvas', sheet(36, 1, (u, v) => {
    const [x, y, z] = canopy(u, 0);
    return [x, 1.727 + (y - 1.727) * v, z - .021 * (1 - v), x / tile, (y - 1.727) * v / tile];
  }), trim);
  for (const s of signs) {
    b.add('canvas', sheet(30, 2, (i, v) => {
      const u = s > 0 ? 1 - i : i;
      const [x, y, z] = canopy(s > 0 ? 1 : 0, u);
      return [x + (.011 * v + .004 * Math.sin(Math.PI * v)) * s, y - .067 * v, z, u * depth / tile, v * .12];
    }), trim);
    for (const t of [0, .333, .667, 1]) {
      const [x, y, z] = canopy(s > 0 ? 1 : 0, t);
      b.box('canvas', trim, [x, y - .032, z], [.012, .088, .046], .005);
      b.rod('polished', alloy, [x, y - .049, z], [x + s * .015, y - .049, z], .009);
    }
    // Side lights are open over the two doors, with thin uprights.
    for (const z of [-1.16, -.442, .587]) {
      b.box('canvas', trim, [.83 * s, 1.552, z], [.033, .50, .054]);
    }
    for (const [z, span] of [[.078, 1.03], [-.796, .70]]) {
      const g = new THREE.PlaneGeometry(span, .465);
      const uv = g.attributes.uv;
      for (let i = 0; i < 4; ++i) uv.setXY(i, uv.getX(i) * span / tile, uv.getY(i) * .465 / tile);
      b.add('glass', g.rotateY(s * Math.PI / 2).translate(s * .828, 1.542, z), pane);
    }
    b.add('canvas', sheet(20, 12, (i, v) => {
      const u = s > 0 ? i : 1 - i;
      const t = (front + 1.175) / depth;
      const [x, y, z] = canopy(s > 0 ? 1 : 0, t + (1 - t) * u);
      const fold = Math.sin(v * Math.PI) * (.005 * Math.sin(u * 18 + v * 5) + .011 * Math.sin(u * 3));
      const height = 1.29 + v * (y - 1.29), along = z - u * (1 - v) * .345;
      return [x + s * fold, height, along, along / tile, height / tile];
    }), tan);
    for (let i = 0; i < 6; i++) {
      b.rod('polished', alloy, [.824 * s, 1.354, -1.22 - i * .18], [.862 * s, 1.354, -1.22 - i * .18], .011);
    }
    b.rod('paint', trim, [.85 * s, 1.307, -2.206], [.85 * s, 1.76, -1.85], .015);
  }
  const rearPanel = (u, v) => {
    const [x, y] = canopy(1 - u, 1);
    return [x, 1.29 + v * (y - 1.29), rear - (1 - v) * .345, 1.68 * u / tile, v / .89];
  };
  for (const [a, b2, c, d] of [[0, .275, 0, 1], [.725, 1, 0, 1], [.275, .725, 0, .28], [.275, .725, .68, 1]]) {
    b.add('canvas', sheet(16, 2, (u, v) => rearPanel(a + (b2 - a) * u, c + (d - c) * v)), tan);
  }
  b.add('glass', sheet(16, 1, (u, v) => rearPanel(.275 + .45 * u, .28 + .4 * v)), pane);
  for (const [a, b2, c, d] of [[.275, .725, .28, .28], [.275, .725, .68, .68],
    [.275, .275, .28, .68], [.725, .725, .28, .68]]) {
    b.rod('paint', trim, rearPanel(a, c).slice(0, 3), rearPanel(b2, d).slice(0, 3), .016);
  }
}

function staffCar(m, top, detail) {
  const b = new Coachwork();
  runningGear(b, slate, .4, 1.45, -1.65, .71, .71, .216);
  // Wheel wells, lockers and floor leave the cabin open.
  b.box('paint', coal, [0, .622, -.76], [1.22, .18, 3.08], .042);
  b.box('paint', slate, [0, 1.096, -1.78], [1.715, .431, 1.122], .055);
  b.box('paint', slate, [0, .81, -2.252], [1.66, .36, .189], .046);
  b.box('paint', slate, [0, 1.247, .74], [1.728, .15, .53], .048);
  b.box('paint', slate, [0, .967, .646], [1.244, .508, .33], .029);
  b.box('paint', slate, [0, 1.08, 1.54], [.91, .833, 1.37], .137);
  b.rod('metal', steel, [0, 1.498, .915], [0, 1.498, 2.181], .01);
  b.box('paint', slate, [0, 1.102, 2.196], [.734, .863, .277], .135);
  b.box('paint', black, [0, 1.102, 2.285], [.609, .724, .124], .06);
  for (let i = -9; i <= 9; i++) {
    const x = i * .03;
    const h = 1.458 - .09 * Math.pow(i / 9, 6);
    b.rod('metal', steel, [x, .789, 2.349], [x, h, 2.349], i ? .006 : .012);
  }
  b.rod('metal', alloy, [0, 1.478, 2.29], [0, 1.478, 2.357], .04, 24);
  b.box('paint', coal, [0, .706, 2.171], [1.011, .168, .227], .02);
  b.box('paint', slate, [0, .594, 2.362], [1.82, .136, .097], .021);
  b.box('paint', coal, [0, .577, -2.36], [1.72, .113, .122], .019);
  for (const s of signs) {
    wheel(b, s, .793, .782, .52, .393, slate);
    b.rod('paint', coal, [0, .782, .52], [.765 * s, .782, .52], .07);
    b.box('paint', coal, [.509 * s, .871, 1.543], [.149, .305, 1.106], .031);
    for (let i = 0; i < 10; i++) {
      const z = 1.11 + i * .075;
      b.box('paint', coal, [.453 * s, 1.228, z], [.013, .192, .034], .006, .071);
      b.box('fine', slate, [.46 * s, 1.228, z + .012], [.025, .203, .027], .011, .071);
    }
    b.box('paint', coal, [.509 * s, .597, 2.19], [.083, .092, .385]);
    b.box('paint', 0xe3dbca, [.802 * s, .594, 2.366], [.223, .143, .1], .016);
    headlamp(b, s * .691, 1.104, 1.865, .124, .738, slate);
    b.box('paint', slate, [.73 * s, .624, -.509], [.341, .081, 1.297]);
    b.box('paint', slate, [.732 * s, .899, -1.173], [.205, .812, .115]);
    // Inner liners behind the spare rollers close the wells into the cabin.
    b.box('paint', coal, [.655 * s, .96, .262], [.046, .693, .894]);
    b.box('paint', slate, [.742 * s, .934, .081], [.209, .717, .103]);
    b.box('paint', coal, [.697 * s, .941, -.515], [.079, .721, 1.255]);
    door(b, s, slate, .819, .963, -.154, .675, .571);
    door(b, s, slate, .819, .963, -.787, .675, .684);
    b.box('paint', slate, [.84 * s, 1.275, .31], [.059, .086, .513]);
    b.box('paint', coal, [.779 * s, 1.313, -.742], [.166, .032, 2.769]);
    b.box('paint', 0x543c30, [.42 * s, 1.168, -.298], [.528, .553, .135], .057, -.108);
    b.box('paint', 0x5a382d, [.42 * s, .863, -.041], [.537, .224, .596], .048);
    b.rod('paint', 0xa13e2c, [.732 * s, .773, -2.324], [.732 * s, .773, -2.38], .045, 22);
  }
  b.box('paint', 0x684a35, [0, 1.166, -1.21], [1.425, .501, .132], .063);
  for (let i = 0; i < 12; i++) {
    const x = (i - 5.5) * .113;
    b.rod('fine', 0x332218, [x, .987, -1.141], [x, 1.366, -1.141], .005);
  }
  b.box('paint', 0x634137, [0, .884, -.916], [1.547, .183, .55], .05);
  b.box('paint', coal, [0, 1.252, .552], [1.38, .165, .14]);
  for (const x of [.12, .26, .415, .57]) {
    const r = x === .415 ? .063 : .04;
    b.rod('metal', steel, [x, 1.247, .487], [x, 1.247, .465], r, 20);
    b.rod('paint', black, [x, 1.247, .465], [x, 1.247, .456], r - .008, 20);
    b.rod('polished', alloy, [x, 1.247, .455], [x + .012, 1.266, .455], .003);
  }
  // Pioneer tools held against the right locker. Fuel can on the left.
  for (const z of [-1.623, -2.06]) b.box('paint', coal, [-.882, 1.135, z], [.059, .235, .046]);
  for (const y of [1.083, 1.177]) b.rod('paint', 0xbc8856, [-.887, y, -1.379], [-.887, y, -2.188], .018);
  b.box('paint', steel, [-.877, 1.17, -1.375], [.027, .14, .182]);
  b.box('paint', coal, [-.887, 1.073, -1.478], [.059, .086, .1]);
  b.box('paint', 0x657059, [.876, 1.091, -1.781], [.135, .401, .355], .036);
  b.box('paint', coal, [.868, 1.102, -1.781], [.153, .049, .37]);
  b.rod('paint', coal, [.89, 1.306, -1.91], [.89, 1.306, -1.692], .019);
  windscreen(b, slate, .823, 1.318, .635, .466, .057);
  steering(b, .42, 1.249, .318);
  mirrors(b, .879, 1.495, .694);
  if (top) staffTop(b);
  else b.box('canvas', tan, [0, 1.411, -1.961], [1.676, .229, .482], .103);
  plate(b, m, 'WH 71604', .481, .739, 2.38, 1);
  plate(b, m, 'WH 71604', -.319, .825, -2.35, -1);
  contact(b, m, 1.91, 4.8);
  return b.assemble('horch901', m, detail);
}

/** A continuous canvas tilt stretched over five bows. Bending is entirely
 * in local space, so neither the ropes nor the weave slide in an orbit. */
function tilt(b) {
  const hood = 0xb3a182, w = 1.101, front = .162, length = 3.186;
  // Arc distances round the rolled shoulder. Keep them as U, including
  // the crown's roll, so the weave is a continuation down both sides.
  const half = [[0, 2.855], [.351, 2.844], [.701, 2.815], [.903, 2.776], [1, 2.741],
    [1.06, 2.694], [1.096, 2.601], [w, 2.437], [w, 2.247], [w, 2.057],
    [w, 1.89], [w, 1.737], [w, 1.619], [w, 1.535]];
  const profile = half.slice(1).reverse().map(([x, h]) => [-x, h]).concat(half);
  const dist = [0];
  for (let j = 1; j < profile.length; j++) {
    const [x, y] = profile[j], [u, v] = profile[j - 1];
    dist.push(dist[j - 1] + Math.hypot(x - u, y - v));
  }
  b.add('canvas', sheet(profile.length - 1, 48, (u, t, i) => {
    const [x, y] = profile[i], side = Math.pow(Math.abs(x / w), 6);
    const sag = Math.sin(4 * Math.PI * t) ** 2;
    const fold = Math.sin(y * 11 + t * 27) * .014 + .006 * Math.cos(26 * y - t * 33);
    return [x + side * Math.sign(x) * sag * (fold - .032),
      y - (.041 * (1 - side) + .006) * sag, front - t * length, dist[i] / tile, t * length / tile];
  }), hood);
  for (const s of signs) {
    const z = s > 0 ? front : front - length;
    for (let j = 0; j < 3; j++) {
      b.box('timber', 0x98978b, [s * 1.066, 1.18 + .156 * j, -1.438], [.07, .148, 3.222], .008);
      b.box('timber', 0x8e8d86, [0, 1.18 + .156 * j, z], [2.067, .148, .066], .008);
    }
    // Back flaps with a lapped seam and openable tie loops.
    const top = profile.slice(7, -7);
    b.add('canvas', sheet(top.length - 1, 6, (u, v, i) => {
      const [x, h] = top[i];
      return [s * x, 1.53 + (h - 1.53) * v, z + .012 * Math.sin(tau * 3 * u) * Math.sin(Math.PI * v),
        x / tile, (h - 1.53) * v / tile];
    }), hood);
    b.box('canvas', trim, [0, 2.159, z + .011 * s], [.067, 1.33, .019]);
    b.box('canvas', trim, [0, 1.554, z + .009 * s], [2.213, .057, .027]);
    b.box('canvas', trim, [s * 1.107, 1.554, -1.427], [.023, .051, length + .013]);
    for (let i = 0; i <= 4; ++i) {
      const t = front - .051 - i * (length - .102) / 4;
      b.box('paint', slate, [s * 1.12, 1.354, t], [.061, .58, .09], .008);
      b.box('canvas', trim, [s * 1.106, 2.112, t], [.02, 1.011, .037], .008);
      for (const y of [1.19, 1.52]) b.rod('polished', steel, [1.149 * s, y, t], [s * 1.163, y, t], .019);
    }
    for (let i = 0; i < 12; i++) {
      const t = front - .145 - i * .262;
      b.rod('fine', 0xac8b5c, [s * 1.108, 1.583, t], [s * 1.112, 1.363, t - .077], .009, 9);
    }
  }
}

function tanker(b) {
  const y = 1.76;
  b.rod('paint', slate, [0, y, -2.961], [0, y, .141], .751, 64);
  for (let i = 0; i < 4; ++i) {
    const t = -.151 - i * .811;
    b.rod('paint', coal, [0, y, t], [0, y, t - .068], .773, 64);
  }
  for (const s of signs) {
    b.box('paint', slate, [s * .858, 1.257, -1.377], [.337, .383, 2.992], .032);
    b.rod('metal', steel, [s * .81, 1.579, -.035], [s * .81, 1.579, -2.941], .057, 20);
    for (let j = 0; j < 4; ++j) {
      const z = -.177 - j * .811;
      b.box('paint', coal, [s * .792, 1.487, z], [.184, .216, .075]);
      b.rod('metal', 0x7e827f, [s * .81, 1.579, z - .041], [s * .81, 1.579, z + .041], .066);
    }
    b.rod('metal', steel, [s * .169, 1.109, -3.062], [s * .169, 2.493, -3.062], .019);
    for (const y of [1.185, 2.197]) b.rod('metal', steel, [s * .169, y, -2.939], [s * .169, y, -3.061], .015);
  }
  for (let i = 0; i <= 8; ++i) {
    b.rod('metal', steel, [-.186, 1.17 + .157 * i, -3.062], [.186, 1.17 + .157 * i, -3.062], .015);
  }
  for (const z of [-.676, -1.985]) {
    b.rod('metal', steel, [0, 2.471, z], [0, 2.586, z], .245, 32);
    b.rod('paint', coal, [0, 2.584, z], [0, 2.624, z], .266, 32);
  }
}

function lorry(m, fuel, detail) {
  const b = new Coachwork();
  runningGear(b, slate, .455, 2.39, -1.21, .825, .815, .24);
  b.box('paint', coal, [0, .837, -.025], [1.371, .281, 5.763], .053);
  b.box('paint', slate, [0, 1.044, -1.432], [2.243, .132, 3.335], .026);
  if (fuel) tanker(b);
  else tilt(b);
  b.box('paint', coal, [0, .869, .923], [1.849, .241, 1.232], .096);
  b.box('paint', slate, [0, 1.201, 1.463], [1.874, .747, .166], .076);
  b.box('paint', coal, [0, 1.49, 1.334], [1.749, .199, .188], .058);
  b.box('paint', 0x5d4033, [0, 1.162, .684], [1.668, .234, .613], .095);
  for (const x of [-.154, .055, .264, .443, .615]) {
    const r = x === .443 ? .08 : .048;
    b.rod('metal', alloy, [x, 1.489, 1.247], [x, 1.489, 1.229], r, 24);
    b.rod('paint', black, [x, 1.489, 1.231], [x, 1.489, 1.226], r - .007, 24);
    b.rod('polished', alloy, [x, 1.489, 1.225], [x + .013, 1.512, 1.224], .003);
  }
  b.rod('paint', black, [0, .986, 1.144], [0, 1.338, 1.021], .014);
  b.rod('paint', 0x523e30, [0, 1.318, 1.025], [0, 1.358, 1.018], .03, 20);
  b.box('paint', slate, [0, 1.608, .34], [1.864, 1.063, .104], .047);
  b.box('paint', slate, [0, 2.103, .917], [1.994, .135, 1.328], .065);
  b.box('paint', 0x543d30, [0, 1.465, .484], [1.639, .555, .171], .079);
  windscreen(b, slate, .923, 1.55, 1.542, .517, .112);
  steering(b, .45, 1.599, 1.094);
  mirrors(b, 1.12, 1.774, 1.51);
  b.box('paint', slate, [0, 1.228, 2.066], [1.086, .899, 1.494], .145);
  b.box('paint', slate, [0, 1.223, 2.775], [.963, .882, .234], .091);
  b.box('paint', black, [0, 1.231, 2.877], [.855, .783, .056], .026);
  b.rod('metal', steel, [0, 1.676, 1.554], [0, 1.676, 2.7], .013);
  for (let i = -6; i <= 6; i++) {
    const y = 1.231 + i * .055;
    b.rod('metal', steel, [-.402, y, 2.902], [.402, y, 2.902], .013);
  }
  // The lightning badge, bezel and lamps are fixed to the nose itself.
  for (const s of signs) {
    b.rod('metal', alloy, [s * .216, 1.258 + s * .071, 2.921], [-s * .047, 1.258 + s * .031, 2.921], .014);
    b.rod('metal', steel, [s * .424, .86, 2.901], [s * .424, 1.615, 2.901], .018);
    b.box('paint', coal, [s * .533, .697, 2.891], [.113, .146, .257]);
    b.box('paint', 0xe1dace, [s * 1.007, .637, 3.013], [.212, .167, .152]);
    b.box('paint', slate, [s * .601, .911, 2.347], [.174, .443, 1.013], .064);
    headlamp(b, s * .827, 1.232, 2.752, .134, .977, slate);
    for (let i = 0; i < 11; i++) {
      const z = 1.64 + .071 * i;
      b.box('paint', coal, [s * .541, 1.358, z], [.018, .211, .032], .008);
      b.box('fine', slate, [s * .554, 1.361, z + .012], [.029, .223, .026], .011);
    }
    b.box('paint', coal, [s * .937, .69, .945], [.325, .076, 1.42], .023);
    b.box('paint', slate, [s * .919, 1.844, .429], [.121, .517, .172], .042);
    b.box('paint', slate, [s * .918, 1.821, 1.452], [.102, .55, .114], .028, -.199);
    door(b, s, slate, .938, 1.206, .922, .818, .981);
    b.add('glass', sheet(1, 1, (u, v) => {
      const z = .473 + (1.01 - v * .112) * u;
      return [s * .934, 1.566 + .494 * v, z, z / tile, v * .494 / tile];
    }), pane);
    b.box('paint', coal, [s * .919, 1.086, -1.22], [.401, .12, 1.435], .046);
    b.box('paint', coal, [s * .776, .746, -2.492], [.502, .41, .918], .046);
    b.rod('paint', 0xae3028, [s * .852, .848, -2.932], [s * .852, .848, -2.987], .062, 22);
  }
  b.rod('metal', alloy, [-.035, 1.294, 2.92], [.035, 1.222, 2.92], .014);
  b.box('paint', slate, [0, .637, 3.01], [2.182, .16, .146], .023);
  b.box('paint', coal, [0, .699, -2.997], [1.99, .159, .106], .021);
  plate(b, m, 'WH 41892', 0, .637, 3.088, 1);
  plate(b, m, 'WH 41892', -.516, .705, -3.052, -1);
  contact(b, m, 2.26, 6.1);
  return b.assemble(fuel ? 'opel_blitz_tanker' : 'opel_blitz_cargo', m, detail);
}

/** Traction Avant with rounded tumblehome, a raked windscreen and a
 * continuously curved roof into the luggage compartment. */
function saloon(m, detail) {
  const b = new Coachwork();
  const c = 0x414e55;
  runningGear(b, c, .345, 1.55, -1.54, .73, .67, .184);
  b.box('paint', coal, [0, .38, -.247], [1.58, .144, 1.897], .044);
  b.box('paint', c, [0, .685, .675], [1.529, .621, .144], .066);
  b.box('paint', c, [0, .728, 1.378], [.953, .809, 1.524], .158);
  b.box('paint', c, [0, .665, 2.122], [.783, .83, .221], .099, -.078);
  b.box('paint', black, [0, .679, 2.216], [.684, .731, .062], .029, -.078);
  b.rod('metal', alloy, [0, 1.132, .792], [0, 1.132, 1.993], .011);
  for (let i = -8; i <= 8; ++i) {
    const y = .682 + .038 * i;
    const z = 2.251 - (y - .68) * .078;
    b.rod('metal', 0x858890, [-.328, y, z], [.328, y, z], .009);
  }
  for (const y of [.799, .911]) {
    for (const s of signs) b.rod('metal', alloy, [0, y, 2.255], [s * .289, y - .128, 2.266], .014);
  }
  windscreen(b, c, .737, .989, .685, .409, .191);
  b.box('paint', coal, [0, .947, .557], [1.455, .112, .171], .042);
  steering(b, .383, 1.073, .309);
  for (const z of [-.982, -.207]) {
    b.box('paint', 0x563d2e, [0, .888, z], [1.36, .568, .187], .081, -.117);
    b.box('paint', 0x714936, [0, .582, z + .199], [1.363, .301, .571], .097);
  }
  b.box('paint', c, [0, .651, -1.705], [1.182, .542, .929], .17);
  b.box('paint', c, [0, .869, -1.624], [1.547, .243, .964], .114, -.132);
  const rear = (u, v) => {
    const x = 1 - 2 * u;
    return [.743 * x, .929 + .493 * v - .045 * x * x,
      -1.89 + .627 * v - .035 * Math.sin(v * Math.PI), 1.486 * u / tile, v * .799 / tile];
  };
  for (const s of signs) {
    b.box('paint', coal, [s * .709, .649, -.115], [.126, .594, 1.668], .051);
    door(b, s, c, .766, .675, .193, .602, .935);
    door(b, s, c, .766, .675, -.659, .602, .755);
    b.box('paint', c, [s * .751, .828, -1.17], [.108, .339, .34], .047);
    b.box('paint', coal, [s * .741, .333, .023], [.238, .067, 2.223], .019);
    b.rod('metal', steel, [s * .867, .341, -1.102], [s * .867, .341, 1.107], .012);
    b.box('paint', c, [s * .741, .971, -.341], [.132, .067, 2.124]);
    b.rod('metal', alloy, [s * .811, .96, -1.367], [s * .811, .96, .707], .009);
    b.add('glass', sheet(9, 3, (u, v) => {
      const z = .682 - .19 * v - u * (2.057 - .372 * v);
      return [s * .738, .992 + v * .406, z, z / tile, v * .406 / tile];
    }), 0x657883);
    b.box('paint', c, [s * .735, 1.189, -.279], [.085, .439, .091], .019);
    b.box('paint', c, [s * .735, 1.189, -1.279], [.085, .471, .116], .022, .422);
    b.rod('metal', steel, [s * .765, 1.381, .54], [s * .765, 1.381, -1.233], .013);
    b.box('paint', c, [s * .547, .76, 1.531], [.182, .252, .977], .086);
    for (let i = 0; i < 9; i++) {
      const z = .904 + .07 * i;
      b.rod('paint', black, [s * .476, .797, z], [s * .476, .994, z - .025], .012, 10);
    }
    headlamp(b, s * .666, .977, 1.869, .139, .724, c);
    b.box('paint', coal, [s * .42, .353, 2.154], [.055, .068, .301]);
    b.rod('paint', 0xb22e24, [s * .559, .687, -2.053], [s * .559, .687, -2.149], .056, 24);
    b.box('paint', coal, [s * .399, .39, -2.164], [.055, .062, .369]);
    // The rear pillar follows the roof all the way to the boot.
    b.add('paint', sheet(12, 3, (u, v) => {
      const t = s === 1 ? u : 1 - u;
      const [x, y, z] = rear((1 - s) / 2, t);
      const front = -1.348 + .167 * t;
      const along = z + (front - z) * v;
      return [x + .014 * s * Math.sin(Math.PI * v), y, along, along / tile, y / tile];
    }), c);
  }
  // These pressed panels overlap the window gaskets, never the glazing.
  b.box('paint', c, [0, 1.407, -.371], [1.524, .068, 1.813], .032);
  b.add('paint', sheet(26, 18, (u, v) => {
    const x = 2 * u - 1, s = 2 * v - 1;
    const crown = (1 - .366 * x * x - .634 * x ** 8) * (1 - s ** 6);
    return [.771 * x, 1.391 + .132 * crown, -.372 - .917 * s, 1.542 * u / tile, 1.834 * v / tile];
  }), c);
  for (const [a, e, h, k] of [[0, .242, 0, 1], [.758, 1, 0, 1], [.242, .758, 0, .282], [.242, .758, .729, 1]]) {
    b.add('paint', sheet(12, k - h === 1 ? 12 : 4, (u, v) => rear(a + (e - a) * u, h + (k - h) * v)), c);
  }
  b.add('glass', sheet(12, 4, (u, v) => rear(.242 + u * .516, .282 + .447 * v)), pane);
  b.add('paint', turned([[-.101, .293], [-.073, .346], [-.035, .36], [.039, .36], [.074, .345],
    [.095, .306]], 4, tile, 54).rotateY(Math.PI).translate(0, .778, -2.194), c);
  b.rod('paint', c, [0, .778, -2.074], [0, .778, -2.29], .31, 48);
  b.rod('metal', steel, [0, .778, -2.288], [0, .778, -2.315], .121, 32);
  b.rod('paint', c, [0, .778, -2.31], [0, .778, -2.336], .089, 24);
  b.box('metal', alloy, [0, .345, 2.306], [1.841, .099, .071], .034);
  b.box('metal', alloy, [0, .365, -2.34], [1.716, .091, .068], .032);
  plate(b, m, '5846 RM 3', 0, .364, 2.348, 1);
  plate(b, m, '5846 RM 3', -.494, .391, -2.38, -1);
  mirrors(b, .842, 1.122, .639);
  contact(b, m, 1.802, 4.7);
  return b.assemble('citroen11', m, detail);
}

// A car may straddle a kerb while its origin sits on a raised stone.
// Fit a plane through all four tread heights, then take the difference on
// each wheel's spring. Only these visual instances follow the uneven road.
function axlePoints(world, holder, car) {
  const { axles } = car.userData, pos = holder.position;
  const c = Math.cos(holder.rotation.y), s = Math.sin(holder.rotation.y);
  const wheels = [];
  for (const [width, z] of axles) for (const side of signs) {
    const x = width * side * holder.scale.x, along = z * holder.scale.z;
    let h = pos.y;
    if (world) {
      const wx = pos.x + x * c + along * s, wz = pos.z - x * s + along * c;
      const road = world.roads?.raiseAt(wx, wz) || 0;
      const park = world.drawGroundY?.(wx, wz) || 0;
      h = Math.max(.018, road + LIFT, park <= .24 ? park : 0);
    }
    wheels.push({ x, z: along, h, side });
  }
  return wheels;
}

function support({ holder, car, wheels }) {
  const pos = holder.position;
  const [fr, fl, rr, rl] = wheels;
  const roll = (fl.h - fr.h + rl.h - rr.h) / (2 * (fl.x + rl.x));
  const slope = .5 * (fl.h + fr.h - rl.h - rr.h) / (fl.z - rl.z);
  car.rotation.z = Math.atan(roll);
  car.rotation.x = -Math.atan(slope);
  car.updateMatrix();
  const a = car.matrix.elements;
  pos.y = (fl.h + fr.h + rl.h + rr.h) * .25 - a[9] * (fl.z + rl.z) * .5;
  const matrix = new THREE.Matrix4(), upright = car.matrix.clone().invert();
  car.traverse(o => {
    if (!o.isInstancedMesh) return;
    for (let i = 0; i < 4; i++) {
      const { x, z, side, h } = wheels[i];
      matrix.makeRotationY(side > 0 ? 0 : Math.PI);
      const size = holder.scale.x;
      o.setMatrixAt(i, matrix.setPosition(x / size, (h - pos.y) / size, z / size).premultiply(upright));
    }
    o.instanceMatrix.needsUpdate = true;
    o.boundingSphere = o.boundingBox = null;
  });
}

function utilityCar(m, top, detail) {
  const b = new Coachwork();
  const c = 0x656862;
  runningGear(b, c, .335, 1.2, -1.2, .68, .68, .116);
  b.box('paint', coal, [0, .466, .069], [1.179, .203, 3.039], .054);
  b.box('paint', c, [0, .804, 1.15], [1.137, .263, 1.221], .075, .204);
  b.box('paint', c, [0, .629, 1.578], [1.205, .264, .302], .064);
  b.box('paint', c, [0, .754, -1.322], [1.102, .444, .872], .082);
  b.box('paint', c, [0, .816, -1.145], [1.392, .278, .752], .044);
  b.box('paint', slate, [0, .739, .597], [1.342, .485, .165], .047);
  b.box('paint', slate, [0, .44, 1.792], [1.406, .075, .077], .023);
  b.box('paint', coal, [0, .439, -1.746], [1.405, .086, .098], .022);
  // Flat spare strapped to the sloping nose.
  const spare = (kind, tint, part) => b.add(kind, part.rotateX(-Math.PI / 2 + .204)
    .translate(0, 1.025, 1.184), tint);
  spare('rubber', 0xffffff, turned([[-.072, .19], [-.079, .29], [-.061, .323], [0, .335],
    [.061, .323], [.079, .29], [.072, .19]], 4, .5, 48));
  spare('paint', c, turned([[-.069, .195], [.077, .196], [.08, .182], [.024, .136]], 2, tile, 32));
  b.rod('paint', c, [0, .971, 1.173], [0, 1.057, 1.19], .14, 32);
  b.rod('metal', steel, [0, 1.046, 1.188], [0, 1.128, 1.205], .046, 24);
  for (const s of signs) {
    const x = s * .624;
    b.box('paint', c, [x, .446, -.028], [.18, .076, 1.635]);
    b.box('paint', coal, [s * .573, .699, -.109], [.074, .521, 1.429]);
    b.box('paint', c, [s * .624, .818, 1.12], [.138, .179, .837], .046, .195);
    b.box('paint', c, [s * .53, .411, 1.667], [.099, .091, .203]);
    b.box('paint', c, [s * .51, .499, -1.639], [.064, .15, .236]);
    headlamp(b, s * .567, .866, 1.55, .091, .728, c);
    for (const z of [.211, -.478]) {
      door(b, s, c, .661, .726, z, .503, .682);
      for (let j = 0; j < 3; ++j) b.box('paint', c, [s * .704, .57 + .073 * j, z],
        [.029, .021, .594], .01);
      b.box('paint', 0x5f4935, [s * .313, .877, z - .228], [.481, .501, .099], .046, -.1);
      b.box('paint', 0x795942, [s * .313, .609, z], [.504, .116, .471], .049);
    }
    for (let j = 0; j < 8; ++j) b.box('paint', coal, [s * .319, .976, -1.21 - j * .057],
      [.315, .014, .024], .006);
    b.rod('paint', 0xb74629, [s * .487, .719, -1.74], [s * .487, .719, -1.783], .037, 18);
  }
  windscreen(b, c, .661, .967, .633, .425, .172);
  steering(b, .331, .994, .336);
  mirrors(b, .723, 1.142, .631);
  if (top) {
    b.add('canvas', sheet(24, 18, (u, v) => {
      const x = 2 * u - 1;
      const y = 1.528 + .084 * Math.sin(v * Math.PI) - .035 * x * x - .091 * x ** 8;
      return [x * .71, y, .511 - v * 1.657, 1.42 * u / tile, v * 1.657 / tile];
    }), tan);
    b.add('canvas', sheet(24, 1, (u, v) => {
      const x = 2 * u - 1;
      return [.71 * x, 1.372 + v * (.156 - .035 * x * x - .091 * x ** 8), .511, x * .71 / tile, .26 * v];
    }), trim);
    b.box('canvas', tan, [0, 1.238, -1.136], [1.414, .592, .088], .043);
    for (const s of signs) {
      b.box('canvas', trim, [s * .705, 1.411, -.32], [.026, .106, 1.691]);
      b.box('canvas', trim, [s * .694, 1.177, -.149], [.024, .46, .045]);
      b.box('canvas', tan, [s * .685, 1.187, -.958], [.053, .482, .37], .021);
      b.add('glass', sheet(1, 1, (u, v) => {
        const z = -.831 + u * (1.462 - .167 * v);
        return [.69 * s, .96 + .433 * v, z, z / tile, .433 * v / tile];
      }), pane);
    }
  } else b.box('canvas', tan, [0, 1.071, -1.03], [1.347, .209, .309], .098);
  plate(b, m, 'WH 49825', 0, .513, 1.817, 1);
  plate(b, m, 'WH 49825', 0, .482, -1.806, -1);
  contact(b, m, 1.546, 3.74);
  return b.assemble('kubelwagen', m, detail);
}

/** Group one instance's embellishments under a single visibility test. The
 * last pixels vanish at 38 px/m. 30..35 is an entirely invisible dead band. */
export function parkedCars() {
  const templates = new Map(), cars = [], pending = [];
  const detail = { low: new Map(), lod: refinement() };
  let materials, stops;
  function guards(group, posts, world) {
    if (!posts.length) return;
    materials ??= coachMaterials(detail.lod);
    const g = turned([[-.14, .105], [.06, .105], [.085, .103], [.097, .092], [.107, .081],
      [.568, .061], [.576, .075], [.585, .081], [.601, .081], [.61, .076], [.62, .069],
      [.69, .069], [.709, .068], [.725, .061], [.739, .05], [.752, .031], [.76, .001]], 1, tile, 24);
    g.rotateX(-Math.PI / 2);
    const colors = new Uint8Array(g.attributes.position.count * 3);
    for (let i = 0; i < g.attributes.position.count; ++i) {
      const y = g.attributes.position.getY(i);
      colors.set(y > .605 && y < .7 ? [139, 124, 90] : [7, 13, 13], i * 3);
    }
    g.setAttribute('color', new THREE.Uint8BufferAttribute(colors, 3, true));
    stops = new THREE.InstancedMesh(g, materials.paint, posts.length);
    stops.name = 'paris:parking_guard';
    stops.castShadow = stops.receiveShadow = true;
    const m = new THREE.Matrix4();
    posts.forEach(({ x, z }, i) => {
      const h = Math.max(.018, world.drawGroundY(x, z), LIFT + world.roads.raiseAt(x, z));
      stops.setMatrixAt(i, m.makeTranslation(x, h, z));
    });
    group.add(stops);
  }
  function place(holder, asset, paint, world) {
    const truck = asset === 'opel_blitz_cargo' || asset === 'opel_blitz_tanker';
    if (!truck && asset !== 'horch901' && asset !== 'citroen11' && asset !== 'kubelwagen') return false;
    const key = asset + '/' + paint;
    if (!templates.has(key)) {
      materials ??= coachMaterials(detail.lod);
      const top = paint === 'grey_top';
      if (truck) templates.set(key, lorry(materials, asset === 'opel_blitz_tanker', detail));
      else if (asset === 'citroen11') templates.set(key, saloon(materials, detail));
      else if (asset === 'kubelwagen') templates.set(key, utilityCar(materials, top, detail));
      else templates.set(key, staffCar(materials, top, detail));
    }
    const car = templates.get(key).clone();
    register(car, cars.length);
    // The Wallace fountain at (372,136) stamps its own mesh into the grid.
    // Fit the shorter saloon inside its original bay with 12 cm to spare
    // at the nose. All four tyres and both shadows follow the same scale.
    if (asset === 'citroen11' && holder.position.x === 369.5 && holder.position.z === 136.5) {
      holder.scale.setScalar(.90);
      holder.translateZ(-.215);
    }
    const entry = { holder, car, wheels: axlePoints(world, holder, car) };
    if (world?.scene) pending.push(entry);
    else support(entry);
    holder.add(car);
    const batches = [];
    for (const mesh of car.children) {
      const high = mesh.geometry, low = detail.low.get(high);
      if (!low) continue;
      if (mesh.castShadow) {
        mesh.customDepthMaterial = detail.lod.shadow;
        mesh.userData.aoMaterial = detail.lod.normal;
      }
      batches.push({ high, low, mesh });
      mesh.geometry = low;
    }
    cars.push({ car, position: holder.position, trim: car.getObjectByName('coachwork:trim'), batches });
    return true;
  }
  function frame(camera, world, stones) {
    if (pending.length) {
      const pavement = world.scene.getObjectByName('pavement');
      if (pavement) seatTyres(pavement, world.drawGroundY, pending, stones);
      for (const entry of pending) support(entry);
      pending.length = 0;
    }
    detail.lod.frame(camera);
    for (let i = 0; i < cars.length; i++) {
      const { position, trim, batches } = cars[i];
      const active = detail.lod.active(position, trim.visible);
      if (active === trim.visible) continue;
      trim.visible = active;
      for (const batch of batches) batch.mesh.geometry = active ? batch.high : batch.low;
    }
  }
  function dispose() {
    for (const { car } of cars) car.traverse(o => {
      if (o.isInstancedMesh) o.dispose();
      if (o.name === 'veh:registration') o.geometry.dispose();
    });
    stops?.geometry.dispose();
    stops?.dispose();
    const maps = new Set();
    detail.lod.dispose();
    for (const g of detail.low.values()) g.dispose();
    detail.low.clear();
    for (const root of templates.values()) root.traverse(o => o.geometry?.dispose());
    for (const m of Object.values(materials || {})) {
      for (const t of [m.map, m.normalMap, m.aoMap, m.roughnessMap, m.metalnessMap]) if (t) maps.add(t);
      m.dispose();
    }
    for (const t of maps) t.dispose();
    cars.length = 0;
    pending.length = 0;
    templates.clear();
    materials = null;
  }
  // The Seine launch uses the same packed enamel, drill, glass and
  // wood swatches. One owner disposes of their maps at mission change.
  return { place, guards, frame, dispose, surfaces: () => materials ??= coachMaterials(detail.lod) };
}
