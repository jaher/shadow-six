import * as THREE from 'three';
import { snowControls } from './snow-layers.js';

// World fog reaches full opacity this far past the subject. Leave a small
// margin for depth precision and cull the rest in the shoulder projection.
export const HAZE_RANGE = 99;

// Interpolate optical density (inverse range). Use the same curve for the
// camera's clip plane so it can close in quickly as the horizon comes up.
export function hazeSpan(far, t) {
  if (!t || far <= 0) return THREE.MathUtils.lerp(far, HAZE_RANGE, t);
  return far * HAZE_RANGE / THREE.MathUtils.lerp(HAZE_RANGE, far, t);
}

export function fitViewFog(fog, spec, distance, t, farPlane) {
  const span = t ? Math.min(hazeSpan(spec.far, t), farPlane - distance - 1) : spec.far;
  // Compress both ends about the subject. Shortening only the far end
  // increases the fog weight at the focus halfway through the zoom.
  const start = (spec.near - 60) * (spec.far > 0 ? span / spec.far : 1);
  fog.far = distance + span;
  fog.near = Math.min(distance + THREE.MathUtils.lerp(start, 7, t), fog.far - 10);
}

// A background drawn only below the tactical camera. Use the same horizon
// radiance as the distance fog so distant ground fades into the sky.
export function horizon(sun) {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      lightDir: { value: sun },
      haze: { value: new THREE.Color() },
      night: { value: 0 },
      dry: { value: 0 },
      peaks: { value: 0 },
      snowHalo: snowControls.snowHalo,
      elapsed: { value: 0 },
    },
    depthWrite: false, side: THREE.BackSide,
    vertexShader: `
      varying vec3 direction;
      void main() {
        direction = position;
        // The same dome is seen from the real eye and the mirrored eye.
        // A sky direction has no parallax when their heights differ.
        vec4 p = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.);
        gl_Position = p.xyww;
      }`,
    fragmentShader: `
      varying vec3 direction;
      uniform vec3 lightDir, haze;
      uniform float night, dry, peaks, elapsed, snowHalo;
      float hash(vec2 p) {
        vec3 a = fract(p.xyx * vec3(.1031,.1030,.0973));
        a += dot(a, a.yzx + 33.33);
        return fract((a.x+a.y)*a.z);
      }
      float noise2d(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f *= f * (3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
                   mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
      }
      void main() {
        vec3 d = normalize(direction);
        float mu = max(dot(d,lightDir),0.);
        float lowSun = 1.-smoothstep(.12,.57,lightDir.y);
        float amber = (1.-night)*(.28*dry+.55*lowSun)*(.18+.82*mu);
        vec3 air = haze*mix(vec3(1.),vec3(1.6,.96,.58),amber);
        // Keep the zenith independent of sand-coloured dust at ground level.
        vec3 blue = mix(haze*vec3(.09,.31,.71),vec3(.065,.28,.72),dry);
        vec3 sky = mix(air,blue,smoothstep(.0,mix(.33,.23,dry),d.y));
        if (d.y > 0.) {
          vec2 p = d.xz / (d.y+.082) + vec2(elapsed*.006,0.);
          float n = .52*noise2d(p)+.27*noise2d(p*2.3)+.15*noise2d(p*5.1)+.06*noise2d(p*13.);
          float clouds = smoothstep(.355+.125*dry,.665,n)*smoothstep(0.,.095,d.y);
          // Thin high strands cross the heavier cloud bank.
          vec2 streak = p*vec2(1.9,7.) - vec2(elapsed*.009,0.);
          float ice = smoothstep(.54,.89,noise2d(streak)*.7+.3*n);
          sky += haze*ice*smoothstep(.05,.27,d.y)*.36;
          float crest = smoothstep(.44,.55,n)*(1.-smoothstep(.55,.69,n));
          vec3 lining = mix(vec3(.97,1.,1.05),vec3(1.75,.84,.42),amber);
          vec3 mass = haze*mix(vec3(.37,.46,.59),lining,clamp(1.63-n*1.61+crest*.38,0.,1.));
          sky = mix(sky,mass,clouds);
          float veil = (1.-.79*clouds)*smoothstep(0.,.04,d.y);
          vec3 sun = mix(vec3(1.,.8,.52),vec3(.16,.23,.4),night);
          sky += sun*(.23*pow(mu,14.)+1.2*pow(mu,270.)+6.*smoothstep(.99992,.99998,mu))*veil;
          // The inner edge of the 22 degree ice halo is warm. Larger
          // deflections diffuse out into cirrus, masked by thick cloud.
          if (peaks * snowHalo > 0. && night < .5) {
            float rim = smoothstep(.904,.927,mu) * (1.-smoothstep(.927,.931,mu));
            vec3 spectrum = mix(vec3(.54,.76,1.),vec3(1.,.72,.46),smoothstep(.92,.93,mu));
            sky += spectrum * rim * veil * (.11 + .19*ice);
          }
          if (night>.5) {
            vec2 cell = d.xz/(d.y+1.)*420.;
            float star = smoothstep(.996,1.,hash(floor(cell)));
            sky += vec3(.43,.61,1.)*star*veil*(1.-smoothstep(.08,.46,length(fract(cell)-.5)));
          }
          // Continuous on the azimuth seam. The ridges fade into the same haze as the distant map.
          if (d.y<.26) {
            vec2 q = normalize(d.xz);
            float hill = .57*noise2d(q*6.)+.27*noise2d(q*17.)+.12*noise2d(q*49.)+.04*noise2d(q*123.);
            float line = (.115+peaks*.17)*hill;
            float ridge = 1.-smoothstep(line-.002,line+.002,d.y);
            float mist = smoothstep(0.,max(.04,line),d.y);
            vec3 rock = mix(vec3(.37,.5,.68),vec3(.74,.51,.37),dry);
            float snow = peaks*smoothstep(.12,.18,d.y+.05*(noise2d(q*57.)-.5));
            float face = noise2d(q*42.+vec2(21.*d.y,-11.*d.y));
            vec3 farSlope = mix(rock,vec3(.98,1.04,1.12),snow*.89);
            farSlope *= .82+.31*face;
            sky = mix(sky,air*farSlope,ridge*mist*.83);
            float nearLine = (.055+.071*peaks)*noise2d(q*10.+42.);
            sky = mix(sky,haze*rock*.78,(1.-smoothstep(nearLine-.002,nearLine+.002,d.y))*smoothstep(0.,.075,d.y));
          }
        }
        sky *= 1.+(hash(gl_FragCoord.xy)-.5)*.009;
        gl_FragColor = vec4(sky,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 2), material);
  mesh.name = 'Horizon';
  mesh.visible = false;
  mesh.frustumCulled = false;
  mesh.userData.persistent = true;
  mesh.userData.aoExclude = true;
  mesh.renderOrder = 999;
  return mesh;
}
