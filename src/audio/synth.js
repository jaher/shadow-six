/**
 * Procedural placeholder sounds (pure JS → Float32Array mono PCM). Used until the recorded CC0 SFX /
 * TTS voices from the R&D workflow are dropped into assets/audio (see manifest.js). No WebAudio needed,
 * so recipes are unit-testable; audio/engine.js copies them into AudioBuffers once and caches them.
 * @module audio/synth
 */

const TAU = Math.PI * 2;

/** Small deterministic RNG (xorshift32) so every render of a recipe is identical. */
function rng(seed) {
  let s = (seed >>> 0) || 0x9e3779b9;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) / 4294967296) * 2 - 1; };
}
function hash(str) { let h = 2166136261; for (const c of str) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; }

/**
 * Render `dur` seconds by calling f(t, i, noise) per sample; a one-pole low-pass with cutoff `lp` Hz
 * (or a function of t) is applied when given (`poles: 2` = two in series, −12 dB/oct).
 */
function render(sr, dur, f, opts = {}) {
  if (deferRender) return { deferred: true, sr, dur, f, opts }; // (synthJob: the same render, run in slices)
  const { seed = 1, lp = 0, hp = 0, poles = 1 } = opts;
  const n = Math.max(1, Math.round(sr * dur));
  const out = new Float32Array(n);
  const rnd = rng(seed);
  let y = 0, y2 = 0, h = 0, px = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    let x = f(t, i, rnd);
    if (lp) {
      const a = 1 - Math.exp(-TAU * (typeof lp === 'function' ? lp(t) : lp) / sr);
      y += a * (x - y); x = y;
      if (poles > 1) { y2 += a * (x - y2); x = y2; }
    }
    if (hp) { const a = Math.exp(-TAU * hp / sr); h = a * (h + x - px); px = x; x = h; }
    out[i] = x;
  }
  return normalize(out);
}
/** While set, render() hands back its arguments instead of rendering (synthJob). */
let deferRender = false;

/** render() as a sliced job: the same samples in the same order (yields every `slice` samples), the same buffer. */
function* renderG(sr, dur, f, { seed = 1, lp = 0, hp = 0, poles = 1 } = {}, slice = 2048) {
  const n = Math.max(1, Math.round(sr * dur));
  const out = new Float32Array(n);
  const rnd = rng(seed);
  let y = 0, y2 = 0, h = 0, px = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    let x = f(t, i, rnd);
    if (lp) {
      const a = 1 - Math.exp(-TAU * (typeof lp === 'function' ? lp(t) : lp) / sr);
      y += a * (x - y); x = y;
      if (poles > 1) { y2 += a * (x - y2); x = y2; }
    }
    if (hp) { const a = Math.exp(-TAU * hp / sr); h = a * (h + x - px); px = x; x = h; }
    out[i] = x;
    if (i % slice === slice - 1) yield;
  }
  return normalize(out);
}
function normalize(buf, peak = 0.9) {
  let m = 0;
  for (const v of buf) m = Math.max(m, Math.abs(v));
  if (m > 0) for (let i = 0; i < buf.length; i++) buf[i] *= peak / m;
  return buf;
}
const dec = (t, k) => Math.exp(-t * k); // exponential decay envelope
const att = (t, a) => Math.min(1, t / a); // linear attack
const loopFade = (t, dur) => Math.min(1, t / 0.05, (dur - t) / 0.05); // click-free loop seams
/** Gust envelope: raised-cosine rise over 0.8 s, raised-cosine fall over 1.6 s. */
const gustEnv = (t) => (t < 0.8 ? 0.5 - 0.5 * Math.cos(Math.PI * t / 0.8) : 0.5 + 0.5 * Math.cos(Math.PI * Math.min(1, (t - 0.8) / 1.6)));

