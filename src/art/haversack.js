// A stuffed canvas pack in the spine bind frame. The seams, lashing paths
// and hardware share the same patterns and dimensions (millimetres).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { fibreMap, fibreShader } from './fibre-map.js';
import { hasRifleSling } from './characters/pack-fit.js';
import { exposure } from './field-finish.js';

const canvas = 0, tape = 1, leather = 2, brass = 3, blanket = 4;
const { sin, cos, abs, sign, exp, PI } = Math;
const bell = t => exp(-t*t);
const twoPi = 2*PI;

function packMaterial(weather, sapper, detail) {
  const mat = new THREE.MeshStandardMaterial({ vertexColors:true });
  mat.customProgramCacheKey = () => 'field-haversack';
  mat.onBeforeCompile = sh => {
    sh.uniforms.fibreMap = { value: fibreMap() };
    sh.uniforms.weather = { value: weather };
    sh.uniforms.tanPack = { value: +sapper };
    sh.uniforms.packDetail = detail;
    const varyings = 'varying vec3 packPos, packNormal; varying vec4 panel;\n';
    sh.vertexShader = varyings + 'attribute vec4 tailoring;\n' +
      sh.vertexShader.replace('#include <begin_vertex>', `
        #include <begin_vertex>
        packPos = position; packNormal = normal; panel = tailoring;`);
    sh.fragmentShader = 'uniform float tanPack, packDetail;\n' + fibreShader + exposure + varyings + sh.fragmentShader.replace(
      '#include <normal_fragment_maps>', `
        #include <normal_fragment_maps>
        vec3 base = diffuseColor.rgb * panel.w;
        vec3 baseNormal = normal;
        vec3 w = projectionWeight(packNormal);
        vec4 weave = triplanarFibre(packPos*24.,w);
        vec4 flaws = triplanarFibre(packPos*5.2,w);
        float tension = flaws.b-.5;
        float nick = smoothstep(.2,.85,flaws.a+weave.a*.62+tension*.34);
        float fibre = weave.g-.5;
        float edge = panel.x;
        float seam = 1.-smoothstep(.65,1.6,abs(edge-5.));
        float lip = 1.-smoothstep(.3,2.,abs(edge-2.));
        float dash = smoothstep(-.6,-.13,cos(panel.y*1.21));
        float fine = 1.-smoothstep(1.6,5.,fwidth(panel.y));
        float stitch = seam*mix(.5,dash,fine);
        float worn = max(0.,1.-edge*.125)*(.71+weave.b);
        float height = 0.;
        if (panel.z > 2.5 && panel.z < 3.5) {
          // Worn brass showing through tarnish on the rims and tongues.
          float polish = clamp(.45+.49*nick+.92*tension+.31*weave.r,0.,1.);
          diffuseColor.rgb *= .36+.87*polish;
          metalnessFactor = .56+.40*polish;
          roughnessFactor = .6-.34*polish;
          height = -.00013*nick+.00006*fibre;
        } else {
          bool roll = panel.z > 3.5;
          bool hide = panel.z > 1.5 && !roll;
          float shade = max(.27,1.+1.11*tension+.76*(weave.b-.5)+.38*fibre);
          vec3 mm = packPos*1000.;
          float dx = abs(abs(mm.x)-78.);
          float contact = 1.-smoothstep(15.,25.,dx);
          float ao = 0.;
          // Compression, worn cotton, and the shadow just below a raised flap.
          if (roll) {
            ao = contact*.43;
          } else if (panel.z < .5) {
            diffuseColor.rgb *= mix(vec3(.73,.79,.81),vec3(1.),tanPack);
            float outside = 1.-smoothstep(-201.,-143.,mm.z);
            float lipY = abs(mm.y-18.)-48.;
            float under = (1.-smoothstep(-272.,-263.,mm.z))*(1.-smoothstep(0.,16.,abs(mm.y+78.)));
            ao = outside*(.49*contact+.31*under+.26*(1.-smoothstep(0.,14.,abs(lipY))));
            ao += .33*smoothstep(119.,154.,mm.y)*outside;
            float drape = .5+.5*sin(mm.x*.131+.055*mm.y+sin(.11*mm.y));
            shade *= 1.-.16*drape*smoothstep(26.,68.,dx);
            // A faded stores mark stamped directly on the closing flap.
            vec2 stamp = vec2(abs(mm.x),mm.y-86.);
            float broad = min(stamp.x,abs(stamp.x+.71*stamp.y-9.));
            float ink = (1.-smoothstep(1.45,2.35,broad))*(1.-smoothstep(12.,13.,abs(stamp.y)));
            shade *= 1.-ink*outside*(.48+.39*weave.r-.48*nick);
          } else if (hide) {
            float puncture = length(vec2(dx,mod(mm.y+83.,14.)-7.));
            ao = .83*(1.-smoothstep(1.33,2.29,puncture))*step(mm.y,-70.)*step(-111.,mm.y);
            ao += .57*(1.-smoothstep(11.,19.,abs(mm.y+48.)));
          } else {
            float join = abs(mm.y-66.);
            float reinforcing = abs(abs(16.5-edge)-join);
            float crossStitch = 1.-smoothstep(.16,1.4,min(reinforcing,abs(11.-join)));
            stitch += crossStitch*step(join,12.)*step(4.,edge)*mix(.6,dash,fine);
          }
          shade *= 1.-min(.83,ao);
          if (hide) {
            shade += .35*weave.r-.32;
            fibre = .43*(weave.b+weave.r-1.);
          }
          // Binding and welt run around the panel in material coordinates.
          diffuseColor.rgb *= shade*(1.-.43*seam+.24*lip+.36*worn-.18*nick);
          diffuseColor.rgb += vec3(.24,.17,.088)*(.71*stitch+.38*worn*nick+.22*nick);
          float fuzz = 1.-abs(dot(normal,normalize(vViewPosition)));
          diffuseColor.rgb += vec3(.05,.047,.032)*fuzz*fuzz;
          roughnessFactor = (hide ? .49 : .82)+.31*tension+.18*fibre-.105*worn;
          metalnessFactor = 0.;
          height = .00029*fibre+.00038*weave.b+.00021*tension+
                   .00096*lip-.00078*seam+.001*stitch-.00026*nick;
          wornSurface(diffuseColor.rgb,roughnessFactor,metalnessFactor,height,weave,flaws,
            packNormal.y,.09+.38*(1.-smoothstep(-.16,-.08,packPos.y)));
        }
        diffuseColor.rgb *= panel.w;
        if (panel.z < .5) base *= mix(vec3(.73,.79,.81),vec3(1.),tanPack);
        diffuseColor.rgb = mix(base,diffuseColor.rgb,packDetail);
        roughnessFactor = mix(.83,roughnessFactor,packDetail);
        metalnessFactor *= packDetail;
        normal = bumped(baseNormal,-vViewPosition,height*packDetail);
      `);
  };
  return mat;
}

