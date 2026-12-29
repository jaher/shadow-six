import { Vector3 } from 'three';

// Both poses use the same charge-hand bake. The shorter, square radio
// needs less lateral travel and a later lift around the hard lower edge.
export function parcelGrasp(part,radio=false) {
  const mat=part.gloves.material, shade=mat.onBeforeCompile;
  const controls = part.palms = new Vector3();
  mat.customProgramCacheKey = ()=>radio ? 'carry-radio-release' : 'carry-palm-release';
  const distance = radio ? '57.' : '82.';
  const rise = radio ? '.52' : '.46';
  const inset = radio ? '48.' : '0.';
  mat.onBeforeCompile = function(shader,renderer) {
    shade.call(this,shader,renderer);
    shader.uniforms.settle = { value:controls };
    shader.vertexShader = 'uniform vec3 settle;\n'+shader.vertexShader
      // Baked palm occlusion includes the parcel. Return diffuse sky
      // gradually as the fingers slide free. Keep the folds under the cuff.
      .replace('openSky=faceDir.w;',`
        float sky = cloth.w < .08 ? .86*smoothstep(.15,.79,settle.y) : 0.;
        openSky=mix(faceDir.w, .76+.24*faceDir.w,sky);
      `)
      .replace('#include <defaultnormal_vertex>',`
        float side = sign(position.x);
        float loose = settle.y + side*.08*settle.y*(1.-settle.y)*(1.-smoothstep(.25,.48,settle.y));
        float pull = settle.z - side*.52*settle.z*(1.-settle.z);
        vec3 base = vec3(116.*side,-40.,-93.);
        float arm = dot(position-base,vec3(.39*side,-.37,-.84));
        float elbow = smoothstep(-28.,45.,arm);
        float land = smoothstep(.61,.915,settle.y);
        float freeHand = smoothstep(.915,1.,settle.y);
        float turn = .725*land + .275*freeHand;
        float leave = smoothstep(.0,.6,pull);
        float roll = side*(.73+${radio ? '.84' : '1.01'}*leave)*turn*(1.-.9*smoothstep(-14.,158.,arm));
        float palm = smoothstep(-49.,-21.,position.z);
        // Keep the thumb pad together, bending through its web. The
        // palm faces the viewer while the weight passes to the ground.
        float thumb = (1.-smoothstep(-41.,-20.,position.z))*smoothstep(-18.,16.,position.y);
        float cup = ${radio ? '.25' : '.30'}*turn*thumb;
        // Relax the extended fingers once the weight is on the ground.
        // Match the extra flex to the lateral clearance below.
        float relax = ${radio ? 'smoothstep(.755,.945,settle.y)' : '0.'};
        float load = .35*turn + ${radio ? '.33*leave + .22*relax*(1.-.74*leave)' : '.47*leave'};
        float curl = -.67*load*smoothstep(0.,89.,position.z);
        mat2 brace = mat2(cos(cup),sin(cup),-sin(cup),cos(cup));
        mat2 release = mat2(cos(curl),sin(curl),-sin(curl),cos(curl));
        float pitch = (${radio ? '.88' : '1.03'}*settle.x-.22*pull)*elbow;
        mat2 hinge = mat2(cos(pitch),sin(pitch),-sin(pitch),cos(pitch));
        mat2 twist = mat2(cos(roll),sin(roll),-sin(roll),cos(roll));
        objectNormal.yz = release*brace*objectNormal.yz;
        objectNormal.xy = twist*objectNormal.xy;
        objectNormal.yz = hinge*objectNormal.yz;
        #include <defaultnormal_vertex>`)
      .replace('#include <begin_vertex>',`
        #include <begin_vertex>
        vec2 c = vec2(-26.,-61.);
        transformed.yz = brace*(transformed.yz-c)+c;
        vec2 knuckle = vec2(-19.,16.);
        transformed.yz = release*(transformed.yz-knuckle)+knuckle;
        transformed.x += (transformed.x - side*111.)*palm*pull*.17;
        transformed -= base;
        transformed.xy = twist*transformed.xy;
        transformed.yz = hinge*transformed.yz;
        transformed += base;
        // Slide under the straps, rounding the padded lower corner.
        // The hand keeps light pressure on the side as the wrist turns.
        float slide = smoothstep(0.,.48,loose);
        float strap = ${radio ? '0.' : '.79*smoothstep(.01,.06,slide)*(1.-smoothstep(.445,.60,slide))'};
        float edge = 1.5707963*smoothstep(${rise},.63,settle.y);
        float span = ${distance}*slide + 13.*sin(edge) + (11.9-4.2*land)*land + 1.65*relax;
        float rise = 14.*(1.-cos(edge)) - strap + 62.*land;
        transformed += vec3(side*(span + 6.3*freeHand + 22.*leave - ${inset}),
          rise + 28.*freeHand + 83.*pull,-23.*slide - 5.*freeHand - 446.*pull);
`);
  };
}