// A compressed spring sounds quite different from loose iron. The first
// and final blows are separate takes because a sideways stride lands later.
function ironFoley(sr, seed, motion) {
  const pan = motion === 'pan', snap = motion === 'snap', lift = motion === 'lift';
  const open = motion === 'open';
  const impact = pan ? .029 : lift ? .063 : .021;
  let low = 0, mid = 0, scrape = 0;

  // Short, inharmonic resonances excited by the actual scrape / impact.
  // A clamped jaw is heavily damped. The loose chain rings more freely.
  const steel = (hz, decay, gain) => {
    const r = dec(1/sr, decay), a = 2*r*Math.cos(TAU*hz/sr), b = r*r;
    const g = gain*Math.sqrt(1-b);
    let y = 0, z = 0, last = 0;
    return x => {
      const next = a*y - b*z + x - last;
      z = y; y = next; last = x;
      return next*g;
    };
  };
  const bar = steel(368, 133, .75), spring = steel(926, 89, .79);
  const hinge = steel(1740, 106, .71), link = steel(2776, 125, .87);
  const teeth = steel(3283, 79, .76), rim = steel(4834, 108, .62);
  const pulse = (u, loss) => u <= 0 || u > .15 ? 0 : att(u, .0008)*dec(u, loss);
  return render(sr, snap || open ? .23 : pan ? .33 : .41, (t, i, noise) => {
    const a = t, b = t-impact, n = noise();
    low += .051*(n-low);
    mid += .36*(n-mid);
    scrape += .009*(Math.abs(mid)-scrape);
    const press = a < 0 || a > .22 ? 0 : att(a, .025)*att(.22-a, .038)
      * dec(a, 11)*(1.89*low + .11*mid)*(.29+1.97*scrape);
    const check = .62*pulse(b, 169) + .27*pulse(b-.007, 133);
    const flex = pan && t > .047 && t < .18 ? att(t-.047, .027)*att(.18-t, .028)
      * (.043 + .025*Math.sin(TAU*(19+t*61)*t)) : 0;
    let steelIn;
    if (pan) {
      steelIn = check + flex + .083*pulse(t-.067,89) + .057*pulse(t-.122,108);
    } else if (snap) {
      steelIn = .74*pulse(t,187) + .33*pulse(t-.015,182) + .97*pulse(t-.035,137)
        + .47*pulse(t-.046,186) + .20*pulse(t-.062,172) + .065*pulse(t-.091,139);
    } else if (open) {
      steelIn = .16*pulse(t,78) + .44*pulse(t-.032,109) + .12*pulse(t-.054,90);
    } else if (lift) {
      steelIn = .46*check + .16*pulse(t-.119,134) + .31*pulse(t-.17,181)
        + .50*pulse(t-.194,129) + .24*pulse(t-.238,158) + .11*pulse(t-.282,154);
    } else {
      steelIn = .88*check + .28*pulse(t-.103,143) + .17*pulse(t-.147,179);
    }
    const x = steelIn*(.79*n+.52*mid);
    const loose = lift || snap;
    const steelOut = bar(x) + spring(x) + (loose ? 1.07 : .43)
      * (hinge(x) + link(x) + teeth(x) + rim(x));
    return (snap || open ? 0 : lift ? .48 : .60)*press + .92*x + .46*steelOut;
  }, {seed, lp: 7600, hp: 64});
}

// Quiet local friction under the iron. A shank skips on stone, tears
// through crust, or leaves a darker trail in loose soil.
function ironDrag(sr, seed, surface) {
  let low = 0, mid = 0, envelope = 0;
  const snow = surface === 'snow', stone = surface === 'stone';
  const len = snow ? .227 : stone ? .218 : .173;
  return render(sr, len, (u, i, noise) => {
    if (u <= 0) return 0;
    const n = noise();
    low += .072 * (n - low);
    mid += .42 * (n - mid);
    envelope += .015 * (Math.abs(low) - envelope);
    const chip = (start, loss) => u < start ? 0 : att(u-start, .002)*dec(u-start, loss);
    const body = att(u, .012) * att(len-u, .042);
    if (snow) return body * (1.38*low + .57*mid + .19*n)
      * (.05 + .48*chip(.012, 62) + .34*chip(.073, 106) + .77*chip(.129, 87) + .79*chip(.169,108));
    if (stone) return body * (.52*mid + .40*(n-mid) + .15*Math.sin(TAU*(2330-1820*u)*u))
      * (.077 + .64*chip(.014, 46) + .89*chip(.071, 55) + .74*chip(.151, 69));
    return body * dec(u, 6) * (.87*low + .78*mid + .107*n) * (.1 + envelope);
  }, {seed, lp: stone ? 6600 : snow ? 3600 : 1650, hp: stone ? 580 : snow ? 337 : 90});
}

