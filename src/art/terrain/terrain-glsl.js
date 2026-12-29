/**
 * GLSL for the splat terrain (injected into MeshStandardMaterial via onBeforeCompile).
 * Hex-tiling after Mikkelsen, "Practical Real-Time Hex-Tiling" (JCGT 2022): 3 randomly offset+rotated
 * samples per layer on a shared world-space triangle grid, smooth weights and a variance-preserving blend about each
 * layer's mean (no straight cell edges, full contrast).
 * @module terrain-b/terrain-glsl
 */

export const COMMON = /* glsl */ `
uniform highp sampler2DArray tAlb;
uniform highp sampler2DArray tNor;
uniform highp sampler2DArray tDat;
uniform sampler2D tSplatA;
uniform sampler2D tSplatB;
uniform sampler2D tNoise;
uniform sampler2D tTrail;
uniform sampler2D tFlat;
uniform vec4 uMap;          // W, D, 1/W, 1/D
uniform vec2 uOrigin;       // world xz of the splat/trail maps' (0,0) texel corner (map 0,0; the apron: -width)
uniform vec2 uTrailTexel;   // 1/trail RT size
uniform float uTile[8];     // 1/tile metres
uniform float uSoft[8];
uniform float uWet[8];
uniform float uDunes;
#ifdef DESERT_GRAVEL
uniform sampler2D tPan, tPanNormal;
#endif
#ifdef DESERT_GORGE
uniform sampler2D tBeds, tBedsNormal;
#endif
uniform float uSnow[8];
uniform float uGrass[8];
uniform float uIce[8];
uniform float uSlush[8];
uniform vec3 uTintL[8];
uniform float uGrassShade;
uniform vec2 uSward;
uniform vec4 uTurf;        // short sward between the tufts: x strength (0 = off), y dryness of the season
uniform vec3 uTurfA;       // lush sward colour (grass palette, linear)
uniform vec3 uTurfB;       // dry / dead sward colour
uniform float uMeadowMacro; // 0..1 strength of the meadow mown / unmown swathes        // dead sward: x dryness of the grass layers (olive / straw), y matted dead patches
uniform float uDebug;
uniform float uHexScale;    // hex cells per metre
uniform float uMacro;       // macro variation strength
uniform float uSparkle;
uniform float uHexOn;       // 0 = single sample (low preset)
uniform vec3 uSunDirW;
#ifdef WINTER_SURFACE
uniform float snowDrift, snowPrint;
#ifdef RAIL_VERGE
varying float vVerge;
uniform float snowCover;
#endif
#endif
uniform vec2 uWind;         // normalised wind direction (xz)
uniform float uTime;
varying vec3 vWPos;
varying vec3 vWNrm;

// sin-free hashes (Hoskins): fract(sin(x) * 43758) loses precision on the GPU once x reaches ~1e5 (16 turf cells per
// metre across a 200 m map), and its errors line up into regular stripes several metres apart across the meadows
vec3 tbH3(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yxz + 33.33);
  return fract((q.xxy + q.yzz) * q.zyx);
}
// one short blade bundle per cell (cell = 1/s m): a tapered streak at a random angle; returns coverage 0..1
float turfBlade(vec2 wp, float s, float sd, float lean) {
  vec2 q = wp * s, c = floor(q), f = q - c - 0.5;
  vec3 h = tbH3(c + sd * 17.0);
  float a = lean + (h.x - 0.5) * 1.3;                      // blades lie in swathes (a local lean), not at random
  vec2 d = vec2(cos(a), sin(a)), p = f - (h.yz - 0.5) * 0.16;
  float t = clamp(dot(p, d), -0.4, 0.4), w = 0.1 * (1.0 - 0.6 * abs(t) / 0.4);
  return (1.0 - smoothstep(w * 0.55, w, length(p - d * t))) * (0.55 + 0.45 * h.y);
}
vec2 tbHash2(vec2 p) { return tbH3(p + 0.71).xy; }
float tbHash1(vec2 p) { return tbH3(p + 3.17).z; }
vec3 tbHash3(vec2 p) { return tbH3(p); }
// sin-free hash of a hex vertex (stable on every GPU; large world indices stay random)
vec3 tbVHash(ivec2 v) {
  vec3 q = fract(vec3(vec2(v).xyx) * vec3(0.1031, 0.1030, 0.0973) + 0.37);
  q += dot(q, q.yzx + 33.33);
  return fract((q.xxy + q.yzz) * q.zyx);
}
// random rotation per hex vertex. (The paper's |x·y| + |x+y| angle advances by ~whole radians per vertex, which
// wrapped into a ~2π-vertex (~3 m) beat: a regular pattern of rings on rocky / patchy snow layers.)
mat2 tbRot(ivec2 idx) {
  float a = (tbVHash(idx).z - 0.5) * 6.2831853;
  float c = cos(a), s = sin(a);
  return mat2(c, -s, s, c);
}
// Triangle grid (hex tiling): barycentric weights + vertex ids
void tbTriGrid(vec2 st, out vec3 w, out ivec2 v1, out ivec2 v2, out ivec2 v3) {
  st *= 3.46410162;
  vec2 sk = mat2(1.0, 0.0, -0.57735027, 1.15470054) * st;
  ivec2 base = ivec2(floor(sk));
  vec3 t = vec3(fract(sk), 0.0);
  t.z = 1.0 - t.x - t.y;
  float s = step(0.0, -t.z);
  float s2 = 2.0 * s - 1.0;
  w = vec3(-t.z * s2, s - t.y * s2, s - t.x * s2);
  v1 = base + ivec2(int(s), int(s));
  v2 = base + ivec2(int(s), int(1.0 - s));
  v3 = base + ivec2(int(1.0 - s), int(s));
}
vec2 tbCen(ivec2 v) {
  vec2 c = mat2(1.0, 0.0, 0.5, 0.8660254) * vec2(v); // inverse skew
  return c / 3.46410162;
}
struct TbHex { vec3 w; vec2 c1, c2, c3; vec2 o1, o2, o3; mat2 r1, r2, r3; };
TbHex tbHex(vec2 p) {
  TbHex h;
  ivec2 v1, v2, v3;
  tbTriGrid(p * uHexScale, h.w, v1, v2, v3);
  h.c1 = tbCen(v1) / uHexScale; h.c2 = tbCen(v2) / uHexScale; h.c3 = tbCen(v3) / uHexScale;
  h.r1 = tbRot(v1); h.r2 = tbRot(v2); h.r3 = tbRot(v3);
  h.o1 = tbVHash(v1).xy; h.o2 = tbVHash(v2).xy; h.o3 = tbVHash(v3).xy;
  return h;
}
float tbLum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
// anti-tiling: the noise texture repeats every \`s\` m, so every small-scale lookup reads two copies at incommensurate
// scales and angles (no visible period), contrast restored to one lookup's
vec4 tbNz(vec2 p, float s) {
  vec4 a = texture(tNoise, p / s);
  vec4 b = texture(tNoise, mat2(0.8, -0.6, 0.6, 0.8) * p / (s * 1.618) + 0.37);
  return clamp(0.5 + (a + b - 1.0) * 0.72, 0.0, 1.0);
}
vec2 tbWarp = vec2(0.0);   // low preset (single sample): a slow domain warp so the repeats do not sit on a lattice

// One layer through the hex tiler → albedo (linear), world-ish normal xy (tangent = +x, bitangent = -z), data
void tbLayer(TbHex h, vec2 p, vec2 dx, vec2 dy, int L, out vec3 alb, out vec3 nrm, out vec3 dat) {
  float t = uTile[L];
  float fl = float(L);
  if (uHexOn < 0.5) {
    vec2 uv = (p + tbWarp) * t;
    alb = textureGrad(tAlb, vec3(uv, fl), dx * t, dy * t).rgb;
    nrm = textureGrad(tNor, vec3(uv, fl), dx * t, dy * t).rgb * 2.0 - 1.0;
    dat = textureGrad(tDat, vec3(uv, fl), dx * t, dy * t).rgb;
    return;
  }
  vec2 u1 = (h.r1 * (p - h.c1) + h.c1) * t + h.o1;
  vec2 u2 = (h.r2 * (p - h.c2) + h.c2) * t + h.o2;
  vec2 u3 = (h.r3 * (p - h.c3) + h.c3) * t + h.o3;
  vec2 dx1 = h.r1 * dx * t, dy1 = h.r1 * dy * t;
  vec2 dx2 = h.r2 * dx * t, dy2 = h.r2 * dy * t;
  vec2 dx3 = h.r3 * dx * t, dy3 = h.r3 * dy * t;
  vec3 a1 = textureGrad(tAlb, vec3(u1, fl), dx1, dy1).rgb;
  vec3 a2 = textureGrad(tAlb, vec3(u2, fl), dx2, dy2).rgb;
  vec3 a3 = textureGrad(tAlb, vec3(u3, fl), dx3, dy3).rgb;
  // smooth weights + a variance-preserving blend about the layer's mean (its coarsest mip), for albedo, normal slope and
  // data alike. The paper's luminance-weighted pow-5 weights switched taps along the hex cells' straight Voronoi edges:
  // straight-edged patches on low-contrast layers (snow, sand, old snow); flattened heights at the cell edges made the
  // layers' height blend follow the lattice.
  vec3 W = h.w * h.w;
  W /= dot(W, vec3(1.0));
  float k = inversesqrt(dot(W, W));
  vec3 am = textureLod(tAlb, vec3(0.5, 0.5, fl), 16.0).rgb, dm = textureLod(tDat, vec3(0.5, 0.5, fl), 16.0).rgb;
  alb = clamp(am + (W.x * (a1 - am) + W.y * (a2 - am) + W.z * (a3 - am)) * k, 0.0, 1.0);
  vec3 n1 = textureGrad(tNor, vec3(u1, fl), dx1, dy1).rgb * 2.0 - 1.0;
  vec3 n2 = textureGrad(tNor, vec3(u2, fl), dx2, dy2).rgb * 2.0 - 1.0;
  vec3 n3 = textureGrad(tNor, vec3(u3, fl), dx3, dy3).rgb * 2.0 - 1.0;
  n1.xy = transpose(h.r1) * n1.xy; n2.xy = transpose(h.r2) * n2.xy; n3.xy = transpose(h.r3) * n3.xy;
  nrm = W.x * n1 + W.y * n2 + W.z * n3;
  nrm.xy *= k;
  vec3 d1 = textureGrad(tDat, vec3(u1, fl), dx1, dy1).rgb, d2 = textureGrad(tDat, vec3(u2, fl), dx2, dy2).rgb, d3 = textureGrad(tDat, vec3(u3, fl), dx3, dy3).rgb;
  dat = clamp(dm + (W.x * (d1 - dm) + W.y * (d2 - dm) + W.z * (d3 - dm)) * k, 0.0, 1.0);
}
`;

