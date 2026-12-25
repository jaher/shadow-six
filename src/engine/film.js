/**
 * One output draw, including the mission's display-referred grade. Keep the
 * renderer's own tone mapper and transfer function between the two stages:
 * linear HDR detail first, sRGB LUT and a very small dither before AA last.
 */
import * as THREE from 'three';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const detail = /* glsl */ `
  // Recover texture under SMAA. Bound both sides of the residual so that
  // bright snow and lamps don't leave dark outlines.
  vec2 px = pixelStep;
  vec3 mean = .25 * (texture(tDiffuse,vUv+vec2(px.x,0)).rgb
                  + texture(tDiffuse,vUv-vec2(px.x,0)).rgb
                  + texture(tDiffuse,vUv+vec2(0,px.y)).rgb
                  + texture(tDiffuse,vUv-vec2(0,px.y)).rgb);
  vec3 limit = clamp(.075*base,vec3(0.),vec3(.065));
  base += clamp((base-mean)*.38, -limit, limit);
`;

const develop = /* glsl */ `
  const vec3 Y = vec3(.2126,.7152,.0722);
  float lightness = dot(base,Y);
  // Cool indirect light, warm sun. Preserve neutral highlights, the
  // wide-gamut negatives of markers, and detail in dark wool at night.
  float body = smoothstep(.04,.58,lightness);
  vec3 fill = mix(vec3(.87,.98,1.11),vec3(.99,1.,1.02),moon);
  vec3 key = mix(vec3(1.18,1.12,1.04),vec3(1.13,1.08,1.),moon);
  base *= mix(fill,key,body);
  base *= 1.+mix(.32,.64,moon)*(1.-smoothstep(.005,.115,lightness));
  gl_FragColor.rgb = base + .13*(base-vec3(dot(base,Y)));
`;

const finish = /* glsl */ `
  vec3 rgb = gl_FragColor.rgb;
  if (gradeMix > 0.) {
    // The end points of each axis lie at the centres of the edge texels.
    vec3 uvw = rgb * (1.-gradeStep) + .5*gradeStep;
    rgb = mix(rgb,texture(gradeMap,uvw).rgb,gradeMix);
  }
  // A restrained S-curve with a soft toe: black and white stay put.
  // Protect practicals and the darkest faces on moonlit missions.
  float l = clamp(dot(rgb,Y),0.,1.);
  rgb += (l-mix(.42,.19,moon))*l*(1.-l)*contrast;
  // Retain a cool moonlit toe without tinting the brighter street lamps.
  float shade = moon*(1.-smoothstep(.08,.43,l));
  rgb += shade*(vec3(.004,.009,.018)+rgb*vec3(-.06,0.,.065));
  if (film) {
    vec2 edge = vUv - .5;
    rgb *= 1. - .055*smoothstep(.075,.5,dot(edge,edge));
    // Locked to the pixel grid. No moving noise on still tactical views.
    float grain = fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
    rgb += (grain-.5)*(.006*l*(1.-l)+.003);
  }
  gl_FragColor.rgb = clamp(rgb,0.,1.);
`;

export function filmOutput(sharpen) {
  const pass = new OutputPass(), mat = pass.material;
  const pixel = new THREE.Vector2();
  Object.assign(pass.uniforms, {
    pixelStep: { value: pixel }, gradeMap: { value: null }, gradeStep: { value: 1 },
    gradeMix: { value: 0 }, film: { value: true }, moon: { value: 0 }, contrast: { value: 0 },
  });
  pass.setSize = (w,h) => pixel.set(1/Math.max(1,w),1/Math.max(1,h));

  // OutputPass is a RawShaderMaterial. Opt into WebGL2 syntax explicitly
  // for trilinear sampler3D support, retaining OutputPass's exposure and defines.
  mat.glslVersion = THREE.GLSL3;
  mat.vertexShader = mat.vertexShader.replaceAll('attribute ', 'in ').replace('varying ', 'out ');
  mat.fragmentShader = mat.fragmentShader
    .replace('varying vec2 vUv;', `
      in vec2 vUv;
      out vec4 pixelColor;
      uniform highp sampler3D gradeMap;
      uniform float gradeMix, gradeStep, moon, contrast;
      uniform vec2 pixelStep;
      uniform bool film;
    `)
    .replace('texture2D(', 'texture(')
    .replace('// tone mapping', 'vec3 base = gl_FragColor.rgb;\n' + (sharpen ? detail : '') + develop)
    .replace(/}\s*$/, finish + '\n}')
    .replaceAll('gl_FragColor', 'pixelColor');
  return pass;
}

export function setFilm(pass, lighting, lut, film) {
  const u = pass.uniforms;
  u.gradeMap.value = lut?.texture || null;
  u.gradeStep.value = 1/(lut?.size || 1);
  u.gradeMix.value = lut?.texture ? lut.intensity ?? 1 : 0;
  u.film.value = film;
  u.moon.value = lighting?.night ? 1 : 0;
  // Clear desert light wants a firmer shoulder than the low arctic sun.
  u.contrast.value = lighting?.night ? .18 : lighting?.theaterName === 'desert' ? .76 : .52;
}
