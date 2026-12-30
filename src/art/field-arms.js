// Near-only display meshes for the standard commando weapons, in the local
// frame of weapons.glb. All existing grip, sling and effect sockets stay put.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { contour } from './rifle-stock.js';
import { no32Housing } from './no32-housing.js';
import { eyeFittings } from './eye-fittings.js';
import { walnutStock, buttPlate } from './no4-stock.js';
import { swivel } from './characters/enemies/issue-links.js';
import { showSling } from './characters/enemies/gun-sling.js';
import { softBox } from './surface.js';
import { addArmouryGrain } from './portrait-grain.js';
import { fibreMap, fibreShader } from './fibre-map.js';

const { PI } = Math;
const gunmetal=0x474b4b, blue=0x373d41, chrome=0x868580, oxidised=0x262b2e;
const walnut=0x774527, polished=0x915731, bore=0x101214;

function steelAndWalnut(sight = false) {
  const mat = new THREE.MeshStandardMaterial({ vertexColors:true });
  if (sight) mat.defines = { EYE_RELIEF:1 };
  mat.customProgramCacheKey = ()=>'worn-steel-and-walnut';
  mat.onBeforeCompile = sh=>{
    sh.uniforms.fibreMap = {value:fibreMap()};
    const frame = 'varying vec3 steelPos, steelNormal; varying vec2 finish;\n';
    sh.vertexShader = frame+'attribute vec2 alloy;\n'+sh.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\nsteelPos=position; steelNormal=normal; finish=alloy;');
    sh.fragmentShader = fibreShader+frame+sh.fragmentShader.replace('#include <normal_fragment_maps>',`
      #include <normal_fragment_maps>
      vec3 w=projectionWeight(steelNormal);
      vec4 flaws=triplanarFibre(steelPos*7.8,w);
      vec4 fine=triplanarFibre(steelPos*45.,w);
      float pit=fine.b-.5, coat=flaws.b-.5;
      float rub=smoothstep(.22,.63,fine.a+flaws.a+finish.y*(.5+.67*pit));
      float height;
      #ifdef EYE_RELIEF
      if (finish.x>6.5) {
        // Olive enamel over rough cast iron. Wear follows the rolled
        // shoulders. Scuffs break up highlights without a stripe at
        // every edge. The finger contact term is applied below.
        float ridge=smoothstep(.28,.86,finish.y);
        float nick=.77*fine.a+.42*flaws.a;
        float chip=smoothstep(.56,.81,ridge*(.51+.66*pit+.45*coat)+nick);
        vec3 enamel=diffuseColor.rgb*(1.+.57*coat+.32*pit+.085*ridge);
        vec3 iron=vec3(.19,.18,.15)*(.95+.32*pit+.48*coat);
        diffuseColor.rgb=mix(enamel,iron,chip);
        roughnessFactor=.49+.087*pit+.095*coat-.083*ridge-.067*chip;
        metalnessFactor=.055+.82*chip;
        height=.000039*pit+.000028*coat-.000064*chip;
      } else if (finish.x>5.5) {
        // The retaining face is turned across its radius. Fade the
        // machining lines with pixel coverage before they can alias.
        float phase=length(steelPos.xy-vec2(0.,.095))*30500.;
        float cut=sin(phase)*(1.-smoothstep(.84,2.72,fwidth(phase)));
        float edge=clamp(finish.y+.075*coat+.062*pit,0.,1.);
        float silver=smoothstep(.27,.73,edge+.42*fine.a+.29*flaws.a);
        vec3 oxide=diffuseColor.rgb*(.94+.45*coat+.39*pit+.064*cut);
        diffuseColor.rgb=mix(oxide,vec3(.38,.255,.156),.66*silver);
        roughnessFactor=.49-.29*edge+.079*pit+.06*coat+.038*cut;
        metalnessFactor=.77+.19*edge;
        height=.000014*pit+.000017*coat-.000039*fine.a+.000004*cut;
      } else if (finish.x>4.5) {
        // Recessed non-metal seal between the field stop and retainer.
        diffuseColor.rgb*=.91+.4*pit+.23*coat;
        roughnessFactor=.69+.09*pit;
        metalnessFactor=0.;
        height=.000022*pit;
      } else
      #endif
      if (finish.x>3.5) {
        // Moulded phenolic grip plates. Broken ridges catch the light at
        // the edge and go dull under a polished thumb.
        vec2 q=mat2(.98,-.2,.2,.98)*steelPos.yz*2700.;
        float row=cos(q.x)*cos(q.y)*(1.-smoothstep(.7,3.4,length(fwidth(q))));
        diffuseColor.rgb=vec3(.044,.022,.015)*(1.+coat+.31*pit+.30*row+.6*rub);
        roughnessFactor=.465+.16*pit+.08*row-.104*rub;
        metalnessFactor=0.;
        height=.00018*row+.00005*pit;
      } else if (finish.x>2.5) {
        // A convex coated objective and eyepiece under a recessed black lip.
        float rim=smoothstep(.009,.020,length(steelPos.xy-vec2(0.,.095)));
        float edge=1.-abs(dot(normal,normalize(vViewPosition)));
        diffuseColor.rgb*=mix(vec3(.48,.70,.78),vec3(.98,.56,.62),edge)*(1.-.56*rim);
        roughnessFactor=.088+.062*rim+.03*pit;
        metalnessFactor=.26;
        height=pit*.000002;
      } else if (finish.x>.5) {
        // Grain follows the fore-end and butt, turned down the grip.
        // Project through the wood so growth rings continue over bevels.
        vec3 p=finish.x>1.5 ? steelPos.xzy : steelPos;
        float ring=clamp(p.z,-.14,0.);
        float grade=length(vec2(p.x+.092,p.y+.124 - .341*ring))
                  +.0026*sin(27.*p.z+2.1*flaws.b)+.0019*coat;
        vec2 uv=vec2(p.z,grade);
        vec2 stock=vec2(texture2D(fibreMap,uv*vec2(3.,13.)).r, fine.r)-.5;
        #ifdef ARMOURY_GRAIN
          vec2 first=texture2D(gunFinish,uv*vec2(4.167,10.5)).rg;
          vec2 second=texture2D(gunFinish,uv*vec2(2.021,5.1)+.217).rg;
          stock=mix(first,second,smoothstep(-.27,.31,coat)*.56)-.5;
        #endif
        float oil=clamp(.56+.85*coat-1.28*stock.r-.29*pit,0.,1.);
        float scratch=smoothstep(.32,.52,max(fine.a,flaws.a))*smoothstep(-.41,.21,coat);
        float lightGrain=clamp(1.+1.55*stock.r+.78*stock.g+.24*pit+.40*coat,.19,2.3);
        diffuseColor.rgb *= mix(vec3(.94,.89,.81),vec3(.63,.53,.48),oil)*lightGrain;
        diffuseColor.rgb += vec3(.071,.046,.022)*rub+vec3(.15,.103,.05)*scratch;
        metalnessFactor=0.;
        roughnessFactor=.474-.084*oil+.058*coat+.071*pit+.122*scratch-.055*stock.g;
        height=.000052*stock.r+.000098*stock.g+.000021*pit-.000042*scratch;
      } else {
        // Blue-black oxide over steel. Grazes pick out the edges of
        // machined parts. Pitting and scratches stay fixed to the metal.
        float stain=coat,cut=0.;
        #ifdef ARMOURY_GRAIN
          vec3 p=steelPos*12.5;
          vec2 blue=texture2D(gunFinish,p.zy).ba*w.x+texture2D(gunFinish,p.zx).ba*w.y+
                    texture2D(gunFinish,p.xy).ba*w.z;
          stain=blue.x-.5;
          cut=clamp((1.-blue.y)*4.,0.,1.);
        #endif
        float wear=clamp(rub*(.54+.38*coat)+cut*(.39+.81*finish.y),0.,1.);
        vec3 bare=vec3(.53,.50,.453)*(.78+.38*pit+.37*stain);
        vec3 oxide=diffuseColor.rgb*vec3(.84,.90,.98)*max(.44,1.+.69*coat+.64*stain+.39*pit);
        diffuseColor.rgb=mix(oxide,bare,wear);
        metalnessFactor=.75+.21*wear;
        roughnessFactor=.419+.115*pit+.093*coat+.17*stain-.142*wear;
        height=.000026*pit+.000019*stain-.000056*cut-.000046*rub;
        #ifdef EYE_RELIEF
          float turning=steelPos.z*19300.;
          float sheen=sin(turning)*(1.-smoothstep(1.2,3.1,fwidth(turning)));
          diffuseColor.rgb*=1.+sheen*.082;
          roughnessFactor+=.03*sheen;
          height+=.000004*sheen;
        #endif
      }
      #if defined(EYE_RELIEF) && defined(USE_COLOR_ALPHA)
        diffuseColor.rgb*=.21+.79*vColor.a;
      #endif
      roughnessFactor=clamp(roughnessFactor,.085,.85);
      normal=bumped(normal,-vViewPosition,height);
    `);
    addArmouryGrain(sh);
  };
  return mat;
}

