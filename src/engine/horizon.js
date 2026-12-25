import * as THREE from 'three';

// A background drawn only below the tactical camera. Use the same horizon
// radiance as the distance fog so distant ground fades into the sky.
export function horizon(sun) {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      lightDir: { value: sun },
      haze: { value: new THREE.Color() },
      night: { value: 0 },
    },
    depthWrite: false, side: THREE.BackSide,
    vertexShader: `
      varying vec3 direction;
      void main() {
        direction = position;
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        gl_Position = p.xyww;
      }`,
    fragmentShader: `
      varying vec3 direction;
      uniform vec3 lightDir, haze;
      uniform float night;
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
        vec3 sky = mix(haze, haze * vec3(.17,.42,.8), smoothstep(-.03,.47,d.y));
        float mu = max(dot(d,lightDir),0.);
        if (d.y > 0.) {
          vec2 p = d.xz / (d.y+.095);
          float n = .58*noise2d(p) + .28*noise2d(p*2.3) + .14*noise2d(p*5.1);
          float clouds = smoothstep(.42,.74,n) * smoothstep(0.,.14,d.y);
          sky = mix(sky,haze*(.78+.68*n),clouds);
          vec3 sun = mix(vec3(1.,.78,.49),vec3(.08,.12,.2),night);
          sky += sun * (.22*pow(mu,14.) + .95*pow(mu,240.) + 5.*smoothstep(.99992,.99998,mu))
                     * (1.-.68*clouds) * smoothstep(0.,.06,d.y);
        }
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
  mesh.renderOrder = 999;
  return mesh;
}