/** Recipe name → (sr, seed) => Float32Array. */
const RECIPES = {
  iron_grit: (sr, s) => ironDrag(sr, s, 'grit'),
  iron_stone: (sr, s) => ironDrag(sr, s, 'stone'),
  iron_snow: (sr, s) => ironDrag(sr, s, 'snow'),
  iron_pan: (sr,s)=>ironFoley(sr,s,'pan'),
  iron_snap: (sr,s)=>ironFoley(sr,s,'snap'),
  iron_open: (sr,s)=>ironFoley(sr,s,'open'),
  iron_seat: (sr,s)=>ironFoley(sr,s,'seat'),
  iron_lift: (sr,s)=>ironFoley(sr,s,'lift'),
  step: (sr, s) => render(sr, 0.12, (t, i, r) => r() * dec(t, 45), { seed: s, lp: 1800 }),
  rustle: (sr, s) => render(sr, 0.35, (t, i, r) => r() * Math.sin(Math.PI * t / 0.35) * (0.6 + 0.4 * Math.sin(t * 90)), { seed: s, lp: 4000, hp: 600 }),
  scrape: (sr, s) => render(sr, 0.45, (t, i, r) => r() * Math.sin(Math.PI * t / 0.45), { seed: s, lp: 2500, hp: 300 }),
  dig: (sr, s) => render(sr, 0.3, (t, i, r) => r() * dec(t, 12), { seed: s, lp: 1200 }),
  // bodies-design §C.7: lub-dub (1.0 s loop; played faster under the hurry mark)
  heartbeat: (sr, s) => render(sr, 1.0, (t) => { const b = (u) => (u > 0 ? Math.sin(TAU * 52 * u) * dec(u, 22) : 0); return b(t) + 0.7 * b(t - 0.28); }, { seed: s, lp: 260 }),
  thud: (sr, s) => render(sr, 0.35, (t, i, r) => (Math.sin(TAU * 70 * t) + 0.3 * r()) * dec(t, 14), { seed: s, lp: 600 }),
  grunt: (sr, s) => render(sr, 0.3, (t) => Math.sign(Math.sin(TAU * (110 - 40 * t) * t)) * att(t, 0.03) * dec(t, 8), { seed: s, lp: 900 }),
  splash: (sr, s) => render(sr, 0.7, (t, i, r) => r() * att(t, 0.01) * dec(t, 6), { seed: s, lp: (t) => 6000 - 5000 * Math.min(1, t) }),
  splash_small: (sr, s) => render(sr, 0.25, (t, i, r) => r() * dec(t, 18), { seed: s, lp: 3000, hp: 400 }),
  bubbles: (sr, s) => render(sr, 1.0, (t) => Math.sin(TAU * (300 + 400 * ((t * 7) % 1)) * t) * (0.5 + 0.5 * Math.sin(TAU * 7 * t)) * loopFade(t, 1)),
  hiss: (sr, s) => render(sr, 0.6, (t, i, r) => r() * att(t, 0.02) * dec(t, 3), { seed: s, hp: 3000 }),
  // the raft's CO2 inflation: the cord's click, then the gas rushing in — a loud, bright hiss that darkens and thins as
  // the chambers fill and the pressure evens out, stopping with the last chamber (2.2 s)
  hiss_fill: (sr, s) => render(sr, 2.2, (t, i, r) => (t < 0.02 ? Math.sin(TAU * 1900 * t) * 0.8 : 0)
    + r() * att(t, 0.03) * (0.55 + 0.45 * dec(t, 1.2)) * Math.min(1, (2.2 - t) / 0.25) * (1 + 0.12 * Math.sin(TAU * 7 * t)),
  { seed: s, lp: (t) => 9000 - 3800 * Math.min(1, t / 2), hp: 1200 }),
  // the valve opened: air venting from the tubes, strong at first, falling off with a rubbery flutter as they sag (1.3 s)
  hiss_vent: (sr, s) => render(sr, 1.3, (t, i, r) => r() * att(t, 0.05) * dec(t, 1.6) * (0.75 + 0.25 * Math.sin(TAU * (31 - 12 * t) * t)) * Math.min(1, (1.3 - t) / 0.2),
    { seed: s, lp: (t) => 6500 - 3500 * Math.min(1, t / 1.3), hp: 700 }),
  stab: (sr, s) => render(sr, 0.15, (t, i, r) => (r() * 0.5 + Math.sin(TAU * 180 * t)) * dec(t, 30), { seed: s, lp: 2000 }),
  shot: (sr, s) => render(sr, 0.4, (t, i, r) => r() * (t < 0.004 ? 1 : dec(t, 16)), { seed: s, lp: (t) => 9000 * dec(t, 10) + 500 }),
  shot_big: (sr, s) => render(sr, 1.0, (t, i, r) => r() * (t < 0.006 ? 1 : dec(t, 6)) + (t > 0.15 ? 0.25 * r() * dec(t - 0.15, 5) : 0), { seed: s, lp: (t) => 8000 * dec(t, 6) + 300 }),
  click: (sr, s) => render(sr, 0.05, (t, i, r) => (r() + Math.sin(TAU * 2400 * t)) * dec(t, 120), { seed: s }),
  snap: (sr, s) => render(sr, 0.2, (t, i, r) => (r() + Math.sin(TAU * 900 * t)) * dec(t, 40), { seed: s }),
  burst: (sr, s) => render(sr, 0.6, (t, i, r) => r() * dec(t % 0.085, 40), { seed: s, lp: 5000 }),
  whoosh: (sr, s) => render(sr, 0.4, (t, i, r) => r() * Math.sin(Math.PI * t / 0.4), { seed: s, lp: (t) => 800 + 3000 * t }),
  knock: (sr, s) => render(sr, 0.15, (t, i, r) => (Math.sin(TAU * 420 * t) + 0.3 * r()) * dec(t, 35), { seed: s }),
  impact: (sr, s) => render(sr, 0.12, (t, i, r) => r() * dec(t, 50), { seed: s, lp: 3500 }),
  boom: (sr, s) => render(sr, 1.6, (t, i, r) => r() * att(t, 0.005) * dec(t, 3.2), { seed: s, lp: (t) => 2500 * dec(t, 3) + 120 }),
  boom_big: (sr, s) => render(sr, 3.0, (t, i, r) => (r() + 0.6 * Math.sin(TAU * 40 * t)) * att(t, 0.01) * dec(t, 1.4), { seed: s, lp: (t) => 1800 * dec(t, 2) + 80 }),
  tick: (sr) => render(sr, 0.04, (t) => Math.sin(TAU * 3200 * t) * dec(t, 150)),
  // menu foley (docs/menus-art-direction.md §1.8): metal, typewriter and paper, all procedural placeholders
  safety: (sr, s) => render(sr, 0.03, (t, i, r) => (0.6 * r() + Math.sin(TAU * 4200 * t) + 0.5 * Math.sin(TAU * 6100 * t)) * dec(t, 220), { seed: s, hp: 1500 }),
  bolt: (sr, s) => render(sr, 0.16, (t, i, r) => (t < 0.05 ? (0.8 * r() + Math.sin(TAU * 1800 * t)) * dec(t, 90) : 0) + (t > 0.07 ? (r() + Math.sin(TAU * 1250 * t) + 0.6 * Math.sin(TAU * 2900 * t)) * dec(t - 0.07, 70) : 0), { seed: s, hp: 250 }),
  bakelite: (sr, s) => render(sr, 0.06, (t, i, r) => (r() * 0.7 + Math.sin(TAU * 1500 * t)) * dec(t, 110), { seed: s, lp: 5000, hp: 400 }),
  detent: (sr, s) => render(sr, 0.02, (t, i, r) => (r() * 0.4 + Math.sin(TAU * 2600 * t)) * dec(t, 300), { seed: s, hp: 900 }),
  typestrike: (sr, s) => render(sr, 0.09, (t, i, r) => (r() * dec(t, 160) + 0.7 * Math.sin(TAU * 820 * t) * dec(t, 60) + 0.35 * Math.sin(TAU * 2300 * t) * dec(t, 120)), { seed: s, hp: 180 }),
  typeback: (sr, s) => render(sr, 0.04, (t, i, r) => (r() * 0.5 + Math.sin(TAU * 1900 * t)) * dec(t, 180), { seed: s, hp: 600 }),
  bell: (sr) => render(sr, 1.1, (t) => (Math.sin(TAU * 2093 * t) + 0.45 * Math.sin(TAU * 5270 * t) * dec(t, 6) + 0.25 * Math.sin(TAU * 4186 * t)) * att(t, 0.002) * dec(t, 3.2)),
  paper: (sr, s) => render(sr, 0.42, (t, i, r) => r() * Math.sin(Math.PI * Math.min(1, t / 0.42)) ** 0.6 * (0.45 + 0.55 * Math.abs(Math.sin(t * 37 + Math.sin(t * 91)))), { seed: s, lp: 6500, hp: 900 }),
  clink: (sr) => render(sr, 0.7, (t) => (Math.sin(TAU * 2637 * t) + 0.6 * Math.sin(TAU * 3951 * t) * dec(t, 9) + 0.4 * Math.sin(TAU * 6011 * t) * dec(t, 14) + (t > 0.11 ? 0.45 * Math.sin(TAU * 2637 * t) * dec(t - 0.11, 16) : 0)) * att(t, 0.001) * dec(t, 5)),
  wooddeny: (sr, s) => render(sr, 0.12, (t, i, r) => (Math.sin(TAU * 180 * t) + 0.25 * r()) * dec(t, 38), { seed: s, lp: 1200 }),
  telegraph: (sr) => render(sr, 0.13, (t) => Math.sign(Math.sin(TAU * 620 * t)) * 0.5 * Math.min(1, t / 0.004, (0.13 - t) / 0.004), { lp: 2400 }),
  projector: (sr, s) => render(sr, 2.0, (t, i, r) => (0.5 * r() * (0.5 + 0.5 * Math.sign(Math.sin(TAU * 24 * t))) + 0.25 * Math.sin(TAU * 96 * t)) * loopFade(t, 2), { seed: s, lp: 2200, hp: 120 }),
  chain: (sr, s) => render(sr, 0.22, (t, i, r) => [0, 0.05, 0.09, 0.14].reduce((a, k) => a + (t > k ? (r() * 0.5 + Math.sin(TAU * 3100 * t)) * dec(t - k, 90) : 0), 0), { seed: s, hp: 800 }),
  crackle: (sr, s) => render(sr, 2.0, (t, i, r) => (r() > 0.995 ? 1 : 0.08 * r()) * loopFade(t, 2), { seed: s, lp: 3000 }),
  noise_loop: (sr, s) => render(sr, 4.0, (t, i, r) => r() * (0.7 + 0.3 * Math.sin(TAU * 0.5 * t)) * loopFade(t, 4), { seed: s, lp: 700 }),
  // step 4w: a gust front passing the listener — a soft breath of air (rises 0.8 s, dies away 1.6 s; dark: the cutoff only
  // opens 200 → 650 Hz, 12 dB/oct; the old 3.2 s swell opening to 1.6 kHz was a ghostly whoosh) — and the halyard
  // snap-hook clanking against a steel flagpole when a gust fills the flag
  gust: (sr, s) => render(sr, 2.4, (t, i, r) => r() * gustEnv(t), { seed: s, lp: (t) => 200 + 450 * gustEnv(t), hp: 70, poles: 2 }),
  halyard: (sr, s) => render(sr, 0.7, (t, i, r) => [0, 0.14, 0.33].reduce((a, k, j) => a + (t > k ? (Math.sin(TAU * (1850 + 260 * j) * t) + 0.55 * Math.sin(TAU * 2790 * t) + 0.3 * Math.sin(TAU * 4130 * t) + 0.25 * r()) * dec(t - k, 26 + 6 * j) * (1 - 0.3 * j) : 0), 0), { seed: s, hp: 500 }),
  noise_swell: (sr, s) => render(sr, 5.0, (t, i, r) => r() * Math.sin(Math.PI * t / 5), { seed: s, lp: 1200 }),
  beep: (sr) => render(sr, 0.12, (t) => Math.sin(TAU * 1500 * t) * Math.min(1, (0.12 - t) / 0.01)),
  hum: (sr) => render(sr, 1.0, (t) => (Math.sin(TAU * 50 * t) + 0.5 * Math.sin(TAU * 100 * t) + 0.25 * Math.sin(TAU * 150 * t)) * loopFade(t, 1)),
  zap: (sr, s) => render(sr, 0.5, (t, i, r) => (r() * 0.6 + Math.sign(Math.sin(TAU * 120 * t))) * dec(t, 6), { seed: s, lp: 5000 }),
  power_down: (sr) => render(sr, 1.2, (t) => Math.sin(TAU * (400 * dec(t, 2) + 30) * t) * dec(t, 2)),
  ring: (sr) => render(sr, 1.2, (t) => Math.sin(TAU * 900 * t) * Math.sin(TAU * 20 * t) * (t % 0.6 < 0.4 ? 1 : 0)),
  creak: (sr) => render(sr, 0.6, (t) => Math.sign(Math.sin(TAU * (90 + 60 * Math.sin(TAU * 2 * t)) * t)) * Math.sin(Math.PI * t / 0.6) * 0.5, { lp: 1500 }),
  engine: (sr, s) => render(sr, 2.0, (t, i, r) => (Math.sign(Math.sin(TAU * 48 * t)) * 0.6 + r() * 0.4) * loopFade(t, 2), { seed: s, lp: 500 }),
  engine_start: (sr, s) => render(sr, 1.2, (t, i, r) => (Math.sign(Math.sin(TAU * (20 + 30 * t) * t)) + 0.4 * r()) * att(t, 0.3), { seed: s, lp: 600 }),
  whir: (sr) => render(sr, 0.8, (t) => Math.sin(TAU * (200 + 100 * t) * t) * Math.sin(Math.PI * t / 0.8)),
  horn: (sr) => render(sr, 0.9, (t) => (Math.sign(Math.sin(TAU * 220 * t)) + Math.sign(Math.sin(TAU * 277 * t))) * att(t, 0.02) * Math.min(1, (0.9 - t) / 0.05), { lp: 1800 }),
  // §9.3 siren: hand-cranked air-raid wail rising over ~3 s, looping (8 s cycle: rise 3 s, hold, fall).
  siren: (sr) => render(sr, 8.0, (t) => {
    const f = t < 3 ? 220 + 380 * (t / 3) : t < 6 ? 600 : 600 - 300 * ((t - 6) / 2);
    return (Math.sin(TAU * f * t) + 0.35 * Math.sin(TAU * 2 * f * t)) * loopFade(t, 8);
  }),
  bird: (sr) => render(sr, 0.5, (t) => Math.sin(TAU * (2600 + 900 * Math.sin(TAU * 18 * t)) * t) * ((t % 0.16) < 0.09 ? 1 : 0) * dec(t, 3)),
  // ambient ducks (src/world/duck-water.js), quiet: the drake eider's soft cooing "ah-OOO" (a short low note, then a
  // rising, falling croon with a little vibrato; three soft harmonics, dark), the hen eider's low "kok-kok-kok" grunts,
  // the mallard hen's falling "quack quack quack" (a nasal buzz through a formant band), and a flock taking off:
  // wings whirring at their own beat (5–9 Hz each, staggered starts) over the patter and slap of feet and wingtips
  eider_coo: (sr, s) => render(sr, 0.9, (t) => {
    const ah = t < 0.16 ? Math.sin(Math.PI * t / 0.16) : 0, u = (t - 0.24) / 0.6, oo = u > 0 && u < 1 ? Math.sin(Math.PI * Math.min(1, u * 1.6)) ** 0.7 * (1 - u) ** 0.4 : 0;
    const f = t < 0.2 ? 205 : 215 + 85 * Math.sin(Math.PI * Math.min(1, Math.max(0, u) * 1.3)) + 4 * Math.sin(TAU * 6 * t), w = TAU * f * t;
    return (Math.sin(w) + 0.45 * Math.sin(2 * w) + 0.18 * Math.sin(3 * w)) * (0.55 * ah + oo);
  }, { seed: s, lp: 900 }),
  eider_grunt: (sr, s) => render(sr, 0.55, (t, i, r) => [0, 0.17, 0.32].reduce((a, k, j) => {
    const u = t - k; return a + (u > 0 && u < 0.08 ? (Math.sign(Math.sin(TAU * (150 - 30 * u) * u)) * 0.7 + 0.3 * r()) * Math.sin(Math.PI * u / 0.08) * (1 - 0.2 * j) : 0);
  }, 0), { seed: s, lp: 700, hp: 90 }),
  quack: (sr, s) => render(sr, 0.95, (t, i, r) => [0, 0.27, 0.5, 0.7].reduce((a, k, j) => {
    const u = t - k, d = 0.16 - 0.02 * j; return a + (u > 0 && u < d ? (Math.sign(Math.sin(TAU * (420 - 260 * u - 25 * j) * u)) + 0.15 * r()) * Math.min(1, u / 0.012) * (1 - u / d) ** 0.6 * (1 - 0.22 * j) : 0);
  }, 0), { seed: s, lp: 2200, hp: 480, poles: 2 }),
  wing_flurry: (sr, s) => {
    const W = Array.from({ length: 7 }, (_, k) => ({ f: 5 + ((k * 37) % 9) * 0.5, p: (k * 1.7) % TAU, t0: ((k * 53) % 7) * 0.05, g: 0.6 + ((k * 29) % 5) * 0.1 }));
    const P = Array.from({ length: 14 }, (_, k) => ({ t: 0.04 + ((k * 61) % 23) * 0.04, g: 0.3 + ((k * 13) % 7) * 0.1 }));
    return render(sr, 1.6, (t, i, r) => {
      let w = 0;
      for (const q of W) { const u = t - q.t0; if (u > 0) w += q.g * Math.max(0, Math.sin(TAU * q.f * u + q.p)) ** 3 * Math.min(1, u / 0.15) * Math.min(1, (1.6 - t) / 0.7); }
      let sp = 0; for (const q of P) { const u = t - q.t; if (u > 0) sp += q.g * Math.exp(-u * 45); }
      return r() * (0.55 * w + 0.8 * sp);
    }, { seed: s, lp: 2600, hp: 220 });
  },
  dog: (sr, s) => render(sr, 0.3, (t, i, r) => (Math.sign(Math.sin(TAU * (380 - 300 * t) * t)) + 0.4 * r()) * att(t, 0.01) * dec(t, 10), { seed: s, lp: 1600 }),
  fanfare: (sr) => notes(sr, [[523, 0.18], [659, 0.18], [784, 0.18], [1047, 0.6]], 'brass'),
};

