// The trousers and boot uppers were cut to the same radius as their
// gaiters. The Sniper's long smock and the Sapper's jerkin also share
// patches of the seat underneath them. Fit the underlayers once in the
// shared rest mesh, before pose sampling, subdivision and GPU upload.
import { BufferAttribute, MathUtils, Vector3 } from 'three';

const fitted = new WeakSet();
const gaiters = new Set(['greenberet', 'sniper', 'marine', 'sapper', 'driver', 'driver_burns']);
const { smoothstep, lerp } = MathUtils;

export function wearsGaiters(id) {
  return gaiters.has(id);
}

// The trousers occupy a contiguous range at every LOD, including UV
// splits. The shin is clear of the gaiters. Start there and use index
// ranges to find the garment boundaries in a single linear pass.
function trouserRange(g) {
  const { position, _mask: mask } = g.attributes;
  const spans = new Int32Array(position.count), index = g.index.array;
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i], b = index[i + 1], c = index[i + 2];
    spans[Math.min(a, b, c)]++;
    spans[Math.max(a, b, c)]--;
  }
  let first = 0, open = 0, shin = false;
  for (let i = 0; i < position.count; ++i) {
    const y = position.getY(i);
    if (y > .30 && y < .45 && mask.getY(i) > .5) shin = true;
    open += spans[i];
    if (open) continue;
    if (shin) return [first, i];
    first = i + 1;
  }
}

