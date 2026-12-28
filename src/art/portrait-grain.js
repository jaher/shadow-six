// Four relief signals in one 256² linear texture. See docs/materials/derive.py.
// Keep this separate from the procedural kit atlas. Its G and A channels
// also drive paint chips, buckles, tyres and other non-clothing surfaces.
import * as THREE from 'three';

let scan, patina, palm;

export async function loadPortraitGrain(url, handURL, weaponURL) {
  if (typeof document === 'undefined') return;
  [scan, patina, palm] = await Promise.all([
    scan || texture(url, 'field-grain'),
    patina || (weaponURL && texture(weaponURL, 'armoury')),
    palm || (handURL && texture(handURL, 'knuckle')),
  ]);
}

async function texture(url, name) {
  try {
    const t = await new THREE.TextureLoader().loadAsync(url);
    if (t.image.width !== 256 || t.image.height !== 256) {
      t.dispose();
      return;
    }
    t.name = name;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    t.colorSpace = THREE.NoColorSpace;
    return t;
  } catch {
    // An older offline cache can lack the scan. The procedural finish
    // remains available to every character in that session.
  }
}

export function addArmouryGrain(sh) {
  if (!patina) return;
  sh.uniforms.gunFinish = { value: patina };
  sh.fragmentShader = '#define ARMOURY_GRAIN\nuniform sampler2D gunFinish;\n' + sh.fragmentShader;
}

export function addHandGrain(sh) {
  if (!palm) return;
  sh.uniforms.handGrain = { value: palm };
  sh.fragmentShader = '#define HAND_GRAIN\nuniform sampler2D handGrain;\n' + sh.fragmentShader;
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
