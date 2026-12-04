/**
 * LIGHTS OUT guests: the skirt rig's pure parts (src/art/characters/guests/skirt-rig.js). A closed skirt is pushed by the
 * legs - its front by the more forward thigh, its back by the more backward one, its sides by the leg beside them (verify-r3:
 * linear blend skinning left the trailing leg through the front of Lark's coat).
 */
import { test, assert } from './lib.mjs';
import { clothSwing, slackTurn, SKIRT_RIG, smoothstep01, turnOut } from '../../src/art/characters/guests/skirt-rig.js';

const near = (a, b, e = 1e-9) => Math.abs(a - b) < e;

test('skirt rig: the front follows the more forward thigh, the back the more backward one', () => {
  const tl = 0.6, tr = -0.4;                                  // left leg forward, right leg back
  assert(near(clothSwing(0, tl, tr), Math.max(tl, tr)), 'front = max');
  assert(near(clothSwing(Math.PI, tl, tr), Math.min(tl, tr)), 'back = min');
  assert(near(clothSwing(Math.PI / 2, tl, tr), tl), 'her left side = left leg');
  assert(near(clothSwing(-Math.PI / 2, tl, tr), tr), 'her right side = right leg');
});

test('skirt rig: the swing is continuous round the body and periodic', () => {
  const tl = 0.3, tr = -0.5;
  let prev = clothSwing(0, tl, tr), worst = 0;
  for (let k = 1; k <= 720; k++) {
    const a = (k / 720) * 2 * Math.PI, v = clothSwing(a, tl, tr);
    worst = Math.max(worst, Math.abs(v - prev)); prev = v;
  }
  assert(worst < 0.02, `no jumps between neighbouring spokes (worst step ${worst})`);
  assert(near(clothSwing(0.3, tl, tr), clothSwing(0.3 + 2 * Math.PI, tl, tr)), 'periodic');
});

test('skirt rig: slack - small leg swings leave the cloth, larger ones push it, never past maxTurn', () => {
  assert(near(slackTurn(0), 0), 'rest');
  assert(Math.abs(slackTurn(SKIRT_RIG.slack * 0.5)) < 1e-6, 'inside the slack the cloth does not move');
  assert(slackTurn(SKIRT_RIG.slack + 0.3) > 0, 'a forward swing past the slack pushes it forward');
  assert(slackTurn(-(SKIRT_RIG.slack + 0.3)) < 0, 'and a backward one backward');
  assert(Math.abs(slackTurn(10)) <= SKIRT_RIG.maxTurn + 1e-9, 'clamped');
});

// r9 (verify-r4): the containment push, the shallow-point shift and the spread are pure - pin their laws
import { pushNeed, shiftNeed, spreadShift } from '../../src/art/characters/guests/skirt-rig.js';

test('skirt rig r9: a deep leg point turns the spoke by (toward + gap) / depth, a shallow one does not', () => {
  assert.ok(near(pushNeed(0.02, 0.2, 0.004), 0.12));
  assert.equal(pushNeed(-0.05, 0.2, 0.004), 0);                 // room to spare
  assert.equal(pushNeed(0.05, 0.08, 0.004, 0.12), 0);           // near the hinge line: turning cannot clear it
});

test('skirt rig r9: a leg point near the hinge line moves the spoke out instead (shift), a deep one does not', () => {
  assert.ok(near(shiftNeed(0.03, 0.05, 0.004), 0.034));
  assert.ok(near(shiftNeed(0.03, -0.02, 0.004), 0.034));        // a little above the line (the thigh raised in a lunge)
  assert.equal(shiftNeed(0.03, 0.2, 0.004), 0);
  assert.equal(shiftNeed(0.03, -0.08, 0.004), 0);
  assert.equal(shiftNeed(-0.02, 0.05, 0.004), 0);
});

test('skirt rig r9: a push on one spoke spreads onto its neighbours (a rounded bulge, not a tent), never lowers one', () => {
  const s = spreadShift(Float64Array.from([0, 0, 0.05, 0, 0, 0, 0, 0, 0, 0, 0, 0.01]), 0.6);
  assert.ok(near(s[2], 0.05) && near(s[1], 0.03) && near(s[3], 0.03));
  assert.ok(near(s[0], 0.006) && near(s[11], 0.01) && s[6] === 0);
});

