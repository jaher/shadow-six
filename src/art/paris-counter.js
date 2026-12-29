import {
  Color, Float32BufferAttribute, Group, LatheGeometry, Mesh, MeshStandardMaterial,
  PlaneGeometry, TubeGeometry, LineCurve3, Vector2, Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { softBox } from './surface.js';
import { streetJoinery } from './paris-stone.js';

// The Marais charcuterie has a projecting double-fronted window, unlike
// the flush cases on the other streets. The matching hook rail and tiles
// now sit on the original interior plane. Keep real objects on the sill in
// front of it. Nothing extends beyond the original 34 cm mahogany case.
export function maraisCounter({ cx, cy, cz, vw, vh, nx, nz }, brass) {
  const stand = new Group();
  stand.name = 'paris:charcuterie_3d_vitrine';
  stand.position.set(cx, cy, cz);
  stand.rotation.y = Math.atan2(nx, nz);
  const wood = streetJoinery('wood_oak');
  const china = new MeshStandardMaterial({ name: 'paris:stoneware', roughness: .36, vertexColors: true });
  const trim = new MeshStandardMaterial({ color: 0x2d281f, roughness: .32, metalness: .61 });
  const bins = new Map();
  function part(g, x, y, z, m, colour) {
    if (!bins.has(m)) bins.set(m, []);
    if (colour !== undefined) {
      const attr = g.attributes.position, data = new Float32Array(attr.count * 3), c = new Color(colour);
      for (let i = 0; i < attr.count; i++) {
        const k = .5 + .5 * Math.min(1, Math.max(0, attr.getY(i)) / .043);
        data[3*i] = c.r*k;
        data[3*i+1] = c.g*k;
        data[3*i+2] = c.b*k;
      }
      g.setAttribute('color', new Float32BufferAttribute(data, 3));
    }
    bins.get(m).push(g.translate(x,y,z));
  }
  function block(w,h,d,x,y,z,m = wood) {
    part(softBox(w,h,d,.006,2.5,1), x,y,z,m);
  }
  function pot(profile,x,y,z,m,colour) {
    part(new LatheGeometry(profile.map(([u,v]) => new Vector2(u,v)), 32), x,y,z,m,colour);
  }
  const top = vh/2, counter = -top + .31;
  block(vw-.04,.265,.298, 0,counter-.153,.173);
  block(vw-.012,.048,.321, 0,counter-.024,.174);
  for (const s of [-1,1]) {
    block(.045,vh+.008,.331, s*(vw-.039)/2,0,.164);
    block(vw+.031,.049,.343, 0,s*top,.166);
  }
  block(.028,vh-.047,.023, 0,0,.328,trim);
  block(vw-.049,.025,.023, 0,top-.192,.328,trim);
  block(vw-.055,.009,.015, 0,counter-.023,.337,brass);

  // Curled stoneware lips, a glazed belly and a fine painted line. Two
  // covered crocks on the right, a shallow bowl on the oak board opposite.
  for (const [x,h,r,hue] of [[.21,.174,.098,0xad6f39],[.47,.133,.085,0xdbc29f],[.674,.151,.076,0x965439]]) {
    const z = x === .47 ? .202 : .163;
    pot([[0,0],[.76*r,0],[.81*r,.006],[.85*r,.015],[r,.12*h],[r,.81*h],[.89*r,.9*h],
         [.91*r,.95*h],[r,.96*h],[r,h],[0,h]], x,counter,z,china,hue);
    pot([[1.002*r,.71*h],[1.002*r,.75*h]], x,counter,z,china,0x4a2618);
    pot([[0,h],[r,h],[.95*r,h+.006],[.82*r,h+.012],[.18*r,h+.021],[.12*r,h+.025],
         [.18*r,h+.032],[.16*r,h+.037],[0,h+.039]], x,counter,z,china,0x4e2c19);
  }
  block(.618,.035,.238,-.45,counter+.0175,.167);
  pot([[0,0],[.069,0],[.074,.009],[.079,.018],[.105,.046],[.118,.072],
       [.122,.073],[.122,.080],[.117,.081],[.101,.067],[.078,.035],[.061,.023],[0,.023]],
       -.54,counter+.035,.165,china,0xd5bc93);
  // Guard rod and two sockets, seated on the counter.
  const span = vw*.5 - .097, y = counter+.084;
  const rail = new LineCurve3(new Vector3(-span,0,0), new Vector3(span,0,0));
  part(new TubeGeometry(rail,1,.007,12),0,y,.308,brass);
  for (const side of [-1,1]) {
    pot([[.017,0],[.017,.008],[.01,.011],[.008,.077],[.012,.082],[.009,.091],[0,.095]],
      side*span,counter,.308,brass);
  }
  for (const [material, parts] of bins) {
    const mesh = new Mesh(mergeGeometries(parts), material);
    mesh.receiveShadow = true;
    stand.add(mesh);
  }
  const glass = new Mesh(new PlaneGeometry(vw-.062,vh-.05), new MeshStandardMaterial({
    name: 'paris:charcuterie_front_glass', color: 0xd2efff, roughness: .088, metalness: .19,
    envMapIntensity: 1.45, transparent: true, opacity: .116, depthWrite: false,
  }));
  glass.position.z = .345;
  glass.renderOrder = 4;
  stand.add(glass);
  return stand;
}
