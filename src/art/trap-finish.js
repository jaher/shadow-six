// Blued steel polished along the rolled edge, with an oxide bloom around
// the cold rivets. Take the coordinates in the open tool, before its two
// sets of moving parts are regrouped for the eye pass. They then stay
// fixed through folding, carry, ground handoff and back again.
import { Float32BufferAttribute, Int8BufferAttribute, Vector3 } from 'three';
import { fibreMap, fibreShader } from './fibre-map.js';

export function markTrap(root) {
  const p=new Vector3(), n=new Vector3(), used=new Set();
  root.updateMatrixWorld();
  root.traverse(o=>{
    if (!o.isMesh) return;
    o.castShadow=o.material.name!=='trap:cover';
    o.receiveShadow=true;
    if (used.has(o.geometry)) o.geometry=o.geometry.clone();
    const g=o.geometry;
    used.add(g);
    const {position,normal}=g.attributes;
    const patch=new Float32BufferAttribute(new Float32Array(position.count*4),4);
    const field=new Int8BufferAttribute(new Int8Array(position.count*3),3,true);
    for (let i=0;i<position.count;i++) {
      p.fromBufferAttribute(position,i).applyMatrix4(o.matrixWorld);
      n.fromBufferAttribute(normal,i).transformDirection(o.matrixWorld);
      const up=Math.max(0,n.y);
      patch.setXYZW(i,p.x,p.y,p.z,up);
      field.setXYZ(i,n.x,n.y,n.z);
    }
    g.setAttribute('patina',patch);
    g.setAttribute('grainAxis',field);
  });
}

const steel=/* glsl */`
  vec3 p=springMark.xyz;
  vec3 w=projectionWeight(grainDir);
  vec4 scale=triplanarFibre(p*8.6,w);
  vec4 grit=triplanarFibre(p*32.7+vec3(.77,.20,.4),w);
  float r=length(p.xz);
  float sheen=1.-smoothstep(.0001,.0032,abs(abs(p.z)-.025));
  float wheel=smoothstep(.025,.036,p.y);
  float lipRadius=1.-smoothstep(.006,.017,abs(r-.18));
  float scar=lipRadius*wheel;
  float edge=max(springMark.w*(1.-springMark.w)*4.,sheen*(1.-step(.18,abs(p.z)))*smoothstep(.20,.25,abs(p.x)));
  float pit=grit.b-.48;
  float streak=smoothstep(.07,.61,scale.a+.41*grit.a);
  float freckles=scale.b+.58*pit;
  float rust=smoothstep(.56,.795,freckles+(.4*scale.a));
  float wear=clamp(.22*edge+.46*streak+.28*smoothstep(.61,.85,grit.b)+.15*scar,0.,.76);
  float band=smoothstep(.04,.058,p.y);
  float plate=1.-smoothstep(.065,.072,r);
  float lip=smoothstep(.053,.064,r)*plate;
  float stamped=plate*(1.-smoothstep(.0003,.0015,abs(r-.053)))*smoothstep(.031,.034,p.y);
  float pivot=1.-smoothstep(.006,.054,abs(abs(p.x)-.185)+abs(p.z));
  float post=1.-smoothstep(.007,.017,length(vec2(abs(p.x)-.137,p.z)));
  float recess=(1.-smoothstep(.013,.023,p.y))*smoothstep(.152,.24,abs(p.x));
  float seal=clamp(.61*pivot+.51*stamped+.3*post+.45*recess+.24*scar*(1.-band),0.,.81)*(1.-wear);
  float grain=dot(grit.rb-vec2(.5),vec2(.34,.89));
  float aged=clamp(rust*.94+.15*plate+.28*seal-.48*wear,0.,1.);
  vec3 iron=mix(diffuseColor.rgb,vec3(.109,.042,.013),aged);
  iron=mix(iron,vec3(.355,.332,.292),wear*(1.-.78*aged)+.2*lip);
  diffuseColor.rgb=iron*max(.29,.39+.98*scale.b+.76*grain+.12*band)*(1.-seal);
  metalnessFactor=mix(max(.52,metalnessFactor),.13,aged);
  roughnessFactor=clamp(.51+.31*aged-.28*wear+.3*grain-.075*band,.24,.93);
  normal=bumped(normal,-vViewPosition,.00037*pit+.00019*scale.b-.00012*streak-.00037*stamped);`;
const soil=/* glsl */`
  vec3 p=springMark.xyz;
  vec2 local=p.xz;
  vec4 grit=texture2D(fibreMap,local*14.7);
  vec4 rub=texture2D(fibreMap,mat2(.8,.6,-.6,.8)*local*3.1);
  float d=length(local/vec2(.456,.263));
  float pan=1.-smoothstep(.054,.10,length(local));
  float ring=1.-smoothstep(.008,.046,abs(length(local)-.18));
  float halo=.48*pan+.42*ring;
  float dust=clamp(.36+grit.b*.66+rub.b*.62+.21*grit.a,.3,1.43);
  float foot=1.-smoothstep(.001,.014,p.y);
  // The eye pass has its own depth buffer. Feather the scuff into
  // the actual ground and discard the buried skirt in both passes.
  float root=(1.-smoothstep(.36,.96,d+.36*(rub.b-.52)))*smoothstep(-.001,.012,p.y);
  float scatter=.37+1.33*(grit.b-.46)+1.22*(rub.b-.5);
  diffuseColor.a*=clamp(root*(.84+.71*scatter),0.,.91);
  diffuseColor.rgb*=dust*(1.-.24*foot-halo-.07*root);
  roughnessFactor=clamp(roughnessFactor+.3*(grit.b-.5),.62,1.);
  normal=bumped(normal,-vViewPosition,.0022*rub.b+.00165*grit.b+.00055*grit.a);`;

export function finishTrap(mat,earth=false) {
  mat.customProgramCacheKey=()=>earth ? 'trap-loam' : 'trap-blue';
  mat.onBeforeCompile=s=>{
    s.uniforms.fibreMap={value:fibreMap()};
    const v='varying vec4 springMark; varying vec3 grainDir;\n';
    s.vertexShader='attribute vec4 patina; attribute vec3 grainAxis;\n'+v+s.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nspringMark=patina;grainDir=grainAxis;');
    s.fragmentShader=v+fibreShader+s.fragmentShader.replace('#include <normal_fragment_maps>',
      '#include <normal_fragment_maps>\n'+(earth ? soil : steel));
  };
}
