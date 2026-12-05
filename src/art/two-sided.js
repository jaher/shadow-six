/**
 * Thin sheets drawn from both sides (user 2026-12-04: "check there are no missing surfaces or we see triangles from the
 * back and see through objects"; tools/art/faces.mjs). Cloth — tent canvas, awnings, hessian curtains, tarpaulins,
 * sacking — and the bombed shells' open walls (art/ruin-dress.js) are single sheets in their models: seen from behind
 * (a tent's inside through its door, an awning from under it, a shell's wall from inside the ruin) the back faces were
 * culled and the player looked straight through them. `twoSided(m)` draws a material's back faces too and changes
 * nothing else the frame draws:
 *  - a back face is shaded as the side the player sees (three flips its shading normal: no black or bright backs);
 *  - the sun's shadow map draws the material exactly as before (shadowSide = BackSide, what three drew a front-sided
 *    material's shadow with): the same shadows at the same cost — a snowy shed's hessian casts what it cast;
 *  - three offsets each fragment's shadow lookup along its vertex normal (normalBias), which on a back face points AWAY
 *    from the side seen: a sunlit back would look its shadow up behind its own sheet and read shadowed. A back face
 *    takes the mirrored offset instead (the lookup moves off the side it shows, as a front face's does);
 *  - a back face loses every depth tie: it writes its depth BACK_DEPTH (3 cm) further from the camera. Two-sided now,
 *    a model's back faces met what used to hide them — the opposite face of a sheet built as two quads back to back, an
 *    inner layer flush with a wall's inside, a base flush with the ground — and fought them (tools/art/zfight.mjs);
 *    the front faces win as before. (The material writes its depth: no early depth test for it — cloth and the shells
 *    are a small share of the frame);
 *  - a back face takes a neutral ambient occlusion (BACK_AO) instead of the baked aoMap: the kit bakes it for the side
 *    the face was modelled for, and on the inverted panels and the shells' open walls that side is the inside — the
 *    newly drawn faces came out black (the verify of 2026-12-04). Measured against the same material's front in shade
 *    (the m11 tent's back-face gable against its shaded side wall; the m16 shell's inner brick against its shaded
 *    outer brick): cloth 0.55, shells 1.0 (a shell's outer walls stand in the open, the baked AO of its walls' inside
 *    is the room's: its back faces take none). One shared uniform a value (twoSidedAo: tools can try another);
 *  - front faces draw exactly as before (the same shader math: three's back-face flips multiply by 1 there).
 * The AO prepass is left as it was (engine/gtao-alpha.js draws its stock front-sided normals): the depth / normal
 * buffer every other surface's ambient occlusion reads does not change.
 * @module art/two-sided
 */
import * as THREE from 'three';

const NB_PARS = /* glsl */ `
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
varying vec4 vTwoSidedNB[ NUM_DIR_LIGHT_SHADOWS ];
#endif`;
const NB_VERT = /* glsl */ `
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_DIR_LIGHT_SHADOWS; i ++ ) {
		vTwoSidedNB[ i ] = directionalShadowMatrix[ i ] * vec4( shadowWorldNormal * directionalLightShadows[ i ].shadowNormalBias, 0.0 );
	}
	#pragma unroll_loop_end
#endif`;
/** How far behind its own surface a back face writes its depth (m): it loses every tie (see the module notes). */
export const BACK_DEPTH = 0.03;
const DZ_PARS = /* glsl */ `
varying float vTwoSidedDz;`;
// (the window depth the vertex would have BACK_DEPTH further along the view: exact for the game's orthographic camera,
// near enough for a perspective one)
const DZ_VERT = /* glsl */ `
{
	vec4 tsBack = projectionMatrix * ( mvPosition + vec4( 0.0, 0.0, - ${BACK_DEPTH.toFixed(4)}, 0.0 ) );
	vTwoSidedDz = ( tsBack.z / tsBack.w - gl_Position.z / gl_Position.w ) * 0.5;
}`;
const DZ_FRAG = /* glsl */ `
gl_FragDepth = clamp( gl_FragCoord.z + ( gl_FrontFacing ? 0.0 : vTwoSidedDz ), 0.0, 1.0 );`;
/**
 * The ambient occlusion a back face takes (0..1) in place of the baked aoMap, by kind: a back face reads as the same
 * material's front in shade — never black, never glowing (see the module notes for how they were measured).
 */