function fit(mesh, id) {
  const g = mesh.geometry;
  if (!g || fitted.has(g)) return;
  const { position, normal, _mask: mask } = g.attributes;
  if (!g.index || !position || !normal || !mask) return;
  fitted.add(g);
  const { bones, boneInverses } = mesh.skeleton;
  const rest = name => {
    const m = boneInverses[bones.findIndex(b => b.name === name)];
    return m && new Vector3().setFromMatrixPosition(m.clone().invert());
  };
  const range = trouserRange(g);
  if (!range) return;
  const [first, last] = range;
  // The Green Beret includes two loose scraps of shin inside the
  // boot. Omit their faces without renumbering the wearer or the kit.
  if (id === 'greenberet') {
    const inside = i => position.getY(i) < .16 && mask.getX(i) > .5;
    const faces = g.index.array, keep = new faces.constructor(faces.length);
    let count = 0;
    for (let j = 0; j < faces.length; j += 3) {
      const a = faces[j], b = faces[j+1], c = faces[j+2];
      if (inside(a) && inside(b) && inside(c)) continue;
      keep[count++] = a;
      keep[count++] = b;
      keep[count++] = c;
    }
    g.setIndex(new BufferAttribute(keep.subarray(0, count), 1));
  }
  // Reserve blue in the field uniform mask for the facing panel.
  // The cuff and trousers share positions as the foot bends, but
  // their stitch lines stay separate through subdivision.
  for (let i = first; i <= last; ++i) mask.setZ(i, .5);
  if (id === 'sniper') {
    for (let i = 0; i < first; ++i)
      if (mask.getY(i) > .5) mask.setZ(i, 1);
  }
  const hem = id === 'sniper' ? .673 : id === 'sapper' ? .815 : Infinity;

  const p = new Vector3(), n = new Vector3(), tangent = new Vector3(), slope = new Vector3();
  for (const side of ['l', 'r']) {
    const sign = side === 'l' ? 1 : -1;
    const ankle = rest('foot_' + side), knee = rest('calf_' + side), hip = rest('thigh_' + side);
    if (!ankle || !knee || !hip) continue;

    function tuck(v, boot, skirt, web) {
      const { x, y, z } = v;
      let cx = 0, cz = .033, taper;
      if (web) {
        // The canvas skirt flares disproportionately at the outside corner.
        // Keep the tucked edge under the webbing. Draw the loose lip
        // toward the leg axis without collapsing its inside return.
        const u = x - ankle.x - sign * .003;
        const w = z - ankle.z + .006;
        const r = Math.hypot(u, w);
        const pull = .61 * Math.max(0, 1 - .058 / Math.max(.001, r));
        v.x -= u * pull;
        v.z -= w * pull;
        const lower = Math.min(0, y - .108);
        const upper = Math.max(0, y - .197);
        v.y -= .49 * lower + .34 * upper;
        return;
      }
      if (skirt) {
        // The smock is skinned in two halves. Keep a vent for the
        // stride, lengthen the panels towards the centre and curl
        // the loose points under the hem, away from the outer face.
        const vent = 1 - smoothstep(Math.abs(x), .006, .158);
        // Leave the front panel that plants the pelvis in prone
        // untouched. Lowering it would prop up the whole torso.
        const tail = 1 - smoothstep(z, .033, .131);
        const lower = tail * (1 - smoothstep(y, .892, 1.008));
        const curl = tail * (1 - smoothstep(y, .720, .758));
        const dip = .101 * vent * lower;
        v.y -= dip;
        // Keep the bottom edge turned back against the lining.
        v.y += .010 * curl * smoothstep(Math.abs(z - .033), .077, .113);
        // Roll the seam allowance up inside both ends of the hem.
        v.y += .028 * curl * (1 - smoothstep(Math.abs(x), .080, .138));
        v.z += curl * .022 * (1 - smoothstep(z, -.094, -.069));
        v.z += (z - .033) * (.052 * lower + .19 * vent * lower);
        v.x *= 1 + .013 * lower;
        return;
      }
      if (y < .355) {
        // Work about the splayed leg axis, offset to the centre of
        // the gaiter opening. Preserve the sole and the toe box.
        const t = (y - ankle.y) / (knee.y - ankle.y);
        cx = lerp(ankle.x, knee.x, t) + sign * .007;
        cz = lerp(ankle.z, knee.z, t) - (boot ? .004 : .010);
        taper = boot ? .25 * smoothstep(y, .057, .118) : .275 * (1 - smoothstep(y, .178, .253));
        if (boot && id === 'sapper') {
          // A higher quarter leaves the inside heel supported.
          taper = .238 * smoothstep(y, .064, .126);
          cx -= sign * .004;
          cz -= .004;
        }
        if (!boot) {
          // Let slack wool blouse over the web anklet. The roll sits
          // lower at the back, opposite the pull across the instep.
          const drop = y - .13 * (z - cz) - .05 * x * sign + .009;
          const roll = smoothstep(y, .196, .238) * (1 - smoothstep(drop, .252, .326));
          taper -= roll * (.19 + .047 * Math.sin(49 * x + 27 * z));
          v.y -= .004 * roll;
        }
        // The Marine's inner shin has a long diagonal edge across
        // this fold. Carry its sewing line over the bulge so the
        // middle mesh does not turn the triangle inside out.
        if (!boot && id === 'marine') {
          const inset = Math.hypot(x - .155, y - .286, z - .054);
          v.x += .010 * (1 - smoothstep(inset, 0, .045));
        }
        if (boot && id === 'sniper') {
          // Keep the tongue behind the front of the gaiter even at
          // maximum ankle flexion halfway into the low crawl.
          v.y += .008 * smoothstep(y, .100, .124);
          v.z -= .009 * smoothstep(y, .081, .121) * smoothstep(z, .003, .054);
        }
      } else if (id === 'sniper') {
        // Lift the gusset inside the vent as the legs separate. Ease
        // each thigh under the split smock, then take in the seat as
        // a single panel. Keep the centre seam on the midline.
        v.y += .052 * (1 - smoothstep(Math.abs(x), .025, .089)) *
          smoothstep(y, .79, .887) * (1 - smoothstep(y, .94, 1.110));
        const seat = smoothstep(y, .845, .952);
        const thigh = lerp(knee.x, hip.x, (y - knee.y) / (hip.y - knee.y));
        cx = thigh * (1 - seat) * smoothstep(Math.abs(x), 0, .028);
        const leg = .132 + .224 * smoothstep(y, .743, .829);
        taper = smoothstep(y, .673, .736) * lerp(leg, .26, seat);
      } else {
        taper = .18 * smoothstep(y, .815, .913);
      }
      v.x += taper * (cx - x);
      v.z += taper * (cz - z);
    }

    for (let i = 0; i < position.count; ++i) {
      const y = position.getY(i);
      const web = i > last && y < .26 && mask.getY(i) > .5;
      const boot = y > .057 && y < .15 && mask.getX(i) + mask.getY(i) < .5;
      const skirt = id === 'sniper' && mask.getZ(i) > .8 && mask.getY(i) > .5 && y < 1.01;
      if (!web && !boot && !skirt && (i < first || i > last || (y >= .35 && y <= hem))) continue;
      if ((position.getX(i) >= 0) !== (sign > 0)) continue;
      p.fromBufferAttribute(position, i);
      n.fromBufferAttribute(normal, i);
      // Transform the authored tangent plane through the taper. An
      // index-based normal rebuild would split welded atlas seams.
      if (Math.abs(n.y) > .9) tangent.set(0, n.z, -n.y);
      else tangent.set(n.z, 0, -n.x);
      tangent.normalize();
      slope.crossVectors(n, tangent);
      tuck(tangent.multiplyScalar(.0005).add(p), boot, skirt, web);
      tuck(slope.multiplyScalar(.0005).add(p), boot, skirt, web);
      tuck(p, boot, skirt, web);
      n.crossVectors(tangent.sub(p), slope.sub(p)).normalize();
      normal.setXYZ(i, n.x, n.y, n.z);
      position.setXYZ(i, p.x, p.y, p.z);
    }
  }
}

export function fitTrousers(tpl) {
  const id = tpl.info?.id;
  if (!gaiters.has(id)) return;
  tpl.gltf.scene.traverse(m => {
    if (m.isSkinnedMesh && /^LOD[012]$/.test(m.name)) fit(m, id);
  });
}