// Merge the rigid parts into one indexed batch per weapon. Work in mm.
function weaponGeometry(name, sight = false) {
  const pieces=[];
  function add(g,hex,wood=0,polish=0) {
    const {position:p,normal:n}=g.attributes, color=[], finish=[], c=new THREE.Color(hex);
    for (let i=0; i<p.count; i++) {
      const bevel=1-Math.max(Math.abs(n.getX(i)),Math.abs(n.getY(i)),Math.abs(n.getZ(i)));
      color.push(c.r,c.g,c.b);
      finish.push(wood,polish<0 ? Math.min(1,bevel*2.34) : polish);
    }
    g.setAttribute('color',new THREE.Float32BufferAttribute(color,3));
    g.setAttribute('alloy',new THREE.Float32BufferAttribute(finish,2));
    pieces.push(g);
  }
  function block(x,y,z,w,h,d,r,color,wood=0,tilt=0) {
    add(softBox(w,h,d,r,0,r>=4?3:r>=2?2:1).rotateX(tilt).translate(x,y,z),color,wood,-1);
  }
  function drum(x,y,z,r,d,color,side=false) {
    const g=new THREE.CylinderGeometry(r,r,d,32);
    if (side) g.rotateZ(PI/2); else g.rotateX(PI/2);
    add(g.translate(x,y,z),color);
  }
  function wire(section,r,color) {
    const path=new THREE.CatmullRomCurve3(section.map(([y,z])=>new THREE.Vector3(0,y,z)));
    add(new THREE.TubeGeometry(path,section.length*4,r,10).scale(1.92,1,1),color);
  }
  function bow(section) {
    // Rounded edges but a broad, flat-backed guard rather than a tube.
    const path=new THREE.CatmullRomCurve3(section.map(([y,z])=>new THREE.Vector3(0,y,z)));
    const g=new THREE.TubeGeometry(path,section.length*4,1.74,12);
    const p=g.attributes.position;
    for(let i=0;i<p.count;i++){
      const x=p.getX(i);
      if(Math.abs(x)>1e-4) p.setX(i,x+Math.sign(x)*4.8);
    }
    add(g,blue,0,.11);
  }
  function bolt(points,r,knob) {
    const path=new THREE.CatmullRomCurve3(points.map(p=>new THREE.Vector3(...p)));
    add(new THREE.TubeGeometry(path,16,r,sight?24:14),blue,0,.08);
    add(new THREE.SphereGeometry(knob,sight?40:22,sight?24:14).scale(.97,1,1)
      .translate(...points.at(-1)),0x505154,0,.19);
  }
  function muzzle(y,z,r) {
    add(new THREE.TorusGeometry(r-.85,.86,10,32).translate(0,y,z-1),chrome,0,.53);
    drum(0,y,z-1.8,r-1.1,1,bore);
  }
  function grip(y,z,wood=true) {
    block(0,y,z,25,96,43,8,blue,0,.218);
    for (const side of [-1,1]) {
      block(12*side,y,z,6.6,84,37,3,wood?walnut:oxidised,wood?2:4,.218);
      for (const end of [-1,1]) {
        drum(15.45*side,y+end*29,z+end*6,3.5,1,chrome,true);
        block(15.95*side,y+end*29,z+end*6,.5,.62,5,.24,bore,0,-.55);
      }
    }
    block(0,y-47,z-11,29,6,46,2.6,gunmetal);
    wire([[y+17,z+21],[y+13,z+55],[y+21,z+72],[y+45,z+73],[y+49,z+59]],2.2,gunmetal);
    wire([[y+47,z+39],[y+32,z+35],[y+24,z+41]],2.6,chrome);
  }
  function rearSight(y,z) {
    block(0,y,z,24,5,14,1.4,blue);
    for (const s of [-1,1]) block(s*7,y+3.4,z,8,8,sight?12.8:14,1.5,gunmetal);
  }

  // Issued long guns keep their GLB grip, support and muzzle landmarks.
  // The receiver overlaps the furniture at both ends. At the shoulder
  // the joints read as a collar, hinge or band with a worn metal edge.
  const eyes=swivel[name.slice(7)];
  if (eyes) for (const [x,y,z] of eyes) {
    // Two steel mounts on the same part as the webbing ends. The eye
    // is tied through the stock by the stud, even on the MP40 strut.
    drum(1000*x-8,1000*y,1000*z,4,18,blue,true);
    add(new THREE.TorusGeometry(7.2,2,8,16).rotateY(PI/2).translate(1000*x,1000*y,1000*z),chrome,0,.54);
    block(1000*x,1000*y,1000*z,4,5,17,1.9,gunmetal);
  }
  if (name==='weapon_mg34') {
    block(0,-19,-201,40,97,292,16,walnut,1,-.065);
    block(0,-30,-345,39.5,97,8,4,blue,0,-.073);
    block(0,16,-34,42,53,80,7,blue);
    block(0,29,135,50,64,276,6,gunmetal);
    block(0,60,113,46,9,213,4,blue);
    for (const x of [-24,24]) {
      block(x,43,117,4,10,161,1.9,oxidised);
      for (const z of [5,50,212,251]) drum(x,16,z,4,4,chrome,true);
    }
    grip(-43,0,false);
    block(-36,16,170,47,33,46,4,blue);
    block(-72,19,170,37,10,21,4,gunmetal);
    drum(0,40,526,21,514,blue);
    for (const z of [280,353,580,734,779]) drum(0,40,z,22.7,15,gunmetal);
    // Stamped vents on the jacket. The groove stays in the steel frame.
    for (const x of [-20.1,20.1]) {
      for (let i=0; i<15; ++i) block(x,40,306+i*30,3,12,20,1.4,bore);
    }
    block(0,68,284,21,26,90,4,blue);
    block(0,81,301,18,12,116,3,gunmetal);
    block(0,16,744,34,46,31,6,blue);
    drum(0,0,744,11,123,gunmetal,true);
    for (const x of [-61,61]) drum(x,0,744,7,4,chrome,true);
    drum(0,40,843,9,146,gunmetal);
    drum(0,40,895,15,46,blue);
    muzzle(40,920,14);
    block(0,68,769,4,18,14,1.9,blue);
    // Only the folding legs participate in the source morph targets.
    const legs=pieces.reduce((n,p)=>n+p.attributes.position.count,0);
    for (const x of [-48,48]) {
      drum(x,0,616,8,249,blue);
      drum(x,0,670,9,109,gunmetal);
      block(x,0,496,20,18,16,3,blue);
      drum(x,0,739,11,19,blue,true);
    }
    const g=mergeGeometries(pieces).scale(.001,.001,.001);
    for (const key of ['position','normal']) {
      const a=g.attributes[key];
      const turn=new THREE.Float32BufferAttribute(new Float32Array(a.count*3),3), swing=turn.clone();
      for (let i=legs; i<a.count; ++i) {
        const y=a.getY(i),z=a.getZ(i)-(key==='position'?.744:0);
        turn.setXYZ(i,0,y,z);
        swing.setXYZ(i,0,-z,y);
      }
      g.morphAttributes[key]=[turn,swing];
    }
    g.morphTargetsRelative=true;
    return g;
  } else if (name==='weapon_kar98k') {
    add(contour([
      [-343,-127,-17,19.7,18.8,25],[-285,-114,-10,20.7,19.9,26],
      [-221,-100,.3,20.6,19,24],[-155,-86,8,20.4,19.6,21],
      [-120,-76,9,19.5,18,19],[-96,-71,4,18.6,17.7,18],
      [-69,-64,-1,17.6,16.6,18],[-46,-55,4,17.1,16.5,17],
      [-29,-41,10,17.4,16.6,17],[-16,-22,14,18,16,15],
      [-6,-16,16,18.6,14,13],[29,-16,17,19,14,13],
      [63,-25,17,19,14,15],[119,-30,17,19,14,15],
      [236,-31,17,19,14,15],[406,-29,16,18.5,13,14],
      [539,-25,14,17.2,13.1,14],[641,-21,14,16,12,13]
    ],3,4),walnut,1,-1);
    add(contour([
      [-349,-125,-19,17.4,17,24],[-347,-127,-17,19.5,19,25],
      [-343,-127,-17,19.7,18.8,25]
    ],2,4),blue,0,.25);
    block(0,17,405,32,34,402,10,polished,1);
    block(0,13,93,32,29,242,6,blue);
    drum(0,27,104,12.2,288,gunmetal);
    drum(0,27,-33,13.1,24,blue);
    drum(0,27,-48,8.5,17,gunmetal);
    drum(0,28,526,8,604,blue);
    block(0,-27,88,33,17,95,4,blue);
    block(0,-35,87,29,5,87,2,gunmetal);
    bow([[-10,-18],[-29,-14],[-43,-7],[-47,11],[-42,34],[-30,44],[-16,49]]);
    wire([[-12,13],[-25,8],[-34,14]],2.2,gunmetal);
    add(new THREE.SphereGeometry(2.18,12,8).scale(1.86,1,1).translate(0,-34,14),gunmetal);
    bolt([[-6,30,60],[-25,31,58],[-39,25,55],[-55,14,49]],4.4,9);
    drum(-20,30,59,7.1,12,gunmetal,true);
    block(0,35,179,19,16,66,3,blue);
    rearSight(45,145);
    for (const z of [460,620]) block(0,4,z,42,79,12,6,blue);
    drum(0,28,815,11,14,gunmetal);
    block(0,46,815,5,18,11,1.9,blue);
    muzzle(28,830,8);
  } else if (name==='weapon_mp40') {
    drum(0,45,104,19,281,blue);
    block(0,12,66,34,39,143,9,oxidised);
    block(0,21,-10,38,34,45,5,gunmetal);
    for (const x of [-18,18]) {
      drum(x,19,-140,6.5,255,gunmetal);
      drum(x,17,-18,13,9,gunmetal,true);
      drum(x,14,-265,9,8,blue,true);
    }
    block(0,-6,-264,46,56,14,4,blue);
    grip(-37,0,false);
    block(0,-9,190,35,99,53,5,blue);
    block(0,-149,189,29,201,38,3,gunmetal);
    block(0,-247,189,30,7,41,2,blue);
    for (const x of [-14,14]) block(x,-154,186,2.4,176,3,1,oxidised);
    block(0,64,14,27,10,50,4,blue);
    rearSight(69,3);
    drum(0,45,336,11,204,gunmetal);
    for (const z of [243,264,405,430]) drum(0,45,z,14,15,blue);
    block(0,61,405,6,22,14,2,gunmetal);
    muzzle(45,440,11);
  } else if (name==='weapon_luger') {
    // The sergeant's sidearm has its own raked outline. Keep the muzzle
    // and both grips at the exported library sockets.
    block(0,-42,0,22,106,34,6,blue,0,.524);
    block(0,15,34,26,28,122,5,gunmetal);
    drum(0,24,144,7.6,111,blue);
    muzzle(24,200,7.6);
    block(0,34,191,4,9,10,1.5,gunmetal);
    block(0,30,33,21,12,116,3,blue);
    for (const s of [-1,1]) {
      block(10*s,-43,-1,6,89,34,2.8,walnut,2,.524);
      drum(12.7*s,-74,-19,3.5,1.8,gunmetal,true);
      block(13.54*s,-74,-19,.4,.73,5.5,.17,chrome,0,-.35);
      drum(11*s,35,-14,10,9,blue,true);
      drum(15.5*s,35,-14,6,1.3,gunmetal,true);
      drum(14*s,17,26,4.4,2.7,blue,true);
    }
    block(0,-89,-27,28,9,41,3,gunmetal,0,.524);
    wire([[3,18],[-22,23],[-27,43],[-19,63],[4,63]],2.6,blue);
    wire([[3,35],[-10,33],[-17,41]],2.3,chrome);
  } else if (name==='weapon_colt1911'||name==='weapon_walther_p38'||name==='weapon_beretta') {
    const colt=name==='weapon_colt1911';
    const end=colt?166:111;
    grip(-41,0,colt);
    block(0,7,50,26,16,158,4,blue);
    if (!sight || colt) {
      block(0,21,(end-30)/2,29,25,end+30,5,gunmetal);
      drum(0,30,(end-30)/2,10,end+29,gunmetal);
      block(0,35,51,16,9,41,2,chrome);
    }
    for (const side of [-1,1]) {
      for (let i=0;i<10;i++) block(14.43*side,21,-25+i*3.33,.77,17,1.64,.32,oxidised,0,.2);
      if (!sight || colt) {
        block(14.31*side,28,55,1.2,11,39,.58,oxidised);
        block(14.83*side,29,53,1.7,9,33,.77,chrome);
      }
      block(14*side,9,12,4,4,43,1.76,blue);
      drum(side*15,6,27,4,2.7,chrome,true);
    }
    drum(0,24,135,8.4,66.8,colt ? chrome : blue);
    muzzle(24,170,8.4);
    if (colt) drum(0,12,165,5.4,6,oxidised);
    if (!sight) rearSight(40,-17);
    block(0,colt?42:36,155,3.8,colt?7:14,12,1.4,blue);
    drum(0,28,-31,6.7,10,blue,true);
    drum(0,28,-31,3,10.3,bore,true);
  } else if (name==='weapon_thompson') {
    // Sweep the butt up to the underside of the action in one piece.
    add(contour([
      [-317,-127,-28,19,16,19],[-290,-122,-24,20,18,19],
      [-217,-94,-17,21,18,19],[-165,-63,-12,20,17,15],
      [-125,-33,-6,17,14,12],[-94,-15,0,15,12,6],
      [-66,-8,4,14,11,5],[-50,-6,4,13,11,4]
    ],3,5),walnut,1,-1);
    add(contour([[-323,-125,-30,18,16,19],[-321,-128,-27,20,17,20],
      [-317,-128,-27,20,17,20]],2,5),blue,0,-1);
    // Let the metal socket rise over the full curve of the comb.
    // A constant-height plate showed bare wood behind the receiver.
    if (sight) add(contour([
      [-101,-6,1,13.6,2,2],[-98,-8,2.2,15.5,3,3],
      [-85,-8,3.58,15.5,3,2.6],[-76,-8,6.5,15.5,3,2.6],
      [-67,-8,6.8,15.5,3,2.6],[-43,-8,5.7,15.5,3,2.6],
      [-40,-6,4.9,13.6,2,2]
    ],2,3),oxidised,0,-1);
    else block(0,-3,-70,31,10,61,3,oxidised);
    add(contour([
      [6,-21,24,14,10,12],[18,-17,21,12,10,13],
      [42,-21,16,13,12,15],[69,-24,9,14,12,16],
      [86,-27,10,14,14,17],[92,-26,8,14,12,15]
    ],3,5).rotateX(PI/2),polished,2,-1);
    for (const s of [-1,1]) {
      drum(s*14,-69,-11,3.2,1.4,blue,true);
      block(s*14.76,-69,-11,.35,.7,5,.15,chrome,0,-.29);
    }
    bow([[-16,16],[-32,18],[-35,29],[-35,56],[-30,70],[-12,73],[-6,67]]);
    wire([[-6,42],[-19,32],[-26,32]],2.5,chrome);
    block(0,26,56,44,48,260,4,gunmetal);
    block(0,1,49,38,18,191,5,blue);
    block(0,51,-28,34,6,81,2,blue);
    if (!sight) rearSight(57,-45);
    drum(0,29,-61,6,54,blue,true);
    drum(0,30,330,12,288,gunmetal);
    for (let i=0; i<13; i++) drum(0,30,198+i*7,14,3,blue);
    drum(0,30,456,16,45,oxidised);
    for(let i=0;i<4;i++) drum(0,30,447+i*7,16.3,3.5,bore);
    muzzle(30,480,11);
    block(0,sight?50.25:49,431,6,sight?26.5:24,16,2,blue);
    // The foregrip slides onto a steel tongue beneath the cooling
    // fins. A slim waist clears the thumb and opens into a flared foot.
    block(0,9,231,15,13,109,3,blue);
    add(contour([[197,-6,8,9,8,6],[204,-10,10,14,12,8],
      [230,-12,13,17,15,10],[266,-11,13,16,14,10],
      [281,-6,11,13,11,8],[285,-4,8,10,8,5]],3,5),walnut,1,-1);
    add(contour([
      [4,209,273,15,13,14],[14,215,268,16,14,15],
      [30,220,259,15,14,16],[59,221,259,15,14,16],
      [81,221,263,17,16,17],[98,216,269,18.5,16,19],
      [105,215,268,18,16,21],[109,219,264,15,14,19]
    ],4,5).rotateX(PI/2),polished,2,-1);
    add(new THREE.CylinderGeometry(4,4,2,16).translate(0,-109,241),oxidised);
    drum(0,-62,125,64,49,blue,true);
    for (const s of [-1,1]) {
      for (const r of [58,47,21]) add(new THREE.TorusGeometry(r,2,8,36).rotateY(PI/2).translate(24*s,-62,125),gunmetal);
      drum(25*s,-62,125,10,8,gunmetal,true);
      block(29*s,-62,125,6,11,56,2,chrome,0,.24);
      block(22*s,30,39,2,15,81,.9,oxidised);
      if (!sight) drum(s*26,30,7,6,15,chrome,true);
    }
  } else if (name==='weapon_no4_sniper' || name==='weapon_lee_enfield') {
    // A single oil-finished comb, thinning into the small. The elliptical
    // corner at the grip follows the pressure surface in sight-hands.
    add(contour(walnutStock),walnut,1,-1);
    add(contour(buttPlate,2),gunmetal,0,.26);
    // A shaped blued socket wraps the stock just ahead of the thumb.
    add(contour([
      [-29,-26.5,26.8,17.94,16,17],[-23,-25.3,28.4,18.4,15.4,16],
      [-15,-23.5,27,19.3,15,15],
      sight ? [-11,-23.97,25,19.79,15,15] : [-11,-23.5,25,19.46,15,15]
    ],3),blue,0,-1);
    add(contour([
      [-12,-23.45,22.8,19.43,15,15],[34,-23.45,22.8,19.43,15,15],
      [108,-22,23.8,19.72,15,15],[142,-20.5,26.5,20,16,16],
      [170,-20.5,26.5,20,16,16],[436,-20.5,26.5,20,16,16],
      [579,-19.7,26,19.3,16,16],[714,-18,25,18.1,16,16]
    ],3),polished,1,-1);
    // Lower well and pressed steel box, narrowing towards the fore-end.
    add(contour([
      [46,-47.5,-9,15,6,5],[52,-50,-9,16.8,5.5,5],
      [82,-50,-9,16.8,5.5,5],[121,-47,-8,16.8,5.5,5],
      [132,-43,-8,15,5,5]
    ],2,3),blue,0,-1);
    block(0,-22,90,36,8,93,3,oxidised);
    block(0,-49.3,87,34.7,4.4,82,2,gunmetal,0,-.039);
    for (const s of [-1,1]) {
      for (const z of [62,113]) block(16.65*s,-35,z,2.48,21,6,1.2,gunmetal,0,-.058);
    }
    // Front sling swivel at the existing sling_f socket. The hand
    // reaches for this fitting while crawling, well ahead of the bolt.
    block(0,-21,450,18,9,17,3,blue);
    drum(0,-25,450,4,30,gunmetal,true);
    const loop=[[-14,-25],[-15,-37],[-11,-40],[11,-40],[15,-37],[14,-25]];
    const path=new THREE.CatmullRomCurve3(loop.map(([x,y])=>new THREE.Vector3(x,y,450)));
    add(new THREE.TubeGeometry(path,24,2.1,10),gunmetal);
    drum(0,28,482,13,693,blue);
    if (sight) {
      // Rear bridge, charger guide and the blued steel cover. The bright
      // narrow strip down the action is the bolt inside the outer jacket.
      block(0,28,9,38,27,69,6,blue);
      block(0,32,92,32,18,129,6,oxidised);
      drum(0,30,93,12.6,117,0x878883);
      for(const side of [-1,1]) {
        block(16.5*side,27,98,5.5,18,135,2.2,gunmetal);
        block(17*side,22,5,7.8,20,42,3.8,blue);
        block(19*side,20,90,2.5,8,113,1,oxidised);
      }
      drum(0,30,152,18.5,41,blue);
      drum(0,30,167,19.8,6,gunmetal);
    } else {
      block(0,28,9,38,27,69,6,blue);
      drum(0,29,93,14,117,0x878883);
      drum(0,30,152,18.5,41,blue);
      for (const s of [-1,1]) block(16*s,24,98,6,17,131,2.2,gunmetal);
      drum(0,30,-34,10,25,gunmetal);
    }
    for(const z of [174,292,589,706])block(0,8,z,43,65,18,14,gunmetal);
    // The Driver has an unscoped No.4. Keep the grip and working parts
    // identical. The rear aperture and foresight blade share a datum.
    function cockingPiece() {
      drum(0,28,-30,14,9,blue);
      block(0,32.5,-35,24,27,20.5,3.45,blue);
      drum(0,34,-45.15,7.4,3.4,gunmetal);
      block(0,34,-46.91,12.4,1.55,.65,.3,bore,0,.17);
      block(-20,34,-5,6,30,50,3,blue);
      drum(-24,36,-12,5,4,chrome,true);
      block(-26,36,-12,1.2,1.4,7,.43,oxidised,0,.55);
      for(let rib=0;rib<5;rib++)block(0,45.1-1.6*rib,-45.15,16,1.1,2.2,.49,gunmetal);
    }
    if (name==='weapon_lee_enfield') {
      cockingPiece();
      muzzle(28,830,12.6);
      // Folded backsight, hinge, shouldered screws and a through bore.
      block(0,42.9,15,29,4.8,39,1.3,blue);
      block(0,49,8,9,10,4,1.1,gunmetal);
      const ring=[[3.1,-1.4],[3.5,-2.1],[5.8,-2.1],[6.5,-1.4],
        [6.5,1.4],[5.8,2.1],[3.5,2.1],[3.1,1.4],[3.1,-1.4]];
      const profile=ring.map(([r,z])=>new THREE.Vector2(r,z));
      add(new THREE.LatheGeometry(profile,40).rotateX(PI/2).translate(0,58.5,8),gunmetal,0,.13);
      drum(0,47,8,2.9,31,oxidised,true);
      block(0,45,41,17.4,4,6,1,blue);
      // Dovetail and two outward-curving ears protect the front blade.
      drum(0,28,793,15.3,20,blue);
      block(0,44,793,24,6,18.8,2,gunmetal);
      block(0,47.3,793,10,2.7,11,.7,blue);
      block(0,53,793,2.9,11,10,.48,oxidised);
      for(const side of [-1,1]) {
        block(7.4*side,45,24.5,3.2,4.4,38,1,gunmetal);
        block(14.4*side,48.7,8,4.5,20,16,2,blue);
        drum(16*side,47,8,3.4,3.7,gunmetal,true);
        drum(17.8*side,47,8,2.55,.54,0x686968,true);
        block(18.07*side,47,8,.28,.78,4.4,.11,oxidised,0,.58);
        add(softBox(2.8,21.5,19,1.2).rotateZ(-side*.145)
          .translate(10.5*side,54,793),blue,0,-1);
      }
    } else {
      block(0,43,793,5,20,17,2,gunmetal);
      muzzle(28,830,12.6);
      for(const z of [14,146]) {
        block(0,65,z,sight?17:24,56,19,5,blue);
        drum(0,95,z,21,22,gunmetal);
        if (sight) {
          // Two split collars on narrow uprights. Keep the flats around
          // the screws small enough to catch a strip of daylight.
          for(const side of [-1,1]) {
            const x=side*20;
            block(x,95,z,9,5.8,21,2.4,blue);
            for(const at of [-5.7,5.7]) {
              add(new THREE.CylinderGeometry(3.2,3.6,3,18).translate(x,99,z+at),0x515354);
              block(x,100.54,z+at,.94,.31,6,.13,oxidised);
            }
            block(9*side,61,z,4,29,18,1.8,blue);
            drum(11.6*side,66,z,5.7,1.9,gunmetal,true);
            drum(12.7*side,66,z,4.8,1.25,0x5f6366,true);
            block(13.35*side,66,z,.39,1.55,9,.19,bore,0,.63);
          }
          block(0,47,z,31,7,27,2.6,gunmetal);
          block(0,51,z,27,4,23,1.65,blue);
          block(0,74,z,27,9,18.1,2.3,oxidised);
        } else for (const s of [-1,1]) {
          drum(s*12,63,z,5,5,chrome,true);
          block(s*14.4,63,z,1,1.1,8,.4,oxidised,0,.29);
        }
      }
      drum(0,95,83,16,300,blue);
      block(0,95,80,37,35,35,6,blue);
      for (const [r,h,d] of [[14,19,6],[11,23,8],[15,28,6],[13,32,2]]) {
        add(new THREE.CylinderGeometry(r,r,d,32).translate(0,95+h,80),gunmetal);
        drum(-h,95,80,r,d,gunmetal,true);
      }
      if (sight) no32Housing(add);
      else for (let i=0;i<20;i++) {
        const a=i*PI/10;
        add(new THREE.CylinderGeometry(.68,.68,5,6).translate(14.8*Math.sin(a),123,80+14.8*Math.cos(a)),chrome);
      }
      for (const z of [-69,213]) {
        const sign=Math.sign(z);
        if (sight && z < 0) continue;
        drum(0,95,z-sign*6,22,55.2,gunmetal);
        for (const d of [23,26,29,32]) {
          add(new THREE.TorusGeometry(21.3,1.79,8,32).translate(0,95,z+sign*d),d===32 ? blue : oxidised);
        }
        // Only the outward lens is visible. Leave the hidden half inside
        // the barrel unmeshed to pay for the stock and swept bolt.
        const glass=new THREE.SphereGeometry(20.8,40,10,0,2*PI,0,PI*.5);
        add(glass.rotateX(sign*PI*.5).scale(1,1,.23).translate(0,95,z+sign*23),0x19435a,3);
      }
    }
    bolt([[-8,37,12],[-24,36,10],[-32,34,7],[-48,27,-1],[-59,23,-8]],6,12.8);
    drum(-22,35,12,10.5,9,gunmetal,true);
    drum(-27,35,12,8.8,2,0x56585a,true);
    if (sight) {
      for (const x of [-21,21]) for (const z of [-5,33,137]) {
        const s=Math.sign(x);
        drum(x-.8*s,27,z,3.25,3.6,gunmetal,true);
        drum(x+1.05*s,27,z,2.43,.5,0x696a68,true);
        block(x+1.3*s,27,z,.27,.79,4.66,.12,oxidised,0,.55+z*.021);
      }
      // Rounded stock socket and stepped safety catch.
      block(0,13,1,43,32,27,7,oxidised);
      block(20.7,27,-14,5,16,36,2.4,blue,0,.5);
      drum(23,30,-21,6,3,gunmetal,true);
      drum(24.7,30,-21,4.2,1,bore,true);
      drum(25.4,30,-21,2.8,.6,0x757775,true);
      block(25.76,30,-21,.31,.86,5.15,.12,blue,0,-.56);
      block(22.2,37,-6,6,22,10,3,gunmetal,0,-.61);
      for(let j=0;j<6;j++)block(24.7,40+j*1.02,-8-j*.71,1.82,.85,7,.38,blue,0,-.58);
    } else {
      block(20,27,-11,5,15,34,2.4,blue,0,.5);
      drum(22,30,-21,6,3,gunmetal,true);
    }
    bow([[-15,-18],[-38,-20],[-50,-9],[-52,12],[-47,32],[-32,44],[-18,51]]);
    wire([[-20,12],[-30,9],[-40,15]],2.8,gunmetal);
    add(new THREE.SphereGeometry(2.8,14,8).scale(1.93,1,1).translate(0,-40,15),gunmetal);
    for (const s of [-1,1]) {
      for (const z of [169,290,587,704]) drum(s*21,6,z,4,4,chrome,true);
    }
  } else if (name==='weapon_harpoon_gun') {
    block(0,0,-119,31,35,253,14,walnut,1);
    block(0,0,-244,33,80,12,5,oxidised);
    grip(-41,0,false);
    drum(0,30,324,17,649,gunmetal);
    drum(0,58,363,5.2,650,chrome);
    if (sight) {
      // Connect the trigger to the receiver and cradle the bright shaft
      // on the two barrel bands clear of the supporting hand.
      block(0,9,36,10,15,10,1.25,blue);
      for(const z of [174,629]) block(0,51,z,10,9,10,1.5,gunmetal);
    }
    for(const z of [24,174,362,629]) drum(0,30,z,20,15,blue);
    block(0,4,307,36,48,165,15,walnut,1);
    for (const s of [-1,1]) drum(14*s,48,362,5,569,oxidised);
    add(new THREE.ConeGeometry(9,34,24).rotateX(PI*.5).translate(0,58,673),chrome);
  } else return null;
  if (sight) eyeFittings(name,add);
  const geometry = mergeGeometries(pieces);
  if (name==='weapon_beretta') {
    // Short slide, exposed muzzle. Keep the grip and trigger stationary.
    const p=geometry.attributes.position;
    for (let i=0;i<p.count;i++) if (p.getZ(i)>76) p.setZ(i,76+.59*(p.getZ(i)-76));
  }
  return geometry.scale(.001,.001,.001);
}

