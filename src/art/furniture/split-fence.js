/** Split weatherboards, peeled posts and snow caught on their upward edges. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { pendingTextureBytes, scopedMemo, textureBytes } from '../../engine/scoped-assets.js';
import { setGameplayGeometry } from '../../engine/gameplay-geometry.js';
import { sessionCache } from '../../engine/asset-cache.js';
import { loadCompressedTexture } from '../../engine/texture-memory.js';
import { ironFinish } from '../wire-stock.js';
import { windCrust } from '../roof-snow.js';

const base = new URL('../../../assets/textures/field/', import.meta.url).href;
const maps = new Map(), materials = new Map();

function timberScan(channel) {
  return scopedMemo('fence:map', maps, channel, () => {
    const url = base + 'split_' + channel + '.webp';
    const map = loadCompressedTexture(url, image => sessionCache.updateBytes('fence:map:' + channel, textureBytes(image)));
    map.name = url;
    if (channel === 'diff') map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.anisotropy = 8;
    return map;
  }, { bytes: pendingTextureBytes, free: t => t.dispose() });
}

export function fenceFinish() {
  return scopedMemo('fence:finish', materials, 'split', () => {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true });
    m.name = 'fence:timber';
    m.userData.dressing = true;
    if (typeof document !== 'undefined') {
      m.map = timberScan('diff');
      m.normalMap = timberScan('nor');
      m.roughnessMap = m.aoMap = timberScan('arm');
    }
    // The stockade reuses one tapered stake around the compound. Shift
    // all channels together per upright, even on Low.
    m.onBeforeCompile = shader => {
      shader.vertexShader = shader.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>
        #ifdef USE_INSTANCING
          vec2 rootXZ = instanceMatrix[3].xz;
          vec2 cutUV = fract(rootXZ * vec2(2.781, 4.153) + rootXZ.yx * vec2(.781, .537));
          #ifdef USE_MAP
            vMapUv += cutUV;
          #endif
          #ifdef USE_NORMALMAP
            vNormalMapUv += cutUV;
          #endif
          #ifdef USE_ROUGHNESSMAP
            vRoughnessMapUv += cutUV;
          #endif
          #ifdef USE_AOMAP
            vAoMapUv += cutUV;
          #endif
        #endif`);
    };
    return m;
  }, { free: m => m.dispose() });
}

// One indexed batch for the exposed wood, one for any snow. Each run of
// grain follows the long axis of its own member, including sloping rails.
export function sectionBatch(tile = .88) {
  const pos = [], uv = [], tint = [], faces = [], seams = [];
  const point = (p, u, v, t) => {
    pos.push(...p);
    uv.push(u, v);
    tint.push(t[0], t[1], t[2]);
    return pos.length/3 - 1;
  };
  // A section is [length, half-width, half-depth, offset, brightness].
  // Round posts and bevelled boards share a continuous unwrap, closed
  // on the reverse. End grain gets a separate planar projection.
  function cut(place, sections, paint, u, v, round = false, wrap = false) {
    // Half an ellipse suffices for banks buried at both ends.
    const bank = round === 'bank';
    const n = bank ? 6 : typeof round === 'number' ? round : 12;
    let previous;
    for (let i = 0; i < sections.length; i++) {
      const [y, a, b, dx = 0, light = 1] = sections[i];
      const colour = paint.map(c => c*light);
      const ring = [], d = Math.min(.003, a*.55, b*.55);
      const start = pos.length / 3;
      let arc = 0;
      for (let j = 0; j <= n; j++) {
        const q = Math.floor((j % n)/3);
        const angle = bank ? Math.PI*(.5+j/n)
          : round ? 2*Math.PI*(j % n)/n : (2*q + (j % 3))*Math.PI/4;
        const sx = Math.cos(angle), sz = Math.sin(angle);
        const x = dx + (round ? a*sx : (q === 0 || q === 3 ? a-d : d-a) + d*sx);
        const z = round ? b*sz : (q < 2 ? b-d : d-b) + d*sz;
        if (j) arc += Math.hypot(x-ring[j-1][0], z-ring[j-1][1]);
        const p = place(x,y,z);
        ring.push([x,z,p]);
        const k = point(p, u + (wrap ? j/n : arc/tile), v + y/tile, colour);
        if (i && j) faces.push(previous+j-1,k-1,k, previous+j-1,k,previous+j);
      }
      previous = start;
      if (bank) continue;
      seams.push([start,start+n]);
      if ((!i && !wrap) || i === sections.length-1) {
        const cap = pos.length/3;
        for (let j = 0; j < n; j++) {
          const [x,z,p] = ring[j];
          point(p, u+x/tile, v+z/tile, colour);
          if (j < 2) continue;
          if (i) faces.push(cap, cap+j, cap+j-1);
          else faces.push(cap, cap+j-1, cap+j);
        }
      }
    }
  }
  // Forged heads catch the dark oxide colour at each rail joint.
  function head(place, y, u) {
    const oxide = [.12,.092,.064], radius = .008;
    const centre = point(place(0,y,-.02), u, y/tile, oxide);
    for (let j = 0; j < 10; j++) {
      const phi = Math.PI*j*.2, dx = radius*Math.cos(phi), dy = radius*Math.sin(phi);
      point(place(dx,y+dy,-.014), u+dx/tile, (y+dy)/tile, oxide);
      faces.push(centre, centre+1+((j+1)%10), centre+1+j);
    }
  }
  // Rounded crown with one continuous radial unwrap. The lowest ring
  // is buried in the sawn end. Leave that face out and share the peak
  // and the three rings instead of duplicating the cap vertices.
  function crown(matrix, u, v) {
    const p = new THREE.Vector3(), n = 12, start = pos.length/3;
    const put = (x,y,z,s,t,shade) => point(p.set(x,y,z).applyMatrix4(matrix),
      u+s/tile, v+t/tile, [shade*.95,shade*.99,shade*1.03]);
    for (const [x,y,rx,rz,r,shade] of [
      [0,-.018,.091,.089,.169,.74],[.002,.002,.121,.118,.132,.96],[.008,.042,.098,.093,.091,1],
    ]) {
      const row = pos.length/3;
      for (let j=0; j<n; j++) {
        const phi = 2*Math.PI*j/n, dx = Math.cos(phi), dz = Math.sin(phi);
        const k = put(x+rx*dx,y,rz*dz,r*dx,r*dz,shade);
        const next = row+(j+1)%n;
        if (row !== start) faces.push(k-n,k,next, k-n,next,next-n);
      }
    }
    const tip = put(.014,.066,0,0,0,1);
    for (let j=0; j<n; j++) faces.push(tip-n+j,tip,tip-n+(j+1)%n);
  }
  function geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(tint, 3));
    g.setIndex(faces);
    g.computeVertexNormals();
    const N = g.attributes.normal, a = new THREE.Vector3(), b = a.clone();
    for (const [i,j] of seams) {
      a.fromBufferAttribute(N,i).add(b.fromBufferAttribute(N,j)).normalize();
      N.setXYZ(i,a.x,a.y,a.z);
      N.setXYZ(j,a.x,a.y,a.z);
    }
    return g;
  }
  return { cut, head, crown, geometry, get size() { return faces.length; } };
}

function piece(g, snow = false) {
  const m = new THREE.Mesh(g, snow ? windCrust() : fenceFinish());
  if (snow) m.userData.clip = false;
  m.castShadow = m.receiveShadow = true;
  return m;
}

// A cleft rail rests on the face of each pale. Both nails and settled
// snow follow the same bent rail, even where the posts stand on a grade.
function fieldBay(timber, powder, frame, ground, len, h, garden, gate, stock, random) {
  const tone = powder ? [.54,.43,.34] : garden ? [.64,.58,.49] : [.46,.39,.31];
  const frost = [.94,.98,1.01], iron = [.106,.084,.068];
  const base = ground(0), slope = (ground(len)-base)/len;
  const bars = garden ? [.26,h-.24] : stock && h >= 1.25 ? [.29,.71,h-.16] : [.39,h-.16];
  const height = (H,x) => base+H+x*slope-(H < .5 || garden ? .012 : .0015)*4*x*(len-x)/(len*len);
  // Turn the nail outward and bury its shank 2 mm below the rail face.
  const clout = (x,y,z) => timber.head((u,v,w) => frame(x-u,y+v,z-.016-w), 0, random());
  const zRail = garden ? .036 : 0;
  for (const H of bars) {
    const w = garden ? .044 : .054, b = garden ? .021 : .033+.008*random();
    const rail = (x,y,z) => frame(y, height(H,y)-x, z+zRail);
    const a = gate ? .052 : .031, end = len-(gate ? .019 : .031);
    timber.cut(rail, [[a,w,b,0,.71],[len/2,w,b*1.04],[end,w,b,0,.79]],
      tone, random(), random(), !garden);
    if (powder) {
      const drift = (x,y,z) => rail(x-w-.009,y,z);
      const span = len-.16, count = Math.ceil(span/.14), rows = [];
      for (let i = 0; i <= count; i++) {
        const thick = .015 + random()*(H < .5 ? .009 : .021);
        const scale = i && i < count ? 1 : .71;
        rows.push([.08+span*i/count,thick*scale,(b+.005)*scale]);
      }
      powder.cut(drift, rows, frost, random(), random(), 8);
    }
    if (gate) {
      // The jamb belongs to the neighbouring run. Only the two
      // pintles and their straps project past the edge of this leaf.
      const y = height(H,.02);
      timber.cut((x,v,z) => frame(x+.051, y+v, z+.062), [
        [-.064,.014,.014],[.045,.014,.014],[.049,.010,.010]
      ], iron,0,0,14);
      timber.cut((x,v,z) => rail(x,v,z+b+.003), [
        [.051,.024,.005],[.141,.021,.005],[.283,.012,.005]
      ], iron,0,0);
      for (const x of [.074,.171,.249]) clout(x,height(H,x),zRail+b+.008);
    }
  }
  if (!garden) return;
  if (gate) {
    const run = len-.20, rise = bars[1]-bars[0]-.076, length = Math.hypot(run,rise);
    const cs = run/length, sn = rise/length;
    timber.cut((x,y,z) => frame(.107+cs*y+sn*x,base+bars[0]+.038+sn*y-cs*x,z+zRail),
      [[0,.034,.021],[length,.036,.021]], tone, random(), random());
  }

  // Cut the stock to fit between jambs. Vary the widths using shared
  // boundaries so a broad board still leaves daylight beside its neighbour.
  const left = gate ? .048 : .074, span = len-left-(gate ? .014 : .074);
  if (span < .11) return;
  const count = Math.max(1, Math.round(span/.166)), step = span/count;
  let a = left;
  for (let i = 1; i <= count; i++) {
    const b = left+i*step+(i===count ? 0 : (random()-.5)*.036);
    const centre = (a+b)/2, width = (b-a)/2-.012-.008*random();
    a = b;
    const foot = ground(centre), lean = .016*(random()-.5), cant = .31*(random()-.5);
    const face = (x,y,z) => frame(centre+x+lean*(y-.42), foot+y+cant*x, z);
    const tip = height(bars[1],centre)-foot+.14+.095*random();
    const wash = .72+.56*random(), colour = tone.map(v => v*wash);
    const wane = (random()-.5)*.012;
    timber.cut(face, [[gate ? .072 : -.052,width,.019,0,gate ? .64 : .38],
      [.23,width,.019,0,.79],[tip-.012,width,.018,wane],[tip,width-.006,.013,wane,1.14]],
      colour, random(), random());
    for (const H of bars) {
      if (gate && centre < .29) continue;
      const x = centre+.031*(random()-.5);
      clout(x,height(H,x),zRail+.021);
    }
    if (powder) {
      const t = .018+random()*.028;
      powder.cut(face, [[tip-.006,width-.003,.016,wane], [tip+t*.39,width,.024,wane],
        [tip+t,width*.62,.011,wane-.004]], frost,random(),random(),10);
    }
  }
}

export function splitFence(points, type, h, surface, snow = false, legacy = null, gate = false) {
  const garden = type === 'picket', timber = sectionBatch(), powder = snow && sectionBatch();
  const tone = snow ? [.48,.35,.27] : [.39,.32,.24];
  let seed = ((points[0][0]*7719) ^ (points[0][1]*173173)) >>> 0;
  const random = () => ((seed = (Math.imul(1664525,seed) + 1013904223) >>> 0) / 4294967296);
  for (let k = 1; k < points.length; k++) {
    const [ax,az] = points[k-1], [bx,bz] = points[k];
    const L = Math.hypot(bx-ax,bz-az);
    if (L < .001) continue;
    const c = (bx-ax)/L, s = (bz-az)/L;
    const n = Math.max(1, Math.round(L/2.2)), len = L/n;
    for (let j = 0; j <= n; j++) {
      const px = ax+c*j*len, pz = az+s*j*len;
      const frame = (x,y,z) => [px+c*x-s*z, y, pz+s*x+c*z];
      const ground = x => surface(px+c*x,pz+s*x);
      if (!gate && (j < n || k === points.length-1)) {
        const tilt = .012*(random()-.5), foot = ground(0);
        const post = (x,y,z) => frame(x+tilt*y, foot+y, z);
        const t = h+.038+.066*random(), r = .065+.008*random();
        timber.cut(post, [[-.09,r,r,0,.35],[.21,r,r,0,.79],[t-.023,r*.91,r*.94],
          [t,r*.82,r*.85,0,1.12]], tone,random(),random(),garden ? false : 14);
        if (snow) powder.cut(post, [[t-.008,r*.89,r*.89],[t+.019,r*.94,r*.94],
          [t+.046,r*.68,r*.65],[t+.054,r*.27,r*.31]], [.94,.98,1.01],0,0,true);
      }
      if (j < n) fieldBay(timber, powder, frame, ground, len, h, garden, gate, !!legacy, random);
    }
  }
  const pieces = [piece(timber.geometry())];
  if (legacy) setGameplayGeometry(pieces[0].geometry, legacy);
  if (powder) pieces.push(piece(powder.geometry(), true));
  return pieces;
}

// The visual stock shares the existing placements, lean and height.
// Wrap the bark once, then map the top face separately. A shallow saw
// cut with a broken arris replaces the identical sharpened points.
const pales = new WeakMap();
const saw = (x,z) => .071*x - .028*z;
function pale(legacy) {
  if (pales.has(legacy)) return pales.get(legacy);
  const b = sectionBatch(), r = .14;
  b.cut((x,y,z) => [x/r, (y + (y > 2.7 ? saw(x,z) : 0))/2.85, z/r], [
    [-.057,r,r,0,.13], [.56,.136,.136,0,.86],
    [2.837,.125,.123,.002,1.15], [2.85,.116,.112,.003,1.38],
  ], [.74,.53,.39], 0, 0, 14, true);
  const g = b.geometry();
  setGameplayGeometry(g, legacy);
  pales.set(legacy, g);
  return g;
}

// A sheltered lip of windblown snow beds the posts without raising
// the ground plane or reaching across a gate. Keep the ends buried.
function footDrift(snow, wall, len, x, z) {
  const n = Math.max(3, Math.ceil(len/.36));
  for (const side of [-1, 1]) {
    const rows = [];
    for (let j = 0; j <= n; ++j) {
      const d = j * len/n, edge = Math.min(1, j*.69, (n-j)*.69);
      const wind = .47 + .32*Math.sin(z + d*2.4 + side) + .21*Math.cos(x + 4.8*d);
      const r = .012 + (.082 + .05*wind)*edge;
      rows.push([d,r,.034 + (.12 + .069*wind)*edge,0,.83 + .14*wind]);
    }
    snow.cut((a,d,b) => wall(d,-.026-a,b+side*.104), rows, [.90,.955,1],x,z,'bank');
  }
}

// A timber wall by log cabins uses the same rough, peeled pine as the
// outbuildings. At the barracks, planks break the gaps between timbers,
// the rails are strapped to heavier uprights and carry raking braces.
// Never span the gaps for the gates or the ends of the raised walks.
function shoreBay(run, boards, straps, snow) {
  const { x,z,tx,tz,len,shift,h } = run;
  const army = !!straps;
  const wall = (d,y,t) => [x+tx*d-tz*(shift+t), y, z+tz*d+tx*(shift+t)];
  const nut = [.31,.32,.30], raw = [.68,.48,.35];
  const brow = [.61,.44,.34], pitch = [.52,.39,.31];
  if (snow) footDrift(snow, wall, len, x, z);
  if (run.corner) {
    const pier = (a,b,c) => wall(a-run.corner,b,c);
    const y = h*.987;
    boards.cut(pier,[[-.09,.172,.172,0,.33],[.37,.171,.171,0,.76],
      [y-.02,.164,.164],[y,.15,.15,0,1.14]],brow,x,z,16);
    if (snow) snow.cut(pier, [[y-.01,.144,.144],[y+.021,.172,.172],
      [y+.076,.12,.12],[y+.084,.052,.06]], [.97,.99,1],x,z,14);
  }
  // The garrison has a second skin of rough boards, staggered across
  // the joints in the piles. Keep the tops below the wire brackets.
  if (army) {
    const count = Math.ceil(len/.213), step = len/count;
    for (let j = 0; j < count; j++) {
      const d = (j+.5)*step, u = x + j*2.37, v = z + j*11.63;
      const r = Math.sin(u*6.76+v), w = .5*step - .0007;
      const top = h*(.90 + .017*r);
      const post = (a,b,c) => wall(d+a,b+.05*a*r,c-.142+.006*r);
      boards.cut(post, [[-.06,w,.022,0,.75],
        [top,w,.022,0,1+.21*r]], pitch, u, v);
    }
    // Narrow cap and replaceable mud board on the exposed face.
    // Leave the centre flush. There is no climbable rail on this side.
    const lift = h*.85;
    for (const [y,r] of [[lift,.061], [.14,.15]]) {
      const ledger = (a,d,b) => wall(d,y-a,b-.184);
      boards.cut(ledger,[[0,r,.034],[len,r,.034]],brow,z,x+y);
      if (snow) driftRail(snow, (a,d,b) => ledger(a-r-.009,d,b-.006), len,.031,z,x+y);
      const front = (a,b,c) => wall(a,b,c-.206);
      for (let j=0; j<count; j+=3) {
        const d = (j+.5)*step;
        straps.head((a,b,c) => front(a+d,b,c),y,d);
      }
    }
  }
  if (len < .5) return;
  const bays = Math.ceil((len-.35)/(army ? 2.65 : 3.06));
  for (let i = 0; i <= bays; i++) {
    const d = .16 + i*(len-.32)/bays, u = x + d, v = z + d*.75;
    const r = Math.sin(d*4.51+x+z), top = h*(.979+.035*r);
    const w = army ? .084 : .065, depth = army ? .072 : .062;
    const seat = (a,b,c) => wall(d + a + .006*b*r,b,c+.155);
    boards.cut(seat,[[-.12,w,depth,0,.38],[.39,w,depth,0,.82],
      [top-.012,w,depth],[top,w-.007,depth-.009,0,1.22]],raw,u,v);
    if (snow) {
      snow.cut((a,b,c) => seat(a,b+top,c),[
        [-.022,w*.81,depth*.79,0,.73],[.007,w*1.12,depth*1.11],
        [.045+.008*r,w*.80,depth*.76],[.062+.008*r,.028,.022]
      ], [.95,.98,1],u,v,10);
    }
    for (const y of [h*.28,h*.72]) {
      if (!army) {
        boards.head((a,b,c) => seat(-a,b,depth-.013-c), y, u);
        continue;
      }
      const strap = (a,b,c) => seat(a,b+y,c+depth);
      straps.cut(strap,[[-.047,w+.004,.006],[.047,w+.004,.006]],nut,u,v);
      for (const s of [-1,1]) {
        straps.cut((a,b,c) => strap(s*.051+a,-c,b), [
          [.004,.013,.013],[.015,.013,.013],[.019,.009,.009]
        ], [.54,.51,.47],u,v,6);
      }
    }
    if (army && i && d > 1.2) {
      // A short diagonal knee at the inner face, sitting on the upright
      // at its foot and catching the top bearer at its other end.
      const back = Math.min((len-.32)/bays-.18,h*.41), rise = h*.72-.38;
      const span = Math.hypot(back,rise), s = back/span, c = rise/span;
      const knee = (a,b,t) => wall(d-.07+c*a-s*b,.38+s*a+c*b,.173+t);
      boards.cut(knee,[[0,.053,.043],[span,.053,.043]],brow,u,v);
    }
  }
}

// One draw for the backing boards, straps and fasteners. Each triangle
// uses the UVs, metal content and three scans of its own material. The
// ironwork is outside the original rail's gameplay measurement.
function strappedRails() {
  return scopedMemo('fence:finish', materials, 'strapped', () => {
    const timber = fenceFinish(), iron = strapIron();
    const m = new THREE.MeshStandardMaterial({
      vertexColors: true, map: timber.map, aoMap: timber.aoMap, roughnessMap: timber.roughnessMap,
      normalMap: timber.normalMap, metalness: iron.metalness,
    });
    m.userData.dressing = true;
    m.name = 'fence:strapped';
    m.uniforms = {
      strapBase: { value: iron.map }, strapNormal: { value: iron.normalMap },
      strapArm: { value: iron.aoMap }, strapTint: { value: iron.color },
    };
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, m.uniforms);
      sh.vertexShader = 'attribute float fitting; varying float vFitting;\n' + sh.vertexShader
        .replace('#include <uv_vertex>', '#include <uv_vertex>\n vFitting = fitting;');
      sh.fragmentShader = `varying float vFitting;
        uniform sampler2D strapBase, strapNormal, strapArm;
        uniform vec3 strapTint;
        ` + sh.fragmentShader
        .replace('#include <map_fragment>', `#include <map_fragment>
          #ifdef USE_MAP
            vec3 fittingArm = texture2D(strapArm, vMapUv).rgb;
            diffuseColor.rgb = mix(diffuseColor.rgb, texture2D(strapBase, vMapUv).rgb * strapTint, vFitting);
          #endif`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          #ifdef USE_MAP
            roughnessFactor = mix(roughnessFactor, fittingArm.g, vFitting);
          #endif`)
        .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
          #ifdef USE_MAP
            metalnessFactor *= fittingArm.b * vFitting;
          #endif`)
        .replace('#include <normal_fragment_maps>', THREE.ShaderChunk.normal_fragment_maps.replace(
          'mapN.xy *= normalScale;', `mapN = mix(mapN, texture2D(strapNormal, vNormalMapUv).xyz * 2.0 - 1.0, vFitting);
          mapN.xy *= normalScale;`))
        .replace('#include <aomap_fragment>', THREE.ShaderChunk.aomap_fragment.replace(
          'texture2D( aoMap, vAoMapUv ).r', 'mix(texture2D(aoMap, vAoMapUv).r, fittingArm.r, vFitting)'));
    };
    return m;
  }, { free: m => m.dispose() });
}

export function splitPalisade(inst, rails, runs, winter, security) {
  inst.geometry = pale(inst.geometry);
  const m = new THREE.Matrix4(), colour = new THREE.Color();
  const caps = winter && sectionBatch();
  const shape = new THREE.Matrix4();
  for (let i = 0; i < inst.count; i++) {
    inst.getMatrixAt(i, m);
    const shade = .89 + .33*Math.sin(i*73.21 + m.elements[12] + m.elements[14]*2);
    const faded = .5+.5*Math.sin(i*45.8+m.elements[12]);
    colour.setRGB(1, .9+.22*faded, .79+.49*faded);
    inst.setColorAt(i, colour.multiplyScalar(shade * (security ? .79 : 1)));
    if (caps) {
      // Carry the drift all the way across the cut, tilted with the
      // timber and deep enough at the lip to show up in silhouette.
      const load = .5 + .34*Math.sin(m.elements[12]*1.64+m.elements[14]) + .16*Math.cos(i*69.1);
      const w = .93 + .19*load;
      shape.set(
        w/.14, 0, 0, .003/.14,
        saw(w,0)/2.85, (.49+load)/2.85, saw(0,w)/2.85, 1,
        0, 0, w/.14, 0,
        0, 0, 0, 1);
      // Use the same winter batch for the rail drifts and caps. The
      // sloping saw cut is followed before applying the stake's tilt.
      caps.crown(m.multiply(shape),i*.29,i*.83);
    }
  }
  inst.computeBoundingSphere();
  const old = rails.children[0];
  if (!old || !runs.length) return;
  const b = sectionBatch(), straps = security && sectionBatch(.30);
  for (const run of runs) {
    const { x,z,tx,tz,len,y,shift,h } = run;
    // House the rail end in the leaning timbers. Depth on the inside
    // stays within 174 mm of the stake line beside the raised walk.
    const side = .084 + shift;
    const place = (u,v,w) => [x+tx*v-tz*(side+w), y-u, z+tz*v+tx*(side+w)];
    b.cut(place, [[0,.074,.09],[len,.074,.09]], [.54,.36,.25], x*.73, z*.49+y);
    if (winter) {
      const rim = (u,v,w) => place(u-.092, v, w+.034);
      driftRail(caps, rim, len, .052, x*.73, z*.49+y);
    }
    if (y < h*.5) shoreBay(run, b, straps, caps);
  }
  let timber = b.geometry();
  if (straps?.size) {
    const start = timber.attributes.position.count;
    timber = mergeGeometries([timber, straps.geometry()]);
    const mask = new Uint8Array(timber.attributes.position.count);
    mask.fill(1, start);
    timber.setAttribute('fitting', new THREE.BufferAttribute(mask, 1));
    old.material = strappedRails();
  }
  setGameplayGeometry(timber, old.geometry);
  old.geometry = timber;
  if (winter) addPowder(rails, caps);
}


export function addPowder(parent, snow) {
  const mesh = piece(snow.geometry(), true);
  mesh.name = 'fence:drift';
  parent.add(mesh);
}

// Wind breaks up the ridge, but not the contact with the rail. Nest
// the elliptical section in the top face, even at the thinnest point.
export function driftRail(snow, place, len, width, u, v) {
  const rows = [], count = Math.max(2, Math.ceil(len/.35));
  for (let i = 0; i <= count; i++) {
    const t = i * len/count, wave = .5 + .34*Math.sin(v+t*3.9) + .16*Math.sin(u+t*7.1);
    rows.push([t, .028+.032*wave, width*(.94+.19*wave), 0, .92+.08*wave]);
  }
  snow.cut(place, rows, [.95,.99,1], u, v, 8);
}

/** Cast-iron finials for the garden walls, churchyard and ruins. Keep
 * the actual spacing of the old railings and their measured geometry. */
