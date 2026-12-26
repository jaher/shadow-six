// Four relief signals in one 256² linear texture. See docs/materials/derive.py.
// Keep this separate from the procedural kit atlas. Its G and A channels
// also drive paint chips, buckles, tyres and other non-clothing surfaces.
import * as THREE from 'three';

let scan;

export async function loadPortraitGrain(url) {
  if (scan || typeof document === 'undefined') return;
  try {
    const t = await new THREE.TextureLoader().loadAsync(url);
    if (t.image.width !== 256 || t.image.height !== 256) {
      t.dispose();
      return;
    }
    t.name = 'field-grain';
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    t.colorSpace = THREE.NoColorSpace;
    scan = t;
  } catch {
    // An older offline cache can lack the scan. The procedural finish
    // remains available to every character in that session.
  }
}

export function addPortraitGrain(sh) {
  if (!scan) return;
  sh.uniforms.fieldGrain = { value: scan };
  sh.fragmentShader = grainShader + sh.fragmentShader;
}

// The same field drives colour, AO, microsurface normals and roughness.
// Sample at the scan's physical width, in the undeformed frame. Do not
// differentiate colour across the UV seams of a mirrored head or hand.
const grainShader = /* glsl */ `
  #define FIELD_GRAIN
  uniform sampler2D fieldGrain;
  vec4 scanGrain(vec3 p, vec3 w) {
    return texture2D(fieldGrain,p.zy)*w.x + texture2D(fieldGrain,p.xz)*w.y +
           texture2D(fieldGrain,p.xy)*w.z - .5;
  }
`;

export const skinGrain = /* glsl */ `
  #ifdef FIELD_GRAIN
    float pores = swatch.b, capillary = swatch.a;
    float poreShade = max(0.,-pores);
    diffuseColor.rgb *= 1. + vec3(.24,-.09,-.15)*capillary
                         + vec3(.20,.23,.25)*pores - .11*poreShade;
    roughnessFactor = clamp(roughnessFactor-.14*pores-.10*capillary,.39,.83);
    relief += .00014*pores;
  #endif
`;
