/**
 * Eight Seine crossings at the campaign's compressed scale. Parapets,
 * voussoirs, spandrels, footways and deck sample the same long section.
 * The navigation layer keeps the rail, separate from the road it guards.
 */
import { BufferGeometry, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial } from 'three';
import { arches, bridgeLevel, walkRise } from './paris-bridges.js';
import { Stonework, course, steps } from './bridge-masonry.js';
import { quayMaterial } from './quay-stone.js';
import { ironFinish } from './wire-stock.js';
import { pavementMaterial, setPavementQuality } from './pavement/pavement-material.js';

const DARK = [.17, .22, .215];
const BRONZE = [.27, .49, .39];
const GOLD = [3.44, 2.16, .58];
const BED = -3.65;

// The existing street shader expects road coordinates and direction,
// including in the turns. Raised pavement needs a real depth test.
function roadway(group, br, material) {
  const p = [], ids = [], run = [], dir = [], lane = [];
  const width = br.hd;
  for (const x of steps(-br.reach, br.reach, 96)) {
    const y = bridgeLevel(br, x);
    const i = p.length / 3;
    for (const z of [-width, 0, width]) {
      p.push(x, y, z);
      run.push(x + br.x, z, width - Math.abs(z), width);
      dir.push(br.c, br.s);
      lane.push(0, br.walk + .23, 0, 1);
    }
    if (i) for (const v of [i, i + 1]) ids.push(v - 3, v - 2, v + 1, v - 3, v + 1, v);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(p, 3));
  g.setAttribute('aPave', new Float32BufferAttribute(run, 4));
  g.setAttribute('aPvDir', new Float32BufferAttribute(dir, 2));
  g.setAttribute('aPvMisc', new Float32BufferAttribute(lane, 4));
  g.setAttribute('aPvCut', new Float32BufferAttribute(new Float32Array(p.length / 3).fill(1), 1));
  g.setIndex(ids);
  g.computeVertexNormals();
  const road = new Mesh(g, material);
  road.userData.clip = false;
  road.receiveShadow = true;
  road.name = 'paris:setts';
  group.add(road);
}

function paving({ br, paving, wall }) {
  const { hw, hd, walk, reach } = br;
  for (const side of [-1, 1]) {
    const kerb = side * (hd - walk * .5 + .006);
    // Short individual granite flags, set flush over the tapered toes.
    const joints = steps(-hw - .8, hw + .8, Math.ceil((2 * hw + 1.6) / .96));
    for (let i = 1; i < joints.length; ++i) {
      const ends = [joints[i - 1], joints[i]];
      const xs = [ends[0], (ends[0] + ends[1]) / 2, ends[1]];
      paving.loft(xs, x => {
        const y = bridgeLevel(br, x);
        return course(y - .073, y + walkRise(br, x), kerb - walk / 2, kerb + walk / 2, .012);
      }, .82 + .16 * Math.sin(i * 6.84 + side));
    }
    const sill = (hd + .126) * side;
    // A continuous cornice supports even an open railing. The drip
    // stands proud of the river face, shading the joint underneath.
    const xs = steps(-hw, hw, 68);
    paving.loft(xs, x => {
      const y = bridgeLevel(br, x);
      return course(y - .119, y + .065, sill - .211, sill + .211, .018);
    }, .94);
    paving.loft(xs, x => {
      const y = bridgeLevel(br, x);
      return course(y - .174, y - .118, sill + side * .033 - .12, sill + side * .033 + .12, .008);
    }, .64);
    // The approach crosses the existing bank, not a hole in the quay.
    const ramp = steps(hw * side, reach * side, 13).sort((a, b) => a - b);
    wall.loft(ramp, x => course(-.13, bridgeLevel(br, x) - .002, -hd, hd), .81);
  }
}

