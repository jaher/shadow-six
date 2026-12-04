/**
 * Skirt rig for the LIGHTS OUT guests (verify-r3): Lark's coat skirt and her signals-auxiliary skirt are weighted to a
 * ring of "spoke" bones `skirt_00` .. `skirt_11` under the pelvis (tools/characters/guests/pipeline/blender/skirt_rig.py,
 * carried into the GLB by tools/rebind.py). Spoke k stands for the cloth at angle 360 k / n round the body (0 = front,
 * 90 = her left), hinged on the line of the hip joints.
 *
 * Linear blend skinning cannot keep one closed skirt outside two scissoring legs (r7: weighted to the nearer thigh the
 * skirt tore into two halves at the centre front and back and the trailing leg came out through the front of the coat;
 * the aux skirt's hem broke into shards with skin showing under it). Cloth is pushed by the leg that reaches it: the
 * front by the MORE FORWARD thigh, the back by the MORE BACKWARD one, each side by the leg beside it. Per drawn pose the
 * thighs' swings relative to the pelvis (their local rotations: no world matrix needed) give each spoke its turn:
 *   front  = max(θl, θr)   left = θl   back = min(θl, θr)   right = θr   (linear in angle between them)
 *   ψ = sign(X) · max(0, |X| − slack) · gain                     (the cloth moves once the leg has used up the slack)
 * and the side spokes swing out with their leg's abduction. Sitting (both thighs forward) lays the front over the lap and
 * the back under the thighs; standing, both are at rest.
 *
 * r10 (verify-r5 #6/#23: in crouch_walk, crawl and the fall of die the skirts stood out as rigid discs and cones, a tent
 * over the legs of a woman lying on the ground): every spoke is a two-bone chain. The upper bone (hip to a knee line part
 * way down, `skirt_NN`) turns with the legs as above; the lower one (`skirt_NN_b`, knee line to hem) starts from where
 * the upper one put the knee line. Both then HANG: the upper bone turns part of the way (`gravUpper`) and the lower one
 * most of the way (`gravLower`) towards the world's down, are pushed back out of the legs (each thigh and shin a capsule
 * round its bone line: the cloth lies ON a leg it falls onto) and lifted off the ground (the root's plane). Standing,
 * the world's down is the pelvis' down and nothing changes; crouched, a panel lies on the thigh and drops from it; on the
 * ground, the skirt lies over the legs and spreads on the ground beside them.
 *
 * The turn is set where the pose is final: in the pelvis bone's updateMatrix, which the world-matrix update calls before
 * its children's (the spokes are leaves under the pelvis) and after every pose layer of the frame (mixer, stride warp,
 * stair gait, turn steps, ragdoll) has put the legs where they are drawn; the pelvis' parent's world matrix is already
 * current there (the world's down and the ground in pelvis space). CPU readers of the skinned pose that update the world
 * matrices first get the same cloth. A few hundred multiply-adds per guest and frame.
 * @module art/characters/guests/skirt-rig
 */
import { Matrix4, Quaternion, Vector3 } from 'three';

const SPOKE = /^skirt_(\d\d)$/;
const SPOKE_B = /^skirt_(\d\d)_b$/;
const SPOKE_P = /^skirt_(\d\d)_p$/;
const SPOKE_Q = /^skirt_(\d\d)_q$/;

/**
 * Tuning (radians): slack before the leg moves the cloth, gain, abduction slack / gain. r9 containment (verify-r4: Lark's
 * slacks came through the front-right of her coat standing still, and through its sides in the throw and the run):
 * `gap` (m) the cloth's clearance round the leg at rest, `legPts` where the leg is checked (0 hip, 1 knee, 2 ankle),
 * `maxPush` the most the containment may add. r10: `gravUpper` / `gravLower` how far each bone turns towards the world's
 * down, `legGap` (m) the cloth's clearance over a leg capsule, `legR` the capsule radius where the leg has no vertices
 * left (the thigh under a coat is deleted: [hip, knee, shin]), `ground` (m) the clearance over the root's plane.
 * r11/r12 lying (blended in by how far the pelvis' down is from the world's): `legGapLying` (m) the clearance over a leg
 * capsule lying down, `lyingUpperHold` / `lyingLowerHold` (0..1) how much of the upper / lower bones' gravity is held
 * back lying (the rest cloth already lies over the seat; full gravity pressed it into the buttocks and the legs),
 * `lyingFat` (0..1) how far the leg capsules grow back from their standing thinning (capFit) to the leg's own radius
 * lying. r12 `hemOwn` (0..1, two-bone chains): the hem hangs from the knee line - leg points under the knee line ask
 * the hem out by their own reach instead of the spoke round as one rigid bone (the aux skirt's lampshade in the crouch
 * walk). `chordPush` (r12): points along the hem and knee-line chords between spokes clear the legs too (the kneeling
 * calves came through the back hem between two spokes); `pushAlong` (0/1): a spoke's points leave an upright leg capsule
 * out along the spoke rather than radially (the aux's narrow skirt, kneeling upright, was squeezed between her thighs
 * into a column). `capMinVerts` the vertices a leg cross-section needs to be measured (else its neighbour's / legR).
 * Per guest these come from guestkit (GUESTS[id].skirt over SKIRT_RIG; the aux build: SNUG_LYING + hemOwn + pushAlong).
 */
export const SKIRT_RIG = {
  slack: 0.05, gain: 0.7, abdSlack: 0.07, abdGain: 0.6, maxTurn: 1.75, gap: 0.004, legPts: [0.35, 0.5, 0.65, 0.8, 0.9, 1.0, 1.1, 1.25, 1.45],
  minDepth: 0.12, maxPush: 0.9, maxShift: 0.07, maxShift2: 0.2, shiftSpread: 0.75, needSpread: 0.7,
  gravUpper: 0.55, gravLower: 0.85, legGap: 0.006, legGapLying: 0.016, legR: [0.075, 0.055, 0.045], ground: 0.012, maxSeg: 1.4,
  chordPush: true,
};

/**
 * The driving swing of the cloth at angle `a` (radians, 0 = front, + = her left) from the two thighs' sagittal swings
 * (+ = forward): front = the more forward thigh, back = the more backward one, sides = their own leg, linear between.
 * @param {number} a @param {number} tl @param {number} tr @returns {number}
 */
export function clothSwing(a, tl, tr, backFwd = 0.2) {
  const q = (((a / (Math.PI / 2)) % 4) + 4) % 4;          // quadrant position 0..4: 0 front, 1 left, 2 back, 3 right
  // r9: the back follows a leg that goes BACK; with both thighs forward (crouch, squat) it hangs instead of swinging in
  // under the seat (it ballooned into a sack behind her crouch)
  const mn = Math.min(tl, tr);
  const ch = [Math.max(tl, tr), tl, mn < 0 ? mn : mn * backFwd, tr];
  const i = Math.floor(q) % 4, f = q - Math.floor(q);
  return ch[i] * (1 - f) + ch[(i + 1) % 4] * f;
}

/** Outward swing of the cloth at angle a from the thighs' abductions (+ = outward): the side's own leg, 0 front / back. */
export function clothSpread(a, pl, pr, P = SKIRT_RIG) {
  const s = Math.sin(a);
  const p = s >= 0 ? pl : pr;
  return Math.abs(s) * P.abdGain * Math.max(0, p - P.abdSlack);
}

/** The slack / gain law: no turn until the leg has used up the slack, then the leg's own swing. */
export function slackTurn(x, P = SKIRT_RIG) {
  // r9: a walking stride moves the cloth by `gain` of the leg's swing (it rests on the knee instead of riding the thigh
  // line out into a cone - the containment push adds what the legs need); big swings (crouch, kneel, sit) get all of it
  const a = Math.max(0, Math.abs(x) - P.slack);
  const t = Math.min(1, Math.max(0, (a - (P.bigFrom ?? 0.35)) / ((P.bigTo ?? 0.8) - (P.bigFrom ?? 0.35))));
  const g = P.gain + (1 - P.gain) * t * t * (3 - 2 * t);
  return Math.sign(x) * Math.min(P.maxTurn, a * g);
}

/**
 * Leg angles relative to the pelvis from local quaternions (pure; the tests call it with recorded values).
 * @param {Quaternion} qThigh thigh local rotation @param {Vector3} calfPos the calf's local position (thigh space)
 * @param {{fwd:Vector3, down:Vector3, left:Vector3}} F the character's forward / down / left in pelvis space
 * @param {number} side +1 left, -1 right
 * @returns {[number, number]} [sagittal swing (+ forward), abduction (+ outward)] before subtracting the rest values
 */
export function legAngles(qThigh, calfPos, F, side, v = new Vector3()) {
  v.copy(calfPos).applyQuaternion(qThigh);
  const f = v.dot(F.fwd), d = v.dot(F.down), l = v.dot(F.left);
  return [Math.atan2(f, d), Math.atan2(side * l, d)];
}

/**
 * r9 containment (pure): the outward turn (rad) a spoke needs so its cloth stays `gap` outside a leg - the leg reaches
 * `toward` (m) past the cloth's own radius at `depth` (m) under the hinge (negative: there is room); the cloth there
 * moves depth x turn. 0 when there is room, or the point lies near the hinge (minDepth).
 * @param {number} toward @param {number} depth @param {number} gap @returns {number}
 */
export function pushNeed(toward, depth, gap, minDepth = 0.12) {
  return depth > minDepth ? Math.max(0, (toward + gap) / depth) : 0;
}

/**
 * r9 (layercheck: in the throw's lunge the slacks rose to the hip line in front and came 4-9 cm through the coat): a
 * spoke pivots on the cloth at the hinge line (skirt_rig.py pivot_on_cloth), so a leg point near that line can not be
 * cleared by turning - the cloth there barely moves. Such a point (depth under minDepth, down to 5 cm above the line)
 * moves the spoke itself out along its direction, as a thigh pushes a coat's front out from under the belt. Pure.
 */
export function shiftNeed(toward, depth, gap, minDepth = 0.12) {
  return depth <= minDepth && depth > -0.05 ? Math.max(0, toward + gap) : 0;
}

