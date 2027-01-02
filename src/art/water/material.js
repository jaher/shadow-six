/**
 * Water surface material (GLSL3 ShaderMaterial, linear HDR output — tone mapping happens in OutputPass).
 * One material per body; shared textures/uniform objects are passed in by WaterSystem.
 * All animated terms are periodic in the shader clock `time` (wrapped on the CPU to TIME_LOOP s), so long
 * sessions never shear or lose precision.
 */
import * as THREE from 'three';
import { WIND_GLSL, WIND_UNIFORMS } from '../../world/wind.js';
import { DRY_HULL_GLSL } from './hulls.js';

/** Shader clock period (s); equals the FFT loop period. Every speed/period below divides it. */
export const TIME_LOOP = 256;

const COMMON = /* glsl */`
uniform float time, level, bodyType, dispScaleA, dispScaleB, patchA, patchB, surfAmp, surfLen, surfPeriod;
uniform vec4 bodyBounds, rippleArea;
uniform sampler2D bodyTex, dispA, dispB, rippleTex;
const float PI = 3.14159265, TL = ${TIME_LOOP.toFixed(1)};
${DRY_HULL_GLSL}
vec4 bodyAt(vec2 xz){ return texture(bodyTex, (xz - bodyBounds.xy)/bodyBounds.zw); }
// shoaling surf: crests follow depth contours and run toward the shore; returns (height, breaking foam)
vec2 surf(float depth, float t){
  if (surfAmp <= 0.0 || depth < -0.6) return vec2(0.0);
  float d = max(depth, 0.0);
  float ph = 2.0*PI*(t/surfPeriod + d/surfLen);
  float shoal = pow(clamp(3.0/(d+0.35), 0.0, 3.0), 0.25);          // Green's law-ish amplitude growth
  float a = surfAmp*shoal*smoothstep(-0.6, 0.15, depth)*(1.0 - smoothstep(3.0, 7.0, d));
  float breakAt = 1.6*a;                                             // H/d ~ 0.78
  float crest = pow(0.5 + 0.5*sin(ph), 3.0);
  float broken = 1.0 - smoothstep(breakAt*0.6, breakAt*1.6, d);
  a *= mix(1.0, 0.55, broken);                                       // energy lost after breaking
  float foam = crest*broken*smoothstep(-0.3, 0.1, depth);
  return vec2(a*crest, foam);
}`;

export const WATER_VS = /* glsl */`
${COMMON}
out vec3 vWorld; out vec2 vXZ; out vec4 vBody; out float vSurfFoam; out float vViewZ, vWaveWeight; out vec2 vHullShift;
void main(){
  vec4 wp = modelMatrix*vec4(position, 1.0);
  vec2 xz = wp.xz;
  vec4 body = bodyAt(xz);
  vec3 d = vec3(0.0);
  if (bodyType > 1.5) {
    float att = clamp(body.a/5.0, 0.0, 1.0);
    d = texture(dispA, xz/patchA).xyz*dispScaleA*att + texture(dispB, xz/patchB).xyz*dispScaleB*(0.3+0.7*att);
  } else if (dispScaleB > 0.0) {
    d = texture(dispB, xz/patchB).xyz*dispScaleB;
  }
  vec2 s = surf(body.a, time);
  d.y += s.x;
  // Share this frame's hull footprint with the mirror, including pitch and turn.
  vHullShift = vec2(0.);
  vWaveWeight = dryN > 0 ? 1.0 - dryCalm(wp.xyz, vHullShift) : 1.0;
  d *= vWaveWeight;
  // interactive ripples feed the normals only (fragment shader): no vertex aliasing on the 0.75 m grid
  wp.xyz += d;
  vWorld = wp.xyz; vXZ = xz; vBody = body; vSurfFoam = s.y;
  vec4 mv = viewMatrix*wp; vViewZ = mv.z;
  gl_Position = projectionMatrix*mv;
}`;