// The narrowing of the game map leaves about 1/5 of the real available
// span. Keep a wide crown over the shipping lane, springing the smaller
// flood arches separately. Use angular stations at both springings.
function arch(work, centre, section) {
  const { radius, drop, crown, steps: intervals, lip } = section;
  const main = centre === 0;
  const { br, wall, stone } = work;
  const metal = !br.pier;
  const half = br.hd + (metal ? .035 : .123);
  const trim = main ? .247 : .153;
  const point = t => [centre + radius * Math.sin(t), crown - drop * (1 - Math.cos(t))];
  const vals = steps(-Math.PI / 2, Math.PI / 2, intervals).map(point);
  const xs = vals.map(p => p[0]);
  if (metal) {
    // Leave daylight between the spandrel posts. A continuous shallow
    // deck spans six parallel arch ribs, each bearing on both banks.
    const slab = steps(-radius, radius, 48);
    work.rib.loft(slab, x => {
      const top = bridgeLevel(br, x);
      return course(top - .13, top - .013, -half, half);
    }, DARK);
    for (const z of steps(.08 - half, half - .08, 5)) {
      work.rib.loft(xs, (x, i) => {
        const y = vals[i][1];
        return course(y, y + .192, z - .08, z + .08, .012);
      }, BRONZE);
    }
  } else {
    wall.loft(xs, (x, i) => course(vals[i][1], bridgeLevel(br, x) - .013, -half, half), .93, false);
  }

  // The wedge joints are radial. Each block is narrow on the
  // intrados, broader at the top, with a shallow reveal over the bed.
  const face = metal ? work.rib : stone;
  const count = main ? 35 : 13;
  for (const side of [-1, 1]) {
    const z = side * (half + .037);
    if (!metal) {
      for (let i = 0; i < count; ++i) {
        const a = (i / count - .5) * Math.PI, b = ((i + 1) / count - .5) * Math.PI;
        const v = Math.min(.011 / Math.hypot(radius * Math.cos(a), drop * Math.sin(a)), (b - a) * .06);
        const isKey = main && i === (count - 1) / 2;
        const tint = (isKey ? 1.16 : .98) + .094 * Math.sin(i * 67 + centre + br.x);
        const edge = isKey ? .079 : .046;
        const corners = [point(a + v), point((a + b) * .5), point(b - v)];
        face.loft(corners.map(e => e[0]), (x, j) => {
          const bottom = corners[j][1] - (isKey ? .052 : lip);
          return course(bottom, bottom + trim, z - edge, z + edge, .011);
        }, tint);
      }
    } else {
      // Wrought fascia with two flanges following the lower chord.
      const trimZ = z + .073 * side;
      face.loft(xs, (x, i) => course(vals[i][1] - lip, vals[i][1] + .206, z - .061, z + .061, .014), BRONZE);
      for (const offset of [.003, .162]) {
        face.loft(xs, (x, i) => course(vals[i][1] + offset, vals[i][1] + offset + .036, trimZ - .023, trimZ + .023),
          br.id === 'pont_alexandre' ? GOLD : [.55, .61, .42]);
      }
      for (let i = 1; i < intervals; ++i) {
        const [x, y] = vals[i], top = bridgeLevel(br, x) - .118;
        if (top - y < .216 || x - vals[i - 1][0] < .101 || vals[i + 1][0] - x < .101) continue;
        const post = [x - .052, x + .052];
        face.loft(post, () => course(y + .126, top, z - .056, z + .056, .008), BRONZE);
        // Floor beams at the same stations, recessed between the fascias.
        if (side === 1 && i % 2 === 0)
          face.loft(post, () => course(y + .118, top, -half, half), DARK);
        if (br.id === 'pont_alexandre' && top - y > .352) {
          const far = vals[i + 1][0], d = far - x, v = z + .062 * side;
          face.loft(steps(x, far, 7), u => {
            const k = (u - x) / d;
            const h = bridgeLevel(br, u) - .147 - .77 * d * k * (1 - k);
            return course(h - .057, h, v - .024, v + .024);
          }, GOLD);
        }
      }
    }
  }
  return crown - drop;
}