/** spread a spoke's outward shift a little onto its neighbours, so the coat bulges rather than tents (pure) */
export function spreadShift(shift, frac = 0.6, out = new Float64Array(shift.length)) {
  const n = shift.length;
  for (let k = 0; k < n; k++) out[k] = Math.max(shift[k], frac * Math.max(shift[(k + n - 1) % n], shift[(k + 1) % n]));
  return out;
}

/**
 * A point on the leg (pelvis space) at s: 0 hip joint, 1 knee, 2 ankle, from the hip joint J, the thigh's local
 * rotation, the calf's offset in the thigh and the foot's offset in the calf (rotated by thigh x calf).
 * @returns {Vector3} out
 */
export function legPoint(s, J, qThigh, qCalf, calfPos, footPos, out = new Vector3(), _t = new Vector3(), _q = new Quaternion()) {
  out.copy(calfPos).applyQuaternion(qThigh);                         // hip -> knee
  if (s <= 1) return out.multiplyScalar(s).add(J);
  _t.copy(footPos).applyQuaternion(_q.copy(qThigh).multiply(qCalf)); // knee -> ankle
  return out.add(J).addScaledVector(_t, s - 1);
}

/**
 * r10 (pure): push point `p` out of a capsule round the segment a-b (radius ra at a, rb at b) to `gap` over its surface,
 * along the shortest way out. Returns true when it moved. The leg's thigh and shin and the seat are such capsules.
 */
export function pushOutOfCapsule(p, a, b, ra, rb, gap, _d = new Vector3()) {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
  const L2 = abx * abx + aby * aby + abz * abz;
  let t = L2 > 1e-12 ? ((p.x - a.x) * abx + (p.y - a.y) * aby + (p.z - a.z) * abz) / L2 : 0;
  t = Math.max(0, Math.min(1, t));
  const cx = a.x + abx * t, cy = a.y + aby * t, cz = a.z + abz * t;
  _d.set(p.x - cx, p.y - cy, p.z - cz);
  const d = _d.length(), want = ra + (rb - ra) * t + gap;
  if (d >= want) return false;
  if (d < 1e-6) _d.set(0, 0, 1); else _d.multiplyScalar(1 / d);
  p.set(cx + _d.x * want, cy + _d.y * want, cz + _d.z * want);
  return true;
}

/**
 * r12 (pure): pushOutOfCapsule that never pushes the point into the ground - a leg lying on the ground (the calves of a
 * kneeling body) is cleared over its top: where the radial push would end under the plane {x : x·up = h}, the point
 * goes to the capsule's surface on the up side instead, at its own offset across the leg (cloth drapes over a leg on
 * the ground; pushed down it met the ground clamp, which put it back inside the calf - the back hem notched round
 * both calves kneeling). Returns true when it moved.
 * r18 (`under`, verify-r12: lying face down in the crawl the coat's front panels stood out beside her hips as flat pale
 * flaps): cloth on the ground side of a leg lying on the ground (a spoke whose outward way points into the ground) is
 * pressed flat under it - where its way out of the capsule ends under the plane it stays where it is, lifted onto the
 * plane at most; over the top, the front panels under her thighs flipped up beside them.
 */
export function pushOutOfCapsuleOver(p, a, b, ra, rb, gap, up, h, _d = new Vector3(), _s = new Vector3(), levelOver = true, under = false) {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
  const L2 = abx * abx + aby * aby + abz * abz;
  let t = L2 > 1e-12 ? ((p.x - a.x) * abx + (p.y - a.y) * aby + (p.z - a.z) * abz) / L2 : 0;
  t = Math.max(0, Math.min(1, t));
  const cx = a.x + abx * t, cy = a.y + aby * t, cz = a.z + abz * t;
  _d.set(p.x - cx, p.y - cy, p.z - cz);
  const d = _d.length(), want = ra + (rb - ra) * t + gap;
  if (d >= want) return false;
  if (d < 1e-6) _d.set(0, 0, 1); else _d.multiplyScalar(1 / d);
  const tx = cx + _d.x * want, ty = cy + _d.y * want, tz = cz + _d.z * want;
  _s.set(abx, aby, abz); if (L2 > 1e-12) _s.multiplyScalar(1 / Math.sqrt(L2));
  // a leg lying near level (the axis within ~35 deg of the ground: kneeling calves, legs lying) is always cleared over
  // its top - cloth falls onto it from above; pushed out sideways it gathered in the gap between the two calves
  const level = levelOver && Math.abs(_s.x * up.x + _s.y * up.y + _s.z * up.z) < 0.57;
  if (!level && tx * up.x + ty * up.y + tz * up.z >= h) { p.set(tx, ty, tz); return true; }
  if (under && !level) {                                   // r18: under the leg, on the ground
    const s = p.x * up.x + p.y * up.y + p.z * up.z - h;
    if (s >= -1e-9) return false;
    p.addScaledVector(up, -s);
    return true;
  }
  // over the top: keep the offset across the leg (perpendicular to both the axis and up), rise to the surface
  _d.set(p.x - cx, p.y - cy, p.z - cz);
  _d.addScaledVector(_s, -_d.dot(_s));                     // in the leg's cross-section
  const ou = _d.dot(up);
  _d.addScaledVector(up, -ou);                             // across the leg
  const side = Math.min(_d.length(), want * 0.98);
  if (_d.lengthSq() > 1e-12) _d.setLength(side);
  const rise = Math.sqrt(Math.max(0, want * want - side * side));
  p.set(cx + _d.x + up.x * rise, cy + _d.y + up.y * rise, cz + _d.z + up.z * rise);
  return true;
}

/**
 * r12 (pure): push `p` out of a capsule along `dir` (the cloth's own outward direction) - the least step along it that
 * leaves p `gap` outside, searched to `maxT` m; false (unmoved) when there is none. A narrow skirt pushed radially by two
 * near-vertical thighs (kneeling upright) was squeezed into the gap between them and its back panel gathered into a
 * column; out along its spokes it hangs behind them as a panel.
 */
export function pushOutAlong(p, a, b, ra, rb, gap, dir, maxT = 0.3) {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
  const L2 = abx * abx + aby * aby + abz * abz;
  const inside = (x, y, z) => {
    let t = L2 > 1e-12 ? ((x - a.x) * abx + (y - a.y) * aby + (z - a.z) * abz) / L2 : 0;
    t = Math.max(0, Math.min(1, t));
    const dx = x - (a.x + abx * t), dy = y - (a.y + aby * t), dz = z - (a.z + abz * t);
    const want = ra + (rb - ra) * t + gap;
    return dx * dx + dy * dy + dz * dz < want * want;
  };
  if (!inside(p.x, p.y, p.z)) return false;
  let lo = 0, hi = maxT;
  if (inside(p.x + dir.x * hi, p.y + dir.y * hi, p.z + dir.z * hi)) return false;
  for (let it = 0; it < 14; it++) {
    const m = (lo + hi) / 2;
    if (inside(p.x + dir.x * m, p.y + dir.y * m, p.z + dir.z * m)) lo = m; else hi = m;
  }
  p.set(p.x + dir.x * hi, p.y + dir.y * hi, p.z + dir.z * hi);
  return true;
}

/** r10 (pure): keep point `p` `clear` over the plane {x : x·up = h} (the ground). Returns true when it moved. */
export function clampAbovePlane(p, up, h, clear) {
  const s = p.dot(up) - h - clear;
  if (s >= -1e-9) return false;
  p.addScaledVector(up, -s);
  return true;
}

/**
 * r10 (pure): two neighbouring points of a cloth ring no further apart than `maxD` (cloth does not stretch): each moves
 * half the excess towards the other, or only the free one when the other is pinned (weights wa / wb, 0 = pinned).
 * Returns true when they moved.
 */
export function limitDistance(pa, pb, maxD, wa = 1, wb = 1) {
  const dx = pb.x - pa.x, dy = pb.y - pa.y, dz = pb.z - pa.z;
  const d = Math.hypot(dx, dy, dz);
  if (d <= maxD || d < 1e-9 || wa + wb <= 0) return false;
  const ex = (d - maxD) / d, fa = wa / (wa + wb), fb = wb / (wa + wb);
  pa.set(pa.x + dx * ex * fa, pa.y + dy * ex * fa, pa.z + dz * ex * fa);
  pb.set(pb.x - dx * ex * fb, pb.y - dy * ex * fb, pb.z - dz * ex * fb);
  return true;
}

/** r10 (pure): `p` at a distance from `c` between minL and maxL (a cloth segment hangs, never stretches). */
export function clampLength(p, c, minL, maxL) {
  const dx = p.x - c.x, dy = p.y - c.y, dz = p.z - c.z;
  const d = Math.hypot(dx, dy, dz);
  if (d < 1e-9) return false;
  const t = d > maxL ? maxL / d : d < minL ? minL / d : 1;
  if (t === 1) return false;
  p.set(c.x + dx * t, c.y + dy * t, c.z + dz * t);
  return true;
}

/** linear blend of a and b by t */
const THREE_lerp = (a, b, t) => a + (b - a) * t;