/** Tiny note sequencer for stingers/music beds: [[hz|0, dur], …]. */
function notes(sr, seq, timbre = 'brass', lp = 2400) {
  const total = seq.reduce((a, [, d]) => a + d, 0);
  const starts = [];
  let acc = 0;
  for (const [f, d] of seq) { starts.push([acc, f, d]); acc += d; }
  return render(sr, total, (t) => {
    const n = starts.find(([s0, , d]) => t >= s0 && t < s0 + d);
    if (!n || !n[1]) return 0;
    const lt = t - n[0];
    const env = att(lt, 0.02) * Math.min(1, (n[2] - lt) / 0.04);
    const w = TAU * n[1] * t;
    return env * (timbre === 'brass' ? Math.sign(Math.sin(w)) * 0.4 + Math.sin(w) : Math.sin(w) + 0.3 * Math.sin(2 * w));
  }, { lp });
}

/** §9.1 music moods → placeholder phrases (a real orchestral cue replaces each by filename). */
const MOODS = {
  march: [[392, 0.3], [392, 0.15], [440, 0.15], [494, 0.6], [440, 0.3], [392, 0.3], [330, 0.6], [0, 0.3]],
  cold: [[147, 1.2], [165, 1.2], [131, 1.6], [0, 0.4]],
  modal: [[294, 0.5], [330, 0.5], [349, 0.5], [294, 1.0], [0, 0.5]],
  hopeful: [[392, 0.4], [494, 0.4], [587, 0.8], [523, 0.8], [0, 0.4]],
  grim: [[110, 1.0], [104, 1.0], [98, 1.6], [0, 0.4]],
  ostinato: [[220, 0.2], [262, 0.2], [220, 0.2], [247, 0.2], [220, 0.2], [262, 0.2], [196, 0.4]],
  stinger: [[294, 0.25], [294, 0.25], [440, 1.2]],
  success: [[392, 0.2], [523, 0.2], [659, 0.2], [784, 1.0]],
  fail: [[330, 0.5], [311, 0.5], [294, 0.5], [220, 1.5]],
  drone: [[55, 4.0]],
};