function packGeometry(compact, sling) {
  const parts = [], point = new THREE.Vector3();
  const olive = 0x5b5b3e, leatherBrown = 0x5b402c, khaki = 0x826944;
  const webbing = 0x897857;
  function add(g,tint,type,tailor) {
    const c = new THREE.Color(tint), p = g.attributes.position;
    const rgb = new Float32Array(p.count*3), attr = new Float32Array(p.count*4);
    for (let i=0; i<p.count; i++) {
      c.toArray(rgb,i*3);
      const [edge,along,ao] = tailor ? tailor(i) : [40,0,1];
      attr.set([edge,along,type,ao],i*4);
    }
    g.setAttribute('color',new THREE.BufferAttribute(rgb,3));
    g.setAttribute('tailoring',new THREE.BufferAttribute(attr,4));
    g.deleteAttribute('uv');
    parts.push(g);
  }

  // Leave loops across each broad face for sag and wrinkles as well as
  // rounding the corners. Equal positions at panel edges deform identically.
  function pouch(cx,cy,cz,w,h,d,r,tint,flap=false) {
    const n = compact ? 5 : w > 190 ? 16 : 12;
    const g = new THREE.BoxGeometry(2,2,2,n,n,compact ? 4 : 10);
    const p = g.attributes.position, normal = g.attributes.normal;
    const out = [], base = new THREE.Vector3(), v = new THREE.Vector3();
    const half = new THREE.Vector3(w/2-r,h/2-r,d/2-r);
    for (let i=0; i<p.count; i++) {
      point.fromBufferAttribute(p,i);
      base.copy(point).multiplyScalar(1.62).clampScalar(-1,1);
      v.copy(point).addScaledVector(base,-1/1.62).normalize();
      base.multiply(half).addScaledVector(v,r);
      const {x,y,z} = base, u = x*2/w, t = y*2/h;
      const exposed = Math.max(0,-v.z);
      const outside = 1-u*u;
      const ridge = sin(x*.118+y*.031+sin(x*.077+y*.053))*1.86+
                    sin(y*.147-x*.054+cx)*1.32;
      const pull = bell((abs(x+cx)-79)/(flap ? 22 : 18));
      const belly = outside*(1-t*t)*(flap ? 5.5 : 8.5) + ridge*(.45+.55*t*t) - 4*pull;
      const sag = outside*(flap ? 4.5 : 2.1)*(1.-pull);
      base.z += cz-exposed*belly;
      // Curve the inside of the lower panel round the belt when leaning back.
      if (cy === 0) {
        const heel = THREE.MathUtils.smoothstep(-y,67,155);
        const inner = THREE.MathUtils.smoothstep(z,-31,72);
        base.z -= 38*heel*inner;
        v.y -= .52*inner*sin(PI*heel);
      }
      base.x += cx+sign(x)*u*u*(sin(y*.14+z*.12)*1.8+(1-t*t)*2.);
      base.y += cy-sag+sin(x*.068+cx)*1.2;
      p.setXYZ(i,base.x,base.y,base.z);
      // Keep the same rounded corner normals on either side of the UV cut.
      v.x += exposed*(u*.095+.086*cos(x*.092+y*.031)-.12*pull*sign(x));
      v.y += exposed*(t*.115+.063*cos(y*.147-x*.054+cx));
      v.normalize();
      normal.setXYZ(i,v.x,v.y,v.z);
      const ex = w/2-abs(x), ey = h/2-abs(y), ez = d/2-abs(z);
      const edge = Math.max(Math.min(ex,ey),Math.min(ex,ez),Math.min(ey,ez));
      const proximity = flap ? .26*pull : .32*bell((t-.54)/.36);
      const ao = .96+.072*t-proximity-.22*pull-.085*(1-exposed);
      out.push([edge,x+y+z,ao]);
    }
    add(g,tint,canvas,i=>out[i]);
  }

  function wire(path,r,tint,closed=false,steps=closed ? 32 : 8) {
    const curve = new THREE.CatmullRomCurve3(path.map(p=>new THREE.Vector3(...p)),closed);
    const g = new THREE.TubeGeometry(curve,compact ? 12 : steps,r,compact ? 4 : 8,closed);
    add(g,tint,brass);
  }

  // Webbing follows a three-dimensional section, with rolled edges, physical
  // thickness and a running stitch down both sides. No lifted flat ribbons.
  function strap(x,width,path,tint,type,across = false) {
    const curve = new THREE.CatmullRomCurve3(path.map(([y,z])=>new THREE.Vector3(x,y,z)));
    const route = curve.getSpacedPoints(compact ? path.length : Math.max(16,path.length*3));
    const pos=[], idx=[], attrs=[];
    const half = width*.5;
    const cross = compact ? [[-.98,-2],[.98,-2],[.98,2],[-.98,2]] :
                  [[-1,0],[-.97,-1.5],[-.85,-2],[.85,-2],[.97,-1.5],[1,0],
                   [.97,1.5],[.85,2],[.58,2.24],[0,2.49],[-.58,2.24],[-.85,2],[-.97,1.5]];
    const n = cross.length;
    let distance = 0;
    for (let j=0; j<route.length; j++) {
      const a = route[j], t = curve.getTangentAt(j/(route.length-1));
      if (j) distance += a.distanceTo(route[j-1]);
      for (let k=0; k<n; k++) {
        const [u,h] = cross[k];
        pos.push(x+u*half,a.y+h*t.z,a.z-h*t.y);
        attrs.push([(1-abs(u))*half,distance,.83+.15*abs(u)]);
        if (j) {
          const m = n*(j-1), start=m+k, next=m+(k+1)%n;
          idx.push(start,next,start+n,next,next+n,start+n);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
    g.setIndex(idx);
    g.computeVertexNormals();
    if (across) g.rotateZ(-PI/2);
    add(g,tint,type,i=>attrs[i]);
  }

  function roll() {
    const profile = [
      [0,-175],[20,-175],[41,-175],[47,-173],[50,-170],[51,-165],[51,-158],
      ...Array.from({length:47},(_,i)=>[51,(i-23)*6.6]),
      [51,158],[51,165],[50,170],[47,173],[41,175],[20,175],[0,175],
    ];
    const rings = compact ? [0,3,5,8,15,18,21,30,39,42,45,52,55,57,60].map(i=>profile[i]) : profile;
    const g = new THREE.LatheGeometry(rings.map(p=>new THREE.Vector2(...p)),compact ? 12 : 40);
    g.rotateZ(-Math.PI/2);
    const p = g.attributes.position, t = [];
    for (let i=0; i<p.count; i++) {
      point.fromBufferAttribute(p,i);
      const {x,y,z}=point, theta=Math.atan2(y,z), r=Math.hypot(y,z);
      const tension = bell((abs(x)-78)/21);
      const f = 1-.132*tension+.02*sin(5*theta+x*.055)+.017*sin(x*.117);
      point.set(x*.80,179+y*f-.00012*x*x,-205+z*f);
      p.setXYZ(i,point.x,point.y,point.z);
      t.push([175-abs(x),theta*48,.99-.48*tension-.13*bell((abs(x)-172)/4)]);
    }
    g.computeVertexNormals();
    add(g,0x827f64,blanket,i=>t[i]);
    if (compact) return;
    for (const side of [-1,1]) {
      // Clearly separated turns at the ends of the rolled groundsheet.
      const pts=[];
      for (let i=0;i<=108;i++) {
        const theta=twoPi*i/24, r=4+.38*i;
        pts.push(new THREE.Vector3(side*.80*(174.8+.48*sin(theta*2)),175.4+r*sin(theta),-205+r*cos(theta)));
      }
      add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts),140,1.8,6),0x524d36,blanket);
    }
  }

  // Narrow the panel against the shoulder blades. The wider outer
  // pockets and the bedroll sit behind the swing of the upper arms.
  pouch(0,0,-148,230,312,148,35,olive);
  pouch(0,89,-204,278,139,77,23,khaki,true);
  roll();
  if (sling) {
    // The quick-release pads sit *under* the stock. A closed strap
    // over the rifle would trap the barrel when the player draws it.
    strap(-192,24,[[-116,-203],[-142,-225],[-158,-259],[-151,-284],[-138,-298],
      [-122,-296.5],[-106,-294.5],[-93,-292],[-78,-284],[-66,-269],[-63,-206]],leatherBrown,leather,true);
    strap(2,28,[[-82,-150],[-123,-212],[-143,-254],[-143,-289],[-135,-301],
      [-123,-300],[-108,-297],[-93,-293],[-78,-284],[-66,-267],[-62,-208]],leatherBrown,leather,true);
    if (!compact) {
      // Closed brass slides over the outward fold. Leave the rifle-side
      // face clear for the upward release when the soldier shoulders it.
      for (const [x,y,r] of [[-156.5,191,15.5],[-145,-3,17.5]]) {
        wire([[x-5.5,y-r+2,-272],[x,y-r,-272],[x+5.5,y-r+2,-272],[x+5.5,y+r-2,-272],
          [x,y+r,-272],[x-5.5,y+r-2,-272]],2.2,0xb39558,true,20);
      }
    }
  }
  for (const s of [-1,1]) {
    const x = 78*s, y = s*1.8;
    strap(x,32,[[-87,-88],[-64,-74],[16,-75],[94,-76],[145,-82],[166,-112],[170,-183]],webbing,tape);
    pouch(x,-76,-228,142,144,85,23,khaki);
    pouch(x,-43+y,-259,146,64,42,13,olive,true);
    strap(x,33,[[17,-207],[19,-240],[34,-247],[78,-249],[135,-245],[161,-249],
      [179,-254],[201,-249],[220,-232],[228,-205],[221,-179],[202,-161],[176,-157],[139,-150]],webbing,tape);
    strap(x,27,[[-123,-257],[-119,-273],[-111,-276],[-77,-279],[-62,-285],
      [-37,-285],[-14,-281],[-5,-258],[-7,-226]],leatherBrown,leather);
    // Rounded brass frame, roller, tongue and punched eyelets.
    const frame = [[-13,-13],[13,-13],[17,-12],[19,-9],[19,9],[17,12],
      [13,13],[-13,13],[-17,12],[-19,9],[-19,-9],[-17,-12]];
    wire(frame.map(([u,v])=>[x+u,-48+y+v,-289]),2.5,0xae9055,true);
    if (compact) continue;
    wire([[x-17,-47+y,-289],[x,-47+y,-292],[x+17,-47+y,-289]],2.7,0xb39558);
    wire([[x,-47+y,-292],[x,-54+y,-292],[x,-62+y,-291]],1.5,0xcfb37e);
    for (let i=0; i<3; i++) {
      const r = new THREE.TorusGeometry(2.3,.78,6,14);
      r.translate(x,-76-14*i,-281.1+1.1*i);
      add(r,0xa88c53,brass);
    }
  }
  const g = mergeGeometries(parts);
  // Keep the roll within the shoulders. Both meshes are cut to the same
  // pattern so the straps and latches stay registered through a zoom.
  g.scale(.00082,.001,.00086);
  if (compact) {
    // At a width of ~30 pixels keep the cavities and the two broad
    // lashings. Fold contact shading into vertex colours, with no maps.
    const { color, tailoring } = g.attributes;
    for (let i = 0; i < color.count; i++) {
      const shade = tailoring.getW(i);
      color.setXYZ(i, color.getX(i)*shade, color.getY(i)*shade, color.getZ(i)*shade);
    }
    g.deleteAttribute('tailoring');
  }
  return g;
}

// Share assemblies by size and sling. Fit and tint are per wearer's instance.
const patterns = Array.from({length:4}, () => ({users:0}));
export function haversack(parent, frame, id, weather, detail = { value:1 }, compact = false) {
  const sling = hasRifleSling(id), sapper = id === 'sapper';
  const pattern = patterns[+compact + 2*sling];
  const material = compact ? new THREE.MeshStandardMaterial({
    vertexColors:true, roughness:.83, color:sapper ? 0xffffff : 0xe0e6e7,
  }) : packMaterial(weather,sapper,detail);
  const mesh = new THREE.Mesh(pattern.geometry ??= packGeometry(compact,sling),material);
  frame.decompose(mesh.position,mesh.quaternion,mesh.scale);
  mesh.name = 'Field haversack';
  mesh.userData.sharedGeometry = true;
  mesh.userData.noXray = true;
  mesh.receiveShadow = true;
  pattern.users++;
  mesh.material.addEventListener('dispose', function release() {
    material.removeEventListener('dispose', release);
    if (--pattern.users === 0) {
      pattern.geometry.dispose();
      pattern.geometry = null;
    }
  });
  parent.add(mesh);
  return mesh;
}
