// A separate prop for the equipped first-person view. The world charges, their
// ticking state and the actor's active syringe belong to other renderers.
import { dressCharge } from './charge-wrap.js';
import { chargeWeapon } from './demolition-charge.js';
import { eyeSyringe } from './eye-syringe.js';

import { Mesh, MeshStandardMaterial } from 'three';
import { fibreMap, fibreShader } from './fibre-map.js';

// Paper and stone appear only in the expansion. The packed fourth color
// component measures access to light around each finger in this pose.
function guestProp(item, geometry) {
  const stone = item === 'stone';
  const mat = new MeshStandardMaterial({vertexColors:true, roughness:stone ? .86 : .73});
  mat.customProgramCacheKey = () => 'palm-prop';
  mat.onBeforeCompile = shader => {
    shader.uniforms.fibreMap = {value:fibreMap()};
    shader.uniforms.gravel = {value:stone ? 1 : 0};
    const frame = 'varying vec3 propPos, propNormal;\n';
    shader.vertexShader = frame + shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      propPos = position;
      propNormal = normal;
    `);
    shader.fragmentShader = frame + 'uniform float gravel;\n' + fibreShader + shader.fragmentShader.replace(
      '#include <normal_fragment_maps>',`
        #include <normal_fragment_maps>
        vec3 w = projectionWeight(propNormal);
        vec4 grit = triplanarFibre(propPos * 29.,w);
        vec4 mottling = triplanarFibre(propPos * 9.,w);
        float grain = grit.b-.5;
        float mottle = mottling.b-.5;
        float rough = mix(.33,1.18,gravel)*grain + mix(.53,1.31,gravel)*mottle;
        // Wind a pale, fractured inclusion through the pebble using the
        // two existing atlas samples. Fade the vein below pixel scale.
        float band = dot(propPos,vec3(1.,.34,-.58))-.005+.0042*mottle+.0014*grain;
        float span = fwidth(band);
        float vein = gravel * (1.-smoothstep(.0009,.0021,span))
          * (1.-smoothstep(.00019,.00047+.48*span,abs(band)));
        float scuff = (1.-gravel) * smoothstep(.055,.58,grit.a);
        diffuseColor.rgb *= mix(vec3(1.),vec3(.85,.95,1.13),gravel);
        diffuseColor.rgb *= clamp(1.+rough,.42,1.72);
        diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.48,.46,.39),.58*vein+.23*scuff);
        diffuseColor.rgb *= .17+.83*vColor.a;
        roughnessFactor = clamp(roughnessFactor+.18*grain-.23*mottle-.19*vein,.5,.94);
        float relief = mix(.000032,.00027,gravel)*(grain+.45*mottle);
        normal = bumped(normal,-vViewPosition,relief);
      `);
  };
  const mesh = new Mesh(geometry, mat);
  mesh.name = item;
  return mesh;
}

export function eyeProp(item, proxy) {
  if (item === 'stone' || item === 'cig_pack') return guestProp(item, proxy);
  let root;
  if (item === 'syringe') root = eyeSyringe();
  else if (item === 'time_bomb' || item === 'remote_bomb') {
    root = dressCharge(chargeWeapon(item === 'time_bomb' ? 'time' : 'remote').root);
  } else return null;
  // The opaque copy was used offline for the fit and local occlusion.
  // The visible syringe keeps its clear barrel, live dose and metal here.
  proxy.dispose();
  root.traverse(o => {
    if (o.isMesh) o.castShadow = o.receiveShadow = false;
  });
  return root;
}

// The charge and syringe build local meshes. Dispose each distinct part once,
// keeping the cached materials and shared inventory geometry alive.
export function releaseEyePart(part) {
  if (!part) return;
  if (part.isMesh) {
    part.geometry.dispose();
    part.material.dispose();
    return;
  }
  const unique = new Set();
  part.traverse(o => {
    if (o.isMesh && !o.geometry.userData.shared) unique.add(o.geometry);
  });
  for (const geometry of unique) geometry.dispose();
}