// A separate near assembly leaves the shared character mesh unchanged.
export function sightRifle(baked,kind='no4_sniper') {
  const rifle = new THREE.Mesh(baked || weaponGeometry('weapon_'+kind, true), steelAndWalnut(true));
  rifle.name = kind==='no4_sniper' ? 'No4:receiver' : kind+':receiver';
  return rifle;
}

// A platoon can visit portrait range over the life of a level. Retain
// only one immutable assembly and finish per issue, even if several men
// enter the same shot. Each wearer keeps his own transform, MG fold and
// deforming webbing. Drop the buffers when the last wearer leaves.
const batches=new Map();
const owners=new WeakMap();
function display(name) {
  const shared=swivel[name.slice(7)];
  let item=shared && batches.get(name);
  if (!item) {
    const g=weaponGeometry(name);
    if (!g) return;
    item={name,geometry:g,material:steelAndWalnut(),count:0};
    if (shared) batches.set(name,item);
  }
  const mesh=new THREE.Mesh(item.geometry,item.material);
  if (shared) {
    item.count++;
    owners.set(mesh,item);
  }
  return mesh;
}

export function releaseWeapons(portrait) {
  const weapons=portrait?.weapons;
  if (!weapons) return;
  for (const m of weapons.values()) {
    const item=owners.get(m);
    if (item) {
      owners.delete(m);
      if (--item.count) continue;
      batches.delete(item.name);
    }
    m.geometry.dispose();
    m.material.dispose();
  }
  weapons.clear();
}