export const VERT_PARS = /* glsl */ `
#ifdef WINTER_SURFACE
uniform float snowPrint;
#ifdef RAIL_VERGE
attribute float verge;
varying float vVerge;
#endif
#endif
uniform sampler2D tSplatA;
uniform sampler2D tSplatB;
uniform sampler2D tTrail;
uniform vec4 uMap;
uniform vec2 uOrigin;
uniform float uSoft[8];
varying vec3 vWPos;
varying vec3 vWNrm;
`;

// after <begin_vertex>: displace by trail ruts/berms scaled by the layer softness at this vertex
export const VERT_MAIN = /* glsl */ `
{
  vec2 tuv = (position.xz - uOrigin) * uMap.zw;
  vec4 tr = texture(tTrail, tuv);
  vec4 sa = texture(tSplatA, tuv), sb = texture(tSplatB, tuv);
  float soft = dot(sa, vec4(uSoft[0], uSoft[1], uSoft[2], uSoft[3])) + dot(sb, vec4(uSoft[4], uSoft[5], uSoft[6], uSoft[7]));
  #ifdef WINTER_SURFACE
    tr.rg *= snowPrint;
  #endif
  transformed.y += (-tr.r + 0.45 * tr.g) * soft;
}
`;
export const VERT_WORLD = /* glsl */ `
#ifdef RAIL_VERGE
  vVerge = verge;
#endif
vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
vWNrm = normalize(mat3(modelMatrix) * objectNormal);
`;