function supports(work) {
  const { br, wall, stone } = work;
  const { hw, hd, pier, radius } = br;
  const { centre, outer, aspect } = arches(br);
  const main = arch(work, 0, centre);
  const slope = x => bridgeLevel(br, x) - .019;
  if (!pier) {
    for (const end of [-1, 1]) {
      const xs = steps(end * radius, end * hw, 10).sort((a, b) => a - b);
      wall.loft(xs, x => course(BED, slope(x), -hd - .14, hd + .14), .78);
    }
    return;
  }
  const { start, finish, offset } = outer;
  for (const end of [-1, 1]) {
    const spring = arch(work, end * offset, outer);
    const parts = steps(end * radius, end * start, 4).sort((a,b) => a - b);
    wall.loft(parts, x => course(BED, slope(x), -hd - .123, hd + .123), .83);
    const land = steps(end * finish, end * hw, 2).sort((a,b) => a - b);
    wall.loft(land, x => course(BED, slope(x), -hd - .123, hd + .123), .9);

    for (const side of [-1, 1]) {
      const x = pier * end, z = side * (hd + .087);
      const r = pier - radius, base = Math.min(spring, main) - .132;
      const cap = bridgeLevel(br, x);
      const head = br.id === 'pont_neuf' ? cap - .213 : cap - .337;
      wall.turn(x, 0, z, [[BED, r], [base, r], [head, r * .94]], .92, 22, aspect);
      stone.turn(x, 0, z, [[base - .064, r], [base - .037, r * 1.14], [base + .056, r * 1.14], [base + .086, r]], .69, 20, aspect);
      stone.turn(x, 0, z, [[head, r * .95], [head + .033, r * 1.12], [head + .105, r * 1.12], [head + .128, r]], .99, 20, aspect);
      if (br.id === 'pont_neuf') {
        // Round bastions project past the railing above the cutwaters.
        // Hold their inner face outside the walking and driving lanes.
        const bay = (set, rad, from, to, tint) => {
          const arc = steps(-1.55, 1.55, 22).map(t => x + rad * Math.sin(t));
          set.loft(arc, (u, i) => {
            const extent = .166 + rad * Math.cos((i / 11 - 1) * 1.55);
            const edge = z + side * extent;
            // Follow the deck on the upper bands too. A level cap pokes
            // through the outer rail on the downhill side of the bastion.
            const y = h => h > 0 ? bridgeLevel(br, u) + h : cap + h;
            return course(y(from), y(to), Math.min(z, edge), Math.max(z, edge), .015);
          }, tint);
        };
        bay(stone, .662, -.121, -.027, .88);
        bay(wall, .601, -.033, .956, .89);
        bay(stone, .622, .948, .988, .66);
        bay(stone, .681, .984, 1.021, 1.06);
      }
    }
  }
}

const LAMP_STEM = [
  [0, .164], [.039, .177], [.104, .177], [.135, .128], [.221, .128], [.246, .11],
  [.63, .08], [.64, .091], [.69, .091], [.74, .053],
  [1.84, .04], [1.894, .085], [1.938, .108], [1.97, .108],
];
function lantern(w, x, top, z) {
  const base = top + 1.96;
  w.iron.turn(x, top, z, LAMP_STEM, DARK);
  w.iron.turn(x, base, z, [[0, .076], [.075, .158], [.103, .16]], DARK, 12);
  w.glass.turn(x, base, z, [[.103, .139], [.43, .202]], 1, 12);
  w.iron.turn(x, base, z, [[.43, .215], [.459, .23], [.499, .187], [.59, .099], [.617, .045], [.707, .016]], DARK, 12);
  for (let k = 0; k < 4; k++) {
    const a = k * Math.PI / 2 + Math.PI / 4;
    const s = Math.sin(a), c = Math.cos(a);
    const xx = [x + .141 * c, x + .207 * c].sort((u,v) => u - v);
    w.iron.loft(xx, u => {
      const r = (u - x) / c, y = base + .09 + (r - .141) * 5.24;
      return course(y - .046, y + .046, z + s * r - .011, z + s * r + .011);
    }, DARK);
  }
}

