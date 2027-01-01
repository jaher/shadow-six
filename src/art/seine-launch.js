/** Refit of the escape launch. Hull-local metres, +Z towards the stem,
 * +X port. Keep the rail under the old fixed bridge-clearance envelope.
 * The wheel and its two hands work in the same inclined shaft frame. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Coachwork, sheet, turned } from './coachwork.js';
import { streetJoinery } from './paris-stone.js';
import { wheelGrip } from './cab-pose.js';
import { gripBar, palmSign, curlFingers } from './boat-crew.js';
import {
  handQuat,
  twoBoneIKPole,
  wpos,
  wquat,
  handFrame,
  setWorldQuat,
  rotWorld,
} from './characters/commandos_a/ca_ik.js';

const { sin, cos, PI, hypot } = Math;
const mix = (a, b, t) => a + (b - a) * t;
const sides = [-1, 1];
const navy = 0x364b55,
  plate = 0x63777b,
  frame = 0x849292,
  sill = 0x455358;
const ink = 0x232827,
  brass = 0xd1a262,
  old = 0x91724d,
  tin = 0xb6b9ab;
const teak = 0x965e36,
  mahogany = 0x79442b,
  linen = 0xd1cfb9;
const helm = { pivot: [0, 1.318, -0.103], axis: [0, 0.012, -1], radius: 0.186 };
const pilotZ = -0.66,
  cabinFloor = 0.518,
  cockpit = 0.723;

// Original Paris GLB lines from build_paris_landmarks.py. Fair the sheer
// and the upper strakes through the offsets. Preserve the immersed chine.
// Keel z, sheer z, half-beams at keel / water / rail, rail height.
const lines = [
  [-4.85, -4.95, 0.62, 0.96, 1.06, 0.96],
  [-4.1, -4.15, 0.8, 1.16, 1.24, 0.94],
  [-2.8, -2.8, 0.92, 1.28, 1.36, 0.94],
  [-1.2, -1.2, 0.96, 1.32, 1.38, 0.96],
  [0.5, 0.5, 0.95, 1.3, 1.37, 1],
  [2, 2.05, 0.84, 1.18, 1.28, 1.06],
  [3.2, 3.35, 0.6, 0.92, 1.08, 1.14],
  [4.1, 4.35, 0.32, 0.56, 0.76, 1.22],
  [4.7, 5.05, 0.12, 0.28, 0.44, 1.3],
  [5.05, 5.5, 0.02, 0.08, 0.16, 1.36],
  [5.2, 5.75, 0, 0, 0, 1.4],
];

function station(u) {
  const i = Math.min(9, Math.floor(u * 10)),
    t = u * 10 - i;
  const a = lines[i],
    b = lines[i + 1],
    c = lines[Math.max(0, i - 1)],
    d = lines[Math.min(10, i + 2)];
  const fair = (k) => {
    const m = (b[k] - c[k]) / (b[1] - c[1]);
    const n = (d[k] - a[k]) / (d[1] - a[1]);
    const slope = (b[k] - a[k]) / (b[1] - a[1]);
    return mix(a[k], b[k], t) + (b[1] - a[1]) * t * (1 - t) * mix(m - slope, slope - n, t);
  };
  const zk = mix(a[0], b[0], t),
    z = mix(a[1], b[1], t),
    h = fair(5);
  const zw = mix(zk, z, 0.45),
    w = fair(4),
    wl = mix(a[3], b[3], t);
  const y = 0.16 + Math.max(0, (h - 0.96) * 0.38);
  return { zk, z, h, zw, w, wl, y, keel: mix(a[2], b[2], t) };
}

// A continuous rounded pipe following the stem/sheer, with longitudinal
// grain and seam coordinates in metres, including the fender lines.
function pipe(b, kind, tint, path, radius, turns = 8) {
  const v = path.map((p) => new THREE.Vector3(...p));
  const arc = new THREE.CatmullRomCurve3(v);
  const frames = arc.computeFrenetFrames(v.length - 1, false);
  const pts = arc.getSpacedPoints(v.length - 1),
    length = arc.getLength();
  b.add(
    kind,
    sheet(
      turns,
      v.length - 1,
      (u, t, i, j) => {
        const p = pts[j]
          .clone()
          .addScaledVector(frames.normals[j], radius * cos(u * 2 * PI))
          .addScaledVector(frames.binormals[j], radius * sin(u * 2 * PI));
        return [...p.toArray(), (t * length) / 0.36, (u * 2 * PI * radius) / 0.36];
      },
      true
    ),
    tint
  );
}

function hull(b) {
  for (const sign of sides) {
    const panel = (color, ends) =>
      b.add(
        'paint',
        sheet(40, 1, (u, t) => {
          const s = station(sign < 0 ? u : 1 - u);
          const [x, y, z] = ends(s, t);
          return [sign * x, y, z, z / 1.2, y / 1.2];
        }),
        color
      );
    panel(0x7f4031, (s, t) => [mix(s.keel, s.wl, t), mix(-0.5, s.y, t), mix(s.zk, s.zw, t)]);
    panel(ink, (s, t) => [mix(s.wl, s.w, t * 0.18), s.y + 0.083 * t, mix(s.zw, s.z, t * 0.18)]);
    panel(navy, (s, t) => {
      const k = mix(0.18, 1, t);
      return [mix(s.wl, s.w, k), mix(s.y + 0.083, s.h, t), mix(s.zw, s.z, k)];
    });
    // The well is open. Return the liner down to the floor on the inside.
    b.add(
      'paint',
      sheet(40, 1, (u, t) => {
        const s = station(sign > 0 ? u : 1 - u);
        const x = Math.max(0, s.w - 0.055 - 0.031 * (1 - t));
        const y = mix(0.47, s.h, t);
        return [sign * x, y, s.z, s.z / 0.93, y / 0.93];
      }),
      plate
    );
    const edge = (dx, dy) =>
      Array.from({ length: 31 }, (_, i) => {
        const s = station(i / 30);
        return [sign * (s.w + dx), s.h + dy, s.z];
      });
    pipe(b, 'paint', ink, edge(0.017, -0.137), 0.046);
    pipe(b, 'metal', old, edge(0.059, -0.137), 0.009);
    pipe(b, 'timber', teak, edge(-0.016, 0), 0.065, 12);
    pipe(b, 'paint', frame, edge(-0.008, -0.057), 0.016);
    // Padded rope fenders at the mooring points, hung clear of the water.
    for (const [u, length] of [
      [0.2, 0.37],
      [0.385, 0.406],
      [0.575, 0.34],
    ]) {
      const { w, z, h } = station(u);
      const x = sign * (w + 0.134);
      pipe(
        b,
        'canvas',
        0xba9c76,
        [
          [sign * (w - 0.132), h - 0.08, z],
          [sign * w, h + 0.078, z + 0.013],
          [x, h - 0.12, z],
          [x, h - 0.224, z],
        ],
        0.013
      );
      const pad = turned(
        [
          [-length, 0.004],
          [-length + 0.011, 0.049],
          [-length + 0.045, 0.076],
          [-length + 0.077, 0.084],
          [-0.062, 0.084],
          [-0.03, 0.073],
          [0, 0.016],
        ],
        1,
        0.3,
        18
      );
      b.add('canvas', pad.rotateX(-PI / 2).translate(x, h - 0.2, z), 0xbda27c);
      for (const t of [0.078, length - 0.078]) {
        const ring = new THREE.TorusGeometry(0.083, 0.008, 5, 18);
        b.add('canvas', ring.rotateX(PI / 2).translate(x, h - 0.2 - t, z), 0x71604b);
      }
    }
  }
  // Transom and planked after deck.
  b.box('paint', navy, [0, 0.57, -4.907], [2.055, 0.75, 0.077], 0.02, -0.066);
  b.box('paint', ink, [0, 0.196, -4.887], [1.98, 0.09, 0.06]);
  b.box('paint', 0x7f4031, [0, -0.134, -4.868], [1.84, 0.61, 0.069], 0.02, -0.058);
  b.box('timber', teak, [0, 0.959, -4.933], [2.18, 0.08, 0.119], 0.036);
  transom(b);
  // Laid oak. Keep twelve-centimetre planks parallel at the bow.
  // Where a stroke meets the sheer let the board run out under the
  // gunwale. A caulked joint darkens and dips between the eased edges.
  const deck = (start, end, height) => {
    const courses = [0, 0.0025, 0.005, 0.115, 0.1175, 0.12];
    const patina = [0.78, 0.91, 0.69, 0.95, 0.85, 0.73, 0.83];
    for (let i = -12; i < 12; i++) {
      const panel = sheet(16, 5, (u, v, k, j) => {
        const s = station(mix(start, end, u)),
          half = Math.max(0, s.w - 0.023);
        const x = THREE.MathUtils.clamp(0.12 * i + courses[j], -half, half);
        const y = height(s, x) - (j === 0 || j === 5 ? 0.003 : 0);
        return [x, y, s.z, s.z / 0.36 + i * 0.237, x / 0.36 - i * 0.243];
      });
      b.add('timber', panel, 0xcfa878);
      const { color: c } = panel.attributes;
      for (let k = 0; k < c.count; k++) {
        const row = Math.floor(k / 17);
        const f = patina[(i + 12) % 7] * (row === 0 || row === 5 ? 0.061 : row === 1 || row === 4 ? 0.566 : 1);
        c.setXYZ(k, c.getX(k) * f, c.getY(k) * f, c.getZ(k) * f);
      }
    }
  };
  deck(0, 0.25, () => cockpit);
  deck(0.413, 1, (s, x) => s.h - 0.064 - 0.024 * x * x);
  // Short steps down to the helm. The feet land on the boards.
  b.box('timber', teak, [0, cabinFloor - 0.027, -0.54], [2.58, 0.054, 2.92]);
  b.box('timber', 0xad8152, [0, 0.593, -1.84], [2.58, 0.069, 0.284]);
  b.box('paint', sill, [0, 0.571, -2.01], [2.58, 0.302, 0.052]);
  b.box('paint', plate, [0, 0.712, 0.734], [2.6, 0.424, 0.19]);
  for (const s of sides) {
    b.box('timber', teak, [1.147 * s, 0.891, -0.515], [0.378, 0.078, 2.95], 0.018);
    b.box('paint', navy, [1.005 * s, 0.693, -0.52], [0.065, 0.395, 2.69]);
    // Short twin bollards with a shared bed plate.
    for (const [x, y, z] of [
      [0.907, 0.958, -4.444],
      [0.737, 1.125, 3.95],
    ]) {
      const sole = z < 0 ? cockpit : 1.04;
      b.box('paint', navy, [s * x, (y + sole) * 0.5 - 0.015, z], [0.131, y - sole, 0.27], 0.014);
      b.box('metal', sill, [s * x, y - 0.021, z], [0.159, 0.036, 0.309]);
      for (const side of sides) {
        const at = [s * x, y, z + side * 0.08];
        b.rod('paint', ink, at, [at[0], y + 0.116, at[2]], 0.041, 16);
        b.rod('metal', sill, [at[0], y + 0.116, at[2]], [at[0], y + 0.138, at[2]], 0.056, 16);
      }
    }
  }
}

// Canvas over cork. Four fabric keepers on the outer radius hold
// loose grab lines. The ring hangs in two hooks on the stern.
function transom(b) {
  const at = [0.427, 0.714, -5.058],
    radius = 0.266;
  for (let k = 0; k < 8; k++) {
    const band = !!(k % 2),
      arc = band ? 0.32 : PI / 2 - 0.32;
    const a = (Math.floor(k / 2) * PI) / 2 + (band ? -0.16 : 0.16);
    const cover = new THREE.TorusGeometry(radius, 0.058, 12, band ? 4 : 14, arc);
    b.add('canvas', cover.rotateZ(a).translate(...at), band ? 0x9d3d2a : 0xe0d9b9);
    if (band) {
      const rope = Array.from({ length: 11 }, (_, j) => {
        const angle = a + 0.16 + (PI * j) / 20;
        const r = radius + 0.055 + 0.069 * sin((PI * j) / 10);
        return [at[0] + r * cos(angle), at[1] + r * sin(angle), at[2] - 0.021 * sin((PI * j) / 10)];
      });
      pipe(b, 'canvas', 0xb29269, rope, 0.009);
    }
  }
  for (const s of sides) {
    const x = at[0] + s * 0.174;
    pipe(
      b,
      'metal',
      tin,
      [
        [x, 0.811, -4.934],
        [x, 0.829, -5.044],
        [x, 0.861, -5.096],
        [x, 0.883, -5.097],
      ],
      0.011
    );
    // Scupper, flange and bolt heads.
    const y = 0.387;
    b.rod('metal', old, [s * 0.766, y, -4.924], [s * 0.766, y, -4.965], 0.063, 22);
    b.rod('metal', ink, [s * 0.766, y, -4.958], [s * 0.766, y, -4.969], 0.044, 22);
    b.rod('metal', tin, [s * 0.802, 0.765, -4.899], [s * 0.802, 0.765, -4.977], 0.059, 16);
    b.add('metal', new THREE.TorusGeometry(0.05, 0.011, 7, 22).translate(s * 0.802, 0.723, -4.993), old);
  }
  // The rudder bearing is bedded into the transom plate.
  b.box('paint', sill, [-0.048, 0.63, -4.955], [0.138, 0.452, 0.049], 0.012, -0.066);
  b.rod('metal', old, [-0.048, 0.234, -4.995], [-0.048, 0.852, -5.036], 0.026, 14);
  for (const y of [0.448, 0.764]) {
    const z = -4.979 - (y - 0.42) * 0.066;
    b.rod('metal', sill, [-0.048, y - 0.054, z - 0.034], [-0.048, y + 0.054, z - 0.042], 0.043, 16);
    for (const s of sides)
      b.rod('metal', tin, [-0.048 + s * 0.051, y, z + 0.032], [-0.048 + s * 0.051, y, z - 0.009], 0.009, 8);
  }
}

// An open embarkation bay abaft the wheelhouse. Swim to its fixed
// ladder or step along the bank before jumping down to the launch.
// Construction is in the moving frame so a turn cannot leave the rider
// behind. P.t1 / t2 / t3 are shared with the seated arm and boot solve.
function board(S, seat) {
  const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
  const sign = S.x < 0 ? -1 : 1,
    yaw = (-sign * PI) / 2;
  const [x, , z] = seat.p,
    pilot = x === 0,
    fromWater = S.wet && S.y < 0.65 && !S.wade;
  const foot = fromWater ? -1.31 : -0.46;
  const sameSide = sign * x > 0 && !fromWater;
  const lane = sameSide ? z : -1.83;
  const R = { x: sign * (sameSide ? -0.174 : 0.518), y: cockpit, z: lane };
  const a = fromWater ? 2.18 : S.wade ? 2.17 : Math.max(1.48, Math.abs(S.x));
  const approach = hypot(Math.abs(S.x) - a, S.z - lane);
  const move = fromWater ? Math.max(0.3, approach / 1.9) : Math.max(0.22, approach / 2.6);
  const jump = fromWater ? 1.42 : S.wade ? 1.125 : Math.max(0.51, Math.sqrt(Math.max(0.1, S.y - R.y) / 4.9) + 0.129);
  const t1 = move + jump,
    t2 = sameSide ? 0.21 : pilot ? 1.042 : 0.672 + Math.abs(z - lane) * 0.481,
    t3 = 0.562;
  const startYaw = Math.atan2(a * sign - S.x, lane - S.z);
  const angle = (a, b, t) => a + Math.atan2(sin(b - a), cos(b - a)) * smooth(t);
  function route(t, Z) {
    if (t < move) {
      const u = t / move;
      return {
        x: mix(S.x, a * sign, u),
        y: fromWater ? foot : S.wade ? mix(S.y, foot, smooth(u / 0.814)) : S.y,
        z: mix(S.z, lane, u),
        yaw: angle(approach < 0.42 ? yaw : startYaw, yaw, (t - move + 0.207) / 0.207),
        clip: fromWater ? 'swim' : S.wade ? 'walk' : approach < 0.42 ? 'stand' : 'run',
      };
    }
    if (t < t1) {
      const u = (t - move) / jump;
      if (fromWater || S.wade) {
        const high = sameSide ? 1.47 : 1.174;
        const rise = smooth(u / 0.629),
          over = smooth((u - 0.505) / 0.495);
        return {
          x: mix(sign * a, R.x, over),
          y: mix(foot, high, rise) - (high - R.y) * smooth((u - 0.887) / 0.113),
          z: lane,
          yaw,
          clip: fromWater && u < 0.23 ? 'swim' : 'hoist',
        };
      }
      return {
        x: mix(sign * a, R.x, u),
        y: mix(S.y, R.y, u) + 4.905 * jump * jump * u * (1 - u),
        z: lane,
        yaw,
        clip: 'hoist',
      };
    }
    if (t < t1 + t2) {
      const u = (t - t1) / t2;
      if (sameSide) return { ...R, yaw, clip: 'hoist' };
      // Pass the sill in a crouch. Turn fore-and-aft in the aisle.
      const walk = smooth((u - 0.31) / 0.69);
      return {
        x:
          mix(R.x, pilot ? 0 : sign * 0.023, smooth(u / 0.422)) +
          (pilot ? 0 : Z.x * 0.237 * smooth((u - 0.722) / 0.278)),
        z: mix(lane, pilot ? -1.048 : Z.z, walk),
        y: mix(cockpit, seat.floor, smooth(u)) + (pilot ? 0.096 : 0.134) * sin(PI * u),
        clip: pilot || u < 0.32 ? 'hoist' : 'walk',
        yaw: angle(angle(yaw, pilot ? 0 : PI, (u - 0.134) / 0.395), Z.yaw, (u - 0.628) / 0.372),
      };
    }
    const settle = smooth((t - t1 - t2) / t3);
    return {
      x: mix(sameSide ? R.x : Z.x, Z.x, settle),
      z: mix(pilot ? -1.048 : Z.z, Z.z, settle),
      y: mix(seat.floor, Z.y, settle),
      yaw: Z.yaw,
      clip: 'seat',
    };
  }
  // Crouch through the opening. Plant both boots before lowering
  // weight onto a bench. Straddle the steering stool on the way in.
  function pose(t, s) {
    const start = pilot ? t1 + 0.24 : sameSide ? t1 - 0.178 : t1 + t2 - 0.29;
    if (t < start) return null;
    const settle = smooth((t - t1 - t2) / t3);
    if (!pilot) {
      const arrive = smooth((t - start) / (t1 + t2 - start));
      const land = smooth((t - t1 - t2 + 0.136) / (t3 + 0.072));
      const hip = [mix(0.435 * x, x, land), mix(1.443, s.p[1] + s.seat, settle) + 0.024 * sin(PI * settle), z];
      const lift = 0.057 * (1 - smooth((settle - 0.224) / 0.663));
      const plant = ([x, y, z, toe]) => [x, y + lift, z, toe + lift];
      return { hip, feet: { l: plant(s.feet.l), r: plant(s.feet.r) }, blend: arrive, plant: smooth(arrive * 1.87) };
    }
    const u = (t - t1) / t2;
    const reach = smooth((u - 0.479) / 0.715);
    const hip = [0, mix(1.288, s.p[1] + s.seat, settle), mix(lane, pilotZ, reach)];
    const ankle = (i, foot) => {
      const v = smooth((u - (i > 0 ? 0.45 : 0.61)) / 0.56);
      const spread = 0.238 * smooth(v / 0.36) * (1 - smooth((u - 1.063) / 0.214));
      return [
        i * (0.119 + spread),
        mix(0.828, foot[1], v) + 0.167 * sin(v * PI) + (0.052 * spread) / 0.238,
        mix(lane - 0.05, foot[2], v),
        0.63 - 0.075 * v,
      ];
    };
    const feet = {
      l: ankle(1, s.feet.l),
      r: ankle(-1, s.feet.r),
      clear: 0.91 * smooth((u - 0.35) / 0.3) * (1 - smooth((u - 0.989) / 0.233)),
    };
    return { hip, feet, blend: smooth((u - 0.24) / 0.28), plant: smooth((u - 0.24) / 0.24) };
  }
  return { R, t1, t2, t3, dur: t1 + t2 + t3, route, pose };
}

// Timber-lipped wheelhouse light. One piece of glass, an eased opening,
// a black seal and a turned-back lip on *both* faces. Face axes run
// along the coaming and up the rake, so the same part fits the sides.
function light(b, center, width, angle, slope) {
  const n = new THREE.Euler(slope, angle, 0, 'YXZ');
  const place = (g) => g.applyQuaternion(new THREE.Quaternion().setFromEuler(n)).translate(...center);
  const half = width / 2,
    high = 0.348;
  const glass = new THREE.PlaneGeometry(width - 0.065, 2 * high - 0.065);
  b.add('glass', place(glass), 0x96b4bb);
  // Sample long flats separately, with seven tangents on a corner.
  const corners = 7,
    arc = corners + 1;
  const x = (i) => i % (4 * arc);
  const ring = (mat, col, profile) =>
    b.add(
      mat,
      sheet(
        4 * arc,
        profile.length - 1,
        (u, v, i, j) => {
          const k = x(i),
            corner = Math.floor(k / arc);
          const a = (PI / 2) * (corner + (k % arc) / corners);
          const [w, z] = profile[profile.length - 1 - j],
            r = 0.045 + w;
          const dx = corner === 1 || corner === 2 ? -1 : 1,
            dy = corner > 1 ? -1 : 1;
          return [(half - 0.103) * dx + cos(a) * r, (high - 0.103) * dy + sin(a) * r, z, 2 * u, z + w];
        },
        true
      ),
      col
    );
  const rim = (mat, col, p) => {
    ring(mat, col, p);
    const parts = b.parts.get(mat);
    place(parts[parts.length - 1]);
  };
  rim('paint', ink, [
    [0.022, -0.017],
    [0.003, -0.014],
    [-0.003, -0.008],
    [-0.003, 0.008],
    [0.003, 0.014],
    [0.022, 0.017],
  ]);
  rim('metal', old, [
    [0.025, -0.033],
    [0.015, -0.026],
    [0.013, -0.014],
    [0.013, 0.014],
    [0.015, 0.026],
    [0.025, 0.033],
  ]);
  rim('paint', frame, [
    [0.049, -0.027],
    [0.032, -0.033],
    [0.02, -0.032],
    [0.017, -0.024],
    [0.017, 0.024],
    [0.02, 0.032],
    [0.032, 0.033],
    [0.049, 0.027],
  ]);
  for (const side of sides) {
    for (const top of sides)
      for (const out of sides) {
        const g = new THREE.SphereGeometry(0.009, 8, 5);
        b.add('metal', place(g.translate(side * (half - 0.066), top * 0.306, out * 0.03)), tin);
      }
  }
}

// Through passage and sunken after cockpit. Handrails, benches, seat
// sockets and boot targets are all on the same boat-local datums.
function seats(b) {
  const seats = [];
  function seat(x, y, z, yaw, floor) {
    const ankle = (s) => [
      x + s * 0.119 * cos(yaw) + 0.348 * sin(yaw),
      floor + 0.107,
      z - s * 0.119 * sin(yaw) + 0.348 * cos(yaw),
      floor + 0.074,
    ];
    seats.push({ p: [x, y, z], yaw, floor, pose: 'bench', feet: { l: ankle(1), r: ankle(-1) } });
  }
  seat(0, 0.926, pilotZ, 0, cabinFloor);
  b.rod('metal', sill, [0, cabinFloor, pilotZ], [0, 0.872, pilotZ], 0.062, 24);
  for (const y of [0.535, 0.855]) b.rod('metal', tin, [0, y - 0.017, pilotZ], [0, y + 0.017, pilotZ], 0.128, 24);
  b.box('paint', ink, [0, 0.873, pilotZ], [0.319, 0.052, 0.325], 0.025);
  b.box('canvas', 0x79502f, [0, 0.895, pilotZ], [0.33, 0.062, 0.334], 0.03);
  for (const z of [-2.692, -3.49, -4.256])
    for (const s of sides) {
      if (z < -4 && s === 1) continue;
      seat(s * 0.766, 1.1, z, (-s * PI) / 2, cockpit);
    }
  for (const s of sides) {
    const x = s * 0.792;
    b.box('paint', sill, [x, 0.869, -3.462], [0.45, 0.318, 2.318], 0.021);

    b.box('timber', teak, [s * 1.064, 1.015, -3.462], [0.048, 0.397, 2.307], 0.014, -0.018);
    b.rod('metal', old, [s * 1.066, 1.205, -4.56], [s * 1.066, 1.205, -2.305], 0.026, 16);
    for (const d of sides) {
      const z = -1.83 + d * 0.194;
      pipe(
        b,
        'metal',
        old,
        [
          [s * 1.484, -0.217, z],
          [s * 1.484, 0.807, z],
          [s * 1.463, 1.1, z],
          [s * 1.392, 1.169, z],
          [s * 1.218, 1.157, z],
          [s * 1.178, 1.086, z],
          [s * 1.172, 0.902, z],
        ],
        0.017
      );
    }
    for (let j = 0; j < 4; j++) {
      const y = -0.143 + j * 0.297;
      b.rod('metal', tin, [s * 1.484, y, -2.032], [s * 1.484, y, -1.628], 0.017);
    }
    for (const z of [-2.692, -3.49, -4.256]) {
      // Individual sprung pads set off the tool side of the belt.
      const fore = z - s * 0.098;
      b.box('timber', mahogany, [x, 1.04, fore], [0.515, 0.04, 0.398], 0.016);
      b.box('canvas', 0x746546, [x, 1.08, fore], [0.484, 0.06, 0.398], 0.028);
      b.box('timber', teak, [s * 0.556, 0.886, z], [0.031, 0.216, 0.725], 0.01);
      for (const d of sides) {
        b.rod('metal', sill, [s * 0.522, 0.899, z + d * 0.067], [s * 0.553, 0.899, z + d * 0.067], 0.01);
      }
      b.rod('metal', old, [s * 0.52, 0.899, z - 0.074], [s * 0.52, 0.899, z + 0.074], 0.009);
    }
  }
  // Sit pads under the pelvis and outsole depths measured on the
  // individual field kits. Keep the looser breeches above the seat.
  const pads = {
    diver: [0.093, 0.081],
    greenberet: [0.104, 0.09],
    spy: [0.113, 0.079],
    sniper: [0.194, 0.0805],
    driver: [0.103, 0.0825],
    sapper: [0.148, 0.079],
  };
  function fit(s, role) {
    const [seat, heel] = pads[role] || [0.1, 0.081];
    const ankle = ([x, , z]) => [x, s.floor + heel, z, s.floor + 0.047];
    return { ...s, seat, feet: { l: ankle(s.feet.l), r: ankle(s.feet.r) } };
  }
  return { seats, fit, board, rim: 0.98, l: 10.02, w: 2.64, transom: 4.84 };
}

function wheelhouse(b) {
  const rake = -0.161;
  b.box('paint', plate, [0, 0.946, 0.472], [2.008, 0.873, 0.393], 0.036);
  b.box('timber', teak, [0, 1.379, 0.44], [2.064, 0.067, 0.514], 0.025);
  for (const s of sides) {
    b.box('paint', plate, [0.964 * s, 1.058, -0.315], [0.096, 0.69, 1.88], 0.035);
    b.box('timber', teak, [0.968 * s, 1.377, -0.322], [0.119, 0.05, 1.9], 0.024);
    b.box('paint', sill, [0.964 * s, 1.738, -1.209], [0.086, 0.713, 0.092], 0.021);
    b.box('paint', frame, [0.963 * s, 1.736, -0.465], [0.076, 0.715, 0.063], 0.019);
    b.box('paint', plate, [0.963 * s, 1.736, 0.484], [0.092, 0.758, 0.114], 0.031, rake);
    light(b, [0.96 * s, 1.742, 0.015], 0.975, (s * PI) / 2, 0);
    light(b, [0.96 * s, 1.742, -0.83], 0.728, (s * PI) / 2, 0);
    for (const z of [-0.849, -0.028]) {
      b.box('timber', mahogany, [0.908 * s, 1.058, z], [0.029, 0.562, 0.046]);
    }
    // Front and aft window posts share the same cambered carline.
    b.box('paint', frame, [0.341 * s, 1.739, 0.521], [0.064, 0.733, 0.081], 0.018, rake);
    light(b, [0.641 * s, 1.738, 0.52], 0.604, 0, rake);
    b.box('paint', plate, [0.804 * s, 1.04, -1.202], [0.38, 0.711, 0.105]);
    light(b, [0.786 * s, 1.742, -1.207], 0.331, PI, 0);
    b.box('paint', frame, [0.609 * s, 1.312, -1.207], [0.087, 1.571, 0.083], 0.024);
    b.rod('metal', old, [0.602 * s, 0.925, -1.354], [0.602 * s, 1.444, -1.354], 0.017);
    for (const y of [0.925, 1.444]) b.rod('metal', old, [0.602 * s, y, -1.354], [0.602 * s, y, -1.231], 0.02);
    // Red to port, green to starboard, inside the weatherboards.
    b.box('paint', sill, [1.042 * s, 2.063, -0.531], [0.143, 0.063, 0.217]);
    b.rod('metal', s === 1 ? 0xae2c21 : 0x27674d, [1.056 * s, 2.09, -0.533], [1.056 * s, 2.183, -0.533], 0.061, 20);
    b.box('timber', teak, [1.037 * s, 2.136, -0.608], [0.15, 0.12, 0.019]);
  }
  light(b, [0, 1.738, 0.52], 0.685, 0, rake);
  // Windshield wiper and hinged pivot, outside the glass.
  b.rod('metal', ink, [0.232, 2.022, 0.512], [0.171, 1.656, 0.584], 0.008);
  b.rod('paint', ink, [0.139, 1.464, 0.582], [0.205, 1.859, 0.52], 0.011);
  b.rod('metal', old, [0.232, 2.022, 0.426], [0.232, 2.022, 0.519], 0.025, 16);
  b.rod('metal', sill, [0.232, 2.022, 0.403], [0.13, 2.022, 0.403], 0.01);
  // Rain lip over the lights. The roof deck has 65 mm of crown.
  const top = (x) => 2.146 - 0.054 * x * x;
  for (const h of [0, 0.057]) {
    b.add(
      'paint',
      sheet(1, 20, (u, v) => {
        const x = (v * 2 - 1) * 1.13,
          z = mix(-1.348, 0.682, h ? u : 1 - u);
        return [x, top(x) + h, z, x, z];
      }),
      h ? 0x929d99 : linen
    );
  }
  for (const z of [-1.32, 0.657]) {
    pipe(
      b,
      'timber',
      mahogany,
      Array.from({ length: 13 }, (_, i) => {
        const x = (i - 6) * 0.184;
        return [x, top(x) + 0.019, z];
      }),
      0.049,
      12
    );
  }
  for (const s of sides) {
    b.box('timber', teak, [s * 1.11, 2.1, -0.33], [0.085, 0.081, 2.008], 0.023);
    b.box('paint', frame, [s * 0.962, 2.076, -0.33], [0.112, 0.084, 1.864], 0.018);
    b.box('paint', linen, [0, 2.096, s > 0 ? 0.467 : -1.205], [1.916, 0.106, 0.096], 0.023);
    for (const z of [-1.145, -0.457, 0.176]) {
      b.rod('metal', sill, [s * 0.857, 2.16, z], [s * 0.857, 2.279, z], 0.021);
    }
    b.rod('timber', teak, [s * 0.857, 2.28, -1.186], [s * 0.857, 2.28, 0.216], 0.022);
  }
}

// The wheel is a separate transform, including the spoke collars and
// nut. World +X is left when looking out through the windscreen.
function steering(b, wheel) {
  const {
    pivot: [x, y, z],
    radius: r,
  } = helm;
  b.rod('paint', sill, [x, y, z], [x, y - 0.005, z + 0.475], 0.048, 24);
  b.rod('metal', brass, [x, y - 0.0018, z + 0.115], [x, y - 0.002, z + 0.16], 0.073, 24);
  wheel.add('timber', new THREE.TorusGeometry(r, 0.014, 12, 72), mahogany);
  for (let i = 0; i < 6; i++) {
    const a = ((i + 0.5) * PI) / 3,
      v = (f) => [sin(a) * f, cos(a) * f, 0];
    wheel.rod('metal', brass, [0, 0, 0], v(0.193), 0.009);
    wheel.rod('metal', old, v(0.158), v(0.184), 0.013);
    wheel.rod('metal', old, v(0.036), v(0.061), 0.012);
  }
  wheel.add(
    'metal',
    turned(
      [
        [-0.051, 0.002],
        [-0.046, 0.039],
        [-0.039, 0.049],
        [0.021, 0.049],
        [0.038, 0.03],
      ],
      1,
      0.28,
      36
    ),
    brass
  );
  wheel.rod('metal', sill, [0, 0, -0.069], [0, 0, -0.047], 0.024, 6);
  wheel.rod('metal', tin, [0, 0, -0.072], [0, 0, -0.067], 0.015);
}

// One small atlas for the three enamelled readouts and the compass.
// The needles sit proud of the printed scales, under separate glass.
function instrumentScales() {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.68, name: 'vedette:scales' });
  if (typeof document === 'undefined') return material;
  const c = document.createElement('canvas');
  c.width = c.height = 384;
  const g = c.getContext('2d');
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const text = (s, x, y, size, ink = '#211d19') => {
    g.fillStyle = ink;
    g.font = 'bold ' + size + 'px serif';
    g.fillText(String(s), x, y);
  };
  for (const [i, name, step] of [
    [0, 'TR/MIN', 5],
    [1, 'HUILE', 1],
    [2, 'EAU', 20],
    [3, 'N', 1],
  ]) {
    g.save();
    g.translate(96 + 192 * (i % 2), 96 + 192 * Math.floor(i / 2));
    g.fillStyle = i === 3 ? '#b7ad8c' : '#eee3c4';
    g.fillRect(-96, -96, 192, 192);
    if (i === 3) {
      for (let j = 0; j < 32; j++) {
        g.fillStyle = j % 4 ? '#504538' : j ? '#34271d' : '#ae382b';
        g.fillRect(-1, -92, 2, j % 4 ? 9 : 20);
        if (!(j % 8)) text('NESO'[j / 8], 0, -54, 19);
        g.rotate(PI / 16);
      }
    } else {
      text(name, 0, 35, 14);
      if (i === 0) text('× 100', 0, 52, 12);
      for (let k = -3; k <= 3; k++) {
        const a = -k * 0.72;
        text((k + 3) * step, sin(a) * 53, -cos(a) * 53, 14, k === 3 ? '#923226' : undefined);
      }
    }
    g.restore();
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  material.map = map;
  return material;
}

function dials(b) {
  const face = (i, r) => {
    const g = new THREE.CircleGeometry(r, 32);
    const uv = g.attributes.uv;
    for (let j = 0; j < uv.count; j++)
      uv.setXY(j, (uv.getX(j) + (i % 2)) * 0.5, (uv.getY(j) + 1 - Math.floor(i / 2)) * 0.5);
    return g;
  };
  // Raised faces with tick marks, tell-tales, brass bezels and a red arc.
  function clock(i, x, y, r, reading) {
    const p = (a, k, z) => [x + sin(a) * k * r, y + cos(a) * k * r, z];
    b.rod('metal', sill, [x, y, 0.213], [x, y, 0.301], r * 1.21, 32);
    b.add('scales', face(i, r).rotateY(PI).translate(x, y, 0.206), 0xffffff);
    b.add('metal', new THREE.TorusGeometry(r, 0.006, 8, 36).translate(x, y, 0.207), brass);
    for (let i = 0; i <= 24; i++) {
      const a = (i - 12) * 0.18;
      b.rod('paint', i > 20 ? 0x9a2515 : ink, p(a, 0.89, 0.204), p(a, i % 4 ? 0.808 : 0.66, 0.204), r * 0.019, 5);
    }
    b.rod('paint', ink, p(reading, -0.172, 0.201), p(reading, 0.75, 0.201), r * 0.038, 6);
    b.rod('metal', old, [x, y, 0.198], [x, y, 0.211], r * 0.109);
    b.add('glass', new THREE.CircleGeometry(r * 0.947, 32).rotateY(PI).translate(x, y, 0.2), tin);
  }
  b.box('paint', sill, [0.061, 1.243, 0.252], [1.23, 0.246, 0.059], 0.026);
  clock(0, 0.34, 1.229, 0.092, 0.95);
  clock(1, 0.543, 1.231, 0.062, -0.62);
  clock(2, -0.344, 1.227, 0.061, 0.158);
  for (const x of [-0.499, 0.071, 0.637])
    for (const y of [1.159, 1.326]) {
      b.rod('metal', old, [x, y, 0.218], [x, y, 0.238], 0.01, 10);
      b.rod('paint', ink, [x - 0.005, y - 0.006, 0.217], [x + 0.005, y + 0.006, 0.217], 0.001);
    }
  // Throttle quadrant. Hard stops on either side of the blade.
  b.box('metal', old, [-0.54, 1.417, 0.357], [0.153, 0.013, 0.202]);
  for (const x of [-0.566, -0.516]) {
    b.rod('metal', sill, [x - 0.018, 1.422, 0.362], [x + 0.018, 1.422, 0.362], 0.087, 28);
  }
  b.rod('metal', brass, [-0.54, 1.45, 0.346], [-0.54, 1.587, 0.212], 0.008, 12);
  b.add('timber', new THREE.SphereGeometry(0.028, 20, 12).translate(-0.54, 1.587, 0.212), mahogany);
  // Binnacle on the opposite corner.
  b.add(
    'metal',
    turned(
      [
        [-0.012, 0.124],
        [0.016, 0.129],
        [0.024, 0.101],
        [0.094, 0.087],
        [0.124, 0.108],
        [0.133, 0.094],
        [0.133, 0.001],
      ],
      1,
      0.56,
      32
    )
      .rotateX(-PI / 2)
      .translate(0.685, 1.419, 0.403),
    old
  );
  b.add(
    'scales',
    face(3, 0.088)
      .rotateX(-PI / 2)
      .translate(0.685, 1.553, 0.403),
    0xffffff
  );
  b.add('glass', new THREE.SphereGeometry(0.089, 24, 12).scale(1, 0.57, 1).translate(0.685, 1.541, 0.403), 0x608579);
}

function forecastle(b) {
  // Twin ventilators and a low, dogged engine access hatch ahead of
  // the screen. Offset the pintle so it does not blind the coxswain.
  b.box('paint', plate, [0, 1.161, 1.677], [1.794, 0.487, 2.231], 0.087, -0.044);
  b.box('timber', mahogany, [0, 1.398, 1.667], [1.87, 0.05, 2.213], 0.023, -0.044);
  b.box('paint', frame, [0, 1.438, 1.669], [1.911, 0.076, 2.232], 0.034, -0.044);
  b.box('paint', sill, [0.272, 1.518, 1.956], [0.776, 0.127, 1.183], 0.04, -0.044);
  b.box('paint', frame, [0.272, 1.603, 1.955], [0.762, 0.05, 1.156], 0.023, -0.044);
  for (const s of sides) {
    b.rod('metal', old, [0.27 + 0.33 * s, 1.588, 1.56], [0.27 + 0.33 * s, 1.632, 1.56], 0.028, 14);
    b.rod('metal', old, [0.27 + 0.33 * s, 1.68, 2.44], [0.27 + 0.33 * s, 1.621, 2.44], 0.028, 14);
    for (const z of [1.119, 1.849, 2.52]) {
      const y = 1.155 + 0.044 * (z - 1.667);
      b.rod('metal', old, [s * 0.868, y, z], [s * 0.926, y, z], 0.114, 24);
      b.rod('paint', ink, [s * 0.913, y, z], [s * 0.928, y, z], 0.092, 24);
      b.rod('metal', 0x627c88, [s * 0.928, y, z], [s * 0.932, y, z], 0.074, 24);
    }
    b.rod('paint', plate, [s * 0.74, 1.39, 0.934], [s * 0.74, 1.568, 0.934], 0.071, 24);
    b.rod('paint', ink, [s * 0.74, 1.559, 0.934], [s * 0.74, 1.597, 0.934], 0.065, 24);
    b.rod('metal', frame, [s * 0.74, 1.597, 0.934], [s * 0.74, 1.617, 0.934], 0.095, 24);
  }
  const x = -0.416;
  b.rod('paint', sill, [x, 1.107, 3.317], [x, 1.203, 3.317], 0.203, 24);
  b.rod('paint', navy, [x, 1.193, 3.317], [x, 1.697, 3.317], 0.087, 24);
  b.rod('metal', sill, [x, 1.603, 3.317], [x, 1.696, 3.317], 0.1, 24);
  b.box('metal', ink, [x, 1.74, 3.316], [0.117, 0.129, 0.617], 0.014);
  b.box('paint', 0x4d5341, [x + 0.155, 1.754, 3.38], [0.197, 0.201, 0.254], 0.02);
  b.box('timber', mahogany, [x, 1.708, 2.91], [0.071, 0.105, 0.327], 0.032, -0.116);
  b.rod('metal', ink, [x, 1.768, 3.591], [x, 1.768, 4.41], 0.028, 16);
  for (let i = 0; i < 14; i++) {
    const z = 3.643 + i * 0.033;
    b.rod('metal', sill, [x, 1.768, z], [x, 1.768, z + 0.021], 0.036, 16);
  }
  b.rod('metal', ink, [x, 1.768, 4.385], [x, 1.768, 4.469], 0.037, 14);
  b.box('metal', sill, [x, 1.807, 4.293], [0.012, 0.076, 0.031], 0.004);
}

function mount(root, b, materials) {
  for (const [kind, parts] of b.parts) {
    const g = mergeGeometries(parts);
    if (kind === 'timber') {
      // The scan is vertical. Coachwork wraps U along each board.
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i) * 0.41, -uv.getX(i) * 0.256);
    }
    const m = new THREE.Mesh(g, materials[kind]);
    m.name = 'vedette:' + kind;
    m.receiveShadow = true;
    m.castShadow = !m.material.transparent;
    if (!m.castShadow) m.userData.aoExclude = true;
    root.add(m);
  }
}

// Lay the palms on the trousers. Solve against the posed knees, since
// height, posture and the leg lengths differ between the six men.
const palms = {
  // Height of each relaxed wrist over the thigh, then the reach
  // along the left and right knees. Each man's kit has a different cut.
  greenberet: [0.167, 0.164, 0.585, 0.612],
  spy: [0.142, 0.161, 0.596, 0.506],
  sniper: [0.165, 0.184, 0.612, 0.521],
  driver: [0.142, 0.172, 0.622, 0.48],
  sapper: [0.144, 0.134, 0.534, 0.634],
};
function rest(f, weight) {
  const B = f.m.real.inner.bones,
    root = f.m.root;
  const up = new THREE.Vector3(0, 1, 0).transformDirection(root.matrixWorld);
  const across = new THREE.Vector3(1, 0, 0).transformDirection(root.matrixWorld);
  const ahead = new THREE.Vector3(0, 0, 1).transformDirection(root.matrixWorld);
  const w = weight * (1 - (f.m.real.inner.seatAim?.amount || 0));
  if (w < 0.001) return false;
  for (const s of sides) {
    const side = s === 1 ? 'l' : 'r';
    const q = (n) => B[n + '_' + side];
    const hand = q('hand');
    const knee = wpos(q('calf')),
      hip = wpos(q('thigh'));
    const cut = palms[f.u.role] || palms.driver;
    const wool = f.u.role === 'sniper';
    const wrist = hip
      .lerp(knee, cut[s > 0 ? 2 : 3])
      .addScaledVector(up, cut[s > 0 ? 0 : 1])
      .addScaledVector(across, s * (wool ? 0.037 : 0.042));
    const pole = wpos(q('upperarm'))
      .addScaledVector(across, s * 0.178)
      .addScaledVector(up, -0.49)
      .addScaledVector(ahead, -0.088);
    const axis = ahead
      .clone()
      .addScaledVector(across, -s * 0.286)
      .addScaledVector(up, wool ? -0.357 : s > 0 ? -0.221 : f.u.role === 'sapper' ? -0.227 : -0.186)
      .normalize();
    const goal = handQuat(B, side, palmSign(B)[side], axis, up.clone().negate());
    twoBoneIKPole(q('upperarm'), q('lowerarm'), hand, wpos(hand).lerp(wrist, w), pole, wquat(hand).slerp(goal, w));
    const curl = axis.clone().cross(up.clone().negate()).normalize();
    const flex = (n, a) => rotWorld(q(n), new THREE.Quaternion().setFromAxisAngle(curl, a * w));
    flex('thumb_01', wool ? -0.412 : f.u.role === 'sapper' ? -0.386 : -0.333);
    for (const [finger, l, r] of [
      ['index', 0.069, -0.331],
      ['middle', 0.19, 0.008],
      ['ring', 0.285, 0.222],
      ['pinky', 0.425, 0.563],
    ]) {
      const soft = finger === 'pinky' ? 0.073 : 0;
      flex(finger + '_01', (s > 0 ? l : r + soft) + (wool ? 0.09 : 0));
      flex(finger + '_02', 0.09);
    }
  }
  return true;
}

// Additional PIP and DIP flexion once the tips are clear of the rim.
// The little fingers have less reach. The right index starts curled.
const gripArc = [
  ['index', 0.16, 0.62, -0.018, 0.393],
  ['middle', 0.204, 0.642, 0.204, 0.642],
  ['ring', 0.255, 0.674, 0.204, 0.642],
  ['pinky', -0.068, 0.187, -0.032, 0.546],
];
export function seineLaunch(materials) {
  const object3d = new THREE.Group(),
    wheel = new THREE.Group();
  const b = new Coachwork(),
    w = new Coachwork();
  hull(b);
  const layout = seats(b);
  wheelhouse(b);
  steering(b, w);
  dials(b);
  forecastle(b);
  const oak = streetJoinery('wood_oak');
  const timber = new THREE.MeshStandardMaterial({
    name: 'vedette:varnish',
    vertexColors: true,
    color: new THREE.Color(2.19, 1.94, 1.8),
    map: oak.map,
    normalMap: oak.normalMap,
    roughnessMap: oak.roughnessMap,
    aoMap: oak.aoMap,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughness: 0.73,
  });
  const scales = instrumentScales();
  const paints = { ...materials, timber, scales };
  mount(object3d, b, paints);
  mount(wheel, w, paints);
  wheel.name = 'vedette:wheel';
  wheel.position.set(...helm.pivot);
  wheel.rotation.order = 'XYZ';
  wheel.rotation.x = Math.atan(helm.axis[1]);
  object3d.add(wheel);
  function pose(f, rig, weight) {
    const B = f.m.real?.inner?.bones;
    if (!B?.hand_l || weight < 0.001) return false;
    if (f.k !== 0) return rest(f, weight);
    const turn = -wheel.rotation.z;
    const forward = new THREE.Vector3(0, -helm.axis[1], 1).normalize();
    let error = 0;
    for (const s of sides) {
      const { point, tangent } = wheelGrip(helm, helm.radius, s, turn);
      const palm = new THREE.Vector3(...helm.pivot).sub(point).normalize().addScaledVector(forward, 0.034);
      const pole = new THREE.Vector3(s * 0.255, 1.043, pilotZ + 0.058);
      const side = s > 0 ? 'l' : 'r';
      // The fingers on this clip already bend around the column. Set the
      // rim at their first crease, clear of the palm and the thumb pad.
      const splay = Math.min(1, Math.pow(1 - weight, 0.714) * 4.27);
      const grip = point
        .clone()
        .addScaledVector(forward, -0.02)
        .addScaledVector(palm, -0.009 - (s > 0 ? 0.058 : 0.088) * splay);
      error = Math.max(
        error,
        gripBar(
          B,
          side,
          object3d.localToWorld(grip),
          tangent.transformDirection(object3d.matrixWorld),
          palm.transformDirection(object3d.matrixWorld),
          object3d.localToWorld(pole),
          weight,
          false,
          forward.clone().transformDirection(object3d.matrixWorld)
        )
      );
      curlFingers(B, side, (s > 0 ? 0.31 : 0.21) * weight * (1 - splay));
      const { f: along, n } = handFrame(B, side, palmSign(B)[side]);
      // Curl the ends once they have passed the outside of the rim.
      const bend = along.clone().cross(n).normalize();
      const close = weight * (1 - splay) ** 2;
      const bendJoint = (finger, joint, amount) =>
        rotWorld(B[finger + joint + side], new THREE.Quaternion().setFromAxisAngle(bend, amount * close));
      for (const [finger, pl, dl, pr, dr] of gripArc) {
        bendJoint(finger, '_02_', s > 0 ? pl : pr);
        bendJoint(finger, '_03_', s > 0 ? dl : dr);
      }
      const thumb = B['thumb_01_' + side];
      const angle = new THREE.Quaternion().setFromAxisAngle(
        along.cross(n).normalize(),
        (s > 0 ? 0.295 : 0.265) * weight * (1 + splay * 0.91)
      );
      setWorldQuat(thumb, angle.multiply(wquat(thumb)));
    }
    rig.gripErr = error;
    return true;
  }
  function steer(dt, rig) {
    const target = 0.343 * Math.tanh(1.6 * rig.yawRate);
    wheel.rotation.z += (target - wheel.rotation.z) * (1 - Math.exp(-9 * dt));
  }
  function dispose() {
    object3d.traverse((o) => {
      if (o.name.startsWith('vedette:')) o.geometry?.dispose();
    });
    timber.dispose();
    scales.map?.dispose();
    scales.dispose();
  }
  // Wet exhaust just above the design waterline on the starboard
  // quarter. The library exhaust is in the passenger well on this hull.
  const outlet = new THREE.Object3D();
  outlet.name = 'vedette:exhaust';
  outlet.position.set(-0.766, 0.387, -4.98);
  outlet.rotation.y = PI;
  object3d.add(outlet);
  const exhaust = [{ object: outlet }];
  return { object3d, layout, pose, steer, exhaust, dispose };
}