// replaces <map_fragment>: computes albedo, roughness, AO, world normal and snow glints
export const FRAG_MAIN = /* glsl */ `
vec2 tuv = (vWPos.xz - uOrigin) * uMap.zw;
vec2 p = vec2(vWPos.x, -vWPos.z);
vec2 pdx = dFdx(p), pdy = dFdy(p);
vec4 nz = tbNz(vWPos.xz, 23.0);
vec4 nzL = texture(tNoise, vWPos.xz / 97.0 + 0.37);
vec4 sa = texture(tSplatA, tuv), sb = texture(tSplatB, tuv);
float Wt[8];
Wt[0] = sa.r; Wt[1] = sa.g; Wt[2] = sa.b; Wt[3] = sa.a; Wt[4] = sb.r; Wt[5] = sb.g; Wt[6] = sb.b; Wt[7] = sb.a;
// organic break-up of splat borders (different noise phase per layer)
vec4 nzF = tbNz(vWPos.xz, 3.1);
tbWarp = uHexOn < 0.5 ? (tbNz(vWPos.xz, 13.0).xy - 0.5) * 1.6 : vec2(0.0);
for (int k = 0; k < 8; k++) Wt[k] *= 0.6 + 0.8 * fract(nzF.r + nzF.g * 1.7 + float(k) * 0.37) * 0.5 + 0.2 * nz[k & 3];
int i0 = 0, i1 = 1, i2 = 2; float w0 = -1.0, w1 = -1.0, w2 = -1.0;
for (int k = 0; k < 8; k++) {
  float v = Wt[k];
  if (v > w0) { w2 = w1; i2 = i1; w1 = w0; i1 = i0; w0 = v; i0 = k; }
  else if (v > w1) { w2 = w1; i2 = i1; w1 = v; i1 = k; }
  else if (v > w2) { w2 = v; i2 = k; }
}
TbHex hx = tbHex(p);
vec3 A0, N0, D0, A1 = vec3(0.0), N1 = vec3(0.0, 0.0, 1.0), D1 = vec3(0.0), A2 = vec3(0.0), N2 = vec3(0.0, 0.0, 1.0), D2 = vec3(0.0);
tbLayer(hx, p, pdx, pdy, i0, A0, N0, D0);
if (w1 > 0.02) tbLayer(hx, p, pdx, pdy, i1, A1, N1, D1); else w1 = 0.0;
if (w2 > 0.04) tbLayer(hx, p, pdx, pdy, i2, A2, N2, D2); else w2 = 0.0;
// height blend
vec3 ws = vec3(w0, w1, w2) / (w0 + w1 + w2 + 1e-5);
// height blend with the layers' own height maps + a 0.5–1 m noise so borders break up around stones/clumps
float hbN = tbNz(vWPos.xz, 1.9).g - 0.5;
vec3 ha = vec3(D0.b, D1.b, D2.b) * 0.9 + ws * 1.25 + vec3(hbN, -hbN, hbN * 0.5) * 0.35;
float hm = max(ha.x, max(ha.y, ha.z)) - 0.22;
vec3 bw = max(ha - hm, 0.0) * step(0.001, ws);
bw /= (bw.x + bw.y + bw.z + 1e-5);
vec3 albT = bw.x * A0 * uTintL[i0] + bw.y * A1 * uTintL[i1] + bw.z * A2 * uTintL[i2];
float iceF = bw.x * uIce[i0] + bw.y * uIce[i1] + bw.z * uIce[i2];
float slushF = bw.x * uSlush[i0] + bw.y * uSlush[i1] + bw.z * uSlush[i2];
vec3 nT = bw.x * N0 + bw.y * N1 + bw.z * N2;
vec3 dT = bw.x * D0 + bw.y * D1 + bw.z * D2;
float softF = bw.x * uSoft[i0] + bw.y * uSoft[i1] + bw.z * uSoft[i2];
float wetF = bw.x * uWet[i0] + bw.y * uWet[i1] + bw.z * uWet[i2];
float snowF = bw.x * uSnow[i0] + bw.y * uSnow[i1] + bw.z * uSnow[i2];
float grassF = bw.x * uGrass[i0] + bw.y * uGrass[i1] + bw.z * uGrass[i2];
albT *= mix(1.0, 0.64, clamp(grassF, 0.0, 1.0) * uGrassShade);
// macro variation: large-scale brightness / hue / roughness drift (kills residual repetition)
float mB = mix(0.76, 1.2, nz.r) * mix(0.88, 1.1, nzL.g);
vec3 hue = mix(vec3(1.0), mix(vec3(0.93, 1.02, 0.9), vec3(1.08, 1.0, 0.82), nz.g), uMacro * (1.0 - snowF * 0.8));
albT *= mix(vec3(1.0), mB * hue, uMacro);
// meadow macro patches (critic: a uniform speckle from the zoom-0.5 camera): 15-40 m swathes of lighter, yellower
// mown / grazed sward and darker, deeper unmown grass on the grass layers
{
  float gM = clamp(grassF * 1.4, 0.0, 1.0) * (1.0 - snowF);
  float mown = smoothstep(0.36, 0.66, nz.g * 0.45 + nzL.b * 0.55);
  albT *= mix(vec3(1.0), mix(vec3(0.84, 0.9, 0.84), vec3(1.14, 1.1, 0.9), mown), gM * uMeadowMacro);
}
// winter / thaw sward (veg-profile swardOf): the grass layers desaturate and brown toward the tufts' olive and straw,
// with flattened dead mats in 3-10 m clumps (a green carpet under straw tufts read as stars on a lawn)
if (uSward.x > 0.0) {
  float gW = clamp(grassF * 1.6, 0.0, 1.0);
  float lum = dot(albT, vec3(0.3, 0.59, 0.11));
  float mat = smoothstep(0.42, 0.72, nzL.r * 0.55 + nz.a * 0.3 + nzF.b * 0.15);
  vec3 olive = vec3(lum) * vec3(1.18, 1.1, 0.68) * 1.08, straw = vec3(lum) * vec3(1.42, 1.18, 0.7) * 1.3;
  vec3 matted = vec3(lum) * vec3(1.22, 0.98, 0.66) * 0.95;
  vec3 dry = mix(mix(olive, straw, smoothstep(0.3, 0.8, nz.g) * 0.8), matted, mat * uSward.y);
  albT = mix(albT, dry, gW * uSward.x * (1.0 - snowF));
}
// short sward (critic: evenly dotted tufts on flat paint, not a pasture): under and between the 3D tufts the grass
// layers become a continuous turf of blade bundles (6 cm and 11 cm cells) in the tufts' own season colours — lit
// tips over shadowed gaps (self-shadow standing in for parallax), with a bundle-scale normal. Band-limited: once a
// bundle is under ~1.5 px it fades to its mean coverage, so panning never crawls.
float turfC = 0.0;
if (uTurf.x > 0.0) {
  float gT = clamp(grassF * 1.5, 0.0, 1.0) * (1.0 - snowF) * uTurf.x;
  if (gT > 0.01) {
    vec2 wp = vWPos.xz;
    float fw = length(fwidth(wp));
    float lean = (nzF.g * 0.7 + nz.b * 0.3) * 9.0;
    float b1 = max(turfBlade(wp, 16.0, 3.1, lean), turfBlade(wp + 0.031, 16.0, 7.7, lean + 0.4));
    float b2 = turfBlade(wp + 0.17, 9.0, 11.3, lean - 0.3);
    float l1 = 1.0 - smoothstep(0.022, 0.045, fw), l2 = 1.0 - smoothstep(0.04, 0.08, fw);
    float bl = clamp(mix(0.3, b1, l1) * 0.65 + mix(0.18, b2, l2) * 0.55, 0.0, 1.0);
    // tussock / matted-clump scale (5-40 cm, mip-filtered noise: never aliases): light and dark, green and dry
    // patches of the sward that still read from the zoom-0.5 / 1 cameras where the bundles average out
    vec4 c1 = tbNz(wp, 1.7), c2 = tbNz(wp + 1.63, 5.3);
    float cl = smoothstep(0.22, 0.78, c1.r * 0.55 + c2.g * 0.45);
    float dryL = clamp(uTurf.y + (nz.g - 0.5) * 0.5 + (nzF.b - 0.5) * 0.35 + (c2.b - 0.5) * 0.55, 0.0, 1.0);
    vec3 swC = mix(uTurfA, uTurfB, dryL) * mix(0.8, 1.15, nzF.r) * mix(0.62, 1.28, cl);
    vec3 turf = swC * mix(0.66, 1.0, bl);               // shadowed gaps between lit blade bundles
    albT = mix(albT, turf, gT * 0.66);
    turfC = gT * (bl - 0.3) * max(l1, l2 * 0.6);
  }
}
// dry ground is never glossier than 0.62: at game scale grass, gravel and soil are rough (blades, grains, their
// shadowing). The packed grass (Grass004, ~0.26) and gravel (~0.47) maps read as polished: the orthographic camera puts
// one sun-mirror orientation on every pixel, so at yaw 45 under the 40° NW sun whole lawns blew out to white. Ice,
// slush, wet ruts and puddles below keep their own (low) roughness.
float rough = clamp(dT.g + (nz.b - 0.5) * 0.16 * uMacro, 0.62, 1.0);
float ao = mix(1.0, dT.r, 0.85);
// tangent frame: +x, -z, normal = geometric world normal
vec3 Ng = normalize(vWNrm);
vec3 Tg = normalize(vec3(1.0, 0.0, 0.0) - Ng * Ng.x);
vec3 Bg = cross(Ng, Tg);
vec4 tr = texture(tTrail, tuv);
tr.a = texture(tFlat, tuv).r;
#ifdef WINTER_SURFACE
  tr.rg *= snowPrint;
#endif
float rut = clamp(tr.r, 0.0, 1.0);
float soft01 = clamp(softF / 0.05, 0.0, 1.0);
#ifdef WINTER_SURFACE
  // Sparkling loose grains have a diffuse body underneath them. Compress
  // the rock-like height contrast without losing lumps of compacted snow.
  float powder = snowF * (1. - iceF) * (1. - .61*slushF) * (1. - .75*rut);
  nT.xy *= 1. - .47 * powder * snowWrap;
  ao = mix(ao, sqrt(max(ao,.01)), powder * snowWrap);
  albT = mix(albT, vec3(.84,.855,.87), powder * snowWrap * .16);
#endif
nT.xy += vec2(turfC * 0.16, turfC * 0.1);   // bundles tilt a little (short sward; no glints)
nT.xy *= (1.0 - 0.35 * snowF) * (1.0 - 0.75 * rut * soft01); // art review: snow micro-normals read as brushed fur under the low sun
vec3 nW = normalize(Tg * nT.x + Bg * nT.y + Ng * max(nT.z, 0.15));
// ---- snow: wind sastrugi ridges + bluish sub-surface cavities -----------------------------------
if (snowF > 0.01) {
  vec2 q = vec2(dot(vWPos.xz, uWind), dot(vWPos.xz, vec2(-uWind.y, uWind.x)));
  vec2 qs = vec2(q.x / 7.0, q.y / 0.9);
  #ifdef WINTER_SURFACE
    // Warp the direction of the fine ridges around broader hummocks.
    qs += vec2(nz.r, nzL.b) * .54;
  #endif
  float e = 0.02;
  float s0 = texture(tNoise, qs).a, sx = texture(tNoise, qs + vec2(e, 0.0)).a, sy = texture(tNoise, qs + vec2(0.0, e)).a;
  vec2 g = vec2((sx - s0) / (e * 7.0), (sy - s0) / (e * 0.9)) * 0.028;
  vec2 gw = g.x * uWind + g.y * vec2(-uWind.y, uWind.x);
  #ifdef WINTER_SURFACE
    gw *= snowDrift * (1. - .58 * snowWrap);
  #endif
  nW = normalize(nW - vec3(gw.x, 0.0, gw.y) * snowF);
  float cav = 1.0 - dT.b;
  albT *= mix(vec3(1.0), vec3(0.8, 0.88, 1.03), snowF * smoothstep(0.35, 0.9, cav) * 0.6);
}
// ---- frozen pond (T-A graft): dark clear ice, white crack network, trapped bubbles, wind-blown snow dust ----
if (iceF > 0.01) {
  vec2 ip = vWPos.xz;
  // cracks: cellular noise edges at two scales
  vec2 cc = ip / 1.7; vec2 ci = floor(cc); float d1 = 9.0, d2 = 9.0;
  for (int yy = -1; yy <= 1; yy++) for (int xx = -1; xx <= 1; xx++) {
    vec2 g = ci + vec2(float(xx), float(yy));
    vec2 o = g + tbHash2(g) - cc; float dd = dot(o, o);
    if (dd < d1) { d2 = d1; d1 = dd; } else if (dd < d2) d2 = dd;
  }
  float crack = 1.0 - smoothstep(0.0, 0.035, sqrt(d2) - sqrt(d1));
  crack *= smoothstep(0.35, 0.6, texture(tNoise, ip / 9.0).g);
  vec4 nzI = texture(tNoise, ip / 6.0);
  float dust = smoothstep(0.5, 0.75, nzI.a + 0.25 * (texture(tNoise, vec2(dot(ip, uWind), dot(ip, vec2(-uWind.y, uWind.x))) / vec2(9.0, 1.4)).a - 0.5));
  float bub = step(0.985, tbHash1(floor(ip * 22.0))) * 0.6;
  vec3 iceA = mix(vec3(0.045, 0.07, 0.085), vec3(0.11, 0.15, 0.17), nzI.r) * (1.0 + bub);
  iceA = mix(iceA, vec3(0.55, 0.62, 0.68), crack * 0.7);
  iceA = mix(iceA, vec3(0.78, 0.82, 0.88), dust);
  albT = mix(albT, iceA, iceF);
  rough = mix(rough, mix(0.06, 0.55, max(dust, crack * 0.6)), iceF);
  nW = normalize(mix(nW, Ng, iceF * (1.0 - dust) * 0.9));
  ao = mix(ao, 1.0, iceF * 0.8);
}
// ---- trails: ruts, berms, footprints -------------------------------------------------------------
float hC = -tr.r + 0.45 * tr.g;
vec2 te = uTrailTexel;
float hX1 = dot(texture(tTrail, tuv + vec2(te.x, 0.0)).rg, vec2(-1.0, 0.45));
float hX0 = dot(texture(tTrail, tuv - vec2(te.x, 0.0)).rg, vec2(-1.0, 0.45));
float hZ1 = dot(texture(tTrail, tuv + vec2(0.0, te.y)).rg, vec2(-1.0, 0.45));
float hZ0 = dot(texture(tTrail, tuv - vec2(0.0, te.y)).rg, vec2(-1.0, 0.45));
vec2 dh = vec2(hX1 - hX0, hZ1 - hZ0) / (2.0 * te * uMap.xy) * max(softF, 0.004);
#ifdef WINTER_SURFACE
  dh *= snowPrint;
#endif
nW = normalize(nW - vec3(dh.x, 0.0, dh.y) * 1.3);
// rut self-shadowing: march towards the sun through the trail height field
vec2 sdir = normalize(uSunDirW.xz + vec2(1e-5));
float tanE = uSunDirW.y / max(length(uSunDirW.xz), 1e-3);
float occ = 0.0;
for (int k = 1; k <= 5; k++) {
  float dd = float(k) * 0.022;
  float hk = dot(texture(tTrail, tuv + sdir * dd * uMap.zw).rg, vec2(-1.0, 0.45));
  occ = max(occ, ((hk - hC) * softF - dd * tanE) / 0.006);
}
float tbTrShadow = clamp(occ, 0.0, 1.0) * step(0.004, softF);
#ifdef WINTER_SURFACE
  tbTrShadow *= snowPrint;
#endif
// dry disturbed soil is darker + rougher; berms lighter (loose material)
albT *= mix(1.0, 0.82, rut * soft01 * (1.0 - snowF)) * (1.0 + 0.07 * tr.g * soft01);
// trampled grass: darker, yellower, flattened
albT *= mix(vec3(1.0), vec3(0.72, 0.74, 0.62), clamp(tr.a, 0.0, 1.0) * grassF * 0.8);
// snow prints: compacted, blue shadowed interior
albT *= mix(vec3(1.0), vec3(0.6, 0.7, 0.88), clamp(rut * 1.2, 0.0, 1.0) * snowF * (1.0 - slushF)); // art review: prints read at zoom 1
// trampled road slush (T-A graft): churned ruts turn wet brown-grey, berms stay dirty white
float slN = tbNz(vWPos.xz, 2.3).b, slN2 = tbNz(vWPos.xz + 0.21, 0.7).a;
float sl = slushF * smoothstep(0.1, 0.5, rut + 0.45 * (slN - 0.5) + 0.2 * (slN2 - 0.5)) * smoothstep(0.2, 0.55, slN * 0.7 + slN2 * 0.3 + 0.15);
albT = mix(albT, vec3(0.36, 0.34, 0.31) * mix(0.75, 1.2, slN2), sl * 0.7);
albT *= mix(1.0, 0.86, slushF * smoothstep(0.1, 0.5, tr.g));
rough = mix(rough, 0.28, sl);
// mud: glossy wet ruts + water pooling in the deepest parts
float wetRut = clamp(rut * 1.4, 0.0, 1.0) * wetF;
albT *= mix(1.0, 0.62, wetRut);
rough = mix(rough, rough * 0.45, wetRut);
float puddle = smoothstep(0.38, 0.62, rut + (tbNz(vWPos.xz, 3.7).r - 0.5) * 0.35) * smoothstep(0.3, 0.6, wetF);
albT *= mix(1.0, 0.55, puddle);
rough = mix(rough, 0.04, puddle);
nW = normalize(mix(nW, Ng, puddle * 0.92));
ao = mix(ao, 1.0, puddle);
// Break the uniform snowfield into cold drift hollows and sunlit rims.
// Reuse the surface normal, AO and noise already sampled for the trail pass.
float facet = clamp(dot(nW, normalize(uSunDirW)) - dot(Ng, normalize(uSunDirW)), -.35, .35);
float frost = snowF * (1. - slushF) * (1. - iceF);
float hollow = clamp(.32 - facet + .28*(slN-.5) + .5*(1.-ao), 0., 1.);
albT *= mix(vec3(1.), mix(vec3(1.08,1.06,1.02), vec3(.63,.78,.99), hollow), frost);
albT *= 1. + (.18*facet + .09*(slN2-.5)) * (1.-puddle);
rough = clamp(rough - .12*frost*(1.-hollow), .04, 1.);
#ifdef WINTER_SURFACE
float tbGlint = uSparkle * (1. - sl);
#endif
// Broad colour islands inside grass and scrub, with darker mossy lows.
// Do this after the turf blend so the sward and exposed soil stay coherent.
float meadow = smoothstep(.34,.66,.55*nz.g + .3*nzL.r + .15*slN);
albT *= mix(vec3(1.),mix(vec3(.56,.78,.65),vec3(1.19,1.13,.89),meadow),grassF*(1.-snowF));
// Ground detail in physical units. Fade each frequency before it aliases at grazing angles.
float footprintM = max(length(pdx),length(pdy));
float grainK = (1.-smoothstep(.003,.026,footprintM))*(1.-puddle)*(1.-iceF);
#ifdef WINTER_SURFACE
grainK *= mix(1., snowCrust, snowF);
#endif
if (grainK > 0.) {
  vec2 uvFine = mat2(.8,.6,-.6,.8)*p;
  vec4 grain = textureGrad(tNoise,uvFine*.42,mat2(.8,.6,-.6,.8)*pdx*.42,mat2(.8,.6,-.6,.8)*pdy*.42);
  float grit = grainK*(grain.b-.5);
  albT *= 1.+grit*.46;
  rough = clamp(rough+grit*.27,.05,1.);
  ao *= 1.+min(0.,grit)*.24;
  nW = normalize(nW+vec3(grain.r-.5,0.,grain.g-.5)*grainK*.24);
}
#ifdef DESERT_GRAVEL
{
  // Wind sorts the deposit. Sheltered sand keeps broad pale ripples,
  // exposed ground breaks into darker, rough-edged pockets of gravel.
  float clean = clamp(sa.r+sa.g,0.,1.);
  float intact = (1.-rut)*(1.-puddle)*(1.-wetF);
  vec2 along = vec2(.876,.482);
  vec2 lee = vec2(dot(p,along),dot(p,vec2(-along.y,along.x)));
  vec3 gust = texture(tNoise,lee*vec2(.028,.088)+.051*nz.xy).rgb;
  float scour = smoothstep(.4,.68,.54*gust.g+.34*nz.r+.12*nzF.a);
  float pan = clamp(.14 + .7*scour + .28*(1.-clean),0.,.91)*intact;
  vec2 uv = (vWPos.xz + 1.15*(nz.gb-.5) + .38*(gust.rg-.5)) / 3.;
  vec3 earth = texture(tPan,uv).rgb;
  vec3 flakes = texture(tPanNormal,uv).xyz*2.-1.;
  vec3 loess = mix(vec3(.73,.65,.57),vec3(1.12,1.1,1.04),smoothstep(.27,.7,nzL.b));
  albT = mix(albT,earth*loess,pan);
  albT *= mix(vec3(.92,.86,.79),vec3(1.05,1.04,.97),smoothstep(.28,.67,1.-gust.b));
  float pebbles = pan*(1.-smoothstep(.17,.41,earth.g));
  rough = mix(rough,.89-.18*pebbles,pan);
  ao *= 1.-.15*pebbles;
  nW = normalize(nW+vec3(flakes.x,0.,flakes.y)*pan*1.16);

  // Ridges bifurcate as the wind turns. Attenuate each band over its
  // projected pixel width, also at oblique angles and on the apron.
  vec2 phases = vec2(dot(p,vec2(5.7,12.9)),dot(p,vec2(14.,18.3)))
              + gust.rb*16. + nzF.br*2.7 + nz.ga*22.;
  vec2 visible = 1.-smoothstep(vec2(.8),vec2(2.9),fwidth(phases));
  float across = smoothstep(.32,.7, gust.r+.3*(nzF.a-.5));
  vec2 ripple = visible*vec2(across,1.-across)*intact*clean*(1.-scour);
  float ridge = dot(ripple,sin(phases));
  vec2 slope = ripple * (cos(phases) + .34*cos(phases*2.));
  albT *= 1.+.059*ridge;
  nW = normalize(nW+vec3(-.055,0.,.125)*slope.x+vec3(-.08,0.,.105)*slope.y);
  ao *= 1.+.064*min(0.,ridge);
}
#endif
// Project fractured rock vertically where a bank is too steep for the XZ splat UVs.
// Use the geometric face for the blend so a softened rim still meets its grass cleanly.
vec3 faceCross = cross(dFdx(vWPos),dFdy(vWPos));
float bank = 1.-smoothstep(.53,.87,abs(faceCross.y)/max(length(faceCross),1.e-10));
#ifdef DESERT_GRAVEL
// A sand drift ends in a vertical return into the ground. Its last
// few centimetres should shade as sand, even on a perfectly steep rim.
float toe = bank * (1.-smoothstep(.09,.33,abs(vWPos.y)));
nW = normalize(mix(nW, vec3(.02,1.,.01), toe*.87));
bank *= 1. - toe;
#endif
#ifdef DESERT_GORGE
// Two vertical projections. A diagonal gully makes x+z constant along
// one wall. Weight the two tangents by projected area instead.
vec3 bed = vWPos*.25, bx = dFdx(bed), by = dFdy(bed);
if (bank>.001) {
  vec2 w = abs(faceCross.zx);
  w *= w;
  w /= max(1.e-15, w.x+w.y);
  vec3 cut = w.x * textureGrad(tBeds, bed.xy, bx.xy, by.xy).rgb
           + w.y * textureGrad(tBeds, bed.zy, bx.zy, by.zy).rgb;
  vec2 nx = w.x * (textureGrad(tBedsNormal,bed.xy,bx.xy,by.xy).rg*2.-1.);
  vec2 nz = w.y * (textureGrad(tBedsNormal,bed.zy,bx.zy,by.zy).rg*2.-1.);
  vec3 grainN = vec3(nx.x,nx.y+nz.y,nz.x);
  nW = normalize(nW + bank*(grainN - dot(grainN,Ng)*Ng));
  albT = mix(albT, cut*mix(vec3(.64,.58,.54),vec3(1.22,1.13,1.04),nzL.r), bank);
  ao *= 1.-bank*.26*(1.-smoothstep(.04,.22,cut.g));
  rough = mix(rough,.92-.16*cut.r,bank);
}
#else
vec2 strataUV = vec2(vWPos.x+vWPos.z, vWPos.y*3.);
vec2 strataX = dFdx(strataUV), strataY = dFdy(strataUV);
if (bank>.001) {
  vec4 stone = textureGrad(tNoise,strataUV*.046,strataX*.046,strataY*.046);
  vec2 st = strataUV*vec2(.56,.43)+.65*(stone.rg-.5);
  st.y += .29*sin(st.x*.73)+.17*st.x;
  float first = 9., second = 9.;
  vec3 tint = vec3(.5);
  for (int y=-1; y<=1; y++) for (int x=-1; x<=1; x++) {
    vec2 cell = floor(st)+vec2(float(x),float(y));
    vec3 seed = tbHash3(cell);
    vec2 rel = cell+.12+.76*seed.xy-st;
    float dist = dot(rel,rel);
    if (dist < first) { second = first; first = dist; tint = seed; }
    else second = min(second,dist);
  }
  float joint = 1.-smoothstep(.01,.27,second-first);
  float detailK = 1.-smoothstep(.15,.52,max(length(strataX),length(strataY)));
  float fissure = joint*detailK;
  vec3 rockTint = mix(vec3(.136,.123,.108),vec3(.43,.24,.12),uDunes);
  float mottling = .86+1.7*(stone.r-.5)+.88*(tint.z-.5)*detailK;
  albT = mix(albT,rockTint*max(.16,mottling)*(1.-.71*fissure),bank);
  ao *= 1.-bank*.65*fissure;
  rough = mix(rough,.84,bank);
  nW = normalize(nW+bank*(tint-.5)*detailK*.84);
}
#endif
#ifdef RAIL_VERGE
  // Powder thrown off the plough runs beyond the ballast toe. Fade it
  // with the very same weights that grade the ground, including at a
  // turnout. Use the existing noise fetches and leave ruts and ice clear.
  float pile = smoothstep(.04,1.,vVerge + (nzF.r-.5)*min(.41,vVerge));
  pile *= snowCover*(1.-iceF)*(1.-.8*rut)*(.82-.15*slushF);
  float drift = .738 + .18*(nz.g-.5) + .13*(nzF.r-.5);
  albT = mix(albT,vec3(.974,.998,1.022)*drift,pile);
  rough = mix(rough,.74,pile);
  ao = mix(ao,.97,pile);
  nW = normalize(mix(nW, Ng, .7*pile));
  powder = max(powder,pile);
#endif
if (uDebug > 0.5) albT = vec3(tr.r, tr.g, tr.a) * 0.8;
diffuseColor.rgb = albT;
float tbRough = rough;
float tbAO = ao * (1.0 - 0.45 * clamp(rut * 1.3, 0.0, 1.0) * soft01); // art review: sky occlusion inside ruts/prints (reads in shade too)
vec3 tbNw = nW;
`;

