// Field trousers must enter the shaft from above. Tuck the hidden
// hem inside each boot once, before the shoulder mesh is subdivided.
import { MathUtils, Vector3 } from 'three';

const fitted = new WeakSet();
const field = { start: .032, span: .115, taper: .375, back: .024 };
// Short desert boots flex deeply as the wearer goes prone. Ease
// the buried hem toward the shin before the ankle folds inward.
const tropical = { start: .023, span: .088, taper: .55, back: .010 };
const distant = { start: .023, span: .215, taper: .64, back: .003 };

// Riding boots originally bent with the thigh, closing the top across the
// knee in prone transitions. End each upper below the joint, keep the
// leather on the shin and transfer the cloth to the thigh above the lip.
function rider(mesh, pants, shaft, ankle, knee, side) {
  const { position: p, normal: n, skinIndex: j, skinWeight: w, _mask: mask } = mesh.geometry.attributes;
  const thigh = mesh.skeleton.bones.findIndex(b => b.name === 'thigh_' + side);
  const calf = mesh.skeleton.bones.findIndex(b => b.name === 'calf_' + side);
  if (thigh < 0 || calf < 0 || !w || !j || !shaft) return;
  const s = side === 'l' ? 1 : -1;
  const dx = (knee.x-ankle.x)/(knee.y-ankle.y), dz = (knee.z-ankle.z)/(knee.y-ankle.y);
  const v = new Vector3();
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), d = y - knee.y;
    if (d < -.165 || d > .14 || p.getX(i)*s <= 0) continue;
    const skin = mask.getX(i) > .5;
    const boot = i >= shaft.first && i <= shaft.last;
    if (!skin && !boot && (i < pants.first || i > pants.last)) continue;
    const x = p.getX(i), z = p.getZ(i);
    let thighWeight = 0;
    v.fromBufferAttribute(n, i);
    if (boot) {
      // Across the last 101 mm ease to 29% of the original vertical
      // spacing. Draw outlying corners into a slightly inclined roll.
      const t = MathUtils.clamp((d+.145)/.112, 0, 1), blend = t*t*(3-2*t), slope = 6*t*(1-t)/.112;
      const lo = Math.max(0, d+.116), hi = Math.max(0, d+.015);
      const ox = x-knee.x-.009*s, oz = z-knee.z+.016;
      const lip = .126*oz - .012*s*ox;
      const height = y - (.71*(lo*lo-hi*hi)/.202 - blend*lip);
      const sy = 1 - .71*(lo-hi)/.101 + slope*lip;
      const radius = Math.max(.001, Math.hypot(ox, oz));
      const tuck = .05 + Math.max(0, 1-.067/radius)*.54;
      const scale = 1 - .73*blend*tuck;
      p.setXYZ(i, x+(scale-1)*ox, height, z+(scale-1)*oz);
      // Cofactors of the local deformation, including the radial and
      // vertical tapers. A shared normal stays shared across a UV split.
      const k = radius > .067 ? -.73*blend*.067*.54/(radius*radius*radius) : 0;
      const a = scale+k*ox*ox, b = k*ox*oz, c = scale+k*oz*oz;
      const g = -.73*slope*tuck, q = g*ox, h = g*oz, m = -.012*s*blend, e = .126*blend;
      v.set((sy*c-e*h)*v.x+(e*b-m*c)*v.y+(m*h-sy*b)*v.z,
            (h*b-q*c)*v.x+(a*c-b*b)*v.y+(q*b-a*h)*v.z,
            (q*e-sy*b)*v.x+(m*b-a*e)*v.y+(a*sy-m*q)*v.z);
      // Round the highlight on the visible fold, preserving its inside wall.
      v.normalize();
      const radial = (v.x*ox+v.z*oz)/radius;
      const turn = .90*blend*MathUtils.smoothstep(radius,.042,.061)*MathUtils.smoothstep(radial,-.70,-.06);
      v.multiplyScalar(1-turn);
      v.x += turn*ox/radius;
      v.z += turn*oz/radius;
    } else {
      // Keep the hidden knee skin under both layers. The cloth reaches
      // inside the opening even after long triangles are subdivided.
      const t = MathUtils.clamp((d+.010)/.092, 0, 1);
      const blend = 1-t*t*(3-2*t), slope = -6*t*(1-t)/.092;
      const f = MathUtils.clamp((d+.014)/.072, 0, 1);
      const a = skin ? .58 : .37*(1-f*f*(3-2*f)), da = skin ? 0 : -.37*6*f*(1-f)/.072;
      const cx = knee.x+d*dx+.013*s, cz = knee.z+d*dz-.030;
      const height = skin ? knee.y-.101+d*.40 : y-.081*blend;
      const sy = skin ? .40 : 1-.081*slope;
      p.setXYZ(i, x+a*(cx-x), height, z+a*(cz-z));
      v.y = (1-a)*v.y - v.x*(a*dx+da*(cx-x)) - v.z*(a*dz+da*(cz-z));
      v.x *= sy;
      v.z *= sy;
      const q = MathUtils.smoothstep(height-knee.y, -.023, .050);
      const old = j.getX(i) === thigh ? w.getX(i) : j.getY(i) === thigh ? w.getY(i) : 0;
      thighWeight = q + (old-q)*MathUtils.smoothstep(d, .069, .14);
    }
    v.normalize();
    n.setXYZ(i, v.x, v.y, v.z);
    const main = Math.max(thighWeight, 1-thighWeight);
    const thighFirst = thighWeight > .5;
    j.setXYZW(i, thighFirst ? thigh : calf, thighFirst ? calf : thigh, 0, 0);
    w.setXYZW(i, main, 1-main, 0, 0);
  }
}

