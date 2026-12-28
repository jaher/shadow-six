import * as THREE from 'three';
import { fibreMap, fibreShader } from './fibre-map.js';
import { smock } from './tailoring.js';
import { addPortraitGrain } from './portrait-grain.js';

// Precipitation settles on exposed upward-facing fibres and painted steel.
// Evaluate the deposits in the bind frame so they follow the wearer as he turns.
export const exposure = /* glsl */ `
  uniform vec2 weather;
  void wornSurface(inout vec3 albedo, inout float rough, inout float metal,
                   inout float height, vec4 weave, vec4 flaws, float facing, float soil) {
    float slope = smoothstep(.21,.86,facing);
    float clump = flaws.b*.68+weave.b*.46+weave.a*.23;
    float stain = smoothstep(.53,.81,clump);
    float dirt = min(1.,soil*1.3+.55*slope)*stain;
    float melt = weather.x*dirt;
    float dust = weather.y*(dirt+.34*soil);
    float ice = weather.x*smoothstep(.698,.88,clump+.091*soil+.046*slope)*min(1.,slope+.55*soil);
    albedo *= 1.-.3*soil*stain-.28*melt;
    albedo = mix(albedo,vec3(.39,.239,.116),dust*.36);
    albedo = mix(albedo,vec3(.56,.64,.72),ice*.85);
    metal *= 1.-ice;
    rough = mix(rough-.16*melt,.82,min(1.,dust+ice));
    height += .0014*ice+.00026*dirt;
  }
`;

export const fieldFinish = /* glsl */ `
  if (skin<.5 && q.y < -79.) {
    float x = abs(mm.x), y = mm.y/fieldEye.y, z = mm.z;
    float seam = 0., sew = 0., height = 0.;
    float boot = (1.-cloth)*(1.-smoothstep(.075,.105,y));
    float scuff = smoothstep(.49,.84,pattern.a+stain.a*.66+grit*.68);
    float mud = 1.-smoothstep(.008,.23,y);
    float bib = apron*(1.-cloth)*smoothstep(.44,.54,y);
    float clothMask = max(cloth,bib);
    // The Sapper's thick jerkin is outside the separate wool shirt mesh.
    if (bib>.5) {
      float waist = bell((y-.653)/.039);
      float tails = 1.-smoothstep(.54,.67,y);
      float ridge = sin(x*.066+sin(z*.025+mm.y*.019));
      float pull = crease(fieldPos)*waist+ridge*tails;
      float edge = abs(mod((y-.66)*fieldEye.y+37.,74.)-37.);
      float stud = (1.-smoothstep(4.,6.,length(vec2(mm.x-4.,edge))))*step(110.,z);
      float placket = bell((mm.x+14.)/2.1)*smoothstep(64.,117.,z);
      diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.108,.058,.032),.68);
      diffuseColor.rgb *= 1.+pull*.23-waist*.17-.46*placket;
      diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.17,.12,.067),stud);
      height += .0032*pull-.0018*placket+.0018*stud;
      seam += bell((mm.x+10.)/.87)*smoothstep(90.,125.,z);
    }
    if (clothMask>.05 && boot<.5) {
      float leg = smoothstep(.10,.16,y)*(1.-smoothstep(.45,.53,y));
      float legEdge = bell((z-13.+11.*sin(y*22.))/1.86)*leg;
      float cuff = bell((y-.124)/.003);
      float outer = smoothstep(103.,174.,x);
      float knee = bell((y-.304)/.048);
      float fold = sin(mm.y*.117+x*.058+sin(.039*z+mm.y*.041)*1.42);
      float wrinkle = (knee+.43*bell((y-.142)/.02))*fold;
      float press = bell((y-.649)/.018);
      float shoulder = bell((y-.865)/.08);
      float strap = bell((x-81.)/26.)*smoothstep(.62,.77,y)*smoothstep(78.,127.,z);
      float back = (1.-smoothstep(-114.,-42.,z))*bell((y-.765)/.119)*bell(x/144.);
      float arm = smoothstep(208.,291.,x);
      float elbow = bell((y-.75)/.049)*arm;
      float pinch = sin(.088*(x-mm.y+z*.32)+1.44*sin(.031*mm.y+.013*x));
      float sleeveSeam = bell((z-22.-.64*max(x-371.,0.))/2.)*arm;
      seam += (legEdge+cuff)*outer+sleeveSeam;
      sew = seam*smoothstep(-.5,.05,sin(mm.y*1.42+z*.9+x*.15))*fine;
      float creaseH = .52*wrinkle+.5*elbow*pinch+.23*press*fold+.21*shoulder*fold;
      float light = 1.+.92*thread+.69*grit+.49*(stain.b-.5)+.31*creaseH;
      float ao = .16*seam+.23*strap+.45*back+.18*press+.11*elbow;
      diffuseColor.rgb *= max(.3,light-ao+.39*sew);
      diffuseColor.rgb += (.057*scuff+.044*sew)*vec3(1.,.87,.64);
      height += .00068*thread+.00035*grit+.0034*creaseH-.0011*seam+.0009*sew;
      roughnessFactor = mix(.86,.59,bib)-.18*thread+.14*grit+.21*(stain.b-.5)-.085*scuff;
      ${smock}
      metalnessFactor = 0.;
    } else if (boot>.5) {
      float sole = 1.-smoothstep(18.,22.,mm.y);
      float creaseToe = sin(z*.37+x*.13+grit*1.2)*bell((z-105.)/39.);
      float welt = bell((mm.y-24.)/1.7);
      float toe = bell((z-140.)/2.1);
      float edge = welt+toe*smoothstep(20.,29.,mm.y);
      float threadStep = smoothstep(-.1,.26,sin((x+z)*1.37))*fine;
      vec3 shoe = vec3(.040,.025,.018)*(1.+grit+stain.b-.5+.25*creaseToe);
      diffuseColor.rgb = mix(shoe,vec3(.012,.011,.009),sole);
      diffuseColor.rgb += (.14*scuff+.065*edge*threadStep)*vec3(.79,.55,.31);
      height += .0014*welt-.00084*toe+.00076*creaseToe+.00024*grit;
      roughnessFactor = .45+.17*sole+.32*(stain.b-.5)+.15*grit;
      metalnessFactor = 0.;
    } else {
      // Steel clasps, fasteners and the painted shells of belt grenades.
      diffuseColor.rgb *= 1.+.59*grit;
      diffuseColor.rgb += vec3(.05,.047,.042)*scuff;
      roughnessFactor = .61+.24*grit-.23*scuff;
      metalnessFactor = .18+.47*scuff;
      height += .00018*grit-.00016*scuff;
    }
    wornSurface(diffuseColor.rgb,roughnessFactor,metalnessFactor,height,pattern,stain,
      fieldNormal.y,.15+.82*mud+.29*bell((y-.31)/.08));
    relief += height;
  }
`;