// The runtime may replace the root mid-pose. Restore the old visual before
// attaching to a new root, never edit its visibility, transform or children.
export function fitWeapon(h) {
  showSling(h);
  if (!h._looseStock) fitDisplay(h.portrait, h.portrait.active ? h.weapon : null);
}

// A dropped gun still uses the same shared near assembly and draw slot.
// Allow its own projection to select the finish after the owner leaves.
export function fitDisplay(p, w) {
  const prev=p.held;
  if (prev && w===prev.root) return;
  if (prev) {
    if (prev.root.isMesh) {
      prev.root.geometry=prev.base;
      prev.root.material=prev.original;
    } else prev.mesh.removeFromParent();
    p.held=null;
  }
  if (!w) return;
  if (!p.weapons) p.weapons=new Map();
  let mesh=p.weapons.get(w.name);
  if (!mesh) {
    mesh=display(w.name);
    if (!mesh) return;
    mesh.name='Finish '+w.name;
    mesh.receiveShadow=true;
    mesh.userData.noXray=true;
    p.weapons.set(w.name,mesh);
  }
  p.held={root:w,mesh,base:w.geometry,original:w.material};
  if (w.isMesh) {
    w.geometry=mesh.geometry;
    w.material=mesh.material;
  } else w.add(mesh);
}

// If the guard was never close enough for a portrait, the gun could
// have acquired its own display before the first close-up of his face.
export function clearLooseStock(h) {
  const d = h._looseStock;
  if (!d) return;
  fitDisplay(d.look, null);
  if (d.look !== h.portrait) releaseWeapons(d.look);
  d.mesh.removeFromParent();
  h._looseStock = null;
}