// r10 (verify-r5 #6/#23: rigid discs and cones in crouch_walk, crawl and die): two bones per spoke solved as points -
// out of the leg capsules, off the ground, the hem ring no wider than the cloth, each bone no longer than its cloth
import { pushOutOfCapsule, clampAbovePlane, limitDistance, clampLength, boneScale } from '../../src/art/characters/guests/skirt-rig.js';
import { Vector3 } from 'three';

test('skirt rig r10: a point inside a leg capsule is pushed out to radius + gap along the shortest way, one outside stays', () => {
  const a = new Vector3(0, 0, 0), b = new Vector3(0, -0.4, 0);          // a thigh, 7.5 cm at the hip, 5.5 at the knee
  const p = new Vector3(0.05, -0.2, 0);                                  // 5 cm off the axis half way down (r there 6.5)
  assert.ok(pushOutOfCapsule(p, a, b, 0.075, 0.055, 0.006));
  assert.ok(near(p.x, 0.065 + 0.006, 1e-9) && near(p.y, -0.2, 1e-9) && near(p.z, 0, 1e-12), 'straight out, same height');
  const q = new Vector3(0.2, -0.2, 0);
  assert.ok(!pushOutOfCapsule(q, a, b, 0.075, 0.055, 0.006) && near(q.x, 0.2), 'outside: untouched');
  const e = new Vector3(0, -0.45, 0.03);                                 // past the knee end: out of the end cap
  pushOutOfCapsule(e, a, b, 0.075, 0.055, 0.006);
  assert.ok(near(e.distanceTo(b), 0.061, 1e-9));
});

test('skirt rig r10: the ground keeps a point `clear` over it; a ring pair never further apart than the cloth', () => {
  const up = new Vector3(0, 1, 0);
  const p = new Vector3(0.1, -0.05, 0.2);
  assert.ok(clampAbovePlane(p, up, 0, 0.012) && near(p.y, 0.012, 1e-12) && near(p.x, 0.1) && near(p.z, 0.2));
  assert.ok(!clampAbovePlane(p, up, 0, 0.012));
  const a = new Vector3(0, 0, 0), b = new Vector3(0.3, 0, 0);
  assert.ok(limitDistance(a, b, 0.2));
  assert.ok(near(a.distanceTo(b), 0.2, 1e-9) && near(a.x, 0.05, 1e-9) && near(b.x, 0.25, 1e-9), 'both give half');
  const c = new Vector3(0, 0, 0), d = new Vector3(0.3, 0, 0);
  limitDistance(c, d, 0.2, 0, 1);
  assert.ok(near(c.x, 0) && near(d.x, 0.2, 1e-9), 'a pinned end stays');
});

test('skirt rig r10: a bone never stretches past its cloth, rides up at most to its floor; the scale that shortens it', () => {
  const c = new Vector3(0, 0, 0);
  const p = new Vector3(0, -0.5, 0);
  assert.ok(clampLength(p, c, 0.1, 0.3) && near(p.y, -0.3, 1e-9));
  const q = new Vector3(0, -0.05, 0);
  assert.ok(clampLength(q, c, 0.1, 0.3) && near(q.y, -0.1, 1e-9));
  const v = new Vector3(0.03, -0.2, 0.0);                               // rest: 20 cm down, 3 cm out (the flare)
  assert.ok(near(boneScale(v, v.length()), 1, 1e-9), 'full length: no scale');
  const s = boneScale(v, 0.15);
  assert.ok(near(Math.hypot(0.03, -0.2 * s), 0.15, 1e-9) && s < 1, 'shortened along its own axis');
  assert.equal(boneScale(v, 0.01), 0.4, 'never under the floor');
});

