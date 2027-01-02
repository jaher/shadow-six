// Surface wear on the reveals. Reuse the masonry and iron batches.
// The two bytes per vertex carry a construction mask and a damp line.
// All streaks attach to the wall, with derivatives taken before branching.
import { RepeatWrapping } from 'three';
import { loadCompressedTexture } from '../engine/texture-memory.js';
import { scopedMemo, pendingTextureBytes, textureBytes } from '../engine/scoped-assets.js';
import { sessionCache } from '../engine/asset-cache.js';
import { atNoiseTexture } from './anti-tiling.js';

const maps = new Map();
function flecks() {
  // Higgsfield granite, desaturated and used as linear mineral density
  // within the limestone, at a finer scale than the bed itself.
  return scopedMemo(
    'fort:grain',
    maps,
    'quartz',
    () => {
      const t = loadCompressedTexture(new URL('../../assets/textures/quay/granite_diff.webp', import.meta.url).href, (tex) =>
        sessionCache.updateBytes('fort:grain:quartz', textureBytes(tex))
      );
      t.wrapS = t.wrapT = RepeatWrapping;
      t.anisotropy = 8;
      return t;
    },
    { bytes: pendingTextureBytes, free: (t) => t.dispose() }
  );
}

export function weatherTrim(mat, metal) {
  const quartz = flecks();
  const prev = mat.onBeforeCompile,
    key = mat.customProgramCacheKey();
  mat.customProgramCacheKey = () => key + (metal ? '|gate-stock' : '|cut-stone');
  mat.onBeforeCompile = function (shader, renderer) {
    prev.call(this, shader, renderer);
    shader.uniforms.tQuartz = { value: quartz };
    shader.uniforms.tPitting = { value: atNoiseTexture() };
    const vertex = 'varying vec2 vCoat; varying vec3 vStone;\n';
    shader.vertexShader =
      vertex +
      'attribute vec2 coat;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        vCoat = coat;
        vStone = position;
      `
      );
    shader.fragmentShader =
      vertex +
      'uniform sampler2D tPitting, tQuartz;\n' +
      shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          `
      #include <color_fragment>
      float wet=0.;
      float oxide=0., lichen=0.;
      vec2 uvMineral = vStone.xz + vec2(.58,-.84)*vStone.y;
      vec2 a = dFdx(uvMineral), b = dFdy(uvMineral);
      vec2 flow=vec2(dot(vStone.xz,vec2(1.37,-1.63)),vStone.y*.29);
      vec2 da=dFdx(flow), db=dFdy(flow);
      if (vCoat.x>.5) {
        vec4 pits=textureGrad(tPitting,uvMineral*1.82,a*1.82,b*1.82);
        vec3 m=textureGrad(tPitting,uvMineral*.83,a*.83,b*.83).rgb;
        vec3 stain=textureGrad(tPitting,flow,da,db).rgb;
        float streak=smoothstep(.4,.84,.45*stain.r+.35*stain.b+.2*pits.g);
        vec3 grains=textureGrad(tQuartz,uvMineral*1.24,a*1.24,b*1.24).rgb;
        float grit=clamp((pits.a-.5)*.7+(pits.g-.5)*.31+(grains.g-.57)*2.1,-.55,.47);
        wet=clamp(vCoat.y*(.37+streak+.26*grit),0.,1.);
        float mineral=smoothstep(.52,.77,.64*m.g+.36*pits.b+grit*.18);
        diffuseColor.rgb *= vec3(.98,.955,.9)*(1.+grit*(.73-.34*wet)+(m.r-.5)*.22);
        ${
          metal
            ? `
          // Compensate for the almost black cast-iron base scan;
          // sockets collect water and flake first.
          oxide=smoothstep(.45,.83,.39*pits.r+.24*stain.g+.41*grit+.24*wet);
          diffuseColor.rgb *= vec3(11.8,11.6,10.9);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.116,.043,.014)*(1.+grit),oxide);
        `
            : `
          // The waterline is fixed to masonry in world space. Reuse
          // the stone fields so the damp wicks further into the pits.
          // The separate coating range leaves glazing and jambs alone.
          if (vCoat.x < .85) {
            float tide=vStone.y+.1+(m.r-.5)*.15+(pits.g-.5)*.048;
            float soak=(1.-smoothstep(.0,.175,tide))*(1.-smoothstep(.34,.8,-tide));
            wet=max(wet,.89*soak);
            lichen=smoothstep(.47,.79,.47*m.g+.31*pits.r+.23*stain.g+.12*soak);
            diffuseColor.rgb*=mix(vec3(1.34,1.31,1.28),vec3(.84,.99,.54),lichen);
            diffuseColor.rgb+=vec3(.037,.044,.014)*lichen;
          }
          diffuseColor.rgb *= mix(vec3(1.),vec3(.53,.55,.47),wet);
          diffuseColor.rgb *= mix(vec3(1.),vec3(.62,.55,.48),streak*.64);
          diffuseColor.rgb += vec3(.09,.082,.075)*mineral*(1.-.75*wet);
        `
        }
      }
    `
        )
        .replace(
          '#include <normal_fragment_begin>',
          `
      roughnessFactor=clamp(roughnessFactor*(1.-.26*wet)+.22*oxide+.13*lichen,.08,1.);
      metalnessFactor*=1.-.86*oxide;
      #include <normal_fragment_begin>
    `
        );
  };
}
