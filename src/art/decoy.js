/**
 * The Green Beret's acoustic decoy (design-spec §3.4), modelled as the vintage portable box radio of its
 * knapsack icon (tools/blender/icons/models/boxes.py `decoy()` — brown leatherette case, a big round
 * speaker grille, knob, toggle and whip aerial), not the plain olive cylinder it was planted as before.
 *
 * Dimensions (metres; converted from the Blender model's mm):
 *   case 0.110 (x) x 0.119 (y) x 0.070 (z), centre y = 0.0595
 *   top trim 0.096 x 0.003 x 0.058 at y = 0.1185
 *   speaker cloth disc r = 0.038 on the +z face, centre y = 0.056
 *   bezel torus r = 0.039, tube 0.0035 at z = 0.0365
 *   grille rings r = 0.012 / 0.021 / 0.030, tube 0.0016 at z = 0.037
 *   centre cap r = 0.006 at z = 0.0375
 *   top knob r = 0.009 at (-0.030, 0.125, -0.010), washer r = 0.011 at y = 0.1205
 *   toggle switch at (0.022, ~0.124, +0.006), lever length 0.022
 *   indicator lamp jewel r = 0.0068 on the top panel front-centre (0, ~0.124, +0.020),
 *     on its own washer; red, blinks while the decoy is on (see tick below)
 *   whip aerial base r = 0.005 at (0.040, 0.125, -0.022), whip to y ~ 0.234
 *
 * Local frame (three.js): x right, y up, z FRONT. The speaker faces +z.
 * The base sits on y = 0. Everything is built at real size, then the whole
 * group is scaled by DECOY_SCALE = 1.5 (the project oversizes small props so
 * they read at gameplay camera distance).
 *
 * API:
 *   export const DECOY_SCALE = 1.5;
 *   export function makeDecoy() -> THREE.Group   // group.name === 'decoy'
 *   group.userData.decoy = { setOn(on), tick(dt, on) }
 *                                                // setOn flips the toggle lever
 *                                                // OFF = +25 deg (front), ON = -25 deg (back)
 *                                                // tick drives the indicator lamp: dark while off,
 *                                                // 0.5 s lit/dark phases while on (the blink of
 *                                                // missions/setpiece-device.js)
 *
 * @module art/decoy
 */

import * as THREE from 'three';
import { softBox } from './surface.js';
import { fibreMap, fibreShader } from './fibre-map.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const DECOY_SCALE = 1.5;

// ---------------------------------------------------------------------------
// Shared materials (lazy singleton). Entity.dispose keeps shared materials.
// ---------------------------------------------------------------------------
const M = {};
function mats() {
  if (M.case) return M;
  M.case = new THREE.MeshStandardMaterial({
    name: 'decoy:case',
    color: 0x764628,
    roughness: 0.75,
    metalness: 0.0,
  });
  M.nickel = new THREE.MeshStandardMaterial({
    name: 'decoy:nickel',
    color: 0xa8a092,
    roughness: 0.3,
    metalness: 0.9,
  });
  M.cloth = new THREE.MeshStandardMaterial({
    name: 'decoy:cloth',
    color: 0xb0a58e,
    roughness: 0.95,
    metalness: 0.0,
  });
  M.grille = new THREE.MeshStandardMaterial({
    name: 'decoy:grille',
    color: 0x8f9096,
    roughness: 0.35,
    metalness: 0.85,
  });
  M.bakelite = new THREE.MeshStandardMaterial({
    name: 'decoy:bakelite',
    color: 0x4a3529,
    roughness: 0.35,
    metalness: 0.0,
  });
  finish(M.case,0);
  finish(M.bakelite,1);
  finish(M.nickel,2);
  finish(M.cloth,3);
  for (const m of Object.values(M)) m.userData.shared = true;
  return M;
}

