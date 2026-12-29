// One registered field for a stone's shade, cavities and normal changes.
// A texture unit shared between all finishes. Mathematical inspiration
// for the footprint filter: Shadeland. See docs/renderer-checklist.md.
import { DataTexture, RepeatWrapping, LinearFilter, LinearMipmapLinearFilter } from 'three';
import { pfbm, hash2 } from './terrain/noise.js';

export const SURFACE = { grainField: { value: null }, grainAmount: { value: 1 } };

export function grainField() {
  if (SURFACE.grainField.value) return SURFACE.grainField.value;
  const n = 128, h = new Float32Array(n * n), data = new Uint8ClampedArray(4 * n * n);
  const at = (x, y) => h[(y & (n - 1)) * n + (x & (n - 1))];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const bed = pfbm(x, y, n, 9, 4, 33);
    const fleck = pfbm(x, y, n, 25, 3, 59);
    const hollow = Math.max(0, .47 - fleck) * Math.max(0, .76 - bed);
    h[y * n + x] = .57*bed + .39*fleck + .04*hash2(x, y, 949) - 4*hollow;
  }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = (y * n + x) * 4;
    const l = at(x-1,y), r = at(x+1,y), u = at(x,y-1), d = at(x,y+1), v = at(x,y);
    data[i] = 128 + 358 * (v - .474);
    data[i+1] = 255 * Math.max(0, .5 - v + .5 * (l + r + u + d - 4*v));
    data[i+2] = 128 + 255 * (l - r);
    data[i+3] = 128 + 255 * (u - d);
  }
  const t = new DataTexture(new Uint8Array(data.buffer), n, n);
  t.name = 'Wear and relief';
  t.wrapS = t.wrapT = RepeatWrapping;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  SURFACE.grainField.value = t;
  return t;
}

export const GRAIN_GLSL = /* glsl */ `
uniform sampler2D grainField;
uniform float grainAmount;
struct Relief {
  vec3 bump;
  float tone;
  float pit;
};

// Transform the tangent-plane slope back by the transpose of the rotation.
// No tile ID or camera position in the phase. Neighbouring meshes see the
// same grains on either side of a join. Offsets are in whole tile units.
vec4 reliefPlane(vec2 p, vec2 dx, vec2 dy, float ratio) {
  vec4 field = vec4(0.);
  mat2 axes = mat2(1.);
  vec2 shift = vec2(.13,.29);
  float strength = 1.;
  float frequency = 1.;
  for (int level = 0; level < 4; ++level) {
    if (ratio <= 1.) break;
    mat2 scale = frequency * axes;
    vec4 q = textureGrad(grainField, scale * p + shift, scale * dx, scale * dy);
    vec2 slope = (q.ba - vec2(128./255.)) * axes;
    float w = smoothstep(1., 2.9, ratio) * strength;
    field += vec4(q.r - .5, q.g, slope) * w;
    axes *= mat2(.6,-.8,.8,.6);
    shift += vec2(.353,.693);
    frequency *= 3.65;
    ratio /= 3.65;
    strength *= .68;
  }
  return field;
}

Relief surfaceRelief(vec3 p, vec3 n, float metres, float strength) {
  Relief f = Relief(vec3(0.),0.,0.);
  vec3 dx = dFdx(p), dy = dFdy(p);
  // Geometric mean of the length represented by a pixel on the surface.
  // The longest screen derivative supplies a floor at glancing angles.
  float area = length(cross(dx, dy));
  float pixel = sqrt(max(area, .087 * max(dot(dx,dx),dot(dy,dy))));
  float ratio = metres / max(1e-5, 37. * pixel);
  if (ratio <= 1. || strength <= 0.) return f;
  vec3 sides = n*n;
  sides = sides*sides*sides;
  sides /= max(.0001, dot(sides, vec3(1.)));
  vec4 top = vec4(0.), end = top, front = top;
  vec3 q = p/metres;
  dx /= metres;
  dy /= metres;
  if (sides.y > .001) top = sides.y * reliefPlane(q.xz, dx.xz, dy.xz, ratio);
  if (sides.x > .001) end = sides.x * reliefPlane(q.zy, dx.zy, dy.zy, ratio);
  if (sides.z > .001) front = sides.z * reliefPlane(q.xy, dx.xy, dy.xy, ratio);
  vec2 color = (top.rg + end.rg + front.rg) * strength;
  f.tone = color.x;
  f.pit = color.y;
  vec3 grad = strength * vec3(top.b + front.b, front.a + end.a, top.a + end.b);
  f.bump = grad - dot(grad, n) * n;
  return f;
}
`;