/**
 * Placeholder voice: a pitched formant "babble" whose length follows the text (so subtitles and
 * portrait lip-flap have a plausible duration). Speaker pitch comes from voice-lines.js.
 */
export function synthVoice(sr, text, pitch = 120) {
  const dur = Math.min(3.5, 0.25 + 0.06 * String(text).length);
  const seed = hash(text);
  return render(sr, dur, (t, i, r) => {
    const syl = Math.abs(Math.sin(Math.PI * t * 6.5));
    const f = pitch * (1 + 0.08 * Math.sin(TAU * 2.2 * t));
    const src = Math.sign(Math.sin(TAU * f * t)) * 0.6 + 0.4 * r();
    return src * syl * Math.min(1, t / 0.03, (dur - t) / 0.05);
  }, { seed, lp: (t) => 700 + 900 * Math.abs(Math.sin(TAU * 3.3 * t)) });
}

/** Render a recipe (an SFX recipe or a music mood). Returns null for unknown names. */
export function synth(recipe, sr = 22050, seed = 1) {
  if (RECIPES[recipe]) return RECIPES[recipe](sr, seed);
  if (MOODS[recipe]) return notes(sr, MOODS[recipe], recipe === 'march' || recipe === 'success' || recipe === 'stinger' ? 'brass' : 'strings', 1600);
  return null;
}

/**
 * synth() as a sliced job (a generator: yields every `slice` samples, returns what synth() returns — the identical
 * buffer): a recipe's setup runs at once, its per-sample render a slice at a time, so a placeholder can be rendered
 * ahead of its first play in ~1 ms pieces (audio/engine.js warmSynth) instead of in the sim tick that plays it.
 */
export function* synthJob(recipe, sr = 22050, seed = 1, slice = 2048) {
  deferRender = true;
  let j;
  try { j = synth(recipe, sr, seed); } finally { deferRender = false; }
  if (!j || !j.deferred) return j;
  return yield* renderG(j.sr, j.dur, j.f, j.opts, slice);
}

export const RECIPE_NAMES = Object.freeze([...Object.keys(RECIPES), ...Object.keys(MOODS)]);
export { hash as hashString };
