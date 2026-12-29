// Rest coordinates in millimetres. Separate the shoe from other leather
// (holsters, straps) by measuring the two sides of the actual boot, not a
// percentage of the wearer's eye height. One scan per shared LOD0.
import { Vector4 } from 'three';

const cuts = new WeakMap();
export function bootCut(mesh) {
  const g = mesh.geometry;
  if (cuts.has(g)) return cuts.get(g);
  const { position: p, _mask: mask } = g.attributes;
  let min = Infinity, max = -Infinity, low = Infinity, high = -Infinity, rim = 0;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    if (y > .58 || mask.getX(i)+mask.getY(i)>.5) continue;
    if (y < .10) {
      min = Math.min(min,p.getZ(i));
      max = Math.max(max,p.getZ(i));
      high = Math.max(high,Math.abs(p.getX(i)));
      low = Math.min(low,Math.abs(p.getX(i)));
    }
    if (Math.abs(p.getX(i))>.115) rim = Math.max(rim,y);
  }
  const cut = new Vector4(1000*min,1000*(max-min),500*(low+high),1000*rim);
  if (!(cut.y>212 && cut.y<345)) cut.set(0,270,180,0);
  cuts.set(g,cut);
  return cut;
}

// The stitched join runs across the leather and turns down at both
// corners. Wear lives on the same welt and stitch curves as the relief.
// Both shoes use one material, with grain and scuffs sampled separately.
export const leather = /* glsl */ `
      float scale = 280./bootCut.y;
      float h = scale*mm.y;
      float v = scale*(z-bootCut.x);
      float u = scale*(x-bootCut.z);
      float longBoot = step(270.,bootCut.w);
      float spring = smoothstep(184.,286.,v);
      float line = 15.+5.4*spring*spring+4.*(1.-smoothstep(69.,79.,v));
      float weltY = h-line;
      float sole = 1.-smoothstep(-.7,.55,weltY);
      float worn = smoothstep(.25,.79,.55*pattern.a+stain.a*.23+grit+.39*spring);
      float scaleAA = max(.8,min(2.,pixel*.46));
      float rim = bell((weltY-1.6)/(1.55*scaleAA));
      float lip = bell((weltY+1.5)/scaleAA);
      float leatherEdge = bell((weltY-4.)/(2.*scaleAA));
      float heel = 1.-smoothstep(53.,83.,v);
      float side = abs(u);
      float counter = v+19.*(h-55.)/46.+.13*side;
      float tip = v-186.+.005*u*u-.08*u;
      float overSole = smoothstep(5.,18.,weltY);
      float cap = mix(1.,.52,longBoot);
      float cord = min(abs(counter-77.)+.64*max(h-81.,0.),abs(tip));
      float tack = min(abs(cord-2.6),abs(cord-5.1));
      float facing = v<142.?1.:cap;
      float vamp = smoothstep(14.,55.,h)*(1.-smoothstep(80.,122.,h))*smoothstep(68.,128.,v)*(1.-smoothstep(178.,191.,v));
      float flex = .13*(v-140.)-.0021*u*u+stain.b*1.4;
      float crease = (sin(flex)+.52*sin(2.*flex-.5))*vamp;
      // Curved creases where the shaft bunches across a bent ankle.
      float front = smoothstep(62.,95.,v);
      float shaft = h-.13*u+.003*u*u*(front-.42)-5.*stain.r;
      float ankle = smoothstep(65.,104.,h)*(1.-smoothstep(129.,218.,h));
      float roll = sin(.245*shaft-.30*sin(shaft*.19));
      crease += ankle*(roll+.4*roll*roll)*(.47+.68*front);
      float groove = (1.-smoothstep(89.,123.,h))*overSole*facing*bell(cord/(1.46*scaleAA));
      float stitch = (1.-smoothstep(89.,123.,h))*fine*overSole*facing*bell(tack/(.62*scaleAA))*
        smoothstep(-.64,.36,sin(1.62*(u+.72*h)));
      float shine = smoothstep(160.,219.,v)+.56*heel;
      float pipe = bell((v+.096*h-71.)/1.74)*smoothstep(90.,137.,h);
      float shaftAO = smoothstep(87.,115.,h)*longBoot;
      float topEdge = bell((mm.y-bootCut.w+9.)/2.9)*longBoot;
      // Paired steel eyelets and waxed diagonal lacing on ankle boots.
      // On tall riding boots the leather continues up the shin.
      float facingEdge = side-.039*(v-121.)-21.;
      float tie = (1.-longBoot)*smoothstep(43.,64.,h)*smoothstep(57.,84.,v)*
        (1.-smoothstep(166.,179.,v));
      float track = (v-.43*h)*1.387-36.;
      float ring = length(vec2(facingEdge,mod(track+9.,18.)-9.));
      float grommet = tie*(1.-smoothstep(3.23,4.1,ring));
      float hole = tie*(1.-smoothstep(1.75,2.6,ring));
      float braid = abs(mod(track-9.+.393*u,18.)-9.);
      float cords = min(braid,abs(mod(track-9.-.393*u,18.)-9.));
      float lap = 1.-smoothstep(20.,24.,side);
      float laceUp = tie*lap*(1.-smoothstep(1.48,2.46,cords));
      float dry = smoothstep(.22,.73,.81*stain.b+.52*grit);
      float pore = thread*.58+grit*.55;
      vec3 paint = mix(vec3(.036,.023,.017),vec3(.018,.016,.015),.3+.67*longBoot);
      paint *= 1.+.27*crease+.51*pore+.54*(stain.b-.5)-.46*groove-.19*pipe;
      paint += vec3(.081,.045,.022)*(.21*dry+(.26+rim+.3*shine)*worn);
      paint += vec3(.117,.092,.057)*(.58*stitch+.13*rim+.28*topEdge);
      paint *= 1.-.61*lap*tie-.39*tie*bell((facingEdge-9.)/1.5);
      paint += .094*grommet-.044*hole+vec3(.047,.031,.021)*laceUp;
      vec3 tread = vec3(.017,.013,.010)*(1.+.20*sin(h*2.7)*fine+.6*grit)+
        vec3(.036,.023,.011)*(.52*lip+.38*dry);
      diffuseColor.rgb = mix(paint,tread,sole);
      diffuseColor.rgb *= 1.-.42*leatherEdge-.29*topEdge-.06*shaftAO;
      height += .00135*rim+.00038*lip-.0011*groove+.00038*stitch+.0004*pore
        -.00068*leatherEdge-.00086*pipe+.00116*crease+.00114*topEdge;
      roughnessFactor = clamp(.54-.102*shine+.19*sole+.15*dry+.37*pore+.15*groove-.055*rim,.31,.91);
      height += .0029*laceUp+.0015*grommet-.0022*hole-.0028*lap*tie;
      roughnessFactor -= .16*grommet;
      metalnessFactor = .71*grommet;
      // Worn heel iron and four staggered rows of hobnails, inset
      // from the edge. Use the sole datum and rest normal so the studs
      // cannot crawl, even on the lifted boot in the prone pose.
      if (h < 25. && fieldNormal.y < 0.) {
        float down = smoothstep(.09,.82,-fieldNormal.y)*sole;
        float r = length(vec2(.70*u,v-45.));
        float horse = bell((r-33.)/4.)*(1.-smoothstep(46.,58.,v));
        float edge = bell((v-76.)/2.);
        float grip = 1.-smoothstep(.95,1.05,length(vec2((u+2.)/42.,(v-196.)/70.)));
        vec2 grid = vec2(u+3.+mod(floor(v/19.),2.)*7.,v);
        vec2 cell = mod(grid,vec2(20.,19.))-vec2(10.,9.5);
        float pit = length(cell);
        float circle = grip*(1.-smoothstep(5.,6.,pit));
        float stud = grip*(1.-smoothstep(2.9,4.,pit));
        float iron = down*max(horse,stud);
        diffuseColor.rgb *= 1.+down*(.15+.31*grit-.69*circle-.52*edge);
        diffuseColor.rgb += vec3(.153,.108,.061)*(1.+.58*grit)*iron;
        height += down*(.002*horse-.00092*circle+.0028*stud-.0021*edge);
        roughnessFactor -= .29*iron;
        metalnessFactor = .76*iron;
      }
`;


