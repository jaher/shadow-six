// Draw and stow use the same reversible path. Keys at sixths of the
// existing draw weight, fitted to the skinned sling, scope and shoulder.
// Each row holds an offset from the moving sling-to-butt interpolation
// in actor mm, a local rotation vector in mrad, and an elbow pole from
// the shoulder in actor mm. The first and last weapon offsets are zero.
import { MathUtils, Vector3, Matrix4 } from 'three';
import { wpos } from './ca_ik.js';

const poses = {
  no4_sniper: [
    [   0,    0,    0,     0,    0,    0,  -430, -290,   30],
    [   9,  204, -175,    11,   10,   -1,  -327,  -95,  -71],
    [ -67,  401, -201,    42,  -48,  -39,  -352,  -69,  -37],
    [-182,  441,  -82,   127,  -70,  -50,  -336, -116,   50],
    [-203,  287,   41,   392,  -83,   23,  -295, -169,  188],
    [-154,  -40,  176,   797,  -84, 1035,  -129, -144,  198],
    [   0,    0,    0,     0,    0,    0,  -430, -290,   30],
  ],
  // Full pack and late Driver with the free belt pocket have
  // different sling origins, but reach the same firing pocket.
  driver: [
    [   0,    0,    0,    0,    0,    0, -430, -290,   30],
    [ -40,  219, -158,  263,  -12, 1304, -727,  314, -524],
    [  73,  327,  -93,  121,  -90,  726, -352,  -28,   34],
    [ -22,  407,  -40,  293, -126,  608, -468, -157,  -40],
    [-223,  309,  -36,  745,   23,  765, -363, -187,   59],
    [-333,  -16,  -87,  940,  284, 1474,   69, -363,   28],
    [   0,    0,    0,    0,    0,    0, -430, -290,   30],
  ],
  driver_burns: [
    [   0,    0,    0,    0,    0,    0, -430, -290,   30],
    [  37,  112, -159,  138,   75,  868, -446,  288, -716],
    [  44,  240, -169,  -29,  -67,  395, -322,   -9,  -61],
    [ -45,  357,  -86,  145,  -84,  431, -428, -195, -139],
    [-226,  280,  -98,  681,   27,  695, -327, -191,   40],
    [-345,  -11, -169,  894,  370, 1384,   52, -361,   54],
    [   0,    0,    0,    0,    0,    0, -430, -290,   30],
  ],
  harpoon_gun: [
    [   0,    0,    0,     0,    0,    0,  -430, -290,   30],
    [ -87,  144, -241,    -3,   16,    1,  -300, -141,   73],
    [-182,  337, -292,    20,   -1,  169,  -301, -152,  118],
    [-229,  447, -113,   144,  185,   44,  -274, -208,  103],
    [-156,  310,   83,   303,  499,  172,  -251, -247,   65],
    [ -52,   54,   92,   184,  172,   83,  -241, -260,    6],
    [   0,    0,    0,     0,    0,    0,  -430, -290,   30],
  ],
};

// Interpolate the small authored tracks without retaining any state
// across frames. Reversing or interrupting a draw reuses the same pose.
export function drawStock(h, gun, turn, t) {
  const path = poses[h.weaponName === 'thompson' ? h.info.id : h.weaponName], k = t * (path.length - 1);
  const i = Math.min(path.length - 2, Math.floor(k));
  const a = path[Math.max(0, i - 1)], b = path[i], c = path[i + 1], d = path[Math.min(path.length - 1, i + 2)];
  const f = k - i, g = f * f, r = g * f;
  const w0 = -.5 * f + g - .5 * r, w1 = 1 - 2.5 * g + 1.5 * r;
  const w2 = .5 * f + 2 * g - 1.5 * r, w3 = .5 * r - .5 * g;
  const sample = j => (a[j] * w0 + b[j] * w1 + c[j] * w2 + d[j] * w3) * .001;
  // The bottom corner of the rifle plate leads on an uphill shot.
  // Seat after the turn. t is already eased on approach and release.
  const sweep = h.weaponName === 'no4_sniper' ? .07 * Math.sqrt(1 - t) * t ** 12 : 0;
  const offset = new Vector3(sample(0) - sweep, sample(1), sample(2)).applyQuaternion(turn);
  gun.setPosition(offset.add(new Vector3().setFromMatrixPosition(gun)));
  const rotation = new Vector3(sample(3), sample(4), sample(5));
  const angle = rotation.length();
  if (angle > 0) gun.multiply(new Matrix4().makeRotationAxis(rotation.divideScalar(angle), angle));
  const pole = new Vector3(sample(6), sample(7), sample(8)).applyQuaternion(turn);
  return pole.add(wpos(h.bones.upperarm_r)).lerp(wpos(h.bones.lowerarm_r), MathUtils.smoothstep(t, .94, 1));
}