export function headwear(base, type, weather, tailored, detail = { value:1 }, goggles=false) {
  const mat = tailored ? new THREE.MeshStandardMaterial({ vertexColors:true }) : base.clone();
  const service = type === 'officer_cap' && tailored;
  const key = service ? 'visor-cap' : goggles ? 'goggle-cap' : tailored ? 'field-cap' : base.customProgramCacheKey();
  const steel = type === 'mk3' || type === 'm35';
  mat.customProgramCacheKey = () => key + '|headwear';
  mat.onBeforeCompile = (sh, renderer) => {
    if (!tailored) base.onBeforeCompile(sh, renderer);
    sh.uniforms.weather = { value: weather };
    sh.uniforms.fibreMap = { value: fibreMap() };
    sh.uniforms.steel = { value: +steel };
    sh.uniforms.fieldCap = { value: tailored && !steel && !service && type!=='pith' ? (type === 'flat_cap' ? 2 : 1) : 0 };
    sh.uniforms.capDetail = detail;
    const varyings = 'varying vec3 capPos, capNormal;\n' + (service || goggles ? 'varying vec4 visorFinish;\n' : '');
    if (service || goggles) sh.vertexShader = 'attribute vec4 capFinish;\n' + sh.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\nvisorFinish=capFinish;');
    sh.vertexShader = varyings + sh.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\ncapPos = position; capNormal = normal;');
    sh.fragmentShader = fibreShader + exposure + varyings + 'uniform float steel, fieldCap, capDetail;\n' +
      sh.fragmentShader.replace('#include <normal_fragment_maps>', `
        #include <normal_fragment_maps>
        vec3 baseCap = diffuseColor.rgb;
        vec3 weights = projectionWeight(capNormal);
        vec4 speck = triplanarFibre(capPos*26.,weights);
        vec4 flaws = triplanarFibre(capPos*6.7,weights);
        float mottling = flaws.b-.5;
        float pit = speck.b-.5;
        float height = pit*.00036+mottling*.0013;
        float sunward = capNormal.y;
        if (steel>.5) {
          float brim = smoothstep(.83,1.,length((capPos.xz-vec2(0.,.054))*vec2(7.52,7.02)));
          float scrape = smoothstep(.18,.68,speck.a*.58+flaws.a+brim*.32+pit*.37);
          float bare = smoothstep(.43,.79,flaws.a+pit*.62+brim*.51+mottling*.45);
          float rust = smoothstep(.34,.58,flaws.b)*scrape*(1.-bare);
          float dent = smoothstep(.66,.94,flaws.b+.18*pit);
          vec3 enamel = mix(diffuseColor.rgb,vec3(.061,.075,.046),.32);
          enamel *= max(.38,1.+mottling*1.4+pit*1.02+scrape*.42-dent*.28);
          diffuseColor.rgb = mix(enamel,vec3(.146,.062,.026),rust*.69);
          diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.32,.30,.25),bare);
          metalnessFactor = .085+.89*bare;
          roughnessFactor = .58+mottling*.43+.23*pit-.26*bare;
          height -= .00022*scrape+.00036*bare+.00127*dent;
        } else {
          #ifdef FIELD_GRAIN
            speck.g = .5+scanGrain(capPos*8.3333,weights).g;
          #endif
          if (fieldCap > 1.5) {
            vec2 checkUv = vec2(capPos.x+capPos.z,capPos.y-capPos.z);
            float plaid = cos(checkUv.x*345.)+cos(checkUv.y*345.);
            diffuseColor.rgb *= 1.+.073*plaid+.19*smoothstep(1.45,2.,plaid);
          } else if (fieldCap>.5) {
            float dye = triplanarFibre(capPos*1.43,weights).b+.34*mottling;
            diffuseColor.rgb *= mix(vec3(.53,.76,.51),vec3(1.12,.81,.67),smoothstep(.48,.52,dye));
            diffuseColor.rgb *= .47+.53*smoothstep(.35,.385,dye);
          }
          diffuseColor.rgb *= max(.24,1.+.95*pit+.73*(speck.g-.5)+.83*mottling);
          roughnessFactor = .81+.16*pit;
          height += .0004*(speck.g-.5);
        }
        ${service ? `
          // Only fittings and cord carry metal. Keep the peak broad and
          // glossy with much finer grain than the dyed serge over it.
          float faceMm = 1000.*abs(capPos.x);
          float seam = visorFinish.z*(1.-smoothstep(.1,1.1,faceMm))*(1.-smoothstep(.8,3.,fwidth(faceMm)));
          float phase = visorFinish.w;
          float cord = cos(phase)*step(1.,phase)*(1.-smoothstep(1.7,3.14,fwidth(phase)));
          diffuseColor.rgb *= 1.+.24*cord-.35*seam;
          roughnessFactor -= visorFinish.x*(.53-.26*pit+.07*cord);
          metalnessFactor = visorFinish.y;
          height = height*(1.-.9*visorFinish.x)+.00025*cord-.00046*seam;
        ` : ''}
        wornSurface(diffuseColor.rgb,roughnessFactor,metalnessFactor,height,speck,flaws,sunward,.04);
        ${goggles ? `
          if (visorFinish.x+visorFinish.y>.5) {
            diffuseColor.rgb = baseCap*(1.+.13*mottling);
            metalnessFactor = .03;
            roughnessFactor = mix(.75,.14,visorFinish.y);
            height = pit*.00013*(1.-visorFinish.y);
          }
        ` : ''}
        // Keep the tactical dye through the handoff. The larger camouflage
        // patches are visible long before the weave can be resolved.
        float blendCap = capDetail;
        ${service ? 'blendCap *= 1.-smoothstep(3.2,4.8,length(vViewPosition));' : ''}
        diffuseColor.rgb = mix(baseCap,diffuseColor.rgb,blendCap);
        metalnessFactor *= blendCap;
        roughnessFactor = mix(.78,roughnessFactor,blendCap);
        normal = bumped(normal,-vViewPosition,height*blendCap);
      `);
    addPortraitGrain(sh);
  };
  return mat;
}