function balustrade(w, side) {
  const { br, parapet, cap, iron } = w;
  const { hw, hd } = br;
  const z = side * (hd + .169), xs = steps(.158 - hw, hw - .158, 72);
  const high = x => bridgeLevel(br, x) + .065;
  const cast = !br.pier;
  const turned = br.id === 'pont_concorde';
  const h = cast ? 1.014 : .964;
  const rail = (material, a, b, half, cut, tint) =>
    material.loft(xs, x => course(high(x) + a, high(x) + b, z - half, z + half, cut), tint);
  rail(cap, -.002, .105, .167, .012, .8);
  if (cast) {
    rail(iron, .112, .18, .074, .009, BRONZE);
    rail(iron, h - .19, h - .147, .057, .008, DARK);
    rail(iron, h - .063, h, .08, .017, BRONZE);
    const count = Math.round(hw / .85) * 8;
    for (let n = 1; n < count; n++) {
      const x = (n * 2 / count - 1) * hw, post = n % 4 === 0;
      // Omit spindles inside the masonry stools. Seen from the
      // pavement, a pierced pedestal reads as a broken guardrail.
      const along = Math.abs(x);
      if (along > hw - .53 || Math.abs(along - hw * .64) < .29) continue;
      const r = post ? .039 : .019;
      iron.loft([x - r, x + r], u => course(high(u) + .18, high(u) + h - .063, z - r, z + r, post ? .007 : 0), post ? BRONZE : DARK);
      if (post) {
        iron.turn(x, high(x), z, [[.18, .072], [.232, .072], [.276, .043]], BRONZE, 8);
        iron.turn(x, high(x), z, [[.736, .037], [.791, .069], [.833, .056]], br.id === 'pont_alexandre' ? GOLD : BRONZE, 8);
      }
    }
  } else {
    if (turned) {
      const profile = [[.101, .113], [.175, .113], [.192, .082], [.27, .107],
        [.35, .108], [.646, .055], [.748, .086], [.773, .115], [h - .125, .115]];
      for (const x of steps(-hw + .64, hw - .64, 62)) {
        if (Math.abs(Math.abs(x) - br.pier) < .31) continue;
        parapet.turn(x, high(x), z, profile, .96, 10);
      }
    } else {
      rail(parapet, .105, h - .136, .137, 0, .984);
    }
    // A drip under the projecting cap and a bevel across each joint.
    rail(cap, h - .142, h - .108, .155, .005, .54);
    const ties = steps(.158 - hw, hw - .158, Math.round(2 * hw / 1.08));
    for (let j = 1; j < ties.length; ++j) {
      const xs = [ties[j - 1], ties[j]];
      cap.loft(xs, u => course(high(u) + h - .11, high(u) + h, z - .188, z + .188, .015),
        .966 + .064 * Math.cos(j * 87.7 + br.z));
    }
  }
  // Mount all posts on the outside of the usable width, on their own
  // masonry stools. No freestanding road or quayside lamps on the ramps.
  const foot = hw - .252;
  const lamps = br.pier || hw * .64;
  for (const end of [-1, 1]) {
    for (const offset of [foot, lamps]) {
      const x = end * offset, base = high(x);
      const pier = oz => [x - oz, x + oz];
      cap.loft(pier(.227), u => course(bridgeLevel(br, u), base + h + .034, z - .195, z + .195, .015), .91);
      cap.loft(pier(.241), () => course(base + h + .03, base + h + .12, z - .217, z + .217, .01), 1.04);
      if (offset === lamps) lantern(w, x, base + h + .12, z);
      else if (br.id === 'pont_alexandre') {
        cap.loft(pier(.205), () => course(base + h + .12, base + 2.73, z - .198, z + .198, .018), 1.16);
        cap.loft(pier(.274), () => course(base + 2.73, base + 2.91, z - .25, z + .25, .018), .96);
        iron.turn(x, base + 2.91, z, [[0, .167], [.145, .18], [.23, .091], [.326, .192], [.434, .197], [.525, .13], [.62, .028]], GOLD);
      }
    }
  }
}

export function buildSeineSpan(br, mats) {
  const group = new Group();
  group.name = 'paris:' + br.id;
  const w = {
    br,
    wall: new Stonework('vaults', 1.6), stone: new Stonework('voussoirs', .95),
    paving: new Stonework('footways', .95), rib: new Stonework('arch:iron', 1.15),
    parapet: new Stonework('parapets', 1.6), cap: new Stonework('coping', .95),
    iron: new Stonework('castings', 1.15), glass: new Stonework('lamps', 1),
  };
  roadway(group, br, mats.road);
  supports(w);
  paving(w);
  balustrade(w, -1);
  balustrade(w, 1);
  w.wall.mesh(group, mats.ashlar, true);
  w.stone.mesh(group, mats.granite, true);
  w.rib.mesh(group, mats.iron, true);
  w.paving.mesh(group, mats.granite, true);
  w.parapet.mesh(group, mats.ashlar);
  w.cap.mesh(group, mats.granite);
  w.iron.mesh(group, mats.iron);
  w.glass.mesh(group, mats.glass);
  return group;
}

export function addSeineCrossings(world) {
  const decks = world._m15BridgeDecks;
  if (!decks?.length) return;
  let quality = world.terrain?.quality || world.game?.renderer?.presetName || 'medium';
  const mats = {
    ashlar: quayMaterial('ashlar'), granite: quayMaterial('granite'),
    glass: new MeshStandardMaterial({ color: 0xb4ab91, roughness: .2, metalness: .18 }),
    iron: ironFinish('ibeam', false),
    road: pavementMaterial('setts', { quality, theater: 'temperate', wear: .62, weeds: .028, cracks: .09, puddles: .13 }),
  };
  mats.iron.vertexColors = true;
  mats.road.polygonOffset = false;
  for (const br of decks) {
    const rec = world.structures.get(br.id);
    const parent = rec.object3d;
    if (!parent) continue;
    const span = buildSeineSpan(br, mats);
    const hidePlaceholder = () => {
      for (const child of parent.children) if (child !== span) child.visible = false;
    };
    hidePlaceholder();
    if (rec.library?.ready) rec.library.ready.then(hidePlaceholder);
    parent.add(span);
    parent.visible = true;
    parent.userData.artSwapped = true;
  }
  world.onBelTick?.(() => {
    if (world.terrain?.quality && world.terrain.quality !== quality) {
      quality = world.terrain.quality;
      setPavementQuality(mats.road, quality);
    }
  });
}