function tailor(mesh) {
  const g = mesh.geometry;
  if (!g.index || fitted.has(g)) return;
  const { position: p, normal: n, _mask: mask } = g.attributes;
  if (!p || !n || !mask) return;
  fitted.add(g);
  // UV splits are still in the same index run. The boot meshes
  // sometimes share a run so measure the opening on each leg.
  // Separate the trouser run from a smock or coat over both legs.
  const overlaps = new Int32Array(p.count), index = g.index.array;
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i], b = index[i + 1], c = index[i + 2];
    overlaps[Math.min(a, b, c)]++;
    overlaps[Math.max(a, b, c)]--;
  }
  let open = 0, first = 0, low = Infinity, left = -Infinity, right = -Infinity, pants;
  const top = { l: 0, r: 0 }, shafts = {};
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    low = Math.min(low, y);
    if (p.getX(i) > 0) left = Math.max(left, y);
    else right = Math.max(right, y);
    open += overlaps[i];
    if (open) continue;
    if (low < .02 && Math.max(left, right) < .60) {
      if (top.l < left) shafts.l = { first, last: i };
      if (top.r < right) shafts.r = { first, last: i };
      top.l = Math.max(top.l, left);
      top.r = Math.max(top.r, right);
    }
    if (low > .145 && low < .54 && Math.min(left, right) > .75 && mask.getY(first) > .5 &&
        (!pants || i - first > pants.last - pants.first))
      pants = { first, last: i, low };
    first = i + 1;
    low = Infinity;
    left = right = -Infinity;
  }
  if (!pants) return;

  const { bones, boneInverses } = mesh.skeleton;
  const joint = name => {
    const m = boneInverses[bones.findIndex(b => b.name === name)];
    return m && new Vector3().setFromMatrixPosition(m.clone().invert());
  };
  const v = new Vector3();
  for (const side of ['l', 'r']) {
    const s = side === 'l' ? 1 : -1;
    const rim = top[side];
    const short = rim > .17 && rim < .21 && pants.low < .18;
    const high = rim > .48 && rim < .59 && pants.low > .43;
    if (!high && !short && (rim < .37 || rim > .46)) continue;
    // The lowest tropical mesh has a 31 cm diagonal from the
    // trouser cuff to the knee. Carry its fold farther up the shin.
    const { start, span, taper, back } = short ? (mesh.name === 'LOD2' ? distant : tropical) : field;
    const ankle = joint('foot_' + side), knee = joint('calf_' + side);
    if (!ankle || !knee || knee.y <= ankle.y) continue;
    if (high) {
      rider(mesh, pants, shafts[side], ankle, knee, side);
      continue;
    }
    // Work in the splayed shin frame. The shaft surrounds the
    // calf muscle, centred behind and just outside the shin bone.
    const dx = (knee.x - ankle.x)/(knee.y - ankle.y);
    const dz = (knee.z - ankle.z)/(knee.y - ankle.y);
    for (let i = pants.first; i <= pants.last; i++) {
      if (p.getX(i)*s <= 0) continue;
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      // Ease into the knee across the long triangles in the
      // simplified meshes. Keep the sole and shaft unchanged.
      const t = MathUtils.clamp((y - rim + start) / span, 0, 1);
      if (t >= 1) continue;
      const cx = ankle.x + (y-ankle.y)*dx + .006*s;
      const cz = ankle.z + (y-ankle.y)*dz - back;
      const a = taper*(1-t*t*(3-2*t)), slope = -taper*6*t*(1-t)/span;
      p.setXYZ(i, x + a * (cx - x), y, z + a * (cz - z));
      // Preserve the normal across the split UVs.
      v.fromBufferAttribute(n, i);
      v.y = (1-a)*v.y - v.x*(a*dx+slope*(cx-x)) - v.z*(a*dz+slope*(cz-z));
      v.normalize();
      n.setXYZ(i, v.x, v.y, v.z);
    }
  }
}

export function fitShafts(tpl) {
  tpl.gltf.scene.traverse(m => {
    if (m.isSkinnedMesh && /^LOD[012]$/.test(m.name)) tailor(m);
  });
}