// Paired leather tabs fasten the web anklet on the outer leg. Work
// around the calf, so the strap turns out of sight at the seam.
export const anklet = /* glsl */ `
      if (fieldCut != 0. && fieldLayer < .25 && mm.y < 248.) {
        // A soft canvas turn, with relief from this weave instead
        // of the leather fold baked into the original UV island.
        normal = nonPerturbedNormal;
        float across = x-bootCut.z+.08*(mm.y-85.);
        float along = z-9.;
        float outside = smoothstep(7.,37.,across);
        float side = atan(along,max(1.,across))*61.;
        float top = mm.y-3.*sin(.036*along+.24)-.028*across;
        float heightOnTab = abs(top-154.)-23.5;
        float rise = abs(heightOnTab);
        float twill = sin(1.82*top-.35*along)*fine;
        float scour = (.5+grit)*.22+thread*.36+stain.b*.25;
        float band = outside*(1.-smoothstep(8.6,9.65,rise))*
          (1.-smoothstep(38.,41.,abs(side-2.)+.041*rise*rise));
        float roll = bell((top-204.)/2.6)+bell((top-112.)/3.4);
        float bind = bell((top-197.)/1.2)+bell((top-117.)/1.16);
        float opening = bell((side-3.)/2.4)*outside;
        float threadLine = outside*bell((abs(side-3.)-5.)/1.3);
        float seamThread = fine*smoothstep(-.64,.12,sin(.90*top))*threadLine;
        float slot = length(vec2(mod(side-4.,9.)-4.5,heightOnTab));
        float hole = (1.-smoothstep(1.,2.25,slot))*smoothstep(9.,13.,side);
        float bent = side + .08*heightOnTab;
        vec2 corners = abs(vec2(bent,heightOnTab))-vec2(4.,9.);
        float brass = outside*(1.-smoothstep(.91,1.7,abs(length(max(corners,0.))-1.65)));
        brass = max(brass,outside*(1.-smoothstep(0.,1.,rise))*step(abs(side-2.),5.));
        float stitch = band*bell((rise-6.)/.88)*smoothstep(-.4,.2,sin(side*1.33))*fine;
        // Replace the baked tab shadows together with the old tabs.
        vec3 web = mix(vec3(.193,.148,.078),vec3(.123,.109,.071),stain.b);
        diffuseColor.rgb = web*max(.32,1.04+.89*thread+.56*grit+.043*twill-
          .22*roll-.52*opening-.16*bind+.37*(stain.g-.5));
        diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.149,.067,.027)*(.67+scour-.53*hole),band);
        diffuseColor.rgb += vec3(.11,.085,.055)*(.63*seamThread+stitch);
        diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.295,.187,.086)*(.51+scour),brass);
        roughnessFactor = mix(.82-.07*twill-.21*scour-.17*band,.366+.14*grit,brass);
        metalnessFactor = brass*.76;
        height += .0016*roll-.001*bind-.00175*opening+.00056*seamThread+
                  .0019*band+.0026*brass-.0014*hole*band+.00053*stitch+.000081*twill;
      }
`;
