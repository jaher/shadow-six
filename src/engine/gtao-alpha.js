/**
 * Material-aware GTAO (terrain-final must-fix 1): the stock GTAOPass draws its normal/depth prepass with ONE
 * override material (scene.overrideMaterial = MeshNormalMaterial), so alpha-tested foliage cards, wind-animated
 * grass and vertex-displaced meshes are written as solid, undisplaced quads -> black squares / dark fragments.
 *
 * This subclass swaps materials per object for the prepass instead:
 *   object.userData.aoMaterial   Material used in the AO prepass (must write packed view normals like
 *                                MeshNormalMaterial; same vertex animation as the colour material)
 *   material.userData.aoMaterial same, per material (shared by every mesh that uses it)
 *   object.userData.aoExclude    true -> not drawn into the AO buffers (e.g. dense grass, particles)
 *   automatic                    material.alphaTest > 0 with map/alphaMap -> cached cut-out MeshNormalMaterial
 *   everything else              the stock normalMaterial (no change in behaviour or cost)
 * @module engine/gtao-alpha
 */
import * as THREE from 'three';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { VariantCache, variantKey } from './program-variants.js';
import { inDepthPass } from './depth-merge.js';

const CUTOUT_PARS = /* glsl */ `
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
`;
// r186's normal fragment already declares diffuseColor (opacity in .a): assign, never redeclare
const CUTOUT_MAIN = /* glsl */ `
	diffuseColor = vec4( 1.0 );
	#include <map_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
`;

/** Cut-out variant of MeshNormalMaterial that honours map/alphaMap alpha and alphaTest. */
export function makeCutoutNormalMaterial(src) {
  const m = new THREE.MeshNormalMaterial({ side: src.side, blending: THREE.NoBlending });
  m.map = src.map || null;
  m.alphaMap = src.alphaMap || null;
  m.alphaTest = src.alphaTest;
  m.displacementMap = src.displacementMap || null;
  m.displacementScale = src.displacementScale ?? 1;
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <uv_pars_fragment>', '#include <uv_pars_fragment>\n' + CUTOUT_PARS)
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n' + CUTOUT_MAIN);
  };
  m.customProgramCacheKey = () => 'gtao-cutout';
  return m;
}

export class AlphaAwareGTAOPass extends GTAOPass {
  constructor(...args) {
    super(...args);
    this._aoAuto = new WeakMap();
    this._swap = [];
    this._stack = []; // iterative scene walk stack (skips Bone subtrees without closure allocation)
    this._variants = new VariantCache(); // one normal material per program variant (instanced, skinned, …): no program churn
    // stock prepass material (and its variants, which copy userData): a merged depth mesh may stand in for meshes drawn
    // with it (engine/depth-merge.js)
    this.normalMaterial.userData.aoStock = true;
  }

  // In perspective the world has already written depth, including the
  // irregular outlines of grass and cutouts. Let GTAO reconstruct normals
  // there instead of drawing the entire street a second time.
  setShoulder(mix, preset) {
    const t = THREE.MathUtils.smoothstep(mix, 0, 1);
    const u = this.gtaoMaterial.uniforms;
    u.radius.value = THREE.MathUtils.lerp(preset.aoRadius ?? .8, .31, t);
    u.thickness.value = THREE.MathUtils.lerp(1.2, .21, t);
    this.blendIntensity = THREE.MathUtils.lerp(preset.aoBlend ?? 1, .68, t);
    const perspective = mix > 0;
    if (this._shoulder === perspective) return;
    this._shoulder = perspective;
    this.gtaoMaterial.defines.PERSPECTIVE_CAMERA = perspective ? 1 : 0;
    if (!perspective) {
      const target = this.normalRenderTarget;
      this.setGBuffer(target.depthTexture, target.texture);
      this._renderGBuffer = true;
    }
    this.gtaoMaterial.needsUpdate = this.pdMaterial.needsUpdate = true;
  }

  render(renderer, write, read) {
    const direct = this._shoulder && this.output === GTAOPass.OUTPUT.Default && !this.renderToScreen;
    this.needsSwap = !direct;
    if (!this._shoulder) return super.render(renderer, write, read);
    if (this.depthTexture !== read.depthTexture) this.setGBuffer(read.depthTexture);
    if (!direct) return super.render(renderer, write, read);
    // Blend in place. Retaining the world depth on the read buffer keeps
    // water, FX and haze in sync and avoids a full-resolution colour copy.
    this.output = GTAOPass.OUTPUT.Off;
    try {
      super.render(renderer, write, read);
    } finally {
      this.output = GTAOPass.OUTPUT.Default;
    }
    this.blendMaterial.uniforms.intensity.value = this.blendIntensity;
    this.blendMaterial.uniforms.tDiffuse.value = this.gtaoMap;
    this._renderPass(renderer, this.blendMaterial, read);
  }