export function castRailing(group, points, h, base) {
  const mesh = group.children[0];
  if (!mesh) return group;
  const iron = sectionBatch(.30), enamel = [.37,.41,.45];
  for (let k = 1; k < points.length; k++) {
    const [x,z] = points[k-1], [bx,bz] = points[k];
    const L = Math.hypot(bx-x,bz-z);
    if (L < .001) continue;
    const tx = (bx-x)/L, tz = (bz-z)/L, n = Math.max(1,Math.round(L/2.2)), span = L/n;
    const frame = (u,v,w) => [x+tx*u-tz*w,base+v,z+tz*u+tx*w];
    for (let i = 0; i<=n; i++) {
      const d = span*i;
      if (i || k===1) {
        const post = (u,v,w) => frame(d+u,v,w);
        iron.cut(post, [[-.027,.044,.044,0,.61],[.04,.044,.044],[.052,.031,.031],
          [h+.006,.031,.031],[h+.016,.043,.043],[h+.035,.041,.041],
          [h+.061,.025,.025],[h+.082,.009,.009]], enamel,z,d);
      }
      if (i===n) break;
      const count = Math.max(1,Math.floor(span/.13));
      for (let j = 1; j<count; j++) {
        const t = d+span*j/count;
        const bar = (u,v,w) => frame(t+u,v,w);
        const oxide = .85+.17*Math.cos(t*21+x);
        iron.cut(bar, [[-.013,.011,.011,0,.5],[h-.022,.011,.011],[h,.016,.013,0,.7],
          [h+.025,.026,.011,0,1.26],[h+.088,.002,.002,0,1.5]], enamel.map(v => v*oxide),t,t+x,10);
      }
    }
    for (const y of [.12,h-.12]) {
      const rail = (u,v,w) => frame(v,y-u,w);
      iron.cut(rail,[[0,.016,.018],[L,.016,.018]],enamel,x+y,z);
    }
  }
  finishIron(mesh, iron);
  return group;
}