export const WATER_FS = /* glsl */`
${COMMON}
#include <packing>
${WIND_GLSL}
in vec3 vWorld; in vec2 vXZ; in vec4 vBody; in float vSurfFoam; in float vViewZ, vWaveWeight; in vec2 vHullShift;
uniform sampler2D bodyTex2, nrmA, nrmB, detailTex, foamTex, causticsTex, sceneColor, sceneDepth, reflTex, envTex;
uniform sampler2DShadow sunShadow; uniform mat4 sunShadowMat; uniform float shadowOn, shadowBias; uniform vec2 shadowTexel;
uniform vec2 resolution; uniform mat4 projInv, camWorld, reflMatrix, viewMat;
uniform float uOrtho, camNear, camFar, slopeA, slopeB, detailScale, causticsPatch, causticsStrength, reflEnabled, envIntensity;
uniform float refrStrength, roughness, sssStrength, foamScale, shoreFoamDepth, iceWidth, flowPeriod, fogOn, fogNear, fogFar;
uniform float rippleTexel, reflDistort, fadeDepth, envRot, night, shoreFoam, foamAmount, sheen, directFrac, maskCut, sheenCap, glitter;
uniform float lockWater, moat;
uniform float reflUnbias;   // 1: the planar lookup offset by the ripples' tilt only, not by the level surface's own view-space up (a body's opt-in)
uniform vec2 flowDir; uniform int dbg;
uniform vec3 plPos[4], plCol[4]; uniform int plCount;
uniform vec3 sunDir, sunColor, skyIrr, absorb, scatterColor, foamColor, fogColor, iceColor;
uniform vec3 iceFree[4]; // (x, z, radius m): open water kept free of the shore ice (M3: where the dam's water lands)
uniform vec4 calmRect[4]; // (x0, z0, x1, z1): sheltered water, no wind whitecaps (a moat, a basin behind its mole); x1 <= x0: unused
// submerged divers (WaterSystem.setSubmerged): depth mask (R = their gl_FragCoord.z, 1 = none; G = selected), on/off,
// look (absorption scale, view-path cap m, rim strength, blur px at zoom 1), screen box (uv min / max) they are in
uniform sampler2D subMask; uniform float subOn; uniform vec4 subLook, subBox;
vec3 worldAt(vec2 uv, float d){ vec4 v = projInv*vec4(uv*2.0-1.0, d*2.0-1.0, 1.0); v /= v.w; return (camWorld*v).xyz; }
// view-space z of a depth-buffer value (the water pass compares a diver's mask depth with the scene's)
float viewZOf(float d){ return uOrtho > 0.5 ? -(camNear + d*(camFar - camNear)) : (camNear*camFar)/((camFar - camNear)*d - camFar); }
vec3 envLookup(vec3 r){
  float a = atan(r.z, r.x) + envRot;
  vec2 uv = vec2(a/(2.0*PI) + 0.5, asin(clamp(r.y, -1.0, 1.0))/PI + 0.5);
  return texture(envTex, uv).rgb*envIntensity;
}
// Find the reflection of the facing bank in the depth/colour already
// captured for refraction. The shore field seeds the distance. Project
// back onto the same ray three times, rejecting foreground, submerged
// and off-screen samples. This path never rerenders the scene on Low.
vec4 lockReflection(vec2 uv, vec3 V, vec3 N, float shore) {
  vec3 ray = mat3(viewMat) * reflect(-V, N);
  if (ray.z > -.12) return vec4(0.);
  vec2 stepUV = .5 * ray.xy / vec2(projInv[0][0], projInv[1][1]) +
    (uv - .5) * ray.z;
  // A sightline down a curtain can reach the next bastion. The same
  // three taps cover it, with distance tolerance for unresolved leaves.
  float farBank = mix(6., 22., moat);
  float t = clamp(shore*1.25 + .04, .065, 4.);
  float z = 0.;
  vec2 at = uv;
  for (int i=0; i<3; i++) {
    at = uv + stepUV*t / max(.05, -vViewZ-ray.z*t);
    z = viewZOf(textureLod(sceneDepth, at, 0.).r);
    if (i<2) t = clamp((z - vViewZ)/ray.z, .04, farBank);
  }
  vec2 edge = min(at, 1.-at);
  float dz = abs(z - vViewZ - ray.z*t);
  float y = t * dot(ray,viewMat[1].xyz);
  float border = mix(.05,.004,moat);
  float slack = 1. + moat*.07*t*t;
  float hit = smoothstep(0.,border,min(edge.x,edge.y)) * smoothstep(.005*(1.-moat),mix(.055,.011,moat),y)
    * (1.-smoothstep(.04,.26,dz/slack)) * (1.-smoothstep(farBank - mix(1.,9.,moat),farBank,t));
  return vec4(textureLod(sceneColor, at, 0.).rgb, hit);
}
// sun visibility from the engine's PCF shadow map (3x3 taps); 1 outside the shadow frustum
float sunVis(vec3 wp, float soft){
  if (shadowOn < 0.5) return 1.0;
  vec4 sc = sunShadowMat*vec4(wp, 1.0); vec3 c = sc.xyz/sc.w;
  if (c.x < 0.0 || c.y < 0.0 || c.x > 1.0 || c.y > 1.0 || c.z > 1.0) return 1.0;
  float s = 0.0;
  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++)
    s += texture(sunShadow, vec3(c.xy + vec2(i, j)*shadowTexel*soft, c.z - shadowBias));
  return s/9.0;
}
// two-phase flow-mapped sampling (Vlachos 2010), phase offset o; periodic in time (flowPeriod divides TL)
vec4 flowTex(sampler2D t, vec2 xz, vec2 flow, float scale, float per, float o){
  float p0 = fract(time/per + o), p1 = fract(time/per + o + 0.5);
  float w = abs(1.0 - 2.0*p0);
  vec4 a = texture(t, (xz - flow*p0*per)/scale);
  vec4 b = texture(t, (xz - flow*p1*per)/scale + 0.37);
  return mix(b, a, w);
}
float ggx(float NH, float a){ float a2 = a*a; float d = NH*NH*(a2 - 1.0) + 1.0; return a2/(PI*d*d); }
// three uniform randoms per glitter cell (hash without sine: stable for cell ids up to ~1e5)
vec3 glitHash(vec2 p){ vec3 q = fract(p.xyx*vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yxz + 33.33); return fract((q.xxy + q.yzz)*q.zyx); }
void main(){
  // grid-mask bodies: the mesh is the component's bounding box; drop texels well outside the water cells
  if (texture(bodyTex, (vXZ - bodyBounds.xy)/bodyBounds.zw).a < maskCut) discard;
  // no water inside a floating hull (raft, rowboat…): its waterline plan is cut out (art/water/hulls.js)
  if (dryN > 0 && dryHull(vWorld)) discard;
  vec2 suv = gl_FragCoord.xy/resolution;
  vec3 V = uOrtho > 0.5 ? normalize(camWorld[2].xyz) : normalize(cameraPosition - vWorld);
  vec2 flow = vBody.rg;
  float speed = length(flow);
  bool river = bodyType > 0.5 && bodyType < 1.5;
  float shoreD = texture(bodyTex2, (vXZ - bodyBounds.xy)/bodyBounds.zw).r;   // metres to bank/obstacle
  float footprint = length(fwidth(vXZ));                                       // metres per pixel
  vec4 nz = texture(foamTex, vXZ/13.0);                                        // b: tileable fbm noise
  // ---------------------------------------------------------------- normal
  vec2 slope = vec2(0.0); float whitecap = 0.0;
  if (bodyType > 1.5) {
    vec4 a = texture(nrmA, vXZ/patchA), b = texture(nrmB, vXZ/patchB);
    slope = a.rg*slopeA + b.rg*slopeB; whitecap = max(a.b, b.b*0.7);
  } else if (river) {
    vec3 s = flowTex(nrmB, vXZ, flow, patchB, flowPeriod, 0.0).rgb;
    // Calm silky Parisian river swells (no harsh diagonal broad brush-stroke bands!)
    slope = s.rg*slopeB*(0.32 + 0.22*min(speed, 2.0));
  } else {
    slope = texture(nrmB, vXZ/patchB).rg*slopeB;
  }
  vec3 dn = river ? flowTex(detailTex, vXZ, flow, 3.0, flowPeriod, 0.25).rgb*2.0 - 1.0
          : (texture(detailTex, vXZ/5.0 - floor(uWindA.xy*5.8 + 0.5)/TL*time).rgb + texture(detailTex, vXZ/2.3 - floor(uWindA.xy*4.5 + vec2(-uWindA.y, uWindA.x)*1.5 + 0.5)/TL*time).rgb - 1.0);
  // step 4w: gusts darken/roughen the surface in travelling patches (cat's paws); stronger wind, rougher chop
  vec4 wS = windSample(vXZ);
  float windK = windStr(wS), gustW = min(wS.z, 1.2);
  slope += dn.rg*detailScale*(river ? (0.5 + 0.6*min(speed, 2.0)) : 1.0)*(0.75 + 0.6*windK + 1.3*gustW);
  // interactive ripples (normals only)
  vec2 ruv = (vXZ - rippleArea.xy)*rippleArea.w;
  float rFoam = 0.0;
  if (all(greaterThan(ruv, vec2(0.0))) && all(lessThan(ruv, vec2(1.0)))) {
    float e = rippleTexel, cell = rippleArea.z*e;
    float hx = texture(rippleTex, ruv + vec2(e, 0.)).r - texture(rippleTex, ruv - vec2(e, 0.)).r;
    float hz = texture(rippleTex, ruv + vec2(0., e)).r - texture(rippleTex, ruv - vec2(0., e)).r;
    vec2 edge = min(ruv, 1.0 - ruv);
    float win = smoothstep(0.0, 0.05, min(edge.x, edge.y));
    slope += clamp(vec2(hx, hz)/(2.0*cell), -1.5, 1.5)*win;
    vec4 rp = texture(rippleTex, ruv);
    rFoam = (rp.b + rp.a*1.2)*win; // wash / splash foam + boat wake-crest lines (the Kelvin V arms)
  }
  // surf slope from the analytic shoaling wave (finite difference across the depth field)
  if (surfAmp > 0.0) {
    float st = 0.35;
    float h0 = surf(vBody.a, time).x;
    float hxs = surf(bodyAt(vXZ + vec2(st, 0.)).a, time).x, hzs = surf(bodyAt(vXZ + vec2(0., st)).a, time).x;
    slope += vec2(hxs - h0, hzs - h0)/st;
  }
  // large-scale surface variation: calm slicks vs. wind-ruffled patches (cat's paws), advected with the current
  // (two-phase flow map: bounded offsets, no shear over long sessions)
  float patchN = flowTex(foamTex, vXZ + vec2(3.0, 2.0)/TL*time*41.0, flow*0.8, 41.0, 8.0, 0.1).g;
  float ruffle = smoothstep(0.25, 0.8, patchN);
  float rough = mix(river ? 0.62 : 0.45, river ? 1.08 : 1.35, ruffle) + vBody.b*0.6;
  slope *= rough;
  // slope variance the pixel cannot resolve (mip-averaged normals) → widened lobe + reflection spread (Toksvig-like)
  float sig = clamp(0.03 + 0.05*log2(1.0 + footprint*10.0), 0.0, 0.25)*(0.4 + 0.8*ruffle)*sheen;
  vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));
  vec3 nV = mat3(viewMat)*N;
  // ---------------------------------------------------------------- depth, refraction, absorption
  float fragZ = gl_FragCoord.z;
  float d0 = texture(sceneDepth, suv).r;
  vec3 bed0 = worldAt(suv, d0);
  float col0 = d0 >= 0.99999 ? 50.0 : max(level - bed0.y, 0.0);          // vertical water column here
  float path0 = d0 >= 0.99999 ? 50.0 : length(bed0 - vWorld);
  // At a depth discontinuity the flat component of the normal displaced
  // the distant bed much farther than the near swimmer. A second copy of
  // the limb appeared above the first. Bend nearby rays by surface tilt
  // about the level plane, using one path cap across the masked body.
  float closeView = (1.-uOrtho)*(1.-smoothstep(5.,16.,-vViewZ));
  vec2 tilt = nV.xy - viewMat[1].xy*(.93*closeView);
  float cap = mix(3., .95, closeView);
  vec2 ruvR = dbg == 5 ? suv : suv + tilt*refrStrength*clamp(path0, 0., cap)/3.0*vec2(resolution.y/resolution.x, 1.0);
  float dR = texture(sceneDepth, ruvR).r;
  if (dR < fragZ) { ruvR = suv; dR = d0; }                                   // foreground leak guard
  vec3 bedR = worldAt(ruvR, dR);
  float colR = dR >= 0.99999 ? 50.0 : max(level - bedR.y, 0.0);
  float pathR = dR >= 0.99999 ? 50.0 : length(bedR - vWorld);
  vec3 bed = texture(sceneColor, ruvR).rgb;
  float causF = 1.0;   // the caustic light on what is seen there (the bed, a fish's back, the diver's)
  vec3 bedRaw = bed;
  float sunUp = max(sunDir.y, 0.05);
  float visS = sunVis(vWorld, 1.5);                                           // surface in the shadow of piers, hulls, cliffs
  // caustics projected along the refracted sun ray onto the bed, blocked by the shadow map (W-B graft),
  // advected with the current in rivers (two-phase), blurred with depth
  if (causticsStrength > 0.0 && colR < 30.0 && dbg != 4) {
    vec3 Lr = refract(-sunDir, vec3(0.0, 1.0, 0.0), 0.75);
    vec2 cxz = bedR.xz - Lr.xz/max(-Lr.y, 0.2)*colR;
    float lod = clamp(log2(1.0 + colR*0.5), 0.0, 4.0);
    float c;
    if (river) {
      float p0 = fract(time/flowPeriod), w = abs(1.0 - 2.0*p0), p1 = fract(p0 + 0.5);
      c = mix(textureLod(causticsTex, (cxz - flow*p1*flowPeriod)/causticsPatch + 0.37, lod).r,
              textureLod(causticsTex, (cxz - flow*p0*flowPeriod)/causticsPatch, lod).r, w);
      c = 0.5*(c + textureLod(causticsTex, (cxz - flow*p0*flowPeriod)*0.61/causticsPatch + 0.3, lod).r*w
                 + textureLod(causticsTex, (cxz - flow*p1*flowPeriod)*0.61/causticsPatch + 0.7, lod).r*(1.0 - w));
    } else {
      c = 0.5*(textureLod(causticsTex, cxz/causticsPatch, lod).r + textureLod(causticsTex, cxz/causticsPatch*0.61 + 0.3, lod).r);
    }
    float visB = sunVis(bedR + sunDir*0.15, 2.5);
    float amt = causticsStrength*smoothstep(0.03, 0.35, colR)*exp(-colR*0.25)*smoothstep(0.02, 0.2, sunDir.y)*visB
      *directFrac*(1.0 - 0.85*night);   // caustics modulate only the direct (sun/moon) share of the bed light
    causF = 1.0 + amt*(c - 1.0);
    bed *= causF;
  }
  // Beer-Lambert: light goes down the column (sun path) and back up the view path
  // night murk (art direction): the bed fades faster at night so harbours read as dark mirrors with lamp glints
  vec3 sig_a = absorb*mix(1.0, 2.2, night);
  vec3 T = exp(-sig_a*(pathR + colR/sunUp*0.5));
  vec3 Tv = exp(-sig_a*pathR*1.3);
  vec3 lightIn = (skyIrr + sunColor*sunUp*mix(0.4, 1.0, visS))/PI;
  vec3 inscatter = scatterColor*lightIn*(1.0 - Tv);
  vec3 refr = bed*T + inscatter;
  // ---------------------------------------------------------------- a diver under the surface (art/swim-pose.js)
  // Seen through the water like the bed (refracted, tinted, a slight blur) but as if under at most subLook.y m of it,
  // with the absorption scaled by subLook.x — readable at game zoom (user 2026-10-11 "he should be visible clearly
  // when under water") — plus a soft rim of scattered light round his silhouette (stronger while he is selected).
  float subCov = 0.0, subRim = 0.0, subSel = 0.0, subHere = 0.0; vec3 subCol = vec3(0.0);
  if (subOn > 0.5 && all(greaterThan(suv, subBox.xy)) && all(lessThan(suv, subBox.zw))) {
    // (his depth matches the scene's there: nothing else in front of him; view-space z, cheaper than world points)
    float m0 = texture(subMask, suv).r;   // he is the nearest thing right under this surface point (no refraction)
    subHere = m0 < 1.0 && abs(viewZOf(m0) - viewZOf(d0)) < 0.08 ? 1.0 : 0.0;
    vec2 px = 1.0/resolution;
    float rpx = subLook.w*(1.-.55*closeView)*clamp(0.035/max(footprint, 1e-4), 0.5, 3.0);
    vec3 dsum = vec3(0.0); float dn = 0.0, ring = 0.0, mdep = 0.0, c0 = 0.0;
    for (int i = 0; i < 17; i++) {
      float a = float(i)*0.7853982, r = i == 0 ? 0.0 : i < 9 ? rpx : rpx*2.6;
      vec2 uv = ruvR + vec2(cos(a), sin(a))*r*px;
      vec2 m = texture(subMask, uv).rg;
      if (m.r >= 1.0) continue;
      if (abs(viewZOf(m.r) - viewZOf(texture(sceneDepth, uv).r)) > 0.08) continue;   // something else in front of him
      if (i == 0) c0 = 1.0;
      if (i < 9) { dsum += texture(sceneColor, uv).rgb; dn += 1.0; mdep += m.r; subSel = max(subSel, m.g); }
      else ring += 1.0;
    }
    float under = dn > 0.0 ? max(level - worldAt(ruvR, mdep/dn).y, 0.0) : 0.0;   // how deep that part of him is
    subCov = dn/9.0;
    // only round him: not on him, and not in the narrow gaps between his own legs / arm and body (both sides covered)
    float rr = ring/8.0;
    subRim = (1.0 - c0)*clamp(rr + subCov, 0.0, 1.0)*(1.0 - smoothstep(0.45, 0.7, rr));
    if (dn > 0.0) {
      float pathD = max(min(under/max(abs(V.y), 0.35), subLook.y), 0.12);  // even a fin out of 25 cm shallows: in the water
      vec3 sa = sig_a*subLook.x;
      vec3 Td = exp(-sa*(pathD + min(under, subLook.y)/sunUp*0.5));
      // (a dark shape under the water: his own colour taken down, so the black suit reads against a dark river bed)
      // (the same composite as the bed and the fish — refraction, caustics, absorption, in-scatter — but as if under at
      // most subLook.y m of water, so the player can follow him wherever he swims)
      subCol = dsum/dn*causF*Td*0.42 + scatterColor*lightIn*(1.0 - exp(-sa*pathD*1.3));
      refr = mix(refr, subCol, subCov);
    }
  }
  // ---------------------------------------------------------------- reflection
  // three sub-pixel facets (N and N tilted by ±sig toward/away from the viewer and sideways): unresolved ripples
  // reflect brighter sky from lower elevations — rivers at game distance read as water, not flat paint
  vec2 vh = normalize(V.xz + 1e-4);
  vec3 tA = normalize(vec3(vh.x, 0.0, vh.y)), tB = vec3(-tA.z, 0.0, tA.x);
  vec3 Ns[3]; Ns[0] = N; Ns[1] = normalize(N + (tA*0.8 + tB*0.6)*sig*2.0); Ns[2] = normalize(N + (-tA*0.8 + tB*0.6)*sig*2.0);
  vec3 planar = vec3(0.0); float planarA = 0.0;
  if (reflEnabled > 0.) {
    vec2 at = vWorld.xz + vHullShift;
    vec4 rp = reflMatrix*vec4(at.x, level, at.y, 1.0);
    // Half the difference between the perturbed and flat reflection rays.
    // A level surface has zero offset at every pitch. This displacement is
    // bounded by one, so it stays inside the ripple allowance of the crop.
    vec2 offset = nV.xy;
    if (reflUnbias > 0.5) {
      vec3 delta = N * dot(N, V) - vec3(0., V.y, 0.);
      // Mirror flips world Y and screen X. Equal slopes cover equal pixel
      // distances even when the fold opens or the aspect ratio changes.
      delta.y = -delta.y;
      offset = (mat3(viewMat) * delta).xy * vec2(-1., 1.);
      offset *= min(resolution.x, resolution.y) / resolution;
      float width = clamp(1.5 * footprint, .08, .45);
      offset *= vWaveWeight * smoothstep(0., width, min(shoreD, path0));
    }
    vec2 uv = rp.xy / rp.w + offset * reflDistort;
    // A cached view can fall just outside the target. Extend the last
    // few texels by reflection, fading only *outside* the valid image.
    // Fading inside puts a bright strip of sky under bridges at both
    // screen edges, even with a stationary camera and perfectly still water.
    vec2 edge = min(uv, 1. - uv);
    vec4 pl = texture(reflTex, 1. - abs(1. - abs(uv)));
    planar = pl.rgb;
    planarA = pl.a * reflEnabled * smoothstep(-.012, 0., min(edge.x, edge.y));
  }
  float nearLock = lockWater * (1.-uOrtho) * (1.-smoothstep(7.,15.,-vViewZ));
  if (nearLock > 0. && planarA < .95 && V.y < .68) {
    // Capillary waves flatten directly against the masonry. At a
    // grazing angle an upward-facing ripple can otherwise reflect a
    // ray *below* the water as bright sky, even inside the wall.
    float margin = moat*(1.-smoothstep(.018,.138,col0));
    vec3 bankN = moat > .5 ? normalize(mix(N,vec3(0.,1.,0.),margin)) : N;
    vec4 edge = lockReflection(suv, V, bankN, shoreD);
    // Where the mirror ray misses at a grazing angle, the refraction
    // sample on a shallow bank is a closer match than open sky.
    float heel = moat*(1.-smoothstep(.135,.245,col0))*(1.-smoothstep(1.82,3.0,path0));
    float fill = (1.-edge.a)*heel;
    edge.rgb = (edge.rgb*edge.a + bedRaw*fill)/max(.0001,edge.a+fill);
    edge.a += fill;
    float k = nearLock*edge.a*(1.-smoothstep(.39,.68,V.y));
    float f = k*(1.-planarA);
    planar = (planar*planarA + edge.rgb*f) / max(.0001, planarA + f);
    planarA += f;
  }
  vec3 col = vec3(0.0), refl = vec3(0.0); float Favg = 0.0;
  for (int i = 0; i < 3; i++) {
    float NVi = max(dot(Ns[i], V), 0.0);
    float Fi = (0.02 + 0.98*pow(1.0 - NVi, 5.0))*(1.0 - 0.85*subCov);   // (his dark shape not washed out by the sky)
    if (river) Fi = min(Fi, 0.42); // keep deep olive-slate river depth readable even at low grazing bank cameras!
    vec3 Ri = reflect(-V, Ns[i]); Ri.y = abs(Ri.y);
    vec3 sky = envLookup(Ri);
    // Walls obscure most of the low sky in an enclosed basin.
    sky *= 1. - lockWater * (.42+.36*(1.-smoothstep(.0,1.8,shoreD))) * (1.-smoothstep(.08,.73,Ri.y));
    vec3 ri = mix(sky, planar, planarA);
    if (river) ri = mix(scatterColor * 1.35, ri, 0.64);
    col += mix(refr, ri, Fi)/3.0; refl += ri/3.0; Favg += Fi/3.0;
  }
  float NV = max(dot(N, V), 0.0);
  // ---------------------------------------------------------------- sun glint: capped sheen + sparse sparkles, crest SSS
  // The orthographic camera has ONE view direction for the whole screen, so the sun's mirror lobe on the resolved wave
  // normal lands on every pixel at once: facing the sun at its mirror angle (yaw 45 under the 40° NW sun of M13-M16)
  // the narrow GGX (peak ~2 HDR on calm water) turned whole canals and harbours into one white sheet. Split instead:
  //  - facets: the resolved waves + capillary ripples (amplified detail normals and a drifting 1-2 m wave-group field,
  //    slope sd ~0.15, a breeze; carried by a river's current) that cluster the glitter;
  //  - sheen: the glints the pixel cannot resolve, a slightly wider lobe on those facets (a river's and the sea's own
  //    waves lead, so flow streaks and swell keep their shape), soft-capped at sheenCap x the sun: it silvers the water
  //    round the sparkle clusters and never whitens it. A lake takes 1/5 of the lobe (calm water: faint away from the
  //    mirror direction), a river ~1/2 (its flow streaks), the sea all of it and a 2x cap (its swell stays readable);
  //  - sparkles: world-anchored cells (>= 2.5 px, as the snow glints) whose facet adds a random tilt; only facets that
  //    mirror the sun within ~2° catch it, so the glint is a sparse field of bright points that thins out away from
  //    the mirror direction. Each lives 0.2 s and fades in and out (twinkle).
  vec3 L = normalize(sunDir);
  vec3 H = normalize(L + V);
  float NL = max(dot(N, L), 0.0);
  float a = sqrt(roughness*roughness + sig*sig*0.5);
  float FH = 0.02 + 0.98*pow(1.0 - max(dot(L, H), 0.0), 5.0);
  // (foamTex g/b: fbm noise, mean 0.41 / 0.5, sd ~0.19 / 0.18)
  vec4 g1 = river ? flowTex(foamTex, vXZ, flow, 1.9, flowPeriod, 0.3) : texture(foamTex, vXZ/1.9 + vec2(7.0, 5.0)/TL*time);
  vec4 g2 = river ? flowTex(foamTex, vXZ + 0.34, flow, 0.83, flowPeriod, 0.7) : texture(foamTex, vXZ/0.83 - vec2(4.0, 9.0)/TL*time + 0.41);
  vec2 grp = (g1.gb - vec2(0.41, 0.5))*0.7 + (g2.bg - vec2(0.5, 0.41))*0.35;
  vec2 capl = (dn.rg*0.3 + grp)*(0.6 + 0.8*ruffle)*(bodyType > 0.5 ? 0.6 : 1.0);
  vec2 gsl = slope + capl;
  vec3 gnG = normalize(vec3(-slope.x - capl.x*(bodyType > 0.5 ? 0.35 : 1.0), 1.0, -slope.y - capl.y*(bodyType > 0.5 ? 0.35 : 1.0)));
  bool sea = bodyType > 1.5;
  float raw = ggx(max(dot(gnG, H), 0.0), sqrt(a*a + 0.0036))*FH*(sea ? 0.25 : river ? 0.12 : 0.05)/max(NV, 0.05)*NL;
  float sc = sheenCap*(sea ? 2.0 : 1.0);
  vec3 spec = sunColor*visS*sc*(1.0 - exp(-raw/sc));
  float csz = exp2(ceil(log2(max(footprint*2.5, 1.0/64.0))));
  vec2 cq = vXZ/csz, cid = floor(cq);
  float ph = time*5.0 + glitHash(cid).x;                                      // 5 Hz: 1280 lives per TL (seamless)
  vec3 hg = glitHash(cid + floor(ph)*vec2(17.13, 31.71));
  vec2 gj = sqrt(-2.0*log(max(hg.x, 1e-4)))*vec2(cos(2.0*PI*hg.y), sin(2.0*PI*hg.y))*0.035;
  vec3 gn = normalize(vec3(-gsl.x - gj.x, 1.0, -gsl.y - gj.y));
  float gh = max(dot(gn, H), 0.0), gh2 = max(gh*gh, 1e-4);
  float catchSun = exp(-(1.0 - gh2)/gh2/(2.0*0.035*0.035));                  // sun disc + 2° capillary blur
  float disc = 1.0 - smoothstep(0.1, 0.28, length(fract(cq) - 0.5 - (hg.zx - 0.5)*0.44));
  spec += sunColor*visS*FH*NL*catchSun*disc*sin(PI*fract(ph))*glitter;
  // point lights (lamps, fires, flares): GGX glints stretched by the waves → long night reflections
  float ap = max(a, 0.12);
  for (int i = 0; i < 4; i++) {
    if (i >= plCount) break;
    vec3 Lp = plPos[i] - vWorld; float dd = max(dot(Lp, Lp), 0.25); Lp *= inversesqrt(dd);
    vec3 Hp = normalize(Lp + V); float nh = max(dot(N, Hp), 0.0), nl = max(dot(N, Lp), 0.0);
    spec += plCol[i]/dd*min(ggx(nh, ap)*0.02*0.25/max(NV, 0.1), 200.0)*nl;
  }
  float crest = bodyType > 1.5 ? clamp((vWorld.y - level)*0.9, 0.0, 1.0) : 0.0;
  vec2 lh = normalize(L.xz + 1e-4);
  vec3 sss = scatterColor*sunColor*visS*sssStrength*crest*(0.35 + 0.65*pow(max(dot(vh, -lh), 0.0), 2.0))*sunUp;
  // Sunlit shallows reveal the bed through a turquoise band. Deep
  // channels remain cool and dark. Keep the reflected sky and glints clean.
  float shoal = (1.0-smoothstep(0.2,2.1,col0))*visS*(1.0-night)*(1.0-Favg);
  col *= mix(vec3(.88,.97,1.03),vec3(.87,1.15,1.09),shoal);
  col += spec + sss*(1.0 - Favg)*(1.0+0.45*shoal);
  // ---------------------------------------------------------------- foam (W-B lace + coverage threshold)
  // lace density (uniformly distributed 0..1) at two scales; rivers: advected, stretched along the current into thin
  // streaks; sea/lake: carried by the wave slopes and a slow drift
  float n1 = nz.b;
  float surfF = surfAmp > 0.0 ? surf(bodyAt(vXZ).a, time).y : 0.0;
  float fdens;
  if (river) {
    vec2 fd = speed > 0.02 ? flow/speed : flowDir, fp = vec2(-fd.y, fd.x);
    vec2 q = vec2(dot(vXZ, fd)*0.45, dot(vXZ, fp));                       // along-flow stretch ~2.2x
    vec2 qv = vec2(dot(flow, fd)*0.45, dot(flow, fp));
    fdens = mix(flowTex(foamTex, q, qv, foamScale*0.6, flowPeriod, 0.6).r, flowTex(foamTex, q*2.7 + 0.5, qv*2.7, foamScale*0.6, flowPeriod, 0.85).r, 0.45);
  } else {
    vec2 fuv = vXZ + clamp(slope, -0.3, 0.3)*0.25 + vec2(2.0, 1.0)/TL*time*foamScale;
    fdens = mix(texture(foamTex, fuv/(foamScale*0.63)).r, texture(foamTex, fuv/(foamScale*0.23) + 0.5).r, 0.45);
  }
  float cover = 0.0;
  // sheltered water (calmRect): no whitecaps, no surge or surf, only a thin broken line where it laps a wall or a
  // bank; the open water's foam fades back in over the last 3 m inside the rect's edge (a basin's mouth)
  float calmK = 0.0;
  for (int k = 0; k < 4; k++) { vec4 r = calmRect[k]; if (r.z > r.x) {
    vec2 dd = max(r.xy - vXZ, vXZ - r.zw); calmK = max(calmK, 1.0 - smoothstep(-3.0, 0.0, max(dd.x, dd.y))); } }
  // contact line hugging banks, piers and rocks (distance field), wider and broken on beaches
  float cw = 0.10 + (n1*(bodyType > 1.5 ? 0.5 : 0.3) + (bodyType > 1.5 ? 0.5 : 0.15)*(1.0 - smoothstep(0.3, 1.2, vBody.a)))*(1.0 - 0.85*calmK);
  cover += (1.0 - smoothstep(0.0, cw, shoreD))*0.6*shoreFoam*(1.0 - 0.6*calmK);
  // sea: surge lines running up the beach (periodic: 65 cycles per TL)
  if (bodyType > 1.5) {
    float surge = pow(0.5 + 0.5*sin(shoreD*1.3 - time*(65.0*2.0*PI/TL) + n1*4.0), 6.0)*(1.0 - smoothstep(1.0, 9.0, shoreD))*(1.0 - smoothstep(0.4, 1.8, vBody.a));
    cover += (surge*0.5*shoreFoam + surfF*0.25*smoothstep(0.2, 0.8, n1 + 0.3))*(1.0 - calmK);
  }
  // obstacle wakes / bank turbulence from the bake (rivers), modulated so streaks break up
  cover += vBody.b*(river ? smoothstep(0.1, 0.9, speed)*smoothstep(0.15, 0.75, n1)*0.6 : 0.6);
  cover += smoothstep(0.45, 0.95, whitecap)*0.55*(1.0 - calmK);
  // wind whitecaps (Beaufort 4-5 up), flaring as gust fronts sweep across open water
  cover += smoothstep(0.5, 1.0, windK + gustW*0.5)*smoothstep(0.45, 0.85, nz.b)*(river ? 0.15 : bodyType > 1.5 ? 0.7 : 0.4)*(1.0 - calmK);
  cover *= foamAmount;
  // soft lace edge (wider when the pixel covers more lace cells) and never fully opaque: foam is aerated water
  float foam = smoothstep(1.0 - cover, 1.0 - cover + 0.16 + footprint*0.3, fdens)*mix(0.35, river ? 0.65 : 0.82, smoothstep(0.25, 0.9, cover));
  // The wake simulation measures agitation, not white coverage. Adding
  // it to the bank threshold saturated the entire propeller trail as
  // soon as rFoam passed .5. Keep dark openings even in a fresh crest.
  // Two pressure scales follow the pool, independent of hull rotation.
  vec2 dx = dFdx(vXZ), dy = dFdy(vXZ);
  if (rFoam > .005) {
    vec2 bubbleUV = vXZ/3.4 + vec2(5., -3.)*(time/TL);
    vec4 raft = textureGrad(foamTex, bubbleUV, dx/3.4, dy/3.4);
    vec2 whorl = vXZ/1.18 + raft.gb*.12 + vec2(-11., 8.)*(time/TL);
    float bubbles = textureGrad(foamTex, whorl, dx/1.18, dy/1.18).r;
    float energy = smoothstep(.005, .96, rFoam);
    float grain = .34*raft.r + .28*raft.g + .23*bubbles + .15*fdens;
    float patches = smoothstep(.46 - .14*energy, .77 - .12*energy, grain);
    float wake = energy*(.045 + .76*patches)*foamAmount;
    foam += (1. - foam)*clamp(wake, 0., .82);
  }
  foam *= smoothstep(0.0, 0.04, col0 + vSurfFoam*0.05);
  // night: foam is lit only by moon/sky/lamps and reads as dull grey, never glowing (art-directed ×0.55 albedo)
  vec3 Nd = normalize(mix(N, vec3(0.0, 1.0, 0.0), 0.75));
  vec3 fLight = sunColor*max(dot(Nd, L), 0.0)*visS + skyIrr*0.9;
  for (int i = 0; i < 4; i++) { if (i >= plCount) break; vec3 Lp = plPos[i] - vWorld; float dd = max(dot(Lp, Lp), 0.25);
    fLight += plCol[i]/dd*max(dot(Nd, Lp*inversesqrt(dd)), 0.0)*0.25; }
  vec3 foamLit = foamColor*mix(1.0, 0.55, night)*fLight/PI;
  col = mix(col, foamLit, foam*mix(1.0, 0.7, night));
  // ---------------------------------------------------------------- ice: shore shelf (iceWidth m) or fully frozen (iceWidth >= 1000)
  // shelf (user request 2026-09-30 "the ice transition should be smoother ... more realistic"): one continuous gradient
  // across the shelf instead of two flat bands — snow-covered ice at the bank, wind-swept grey-white ice with drifted
  // snow streaks, thin clear dark ice (bubbles, cracks, gloss), a raised edge with a thin dark wet lip, then slush,
  // frazil and pans breaking into open water; every boundary is warped at three scales so no band keeps a width
  float iceA = 0.0, slushA = 0.0;
  if (iceWidth > 0.0) {
    bool frozen = iceWidth >= 1000.0;
    vec4 drift = texture(foamTex, vXZ/4.3);
    float big = texture(foamTex, vXZ/23.0).g, small = drift.g;
    float nB = texture(foamTex, vXZ/31.0 + 0.13).b, nM = texture(foamTex, vXZ/8.3 + 0.57).b;
    // The A channel carries a frost scan. Keep it still on the ice as the
    // neighbouring foam advects. Bend the grain with the longer pressure ridges.
    vec2 grainUV = vXZ/2.1 + 0.29 + vec2(big, nM)*0.12;
    vec4 grain = texture(foamTex, grainUV);
    float detail = 1. - smoothstep(.009, .058, footprint);
    float frost = (grain.a*255. - 128.)/127. - .5;
    float nS = grain.b;
    float crust = detail * (frost + .32*(drift.a - .75));
    float iw = frozen ? 4.0 : iceWidth;
    float aa = footprint*1.5/iw;                                                   // shelf units per pixel (no shimmer)
    // across-shelf coordinate: 0 at the bank, 0.62 at the (wandering) ice edge
    float u = frozen ? 0.0 : (shoreD + (big - 0.5)*iw*1.1 + (nM - 0.5)*iw*0.8 + (small - 0.5)*0.5)/iw;
    // open water kept free of the shore ice (iceFree: M3, where the dam's water lands)
    for (int k = 0; k < 4; k++) { vec3 f = iceFree[k]; if (f.z > 0.0) u += 12.0/iw*(1.0 - smoothstep(f.z*0.55, f.z, distance(vXZ, f.xy) + (small - 0.5)*1.5)); }
    // drifted snow: long streaks along the wind (fixed NW drift), clumped by the big noise
    vec2 wd = vec2(0.8, 0.6), sq = vec2(dot(vXZ, wd), dot(vXZ, vec2(-wd.y, wd.x)));
    float streak = texture(foamTex, sq/vec2(9.0, 3.4) + 0.41).b*0.7 + nS*0.3;
    float floe = smoothstep(0.35, 0.55, texture(foamTex, vXZ/7.7).g + 0.35 - 0.7*smoothstep(0.65, 1.25, u));
    float ice = frozen ? 1.0 : max(1.0 - smoothstep(0.62 - 0.03 - aa, 0.62 + 0.03 + aa, u), floe*(1.0 - smoothstep(1.2, 1.3 + aa, u)));
    // snow cover thins outward: a broad, noisy ramp (bank -> mid shelf) with streaks reaching further out
    float snowCover = frozen ? smoothstep(0.42, 0.62, big + (small - 0.5)*0.5 + (1.0 - smoothstep(0.0, 3.0, shoreD))*0.4)
                             : 1.0 - smoothstep(0.04, 0.36 + aa, u + (nM - 0.5)*0.34 + (nS - 0.5)*0.12 - smoothstep(0.54, 0.62 + aa, streak)*0.22);
    // clear (young, thin) ice toward the edge: grey-white wind-swept ice in between, no hard line
    float clearK = frozen ? 0.0 : smoothstep(0.22, 0.52 + aa, u + (nB - 0.5)*0.2 + (nS - 0.5)*0.08 - smoothstep(0.56, 0.68 + aa, streak)*0.12);
    float slush = frozen ? 0.0 : (1.0 - smoothstep(0.6, 1.6, u))*(1.0 - ice);
    // frazil: grains and small pans drifting just off the edge
    float frazil = frozen ? 0.0 : smoothstep(0.62, 0.8, texture(foamTex, vXZ/1.3 + 0.7).g*0.7 + nS*0.3)*(1.0 - smoothstep(0.66, 1.5, u))*(1.0 - ice);
    col = mix(col, col*0.78 + foamColor*skyIrr/PI*0.2, slush*0.55);
    col = mix(col, foamColor*skyIrr/PI*0.75, frazil*0.5);
    slushA = max(slush*0.55, frazil*0.5);
    // crack network: cell walls of the lace texture at a large scale, only where a noise mask allows (not a grid)
    float cracks = smoothstep(0.93, 0.985, texture(foamTex, vXZ/11.0 + 0.2).r)*smoothstep(0.45, 0.7, texture(foamTex, vXZ/37.0).b)*0.55;
    float ridges = smoothstep(0.96, 0.99, texture(foamTex, sq/vec2(6.0, 23.0) + 0.83).r)*smoothstep(0.5, 0.75, nB); // pressure ridges
    // Three millimetres of relief over a 2.1 m tile. Positive texture V
    // follows world Z. Filter height differences at the same mip as colour.
    vec2 stepUV = 1. / vec2(textureSize(foamTex, 0));
    vec2 delta = vec2(texture(foamTex, grainUV + vec2(stepUV.x, 0.)).a,
                      texture(foamTex, grainUV + vec2(0., stepUV.y)).a) - grain.a;
    vec2 slopeIce = vec2(small - .5, big - .5)*.12 + vec2(nS - .5, nM - .5)*.05;
    slopeIce += delta * (.003 * 255. / (127.*2.1)) / stepUV * detail * (1. - .7*snowCover);
    vec3 iceN = normalize(vec3(-slopeIce.x, 1., -slopeIce.y));
    float lit = max(dot(iceN, L), 0.0)*visS;
    vec3 snowAlb = vec3(0.36, 0.37, 0.395)*(0.93 + 0.1*small + 0.06*nS);         // matches the bank snow's brightness
    vec3 snowIce = snowAlb*(sunColor*lit + skyIrr)/PI;
    // wind-swept grey-white ice: the ice colour, a little of the water below showing through
    vec3 greyIce = mix(iceColor*(0.4 + 0.07*nM)*(sunColor*lit + skyIrr)/PI, refr*0.6, 0.2 + 0.12*nB);
    // clear dark blue-green ice: the water below through a thin glassy sheet, air bubbles, white cracks
    float bubbles = smoothstep(0.82, 0.92, texture(foamTex, vXZ/0.9 + 0.17).g)*smoothstep(0.35, 0.65, nM)*0.35;
    vec3 clearIce = refr*vec3(0.42, 0.5, 0.52) + iceColor*0.06*skyIrr + bubbles*iceColor*skyIrr/PI;
    vec3 iceLit = mix(greyIce, clearIce, clearK);
    iceLit = mix(iceLit, snowIce, snowCover);
    iceLit = mix(iceLit, iceColor*(sunColor*lit + skyIrr)/PI*1.05, (cracks + ridges*0.6)*(1.0 - snowCover*0.7));
    float glaze = clamp(.5 - crust, 0., 1.);
    iceLit *= 1. + crust * mix(.38, .17, snowCover);
    iceLit = mix(iceLit, snowIce, smoothstep(.16, .48, crust)*.5);
    float gloss = (1.0 - snowCover)*mix(0.45, 1.0, clearK)*(.72 + .56*glaze);
    float Fi = 0.04 + 0.96*pow(1.0 - max(dot(iceN, V), 0.0), 5.0);
    vec3 reflectedIce = mix(envLookup(reflect(-V, iceN)), planar, planarA * clearK * glaze);
    iceLit = mix(iceLit, reflectedIce, min(1., Fi*gloss));
    float width = mix(.175, .07, glaze) + .035*(1. - detail);
    float sunIce = ggx(max(dot(iceN, H), 0.), width)*Fi*.3*gloss*max(dot(iceN, L),0.);
    iceLit += sunColor*visS*sunIce/(1. + sunIce);
    if (!frozen) {
      // raised edge: a lit lip on the ice, a thin dark wet line on the water just past it
      float edgeW = max(0.05, aa);
      float lipIce = smoothstep(0.62 - 0.07 - aa, 0.62 - 0.02, u)*(1.0 - smoothstep(0.62 - 0.02, 0.62 + aa, u));
      iceLit *= 1.0 + 0.1*lipIce;
      float wetLip = smoothstep(0.6, 0.62 + aa*0.5, u)*(1.0 - smoothstep(0.62 + 0.02, 0.62 + 0.02 + edgeW + aa, u));
      col *= 1.0 - 0.3*wetLip*(1.0 - floe);
    }
    // the shelf ends where the bank rises out of the water (the per-pixel bed depth: the terrain's smooth contour),
    // not at the body's cell mask, whose 0.5 m steps would show as a sawtooth rim where the bank is low and flat
    ice *= smoothstep(0.0, 0.03, col0 + vSurfFoam*0.02);
    col = mix(col, iceLit, ice); iceA = ice;
  }
  // ---------------------------------------------------------------- soft shoreline + fog
  vec3 under = texture(sceneColor, suv).rgb;
  float fade = max(smoothstep(0.0, fadeDepth, col0 + vSurfFoam*0.02), subHere);   // (a diver near the surface: water over him)
  col = mix(under, col, max(fade, iceA));
  // the diver under the shore ice: a faint shape through it, and his rim of light round it everywhere
  if (subOn > 0.5) {
    col = mix(col, mix(col*0.35, subCol, 0.4), subCov*min(1.0, iceA*0.6 + slushA));   // (under ice / slush: a dark shape)
    // the rim: scattered light round him on dark water; a soft dark edge on bright ice / foam (no light halo on white)
    vec3 rimLight = max((skyIrr + sunColor*sunUp)/PI, vec3(0.1, 0.14, 0.16));   // (a floor: dusk, night)
    // (the background's albedo: its luminance over a white surface's under this light — ice / foam ~0.6, water ~0.1)
    float bright = smoothstep(0.2, 0.4, dot(col, vec3(0.2126, 0.7152, 0.0722))/max(dot(rimLight, vec3(0.2126, 0.7152, 0.0722)), 1e-3));
    float rk = subRim*(1.-.90*closeView)*subLook.z*(1.0 + 0.6*subSel)*(1.0 + 0.8*night);
    col = mix(col + mix(vec3(0.42, 0.62, 0.66), vec3(0.32, 0.8, 0.5), subSel)*rimLight*rk, col*(1.0 - 0.55*rk), bright);
  }
  if (dbg == 1) col = under; else if (dbg == 2) col = bed; else if (dbg == 3) col = refl; else if (dbg == 6) col = bedRaw*T + inscatter;
  else if (dbg == 7) col = vec3(foam); else if (dbg == 12) col = vec3(rFoam, cover, fdens); else if (dbg == 8) col = vec3(visS);
  else if (dbg == 9) col = spec; else if (dbg == 10) col = refr; else if (dbg == 11) col = foamLit*foam;
  if (fogOn > 0.5) col = mix(col, fogColor, smoothstep(fogNear, fogFar, -vViewZ));
  // coverage mask for tests (frame 14 minus frame 13 = open water: no ice, no foam, no shore fade)
  if (dbg == 13) col = vec3(0.0); else if (dbg == 14) col = vec3((1.0 - iceA)*(1.0 - foam)*fade);
  gl_FragColor = vec4(col, 1.0);
}`;

export function makeWaterMaterial(uniforms) {
  return new THREE.ShaderMaterial({
    vertexShader: WATER_VS, fragmentShader: WATER_FS, uniforms: Object.assign(uniforms, WIND_UNIFORMS),
    depthTest: true, depthWrite: true, transparent: false, side: THREE.FrontSide,
  });
}