export const BACK_AO = { cloth: 0.55, shell: 1.0 };
const AO_UNIFORMS = new Map();
/** The shared uniform of a back-face AO value (every material with that value reads it). */
export const twoSidedAo = (k) => { if (!AO_UNIFORMS.has(k)) AO_UNIFORMS.set(k, { value: k }); return AO_UNIFORMS.get(k); };
const AO_PARS = /* glsl */ `
uniform float uBackAo;`;
const COORD = 'vDirectionalShadowCoord[ i ] ) : 1.0;';
/** three's lights_fragment_begin with each directional shadow lookup's normal offset mirrored on back faces. */
const lightsBegin = () => {
  const src = THREE.ShaderChunk.lights_fragment_begin;
  if (!src.includes(COORD)) return null; // (a three whose chunk differs: back faces keep three's own lookup)
  return src.replace(COORD, '( gl_FrontFacing ? vDirectionalShadowCoord[ i ] : vDirectionalShadowCoord[ i ] - 2.0 * vTwoSidedNB[ i ] ) ) : 1.0;');
};

/**
 * Draw `m`'s back faces too (in place, idempotent; a material already double- or back-sided is left alone). Chains
 * any existing onBeforeCompile and program key (anti-tiling, the snow cover added later chains this one).
 * @param {THREE.Material} m a lit material (MeshStandard / MeshPhysical / MeshLambert / MeshPhong)
 * @param {{backAo?: number}} [o] the back faces' ambient occlusion (BACK_AO.cloth, BACK_AO.shell)
 * @returns {THREE.Material} m
 */
export function twoSided(m, { backAo = BACK_AO.cloth } = {}) {
  if (!m || m.userData?.twoSided || m.side !== THREE.FrontSide) return m;
  m.userData.twoSided = true;
  m.userData.twoSidedAo = backAo;
  const aoU = twoSidedAo(backAo);
  m.shadowSide = THREE.BackSide;
  m.side = THREE.DoubleSide;
  const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey.call(m);
  m.onBeforeCompile = function (sh, r) {
    if (prev) prev.call(this, sh, r);
    // back faces: the neutral AO (anti-tiling inlines its own aoMap code — `float ambientOcclusion = …` — and leaves the
    // include commented; else the include is expanded here to reach the same line)
    if (sh.fragmentShader.includes('#include <common>')) {
      let f = sh.fragmentShader;
      if (!f.includes('float ambientOcclusion = ')) f = f.replace(/^[ \t]*#include <aomap_fragment>/m, THREE.ShaderChunk.aomap_fragment);
      if (f.includes('float ambientOcclusion = ')) {
        sh.fragmentShader = f.replace('#include <common>', `#include <common>${AO_PARS}`).replace('float ambientOcclusion = ', 'float ambientOcclusion = ! gl_FrontFacing ? uBackAo : ');
        sh.uniforms.uBackAo = aoU;
      }
    }
    if (sh.vertexShader.includes('#include <project_vertex>') && sh.fragmentShader.includes('#include <dithering_fragment>')) {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>${DZ_PARS}`).replace('#include <project_vertex>', `#include <project_vertex>${DZ_VERT}`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>${DZ_PARS}`).replace('#include <dithering_fragment>', `#include <dithering_fragment>${DZ_FRAG}`);
    }
    const begin = lightsBegin();
    if (!begin || !sh.vertexShader.includes('#include <shadowmap_vertex>') || !sh.fragmentShader.includes('#include <lights_fragment_begin>')) return;
    sh.vertexShader = sh.vertexShader.replace('#include <shadowmap_pars_vertex>', `#include <shadowmap_pars_vertex>${NB_PARS}`)
      .replace('#include <shadowmap_vertex>', `#include <shadowmap_vertex>${NB_VERT}`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>${NB_PARS}`)
      .replace('#include <lights_fragment_begin>', begin);
  };
  m.customProgramCacheKey = () => `${prevKey}|twoSided3`;
  // Material.clone() drops instance hooks: a clone (a burnt / painted / offset variant) is two-sided too
  const own = Object.hasOwn(m, 'clone') ? m.clone : null; // (anti-tiling's own clone hook, chained)
  m.clone = function () {
    const c = own ? own.call(this) : Object.getPrototypeOf(this).clone.call(this);
    c.side = THREE.FrontSide; c.shadowSide = null; c.userData.twoSided = false;
    return twoSided(c, { backAo });
  };
  m.needsUpdate = true;
  return m;
}

/** Library cloth: the kit's cloth materials (tools/blender/kit/lib/materials.json; GLB material names, `~tint`). */
export const CLOTH_MATERIAL = /^kit:(tent_canvas|canvas|canvas_camo|hessian|burlap_bag)(~|$)/;