function finishIron(mesh, iron) {
  const geo = iron.geometry();
  setGameplayGeometry(geo,mesh.geometry);
  mesh.geometry = geo;
  mesh.material = strapIron();
}

function strapIron() {
  return scopedMemo('fence:finish', materials, 'garden-iron', () => {
    const m = ironFinish('rail',true);
    m.name = 'fence:cast';
    m.vertexColors = true;
    return m;
  }, { free: m => m.dispose() });
}

/** Shorter spindles socketed into a coping. Limit each bay to the space
 * between masonry piers so there are no spearheads in their caps. */
export function pierRails(group, oldIron, bays, base, h, width) {
  const mesh = group.children.find(child => child.material === oldIron);
  if (!mesh || !bays.length) return;
  const body = sectionBatch(.30), ochre = [.43,.46,.49];
  for (const { mx, mz, tx, tz, u0, u1, np } of bays) {
    const span = (u1-u0)/np;
    // The wall end piers are as wide as their regular neighbours.
    const gap = span - width - .16;
    if (gap < .034) continue;
    const n = Math.max(2, Math.round(gap/.15));
    const space = gap / n;
    for (let i = 0; i < np; i++) {
      const first = u0+span*i+width/2+.08;
      const anchor = (u,v,w) => [mx+tx*(first+u)-tz*w, v, mz+tz*(first+u)+tx*w];
      for (const y of [base+.2, h-.12]) {
        const edge = (u,v,w) => anchor(v,y-u,w);
        body.cut(edge,[[-.012,.02,.012],[gap+.012,.02,.012]],ochre,mx+y,mz+first);
      }
      for (let j = 1; j < n; j++) {
        const u = space*j;
        const bar = (x,y,z) => anchor(u+x,y,z);
        const tone = .93+.22*Math.cos(first*27+u*31+mz);
        body.cut(bar,[[base+.116,.009,.009,0,.58],[h-.048,.009,.009],
          [h-.032,.021,.012,0,1.36],[h+.025,.0018,.0018,0,1.18]],
          ochre.map(v => v*tone), mx+first+u, mz-u, 10);
      }
    }
  }
  if (body.size) finishIron(mesh, body);
}