test('skirt rig r10b: smoothstep01 is 0 below a, 1 above b, monotone and symmetric between', () => {
  assert.equal(smoothstep01(0.25, 0.45, 0.1), 0);
  assert.equal(smoothstep01(0.25, 0.45, 0.9), 1);
  assert.ok(near(smoothstep01(0.25, 0.45, 0.35), 0.5, 1e-12), 'half way');
  let prev = -1;
  for (let x = 0.2; x <= 0.5; x += 0.005) { const v = smoothstep01(0.25, 0.45, x); assert.ok(v >= prev - 1e-12); prev = v; }
  assert.ok(near(smoothstep01(0.25, 0.45, 0.3) + smoothstep01(0.25, 0.45, 0.4), 1, 1e-12), 'point-symmetric about the middle');
});

test('skirt rig r10b: turnOut turns a point out about its pivot, keeping its distance, until it is req out from rest', () => {
  const c = new Vector3(0, 0, 0), rest = new Vector3(0, -0.2, 0), o = new Vector3(1, 0, 0);
  const x = rest.clone();
  assert.ok(turnOut(x, c, rest, o, 0.1), 'moved');
  assert.ok(near(x.distanceTo(c), 0.2, 1e-9), 'bone length kept (no stretch: the r10 disc skirts came from shortened bones)');
  assert.ok(near((x.x - rest.x) * o.x, 0.1, 1e-9), 'exactly req out');
  assert.ok(x.y < 0, 'still hangs below the pivot');
  const y = rest.clone();
  assert.ok(turnOut(y, c, rest, o, 0.5), 'a req past its length');
  assert.ok(near(y.x, 0.2, 1e-9) && near(y.y, 0, 1e-9), 'turns at most level (a cloth does not fold up over its pivot)');
  const z = new Vector3(0.15, -0.13, 0);
  assert.ok(!turnOut(z, c, rest, o, 0.1), 'already out far enough: left alone');
  assert.ok(near(z.x, 0.15) && near(z.y, -0.13));
});

// r18 (verify-r12: crawling face down, Lark's coat front stood beside her hips as flat flaps): cloth on the ground side of
// a leg lying on the ground stays pressed under it (`under`); without it the point went over the top of the leg
import { pushOutOfCapsuleOver } from '../../src/art/characters/guests/skirt-rig.js';

test('skirt rig r18: lying, a point under a leg on the ground stays under it on the ground; over the top without `under`', () => {
  const up = new Vector3(0, 1, 0), h = 0.012;
  const a = new Vector3(0.1, 0.08, 0), b = new Vector3(0.1, 0.06, -0.4);         // a thigh lying near level, 6-8 cm up
  const p0 = new Vector3(0.12, 0.005, -0.2);                                       // under it, just into the ground
  const p = p0.clone();
  assert.ok(pushOutOfCapsuleOver(p, a, b, 0.075, 0.055, 0.016, up, h, undefined, undefined, false, true), 'moved (lifted)');
  assert.ok(near(p.y, h, 1e-9) && near(p.x, p0.x, 1e-12) && near(p.z, p0.z, 1e-12), 'straight up onto the ground, no further');
  const q = new Vector3(0.12, 0.03, -0.2);                                         // under it, above the ground: left alone
  assert.ok(!pushOutOfCapsuleOver(q, a, b, 0.075, 0.055, 0.016, up, h, undefined, undefined, false, true));
  assert.ok(near(q.x, 0.12) && near(q.y, 0.03) && near(q.z, -0.2));
  const r = p0.clone();                                                            // negative control: the r12 rule
  assert.ok(pushOutOfCapsuleOver(r, a, b, 0.075, 0.055, 0.016, up, h, undefined, undefined, false, false));
  assert.ok(r.y > 0.12, 'without `under` it goes over the top of the leg (the r17 flaps)');
  const s = new Vector3(0.1 + 0.07, 0.07, -0.2);                                   // beside the leg: radial way out is above ground
  pushOutOfCapsuleOver(s, a, b, 0.075, 0.055, 0.016, up, h, undefined, undefined, false, true);
  assert.ok(s.x > 0.1 + 0.07 && near(s.z, -0.2, 0.02), 'still pushed straight out sideways (the side panels clear the legs)');
});