export const FRAG_ROUGH = /* glsl */ `float roughnessFactor = tbRough;`;
export const FRAG_NORMAL = /* glsl */ `normal = normalize((viewMatrix * vec4(tbNw, 0.0)).xyz);`;
export const FRAG_AO = /* glsl */ `
reflectedLight.indirectDiffuse *= tbAO;
reflectedLight.indirectSpecular *= computeSpecularOcclusion(max(dot(geometryNormal, geometryViewDir), 0.0), tbAO, material.roughness);
reflectedLight.directDiffuse *= mix(1.0, tbAO, 0.35) * (1.0 - 0.8 * tbTrShadow);
reflectedLight.directSpecular *= 1.0 - 0.9 * tbTrShadow;
#ifdef WINTER_SURFACE
  frostLight(vWPos.xz, Ng, geometryViewDir, powder, tbGlint,
    reflectedLight.directDiffuse, reflectedLight.indirectDiffuse, reflectedLight.directSpecular);
#endif
`;

/** Max road crossings the apron repeats the map's trail field along (art/apron.js, world/edge-extend.js). */
export const APRON_MAX_CROSSINGS = 16;
/**
 * Scenery apron only: the trail field (wheel ruts, berms, trampled grass) comes from the MAP's trail targets. A point
 * on a road that leaves the map reads the map texel `crossingSource` (world/edge-extend.js) picks: mirrored back and
 * forth over the last uXPeriod m inside the map along the road, at the same lateral offset; elsewhere nothing.
 * uTrMap = map W, D, 1/W, 1/D; uXA[i] = boundary point xz + outward unit direction; uXB[i] = (half width, side, cos).
 */