  /** @returns {THREE.Material|null|undefined} material for the prepass; null = exclude; undefined = stock */
  _aoPick(obj, mat) {
    if (!mat) return undefined;
    if (mat.userData?.aoMaterial) return mat.userData.aoMaterial;
    if (mat.alphaTest > 0 && (mat.map || mat.alphaMap)) {
      let m = this._aoAuto.get(mat);
      if (!m) { m = makeCutoutNormalMaterial(mat); this._aoAuto.set(mat, m); }
      m = this._variants.get(m, variantKey(obj));
      m.map = mat.map || null; m.alphaMap = mat.alphaMap || null; m.alphaTest = mat.alphaTest; m.side = mat.side;
      return m;
    }
    // sharing one material between static, instanced, skinned … meshes makes three recompute the program parameters at
    // every switch (getProgram churn): one clone per program variant (engine/program-variants.js)
    return this._variants.get(this.normalMaterial, variantKey(obj));
  }

  _renderOverride(renderer, overrideMaterial, renderTarget, clearColor, clearAlpha) {
    if (overrideMaterial !== this.normalMaterial) return super._renderOverride(renderer, overrideMaterial, renderTarget, clearColor, clearAlpha);
    // a depth pass: merged depth meshes are meshes here, their members skipped (engine/depth-merge.js)
    return inDepthPass('ao', () => this._renderNormals(renderer, renderTarget, clearColor, clearAlpha));
  }

  _renderNormals(renderer, renderTarget, clearColor, clearAlpha) {
    // (a fill count, not swap.length = 0: emptying the array frees its store and the pushes grew it again every frame)
    const swap = this._swap, stack = this._stack;
    let n = 0, sp = 0;
    if (this.scene.visible !== false) stack[sp++] = this.scene;
    while (sp > 0) {
      const o = stack[--sp];
      stack[sp] = null;
      // points / lines never write AO normals (GTAOPass._overrideVisibility, done here in the same walk)
      if (o.isPoints || o.isLine || o.isLine2) {
        swap[n] = o; swap[n + 1] = o.material; swap[n + 2] = 1; n += 3;
        o.visible = false;
        continue;
      }
      if (o.isMesh || o.isInstancedMesh || o.isBatchedMesh || o.isSkinnedMesh) {
        const ud = o.userData;
        if (ud.aoExclude) {
          swap[n] = o; swap[n + 1] = o.material; swap[n + 2] = 1; n += 3;
          o.visible = false;
          continue;
        }
        let m;
        if (ud.aoMaterial) m = ud.aoMaterial;
        else if (Array.isArray(o.material)) m = o.material.map((x) => this._aoPick(o, x) ?? this._aoPick(o, {}));
        else m = this._aoPick(o, o.material) ?? this._aoPick(o, {});
        swap[n] = o; swap[n + 1] = o.material; swap[n + 2] = 0; n += 3;
        o.material = m;
      }
      const ch = o.children;
      if (ch && ch.length) {
        for (let i = ch.length - 1; i >= 0; i--) {
          const c = ch[i];
          if (c.visible === false) continue;
          // Bones have no renderable meshes of their own; only push if a weapon/prop is parented to a bone
          if (c.isBone && !c.children.length) continue;
          stack[sp++] = c;
        }
      }
    }
    // same as GTAOPass._renderOverride but without scene.overrideMaterial
    renderer.getClearColor(this._originalClearColor);
    const originalClearAlpha = renderer.getClearAlpha();
    const originalAutoClear = renderer.autoClear;
    renderer.setRenderTarget(renderTarget);
    renderer.autoClear = false;
    renderer.setClearColor(clearColor);
    renderer.setClearAlpha(clearAlpha || 0.0);
    renderer.clear();
    const bg = this.scene.background, shadowAuto = renderer.shadowMap.autoUpdate;
    this.scene.background = null;
    renderer.shadowMap.autoUpdate = false;   // normals need no shadow maps (the main pass already rendered them this frame)
    renderer.render(this.scene, this.camera);
    renderer.shadowMap.autoUpdate = shadowAuto;
    this.scene.background = bg;
    renderer.autoClear = originalAutoClear;
    renderer.setClearColor(this._originalClearColor);
    renderer.setClearAlpha(originalClearAlpha);
    for (let i = n - 3; i >= 0; i -= 3) {
      const o = swap[i];
      if (swap[i + 2]) o.visible = true; else o.material = swap[i + 1];
      swap[i] = swap[i + 1] = null; // (no stale references to removed objects)
    }
  }

  /** The stock pass hides points / lines with a whole-scene traverse() every frame (invisible subtrees and every bone
   *  included): `_renderOverride` hides them during its own traverseVisible instead. */
  _overrideVisibility() {}

  _restoreVisibility() {}

  dispose() {
    super.dispose();
    // r186 leaves both of these shader programs alive across preset changes.
    this.gtaoMaterial.dispose();
    this.blendMaterial.dispose();
  }
}