// ---------------------------------------------------------------------------
// Shared geometries (lazy singleton). Entity.dispose keeps shared geometries.
// ---------------------------------------------------------------------------
// Hide, pressed steel, nickel and speaker cloth. Keep fingerprints and
// nicks on the device through both turns. The shared linear atlas also
// supplies the thumb. Let its mip levels average out the grain at distance.
function finish(m, stock) {
  m.customProgramCacheKey=()=>'decoy-wrap';
  m.onBeforeCompile=shader=>{
    const header='varying vec3 radioP, radioN;\n';
    shader.uniforms.stock={value:stock};
    shader.uniforms.fibreMap={value:fibreMap()};
    shader.vertexShader=header+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      radioP=position;
      radioN=normal;`);
    shader.fragmentShader=header+'uniform float stock;\n'+fibreShader+
      shader.fragmentShader.replace('#include <normal_fragment_maps>',`
      #include <normal_fragment_maps>
      vec3 w=projectionWeight(radioN);
      vec4 rub=triplanarFibre(radioP*8.1,w);
      vec4 stipple=triplanarFibre(radioP*27.7,w);
      vec3 n=abs(normalize(radioN));
      float rolled=1.-smoothstep(.78,1.,max(n.x,max(n.y,n.z)));
      float edge=rolled*(.34+.75*rub.b);
      float leather=1.-step(.5,stock);
      float twill=step(2.5,stock);
      float scratch=smoothstep(.12,.68,rub.a);
      float wear=min(.78,.51*edge+.31*scratch);
      float pit=stipple.b-.48;
      float peak=leather*(pit+.48*(stipple.g-.5))+twill*(stipple.g-.5);
      float oil=(rub.b-.5)*.64+.24*pit;
      vec3 mm=radioP*1000.;
      vec2 plate=abs(mm.xy-vec2(0.,58.));
      float seam=smoothstep(41.,46.,max(plate.x,plate.y+2.))*smoothstep(-36.,-34.,mm.z);
      float rear=step(mm.z,-34.)*(1.-smoothstep(47.,51.,max(plate.x,plate.y+2.)));
      float lid=smoothstep(114.,119.,mm.y)*(1.-smoothstep(48.,51.,max(abs(mm.x),abs(mm.z)+19.)));
      float centre=length(mm.xz-vec2(-30.,-10.));
      float ring=smoothstep(119.,120.,mm.y)*(1.-smoothstep(11.,16.,centre));
      float ao=1.-.47*max(rear*seam*leather,max(lid*leather,ring));
      float base=1.+oil+peak+.15*(rub.r-.5);
      vec3 exposed=mix(vec3(.28,.23,.16),vec3(.42,.205,.085),leather);
      diffuseColor.rgb=mix(diffuseColor.rgb*max(.45,base),exposed,wear)*ao;
      // Worn ivory paint confined to the raised graduations.
      float ticks=step(.5,stock)*step(stock,1.5)*step(119.95,mm.y)*
        step(11.8,centre)*step(centre,16.7);
      diffuseColor.rgb+=vec3(.64,.48,.25)*ticks*(.8+.44*pit);
      roughnessFactor=clamp(roughnessFactor-.18*wear+.55*oil+.20*peak,.21,.91);
      metalnessFactor=mix(metalnessFactor,.81,(1.-leather)*(1.-twill)*wear);
      normal=bumped(normal,-vViewPosition,.000235*peak+.000076*oil-.000094*scratch);`);
  };
}

const G = {};
function geos() {
  if (G.case) return G;

  G.case = softBox(.110,.119,.070,.005,0,3);
  G.trim = softBox(.096,.003,.058,.0013);

  // Speaker disc: cylinder whose axis is z (rotate x by 90 deg).
  G.clothDisc = new THREE.CylinderGeometry(0.038, 0.038, 0.003, 40);

  // Bezel + concentric grille rings (tori already lie in the xy plane).
  G.bezel = new THREE.TorusGeometry(0.039, 0.0035, 10, 48);
  G.grille0 = new THREE.TorusGeometry(0.012, 0.0016, 6, 36);
  G.grille1 = new THREE.TorusGeometry(0.021, 0.0016, 6, 36);
  G.grille2 = new THREE.TorusGeometry(0.030, 0.0016, 6, 36);

  G.cap = new THREE.CylinderGeometry(0.006, 0.006, 0.002, 16);

  G.knob = new THREE.CylinderGeometry(0.0087, 0.009, 0.010, 32);
  G.washer = new THREE.CylinderGeometry(0.011, 0.011, 0.0015, 20);

  G.nut = new THREE.CylinderGeometry(0.004, 0.004, 0.004, 6);
  G.lever = new THREE.CylinderGeometry(0.0016, 0.0016, 0.022, 16);

  G.aerialBase = new THREE.CylinderGeometry(0.005, 0.005, 0.010, 16);

  G.lamp = new THREE.SphereGeometry(0.0068, 24, 16);

  const whipCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.040, 0.128, -0.022),
    new THREE.Vector3(0.046, 0.180, -0.026),
    new THREE.Vector3(0.058, 0.232, -0.034),
  ]);
  G.whip = new THREE.TubeGeometry(whipCurve, 16, 0.00185, 14, false);

  G.tip = new THREE.SphereGeometry(0.0035, 12, 10);

  for (const g of Object.values(G)) g.userData.shared = true;
  return G;
}

/**
 * The radio's static parts merged per material (lazy singleton, shared like the parts): case; nickel (top trim,
 * bezel, knob washer, toggle nut, lamp washer, aerial base, whip, tip); cloth (speaker disc); grille (three rings and
 * the centre cap); bakelite (knob) — each part placed as it was (position / rotation / scale baked into its copy).
 */
let MERGED = null;
function mergedParts() {
  if (MERGED) return MERGED;
  const g = geos(), o = new THREE.Object3D();
  const at = (geo, pos, rot = null, scale = null) => {
    o.position.set(...pos); o.rotation.set(rot?.[0] ?? 0, rot?.[1] ?? 0, rot?.[2] ?? 0); o.scale.set(scale?.[0] ?? 1, scale?.[1] ?? 1, scale?.[2] ?? 1);
    o.updateMatrix();
    return geo.clone().applyMatrix4(o.matrix);
  };
  const H = Math.PI / 2;
  const parts = {
    case: [at(g.case, [0, 0.0595, 0])],
    nickel: [at(g.trim, [0, 0.1185, 0]), at(g.bezel, [0, 0.056, 0.0365]), at(g.washer, [-0.030, 0.1205, -0.010]), at(g.nut, [0.022, 0.122, 0.006]),
      at(g.washer, [0, 0.1205, 0.020]), at(g.aerialBase, [0.040, 0.125, -0.022]), at(g.whip, [0, 0, 0]), at(g.tip, [0.0585, 0.234, -0.0345], null, [1, 0.8, 1])],
    cloth: [at(g.clothDisc, [0, 0.056, 0.0346], [H, 0, 0])],
    grille: [at(g.grille0, [0, 0.056, 0.037]), at(g.grille1, [0, 0.056, 0.037]), at(g.grille2, [0, 0.056, 0.037]), at(g.cap, [0, 0.056, 0.0375], [H, 0, 0])],
    bakelite: [at(g.knob, [-0.030, 0.125, -0.010])],
  };
  // From the wearer's eye the top plate and service door, not the
  // speaker, fill most of the frame. Batch their relief by finish.
  const block=(w,h,d,r)=>softBox(w,h,d,r,0,1);
  const screw=(x,y,z,rear)=>{
    const head=new THREE.CylinderGeometry(.00205,.0022,.0011,14);
    const slot=new THREE.BoxGeometry(.00336,.00021,.00052).rotateY((31*x+70*y+19*z)%Math.PI);
    if (rear) {
      parts.nickel.push(head.rotateX(-H).translate(x,y,z));
      parts.bakelite.push(slot.rotateX(-H).translate(x,y,z-.00055));
    } else {
      parts.grille.push(head.translate(x,y,z));
      parts.bakelite.push(slot.translate(x,y+.00055,z));
    }
  };

  // Slotted fixings, raised louvres and the spring catch. Both ends
  // of the hatch stop shy of the fingertips at full grasp.
  parts.bakelite.push(softBox(.092,.088,.0032,.0015).translate(0,.058,-.035));
  for (const side of [-1,1]) {
    for (const y of [.020,.096]) screw(.040*side,y,-.0369,true);
    screw(.043*side,.12037,.022,false);
    screw(.043*side,.12037,-.023,false);
    for (const base of [.030,.077]) for (let j=0;j<3;j++) {
      const x=.019*side, y=base+.0052*j;
      parts.bakelite.push(block(.026,.0038,.0036,.0017).rotateX(.26).translate(x,y,-.03674));
      parts.case.push(block(.024,.0009,.001,.0004).translate(x,y+.001,-.0381));
    }
  }
  parts.nickel.push(block(.013,.009,.0024,.001).translate(0,.102,-.036),
    block(.012,.006,.004,.0017).translate(0,.099,-.038));
  parts.bakelite.push(block(.011,.0023,.002,.001).translate(0,.1007,-.0395));
  screw(0,.103,-.0371,true);

  // Flutes and an arc of engraved graduations around the tuning dial.
  for (let i=0;i<16;i++) {
    const a=2*Math.PI*i/16;
    parts.bakelite.push(new THREE.CylinderGeometry(.00081,.00094,.0082,7)
      .translate(-.030+.0089*Math.cos(a),.125,-.010+.0089*Math.sin(a)));
  }
  for (let i=-12;i<=12;i++) {
    const a=.18*i, major=i%4===0;
    parts.bakelite.push(new THREE.BoxGeometry(major ? .00125 : .00067,.00038,major ? .0041 : .0021)
      .rotateY(a).translate(-.030+.0143*Math.sin(a),.12012,-.010+.0143*Math.cos(a)));
  }
  parts.nickel.push(new THREE.BoxGeometry(.001,.00047,.007).rotateY(.7).translate(-.027,.13004,-.0064),
    new THREE.CylinderGeometry(.0036,.0046,.005,18).translate(.040,.131,-.022));
  parts.grille.push(new THREE.TorusGeometry(.0067,.00091,8,26).rotateX(H).translate(.022,.1204,.006));
  MERGED = {};
  for (const [k, list] of Object.entries(parts)) {
    const geo = list.length > 1 ? mergeGeometries(list, false) : list[0];
    if (list.length > 1) for (const p of list) p.dispose();
    geo.userData.shared = true;
    MERGED[k] = geo;
  }
  return MERGED;
}

// ---------------------------------------------------------------------------
// Builder
// ---------------------------------------------------------------------------
export function makeDecoy() {
  const m = mats();
  const g = geos();

  const group = new THREE.Group();
  group.name = 'decoy';

  // The static parts, one mesh per material (case, nickel, cloth, grille, bakelite): the same triangles at the same
  // places as the part-by-part build (each part's transform baked in, mergedParts), 5 draws instead of 15 in every
  // pass (main, shadow, AO, mirror). The toggle (it flips) and the lamp (its own blinking material) stay apart.
  const P = mergedParts();
  for (const [k, geo] of Object.entries(P)) { const mesh = new THREE.Mesh(geo, m[k]); mesh.name = `decoy_${k}`; group.add(mesh); }

  const toggle = new THREE.Group();
  toggle.name = 'decoy_toggle';
  toggle.position.set(0.022, 0.124, 0.006); // pivot at the top of the nut

  const lever = new THREE.Mesh(g.lever, m.nickel);
  lever.position.set(0, 0.011, 0); // extends upward from the pivot
  toggle.add(lever);

  // OFF: tilted 25 deg towards the front (+z).
  toggle.rotation.x = THREE.MathUtils.degToRad(25);
  group.add(toggle);

  // --- Indicator lamp -----------------------------------------------------
  // A red jewel on the top panel, front-centre (the knob's washer seats it).
  // Its material is deliberately NOT one of the shared singletons above: each
  // decoy blinks on its own state, so each radio gets its own lamp material
  // (missions/setpiece-device.js builds its lamp the same way).
  const lampMat = new THREE.MeshStandardMaterial({
    name: 'decoy:lamp',
    color: 0x551010,
    emissive: 0xff2010,
    emissiveIntensity: 0.1, // dark (off)
    roughness: 0.4,
    metalness: 0.0,
  });
  const lamp = new THREE.Mesh(g.lamp, lampMat);
  lamp.name = 'decoy_lamp';
  lamp.scale.y = 0.7; // a squat dome, seated on the washer
  lamp.position.set(0, 0.1235, 0.020);
  group.add(lamp);

  // Receive the same shade on both sides of the transfer.
  group.traverse((o) => {
    if (o.isMesh) o.castShadow = o.receiveShadow = true;
  });

  // --- API ----------------------------------------------------------------
  const OFF_TILT = THREE.MathUtils.degToRad(25);
  const ON_TILT = -OFF_TILT;
  const LAMP_OFF = 0.1; // emissiveIntensity while dark (setpiece-device lamp)
  const LAMP_ON = 1.5;  // emissiveIntensity while lit
  let blinkT = 0;
  group.userData.decoy = {
    setOn(on) {
      toggle.rotation.x = on ? ON_TILT : OFF_TILT;
      blinkT = 0;
      lampMat.emissiveIntensity = on ? LAMP_ON : LAMP_OFF;
    },
    /** Advance the lamp: dark while off; while on, the setpiece-device blink
     *  (missions/setpiece-device.js Device.update): a phase flips every 0.5 s. */
    tick(dt, on) {
      if (!on) {
        lampMat.emissiveIntensity = LAMP_OFF;
        return;
      }
      blinkT += dt;
      lampMat.emissiveIntensity = Math.floor(blinkT * 2) % 2 ? LAMP_OFF : LAMP_ON;
    },
  };

  // Oversize the whole prop for gameplay-camera readability.
  group.scale.setScalar(DECOY_SCALE);

  return group;
}