export const APRON_TRAIL = /* glsl */ `
uniform vec4 uTrMap;
uniform vec4 uXA[${APRON_MAX_CROSSINGS}];
uniform vec3 uXB[${APRON_MAX_CROSSINGS}];
uniform int uXN;
uniform float uXPeriod;
// the mapping is found once per vertex / fragment (the first lookup) and applied as a local affine map to the
// neighbour lookups (rut normals, self-shadow march): dsrc = dp - d * k * (g . dp)
vec2 gXUV, gXSrc, gXD, gXG; float gXK, gXW; bool gXSet = false;
void apronXMap(vec2 uv) {
  vec2 p = uv * uMap.xy + uOrigin;
  gXUV = uv; gXW = 0.0; gXSet = true;
  // inside the map (the seam strip): the map's own texel, so the strip sinks into the map's ruts with it
  vec2 inn = min(p, uTrMap.xy - p);
  if (min(inn.x, inn.y) >= 0.0) { gXSrc = p; gXD = vec2(1.0, 0.0); gXG = vec2(0.0); gXK = 0.0; gXW = 1.0; return; }
  for (int i = 0; i < ${APRON_MAX_CROSSINGS}; i++) {
    if (i >= uXN) break;
    vec2 e = uXA[i].xy, d = uXA[i].zw, r = p - e;
    float l = d.x * r.y - d.y * r.x, hw = uXB[i].x;
    if (abs(l) > hw) continue; // (a slanted road's band reaches past the edge behind e on one side)
    float sd = uXB[i].y;
    vec2 g = sd < 0.5 ? vec2(0.0, -1.0) : sd < 1.5 ? vec2(1.0, 0.0) : sd < 2.5 ? vec2(0.0, 1.0) : vec2(-1.0, 0.0);
    float past = sd < 0.5 ? -p.y : sd < 1.5 ? p.x - uTrMap.x : sd < 2.5 ? p.y - uTrMap.y : -p.x;
    float u = past / uXB[i].z;
    if (u < 0.0) continue;
    float m = mod(u, 2.0 * uXPeriod), t = uXPeriod - abs(m - uXPeriod);
    gXSrc = p - (u + t) * d; gXD = d; gXG = g;
    gXK = (m < uXPeriod ? 2.0 : 0.0) / uXB[i].z;
    gXW = clamp(hw - abs(l), 0.0, 1.0);
    return;
  }
}
vec2 apronSrcUV(vec2 uv) {
  if (!gXSet) apronXMap(uv);
  vec2 dp = (uv - gXUV) * uMap.xy;
  return (gXSrc + dp - gXD * gXK * dot(gXG, dp)) * uTrMap.zw;
}
vec4 apronTrail(vec2 uv) { vec2 t = apronSrcUV(uv); return gXW > 0.0 ? textureLod(tTrail, t, 0.0) * gXW : vec4(0.0); }
`;
export const APRON_FLAT = /* glsl */ `
vec4 apronFlat(vec2 uv) { vec2 t = apronSrcUV(uv); return gXW > 0.0 ? textureLod(tFlat, t, 0.0) * gXW : vec4(0.0); }
`;
