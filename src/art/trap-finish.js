// Blued steel polished along the rolled edge, with an oxide bloom around
// the cold rivets. Take the coordinates in the open tool, before its two
// sets of moving parts are regrouped for the eye pass. They then stay
// fixed through folding, carry, ground handoff and back again.
import { Float32BufferAttribute, Int8BufferAttribute, Matrix4, Vector3 } from 'three';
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
    // Keep the pressed tongue and burnished tips distinct after
    // batching their geometry with the plate and toothed bands.
    const finish=o.name==='trap_tongue' ? -1 : o.material.name==='trap:teeth' ? 1 : 0;
    const field=new Int8BufferAttribute(new Int8Array(position.count*4),4,true);
    for (let i=0;i<position.count;i++) {
      p.fromBufferAttribute(position,i).applyMatrix4(o.matrixWorld);
      n.fromBufferAttribute(normal,i).transformDirection(o.matrixWorld);
      const up=Math.max(0,n.y);
      patch.setXYZW(i,p.x,p.y,p.z,up);
      field.setXYZW(i,n.x,n.y,n.z,finish);
    }
    g.setAttribute('patina',patch);
    g.setAttribute('grainAxis',field);
  });
}

const steel=/* glsl */`
  vec3 p=springMark.xyz;
  vec3 w=projectionWeight(grainDir.xyz);
  vec4 scale=triplanarFibre(p*8.6,w);
  vec4 grit=triplanarFibre(p*32.7+vec3(.77,.20,.4),w);
  float tooth=max(0.,grainDir.w);
  float tongue=max(0.,-grainDir.w);
  float r=length(p.xz);
  float sheen=1.-smoothstep(.0001,.0032,abs(abs(p.z)-.025));
  float wheel=smoothstep(.025,.036,p.y);
  float lipRadius=1.-smoothstep(.006,.017,abs(r-.18));
  float scar=lipRadius*wheel;
  float edge=max(springMark.w*(1.-springMark.w)*4.,sheen*(1.-step(.18,abs(p.z)))*smoothstep(.20,.25,abs(p.x)));
  // Keep file cuts fixed in the steel as it folds. Filter the coarse
  // grind, then retire its height and polish before they turn to glints.
  float pixel=max(length(dFdx(p)),length(dFdy(p)));
  float close=1.-smoothstep(.00065,.0036,pixel);
  float pit=grit.b-.48;
  float streak=smoothstep(.04,.46,scale.a+.35*grit.a)*close;
  float band=smoothstep(.045,.064,p.y);
  float plate=(1.-tongue)*(1.-smoothstep(.065,.070,r))*smoothstep(.026,.031,p.y);
  float lip=smoothstep(.057,.064,r)*plate;
  float stamped=plate*(1.-smoothstep(.0002,.0018,abs(r-.053)));
  float stud=length(vec2(abs(p.x)-.137,p.z));
  float washers=1.-smoothstep(.0001,.002,abs(stud-.0078));
  // The band is rubbed on the outside, black and pitted along the
  // spring. The dished plate keeps its oxide away from the bearing.
  float rim=scar*smoothstep(.004,.009,abs(r-.18))*(1.-band);
  float heel=(1.-smoothstep(.014,.047,length(p.xz-vec2(-.006,.005))))*plate;
  // A thin steel fillet occludes the foot of each raised flat. Resolve
  // its file bevel only when the geometric footprint covers several pixels.
  float grind=tooth*close*smoothstep(.45,.72,abs(grainDir.y))*(.64+.36*streak);
  float bed=tooth*(1.-smoothstep(.042,.051,p.y));
  float polished=.47*edge+.52*rim+.35*lip+.46*streak+.29*washers+.24*heel+.12*band;
  polished+=tongue*(.24+.34*edge)+tooth*(.03+.31*band)+.46*grind;
  float freckles=scale.b+.72*pit;
  float oxide=freckles+.16*(plate-stamped)-.42*polished+.10*(1.-springMark.w);
  float rust=smoothstep(.51,.812,oxide);
  float wear=clamp(polished*(.38+.76*scale.b)+.26*smoothstep(.61,.85,grit.b),0.,.86);
  float pivot=1.-smoothstep(.006,.054,abs(abs(p.x)-.185)+abs(p.z));
  float post=1.-smoothstep(.007,.017,stud);
  float recess=(1.-smoothstep(.013,.023,p.y))*smoothstep(.152,.24,abs(p.x));
  float seal=clamp(.61*pivot+.51*stamped+.3*post+.45*recess+.24*scar*(1.-band),0.,.81)*(1.-wear);
  float grain=dot(grit.rb-vec2(.5),vec2(.34,.89));
  float aged=clamp(rust+.18*plate+.42*seal-.48*wear,0.,1.);
  vec3 iron=mix(diffuseColor.rgb*vec3(.78,.87,1.03),vec3(.42,.40,.36),wear);
  // The flat on the catch has lost its finish but not its blue
  // temper. A narrow contact line follows the free end of the tab.
  vec2 tab=mat2(.955336,.295520,-.295520,.955336)*(p.xz-vec2(.04,.058));
  float join=length(max(abs(tab)-vec2(.007,.0455),0.));
  float seam=plate*(1.-smoothstep(.0002,.0055,join));
  iron=mix(iron,vec3(.08,.09,.102),.52*tooth*(1.-.71*wear));
  iron=mix(iron,vec3(.086,.101,.113),tongue*.84);
  vec3 patina=mix(vec3(.046,.016,.010),vec3(.245,.094,.027),smoothstep(.47,.90,freckles));
  float grainTone=clamp(.49+.93*scale.b+.72*grain,.29,1.6);
  diffuseColor.rgb=mix(iron,patina,aged)*grainTone*(1.-seal)*(1.-.66*seam)*(1.-.21*bed);
  metalnessFactor=mix(max(.70,metalnessFactor),.06,aged);
  roughnessFactor=clamp(.53+.34*aged-.33*wear+.38*grain-.074*band,.225,.94);
  float cut=close*(.00035*pit-.00015*streak-.00028*rust);
  normal=bumped(normal,-vViewPosition,cut+.00026*scale.b-.00043*stamped-.00025*washers);`;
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
  // Snow packs against the sides of the bar before spilling over
  // the top. Ease through the last few millimetres. A plain depth
  // test leaves a sharp triangular cut wherever the surfaces meet.
  float side=abs(pressed.z);
  float leaf=smoothstep(.162,.202,abs(pressed.x));
  float metal=1.-smoothstep(.011,.027,side-.010*leaf);
  float lip=.018+.003*leaf;
  float fill=smoothstep(lip,lip+.009,pressed.y+clamp(.004*scatter,-.004,.004)-.002);
  diffuseColor.a*=clamp(root*(.84+.71*scatter),0.,.91)*mix(1.,fill,metal);
  diffuseColor.rgb*=dust*(1.-.24*foot-halo-.07*root);
  roughnessFactor=clamp(roughnessFactor+.3*(grit.b-.5),.62,1.);
  normal=bumped(normal,-vViewPosition,.0022*rub.b+.00165*grit.b+.00055*grit.a);`;

export function finishTrap(mat,cover,body) {
  // Fit the scuff in the frame of the moving bar. The mound stays
  // aligned to the ground while the eye model pivots about the loaded
  // palm. Its compression and yaw must carry through the handoff.
  const bed=cover && new Matrix4();
  if (bed) mat.onBeforeRender=()=>bed.copy(body.matrix).invert().multiply(cover.matrix);
  mat.customProgramCacheKey=()=>bed ? 'trap-loam' : 'trap-blue';
  mat.onBeforeCompile=s=>{
    s.uniforms.fibreMap={value:fibreMap()};
    if (bed) s.uniforms.barSpace={value:bed};
    const v='varying vec4 springMark; varying vec4 grainDir;\n'+(bed?'varying vec3 pressed;\n':'');
    const coords=bed?'pressed=(barSpace*vec4(patina.xyz,1.)).xyz;':'';
    s.vertexShader='attribute vec4 patina; attribute vec4 grainAxis;\n'+v+
      (bed?'uniform mat4 barSpace;\n':'')+
      s.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\nspringMark=patina;grainDir=grainAxis;'+coords);
    s.fragmentShader=v+fibreShader+s.fragmentShader.replace('#include <normal_fragment_maps>',
      '#include <normal_fragment_maps>\n'+(bed ? soil : steel));
  };
}
