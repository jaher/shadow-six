// The source light for a crystal is the already-shadowed diffuse irradiance.
// Including this after AO also respects the self-shadow on the lip of a boot print.
export const SNOW_LIGHT = /* glsl */ `
uniform float snowSky, snowWrap, snowCrust, snowGlints;

// One platelet per fixed patch. The footprint filters its support, never its position.
// Use two fixed populations instead of re-seeding on each power-of-two zoom boundary.
float frostPlate(vec2 p, float pitch, float footprint, vec3 halfDir) {
  float pixel = footprint / pitch;
  if (pixel >= .48) return 0.;
  vec2 tile = p / pitch;
  vec3 v = fract(floor(tile).xyx * vec3(.1031,.1030,.0973));
  v += dot(v, v.yxz + 33.33);
  vec3 h = fract((v.xxy + v.yzz) * v.zyx);
  vec2 offset = fract(tile) - .5 - (h.xy - .5) * .34;
  float radius = .103 + .55 * pixel;
  float cover = 1. - smoothstep(.03, radius, length(offset));
  vec3 axis = normalize(vec3(fract(h.x * 13.4) - .5, .16 + h.z, fract(h.y * 7.3) - .5));
  float spec = max(0., dot(halfDir, axis));
  return cover * pow(spec, 96.) * (1. - smoothstep(.21,.48,pixel));
}

void frostLight(vec2 p, vec3 ground, vec3 eye, float amount, float sparkle, inout vec3 direct, inout vec3 sky, inout vec3 sheen) {
  vec2 dx = dFdx(p), dy = dFdy(p);
  float area = abs(dx.x*dy.y - dx.y*dy.x);
  float footprint = mix(sqrt(area), max(length(dx),length(dy)), .45);
  if (amount <= 0.) return;
  // Multiple scattering in the snowpack softens back slopes, but leaves seams
  // in shade where the sky itself is occluded. Blue absorption is weakest.
  sky *= mix(vec3(1.), vec3(.965,1.063,1.245), snowSky * amount);
  #if NUM_DIR_LIGHTS > 0
    vec3 sun = transformDirectionByInverseViewMatrix(directionalLights[0].direction, viewMatrix);
    float slope = clamp(dot(sun,ground),0.,1.);
    sky += amount * snowWrap * (1. - slope) * sky * vec3(.09,.14,.17);
    if (sparkle * snowGlints > 0. && footprint < .055) {
      vec3 view = transformDirectionByInverseViewMatrix(eye, viewMatrix);
      vec3 h = normalize(sun + view + vec3(0.,.00001,0.));
      float fine = frostPlate(p, .024, footprint, h);
      float coarse = frostPlate(mat2(.8,-.6,.6,.8)*p, .112, footprint, h);
      float chips = mix(fine,coarse, smoothstep(.002,.009,footprint));
      sheen += direct * (snowGlints * sparkle * amount * chips * 5.9 * smoothstep(.02,.22,slope));
    }
  #endif
}`;