/** smoothstep of x between a and b (0 below a, 1 above b) */
export function smoothstep01(a, b, x) {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/**
 * r10b (pure): turn point `x` about `c` (keeping its distance) until it lies at least `req` out along the unit
 * direction `o` from its rest place `rest` - a cloth bone swung out as far as a leg needs, never stretched. At most
 * level (the whole bone along `o`). Returns true when it moved.
 */
export function turnOut(x, c, rest, o, req) {
  const cur = (x.x - rest.x) * o.x + (x.y - rest.y) * o.y + (x.z - rest.z) * o.z;
  if (cur >= req - 1e-9) return false;
  const vx = x.x - c.x, vy = x.y - c.y, vz = x.z - c.z;
  const L = Math.hypot(vx, vy, vz);
  if (L < 1e-9) return false;
  const rho = vx * o.x + vy * o.y + vz * o.z;
  const rt = Math.min(L, rho + (req - cur));
  if (rt <= rho) return false;
  let wx = vx - rho * o.x, wy = vy - rho * o.y, wz = vz - rho * o.z;
  let wl = Math.hypot(wx, wy, wz);
  if (wl < 1e-9) return false;                  // along o already: nothing left to turn
  const k = Math.sqrt(Math.max(0, L * L - rt * rt)) / wl;
  x.set(c.x + rt * o.x + wx * k, c.y + rt * o.y + wy * k, c.z + rt * o.z + wz * k);
  return true;
}

/**
 * r10 (pure): the scale along a bone's own up axis that makes its rest vector `v` (root frame, mostly down) `len` long -
 * the cloth riding up (< 1) when a ring would otherwise have to stretch; never above 1, never under 0.4.
 */
export function boneScale(v, len) {
  const h2 = v.x * v.x + v.z * v.z, vy = Math.abs(v.y);
  if (vy < 1e-6) return 1;
  const want = len * len - h2;
  return want <= 0 ? 0.4 : Math.max(0.4, Math.min(1, Math.sqrt(want) / vy));
}

const _q1 = new Quaternion(), _q2 = new Quaternion(), _qa = new Quaternion(), _qb = new Quaternion(), _qi = new Quaternion();
const _v = new Vector3(), _ax = new Vector3(), _lat = new Vector3(1, 0, 0), _dn = new Vector3(0, -1, 0);
const _lp = new Vector3(), _lt = new Vector3(), _lq = new Quaternion(), _m = new Matrix4();
const _a = new Vector3(), _b = new Vector3(), _c = new Vector3(), _w = new Vector3(), _n = new Vector3(), _s = new Vector3();
const _cs2 = new Vector3();   // (pushOutOfCapsuleOver scratch)
const CHORD_F = [0.25, 0.5, 0.75];   // (chordPush: where along a ring chord the legs are checked)
const _g = new Vector3(), _up = new Vector3(), _root = new Vector3(), _pp = new Vector3(), _jp = new Vector3();
const _e = new Vector3(), _d1v = new Vector3();

/**
 * Attach the rig to a guest humanoid (charkit createHumanoid result) whose GLB carries `skirt_NN` bones. Must be called
 * while the clone is still in its bind pose (createGuest, before the first setAnim). @returns {object|null} the rig
 */
export function attachSkirtRig(h, P = SKIRT_RIG) {
  const B = h.bones || {};
  const names = Object.keys(B).filter((k) => SPOKE.test(k)).sort();
  const pel = B.pelvis, th = [B.thigh_l, B.thigh_r], ca = [B.calf_l, B.calf_r];
  if (!names.length || !pel || !th[0] || !th[1] || !ca[0] || !ca[1]) return null;
  const n = names.length;
  const spokes = names.map((k) => B[k]);
  const lower = names.map((k) => B[`${k}_b`] || null);
  const two = lower.every((b) => b && SPOKE_B.test(b.name));
  const rest = spokes.map((b) => b.quaternion.clone());
  const restPos = spokes.map((b) => b.position.clone());
  const restB = two ? lower.map((b) => b.quaternion.clone()) : null;
  const restPosB = two ? lower.map((b) => b.position.clone()) : null;
  // r21 (verify-r15 #1/#5/#9, the aux's peplum standing off her skirt in pointed flaps): a jacket's peplum lying over the
  // skirt has its own ring of bones `skirt_NN_p` (skirt_rig.py add_peplum), pivoting on the jacket's cloth at the hinge
  // height; drivePeplum turns each by a fraction of its skirt spoke's turn (below)
  const pep = names.map((k) => B[`${k}_p`] || null);
  const hasP = two && pep.every((b) => b && SPOKE_P.test(b.name));
  const restP = hasP ? pep.map((b) => b.quaternion.clone()) : null;
  const restPosP = hasP ? pep.map((b) => b.position.clone()) : null;
  // r22 (verify-r16 #1, BLOCKING: the peplum's front corner a stiff pointed wing in the crouch walk): and the hem bones
  // `skirt_NN_q` (skirt_rig.py add_peplum_q) carrying the jacket's hem band - drivePeplum lets it droop off the plate
  // toward the world's down until it lies on the skirt, so a lifted plate ends in a hanging hem rather than a tip
  const pq = names.map((k) => B[`${k}_q`] || null);
  const hasQ = hasP && pq.every((b) => b && SPOKE_Q.test(b.name));
  const restQ = hasQ ? pq.map((b) => b.quaternion.clone()) : null;
  const restPosQ = hasQ ? pq.map((b) => b.position.clone()) : null;
  // the character's axes in pelvis space at bind (glTF: forward +z, up +y, her left +x), relative to the GLB root;
  // qp turns the root's (= the spokes' own, identity at bind) frame into pelvis space
  const root = h.object;
  root.updateMatrixWorld(true);
  const qp = root.getWorldQuaternion(new Quaternion()).invert().multiply(pel.getWorldQuaternion(new Quaternion())).invert();
  const qpi = qp.clone().invert();
  const F = { fwd: new Vector3(0, 0, 1).applyQuaternion(qp), down: new Vector3(0, -1, 0).applyQuaternion(qp), left: new Vector3(1, 0, 0).applyQuaternion(qp) };
  const calf = [ca[0].position.clone(), ca[1].position.clone()];
  const r0 = [legAngles(th[0].quaternion, calf[0], F, 1), legAngles(th[1].quaternion, calf[1], F, -1)];
  const ang = spokes.map((_, k) => (2 * Math.PI * k) / n);
  const tang = ang.map((a) => new Vector3(-Math.cos(a), 0, Math.sin(a)));   // outward-swing axis: spoke direction × up
  const outB = ang.map((a) => new Vector3(Math.sin(a), 0, Math.cos(a)));    // outward (root frame)
  // r9 containment geometry at bind (pelvis space, from the hinge between the hip joints): the cloth's least radius per
  // spoke and depth (its inner surface), and per leg sample point the leg's own reach (skin or trousers - whatever is
  // weighted to that thigh or calf) in every spoke's direction. At run time the cloth is pushed out exactly as far as a
  // leg comes nearer to it than it was at bind, so the coat rests on the knee instead of swinging out with the thigh
  const ft = [B.foot_l, B.foot_r];
  const foot = ft.map((f) => (f ? f.position.clone() : new Vector3(0, 0, 0)));
  const J = [th[0].position.clone(), th[1].position.clone()];
  const hinge = J[0].clone().add(J[1]).multiplyScalar(0.5);
  const qc0 = [ca[0].quaternion.clone(), ca[1].quaternion.clone()];
  const pts = P.legPts || [];
  const legRest = [0, 1].map((i) => pts.map((s) => legPoint(s, J[i], th[i].quaternion, qc0[i], calf[i], foot[i])));
  const dir = ang.map((a) => F.fwd.clone().multiplyScalar(Math.cos(a)).addScaledVector(F.left, Math.sin(a)));
  // r10b (the slacks came 4-12 cm through the coat between two spokes: idle's wide stance, the throw, smalltalk): the
  // containment looks in 2n directions, every spoke's and half-way between two (the cloth there moves with both)
  const ND = 2 * n;
  const dirD = Array.from({ length: ND }, (_, h) => F.fwd.clone().multiplyScalar(Math.cos(Math.PI * h / n)).addScaledVector(F.left, Math.sin(Math.PI * h / n)));
  const DZ = 0.02, NZ = 32;
  const clothR = new Float64Array(ND * NZ).fill(Infinity);
  const hemD = new Float64Array(n).fill(0);
  const reach = [0, 1].map(() => pts.map(() => new Float64Array(ND).fill(-Infinity)));
  let depth = 0;
  // r21: the jacket over the skirt (vertices on the peplum bones): its least radius per direction and depth bin, the
  // deepest point (its hem) per direction; and the skirt's top (its shallowest point) per direction
  const jacR = hasP ? new Float64Array(ND * NZ).fill(Infinity) : null;
  const jacHem = hasP ? new Float64Array(ND).fill(-Infinity) : null;
  const skTop = hasP ? new Float64Array(ND).fill(Infinity) : null;
  const pepMax = hasP ? new Float64Array(ND * NZ).fill(-Infinity) : null, pepV = [];
  try {
    let lod0 = null;
    root.traverse((o) => { if (o.isSkinnedMesh && o.skeleton && (!lod0 || o.geometry.attributes.position.count > lod0.geometry.attributes.position.count)) lod0 = o; });
    const bi = lod0 ? lod0.skeleton.bones.indexOf(pel) : -1;
    if (bi >= 0) {
      const bones = lod0.skeleton.bones;
      const sk = new Set([...spokes, ...(two ? lower : [])].map((b) => bones.indexOf(b)).filter((x) => x >= 0));
      const pk = new Set(hasP ? [...pep, ...(hasQ ? pq : [])].map((b) => bones.indexOf(b)).filter((x) => x >= 0) : []);
      const legOf = bones.map((b) => (/^(thigh|calf)_l$/.test(b.name) ? 0 : /^(thigh|calf)_r$/.test(b.name) ? 1 : -1));
      const SI = lod0.geometry.attributes.skinIndex, SW = lod0.geometry.attributes.skinWeight, PO = lod0.geometry.attributes.position;
      const M = lod0.skeleton.boneInverses[bi].clone().multiply(lod0.bindMatrix);
      const legV = [[], []];
      const p = new Vector3();
      for (let i = 0; i < PO.count; i++) {
        let w = 0, top = -1, tw = 0, wp = 0;
        for (let c = 0; c < 4; c++) {
          const j = SI.getComponent(i, c), x = SW.getComponent(i, c);
          if (sk.has(j)) w += x;
          if (pk.has(j)) wp += x;
          if (x > tw) { tw = x; top = j; }
        }
        p.fromBufferAttribute(PO, i).applyMatrix4(M).sub(hinge);
        const y = p.dot(F.down);
        if (w >= 0.5) {
          const a = Math.atan2(p.dot(F.left), p.dot(F.fwd));
          const k = ((Math.round(a / (2 * Math.PI / n)) % n) + n) % n;
          const kd = ((Math.round(a / (Math.PI / n)) % ND) + ND) % ND;
          const b = Math.max(0, Math.min(NZ - 1, Math.floor(y / DZ)));
          const r = Math.hypot(p.dot(F.left), p.dot(F.fwd));
          if (r < clothR[kd * NZ + b]) clothR[kd * NZ + b] = r;
          if (y > depth) depth = y;
          if (y > hemD[k]) hemD[k] = y;
          if (hasP && y < skTop[kd]) skTop[kd] = y;
        } else if (hasP && wp >= 0.5 && y >= 0) {
          const a = Math.atan2(p.dot(F.left), p.dot(F.fwd));
          const kd = ((Math.round(a / (Math.PI / n)) % ND) + ND) % ND;
          const b = Math.max(0, Math.min(NZ - 1, Math.floor(y / DZ)));
          const r = Math.hypot(p.dot(F.left), p.dot(F.fwd));
          pepV.push(kd, b, y, r);
          if (r > pepMax[kd * NZ + b]) pepMax[kd * NZ + b] = r;
        } else if (top >= 0 && legOf[top] >= 0) legV[legOf[top]].push(p.clone());
      }
      // r22 (verify-r16 #1, BLOCKING): the skirt's band hidden under the jacket rides the peplum bones too (r21b
      // band_follow), so "on the peplum bones" is two layers. Taken as jacket, the band's radius became the jacket's
      // inner surface and its foot the jacket's hem, every spoke but one lost its check points (the hem lay above the
      // skirt's top) and the drive turned every bone by the skirt's whole turn (lam 1): the r20 lid. The jacket is the
      // outer layer - within `pepSep` of the outermost peplum vertex at its direction and depth; the rest is the
      // skirt's band, whose top is the skirt's top
      for (let i = 0; i < pepV.length; i += 4) {
        const kd = pepV[i], b = pepV[i + 1], y = pepV[i + 2], r = pepV[i + 3];
        if (r >= pepMax[kd * NZ + b] - (P.pepSep ?? 0.007)) {
          if (r < jacR[kd * NZ + b]) jacR[kd * NZ + b] = r;
          if (y > jacHem[kd]) jacHem[kd] = y;
        } else if (y < skTop[kd]) skTop[kd] = y;
      }
      for (let k = 0; k < ND; k++) {              // fill depth bins without cloth from their neighbours
        for (let pass = 0; pass < NZ; pass++) for (let b = 0; b < NZ; b++) {
          if (clothR[k * NZ + b] !== Infinity) continue;
          const u = b > 0 ? clothR[k * NZ + b - 1] : Infinity, d = b < NZ - 1 ? clothR[k * NZ + b + 1] : Infinity;
          if (u !== Infinity || d !== Infinity) clothR[k * NZ + b] = Math.min(u, d);
        }
      }
      for (let i = 0; i < 2; i++) for (let j = 0; j < pts.length; j++) {
        const y0 = _v.copy(legRest[i][j]).sub(hinge).dot(F.down);
        let cnt = 0;
        for (const q of legV[i]) {
          if (Math.abs(q.dot(F.down) - y0) > 0.03) continue;
          cnt++;
          for (let k = 0; k < ND; k++) { const s_ = q.dot(dirD[k]); if (s_ > reach[i][j][k]) reach[i][j][k] = s_; }
        }
        // r12: a cross-section needs a ring of vertices - a handful (the aux's low-poly stocking calf is weighted mostly
        // to the foot: 20 calf vertices in all) gave a zero radius centred on one vertex 8 cm off the shin, and the
        // kneeling calves came through the back hem; such a sample takes its neighbour's or the default (legR)
        if (cnt < (P.capMinVerts ?? 6)) reach[i][j].fill(-Infinity);
      }
    }
  } catch { depth = 0; }
  const clothAt = (k, y) => clothR[k * NZ + Math.max(0, Math.min(NZ - 1, Math.floor(y / DZ)))];
  // r10 two-bone chain geometry (root frame, hinge-relative): each spoke's pivot P on the cloth at the hinge line, its
  // knee-line pivot J, and its hem point E (the cloth's radius at the hem depth in its own direction); the two rings'
  // rest spacing (the cloth's circumference, which it keeps)
  const toB = (vP, out) => out.copy(vP).applyQuaternion(qpi);
  const pivB = restPos.map((p) => toB(_v.copy(p).sub(hinge), new Vector3()));
  const kneeB = two ? restPosB.map((p) => toB(_v.copy(p).sub(hinge), new Vector3())) : null;
  const d1 = two ? kneeB.reduce((q, kb, k) => q + (pivB[k].y - kb.y), 0) / n : 0;
  const hemB = two ? kneeB.map((kb, k) => {
    const yh = Math.max(d1 + 0.05, hemD[k] - 0.005);
    const rh = clothAt(2 * k, yh), rk = clothAt(2 * k, d1);
    return kb.clone().addScaledVector(outB[k], (Number.isFinite(rh) && Number.isFinite(rk) ? rh - rk : 0)).add(new Vector3(0, -(yh - d1), 0));
  }) : null;
  const len1 = two ? kneeB.map((kb, k) => kb.distanceTo(pivB[k])) : null, len2 = two ? hemB.map((e, k) => e.distanceTo(kneeB[k])) : null;
  const ringK = two ? kneeB.map((kb, k) => kb.distanceTo(kneeB[(k + 1) % n])) : null;
  const ringE = two ? hemB.map((e, k) => e.distanceTo(hemB[(k + 1) % n])) : null;
  const dir1 = two ? kneeB.map((kb, k) => kb.clone().sub(pivB[k])) : null, dir2 = two ? hemB.map((e, k) => e.clone().sub(kneeB[k])) : null;
  // the seat (a capsule between the hip joints) and per leg a chain of capsules down its bone line; at bind the cloth must
  // already be outside them (its own rest shape is the truth): a capsule the rest cloth would cut into is made thinner.
  // r10b: the legs' capsules are the leg's own (the plain human-limb ones were 2-4 cm thinner than her slacks, and a
  // raised thigh came through the coat): per leg sample the cross-section's centre (an offset from the bone line, kept
  // in the bone's own frame so it turns with it) and radius from the leg's vertices; a sample with no vertices left (the
  // thigh under the aux skirt is deleted) takes its nearest neighbour's
  const seatR0 = two ? Math.max(0.06, Math.min(...pivB.map((p) => Math.hypot(p.x, p.z))) - 0.03) : 0;
  const qT0 = [th[0].quaternion.clone(), th[1].quaternion.clone()];
  const qS0 = [0, 1].map((i) => th[i].quaternion.clone().multiply(qc0[i]));
  const lrD = P.legR || [0.075, 0.055, 0.045];
  const legCap = [0, 1].map((i) => {
    const out = pts.map((s_, j) => {
      const ax = _v.copy(legRest[i][j]).sub(hinge);
      const e = new Float64Array(ND);
      for (let h = 0; h < ND; h++) { if (reach[i][j][h] === -Infinity) return null; e[h] = reach[i][j][h] - ax.dot(dirD[h]); }
      const c = new Vector3();
      for (let h = 0; h < ND; h++) c.addScaledVector(dirD[h], (2 / ND) * e[h]);
      let r = 0;
      for (let h = 0; h < ND; h++) r = Math.max(r, e[h] - c.dot(dirD[h]));
      return { s: s_, c: c.applyQuaternion((s_ <= 1 ? qT0[i] : qS0[i]).clone().invert()), r: Math.min(0.14, r) };
    });
    for (let j = 0; j < out.length; j++) if (!out[j]) {
      let best = null, bd = Infinity;
      for (let m = 0; m < out.length; m++) if (out[m] && Math.abs(m - j) < bd && (out[m].s <= 1) === (pts[j] <= 1)) { bd = Math.abs(m - j); best = out[m]; }
      out[j] = best ? { s: pts[j], c: best.c.clone(), r: best.r } : { s: pts[j], c: new Vector3(), r: pts[j] <= 1 ? lrD[0] : lrD[2] };
    }
    return out;
  });
  // r20b (verify-r14 #5, the aux): her thighs' skin is deleted under the skirt, so the leg samples near the hinge line
  // (band 0: depth under minDepth) had no vertices and no reach - the shift (the spokes moved out along their
  // directions, as a thigh pushes a skirt's front out from the hip) never ran in the walk, the containment turned the
  // spokes instead, and the jacket's peplum turned up with them in a flap. With `capReach` such a sample takes its
  // reach from its leg capsule (the nearest sample's cross-section, carried down the bone line)
  if (P.capReach) for (let i = 0; i < 2; i++) for (let j = 0; j < pts.length; j++) {
    if (reach[i][j][0] !== -Infinity) continue;
    const ax = _v.copy(legRest[i][j]).sub(hinge), lc = legCap[i][j];
    const c = lc.c.clone().applyQuaternion(pts[j] <= 1 ? qT0[i] : qS0[i]);
    for (let h = 0; h < ND; h++) reach[i][j][h] = ax.dot(dirD[h]) + c.dot(dirD[h]) + lc.r;
  }
  // r20 (verify-r14 #5, the aux): a narrow skirt's leg reach (the support of the leg's vertices in a direction) stands
  // past its cloth radius (the least radius of the cloth in that direction) at bind by up to 2.6 cm - the thighs'
  // fronts beside the flat panel between them - so the containment asked for a 24 deg turn of the front spokes standing
  // still and 61 in the walk (a lampshade). With `restRelative` a leg point is pushed out by how much nearer it comes to
  // the cloth than it was at bind, as the containment means to: its bind excess (+gap) is taken off its reach
  const over = P.restRelative ? [0, 1].map((i) => pts.map((s_, j) => {
    const y0 = _v.copy(legRest[i][j]).sub(hinge).dot(F.down), g = (P.gap ?? 0.004) + (s_ > 1 ? (P.shinGap ?? 0.018) : 0);
    const e = new Float64Array(ND);
    for (let h = 0; h < ND; h++) {
      const r0_ = reach[i][j][h];
      if (r0_ === -Infinity) continue;
      e[h] = Math.max(0, r0_ - clothAt(h, Math.max(0, y0)) + g);
    }
    return e;
  })) : null;
  // the chain's points: the hip joint, every sample, the ankle (bones' current rotations, root frame, hinge-relative)
  const NC = pts.length + 2;
  const capR = [0, 1].map((i) => [legCap[i][0].r, ...legCap[i].map((q) => q.r), legCap[i][pts.length - 1].r * 0.9]);
  const capP = [0, 1].map(() => Array.from({ length: NC }, () => new Vector3()));
  const _cq = new Quaternion(), _cs = new Quaternion();
  const capPoints = (i, qT, qC) => {
    _cs.copy(qT).multiply(qC);
    const P_ = capP[i];
    P_[0].copy(legCap[i][0].c).applyQuaternion(qT).add(J[i]);
    for (let j = 0; j < pts.length; j++) {
      legPoint(pts[j], J[i], qT, qC, calf[i], foot[i], P_[j + 1], _lt, _lq);
      P_[j + 1].add(_e.copy(legCap[i][j].c).applyQuaternion(pts[j] <= 1 ? qT : _cs));
    }
    legPoint(2, J[i], qT, qC, calf[i], foot[i], P_[NC - 1], _lt, _lq).add(_e.copy(legCap[i][pts.length - 1].c).applyQuaternion(_cs));
    for (let m = 0; m < NC; m++) toB(P_[m].sub(hinge), P_[m]);
  };
  const capFit = { seat: 1, legs: [new Float64Array(NC - 1).fill(1), new Float64Array(NC - 1).fill(1)] };
  // r12: each capsule segment's rest direction (root frame) - a segment turned well away from it no longer lies where
  // the standing rest cloth thinned it (capFit), and grows back to the leg's own radius below the knee (unthinShin)
  const segRest = [0, 1].map(() => Array.from({ length: NC - 1 }, () => new Vector3(0, -1, 0)));
  const shinFrom = 1 + Math.max(0, pts.findIndex((x) => x >= 1));
  const segFat = [new Float64Array(NC - 1), new Float64Array(NC - 1)];
  if (two) {
    const gap0 = P.legGap ?? 0.006;
    const hp = [0, 1].map((i) => toB(_v.copy(J[i]).sub(hinge), new Vector3()));
    const restPts = [];
    for (let k = 0; k < n; k++) restPts.push(kneeB[k], hemB[k], kneeB[k].clone().add(pivB[k]).multiplyScalar(0.5), kneeB[k].clone().add(hemB[k]).multiplyScalar(0.5));
    const fit = (a, b, ra, rb) => {   // the largest scale of (ra, rb) that leaves every rest cloth point outside by gap
      let f = 1;
      const ab = _v.copy(b).sub(a), L2 = ab.lengthSq();
      for (const p of restPts) {
        let t = L2 > 1e-12 ? _e.copy(p).sub(a).dot(ab) / L2 : 0; t = Math.max(0, Math.min(1, t));
        const d = _w.copy(a).addScaledVector(ab, t).distanceTo(p), r = ra + (rb - ra) * t;
        if (d - gap0 < r) f = Math.min(f, Math.max(0.3, (d - gap0) / r));
      }
      return f;
    };
    capFit.seat = fit(hp[0], hp[1], seatR0, seatR0);
    for (let i = 0; i < 2; i++) {
      capPoints(i, qT0[i], qc0[i]);
      for (let m = 0; m < NC - 1; m++) {
        capFit.legs[i][m] = fit(capP[i][m], capP[i][m + 1], capR[i][m], capR[i][m + 1]);
        segRest[i][m].copy(capP[i][m + 1]).sub(capP[i][m]).normalize();
      }
    }
  }
  const seatR = seatR0 * capFit.seat;
  // r21: the peplum's check points (root frame, hinge-relative) per spoke direction: the jacket's inner surface and the
  // skirt's surface under it at the skirt's top band, half-way down and at the jacket's hem, with their rest gap; the
  // peplum bones' pivots (on the jacket's cloth at the hinge height)
  const pepChk = hasP ? Array.from({ length: n }, () => []) : null;
  const pepGapHem = hasP ? new Float64Array(n) : null;
  const pivPB = hasP ? restPosP.map((p) => toB(_v.copy(p).sub(hinge), new Vector3())) : null;
  const pivQB = hasQ ? restPosQ.map((p) => toB(_v.copy(p).sub(hinge), new Vector3())) : null;
  // (r22: how much of a check point rides the hem bone - the pipeline's ramp, `pepQUp` over its pivot to `pepQDown`
  // under it, smoothstep)
  const qShare = (k, J) => (hasQ ? smoothstep01(-pivQB[k].y - (P.pepQUp ?? 0.008), -pivQB[k].y + (P.pepQDown ?? 0.022), -J.y) : 0);
  if (hasP) {
    const jacAt = (kd, y) => {
      const b0 = Math.max(0, Math.min(NZ - 1, Math.floor(y / DZ)));
      for (let d = 0; d <= 2; d++) for (const b of [b0 - d, b0 + d]) {
        if (b < 0 || b >= NZ) continue;
        const r = jacR[kd * NZ + b];
        if (r !== Infinity) return r;
      }
      return Infinity;
    };
    for (let k = 0; k < n; k++) {
      const kd = 2 * k, yH = jacHem[kd], yT = skTop[kd];
      if (!Number.isFinite(yH) || !Number.isFinite(yT) || yH < yT) continue;
      const ys = [Math.min(yH, yT + 0.01), 0.5 * (Math.min(yH, yT + 0.01) + yH), yH];
      for (const y of ys) {
        const rJ = jacAt(kd, y), rS = clothAt(kd, Math.max(0, y));
        if (!Number.isFinite(rJ) || !Number.isFinite(rS)) continue;
        const J = toB(_v.copy(dirD[kd]).multiplyScalar(rJ).addScaledVector(F.down, y), new Vector3());
        const S = toB(_v.copy(dirD[kd]).multiplyScalar(rS).addScaledVector(F.down, y), new Vector3());
        pepChk[k].push({ J, S, a: rJ - rS, sq: qShare(k, J) });
      }
      pepGapHem[k] = pepChk[k].length ? pepChk[k][pepChk[k].length - 1].a : 0;
      // and the jacket's hem against the skirt `pepBelow` under it: the hem rests on the skirt - the skirt's front pushed
      // out by a thigh must not bulge out past a hem that stays (the hem looked tucked into a groove in the skirt)
      const yB = yH + (P.pepBelow ?? 0.03), rJ = jacAt(kd, yH), rS = clothAt(kd, yB);
      if (Number.isFinite(rJ) && Number.isFinite(rS) && yB < depth) {
        const J = toB(_v.copy(dirD[kd]).multiplyScalar(rJ).addScaledVector(F.down, yH), new Vector3());
        const S = toB(_v.copy(dirD[kd]).multiplyScalar(rS).addScaledVector(F.down, yB), new Vector3());
        pepChk[k].push({ J, S, a: rJ - rS, below: true, sq: qShare(k, J) });
      }
      // r22: and for the hem droop alone, the hem (against the skirt beside and under it) half-way to each neighbour -
      // the cloth within 12 deg of the front follows the front bone alone and its droop pulled the hem 6 mm into the
      // skirt at +10 deg where the thigh had pushed the skirt nearer than at the spoke itself
      if (hasQ) for (const kh of [kd - 1, kd + 1]) {
        const kk = (kh + ND) % ND, yh = jacHem[kk];
        if (!Number.isFinite(yh)) continue;
        for (const [yS, below] of [[yh, false], [yh + (P.pepBelow ?? 0.03), true]]) {
          const rJh = jacAt(kk, yh), rSh = clothAt(kk, Math.max(0, yS));
          if (!Number.isFinite(rJh) || !Number.isFinite(rSh) || (below && yS >= depth)) continue;
          const J = toB(_v.copy(dirD[kk]).multiplyScalar(rJh).addScaledVector(F.down, yh), new Vector3());
          const S = toB(_v.copy(dirD[kk]).multiplyScalar(rSh).addScaledVector(F.down, yS), new Vector3());
          pepChk[k].push({ J, S, a: rJh - rSh, below, sq: qShare(k, J), qOnly: true });
        }
      }
    }
  }
  const rig = { n, spokes, lower: two ? lower : null, P, enabled: true, last: new Float64Array(n * 2), depth, knee: d1, capFit };
  const q1s = Array.from({ length: n }, () => new Quaternion()), q2s = Array.from({ length: n }, () => new Quaternion());
  const K = Array.from({ length: n }, () => new Vector3()), E = Array.from({ length: n }, () => new Vector3());
  const reqK = new Float64Array(n), reqE = new Float64Array(n);
  rig.solved = { K, E, reqK, reqE, kneeB, hemB, outB, capP, capR, segFat };   // (read by tools: root frame, hinge-relative)
  rig.toWorld = (pB, out = new Vector3()) => pel.localToWorld(out.copy(pB).applyQuaternion(qp).add(hinge));   // (tools)
  const dK = two ? pivB.map((p, k) => Math.max(0, p.y - kneeB[k].y)) : null, dE = two ? pivB.map((p, k) => Math.max(0, p.y - hemB[k].y)) : null;
  const Pp = Array.from({ length: n }, () => new Vector3());
  const hipB = [new Vector3(), new Vector3()];
  rig.drive = () => {
    if (!rig.enabled) return;
    const L = legAngles(th[0].quaternion, calf[0], F, 1, _v), tl = L[0] - r0[0][0], pl = L[1] - r0[0][1];
    const R = legAngles(th[1].quaternion, calf[1], F, -1, _v), tr = R[0] - r0[1][0], pr = R[1] - r0[1][1];
    // containment: per spoke the turn the legs ask for - a leg point's reach in the spoke's direction (its bind reach
    // plus how far it moved that way) against the cloth's radius at the point's depth now, with `gap` to spare
    const need = rig.need || (rig.need = new Float64Array(n));
    const needS = rig.needS || (rig.needS = new Float64Array(n));
    const shift0 = rig.shift0 || (rig.shift0 = new Float64Array(n));
    const shift = rig.shift || (rig.shift = new Float64Array(n));
    need.fill(0); shift0.fill(0);
    const hemOwn = two && (P.hemOwn ?? 0) > 0;
    const needHem = rig.needHem || (rig.needHem = new Float64Array(n)), needHemY = rig.needHemY || (rig.needHemY = new Float64Array(n));
    needHem.fill(0); needHemY.fill(0);
    // (r10b: two-bone spokes may shift further - the throw's release lifts the front thigh level with the hip line and
    // the coat's front lies on it, 20 cm out; one bone could not without tearing at the hinge, a chain bends there.
    // More than 0.2 m pulled the pocket flaps off the coat, and cannot move the cloth that still hangs on the pelvis at
    // the hinge line anyway - the pipeline README's r10 known limits)
    const minD = P.minDepth ?? 0.12, mxS = two ? (P.maxShift2 ?? 0.2) : (P.maxShift ?? 0.07);
    const half = 1 / Math.cos(Math.PI / n);     // a half-way direction moves with both spokes, by cos(180/n) of theirs
    // the leg points of one band (0: near the hinge line, 1: deeper), each with how far it reaches past the cloth's rest
    // radius in every direction
    const scan = (band, fn) => {
      for (let i = 0; i < 2; i++) for (let j = 0; j < pts.length; j++) {
        legPoint(pts[j], J[i], th[i].quaternion, ca[i].quaternion, calf[i], foot[i], _lp, _lt, _lq);
        const y = _v.copy(_lp).sub(hinge).dot(F.down);
        if (y > depth + 0.035) continue;                       // well below the hem: the cloth is not there
        if ((y <= minD ? 0 : 1) !== band) continue;
        _v.copy(_lp).sub(legRest[i][j]);                       // its displacement since bind
        // below the knee the shin turns about it (the calf swings out further than its axis point moved): more room
        const g = (P.gap ?? 0.004) + (pts[j] > 1 ? (P.shinGap ?? 0.018) : 0);
        for (let h = 0; h < ND; h++) {
          const r0_ = reach[i][j][h];
          if (r0_ === -Infinity) continue;
          const k0 = h >> 1;
          fn(r0_ + _v.dot(dirD[h]) - clothAt(h, Math.max(0, y)) - (over ? over[i][j][h] : 0), y, g, k0, (h & 1) ? (k0 + 1) % n : k0, (h & 1) ? half : 1);
        }
      }
    };
    const live = depth > 0.1 && pts.length;
    if (live) {
      // the points near the hinge line move the spokes out (shift), the deeper ones then turn them as far as is still
      // needed past that shift
      scan(0, (toward, y, g, k0, k1, f) => {
        const s_ = shiftNeed(toward, y, g, minD) * f;
        if (s_ > shift0[k0]) shift0[k0] = s_;
        if (s_ > shift0[k1]) shift0[k1] = s_;
      });
      spreadShift(shift0, P.shiftSpread ?? 0.6, shift);
      scan(1, (toward, y, g, k0, k1, f) => {
        // r12 (hemOwn): under the knee line a two-bone chain's lower bone hangs from the knee line - such a point asks
        // the hem out (needHem, a distance at its depth), not the spoke round as one rigid bone
        if (hemOwn && y > d1 + 0.02) {
          const dsp = (toward + g) * f;
          if (dsp > needHem[k0]) { needHem[k0] = dsp; needHemY[k0] = y; }
          if (dsp > needHem[k1]) { needHem[k1] = dsp; needHemY[k1] = y; }
          return;
        }
        const q = pushNeed(toward - Math.min(shift[k0], shift[k1], mxS) / f, y, g, minD) * f;
        if (q > need[k0]) need[k0] = q;
        if (q > need[k1]) need[k1] = q;
      });
    } else shift.fill(0);
    // r9: a push on one spoke alone bends the ring sharply at that spoke; the cloth and anything lying on it (the aux
    // jacket's hips over her skirt) are tessellated differently, so a sharp bend crosses them. Spread it onto the
    // neighbours (the cloth is pushed out as a rounded bulge, not a tent)
    spreadShift(need, P.needSpread ?? 0.7, needS);
    if (!two) {
      // (r9 GLBs: one bone per spoke) the containment turn goes straight onto the spoke
      for (let k = 0; k < n; k++) {
        const a = ang[k];
        const psi = slackTurn(clothSwing(a, tl, tr), P) * (1 - (P.sideHang ?? 0.45) * Math.abs(Math.sin(a)));
        let om = clothSpread(a, pl, pr, P);
        const outward = psi * Math.cos(a) + om;
        if (needS[k] > outward) om = Math.min(om + (needS[k] - outward), (P.maxPush ?? 0.9) + Math.max(0, om));
        rig.last[k * 2] = psi; rig.last[k * 2 + 1] = om;
        _q1.setFromAxisAngle(_lat, -psi);
        _q2.setFromAxisAngle(_ax.copy(tang[k]), om);
        spokes[k].quaternion.copy(rest[k]).multiply(_q1).multiply(_q2);
        spokes[k].position.copy(restPos[k]).addScaledVector(dir[k], Math.min(shift[k], mxS));
      }
      return;
    }
    // r10: the world's down and the ground plane in the root frame of the bind pose (the spokes' own frame)
    const par = pel.parent;
    if (par) {
      _m.copy(par.matrixWorld).invert();
      _g.set(0, -1, 0).transformDirection(_m).applyQuaternion(_qi.copy(pel.quaternion).invert());   // pelvis space
      root.getWorldPosition(_root).applyMatrix4(_m).sub(pel.position).applyQuaternion(_qi).divide(pel.scale);
    } else { _g.copy(F.down); _root.copy(hinge).addScaledVector(F.down, 1); }
    toB(_g, _g);
    toB(_root.sub(hinge), _root);
    _up.copy(_g).negate();
    const gh = _root.dot(_up);
    // r11: lying (the pelvis' down far from the world's) the upper bones keep to their rest turn: with the legs straight
    // under her the rest cloth already lies over the seat, and gravity on the hip-to-knee panel pressed it into the
    // buttocks (the aux stockings showed through face down); the lower bones still fall onto the legs
    const lyingU = 1 - smoothstep01(0.5, 0.85, -_g.y);
    const gU = _g.y < 0.95 ? (P.gravUpper ?? 0.55) * (1 - (P.lyingUpperHold ?? 0.85) * lyingU) : 0;
    const gL = _g.y < 0.95 ? (P.gravLower ?? 0.85) * (1 - (P.lyingLowerHold ?? 0) * lyingU) : 0;
    // r10b: the reach containment is for a body upright over its legs (standing, walking, the throw's lunge); lying or
    // crawling (the pelvis' down far from the world's) and sitting or squatting (both thighs well forward) the cloth
    // falls onto the legs and the ground instead - the capsules hold it there; containment there stood it up in tents
    // (and squatting with the knees apart - both thighs forward AND both spread, as the die clip sinks - its turn swung
    // the hem out with the knees into a lampshade; a stride, a run or the throw's lunge never spreads both at once)
    const squat = smoothstep01(0.25, 0.45, Math.min(pl, pr)) * smoothstep01(0.25, 0.45, Math.min(tl, tr));
    rig.gL = gL; rig.tl = tl; rig.tr = tr;   // (diagnostics: tools/characters/guests review probes)
    const wC = smoothstep01(0.5, 0.85, -_g.y) * (1 - smoothstep01(0.6, 1.1, Math.min(tl, tr))) * (1 - squat);
    rig.wC = wC;
    if (wC < 1) for (let k = 0; k < n; k++) { needS[k] *= wC; shift[k] *= wC; }
    _qa.setFromUnitVectors(_dn, _g);
    // r11 (the aux stockings showing through the skirt's back panel lying face down, in die_lark's end and the crawl):
    // lying, gravity presses the panel onto the backs of the thighs, and between two spokes resting on a leg the cloth
    // is a chord that sinks ~3 mm into its curve - lying, the clearance over a leg grows to `legGapLying`
    const legGap = THREE_lerp(P.legGap ?? 0.006, P.legGapLying ?? 0.016, lyingU), clr = P.ground ?? 0.012;
    const stretch = P.ringStretch ?? 1.12, iters = P.iters ?? 6;
    // the leg capsules now (root frame): the seat between the hip joints, each leg's chain down its bone line
    for (let i = 0; i < 2; i++) { toB(_v.copy(J[i]).sub(hinge), hipB[i]); capPoints(i, th[i].quaternion, ca[i].quaternion); }
    // r12 (kneeling in die_lark: the back hem sat 1 cm inside both calves - the knee-length aux skirt's rest hem lies by
    // the knees, so the shin capsules there were thinned to clear it standing, and stayed thin with the calves lying
    // back on the ground): below the knee a segment turned from its rest direction grows back to the leg's radius,
    // fully past `unthinTo` rad (and lying, by lyingFat, as before)
    const lf = lyingU * (P.lyingFat ?? 1), ua = P.unthinFrom ?? 0.35, ub = P.unthinTo ?? 0.9, us = P.unthinShin ?? 1;
    for (let i = 0; i < 2; i++) for (let m = 0; m < NC - 1; m++) {
      let g = lf;
      if (us > 0 && m >= shinFrom) {
        _v.copy(capP[i][m + 1]).sub(capP[i][m]).normalize();
        g = Math.max(g, us * smoothstep01(ua, ub, Math.acos(Math.max(-1, Math.min(1, _v.dot(segRest[i][m]))))));
      }
      segFat[i][m] = g;
    }
    // pushAlong only kneeling (a knee on the ground, its shin lying near level): other poses keep the radial push - out
    // along every spoke the walk's and the throw's skirt ballooned 18 cm all round
    let kneel = false;
    // (and only with the body upright over its knees: lying - the crawl, the fall's end - a knee on the ground is not kneeling)
    if ((P.pushAlong || P.kneelShinGap) && lyingU < 0.5) for (let i = 0; i < 2 && !kneel; i++) {
      if (capP[i][shinFrom].dot(_up) - gh > 0.15) continue;          // the knee on (near) the ground
      for (let m = shinFrom; m < NC - 1; m++) {
        _v.copy(capP[i][m + 1]).sub(capP[i][m]);
        const L = _v.length();
        if (L > 1e-6 && Math.abs(_v.dot(_up)) / L < 0.5) { kneel = true; break; }
      }
    }
    const gnd = gh + clr;
    const levelOver = lyingU < (P.levelOverLying ?? 0.5);
    // r18 (verify-r12: crawling face down, the coat's front panels came out from under her thighs and stood beside her
    // hips as flat pale flaps): lying, the cloth of a spoke whose outward way points into the ground (the front lying
    // face down) lies between the body and the ground - pressed flat there, never pushed round the legs and the seat
    // (`groundUnder`; `underDot` how far below level the spoke must point)
    const underOK = (P.groundUnder ?? 0) > 0 && lyingU >= 0.5, uDot = -(P.underDot ?? 0.3);
    const capsules = (p, dir = null) => {          // push p out of the seat and both legs' capsules
      const under = underOK && dir !== null && dir.dot(_up) < uDot;
      let moved = under ? pushOutOfCapsuleOver(p, hipB[0], hipB[1], seatR, seatR, legGap, _up, gnd, _c, _cs2, false, true)
        : pushOutOfCapsule(p, hipB[0], hipB[1], seatR, seatR, legGap, _c);
      for (let i = 0; i < 2; i++) {
        const C = capP[i], R_ = capR[i], f = capFit.legs[i];
        // r11: lying, the leg's own capsule (not thinned to clear the standing rest cloth): pressed onto the legs the
        // cloth must clear the stockings themselves. r12: never into the ground (a calf on the ground: over its top);
        // with `pushAlong`, a point of a spoke out of a near-upright segment along that spoke (pushOutAlong)
        for (let m = 0; m < NC - 1; m++) {
          const fm = f[m] + (1 - f[m]) * segFat[i][m], ra = R_[m] * fm, rb = R_[m + 1] * fm;
          if (kneel && P.pushAlong && dir) {
            _cs2.copy(C[m + 1]).sub(C[m]);
            const L = _cs2.length();
            if (L > 1e-6 && Math.abs(_cs2.dot(_up)) / L > 0.57 && pushOutAlong(p, C[m], C[m + 1], ra, rb, legGap, dir, P.pushAlongMax ?? 0.3)) { moved = true; continue; }
          }
          let g = legGap;
          if (kneel && m >= shinFrom && P.kneelShinGap) {   // r12: a calf lying back on the ground, kneeling: the hem rides over it
            _cs2.copy(C[m + 1]).sub(C[m]);
            const L = _cs2.length();
            if (L > 1e-6 && Math.abs(_cs2.dot(_up)) / L < 0.57) g += P.kneelShinGap;
          }
          moved = pushOutOfCapsuleOver(p, C[m], C[m + 1], ra, rb, g, _up, gnd, _c, _cs2, levelOver, under) || moved;
        }
      }
      return moved;
    };
    // r10b containment as a hard rule: the knee-line point and the hem point at least req out along the spoke from their
    // rest places, turned out about the point above them (no stretch); the hem goes with a turned knee line
    // (a bone that has to swing out has its whole length again: the ring rule may have shortened it - pulled in by
    // neighbours that need less - and a short bone turned out to the same reach ends up level, a disc)
    const contain = (k) => {
      _s.copy(K[k]);
      if ((K[k].x - kneeB[k].x) * outB[k].x + (K[k].z - kneeB[k].z) * outB[k].z < reqK[k]) {
        clampLength(K[k], Pp[k], len1[k], len1[k]);
        turnOut(K[k], Pp[k], kneeB[k], outB[k], reqK[k]);
        E[k].add(_s.sub(K[k]).negate());
      }
      if ((E[k].x - hemB[k].x) * outB[k].x + (E[k].z - hemB[k].z) * outB[k].z < reqE[k]) {
        clampLength(E[k], K[k], len2[k], len2[k]);
        turnOut(E[k], K[k], hemB[k], outB[k], reqE[k]);
      }
    };
    // the spokes' turns: the legs' swing (as one-bone spokes did) plus what the containment asks; the knee line and the
    // hem then have to be out along their spoke by the pivot's shift plus that turn times their depth under the pivot
    // (enforced after the ring rule below, which would pull a lone pushed spoke back in)
    for (let k = 0; k < n; k++) {
      const a = ang[k];
      const psi = slackTurn(clothSwing(a, tl, tr), P) * (1 - (P.sideHang ?? 0.45) * Math.abs(Math.sin(a)));
      let om = clothSpread(a, pl, pr, P);
      const outward = psi * Math.cos(a) + om;
      if (needS[k] > outward) om = Math.min(om + (needS[k] - outward), (P.maxPush ?? 0.9) + Math.max(0, om));
      rig.last[k * 2] = psi; rig.last[k * 2 + 1] = om;
      const th_ = Math.sin(Math.max(0, Math.min(needS[k], psi * Math.cos(a) + om, 1.2)));
      reqK[k] = Math.min(shift[k], mxS) + th_ * dK[k];
      reqE[k] = Math.min(shift[k], mxS) + th_ * dE[k];
      if (hemOwn) {
        // r12 (verify-r7 #2: the aux skirt's hem stood out in a lampshade over the thighs in the crouch walk - the knee's
        // turn times the hem's depth put it 30 cm out): the hem hangs from the knee line (as far out as it), plus what
        // a shin point at depth y asks of the line from the knee line to the hem there; blended by `hemOwn` (0..1)
        let rE = reqK[k];
        const nh = needHem[k] * wC;
        if (nh > rE) rE += (nh - rE) * (dE[k] - dK[k]) / Math.max(0.05, needHemY[k] - d1);
        reqE[k] = THREE_lerp(reqE[k], Math.min(rE, reqE[k] + 0.05), P.hemOwn);
      }
    }
    for (let k = 0; k < n; k++) {
      const psi = rig.last[k * 2], om = rig.last[k * 2 + 1];
      _q1.setFromAxisAngle(_lat, -psi);
      _q2.setFromAxisAngle(_ax.copy(tang[k]), om);
      q1s[k].copy(_q1).multiply(_q2).premultiply(_qb.identity().slerp(_qa, gU));
      Pp[k].copy(pivB[k]).addScaledVector(outB[k], Math.min(shift[k], mxS));
      K[k].copy(dir1[k]).applyQuaternion(q1s[k]).add(Pp[k]);
      _s.copy(dir1[k]).applyQuaternion(q1s[k]).normalize();
      q2s[k].copy(q1s[k]).premultiply(_qb.identity().slerp(_qi.setFromUnitVectors(_s, _g), gL));
      E[k].copy(dir2[k]).applyQuaternion(q2s[k]).add(K[k]);
    }
    // then the cloth's own rules, a few rounds: out of the legs and the seat, off the ground, the knee line and the hem
    // no wider round than the cloth (it rides up instead of fanning out), each bone no longer than its cloth
    for (let it = 0; it < iters; it++) {
      for (let k = 0; k < n; k++) {
        capsules(K[k], outB[k]); clampAbovePlane(K[k], _up, gh, clr);
        clampLength(K[k], Pp[k], len1[k] * 0.85, len1[k]);
        // the cloth between the pivot and the knee line must clear the seat too (its middle as a lever)
        _w.copy(Pp[k]).add(K[k]).multiplyScalar(0.5); _e.copy(_w);
        if (capsules(_e, outB[k])) K[k].addScaledVector(_e.sub(_w), 2);
        capsules(E[k], outB[k]); clampAbovePlane(E[k], _up, gh, clr);
        clampLength(E[k], K[k], len2[k] * 0.55, len2[k]);
        if (hemOwn) {   // (a hanging lower bone: its middle must clear the shin too)
          _w.copy(K[k]).add(E[k]).multiplyScalar(0.5); _e.copy(_w);
          if (capsules(_e, outB[k])) E[k].addScaledVector(_e.sub(_w), 2);
        }
      }
      // r12 (kneeling in die_lark, 0.44-0.84 s: the calves lying back on the ground came out through the back hem
      // between two spokes - the spokes either side of a calf clear it, the cloth skinned between them does not):
      // points along each hem and knee-line chord clear the legs too, the correction shared by the two ends by their
      // weights there (the point moves by the whole push) - `chordPush`, the fractions sampled
      // (upright only: lying, the chords pushed off the legs flicked the coat's side panels out in points - r12b)
      if (P.chordPush && lyingU < 0.5) for (const R of [E, K]) for (let k = 0; k < n; k++) {
        const k1 = (k + 1) % n;
        for (const f of CHORD_F) {
          _w.copy(R[k]).lerp(R[k1], f); _e.copy(_w);
          if (!capsules(_e)) continue;
          _e.sub(_w);
          const w0 = 1 - f, w1 = f, ww = w0 * w0 + w1 * w1;
          R[k].addScaledVector(_e, w0 / ww); R[k1].addScaledVector(_e, w1 / ww);
        }
      }
      for (let k = 0; k < n; k++) {
        const k1 = (k + 1) % n;
        limitDistance(K[k], K[k1], ringK[k] * stretch);
        limitDistance(E[k], E[k1], ringE[k] * stretch);
      }
      for (let k = 0; k < n; k++) contain(k);
    }
    for (let k = 0; k < n; k++) {      // a last pass of the hard rules (legs, ground, containment) after the ring
      capsules(K[k], outB[k]); clampAbovePlane(K[k], _up, gh, clr); clampLength(K[k], Pp[k], len1[k] * 0.85, len1[k]);
      capsules(E[k], outB[k]); clampAbovePlane(E[k], _up, gh, clr); clampLength(E[k], K[k], len2[k] * 0.55, len2[k]);
      contain(k);
      // r18: lying, the containment (no smaller round than at rest) turned the front's knee line and hem out along
      // their spokes - into the ground, face down; the ground has the last word
      if (underOK) { clampAbovePlane(K[k], _up, gh, clr); clampAbovePlane(E[k], _up, gh, clr); }
    }
    // the bones from the points: the upper one turns its rest pivot->knee line onto pivot->K (and shortens if the cloth
    // rode up), the lower one its rest knee->hem onto K->E, about K
    for (let k = 0; k < n; k++) {
      const s1 = boneScale(dir1[k], Pp[k].distanceTo(K[k]));
      s1s[k] = s1;
      _a.copy(dir1[k]); _a.y *= s1;
      q1s[k].setFromUnitVectors(_a.normalize(), _b.copy(K[k]).sub(Pp[k]).normalize());
      const s2 = boneScale(dir2[k], K[k].distanceTo(E[k]));
      _a.copy(dir2[k]); _a.y *= s2;
      q2s[k].setFromUnitVectors(_a.normalize(), _b.copy(E[k]).sub(K[k]).normalize());
      spokes[k].quaternion.copy(rest[k]).multiply(q1s[k]);
      spokes[k].position.copy(restPos[k]).addScaledVector(dir[k], Math.min(shift[k], mxS));
      spokes[k].scale.set(1, s1, 1);
      lower[k].quaternion.copy(restB[k]).multiply(q2s[k]);
      _d1v.copy(K[k]).sub(kneeB[k]).applyQuaternion(qp);
      lower[k].position.copy(restPosB[k]).add(_d1v);
      lower[k].scale.set(1, s2, 1);
    }
    if (hasP && rig.peplumOn !== false) drivePeplum(mxS, lyingU);
  };
  // r21 (verify-r15 #1/#5/#9): the peplum bones. A jacket's peplum hangs from the waist: each bone turns between its
  // hang (the pelvis' turn undone toward the world's down by `pepHang`, nothing lying) and its skirt spoke's own turn
  // (riding the skirt, as r20's peplum did), lam of the way, about its own pivot on the jacket's cloth, and takes lam of
  // the spoke's outward shift (the thighs pushing the skirt's front out from the hip: over the cavity the jacket keeps
  // its place). lam is the least on a 1/`pepSteps` grid that keeps the jacket's check points `pepGap` outside the
  // skirt's (along the skirt's turned outward direction; never more than the rest gap asks), and at least `ride` where
  // the two lie close at rest (1 under a rest gap at the hem of `pepRideFrom`, fading to 0 at `pepRideTo`); spread round
  // the ring by `pepSpread` / `pepSpread2` (neighbours / two away). The crouch tips her pelvis 12 deg back: the front of
  // the jacket, 7 cm in front of her lower belly, then rose 3.5 cm on the pelvis - a lid; hanging, it falls back level
  const s1s = new Float64Array(n);
  const lamA = new Float64Array(n), lamS = new Float64Array(n);
  const _pq = new Quaternion(), _ph = new Quaternion(), _pga = new Quaternion(), _pn = new Vector3(), _pj = new Vector3(), _ps = new Vector3(), _psv = new Vector3();
  const _pdn = new Vector3(0, -1, 0), _pg = new Vector3();
  const _pd = new Vector3(), _qpv = new Vector3(), _qpd = new Vector3(), _qj = new Vector3(), _qd = new Quaternion(), _qdF = new Quaternion(), _qt = new Quaternion();
  const droopS = new Float64Array(n);
  const pepQ = (k, l, out) => out.copy(_ph).slerp(q1s[k], l);
  const pepOk = (k, l, mxS) => {
    const C = pepChk[k];
    if (!C.length) return true;
    pepQ(k, l, _pq);
    _pn.copy(outB[k]).applyQuaternion(q1s[k]);
    _psv.copy(outB[k]).multiplyScalar(l * Math.min(rig.shift ? rig.shift[k] : 0, mxS));
    const g0 = P.pepGap ?? 0.004;
    for (const c of C) {
      if (c.qOnly) continue;
      _ps.copy(c.S).sub(pivB[k]); _ps.y *= s1s[k]; _ps.applyQuaternion(q1s[k]).add(Pp[k]);
      _pj.copy(c.J).sub(pivPB[k]).applyQuaternion(_pq).add(pivPB[k]).add(_psv);
      // (no closer than `pepGap`, or than the rest gap allows: a pair lying 2 mm apart at rest may keep its 2 mm, less a
      // tolerance; the skirt under the hem may not come out past the hem by more than it did at rest)
      const req = c.below ? Math.min(0, c.a) - 0.002 : Math.min(g0, 0.8 * Math.max(0, c.a));
      if (_pj.sub(_ps).dot(_pn) < req) return false;
    }
    return true;
  };
  const drivePeplum = (mxS, lyingU) => {
    // the hang: the world's down in the root frame (the spokes' own frame), the turn of the rest down onto it, a share
    // of it (none lying: face down the panels lie on the skirt as they are)
    const par = pel.parent;
    if (par) {
      _m.copy(par.matrixWorld).invert();
      _pg.set(0, -1, 0).transformDirection(_m).applyQuaternion(_qi.copy(pel.quaternion).invert());
      toB(_pg, _pg).normalize();
    } else _pg.copy(_pdn);
    _pga.setFromUnitVectors(_pdn, _pg);
    // (a share of the tilt, at most `pepHangMax` rad: bending over, a fitted jacket's hem does not swing out to the vertical)
    const ang = 2 * Math.acos(Math.min(1, Math.abs(_pga.w)));
    const gh = (P.pepHang ?? 0) * (1 - lyingU) * (ang > 1e-6 ? Math.min(1, (P.pepHangMax ?? 0.44) / ang) : 1);
    _ph.identity().slerp(_pga, gh);
    const steps = P.pepSteps ?? 16, a0 = P.pepRideFrom ?? 0.015, a1 = P.pepRideTo ?? 0.04;
    for (let k = 0; k < n; k++) {
      let l = 1;
      for (let i = 0; i <= steps; i++) { if (pepOk(k, i / steps, mxS)) { l = i / steps; break; } }
      lamA[k] = Math.max(l, 1 - smoothstep01(a0, a1, pepGapHem[k]));
    }
    const s1_ = P.pepSpread ?? 0.75, s2_ = P.pepSpread2 ?? 0.5;
    for (let k = 0; k < n; k++) {
      const km = (k + n - 1) % n, kp = (k + 1) % n, km2 = (k + n - 2) % n, kp2 = (k + 2) % n;
      let l = Math.max(lamA[k], s1_ * Math.max(lamA[km], lamA[kp]), s2_ * Math.max(lamA[km2], lamA[kp2]));
      // (the spread may only add: a larger share still clears - checked, and raised on the grid if it does not)
      for (let i = Math.ceil(l * steps); i <= steps && !pepOk(k, l, mxS); i++) l = Math.max(l, i / steps);
      lamS[k] = Math.min(1, l);
    }
    for (let k = 0; k < n; k++) {
      pepQ(k, lamS[k], _pq);
      pep[k].quaternion.copy(restP[k]).multiply(_pq);
      pep[k].position.copy(restPosP[k]).addScaledVector(dir[k], lamS[k] * Math.min(rig.shift ? rig.shift[k] : 0, mxS));
      if (!hasQ) continue;
      // r22: the hem band droops off the plate: the turn from the plate's down onto the world's down, `pepDroop` of it
      // (at most `pepDroopMax` rad, none lying), the most of that on a 1/`pepDroopSteps` grid that keeps the hem band's
      // check points clear of the skirt as the plate's own are (pepOk); about the hem bone's pivot, carried by the plate
      _psv.copy(outB[k]).multiplyScalar(lamS[k] * Math.min(rig.shift ? rig.shift[k] : 0, mxS));
      _qpv.copy(pivQB[k]).sub(pivPB[k]).applyQuaternion(_pq).add(pivPB[k]).add(_psv);
      _pd.copy(_pdn).applyQuaternion(_pq);
      _qdF.setFromUnitVectors(_pd, _pg);
      const ang = 2 * Math.acos(Math.min(1, Math.abs(_qdF.w)));
      const f0 = ang > 1e-6 ? (P.pepDroop ?? 0) * (1 - lyingU) * Math.min(1, (P.pepDroopMax ?? 0.75) / ang) : 0;
      const qs = P.pepDroopSteps ?? 8;
      let f = 0;
      if (f0 > 0) for (let i = qs; i >= 1; i--) { if (qOk(k, f0 * i / qs, mxS)) { f = f0 * i / qs; break; } }
      droopS[k] = f;
      _qd.identity().slerp(_qdF, f);
      pq[k].quaternion.copy(restQ[k]).multiply(_qt.copy(_qd).multiply(_pq));
      _qpd.copy(_qpv).sub(pivQB[k]).applyQuaternion(qp);
      pq[k].position.copy(restPosQ[k]).add(_qpd);
    }
  };
  // (r22: the hem band's check points - the plate's turn `_pq` and shift `_psv`, the hem pivot `_qpv` and the full droop
  // turn `_qdF` as drivePeplum left them - with a share f of the droop: clear of the skirt as pepOk asks)
  const qOk = (k, f, mxS) => {
    const C = pepChk[k];
    _qd.identity().slerp(_qdF, f);
    _pn.copy(outB[k]).applyQuaternion(q1s[k]);
    const g0 = P.pepGap ?? 0.004;
    for (const c of C) {
      if (!(c.sq > 0)) continue;
      _ps.copy(c.S).sub(pivB[k]); _ps.y *= s1s[k]; _ps.applyQuaternion(q1s[k]).add(Pp[k]);
      _pj.copy(c.J).sub(pivPB[k]).applyQuaternion(_pq).add(pivPB[k]).add(_psv);
      _qj.copy(_pj).sub(_qpv).applyQuaternion(_qd).add(_qpv);
      _pj.lerp(_qj, c.sq);
      const req = c.below ? Math.min(0, c.a) - 0.002 : Math.min(g0, 0.8 * Math.max(0, c.a));
      if (_pj.sub(_ps).dot(_pn) < req) return false;
    }
    return true;
  };
  if (hasP) rig.peplum = { bones: pep, lam: lamS, lamRaw: lamA, chk: pepChk, gapHem: pepGapHem, pivB: pivPB, hem: hasQ ? pq : null, droop: droopS, pivQB };   // (tools, tests)
  const base = pel.updateMatrix;
  pel.updateMatrix = function updateMatrixSkirt() { rig.drive(); return base.call(this); };
  h.skirtRig = rig;
  return rig;
}
