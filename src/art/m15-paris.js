/**
 * BEL Bonus Mission (m15) "Paris Burning" — Paris August 1944 art module.
 * Loads our Blender-authored Paris monument & bespoke city-block GLBs (assets/models/buildings/paris/*.glb)
 * via the engine's GLTFLoader and applies Shadow Six's shared PBR library materials enhanced with:
 *   - World-space 1944 occupied-Paris weathering (coal-smoke patina, rain streaks, rising street damp via antiTile)
 *   - High-resolution (1024px) procedural PBR texture sets (diffuse + normal + roughness) for standing-seam Parisian
 *     zinc roofs, weathered striped canvas awnings, 1940s French enameled shopfront signboards, mullioned window panes,
 *     Notre-Dame stained-glass rose windows, Tour de l'Horloge clock dial, Guimard Métro sign, and outer apron cobbles.
 *   - Rich ground-surface dressing (`buildParisGroundDressing`): mirror-sheen rain puddles, grime/oil/wear/packed-earth
 *     variation decals, granite-curbed Champ de Mars & Esplanade des Invalides gravel bays, and instanced 1944 street debris.
 *
 * Geometry is authored in Blender (tools/blender/paris/build_paris_landmarks.py & build_exact_paris.py);
 * rendering is 100% live in Shadow Six's WebGL2 renderer.
 * @module art/m15-paris
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from '../engine/glb-gzip.js';
import { dressingMaterial, dressingTextureSet } from './dressing.js';
import { antiTile } from './anti-tiling.js';
import { createVehicleVisual, vehicleLibraryReady, resolveVehicle } from './vehicle-library.js';
import { addVehicleReleaser } from './vehicle-model.js';
import { createVegetation } from './terrain/vegetation.js';
import { PARIS_ILOT_POLYS } from './m15-paris-ilots.js';
import { setStaticSolids, warmAvoidMasks } from '../world/body-clearance.js';
import { HULL_PLANS } from './water/hulls.js';
import { buildParisRealCivilians } from './m15-civilians.js';
import { setGameplayGeometry, gameplayGeometry } from '../engine/gameplay-geometry.js';
import { planMeshes, lodPrint } from './coplanar-baked.js';
import { craterDamage } from './pavement/road-mesh.js';
import { sampleCenterline } from '../world/roads.js';

const HAS_DOM = typeof document !== 'undefined';
const PARIS_BASE = 'assets/models/buildings/paris/';
/**
 * Z-fighting fix (user 12-05: "Fix z fighting across all missions", "No two coplanar surfaces with different
 * texture"): where two built pieces share a plane, one of them steps back ZF_STEP so the depth test always picks the
 * same one. 2 mm is 0.16 px at the closest zoom (80 px/m) and > 6 × the depth noise there (tools/art/zfight.mjs
 * calibration: flips at 0.05 mm, model 0.19-0.31 mm): it reads as nothing, the flicker goes.
 */
const ZF_STEP = 0.002;

const GLB_CACHE = new Map();
const MAT_CACHE = new Map();
let loader = null;

function getLoader() {
  if (!loader) loader = new GLTFLoader();
  return loader;
}

/** Deterministic PRNG for repeatable 1944 weathering & ground dressing. */
function makeRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * High-relief leaded stained-glass rose window PBR (512×512) for Notre-Dame de Paris:
 * Authentic South-Rose Gothic pointed trefoil lancets, varied quatrefoil/lozenge/fleur-de-lis medallions
 * (ZERO concentric bullseyes!), raised matte charcoal lead cames & jewel-glass roughness contrast.
 */
function makeRoseWindowPBR() {
  if (!HAS_DOM) return {};
  const S = 512;
  const cD = document.createElement('canvas'); cD.width = cD.height = S;
  const cN = document.createElement('canvas'); cN.width = cN.height = S;
  const cR = document.createElement('canvas'); cR.width = cR.height = S;
  const g = cD.getContext('2d'), gN = cN.getContext('2d'), gR = cR.getContext('2d');
  const cx = 256, cy = 256;
  const R = makeRng(12600825);

  g.fillStyle = '#090910'; g.fillRect(0, 0, S, S);
  gN.fillStyle = 'rgb(128,128,255)'; gN.fillRect(0, 0, S, S);
  gR.fillStyle = 'rgb(220,220,220)'; gR.fillRect(0, 0, S, S);

  const jewelSet = ['#153278', '#224ea4', '#8b1628', '#b02438', '#c69228', '#175446', '#46226a', '#1e5b8e'];
  const ringSpecs = [
    [240, 194, 24],
    [194, 140, 24],
    [140, 84, 12],
    [84, 34, 12],
  ];
  for (let ri = 0; ri < ringSpecs.length; ri++) {
    const [rOut, rIn, count] = ringSpecs[ri];
    for (let k = 0; k < count; k++) {
      const a0 = (k / count) * Math.PI * 2;
      const a1 = ((k + 1) / count) * Math.PI * 2;
      const am = 0.5 * (a0 + a1);
      const col = jewelSet[(k * 5 + ri * 3 + Math.floor(R() * 2)) % jewelSet.length];
      // Multi-pane leaded glass wedge with organic antique color gradient
      g.save();
      g.beginPath();
      g.arc(cx, cy, rOut, a0, a1);
      g.arc(cx, cy, rIn, a1, a0, true);
      g.closePath();
      const rm = (rOut + rIn) * 0.5;
      const pg = g.createRadialGradient(cx + Math.cos(am) * rm, cy + Math.sin(am) * rm, 2, cx + Math.cos(am) * rm, cy + Math.sin(am) * rm, (rOut - rIn) * 0.85);
      pg.addColorStop(0, col);
      pg.addColorStop(1, '#0b0e1a');
      g.fillStyle = pg; g.fill();
      g.restore();

      // Glossy glass region in roughnessMap
      gR.beginPath();
      gR.arc(cx, cy, rOut - 3, a0 + 0.02, a1 - 0.02);
      gR.arc(cx, cy, rIn + 3, a1 - 0.02, a0 + 0.02, true);
      gR.closePath();
      gR.fillStyle = 'rgb(40,40,40)'; gR.fill();

      // Varied authentic Gothic stained-glass motifs per ring & bay (ZERO concentric bullseye circles!)
      const mx = cx + Math.cos(am) * rm, my = cy + Math.sin(am) * rm;
      const dr = rOut - rIn;
      g.save();
      g.translate(mx, my); g.rotate(am + Math.PI * 0.5);
      const motif = (k + ri) % 4;
      if (ri === 0) {
        // Outer ring: pointed Gothic cusped trefoil lancet arches alternating crimson/gold/sapphire!
        g.fillStyle = k % 3 === 0 ? '#a82032' : k % 3 === 1 ? '#d4a438' : '#2458a8';
        g.beginPath();
        g.moveTo(0, -dr * 0.38); g.quadraticCurveTo(dr * 0.28, -dr * 0.05, dr * 0.20, dr * 0.34);
        g.lineTo(-dr * 0.20, dr * 0.34); g.quadraticCurveTo(-dr * 0.28, -dr * 0.05, 0, -dr * 0.38);
        g.closePath(); g.fill();
        g.strokeStyle = '#08080e'; g.lineWidth = 3.2; g.stroke();
        // Tiny golden fleur-de-lis crown at arch apex
        g.fillStyle = k % 2 === 0 ? '#ecc24e' : '#246c5c';
        g.beginPath(); g.moveTo(0, -dr * 0.24); g.lineTo(dr * 0.09, 0); g.lineTo(0, dr * 0.20); g.lineTo(-dr * 0.09, 0); g.closePath(); g.fill();
        g.stroke();
      } else if (motif === 0 || motif === 2) {
        // Mid/inner ring: pointed Gothic diamond lozenge with leaded cross ribs
        g.fillStyle = motif === 0 ? '#d8a634' : '#9e1e30';
        g.beginPath();
        g.moveTo(0, -dr * 0.34); g.lineTo(dr * 0.24, 0); g.lineTo(0, dr * 0.34); g.lineTo(-dr * 0.24, 0); g.closePath();
        g.fill(); g.strokeStyle = '#08080e'; g.lineWidth = 3.2; g.stroke();
        g.beginPath(); g.moveTo(0, -dr * 0.34); g.lineTo(0, dr * 0.34); g.moveTo(-dr * 0.24, 0); g.lineTo(dr * 0.24, 0); g.stroke();
      } else {
        // Mid/inner ring: 4-petal Gothic quatrefoil cluster (clover silhouette, NOT concentric rings!)
        g.fillStyle = motif === 1 ? '#1e6652' : '#285eb2';
        for (const [qx, qy] of [[0, -dr * 0.16], [0, dr * 0.16], [-dr * 0.14, 0], [dr * 0.14, 0]]) {
          g.beginPath(); g.arc(qx, qy, dr * 0.13, 0, Math.PI * 2); g.fill();
          g.strokeStyle = '#08080e'; g.lineWidth = 2.6; g.stroke();
        }
      }
      g.restore();
      gN.strokeStyle = 'rgb(172,172,216)'; gN.lineWidth = 3.5;
      gN.beginPath(); gN.moveTo(cx + Math.cos(a0) * rIn, cy + Math.sin(a0) * rIn); gN.lineTo(cx + Math.cos(a0) * rOut, cy + Math.sin(a0) * rOut); gN.stroke();
    }
  }
  // Deep medieval sapphire-and-gold Gothic leaded core (NO bright pink central dot!)
  g.fillStyle = '#182b62'; g.beginPath(); g.arc(cx, cy, 34, 0, Math.PI * 2); g.fill();
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    g.fillStyle = k % 2 === 0 ? '#c89428' : '#8c1c2c';
    g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, 28, a, a + Math.PI / 4); g.closePath(); g.fill();
    g.strokeStyle = '#08080e'; g.lineWidth = 3.0; g.stroke();
  }
  g.fillStyle = '#141824'; g.beginPath(); g.arc(cx, cy, 8, 0, Math.PI * 2); g.fill();
  gR.fillStyle = 'rgb(44,44,44)'; gR.beginPath(); gR.arc(cx, cy, 32, 0, Math.PI * 2); gR.fill();

  // Heavy raised lead cames & iron armature bars on albedo, normalMap & matte roughnessMap!
  const drawCame = (fn, lw) => {
    g.strokeStyle = '#08080e'; g.lineWidth = lw; fn(g);
    gN.strokeStyle = 'rgb(188,188,208)'; gN.lineWidth = lw + 2; fn(gN);
    gR.strokeStyle = 'rgb(228,228,228)'; gR.lineWidth = lw + 1; fn(gR);
  };
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const rStart = i % 2 === 0 ? 34 : 140;
    drawCame((ctx) => { ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * rStart, cy + Math.sin(a) * rStart); ctx.lineTo(cx + Math.cos(a) * 242, cy + Math.sin(a) * 242); ctx.stroke(); }, 5.5);
  }
  for (const r of [240, 194, 140, 84, 34]) {
    drawCame((ctx) => { ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke(); }, 6.5);
  }
  const vg = g.createRadialGradient(cx, cy, 48, cx, cy, 250);
  vg.addColorStop(0, 'rgba(255,244,212,0.04)');
  vg.addColorStop(1, 'rgba(8,6,12,0.36)');
  g.fillStyle = vg; g.fillRect(0, 0, S, S);

  const map = new THREE.CanvasTexture(cD); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  const normalMap = new THREE.CanvasTexture(cN); normalMap.anisotropy = 8;
  const roughnessMap = new THREE.CanvasTexture(cR); roughnessMap.anisotropy = 8;
  return { map, normalMap, roughnessMap };
}

/** Procedural weathered Art Nouveau "METROPOLITAIN" enamel sign texture (1024×256). */
function makeMetroSignTexture() {
  if (!HAS_DOM) return null;
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#e7ddc0';
  g.fillRect(0, 0, 1024, 256);
  // Subtle enamel yellowing & corner weathering
  const R = makeRng(194401);
  for (let i = 0; i < 240; i++) {
    g.fillStyle = `rgba(92,78,54,${(R() * 0.08).toFixed(3)})`;
    g.fillRect(R() * 1024, R() * 256, 8 + R() * 32, 3 + R() * 12);
  }
  g.strokeStyle = '#1b3e2c';
  g.lineWidth = 20;
  g.strokeRect(16, 16, 992, 224);
  g.strokeStyle = '#8b7e5a';
  g.lineWidth = 4;
  g.strokeRect(32, 32, 960, 192);
  g.fillStyle = '#153626';
  g.font = 'bold 106px Georgia, serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('METROPOLITAIN', 512, 132);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  // (art pass 1: flipY off like the shop signs — loadParisGLB turns both plaque faces right-side-up and left-to-right;
  // with the default flipY the glTF v-flip showed the lettering upside down)
  t.flipY = false;
  t.anisotropy = 8;
  return t;
}

/** High-res 1940s weathered Parisian painted-wood / enamel shopfront signboard texture (1024×192). */
function makeShopSignTexture(bg, fg, border, label, seed = 1) {
  if (!HAS_DOM) return null;
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 192;
  const g = c.getContext('2d');
  const R = makeRng(seed * 7919 + 44);
  g.fillStyle = bg;
  g.fillRect(0, 0, 1024, 192);
  // Fine horizontal painted-wood grain & rain streaks from top moulding
  for (let y = 0; y < 192; y += 3) {
    g.fillStyle = y % 6 === 0 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.035)';
    g.fillRect(0, y, 1024, 2);
  }
  for (let i = 0; i < 65; i++) {
    const sx = R() * 1024;
    const gr = g.createLinearGradient(0, 0, 0, 50 + R() * 110);
    gr.addColorStop(0, `rgba(18,15,12,${(0.14 + R() * 0.14).toFixed(2)})`);
    gr.addColorStop(1, 'rgba(18,15,12,0)');
    g.fillStyle = gr;
    g.fillRect(sx, 0, 4 + R() * 14, 150);
  }
  // Double gold/enamel border + subtle corner wear
  g.strokeStyle = border;
  g.lineWidth = 10;
  g.strokeRect(12, 12, 1000, 168);
  g.lineWidth = 3;
  g.strokeRect(24, 24, 976, 144);
  // Shadowed vintage French serif lettering — auto-fitted cleanly inside the gold double-border (no horizontal clipping!)
  let fontSize = 64;
  g.font = `bold ${fontSize}px Georgia, serif`;
  while (fontSize > 34 && g.measureText(label).width > 890) {
    fontSize -= 2;
    g.font = `bold ${fontSize}px Georgia, serif`;
  }
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = 'rgba(0,0,0,0.40)';
  g.fillText(label, 514, 100);
  g.fillStyle = fg;
  g.fillText(label, 512, 97);
  // Subtle paint chips & wartime soot speckles
  for (let i = 0; i < 120; i++) {
    g.fillStyle = R() < 0.6 ? 'rgba(24,20,16,0.16)' : 'rgba(235,222,196,0.10)';
    g.fillRect(R() * 1024, R() * 192, 2 + R() * 8, 2 + R() * 5);
  }
  const t = new THREE.CanvasTexture(c);
  t.flipY = false;
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Procedural blue-and-gold astronomical clock dial (512px) with gilded Roman numerals for Tour de l'Horloge (Conciergerie). */
function makeClockTexture() {
  if (!HAS_DOM) return null;
  const c = document.createElement('canvas');
  c.width = 512; c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#15274a';
  g.fillRect(0, 0, 512, 512);
  // Subtle royal blue enamel guilloché center sheen & fleur-de-lis gilded stars
  const cg = g.createRadialGradient(256, 256, 18, 256, 256, 218);
  cg.addColorStop(0, '#1f3b6e'); cg.addColorStop(0.68, '#14264a'); cg.addColorStop(1, '#0e1b36');
  g.fillStyle = cg; g.beginPath(); g.arc(256, 256, 224, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#d8b44c';
  g.lineWidth = 18;
  g.beginPath(); g.arc(256, 256, 224, 0, Math.PI * 2); g.stroke();
  g.lineWidth = 7;
  g.beginPath(); g.arc(256, 256, 152, 0, Math.PI * 2); g.stroke();
  // Crisp gilded Roman numerals (XII at 12 o'clock top, VI at 6 o'clock bottom, clockwise I..XI!)
  // Counter-rotate 180° to match B.uv_disc UV orientation on Conciergerie Tour de l'Horloge!
  const romans = ['XII', 'I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
  g.save();
  g.translate(256, 256);
  g.scale(-1, -1);
  g.translate(-256, -256);
  g.fillStyle = '#f4d674';
  g.font = 'bold 34px Georgia, serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 - Math.PI * 0.5;
    const rx = 256 + Math.cos(a) * 186;
    const ry = 256 + Math.sin(a) * 186;
    g.save();
    g.translate(rx, ry);
    g.rotate(a + Math.PI * 0.5);
    g.fillText(romans[i], 0, 0);
    g.restore();
    // Subtle gold minute/hour separator pip on inner chapter ring
    g.fillStyle = '#e4c258';
    g.beginPath(); g.arc(256 + Math.cos(a) * 144, 256 + Math.sin(a) * 144, 4.5, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#f4d674';
  }
  g.restore();
  // Ornate gilded sunburst center medallion & tapered Parisian clock hands
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    g.strokeStyle = 'rgba(228,194,88,0.42)'; g.lineWidth = 4;
    g.beginPath(); g.moveTo(256 + Math.cos(a) * 26, 256 + Math.sin(a) * 26); g.lineTo(256 + Math.cos(a) * 86, 256 + Math.sin(a) * 86); g.stroke();
  }
  g.strokeStyle = '#f6da78'; g.lineWidth = 14; g.lineCap = 'round';
  g.beginPath(); g.moveTo(256, 256); g.lineTo(346, 300); g.stroke();
  g.lineWidth = 10;
  g.beginPath(); g.moveTo(256, 256); g.lineTo(324, 140); g.stroke();
  g.fillStyle = '#f6da78';
  g.beginPath(); g.arc(256, 256, 22, 0, Math.PI * 2); g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/**
 * Carved Parisian limestone Latin inscription plaque for the Tour de l'Horloge (Conciergerie) directly below the clock:
 * replaces dark vent-like slot bars with authentic incised Renaissance Latin lettering & carved stone border beading.
 */
function makeConciergeriePlaqueTex() {
  if (!HAS_DOM) return null;
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 384;
  const g = c.getContext('2d');
  const R = makeRng(15850819);
  // Warm weathered Lutetian carved limestone slab
  const bg = g.createLinearGradient(0, 0, 0, 384);
  bg.addColorStop(0.0, '#b5a892');
  bg.addColorStop(0.18, '#c9bda7');
  bg.addColorStop(0.78, '#bfb29a');
  bg.addColorStop(1.0, '#a69982');
  g.fillStyle = bg;
  g.fillRect(0, 0, 1024, 384);
  // Fine chiseled limestone grain & subtle vertical rain patina
  for (let i = 0; i < 620; i++) {
    const x = R() * 1024, y = R() * 384;
    const dark = R() < 0.55;
    g.fillStyle = dark ? `rgba(52,44,34,${(0.04 + R() * 0.08).toFixed(3)})` : `rgba(246,238,220,${(0.04 + R() * 0.07).toFixed(3)})`;
    g.fillRect(x, y, 2 + R() * 14, 2 + R() * 8);
  }
  for (let i = 0; i < 24; i++) {
    const sx = 24 + R() * 976;
    const sg = g.createLinearGradient(0, 0, 0, 160 + R() * 180);
    sg.addColorStop(0, 'rgba(38,32,24,0.18)');
    sg.addColorStop(1, 'rgba(38,32,24,0)');
    g.fillStyle = sg;
    g.fillRect(sx, 0, 4 + R() * 10, 340);
  }
  // Carved recessed double border molding with top shadow & bottom highlight bevel
  g.strokeStyle = 'rgba(42,35,26,0.68)';
  g.lineWidth = 8;
  g.strokeRect(22, 22, 980, 340);
  g.strokeStyle = 'rgba(242,232,212,0.52)';
  g.lineWidth = 3;
  g.strokeRect(30, 30, 964, 324);
  g.strokeStyle = 'rgba(58,48,36,0.48)';
  g.lineWidth = 3;
  g.strokeRect(46, 44, 932, 296);
  // Corner carved rosettes
  for (const [rx, ry] of [[68, 66], [956, 66], [68, 318], [956, 318]]) {
    g.fillStyle = 'rgba(64,54,40,0.55)';
    g.beginPath(); g.arc(rx, ry, 11, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#d4c8b0';
    g.beginPath(); g.arc(rx - 1.5, ry - 1.5, 6.5, 0, Math.PI * 2); g.fill();
  }
  // Historic Tour de l'Horloge Latin inscription (incised shadow + subtle chiseled highlight)
  const drawCarvedLine = (txt, y, size) => {
    g.font = `bold ${size}px Georgia, "Times New Roman", serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = 'rgba(248,240,222,0.55)';
    g.fillText(txt, 513, y + 2);
    g.fillStyle = '#3c3226';
    g.fillText(txt, 512, y);
  };
  drawCarvedLine('QUI DEDIT ANTE DUAS', 124, 48);
  // Subtle carved gilded horizontal fleur-de-lis divider
  g.strokeStyle = 'rgba(130,104,52,0.72)';
  g.lineWidth = 3;
  g.beginPath(); g.moveTo(220, 192); g.lineTo(465, 192); g.moveTo(559, 192); g.lineTo(804, 192); g.stroke();
  g.fillStyle = '#c49e3c';
  g.beginPath(); g.moveTo(512, 174); g.lineTo(526, 192); g.lineTo(512, 210); g.lineTo(498, 192); g.closePath(); g.fill();
  drawCarvedLine('TRIPLICEM DABIT ILLE CORONAM', 260, 40);

  const t = new THREE.CanvasTexture(c);
  t.flipY = false;
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/**
 * High-res (1024×512) weathered 1940s Parisian striped canvas awning texture (woven grain, sun-bleach, soot fold grime).
 */
function makeStripedAwningTexture(stripeA, stripeB, seed = 1) {
  if (!HAS_DOM) return null;
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 512;
  const g = c.getContext('2d');
  const R = makeRng(seed * 3571 + 19);
  for (let i = 0; i < 16; i++) {
    g.fillStyle = i % 2 === 0 ? stripeA : stripeB;
    g.fillRect(i * 64, 0, 64, 512);
    // Stitched canvas seam line every 4 stripes
    if (i % 4 === 0) {
      g.fillStyle = 'rgba(0,0,0,0.18)';
      g.fillRect(i * 64, 0, 3, 512);
    }
  }
  // Fine woven canvas crosshatch
  for (let y = 0; y < 512; y += 4) {
    g.fillStyle = y % 8 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.04)';
    g.fillRect(0, y, 1024, 2);
  }
  // Top rainwater soot darkening + mid-slope sun-fade + scalloped lower edge grime
  const topG = g.createLinearGradient(0, 0, 0, 512);
  topG.addColorStop(0.0, 'rgba(18,16,14,0.34)');
  topG.addColorStop(0.22, 'rgba(18,16,14,0.04)');
  topG.addColorStop(0.55, 'rgba(255,248,232,0.07)');
  topG.addColorStop(0.86, 'rgba(18,16,14,0.08)');
  topG.addColorStop(1.0, 'rgba(12,10,8,0.32)');
  g.fillStyle = topG;
  g.fillRect(0, 0, 1024, 512);
  // Organic damp rain spots
  for (let i = 0; i < 160; i++) {
    const x = R() * 1024, y = R() * 512, r = 6 + R() * 26;
    g.fillStyle = `rgba(26,22,18,${(0.03 + R() * 0.05).toFixed(3)})`;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2, 1);
  t.anisotropy = 8;
  return t;
}

/**
 * High-res (1024×1024) PBR Parisian Standing-Seam Zinc Roof ("Zinc à Tasseaux"):
 *   - `map`: weathered 1940s brushed zinc sheets with bold standing-seam ribs, soldered lap joints, oxidation drift & soot
 *   - `normalMap`: crisp high-relief vertical standing-seam battens (tasseaux), horizontal solder agrafures & sheet oil-canning
 *   - `roughnessMap`: oxidized matte patches vs. rain-washed satin zinc highlights
 */
function makeZincRoofPBR(baseHex, seamDarkHex, seamLightHex, seed = 1, patinaBoost = 1.0) {
  if (!HAS_DOM) return {};
  const S = 1024;
  const cD = document.createElement('canvas'); cD.width = cD.height = S;
  const gD = cD.getContext('2d');
  const cN = document.createElement('canvas'); cN.width = cN.height = S;
  const gN = cN.getContext('2d');
  const cR = document.createElement('canvas'); cR.width = cR.height = S;
  const gR = cR.getContext('2d');
  const R = makeRng(seed * 6131 + 1944);

  gD.fillStyle = baseHex; gD.fillRect(0, 0, S, S);
  gN.fillStyle = 'rgb(128,128,255)'; gN.fillRect(0, 0, S, S);
  gR.fillStyle = 'rgb(184,184,184)'; gR.fillRect(0, 0, S, S);

  // Authentic Parisian standing-seam zinc bays ("zinc à tasseaux") with BOLD macro-scale & mipmap-proof coursing!
  // Alternating panel luminance + deep 14px dark seam troughs + bold 9px horizontal laps stay crisply readable even at 150-300m in Wide Vista!
  const nBays = 5;
  const bayW = S / nBays;
  const nCourses = 6;
  const ch = S / nCourses;
  for (let b = 0; b < nBays; b++) {
    const bx = Math.round(b * bayW);
    const bw = Math.round((b + 1) * bayW) - bx;
    const bayShift = (b % 2 === 0 ? 0.08 : -0.09);
    const lapOff = (b % 2) * Math.round(ch * 0.5);
    for (let ci = -1; ci <= nCourses; ci++) {
      const cy = Math.round(ci * ch - lapOff);
      const h = Math.round(ch);
      const delta = bayShift + (R() - 0.5) * 0.30;
      gD.fillStyle = delta >= 0
        ? `rgba(222,232,242,${Math.min(0.42, delta).toFixed(3)})`
        : `rgba(10,15,22,${Math.min(0.42, -delta).toFixed(3)})`;
      gD.fillRect(bx + 14, cy, bw - 16, h);
      const pg = gD.createLinearGradient(bx, cy, bx, cy + h);
      pg.addColorStop(0.0, 'rgba(10,15,22,0.30)');
      pg.addColorStop(0.28, 'rgba(10,15,22,0.0)');
      pg.addColorStop(0.84, 'rgba(224,236,246,0.22)');
      pg.addColorStop(1.0, 'rgba(8,12,18,0.55)');
      gD.fillStyle = pg;
      gD.fillRect(bx + 14, cy, bw - 16, h);
      // Mipmap-proof staggered horizontal solder cross-lap ("agrafure") — 10px dark shadow + 5px bright lip!
      gD.fillStyle = seamDarkHex; gD.globalAlpha = 0.90; gD.fillRect(bx + 10, cy + h - 10, bw - 12, 10);
      gD.fillStyle = seamLightHex; gD.globalAlpha = 0.68; gD.fillRect(bx + 10, cy + h - 15, bw - 12, 5);
      gD.globalAlpha = 1.0;
      gN.fillStyle = 'rgb(128,38,214)'; gN.fillRect(bx + 10, cy + h - 10, bw - 12, 10);
      gN.fillStyle = 'rgb(128,214,220)'; gN.fillRect(bx + 10, cy, bw - 12, 6);
    }

    // Mipmap-proof bold vertical standing-seam zinc batten roll ("tasseau"): 14px deep shadow + 11px sunlit crest + 7px flank!
    gD.fillStyle = seamDarkHex; gD.globalAlpha = 0.92; gD.fillRect(bx, 0, 14, S);
    gD.fillStyle = seamLightHex; gD.globalAlpha = 0.84; gD.fillRect(bx + 14, 0, 11, S);
    gD.fillStyle = seamDarkHex; gD.globalAlpha = 0.72; gD.fillRect(bx + 25, 0, 7, S);
    gD.globalAlpha = 1.0;
    gN.fillStyle = 'rgb(30,128,204)'; gN.fillRect(bx, 0, 14, S);
    gN.fillStyle = 'rgb(226,128,204)'; gN.fillRect(bx + 14, 0, 11, S);
    gN.fillStyle = 'rgb(66,128,228)'; gN.fillRect(bx + 25, 0, 7, S);

    const rv = Math.round(154 + R() * 54);
    gR.fillStyle = `rgb(${rv},${rv},${rv})`;
    gR.fillRect(bx + 26, 0, bw - 26, S);
    gR.fillStyle = 'rgb(112,112,112)';
    gR.fillRect(bx + 10, 0, 14, S);
  }

  // Soft rainwater & oxidized pewter patina washes (restrained so standing-seam ribs stay crisp!)
  const wrapCloud = (cx, cy, rad, col, a) => {
    for (const ox of [-S, 0, S]) {
      for (const oy of [-S, 0, S]) {
        const px = cx + ox, py = cy + oy;
        if (px + rad < 0 || px - rad > S || py + rad < 0 || py - rad > S) continue;
        const gr = gD.createRadialGradient(px, py, rad * 0.08, px, py, rad);
        gr.addColorStop(0, `rgba(${col},${a.toFixed(3)})`);
        gr.addColorStop(1, `rgba(${col},0)`);
        gD.fillStyle = gr;
        gD.beginPath(); gD.arc(px, py, rad, 0, Math.PI * 2); gD.fill();
      }
    }
  };
  for (let m = 0; m < 75; m++) {
    const mx = R() * S, my = R() * S, mr = 32 + R() * 96;
    const pick = R();
    const pb = patinaBoost * 0.72;
    if (pick < 0.36)      wrapCloud(mx, my, mr, '22,26,32',    (0.06 + R() * 0.08) * pb);
    else if (pick < 0.70) wrapCloud(mx, my, mr, '182,192,202', (0.05 + R() * 0.07) * pb);
    else if (pick < 0.88) wrapCloud(mx, my, mr, '84,78,66',    (0.05 + R() * 0.06) * pb);
    else                  wrapCloud(mx, my, mr, '106,118,108', (0.04 + R() * 0.05) * pb);
  }
  for (let i = 0; i < 4000; i++) {
    const gx = R() * S, gy = R() * S;
    gD.fillStyle = R() < 0.5 ? 'rgba(20,24,30,0.045)' : 'rgba(204,214,224,0.04)';
    gD.fillRect(gx, gy, 1.5 + R() * 2.0, 1.5 + R() * 2.0);
  }

  const wrap = (canvas, srgb) => {
    const t = new THREE.CanvasTexture(canvas);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    return t;
  };
  return {
    map: wrap(cD, true),
    normalMap: wrap(cN, false),
    roughnessMap: wrap(cR, false),
  };
}

/**
 * High-res (1024×1024) PBR Authentic 1940s Parisian Brickwork ("Briques de Paris") with pale lime-mortar joints:
 *   - 32 staggered running-bond courses × 12 multi-tone weathered terracotta, ochre-clay, dusty rose & dark clinker bricks
 *   - Crisp recessed pale lime-mortar joints + subtle rainwater soot streaks & stepped brick normal bevels
 */
function makeParisBrickPBR(seed = 1) {
  if (!HAS_DOM) return {};
  const S = 1024;
  const cD = document.createElement('canvas'); cD.width = cD.height = S;
  const gD = cD.getContext('2d');
  const cN = document.createElement('canvas'); cN.width = cN.height = S;
  const gN = cN.getContext('2d');
  const cR = document.createElement('canvas'); cR.width = cR.height = S;
  const gR = cR.getContext('2d');
  const R = makeRng(seed * 9127 + 1944);

  // Pale Parisian lime-mortar bed ("mortier à la chaux")
  gD.fillStyle = '#c4baa6'; gD.fillRect(0, 0, S, S);
  gN.fillStyle = 'rgb(128,128,255)'; gN.fillRect(0, 0, S, S);
  gR.fillStyle = 'rgb(236,236,236)'; gR.fillRect(0, 0, S, S);

  const rows = 32, cols = 12;
  const rh = S / rows, cw = S / cols;
  const mGap = 4;
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * (cw * 0.5);
    const y = r * rh;
    for (let c = -1; c <= cols; c++) {
      const x = c * cw + off;
      const w = cw - mGap, h = rh - mGap;
      const pick = R();
      let br, bg, bb;
      if (pick < 0.14) { // dark kiln-burnt clinker brick
        br = 108 + Math.floor(R() * 24); bg = 64 + Math.floor(R() * 18); bb = 50 + Math.floor(R() * 14);
      } else if (pick < 0.46) { // classic aged Parisian red-terracotta brick
        br = 154 + Math.floor(R() * 26); bg = 82 + Math.floor(R() * 20); bb = 62 + Math.floor(R() * 16);
      } else if (pick < 0.78) { // warm ochre-sienna brick
        br = 170 + Math.floor(R() * 26); bg = 104 + Math.floor(R() * 22); bb = 72 + Math.floor(R() * 18);
      } else { // dusty weathered pale clay brick
        br = 148 + Math.floor(R() * 24); bg = 98 + Math.floor(R() * 20); bb = 82 + Math.floor(R() * 16);
      }
      gD.fillStyle = `rgb(${br},${bg},${bb})`;
      gD.fillRect(x + mGap * 0.5, y + mGap * 0.5, w, h);
      // Subtle sandy brick surface grain + kiln firing shade
      for (let k = 0; k < 5; k++) {
        gD.fillStyle = R() < 0.5 ? 'rgba(28,18,14,0.12)' : 'rgba(235,212,188,0.10)';
        gD.fillRect(x + mGap + R() * (w - 8), y + mGap * 0.5 + R() * (h - 4), 4 + R() * 12, 2 + R() * 5);
      }
      // Subtle top highlight & bottom mortar recess shadow
      gD.fillStyle = 'rgba(244,230,210,0.14)'; gD.fillRect(x + mGap * 0.5, y + mGap * 0.5, w, 2);
      gD.fillStyle = 'rgba(28,20,16,0.34)';    gD.fillRect(x + mGap * 0.5, y + h, w, 2);
      // Crisp stepped normal bevels on every individual brick
      gN.fillStyle = 'rgb(128,186,232)'; gN.fillRect(x + mGap * 0.5, y + mGap * 0.5, w, 3);
      gN.fillStyle = 'rgb(128,70,232)';  gN.fillRect(x + mGap * 0.5, y + h - 2, w, 3);
      gN.fillStyle = 'rgb(74,128,232)';  gN.fillRect(x + mGap * 0.5, y + mGap * 0.5, 3, h);
      gN.fillStyle = 'rgb(182,128,232)'; gN.fillRect(x + w - 1, y + mGap * 0.5, 3, h);
      const rv = Math.round(188 + R() * 50);
      gR.fillStyle = `rgb(${rv},${rv},${rv})`;
      gR.fillRect(x + mGap * 0.5, y + mGap * 0.5, w, h);
    }
  }
  // Pre-Malraux 1940s rainwater soot & mineral efflorescence variation
  for (let i = 0; i < 42; i++) {
    const mx = R() * S, my = R() * S, mr = 24 + R() * 72;
    const gr = gD.createRadialGradient(mx, my, 4, mx, my, mr);
    gr.addColorStop(0, R() < 0.7 ? `rgba(34,26,22,${(0.10 + R() * 0.14).toFixed(2)})` : `rgba(218,210,192,${(0.08 + R() * 0.10).toFixed(2)})`);
    gr.addColorStop(1, 'rgba(34,26,22,0)');
    gD.fillStyle = gr;
    gD.beginPath(); gD.arc(mx, my, mr, 0, Math.PI * 2); gD.fill();
  }
  const wrap = (canvas, srgb) => {
    const t = new THREE.CanvasTexture(canvas);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    return t;
  };
  return { map: wrap(cD, true), normalMap: wrap(cN, false), roughnessMap: wrap(cR, false) };
}

/**
 * High-res (1024×1024) PBR Carved Lutetian Limestone Viewing Terrace Deck for the Roof of the Arc de Triomphe!
 *   - Bold staggered limestone paving flagstones with rich warm/pale/cool per-slab tone variation, crisp recessed mortar joints,
 *     cut perimeter stone walkway border, recessed drainage channels & stepped normal bevels clearly legible top-down.
 */
function makeArcTerracePBR() {
  if (!HAS_DOM) return {};
  const S = 1024;
  const cD = document.createElement('canvas'); cD.width = cD.height = S;
  const gD = cD.getContext('2d');
  const cN = document.createElement('canvas'); cN.width = cN.height = S;
  const gN = cN.getContext('2d');
  const R = makeRng(19441836);

  // Deep recessed weathered stone mortar joints
  gD.fillStyle = '#423c33'; gD.fillRect(0, 0, S, S);
  gN.fillStyle = 'rgb(128,128,255)'; gN.fillRect(0, 0, S, S);

  // Perimeter radial border slabs framing the entire balustrade promenade
  const bPad = 72;
  const nBord = 16;
  const bStep = S / nBord;
  for (let i = 0; i < nBord; i++) {
    for (const [x, y, w, h] of [
      [i * bStep + 3, 4, bStep - 6, bPad - 8],
      [i * bStep + 3, S - bPad + 4, bStep - 6, bPad - 8],
      [4, i * bStep + 3, bPad - 8, bStep - 6],
      [S - bPad + 4, i * bStep + 3, bPad - 8, bStep - 6],
    ]) {
      const v = 194 + Math.floor(R() * 32);
      gD.fillStyle = `rgb(${v},${v - 9},${v - 22})`;
      gD.fillRect(x, y, w, h);
      gN.fillStyle = 'rgb(128,196,226)'; gN.fillRect(x, y, w, 5);
      gN.fillStyle = 'rgb(128,60,226)';  gN.fillRect(x, y + h - 5, w, 5);
      gN.fillStyle = 'rgb(60,128,226)';  gN.fillRect(x, y, 5, h);
      gN.fillStyle = 'rgb(196,128,226)'; gN.fillRect(x + w - 5, y, 5, h);
    }
  }

  // Main staggered carved Lutetian limestone terrace flagstones with unmistakable tone variation & recessed slab joints!
  const rows = 10, cols = 14;
  const rh = (S - bPad * 2) / rows, cw = (S - bPad * 2) / cols;
  const slabPalette = [
    [214, 204, 184], [198, 188, 168], [224, 215, 196], [184, 175, 158],
    [206, 195, 174], [190, 182, 166], [218, 208, 190], [176, 168, 152],
  ];
  for (let r = 0; r < rows; r++) {
    const ox = (r % 2) * (cw * 0.5);
    const y = bPad + r * rh;
    for (let c = -1; c <= cols; c++) {
      const x = bPad + c * cw + ox;
      const x0 = Math.max(bPad + 3, x + 4), x1 = Math.min(S - bPad - 3, x + cw - 4);
      if (x1 - x0 < 10) continue;
      const [sr, sg, sb] = slabPalette[Math.floor(R() * slabPalette.length)];
      const jit = Math.floor((R() - 0.5) * 14);
      gD.fillStyle = `rgb(${Math.min(242, sr + jit)},${Math.min(236, sg + jit)},${Math.min(224, sb + jit)})`;
      gD.fillRect(x0, y + 4, x1 - x0, rh - 8);
      // Sunlit upper-left beveled edge + lower-right recessed joint shadow on every flagstone
      gD.fillStyle = 'rgba(255,250,238,0.28)'; gD.fillRect(x0, y + 4, x1 - x0, 4);
      gD.fillStyle = 'rgba(38,34,28,0.34)';    gD.fillRect(x0, y + rh - 8, x1 - x0, 4);
      // Subtle mineral grain & foot-traffic polish
      for (let k = 0; k < 10; k++) {
        gD.fillStyle = R() < 0.55 ? 'rgba(54,48,40,0.12)' : 'rgba(248,242,226,0.10)';
        gD.fillRect(x0 + 4 + R() * Math.max(2, (x1 - x0) - 10), y + 8 + R() * (rh - 16), 4 + R() * 14, 3 + R() * 8);
      }
      gN.fillStyle = 'rgb(128,200,224)'; gN.fillRect(x0, y + 4, x1 - x0, 5);
      gN.fillStyle = 'rgb(128,56,224)';  gN.fillRect(x0, y + rh - 9, x1 - x0, 5);
      gN.fillStyle = 'rgb(56,128,224)';  gN.fillRect(x0, y + 4, 5, rh - 8);
      gN.fillStyle = 'rgb(200,128,224)'; gN.fillRect(x1 - 5, y + 4, 5, rh - 8);
    }
  }
  // Crisp carved stone border groove & recessed rainwater drainage frame
  gD.strokeStyle = '#38322a'; gD.lineWidth = 8; gD.strokeRect(bPad, bPad, S - bPad * 2, S - bPad * 2);
  gD.strokeStyle = '#6c6456'; gD.lineWidth = 6; gD.strokeRect(184, 184, S - 368, S - 368);
  // Natural rainwater weathering blooms
  for (let i = 0; i < 42; i++) {
    const mx = R() * S, my = R() * S, mr = 24 + R() * 72;
    const gr = gD.createRadialGradient(mx, my, 4, mx, my, mr);
    gr.addColorStop(0, `rgba(48,44,36,${(0.10 + R() * 0.14).toFixed(2)})`);
    gr.addColorStop(1, 'rgba(48,44,36,0)');
    gD.fillStyle = gr; gD.beginPath(); gD.arc(mx, my, mr, 0, Math.PI * 2); gD.fill();
  }
  const wrap = (canvas, srgb) => {
    const t = new THREE.CanvasTexture(canvas);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    return t;
  };
  return { map: wrap(cD, true), normalMap: wrap(cN, false) };
}

/**
 * High-res (512×512) Weathered Burnished 1940s Parisian Antique Gold Leaf PBR for the Ribbed Dôme des Invalides!
 *   - Duller, aged burnished gold leaf (#b8933c) with bronze-patina vertical rib channels, subtle panel oxidation & normal relief.
 */
function makeAntiqueGoldPBR() {
  if (!HAS_DOM) return {};
  const S = 512;
  const cD = document.createElement('canvas'); cD.width = cD.height = S;
  const gD = cD.getContext('2d');
  const cN = document.createElement('canvas'); cN.width = cN.height = S;
  const gN = cN.getContext('2d');
  const cR = document.createElement('canvas'); cR.width = cR.height = S;
  const gR = cR.getContext('2d');
  const R = makeRng(19441706);

  gD.fillStyle = '#b48f3e'; gD.fillRect(0, 0, S, S);
  gN.fillStyle = 'rgb(128,128,255)'; gN.fillRect(0, 0, S, S);
  gR.fillStyle = 'rgb(138,138,138)'; gR.fillRect(0, 0, S, S);

  const panels = 8, pw = S / panels;
  for (let i = 0; i < panels; i++) {
    const x = i * pw;
    const tone = (R() - 0.5) * 0.24;
    gD.fillStyle = tone >= 0 ? `rgba(232,196,104,${tone.toFixed(3)})` : `rgba(68,52,20,${(-tone).toFixed(3)})`;
    gD.fillRect(x, 0, pw, S);
    // Vertical gilded rib shadow seam & highlight
    gD.fillStyle = 'rgba(54,40,14,0.46)'; gD.fillRect(x, 0, 5, S);
    gD.fillStyle = 'rgba(240,210,126,0.30)'; gD.fillRect(x + 5, 0, 4, S);
    gN.fillStyle = 'rgb(52,128,224)'; gN.fillRect(x, 0, 4, S);
    gN.fillStyle = 'rgb(204,128,224)'; gN.fillRect(x + 4, 0, 4, S);
    const rv = Math.round(112 + R() * 78);
    gR.fillStyle = `rgb(${rv},${rv},${rv})`; gR.fillRect(x, 0, pw, S);
  }
  // Horizontal sheet-lap seams & weathered bronze/soot patina blooms
  for (let y = 64; y < S; y += 64) {
    gD.fillStyle = 'rgba(58,44,18,0.34)'; gD.fillRect(0, y, S, 3);
    gN.fillStyle = 'rgb(128,68,232)'; gN.fillRect(0, y, S, 3);
  }
  for (let i = 0; i < 60; i++) {
    const mx = R() * S, my = R() * S, mr = 14 + R() * 44;
    const gr = gD.createRadialGradient(mx, my, 2, mx, my, mr);
    gr.addColorStop(0, R() < 0.65 ? `rgba(66,54,28,${(0.14 + R() * 0.16).toFixed(2)})` : `rgba(218,188,108,${(0.10 + R() * 0.12).toFixed(2)})`);
    gr.addColorStop(1, 'rgba(66,54,28,0)');
    gD.fillStyle = gr; gD.beginPath(); gD.arc(mx, my, mr, 0, Math.PI * 2); gD.fill();
  }
  const wrap = (canvas, srgb) => {
    const t = new THREE.CanvasTexture(canvas);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    return t;
  };
  return { map: wrap(cD, true), normalMap: wrap(cN, false), roughnessMap: wrap(cR, false) };
}

/**
 * High-res (1024×1024) Cool Weathered Parisian Grey Granite Ashlar for ALL Seine Quay Walls, Coping & Parapets (ZERO sandy tan!).
 */
function makeQuayGranitePBR() {
  if (!HAS_DOM) return {};
  const S = 1024;
  const cD = document.createElement('canvas'); cD.width = cD.height = S;
  const gD = cD.getContext('2d');
  const cN = document.createElement('canvas'); cN.width = cN.height = S;
  const gN = cN.getContext('2d');
  const R = makeRng(194491);

  // Dark cool slate-grey recessed granite mortar
  gD.fillStyle = '#383b3c'; gD.fillRect(0, 0, S, S);
  gN.fillStyle = 'rgb(128,128,255)'; gN.fillRect(0, 0, S, S);

  const rows = 12, cols = 8;
  const rh = S / rows, cw = S / cols;
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * (cw * 0.5);
    const y = r * rh;
    for (let c = -1; c <= cols; c++) {
      const x = c * cw + off;
      const w = cw - 6, h = rh - 6;
      // Cool weathered Parisian granite grey (ZERO warm sand/tan!)
      const v = 108 + Math.floor(R() * 34);
      const cr = v - 2, cg = v + 1, cb = v + 4;
      gD.fillStyle = `rgb(${cr},${cg},${cb})`;
      gD.fillRect(x + 3, y + 3, w, h);
      // Granite crystal speckles
      for (let k = 0; k < 24; k++) {
        gD.fillStyle = R() < 0.55 ? 'rgba(26,30,32,0.16)' : 'rgba(218,224,226,0.12)';
        gD.fillRect(x + 6 + R() * (w - 12), y + 6 + R() * (h - 12), 3 + R() * 10, 2 + R() * 7);
      }
      gN.fillStyle = 'rgb(128,184,234)'; gN.fillRect(x + 3, y + 3, w, 4);
      gN.fillStyle = 'rgb(128,72,234)';  gN.fillRect(x + 3, y + h - 1, w, 4);
      gN.fillStyle = 'rgb(74,128,234)';  gN.fillRect(x + 3, y + 3, 4, h);
      gN.fillStyle = 'rgb(182,128,234)'; gN.fillRect(x + w - 1, y + 3, 4, h);
    }
  }
  // Subtle damp river moss & vertical rainwater streaking + soft gradual waterline dampness at base (ZERO painted dark band!)
  for (let i = 0; i < 40; i++) {
    const mx = R() * S, my = R() * S, mr = 24 + R() * 74;
    const gr = gD.createRadialGradient(mx, my, 4, mx, my, mr);
    gr.addColorStop(0, R() < 0.7 ? 'rgba(28,34,36,0.20)' : 'rgba(56,66,54,0.14)');
    gr.addColorStop(1, 'rgba(28,34,36,0)');
    gD.fillStyle = gr; gD.beginPath(); gD.arc(mx, my, mr, 0, Math.PI * 2); gD.fill();
  }
  const wg = gD.createLinearGradient(0, S * 0.72, 0, S);
  wg.addColorStop(0.0, 'rgba(28,34,38,0.0)');
  wg.addColorStop(1.0, 'rgba(28,34,38,0.22)');
  gD.fillStyle = wg; gD.fillRect(0, S * 0.72, S, S * 0.28);
  const wrap = (canvas, srgb) => {
    const t = new THREE.CanvasTexture(canvas);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    return t;
  };
  return { map: wrap(cD, true), normalMap: wrap(cN, false) };
}

/**
 * High-res (1024×1024) PBR Authentic French Angers Slate Shingle Roof ("Ardoises d'Angers"):
 *   - 20 overlapping horizontal courses × 16 staggered individual slate shingles
 *   - Per-slate blue-black / charcoal / subtle mineral-grey variation, chipped lower edges,
 *     crisp course-lap drop shadows & stepped normal bevels, and 1940s rainwater/coal-soot weathering.
 */
function makeSlateRoofPBR(seed = 1) {
  if (!HAS_DOM) return {};
  const S = 1024;
  const cD = document.createElement('canvas'); cD.width = cD.height = S;
  const gD = cD.getContext('2d');
  const cN = document.createElement('canvas'); cN.width = cN.height = S;
  const gN = cN.getContext('2d');
  const cR = document.createElement('canvas'); cR.width = cR.height = S;
  const gR = cR.getContext('2d');
  const R = makeRng(seed * 7331 + 1940);

  gD.fillStyle = '#1d242e'; gD.fillRect(0, 0, S, S);
  gN.fillStyle = 'rgb(128,128,255)'; gN.fillRect(0, 0, S, S);
  gR.fillStyle = 'rgb(188,188,188)'; gR.fillRect(0, 0, S, S);

  // Authentic coursed French Angers slate shingles ("Ardoises d'Angers") — mipmap-proof bold courses readable even on distant roofs in Wide Vista!
  const nRows = 10;
  const nCols = 10;
  const rh = S / nRows;
  const cw = S / nCols;
  for (let r = 0; r < nRows; r++) {
    const y = Math.round(r * rh);
    const h = Math.round((r + 1) * rh) - y;
    const rowOff = (r % 2) * Math.round(cw * 0.5);
    const rowShift = (r % 2 === 0 ? 7 : -7);
    for (let c = -1; c <= nCols; c++) {
      const x = Math.round(c * cw - rowOff);
      const w = Math.round(cw) - 3;
      const base = 52 + rowShift + Math.floor(R() * 28);
      const blue = 12 + Math.floor(R() * 12);
      const red = Math.floor((R() - 0.5) * 8);
      const sr = Math.max(32, Math.min(104, base + red));
      const sg = Math.max(38, Math.min(112, base + 6));
      const sb = Math.max(48, Math.min(130, base + blue));
      const sgGrad = gD.createLinearGradient(x, y, x, y + h);
      sgGrad.addColorStop(0.0, `rgb(${Math.max(16, sr - 18)},${Math.max(20, sg - 18)},${Math.max(28, sb - 16)})`);
      sgGrad.addColorStop(0.32, `rgb(${sr},${sg},${sb})`);
      sgGrad.addColorStop(0.86, `rgb(${Math.min(156, sr + 20)},${Math.min(164, sg + 20)},${Math.min(182, sb + 22)})`);
      sgGrad.addColorStop(1.0, `rgb(${Math.max(10, sr - 26)},${Math.max(14, sg - 26)},${Math.max(20, sb - 24)})`);
      gD.fillStyle = sgGrad;
      gD.fillRect(x + 2, y + 1, w, h - 2);

      // Bold mipmap-proof horizontal course-lap shadow & cleaved lower slate lip highlight
      gD.fillStyle = 'rgba(6,9,14,0.82)';
      gD.fillRect(x, y + h - 7, Math.round(cw), 7);
      gD.fillStyle = 'rgba(8,11,18,0.68)';
      gD.fillRect(x, y, 4, h);
      gD.fillStyle = 'rgba(208,220,238,0.44)';
      gD.fillRect(x + 3, y + h - 10, w - 3, 3.0);

      // Crisp stepped horizontal course overlap normal bevels & slate edge bevels
      gN.fillStyle = 'rgb(128,134,254)'; gN.fillRect(x + 3, y + 1, w - 3, h - 8);
      gN.fillStyle = 'rgb(128,46,222)';  gN.fillRect(x + 1, y + h - 7, w, 7);
      gN.fillStyle = 'rgb(84,128,236)';  gN.fillRect(x + 1, y + 1, 3, h - 2);
      gN.fillStyle = 'rgb(172,128,236)'; gN.fillRect(x + w - 2, y + 1, 3, h - 2);

      const rv = Math.round(162 + R() * 44);
      gR.fillStyle = `rgb(${rv},${rv},${rv})`;
      gR.fillRect(x + 1, y + 1, w, h - 2);
    }
  }

  // Gentle toroidal rainwater soot & pale mineral weathering (keeps slate courses crisp and unmistakable!)
  for (let i = 0; i < 45; i++) {
    const mx = R() * S, my = R() * S, mr = 32 + R() * 88;
    const pick = R();
    for (const ox of [-S, 0, S]) {
      for (const oy of [-S, 0, S]) {
        if (mx + ox + mr < 0 || mx + ox - mr > S || my + oy + mr < 0 || my + oy - mr > S) continue;
        const gr = gD.createRadialGradient(mx + ox, my + oy, 4, mx + ox, my + oy, mr);
        gr.addColorStop(0, pick < 0.55 ? `rgba(16,20,26,${(0.09 + R() * 0.08).toFixed(3)})` : `rgba(130,142,156,${(0.06 + R() * 0.06).toFixed(3)})`);
        gr.addColorStop(1, 'rgba(16,20,26,0)');
        gD.fillStyle = gr;
        gD.beginPath(); gD.arc(mx + ox, my + oy, mr, 0, Math.PI * 2); gD.fill();
      }
    }
  }

  const wrap = (canvas, srgb) => {
    const t = new THREE.CanvasTexture(canvas);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    return t;
  };
  return {
    map: wrap(cD, true),
    normalMap: wrap(cN, false),
    roughnessMap: wrap(cR, false),
  };
}

/**
 * High-res (1024×1024) PBR Aged French Clay Roof Tiles ("Tuiles Plates / Mécaniques Vieillies"):
 *   - 20 courses × 22 fluted interlocking clay tiles with rich pre-Malraux weathered terracotta /
 *     ochre / burnt-umber / soot-darkened per-tile variation, crisp fluted normal channels & overlap shadows.
 */
function makeClayTileRoofPBR(seed = 1) {
  if (!HAS_DOM) return {};
  const S = 1024;
  const cD = document.createElement('canvas'); cD.width = cD.height = S;
  const gD = cD.getContext('2d');
  const cN = document.createElement('canvas'); cN.width = cN.height = S;
  const gN = cN.getContext('2d');
  const cR = document.createElement('canvas'); cR.width = cR.height = S;
  const gR = cR.getContext('2d');
  const R = makeRng(seed * 8293 + 1944);

  gD.fillStyle = '#5c3322'; gD.fillRect(0, 0, S, S);
  gN.fillStyle = 'rgb(128,128,255)'; gN.fillRect(0, 0, S, S);
  gR.fillStyle = 'rgb(212,212,212)'; gR.fillRect(0, 0, S, S);

  const rows = 20, cols = 22;
  const rh = S / rows, cw = S / cols;
  for (let r = 0; r < rows; r++) {
    const y = r * rh;
    for (let c = 0; c < cols; c++) {
      const x = c * cw;
      // Rich varied aged Parisian terracotta palette (ochre-clay, weathered red, burnt umber, soot-aged)
      const pick = R();
      let cr, cg, cb;
      if (pick < 0.28) {        // dark soot-aged Parisian tile
        cr = 78 + Math.floor(R() * 22); cg = 54 + Math.floor(R() * 16); cb = 44 + Math.floor(R() * 14);
      } else if (pick < 0.62) { // weathered dusty brown-terracotta tile
        cr = 108 + Math.floor(R() * 24); cg = 68 + Math.floor(R() * 18); cb = 54 + Math.floor(R() * 14);
      } else if (pick < 0.84) { // aged moss-umber tile
        cr = 118 + Math.floor(R() * 20); cg = 80 + Math.floor(R() * 18); cb = 62 + Math.floor(R() * 14);
      } else {                  // muted slate-clay tile
        cr = 98 + Math.floor(R() * 20); cg = 72 + Math.floor(R() * 16); cb = 62 + Math.floor(R() * 14);
      }

      // Fluted half-round tile shading across width (crown highlight -> trough shadow)
      const tg = gD.createLinearGradient(x, 0, x + cw, 0);
      tg.addColorStop(0.0, `rgb(${Math.max(25, cr - 38)},${Math.max(18, cg - 26)},${Math.max(14, cb - 20)})`);
      tg.addColorStop(0.28, `rgb(${Math.min(220, cr + 14)},${Math.min(180, cg + 10)},${Math.min(150, cb + 8)})`);
      tg.addColorStop(0.62, `rgb(${cr},${cg},${cb})`);
      tg.addColorStop(1.0, `rgb(${Math.max(25, cr - 44)},${Math.max(18, cg - 30)},${Math.max(14, cb - 24)})`);
      gD.fillStyle = tg;
      gD.fillRect(x, y, cw, rh);

      // Strong horizontal overlapping tile lip shadow at bottom of each course
      gD.fillStyle = 'rgba(20,12,8,0.56)';
      gD.fillRect(x, y + rh - 5, cw, 5);
      // Vertical flute trough shadow line
      gD.fillStyle = 'rgba(18,10,8,0.44)';
      gD.fillRect(x + cw - 3, y, 3, rh);

      // Deep fluted normal channels (left crown slope, center ridge, right trough slope, bottom lip step)
      gN.fillStyle = 'rgb(64,128,232)';  gN.fillRect(x + 1, y + 1, Math.floor(cw * 0.32), rh - 6);
      gN.fillStyle = 'rgb(128,128,255)'; gN.fillRect(x + Math.floor(cw * 0.32), y + 1, Math.floor(cw * 0.30), rh - 6);
      gN.fillStyle = 'rgb(194,128,232)'; gN.fillRect(x + Math.floor(cw * 0.62), y + 1, Math.ceil(cw * 0.38), rh - 6);
      gN.fillStyle = 'rgb(128,46,218)';  gN.fillRect(x, y + rh - 5, cw, 5);

      const rv = Math.round(188 + R() * 52);
      gR.fillStyle = `rgb(${rv},${rv},${rv})`;
      gR.fillRect(x, y, cw, rh);
    }
  }

  // Coal-smoke grime & damp rainwater streaking across the aged clay roof
  for (let i = 0; i < 55; i++) {
    const mx = R() * S, my = R() * S, mr = 16 + R() * 54;
    const gr = gD.createRadialGradient(mx, my, 2, mx, my, mr);
    gr.addColorStop(0, `rgba(26,20,16,${(0.14 + R() * 0.16).toFixed(2)})`);
    gr.addColorStop(1, 'rgba(26,20,16,0)');
    gD.fillStyle = gr;
    gD.beginPath(); gD.arc(mx, my, mr, 0, Math.PI * 2); gD.fill();
  }

  const wrap = (canvas, srgb) => {
    const t = new THREE.CanvasTexture(canvas);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    return t;
  };
  return {
    map: wrap(cD, true),
    normalMap: wrap(cN, false),
    roughnessMap: wrap(cR, false),
  };
}

/**
 * High-res (512×512) weathered dark lead/zinc flashing PBR for ridges, hips, valleys, gutters & membrons.
 */
function makeRoofFlashingPBR() {
  if (!HAS_DOM) return {};
  const S = 512;
  const cD = document.createElement('canvas'); cD.width = cD.height = S;
  const gD = cD.getContext('2d');
  const cN = document.createElement('canvas'); cN.width = cN.height = S;
  const gN = cN.getContext('2d');
  const R = makeRng(194477);
  gD.fillStyle = '#424c56'; gD.fillRect(0, 0, S, S);
  gN.fillStyle = 'rgb(128,128,255)'; gN.fillRect(0, 0, S, S);
  for (let i = 0; i < 8; i++) {
    const y = i * 64;
    gD.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.04)' : 'rgba(10,14,20,0.06)';
    gD.fillRect(0, y, S, 64);
    gD.fillStyle = 'rgba(10,14,18,0.45)'; gD.fillRect(0, y, S, 3);
    gN.fillStyle = 'rgb(128,68,236)'; gN.fillRect(0, y, S, 3);
  }
  for (let i = 0; i < 45; i++) {
    const gr = gD.createRadialGradient(R() * S, R() * S, 2, R() * S, R() * S, 18 + R() * 44);
    gr.addColorStop(0, `rgba(18,22,26,${(0.10 + R() * 0.14).toFixed(2)})`);
    gr.addColorStop(1, 'rgba(18,22,26,0)');
    gD.fillStyle = gr;
    gD.fillRect(0, 0, S, S);
  }
  const wrap = (canvas, srgb) => {
    const t = new THREE.CanvasTexture(canvas);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    return t;
  };
  return { map: wrap(cD, true), normalMap: wrap(cN, false) };
}

/**
 * High-res (1024×1024) PBR Authentic 1944 Parisian Poured-Bitumen Sidewalk ("Trottoir en Asphalte Coulé de Paris"):
 *   - Fine matte charcoal-slate mineral bitumen mastic with embedded porphyry/quartz grit speckle, subtle screeded joint seams,
 *     worn lighter pedestrian travel sheen, rainwater gutter darkening & subtle coal-smoke/damp weathering (NOT modern patio tiles!).
 */
function makeSidewalkPavePBR() {
  if (!HAS_DOM) return {};
  const S = 1024;
  const cD = document.createElement('canvas'); cD.width = cD.height = S;
  const gD = cD.getContext('2d');
  const cN = document.createElement('canvas'); cN.width = cN.height = S;
  const gN = cN.getContext('2d');
  const cR = document.createElement('canvas'); cR.width = cR.height = S;
  const gR = cR.getContext('2d');
  const R = makeRng(194461);

  // Authentic weathered 1944 Paris poured-asphalt sidewalk tone (warm weathered charcoal-slate, clearly distinct from pale granite curbstones!)
  gD.fillStyle = '#5f5c56'; gD.fillRect(0, 0, S, S);
  gN.fillStyle = 'rgb(128,128,255)'; gN.fillRect(0, 0, S, S);
  gR.fillStyle = 'rgb(218,218,218)'; gR.fillRect(0, 0, S, S);

  // Subtle screeded mastic pour-strip joints (real Parisian asphalt sidewalks are laid in wide hand-troweled bands with hairline cold joints!)
  for (let i = 0; i < 4; i++) {
    const x = i * 256;
    const tone = 92 + Math.floor(R() * 14);
    gD.fillStyle = `rgb(${tone + 2},${tone},${tone - 4})`;
    gD.fillRect(x, 0, 256, S);
    gD.fillStyle = 'rgba(26,24,22,0.34)';
    gD.fillRect(x, 0, 3, S);
    gN.fillStyle = 'rgb(96,128,244)'; gN.fillRect(x, 0, 3, S);
    // Occasional wartime tar-patched utility trench cut across the sidewalk
    if (R() < 0.45) {
      const py = 120 + R() * 680, ph = 80 + R() * 150;
      gD.fillStyle = 'rgba(34,33,31,0.30)';
      gD.fillRect(x + 8, py, 240, ph);
      gR.fillStyle = 'rgb(168,168,168)';
      gR.fillRect(x + 8, py, 240, ph);
    }
  }
  // Fine embedded porphyry/quartz aggregate mineral grain (characteristic sparkly matte grit of Paris asphalte coulé!)
  for (let i = 0; i < 18000; i++) {
    const x = R() * S, y = R() * S, sz = 1.2 + R() * 2.6;
    const v = R();
    gD.fillStyle = v < 0.45 ? 'rgba(28,26,24,0.22)' : v < 0.85 ? 'rgba(176,172,162,0.18)' : 'rgba(218,212,198,0.16)';
    gD.fillRect(x, y, sz, sz);
    if (i % 3 === 0) {
      gN.fillStyle = v < 0.5 ? 'rgb(112,118,246)' : 'rgb(144,138,246)';
      gN.fillRect(x, y, sz + 1, sz + 1);
    }
  }
  // Subtle hairline age cracks & worn pale pedestrian foot-traffic drift + rainwater damp spots
  for (let i = 0; i < 14; i++) {
    gD.strokeStyle = 'rgba(24,22,20,0.40)';
    gD.lineWidth = 1.8;
    let cx = R() * S, cy = R() * S;
    gD.beginPath(); gD.moveTo(cx, cy);
    for (let s = 0; s < 5; s++) { cx += (R() - 0.5) * 65; cy += (R() - 0.5) * 65; gD.lineTo(cx, cy); }
    gD.stroke();
  }
  for (let i = 0; i < 55; i++) {
    const mx = R() * S, my = R() * S, mr = 28 + R() * 96;
    const gr = gD.createRadialGradient(mx, my, 4, mx, my, mr);
    gr.addColorStop(0, R() < 0.55 ? `rgba(34,32,29,${(0.12 + R() * 0.14).toFixed(2)})` : `rgba(148,144,134,${(0.10 + R() * 0.12).toFixed(2)})`);
    gr.addColorStop(1, 'rgba(42,38,34,0)');
    gD.fillStyle = gr;
    gD.beginPath(); gD.arc(mx, my, mr, 0, Math.PI * 2); gD.fill();
  }
  const wrap = (canvas, srgb) => {
    const t = new THREE.CanvasTexture(canvas);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    return t;
  };
  return { map: wrap(cD, true), normalMap: wrap(cN, false), roughnessMap: wrap(cR, false) };
}

/**
 * High-res (1024×1024) PBR Authentic 1944 Parisian Crushed Limestone Park Gravel ("Sable Stabilisé / Gravier de Paris")
 * for Champ de Mars, Esplanade des Invalides, Tuileries & park walks — fine pebble grain, swept tracks & damp tree-drip wear (ZERO flat sterile untextured white/grey!).
 */
function makeParisStabiliseGravelPBR() {
  if (!HAS_DOM) return {};
  const S = 1024;
  const cD = document.createElement('canvas'); cD.width = cD.height = S;
  const gD = cD.getContext('2d');
  const cN = document.createElement('canvas'); cN.width = cN.height = S;
  const gN = cN.getContext('2d');
  const R = makeRng(194463);

  // Authentic Parisian crushed-limestone stabilisé (cool pale warm-grey limestone sand — contrasts cleanly against grey cobbles & olive-green lawns!)
  gD.fillStyle = '#aba597'; gD.fillRect(0, 0, S, S);
  gN.fillStyle = 'rgb(128,128,255)'; gN.fillRect(0, 0, S, S);

  // Broad organic footpath wear, damp rain runoff & compacted earth mottling
  for (let i = 0; i < 95; i++) {
    const mx = R() * S, my = R() * S, mr = 24 + R() * 88;
    const gr = gD.createRadialGradient(mx, my, 3, mx, my, mr);
    const v = R();
    gr.addColorStop(0, v < 0.45 ? `rgba(128,120,104,${(0.14 + R() * 0.14).toFixed(2)})` : v < 0.8 ? `rgba(194,188,172,${(0.16 + R() * 0.12).toFixed(2)})` : `rgba(88,84,74,${(0.14 + R() * 0.12).toFixed(2)})`);
    gr.addColorStop(1, 'rgba(146,140,126,0)');
    gD.fillStyle = gr; gD.beginPath(); gD.arc(mx, my, mr, 0, Math.PI * 2); gD.fill();
  }
  // Fine crushed Seine-gravel & limestone grit pebbles with micro normal bump!
  for (let i = 0; i < 24000; i++) {
    const x = R() * S, y = R() * S, sz = 1.5 + R() * 3.2;
    const v = R();
    gD.fillStyle = v < 0.35 ? 'rgba(80,76,66,0.34)' : v < 0.72 ? 'rgba(212,206,190,0.34)' : 'rgba(148,140,122,0.28)';
    gD.fillRect(x, y, sz, sz);
    if (i % 2 === 0) {
      gN.fillStyle = v < 0.5 ? 'rgb(104,114,242)' : 'rgb(152,142,242)';
      gN.fillRect(x, y, sz, sz);
    }
  }
  const wrap = (canvas, srgb) => {
    const t = new THREE.CanvasTexture(canvas);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(3, 3);
    t.anisotropy = 8;
    return t;
  };
  return { map: wrap(cD, true), normalMap: wrap(cN, false) };
}

/** High-res (512×512) segmented chiseled French granite curb stone blocks ("Bordures en Granit"). */
function makeGraniteCurbPBR() {
  if (!HAS_DOM) return {};
  const S = 512;
  const cD = document.createElement('canvas'); cD.width = cD.height = S;
  const gD = cD.getContext('2d');
  const cN = document.createElement('canvas'); cN.width = cN.height = S;
  const gN = cN.getContext('2d');
  const R = makeRng(194462);

  gD.fillStyle = '#aba396'; gD.fillRect(0, 0, S, S);
  gN.fillStyle = 'rgb(128,128,255)'; gN.fillRect(0, 0, S, S);
  const segs = 8, sw = S / segs;
  for (let i = 0; i < segs; i++) {
    const x = i * sw;
    const v = 160 + Math.floor(R() * 28);
    gD.fillStyle = `rgb(${v},${v - 4},${v - 11})`;
    gD.fillRect(x + 3, 0, sw - 6, S);
    // Dark vertical curb-stone mortar seam
    gD.fillStyle = 'rgba(28,26,22,0.72)';
    gD.fillRect(x, 0, 4, S);
    gN.fillStyle = 'rgb(62,128,236)'; gN.fillRect(x, 0, 3, S);
    gN.fillStyle = 'rgb(194,128,236)'; gN.fillRect(x + 3, 0, 3, S);
    // Chiseled granite speckles
    for (let k = 0; k < 28; k++) {
      gD.fillStyle = R() < 0.5 ? 'rgba(30,28,24,0.14)' : 'rgba(255,250,240,0.12)';
      gD.fillRect(x + 4 + R() * (sw - 8), R() * S, 2 + R() * 6, 2 + R() * 8);
    }
  }
  // Darker gutter-splash patina along lower curb face
  const gg = gD.createLinearGradient(0, 0, 0, S);
  gg.addColorStop(0.0, 'rgba(240,234,220,0.10)');
  gg.addColorStop(0.65, 'rgba(30,28,24,0.0)');
  gg.addColorStop(1.0, 'rgba(20,18,16,0.42)');
  gD.fillStyle = gg; gD.fillRect(0, 0, S, S);
  const wrap = (canvas, srgb) => {
    const t = new THREE.CanvasTexture(canvas);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    return t;
  };
  return { map: wrap(cD, true), normalMap: wrap(cN, false) };
}

/** High-res (512×512) 1940s Parisian architectural window glass — pure reflective daylight sky & interior depth (ZERO misaligned repeating painted muntins; slender 3D casement frames are modeled in geometry!). */
/**
 * Authentic 1940s Parisian painted-wood shopfront devanture PBR ("Devanture en Bois Mouluré"):
 *   - Vertical fluted pilasters, recessed raised-molding wainscoting panels, gilt/cream pinstripe trim & subtle satin brush grain
 *   - Replaces American horizontal clapboard weatherboard on Paris shopfronts!
 */
function makeParisShopfrontWoodPBR(baseHex, trimHex, seed = 1) {
  if (!HAS_DOM) return {};
  const S = 512;
  const cD = document.createElement('canvas'); cD.width = cD.height = S;
  const cN = document.createElement('canvas'); cN.width = cN.height = S;
  const gD = cD.getContext('2d'), gN = cN.getContext('2d');
  const R = makeRng(seed * 5413 + 1940);
  gD.fillStyle = baseHex; gD.fillRect(0, 0, S, S);
  gN.fillStyle = 'rgb(128,128,255)'; gN.fillRect(0, 0, S, S);

  // Fine vertical painted wood brush grain
  for (let i = 0; i < 650; i++) {
    const x = R() * S, y = R() * S, h = 18 + R() * 90;
    gD.fillStyle = R() < 0.5 ? 'rgba(255,255,255,0.032)' : 'rgba(0,0,0,0.045)';
    gD.fillRect(x, y, 1.5, h);
  }

  // 2 recessed Parisian molded cabinet panels per tile flanked by vertical fluted pilasters
  const pilW = 42;
  for (let p = 0; p < 2; p++) {
    const px = p * 256;
    // Vertical fluted pilaster strip
    gD.fillStyle = 'rgba(0,0,0,0.16)'; gD.fillRect(px, 0, 5, S);
    gD.fillStyle = 'rgba(255,255,255,0.10)'; gD.fillRect(px + 5, 0, 6, S);
    for (let fl = 0; fl < 3; fl++) {
      const fx = px + 13 + fl * 9;
      gD.fillStyle = 'rgba(0,0,0,0.22)'; gD.fillRect(fx, 14, 4, S - 28);
      gD.fillStyle = 'rgba(255,255,255,0.12)'; gD.fillRect(fx + 4, 14, 2, S - 28);
      gN.fillStyle = 'rgb(84,128,242)'; gN.fillRect(fx, 14, 3, S - 28);
      gN.fillStyle = 'rgb(174,128,242)'; gN.fillRect(fx + 3, 14, 3, S - 28);
    }
    gD.fillStyle = 'rgba(0,0,0,0.20)'; gD.fillRect(px + pilW - 3, 0, 3, S);
    gN.fillStyle = 'rgb(180,128,240)'; gN.fillRect(px, 0, 5, S);
    gN.fillStyle = 'rgb(78,128,240)'; gN.fillRect(px + pilW - 4, 0, 4, S);

    // Classic two-tier Parisian molded boiserie wainscoting (upper tall double-beveled cabinet panel + carved center frame + dado rail + lower kick-panel!)
    const rx = px + pilW + 14, rw = 256 - pilW - 28;
    for (const [ry, rh] of [[20, 294], [336, 152]]) {
      gD.fillStyle = 'rgba(0,0,0,0.42)'; gD.fillRect(rx, ry, rw, 8); gD.fillRect(rx, ry, 8, rh);
      gD.fillStyle = 'rgba(255,250,236,0.28)'; gD.fillRect(rx, ry + rh - 7, rw, 7); gD.fillRect(rx + rw - 7, ry, 7, rh);
      gD.fillStyle = 'rgba(255,252,240,0.11)'; gD.fillRect(rx + 16, ry + 16, rw - 32, rh - 32);
      gD.strokeStyle = trimHex; gD.globalAlpha = 0.86; gD.lineWidth = 4;
      gD.strokeRect(rx + 14, ry + 14, rw - 28, rh - 28);
      if (rh > 200) {
        // Rich vertical painted-wood plank grain, subtle vertical light gradation & carved central Parisian wainscoting frame breaking up flat green field!
        const pg = gD.createLinearGradient(rx + 28, ry + 28, rx + 28, ry + rh - 28);
        pg.addColorStop(0.0, 'rgba(255,250,236,0.14)');
        pg.addColorStop(0.48, 'rgba(255,250,236,0.03)');
        pg.addColorStop(1.0, 'rgba(0,0,0,0.20)');
        gD.fillStyle = pg; gD.fillRect(rx + 28, ry + 28, rw - 56, rh - 56);
        // Subtle recessed vertical tongue-and-groove wainscoting plank seams inside upper field
        for (let sx = rx + 52; sx < rx + rw - 42; sx += 26) {
          gD.fillStyle = 'rgba(0,0,0,0.24)'; gD.fillRect(sx, ry + 32, 2, rh - 64);
          gD.fillStyle = 'rgba(255,250,236,0.14)'; gD.fillRect(sx + 2, ry + 32, 2, rh - 64);
          gN.fillStyle = 'rgb(88,128,240)'; gN.fillRect(sx, ry + 32, 2, rh - 64);
          gN.fillStyle = 'rgb(168,128,240)'; gN.fillRect(sx + 2, ry + 32, 2, rh - 64);
        }
        // Inner carved double-molding Parisian cabinet frame + central diamond wainscoting boss!
        gD.strokeStyle = 'rgba(0,0,0,0.40)'; gD.globalAlpha = 1.0; gD.lineWidth = 5;
        gD.strokeRect(rx + 28, ry + 28, rw - 56, rh - 56);
        gD.strokeStyle = 'rgba(255,250,236,0.30)'; gD.lineWidth = 3;
        gD.strokeRect(rx + 33, ry + 33, rw - 66, rh - 66);
        const mx = rx + rw * 0.5, my = ry + rh * 0.5;
        gD.strokeStyle = trimHex; gD.globalAlpha = 0.62; gD.lineWidth = 2.5;
        gD.beginPath(); gD.moveTo(mx, my - 42); gD.lineTo(mx + 28, my); gD.lineTo(mx, my + 42); gD.lineTo(mx - 28, my); gD.closePath(); gD.stroke();
        gN.strokeStyle = 'rgb(168,168,236)'; gN.lineWidth = 5;
        gN.strokeRect(rx + 28, ry + 28, rw - 56, rh - 56);
      }
      gD.globalAlpha = 1.0;
      gN.fillStyle = 'rgb(128,62,232)'; gN.fillRect(rx, ry, rw, 8);
      gN.fillStyle = 'rgb(128,194,232)'; gN.fillRect(rx, ry + rh - 8, rw, 8);
      gN.fillStyle = 'rgb(62,128,232)'; gN.fillRect(rx, ry, 8, rh);
      gN.fillStyle = 'rgb(194,128,232)'; gN.fillRect(rx + rw - 8, ry, 8, rh);
    }
    // Crisp projecting horizontal chair/dado rail separating upper & lower boiserie panels
    gD.fillStyle = 'rgba(255,250,236,0.22)'; gD.fillRect(rx - 6, 318, rw + 12, 6);
    gD.fillStyle = 'rgba(0,0,0,0.38)'; gD.fillRect(rx - 6, 324, rw + 12, 7);
    gN.fillStyle = 'rgb(128,188,234)'; gN.fillRect(rx - 6, 318, rw + 12, 6);
    gN.fillStyle = 'rgb(128,68,234)'; gN.fillRect(rx - 6, 324, rw + 12, 7);
  }
  // Subtle lower street splash & patina (NO heavy dark horizontal bars!)
  for (let i = 0; i < 45; i++) {
    const mx = R() * S, my = R() * S, mr = 14 + R() * 44;
    const gr = gD.createRadialGradient(mx, my, 2, mx, my, mr);
    gr.addColorStop(0, R() < 0.6 ? 'rgba(14,12,10,0.10)' : 'rgba(220,210,190,0.06)');
    gr.addColorStop(1, 'rgba(14,12,10,0)');
    gD.fillStyle = gr; gD.beginPath(); gD.arc(mx, my, mr, 0, Math.PI * 2); gD.fill();
  }
  const map = new THREE.CanvasTexture(cD); map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = new THREE.CanvasTexture(cN);
  for (const t of [map, normalMap]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; }
  return { map, normalMap };
}

/**
 * High-res (512×512, flipY=false) 1940s Parisian shopfront vitrine interior + street glass reflection:
 *   - Warm dimly lit oak-shelved boutique interior stocked with glass jars, terrines, wine bottles, breads & brass pendant glow
 *   - Scalloped cream lace café valance along upper transom + slender wood glazing bars + sunlit diagonal street reflection!
 */
function makeParisShopWindowTexture() {
  if (!HAS_DOM) return null;
  const S = 512;
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  const R = makeRng(19440899);

  // Warm shadowed Parisian shop interior gradient (amber oak wall & warm overhead pendant lamp pool)
  const bg = g.createRadialGradient(256, 155, 18, 256, 256, 360);
  bg.addColorStop(0.0, '#6a5234');
  bg.addColorStop(0.42, '#3d2f20');
  bg.addColorStop(0.85, '#1e1812');
  bg.addColorStop(1.0, '#120f0c');
  g.fillStyle = bg; g.fillRect(0, 0, S, S);

  // Vertical paneled interior wainscot lines
  for (let x = 28; x < S; x += 48) {
    g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(x, 86, 3, 350);
    g.fillStyle = 'rgba(220,185,130,0.06)'; g.fillRect(x + 3, 86, 2, 350);
  }

  // Hanging warm brass shop pendant lamp glow
  const lp = g.createRadialGradient(256, 128, 4, 256, 128, 84);
  lp.addColorStop(0.0, 'rgba(255,232,174,0.85)');
  lp.addColorStop(0.28, 'rgba(242,196,118,0.36)');
  lp.addColorStop(1.0, 'rgba(220,160,80,0)');
  g.fillStyle = lp; g.fillRect(140, 44, 232, 180);
  g.fillStyle = '#d4aa54'; g.fillRect(253, 0, 6, 114);
  g.beginPath(); g.arc(256, 122, 18, Math.PI, 0); g.fill();

  // Two stocked oak display shelves + lower marble-topped shop counter with 1940s provisions (bottles, jars, ceramic platters, loaves)
  for (const sy of [232, 326]) {
    g.fillStyle = '#4e3722'; g.fillRect(20, sy, S - 40, 14);
    g.fillStyle = 'rgba(240,210,165,0.24)'; g.fillRect(20, sy, S - 40, 3);
    g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(20, sy + 14, S - 40, 7);
    let ox = 36;
    while (ox < S - 52) {
      const kind = Math.floor(R() * 4);
      if (kind === 0) { // green/amber wine or oil bottle
        const bw = 16 + Math.floor(R() * 8), bh = 46 + Math.floor(R() * 18);
        g.fillStyle = R() < 0.5 ? '#263e28' : '#4a321c';
        g.fillRect(ox, sy - bh + 14, bw, bh - 14);
        g.fillRect(ox + bw * 0.3, sy - bh, bw * 0.4, 16);
        g.fillStyle = '#e5d8b8'; g.fillRect(ox + 2, sy - bh * 0.56, bw - 4, 15);
        ox += bw + 12 + Math.floor(R() * 14);
      } else if (kind === 1) { // ceramic terrine / preserves jar
        const jw = 24 + Math.floor(R() * 12), jh = 28 + Math.floor(R() * 12);
        g.fillStyle = R() < 0.5 ? '#c69a68' : '#d6cab4';
        g.beginPath(); g.roundRect(ox, sy - jh, jw, jh, 5); g.fill();
        g.fillStyle = '#7c2824'; g.fillRect(ox + 2, sy - jh + 4, jw - 4, 6);
        ox += jw + 14 + Math.floor(R() * 12);
      } else if (kind === 2) { // golden crusty bread boule / pastry basket
        const pw = 34 + Math.floor(R() * 16), ph = 20 + Math.floor(R() * 10);
        g.fillStyle = '#b47838';
        g.beginPath(); g.ellipse(ox + pw * 0.5, sy - ph * 0.48, pw * 0.5, ph * 0.55, 0, Math.PI, 0); g.fill();
        g.fillStyle = '#d8a662'; g.fillRect(ox + 6, sy - ph * 0.65, pw - 12, 3);
        ox += pw + 16 + Math.floor(R() * 12);
      } else { // stacked tins / brass canister
        const tw = 22 + Math.floor(R() * 10), th = 32 + Math.floor(R() * 14);
        g.fillStyle = R() < 0.5 ? '#8e322a' : '#2c485a';
        g.fillRect(ox, sy - th, tw, th);
        g.fillStyle = '#dcc48e'; g.fillRect(ox + 2, sy - th + 8, tw - 4, 8);
        ox += tw + 14 + Math.floor(R() * 12);
      }
    }
  }

  // Lower sunlit marble vitrine plinth & white ceramic charcuterie/patisserie platters
  g.fillStyle = '#cfc5b2'; g.fillRect(16, 424, S - 32, 74);
  g.fillStyle = 'rgba(255,250,240,0.45)'; g.fillRect(16, 424, S - 32, 7);
  for (let px = 64; px < S - 64; px += 126) {
    g.fillStyle = '#e8e0cf';
    g.beginPath(); g.ellipse(px, 422, 42, 11, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#9a4636';
    g.beginPath(); g.ellipse(px, 416, 26, 9, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#d4b482';
    g.beginPath(); g.ellipse(px + 6, 414, 10, 5, 0, 0, Math.PI * 2); g.fill();
  }

  // Scalloped cream French lace curtain valance across upper window transom
  g.fillStyle = 'rgba(232,222,198,0.72)';
  g.fillRect(0, 0, S, 56);
  for (let sx = 0; sx < S; sx += 32) {
    g.beginPath(); g.arc(sx + 16, 56, 16, 0, Math.PI); g.fill();
  }
  g.fillStyle = 'rgba(180,166,140,0.35)';
  for (let sx = 0; sx < S; sx += 16) g.fillRect(sx, 0, 2, 64);

  // Crisp angled daylight sky & opposite Parisian building reflection veil over the glass pane!
  g.save();
  g.translate(256, 256); g.rotate(-0.48); g.translate(-256, -256);
  for (const [ry, rh, alpha] of [[40, 68, 0.24], [190, 92, 0.16], [360, 54, 0.18]]) {
    const rg = g.createLinearGradient(0, ry, 0, ry + rh);
    rg.addColorStop(0.0, 'rgba(210,228,242,0)');
    rg.addColorStop(0.5, `rgba(218,234,246,${alpha})`);
    rg.addColorStop(1.0, 'rgba(210,228,242,0)');
    g.fillStyle = rg; g.fillRect(-140, ry, 800, rh);
  }
  g.restore();

  // Slender dark painted-wood glazing mullions & outer perimeter frame
  g.strokeStyle = '#241e18'; g.lineWidth = 14; g.strokeRect(7, 7, S - 14, S - 14);
  g.fillStyle = '#2d251d';
  g.fillRect(0, 74, S, 8);
  g.fillRect(Math.floor(S * 0.5) - 4, 0, 8, S);

  const t = new THREE.CanvasTexture(c);
  t.flipY = false;
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  t.anisotropy = 8;
  return t;
}

/**
 * High-res (512×512, flipY=false) gilded 1836 Lebas engineering engraving plaque for the Luxor Obelisk pedestal at Concorde.
 */
function makeObeliskPlaquePBR() {
  if (!HAS_DOM) return {};
  const S = 512;
  const cD = document.createElement('canvas'); cD.width = cD.height = S;
  const cN = document.createElement('canvas'); cN.width = cN.height = S;
  const g = cD.getContext('2d'), gn = cN.getContext('2d');
  const R = makeRng(18361025);

  // Recessed dark weathered bronze-granite tablet field so gleaming gold-leaf relief & Latin inscription pop crisply even in shadow!
  g.fillStyle = '#33291d'; g.fillRect(0, 0, S, S);
  gn.fillStyle = 'rgb(128,128,255)'; gn.fillRect(0, 0, S, S);
  for (let i = 0; i < 60; i++) {
    const x = R() * S, y = R() * S, r = 18 + R() * 54;
    const gr = g.createRadialGradient(x, y, 2, x, y, r);
    gr.addColorStop(0, R() < 0.5 ? 'rgba(22,16,10,0.24)' : 'rgba(180,148,80,0.12)');
    gr.addColorStop(1, 'rgba(42,32,20,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }

  // Ornate gilded bronze double border frame + 4 corner rosettes
  g.strokeStyle = '#f0cc66'; g.lineWidth = 16; g.strokeRect(14, 14, S - 28, S - 28);
  g.strokeStyle = '#281e10'; g.lineWidth = 6;  g.strokeRect(25, 25, S - 50, S - 50);
  g.strokeStyle = '#fae086'; g.lineWidth = 5;  g.strokeRect(34, 34, S - 68, S - 68);
  gn.strokeStyle = 'rgb(196,178,225)'; gn.lineWidth = 12; gn.strokeRect(14, 14, S - 28, S - 28);
  for (const [cx, cy] of [[48, 48], [S - 48, 48], [48, S - 48], [S - 48, S - 48]]) {
    g.fillStyle = '#fae086'; g.beginPath(); g.arc(cx, cy, 12, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#322410'; g.lineWidth = 2.5; g.stroke();
  }

  // High-contrast gleaming gold-leaf 1836 Lebas engineering hoisting diagram (unmistakably legible at Shot 04 proof distance!)
  const drawEngraving = (ctx, strokeCol, lw, fillGold = false) => {
    ctx.strokeStyle = strokeCol; ctx.lineWidth = lw; ctx.lineCap = 'round';
    if (fillGold) {
      ctx.fillStyle = 'rgba(246,214,116,0.34)';
      ctx.fillRect(214, 258, 84, 72);
      ctx.beginPath();
      ctx.moveTo(234, 258); ctx.lineTo(244, 74); ctx.lineTo(256, 52); ctx.lineTo(268, 74); ctx.lineTo(278, 258);
      ctx.closePath(); ctx.fill();
    }
    ctx.beginPath(); ctx.moveTo(52, 330); ctx.lineTo(460, 330); ctx.stroke();
    ctx.strokeRect(214, 258, 84, 72);
    ctx.beginPath();
    ctx.moveTo(234, 258); ctx.lineTo(244, 74); ctx.lineTo(256, 52); ctx.lineTo(268, 74); ctx.lineTo(278, 258);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(120, 330); ctx.lineTo(244, 106); ctx.moveTo(152, 330); ctx.lineTo(244, 106);
    ctx.moveTo(392, 330); ctx.lineTo(268, 106); ctx.moveTo(360, 330); ctx.lineTo(268, 106);
    ctx.stroke();
    for (const py of [112, 152, 192]) {
      ctx.beginPath(); ctx.moveTo(244, py); ctx.lineTo(84, 306); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(268, py); ctx.lineTo(428, 306); ctx.stroke();
    }
    for (const cx of [82, 430]) {
      ctx.strokeRect(cx - 18, 294, 36, 36);
      ctx.beginPath(); ctx.arc(cx, 286, 14, 0, Math.PI * 2); ctx.stroke();
    }
    for (const sy of [188, 230, 276]) {
      ctx.beginPath(); ctx.moveTo(158, sy); ctx.lineTo(354, sy); ctx.stroke();
    }
  };
  drawEngraving(g, 'rgba(18,12,6,0.85)', 9.5, false);
  drawEngraving(g, '#ffe896', 6.0, true);
  drawEngraving(gn, 'rgb(200,170,218)', 6.0, false);

  // Crisp bold engraved Latin dedicatory inscription below the hoisting diagram ("LUDOVICUS PHILIPPUS I · MDCCCXXXVI")
  g.fillStyle = '#ffec9e';
  g.font = 'bold 24px Georgia, serif';
  g.textAlign = 'center';
  g.fillText('LUDOVICUS PHILIPPUS I · REX', 256, 376);
  g.font = 'bold 19px Georgia, serif';
  g.fillText('OBELISCUM THEBANUM · A. LEBAS', 256, 409);
  g.fillText('IN FORO CONCORDIAE · MDCCCXXXVI', 256, 440);
  gn.fillStyle = 'rgb(176,154,230)';
  gn.fillRect(72, 366, 368, 76);

  const map = new THREE.CanvasTexture(cD);
  map.flipY = false; map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping; map.anisotropy = 8;
  const normalMap = new THREE.CanvasTexture(cN);
  normalMap.flipY = false; normalMap.wrapS = normalMap.wrapT = THREE.ClampToEdgeWrapping; normalMap.anisotropy = 8;
  return { map, normalMap };
}

/**
 * High-res (512×1024, flipY=false) varied 13th-century Gothic leaded stained-glass lancet PBR (3 distinct variants!):
 *   - Variant 0: Chartres Sapphire & Ruby Diamond-Quarry Mosaic + Tall Pointed Figure-Canopy Lancets
 *   - Variant 1: Antique Gold & Emerald Jesse-Tree Foliate Scrollwork + Cobalt Borders
 *   - Variant 2: Deep Crimson & Azure Pointed-Quatrefoil Gothic Lancet + Ivory Trefoil Finials
 * Paired with lead-came normal relief so Notre-Dame's bays NEVER repeat like bullseye wallpaper!
 */
function makeLancetStainedGlassPBR(variant = 0) {
  if (!HAS_DOM) return {};
  const W = 512, H = 1024;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const cN = document.createElement('canvas'); cN.width = W; cN.height = H;
  const g = c.getContext('2d'), gN = cN.getContext('2d');
  const R = makeRng(19440888 + variant * 9173);

  gN.fillStyle = 'rgb(128,128,255)'; gN.fillRect(0, 0, W, H);
  const bgCols = [
    ['#15295a', '#0f1e42'], // 0: deep Chartres sapphire
    ['#153d38', '#0e2828'], // 1: deep emerald-teal & gold
    ['#4f1422', '#310d17'], // 2: deep medieval crimson-ruby
  ][variant % 3];
  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0.0, bgCols[0]); bg.addColorStop(1.0, bgCols[1]);
  g.fillStyle = bg; g.fillRect(0, 0, W, H);

  const palettes = [
    ['#1d458e', '#285db0', '#8f1e30', '#c4902a', '#24586a', '#442b72'],
    ['#1e644c', '#b88c28', '#d6aa3c', '#1e4884', '#2a785e', '#882432'],
    ['#981d30', '#b82a3e', '#204a96', '#d4a438', '#5c245a', '#c8b482'],
  ][variant % 3];

  // Diagonal Gothic diamond-quarry leaded glass mosaic across twin lancets
  const step = 36;
  for (let y = 188; y < H - 16; y += step) {
    for (let x = 16; x < W - 16; x += step) {
      const mx = x + step * 0.5, my = y + step * 0.5;
      g.fillStyle = palettes[Math.floor(R() * palettes.length)];
      g.globalAlpha = 0.70 + R() * 0.25;
      g.beginPath();
      g.moveTo(mx, y); g.lineTo(x + step, my); g.lineTo(mx, y + step); g.lineTo(x, my); g.closePath();
      g.fill();
      g.globalAlpha = 1.0;
      g.strokeStyle = '#0a0c12'; g.lineWidth = 2.6; g.stroke();
      gN.strokeStyle = 'rgb(168,168,220)'; gN.lineWidth = 3.2;
      gN.beginPath();
      gN.moveTo(mx, y); gN.lineTo(x + step, my); gN.lineTo(mx, y + step); gN.lineTo(x, my); gN.closePath();
      gN.stroke();
    }
  }

  // Distinct leaded architectural/symbolic motif per variant inside the two tall lancets (x = 136, 376)
  for (let li = 0; li < 2; li++) {
    const cx = li === 0 ? 136 : 376;
    // Ornate leaded perimeter border
    g.strokeStyle = variant === 1 ? '#d4a83e' : variant === 2 ? '#2656a8' : '#a82234';
    g.lineWidth = 12; g.strokeRect(cx - 102, 212, 204, H - 242);
    g.strokeStyle = '#090b10'; g.lineWidth = 4; g.strokeRect(cx - 108, 206, 216, H - 230);

    if (variant === 0) {
      // Variant 0: Tall Gothic pointed architectural canopies framing robed stained-glass saint figures!
      for (const fy of [315, 650]) {
        // Pointed Gothic golden architectural canopy niche
        g.fillStyle = '#c89830';
        g.beginPath();
        g.moveTo(cx - 72, fy + 45); g.lineTo(cx, fy - 42); g.lineTo(cx + 72, fy + 45); g.lineTo(cx + 56, fy + 62); g.lineTo(cx - 56, fy + 62); g.closePath();
        g.fill(); g.strokeStyle = '#0a0c12'; g.lineWidth = 4.5; g.stroke();
        // Draped cobalt/crimson figure robe + golden nimbus halo
        g.fillStyle = '#e2b846'; g.beginPath(); g.arc(cx, fy + 86, 24, 0, Math.PI * 2); g.fill(); g.stroke();
        g.fillStyle = (li === 0 ? '#9c1e32' : '#1f549e');
        g.beginPath();
        g.moveTo(cx - 46, fy + 112); g.lineTo(cx + 46, fy + 112); g.lineTo(cx + 54, fy + 265); g.lineTo(cx - 54, fy + 265); g.closePath();
        g.fill(); g.stroke();
        g.fillStyle = (li === 0 ? '#24589c' : '#b88628');
        g.beginPath();
        g.moveTo(cx - 24, fy + 116); g.lineTo(cx + 28, fy + 258); g.lineTo(cx - 44, fy + 258); g.closePath();
        g.fill(); g.stroke();
      }
    } else if (variant === 1) {
      // Variant 1: Flowing golden-emerald Tree-of-Jesse vine tendrils & pointed almond vesica mandorlas!
      g.strokeStyle = '#d4a63c'; g.lineWidth = 10;
      g.beginPath(); g.moveTo(cx, H - 40); g.bezierCurveTo(cx - 56, 760, cx + 56, 520, cx, 235); g.stroke();
      for (const my of [335, 555, 775]) {
        g.fillStyle = '#1b5a46';
        g.beginPath(); g.ellipse(cx, my, 52, 82, 0, 0, Math.PI * 2); g.fill();
        g.strokeStyle = '#090b10'; g.lineWidth = 5; g.stroke();
        g.fillStyle = '#dfb23e';
        g.beginPath(); g.ellipse(cx, my, 32, 54, 0, 0, Math.PI * 2); g.fill(); g.stroke();
        g.fillStyle = '#8e1e30';
        g.beginPath(); g.arc(cx, my, 18, 0, Math.PI * 2); g.fill(); g.stroke();
      }
    } else {
      // Variant 2: Pointed Gothic quatrefoils & diamond lozenges (crimson, sapphire & antique ivory!)
      for (const my of [320, 515, 710, 895]) {
        // Large diamond lozenge
        g.fillStyle = '#1d4c96';
        g.beginPath();
        g.moveTo(cx, my - 72); g.lineTo(cx + 68, my); g.lineTo(cx, my + 72); g.lineTo(cx - 68, my); g.closePath();
        g.fill(); g.strokeStyle = '#0a0c12'; g.lineWidth = 5; g.stroke();
        // 4-lobe quatrefoil cluster inside
        g.fillStyle = '#d8aa3c';
        for (const [ox, oy] of [[-22, 0], [22, 0], [0, -22], [0, 22]]) {
          g.beginPath(); g.arc(cx + ox, my + oy, 18, 0, Math.PI * 2); g.fill();
          g.strokeStyle = '#0a0c12'; g.lineWidth = 3.5; g.stroke();
        }
        g.fillStyle = '#a42234'; g.beginPath(); g.arc(cx, my, 16, 0, Math.PI * 2); g.fill(); g.stroke();
      }
    }
  }

  // Distinct upper tympanum oculus trefoil/hexagram rosette per variant
  const rx = 256, ry = 112;
  g.fillStyle = bgCols[0]; g.beginPath(); g.arc(rx, ry, 86, 0, Math.PI * 2); g.fill();
  const nPet = variant === 1 ? 8 : variant === 2 ? 6 : 12;
  for (let k = 0; k < nPet; k++) {
    const a0 = (k / nPet) * Math.PI * 2, a1 = ((k + 1) / nPet) * Math.PI * 2;
    g.fillStyle = palettes[k % palettes.length];
    g.beginPath(); g.moveTo(rx, ry); g.arc(rx, ry, 76, a0, a1); g.closePath(); g.fill();
    g.strokeStyle = '#0a0c12'; g.lineWidth = 4.2; g.stroke();
  }
  g.fillStyle = '#e6be4c'; g.beginPath(); g.arc(rx, ry, 20, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#0a0c12'; g.lineWidth = 5; g.stroke();

  // Heavy iron saddle-bars & central mullion shadow
  g.fillStyle = '#090b10';
  g.fillRect(248, 195, 16, H - 195);
  gN.fillStyle = 'rgb(184,184,210)'; gN.fillRect(246, 195, 20, H - 195);
  for (let sy = 250; sy < H; sy += 118) {
    g.fillRect(0, sy, W, 6);
    gN.fillRect(0, sy, W, 8);
  }

  const map = new THREE.CanvasTexture(c);
  map.flipY = false; map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping; map.anisotropy = 8;
  const normalMap = new THREE.CanvasTexture(cN);
  normalMap.flipY = false; normalMap.wrapS = normalMap.wrapT = THREE.ClampToEdgeWrapping; normalMap.anisotropy = 8;
  return { map, normalMap };
}

/**
 * Coursed arch-following Lutetian limestone voussoir barrel-vault PBR (512×512) for Pont Royal & Seine bridge soffits:
 * Staggered dressed stone courses with crisp recessed mortar joints and ZERO diagonal antiTile seam!
 */
/**
 * High-contrast 3-tone medieval Parisian Cathedral & Conciergerie Weathered Lutetian Limestone PBR:
 *   - 'soot': dark pre-Malraux coal-soot & vertical rainwater drip streaks (lower courses, beneath rose & string courses, shadow reveals)
 *   - 'mid' : warm honey-ochre coursed ashlar with bold block-to-block tonal variation & subtle rain patina
 *   - 'pale': sun-bleached creamy-ivory carved dressed limestone (tower crowns, balustrades, transept gable, pinnacles, pilasters, cornice caps)
 */
function makeCathedralStonePBR(mode = 'mid') {
  if (!HAS_DOM) return {};
  const S = 512;
  const cD = document.createElement('canvas'); cD.width = cD.height = S;
  const cN = document.createElement('canvas'); cN.width = cN.height = S;
  const gD = cD.getContext('2d'), gN = cN.getContext('2d');
  const R = makeRng(mode === 'soot' ? 116301 : mode === 'pale' ? 116303 : 116302);
  const cfg = mode === 'soot'
    ? { bg: '#3e382f', base: [122, 112, 98],  spread: 34, mortar: 'rgba(26,22,18,0.86)', sootN: 55, sootA: 0.34 }
    : mode === 'pale'
      ? { bg: '#a89f8e', base: [232, 224, 206], spread: 24, mortar: 'rgba(98,90,78,0.68)', sootN: 16, sootA: 0.10 }
      : { bg: '#6e6556', base: [186, 173, 148], spread: 36, mortar: 'rgba(48,42,34,0.78)', sootN: 30, sootA: 0.20 };
  gD.fillStyle = cfg.bg; gD.fillRect(0, 0, S, S);
  gN.fillStyle = 'rgb(128,128,255)'; gN.fillRect(0, 0, S, S);
  const nRows = 10, nCols = 5;
  const rh = S / nRows, cw = S / nCols;
  for (let r = 0; r < nRows; r++) {
    const y = Math.round(r * rh), h = Math.round((r + 1) * rh) - y;
    const off = (r % 2) * Math.round(cw * 0.5);
    for (let c = -1; c <= nCols; c++) {
      const x = Math.round(c * cw - off), w = Math.round(cw);
      const dv = Math.round((R() - 0.5) * cfg.spread * 2);
      const warm = Math.round((R() - 0.5) * 14);
      const sr = Math.max(40, Math.min(248, cfg.base[0] + dv + warm));
      const sg = Math.max(38, Math.min(244, cfg.base[1] + dv + Math.round(warm * 0.6)));
      const sb = Math.max(34, Math.min(234, cfg.base[2] + dv - Math.round(warm * 0.4)));
      gD.fillStyle = `rgb(${sr},${sg},${sb})`;
      gD.fillRect(x + 2, y + 2, w - 4, h - 4);
      // Chiselled block weathering grain
      for (let i = 0; i < 10; i++) {
        gD.fillStyle = R() < 0.55 ? 'rgba(34,28,22,0.12)' : 'rgba(248,242,228,0.10)';
        gD.fillRect(x + 4 + R() * (w - 12), y + 4 + R() * (h - 10), 6 + R() * 14, 3 + R() * 6);
      }
      gD.fillStyle = cfg.mortar; gD.fillRect(x, y, w, 3); gD.fillRect(x, y, 3, h);
      gN.fillStyle = 'rgb(128,58,228)'; gN.fillRect(x, y, w, 4);
      gN.fillStyle = 'rgb(128,198,228)'; gN.fillRect(x, y + h - 3, w, 3);
      gN.fillStyle = 'rgb(58,128,228)'; gN.fillRect(x, y, 4, h);
    }
  }
  // Vertical pre-Malraux Parisian rainwater soot & mineral weathering streaks!
  for (let i = 0; i < cfg.sootN; i++) {
    const sx = R() * S, sy = R() * S, sw = 10 + R() * 34, sh = 45 + R() * 180;
    const gr = gD.createLinearGradient(sx, sy, sx, sy + sh);
    gr.addColorStop(0.0, `rgba(28,24,20,${(cfg.sootA * (0.5 + R() * 0.7)).toFixed(3)})`);
    gr.addColorStop(0.6, `rgba(38,34,28,${(cfg.sootA * 0.45).toFixed(3)})`);
    gr.addColorStop(1.0, 'rgba(38,34,28,0)');
    gD.fillStyle = gr;
    gD.fillRect(sx, sy, sw, sh);
    if (sy + sh > S) gD.fillRect(sx, sy - S, sw, sh);
  }
  const map = new THREE.CanvasTexture(cD); map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = new THREE.CanvasTexture(cN);
  for (const t of [map, normalMap]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; }
  return { map, normalMap };
}

function makeBridgeSoffitPBR() {
  if (!HAS_DOM) return {};
  const S = 512;
  const cD = document.createElement('canvas'); cD.width = cD.height = S;
  const cN = document.createElement('canvas'); cN.width = cN.height = S;
  const gD = cD.getContext('2d'), gN = cN.getContext('2d');
  const R = makeRng(16850825);
  gD.fillStyle = '#524b40'; gD.fillRect(0, 0, S, S);
  gN.fillStyle = 'rgb(128,128,255)'; gN.fillRect(0, 0, S, S);
  const nRows = 8, nCols = 4;
  const rh = S / nRows, cw = S / nCols;
  for (let r = 0; r < nRows; r++) {
    const y = Math.round(r * rh), h = Math.round((r + 1) * rh) - y;
    const off = (r % 2) * Math.round(cw * 0.5);
    for (let c = -1; c <= nCols; c++) {
      const x = Math.round(c * cw - off), w = Math.round(cw);
      // Warm weathered Lutetian ashlar voussoir blocks lifted cleanly to match quay stone on shaded side-arch slopes!
      const dv = Math.round((R() - 0.5) * 44);
      const sr = 180 + dv, sg = 169 + Math.round(dv * 0.92), sb = 149 + Math.round(dv * 0.82);
      gD.fillStyle = `rgb(${sr},${sg},${sb})`;
      gD.fillRect(x + 4, y + 4, w - 8, h - 8);
      for (let i = 0; i < 20; i++) {
        gD.fillStyle = R() < 0.5 ? 'rgba(54,48,38,0.16)' : 'rgba(232,222,202,0.14)';
        gD.fillRect(x + 6 + R() * (w - 18), y + 6 + R() * (h - 14), 8 + R() * 18, 4 + R() * 8);
      }
      // Deep, bold recessed stone mortar courses clearly visible on BOTH main & side arch soffits!
      gD.fillStyle = 'rgba(28,24,19,0.88)'; gD.fillRect(x, y, w, 6); gD.fillRect(x, y, 6, h);
      gD.fillStyle = 'rgba(234,224,204,0.28)'; gD.fillRect(x + 6, y + 6, w - 8, 2.5);
      gN.fillStyle = 'rgb(128,48,220)'; gN.fillRect(x, y, w, 6);
      gN.fillStyle = 'rgb(128,208,220)'; gN.fillRect(x, y + h - 5, w, 5);
      gN.fillStyle = 'rgb(48,128,220)'; gN.fillRect(x, y, 6, h);
      gN.fillStyle = 'rgb(208,128,220)'; gN.fillRect(x + w - 5, y, 5, h);
    }
  }
  const map = new THREE.CanvasTexture(cD); map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = new THREE.CanvasTexture(cN);
  for (const t of [map, normalMap]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1.5, 1.5); t.anisotropy = 8; }
  return { map, normalMap };
}

/** Weathered olive-khaki ribbed canvas tarpaulin PBR for 1940s Seine river barges ("péniches"). */
function makeBargeTarpPBR() {
  if (!HAS_DOM) return {};
  const S = 512;
  const cD = document.createElement('canvas'); cD.width = cD.height = S;
  const cN = document.createElement('canvas'); cN.width = cN.height = S;
  const gD = cD.getContext('2d'), gN = cN.getContext('2d');
  const R = makeRng(19440714);
  gD.fillStyle = '#5c604e'; gD.fillRect(0, 0, S, S);
  gN.fillStyle = 'rgb(128,128,255)'; gN.fillRect(0, 0, S, S);
  // Woven heavy waxed-canvas duck grain + stitched longitudinal panel seams + soft tarpaulin fold shadows
  for (let y = 0; y < S; y += 4) {
    gD.fillStyle = y % 8 === 0 ? 'rgba(255,248,232,0.05)' : 'rgba(20,24,18,0.06)';
    gD.fillRect(0, y, S, 2);
  }
  for (let x = 0; x < S; x += 64) {
    const gr = gD.createLinearGradient(x, 0, x + 64, 0);
    gr.addColorStop(0.0, 'rgba(18,22,16,0.28)');
    gr.addColorStop(0.18, 'rgba(218,214,192,0.14)');
    gr.addColorStop(0.55, 'rgba(120,124,102,0.04)');
    gr.addColorStop(1.0, 'rgba(18,22,16,0.24)');
    gD.fillStyle = gr; gD.fillRect(x, 0, 64, S);
    gN.fillStyle = 'rgb(88,128,238)'; gN.fillRect(x, 0, 6, S);
    gN.fillStyle = 'rgb(168,128,238)'; gN.fillRect(x + 6, 0, 6, S);
  }
  for (let i = 0; i < 60; i++) {
    const x = R() * S, y = R() * S, r = 14 + R() * 44;
    const gr = gD.createRadialGradient(x, y, 2, x, y, r);
    gr.addColorStop(0, R() < 0.55 ? 'rgba(36,38,30,0.16)' : 'rgba(188,184,158,0.12)');
    gr.addColorStop(1, 'rgba(36,38,30,0)');
    gD.fillStyle = gr; gD.beginPath(); gD.arc(x, y, r, 0, Math.PI * 2); gD.fill();
  }
  const map = new THREE.CanvasTexture(cD); map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = new THREE.CanvasTexture(cN);
  for (const t of [map, normalMap]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; }
  return { map, normalMap };
}

/**
 * Warm honey-weathered French oak cart plank PBR ("Charrette en Chêne") with clear plank joints & grain.
 */
function makeCartWoodPBR() {
  if (!HAS_DOM) return {};
  const S = 512;
  const cD = document.createElement('canvas'); cD.width = cD.height = S;
  const cN = document.createElement('canvas'); cN.width = cN.height = S;
  const g = cD.getContext('2d'), gn = cN.getContext('2d');
  const R = makeRng(19440844);
  g.fillStyle = '#a67f54'; g.fillRect(0, 0, S, S);
  gn.fillStyle = 'rgb(128,128,255)'; gn.fillRect(0, 0, S, S);
  const nPlanks = 6;
  const ph = S / nPlanks;
  for (let p = 0; p < nPlanks; p++) {
    const py = Math.round(p * ph), h = Math.round((p + 1) * ph) - py;
    const dv = Math.round((R() - 0.5) * 26);
    g.fillStyle = `rgb(${164 + dv},${126 + Math.round(dv * 0.8)},${84 + Math.round(dv * 0.6)})`;
    g.fillRect(0, py + 2, S, h - 4);
    for (let i = 0; i < 65; i++) {
      g.fillStyle = R() < 0.5 ? 'rgba(60,38,18,0.14)' : 'rgba(232,202,160,0.12)';
      g.fillRect(R() * S, py + 4 + R() * (h - 8), 34 + R() * 110, 1.5 + R() * 2.0);
    }
    // Deep crisp plank bevel groove
    g.fillStyle = 'rgba(38,24,12,0.72)'; g.fillRect(0, py, S, 3);
    g.fillStyle = 'rgba(232,204,164,0.28)'; g.fillRect(0, py + 3, S, 2);
    gn.fillStyle = 'rgb(128,62,232)'; gn.fillRect(0, py, S, 4);
    gn.fillStyle = 'rgb(128,192,232)'; gn.fillRect(0, py + 4, S, 3);
  }
  const map = new THREE.CanvasTexture(cD); map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = new THREE.CanvasTexture(cN);
  for (const t of [map, normalMap]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; }
  return { map, normalMap };
}

/**
 * Painted riveted iron / steel plate PBR (art pass 1): layered, weathered oil paint over iron — low-frequency repaint
 * patches, rust weeping and soot drip streaks running down (V = world up on the GLBs' box-projected faces), sparse
 * chips to bare dark iron, rivet columns and, for ship plating, staggered strake / butt seams with rust bleeding from
 * them. The albedo is near-neutral (`base`) so the material colour keeps each surface's palette (the Eiffel
 * Tower's 1944 brun-jaune), or carries the paint colour itself (`base` = the paint, material colour white).
 * 512² canvases: diffuse (sRGB), normal, roughness.
 */
let PAINT_GRAIN = null;
const PAINTED_IRON_SETS = new Map();
/** Cached makePaintedIronPBR: materials that differ only by paint colour share one texture set. */
function paintedIronSet(o) {
  const k = JSON.stringify(o);
  if (!PAINTED_IRON_SETS.has(k)) PAINTED_IRON_SETS.set(k, makePaintedIronPBR(o));
  return PAINTED_IRON_SETS.get(k);
}
function makePaintedIronPBR({ seed = 1944, base = [232, 226, 216], plates = null, rivets = 4, chips = 90, streaks = 70,
  rust = 0.22, soot = 0.20, waterline = 0, rustRGB = '112,58,30', sootRGB = '44,38,34', chipRGB = '52,42,36', primerRGB = '128,52,34' } = {}) {
  if (!HAS_DOM) return {};
  const S = 512;
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = S; return c; };
  const cD = mk(), cN = mk(), cR = mk();
  const gD = cD.getContext('2d'), gN = cN.getContext('2d'), gR = cR.getContext('2d');
  const R = makeRng(seed);
  const [br, bg, bb] = base;
  gD.fillStyle = `rgb(${br},${bg},${bb})`; gD.fillRect(0, 0, S, S);
  gN.fillStyle = 'rgb(128,128,255)'; gN.fillRect(0, 0, S, S);
  gR.fillStyle = 'rgb(150,150,150)'; gR.fillRect(0, 0, S, S);
  // tiled draw helper: everything wraps so the 512² tile repeats seamlessly
  const wrapDraw = (x, y, w, h, fn) => { for (const ox of [0, -S, S]) for (const oy of [0, -S, S]) { if (x + ox + w < 0 || x + ox - w > S || y + oy + h < 0 || y + oy - h > S) continue; fn(x + ox, y + oy); } };
  const blob = (g, x, y, r, col) => wrapDraw(x, y, r, r, (px, py) => {
    const gr = g.createRadialGradient(px, py, 1, px, py, r); gr.addColorStop(0, col); gr.addColorStop(1, col.replace(/[\d.]+\)$/, '0)'));
    g.fillStyle = gr; g.beginPath(); g.arc(px, py, r, 0, Math.PI * 2); g.fill();
  });
  // 1) repaint patches & sun-faded / soot-dulled areas (irregular, overlapping, never a uniform sheet)
  for (let i = 0; i < 46; i++) {
    const x = R() * S, y = R() * S, r = 30 + R() * 110, k = R();
    blob(gD, x, y, r, k < 0.4 ? `rgba(255,248,236,${0.06 + R() * 0.08})` : k < 0.75 ? `rgba(70,58,46,${0.05 + R() * 0.08})` : `rgba(150,120,88,${0.05 + R() * 0.06})`);
    blob(gR, x, y, r * 0.8, k < 0.4 ? 'rgba(120,120,120,0.25)' : 'rgba(190,190,190,0.22)');
  }
  // 2) ship plating: strakes (horizontal) with staggered butt seams, rivet rows along both, rust bleeding below them
  const seams = [];
  if (plates) {
    const rows = plates.rows, cols = plates.cols, rh = S / rows, cw = S / cols;
    for (let r = 0; r < rows; r++) {
      const y = Math.round(r * rh);
      seams.push(['h', y]);
      gD.fillStyle = 'rgba(30,26,22,0.38)'; gD.fillRect(0, y, S, 2);
      gD.fillStyle = 'rgba(255,250,240,0.10)'; gD.fillRect(0, y + 2, S, 2);
      gN.fillStyle = 'rgb(128,92,240)'; gN.fillRect(0, y, S, 2);
      gN.fillStyle = 'rgb(128,168,240)'; gN.fillRect(0, y + 2, S, 2);
      const off = (r % 2) * cw * 0.5 + (R() - 0.5) * cw * 0.15;
      for (let c = 0; c <= cols; c++) {
        const x = Math.round((c * cw + off) % S);
        seams.push(['v', x, y, Math.round(rh)]);
        gD.fillStyle = 'rgba(30,26,22,0.34)'; gD.fillRect(x, y, 2, Math.round(rh));
        gN.fillStyle = 'rgb(92,128,240)'; gN.fillRect(x, y, 2, Math.round(rh));
        gN.fillStyle = 'rgb(164,128,240)'; gN.fillRect(x + 2, y, 2, Math.round(rh));
      }
    }
  }
  // 3) rivets: columns (and plate seam rows) of small domed heads with a lit top and a shadowed foot
  const rivet = (x, y) => {
    gD.fillStyle = 'rgba(40,32,26,0.40)'; gD.fillRect(x - 1, y, 3, 3);
    gD.fillStyle = 'rgba(255,248,236,0.30)'; gD.fillRect(x - 1, y - 1, 2, 2);
    gN.fillStyle = 'rgb(128,170,236)'; gN.fillRect(x - 1, y - 2, 3, 2);
    gN.fillStyle = 'rgb(128,88,236)'; gN.fillRect(x - 1, y + 1, 3, 2);
  };
  for (let c = 0; c < rivets; c++) {
    const x = Math.round(R() * S), step = 9 + Math.round(R() * 5);
    for (let y = Math.round(R() * step); y < S; y += step) rivet(x, y);
  }
  for (const s of seams) {
    if (s[0] === 'h') for (let x = 4; x < S; x += 11) rivet(x, s[1] + 6);
    else for (let y = s[2] + 6; y < s[2] + s[3] - 2; y += 11) rivet(s[1] + 6, y);
  }
  // 4) weeping rust & soot drips running down from seams, rivets and random pits (V up = canvas top)
  const drip = (x, y0, len, w, col) => {
    wrapDraw(x, y0 + len / 2, w, len, (px, py) => {
      const top = py - len / 2;
      const gr = gD.createLinearGradient(0, top, 0, top + len);
      gr.addColorStop(0, col); gr.addColorStop(1, col.replace(/[\d.]+\)$/, '0)'));
      gD.fillStyle = gr; gD.fillRect(px - w / 2, top, w, len);
      const rr = gR.createLinearGradient(0, top, 0, top + len);
      rr.addColorStop(0, 'rgba(205,205,205,0.55)'); rr.addColorStop(1, 'rgba(205,205,205,0)');
      gR.fillStyle = rr; gR.fillRect(px - w / 2, top, w, len);
    });
  };
  for (let i = 0; i < streaks; i++) {
    const k = R();
    const col = k < 0.55 ? `rgba(${rustRGB},${rust + R() * 0.18})` : `rgba(${sootRGB},${soot + R() * 0.16})`;
    const sx = seams.length && R() < 0.6 ? seams[Math.floor(R() * seams.length)] : null;
    const x = sx ? (sx[0] === 'v' ? sx[1] + 3 : R() * S) : R() * S;
    const y = sx ? (sx[0] === 'h' ? sx[1] + 5 : sx[2] + R() * sx[3]) : R() * S;
    drip(x, y, 30 + R() * 170, 1.2 + R() * 3.2, col);
  }
  // 5) chips through the paint to dark bare iron / red lead primer, with a raised paint lip
  for (let i = 0; i < chips; i++) {
    const x = R() * S, y = R() * S, n = 5 + Math.floor(R() * 5), r0 = 1.2 + R() * (R() < 0.15 ? 6 : 2.6);
    const primer = R() < 0.3;
    wrapDraw(x, y, r0 * 2, r0 * 2, (px, py) => {
      gD.beginPath();
      for (let k = 0; k < n; k++) { const a = (k / n) * Math.PI * 2, rr = r0 * (0.55 + R() * 0.8); gD.lineTo(px + Math.cos(a) * rr, py + Math.sin(a) * rr); }
      gD.closePath(); gD.fillStyle = primer ? `rgba(${primerRGB},0.80)` : `rgba(${chipRGB},0.85)`; gD.fill();
      gR.fillStyle = 'rgb(222,222,222)'; gR.fillRect(px - r0, py - r0, r0 * 2, r0 * 2);
      gN.fillStyle = 'rgb(128,150,240)'; gN.fillRect(px - r0, py - r0 - 1, r0 * 2, 1);
    });
  }
  // 6) hull waterline: green-brown river scum and a darker wet band along the canvas bottom rows
  if (waterline > 0) {
    const h = Math.round(S * waterline);
    const gr = gD.createLinearGradient(0, S - h, 0, S);
    gr.addColorStop(0, 'rgba(60,64,40,0)'); gr.addColorStop(0.55, 'rgba(60,64,40,0.30)'); gr.addColorStop(1, 'rgba(36,40,26,0.55)');
    gD.fillStyle = gr; gD.fillRect(0, S - h, S, h);
    for (let i = 0; i < 40; i++) drip(R() * S, S - h * (0.3 + R() * 0.6), h, 2 + R() * 4, 'rgba(48,54,32,0.22)');
  }
  // fine paint texture so even clean plate is never a flat swatch (a small cached noise tile, pattern-filled)
  if (!PAINT_GRAIN) {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d'), id = g.createImageData(64, 64), Rn = makeRng(1944064);
    for (let i = 0; i < id.data.length; i += 4) { const v = Rn() < 0.5 ? 0 : 255; id.data[i] = id.data[i + 1] = id.data[i + 2] = v; id.data[i + 3] = Math.round(Rn() * 40); }
    g.putImageData(id, 0, 0); PAINT_GRAIN = c;
  }
  gD.fillStyle = gD.createPattern(PAINT_GRAIN, 'repeat'); gD.fillRect(0, 0, S, S);
  const map = new THREE.CanvasTexture(cD); map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = new THREE.CanvasTexture(cN), roughnessMap = new THREE.CanvasTexture(cR);
  // flipY off: canvas top = world up on the GLBs' box-projected side faces (v = 1 − height / 2.5 m after the glTF flip)
  for (const t of [map, normalMap, roughnessMap]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.flipY = false; }
  return { map, normalMap, roughnessMap };
}

/**
 * Authentic vertical Parisian painted-wood paneled shutters ("volets à panneaux" — ZERO horizontal vent slats!):
 * Vertical outer stiles, central rail, recessed vertical beveled panels & subtle vertical brushed wood grain.
 */
function makeParisShutterPBR(baseHex, seed = 19441) {
  if (!HAS_DOM) return {};
  const S = 512;
  const cD = document.createElement('canvas'); cD.width = cD.height = S;
  const cN = document.createElement('canvas'); cN.width = cN.height = S;
  const gD = cD.getContext('2d'), gN = cN.getContext('2d');
  const R = makeRng(seed);
  const col = new THREE.Color(baseHex);
  const br = Math.round(col.r * 255), bg = Math.round(col.g * 255), bb = Math.round(col.b * 255);
  const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));

  gD.fillStyle = `rgb(${br},${bg},${bb})`; gD.fillRect(0, 0, S, S);
  gN.fillStyle = 'rgb(128,128,255)'; gN.fillRect(0, 0, S, S);

  // Subtle vertical brushed-paint wood grain across the whole shutter leaf
  for (let i = 0; i < 420; i++) {
    const x = R() * S, y = R() * S, h = 40 + R() * 180;
    const d = (R() - 0.5) * 20;
    gD.fillStyle = `rgba(${clamp(br + d)},${clamp(bg + d)},${clamp(bb + d)},0.18)`;
    gD.fillRect(x, y, 1.5 + R() * 2.5, h);
  }

  // 2 tall vertical Parisian shutter leaves side-by-side in the 512px tile (so each narrow shutter wing shows clean vertical stile + recessed vertical panels!)
  for (let leaf = 0; leaf < 2; leaf++) {
    const ox = leaf * 256;
    const w = 256;
    // Outer vertical leaf seam
    gD.fillStyle = 'rgba(0,0,0,0.42)'; gD.fillRect(ox, 0, 5, S); gD.fillRect(ox + w - 4, 0, 4, S);
    gD.fillStyle = 'rgba(255,255,255,0.16)'; gD.fillRect(ox + 5, 0, 3, S);
    gN.fillStyle = 'rgb(70,128,236)'; gN.fillRect(ox, 0, 6, S);
    gN.fillStyle = 'rgb(186,128,236)'; gN.fillRect(ox + w - 6, 0, 6, S);

    // Tall upper & lower vertical fielded wooden panels inside vertical outer stiles (deep carved Parisian shutter relief!)
    const padX = 28;
    const panels = [[22, 224], [268, 220]];
    // Prominent horizontal central lock-rail shadow & highlight separating upper and lower shutter panels
    gD.fillStyle = 'rgba(0,0,0,0.34)'; gD.fillRect(ox + 8, 246, w - 16, 6);
    gD.fillStyle = 'rgba(255,255,255,0.16)'; gD.fillRect(ox + 8, 260, w - 16, 4);
    for (const [py, ph] of panels) {
      const px = ox + padX, pw = w - padX * 2;
      // Deep recessed molded bevel border (clearly readable on light cream shutters at close range!)
      gD.fillStyle = 'rgba(0,0,0,0.44)';
      gD.fillRect(px, py, pw, 9); gD.fillRect(px, py, 9, ph);
      gD.fillStyle = 'rgba(255,255,255,0.20)';
      gD.fillRect(px, py + ph - 8, pw, 8); gD.fillRect(px + pw - 8, py, 8, ph);
      // Raised inner vertical tongue-and-groove boards (3 subtle vertical planks + crisp shadow seams per panel)
      for (let b = 0; b < 3; b++) {
        const bx = px + 14 + Math.round((pw - 28) * b / 3);
        const bw = Math.round((pw - 28) / 3);
        const dv = (b === 1 ? 5 : -7);
        gD.fillStyle = `rgb(${clamp(br + dv)},${clamp(bg + dv)},${clamp(bb + dv)})`;
        gD.fillRect(bx + 1, py + 12, bw - 2, ph - 24);
        if (b > 0) {
          gD.fillStyle = 'rgba(0,0,0,0.38)'; gD.fillRect(bx - 1, py + 12, 3, ph - 24);
          gD.fillStyle = 'rgba(255,255,255,0.14)'; gD.fillRect(bx + 2, py + 12, 2, ph - 24);
          gN.fillStyle = 'rgb(74,128,236)'; gN.fillRect(bx - 1, py + 12, 4, ph - 24);
          gN.fillStyle = 'rgb(182,128,236)'; gN.fillRect(bx + 3, py + 12, 4, ph - 24);
        }
      }
      // Subtle horizontal louvered-slat shadow ribs inside upper panel for authentic Parisian "persiennes" depth
      if (py < 100) {
        for (let sy = py + 24; sy < py + ph - 20; sy += 18) {
          gD.fillStyle = 'rgba(0,0,0,0.24)'; gD.fillRect(px + 14, sy, pw - 28, 4);
          gD.fillStyle = 'rgba(255,255,255,0.10)'; gD.fillRect(px + 14, sy + 4, pw - 28, 2);
          gN.fillStyle = 'rgb(128,84,238)'; gN.fillRect(px + 14, sy, pw - 28, 4);
          gN.fillStyle = 'rgb(128,166,238)'; gN.fillRect(px + 14, sy + 4, pw - 28, 3);
        }
      }
      // Crisp bevel normals around panel perimeter
      gN.fillStyle = 'rgb(128,62,232)'; gN.fillRect(px, py, pw, 9);
      gN.fillStyle = 'rgb(128,194,232)'; gN.fillRect(px, py + ph - 9, pw, 9);
      gN.fillStyle = 'rgb(62,128,232)'; gN.fillRect(px, py, 9, ph);
      gN.fillStyle = 'rgb(194,128,232)'; gN.fillRect(px + pw - 9, py, 9, ph);
    }
    // Delicate wrought-iron pintle strap hinges on outer vertical stile
    for (const hy of [76, 424]) {
      gD.fillStyle = 'rgba(26,28,32,0.72)'; gD.fillRect(ox + 6, hy, 44, 7);
      gN.fillStyle = 'rgb(128,170,240)'; gN.fillRect(ox + 6, hy, 44, 7);
    }
  }

  // Gentle 1940s sun-faded weathering wash
  for (let i = 0; i < 40; i++) {
    const mx = R() * S, my = R() * S, mr = 16 + R() * 48;
    const gr = gD.createRadialGradient(mx, my, 2, mx, my, mr);
    gr.addColorStop(0, R() < 0.5 ? 'rgba(18,16,14,0.08)' : 'rgba(236,230,218,0.06)');
    gr.addColorStop(1, 'rgba(18,16,14,0)');
    gD.fillStyle = gr; gD.beginPath(); gD.arc(mx, my, mr, 0, Math.PI * 2); gD.fill();
  }

  const map = new THREE.CanvasTexture(cD); map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = new THREE.CanvasTexture(cN);
  for (const t of [map, normalMap]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1.25, 0.85);
    t.anisotropy = 8;
  }
  return { map, normalMap };
}

/**
 * Procedural 1024×512 equirectangular August 1944 Paris sky dome:
 * Luminous French cerulean-slate zenith, soft sunlit afternoon cumulus & wispy cirrus clouds, and a warm golden-cream Parisian horizon.
 */
function makeParisSkyTexture() {
  if (!HAS_DOM) return null;
  const W = 1024, H = 512;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  const R = makeRng(19440825);

  // Crisp clear Parisian summer sky reaching cleanly down to the exact skyline (ZERO pale beige horizon haze strip!)
  const sky = g.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0.00, '#1c4478');
  sky.addColorStop(0.28, '#32669c');
  sky.addColorStop(0.43, '#548ac0');
  sky.addColorStop(0.492, '#7faed6');
  sky.addColorStop(0.501, '#9fc2dc'); // crisp cool pale-azure directly at roofline (eliminates beige strip!)
  sky.addColorStop(0.535, '#9ea8ac');
  sky.addColorStop(0.72, '#8a8e8a');
  sky.addColorStop(1.00, '#686b68');
  g.fillStyle = sky; g.fillRect(0, 0, W, H);

  // Subtle compact solar halo
  const sunGlow = g.createRadialGradient(W * 0.62, H * 0.43, 8, W * 0.62, H * 0.43, 84);
  sunGlow.addColorStop(0.0, 'rgba(255,250,234,0.22)');
  sunGlow.addColorStop(0.55, 'rgba(248,240,220,0.06)');
  sunGlow.addColorStop(1.0, 'rgba(248,240,220,0)');
  g.fillStyle = sunGlow; g.fillRect(0, 0, W, H);

  // Crisp-edged sculpted 3D summer cumulus formations (sharp sunlit cauliflower silhouettes + cool blue-slate shaded undersides — ZERO soft cotton-wool airbrush blobs!)
  const nClouds = 15;
  for (let i = 0; i < nClouds; i++) {
    const cx = ((i + 0.25 + R() * 0.5) / nClouds) * W;
    const baseY = H * (0.405 + (i % 3) * 0.025 + R() * 0.015);
    const span = 24 + R() * 26;
    const nLobes = 9 + Math.floor(R() * 5);
    const lobes = [];
    for (let p = 0; p < nLobes; p++) {
      const u = (p / (nLobes - 1)) * 2.0 - 1.0;
      const dome = Math.max(0.18, 1.0 - u * u * 0.78);
      const r = (8.0 + R() * 9.5) * (0.55 + dome * 0.68);
      const px = cx + u * span + (R() - 0.5) * 7;
      const py = baseY - dome * (12 + R() * 14);
      lobes.push({ px, py, r });
    }
    // Paint each cumulus onto a tiny clipped shape with sharp crisp cumulus edges & distinct cool slate-blue shaded base + sunlit cream top!
    for (const wxOff of [-W, 0, W]) {
      g.save();
      g.beginPath();
      for (const lb of lobes) {
        g.moveTo(lb.px + wxOff + lb.r * 1.15, lb.py);
        g.ellipse(lb.px + wxOff, lb.py, lb.r * 1.15, lb.r * 0.88, 0, 0, Math.PI * 2);
        // Flat base shelf lobe
        g.moveTo(lb.px + wxOff + lb.r * 1.25, baseY);
        g.ellipse(lb.px + wxOff, baseY, lb.r * 1.25, lb.r * 0.34, 0, 0, Math.PI * 2);
      }
      g.clip();
      // Vertical 3D cumulus lighting inside the crisp cloud silhouette: sunlit warm-cream top -> cool silver mid -> deep slate-blue flat underside!
      const cTop = baseY - 34;
      const cBot = baseY + 8;
      const cg = g.createLinearGradient(0, cTop, 0, cBot);
      cg.addColorStop(0.00, '#fffcf5');
      cg.addColorStop(0.38, '#f6f4ee');
      cg.addColorStop(0.68, '#c6d2df');
      cg.addColorStop(0.88, '#8ea4bc');
      cg.addColorStop(1.00, '#6e86a2');
      g.fillStyle = cg;
      g.fillRect(cx + wxOff - span * 2.2, cTop - 16, span * 4.4, (cBot - cTop) + 28);
      // Internal sculptural cauliflower shadows & sunlit crest highlights (sharp volumetric structure!)
      for (const lb of lobes) {
        const x = lb.px + wxOff, y = lb.py;
        // Shaded lower-right fold of each lobe
        const sg = g.createRadialGradient(x + lb.r * 0.28, y + lb.r * 0.34, lb.r * 0.12, x + lb.r * 0.15, y + lb.r * 0.25, lb.r * 0.95);
        sg.addColorStop(0.0, 'rgba(92,114,142,0.52)');
        sg.addColorStop(0.65, 'rgba(128,148,172,0.22)');
        sg.addColorStop(1.0, 'rgba(128,148,172,0)');
        g.fillStyle = sg; g.beginPath(); g.arc(x + lb.r * 0.15, y + lb.r * 0.25, lb.r * 0.95, 0, Math.PI * 2); g.fill();
        // Crisp sunlit upper-left cauliflower crown rim
        const hg = g.createRadialGradient(x - lb.r * 0.26, y - lb.r * 0.30, lb.r * 0.08, x - lb.r * 0.18, y - lb.r * 0.22, lb.r * 0.78);
        hg.addColorStop(0.0, 'rgba(255,254,249,0.92)');
        hg.addColorStop(0.62, 'rgba(255,252,244,0.48)');
        hg.addColorStop(1.0, 'rgba(255,252,244,0)');
        g.fillStyle = hg; g.beginPath(); g.arc(x - lb.r * 0.18, y - lb.r * 0.22, lb.r * 0.78, 0, Math.PI * 2); g.fill();
      }
      g.restore();
    }
  }

  // Delicate crisp high-altitude sunlit cirrus wisps above the cumulus deck
  for (let i = 0; i < 18; i++) {
    const cx = R() * W, cy = H * (0.20 + R() * 0.16), len = 40 + R() * 75;
    g.strokeStyle = `rgba(248,250,254,${(0.14 + R() * 0.16).toFixed(2)})`;
    g.lineWidth = 1.5 + R() * 2.5;
    g.beginPath(); g.moveTo(cx, cy); g.quadraticCurveTo(cx + len * 0.5, cy - 3, cx + len, cy + 2); g.stroke();
  }

  const t = new THREE.CanvasTexture(c);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

function makeParisGlassTexture(tintHex = '#1a2a38', mode = 'dark') {
  if (!HAS_DOM) return null;
  const c = document.createElement('canvas');
  c.width = 512; c.height = 512;
  const g = c.getContext('2d');
  const R = makeRng(mode === 'warm' ? 194489 : mode === 'dormer' ? 194490 : 194488);
  g.fillStyle = tintHex;
  g.fillRect(0, 0, 512, 512);

  if (mode === 'dormer') {
    // Deep blue-grey reflective Parisian mansard/gable dormer glass with dark interior depth & crisp casement mullions (matches main windows — NEVER flat white!)
    const gr = g.createLinearGradient(0, 0, 0, 512);
    gr.addColorStop(0.0, '#2e465c');
    gr.addColorStop(0.45, '#1e2f40');
    gr.addColorStop(0.82, '#15212c');
    gr.addColorStop(1.0, '#0e161e');
    g.fillStyle = gr; g.fillRect(0, 0, 512, 512);
    // Subtle diagonal cool-sky glass reflection band + soft shadowed attic interior warmth
    const sg = g.createLinearGradient(40, 20, 440, 320);
    sg.addColorStop(0.0, 'rgba(138,176,206,0.28)');
    sg.addColorStop(0.45, 'rgba(104,142,174,0.14)');
    sg.addColorStop(1.0, 'rgba(20,32,44,0)');
    g.fillStyle = sg; g.fillRect(0, 0, 512, 512);
    const rm = g.createRadialGradient(256, 290, 16, 256, 290, 175);
    rm.addColorStop(0.0, 'rgba(128,112,92,0.22)');
    rm.addColorStop(1.0, 'rgba(12,18,24,0)');
    g.fillStyle = rm; g.fillRect(0, 0, 512, 512);
    // Crisp dark French dormer casement frame, central mullion, transom & slender glazing bars!
    g.fillStyle = 'rgba(26,30,34,0.92)';
    g.fillRect(0, 0, 512, 22); g.fillRect(0, 490, 512, 22);
    g.fillRect(0, 0, 22, 512); g.fillRect(490, 0, 22, 512);
    g.fillRect(244, 0, 24, 512);  // central vertical mullion
    g.fillRect(0, 236, 512, 20);  // mid horizontal transom
    g.fillStyle = 'rgba(38,44,50,0.78)';
    g.fillRect(0, 118, 512, 10); g.fillRect(0, 366, 512, 10);
  } else {
    // 2×2 Varied Parisian Apartment Window Mosaic!
    // Deep reflective interior rooms, delicate outer-edge sheer lace drapes (NEVER solid white glowing sheets!),
    // blue-sky reflections & crisp dark French casement muntins visible at EVERY scale (upper, ground-floor & slit windows!).
    const tiles = mode === 'warm'
      ? [
          { bgTop: '#324250', bgBot: '#181c20', roomCol: 'rgba(182,148,104,0.44)', skyAlpha: 0.34, curtain: 'both',  curtAlpha: 0.34, lit: true },
          { bgTop: '#3c5266', bgBot: '#1b222a', roomCol: 'rgba(164,140,108,0.36)', skyAlpha: 0.42, curtain: 'left',  curtAlpha: 0.30, lit: false },
          { bgTop: '#2c3a46', bgBot: '#161a1e', roomCol: 'rgba(192,152,98,0.46)',  skyAlpha: 0.36, curtain: 'right', curtAlpha: 0.32, lit: true },
          { bgTop: '#425a70', bgBot: '#1f2830', roomCol: 'rgba(154,138,114,0.32)', skyAlpha: 0.46, curtain: 'both',  curtAlpha: 0.28, lit: false },
        ]
      : [
          { bgTop: '#2a3e52', bgBot: '#121a22', roomCol: 'rgba(128,114,94,0.34)',  skyAlpha: 0.44, curtain: 'both',  curtAlpha: 0.32, lit: false },
          { bgTop: '#365068', bgBot: '#16202a', roomCol: 'rgba(164,136,96,0.40)',  skyAlpha: 0.38, curtain: 'left',  curtAlpha: 0.30, lit: true },
          { bgTop: '#243648', bgBot: '#101820', roomCol: 'rgba(116,108,96,0.30)',  skyAlpha: 0.48, curtain: 'right', curtAlpha: 0.30, lit: false },
          { bgTop: '#3d5872', bgBot: '#18222c', roomCol: 'rgba(148,130,102,0.38)', skyAlpha: 0.42, curtain: 'both',  curtAlpha: 0.28, lit: true },
        ];
    for (let ti = 0; ti < 4; ti++) {
      const tx = (ti % 2) * 256, ty = Math.floor(ti / 2) * 256;
      const spec = tiles[ti];
      g.save();
      g.beginPath(); g.rect(tx, ty, 256, 256); g.clip();

      // 1) Deep shadowed room + realistic cool-slate sky-reflection base gradient (NEVER fluorescent white!)
      const gr = g.createLinearGradient(tx, ty, tx, ty + 256);
      gr.addColorStop(0.0, spec.bgTop);
      gr.addColorStop(0.50, '#1e2c38');
      gr.addColorStop(1.0, spec.bgBot);
      g.fillStyle = gr; g.fillRect(tx, ty, 256, 256);

      // 2) Subtle warm interior ceiling/room depth behind the glass
      const rm = g.createRadialGradient(tx + 128, ty + 116, 10, tx + 128, ty + 128, 118);
      rm.addColorStop(0.0, spec.roomCol);
      rm.addColorStop(0.58, 'rgba(64,58,48,0.18)');
      rm.addColorStop(1.0, 'rgba(12,16,22,0)');
      g.fillStyle = rm; g.fillRect(tx, ty, 256, 256);
      g.fillStyle = 'rgba(14,16,18,0.42)';
      g.fillRect(tx + 68, ty + 148, 120, 108);
      if (spec.lit) {
        const lamp = g.createRadialGradient(tx + 128, ty + 92, 4, tx + 128, ty + 92, 46);
        lamp.addColorStop(0.0, 'rgba(232,196,134,0.42)');
        lamp.addColorStop(1.0, 'rgba(220,176,110,0)');
        g.fillStyle = lamp; g.fillRect(tx + 72, ty + 36, 112, 112);
      }

      // 3) Delicate translucent outer-edge lace curtains ("voilages", strictly outer 24% so narrow/ground windows NEVER clip white!)
      const drawCurtain = (fromRight) => {
        const cx0 = fromRight ? tx + 256 : tx;
        const cx1 = fromRight ? tx + 190 : tx + 66;
        const cg = g.createLinearGradient(cx0, ty, cx1, ty);
        cg.addColorStop(0.0, `rgba(214,208,192,${spec.curtAlpha})`);
        cg.addColorStop(0.55, `rgba(196,192,178,${(spec.curtAlpha * 0.48).toFixed(2)})`);
        cg.addColorStop(1.0, 'rgba(196,192,178,0)');
        g.fillStyle = cg;
        g.fillRect(fromRight ? tx + 188 : tx, ty, 68, 256);
        for (let px = 0; px < 54; px += 12) {
          const rx = fromRight ? tx + 250 - px : tx + 4 + px;
          g.fillStyle = `rgba(232,226,214,${(0.14 * (1 - px / 58)).toFixed(2)})`;
          g.fillRect(rx, ty, 3, 256);
        }
      };
      if (spec.curtain === 'both' || spec.curtain === 'left') drawCurtain(false);
      if (spec.curtain === 'both' || spec.curtain === 'right') drawCurtain(true);

      // 4) Realistic cerulean sky & warm limestone opposite-building reflection gradient
      const skyRef = g.createLinearGradient(tx, ty, tx + 256, ty + 256);
      skyRef.addColorStop(0.0, `rgba(148,184,218,${spec.skyAlpha})`);
      skyRef.addColorStop(0.40, `rgba(104,138,168,${(spec.skyAlpha * 0.45).toFixed(2)})`);
      skyRef.addColorStop(0.72, `rgba(176,162,138,${(spec.skyAlpha * 0.36).toFixed(2)})`);
      skyRef.addColorStop(1.0, 'rgba(24,34,44,0.16)');
      g.fillStyle = skyRef; g.fillRect(tx, ty, 256, 256);

      // Softened diagonal daylight glass reflection (authentic slightly dusty 1940 blown glass, NOT shiny mirror!)
      g.save();
      g.translate(tx + 128, ty + 128); g.rotate(-0.55); g.translate(-(tx + 128), -(ty + 128));
      const sg = g.createLinearGradient(0, ty + 54, 0, ty + 114);
      sg.addColorStop(0, 'rgba(205,224,238,0)');
      sg.addColorStop(0.5, `rgba(205,224,238,${(spec.skyAlpha * 0.22).toFixed(2)})`);
      sg.addColorStop(1, 'rgba(205,224,238,0)');
      g.fillStyle = sg; g.fillRect(tx - 80, ty + 54, 420, 60);
      g.restore();

      // Crisp dark-painted French casement mullions, transoms & perimeter sash frame (visible on EVERY ground, upper & slit window!)
      g.fillStyle = 'rgba(20,24,28,0.78)';
      g.fillRect(tx, ty, 256, 7); g.fillRect(tx, ty + 249, 256, 7);
      g.fillRect(tx, ty, 7, 256); g.fillRect(tx + 249, ty, 7, 256);
      g.fillRect(tx + 124, ty, 8, 256);
      g.fillRect(tx, ty + 82, 256, 6);
      g.fillRect(tx, ty + 168, 256, 6);
      g.fillStyle = 'rgba(180,194,208,0.18)';
      g.fillRect(tx + 132, ty, 2, 256);
      g.fillRect(tx, ty + 88, 256, 2);
      g.restore();
    }
  }

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1.35, 1.15);
  t.anisotropy = 8;
  return t;
}

/**
 * High-res (1024×1024) weathered Parisian granite-sett cobblestone + grime + dampness PBR set for the outer apron.
 */
function makeParisApronCobblePBR() {
  if (!HAS_DOM) return {};
  const S = 1024;
  const cD = document.createElement('canvas'); cD.width = cD.height = S;
  const gD = cD.getContext('2d');
  const cN = document.createElement('canvas'); cN.width = cN.height = S;
  const gN = cN.getContext('2d');
  const cR = document.createElement('canvas'); cR.width = cR.height = S;
  const gR = cR.getContext('2d');
  const R = makeRng(194499);

  // Dark earthy mortar bed between granite setts
  gD.fillStyle = '#3f3b35'; gD.fillRect(0, 0, S, S);
  gN.fillStyle = 'rgb(128,128,255)'; gN.fillRect(0, 0, S, S);
  gR.fillStyle = 'rgb(235,235,235)'; gR.fillRect(0, 0, S, S);

  const rows = 32, cols = 20;
  const rh = S / rows, cw = S / cols;
  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (cw * 0.5);
    for (let c = -1; c <= cols; c++) {
      const x = c * cw + offset + (R() - 0.5) * 3;
      const y = r * rh + (R() - 0.5) * 2;
      const w = cw - 5 + (R() - 0.5) * 3;
      const h = rh - 5 + (R() - 0.5) * 2;
      // Authentic Parisian grey/blue-grey/warm-buff porphyry granite setts!
      const tone = 106 + Math.floor(R() * 44);
      const warm = Math.floor((R() - 0.45) * 18);
      const blue = Math.floor((R() - 0.45) * 14);
      const rr = Math.min(255, Math.max(50, tone + warm));
      const gg = Math.min(255, Math.max(50, tone + Math.floor(warm * 0.5)));
      const bb = Math.min(255, Math.max(50, tone + blue));
      gD.fillStyle = `rgb(${rr},${gg},${bb})`;
      gD.fillRect(x + 2, y + 2, w, h);
      // Slight worn highlight crown on each stone
      gD.fillStyle = 'rgba(255,250,240,0.08)';
      gD.fillRect(x + 4, y + 4, w - 4, h * 0.45);
      // Domed stone normal bevels
      gN.fillStyle = 'rgb(128,170,242)'; gN.fillRect(x + 2, y + 2, w, 4);
      gN.fillStyle = 'rgb(128,86,242)';  gN.fillRect(x + 2, y + h - 2, w, 4);
      gN.fillStyle = 'rgb(88,128,242)';  gN.fillRect(x + 2, y + 2, 4, h);
      gN.fillStyle = 'rgb(168,128,242)'; gN.fillRect(x + w - 2, y + 2, 4, h);
      // Varied foot/wheel-polished stone roughness
      const rv = Math.round(140 + R() * 65);
      gR.fillStyle = `rgb(${rv},${rv},${rv})`;
      gR.fillRect(x + 2, y + 2, w, h);
    }
  }
  // Broad overview-legible Parisian street paving variation: dark granite carriageways, worn wheel-lanes & lighter stone curb bands!
  for (let i = 0; i < 85; i++) {
    const mx = R() * S, my = R() * S, mr = 36 + R() * 115;
    const damp = R() < 0.36;
    const gr = gD.createRadialGradient(mx, my, 4, mx, my, mr);
    gr.addColorStop(0, damp ? 'rgba(22,25,30,0.40)' : (R() < 0.5 ? 'rgba(66,58,48,0.28)' : 'rgba(182,176,164,0.24)'));
    gr.addColorStop(1, 'rgba(30,28,26,0)');
    gD.fillStyle = gr;
    gD.beginPath(); gD.arc(mx, my, mr, 0, Math.PI * 2); gD.fill();
    if (damp) {
      const grR = gR.createRadialGradient(mx, my, 4, mx, my, mr * 0.75);
      grR.addColorStop(0, 'rgba(38,38,38,0.85)');
      grR.addColorStop(1, 'rgba(150,150,150,0)');
      gR.fillStyle = grR;
      gR.beginPath(); gR.arc(mx, my, mr * 0.75, 0, Math.PI * 2); gR.fill();
    }
  }
  for (const bandY of [0, 512]) {
    gD.fillStyle = 'rgba(28,30,34,0.22)'; gD.fillRect(0, bandY + 120, S, 240);
    gD.fillStyle = 'rgba(206,200,188,0.18)'; gD.fillRect(0, bandY + 96, S, 24);
    gD.fillStyle = 'rgba(206,200,188,0.18)'; gD.fillRect(0, bandY + 360, S, 24);
  }

  // Bold overview-legible Parisian outer-district urban paving: dark cobbled streets, pale granite sidewalks & coarse setts!
  const wrap = (canvas, srgb) => {
    const t = new THREE.CanvasTexture(canvas);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(22, 12);
    t.anisotropy = 8;
    return t;
  };
  return {
    map: wrap(cD, true),
    normalMap: wrap(cN, false),
    roughnessMap: wrap(cR, false),
  };
}

/**
 * Clone a Shadow Six shared dressingMaterial, apply a Paris 1944 tint / normal-depth / roughness,
 * and re-attach Shadow Six's world-space `antiTile` macro weathering (coal-smoke drift, rain streaks, rising damp).
 */
function tintedDressing(baseName, colorHex, opts = {}) {
  const base = dressingMaterial(baseName);
  const m = base.clone();
  m.color = new THREE.Color(colorHex);
  if (opts.roughness != null) m.roughness = opts.roughness;
  if (opts.metalness != null) m.metalness = opts.metalness;
  if (opts.emissive != null) m.emissive = new THREE.Color(opts.emissive);
  if (opts.emissiveIntensity != null) m.emissiveIntensity = opts.emissiveIntensity;
  if (opts.normalScale != null && m.normalScale) m.normalScale.set(opts.normalScale, opts.normalScale);
  if (opts.aoIntensity != null) m.aoMapIntensity = opts.aoIntensity;
  m.name = `paris:${opts.name || baseName}`;
  // Re-attach world-space antiTile weathering with stronger occupied-Paris 1944 patina & surface variation!
  if (HAS_DOM && opts.noAntiTile !== true) {
    const lib = dressingTextureSet(baseName);
    m.onBeforeCompile = () => {};
    m.customProgramCacheKey = () => '';
    antiTile(m, { lib, macro: opts.macro ?? 1.45 });
  }
  return m;
}

/** Resolve a Blender GLB material name to a high-detail 1944 weathered Shadow Six PBR material. */
export function parisMaterial(rawName) {
  const key = String(rawName || 'stone_limestone').replace(/\.\d+$/, '');
  if (MAT_CACHE.has(key)) return MAT_CACHE.get(key);
  let m;
  switch (key) {
    // 1940s "Brun Tour Eiffel" weathered riveted wrought iron
    // (art pass 1: the shared chipped 'steel' sheet read as speckled cork / timber on the tower's girders; now painted
    // riveted puddle iron — layered brun-jaune paint, rust weeping and soot drips down the members, chips to bare iron —
    // in the same three tints)
    case 'eiffel_iron':
    case 'eiffel_dark':
    case 'eiffel_deck': {
      const spec = {
        eiffel_iron: [0xa28364, 0.30],
        eiffel_dark: [0x765e47, 0.34],
        eiffel_deck: [0x928470, 0.20],
      }[key];
      const pbr = paintedIronSet({ seed: 19440825, rivets: 5, chips: 70, streaks: 64, rust: 0.20, soot: 0.18 });
      m = new THREE.MeshStandardMaterial({
        color: spec[0], ...pbr, normalScale: new THREE.Vector2(0.9, 0.9),
        roughness: 1.0, metalness: spec[1], name: `paris:${key}`,
      });
      if (HAS_DOM) antiTile(m, { kind: 'shift', rot: 0, macro: 1.5, grime: 0.35 });
      break;
    }
    // Rich 10-tone weathered 1940 pre-Malraux Parisian facade palette (André Zucca Agfacolor coal-smoke patina!)
    case 'stone_limestone':
      // Gentle warm sky-bounce ambient floor keeps shaded right-row Haussmann facades in r42-04 legible instead of near-black!
      m = tintedDressing('ashlar', 0xdfd3bc, { roughness: 0.87, metalness: 0.0, normalScale: 1.65, aoIntensity: 1.0, emissive: 0x2a251e, emissiveIntensity: 0.20, macro: 1.80, name: key });
      break;
    case 'stone_pale':
      m = tintedDressing('ashlar', 0xe9e0cd, { roughness: 0.83, metalness: 0.0, normalScale: 1.55, aoIntensity: 0.98, emissive: 0x26221c, emissiveIntensity: 0.16, macro: 1.65, name: key });
      break;
    case 'stone_warm':
      // Warm honeyed Parisian coursed ashlar limestone (replaces flat orange-brown sandstone panels!)
      m = tintedDressing('ashlar', 0xe2d5bc, { roughness: 0.86, metalness: 0.0, normalScale: 1.60, aoIntensity: 0.95, emissive: 0x26211a, emissiveIntensity: 0.16, macro: 1.75, name: key });
      break;
    case 'stone_aged':
      m = tintedDressing('ashlar', 0xb8af9e, { roughness: 0.91, metalness: 0.0, normalScale: 1.65, aoIntensity: 0.90, emissive: 0x24201a, emissiveIntensity: 0.20, macro: 1.75, name: key });
      break;
    case 'nd_stone_soot': {
      const pbr = makeCathedralStonePBR('soot');
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, ...pbr, normalScale: new THREE.Vector2(1.75, 1.75),
        roughness: 0.94, metalness: 0.0, name: 'paris:nd_stone_soot',
      });
      break;
    }
    case 'nd_stone_mid': {
      const pbr = makeCathedralStonePBR('mid');
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, ...pbr, normalScale: new THREE.Vector2(1.65, 1.65),
        roughness: 0.88, metalness: 0.0, name: 'paris:nd_stone_mid',
      });
      break;
    }
    case 'nd_stone_pale': {
      const pbr = makeCathedralStonePBR('pale');
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, ...pbr, normalScale: new THREE.Vector2(1.55, 1.55),
        roughness: 0.82, metalness: 0.0, name: 'paris:nd_stone_pale',
      });
      break;
    }
    case 'bridge_pier':
      // Bright weathered Lutetian limestone bridge cutwaters & voussoirs catching reflected Seine river bounce (ZERO black waterline or diagonal blotch!)
      m = tintedDressing('ashlar', 0xd6cbb6, { roughness: 0.86, metalness: 0.0, normalScale: 1.48, aoIntensity: 0.62, emissive: 0x3b352a, emissiveIntensity: 0.30, macro: 1.40, name: key });
      break;
    case 'stone_dark':
      // Warm weathered Parisian grey-beige dressed ground-floor rubble (lifted out of near-black so street shadow keeps clear stone & mortar detail!)
      m = tintedDressing('rubble', 0xa69f92, { roughness: 0.90, metalness: 0.0, normalScale: 1.55, aoIntensity: 0.68, emissive: 0x28251f, emissiveIntensity: 0.24, macro: 1.60, name: key });
      break;
    case 'bridge_soffit': {
      // Dedicated arch-following coursed Lutetian limestone voussoir barrel vault with warm Seine river bounce (matching quay stone on side arches!)
      const pbr = makeBridgeSoffitPBR();
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, ...pbr, normalScale: new THREE.Vector2(1.85, 1.85),
        roughness: 0.89, metalness: 0.0, emissive: 0x625849, emissiveIntensity: 0.30, name: 'paris:bridge_soffit',
      });
      break;
    }
    case 'bridge_soffit_rib': {
      // Pale warm river-lit Lutetian limestone vault rib — matches/lifts slightly above bridge_soffit so arch ribs NEVER read as dark bands!
      m = tintedDressing('plasterRough', 0xe6dcc8, {
        roughness: 0.88, metalness: 0.0, normalScale: 0.95, aoIntensity: 0.35,
        emissive: 0x625849, emissiveIntensity: 0.32, macro: 1.4, name: key,
      });
      break;
    }
    case 'barge_tarp': {
      const pbr = makeBargeTarpPBR();
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, ...pbr, normalScale: new THREE.Vector2(1.40, 1.40),
        roughness: 0.90, metalness: 0.0, name: 'paris:barge_tarp',
      });
      break;
    }
    case 'stone_trim':
      m = tintedDressing('plasterRough', 0xe6dcc8, { roughness: 0.82, metalness: 0.0, normalScale: 1.35, macro: 1.55, name: key });
      break;
    case 'plaster_cream':
      m = tintedDressing('limewash', 0xded2b8, { roughness: 0.89, metalness: 0.0, normalScale: 1.55, aoIntensity: 1.05, macro: 1.80, name: key });
      break;
    case 'plaster_grey':
      m = tintedDressing('plasterRough', 0xb6b0a4, { roughness: 0.92, metalness: 0.0, normalScale: 1.60, aoIntensity: 1.1, macro: 1.85, name: key });
      break;
    case 'plaster_ochre':
      m = tintedDressing('adobe', 0xd4ae7a, { roughness: 0.90, metalness: 0.0, normalScale: 1.60, aoIntensity: 1.05, macro: 1.80, name: key });
      break;
    case 'plaster_rose':
      m = tintedDressing('plasterRough', 0xc9967c, { roughness: 0.90, metalness: 0.0, normalScale: 1.60, aoIntensity: 1.05, macro: 1.80, name: key });
      break;
    case 'paris_brick': {
      const pbr = makeParisBrickPBR(19);
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, ...pbr, normalScale: new THREE.Vector2(2.1, 2.1),
        roughness: 1.0, metalness: 0.0, name: 'paris:paris_brick',
      });
      if (HAS_DOM) antiTile(m, { kind: 'shift', macro: 1.65 });
      break;
    }
    case 'arc_terrace': {
      const pbr = makeArcTerracePBR();
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, ...pbr, normalScale: new THREE.Vector2(1.9, 1.9),
        roughness: 0.85, metalness: 0.0, name: 'paris:arc_terrace',
      });
      break;
    }
    case 'quay_granite': {
      const pbr = makeQuayGranitePBR();
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, ...pbr, normalScale: new THREE.Vector2(1.95, 1.95),
        roughness: 0.86, metalness: 0.02, name: 'paris:quay_granite',
      });
      if (HAS_DOM) antiTile(m, { kind: 'shift', macro: 1.45 });
      break;
    }
    case 'wood_timber':
      m = tintedDressing('beam', 0x4a3522, { roughness: 0.88, metalness: 0.0, normalScale: 1.65, macro: 1.5, name: key });
      break;
    case 'stone_cobble':
      m = tintedDressing('cobble', 0x9b968d, { roughness: 0.88, metalness: 0.0, normalScale: 1.55, aoIntensity: 1.0, macro: 1.65, name: key });
      break;
    case 'bridge_pave': {
      // Dedicated BOLD, high-contrast irregular Parisian granite cobblestones ("pavés") for ALL 8 Seine bridge decks!
      const S = 1024;
      const c = document.createElement('canvas'); c.width = c.height = S;
      const g = c.getContext('2d');
      const cn = document.createElement('canvas'); cn.width = cn.height = S;
      const gn = cn.getContext('2d');
      const Rb = makeRng(194462);
      g.fillStyle = '#201e1b'; g.fillRect(0, 0, S, S); // deep dark recessed mortar bed
      gn.fillStyle = 'rgb(128,128,255)'; gn.fillRect(0, 0, S, S);
      const rows = 9;
      const rh = S / rows;
      // Wide irregular natural Parisian granite palette (charcoal, warm grey, cool slate, pale granite)
      const tones = ['#6e6a62', '#8c867c', '#58554f', '#9a9386', '#78736a', '#625e57', '#a29b8e', '#726e68'];
      for (let r = 0; r < rows; r++) {
        let curX = -((r % 2) * 48 + Math.floor(Rb() * 28));
        const yBase = Math.round(r * rh);
        const hCourse = Math.round(rh) - 10;
        while (curX < S) {
          const cw = 82 + Math.floor(Rb() * 44); // visibly irregular cobble lengths!
          const jx = curX + 5;
          const jy = yBase + 5 + Math.floor((Rb() - 0.5) * 4);
          const w = cw - 10;
          const h = hCourse - Math.floor(Rb() * 4);
          // Rounded weathered granite sett block
          g.fillStyle = tones[Math.floor(Rb() * tones.length)];
          g.beginPath();
          g.roundRect(jx, jy, w, h, 8);
          g.fill();
          // Subtle inner stone mottling
          g.fillStyle = Rb() < 0.5 ? 'rgba(22,20,18,0.16)' : 'rgba(232,226,214,0.14)';
          g.fillRect(jx + 8, jy + 8, w - 16, h * 0.45);
          // Bold sunlit upper bevel highlight + deep lower shadow per cobble
          g.fillStyle = 'rgba(244,238,224,0.34)'; g.fillRect(jx + 4, jy + 2, w - 8, 7);
          g.fillStyle = 'rgba(18,16,14,0.48)';    g.fillRect(jx + 4, jy + h - 8, w - 8, 8);
          g.fillStyle = 'rgba(244,238,224,0.18)'; g.fillRect(jx + 2, jy + 4, 6, h - 8);
          g.fillStyle = 'rgba(18,16,14,0.34)';    g.fillRect(jx + w - 7, jy + 4, 7, h - 8);
          // Deep tangent-space normal bevels so every individual sett pops under sunlight from above!
          gn.fillStyle = 'rgb(128,214,218)'; gn.fillRect(jx + 2, jy, w - 4, 11);
          gn.fillStyle = 'rgb(128,42,218)';  gn.fillRect(jx + 2, jy + h - 11, w - 4, 11);
          gn.fillStyle = 'rgb(44,128,218)';  gn.fillRect(jx, jy + 2, 10, h - 4);
          gn.fillStyle = 'rgb(212,128,218)'; gn.fillRect(jx + w - 10, jy + 2, 10, h - 4);
          curX += cw;
        }
      }
      // Subtle wheel-track wear & stone grit speckles
      for (let i = 0; i < 5500; i++) {
        g.fillStyle = Rb() < 0.55 ? 'rgba(24,22,18,0.16)' : 'rgba(228,222,210,0.14)';
        g.fillRect(Rb() * S, Rb() * S, 2 + Rb() * 5, 2 + Rb() * 5);
      }
      const diff = new THREE.CanvasTexture(c);
      diff.colorSpace = THREE.SRGBColorSpace; diff.wrapS = diff.wrapT = THREE.RepeatWrapping; diff.anisotropy = 8;
      const nor = new THREE.CanvasTexture(cn);
      nor.wrapS = nor.wrapT = THREE.RepeatWrapping; nor.anisotropy = 8;
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, map: diff, normalMap: nor, normalScale: new THREE.Vector2(2.6, 2.6),
        roughness: 0.86, metalness: 0.02, name: 'paris:bridge_pave',
      });
      if (HAS_DOM) antiTile(m, { kind: 'shift', macro: 1.45 });
      break;
    }
    case 'arc_relief':
    case 'arc_frieze': {
      // Rich weathered Lutetian carved limestone bas-relief & continuous triumphal frieze (matches Arc masonry — ZERO white billboards!)
      const W = 512, H = key === 'arc_frieze' ? 256 : 512;
      const c = document.createElement('canvas'); c.width = W; c.height = H;
      const g = c.getContext('2d');
      const cn = document.createElement('canvas'); cn.width = W; cn.height = H;
      const gn = cn.getContext('2d');
      const Ra = makeRng(key === 'arc_frieze' ? 194497 : 194498);
      // Warm weathered Parisian Lutetian limestone recessed shadow field
      g.fillStyle = '#8b806a'; g.fillRect(0, 0, W, H);
      gn.fillStyle = 'rgb(128,128,255)'; gn.fillRect(0, 0, W, H);
      // Heavy recessed ashlar molding frame + stone weather mottling
      for (let i = 0; i < 65; i++) {
        const mx = Ra() * W, my = Ra() * H, mr = 18 + Ra() * 56;
        const gr = g.createRadialGradient(mx, my, 2, mx, my, mr);
        gr.addColorStop(0, Ra() < 0.55 ? 'rgba(54,48,38,0.22)' : 'rgba(182,170,146,0.16)');
        gr.addColorStop(1, 'rgba(90,82,68,0)');
        g.fillStyle = gr; g.beginPath(); g.arc(mx, my, mr, 0, Math.PI * 2); g.fill();
      }
      g.strokeStyle = '#5c5344'; g.lineWidth = 14; g.strokeRect(7, 7, W - 14, H - 14);
      g.strokeStyle = '#b4a890'; g.lineWidth = 4;  g.strokeRect(18, 18, W - 36, H - 36);
      // Dynamic sculpted classical Napoleonic cavalry, winged figures & standards in warm carved limestone!
      const nFigs = key === 'arc_frieze' ? 16 : 9;
      const step = (W - 56) / nFigs;
      for (let i = 0; i < nFigs; i++) {
        const fx = 28 + i * step + step * 0.5;
        const fh = H * (0.44 + (i % 3) * 0.10);
        const fy = H - 28 - fh;
        // Deep undercut relief shadow cast down-right
        g.fillStyle = 'rgba(42,36,28,0.62)';
        g.beginPath();
        g.ellipse(fx + 5, fy + fh * 0.54, step * 0.36, fh * 0.48, (i % 2 === 0 ? -0.14 : 0.14), 0, Math.PI * 2);
        g.fill();
        // Warm carved limestone warrior/horseman torso, flowing cloak & sculpted head
        g.fillStyle = '#b6aa92';
        g.beginPath();
        g.ellipse(fx, fy + fh * 0.55, step * 0.30, fh * 0.42, (i % 2 === 0 ? -0.14 : 0.14), 0, Math.PI * 2);
        g.fill();
        g.fillStyle = '#c4b89f';
        g.beginPath(); g.arc(fx - 2, fy + step * 0.28, step * 0.20, 0, Math.PI * 2); g.fill();
        // Sculpted normal relief bump for directional sunlight
        gn.fillStyle = 'rgb(186,168,218)';
        gn.beginPath(); gn.ellipse(fx, fy + fh * 0.50, step * 0.30, fh * 0.44, 0, 0, Math.PI * 2); gn.fill();
        gn.fillStyle = 'rgb(74,90,218)';
        gn.fillRect(fx + step * 0.22, fy + 10, 6, fh - 16);
        if (i % 2 === 1) { // Diagonal sculpted imperial eagle banner / wing
          g.strokeStyle = '#c0b49a'; g.lineWidth = 5;
          g.beginPath(); g.moveTo(fx - 6, fy + fh * 0.55); g.lineTo(fx + 18, fy - 4); g.stroke();
        }
      }
      // Carved classical Latin battle-inscription frieze lines along upper stone tablet
      if (key === 'arc_relief') {
        g.fillStyle = '#6e6452'; g.fillRect(24, 24, W - 48, 72);
        g.strokeStyle = '#50483a'; g.lineWidth = 3; g.strokeRect(24, 24, W - 48, 72);
        g.fillStyle = '#b8ac94';
        for (let r = 0; r < 3; r++) {
          for (let lx = 38; lx < W - 44; lx += 14) {
            if (Ra() < 0.80) g.fillRect(lx, 34 + r * 18, 9, 8);
          }
        }
      }
      const diff = new THREE.CanvasTexture(c);
      diff.colorSpace = THREE.SRGBColorSpace; diff.wrapS = diff.wrapT = THREE.RepeatWrapping; diff.anisotropy = 8;
      const nor = new THREE.CanvasTexture(cn);
      nor.wrapS = nor.wrapT = THREE.RepeatWrapping; nor.anisotropy = 8;
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, map: diff, normalMap: nor, normalScale: new THREE.Vector2(2.2, 2.2),
        roughness: 0.86, metalness: 0.0, name: `paris:${key}`,
      });
      break;
    }
    case 'paris_sidewalk_pave': {
      const pbr = makeSidewalkPavePBR();
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, ...pbr, normalScale: new THREE.Vector2(1.45, 1.45),
        roughness: 1.0, metalness: 0.02, name: 'paris:sidewalk_pave',
      });
      if (HAS_DOM) antiTile(m, { kind: 'shift', macro: 1.40 });
      break;
    }
    case 'stone_curb': {
      const pbr = makeGraniteCurbPBR();
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, ...pbr, normalScale: new THREE.Vector2(1.45, 1.45),
        roughness: 0.84, metalness: 0.02, name: 'paris:stone_curb',
      });
      break;
    }
    // Iconic 1940 Paris roofs: directional coursed Angers slate, standing-seam cathedral lead & standing-seam Parisian zinc
    // (kind: 'shift', rot: 0 preserves true course/standing-seam orientation — ZERO crumpled-foil Voronoi rotation!)
    case 'roof_slate': {
      const pbr = makeSlateRoofPBR(19);
      m = new THREE.MeshStandardMaterial({
        color: 0xdce4f0, ...pbr, normalScale: new THREE.Vector2(1.60, 1.60),
        roughness: 1.0, metalness: 0.08, emissive: 0x1c2534, emissiveIntensity: 0.24, name: `paris:${key}`,
      });
      if (HAS_DOM) antiTile(m, { kind: 'shift', rot: 0, macro: 1.35, grime: 0.05 });
      break;
    }
    case 'roof_zinc': {
      const pbr = makeZincRoofPBR('#4c5f70', '#141c24', '#9eb2c2', 11);
      for (const t of [pbr.map, pbr.normalMap, pbr.roughnessMap]) if (t) t.repeat.set(1.65, 1.65);
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, ...pbr, normalScale: new THREE.Vector2(1.75, 1.75),
        roughness: 1.0, metalness: 0.24, name: `paris:${key}`,
      });
      if (HAS_DOM) antiTile(m, { kind: 'shift', rot: 0, macro: 1.35, grime: 0.06 });
      break;
    }
    case 'roof_zinc_mid': {
      const pbr = makeZincRoofPBR('#384756', '#10161e', '#8498a8', 17);
      for (const t of [pbr.map, pbr.normalMap, pbr.roughnessMap]) if (t) t.repeat.set(1.65, 1.65);
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, ...pbr, normalScale: new THREE.Vector2(1.75, 1.75),
        roughness: 1.0, metalness: 0.24, name: `paris:${key}`,
      });
      if (HAS_DOM) antiTile(m, { kind: 'shift', rot: 0, macro: 1.35, grime: 0.06 });
      break;
    }
    case 'roof_zinc_pale': {
      // Weathered Parisian silver-pewter zinc with unmistakable raised standing-seam bays & staggered horizontal lap courses!
      const pbr = makeZincRoofPBR('#6b7986', '#222c36', '#c2d0da', 23, 1.35);
      for (const t of [pbr.map, pbr.normalMap, pbr.roughnessMap]) if (t) t.repeat.set(1.65, 1.65);
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, ...pbr, normalScale: new THREE.Vector2(1.80, 1.80),
        roughness: 1.0, metalness: 0.22, name: `paris:${key}`,
      });
      if (HAS_DOM) antiTile(m, { kind: 'shift', rot: 0, macro: 1.40, grime: 0.07 });
      break;
    }
    case 'roof_zinc_warm': {
      const pbr = makeZincRoofPBR('#6f6556', '#24201a', '#b8ac9a', 29);
      for (const t of [pbr.map, pbr.normalMap, pbr.roughnessMap]) if (t) t.repeat.set(1.65, 1.65);
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, ...pbr, normalScale: new THREE.Vector2(1.70, 1.70),
        roughness: 1.0, metalness: 0.22, name: `paris:${key}`,
      });
      if (HAS_DOM) antiTile(m, { kind: 'shift', rot: 0, macro: 1.35, grime: 0.06 });
      break;
    }
    case 'roof_zinc_patina': {
      // Authentic oxidized sage-verdigris Parisian copper/lead patina (used on Viollet-le-Duc Flèche openwork & Apostle canopies!)
      const pbr = makeZincRoofPBR('#6a9282', '#38564c', '#a2c6b8', 47);
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, ...pbr, normalScale: new THREE.Vector2(1.15, 1.15),
        roughness: 0.92, metalness: 0.24, emissive: 0x22362e, emissiveIntensity: 0.22, name: `paris:${key}`,
      });
      if (HAS_DOM) antiTile(m, { kind: 'shift', rot: 0, macro: 1.35, grime: 0.04 });
      break;
    }
    case 'fleche_lead': {
      // Weathered silver-blue Parisian cathedral lead sheathing for Notre-Dame's Viollet-le-Duc Flèche (NEVER dark charcoal/black!)
      const pbr = makeZincRoofPBR('#889aa8', '#4a5a68', '#c0d0dc', 53);
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, ...pbr, normalScale: new THREE.Vector2(1.20, 1.20),
        roughness: 0.84, metalness: 0.30, emissive: 0x2a343e, emissiveIntensity: 0.24, name: 'paris:fleche_lead',
      });
      break;
    }
    case 'roof_lead': {
      // Authentic Notre-Dame cathedral standing-seam lead ("Couverture en plomb à tasseaux"):
      // Crisp parallel raised vertical lead batten rolls, staggered horizontal soldered laps & subtle oxidized pewter patina (ZERO crumpled foil!)
      if (HAS_DOM) {
        const S = 1024;
        const cD = document.createElement('canvas'); cD.width = cD.height = S;
        const cN = document.createElement('canvas'); cN.width = cN.height = S;
        const cR = document.createElement('canvas'); cR.width = cR.height = S;
        const gD = cD.getContext('2d'), gN = cN.getContext('2d'), gR = cR.getContext('2d');
        const Rl = makeRng(19440837);
        gD.fillStyle = '#5e6b78'; gD.fillRect(0, 0, S, S);
        gN.fillStyle = 'rgb(128,128,255)'; gN.fillRect(0, 0, S, S);
        gR.fillStyle = 'rgb(168,168,168)'; gR.fillRect(0, 0, S, S);
        const nBays = 8;
        const bayW = S / nBays;
        for (let b = 0; b < nBays; b++) {
          const bx = Math.round(b * bayW);
          const bw = Math.round((b + 1) * bayW) - bx;
          // Bold mipmap-proof coursed cathedral lead-slate plates (staggered horizontal sheet courses + raised vertical battens clearly visible at Shot 07 distance!)
          const nCourses = 8;
          const ch = S / nCourses;
          const cOff = (b % 2) * Math.round(ch * 0.5);
          for (let ci = -1; ci <= nCourses; ci++) {
            const cy = Math.round(ci * ch - cOff);
            const h = Math.round(ch);
            const dv = Math.round((Rl() - 0.5) * 40);
            const cr = 74 + dv, cg = 86 + dv, cb = 100 + dv;
            const plateGrad = gD.createLinearGradient(bx, cy, bx, cy + h);
            plateGrad.addColorStop(0.0, `rgb(${Math.max(18, cr - 18)},${Math.max(22, cg - 18)},${Math.max(28, cb - 16)})`);
            plateGrad.addColorStop(0.32, `rgb(${cr},${cg},${cb})`);
            plateGrad.addColorStop(0.88, `rgb(${Math.min(180, cr + 16)},${Math.min(192, cg + 16)},${Math.min(208, cb + 18)})`);
            plateGrad.addColorStop(1.0, `rgb(${Math.max(12, cr - 28)},${Math.max(16, cg - 28)},${Math.max(22, cb - 26)})`);
            gD.fillStyle = plateGrad; gD.fillRect(bx + 8, cy + 1, bw - 10, h - 2);
            // Bold horizontal lead-plate soldered overlap shadow & bright bevel lip!
            gD.fillStyle = 'rgba(10,14,20,0.86)'; gD.fillRect(bx + 6, cy + h - 7, bw - 8, 7);
            gD.fillStyle = 'rgba(208,220,234,0.52)'; gD.fillRect(bx + 7, cy + h - 10, bw - 10, 3);
            gN.fillStyle = 'rgb(128,42,216)'; gN.fillRect(bx + 6, cy + h - 8, bw - 8, 8);
            gN.fillStyle = 'rgb(128,210,224)'; gN.fillRect(bx + 6, cy, bw - 8, 5);
            const rv = Math.round(145 + Rl() * 52);
            gR.fillStyle = `rgb(${rv},${rv},${rv})`; gR.fillRect(bx + 12, cy + 2, bw - 14, h - 4);
          }

          // Bold raised standing-seam lead batten roll (tasseau) at left edge of every bay
          gD.fillStyle = 'rgba(10,14,20,0.90)'; gD.fillRect(bx, 0, 8, S);
          gD.fillStyle = 'rgba(206,218,232,0.74)'; gD.fillRect(bx + 8, 0, 8, S);
          gD.fillStyle = 'rgba(14,20,28,0.68)'; gD.fillRect(bx + 16, 0, 5, S);
          gN.fillStyle = 'rgb(34,128,208)'; gN.fillRect(bx, 0, 8, S);
          gN.fillStyle = 'rgb(222,128,208)'; gN.fillRect(bx + 8, 0, 8, S);
          gN.fillStyle = 'rgb(74,128,232)'; gN.fillRect(bx + 16, 0, 5, S);
          gR.fillStyle = 'rgb(112,112,112)'; gR.fillRect(bx + 6, 0, 9, S);
        }
        // Subtle toroidal oxidized lead patina washes (gentle — preserves clean standing-seam architectural lines!)
        for (let i = 0; i < 42; i++) {
          const x = Rl() * S, y = Rl() * S, rad = 42 + Rl() * 110;
          const pick = Rl();
          const a = (0.045 + Rl() * 0.05).toFixed(3);
          const col = pick < 0.45 ? '160,172,184' : pick < 0.85 ? '36,44,54' : '102,114,108';
          for (const ox of [-S, 0, S]) {
            for (const oy of [-S, 0, S]) {
              if (x + ox + rad < 0 || x + ox - rad > S || y + oy + rad < 0 || y + oy - rad > S) continue;
              const gr = gD.createRadialGradient(x + ox, y + oy, 6, x + ox, y + oy, rad);
              gr.addColorStop(0, `rgba(${col},${a})`);
              gr.addColorStop(1, `rgba(${col},0)`);
              gD.fillStyle = gr; gD.beginPath(); gD.arc(x + ox, y + oy, rad, 0, Math.PI * 2); gD.fill();
            }
          }
        }
        const map = new THREE.CanvasTexture(cD); map.colorSpace = THREE.SRGBColorSpace;
        const normalMap = new THREE.CanvasTexture(cN);
        const roughnessMap = new THREE.CanvasTexture(cR);
        for (const t of [map, normalMap, roughnessMap]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1.5, 1.5); t.anisotropy = 8; }
        m = new THREE.MeshStandardMaterial({
          color: 0xffffff, map, normalMap, roughnessMap, normalScale: new THREE.Vector2(1.85, 1.85),
          roughness: 0.88, metalness: 0.28, name: `paris:${key}`,
        });
        antiTile(m, { kind: 'shift', rot: 0, macro: 1.25, grime: 0.05 });
      } else {
        m = new THREE.MeshStandardMaterial({ color: 0x5d6976, roughness: 0.82, metalness: 0.34, name: `paris:${key}` });
      }
      break;
    }
    case 'roof_lead_trim': {
      const pbr = makeRoofFlashingPBR();
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, ...pbr, normalScale: new THREE.Vector2(1.35, 1.35),
        roughness: 0.56, metalness: 0.36, name: `paris:${key}`,
      });
      break;
    }
    case 'roof_clay_aged': {
      const pbr = makeClayTileRoofPBR(41);
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, ...pbr, normalScale: new THREE.Vector2(1.85, 1.85),
        roughness: 1.0, metalness: 0.0, name: `paris:${key}`,
      });
      if (HAS_DOM) antiTile(m, { kind: 'shift', macro: 1.60 });
      break;
    }
    // 1940s Parisian painted-wood molded shopfront devantures (ZERO American horizontal clapboard!)
    case 'shop_green': {
      const pbr = makeParisShopfrontWoodPBR('#234c36', '#c8b27c', 1);
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, ...pbr, normalScale: new THREE.Vector2(1.35, 1.35),
        roughness: 0.62, metalness: 0.06, name: `paris:${key}`,
      });
      if (HAS_DOM) antiTile(m, { kind: 'shift', rot: 0, macro: 1.25, grime: 0.14 });
      break;
    }
    case 'shop_burgundy': {
      const pbr = makeParisShopfrontWoodPBR('#6e2024', '#d4bc84', 2);
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, ...pbr, normalScale: new THREE.Vector2(1.35, 1.35),
        roughness: 0.64, metalness: 0.06, name: `paris:${key}`,
      });
      if (HAS_DOM) antiTile(m, { kind: 'shift', rot: 0, macro: 1.25, grime: 0.14 });
      break;
    }
    case 'shop_navy': {
      const pbr = makeParisShopfrontWoodPBR('#213650', '#ccc09c', 3);
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, ...pbr, normalScale: new THREE.Vector2(1.35, 1.35),
        roughness: 0.62, metalness: 0.06, name: `paris:${key}`,
      });
      if (HAS_DOM) antiTile(m, { kind: 'shift', rot: 0, macro: 1.25, grime: 0.14 });
      break;
    }
    case 'shop_cream': {
      const pbr = makeParisShopfrontWoodPBR('#cfc1a4', '#6d5e46', 4);
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, ...pbr, normalScale: new THREE.Vector2(1.35, 1.35),
        roughness: 0.68, metalness: 0.04, name: `paris:${key}`,
      });
      if (HAS_DOM) antiTile(m, { kind: 'shift', rot: 0, macro: 1.25, grime: 0.14 });
      break;
    }
    case 'awning_cream':
      // Weathered muted Parisian burgundy-rose & warm ecru striped canvas awning (harmonizes softly with stone & green boiserie!)
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, map: makeStripedAwningTexture('#753c36', '#dbd1bc', 4), roughness: 0.88, metalness: 0.0, name: 'paris:awning_cream',
      });
      break;
    case 'awning_red_stripe':
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, map: makeStripedAwningTexture('#922528', '#e6dac2', 1), roughness: 0.88, metalness: 0.0, name: 'paris:awning_red_stripe',
      });
      break;
    case 'awning_green_stripe':
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, map: makeStripedAwningTexture('#225339', '#e6dac2', 2), roughness: 0.88, metalness: 0.0, name: 'paris:awning_green_stripe',
      });
      break;
    case 'awning_blue_stripe':
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, map: makeStripedAwningTexture('#284364', '#e6dac2', 3), roughness: 0.88, metalness: 0.0, name: 'paris:awning_blue_stripe',
      });
      break;
    // High-res 1940s weathered French enameled/painted shopfront signboards (period accents, auto-fitted cleanly inside border)
    case 'sign_boulangerie':
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, map: makeShopSignTexture('#1b402d', '#ebd294', '#cca85e', 'BOULANGERIE · PÂTISSERIE', 1),
        roughness: 0.52, metalness: 0.08, name: 'paris:sign_boulangerie',
      });
      break;
    case 'sign_cafe':
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, map: makeShopSignTexture('#681c1e', '#edd492', '#cfb060', 'CAFÉ · TABAC · VINS', 2),
        roughness: 0.52, metalness: 0.08, name: 'paris:sign_cafe',
      });
      break;
    case 'sign_librairie':
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, map: makeShopSignTexture('#1c2e46', '#e9dec4', '#c2ac7a', 'LIBRAIRIE · PAPETERIE', 3),
        roughness: 0.54, metalness: 0.06, name: 'paris:sign_librairie',
      });
      break;
    case 'sign_boucherie':
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, map: makeShopSignTexture('#742222', '#eee4cc', '#d0bc8c', 'CHARCUTERIE · TRAITEUR', 4),
        roughness: 0.54, metalness: 0.06, name: 'paris:sign_boucherie',
      });
      break;
    case 'sign_pharmacie':
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, map: makeShopSignTexture('#e8dec8', '#1b5034', '#205a3b', 'PHARMACIE', 5),
        roughness: 0.48, metalness: 0.06, name: 'paris:sign_pharmacie',
      });
      break;
    case 'sign_hotel':
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, map: makeShopSignTexture('#222834', '#e6cb84', '#c8a24e', 'HÔTEL · RESTAURANT', 6),
        roughness: 0.52, metalness: 0.10, name: 'paris:sign_hotel',
      });
      break;
    case 'shutter_blue': {
      const pbr = makeParisShutterPBR(0x648298, 194411);
      m = new THREE.MeshStandardMaterial({ color: 0xffffff, ...pbr, normalScale: new THREE.Vector2(1.45, 1.45), roughness: 0.80, metalness: 0.0, name: 'paris:shutter_blue' });
      break;
    }
    case 'shutter_cream': {
      const pbr = makeParisShutterPBR(0xc4b8a0, 194412);
      m = new THREE.MeshStandardMaterial({ color: 0xffffff, ...pbr, normalScale: new THREE.Vector2(1.75, 1.75), roughness: 0.84, metalness: 0.0, name: 'paris:shutter_cream' });
      break;
    }
    case 'shutter_charcoal': {
      const pbr = makeParisShutterPBR(0x46505a, 194413);
      m = new THREE.MeshStandardMaterial({ color: 0xffffff, ...pbr, normalScale: new THREE.Vector2(1.45, 1.45), roughness: 0.80, metalness: 0.02, name: 'paris:shutter_charcoal' });
      break;
    }
    // Glass: leaded stained-glass rose PBR, 3 distinct Gothic lancet designs, reflective weathered Haussmann casements with curtains & interior depth
    case 'glass_rose': {
      const pbr = makeRoseWindowPBR();
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, ...pbr, normalScale: new THREE.Vector2(2.0, 2.0), roughness: 1.0, metalness: 0.14,
        emissiveMap: pbr.map, emissive: 0xffffff, emissiveIntensity: 0.36, name: 'paris:glass_rose',
      });
      break;
    }
    case 'glass_lancet':
    case 'glass_lancet_b':
    case 'glass_lancet_c': {
      const vIdx = key === 'glass_lancet_b' ? 1 : key === 'glass_lancet_c' ? 2 : 0;
      const pbr = makeLancetStainedGlassPBR(vIdx);
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, ...pbr, normalScale: new THREE.Vector2(1.85, 1.85), roughness: 0.24, metalness: 0.14,
        emissiveMap: pbr.map, emissive: 0xffffff, emissiveIntensity: 0.34, name: `paris:${key}`,
      });
      break;
    }
    case 'glass_dark': {
      const gTex = makeParisGlassTexture('#1c2c3a', 'dark');
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, map: gTex, emissiveMap: gTex, emissive: 0xffffff, emissiveIntensity: 0.14,
        roughness: 0.34, metalness: 0.06, envMapIntensity: 0.42, name: 'paris:glass_dark',
      });
      break;
    }
    case 'glass_shop':
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, map: makeParisShopWindowTexture(), roughness: 0.08, metalness: 0.24,
        emissive: 0x42331f, emissiveIntensity: 0.30, name: 'paris:glass_shop',
      });
      break;
    case 'glass_warm': {
      const gTex = makeParisGlassTexture('#3d3c34', 'warm');
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, map: gTex, emissiveMap: gTex, emissive: 0xffffff, emissiveIntensity: 0.18,
        roughness: 0.36, metalness: 0.06, envMapIntensity: 0.40, name: 'paris:glass_warm',
      });
      break;
    }
    case 'glass_dormer': {
      const gTex = makeParisGlassTexture('#1e3042', 'dormer');
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, map: gTex, emissiveMap: gTex, emissive: 0xffffff, emissiveIntensity: 0.12,
        roughness: 0.34, metalness: 0.08, envMapIntensity: 0.38, name: 'paris:glass_dormer',
      });
      break;
    }
    // Wood, shutters, ironwork, Parisian street green, terracotta chimney pots, gilt
    case 'wood_oak':
      // Lifted warm weathered French oak so carriage portes-cochères & shop doors keep clear grain in street shadow!
      m = tintedDressing('door', 0x946e4c, { roughness: 0.80, metalness: 0.0, normalScale: 1.40, aoIntensity: 0.72, emissive: 0x261b11, emissiveIntensity: 0.22, macro: 1.35, name: key });
      break;
    case 'cart_wood': {
      const pbr = makeCartWoodPBR();
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, ...pbr, normalScale: new THREE.Vector2(1.45, 1.45),
        roughness: 0.78, metalness: 0.0, emissive: 0x342618, emissiveIntensity: 0.30, name: 'paris:cart_wood',
      });
      break;
    }
    case 'wood_shutter': {
      const pbr = makeParisShutterPBR(0x526b56, 194414);
      m = new THREE.MeshStandardMaterial({ color: 0xffffff, ...pbr, normalScale: new THREE.Vector2(1.45, 1.45), roughness: 0.80, metalness: 0.0, name: 'paris:wood_shutter' });
      break;
    }
    case 'iron_wrought':
      // Weathered Parisian pewter-charcoal wrought iron (reads as sculpted metallic ironwork, NEVER a pitch-black band!)
      m = tintedDressing('castIron', 0x4e545c, { roughness: 0.44, metalness: 0.72, emissive: 0x181b1f, emissiveIntensity: 0.28, noAntiTile: true, name: key });
      break;
    case 'paris_green':
      m = tintedDressing('steel', 0x204832, { roughness: 0.56, metalness: 0.34, normalScale: 1.25, macro: 1.3, name: key });
      break;
    case 'terracotta':
      m = tintedDressing('roofTerracotta', 0xc26e48, { roughness: 0.86, metalness: 0.0, normalScale: 1.45, macro: 1.5, name: key });
      break;
    case 'gold_gilt': {
      // (art pass 1: was one flat untextured gold — the Concorde fountain tiers read as smooth olive plastic) aged
      // gilding: tarnish blooms, verdigris weeping down from the joints, rubbed-through spots to the dark bronze below
      const pbr = paintedIronSet({ seed: 19440840, rivets: 0, chips: 26, streaks: 60, rust: 0.22, soot: 0.16,
        rustRGB: '74,108,84', sootRGB: '70,56,30', chipRGB: '70,52,30', primerRGB: '96,74,40' });
      m = new THREE.MeshStandardMaterial({ color: 0xc9a344, ...pbr, normalScale: new THREE.Vector2(0.7, 0.7), roughness: 0.70, metalness: 0.72, name: `paris:${key}` });
      if (HAS_DOM) antiTile(m, { kind: 'shift', rot: 0, macro: 1.2, grime: 0.25 });
      break;
    }
    case 'dome_gold': {
      const pbr = makeAntiqueGoldPBR();
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, ...pbr, normalScale: new THREE.Vector2(1.75, 1.75),
        roughness: 0.50, metalness: 0.62, name: 'paris:dome_gold',
      });
      break;
    }
    case 'dome_lead': {
      const pbr = makeZincRoofPBR('#32383f', '#14181c', '#58626c', 53);
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, ...pbr, normalScale: new THREE.Vector2(1.65, 1.65),
        roughness: 0.78, metalness: 0.28, name: 'paris:dome_lead',
      });
      break;
    }
    case 'obelisk_granite': {
      // High-res Rose Aswan Granite with 3 deeply engraved Egyptian hieroglyphic cartouche columns + matching carved bumpMap!
      const W = 512, H = 1024;
      const c = document.createElement('canvas'); c.width = W; c.height = H;
      const g = c.getContext('2d');
      const bc = document.createElement('canvas'); bc.width = W; bc.height = H;
      const bg = bc.getContext('2d');
      const Ro = makeRng(194495);
      const gr = g.createLinearGradient(0, 0, W, H);
      gr.addColorStop(0, '#ce9e89'); gr.addColorStop(0.5, '#c2907c'); gr.addColorStop(1, '#ae7d6a');
      g.fillStyle = gr; g.fillRect(0, 0, W, H);
      bg.fillStyle = '#d8d8d8'; bg.fillRect(0, 0, W, H);
      // Granite mineral speckle (pink feldspar + dark mica + quartz) + subtle weathered stone bands
      for (let i = 0; i < 7500; i++) {
        const px = Ro() * W, py = Ro() * H, pw = 2 + Ro() * 3, ph = 2 + Ro() * 3;
        const dark = Ro() < 0.48;
        g.fillStyle = dark ? 'rgba(62,40,34,0.26)' : 'rgba(244,214,196,0.22)';
        g.fillRect(px, py, pw, ph);
        bg.fillStyle = dark ? 'rgba(170,170,170,0.25)' : 'rgba(235,235,235,0.25)';
        bg.fillRect(px, py, pw, ph);
      }
      // Varied authentic Ramses II Luxor Obelisk hieroglyphic inscriptions (12 distinct carved glyphs, non-repeating column layouts!)
      const drawGlyphs = (ctx, strokeCol, fillCol, dx = 0, dy = 0, lw = 4.2) => {
        const R2 = makeRng(194497);
        ctx.strokeStyle = strokeCol; ctx.fillStyle = fillCol; ctx.lineWidth = lw; ctx.lineCap = 'round';
        // Outer framing register borders & vertical column dividers
        for (const lx of [52, 186, 326, 460]) {
          ctx.beginPath(); ctx.moveTo(lx + dx, 22 + dy); ctx.lineTo(lx + dx, H - 22 + dy); ctx.stroke();
        }
        const cols = [119, 256, 393];
        for (let ci = 0; ci < 3; ci++) {
          const cx = cols[ci];
          let y = 36 + ci * 14;
          let prev = -1;
          while (y < H - 56) {
            let kind = Math.floor(R2() * 12);
            if (kind === prev) kind = (kind + 3 + ci) % 12;
            prev = kind;
            const x = cx + dx, yy = y + dy;
            if (kind === 0) { // Vertical royal Ramses cartouche oval with base bar & varied inner signs
              ctx.beginPath(); ctx.ellipse(x, yy + 28, 22, 26, 0, 0, Math.PI * 2); ctx.stroke();
              ctx.fillRect(x - 24, yy + 55, 48, 4);
              ctx.beginPath(); ctx.arc(x, yy + 14, 6, 0, Math.PI * 2); ctx.fill();
              ctx.fillRect(x - 10, yy + 24, 20, 4); ctx.fillRect(x - 6, yy + 32, 4, 16); ctx.fillRect(x + 4, yy + 32, 4, 16);
              y += 68;
            } else if (kind === 1) { // Horus falcon standing profile + sun disk
              ctx.beginPath(); ctx.arc(x - 10, yy + 8, 6, 0, Math.PI * 2); ctx.fill();
              ctx.beginPath(); ctx.moveTo(x - 18, yy + 14); ctx.quadraticCurveTo(x - 4, yy + 10, x + 22, yy + 30);
              ctx.lineTo(x + 12, yy + 32); ctx.lineTo(x - 12, yy + 22); ctx.closePath(); ctx.fill();
              ctx.fillRect(x - 12, yy + 22, 4, 12); ctx.fillRect(x - 2, yy + 24, 4, 10);
              y += 42;
            } else if (kind === 2) { // Scarab beetle (Khepri)
              ctx.beginPath(); ctx.ellipse(x, yy + 16, 14, 11, 0, 0, Math.PI * 2); ctx.fill();
              for (const s of [-1, 1]) {
                ctx.beginPath(); ctx.moveTo(x + s * 12, yy + 10); ctx.lineTo(x + s * 28, yy + 4); ctx.stroke();
                ctx.beginPath(); ctx.moveTo(x + s * 14, yy + 16); ctx.lineTo(x + s * 30, yy + 18); ctx.stroke();
                ctx.beginPath(); ctx.moveTo(x + s * 12, yy + 22); ctx.lineTo(x + s * 26, yy + 29); ctx.stroke();
              }
              y += 38;
            } else if (kind === 3) { // Djed pillar (stability) + flanking was-scepters
              ctx.fillRect(x - 6, yy + 8, 12, 28);
              for (const by of [8, 14, 20]) ctx.fillRect(x - 16, yy + by, 32, 3.5);
              for (const s of [-1, 1]) { ctx.fillRect(x + s * 28, yy + 6, 4, 30); ctx.fillRect(x + s * 26, yy + 6, 10, 4); }
              y += 44;
            } else if (kind === 4) { // Eye of Horus (Wedjat)
              ctx.beginPath(); ctx.moveTo(x - 28, yy + 12); ctx.quadraticCurveTo(x, yy, x + 28, yy + 12); ctx.stroke();
              ctx.beginPath(); ctx.ellipse(x, yy + 14, 18, 7, 0, 0, Math.PI * 2); ctx.stroke();
              ctx.beginPath(); ctx.arc(x, yy + 14, 5, 0, Math.PI * 2); ctx.fill();
              ctx.beginPath(); ctx.moveTo(x, yy + 21); ctx.lineTo(x - 4, yy + 32); ctx.moveTo(x + 8, yy + 20); ctx.quadraticCurveTo(x + 18, yy + 30, x + 26, yy + 26); ctx.stroke();
              y += 40;
            } else if (kind === 5) { // Seated pharaoh offering figure
              ctx.beginPath(); ctx.arc(x - 8, yy + 9, 6, 0, Math.PI * 2); ctx.fill();
              ctx.beginPath(); ctx.moveTo(x - 12, yy + 16); ctx.lineTo(x - 12, yy + 32); ctx.lineTo(x + 12, yy + 32); ctx.lineTo(x + 12, yy + 22); ctx.lineTo(x - 2, yy + 22); ctx.closePath(); ctx.fill();
              ctx.beginPath(); ctx.moveTo(x - 2, yy + 18); ctx.lineTo(x + 22, yy + 14); ctx.stroke();
              y += 42;
            } else if (kind === 6) { // Ankh + twin reed plumes
              ctx.beginPath(); ctx.ellipse(x - 20, yy + 9, 7, 8, 0, 0, Math.PI * 2); ctx.stroke();
              ctx.fillRect(x - 22, yy + 17, 4, 16); ctx.fillRect(x - 30, yy + 20, 20, 4);
              for (const rx of [6, 20]) {
                ctx.beginPath(); ctx.moveTo(x + rx, yy + 33); ctx.lineTo(x + rx, yy + 6); ctx.quadraticCurveTo(x + rx + 10, yy + 12, x + rx + 6, yy + 26); ctx.closePath(); ctx.fill();
              }
              y += 40;
            } else if (kind === 7) { // Cobra Uraeus + solar disc
              ctx.beginPath(); ctx.arc(x - 12, yy + 8, 5, 0, Math.PI * 2); ctx.fill();
              ctx.beginPath(); ctx.moveTo(x - 14, yy + 14); ctx.quadraticCurveTo(x - 24, yy + 26, x - 4, yy + 26);
              ctx.quadraticCurveTo(x + 18, yy + 26, x + 30, yy + 18); ctx.stroke();
              y += 36;
            } else if (kind === 8) { // Double Nile water ripples + bread loaf semi-circle
              for (const ry of [6, 15]) {
                ctx.beginPath(); ctx.moveTo(x - 34, yy + ry);
                for (let s = -24; s <= 34; s += 10) ctx.lineTo(x + s, yy + ry + ((s / 10) % 2 ? -3.5 : 3.5));
                ctx.stroke();
              }
              ctx.beginPath(); ctx.arc(x, yy + 31, 14, Math.PI, 0); ctx.closePath(); ctx.fill();
              y += 38;
            } else if (kind === 9) { // Winged solar disc & neb basket
              ctx.beginPath(); ctx.arc(x, yy + 10, 8, 0, Math.PI * 2); ctx.fill();
              ctx.beginPath(); ctx.moveTo(x - 38, yy + 8); ctx.lineTo(x - 10, yy + 14); ctx.moveTo(x + 38, yy + 8); ctx.lineTo(x + 10, yy + 14); ctx.stroke();
              ctx.beginPath(); ctx.arc(x, yy + 20, 26, 0.15, Math.PI - 0.15); ctx.closePath(); ctx.fill();
              y += 40;
            } else if (kind === 10) { // Standing ibis / owl + vertical stroke numerals
              ctx.beginPath(); ctx.arc(x - 14, yy + 10, 6, 0, Math.PI * 2); ctx.fill();
              ctx.beginPath(); ctx.moveTo(x - 20, yy + 10); ctx.lineTo(x - 32, yy + 16); ctx.stroke();
              ctx.beginPath(); ctx.ellipse(x - 4, yy + 20, 12, 8, 0.3, 0, Math.PI * 2); ctx.fill();
              for (const sx of [16, 24, 32]) ctx.fillRect(x + sx, yy + 8, 3.5, 22);
              y += 38;
            } else { // Sedge plant & horn viper
              ctx.beginPath(); ctx.moveTo(x - 20, yy + 30); ctx.lineTo(x - 20, yy + 8); ctx.quadraticCurveTo(x - 30, yy + 6, x - 32, yy + 14); ctx.stroke();
              ctx.beginPath(); ctx.moveTo(x - 6, yy + 24); ctx.quadraticCurveTo(x + 12, yy + 16, x + 32, yy + 24); ctx.stroke();
              ctx.fillRect(x - 10, yy + 18, 8, 8);
              y += 36;
            }
          }
        }
      };
      // Bright lower-right highlight edge + deep dark incised shadow for crisp close-up legibility
      drawGlyphs(g, 'rgba(248,218,198,0.45)', 'rgba(248,218,198,0.38)', 2, 2, 5);
      drawGlyphs(g, 'rgba(56,30,22,0.78)', 'rgba(56,30,22,0.72)', 0, 0, 5);
      drawGlyphs(bg, '#282828', '#282828', 0, 0, 6);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.anisotropy = 8;
      const btex = new THREE.CanvasTexture(bc);
      btex.wrapS = btex.wrapT = THREE.RepeatWrapping; btex.anisotropy = 8;
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, map: tex, bumpMap: btex, bumpScale: 0.055,
        roughness: 0.68, metalness: 0.04, name: 'paris:obelisk_granite',
      });
      break;
    }
    case 'obelisk_plaque': {
      const pbr = makeObeliskPlaquePBR();
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, ...pbr, normalScale: new THREE.Vector2(1.6, 1.6),
        roughness: 0.46, metalness: 0.24, emissiveMap: pbr.map, emissive: 0xffe49c, emissiveIntensity: 0.32, name: 'paris:obelisk_plaque',
      });
      break;
    }
    case 'fountain_water': {
      // Luminous mirror-reflective Parisian turquoise-slate fountain pool with bright sky reflections, caustics & ripple normal map!
      const S = 512;
      const c = document.createElement('canvas'); c.width = c.height = S;
      const g = c.getContext('2d');
      const cn = document.createElement('canvas'); cn.width = cn.height = S;
      const gn = cn.getContext('2d');
      const Rw = makeRng(1944991);
      const gr = g.createRadialGradient(256, 256, 12, 256, 256, 256);
      gr.addColorStop(0.0, '#2c768e'); gr.addColorStop(0.42, '#215f76'); gr.addColorStop(0.78, '#1a4c60'); gr.addColorStop(1.0, '#246278');
      g.fillStyle = gr; g.fillRect(0, 0, S, S);
      // Crisp sunlit sky reflection & concentric surface foam shimmer
      const sheen = g.createLinearGradient(0, 0, S, S);
      sheen.addColorStop(0.0, 'rgba(212,240,252,0.52)');
      sheen.addColorStop(0.32, 'rgba(116,184,210,0.22)');
      sheen.addColorStop(0.62, 'rgba(218,244,255,0.44)');
      sheen.addColorStop(1.0, 'rgba(26,76,96,0.12)');
      g.fillStyle = sheen; g.fillRect(0, 0, S, S);
      gn.fillStyle = 'rgb(128,128,255)'; gn.fillRect(0, 0, S, S);
      for (let i = 0; i < 180; i++) {
        const rx = Rw() * S, ry = Rw() * S, rr = 8 + Rw() * 26;
        const cg = g.createRadialGradient(rx, ry, 1, rx, ry, rr);
        cg.addColorStop(0, Rw() < 0.68 ? 'rgba(214,244,255,0.28)' : 'rgba(16,46,60,0.20)');
        cg.addColorStop(1, 'rgba(28,84,104,0)');
        g.fillStyle = cg; g.beginPath(); g.arc(rx, ry, rr, 0, Math.PI * 2); g.fill();
        const nx = 86 + Math.floor(Rw() * 84), ny = 86 + Math.floor(Rw() * 84);
        gn.fillStyle = `rgba(${nx},${ny},232,0.52)`;
        gn.beginPath(); gn.ellipse(rx, ry, rr * 0.9, rr * 0.42, Rw() * Math.PI, 0, Math.PI * 2); gn.fill();
      }
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      const nor = new THREE.CanvasTexture(cn);
      nor.wrapS = nor.wrapT = THREE.RepeatWrapping;
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, map: tex, normalMap: nor, normalScale: new THREE.Vector2(0.95, 0.95),
        roughness: 0.04, metalness: 0.56, emissive: 0x164054, emissiveIntensity: 0.34,
        name: 'paris:fountain_water',
      });
      break;
    }
    case 'fountain_spray':
      m = new THREE.MeshStandardMaterial({
        color: 0xeaf4f8, emissive: 0x3a4850, emissiveIntensity: 0.18, roughness: 0.16, metalness: 0.05,
        transparent: true, opacity: 0.58, depthWrite: false, side: THREE.DoubleSide,
        name: 'paris:fountain_spray',
      });
      break;
    case 'stone_statue':
      // Smooth carved neoclassical Parisian limestone/marble sculpture (ZERO masonry ashlar brick grid!)
      m = tintedDressing('plasterRough', 0xe4dac5, { roughness: 0.72, metalness: 0.02, normalScale: 0.55, aoIntensity: 0.45, macro: 1.45, name: key });
      break;
    case 'clock_blue':
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, map: makeClockTexture(), roughness: 0.35, metalness: 0.2,
        emissive: 0x182544, emissiveIntensity: 0.35, name: 'paris:clock_blue',
      });
      break;
    case 'conciergerie_plaque':
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, map: makeConciergeriePlaqueTex(), roughness: 0.84, metalness: 0.0,
        name: 'paris:conciergerie_plaque',
      });
      break;
    // Painted steel for the Seine boats (GLB_MAT_REMAP): riveted plate with rust weeping, chips and river scum
    case 'boat_topsides':
    case 'boat_cabin':
    case 'boat_trim':
    case 'boat_trim_pale':
    case 'boat_white':
    case 'barge_hull':
    case 'boat_antifoul': {
      const spec = {
        // [paint colour, plated hull set?, metalness]
        boat_topsides:  [0x5c6468, true, 0.30],
        boat_cabin:     [0x767c7e, false, 0.26],
        boat_trim:      [0x464c50, false, 0.30],
        boat_trim_pale: [0xa0a29e, false, 0.20],
        boat_white:     [0xc4c0b4, false, 0.12],
        barge_hull:     [0x343638, true, 0.34],
        boat_antifoul:  [0x7c3224, true, 0.10],
      }[key];
      const pbr = spec[1]
        ? paintedIronSet({ seed: 19440830, plates: { rows: 4, cols: 2 }, rivets: 0, chips: 110, streaks: 90, rust: 0.30, soot: 0.22, waterline: 0.16 })
        : paintedIronSet({ seed: 19440831, rivets: 2, chips: 110, streaks: 80, rust: 0.28, soot: 0.20 });
      m = new THREE.MeshStandardMaterial({ color: spec[0], ...pbr, normalScale: new THREE.Vector2(1.0, 1.0), roughness: 1.0, metalness: spec[2], name: `paris:${key}` });
      if (HAS_DOM) antiTile(m, { kind: 'shift', rot: 0, macro: 1.3, grime: 0.30 });
      break;
    }
    case 'boat_canvas':
      m = tintedDressing('canvas', 0x8d8466, { roughness: 0.92, metalness: 0.0, normalScale: 1.3, macro: 1.3, name: key });
      break;
    case 'cafe_awning':
      m = tintedDressing('canvas', 0x902626, { roughness: 0.88, metalness: 0.0, normalScale: 1.35, macro: 1.45, name: key });
      break;
    case 'metro_sign':
      m = new THREE.MeshStandardMaterial({ color: 0xffffff, map: makeMetroSignTexture(), roughness: 0.48, metalness: 0.05, name: 'paris:metro_sign' });
      break;
    case 'book_pages':
      m = tintedDressing('canvas', 0xc6b082, { roughness: 0.9, metalness: 0.0, name: key });
      break;
    default:
      m = tintedDressing('ashlar', 0xd6cdb8, { roughness: 0.86, metalness: 0.0, normalScale: 1.45, macro: 1.5, name: key });
  }
  // Paper-thin overhanging roof eaves & canvas shop awnings are genuinely visible from both top and underside (street level looking up!)
  if (key.startsWith('roof_') || key.startsWith('awning_') || key === 'cafe_awning') {
    m.side = THREE.DoubleSide;
  }
  MAT_CACHE.set(key, m);
  return m;
}

/**
 * Per-GLB material substitutions (art pass 1): the Blender boats borrow street materials as colour stand-ins (zinc
 * roofing for the steel topsides and wheelhouse, plaster trim for painted bulkheads and strakes, awning canvas for the
 * antifouling) — at play zoom the roof seams read as blue tiles on the hulls. Each name maps to a painted-steel finish.
 */
const GLB_MAT_REMAP = {
  'paris_patrol_boat.glb': {
    cafe_awning: 'boat_antifoul', roof_zinc_mid: 'boat_topsides', roof_zinc: 'boat_cabin', stone_trim: 'boat_trim',
    stone_pale: 'boat_trim_pale', book_pages: 'boat_canvas',
  },
  'paris_barge.glb': { cafe_awning: 'boat_antifoul', stone_trim: 'boat_white', iron_wrought: 'barge_hull' },
};

/**
 * Art pass 1: sculptural refinements of structure GLBs the game measures for gameplay (the Arc de Triomphe's pier groups,
 * battle panels, spandrel Fames and attic shields; the Concorde fountains' tritons, sea gods and the gilded bowl lips that
 * used to lid the bowls). The authored GLB stays as it is and keeps being what gameplay measures; its replaced triangles
 * (runs [first, count] per authored material, tools/blender/paris/pass1_drop.py) are left out of the DRAWN geometry
 * (engine/gameplay-geometry.js), and the new pieces (<name>.pass1.glb, PARIS_PASS1_OVERLAY=1 builds) are drawn over it
 * under a `userData.clip = false` group that no gameplay measure reads.
 */
const PASS1_DROP = {
  'arc_de_triomphe.glb': {"stone_pale":[[36,834],[872,37],[911,16],[929,4],[935,11],[948,7],[957,820],[1779,7],[1788,11],[1803,22],[1827,7],[1836,7],[1845,2],[1851,7],[1860,2],[1864,7],[1875,7],[1892,834],[2728,37],[2767,16],[2785,4],[2791,11],[2804,7],[2813,820],[3635,7],[3644,11],[3659,22],[3683,7],[3692,7],[3701,2],[3707,7],[3716,2],[3720,7],[3731,7]],"stone_trim":[[396,218],[616,25],[643,91],[736,19],[757,4],[763,20],[787,7],[828,218],[1048,25],[1075,91],[1168,19],[1189,4],[1195,20],[1219,7],[1620,218],[1840,25],[1867,91],[1960,19],[1981,4],[1987,20],[2011,7],[2052,218],[2272,25],[2299,91],[2392,19],[2413,4],[2419,20],[2443,7],[2760,12],[2784,12],[2808,12],[2832,12],[2856,12],[2880,12],[2904,12],[2928,12],[2952,12],[2976,12],[3000,12],[3024,12],[3048,12],[3072,12],[3096,12],[3120,12],[3144,12],[3168,12],[3192,12],[3216,12],[3240,24]],"stone_aged":[[108,24],[156,24],[288,24],[336,24]],"stone_statue":[[0,808]]},
  'concorde_obelisk.glb': {"paris_green":[[0,296],[298,8],[308,4],[316,40],[358,30],[390,10],[402,14],[422,8],[436,4],[484,2],[600,2],[616,2],[624,12],[644,4],[650,4],[656,4],[662,4],[668,8],[678,4],[684,4],[690,4],[696,4],[702,8],[712,4],[718,4],[724,4],[730,4],[736,2],[758,8],[786,198],[986,8],[996,4],[1004,40],[1046,30],[1078,8],[1088,14],[1108,8]],"gold_gilt":[[48,418],[468,38],[510,6],[518,8],[528,2],[536,8],[550,14],[570,2],[576,2],[586,2],[590,10],[602,2],[608,2],[614,2],[622,4],[628,2],[634,2],[642,2],[648,2],[654,2],[660,2],[666,22],[690,2],[694,24],[724,2],[744,2],[748,4],[758,4],[764,14],[788,2],[792,12],[806,2],[810,10],[830,2],[834,14],[850,2],[854,408],[1264,38],[1306,6],[1314,8],[1324,2],[1332,8],[1346,12],[1364,2],[1370,2],[1380,2],[1384,2],[1388,2],[1394,2],[1400,2],[1408,2],[1412,2],[1418,2],[1426,2],[1432,2],[1438,2],[1444,2],[1450,22],[1474,2],[1478,22],[1526,4],[1536,2],[1540,6],[1556,2],[1560,4],[1566,2],[1570,4],[1584,2],[1588,4],[1594,2],[1598,42]]},
  // Notre-Dame's chevet (12-06): the authored apse - plain stone_limestone cylinders and piers, the ambulatory and apse
  // roof cones - hidden under the chevet of notre_dame.pass1.glb (tools/blender/paris/build_paris_landmarks.py build_nd_chevet)
  'notre_dame.glb': {"stone_limestone":[[2652,396]],"roof_lead":[[40,4],[46,4],[52,26],[80,4],[86,56],[150,2],[154,4],[160,2],[164,22],[192,20]],"stone_trim":[[25060,84]]},
};
const PASS1_OVERLAY = {
  'arc_de_triomphe.glb': 'arc_de_triomphe.pass1.glb', 'concorde_obelisk.glb': 'concorde_obelisk.pass1.glb',
  'notre_dame.glb': 'notre_dame.pass1.glb',
};
/**
 * Overlays drawn AS PART of the authored GLB's meshes (mergeParisOverlay): no draw call more than the authored model
 * (Notre-Dame's chevet uses only materials the cathedral already has, one mesh each).
 */
const PASS1_MERGE = new Set(['notre_dame.glb']);

/** Drawn geometry without the replaced triangle runs; gameplay keeps measuring `geo`. */
function dropRuns(geo, runs) {
  const idx = geo.index;
  if (!idx || !runs?.length) return geo;
  const T = idx.count / 3, drop = new Uint8Array(T);
  for (const [a, n] of runs) for (let t = a; t < a + n && t < T; t++) drop[t] = 1;
  const keep = [];
  for (let t = 0; t < T; t++) if (!drop[t]) keep.push(idx.getX(t * 3), idx.getX(t * 3 + 1), idx.getX(t * 3 + 2));
  const drawn = new THREE.BufferGeometry();
  for (const k of Object.keys(geo.attributes)) drawn.setAttribute(k, geo.attributes[k]);
  drawn.setIndex(new THREE.BufferAttribute(keep.length > 65535 * 3 || geo.attributes.position.count > 65535 ? new Uint32Array(keep) : new Uint16Array(keep), 1));
  drawn.boundingBox = geo.boundingBox; drawn.boundingSphere = geo.boundingSphere;
  setGameplayGeometry(drawn, geo);
  return drawn;
}

/**
 * A box `len` × `h` × `d` (BoxGeometry, centred) whose two ends along x are cut back to a vertical joint plane each
 * (z-fighting fix, user 12-05: "Fix z fighting across all missions", "No two coplanar surfaces with different texture").
 * Blocks laid end to end along a polyline used to be a few cm longer than their step so the turns closed; neighbours
 * then overlapped in one plane (tops, faces), each with its own UVs, and flickered. A cut is the joint plane in the
 * block's own frame, x = a + b·z (the step boundary on a straight run: b = 0; the bisector at a turn: a mitre). It only
 * ever shortens the block: where the plane lies beyond the old end (the outer side of a sharp turn) the old square end
 * stays, with an extra vertex column where the plane leaves the block, so the union of the blocks — and the notch on
 * the outside of a turn — is exactly what it was. Every vertex keeps the UV the old box gave that point (the texture
 * does not move: only the doubled overlap is gone). `cutM` / `cutP`: the −x / +x end's {a, b}, or null (no neighbour).
 */
export function cutBlockGeometry(len, h, d, cutM, cutP) {
  const half = len / 2, hd = d / 2;
  const plan = [[-1, cutM], [1, cutP]].map(([e, c]) => {
    if (!c) return null;
    const x0 = c.a - c.b * hd, x1 = c.a + c.b * hd;                  // the plane on the two long faces
    const out0 = e * x0 > half, out1 = e * x1 > half;                 // beyond the old end there
    if (out0 && out1) return null;                                    // the plane misses the block: keep its end
    return { e, a: c.a, b: c.b, zk: out0 !== out1 ? (e * half - c.a) / c.b : null };
  });
  if (!plan[0] && !plan[1]) return new THREE.BoxGeometry(len, h, d);
  const kink = plan.some((p) => p && p.zk != null);
  const geo = new THREE.BoxGeometry(len, h, d, 1, 1, kink ? 2 : 1);
  const P = geo.attributes.position, UV = geo.attributes.uv;
  // BoxGeometry's faces, in order (px, nx, py, ny, pz, nz): vertex grids of (gx + 1) × (gy + 1); UV is affine on each
  const ds = kink ? 2 : 1, dims = [[ds, 1], [ds, 1], [1, ds], [1, ds], [1, 1], [1, 1]];
  let v0 = 0;
  for (const [gx, gy] of dims) {
    const n = (gx + 1) * (gy + 1), o = v0, ou = o + 1, ov = o + gx + 1;
    // the face's affine map (two in-plane axes) from three of its corners
    const p = (i) => [P.getX(i), P.getY(i), P.getZ(i)], q = (i) => [UV.getX(i), UV.getY(i)];
    const A = p(o), U = p(ou), V = p(ov), qa = q(o), qu = q(ou), qv = q(ov);
    const du = [U[0] - A[0], U[1] - A[1], U[2] - A[2]], dv = [V[0] - A[0], V[1] - A[1], V[2] - A[2]];
    const lu = du[0] ** 2 + du[1] ** 2 + du[2] ** 2, lv = dv[0] ** 2 + dv[1] ** 2 + dv[2] ** 2;
    for (let i = o; i < o + n; i++) {
      let x = P.getX(i), z = P.getZ(i);
      const end = x > half - 1e-6 ? plan[1] : x < -half + 1e-6 ? plan[0] : null;
      if (!end) continue;
      if (end.zk != null && Math.abs(z) < 1e-9) z = end.zk;            // the extra column: where the plane leaves the block
      const xc = end.a + end.b * z;
      const nx = end.e > 0 ? Math.min(half, xc) : Math.max(-half, xc);
      if (nx === x && z === P.getZ(i)) continue;
      x = nx;
      P.setXYZ(i, x, P.getY(i), z);
      const r = [x - A[0], P.getY(i) - A[1], z - A[2]];
      const su = (r[0] * du[0] + r[1] * du[1] + r[2] * du[2]) / lu, sv = (r[0] * dv[0] + r[1] * dv[1] + r[2] * dv[2]) / lv;
      UV.setXY(i, qa[0] + (qu[0] - qa[0]) * su + (qv[0] - qa[0]) * sv, qa[1] + (qu[1] - qa[1]) * su + (qv[1] - qa[1]) * sv);
    }
    v0 += n;
  }
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/** Distance in the ground plane from (x, z) to a sampled centre line [{x, z}, …] (its nearest segment), or to a list
 *  of separate segments [a0, b0, a1, b1, …] (`pairs`). */
function lineDistance(line, x, z, pairs = false) {
  let best = Infinity;
  for (let i = 0; i < line.length - 1; i += pairs ? 2 : 1) {
    const a = line[i], b = line[i + 1], dx = b.x - a.x, dz = b.z - a.z, L2 = dx * dx + dz * dz;
    const t = L2 > 0 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / L2)) : 0;
    const d = Math.hypot(x - a.x - dx * t, z - a.z - dz * t);
    if (d < best) best = d;
  }
  return best;
}

/**
 * The macro ground-tone plane (a rotated PlaneGeometry gx × gy cells, centred at (ox, oz)) with every cell over a road
 * shell crater ([x, z, r]; the paving's dent reaches 1.35 r) split into sub × sub cells: the same plane, the same UVs,
 * one draw — fine enough for the drape to sink it with the dented paving (z-fighting fix 12-05). Cells elsewhere keep
 * their triangles as they were.
 */
function refineMacroCells(geo, gx, gy, ox, oz, craters, sub = 8) {
  const P = geo.attributes.position, UV = geo.attributes.uv, N = geo.attributes.normal, gx1 = gx + 1;
  const near = (xa, za, xb, zb) => craters.some(([cx, cz, r]) => {
    const R = 1.35 * r + 0.3, qx = Math.max(xa, Math.min(cx, xb)), qz = Math.max(za, Math.min(cz, zb));
    return (qx - cx) ** 2 + (qz - cz) ** 2 < R * R;
  });
  // PlaneGeometry's cell: a (ix, iy), b (ix, iy + 1), c (ix + 1, iy + 1), d (ix + 1, iy); triangles a b d, b c d
  const split = new Uint8Array(gx * gy);
  let ns = 0;
  for (let iy = 0; iy < gy; iy++) for (let ix = 0; ix < gx; ix++) {
    const a = ix + gx1 * iy, c = ix + 1 + gx1 * (iy + 1);
    const xa = P.getX(a) + ox, za = P.getZ(a) + oz, xc = P.getX(c) + ox, zc = P.getZ(c) + oz;
    if (near(Math.min(xa, xc), Math.min(za, zc), Math.max(xa, xc), Math.max(za, zc))) { split[iy * gx + ix] = 1; ns++; }
  }
  const nv0 = P.count, s1 = sub + 1, nv = nv0 + ns * s1 * s1;
  const pos = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), nrm = new Float32Array(nv * 3);
  pos.set(P.array); uv.set(UV.array); nrm.set(N.array);
  const idx = new Uint32Array((gx * gy - ns) * 6 + ns * sub * sub * 6);
  let k = 0, base = nv0;
  for (let iy = 0; iy < gy; iy++) for (let ix = 0; ix < gx; ix++) {
    const a = ix + gx1 * iy, b = ix + gx1 * (iy + 1), c = ix + 1 + gx1 * (iy + 1), d = ix + 1 + gx1 * iy;
    if (!split[iy * gx + ix]) { idx[k++] = a; idx[k++] = b; idx[k++] = d; idx[k++] = b; idx[k++] = c; idx[k++] = d; continue; }
    for (let j = 0; j <= sub; j++) for (let i = 0; i <= sub; i++) {
      const u = i / sub, v = j / sub, q = base + i + s1 * j;
      for (const [out, src, n] of [[pos, P.array, 3], [uv, UV.array, 2], [nrm, N.array, 3]]) {
        for (let e = 0; e < n; e++) { const A = src[a * n + e]; out[q * n + e] = A + (src[d * n + e] - A) * u + (src[b * n + e] - A) * v; }
      }
    }
    for (let j = 0; j < sub; j++) for (let i = 0; i < sub; i++) {
      const p = base + i + s1 * j, q = p + s1;
      idx[k++] = p; idx[k++] = q; idx[k++] = p + 1; idx[k++] = q; idx[k++] = q + 1; idx[k++] = p + 1;
    }
    base += s1 * s1;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  out.setIndex(new THREE.BufferAttribute(nv > 65535 ? idx : Uint16Array.from(idx), 1));
  geo.dispose();
  return out;
}

/**
 * The geometry changes loadParisGLB makes to a freshly loaded Paris GLB mesh `o` (its authored material name
 * `origName`): face-aligned UVs on the obelisk shaft, upright sign / shop-window UVs, the pass-1 overlays' dropped runs.
 * Geometry only (no DOM): tools/art/bake-paris-coplanar.mjs prepares a GLB the same way before it bakes its plan.
 */
export function parisGLBGeometry(o, file, origName) {
  // Project exact face-aligned [0..1]×[0..1] UVs onto the Luxor Obelisk shaft so all 3 carved hieroglyph columns align cleanly on every face!
  if (origName === 'obelisk_granite' && o.geometry?.attributes?.position) {
    const geo = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    geo.computeBoundingBox();
    const bb = geo.boundingBox;
    const yMin = bb.min.y, ySpan = Math.max(0.1, bb.max.y - yMin);
    const pos = geo.attributes.position;
    const uvs = new Float32Array(pos.count * 2);
    const v0 = new THREE.Vector3(), v1 = new THREE.Vector3(), v2 = new THREE.Vector3();
    const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), n = new THREE.Vector3();
    for (let i = 0; i < pos.count; i += 3) {
      v0.fromBufferAttribute(pos, i); v1.fromBufferAttribute(pos, i + 1); v2.fromBufferAttribute(pos, i + 2);
      e1.subVectors(v1, v0); e2.subVectors(v2, v0); n.crossVectors(e1, e2).normalize();
      const lenH = Math.hypot(n.x, n.z);
      const tx = lenH > 1e-4 ? -n.z / lenH : 1, tz = lenH > 1e-4 ? n.x / lenH : 0;
      for (let k = 0; k < 3; k++) {
        const vi = i + k;
        const vx = pos.getX(vi), vy = pos.getY(vi), vz = pos.getZ(vi);
        const halfW = Math.max(0.40, Math.hypot(vx, vz) * 0.7071);
        const u = 0.5 + (vx * tx + vz * tz) / (2.0 * halfW);
        const v = (vy - yMin) / ySpan;
        uvs[vi * 2] = u;
        uvs[vi * 2 + 1] = v;
      }
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    o.geometry = geo;
  }
  // Guarantee every 1940s Paris shopfront signboard, vitrine window, lancet stained glass & obelisk plaque reads strictly right-side-up & left-to-right!
  if ((origName.startsWith('sign_') || origName === 'glass_shop' || origName === 'glass_lancet' || origName === 'obelisk_plaque' || origName === 'metro_sign') && o.geometry?.attributes?.position && o.geometry?.attributes?.uv) {
    const geo = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    const v0 = new THREE.Vector3(), v1 = new THREE.Vector3(), v2 = new THREE.Vector3();
    const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), n = new THREE.Vector3();
    const edges = [[0, 1], [1, 2], [2, 0]];
    for (let i = 0; i < pos.count; i += 3) {
      v0.fromBufferAttribute(pos, i); v1.fromBufferAttribute(pos, i + 1); v2.fromBufferAttribute(pos, i + 2);
      e1.subVectors(v1, v0); e2.subVectors(v2, v0); n.crossVectors(e1, e2);
      const lenH = Math.hypot(n.x, n.z);
      if (lenH < 1e-6) continue;
      // Viewer's RIGHT vector when facing outward normal n: cross((0,1,0), n) = (n.z, 0, -n.x)
      const rx = n.z / lenH, rz = -n.x / lenH;
      const pts = [v0, v1, v2];
      const us = [uv.getX(i), uv.getX(i + 1), uv.getX(i + 2)];
      const vs = [uv.getY(i), uv.getY(i + 1), uv.getY(i + 2)];
      // Check horizontal u direction along viewer's right
      let bestDu = 0, flipU = false;
      for (const [a, b] of edges) {
        const du = us[b] - us[a];
        if (Math.abs(du) > bestDu) {
          bestDu = Math.abs(du);
          const dr = (pts[b].x - pts[a].x) * rx + (pts[b].z - pts[a].z) * rz;
          flipU = (dr * du) < 0;
        }
      }
      // With CanvasTexture.flipY = false, canvas top is v=0 and bottom is v=1 -> higher world Y must have LOWER v
      let bestDv = 0, flipV = false;
      for (const [a, b] of edges) {
        const dv = vs[b] - vs[a];
        if (Math.abs(dv) > bestDv) {
          bestDv = Math.abs(dv);
          const dy = pts[b].y - pts[a].y;
          flipV = (dy * dv) > 0;
        }
      }
      if (flipU) {
        for (let k = 0; k < 3; k++) uv.setX(i + k, 1.0 - us[k]);
      }
      if (flipV) {
        for (let k = 0; k < 3; k++) uv.setY(i + k, 1.0 - vs[k]);
      }
    }
    uv.needsUpdate = true;
    // (z-fighting fix 12-05) a shop sign is a flat board laid in the plane of the window or wall behind it — and the
    // city-block chunks store positions on a ~3.5 mm grid, so the two cross back and forth: each sign quad stands 5 mm
    // proud along its own face normal (positions dequantized for it; the boards are flat quads, they move whole)
    if (origName.startsWith('sign_')) {
      o.updateWorldMatrix(true, false);
      const N = new THREE.Matrix3().getNormalMatrix(o.matrixWorld), Li = new THREE.Matrix3().setFromMatrix4(o.matrixWorld).invert();
      const out = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) { out[i * 3] = pos.getX(i); out[i * 3 + 1] = pos.getY(i); out[i * 3 + 2] = pos.getZ(i); }
      for (let i = 0; i + 2 < pos.count; i += 3) {
        v0.fromArray(out, i * 3); v1.fromArray(out, i * 3 + 3); v2.fromArray(out, i * 3 + 6);
        e1.subVectors(v1, v0); e2.subVectors(v2, v0); n.crossVectors(e1, e2).applyMatrix3(N);
        if (n.lengthSq() < 1e-20) continue;
        n.normalize().multiplyScalar(0.005).applyMatrix3(Li);
        for (let k = 0; k < 3; k++) { out[(i + k) * 3] += n.x; out[(i + k) * 3 + 1] += n.y; out[(i + k) * 3 + 2] += n.z; }
      }
      geo.setAttribute('position', new THREE.BufferAttribute(out, 3));
    }
    o.geometry = geo;
  }
  const runs = PASS1_DROP[file]?.[origName.replace(/\.\d+$/, '')];
  if (runs) o.geometry = dropRuns(o.geometry, runs);
}

/** Paris GLBs without a baked coplanar plan (tools/art/bake-paris-coplanar.mjs skips them). */
export const PARIS_COPLANAR_SKIP = new Set([]);

const PLAN_BASE = `${PARIS_BASE}coplanar/`;
let planIndex = null;
/**
 * A Paris GLB's baked coplanar plan (z-fighting fix 12-05: tools/art/bake-paris-coplanar.mjs — the faces of two parts
 * the Blender models laid in one plane, parted offline), or null: fetched beside the GLB, the plan index once.
 */
function parisCoplanarPlan(file) {
  if (typeof fetch !== 'function') return Promise.resolve(null);
  planIndex ||= fetch(`${PLAN_BASE}index.json`).then((r) => (r.ok ? r.json() : null)).then((j) => new Set(j?.files || [])).catch(() => new Set());
  return planIndex.then((ix) => (ix.has(file) ? fetch(`${PLAN_BASE}${file}.json`).then((r) => (r.ok ? r.json() : null)) : null)).catch(() => null);
}

/** A position attribute's values as floats (dequantized as three.js reads them: normalized integers / their max). */
function floatPositions(A, out) {
  const raw = A.isInterleavedBufferAttribute ? A.data.array : A.array;
  const st = A.isInterleavedBufferAttribute ? A.data.stride : 3, of = A.isInterleavedBufferAttribute ? A.offset : 0;
  const k = !A.normalized ? 1 : raw instanceof Int16Array ? 1 / 32767 : raw instanceof Int8Array ? 1 / 127 : raw instanceof Uint16Array ? 1 / 65535 : raw instanceof Uint8Array ? 1 / 255 : 1;
  const signed = A.normalized && (raw instanceof Int16Array || raw instanceof Int8Array);
  for (let i = 0, n = A.count; i < n; i++) {
    const b = i * st + of;
    for (let c = 0; c < 3; c++) { const x = raw[b + c] * k; out[i * 3 + c] = signed && x < -1 ? -1 : x; }
  }
  return out;
}

/**
 * An attribute grown to `count` items, item `src[j]` copied to `count0 + j` (the same array type, normalization and
 * values; an interleaved one comes out as a plain Float32 attribute).
 */
function grownAttribute(A, count0, src) {
  const n = A.itemSize, count = count0 + src.length;
  if (A.isInterleavedBufferAttribute) {
    const out = new Float32Array(count * n);
    for (let i = 0; i < count; i++) { const f = i < count0 ? i : src[i - count0]; for (let c = 0; c < n; c++) out[i * n + c] = A.getComponent(f, c); }
    return new THREE.BufferAttribute(out, n, false);
  }
  const out = new A.array.constructor(count * n);
  out.set(A.array.subarray(0, count0 * n));
  for (let j = 0; j < src.length; j++) for (let c = 0; c < n; c++) out[(count0 + j) * n + c] = A.array[src[j] * n + c];
  return new THREE.BufferAttribute(out, n, A.normalized);
}

/**
 * Apply a plan (tools/art/bake-paris-coplanar.mjs, v2) to a freshly loaded GLB (its cached template: every clone shares
 * it). The plan moves whole boxes — every triangle of a box by the same offset, never more than its cap. A moved box's
 * vertices move once each; one it shares with triangles that stay or move otherwise (two boxes laid one into the
 * other share their footprint's corners) is copied for it first, so nothing but the box moves. A moved mesh gets a
 * drawn geometry of its own (positions dequantized: a few mm is not on the city blocks' ~3.5 mm grid) with the bounds
 * of the authored one (culling and the sun shadow's casters stay as they were); gameplay keeps measuring the authored
 * geometry (engine/gameplay-geometry.js). The main thread is handed back whenever a slice has run 8 ms (a mesh's
 * geometry is only put in place once complete).
 */
export async function applyParisCoplanarPlan(root, file, plan) {
  if (!plan?.meshes?.length || plan.v !== 2) return;
  if (plan.print && lodPrint(root) !== plan.print) {
    console.warn(`[m15-paris] ${file}: the GLB is not the one its coplanar plan was baked on (re-run tools/art/bake-paris-coplanar.mjs ${file}): skipped`);
    return;
  }
  const byKey = new Map(planMeshes(root).map((m) => [m.key, m.o]));
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert(), M = new THREE.Matrix4(), L = new THREE.Matrix3(), v = new THREE.Vector3();
  const unit = plan.unit ?? 1e-4, cap = (plan.cap ?? 0.012) + unit;
  let t0 = performance.now();
  const breathe = async (force = false) => {
    if (!force && performance.now() - t0 <= 8) return;
    await new Promise((res) => setTimeout(res, 0));
    t0 = performance.now();
  };
  if (plan.meshes.reduce((n, m) => n + m.groups.reduce((k, gr) => k + gr.t.length, 0), 0) > 2000) await breathe(true);   // (a task of its own, not the GLB's)
  for (const mp of plan.meshes) {
    const o = byKey.get(mp.key);
    if (!o) continue;
    const g0 = o.geometry, I0 = g0.index, P0 = g0.getAttribute('position');
    if (!P0) continue;
    L.setFromMatrix4(M.multiplyMatrices(inv, o.matrixWorld)).invert();   // root-space offset -> the mesh's own space
    // each triangle's group (-1: stays); each vertex's user (-2 none yet, -3 used by two)
    const nTri = (I0 ? I0.count : P0.count) / 3, grp = new Int32Array(nTri).fill(-1), offs = [];
    mp.groups.forEach((gr, gi) => {
      const d = Math.hypot(gr.d[0], gr.d[1], gr.d[2]) * unit <= cap;   // (never more: the bake caps its moves)
      offs.push(d ? new THREE.Vector3(gr.d[0] * unit, gr.d[1] * unit, gr.d[2] * unit).applyMatrix3(L) : null);
      let t = 0;
      for (const dt of gr.t) { t += dt; if (d) grp[t / 3] = gi; }
    });
    let idx = I0 ? I0.array : null, count = P0.count;
    const src = [];   // the copied vertices (copy j: vertex P0.count + j)
    if (I0) {
      const user = new Int32Array(P0.count).fill(-2);
      for (let f = 0; f < nTri; f++) for (let k = 0; k < 3; k++) { const i = idx[f * 3 + k], u = user[i]; user[i] = u === -2 || u === grp[f] ? grp[f] : -3; }
      await breathe();
      const copies = new Map();
      for (let f = 0; f < nTri; f++) {
        if (grp[f] < 0) continue;
        for (let k = 0; k < 3; k++) {
          const i = idx[f * 3 + k];
          if (user[i] !== -3) continue;
          const key = i * offs.length + grp[f];
          let j = copies.get(key);
          if (j === undefined) { j = P0.count + src.length; copies.set(key, j); src.push(i); }
          if (idx === I0.array) idx = (P0.count + nTri * 3 > 65535 ? Uint32Array : I0.array.constructor).from(I0.array);
          idx[f * 3 + k] = j;
        }
      }
      if (src.length && idx instanceof Uint16Array && P0.count + src.length > 65535) idx = Uint32Array.from(idx);
      count = P0.count + src.length;
    }
    const pos = floatPositions(P0, new Float32Array(count * 3));
    for (let j = 0; j < src.length; j++) for (let c = 0; c < 3; c++) pos[(P0.count + j) * 3 + c] = pos[src[j] * 3 + c];
    await breathe();
    const done = new Uint8Array(count);
    for (let f = 0; f < nTri; f++) {
      const d = grp[f] >= 0 ? offs[grp[f]] : null;
      if (!d) continue;
      for (let k = 0; k < 3; k++) {
        const i = idx ? idx[f * 3 + k] : f * 3 + k;
        if (done[i]) continue;
        done[i] = 1;
        pos[i * 3] += d.x; pos[i * 3 + 1] += d.y; pos[i * 3 + 2] += d.z;
      }
      if ((f & 8191) === 0) await breathe();
    }
    const g = new THREE.BufferGeometry();
    for (const nm of Object.keys(g0.attributes)) {
      g.setAttribute(nm, nm === 'position' ? new THREE.BufferAttribute(pos, 3) : src.length ? grownAttribute(g0.attributes[nm], P0.count, src) : g0.attributes[nm]);
    }
    if (I0) g.setIndex(idx === I0.array ? I0 : new THREE.BufferAttribute(idx, 1));
    for (const gr of g0.groups) g.addGroup(gr.start, gr.count, gr.materialIndex);
    g.drawRange = { ...g0.drawRange };
    // the authored bounds (the moved boxes stay within a few mm of them): the same culling, the same shadow casters
    if (!g0.boundingBox) g0.computeBoundingBox();
    if (!g0.boundingSphere) g0.computeBoundingSphere();
    g.boundingBox = g0.boundingBox.clone();
    g.boundingSphere = g0.boundingSphere.clone();
    g.userData = { ...(g0.userData || {}), coplanarBaked: true };
    setGameplayGeometry(g, gameplayGeometry(g0));
    o.geometry = g;
    await breathe();
  }
}

/**
 * Merge an art-pass overlay (PASS1_MERGE) into the authored GLB's DRAWN meshes: each overlay mesh's triangles are
 * appended to the authored mesh of the same (shared, cached) material, moved into its space — positions, normals and
 * UVs as floats — so the overlay costs no draw call. Gameplay keeps measuring the authored geometry (the merged one
 * registers it: engine/gameplay-geometry.js). The bounds grow to hold the overlay. Overlay meshes with no authored twin
 * (or other attributes) stay in `over` (returned), to be drawn as they are; the merged ones leave it.
 */
export function mergeParisOverlay(root, over) {
  root.updateMatrixWorld(true);
  over.updateMatrixWorld(true);
  const twin = new Map();
  root.traverse((o) => { if (o.isMesh && !Array.isArray(o.material) && !twin.has(o.material)) twin.set(o.material, o); });
  const left = [], merged = [], M = new THREE.Matrix4(), N = new THREE.Matrix3(), v = new THREE.Vector3();
  const ATTRS = ['position', 'normal', 'uv'];
  over.traverse((s) => {
    if (!s.isMesh) return;
    const o = twin.get(s.material), ga = o?.geometry, gb = s.geometry;
    if (!o || [ga, gb].some((g) => Object.keys(g.attributes).some((k) => !ATTRS.includes(k)) || ATTRS.some((k) => !g.attributes[k]))) { left.push(s); return; }
    M.copy(o.matrixWorld).invert().multiply(s.matrixWorld);
    N.getNormalMatrix(M);
    const na = ga.attributes.position.count, nb = gb.attributes.position.count, n = na + nb;
    const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), uv = new Float32Array(n * 2);
    const A = ga.attributes, Bt = gb.attributes;
    for (let i = 0; i < na; i++) {
      pos[i * 3] = A.position.getX(i); pos[i * 3 + 1] = A.position.getY(i); pos[i * 3 + 2] = A.position.getZ(i);
      nrm[i * 3] = A.normal.getX(i); nrm[i * 3 + 1] = A.normal.getY(i); nrm[i * 3 + 2] = A.normal.getZ(i);
      uv[i * 2] = A.uv.getX(i); uv[i * 2 + 1] = A.uv.getY(i);
    }
    if (!ga.boundingBox) ga.computeBoundingBox();
    const box = ga.boundingBox.clone();
    for (let j = 0; j < nb; j++) {
      const i = na + j;
      v.fromBufferAttribute(Bt.position, j).applyMatrix4(M);
      pos[i * 3] = v.x; pos[i * 3 + 1] = v.y; pos[i * 3 + 2] = v.z;
      box.expandByPoint(v);
      v.fromBufferAttribute(Bt.normal, j).applyMatrix3(N).normalize();
      nrm[i * 3] = v.x; nrm[i * 3 + 1] = v.y; nrm[i * 3 + 2] = v.z;
      uv[i * 2] = Bt.uv.getX(j); uv[i * 2 + 1] = Bt.uv.getY(j);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    if (ga.index || gb.index) {
      const ia = ga.index ? ga.index.array : null, ib = gb.index ? gb.index.array : null;
      const ca = ia ? ia.length : na, cb = ib ? ib.length : nb;
      const idx = new (n > 65535 ? Uint32Array : Uint16Array)(ca + cb);
      for (let k = 0; k < ca; k++) idx[k] = ia ? ia[k] : k;
      for (let k = 0; k < cb; k++) idx[ca + k] = na + (ib ? ib[k] : k);
      g.setIndex(new THREE.BufferAttribute(idx, 1));
    }
    g.boundingBox = box;
    g.computeBoundingSphere();
    g.userData = { ...(ga.userData || {}), pass1Merged: true };
    setGameplayGeometry(g, gameplayGeometry(ga));
    o.geometry = g;
    merged.push(s);
  });
  for (const s of merged) s.removeFromParent();   // (what is left of `over` is drawn as it is)
  return left;
}

/** Load and cache a Blender-authored Paris GLB with Shadow Six PBR materials applied. */
function loadParisGLB(file) {
  if (!HAS_DOM) return Promise.resolve(new THREE.Group());
  if (GLB_CACHE.has(file)) return GLB_CACHE.get(file).then((g) => g.clone(true));
  const planP = parisCoplanarPlan(file);
  const p = new Promise((resolve, reject) => {
    getLoader().load(`${PARIS_BASE}${file}`, async (gltf) => {
      const root = gltf.scene || new THREE.Group();
      root.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = true;
        o.receiveShadow = true;
        const origName = Array.isArray(o.material) ? '' : (o.material?.name || '');
        const remap = GLB_MAT_REMAP[file];
        const matFor = (n) => parisMaterial((remap && remap[String(n || '').replace(/\.\d+$/, '')]) || n);
        if (Array.isArray(o.material)) o.material = o.material.map((m) => matFor(m?.name));
        else o.material = matFor(o.material?.name);
        parisGLBGeometry(o, file, origName);
      });
      // (a plan that fails to apply leaves the model as authored: never the load)
      try { await applyParisCoplanarPlan(root, file, await planP); } catch (err) { console.warn(`[m15-paris] ${file}: coplanar plan not applied`, err); }
      const ovl = PASS1_OVERLAY[file];
      if (!ovl) { resolve(root); return; }
      loadParisGLB(ovl).then((over) => {
        const left = PASS1_MERGE.has(file) ? mergeParisOverlay(root, over) : null;
        if (left && !left.length) { resolve(root); return; }
        const grp = new THREE.Group();
        grp.name = 'paris:pass1_overlay';
        grp.userData.clip = false;   // drawn only: no nav / overhead / sight / top measure reads it
        grp.add(over);
        root.add(grp);
        resolve(root);
      }, () => resolve(root));
    }, undefined, reject);
  });
  GLB_CACHE.set(file, p);
  return p.then((g) => g.clone(true));
}

/**
 * Swap a mission structure's placeholder mesh with a Blender-authored Paris GLB.
 * Attaches `o.userData.artReady` so Game.loadMission awaits the GLB before finishing load.
 */
function swapWithGLB(world, id, file, opts = {}) {
  const rec = world.structures?.get?.(id);
  const o = rec?.object3d;
  if (!o) return null;
  const hideNonParis = () => {
    for (const c of o.children) {
      if (!c.name?.startsWith('paris:')) c.visible = false;
    }
  };
  hideNonParis();
  o.visible = true;
  // If the structure also had an async building-library LOD load (e.g. variant: 'bridge_stone_arch'),
  // keep its stock LOD hidden after it settles so ONLY our bespoke Paris GLB is ever rendered!
  if (rec?.library?.ready) rec.library.ready.then(hideNonParis, () => {});
  const ready = loadParisGLB(file).then((mesh) => {
    hideNonParis();
    mesh.name = `paris:${id}`;
    if (opts.scale) mesh.scale.setScalar(opts.scale);
    if (opts.yOffset) mesh.position.y += opts.yOffset;
    if (opts.rotY) mesh.rotation.y += opts.rotY;
    o.add(mesh);
    o.userData.artSwapped = true;
    return mesh;
  }).catch((err) => {
    console.warn(`[m15-paris] failed loading ${file} for ${id}:`, err);
    for (const c of o.children) c.visible = true;
  });
  o.userData.artReady = ready;
  return ready;
}

/** Visual demolition charges wired along the Pont Royal bridge parapets (extinguished when o1 completes). */
function buildBridgeCharges(world) {
  const g = new THREE.Group();
  g.name = 'm15:bridge_charges';
  const boxMat = new THREE.MeshStandardMaterial({ color: 0x4b533b, roughness: 0.75 });
  const wireMat = new THREE.MeshStandardMaterial({ color: 0x2a2420, roughness: 0.9 });
  const lampMat = new THREE.MeshStandardMaterial({ color: 0xaa1812, emissive: 0xff2211, emissiveIntensity: 2.0 });
  const lamps = [];
  for (const [cx, cz] of [[275.4, 110.6], [282.0, 111.6], [274.6, 117.2], [281.2, 118.4]]) {
    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.35, 0.65), boxMat);
    pack.position.set(cx, 4.02, cz);
    pack.castShadow = true;
    g.add(pack);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), lampMat);
    lamp.position.set(cx, 4.26, cz);
    g.add(lamp);
    lamps.push(lamp);
  }
  // Wire routed cleanly along Pont Royal's inner stone carriageway curb (NEVER floating mid-air across the arch!)
  const cable = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.04, 7.2), wireMat);
  cable.position.set(275.0, 3.92, 113.9);
  cable.rotation.y = 0.12;
  g.add(cable);
  g.userData.lamps = lamps;
  g.userData.lampMat = lampMat;
  world.scene.add(g);
  world._m15Charges = g;
  return g;
}

// ================================================================== 1944 PARIS GROUND DRESSING (Puddles, Grime, Earth Variation, Curbed Bays & Street Debris!)
/** Procedural organic alpha-feathered decal texture (512×512) for rain puddles, grime/oil stains, and worn earth patches. */
function makeGroundDecalTexture(kind) {
  if (!HAS_DOM) return null;
  const S = 512;
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  const R = makeRng(kind === 'puddle' ? 19441 : kind === 'grime' ? 19442 : 19443);

  // Build an organic multi-lobe silhouette mask so decals NEVER look like circles or ovals!
  const drawBlob = (cx, cy, rx, ry, col0, col1, nLobes = 10) => {
    const gr = g.createRadialGradient(cx, cy, Math.min(rx, ry) * 0.12, cx, cy, Math.max(rx, ry));
    gr.addColorStop(0, col0);
    gr.addColorStop(0.65, col0);
    gr.addColorStop(1, col1);
    g.fillStyle = gr;
    g.beginPath();
    for (let k = 0; k <= 36; k++) {
      const a = (k / 36) * Math.PI * 2;
      const wob = 0.78 + 0.16 * Math.sin(a * 3 + nLobes) + 0.10 * Math.cos(a * 5 - nLobes * 1.7) + 0.06 * Math.sin(a * 7 + 1.2);
      const x = cx + Math.cos(a) * rx * wob;
      const y = cy + Math.sin(a) * ry * wob;
      if (k === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.closePath();
    g.fill();
  };

  if (kind === 'puddle') {
    // Dark damp rim halo + cool reflective sky-tinted rain puddle core!
    drawBlob(256, 256, 224, 186, 'rgba(30,32,36,0.44)', 'rgba(30,32,36,0)', 4);
    drawBlob(256, 256, 178, 146, 'rgba(72,88,104,0.68)', 'rgba(54,64,76,0)', 7);
    drawBlob(246, 244, 128, 102, 'rgba(130,152,172,0.52)', 'rgba(84,102,118,0)', 9);
  } else if (kind === 'grime') {
    // Soot, motor oil, gutter grime & worn wheel-track staining
    drawBlob(256, 256, 228, 198, 'rgba(38,34,30,0.42)', 'rgba(38,34,30,0)', 5);
    drawBlob(270, 240, 150, 130, 'rgba(24,22,20,0.36)', 'rgba(24,22,20,0)', 11);
    for (let i = 0; i < 180; i++) {
      const a = R() * Math.PI * 2, d = Math.sqrt(R()) * 200;
      g.fillStyle = `rgba(26,22,18,${(0.08 + R() * 0.14).toFixed(2)})`;
      g.fillRect(256 + Math.cos(a) * d, 256 + Math.sin(a) * d, 4 + R() * 14, 3 + R() * 9);
    }
  } else {
    // Packed-earth / crushed Parisian stabilisé gravel / churned soil variation patch (ZERO green!)
    drawBlob(256, 256, 232, 206, 'rgba(98,84,66,0.46)', 'rgba(98,84,66,0)', 6);
    drawBlob(240, 270, 160, 140, 'rgba(72,62,48,0.38)', 'rgba(72,62,48,0)', 13);
    for (let i = 0; i < 420; i++) {
      const a = R() * Math.PI * 2, d = Math.sqrt(R()) * 215;
      const tone = R() < 0.5 ? 'rgba(64,54,42,' : 'rgba(148,132,108,';
      g.fillStyle = `${tone}${(0.10 + R() * 0.18).toFixed(2)})`;
      g.fillRect(256 + Math.cos(a) * d, 256 + Math.sin(a) * d, 3 + R() * 9, 3 + R() * 8);
    }
  }

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Procedural 1024×1024 PBR worn, patchy 1940 occupied-Paris park grass ("Pelouse, Août 1944") — tired, sun-parched late-August
 *  meadow turf with crisp micro grass-blade texture, normalMap blade relief, roughnessMap dew/dry variation & ZERO mowing stripes! */
function makeParisLawnPBR() {
  if (!HAS_DOM) return {};
  const S = 1024;
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  const cN = document.createElement('canvas'); cN.width = cN.height = S;
  const gN = cN.getContext('2d');
  const cR = document.createElement('canvas'); cR.width = cR.height = S;
  const gR = cR.getContext('2d');
  const R = makeRng(19440899);
  g.fillStyle = '#3f5729'; g.fillRect(0, 0, S, S);
  gN.fillStyle = 'rgb(128,128,255)'; gN.fillRect(0, 0, S, S);
  gR.fillStyle = 'rgb(228,228,228)'; gR.fillRect(0, 0, S, S);

  // Seamless toroidal radial blotch helper so zero tile edges ever appear even before antiTile hex blending!
  const drawWrapBlob = (ctx, x, y, rx, ry, rot, col, a) => {
    for (const ox of [-S, 0, S]) {
      for (const oy of [-S, 0, S]) {
        const cx = x + ox, cy = y + oy;
        const mR = Math.max(rx, ry);
        if (cx + mR < 0 || cx - mR > S || cy + mR < 0 || cy - mR > S) continue;
        ctx.save(); ctx.translate(cx, cy); ctx.rotate(rot); ctx.scale(1, ry / rx);
        const gr = ctx.createRadialGradient(0, 0, rx * 0.08, 0, 0, rx);
        gr.addColorStop(0, `rgba(${col},${a.toFixed(3)})`);
        gr.addColorStop(0.62, `rgba(${col},${(a * 0.42).toFixed(3)})`);
        gr.addColorStop(1, `rgba(${col},0)`);
        ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(0, 0, rx, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
    }
  };

  // 1) Broad organic painterly meadow drifts, shaded damp moss pools, dry late-August tawny straw & worn bare-earth patches!
  for (let i = 0; i < 110; i++) {
    const x = R() * S, y = R() * S;
    const rx = 56 + R() * 135, ry = 38 + R() * 98, rot = R() * Math.PI;
    const pick = R();
    if (pick < 0.30)      { drawWrapBlob(g, x, y, rx, ry, rot, '98,128,54',  0.26 + R() * 0.22); drawWrapBlob(gR, x, y, rx, ry, rot, '210,210,210', 0.35); }
    else if (pick < 0.58) { drawWrapBlob(g, x, y, rx, ry, rot, '24,46,16',   0.28 + R() * 0.22); drawWrapBlob(gR, x, y, rx, ry, rot, '196,196,196', 0.40); }
    else if (pick < 0.82) { drawWrapBlob(g, x, y, rx, ry, rot, '142,132,68', 0.26 + R() * 0.20); drawWrapBlob(gR, x, y, rx, ry, rot, '246,246,246', 0.45); }
    else                  { drawWrapBlob(g, x, y, rx, ry, rot, '118,98,66',  0.28 + R() * 0.22); drawWrapBlob(gR, x, y, rx, ry, rot, '252,252,252', 0.50); }
  }

  // 2) Medium irregular patchy turf tufts, clover clumps & dry-grass mottling
  for (let i = 0; i < 620; i++) {
    const x = R() * S, y = R() * S;
    const rx = 10 + R() * 38, ry = 8 + R() * 28, rot = R() * Math.PI;
    const pick = R();
    if (pick < 0.34)      drawWrapBlob(g, x, y, rx, ry, rot, '104,134,54', 0.22 + R() * 0.16);
    else if (pick < 0.66) drawWrapBlob(g, x, y, rx, ry, rot, '20,42,14',   0.24 + R() * 0.16);
    else if (pick < 0.86) drawWrapBlob(g, x, y, rx, ry, rot, '152,138,72', 0.22 + R() * 0.14);
    else                  drawWrapBlob(g, x, y, rx, ry, rot, '110,90,60',  0.24 + R() * 0.16);
  }

  // 3) Subtle, broken irregular worn pedestrian scuff trails
  for (let i = 0; i < 8; i++) {
    let px = R() * S, py = R() * S, ang = R() * Math.PI * 2;
    const steps = 10 + Math.floor(R() * 12);
    for (let s = 0; s < steps; s++) {
      ang += (R() - 0.5) * 0.45;
      px = (px + Math.cos(ang) * (24 + R() * 18) + S) % S;
      py = (py + Math.sin(ang) * (24 + R() * 18) + S) % S;
      drawWrapBlob(g, px, py, 20 + R() * 24, 15 + R() * 18, ang, '124,106,70', 0.16 + R() * 0.12);
    }
  }

  // 4) Crisp high-contrast grass-blade clusters, dark soil/thatch pinpoints, clover flecks & 3D blade-tuft normalMap!
  for (let i = 0; i < 85000; i++) {
    const x = R() * S, y = R() * S;
    const pick = R();
    const ang = R() * Math.PI;
    const bw = 1.1 + R() * 1.6, bh = 2.4 + R() * 4.4;
    if (pick < 0.34)      g.fillStyle = 'rgba(14,32,8,0.46)';      // deep grass-tuft root shadow
    else if (pick < 0.64) g.fillStyle = 'rgba(120,152,64,0.42)';   // crisp sunlit grass blade tip
    else if (pick < 0.80) g.fillStyle = 'rgba(168,152,82,0.38)';   // dry late-August straw wisp
    else if (pick < 0.92) g.fillStyle = 'rgba(84,112,42,0.40)';    // mid meadow blade
    else                  g.fillStyle = 'rgba(92,76,48,0.42)';     // fine earth / thatch speck
    g.save(); g.translate(x, y); g.rotate(ang);
    g.fillRect(-bw * 0.5, -bh * 0.5, bw, bh);
    g.restore();
    // Perturb turf normalMap & roughnessMap for tactile sunlit grass micro-relief at 1:1 in 02 & 04!
    if ((i & 1) === 0) {
      const nx = Math.round(92 + R() * 72), ny = Math.round(92 + R() * 72);
      gN.fillStyle = `rgb(${nx},${ny},232)`;
      gN.fillRect(x, y, 2.0 + R() * 2.2, 2.0 + R() * 2.2);
    }
    if ((i & 3) === 0) {
      const rv = pick < 0.64 ? 202 : 244;
      gR.fillStyle = `rgb(${rv},${rv},${rv})`;
      gR.fillRect(x, y, 2.5, 2.5);
    }
  }
  const wrap = (cv, srgb) => {
    const t = new THREE.CanvasTexture(cv);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    return t;
  };
  return {
    map: wrap(c, true),
    normalMap: wrap(cN, false),
    roughnessMap: wrap(cR, false),
  };
}

/** Procedural 512×512 decorative Parisian plaza paving inlay textures:
 *  - 'etoile': bold 12-ray Napoleonic cobblestone star + concentric granite rings + radial avenue crosswalks!
 *  - 'concorde': classical octagonal pale Lutetian limestone slab paving with subtle radial granite channels!
 *  - 'parvis' / 'louvre': authentic large pale Parisian Lutetian limestone slabs ("dalles de pierre" — ZERO checkerboard!)
 */
function makePlazaInlayTexture(kind) {
  if (!HAS_DOM) return null;
  const S = 512;
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  const cx = S * 0.5, cy = S * 0.5;
  const R = makeRng(kind.charCodeAt(0) * 1944 + kind.length * 73);
  g.clearRect(0, 0, S, S);

  if (kind === 'etoile') {
    // Iconic Place de l'Étoile 12-pointed radiating cobblestone star — subtle weathered Parisian granite contrast (not graphic sunburst!)
    g.save();
    g.beginPath(); g.arc(cx, cy, 250, 0, Math.PI * 2); g.clip();
    // 24 alternating weathered pale-granite & mid-slate fan-pavé sectors (soft architectural contrast!)
    for (let i = 0; i < 24; i++) {
      const a0 = (i / 24) * Math.PI * 2;
      const a1 = ((i + 1) / 24) * Math.PI * 2;
      g.fillStyle = i % 2 === 0 ? 'rgba(204,198,186,0.17)' : 'rgba(84,82,76,0.14)';
      g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, 248, a0, a1); g.closePath(); g.fill();
    }
    // 12 subtle weathered limestone radiating spoke bands pointing down all 12 Parisian avenues
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      g.strokeStyle = 'rgba(214,208,196,0.28)';
      g.lineWidth = 6.5;
      g.beginPath(); g.moveTo(cx + Math.cos(a) * 62, cy + Math.sin(a) * 62); g.lineTo(cx + Math.cos(a) * 246, cy + Math.sin(a) * 246); g.stroke();
      // Subtle avenue-mouth kerb shadow
      g.strokeStyle = 'rgba(66,64,60,0.20)';
      g.lineWidth = 2.5;
      g.beginPath(); g.moveTo(cx + Math.cos(a - 0.04) * 186, cy + Math.sin(a - 0.04) * 186); g.lineTo(cx + Math.cos(a - 0.04) * 246, cy + Math.sin(a - 0.04) * 246); g.stroke();
    }
    // Softened concentric granite carriageway rings + weathered ceremonial island apron around the Arc de Triomphe
    for (const [rad, lw, col] of [
      [244, 10, 'rgba(66,64,60,0.24)'],  [228, 6, 'rgba(212,206,194,0.25)'],
      [182,  7, 'rgba(72,70,66,0.20)'],  [168, 4, 'rgba(210,204,192,0.22)'],
      [112,  8, 'rgba(66,64,60,0.22)'],  [98,  6, 'rgba(212,206,194,0.28)'],
    ]) {
      g.strokeStyle = col; g.lineWidth = lw;
      g.beginPath(); g.arc(cx, cy, rad, 0, Math.PI * 2); g.stroke();
    }
    // Warm weathered stone ceremonial disc beneath the Arc de Triomphe
    g.fillStyle = 'rgba(204,198,186,0.28)';
    g.beginPath(); g.arc(cx, cy, 94, 0, Math.PI * 2); g.fill();
    // Rich weathered Parisian cobblestone & tire-wear mottling across the whole plaza
    for (let i = 0; i < 420; i++) {
      const x = R() * S, y = R() * S, r = 4 + R() * 18;
      g.fillStyle = R() < 0.58 ? `rgba(48,45,40,${(0.04 + R() * 0.06).toFixed(3)})` : `rgba(216,210,198,${(0.04 + R() * 0.05).toFixed(3)})`;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
    g.restore();
  } else if (kind === 'concorde') {
    // Classical pale Parisian Lutetian limestone slabs ("dalles") with subtle octagonal border & radial drainage bands
    g.save();
    g.beginPath(); g.arc(cx, cy, 246, 0, Math.PI * 2); g.clip();
    const slabW = 48, slabH = 32;
    const tones = ['rgba(224,216,200,0.46)', 'rgba(216,208,190,0.44)', 'rgba(230,223,208,0.48)', 'rgba(208,200,184,0.42)'];
    for (let row = 0; row < S / slabH + 1; row++) {
      const ox = (row % 2) * (slabW * 0.5);
      for (let col = -1; col < S / slabW + 1; col++) {
        const x = col * slabW + ox, y = row * slabH;
        g.fillStyle = tones[Math.floor(R() * tones.length)];
        g.fillRect(x + 1.5, y + 1.5, slabW - 3, slabH - 3);
        g.strokeStyle = 'rgba(92,86,76,0.28)'; g.lineWidth = 1.5;
        g.strokeRect(x + 1.5, y + 1.5, slabW - 3, slabH - 3);
      }
    }
    // Subtle pale granite radial compass bands around the Luxor Obelisk
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      g.strokeStyle = 'rgba(128,120,108,0.34)'; g.lineWidth = 6;
      g.beginPath(); g.moveTo(cx + Math.cos(a) * 52, cy + Math.sin(a) * 52); g.lineTo(cx + Math.cos(a) * 242, cy + Math.sin(a) * 242); g.stroke();
    }
    for (const [rad, lw] of [[240, 8], [164, 5], [76, 6]]) {
      g.strokeStyle = 'rgba(96,90,80,0.38)'; g.lineWidth = lw;
      g.beginPath(); g.arc(cx, cy, rad, 0, Math.PI * 2); g.stroke();
    }
    g.restore();
  } else {
    // Authentic large weathered Parisian Lutetian limestone slabs ("dalles de pierre") with strong slab-to-slab tonal variation & damp joints!
    const slabW = 58, slabH = 38;
    const tones = [
      'rgba(226,218,200,0.62)', 'rgba(204,195,178,0.58)', 'rgba(236,229,214,0.64)',
      'rgba(188,179,162,0.58)', 'rgba(216,207,190,0.60)', 'rgba(196,189,174,0.56)',
    ];
    for (let row = 0; row < 13; row++) {
      const y = 16 + row * slabH;
      if (y + slabH > S - 14) break;
      const ox = (row % 2) * (slabW * 0.5);
      for (let col = -1; col < 10; col++) {
        const x = 16 + col * slabW + ox;
        if (x + slabW < 18 || x > S - 18) continue;
        const x0 = Math.max(18, x + 2), x1 = Math.min(S - 18, x + slabW - 2);
        if (x1 - x0 < 8) continue;
        g.fillStyle = tones[Math.floor(R() * tones.length)];
        g.fillRect(x0, y + 2, x1 - x0, slabH - 4);
        g.strokeStyle = 'rgba(84,78,68,0.44)'; g.lineWidth = 2.2;
        g.strokeRect(x0, y + 2, x1 - x0, slabH - 4);
      }
    }
    // Subtle pale granite curb frame + organic rainwater & foot-traffic weathering patches
    g.strokeStyle = 'rgba(92,86,74,0.54)'; g.lineWidth = 8; g.strokeRect(16, 16, S - 32, S - 32);
    for (let i = 0; i < 210; i++) {
      const x = R() * S, y = R() * S, r = 12 + R() * 38;
      g.fillStyle = R() < 0.65 ? `rgba(68,62,52,${(0.05 + R() * 0.08).toFixed(3)})` : `rgba(238,232,218,${(0.05 + R() * 0.07).toFixed(3)})`;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// Exact 3 Seine water channel polygons (shared between dry-land macro ground overlay & whole-river distance water overlay)
const SEINE_WATER_POLYS = [
  [
    [0, 224], [14, 210], [34, 184], [54, 155], [78, 120], [105, 106], [142, 96], [177, 93],
    [214, 90], [252, 99], [282, 107], [312, 113], [354, 119],
    [354, 134], [310, 127], [280, 122], [250, 114], [213, 105], [178, 108], [145, 112],
    [112, 121], [91, 134], [66, 169], [46, 204], [25, 240], [0, 240],
  ],
  [
    [352, 118], [384, 110], [418, 119], [440, 127],
    [440, 137], [416, 129], [384, 120], [354, 127],
  ],
  [
    [352, 131], [376, 145], [404, 157], [440, 169],
    [440, 180], [402, 168], [372, 154], [350, 136],
  ],
];

/**
 * Purely visual 1944 occupied-Paris ground dressing (zero nav/gameplay impact, ZERO Z-fighting):
 *   0) Whole-map 2048×1200 macro painterly 1944 ground-tone & park-meadow overlay (survives 320m overview mipmaps!)
 *   1) Granite curb borders + weathered 1944 Parisian lawn parterres (pelouses) & wrought-iron border hoops
 *      in Champ de Mars, Esplanade des Invalides, Cours la Reine, Quai Branly & Champs-Élysées verges
 *   2) Distinct decorative Parisian plaza paving medallions (Concorde sunburst, Étoile 12-ray star, Parvis Notre-Dame, Louvre, Trocadéro)
 *   3) Mirror-sheen rain puddles, grime/oil/wear tracks & packed-earth variation patches
 *   4) August 1944 street & barricade debris (loose pavés, sandbag stacks, timber planks, supply crates, scattered leaflets)
 */
function buildParisGroundDressing(world) {
  if (!HAS_DOM || !world?.scene) return;
  const g = new THREE.Group();
  g.name = 'm15:ground_dressing';
  const R = makeRng(19440822);

  // --- 0. WHOLE-MAP 2048×1200 MACRO PAINTERLY 1944 GROUND-TONE & PARK-MEADOW OVERLAY (y = 0.015, strictly dry land!) ---
  // Breaks up mipmap flattening at 320m wide angles (m15-overview, m15-eiffel-tower, m15-notre-dame) with district-scale
  // weathered cobble/asphalt/limestone variation, worn 1944 parkland meadows, gravel allées & shaded canopy pools!
  {
    const W = 2048, H = 1200;
    const x0 = -40, x1 = 480, z0 = -30, z1 = 270;
    const wx = (x) => ((x - x0) / (x1 - x0)) * W;
    const wz = (z) => ((z - z0) / (z1 - z0)) * H;
    const scX = W / (x1 - x0), scZ = H / (z1 - z0);
    const cM = document.createElement('canvas'); cM.width = W; cM.height = H;
    const ctx = cM.getContext('2d');
    const Rm = makeRng(19440815);
    ctx.clearRect(0, 0, W, H);

    // Layer A: Broad district-scale urban ground variation (kills uniform flat sandy-tan ground across every wide shot!)
    // Cool slate-granite pavé wash across quays, Marais, 7th Arr. & Left Bank; warmer pale limestone on grand squares.
    for (let i = 0; i < 420; i++) {
      const mx = Rm() * W, my = Rm() * H, mr = 32 + Rm() * 115;
      const gr = ctx.createRadialGradient(mx, my, 6, mx, my, mr);
      const p = Rm();
      if (p < 0.36)      gr.addColorStop(0, `rgba(42,46,52,${(0.24 + Rm() * 0.16).toFixed(3)})`);   // cool worn Paris granite pavé / bitumen
      else if (p < 0.64) gr.addColorStop(0, `rgba(68,70,72,${(0.22 + Rm() * 0.15).toFixed(3)})`);   // weathered grey cobbled quarter
      else if (p < 0.84) gr.addColorStop(0, `rgba(54,48,40,${(0.20 + Rm() * 0.14).toFixed(3)})`);   // damp wartime soot & wheel-track patina
      else               gr.addColorStop(0, `rgba(176,170,154,${(0.18 + Rm() * 0.12).toFixed(3)})`); // sun-bleached limestone flagstone drift
      gr.addColorStop(1, 'rgba(60,60,60,0)');
      ctx.fillStyle = gr;
      ctx.beginPath(); ctx.arc(mx, my, mr, 0, Math.PI * 2); ctx.fill();
    }
    // Darker weathered grey-granite cobblestone quaysides along BOTH Seine banks (kills flat pale beige quay stretches!)
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const paintQuayBand = (pts, widthM, rgba) => {
      ctx.strokeStyle = rgba; ctx.lineWidth = widthM * scX;
      ctx.beginPath();
      pts.forEach(([x, z], idx) => { if (idx === 0) ctx.moveTo(wx(x), wz(z)); else ctx.lineTo(wx(x), wz(z)); });
      ctx.stroke();
    };
    paintQuayBand([[0, 214], [34, 178], [52, 148], [76, 114], [106, 98], [142, 88], [177, 86], [214, 83], [252, 92], [282, 100], [312, 106], [352, 111], [384, 103], [440, 120]], 11.5, 'rgba(46,50,56,0.34)');
    paintQuayBand([[28, 240], [50, 206], [70, 174], [95, 139], [116, 126], [148, 118], [178, 114], [213, 112], [250, 120], [280, 128], [312, 133], [350, 142], [374, 160], [404, 174], [440, 186]], 12.0, 'rgba(46,50,56,0.34)');
    // Weathered limestone paving variation across grand squares (Eiffel base, Trocadéro, Concorde, Parvis Notre-Dame, Châtelet)
    for (const [qx, qz, rx, rz, ang, col] of [
      [76, 174, 24, 20, -0.55, 'rgba(130,126,116,0.28)'],
      [38, 152, 18, 14, -1.02, 'rgba(148,144,132,0.30)'],
      [218.5, 70.5, 22, 18, 0.22, 'rgba(156,152,140,0.26)'],
      [392, 144, 22, 14, -0.31,'rgba(148,144,134,0.26)'],
      [365, 106, 18, 12, -0.20,'rgba(72,74,76,0.32)'],
    ]) {
      ctx.save(); ctx.translate(wx(qx), wz(qz)); ctx.rotate(ang);
      const gr = ctx.createRadialGradient(0, 0, 10, 0, 0, rx * scX);
      gr.addColorStop(0, col); gr.addColorStop(1, 'rgba(120,120,115,0)');
      ctx.fillStyle = gr; ctx.beginPath(); ctx.ellipse(0, 0, rx * scX, rz * scZ, 0, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    // Layer B: Rich mottled 1944 Parisian park-meadow & canopy-shade ground paint across ALL major parks & gardens!
    // Ensures Champ de Mars, Gros-Caillou, Esplanade des Invalides, Cours la Reine, Quai Branly, Tuileries & Square Jean XXIII
    // read as authentic varied green French parkland with gravel allées even from 320 m overview!
    const parkZones = [
      // [cx, cz, rx, rz, rotRad, strength]
      [110.0, 195.0, 42.0, 21.0,  0.55, 0.90], // Full Champ de Mars (Eiffel Tower to École Militaire)
      [183.0, 142.0, 27.0, 31.0,  0.08, 0.88], // Full Esplanade des Invalides
      [144.0, 127.0, 22.0, 12.5, -0.10, 0.86], // Square du Gros-Caillou + link to Invalides
      [104.0, 142.0, 20.0, 10.5,  0.34, 0.84], // Quai Branly / Eiffel NE riverside gardens
      [148.0,  81.0, 46.0, 13.5,  0.16, 0.94], // Jardins des Champs-Élysées & Cours la Reine (opaque mottled turf, ZERO cobble bleed!)
      [136.0,  56.0, 56.0, 10.5,  0.23, 0.88], // Champs-Élysées planted tree verges (opaque mottled turf!)
      [294.0,  90.5, 16.0, 11.0,  0.14, 0.92], // Tuileries west gardens
      [426.0, 154.0, 18.0,  9.5,  0.31, 0.88], // Square Jean-XXIII & Notre-Dame SE riverside garden
      [ 40.0, 150.0, 14.0, 16.0,  1.02, 0.72], // Trocadéro lower flank terraces
      [ 56.0, 198.0, 16.0,  6.0,  1.00, 0.80], // Grenelle SW riverside green verge
      [ 20.0, 182.0, 15.0,  6.0,  0.96, 0.80], // Passy Right Bank green verge
      [258.5, 130.5, 10.0,  6.0,  0.26, 0.82], // Square Voltaire
      [275.5, 174.5,  8.5, 12.0, -0.12, 0.82], // Square du Bac
      [364.0, 107.0, 10.0,  6.0,  0.22, 0.78], // Place du Châtelet garden
    ];
    for (const [px, pz, rx, rz, ang, str] of parkZones) {
      ctx.save();
      ctx.translate(wx(px), wz(pz));
      ctx.rotate(ang);
      const rpx = rx * scX, rpz = rz * scZ;
      // Opaque feathered mossy 1940 park-meadow base (prevents underlying cobblestone rows bleeding through uncurbed park lawns in 02 & 10!)
      const coreA = Math.min(0.98, str * 1.06);
      const midA  = Math.min(0.94, str * 0.96);
      const bg = ctx.createRadialGradient(0, 0, Math.min(rpx, rpz) * 0.12, 0, 0, Math.max(rpx, rpz));
      bg.addColorStop(0.0, `rgba(60,84,40,${coreA.toFixed(2)})`);
      bg.addColorStop(0.72, `rgba(54,76,36,${midA.toFixed(2)})`);
      bg.addColorStop(1.0, 'rgba(54,76,36,0)');
      ctx.fillStyle = bg;
      ctx.beginPath(); ctx.ellipse(0, 0, rpx, rpz, 0, 0, Math.PI * 2); ctx.fill();
      // Clip organic 1940 turf mottling, bare-earth scuffs, desire paths & grain cleanly inside each park zone ellipse
      ctx.save();
      ctx.beginPath(); ctx.ellipse(0, 0, rpx * 0.94, rpz * 0.94, 0, 0, Math.PI * 2); ctx.clip();
      for (let k = 0; k < 140; k++) {
        const a = Rm() * Math.PI * 2, d = Math.sqrt(Rm()) * 0.92;
        const ox = Math.cos(a) * rpx * d, oy = Math.sin(a) * rpz * d;
        const brx = (0.07 + Rm() * 0.24) * Math.min(rpx, rpz);
        const bry = brx * (0.50 + Rm() * 0.80);
        const rotB = Rm() * Math.PI;
        ctx.save(); ctx.translate(ox, oy); ctx.rotate(rotB); ctx.scale(1, bry / brx);
        const mg = ctx.createRadialGradient(0, 0, 2, 0, 0, brx);
        const pk = Rm();
        if (pk < 0.28)      mg.addColorStop(0, `rgba(22,38,14,${(0.46 + Rm() * 0.28).toFixed(2)})`);   // deep canopy shade / damp moss
        else if (pk < 0.56) mg.addColorStop(0, `rgba(104,126,52,${(0.44 + Rm() * 0.28).toFixed(2)})`); // sunlit warm olive-meadow turf
        else if (pk < 0.78) mg.addColorStop(0, `rgba(148,134,70,${(0.42 + Rm() * 0.26).toFixed(2)})`); // dry late-August straw & clover
        else                mg.addColorStop(0, `rgba(124,104,68,${(0.48 + Rm() * 0.28).toFixed(2)})`); // worn wartime bare-earth patch
        mg.addColorStop(1, 'rgba(54,76,36,0)');
        ctx.fillStyle = mg;
        ctx.beginPath(); ctx.arc(0, 0, brx, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
      // Organic meandering foot-worn dirt trails & tree-root scuffs breaking up large uncurbed lawns (especially 02!)
      for (let t = 0; t < 6; t++) {
        let tx = (Rm() - 0.5) * rpx * 1.15, ty = (Rm() - 0.5) * rpz * 1.15;
        let ta = Rm() * Math.PI * 2;
        for (let s = 0; s < 10; s++) {
          ta += (Rm() - 0.5) * 0.65;
          tx += Math.cos(ta) * (10 + Rm() * 15);
          ty += Math.sin(ta) * (10 + Rm() * 15);
          const tr = 9 + Rm() * 16;
          const tg = ctx.createRadialGradient(tx, ty, 1, tx, ty, tr);
          tg.addColorStop(0, `rgba(128,108,74,${(0.36 + Rm() * 0.22).toFixed(2)})`);
          tg.addColorStop(1, 'rgba(128,108,74,0)');
          ctx.fillStyle = tg;
          ctx.beginPath(); ctx.arc(tx, ty, tr, 0, Math.PI * 2); ctx.fill();
        }
      }
      // Multi-scale organic grass-tuft, clover & soil grain (sized to survive 0.52-zoom mipmaps cleanly!)
      for (let s = 0; s < 5600; s++) {
        const a = Rm() * Math.PI * 2, d = Math.sqrt(Rm()) * 0.94;
        const ox = Math.cos(a) * rpx * d, oy = Math.sin(a) * rpz * d;
        const pk = Rm();
        const sz = s < 1200 ? (2.8 + Rm() * 3.6) : (1.6 + Rm() * 2.4);
        ctx.fillStyle = pk < 0.34 ? 'rgba(14,30,8,0.52)' : pk < 0.64 ? 'rgba(122,146,62,0.48)' : pk < 0.84 ? 'rgba(164,148,80,0.46)' : 'rgba(112,92,58,0.48)';
        ctx.fillRect(ox, oy, sz, sz * (0.7 + Rm() * 0.6));
      }
      ctx.restore();
      ctx.restore();
    }
    // Crisp formal crushed-gravel allées ("sable stabilisé") cut softly through Champ de Mars & Esplanade des Invalides!
    paintQuayBand([[84, 179], [140, 214]], 3.2, 'rgba(156,148,130,0.46)');
    paintQuayBand([[180, 118], [186, 168]], 3.6, 'rgba(156,148,130,0.42)');

    // Layer C: STRICTLY erase all 3 Seine water polygons (+2m riverbank safety margin) so ZERO ground pixels ever touch water!
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = '#000'; ctx.strokeStyle = '#000'; ctx.lineWidth = 2.2 * scX; ctx.lineJoin = 'round';
    for (const poly of SEINE_WATER_POLYS) {
      ctx.beginPath();
      poly.forEach(([x, z], idx) => { if (idx === 0) ctx.moveTo(wx(x), wz(z)); else ctx.lineTo(wx(x), wz(z)); });
      ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    // Also erase SW & East outer river extensions beyond x=0..440
    ctx.beginPath();
    ctx.moveTo(wx(-40), wz(265)); ctx.lineTo(wx(5), wz(218)); ctx.lineTo(wx(30), wz(236)); ctx.lineTo(wx(2), wz(270)); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(wx(438), wz(125)); ctx.lineTo(wx(480), wz(138)); ctx.lineTo(wx(480), wz(195)); ctx.lineTo(wx(438), wz(182)); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.globalCompositeOperation = 'source-over';

    const macroTex = new THREE.CanvasTexture(cM);
    macroTex.colorSpace = THREE.SRGBColorSpace;
    macroTex.anisotropy = 8;
    // Fine isotropic grass/earth micro-bump normalMap so uncurbed park lawns (especially 02 Jardins des Champs-Élysées) have crisp surface grain at 1:1!
    const cMn = document.createElement('canvas'); cMn.width = cMn.height = 256;
    const gMn = cMn.getContext('2d');
    const Rmn = makeRng(19440855);
    gMn.fillStyle = 'rgb(128,128,255)'; gMn.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 8500; i++) {
      const nx = Math.round(74 + Rmn() * 108), ny = Math.round(74 + Rmn() * 108);
      gMn.fillStyle = `rgb(${nx},${ny},224)`;
      gMn.fillRect(Rmn() * 256, Rmn() * 256, 1.8 + Rmn() * 2.8, 1.8 + Rmn() * 2.8);
    }
    const macroNrm = new THREE.CanvasTexture(cMn);
    macroNrm.wrapS = macroNrm.wrapT = THREE.RepeatWrapping;
    macroNrm.repeat.set(96, 56);
    const macroMat = new THREE.MeshStandardMaterial({
      color: 0xffffff, map: macroTex, normalMap: macroNrm, normalScale: new THREE.Vector2(1.05, 1.05),
      transparent: true, opacity: 0.97, roughness: 0.95, metalness: 0.0,
      // Share exact engine pavement-material polygonOffsetFactor (-2.0) so macro ground (y=0.014) ALWAYS sits
      // cleanly above base pavement (0.007) and cleanly BELOW kerbed roads (0.035) with ZERO Z-fighting at any pitch!
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2.0, polygonOffsetUnits: -1,
      name: 'paris:macro_ground_tone',
    });
    let macroGeo = new THREE.PlaneGeometry(x1 - x0, z1 - z0, 260, 150);
    macroGeo.rotateX(-Math.PI / 2);
    // (z-fighting fix 12-05) the tone lies 16 mm over the ground, 19 mm under the road surface — but a road's shell
    // craters dent its paving by up to 24 mm (art/pavement/road-mesh.js: down to 11 mm over the ground), and the 2 m
    // cells of this plane cut through the dent's shallow sides in a flickering ring (and through the broken setts the
    // pavement strews in it). The cells over a crater are split 8 × 8 (same plane, same UVs) and, inside the road's
    // carriageway, the drape sinks them with the paving's own dent: still 19 mm under it, the gutters' crossing as it
    // is along every other kerb. (Outside the carriageway the tone stays where it was.)
    const macroCraterRoads = (world.roads?.net?.roads || []).filter((r) => r.craters?.length && r.points?.length >= 2).map((r) => {
      const A = r.art || null;
      return { craters: r.craters, hw: (A?.width ?? r.width) / 2, line: sampleCenterline(A?.points ?? r.points, 0.5, A ? A.spline ?? true : r.spline) };
    });
    const macroCraters = macroCraterRoads.flatMap((r) => r.craters);
    if (macroCraters.length) macroGeo = refineMacroCells(macroGeo, 260, 150, 0.5 * (x0 + x1), 0.5 * (z0 + z1), macroCraters);
    const macroPlane = new THREE.Mesh(macroGeo, macroMat);
    macroPlane.position.set(0.5 * (x0 + x1), 0.0, 0.5 * (z0 + z1));
    macroPlane.receiveShadow = true;
    macroPlane.renderOrder = 1;
    g.add(macroPlane);
    // the dent each point of the plane takes (once: it depends on x, z only; the drape below re-runs as the terrain settles)
    let macroDent = null;
    if (macroCraterRoads.length) {
      const P = macroGeo.attributes.position, mcx = 0.5 * (x0 + x1), mcz = 0.5 * (z0 + z1);
      macroDent = new Float32Array(P.count);
      for (const cr of macroCraterRoads) {
        // (the centre line's segments near this road's craters only)
        const near = (p) => cr.craters.some(([cx, cz, r]) => Math.hypot(p.x - cx, p.z - cz) < 1.35 * r + cr.hw + 1);
        const segs = [];
        for (let k = 0; k < cr.line.length - 1; k++) if (near(cr.line[k]) || near(cr.line[k + 1])) segs.push(cr.line[k], cr.line[k + 1]);
        for (let i = 0; i < P.count; i++) {
          const wx = mcx + P.getX(i), wz = mcz + P.getZ(i);
          const dm = craterDamage(cr.craters, wx, wz);
          if (dm > 0 && segs.length && lineDistance(segs, wx, wz, true) <= cr.hw) macroDent[i] = Math.max(macroDent[i], Math.min(dm, 0.8) * 0.03);
        }
      }
    }
    g.userData._macroDrape = { mesh: macroPlane, cx: 0.5 * (x0 + x1), cz: 0.5 * (z0 + z1), dent: macroDent };
  }

  // Quick river exclusion test so NO ground decal or debris ever floats over the Seine water!
  const seineZ = (x) => {
    if (x < 85) return 242 - x * 1.35;
    if (x < 108) return 127 - (x - 85) * 0.56;
    if (x < 214) return 114 - (x - 108) * 0.15;
    if (x < 354) return 98 + (x - 214) * 0.21;
    return 145;
  };
  const onDryLand = (x, z) => {
    if (x < 4 || x > 436 || z < 4 || z > 236) return false;
    if (x >= 352) {
      // Clear Grand Bras & Petit Bras around Île de la Cité
      const gbz = 114 + (x - 352) * 0.19;
      const pbz = 136 + (x - 352) * 0.39;
      if (Math.abs(z - gbz) < 7.0 || Math.abs(z - pbz) < 7.5) return false;
      return true;
    }
    return Math.abs(z - seineZ(x)) > 10.5;
  };

  // --- 1. GRANITE-CURBED 1944 PARISIAN LAWN PARTERRES ("PELOUSES"), CLIPPED BOXWOOD HEDGES, FORMAL FLOWERBEDS & STONE URNS ---
  // Share exact engine pavement-material polygonOffsetFactor (-2.0) across ALL ground layers so zoom-dependent
  // slope bias cancels to ZERO and physical Y separation (base 0.007 < macro 0.014 < gravel 0.022 < roads 0.035 < lawns 0.146)
  // guarantees ZERO Z-fighting at EVERY zoom and pitch!
  const curbMat = parisMaterial('stone_aged').clone();
  curbMat.polygonOffset = true; curbMat.polygonOffsetFactor = -2.0; curbMat.polygonOffsetUnits = -3;
  const paleStoneMat = parisMaterial('stone_pale');
  const ironHoopMat = parisMaterial('paris_green');
  const lawnPBR = makeParisLawnPBR();
  const lawnMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, ...lawnPBR, normalScale: new THREE.Vector2(1.25, 1.25), roughness: 1.0, metalness: 0.0,
    polygonOffset: true, polygonOffsetFactor: -2.0, polygonOffsetUnits: -3,
    name: 'paris:pelouse_lawn',
  });
  // Isotropic hex-tiling + world-space macro weathering so NO lawn ever tiles or shows uniform stadium-pitch bands!
  if (HAS_DOM) antiTile(lawnMat, { kind: 'iso', macro: 1.65 });
  // Feathered dusty bare-earth wear patches for corners, path edges, benches & tree bases on every 1940 Paris lawn!
  const wornEarthMat = (() => {
    if (!HAS_DOM) return new THREE.MeshBasicMaterial({ visible: false });
    const ce = document.createElement('canvas'); ce.width = ce.height = 128;
    const ge = ce.getContext('2d');
    const Re = makeRng(19440812);
    const gr = ge.createRadialGradient(64, 64, 6, 64, 64, 58);
    gr.addColorStop(0.0, 'rgba(122,104,74,0.72)');
    gr.addColorStop(0.45, 'rgba(114,98,68,0.42)');
    gr.addColorStop(0.78, 'rgba(102,94,62,0.14)');
    gr.addColorStop(1.0, 'rgba(102,94,62,0)');
    ge.fillStyle = gr; ge.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 320; i++) {
      const a = Re() * Math.PI * 2, r = Math.sqrt(Re()) * 52;
      ge.fillStyle = Re() < 0.5 ? 'rgba(72,60,40,0.22)' : 'rgba(154,138,104,0.20)';
      ge.fillRect(64 + Math.cos(a) * r, 64 + Math.sin(a) * r, 2, 2);
    }
    const te = new THREE.CanvasTexture(ce); te.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshStandardMaterial({
      map: te, transparent: true, depthWrite: false, roughness: 0.98, metalness: 0.0,
      polygonOffset: true, polygonOffsetFactor: -2.0, polygonOffsetUnits: -4,
      name: 'paris:lawn_worn_earth',
    });
  })();
  const wornPatchGeo = new THREE.PlaneGeometry(1.0, 1.0);
  // Procedural mottled dark-sage Parisian boxwood hedge & blooming late-August flowerbed textures
  const makeBoxwoodMat = () => {
    const c = document.createElement('canvas'); c.width = 256; c.height = 256;
    const ctx = c.getContext('2d');
    const Rb = makeRng(194471);
    ctx.fillStyle = '#2e4426'; ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2400; i++) {
      const x = Rb() * 256, y = Rb() * 256, r = 1.6 + Rb() * 3.8;
      const v = Rb();
      ctx.fillStyle = v < 0.35 ? '#20331a' : v < 0.72 ? '#3a542d' : '#4f6b3a';
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(3, 1);
    return new THREE.MeshStandardMaterial({ color: 0xffffff, map: tex, roughness: 0.92, metalness: 0.0, name: 'paris:boxwood_hedge' });
  };
  const makeFlowerbedMat = (theme = 'crimson_rose') => {
    const c = document.createElement('canvas'); c.width = 256; c.height = 256;
    const ctx = c.getContext('2d');
    const seed = theme === 'crimson_rose' ? 194472 : theme === 'lavender_sage' ? 194473 : theme === 'gold_marigold' ? 194474 : 194475;
    const Rf = makeRng(seed);
    ctx.fillStyle = '#312a22'; ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 1500; i++) {
      const x = Rf() * 256, y = Rf() * 256, r = 2 + Rf() * 5;
      ctx.fillStyle = theme === 'lavender_sage' ? (Rf() < 0.55 ? '#3b5039' : '#536850') : (Rf() < 0.6 ? '#2d4724' : '#405d30');
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    const palettes = {
      crimson_rose:    ['#a82d28', '#c63d34', '#8e2220', '#d87872'],
      cobalt_delph:    ['#2b4c84', '#3d66a6', '#e6e0d2', '#527cb8'],
      gold_marigold:   ['#cf9428', '#dfa938', '#b8761c', '#ebd070'],
      white_hydrangea: ['#e4dfd2', '#d2a2a6', '#eee9dc', '#c2868e'],
    }[theme];
    for (let i = 0; i < 520; i++) {
      const x = 14 + Rf() * 228, y = 14 + Rf() * 228, r = 1.8 + Rf() * 3.8;
      ctx.fillStyle = palettes[Math.floor(Rf() * palettes.length)];
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(2, 1.5);
    return new THREE.MeshStandardMaterial({
      color: 0xffffff, map: tex, roughness: 0.88, metalness: 0.0,
      polygonOffset: true, polygonOffsetFactor: -2.0, polygonOffsetUnits: -4,
      name: `paris:flowerbed_${theme}`,
    });
  };
  const boxwoodMat = makeBoxwoodMat();
  const flowerRoseMat = makeFlowerbedMat('crimson_rose');
  const flowerCobaltMat = makeFlowerbedMat('cobalt_delph');
  const flowerGoldMat = makeFlowerbedMat('gold_marigold');
  const flowerWhiteMat = makeFlowerbedMat('white_hydrangea');
  const hoopGeo = new THREE.TorusGeometry(0.28, 0.025, 5, 8, Math.PI);
  const urnPedGeo = new THREE.BoxGeometry(0.56, 0.44, 0.56);
  const urnBowlGeo = new THREE.CylinderGeometry(0.32, 0.16, 0.46, 10);
  const urnTopGeo = new THREE.SphereGeometry(0.28, 8, 6);
  const topiaryGeo = new THREE.ConeGeometry(0.42, 1.15, 8);
  const bloomClusterGeo = new THREE.DodecahedronGeometry(0.22, 0);

  // --- Art pass 1 (user 12-04: "Paris, garden flowers need some work"): late-August bedding plants, instanced ---
  // Was: per bed, a ring of dodecahedron 'cushions' each crowned by one smooth coloured blob (two Meshes per clump, a
  // regular circle, every blob the same colour) over flat-colour or flower-dotted 'carpet' soil. Now: plants scattered in
  // irregular clumps with soil gaps between them (minimum spacing, clump centres, a trampled patch in some beds given
  // the street fighting), each a low leafy mound sunk into the soil with 2-6 flower heads at varied heights; mixed
  // period bedding per bed (geraniums, salvia, begonias, marigolds, rudbeckia, ageratum, dahlias, cannas), a few spent
  // brown heads; spikes (delphinium / salvia / canna) in the blue and red beds. Solid low-poly shapes (no cards: no back
  // faces, no alpha), one InstancedMesh per part per bed (3 draws a bed instead of ~2 per clump), colours per instance.
  // The beds' soil is a textured loam (crumbs, stones, fallen petals) that shows between the plants.
  const FLOWER_PALETTES = {
    red:      { main: ['#c4271f', '#b31d26', '#d23a2c', '#a81a1c'], comp: ['#d86a78', '#ead9c8', '#e8a23a'], spike: '#b8202c' },
    pink:     { main: ['#d0788a', '#c25a72', '#e4a2b0', '#b84a64'], comp: ['#eee6da', '#c22a24', '#9a6ab8'], spike: '#c0507a' },
    white:    { main: ['#ece8dc', '#e6dcc4', '#f1ede4', '#dcd2bc'], comp: ['#e0b0b8', '#b6a6d2', '#d23a2c'], spike: '#e6e0d2' },
    gold:     { main: ['#e29a1e', '#d8801e', '#ecb22c', '#c86a18'], comp: ['#a8441c', '#efe0a8', '#c22a1f'], spike: '#d06a1a' },
    cobalt:   { main: ['#4a62b2', '#5a78c6', '#6c64b4', '#3e549e'], comp: ['#ece8dc', '#a884c8', '#d0788a'], spike: '#4c66b8' },
    lavender: { main: ['#8a70a8', '#7a5e9c', '#9c86bc', '#6c5690'], comp: ['#ece8dc', '#d0788a', '#4a62b2'], spike: '#7a62a4' },
  };
  const LEAF_TONES = ['#355a2c', '#3f6634', '#4a7038', '#30502a', '#557a3c', '#3a5e36'];
  const SPENT_TONES = ['#6e4a30', '#7d5c3a', '#5e4630', '#8a7448'];
  // (fix round) low edging plants along the curb: sweet alyssum, ageratum
  const EDGINGS = {
    alyssum:  { leaf: ['#4d6e3c', '#58784a'], bloom: ['#f2efe6', '#ebe6da', '#f6f3ec', '#e2dccd'] },
    ageratum: { leaf: ['#40603a', '#4a6a40'], bloom: ['#8c88cc', '#7f7ac0', '#9a90d0', '#756fb4'] },
  };
  const EDGE_FOR = { red: 'alyssum', pink: 'alyssum', white: 'ageratum', gold: 'ageratum', cobalt: 'alyssum', lavender: 'alyssum' };
  const SOIL_TONE = new THREE.Color('#3a2d21');
  // (fix round) the plants were 20-facet icosahedra (cut gems close up): now smooth-shaded low shapes with vertex
  // shade (dark contact ring at the base of a mound, a darker eye in a flower) and a leaf texture on the mounds.
  // Triangle winding is set outward from each shape's core; normals are smooth (shared vertices).
  const orientOutward = (pos, idx, core) => {
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), m = new THREE.Vector3();
    for (let t = 0; t < idx.length; t += 3) {
      a.fromArray(pos, idx[t] * 3); b.fromArray(pos, idx[t + 1] * 3); c.fromArray(pos, idx[t + 2] * 3);
      n.subVectors(b, a).cross(m.subVectors(c, a));
      m.copy(a).add(b).add(c).multiplyScalar(1 / 3).sub(core);
      if (n.dot(m) < 0) { const s = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = s; }
    }
  };
  const flowerMoundGeo = (() => {   // lumpy dome: apex + 2 rings of 7 (21 tris), base ring at the soil
    const seg = 7, R = makeRng(4417);
    const pos = [0, 1, 0], col = [1, 1, 1], uv = [0.5, 0.5];
    for (const [rr, yy, cc, off] of [[0.70, 0.76, 0.88, 0.5], [1.0, 0.0, 0.50, 0]]) {
      for (let k = 0; k < seg; k++) {
        const a = ((k + off) / seg) * Math.PI * 2, j = rr * (0.84 + R() * 0.3);
        const x = Math.cos(a) * j, z = Math.sin(a) * j;
        pos.push(x, yy + (rr < 1 ? (R() - 0.5) * 0.16 : 0), z); col.push(cc, cc, cc); uv.push(0.5 + x * 0.5, 0.5 + z * 0.5);
      }
    }
    const idx = [];
    for (let k = 0; k < seg; k++) {
      const r1 = 1 + k, r1n = 1 + (k + 1) % seg, r2 = 1 + seg + k, r2n = 1 + seg + (k + 1) % seg;
      idx.push(0, r1, r1n, r1, r2n, r1n, r1, r2, r2n);
    }
    orientOutward(pos, idx, new THREE.Vector3(0, 0.2, 0));
    const gm = new THREE.BufferGeometry();
    gm.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    gm.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    gm.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    gm.setIndex(idx); gm.computeVertexNormals();
    return gm;
  })();
  const flowerHeadGeo = (() => {   // low domed bloom, softly scalloped rim round a darker eye (20 tris)
    const pos = [0, 0.55, 0], col = [0.74, 0.7, 0.64];
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2, r = k % 2 ? 0.86 : 1.0;
      pos.push(Math.cos(a) * r, k % 2 ? 0.2 : 0.12, Math.sin(a) * r); col.push(1, 1, 1);
    }
    pos.push(0, -0.3, 0); col.push(0.6, 0.6, 0.6);
    const idx = [];
    for (let k = 0; k < 10; k++) { const a = 1 + k, b = 1 + (k + 1) % 10; idx.push(0, a, b, 11, b, a); }
    orientOutward(pos, idx, new THREE.Vector3(0, 0.08, 0));
    const gh = new THREE.BufferGeometry();
    gh.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    gh.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    gh.setIndex(idx); gh.computeVertexNormals();
    return gh;
  })();
  const flowerSpikeGeo = (() => {
    const gs = new THREE.ConeGeometry(1, 1, 6); gs.translate(0, 0.5, 0);
    const P = gs.attributes.position, col = [];
    for (let i = 0; i < P.count; i++) { const k = 0.72 + 0.28 * Math.max(0, Math.min(1, P.getY(i))); col.push(k, k, k); }
    gs.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    return gs;
  })();
  const flowerLeafTex = (() => {   // overlapping leaves, near-white (the instance colour gives the green)
    const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
    const gx = c.getContext('2d'), Rl = makeRng(19440826);
    gx.fillStyle = '#9c9c9c'; gx.fillRect(0, 0, S, S);
    for (let i = 0; i < 520; i++) {
      const x = Rl() * S, y = Rl() * S, a = Rl() * Math.PI, l = 9 + Rl() * 14, w = l * (0.38 + Rl() * 0.2), v = 168 + Math.floor(Rl() * 84);
      for (const [dx, dy] of [[0, 0], [S, 0], [-S, 0], [0, S], [0, -S]]) {
        if (x + dx < -l || x + dx > S + l || y + dy < -l || y + dy > S + l) continue;
        gx.save(); gx.translate(x + dx, y + dy); gx.rotate(a);
        gx.fillStyle = `rgb(${v},${v},${v})`; gx.beginPath(); gx.ellipse(0, 0, l, w, 0, 0, Math.PI * 2); gx.fill();
        gx.strokeStyle = `rgba(70,70,70,0.35)`; gx.lineWidth = 1; gx.beginPath(); gx.moveTo(-l * 0.85, 0); gx.lineTo(l * 0.85, 0); gx.stroke();
        gx.restore();
      }
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
    return t;
  })();
  const flowerLeafMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: flowerLeafTex, vertexColors: true, roughness: 0.9, metalness: 0.0, name: 'paris:bedding_leaf' });
  const flowerBloomMat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.78, metalness: 0.0, name: 'paris:bedding_bloom' });
  const gardenSoilMat = (() => {
    const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
    const gx = c.getContext('2d'), Rs = makeRng(19440823);
    gx.fillStyle = '#3a2d21'; gx.fillRect(0, 0, S, S);
    for (let i = 0; i < 1400; i++) {   // loam crumbs and clods
      const x = Rs() * S, y = Rs() * S, r = 0.8 + Rs() * 2.6, k = Rs();
      gx.fillStyle = k < 0.45 ? '#2a2018' : k < 0.8 ? '#4a3a2a' : '#5a4a36';
      gx.beginPath(); gx.arc(x, y, r, 0, Math.PI * 2); gx.fill();
    }
    for (let i = 0; i < 90; i++) {     // pale grit / small stones
      gx.fillStyle = Rs() < 0.5 ? '#8a8070' : '#a49a88';
      gx.fillRect(Rs() * S, Rs() * S, 1 + Rs() * 2, 1 + Rs() * 2);
    }
    for (let i = 0; i < 40; i++) {     // fallen petals and dry leaves
      gx.fillStyle = ['#a8302a', '#d8c8a8', '#c88a2a', '#6a5a30'][Math.floor(Rs() * 4)];
      gx.fillRect(Rs() * S, Rs() * S, 1.5 + Rs() * 2.5, 1 + Rs() * 1.5);
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1.6, 1.6); t.anisotropy = 4;
    return new THREE.MeshStandardMaterial({ color: 0xffffff, map: t, roughness: 0.97, metalness: 0.0, name: 'paris:garden_soil_loam' });
  })();
  // (the two rectangular border beds keep the carpet material's depth bias: same draw state, soil instead of dots)
  const gardenSoilBedMat = gardenSoilMat.clone();
  gardenSoilBedMat.polygonOffset = true; gardenSoilBedMat.polygonOffsetFactor = -2.0; gardenSoilBedMat.polygonOffsetUnits = -4;
  gardenSoilBedMat.name = 'paris:garden_soil_loam_bed';
  /**
   * Plant a bed over its soil top (art pass 1, fix round - the first version planted into the old blob ellipses and
   * left a bare-loam ring round a confetti disc: 23-39 % plant cover on the big beds). `soil` is the bed's soil mesh, a
   * direct child of `parent`; its top face (convex) is the bed. An edging row of low alyssum / ageratum runs round the
   * curb, then plants fill the inside by dart throwing (minimum spacing, value-noise soil gaps between drifts) until
   * the leaf mounds cover 65-75 % of the soil. `zone(x, z, rn)` names the colour theme of a point (rn: 0 centre, 1
   * edge), `avoid` lists [x, z, r] circles left unplanted (urn, clipped box), `seed` makes it repeatable. A trampled
   * patch (street fighting) only in beds over 4 m2, scaled to the bed; the crushed plants fade toward the soil.
   * One InstancedMesh per part per bed: leaf mounds, flower heads, spikes (3 draws).
   */
  const plantBedOver = (parent, soil, zone, seed, avoid = [], edging = null) => {
    soil.updateMatrix();
    const P = soil.geometry.attributes.position, vv = new THREE.Vector3();
    let top = -1e9; for (let i = 0; i < P.count; i++) top = Math.max(top, P.getY(i));
    const raw = []; let soilY = 0;
    for (let i = 0; i < P.count; i++) if (P.getY(i) > top - 1e-4) { vv.fromBufferAttribute(P, i).applyMatrix4(soil.matrix); raw.push([vv.x, vv.z]); soilY = vv.y; }
    raw.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
    const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lower = [], upper = [];
    for (const p of raw) { while (lower.length >= 2 && cr(lower[lower.length - 2], lower[lower.length - 1], p) <= 1e-9) lower.pop(); lower.push(p); }
    for (let i = raw.length - 1; i >= 0; i--) { const p = raw[i]; while (upper.length >= 2 && cr(upper[upper.length - 2], upper[upper.length - 1], p) <= 1e-9) upper.pop(); upper.push(p); }
    const poly = lower.slice(0, -1).concat(upper.slice(0, -1));
    if (poly.length < 3) return null;
    const nP = poly.length;
    const edges = poly.map((a, k) => { const b = poly[(k + 1) % nP], L = Math.hypot(b[0] - a[0], b[1] - a[1]); return [a, b, L, -(b[1] - a[1]) / L, (b[0] - a[0]) / L]; });
    const edgeDist = (x, z) => { let d = 1e9; for (const [a, , , nx, nz] of edges) d = Math.min(d, (x - a[0]) * nx + (z - a[1]) * nz); return d; };
    let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9, area = 0, cx = 0, cz = 0;
    for (let k = 0; k < nP; k++) {
      const a = poly[k], b = poly[(k + 1) % nP], c = a[0] * b[1] - b[0] * a[1];
      area += c; cx += (a[0] + b[0]) * c; cz += (a[1] + b[1]) * c;
      x0 = Math.min(x0, a[0]); z0 = Math.min(z0, a[1]); x1 = Math.max(x1, a[0]); z1 = Math.max(z1, a[1]);
    }
    cx /= 3 * area; cz /= 3 * area; area *= 0.5;
    const inR = Math.max(0.05, edgeDist(cx, cz));
    const rnOf = (x, z) => 1 - Math.max(0, edgeDist(x, z)) / inR;
    const Rf = makeRng(seed >>> 0);
    const hash = (i, j) => { let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ (seed | 0); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
    const vnoise = (x, z) => {
      const i = Math.floor(x), j = Math.floor(z), fx = x - i, fz = z - j, u = fx * fx * (3 - 2 * fx), w = fz * fz * (3 - 2 * fz);
      return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - w) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * w;
    };
    // cover raster (3 cm) over the soil top, as the bed is measured
    const CR = 0.03, gw = Math.ceil((x1 - x0) / CR) + 1, gh = Math.ceil((z1 - z0) / CR) + 1;
    const inSoil = new Uint8Array(gw * gh), cov = new Uint8Array(gw * gh);
    let nSoil = 0, nCov = 0;
    for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) if (edgeDist(x0 + (i + 0.5) * CR, z0 + (j + 0.5) * CR) >= 0) { inSoil[j * gw + i] = 1; nSoil++; }
    const mark = (x, z, r) => {
      const ci = (x - x0) / CR - 0.5, cj = (z - z0) / CR - 0.5, rr = r / CR;
      for (let j = Math.max(0, Math.floor(cj - rr)); j <= Math.min(gh - 1, Math.ceil(cj + rr)); j++) {
        for (let i = Math.max(0, Math.floor(ci - rr)); i <= Math.min(gw - 1, Math.ceil(ci + rr)); i++) {
          const q = j * gw + i;
          if (inSoil[q] && !cov[q] && (i - ci) ** 2 + (j - cj) ** 2 <= rr * rr) { cov[q] = 1; nCov++; }
        }
      }
    };
    // spacing hash (0.4 m cells)
    const HC = 0.4, cells = new Map(), placed = [];
    const nearOk = (x, z, s, f) => {
      const i0 = Math.floor((x - s - 0.3) / HC), i1 = Math.floor((x + s + 0.3) / HC), j0 = Math.floor((z - s - 0.3) / HC), j1 = Math.floor((z + s + 0.3) / HC);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const L = cells.get(i * 7919 + j); if (!L) continue;
        for (const q of L) if (Math.hypot(q.x - x, q.z - z) < (q.s + s) * f) return false;
      }
      return true;
    };
    const keep = (p) => { placed.push(p); const k = Math.floor(p.x / HC) * 7919 + Math.floor(p.z / HC); const L = cells.get(k); if (L) L.push(p); else cells.set(k, [p]); };
    const avoided = (x, z, s) => avoid.some(([ax, az, ar]) => Math.hypot(x - ax, z - az) < ar + s * 0.4);
    const trampled = area >= 4 && Rf() < 0.45 ? (() => {
      for (let t = 0; t < 40; t++) {
        const x = x0 + Rf() * (x1 - x0), z = z0 + Rf() * (z1 - z0);
        if (rnOf(x, z) < 0.62 && edgeDist(x, z) > 0) return [x, z, Math.min(0.7, Math.max(0.3, 0.1 * Math.sqrt(area) + 0.14)) * (0.8 + Rf() * 0.4)];
      }
      return null;
    })() : null;
    const isCrushed = (x, z) => !!trampled && Math.hypot(x - trampled[0], z - trampled[1]) < trampled[2];
    const pick = (arr) => arr[Math.floor(Rf() * arr.length)];
    const leaf = [], heads = [], spikes = [];
    const col = new THREE.Color();
    const tone = (hex, k = 0.09) => col.set(hex).multiplyScalar(1 - k + Rf() * 2 * k).getHex();
    const crushTone = (hex) => col.set(hex).lerp(SOIL_TONE, 0.45 + Rf() * 0.2).getHex();
    const moundH = (sx, sy, r) => sy * Math.max(0, 1 - 0.55 * (r / sx) ** 2);
    // 1. edging row round the curb
    const ed = EDGINGS[edging] || null;
    if (ed) {
      const eIn = 0.085;
      for (const [a, , L, nx, nz] of edges) {
        const tx = -nz, tz = nx;   // along the edge (a -> b)
        for (let d = 0.06 + Rf() * 0.08; d < L - 0.04; d += 0.13 + Rf() * 0.04) {
          const x = a[0] + tx * d + nx * (eIn + (Rf() - 0.5) * 0.03), z = a[1] + tz * d + nz * (eIn + (Rf() - 0.5) * 0.03);
          if (edgeDist(x, z) < eIn * 0.7 || Rf() < 0.05) continue;
          const s = 0.072 + Rf() * 0.026;
          if (avoided(x, z, s) || !nearOk(x, z, s, 0.9)) continue;
          const crushed = isCrushed(x, z);
          if (crushed && Rf() < 0.5) continue;
          const p = { x, z, s }; keep(p);
          const sx = s * (0.95 + Rf() * 0.25), sz = s * (0.95 + Rf() * 0.25), sy = s * (crushed ? 0.35 : 0.7 + Rf() * 0.3);
          const bl = pick(ed.bloom);
          col.set(pick(ed.leaf)).lerp(new THREE.Color(bl), 0.55 + Rf() * 0.25);
          const c = crushed ? crushTone(col.getHex()) : tone(col.getHex());
          leaf.push({ x, y: soilY - 0.012, z, sx, sy, sz, ry: Rf() * 6.283, c });
          mark(x, z, Math.max(sx, sz));
          if (crushed) continue;
          for (let k = 3 + Math.floor(Rf() * 3); k > 0; k--) {
            const aa = Rf() * 6.283, rr = Math.min(sx, sz) * 0.55 * Math.sqrt(Rf());
            heads.push({ x: x + Math.cos(aa) * rr, y: soilY - 0.012 + moundH(Math.min(sx, sz), sy, rr) + 0.004, z: z + Math.sin(aa) * rr, s: 0.022 + Rf() * 0.012, ry: Rf() * 6.283, tilt: (Rf() - 0.5) * 0.5, c: tone(bl, 0.06) });
          }
        }
      }
    }
    // 2. the bedding plants inside, in drifts, until 65-75 % of the soil is under leaves
    const target = 0.66 + Rf() * 0.08;
    const gapT = area < 6 ? 0.10 : avoid.length > 3 ? 0.17 : 0.24;   // (small beds and beds with clipped shrubs: fewer soil gaps)
    const inner = ed ? 0.17 : 0.09;
    for (let tries = 0; tries < 30000 && nCov < target * nSoil; tries++) {
      const x = x0 + Rf() * (x1 - x0), z = z0 + Rf() * (z1 - z0);
      const e = edgeDist(x, z);
      if (e < inner) continue;
      if (vnoise(x / 0.5 + 17.3, z / 0.5 - 5.1) < gapT) continue;   // (soil shows in small irregular holes)
      const rn = 1 - e / inR;
      const theme = zone(x, z, rn);
      const pal = FLOWER_PALETTES[theme] || FLOWER_PALETTES.red;
      const tall = Rf() < 0.14;
      const s = tall ? 0.15 + Rf() * 0.06 : 0.1 + Rf() * 0.065;
      if (avoided(x, z, s) || !nearOk(x, z, s, 0.8)) continue;
      const crushed = isCrushed(x, z);
      if (crushed && Rf() < 0.55) continue;
      const spikeShare = theme === 'cobalt' ? 0.45 : theme === 'lavender' ? 0.35 : theme === 'red' ? 0.18 : theme === 'gold' ? 0.08 : 0.0;
      const p = { x, z, s }; keep(p);
      const sx = s * (0.92 + Rf() * 0.3), sz = s * (0.92 + Rf() * 0.3);
      const sy = crushed ? s * (0.28 + Rf() * 0.12) : s * (tall ? 1.05 + Rf() * 0.4 : 0.6 + Rf() * 0.35);
      leaf.push({ x, y: soilY - 0.012, z, sx, sy, sz, ry: Rf() * 6.283, c: crushed ? crushTone(pick(LEAF_TONES)) : tone(pick(LEAF_TONES)) });
      mark(x, z, Math.max(sx, sz));
      if (!crushed && Rf() < spikeShare) {
        const h = 0.26 + Rf() * 0.26;
        spikes.push({ x: x + (Rf() - 0.5) * 0.04, y: soilY + sy * 0.6, z: z + (Rf() - 0.5) * 0.04, r: 0.026 + Rf() * 0.02, h, tilt: (Rf() - 0.5) * 0.25, ry: Rf() * 6.283,
          c: Rf() < 0.1 ? tone(pick(SPENT_TONES)) : tone(Rf() < 0.75 ? pal.spike : pick(pal.main)) });
        continue;
      }
      const nh = crushed ? (Rf() < 0.5 ? 1 : 0) : tall ? 3 + Math.floor(Rf() * 3) : 4 + Math.floor(Rf() * 5);
      const k0 = Rf();
      const main = k0 < 0.07 ? null : k0 < 0.74 ? pick(pal.main) : pick(pal.comp);   // one plant, one colour
      for (let k = 0; k < nh; k++) {
        const aa = Rf() * 6.283, rr = Math.min(sx, sz) * (0.1 + 0.6 * Math.sqrt(Rf()));
        // (on the foliage: a head with nothing under it hovered)
        const hs = crushed ? 0.03 : tall ? 0.042 + Rf() * 0.022 : 0.028 + Rf() * 0.024;
        const lift = crushed ? 0.0 : Rf() * 0.008;
        heads.push({ x: x + Math.cos(aa) * rr, y: soilY - 0.012 + moundH(Math.min(sx, sz), sy, rr) + hs * 0.15 + lift, z: z + Math.sin(aa) * rr, s: hs, ry: Rf() * 6.283, tilt: (Rf() - 0.5) * 0.6,
          c: crushed || !main || Rf() < 0.05 ? tone(pick(SPENT_TONES)) : tone(main, 0.08) });
      }
    }
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
    const build = (geo, mat, list, shadow, set) => {
      if (!list.length) return;
      const im = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((it, i) => { set(it); m4.compose(v, q, sc); im.setMatrixAt(i, m4); im.setColorAt(i, col.set(it.c)); });
      im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.computeBoundingSphere?.(); im.computeBoundingBox?.();
      im.castShadow = shadow; im.receiveShadow = true;
      im.name = 'paris:bedding_plants';
      parent.add(im);
    };
    build(flowerMoundGeo, flowerLeafMat, leaf, true, (it) => { v.set(it.x, it.y, it.z); q.setFromEuler(e.set(0, it.ry, 0)); sc.set(it.sx, it.sy, it.sz); });
    build(flowerHeadGeo, flowerBloomMat, heads, false, (it) => { v.set(it.x, it.y, it.z); q.setFromEuler(e.set(it.tilt, it.ry, 0, 'YXZ')); sc.set(it.s, it.s, it.s); });
    build(flowerSpikeGeo, flowerBloomMat, spikes, true, (it) => { v.set(it.x, it.y, it.z); q.setFromEuler(e.set(it.tilt, it.ry, 0)); sc.set(it.r, it.h, it.r); });
    return { area: +area.toFixed(2), cover: +(nCov / Math.max(1, nSoil)).toFixed(3), plants: leaf.length, heads: heads.length, spikes: spikes.length };
  };
  const zoneNoise = (x, z, k) => {   // smooth value noise 0..1 (drift boundaries between a bed's colours)
    const i = Math.floor(x), j = Math.floor(z), fx = x - i, fz = z - j, u = fx * fx * (3 - 2 * fx), w = fz * fz * (3 - 2 * fz);
    const h = (a, b) => { let t = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(k, 1103515245); t = Math.imul(t ^ (t >>> 13), 1274126177); return ((t ^ (t >>> 16)) >>> 0) / 4294967296; };
    return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - w) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * w;
  };
  /** colour themes from the centre out (`cuts` in normalised radius), with wavering drift boundaries */
  const ringZones = (themes, cuts, k) => (x, z, rn) => {
    const t = rn + (zoneNoise(x / 0.9, z / 0.9, k) - 0.5) * 0.34;
    let i = 0; while (i < cuts.length && t > cuts[i]) i++;
    return themes[i];
  };
  /** two themes side by side along local x (split at `sx`), wavering boundary */
  const splitZones = (a, b, sx, k) => (x, z) => (x - sx + (zoneNoise(x / 0.8, z / 0.8, k) - 0.5) * 0.9 < 0 ? a : b);

  const gravelPBR = makeParisStabiliseGravelPBR();
  const gravelPathMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, ...gravelPBR, normalScale: new THREE.Vector2(1.15, 1.15),
    roughness: 0.96, metalness: 0.0,
    polygonOffset: true, polygonOffsetFactor: -2.0, polygonOffsetUnits: -1,
    name: 'paris:gravel_path',
  });
  const basinWaterMat = parisMaterial('fountain_water');
  const bronzeFntMat  = parisMaterial('paris_green');
  const darkIronFntMat = parisMaterial('iron_wrought');
  world._m15FountainBasins = [];

  const lawnDrapeList = [];
  // the stone planters (built further down): [x, z, rotY, length, width]. (fix round) a lawn's iron hoops are not set
  // inside one - the Quai d'Orsay planter stands on the end of a lawn bay and a hoop came up through its soil
  const PLANTER_SPECS = [
    [194.0, 114.5, -0.06, 4.2, 1.6], [203.0, 112.5, -0.06, 4.2, 1.6],
    [400.5, 149.0, -0.31, 2.4, 1.4], [397.0, 147.0, -0.31, 2.4, 1.4],
    [173.0, 195.0, -0.08, 3.4, 1.4], [185.0, 195.0, -0.08, 3.4, 1.4],
    // Round 23 planters furnishing the bare north & SW plazas in 12-pont-neuf-conciergerie!
    [374.6, 108.4, -0.22, 3.2, 1.4], [357.2, 105.2, -0.22, 2.8, 1.4],
    [353.5, 154.0,  0.42, 3.2, 1.4],
  ];
  const inPlanter = (x, z, pad) => PLANTER_SPECS.some(([px, pz, ry, pw, pd]) => {
    const dx = x - px, dz = z - pz, c = Math.cos(ry), sn = Math.sin(ry);
    return Math.abs(dx * c - dz * sn) < pw / 2 + pad && Math.abs(dx * sn + dz * c) < pd / 2 + pad;
  });
  const addCurbLawnBay = (cx, cz, w, d, rotY, withHoops = true, ornate = false, variant = 0) => {
    const grp = new THREE.Group();
    grp.position.set(cx, 0.0, cz);
    grp.rotation.y = rotY;
    const th = 0.44, h = 0.46; // top at +0.22, bottom skirt at -0.24 so edges never float on terrain undulation!
    // (z-fighting fix 12-05: the end curbs' tops were flush with the long curbs' where they cross at the corners, two
    // UV layouts in one plane: they now stand ZF_STEP lower — the long curb's top covers the corner, the bottom stays)
    const mk = (bw, bd, ox, oz, drop = 0) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(bw, h - drop, bd), curbMat);
      m.position.set(ox, -0.01 - drop * 0.5, oz);
      m.castShadow = true; m.receiveShadow = true;
      grp.add(m);
    };
    mk(w, th, 0, -d * 0.5);
    mk(w, th, 0,  d * 0.5);
    mk(th, d, -w * 0.5, 0, ZF_STEP);
    mk(th, d,  w * 0.5, 0, ZF_STEP);
    // Raised organic variegated Parisian turf bed cleanly seated inside the granite curb box (top at y=+0.146, bottom skirt -0.20!)
    // True world-meter isotropic UVs with per-panel random angle & offset so narrow 40×3m verges NEVER stretch into parallel stripes!
    const bwBed = w - th * 0.9, bdBed = d - th * 0.9;
    const bedGeo = new THREE.BoxGeometry(bwBed, 0.346, bdBed);
    if (variant !== 4) {
      const uv = bedGeo.attributes.uv;
      const pos = bedGeo.attributes.position;
      const Rl = makeRng(Math.floor(cx * 53 + cz * 37 + w * 13 + d * 7));
      const ang = Rl() * Math.PI * 2;
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const uOff = Rl() * 10.0, vOff = Rl() * 10.0;
      const uvInv = 0.145; // ~6.9 m per 1024px tile in true world meters -> crisp grass-blade grain at 1:1 in 02 & 04!
      for (let i = 0; i < uv.count; i++) {
        const lx = pos.getX(i), lz = pos.getZ(i);
        const rx = lx * ca - lz * sa;
        const rz = lx * sa + lz * ca;
        uv.setXY(i, (rx + uOff) * uvInv, (rz + vOff) * uvInv);
      }
      uv.needsUpdate = true;
    }
    const bed = new THREE.Mesh(bedGeo, variant === 4 ? gravelPathMat : lawnMat);
    bed.position.set(0, -0.027, 0);
    bed.receiveShadow = true;
    grp.add(bed);
    // Natural worn dusty bare-earth scuffs near lawn corners, borders & benches (including narrow 2.8m Champs-Élysées & Tuileries verges!)
    if (variant !== 4 && bwBed > 3.2 && bdBed > 1.5) {
      const Rw = makeRng(Math.floor(cx * 71 + cz * 43) + 1944);
      const nScuffs = Math.min(7, Math.max(2, Math.round((bwBed * bdBed) / 42)));
      for (let k = 0; k < nScuffs; k++) {
        const edgePick = k % 4;
        const sx = edgePick === 0 ? -bwBed * 0.44 + Rw() * 1.4 : edgePick === 1 ? bwBed * 0.44 - Rw() * 1.4 : (Rw() - 0.5) * bwBed * 0.78;
        const sz = edgePick === 2 ? -bdBed * 0.40 + Rw() * Math.min(1.2, bdBed * 0.35) : edgePick === 3 ? bdBed * 0.40 - Rw() * Math.min(1.2, bdBed * 0.35) : (Rw() - 0.5) * bdBed * 0.68;
        const dm = new THREE.Mesh(wornPatchGeo, wornEarthMat);
        dm.rotation.x = -Math.PI / 2;
        dm.rotation.z = Rw() * Math.PI * 2;
        const sw = Math.min(bwBed * 0.42, 1.8 + Rw() * 2.8);
        const sd = Math.min(bdBed * 0.78, 1.3 + Rw() * 2.1);
        dm.scale.set(sw, sd, 1);
        // (z-fighting fix 12-05: from 0.162, the top of the crushed-gravel walks laid across some lawns (0.162 / 0.164):
        // a scuff on a walk tied with it. 0.168 + k·2.5 mm keeps every scuff ≥ 4 mm over a walk, 2 mm under the pads)
        dm.position.set(sx, 0.168 + k * 0.0025, sz);
        dm.receiveShadow = true;
        grp.add(dm);
      }
    }
    lawnDrapeList.push({ grp, cx, cz, w, d, rotY });
    // Low Parisian dark-green wrought-iron lawn hoop railings ("arceaux de pelouse") lining perimeter!
    if (withHoops) {
      const hoopFree = (ox, oz) => !inPlanter(cx + ox * Math.cos(rotY) + oz * Math.sin(rotY), cz - ox * Math.sin(rotY) + oz * Math.cos(rotY), 0.35);
      for (const sz of [-d * 0.5 + 0.36, d * 0.5 - 0.36]) {
        for (let ox = -w * 0.5 + 1.0; ox <= w * 0.5 - 1.0; ox += 1.45) {
          if (!hoopFree(ox, sz)) continue;
          const hp = new THREE.Mesh(hoopGeo, ironHoopMat);
          hp.position.set(ox, 0.146, sz);
          grp.add(hp);
        }
      }
      for (const sx of [-w * 0.5 + 0.36, w * 0.5 - 0.36]) {
        for (let oz = -d * 0.5 + 1.0; oz <= d * 0.5 - 1.0; oz += 1.45) {
          if (!hoopFree(sx, oz)) continue;
          const hp = new THREE.Mesh(hoopGeo, ironHoopMat);
          hp.position.set(sx, 0.146, oz);
          hp.rotation.y = Math.PI * 0.5;
          grp.add(hp);
        }
      }
    }
    const addUrn = (ux, uz, sc = 1.0) => {
      const ped = new THREE.Mesh(urnPedGeo, paleStoneMat);
      ped.position.set(ux, 0.32 * sc, uz); ped.scale.setScalar(sc); ped.castShadow = true; grp.add(ped);
      const bowl = new THREE.Mesh(urnBowlGeo, paleStoneMat);
      bowl.position.set(ux, 0.72 * sc, uz); bowl.scale.setScalar(sc); bowl.castShadow = true; grp.add(bowl);
      const top = new THREE.Mesh(urnTopGeo, boxwoodMat);
      top.position.set(ux, 1.00 * sc, uz); top.scale.set(sc, 0.82 * sc, sc); top.castShadow = true; grp.add(top);
    };
    const leafDarkMat = new THREE.MeshStandardMaterial({ color: 0x2a4020, roughness: 0.90, name: 'paris:leaf_dark' });
    const bedSeed = Math.floor(cx * 31 + cz * 17);
    const addHedge = (bw, bd, ox, oz, hH = 0.38) => {
      const hm = new THREE.Mesh(new THREE.BoxGeometry(bw, hH, bd), boxwoodMat);
      hm.position.set(ox, 0.146 + hH * 0.5, oz);
      hm.castShadow = true; hm.receiveShadow = true;
      grp.add(hm);
    };
    // 8 COMPLETELY DISTINCT Parisian park parterre layouts (ZERO repeated flower-bed stamps anywhere on the map!)
    if (ornate && w >= 6.0 && d >= 4.0) {
      const v = ((variant % 8) + 8) % 8;
      if (v === 0) {
        // 0: Open lawn + pale crushed-gravel cross walkways + central stone urn + 4 corner boxwood spheres (NO flowerbed!)
        const pW = Math.min(1.5, d * 0.22);
        const pathX = new THREE.Mesh(new THREE.BoxGeometry(w - th * 1.1, 0.04, pW), gravelPathMat);
        pathX.position.set(0, 0.142, 0); pathX.receiveShadow = true; grp.add(pathX);
        const pathZ = new THREE.Mesh(new THREE.BoxGeometry(pW, 0.04, d - th * 1.1), gravelPathMat);
        pathZ.position.set(0, 0.142, 0); pathZ.receiveShadow = true; grp.add(pathZ);
        const cPad = new THREE.Mesh(new THREE.CylinderGeometry(Math.min(1.4, d * 0.22), Math.min(1.5, d * 0.23), 0.10, 16), paleStoneMat);
        cPad.position.set(0, 0.14, 0); cPad.receiveShadow = true; grp.add(cPad);
        addUrn(0, 0, 1.15);
        for (const sx of [-(w * 0.34), w * 0.34]) {
          for (const sz of [-(d * 0.30), d * 0.30]) {
            const bush = new THREE.Mesh(urnTopGeo, boxwoodMat);
            bush.position.set(sx, 0.38, sz); bush.scale.set(2.0, 1.35, 2.0); bush.castShadow = true; grp.add(bush);
          }
        }
      } else if (v === 1) {
        // 1: Sculpted 3D Octagonal Parisian Rose & Shrub Parterre (Champ de Mars in 04 & HUD!) — raised carved 8-sided stone curb,
        // dark garden soil mound, spilling 3D boxwood shrubs & multi-height clustered 3D crimson/pink/ivory blossoms (ZERO flat pink-dot decal!)
        const rad = Math.min(w, d) * 0.28;
        const soilMat1 = gardenSoilMat;   // (art pass 1: textured loam, was flat brown)
        const segs = 8;
        const sideL = 2 * (rad + 0.16) * Math.tan(Math.PI / segs) + 0.10;
        for (let k = 0; k < segs; k++) {
          const a = ((k + 0.5) / segs) * Math.PI * 2;
          // (z-fighting fix 12-05: neighbouring curbs overlap at the corners with their tops in one plane; every
          // other one stands ZF_STEP lower there - 8 sides: they alternate all the way round)
          const drop = k % 2 ? ZF_STEP : 0;
          const curb = new THREE.Mesh(new THREE.BoxGeometry(sideL, 0.26 - drop, 0.28), paleStoneMat);
          curb.position.set(Math.cos(a) * (rad + 0.12), 0.22 - drop * 0.5, Math.sin(a) * (rad + 0.12));
          curb.rotation.y = -a + Math.PI * 0.5;
          curb.castShadow = true; curb.receiveShadow = true; grp.add(curb);
        }
        const fSoil = new THREE.Mesh(new THREE.CylinderGeometry(rad * 0.94, rad * 1.02, 0.22, 8), soilMat1);
        fSoil.position.set(0, 0.20, 0); fSoil.rotation.y = Math.PI / 8; fSoil.receiveShadow = true; grp.add(fSoil);
        // Sculpted 3D rounded boxwood & dark-foliage border shrubs breaking up the octagonal rim!
        const R1 = makeRng(Math.round(cx * 31 + cz * 17) + 101);
        const shrubs1 = [[0, 0, 0.4]];   // (fix round: the urn's pedestal and the clipped shrubs stay unplanted)
        const nSh1 = Math.max(5, Math.min(14, Math.round(rad * 4.8)));   // (fix round: fewer in a small bed - was 14 in any)
        for (let k = 0; k < nSh1; k++) {
          const a = (k / nSh1) * Math.PI * 2 + (R1() - 0.5) * 0.22;
          const rr = rad * (0.62 + R1() * 0.30);
          const sh = new THREE.Mesh(urnTopGeo, k % 3 === 0 ? leafDarkMat : boxwoodMat);
          sh.position.set(Math.cos(a) * rr, 0.34 + R1() * 0.10, Math.sin(a) * rr);
          const sc = 0.72 + R1() * 0.58;
          sh.scale.set(sc * 1.15, sc * 0.65, sc * 1.05);
          sh.castShadow = true; grp.add(sh);
          shrubs1.push([sh.position.x, sh.position.z, 0.28 * sc * 0.6]);
        }
        // crimson, blush-pink and ivory bedding in drifts over the whole soil top, an alyssum edging along the curb
        plantBedOver(grp, fSoil, ringZones(['white', 'pink', 'red'], [0.42, 0.7], bedSeed + 1), bedSeed + 1, shrubs1, 'alyssum');
        addUrn(0, 0, 0.98);
        const lLen = Math.min(2.6, w * 0.24), lDep = Math.min(1.8, d * 0.24);
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            addHedge(lLen, 0.42, sx * (w * 0.5 - 0.85 - lLen * 0.5), sz * (d * 0.5 - 0.85), 0.38);
            // (z-fighting fix 12-05: the two arms of the L overlap at its corner, tops in one plane: this arm ZF_STEP lower)
            addHedge(0.42, lDep, sx * (w * 0.5 - 0.85), sz * (d * 0.5 - 0.85 - lDep * 0.5), 0.38 - ZF_STEP);
          }
        }
      } else if (v === 2) {
        // 2: Plain sunlit shade-meadow Parisian lawn with low clipped perimeter border hedges & sculptural shrubs (NO flowerbed!)
        addHedge(w * 0.64, 0.42, 0, -(d * 0.5 - 0.85), 0.34);
        addHedge(w * 0.64, 0.42, 0,  (d * 0.5 - 0.85), 0.34);
        for (const [bx, bz, sc] of [[-w * 0.28, -d * 0.12, 2.3], [w * 0.24, d * 0.12, 2.1], [0.0, -d * 0.18, 1.8], [-w * 0.08, d * 0.18, 1.6]]) {
          const sh = new THREE.Mesh(urnTopGeo, boxwoodMat);
          sh.position.set(bx, 0.42, bz); sh.scale.set(sc, sc * 0.65, sc * 0.92); sh.castShadow = true; grp.add(sh);
        }
        addUrn(-(w * 0.5 - 0.95),  (d * 0.5 - 0.95), 0.88);
        addUrn( (w * 0.5 - 0.95), -(d * 0.5 - 0.95), 0.88);
      } else if (v === 3) {
        // 3: Asymmetric diagonal crushed-gravel strolling walk across sunlit meadow + ONE sculpted 3D warm marigold & shrub bed
        const walkLen = Math.hypot(w * 0.62, d * 0.52);
        const diagWalk = new THREE.Mesh(new THREE.BoxGeometry(walkLen, 0.04, 1.35), gravelPathMat);
        diagWalk.position.set(0, 0.144, 0); diagWalk.rotation.y = 0.38; diagWalk.receiveShadow = true; grp.add(diagWalk);
        const rad = Math.min(w, d) * 0.22;
        const fx = -w * 0.22, fz = d * 0.16;
        const soilMat3 = gardenSoilMat;
        const fRim = new THREE.Mesh(new THREE.CylinderGeometry(rad + 0.24, rad + 0.28, 0.22, 18), paleStoneMat);
        fRim.position.set(fx, 0.19, fz); fRim.castShadow = true; fRim.receiveShadow = true; grp.add(fRim);
        const fBed = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad, 0.24, 18), soilMat3);
        fBed.position.set(fx, 0.20, fz); fBed.receiveShadow = true; grp.add(fBed);
        const R3 = makeRng(Math.round(cx * 29 + cz * 19) + 303);
        const shrubs3 = [];
        for (let k = 0; k < 10; k++) {
          const a = (k / 10) * Math.PI * 2 + (R3() - 0.5) * 0.25;
          const rr = rad * (0.58 + R3() * 0.32);
          const sh = new THREE.Mesh(urnTopGeo, k % 2 === 0 ? boxwoodMat : leafDarkMat);
          sh.position.set(fx + Math.cos(a) * rr, 0.34 + R3() * 0.08, fz + Math.sin(a) * rr);
          const sc = 0.65 + R3() * 0.45;
          sh.scale.set(sc * 1.15, sc * 0.62, sc * 1.05);
          sh.castShadow = true; grp.add(sh);
          shrubs3.push([sh.position.x, sh.position.z, 0.28 * sc * 0.6]);
        }
        plantBedOver(grp, fBed, ringZones(['white', 'gold'], [0.5], bedSeed + 3), bedSeed + 3, shrubs3, 'ageratum');
        for (const [bx, bz] of [[w * 0.26, -d * 0.18], [w * 0.18, d * 0.20], [-w * 0.30, -d * 0.22]]) {
          const sh = new THREE.Mesh(urnTopGeo, boxwoodMat);
          sh.position.set(bx, 0.40, bz); sh.scale.set(2.1, 1.25, 1.9); sh.castShadow = true; grp.add(sh);
        }
        addUrn(w * 0.36, -d * 0.28, 0.92);
      } else if (v === 4) {
        // 4: Formal weathered-limestone & gravel French fountain court with carved octagonal basin, L-hedges & topiary cones (kills bare pale slab in 06!)
        const slabTex = makePlazaInlayTexture('parvis');
        if (slabTex) {
          const slabMat = new THREE.MeshStandardMaterial({
            color: 0xffffff, map: slabTex, transparent: true, opacity: 0.88, roughness: 0.86,
            depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2.0, polygonOffsetUnits: -3, name: 'paris:fountain_court_slabs',
          });
          const slabMesh = new THREE.Mesh(new THREE.PlaneGeometry(w - th * 1.1, d - th * 1.1), slabMat);
          slabMesh.rotation.x = -Math.PI / 2; slabMesh.position.y = 0.164; slabMesh.receiveShadow = true; grp.add(slabMesh);
        }
        // Subtle darker stone cross-border frame tying the fountain basin into the 4 corners
        const bRad = Math.min(w, d) * 0.26;
        const lLen = Math.min(2.6, w * 0.22), lDep = Math.min(2.4, d * 0.20);
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            addHedge(lLen, 0.46, sx * (w * 0.5 - 1.0 - lLen * 0.5), sz * (d * 0.5 - 1.0), 0.42);
            addHedge(0.46, Math.max(0.5, lDep - 0.48), sx * (w * 0.5 - 1.0), sz * (d * 0.5 - 1.0 - 0.24 - Math.max(0.5, lDep - 0.48) * 0.5), 0.42);
          }
        }
        // Carved hollow octagonal limestone basin wall (8 perimeter stone coping blocks enclosing an open deep mirror-reflective water pool!)
        const segs = 8;
        const sideL = 2 * (bRad + 0.16) * Math.tan(Math.PI / segs) + 0.12;
        for (let k = 0; k < segs; k++) {
          const a = ((k + 0.5) / segs) * Math.PI * 2;
          const drop = k % 2 ? ZF_STEP : 0;   // (z-fighting fix 12-05: coping tops overlap at the corners, as the curbs above)
          const wall = new THREE.Mesh(new THREE.BoxGeometry(sideL, 0.30 - drop, 0.34), paleStoneMat);
          wall.position.set(Math.cos(a) * (bRad + 0.12), 0.27 - drop * 0.5, Math.sin(a) * (bRad + 0.12));
          wall.rotation.y = -a + Math.PI * 0.5;
          wall.castShadow = true; wall.receiveShadow = true; grp.add(wall);
        }
        // Rich dark mirror-reflective fountain water surface cleanly VISIBLE inside the hollow stone coping (top y=0.365!)
        const wat = new THREE.Mesh(new THREE.CylinderGeometry(bRad + 0.04, bRad + 0.04, 0.14, 16), basinWaterMat);
        wat.position.set(0, 0.295, 0); grp.add(wat);
        // Sculpted Parisian limestone & verdigris-bronze central fountain pedestal, shallow tier bowl & finial nozzle
        const fPed = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.50, 0.52, 10), paleStoneMat);
        fPed.position.set(0, 0.42, 0); fPed.castShadow = true; grp.add(fPed);
        const fStem = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 0.55, 10), darkIronFntMat);
        fStem.position.set(0, 0.86, 0); fStem.castShadow = true; grp.add(fStem);
        const fBowl = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.22, 0.24, 14), bronzeFntMat);
        fBowl.position.set(0, 1.18, 0); fBowl.castShadow = true; grp.add(fBowl);
        const fBowlW = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.58, 0.04, 14), basinWaterMat);
        fBowlW.position.set(0, 1.30, 0); grp.add(fBowlW);
        const fNoz = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.12, 0.36, 8), bronzeFntMat);
        fNoz.position.set(0, 1.46, 0); grp.add(fNoz);
        world._m15FountainBasins.push({ x: cx, z: cz, r: bRad, poolY: 0.37, bowlY: 1.30, bowlR: 0.68, nozzleY: 1.64 });
        for (const sx of [-(w * 0.32), w * 0.32]) {
          for (const sz of [-(d * 0.30), d * 0.30]) {
            const pot = new THREE.Mesh(urnPedGeo, paleStoneMat);
            pot.position.set(sx, 0.30, sz); pot.castShadow = true; grp.add(pot);
            const cone = new THREE.Mesh(topiaryGeo, boxwoodMat);
            cone.position.set(sx, 0.96, sz); cone.castShadow = true; grp.add(cone);
          }
        }
        // Flanking stone urns along N/S midline on larger courts (breaks up pale court in 06!)
        if (d >= 16.0) {
          addUrn(0, -(d * 0.38), 1.05);
          addUrn(0,  (d * 0.38), 1.05);
        }
      } else if (v === 5) {
        // 5: Sculpted 3D Parisian raised-curb garden bed (Square Jean-XXIII in 14, etc.) — dark-earth soil mound,
        // irregular spilling 3D foliage cushions & dense clustered blossoms (ZERO flat patterned decal pasted on lawn!)
        const dSize = Math.min(w, d) * 0.44;
        const soilMat = gardenSoilMat;
        const fRim = new THREE.Mesh(new THREE.BoxGeometry(dSize + 0.42, 0.22, dSize + 0.42), paleStoneMat);
        fRim.position.set(0, 0.17, 0); fRim.rotation.y = Math.PI * 0.25; fRim.castShadow = true; fRim.receiveShadow = true; grp.add(fRim);
        const fSoil = new THREE.Mesh(new THREE.BoxGeometry(dSize - 0.06, 0.25, dSize - 0.06), soilMat);
        fSoil.position.set(0, 0.185, 0); fSoil.rotation.y = Math.PI * 0.25; fSoil.receiveShadow = true; grp.add(fSoil);
        // Sculpted 3D mounded leafy shrub border breaking up the geometric edges organically
        const R5 = makeRng(Math.round(cx * 31 + cz * 17) + 505);
        const shrubs5 = [];
        const nSh5 = Math.max(5, Math.min(14, Math.round(dSize * 2.1)));   // (fix round: fewer in a small bed)
        for (let k = 0; k < nSh5; k++) {
          const a = (k / nSh5) * Math.PI * 2 + (R5() - 0.5) * 0.22;
          const rr = dSize * (0.34 + R5() * 0.18);
          const sh = new THREE.Mesh(urnTopGeo, boxwoodMat);
          sh.position.set(Math.cos(a) * rr, 0.34 + R5() * 0.08, Math.sin(a) * rr);
          const sc = 0.72 + R5() * 0.55;
          sh.scale.set(sc * 1.15, sc * 0.62, sc * 1.05);
          sh.castShadow = true; grp.add(sh);
          shrubs5.push([sh.position.x, sh.position.z, 0.28 * sc * 0.6]);
        }
        // marigold, ivory and dusty-rose drifts over the whole diamond, an ageratum edging along the curb
        plantBedOver(grp, fSoil, ringZones(['pink', 'white', 'gold'], [0.4, 0.68], bedSeed + 5), bedSeed + 5, shrubs5, 'ageratum');
        addUrn(-(w * 0.34), -(d * 0.32), 0.90);
        addUrn( (w * 0.34),  (d * 0.32), 0.90);
        addUrn(-(w * 0.34),  (d * 0.32), 0.90);
        addUrn( (w * 0.34), -(d * 0.32), 0.90);
      } else if (v === 6) {
        // 6: Asymmetric Parisian neighborhood square — circular crushed-gravel urn terrace on west half + formal RECTANGULAR ivory-white & dusty-rose Parisian hydrangea border on east half (ZERO repeated purple oval!)
        const gRad = Math.min(w * 0.22, d * 0.34);
        const gPad = new THREE.Mesh(new THREE.CylinderGeometry(gRad + 0.24, gRad + 0.28, 0.08, 20), paleStoneMat);
        gPad.position.set(-w * 0.22, 0.145, 0); gPad.receiveShadow = true; grp.add(gPad);
        const gIn = new THREE.Mesh(new THREE.CylinderGeometry(gRad, gRad, 0.095, 20), gravelPathMat);
        gIn.position.set(-w * 0.22, 0.148, 0); gIn.receiveShadow = true; grp.add(gIn);
        addUrn(-w * 0.22, 0, 1.05);
        const walk = new THREE.Mesh(new THREE.BoxGeometry(w * 0.55, 0.04, 1.35), gravelPathMat);
        walk.position.set(0, 0.142, 0); walk.receiveShadow = true; grp.add(walk);
        const bw = Math.min(w * 0.34, 5.2), bd = Math.min(d * 0.34, 2.5);
        const fRim = new THREE.Mesh(new THREE.BoxGeometry(bw + 0.36, 0.14, bd + 0.36), paleStoneMat);
        fRim.position.set(w * 0.22, 0.16, -d * 0.12); fRim.receiveShadow = true; grp.add(fRim);
        const fBed = new THREE.Mesh(new THREE.BoxGeometry(bw, 0.16, bd), gardenSoilBedMat);   // (art pass 1: loam, was a flower-dot carpet)
        fBed.position.set(w * 0.22, 0.185, -d * 0.12); fBed.receiveShadow = true; grp.add(fBed);
        plantBedOver(grp, fBed, splitZones('white', 'pink', w * 0.22, bedSeed + 6), bedSeed + 6, [], 'ageratum');
        for (const [bx, bz, sc] of [[w * 0.30, d * 0.26, 2.1], [w * 0.12, d * 0.28, 1.7], [-w * 0.36, -d * 0.28, 1.9], [-w * 0.36, d * 0.28, 1.8]]) {
          const sh = new THREE.Mesh(urnTopGeo, boxwoodMat);
          sh.position.set(bx, 0.40, bz); sh.scale.set(sc, sc * 0.62, sc); sh.castShadow = true; grp.add(sh);
        }
      } else {
        // 7: Formal Parisian park grove lawn with clipped topiary cones & elongated RECTANGULAR cobalt-blue delphinium & white-lily border (ZERO circular purple stamp!)
        const bw = Math.min(w * 0.48, 4.6), bd = Math.min(d * 0.24, 2.1);
        const ox = w * 0.12, oz = -d * 0.12;
        const rim = new THREE.Mesh(new THREE.BoxGeometry(bw + 0.34, 0.14, bd + 0.34), paleStoneMat);
        rim.position.set(ox, 0.16, oz); rim.receiveShadow = true; grp.add(rim);
        const fRect = new THREE.Mesh(new THREE.BoxGeometry(bw, 0.16, bd), gardenSoilBedMat);
        fRect.position.set(ox, 0.185, oz); fRect.receiveShadow = true; grp.add(fRect);
        plantBedOver(grp, fRect, splitZones('cobalt', 'white', ox, bedSeed + 7), bedSeed + 7, [], 'alyssum');
        for (const [tx, tz] of [[-w * 0.30, -d * 0.22], [-w * 0.24, d * 0.20], [w * 0.28, d * 0.24]]) {
          const cone = new THREE.Mesh(topiaryGeo, boxwoodMat);
          cone.position.set(tx, 0.72, tz); cone.scale.setScalar(0.95); cone.castShadow = true; grp.add(cone);
        }
        addHedge(w * 0.42, 0.40, -w * 0.18, d * 0.5 - 0.85, 0.36);
      }
    }
    g.add(grp);
  };
  const lawnBoxes = [];
  // (z-fighting fix 12-05) a few bays are laid over each other (the Champ de Mars meadow island runs 1 m into the
  // parterres beside it): their turf, curbs and walks met in the same planes. Each bay takes the lowest LAYER none of the
  // bays it overlaps (curbs included) has; a layer stands 2 × ZF_STEP higher (the curbs' corner step stays inside it).
  const bayRects = [];
  const rectsOverlap = (p, q) => {
    for (const r of [p, q]) for (const [ax, az] of [[r.ux, r.uz], [-r.uz, r.ux]]) {
      const proj = (o) => {
        const c = (o.cx - r.cx) * ax + (o.cz - r.cz) * az;
        const e = Math.abs(o.ux * ax + o.uz * az) * o.hw + Math.abs(-o.uz * ax + o.ux * az) * o.hd;
        return [c - e, c + e];
      };
      const [a0, a1] = proj(p), [b0, b1] = proj(q);
      if (a1 <= b0 || b1 <= a0) return false;
    }
    return true;
  };
  const addLawnTracked = (cx, cz, w, d, rotY, withHoops = true, ornate = false, variant = 0) => {
    addCurbLawnBay(cx, cz, w, d, rotY, withHoops, ornate, variant);
    lawnBoxes.push({ cx, cz, hw: w * 0.5 + 1.2, hd: d * 0.5 + 1.2, c: Math.cos(-rotY), s: Math.sin(-rotY) });
    const rect = { cx, cz, ux: Math.cos(rotY), uz: -Math.sin(rotY), hw: w * 0.5 + 0.22, hd: d * 0.5 + 0.22, layer: 0 };
    const used = new Set(bayRects.filter((o) => rectsOverlap(rect, o)).map((o) => o.layer));
    while (used.has(rect.layer)) rect.layer++;
    bayRects.push(rect);
    lawnDrapeList[lawnDrapeList.length - 1].layer = rect.layer;
  };
  // Champ de Mars axis angle & Formal 1944 Parisian Stabilised-Gravel Park Esplanades ("Allées en Sable Stabilisé")
  // Cleanly Y-tiered: +15 mm above base pavement (0.007) and -13 mm below kerbed roads (0.035) -> ZERO Z-fighting!
  const cdmAng = -Math.atan2(214 - 174, 141 - 76);
  const cdmCos = Math.cos(-cdmAng), cdmSin = Math.sin(-cdmAng);
  const gravelDrapeList = [];
  const addParkGravelWalk = (cx, cz, w, d, rotY, yLift = 0.022) => {
    const segW = Math.max(4, Math.ceil(w / 2.5));
    const segD = Math.max(4, Math.ceil(d / 2.5));
    const geo = new THREE.PlaneGeometry(w, d, segW, segD);
    geo.rotateX(-Math.PI / 2);
    const gm = new THREE.Mesh(geo, gravelPathMat);
    gm.rotation.y = rotY;
    gm.position.set(cx, 0.0, cz);
    gm.receiveShadow = true;
    g.add(gm);
    gravelDrapeList.push({ mesh: gm, cx, cz, rotY, yLift });
  };
  addParkGravelWalk(106.5, 193.0, 58.0, 32.0, cdmAng, 0.022);   // Champ de Mars stabilised gravel allées!
  addParkGravelWalk(182.8, 141.0, 44.0, 50.0, -0.08,  0.022);   // Esplanade des Invalides formal gravel promenades!
  addParkGravelWalk(294.0,  90.5, 18.0, 14.5, -0.14,  0.022);   // Tuileries west garden gravel allées!
  addParkGravelWalk(424.5, 153.5, 24.0,  9.5, -0.31,  0.070);   // Square Jean-XXIII & Notre-Dame south gravel promenade!

  // Champ de Mars: 6 WIDE lush Parisian garden parterres + central meadow island + flanking green promenade verges (reads unmistakably GREEN even from 320m overview!)
  const cdmPairs = [
    [22.5, -7.1, 0, 18.6, 11.2], [22.5, 7.1, 1, 18.6, 11.2],
    [43.2, -6.5, 2, 18.6, 11.8], [43.2, 6.5, 3, 18.6, 11.8],
    [57.8, -6.5, 4,  9.8, 11.4], [57.8, 6.5, 7,  9.8, 11.4],
    // Central Champ de Mars shade-meadow island (distAlong=46.5, completely clear of e_eiffel1 patrol which turns back at distAlong=30!)
    [46.5,  0.0, 2, 14.0,  3.2],
    // Outer green park border strips along Ave de la Bourdonnais & Ave de Suffren (kills sandy tan wide-overview look!)
    [34.0, -15.4, 2, 36.0, 4.6], [34.0, 15.4, 2, 36.0, 4.6],
  ];
  for (const [distAlong, sideOff, vIdx, bayW, bayD] of cdmPairs) {
    const bx = 76 + distAlong * cdmCos - sideOff * cdmSin;
    const bz = 174 + distAlong * cdmSin + sideOff * cdmCos;
    addLawnTracked(bx, bz, bayW, bayD, cdmAng, bayD >= 6.0, bayD >= 6.0, vIdx);
  }
  // Formal Eiffel Tower Paved Limestone & Gravel Esplanade around (76, 174) — furnished perimeter planters, urns & patterned paving (breaks up bare apron in 03 & HUD!)
  {
    const eg = new THREE.Group();
    eg.position.set(76.0, 0.0, 174.0);
    eg.rotation.y = cdmAng;
    const espPad = new THREE.Mesh(new THREE.BoxGeometry(24.0, 0.06, 24.0), gravelPathMat);
    espPad.position.set(0, 0.042, 0); espPad.receiveShadow = true; eg.add(espPad);
    // Weathered limestone flagstone inlay + radiating cross-paving bands connecting the 4 iron piers!
    const eTex = makePlazaInlayTexture('parvis');
    if (eTex) {
      const eMat = new THREE.MeshStandardMaterial({
        color: 0xffffff, map: eTex, transparent: true, opacity: 0.78, roughness: 0.86,
        depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2.0, polygonOffsetUnits: -3, name: 'paris:eiffel_slabs',
      });
      const eSlab = new THREE.Mesh(new THREE.PlaneGeometry(23.2, 23.2), eMat);
      eSlab.rotation.x = -Math.PI / 2; eSlab.position.y = 0.088; eSlab.receiveShadow = true; eSlab.renderOrder = 3; eg.add(eSlab);
    }
    const borderRim = new THREE.Mesh(new THREE.BoxGeometry(24.8, 0.06, 24.8), curbMat);
    borderRim.position.set(0, 0.020, 0); borderRim.receiveShadow = true; eg.add(borderRim);
    const centerRing = new THREE.Mesh(new THREE.CylinderGeometry(5.6, 5.8, 0.06, 28), paleStoneMat);
    centerRing.position.set(0, 0.075, 0); centerRing.receiveShadow = true; eg.add(centerRing);
    const innerMed = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.5, 0.06, 24), curbMat);
    innerMed.position.set(0, 0.095, 0); innerMed.receiveShadow = true; eg.add(innerMed);
    // 4 manicured stone-curbed corner lawn parterres + sculpted limestone urns + clipped topiary & low hedges (cleanly outside the 4 piers & under-arch route!)
    for (const sx of [-9.4, 9.4]) {
      for (const sz of [-9.4, 9.4]) {
        const cCurb = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.16, 4.4), curbMat);
        cCurb.position.set(sx, 0.09, sz); cCurb.receiveShadow = true; eg.add(cCurb);
        const cTurf = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.18, 3.8), lawnMat);
        cTurf.position.set(sx, 0.10, sz); cTurf.receiveShadow = true; eg.add(cTurf);
        const cPed = new THREE.Mesh(urnPedGeo, paleStoneMat);
        cPed.position.set(sx, 0.42, sz); cPed.castShadow = true; eg.add(cPed);
        const cBowl = new THREE.Mesh(urnBowlGeo, paleStoneMat);
        cBowl.position.set(sx, 0.82, sz); cBowl.castShadow = true; eg.add(cBowl);
        const cBush = new THREE.Mesh(urnTopGeo, boxwoodMat);
        cBush.position.set(sx, 1.12, sz); cBush.scale.set(1.25, 1.05, 1.25); cBush.castShadow = true; eg.add(cBush);
      }
    }
    // 4 flanking low stone flower-planter troughs on the N/S/E/W outer rim of Eiffel plaza (leaves 8m wide clear central avenues!)
    const groundSolids = (world._m15GroundSolids = []);
    const cCdm = Math.cos(cdmAng), sCdm = Math.sin(cdmAng);
    for (const sx of [-9.4, 9.4]) {
      for (const sz of [-9.4, 9.4]) {
        groundSolids.push({
          kind: 'urn',
          x: 76.0 + sx * cCdm + sz * sCdm,
          z: 174.0 - sx * sCdm + sz * cCdm,
          r: 0.95, block: 1,
        });
      }
    }
    for (const [px, pz, pw, pd] of [[-11.2, -4.6, 1.2, 3.6], [-11.2, 4.6, 1.2, 3.6], [11.2, -4.6, 1.2, 3.6], [11.2, 4.6, 1.2, 3.6]]) {
      const tr = new THREE.Mesh(new THREE.BoxGeometry(pw, 0.36, pd), paleStoneMat);
      tr.position.set(px, 0.22, pz); tr.castShadow = true; tr.receiveShadow = true; eg.add(tr);
      const hg = new THREE.Mesh(new THREE.BoxGeometry(pw - 0.3, 0.38, pd - 0.3), boxwoodMat);
      hg.position.set(px, 0.50, pz); hg.castShadow = true; eg.add(hg);
      groundSolids.push({
        kind: 'planter',
        x: 76.0 + px * cCdm + pz * sCdm,
        z: 174.0 - px * sCdm + pz * cCdm,
        h: -cdmAng, hl: pw / 2, hw: pd / 2, block: 1,
      });
    }
    g.add(eg);
  }
  // Formal Trocadéro Reflecting Basin ("Fontaines de Varsovie") & Flanking Clipped-Boxwood Terrace Planters (03-trocadero-pont-iena!)
  {
    const tg = new THREE.Group();
    tg.position.set(41.2, 0.0, 152.8);
    tg.rotation.y = -1.02;
    const gSol = world._m15GroundSolids || (world._m15GroundSolids = []);
    const cTr = Math.cos(-1.02), sTr = Math.sin(-1.02);
    gSol.push({ kind: 'basin', x: 41.2, z: 152.8, h: 1.02, hl: 3.95, hw: 1.94, block: 1 });
    for (const sz of [-3.3, 3.3]) {
      gSol.push({
        kind: 'planter',
        x: 41.2 + sz * sTr,
        z: 152.8 + sz * cTr,
        h: 1.02, hl: 2.80, hw: 0.68, block: 1,
      });
    }
    // Hollow 4-sided carved limestone basin coping enclosing a deeply recessed dark-granite mirror pool (ZERO flat blue box!)
    const basinFloor = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.14, 3.2), curbMat);
    basinFloor.position.set(0, 0.08, 0); tg.add(basinFloor);
    for (const sz of [-1.72, 1.72]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(7.9, 0.36, 0.44), paleStoneMat);
      wall.position.set(0, 0.19, sz); wall.castShadow = true; wall.receiveShadow = true; tg.add(wall);
    }
    for (const sx of [-3.74, 3.74]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.36, 3.88), paleStoneMat);
      wall.position.set(sx, 0.19, 0); wall.castShadow = true; wall.receiveShadow = true; tg.add(wall);
    }
    // Custom high-detail Trocadéro reflective basin water canvas (deep moody slate-indigo water, crisp sky clouds, organic ripples & frothy splash rings around all 10 Warsaw cannons!)
    const trocWaterMat = (() => {
      if (!HAS_DOM) return basinWaterMat;
      const cw = document.createElement('canvas'); cw.width = 512; cw.height = 256;
      const ctx = cw.getContext('2d');
      const Rt = makeRng(19440303);
      const baseG = ctx.createLinearGradient(0, 0, 512, 256);
      baseG.addColorStop(0.0, '#0d202e'); baseG.addColorStop(0.32, '#163547');
      baseG.addColorStop(0.65, '#1e465a'); baseG.addColorStop(1.0, '#0f2434');
      ctx.fillStyle = baseG; ctx.fillRect(0, 0, 512, 256);
      // Soft diagonal sky-cloud, deep eddy & Palais-de-Chaillot stone reflections across the pool
      for (let i = 0; i < 34; i++) {
        const x = Rt() * 512, y = Rt() * 256, rx = 34 + Rt() * 76, ry = 14 + Rt() * 28;
        const gr = ctx.createRadialGradient(x, y, 2, x, y, rx);
        const pick = Rt();
        if (pick < 0.48)      gr.addColorStop(0, `rgba(176,210,228,${(0.20 + Rt() * 0.18).toFixed(3)})`);
        else if (pick < 0.80) gr.addColorStop(0, `rgba(7,18,28,${(0.32 + Rt() * 0.22).toFixed(3)})`);
        else                  gr.addColorStop(0, `rgba(124,118,98,${(0.16 + Rt() * 0.12).toFixed(3)})`);
        gr.addColorStop(1, 'rgba(20,44,60,0)');
        ctx.save(); ctx.translate(x, y); ctx.scale(1, ry / rx);
        ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(0, 0, rx, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      }
      // Organic curved surface wavelets & frothy splash rings around all 10 Warsaw fountain nozzles!
      for (let i = 0; i < 180; i++) {
        const x = Rt() * 512, y = Rt() * 256, w = 12 + Rt() * 34;
        ctx.strokeStyle = Rt() < 0.58 ? 'rgba(216,238,248,0.24)' : 'rgba(8,20,32,0.28)';
        ctx.lineWidth = 1.4 + Rt() * 1.8;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + w * 0.5, y + (Rt() - 0.5) * 5, x + w, y + (Rt() - 0.5) * 3); ctx.stroke();
      }
      for (const jx of [62, 158, 256, 354, 450]) {
        for (const jy of [88, 168]) {
          const sp = ctx.createRadialGradient(jx, jy, 2, jx, jy, 44);
          sp.addColorStop(0.0, 'rgba(240,250,255,0.72)');
          sp.addColorStop(0.38, 'rgba(176,220,238,0.34)');
          sp.addColorStop(1.0, 'rgba(154,204,224,0)');
          ctx.fillStyle = sp; ctx.beginPath(); ctx.arc(jx, jy, 44, 0, Math.PI * 2); ctx.fill();
          for (const rr of [14, 24, 34]) {
            ctx.strokeStyle = `rgba(232,246,255,${rr < 20 ? 0.52 : 0.28})`;
            ctx.lineWidth = 1.8;
            ctx.beginPath(); ctx.ellipse(jx, jy, rr * 1.15, rr * 0.85, 0, 0, Math.PI * 2); ctx.stroke();
          }
        }
      }
      // Deep ambient-occlusion stone wall edge shadow around the basin perimeter
      ctx.strokeStyle = 'rgba(6,16,26,0.68)'; ctx.lineWidth = 18; ctx.strokeRect(4, 4, 504, 248);
      const tex = new THREE.CanvasTexture(cw); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
      return new THREE.MeshStandardMaterial({
        color: 0xffffff, map: tex, normalMap: basinWaterMat.normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85), roughness: 0.10, metalness: 0.38,
        name: 'paris:trocadero_water',
      });
    })();
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(7.05, 3.05), trocWaterMat);
    pool.rotation.x = -Math.PI / 2;
    pool.position.set(0, 0.27, 0); tg.add(pool);
    // Carved limestone corner coping piers + sculpted bronze rim bowls detailing the Trocadéro basin edges!
    for (const cxB of [-3.74, 0.0, 3.74]) {
      for (const czB of [-1.74, 1.74]) {
        const cap = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.44, 0.56), curbMat);
        cap.position.set(cxB, 0.23, czB); cap.castShadow = true; tg.add(cap);
        if (cxB !== 0) {
          const fin = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.10, 0.26, 8), bronzeFntMat);
          fin.position.set(cxB, 0.56, czB); fin.castShadow = true; tg.add(fin);
        }
      }
    }
    // 10 sculpted bronze Warsaw-Fountain water-cannon nozzles (2 rows x 5 jets -> live arcing FX built in buildParisFountainFX!)
    for (const ox of [-2.75, -1.40, 0.0, 1.40, 2.75]) {
      for (const oz of [-0.62, 0.62]) {
        const noz = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.16, 0.32, 8), bronzeFntMat);
        noz.position.set(ox, 0.34, oz); noz.castShadow = true; tg.add(noz);
      }
    }
    world._m15TrocaderoBasin = { x: 41.2, z: 152.8, rotY: -1.02, poolY: 0.28 };
    // Flanking carved stone urns & clipped boxwood hedge planters along the Trocadéro esplanade
    for (const sz of [-3.3, 3.3]) {
      const hBox = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.26, 1.35), curbMat);
      hBox.position.set(0, 0.14, sz); hBox.castShadow = true; hBox.receiveShadow = true; tg.add(hBox);
      const hTurf = new THREE.Mesh(new THREE.BoxGeometry(5.0, 0.28, 0.95), lawnMat);
      hTurf.position.set(0, 0.16, sz); hTurf.receiveShadow = true; tg.add(hTurf);
      for (const ox of [-1.7, 0.0, 1.7]) {
        const bush = new THREE.Mesh(urnTopGeo, boxwoodMat);
        bush.position.set(ox, 0.44, sz); bush.scale.set(1.3, 1.0, 1.15); bush.castShadow = true; tg.add(bush);
      }
      for (const ox of [-3.5, 3.5]) {
        const p = new THREE.Mesh(urnPedGeo, paleStoneMat); p.position.set(ox, 0.34, sz); p.castShadow = true; tg.add(p);
        const b = new THREE.Mesh(urnBowlGeo, paleStoneMat); b.position.set(ox, 0.74, sz); b.castShadow = true; tg.add(b);
        const c = new THREE.Mesh(topiaryGeo, boxwoodMat); c.position.set(ox, 1.22, sz); c.scale.setScalar(0.72); c.castShadow = true; tg.add(c);
      }
    }
    g.add(tg);
  }
  // Sculpted Limestone Planters furnishing bare Quai d'Orsay (m15-concorde bottom-left), Parvis Notre-Dame (13) & Invalides South Portico (tile 31)!
  const planterSolids = world._m15GroundSolids || (world._m15GroundSolids = []);
  for (const [px, pz, ry, pw, pd] of PLANTER_SPECS) {
    planterSolids.push({ kind: 'planter', x: px, z: pz, h: -ry, hl: pw / 2, hw: pd / 2, block: 1 });
    const pg = new THREE.Group();
    pg.position.set(px, 0.0, pz); pg.rotation.y = ry;
    const cb = new THREE.Mesh(new THREE.BoxGeometry(pw, 0.32, pd), paleStoneMat);
    cb.position.y = 0.18; cb.castShadow = true; cb.receiveShadow = true; pg.add(cb);
    // Sculpted 3D foliage mounds + varied-height floral clusters inside each stone planter (never a flat green box!)
    const soil = new THREE.Mesh(new THREE.BoxGeometry(pw - 0.32, 0.30, pd - 0.32), gardenSoilMat);
    soil.position.y = 0.22; pg.add(soil);
    // (art pass 1: a few clipped box mounds at the ends, bedding plants between them - was a row of box balls each
    // crowned by one coloured blob)
    const nMounds = Math.max(2, Math.round(pw * 0.6));
    const boxes = [];
    for (let k = 0; k < nMounds; k++) {
      const tx = ((k + 0.5) / nMounds - 0.5) * (pw - 0.7) * (k % 2 ? 1 : 0.96);
      const tz = ((k % 2) * 2 - 1) * (pd * 0.12);
      const sh = new THREE.Mesh(urnTopGeo, boxwoodMat);
      sh.position.set(tx, 0.44 + (k % 2) * 0.04, tz);
      sh.scale.set(0.62, 0.5, 0.58); sh.castShadow = true; pg.add(sh);
      boxes.push([tx, tz, 0.15]);
    }
    const pTheme = px > 300 ? 'red' : (pz > 180 ? 'gold' : 'pink');
    plantBedOver(pg, soil, () => pTheme, Math.round(px * 13 + pz * 7), boxes, EDGE_FOR[pTheme]);
    g.add(pg);
  }
  // Esplanade des Invalides: 4 WIDE completely distinct Parisian garden parterres (fountain court, diamond marigold, shade meadow, topiary grove!)
  const invSpecs = [[169.0, 128.0, 4], [196.5, 128.0, 5], [169.0, 152.5, 2], [196.5, 152.5, 7]];
  for (const [bx, bz, vIdx] of invSpecs) {
    addLawnTracked(bx, bz, 15.0, 21.0, -0.08, true, true, vIdx);
  }
  // Champs-Élysées planted green promenade verges (flanking the iconic double plane-tree allées; south-mid strip trimmed west of Ave Montaigne junction!)
  const ceAng = -Math.atan2(76 - 36, 219 - 50);
  for (const [vx, vz, vw] of [
    [106, 42.2, 20.0], [142, 50.8, 20.0], [178, 59.2, 20.0],
    [102, 56.2, 20.0], [134.0, 63.8, 11.5], [174, 73.2, 20.0],
  ]) {
    addLawnTracked(vx, vz, vw, 2.8, ceAng, false, false, 0);
  }
  // Tuileries / Louvre west formal garden parterres (plain lawn + gravel basin — zero repeated flowerbeds!)
  addLawnTracked(294, 86.5, 14.0, 4.6, -0.14, true, true, 2);
  addLawnTracked(294, 94.5, 14.0, 4.6, -0.14, true, true, 4);
  // Square Jean-XXIII & South-East Notre-Dame Cathedral Riverside Garden (furnishes the bare pale apron around Notre-Dame's apse!)
  addLawnTracked(434.5, 153.5, 10.5, 8.2, -0.31, true, true, 5);
  addLawnTracked(416.0, 155.8, 12.0, 4.4, -0.31, true, true, 2);
  // Square du Gros-Caillou / Quai d'Orsay asymmetric garden parterre (circular urn terrace + open lawn & curved lavender border!)
  addLawnTracked(141.0, 127.0, 18.0, 8.5, 0.14, true, true, 6);
  // Left Bank Square Voltaire (west of Café de la Seine) & Square du Bac (south of Blvd Saint-Germain) formal garden parterres!
  addLawnTracked(258.5, 130.5, 10.6, 4.4, -0.26, true, true, 0);
  addLawnTracked(275.5, 174.5, 7.0, 11.4,  0.12, true, true, 7);
  // --- Round 14 Bare-Apron Garden & Esplanade Parterres (brings every wide plaza up to Parvis-13 density!) ---
  // 1) Conciergerie Square / Place Dauphine western Île de la Cité formal 3D rose parterre (centre of shot 12!)
  addLawnTracked(367.5, 132.0, 8.2, 4.6, -0.18, true, true, 1);
  // 2) Esplanade des Invalides central ceremonial avenue grass & 3D rose median island (centre of shot 06 — leaves wide 3.8m lanes on both flanks!)
  addLawnTracked(182.8, 138.0, 4.6, 12.2, -0.08, true, true, 1);
  // 3) Eiffel Tower NW & SW approach formal green flanking parterres (m15-eiffel-tower, HUD & 16 — SW uses plain shade meadow v=2 so ZERO repeated flowerbeds!)
  addLawnTracked(89.5, 155.5, 8.4, 4.4, cdmAng, true, true, 5);
  addLawnTracked(67.5, 189.0, 7.8, 4.2, cdmAng, true, true, 2);
  // 4) Place de la Concorde surroundings: Cours la Reine NW & Quai d'Orsay SW manicured boxwood & shade medians (m15-concorde!)
  // 5) Round 17–19 Place Vauban unobstructed octagonal fountain court (center of tile 31!) + Invalides South Forecourt fountain court + Marais square parterre (shot 15)!
  addLawnTracked(158.5, 212.5, 7.8, 6.8, -0.08, true, true, 4);
  addLawnTracked(179.0, 200.5, 9.2, 7.6, -0.08, true, true, 4);
  addLawnTracked(393.5,  72.0, 7.4, 4.8,  0.22, true, true, 0);
  addLawnTracked(194.5,  70.0, 10.5, 3.8, -0.22, true, true, 5);
  addLawnTracked(199.0, 112.5, 10.0, 3.4, -0.06, true, true, 2);
  // 5) Grenelle SW & Passy Right Bank quay green promenade verges (shot 16!)
  addLawnTracked(58.5, 198.0, 12.0, 3.4, -1.00, false, false, 2);
  addLawnTracked(19.0, 181.0, 11.0, 3.4, -0.96, false, false, 2);
  // 6) Round 15 Middle-Ground Parisian Parklands (Jardins des Champs-Élysées / Cours la Reine, Quai Branly, Gros-Caillou east & Place du Châtelet — kills bare tan wide-shot middle ground!)
  addLawnTracked(108.0,  90.0, 12.0, 5.0, -0.35, true, true, 2);
  addLawnTracked(144.0,  81.5, 16.0, 6.4, -0.15, true, true, 2);
  addLawnTracked(182.0,  79.5, 12.0, 5.4, -0.10, true, true, 0);
  addLawnTracked(153.5, 124.0, 10.0, 6.0, -0.05, true, true, 2);
  addLawnTracked( 98.0, 145.0, 13.0, 5.6, -0.42, true, true, 2);
  addLawnTracked(115.0, 134.0, 11.0, 4.8, -0.22, true, true, 0);
  addLawnTracked(364.0, 107.0, 10.0, 4.6, -0.22, true, true, 2);
  world._m15LawnBoxes = lawnBoxes;

  // Drape macro ground-tone plane, gravel walks & every curbed lawn bay cleanly ABOVE terrainB undulation (heightAmp=0.35m)
  // so NO terrain mound ever buries Champ de Mars, Invalides, Cours la Reine, Gros-Caillou or the wide-angle ground overlay!
  const drapeGroundToTerrain = () => {
    const tGroundY = typeof world.terrain?.groundY === 'function' ? world.terrain.groundY : null;
    const gy = (x, z) => {
      if (!tGroundY) return 0;
      const v = tGroundY(x, z);
      return Number.isFinite(v) ? v : 0;
    };
    const md = g.userData._macroDrape;
    if (md) {
      const pos = md.mesh.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const wx = md.cx + pos.getX(i), wz = md.cz + pos.getZ(i);
        const h = (wx >= 0 && wx <= 440 && wz >= 0 && wz <= 240) ? gy(wx, wz) : 0;
        let y = Math.max(0.012, h + 0.016);
        // in a road's carriageway over its shell crater: sunk with the paving's own dent (30 mm × damage, at most 0.8)
        if (md.dent?.[i] > 0) y = Math.min(y, h + 0.016 - md.dent[i]);
        pos.setY(i, y);
      }
      pos.needsUpdate = true;
      md.mesh.geometry.computeBoundingSphere();
    }
    for (const gd of gravelDrapeList) {
      const pos = gd.mesh.geometry.attributes.position;
      const c = Math.cos(gd.rotY), s = Math.sin(gd.rotY);
      for (let i = 0; i < pos.count; i++) {
        const lx = pos.getX(i), lz = pos.getZ(i);
        const wx = gd.cx + lx * c + lz * s;
        const wz = gd.cz - lx * s + lz * c;
        const h = (wx >= 0 && wx <= 440 && wz >= 0 && wz <= 240) ? gy(wx, wz) : 0;
        pos.setY(i, Math.max(gd.yLift, h + gd.yLift));
      }
      pos.needsUpdate = true;
      gd.mesh.geometry.computeBoundingSphere();
    }
    for (const lb of lawnDrapeList) {
      const c = Math.cos(lb.rotY), s = Math.sin(lb.rotY);
      let maxH = 0;
      for (let ix = -2; ix <= 2; ix++) {
        for (let iz = -2; iz <= 2; iz++) {
          const lx = (ix / 2) * lb.w * 0.48, lz = (iz / 2) * lb.d * 0.48;
          const wx = lb.cx + lx * c + lz * s;
          const wz = lb.cz - lx * s + lz * c;
          const h = gy(wx, wz);
          if (h > maxH) maxH = h;
        }
      }
      lb.grp.position.y = Math.max(0.0, maxH + 0.01) + (lb.layer || 0) * 2 * ZF_STEP;
    }
  };
  world._m15DrapeFn = drapeGroundToTerrain;
  drapeGroundToTerrain();
  if (world.terrain?.ready?.then) {
    world.terrain.ready.then(() => drapeGroundToTerrain());
  }
  if (world.onBelTick) {
    let drapedDone = false;
    let drapeTicks = 0;
    world.onBelTick(() => {
      if (drapedDone) return;
      drapeTicks++;
      const tG = world.terrain?.groundY;
      if (tG && (Math.abs(tG(110, 195)) > 0.0005 || Math.abs(tG(183, 142)) > 0.0005 || drapeTicks >= 4)) {
        drapeGroundToTerrain();
        drapedDone = true;
      }
    });
  }

  // --- 1b. DISTINCT DECORATIVE PARISIAN PLAZA PAVING MEDALLIONS PER SQUARE (strictly +0.015 m above each plaza's exact deck Y -> ZERO Z-FIGHTING!) ---
  const medallionZones = [];
  const addPlazaMedallion = (kind, cx, cz, sx, sz, rotY = 0, yLift = 0.068) => {
    const tex = makePlazaInlayTexture(kind);
    if (!tex) return;
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff, map: tex, transparent: true, opacity: 0.90, roughness: 0.86, metalness: 0.02,
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2.0, polygonOffsetUnits: -3,
      name: `paris:plaza_inlay_${kind}`,
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(sx, sz), mat);
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = rotY;
    m.position.set(cx, yLift, cz);
    m.receiveShadow = true;
    m.renderOrder = 3;
    g.add(m);
    medallionZones.push([cx, cz, Math.max(sx, sz) * 0.55]);
  };
  addPlazaMedallion('concorde', 218.5, 70.5, 19.2, 19.2, 0.22, 0.215); // Place de la Concorde raised kerb deck (centered cleanly north of Quai des Tuileries!)
  addPlazaMedallion('etoile',    50.0, 36.0, 38.0, 38.0, 0.22, 0.215); // Place de l'Étoile 12-ray Napoleonic star (0.197 + 0.018)!
  addPlazaMedallion('parvis',   391.5, 141.5, 18.0, 15.0, -0.31, 0.073); // Parvis Notre-Dame pale Lutetian limestone slabs!
  addPlazaMedallion('parvis',   368.5, 132.5, 15.0,  9.5, -0.18, 0.073); // Conciergerie Square / Place Dauphine weathered limestone terrace (shot 12!)
  addPlazaMedallion('louvre',   300.0, 102.0, 16.5, 12.0, -0.20, 0.073); // Louvre West Forecourt pale limestone slabs!
  addPlazaMedallion('parvis',    43.0, 155.0, 15.0, 11.5, -1.02, 0.073); // Trocadéro / Palais de Chaillot limestone terrace!
  addPlazaMedallion('louvre',   184.0, 170.0, 17.0, 10.5, -0.08, 0.073); // Hôtel des Invalides North Forecourt!
  addPlazaMedallion('louvre',   179.0, 200.0, 11.5,  8.5, -0.08, 0.073); // Round 17 Place Vauban / Invalides Dome South Forecourt (tile 31!)
  addPlazaMedallion('parvis',   242.0,  86.0, 14.0,  9.0, -0.16, 0.073); // Quai des Tuileries / East Concorde limestone terrace!

  // Spatial exclusion so ZERO ground decals ever overlap lawns, medallions, or each other!
  const inLawn = (x, z, pad = 1.5) => lawnBoxes.some((b) => {
    const dx = x - b.cx, dz = z - b.cz;
    const lx = dx * b.c - dz * b.s, lz = dx * b.s + dz * b.c;
    return Math.abs(lx) < b.hw + pad && Math.abs(lz) < b.hd + pad;
  });
  const inMedallion = (x, z, pad = 1.0) => medallionZones.some(([mx, mz, mr]) => Math.hypot(x - mx, z - mz) < mr + pad);
  const canPlaceDecal = (list, x, z, sx, sz) => {
    const r = Math.max(sx, sz) * 0.52;
    if (!onDryLand(x, z) || inLawn(x, z, r * 0.55) || inMedallion(x, z, r * 0.45)) return false;
    for (const d of list) {
      const dr = Math.max(d.sx, d.sz) * 0.52;
      if (Math.hypot(x - d.x, z - d.z) < (r + dr) * 0.96) return false;
    }
    return true;
  };

  // --- 2. HIGH-RES WEATHERED GROUND DECALS: Rain Puddles, Grime/Oil Stains & Packed-Earth Variation (STRICTLY NON-OVERLAPPING!) ---
  const planeGeo = new THREE.PlaneGeometry(1, 1);
  planeGeo.rotateX(-Math.PI / 2);

  const puddleMat = new THREE.MeshStandardMaterial({
    color: 0xdce8f4, map: makeGroundDecalTexture('puddle'), transparent: true, opacity: 0.86,
    roughness: 0.04, metalness: 0.46, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2.0, polygonOffsetUnits: -4,
    name: 'paris:puddle_decal',
  });
  const grimeMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, map: makeGroundDecalTexture('grime'), transparent: true, opacity: 0.36,
    roughness: 0.94, metalness: 0.0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2.0, polygonOffsetUnits: -3,
    name: 'paris:grime_decal',
  });
  const earthMat = new THREE.MeshStandardMaterial({
    color: 0xe6dcc8, map: makeGroundDecalTexture('earth'), transparent: true, opacity: 0.28,
    roughness: 0.96, metalness: 0.0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2.0, polygonOffsetUnits: -2,
    name: 'paris:earth_decal',
  });

  const dummy = new THREE.Object3D();
  const buildDecalInstanced = (mat, list, yLift, order = 3) => {
    if (!list.length) return;
    const im = new THREE.InstancedMesh(planeGeo, mat, list.length);
    im.receiveShadow = true;
    im.renderOrder = order;
    list.forEach((d, idx) => {
      dummy.position.set(d.x, yLift, d.z);
      dummy.rotation.set(0, d.rot, 0);
      dummy.scale.set(d.sx, 1, d.sz);
      dummy.updateMatrix();
      im.setMatrixAt(idx, dummy.matrix);
    });
    im.instanceMatrix.needsUpdate = true;
    g.add(im);
  };

  const puddles = [];
  const grimes = [];
  const earths = [];

  const heroPuddles = [
    [68, 170, 5.2, 3.4], [86, 179, 5.0, 3.2], [109, 194, 5.8, 3.6], [126, 206, 5.2, 3.4],
    [182, 124, 5.2, 3.2], [183, 146, 5.4, 3.4], [184, 162, 5.0, 3.2], [160, 142, 4.8, 3.0],
    [214, 88, 5.2, 3.2], [236, 86, 5.0, 3.2], [255, 86, 5.2, 3.2], [268, 88, 4.8, 3.0],
    [276, 127, 5.0, 3.2], [292, 130, 4.8, 3.0], [308, 134, 5.4, 3.4], [344, 146, 5.2, 3.2],
    [374, 138, 4.6, 2.8], [380, 162, 5.2, 3.2], [316, 110, 5.4, 3.4],
    [128, 56, 5.8, 3.4], [166, 66, 5.4, 3.4], [196, 74, 5.2, 3.2],
    [240, 92, 5.0, 3.2], [348, 104, 5.0, 3.0],
  ];
  for (const [x, z, sx, sz] of heroPuddles) {
    if (canPlaceDecal(puddles, x, z, sx, sz)) puddles.push({ x, z, sx, sz, rot: R() * Math.PI * 2 });
  }
  for (let i = 0; i < 110; i++) {
    const x = 12 + R() * 416, z = 12 + R() * 216;
    const sx = 2.8 + R() * 4.0, sz = 2.0 + R() * 3.0;
    if (canPlaceDecal(puddles, x, z, sx, sz)) puddles.push({ x, z, sx, sz, rot: R() * Math.PI * 2 });
  }

  // Exclude Champ de Mars center promenade & Eiffel Tower esplanade from muddy dark grime/earth decals!
  const inChampDeMars = (x, z) => (x > 58 && x < 152 && z > 158 && z < 228) || Math.hypot(x - 76, z - 174) < 19.0;
  // Worn earth / gravel wear trails strictly in Esplanade des Invalides side paths (NEVER dark mud blotches on Champ de Mars!)
  for (let i = 0; i < 32; i++) {
    const x = 158 + R() * 52, z = 114 + R() * 68;
    const sx = 5.5 + R() * 7.5, sz = 4.2 + R() * 5.8;
    if (!inChampDeMars(x, z) && canPlaceDecal(earths, x, z, sx, sz)) earths.push({ x, z, sx, sz, rot: R() * Math.PI * 2 });
  }

  // Wartime grime, oil stains & soot patches — strictly non-overlapping across dry cobbles & streets (clean Champ de Mars!)
  for (const [x, z, sx, sz] of [[254, 84, 6.8, 4.6], [264, 85, 5.6, 3.8], [269, 83, 4.8, 3.2], [282, 126, 5.6, 4.2], [288, 142, 6.4, 4.6], [376, 138, 6.0, 4.2]]) {
    if (canPlaceDecal(grimes, x, z, sx, sz)) grimes.push({ x, z, sx, sz, rot: R() * Math.PI });
  }
  for (let i = 0; i < 150; i++) {
    const x = 14 + R() * 412, z = 14 + R() * 212;
    const sx = 4.2 + R() * 6.8, sz = 3.2 + R() * 5.2;
    if (!inChampDeMars(x, z) && canPlaceDecal(grimes, x, z, sx, sz)) grimes.push({ x, z, sx, sz, rot: R() * Math.PI * 2 });
  }

  // Strictly separated Y-tiers: earths (0.044) < plazas (0.057) < grimes (0.062) < medallions (0.068) < puddles (0.070) < crossings (0.074) < lawns (0.088)!
  buildDecalInstanced(earthMat, earths, 0.044, 1);
  buildDecalInstanced(grimeMat, grimes, 0.062, 3);
  buildDecalInstanced(puddleMat, puddles, 0.070, 4);

  // --- 3. INSTANCED AUGUST 1944 STREET & BARRICADE DEBRIS (Loose Pavés, Timber Planks, Supply Crates & Leaflets!) ---
  const stoneDebrisGeo = new THREE.BoxGeometry(0.28, 0.14, 0.18);
  const stoneDebrisMat = parisMaterial('stone_dark');
  const plankGeo = new THREE.BoxGeometry(1.15, 0.08, 0.22);
  const plankMat = parisMaterial('wood_oak');
  const paperGeo = new THREE.PlaneGeometry(0.26, 0.19);
  paperGeo.rotateX(-Math.PI / 2);
  const paperMat = new THREE.MeshStandardMaterial({ color: 0xd8cdb4, roughness: 0.92, side: THREE.DoubleSide, name: 'paris:leaflets' });

  const debrisClusters = [
    [274, 125], [288, 105], [268, 92], [246, 86], [296, 134], [308, 148], [344, 160], [378, 162], [386, 138],
    [214, 84], [204, 72], [234, 82], [182, 118], [174, 148], [192, 156], [82, 180], [104, 192], [128, 206], [62, 168],
    [56, 52], [44, 48], [116, 54], [168, 66], [302, 102], [312, 110], [360, 120], [142, 148], [134, 162], [44, 156],
  ];
  const stones = [];
  const planks = [];
  const papers = [];
  for (const [cx, cz] of debrisClusters) {
    for (let k = 0; k < 14; k++) {
      const a = R() * Math.PI * 2, d = 0.4 + R() * 4.5;
      const sx = cx + Math.cos(a) * d, sz = cz + Math.sin(a) * d;
      if (!onDryLand(sx, sz)) continue;
      stones.push({ x: sx, z: sz, ry: R() * Math.PI, rx: (R() - 0.5) * 0.5, rz: (R() - 0.5) * 0.5, s: 0.65 + R() * 0.9 });
    }
    for (let k = 0; k < 3; k++) {
      const a = R() * Math.PI * 2, d = 0.8 + R() * 4.0;
      const px = cx + Math.cos(a) * d, pz = cz + Math.sin(a) * d;
      if (!onDryLand(px, pz)) continue;
      planks.push({ x: px, z: pz, ry: R() * Math.PI, rz: (R() - 0.5) * 0.14 });
    }
    for (let k = 0; k < 10; k++) {
      const a = R() * Math.PI * 2, d = 0.5 + R() * 6.0;
      const px = cx + Math.cos(a) * d, pz = cz + Math.sin(a) * d;
      if (!onDryLand(px, pz)) continue;
      papers.push({ x: px, z: pz, ry: R() * Math.PI * 2, s: 0.7 + R() * 0.7 });
    }
  }
  if (stones.length) {
    const imS = new THREE.InstancedMesh(stoneDebrisGeo, stoneDebrisMat, stones.length);
    imS.castShadow = true; imS.receiveShadow = true;
    stones.forEach((s, i) => {
      dummy.position.set(s.x, 0.06 * s.s, s.z);
      dummy.rotation.set(s.rx, s.ry, s.rz);
      dummy.scale.setScalar(s.s);
      dummy.updateMatrix();
      imS.setMatrixAt(i, dummy.matrix);
    });
    imS.instanceMatrix.needsUpdate = true;
    g.add(imS);
  }
  if (planks.length) {
    const imPl = new THREE.InstancedMesh(plankGeo, plankMat, planks.length);
    imPl.castShadow = true; imPl.receiveShadow = true;
    planks.forEach((p, i) => {
      dummy.position.set(p.x, 0.055, p.z);
      dummy.rotation.set(0, p.ry, p.rz);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      imPl.setMatrixAt(i, dummy.matrix);
    });
    imPl.instanceMatrix.needsUpdate = true;
    g.add(imPl);
  }
  if (papers.length) {
    const imP = new THREE.InstancedMesh(paperGeo, paperMat, papers.length);
    imP.receiveShadow = true;
    papers.forEach((p, i) => {
      dummy.position.set(p.x, 0.046 + (i % 3) * 0.002, p.z);
      dummy.rotation.set(0, p.ry, 0);
      dummy.scale.setScalar(p.s);
      dummy.updateMatrix();
      imP.setMatrixAt(i, dummy.matrix);
    });
    imP.instanceMatrix.needsUpdate = true;
    g.add(imP);
  }

  world.scene.add(g);
  world._m15GroundDressing = g;
}

// ================================================================== 1940s PARIS STREET DETAIL (Crossings, Markings, Lamps, Bollards, Drains & Manholes!)
/** Procedural 512×256 authentic 1940s Parisian "Passage Clouté" pedestrian crossing (ONLY twin rows of domed steel/brass studs — ZERO modern white stripes!). */
function makeParisCrossingTexture() {
  if (!HAS_DOM) return null;
  const W = 512, H = 256;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.clearRect(0, 0, W, H);
  // Real 1940s Paris "Passages Cloutés": ONLY two parallel rows of gleaming domed steel/brass road studs ("clous")
  // hammered directly into the granite cobbles — NO modern painted zebra stripes!
  for (const rowY of [48, H - 48]) {
    for (let x = 24; x < W - 20; x += 38) {
      g.fillStyle = 'rgba(18,16,14,0.52)';
      g.beginPath(); g.arc(x, rowY, 10.5, 0, Math.PI * 2); g.fill();
      const sg = g.createRadialGradient(x - 2, rowY - 2, 1, x, rowY, 8.5);
      sg.addColorStop(0, '#eee4c8');
      sg.addColorStop(0.55, '#b2aa96');
      sg.addColorStop(1, '#545048');
      g.fillStyle = sg;
      g.beginPath(); g.arc(x, rowY, 8.5, 0, Math.PI * 2); g.fill();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Procedural 256×256 faded 1940s white dashed asphalt centerline + subtle twin wheel-track grime wear. */
function makeRoadMarkingTexture() {
  if (!HAS_DOM) return null;
  const W = 256, H = 256;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.clearRect(0, 0, W, H);
  // Subtle darkened twin wheel-track wear lanes
  const wtL = g.createLinearGradient(0, 32, 0, 92);
  wtL.addColorStop(0, 'rgba(20,18,16,0)'); wtL.addColorStop(0.5, 'rgba(20,18,16,0.22)'); wtL.addColorStop(1, 'rgba(20,18,16,0)');
  g.fillStyle = wtL; g.fillRect(0, 32, W, 60);
  const wtR = g.createLinearGradient(0, 164, 0, 224);
  wtR.addColorStop(0, 'rgba(20,18,16,0)'); wtR.addColorStop(0.5, 'rgba(20,18,16,0.22)'); wtR.addColorStop(1, 'rgba(20,18,16,0)');
  g.fillStyle = wtR; g.fillRect(0, 164, W, 60);
  // Faded weathered white dashed centerline
  g.fillStyle = 'rgba(228,220,200,0.44)';
  g.fillRect(28, 121, 96, 14);
  g.fillRect(160, 121, 78, 14);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/**
 * Purely visual 1940s Paris street infrastructure & furniture across all boulevards, intersections & quays:
 *   1) Authentic Parisian "Passages Cloutés" pedestrian crossings at 30 major intersections & bridgeheads
 *   2) Faded 1940s road centerline markings & wheel-track wear strips along asphalt & cobble boulevards
 *   3) Instanced classic Parisian cast-iron street lamps ("Réverbères") lining all major boulevard sidewalks
 *   4) Instanced cast-iron curb bollards ("Bornes en Fonte") at corners, bridgeheads, Café de la Seine & Kommandantur
 *   5) Instanced slotted cast-iron gutter storm drain grates ("Bouches d'Égout") & round iron manhole covers
 */
function buildParisStreetDetail(world) {
  if (!HAS_DOM || !world?.scene) return;
  const g = new THREE.Group();
  g.name = 'm15:street_detail';
  const dummy = new THREE.Object3D();

  // --- 1. PARISIAN "PASSAGES CLOUTÉS" PEDESTRIAN CROSSINGS (at major boulevard intersections & bridgeheads) ---
  const crossGeo = new THREE.PlaneGeometry(1, 1);
  crossGeo.rotateX(-Math.PI / 2);
  const crossMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, map: makeParisCrossingTexture(), transparent: true, opacity: 0.92,
    roughness: 0.58, metalness: 0.25, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2.0, polygonOffsetUnits: -5,
    name: 'paris:crossing_cloute',
  });
  // [cx, cz, widthAcrossRoad, depthAlongRoad, rotY (0 = crossing runs along X across a N-S road)]
  const crossings = [
    // Place de l'Étoile radiating avenue mouths (strictly outside r=20.5 plaza curb -> ZERO overlap!)
    [72.5, 41.3, 10.2, 2.8, Math.atan2(20, 84) + Math.PI / 2],
    [64.5, 55.2, 7.2,  2.6, Math.atan2(44, 34) + Math.PI / 2],
    [45.8, 59.5, 7.6,  2.6, Math.atan2(70, -12) + Math.PI / 2],
    [27.2, 39.6, 8.0,  2.6, Math.atan2(8, -50) + Math.PI / 2],
    [27.2, 30.6, 10.2, 2.8, Math.atan2(-12, -50) + Math.PI / 2],
    [53.8, 12.8, 7.2,  2.6, Math.atan2(-36, 6) + Math.PI / 2],
    [73.2, 32.4, 7.4,  2.6, Math.atan2(-10, 66) + Math.PI / 2],
    // Champs-Élysées / Ave Montaigne / Place de la Concorde
    [144, 58.5, 10.2, 2.8, Math.atan2(20, 85) + Math.PI / 2],
    [198, 71.0, 10.2, 2.8, Math.atan2(20, 85) + Math.PI / 2],
    [136, 74.0, 5.8,  2.6, Math.atan2(-38, 38) + Math.PI / 2],
    // Rue de Rivoli (Concorde, Kommandantur, Louvre, Châtelet)
    [237, 74.2, 8.6, 2.8, Math.atan2(-4, 42) + Math.PI / 2],
    [286, 75.2, 8.6, 2.8, Math.atan2(8, 64) + Math.PI / 2],
    [346, 87.8, 8.6, 2.8, Math.atan2(22, 59) + Math.PI / 2],
    [402, 108.0, 8.6, 2.8, Math.atan2(18, 56) + Math.PI / 2],
    // Bridgehead crossings (Pont d'Iéna, Alma, Alexandre III, Concorde, Pont Royal)
    [66.2, 169.0, 7.8, 2.6, 0.59],
    [113.0, 100.0, 7.4, 2.6, -0.26],
    [179.4, 118.5, 8.4, 2.6, -0.06],
    [214.5, 87.2, 7.6, 2.6, -0.07],
    [280.4, 102.0, 7.0, 2.6, -0.22],
    [275.8, 126.5, 7.0, 2.6, -0.22],
    [285.5, 155.0, 6.8, 2.6, -0.06],
    // Left Bank: Blvd Saint-Germain, 7th Arr., Champ de Mars & Quartier Latin
    [232, 132, 7.2, 2.6, Math.atan2(16, 48) + Math.PI / 2],
    [275, 145.6, 7.2, 2.6, Math.atan2(16, 54) + Math.PI / 2],
    [312, 156.5, 7.2, 2.6, Math.atan2(14, 56) + Math.PI / 2],
    [356, 167.5, 7.2, 2.6, Math.atan2(14, 56) + Math.PI / 2],
    [396, 177.5, 7.2, 2.6, Math.atan2(8, 36) + Math.PI / 2],
    [126, 140, 5.4, 2.6, Math.atan2(4, 64) + Math.PI / 2],
    [118, 182, 5.6, 2.6, Math.atan2(40, 64) + Math.PI / 2],
    [162, 144, 5.4, 2.6, Math.atan2(60, 4) + Math.PI / 2],
    [205, 142, 5.4, 2.6, Math.atan2(62, 2) + Math.PI / 2],
  ];
  const imCross = new THREE.InstancedMesh(crossGeo, crossMat, crossings.length);
  imCross.receiveShadow = true;
  imCross.renderOrder = 4;
  crossings.forEach(([cx, cz, cw, cd, ry], i) => {
    dummy.position.set(cx, 0.080, cz);
    dummy.rotation.set(0, -ry, 0);
    dummy.scale.set(cw, 1, cd);
    dummy.updateMatrix();
    imCross.setMatrixAt(i, dummy.matrix);
  });
  imCross.instanceMatrix.needsUpdate = true;
  g.add(imCross);

  // --- 2. 1940–44 OCCUPIED PARIS: SUBTLE DUAL TIRE-TRACK WEAR ON WIDE MACADAM BOULEVARDS (ZERO modern painted white stripes!) ---
  {
    const c = document.createElement('canvas'); c.width = 256; c.height = 256;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 256, 256);
    for (const cy of [62, 102, 154, 194]) {
      const tr = ctx.createLinearGradient(0, cy - 22, 0, cy + 22);
      tr.addColorStop(0, 'rgba(18,16,14,0)');
      tr.addColorStop(0.5, 'rgba(18,16,14,0.24)');
      tr.addColorStop(1, 'rgba(18,16,14,0)');
      ctx.fillStyle = tr; ctx.fillRect(0, cy - 22, 256, 44);
    }
    const wtTex = new THREE.CanvasTexture(c);
    wtTex.colorSpace = THREE.SRGBColorSpace;
    wtTex.wrapS = THREE.RepeatWrapping; wtTex.anisotropy = 8;
    const wtMat = new THREE.MeshStandardMaterial({
      color: 0xffffff, map: wtTex, transparent: true, opacity: 0.72, roughness: 0.92, metalness: 0.0,
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2.0, polygonOffsetUnits: -3,
      name: 'paris:macadam_wheel_tracks',
    });
    for (const [x0, z0, x1, z1, rw] of [
      [234, 74.6, 261, 72.0, 7.6], [261, 72.0, 325, 80.0, 7.6], [325, 80.0, 384, 102.0, 7.6], [384, 102.0, 438, 119.5, 7.6],
      [74, 32.4, 116, 26.0, 6.4], [116, 26.0, 220, 36.0, 6.4], [220, 36.0, 336, 62.0, 6.4], [336, 62.0, 438, 87.5, 6.4],
    ]) {
      const L = Math.hypot(x1 - x0, z1 - z0);
      const trk = new THREE.Mesh(new THREE.PlaneGeometry(L, rw), wtMat);
      trk.rotation.x = -Math.PI / 2;
      trk.rotation.z = -Math.atan2(z1 - z0, x1 - x0);
      trk.position.set(0.5 * (x0 + x1), 0.062, 0.5 * (z0 + z1));
      trk.receiveShadow = true;
      trk.renderOrder = 3;
      g.add(trk);
    }
  }

  // --- 3. INSTANCED PARISIAN STREET FURNITURE ALONG ALL MAJOR BOULEVARD SIDEWALKS (Lamps, Bollards, Gutter Drains & Manholes!) ---
  const lampPts = [];
  const bollardPts = [];
  const drainPts = [];
  const manholePts = [];

  const streetLines = [
    // [points, halfCarriageway, sidewalkOff, lampStep, drainStep, hasBollards]
    [[[0, 24], [32, 31.6]], 5.5, 6.2, 16, 14, true],
    [[[70, 40.8], [205, 72.8]], 5.5, 6.3, 17, 15, true],
    [[[234, 74.5], [258, 72.3], [325, 80], [384, 102], [436, 118.8]], 4.6, 5.3, 18, 15, true],
    [[[68, 33.2], [116, 26], [220, 36], [336, 62], [436, 87]], 3.9, 4.6, 20, 17, false],
    [[[46, 58], [38, 106], [33, 138]], 4.0, 4.7, 18, 15, true],
    [[[64, 54], [84, 80], [103, 102]], 3.75, 4.45, 18, 15, true],
    [[[88, 163], [146, 199]], 3.0, 3.65, 16, 14, true],
    [[[62, 188], [122, 226]], 3.0, 3.65, 16, 14, true],
    [[[160, 118], [164, 172]], 2.9, 3.55, 18, 15, false],
    [[[204, 114], [206, 170]], 2.9, 3.55, 18, 15, false],
    [[[102, 138.2], [158, 141.8]], 2.9, 3.55, 16, 14, true],
    [[[214, 126], [256, 140], [310, 156], [366, 170], [402, 178], [436, 189]], 3.75, 4.45, 17, 14, true],
    [[[293, 234], [286, 160], [282.5, 130]], 3.5, 4.2, 17, 14, true],
  ];

  // Clear hero plazas / bridge decks / Kommandantur / Café de la Seine active combat tiles so furniture NEVER obstructs play!
  const clearForProp = (x, z) => {
    if (x < 6 || x > 434 || z < 6 || z > 234) return false;
    if (Math.hypot(x - 50, z - 36) < 22) return false;
    if (Math.hypot(x - 218.5, z - 70.5) < 11.5) return false;
    if (x > 246 && x < 276 && z > 66 && z < 96) return false;   // Kommandantur courtyard & front
    if (x > 274 && x < 308 && z > 124 && z < 153) return false; // Café de la Seine & uniform courtyard
    if (x > 218 && x < 235 && z > 88 && z < 114) return false;  // Marine dive / boat dock
    return true;
  };

  for (const [pts, hw, swOff, lStep, dStep, hasBol] of streetLines) {
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, z0] = pts[i], [x1, z1] = pts[i + 1];
      const dx = x1 - x0, dz = z1 - z0;
      const L = Math.hypot(dx, dz);
      if (L < 6) continue;
      const ux = dx / L, uz = dz / L;
      const nx = -uz, nz = ux;
      const ang = -Math.atan2(dz, dx);

      // Street lamps along both sidewalk curbs (staggered slightly left/right!)
      for (let d = 5; d < L - 4; d += lStep) {
        for (const [sgn, shift] of [[-1, 0], [1, lStep * 0.5]]) {
          const dd = d + shift;
          if (dd >= L - 3) continue;
          const lx = x0 + ux * dd + nx * sgn * swOff;
          const lz = z0 + uz * dd + nz * sgn * swOff;
          if (clearForProp(lx, lz)) lampPts.push({ x: lx, z: lz, ang });
        }
      }
      // Slotted gutter storm drains directly inside the curb gutter on both sides
      for (let d = 4; d < L - 4; d += dStep) {
        for (const sgn of [-1, 1]) {
          const rx = x0 + ux * d + nx * sgn * (hw - 0.18);
          const rz = z0 + uz * d + nz * sgn * (hw - 0.18);
          if (clearForProp(rx, rz)) drainPts.push({ x: rx, z: rz, ang });
        }
      }
      // Round cast-iron Paris sewer manhole covers along road centerlines
      for (let d = 9; d < L - 5; d += 22) {
        const mx = x0 + ux * d + nx * 0.55;
        const mz = z0 + uz * d + nz * 0.55;
        if (mx > 6 && mx < 434 && mz > 6 && mz < 234) manholePts.push({ x: mx, z: mz });
      }
      // Cast-iron curb bollards guarding intersection ends
      if (hasBol) {
        for (const d of [2.5, 4.2, L - 4.2, L - 2.5]) {
          if (d < 1 || d > L - 1) continue;
          for (const sgn of [-1, 1]) {
            const bx = x0 + ux * d + nx * sgn * (hw + 0.32);
            const bz = z0 + uz * d + nz * sgn * (hw + 0.32);
            if (clearForProp(bx, bz)) bollardPts.push({ x: bx, z: bz });
          }
        }
      }
    }
  }
  // Extra bollards framing Café de la Seine corner & Pont Royal pedestrian approaches (purely cosmetic, strictly on curb edges)
  for (const [bx, bz] of [
    [275.8, 129.6], [275.8, 132.2], [275.8, 138.8], [275.8, 141.4],
    [289.2, 128.8], [292.6, 129.4], [275.6, 102.4], [287.2, 104.2],
    [248.2, 91.0],  [254.0, 91.6],  [269.0, 92.2],  [274.2, 92.4],
    [211.0, 84.5],  [217.5, 85.2],  [174.5, 111.5], [184.0, 112.0],
  ]) bollardPts.push({ x: bx, z: bz });

  const greenIronMat = parisMaterial('paris_green');
  const darkIronMat = parisMaterial('iron_wrought');
  // Authentic Parisian hexagonal cast-iron & frosted antique parchment street-lantern glass (slender vertical iron glazing ribs + subtle warm glow!)
  const lampGlassTex = (() => {
    const w = 256, h = 256;
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d');
    const gr = ctx.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0.0, '#b9ae94');
    gr.addColorStop(0.45, '#d5cba8');
    gr.addColorStop(1.0, '#aba187');
    ctx.fillStyle = gr; ctx.fillRect(0, 0, w, h);
    // Subtle warm central frosted-glass illumination inside each hexagonal pane
    for (let p = 0; p < 6; p++) {
      const cx = (p + 0.5) * (w / 6);
      const rg = ctx.createRadialGradient(cx, h * 0.48, 2, cx, h * 0.48, w / 9);
      rg.addColorStop(0, 'rgba(248,236,196,0.55)');
      rg.addColorStop(1, 'rgba(190,178,150,0.0)');
      ctx.fillStyle = rg; ctx.fillRect(p * (w / 6), 0, w / 6, h);
    }
    // 6 bold dark Paris-green / wrought-iron vertical corner mullions + top/bottom cast-iron collar rings
    ctx.fillStyle = '#18281e';
    ctx.fillRect(0, 0, w, 20);
    ctx.fillRect(0, h - 22, w, 22);
    for (let p = 0; p < 6; p++) {
      const mx = Math.round(p * (w / 6));
      ctx.fillRect(mx - 7, 0, 14, h);
    }
    ctx.fillRect(w - 7, 0, 7, h);
    // Crisp upper cross-astragal bar
    ctx.fillRect(0, Math.round(h * 0.26), w, 8);
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  })();
  const lampGlassMat = new THREE.MeshStandardMaterial({
    color: 0xe6dec6, map: lampGlassTex, emissive: 0x2e2614, emissiveIntensity: 0.06, roughness: 0.48, metalness: 0.16, name: 'paris:lamp_glass',
  });

  // Render instanced classic Parisian Réverbères (base + fluted column + slender iron-ribbed glass lantern + cap)
  if (lampPts.length) {
    const baseG = new THREE.CylinderGeometry(0.11, 0.17, 0.75, 8);
    const poleG = new THREE.CylinderGeometry(0.052, 0.078, 3.1, 8);
    const lanternG = new THREE.CylinderGeometry(0.125, 0.088, 0.42, 6, 1, true);
    const capG = new THREE.ConeGeometry(0.165, 0.22, 6);
    const imB = new THREE.InstancedMesh(baseG, greenIronMat, lampPts.length);
    const imP = new THREE.InstancedMesh(poleG, greenIronMat, lampPts.length);
    const imL = new THREE.InstancedMesh(lanternG, lampGlassMat, lampPts.length);
    const imC = new THREE.InstancedMesh(capG, greenIronMat, lampPts.length);
    imB.castShadow = imP.castShadow = true;
    lampPts.forEach((p, i) => {
      dummy.rotation.set(0, p.ang, 0); dummy.scale.set(1, 1, 1);
      dummy.position.set(p.x, 0.44, p.z); dummy.updateMatrix(); imB.setMatrixAt(i, dummy.matrix);
      dummy.position.set(p.x, 2.30, p.z); dummy.updateMatrix(); imP.setMatrixAt(i, dummy.matrix);
      dummy.position.set(p.x, 4.02, p.z); dummy.updateMatrix(); imL.setMatrixAt(i, dummy.matrix);
      dummy.position.set(p.x, 4.33, p.z); dummy.updateMatrix(); imC.setMatrixAt(i, dummy.matrix);
    });
    for (const im of [imB, imP, imL, imC]) { im.instanceMatrix.needsUpdate = true; g.add(im); }
  }

  // Render instanced Parisian Cast-Iron Curb Bollards ("Bornes en Fonte")
  if (bollardPts.length) {
    const bolG = new THREE.CylinderGeometry(0.068, 0.092, 0.78, 8);
    const capG = new THREE.SphereGeometry(0.082, 8, 6);
    const imBol = new THREE.InstancedMesh(bolG, darkIronMat, bollardPts.length);
    const imCap = new THREE.InstancedMesh(capG, darkIronMat, bollardPts.length);
    imBol.castShadow = true;
    bollardPts.forEach((p, i) => {
      dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1);
      dummy.position.set(p.x, 0.48, p.z); dummy.updateMatrix(); imBol.setMatrixAt(i, dummy.matrix);
      dummy.position.set(p.x, 0.88, p.z); dummy.updateMatrix(); imCap.setMatrixAt(i, dummy.matrix);
    });
    imBol.instanceMatrix.needsUpdate = true; imCap.instanceMatrix.needsUpdate = true;
    g.add(imBol); g.add(imCap);
  }

  // Render instanced Slotted Gutter Storm Drain Grates ("Bouches d'Égout")
  if (drainPts.length) {
    // (z-fighting fix 12-05: 2 × ZF_STEP narrower: a grate's side lay in the plane of the kerb face it abuts)
    const drG = new THREE.BoxGeometry(0.76, 0.035, 0.36 - 2 * ZF_STEP);
    const imDr = new THREE.InstancedMesh(drG, darkIronMat, drainPts.length);
    imDr.receiveShadow = true;
    drainPts.forEach((p, i) => {
      dummy.position.set(p.x, 0.052, p.z);
      dummy.rotation.set(0, p.ang, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      imDr.setMatrixAt(i, dummy.matrix);
    });
    imDr.instanceMatrix.needsUpdate = true;
    g.add(imDr);
  }

  // Render instanced Round Cast-Iron Sewer Manhole Covers ("Plaques d'Égout de Paris")
  if (manholePts.length) {
    const mhG = new THREE.CylinderGeometry(0.42, 0.44, 0.032, 12);
    const imMh = new THREE.InstancedMesh(mhG, darkIronMat, manholePts.length);
    imMh.receiveShadow = true;
    manholePts.forEach((p, i) => {
      dummy.position.set(p.x, 0.052, p.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      imMh.setMatrixAt(i, dummy.matrix);
    });
    imMh.instanceMatrix.needsUpdate = true;
    g.add(imMh);
  }

  world.scene.add(g);
  world._m15StreetDetail = g;
}

// ================================================================== 1940 PARIS LIVING CITY (Seine Quays & Barges, Vehicles, Plane Trees, Benches, Kiosks, Plazas, Cafés, Markets, Checkpoints!)
/**
 * Populates the entire 440 × 240 m Paris map with rich 1940 occupation city life (100% cosmetic — zero nav/solution impact):
 *   1) Continuous 3D dressed-stone Seine riverbank embankment walls (murs de quai), coping, parapets & 8 moored barges + 6 skiffs
 *   2) 24 real 3D WWII military & French civilian vehicles (Opel Blitz, Horch 901, Kübelwagen, Citroën Traction Avant, R75, Sd.Kfz. 251)
 *      + 6 wooden horse-drawn supply carts + 36 French bicycles
 *   3) ~185 Parisian plane trees (Platanes) in cast-iron tree grates (ZERO grass!) lining all boulevards, Champ de Mars & Invalides
 *   4) ~110 green-slat Davioud benches, 8 octagonal newspaper kiosks, 10 Morris columns, 7 Wallace fountains
 *   5) 8 monumental Place de la Concorde French-city statues + octagonal balustrade + Rostral columns,
 *      Charlemagne monument & Point Zéro medallion on Parvis Notre-Dame
 *   6) 8 bustling café terraces (tables & chairs), 12 striped-canopy market stalls & 7 German sandbag/barrier checkpoints!
 */
async function buildParisLivingCity(world) {
  if (!HAS_DOM || !world?.scene) return;
  const g = new THREE.Group();
  g.name = 'm15:living_city';
  const R = makeRng(19440825);
  const dummy = new THREE.Object3D();

  const stoneWallMat = parisMaterial('stone_limestone');
  const stoneAgedMat = parisMaterial('stone_aged');
  const stoneCurbMat = parisMaterial('stone_curb');
  const darkIronMat  = parisMaterial('iron_wrought');
  const greenIronMat = parisMaterial('paris_green');
  const woodOakMat   = parisMaterial('wood_oak');
  const goldMat      = parisMaterial('dome_gold');
  const sandbagMat   = parisMaterial('plaster_ochre');
  const awningRed    = parisMaterial('awning_red_stripe');
  const awningGreen  = parisMaterial('awning_green_stripe');
  const awningBlue   = parisMaterial('awning_blue_stripe');
  const marbleMat    = new THREE.MeshStandardMaterial({ color: 0xe6dfd0, roughness: 0.35, metalness: 0.04, name: 'paris:cafe_marble' });
  const redStripeMat = new THREE.MeshStandardMaterial({ color: 0xb02824, roughness: 0.65, name: 'paris:barrier_red' });
  const whiteMat     = new THREE.MeshStandardMaterial({ color: 0xe8e2d2, roughness: 0.72, name: 'paris:barrier_white' });

  // --- 1. CONTINUOUS 3D STONE SEINE QUAY EMBANKMENT WALLS (Murs de Quai), COPING & LOW PARAPETS ---
  // Clean parapet openings directly at ALL 16 EXACT BRIDGEHEAD LANDINGS (both ends of all 8 bridges!) + 3 Marine water-steps!
  const quayGapCenters = [
    // Pont d'Iéna (RB & LB)
    [51.4, 157.8, 5.2], [66.2, 169.4, 5.2],
    // Pont de l'Alma (RB & LB)
    [113.5, 102.7, 5.2], [118.5, 121.5, 5.2],
    // Pont Alexandre III (RB & LB)
    [176.8, 92.0, 5.4], [178.0, 110.0, 5.4],
    // Pont de la Concorde (RB & LB)
    [214.4, 89.1, 5.2], [213.2, 107.5, 5.2],
    // Pont Royal (RB & LB)
    [281.0, 105.5, 5.2], [277.0, 122.4, 5.2],
    // Pont Neuf (RB & LB)
    [355.8, 116.0, 5.2], [351.2, 138.0, 5.2],
    // Pont au Change (RB & Île de la Cité North)
    [395.1, 111.9, 4.2], [392.1, 123.3, 4.2],
    // Pont au Double (Île de la Cité South & LB)
    [394.7, 152.0, 4.2], [391.3, 164.0, 4.2],
    // 3 Marine shallow water-step openings!
    [222.0, 106.5, 5.8], [226.0, 92.2, 6.2], [356.0, 128.0, 4.5],
  ];
  const nearQuayGap = (x, z) => quayGapCenters.some(([gx, gz, gr]) => Math.hypot(x - gx, z - gz) < gr);

  const wetStoneMat = parisMaterial('stone_dark');
  const quayGraniteMat = parisMaterial('quay_granite');
  const addEmbankmentChain = (pts, withParapet = true, waterSide = 0) => {
    // the chain's blocks in order (z-fighting fix 12-05): each block's parts end where the next block's begin — the
    // step boundary on a straight run, the bisector of the turn at a polyline vertex (cutBlockGeometry; a part whose
    // neighbour has no such part, at a parapet opening or a chain end, keeps its old length)
    const segs = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, z0] = pts[i], [x1, z1] = pts[i + 1];
      const dx = x1 - x0, dz = z1 - z0;
      const L = Math.hypot(dx, dz);
      segs.push(L < 1.5 ? null : { x0, z0, dx, dz, L, ex: dx / L, ez: dz / L, steps: Math.max(1, Math.ceil(L / 2.2)) });
    }
    const blocks = [];
    segs.forEach((sg, i) => {
      if (!sg) return;
      for (let s = 0; s < sg.steps; s++) {
        const t = (s + 0.5) / sg.steps;
        const mx = sg.x0 + sg.dx * t, mz = sg.z0 + sg.dz * t;
        const isGap = nearQuayGap(mx, mz);
        blocks.push({ i, s, sg, mx, mz, foot: !isGap && waterSide !== 0, par: withParapet && !isGap });
      }
    });
    /** The joint between blocks k and k + 1: a point and the plane's unit normal (along the chain), or null. */
    const jointAfter = (k) => {
      const a = blocks[k], b = blocks[k + 1];
      if (!a || !b) return null;
      if (b.i === a.i) {
        const t = (a.s + 1) / a.sg.steps;
        return { x: a.sg.x0 + a.sg.dx * t, z: a.sg.z0 + a.sg.dz * t, nx: a.sg.ex, nz: a.sg.ez };
      }
      if (b.i !== a.i + 1) return null;
      const bx = a.sg.ex + b.sg.ex, bz = a.sg.ez + b.sg.ez, bl = Math.hypot(bx, bz);
      if (bl < 0.5) return null;   // (a hairpin: left as it was)
      return { x: pts[b.i][0], z: pts[b.i][1], nx: bx / bl, nz: bz / bl };
    };
    /** That joint as a cut {a, b} in the frame of a part centred at (cx, cz) along (ex, ez): x = a + b·z. */
    const cutIn = (j, cx, cz, ex, ez) => {
      if (!j) return null;
      const en = ex * j.nx + ez * j.nz;
      if (en < 0.3) return null;
      return { a: ((j.x - cx) * j.nx + (j.z - cz) * j.nz) / en, b: -(-ez * j.nx + ex * j.nz) / en };
    };
    blocks.forEach((bk, k) => {
      const { sg, mx, mz } = bk;
      const segL = sg.L / sg.steps;
      const ang = -Math.atan2(sg.dz, sg.dx);
      // Outward normal pointing strictly toward the Seine water channel (left-hand normal of (dx,dz) is (-dz/L, dx/L))
      const wnx = -sg.ez * waterSide, wnz = sg.ex * waterSide;
      const jm = jointAfter(k - 1), jp = jointAfter(k);
      const prev = blocks[k - 1], next = blocks[k + 1];
      /** A part of this block: its old length, its centre offset towards the water; cut where the neighbour has one too. */
      const partGeo = (len, h, d, off, has) => {
        const cx = mx + wnx * off, cz = mz + wnz * off;
        return cutBlockGeometry(len, h, d,
          prev && has(prev) ? cutIn(jm, cx, cz, sg.ex, sg.ez) : null,
          next && has(next) ? cutIn(jp, cx, cz, sg.ex, sg.ez) : null);
      };
      // Thick solid cool-grey Parisian granite embankment wall dropping straight into deep Seine water (-2.2 .. +0.26 m) — ZERO sandy tan bank!
      const wall = new THREE.Mesh(partGeo(segL + 0.25, 2.46, 2.50, 0.72, () => true), quayGraniteMat);
      wall.position.set(mx + wnx * 0.72, -0.97, mz + wnz * 0.72);
      wall.rotation.y = ang;
      wall.castShadow = true; wall.receiveShadow = true;
      g.add(wall);
      // Submerged cool-grey granite riverside footing sitting cleanly UNDERWATER (top y=-0.34 m -> ZERO stark dark stripe at the waterline!)
      if (bk.foot) {
        const foot = new THREE.Mesh(partGeo(segL + 0.35, 1.90, 2.60, 1.95, (b) => b.foot), quayGraniteMat);
        foot.position.set(mx + wnx * 1.95, -1.29, mz + wnz * 1.95);
        foot.rotation.y = ang;
        foot.receiveShadow = true;
        g.add(foot);
      }
      // Cool weathered grey granite overhanging quay coping stone (+0.24 .. +0.34 m) covering dry-side curb joint seamlessly
      const cope = new THREE.Mesh(partGeo(segL + 0.22, 0.12, 1.75, 0.12, () => true), quayGraniteMat);
      cope.position.set(mx + wnx * 0.12, 0.29, mz + wnz * 0.12);
      cope.rotation.y = ang;
      cope.receiveShadow = true;
      g.add(cope);
      // Low Parisian cool-grey granite quay parapet (+0.34 .. +0.92 m) stopping CRISP & FLUSH at all 16 bridgeheads & 3 water-steps!
      if (bk.par) {
        const par = new THREE.Mesh(partGeo(segL + 0.08, 0.56, 0.48, 0, (b) => b.par), quayGraniteMat);
        par.position.set(mx, 0.63, mz);
        par.rotation.y = ang;
        par.castShadow = true; par.receiveShadow = true;
        g.add(par);
      }
    });
  };
  // (load slicing, fix round 2: the quay blocks — cut at their joints, a little dearer than plain boxes — in a task of
  // their own, neither the Paris art build's nor the trees' and cars')
  await new Promise((res) => setTimeout(res, 0));
  // Right Bank Seine embankment wall (water is to the SOUTH / +Z -> waterSide = +1 for E-going polyline!)
  addEmbankmentChain([
    [0, 223], [14, 209], [34, 183], [54, 154], [78, 119], [105, 105], [142, 95],
    [177, 92], [214, 89], [252, 98], [282, 106], [312, 112], [352, 117], [384, 109], [418, 118], [440, 126], [478, 138],
  ], true, 1);
  // Left Bank Seine embankment wall (water is to the NORTH / -Z -> waterSide = -1 for E-going polyline; aligned cleanly to TERRAIN [66,169] at Pont d'Iéna!)
  addEmbankmentChain([
    [26, 240], [47, 205], [66.2, 169.5], [91, 138], [113, 123], [146, 114], [178, 110],
    [213, 107.5], [250, 115], [280, 123], [310, 128], [350, 137], [372, 155], [402, 169], [440, 181], [478, 193],
  ], true, -1);
  // Île de la Cité island embankment walls (Grand Bras north -> waterSide = -1; Petit Bras south -> waterSide = +1; extended past x=440 so NO tan sand edge!)
  addEmbankmentChain([[358, 128], [384, 121], [416, 130], [440, 138], [478, 150]], true, -1);
  addEmbankmentChain([[360, 133], [376, 144], [404, 156], [440, 168], [478, 180]], true, 1);
  await new Promise((res) => setTimeout(res, 0));   // (the quay blocks a task of their own: the trees and cars follow)

  // --- 2. PARISIAN PLANE TREES ("PLATANES") IN CAST-IRON SIDEWALK TREE-GRATES (ZERO GRASS!) ---
  const treePts = [];
  const treeClear = (x, z) => {
    if (x < 6 || x > 434 || z < 6 || z > 234) return false;
    if (Math.hypot(x - 50, z - 36) < 23) return false;
    if (Math.hypot(x - 76, z - 174) < 16.5) return false;
    if (Math.hypot(x - 141, z - 214) < 15.5) return false;
    if (Math.hypot(x - 188, z - 182) < 18.0) return false;
    if (Math.hypot(x - 218.5, z - 70.5) < 12.2) return false;
    if (x > 244 && x < 280 && z > 66 && z < 98) return false;    // Kommandantur & approach
    if (x > 272 && x < 310 && z > 122 && z < 154) return false;  // Café de la Seine & uniform alley
    if (x > 214 && x < 238 && z > 86 && z < 115) return false;   // Marine dive & Concorde boat dock
    if (x > 304 && x < 348 && z > 86 && z < 114) return false;   // Louvre
    if (x > 350 && x < 436 && z > 118 && z < 166) return false;  // Île de la Cité & Kremer sniper sightline!
    return true;
  };
  const addTreeLine = (x0, z0, x1, z1, step) => {
    const dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz);
    const n = Math.max(1, Math.floor(L / step));
    for (let i = 0; i <= n; i++) {
      const t = i / Math.max(1, n);
      const tx = x0 + dx * t, tz = z0 + dz * t;
      if (treeClear(tx, tz)) treePts.push({ x: tx, z: tz, s: 0.86 + R() * 0.30, ry: R() * Math.PI * 2 });
    }
  };
  // Champs-Élysées iconic double-flank plane-tree promenade!
  addTreeLine(76, 34.5, 198, 61.5, 11.5);
  addTreeLine(73, 49.0, 198, 79.0, 11.5);
  // Ave Foch, Ave Kléber, Ave Marceau, Ave Friedland
  addTreeLine(26, 33.5, 6, 36.8, 10.0);
  addTreeLine(26, 46.5, 6, 49.8, 10.0);
  addTreeLine(32.5, 64, 27.0, 126, 13.0);
  addTreeLine(72, 56, 98, 92, 13.0);
  addTreeLine(120, 21, 218, 30.5, 16.0);
  // Rue de Rivoli south flank (Tuileries / Louvre promenade)
  addTreeLine(285, 81.5, 312, 85.0, 11.0);
  addTreeLine(348, 94.5, 384, 108.0, 12.0);
  // Right Bank & Left Bank Seine Quay Plane-Tree Boulevards (avoiding all 16 bridgeheads & sightlines!)
  addTreeLine(126, 91, 168, 86, 13.0);
  addTreeLine(186, 84, 206, 82, 10.0);
  addTreeLine(128, 122, 168, 115, 12.5);
  addTreeLine(240, 119, 266, 125, 12.0);
  addTreeLine(312, 134, 342, 141, 11.0);
  // Blvd Saint-Germain Left Bank trees
  addTreeLine(218, 121, 266, 137, 13.0);
  addTreeLine(316, 152, 368, 165, 13.0);
  // CHAMP DE MARS: Formal Parisian double allées of plane trees flanking the gravel promenade!
  const cdmAng = Math.atan2(214 - 174, 141 - 76);
  const ccC = Math.cos(cdmAng), ccS = Math.sin(cdmAng);
  for (const lat of [-11.5, -4.5, 4.5, 11.5]) {
    const sx = 76 + 15 * ccC - lat * ccS, sz = 174 + 15 * ccS + lat * ccC;
    const ex = 76 + 57 * ccC - lat * ccS, ez = 174 + 57 * ccS + lat * ccC;
    addTreeLine(sx, sz, ex, ez, 10.5);
  }
  // ESPLANADE DES INVALIDES: Formal double allées of plane trees framing the promenade to the Golden Dome!
  for (const ix of [162.5, 174.5, 190.5, 202.5]) {
    addTreeLine(ix, 118, ix + 2.5, 166, 10.5);
  }
  // Square du Gros-Caillou, Square Jean-XXIII & Notre-Dame SE Cathedral Promenade, Square du Bac, Marais/Rivoli East & Grenelle SW Quays!
  for (const [tx, tz] of [
    [131, 124], [141, 123], [151, 124.5], [131, 132], [151, 132.5],
    // Round 25 — Thinned Square Jean-XXIII garden framing (removed 6 excess trees crowding Notre-Dame's west front, flying buttresses & apse;
    // kept ONLY 3 well-spaced asymmetric garden trees framing the far eastern quay tip so the cathedral reads monumentally in 13, 14 & overview!)
    [423.0, 159.5], [435.5, 160.0], [437.5, 149.5],
    // Left Bank Square du Bac & Grenelle SW Quai Branly / Ave de Suffren promenade + Right Bank Passy SW quay (strictly dry land, clear of roads & Trocadéro!)
    [273.5, 166.5], [277.5, 183.0], [292.0, 174.0],
    [64.5, 185.0], [51.5, 203.0], [44.0, 216.5], [64.0, 194.0], [56.0, 207.0],
    [20.0, 182.0], [10.0, 196.0],
    // Marais / Rue de Rivoli & Ave Friedland East boulevard trees (strictly on sidewalks, clear of carriageways!)
    [350.5, 78.0], [372.0, 78.5], [392.0, 84.0], [414.0, 76.5], [396.5, 113.0], [416.5, 118.5],
    // Round 14 trees furnishing Conciergerie Square (12), Quai du Louvre (10), Eiffel approaches & Concorde flanks!
    [362.0, 130.5], [373.5, 135.5], [312.0, 108.0], [328.0, 110.0], [344.0, 112.0],
    [94.5, 151.0], [75.5, 193.5], [186.5, 72.5], [204.0, 62.0],
    // Round 17–18 trees furnishing Place Vauban / Invalides Dome South (tile 31), west Esplanade (tile 22) & Marais top-left/top-center (shot 15)!
    [154.0, 208.0], [164.0, 218.0], [172.5, 203.5], [185.0, 203.5], [152.0, 149.0],
    [165.0, 234.5], [186.5, 234.0], [195.0, 236.0],
    [358.0,  57.5], [365.5,  64.0], [389.5,  68.5], [399.2,  69.2],
  ]) {
    treePts.push({ x: tx, z: tz, s: 0.78 + R() * 0.44, ry: R() * Math.PI * 2 });
  }

  if (treePts.length) {
    // --- EXACT ANALYTIC TREE-VS-BUILDING & ROAD CLEARANCE GUARD (ZERO trunk or canopy clips ANY building or paved road!) ---
    const bldgPolys = [...PARIS_ILOT_POLYS];
    const heroGlbDims = {
      arc_de_triomphe:  [20.9, 11.3],
      trocadero_palace: [57.3, 14.2],
      ecole_militaire:  [31.1, 13.5],
      invalides_dome:   [28.0, 25.6],
      kommandantur:     [23.3, 12.2],
      louvre_palace:    [41.7, 18.6],
      conciergerie:     [20.2,  8.2],
      notre_dame:       [17.0, 37.6],
      cafe_seine:       [16.8, 13.4],
    };
    if (world.structures) {
      for (const rec of world.structures.values()) {
        const d = rec?.def;
        if (!d || d.type === 'bridge' || d.type === 'prop' || d.type === 'wall' || d.type === 'crates') continue;
        if (!Number.isFinite(d.x) || !Number.isFinite(d.z) || !Number.isFinite(d.w) || !Number.isFinite(d.d)) continue;
        const rot = d.rot || 0, c = Math.cos(rot), s = Math.sin(rot);
        const dims = heroGlbDims[d.id];
        // Add +0.65m margin for projecting roof eaves, balconies & cornices
        const hw = (dims ? dims[0] : d.w) * 0.5 + 0.65, hd = (dims ? dims[1] : d.d) * 0.5 + 0.65;
        bldgPolys.push([
          [d.x + (-hw) * c - (-hd) * s, d.z + (-hw) * s + (-hd) * c],
          [d.x + ( hw) * c - (-hd) * s, d.z + ( hw) * s + (-hd) * c],
          [d.x + ( hw) * c - ( hd) * s, d.z + ( hw) * s + ( hd) * c],
          [d.x + (-hw) * c - ( hd) * s, d.z + (-hw) * s + ( hd) * c],
        ]);
      }
    }
    // Paved road segments & formal park fountain/flowerbed centers (skip trees inside carriageways, fountains, or Champ de Mars flowerbeds!)
    const pavedRoads = (world.mission?.roads || []).filter((r) => r.surface !== 'gravel' && r.points?.length >= 2);
    const inPavedRoad = (px, pz) => {
      for (const r of pavedRoads) {
        const hw = (r.width || 6) * 0.5 - 0.15;
        for (let i = 0; i < r.points.length - 1; i++) {
          const [ax, az] = r.points[i], [bx, bz] = r.points[i + 1];
          const ex = bx - ax, ez = bz - az, l2 = ex * ex + ez * ez;
          const t = l2 < 1e-9 ? 0 : Math.max(0, Math.min(1, ((px - ax) * ex + (pz - az) * ez) / l2));
          if (Math.hypot(px - (ax + t * ex), pz - (az + t * ez)) < hw) return true;
        }
      }
      return false;
    };
    const fountainBasins = world._m15FountainBasins || [];
    const cdmFlowerCenters = [
      [76 + 22.5 * ccC - 7.1 * ccS, 174 + 22.5 * ccS + 7.1 * ccC, 4.4],
      [76 + 43.2 * ccC - 6.5 * ccS, 174 + 43.2 * ccS + 6.5 * ccC, 4.2],
      [76 + 39.1 * ccC - 8.4 * ccS, 174 + 39.1 * ccS + 8.4 * ccC, 5.2],
      [76 + 57.8 * ccC - 6.5 * ccS, 174 + 57.8 * ccS + 6.5 * ccC, 4.4],
    ];
    const inFountainOrBed = (px, pz) => {
      for (const fb of fountainBasins) {
        if (Math.hypot(px - fb.x, pz - fb.z) < (fb.r || 2.5) + 1.9) return true;
      }
      for (const [fx, fz, fr] of cdmFlowerCenters) {
        if (Math.hypot(px - fx, pz - fz) < fr) return true;
      }
      return false;
    };
    const ptInPoly2D = (px, pz, poly) => {
      let inside = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [xi, zi] = poly[i], [xj, zj] = poly[j];
        if (((zi > pz) !== (zj > pz)) && (px < (xj - xi) * (pz - zi) / ((zj - zi) || 1e-9) + xi)) inside = !inside;
      }
      return inside;
    };
    const nearestBuilding = (px, pz) => {
      let bestD = 1e9, nx = 0, nz = 0;
      for (const poly of bldgPolys) {
        if (ptInPoly2D(px, pz, poly)) return { dist: -1, dx: 0, dz: 0 };
        for (let i = 0; i < poly.length; i++) {
          const [ax, az] = poly[i], [bx, bz] = poly[(i + 1) % poly.length];
          const ex = bx - ax, ez = bz - az, l2 = ex * ex + ez * ez;
          const t = l2 < 1e-9 ? 0 : Math.max(0, Math.min(1, ((px - ax) * ex + (pz - az) * ez) / l2));
          const cx = ax + t * ex, cz = az + t * ez;
          const d = Math.hypot(px - cx, pz - cz);
          if (d < bestD) { bestD = d; nx = cx - px; nz = cz - pz; }
        }
      }
      const len = Math.hypot(nx, nz) || 1;
      return { dist: bestD, dx: nx / len, dz: nz / len };
    };

    // --- OFFICIAL SHADOW SIX ENGINE TREES (art/terrain/vegetation.js createVegetation) ---
    // Authentic spreading Parisian broadleaf canopies (plane, horse chestnut, oak, beech — ZERO dark conifer cones!)
    // with sunlit late-August sage-olive foliage lift and varied organic crown silhouettes!
    const parisSpecies = [
      'plane', 'oak', 'horse_chestnut', 'beech', 'plane',
      'oak', 'beech', 'horse_chestnut', 'plane', 'oak',
      'horse_chestnut', 'plane', 'beech', 'oak', 'plane',
    ];
    const riverSpecies = ['plane', 'oak', 'horse_chestnut', 'beech', 'plane', 'oak'];
    const clearedTreePts = [];
    const vegPlacements = [];
    for (let idx = 0; idx < treePts.length; idx++) {
      const p = treePts[idx];
      const nearRiver = Math.abs(p.z - 115) < 26 || (p.x < 95 && p.z > 145 && p.z < 220);
      let sp = nearRiver
        ? riverSpecies[(idx * 3 + 1) % riverSpecies.length]
        : parisSpecies[(idx * 5 + 2) % parisSpecies.length];
      const nb = nearestBuilding(p.x, p.z);
      // Enforce strict canopy, fountain/flowerbed & road clearance: drop any tree inside a paved carriageway, fountain/flowerbed, or < 3.4m from a facade!
      if (inPavedRoad(p.x, p.z) || inFountainOrBed(p.x, p.z) || nb.dist < 3.4) continue;
      const tightCurb = nb.dist < 6.0;
      if (tightCurb) sp = (idx % 2 === 0) ? 'beech' : 'plane';
      const spScale = sp === 'oak' ? 0.72
        : sp === 'plane' ? (tightCurb ? 0.46 : 0.60)
        : sp === 'horse_chestnut' ? 0.58
        : (tightCurb ? 0.48 : 0.64);
      // Wide organic height & silhouette variation so canopies read as natural irregular Parisian trees (never repetitive cutouts!)
      let jitter = (0.72 + ((idx * 17 + 3) % 13) * 0.038) * (p.x > 405 && p.z > 135 ? 0.72 : 1.0);
      if (!tightCurb && nb.dist < 7.4) jitter = Math.min(jitter, 0.84);
      const flatDir = (nb.dist < 8.5) ? [nb.dx, nb.dz] : null;
      clearedTreePts.push(p);
      vegPlacements.push({
        species: sp,
        seed: 194400 + idx * 137,
        x: p.x,
        y: -0.08,
        z: p.z,
        scale: spScale * jitter,
        visual: true,
        parisCrown: true,
        flatDir,
      });
    }
    treePts.length = 0;
    for (const cp of clearedTreePts) treePts.push(cp);
    try {
      const ren = world.renderer || (typeof window !== 'undefined' ? window.shadowSix?.renderer : null);
      const veg = await createVegetation(g, vegPlacements, 'temperate', {
        quality: 'high',
        renderer: ren,
        maxUnique: 200,
        maxVisualUnique: 200,
        workers: 0,
        season: { autumn: 0.08, dull: 0.34 },
      });
      // Keep leaf-card interior shading deep (low emissive 0.06 so sunlit outer edges contrast crisply against shaded inner crown clusters!)
      const touchedLeafMats = new Set();
      g.traverse((o) => {
        if (!o.isMesh) return;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const mt of mats) {
          if (!mt || touchedLeafMats.has(mt)) continue;
          if (mt.alphaTest && mt.alphaTest > 0.1) {
            touchedLeafMats.add(mt);
            if (mt.color) mt.color.setHex(0xe8f0d6);
            if (mt.emissive) {
              mt.emissive.setHex(0x222e18);
              mt.emissiveIntensity = 0.06;
            }
            if (typeof mt.roughness === 'number') mt.roughness = Math.min(mt.roughness, 0.86);
            mt.needsUpdate = true;
          }
        }
      });
      const cam = world.camera || (typeof window !== 'undefined' ? window.shadowSix?.camera : null);
      veg.update(0.016, cam);
      world._m15Vegetation = veg;
      if (world.onBelTick) {
        world.onBelTick(() => veg.update(0.05, world.camera || (typeof window !== 'undefined' ? window.shadowSix?.camera : null)));
      }
    } catch (err) {
      console.warn('[m15-paris] official createVegetation failed:', err);
    }
  }

  // --- 3. CLASSIC PARISIAN GREEN-SLAT DAVIOUD BENCHES ("BANCS DAVIOUD") ---
  const benchPts = [];
  const addBenchRow = (x0, z0, x1, z1, step, faceAng) => {
    const dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz);
    const n = Math.max(1, Math.floor(L / step));
    for (let i = 0; i <= n; i++) {
      const t = (i + 0.5) / (n + 1);
      const bx = x0 + dx * t, bz = z0 + dz * t;
      if (treeClear(bx, bz)) benchPts.push({ x: bx, z: bz, ry: faceAng });
    }
  };
  // Champ de Mars, Esplanade des Invalides, Champs-Élysées, Quais, Concorde & Parvis Notre-Dame!
  addBenchRow(86, 178, 128, 204, 11.0, -cdmAng);
  addBenchRow(80, 187, 122, 213, 11.0, -cdmAng + Math.PI);
  addBenchRow(175.5, 118, 177.5, 164, 11.0, 0);
  addBenchRow(189.0, 118, 191.0, 164, 11.0, Math.PI);
  addBenchRow(82, 37.5, 196, 65.0, 15.0, -0.23);
  addBenchRow(78, 47.0, 192, 74.5, 15.0, -0.23 + Math.PI);
  addBenchRow(122, 122, 168, 114, 15.0, 0.16);
  // Benches around Place de la Concorde, Parvis Notre-Dame, Louvre Forecourt, Trocadéro & Left Bank Squares!
  for (const [bx, bz, ry] of [
    [211.5, 65.5, 0.5], [225.5, 65.5, -0.5], [211.5, 75.5, 2.6], [225.5, 75.5, -2.6],
    [214.0, 64.5, 0.0], [223.0, 64.5, 0.0], [210.5, 70.5, 1.57], [226.5, 70.5, -1.57],
    [391.2, 135.2, 0.25], [386, 146, -2.9], [399, 150, -2.9],
    [295, 96, 0.18], [301, 97, 0.18], [295, 108, -2.95], [301, 109, -2.95],
    [40.5, 154.0, -1.02], [44, 158, -1.02], [48, 150, 2.12],
    [136, 121.5, 0.14], [146, 122.8, 0.14], [136, 132.5, -3.0], [146, 133.8, -3.0],
    [424.0, 157.0, -0.31], [434, 148.0, -0.31],
    // Left Bank Square Voltaire & Square du Bac benches + Eiffel, Trocadéro, Invalides Fountain Court, Concorde & Parvis Notre-Dame!
    [257.5, 134.2, -0.26], [261.0, 126.8, -0.26 + Math.PI],
    [280.4, 172.0, -1.45], [280.8, 177.5, -1.45],
    [68.5, 181.5, -cdmAng + Math.PI * 0.5], [85.5, 169.5, -cdmAng - Math.PI * 0.5],
    [39.5, 159.0, -1.02], [47.5, 152.5, 2.12],
    [164.5, 128.0, 1.50], [173.5, 128.0, -1.64], [169.0, 122.0, 0.0], [169.0, 134.0, Math.PI],
    [198.5, 114.0, -0.06], [231.5, 89.5, -0.20], [397.5, 148.5, -0.31], [395.5, 148.5, -0.31],
    // Round 14 benches furnishing Conciergerie Square (12), Invalides central esplanade (06), Quai du Louvre (10), Quai Malaquais, Concorde flanks & Grenelle/Passy Quays (16)!
    [364.0, 134.5, -0.18], [370.0, 136.2, -0.18], [367.5, 128.5, 2.96],
    [176.0, 136.0, 1.50], [188.5, 140.0, -1.64], [180.0, 152.0, 1.50], [188.5, 152.0, -1.64],
    [314.0, 109.7, -0.18], [326.0, 111.4, -0.18], [338.0, 113.2, -0.18],
    [318.0, 132.5, 2.96], [332.0, 136.0, 2.96],
    [192.0, 74.0, -0.22], [198.0, 66.5, 2.92], [246.5, 86.0, -0.18],
    [60.0, 193.0, -1.00], [52.0, 206.0, -1.00], [22.0, 178.0, 2.18], [13.0, 190.0, 2.18],
    // Round 15 benches furnishing the 3 long Seine quay stretches (Quai de Montebello, Quai de Passy, Cours Albert 1er)!
    [358.0, 152.5, 2.75], [370.0, 160.0, 2.75], [402.5, 174.0, 2.84], [409.5, 176.5, 2.84], [426.0, 181.5, 2.84],
    [16.0, 197.5, -0.96], [24.0, 187.5, -0.96], [35.0, 173.5, -0.96],
    [87.5, 108.0, 0.44], [99.0, 103.5, 0.34], [128.0, 94.5, 0.22], [144.0, 91.5, 0.16], [160.0, 89.5, 0.12],
    // Round 16 benches furnishing 07 left quay, concorde bottom-right (Quai Anatole-France), 18 top quay (Quai des Tuileries) & 16 top-left (Quai de Passy)!
    [208.5, 111.5, 3.04], [227.0, 115.2, 2.90], [238.5, 115.2, 2.90], [248.5, 117.5, 2.90],
    [253.0, 96.5, -0.24], [261.5, 99.6, -0.24], [267.2, 99.6, -0.24],
    [ 8.5, 207.0, -0.96], [ 21.0, 191.0, -0.96], [ 30.0, 179.5, -0.96],
    // Round 17–18 benches furnishing Place Vauban / Invalides Dome South (tile 31), west Esplanade (tile 22), Marais top-left (15) & Pont Royal NE quay (17)!
    [154.5, 214.0, 1.50], [162.8, 211.0, -1.64], [174.0, 204.5, -0.08], [184.0, 204.5, -0.08], [154.5, 146.5, 0.08],
    [168.5, 236.5, 0.08], [184.5, 235.5, 0.08], [196.5, 235.5, 0.08],
    [360.5,  62.0, 0.22], [368.5,  60.5, -2.92], [392.5,  68.5, 0.22], [397.0,  75.5, -2.92],
    [286.0, 101.5, -0.22],
    // Round 23 benches furnishing the Conciergerie north & SW plazas (12)!
    [371.2, 109.6, -0.22], [364.8, 103.5, 2.92], [355.8, 156.2, 2.75],
  ]) benchPts.push({ x: bx, z: bz, ry });

  if (benchPts.length) {
    // Authentic Parisian slatted "Banc Davioud": 3 spaced warm-oak/painted-green seat planks, 2 tilted backrest slats & dark cast-iron armrests/legs (NEVER a flat green box!)
    const benchWoodMat = new THREE.MeshStandardMaterial({ color: 0x5c4a34, roughness: 0.84, metalness: 0.04, name: 'paris:bench_slats' });
    const slatG = new THREE.BoxGeometry(1.82, 0.055, 0.115);
    const legG  = new THREE.BoxGeometry(0.085, 0.48, 0.52);
    const armG  = new THREE.BoxGeometry(0.07, 0.24, 0.44);
    const postG = new THREE.BoxGeometry(0.075, 0.44, 0.08);
    const imS1 = new THREE.InstancedMesh(slatG, benchWoodMat, benchPts.length);
    const imS2 = new THREE.InstancedMesh(slatG, benchWoodMat, benchPts.length);
    const imS3 = new THREE.InstancedMesh(slatG, benchWoodMat, benchPts.length);
    const imB1 = new THREE.InstancedMesh(slatG, benchWoodMat, benchPts.length);
    const imB2 = new THREE.InstancedMesh(slatG, benchWoodMat, benchPts.length);
    const imLegL = new THREE.InstancedMesh(legG, darkIronMat, benchPts.length);
    const imLegR = new THREE.InstancedMesh(legG, darkIronMat, benchPts.length);
    const imArmL = new THREE.InstancedMesh(armG, darkIronMat, benchPts.length);
    const imArmR = new THREE.InstancedMesh(armG, darkIronMat, benchPts.length);
    const imPostL = new THREE.InstancedMesh(postG, darkIronMat, benchPts.length);
    const imPostR = new THREE.InstancedMesh(postG, darkIronMat, benchPts.length);
    imS1.castShadow = imS2.castShadow = imS3.castShadow = imB1.castShadow = imB2.castShadow = true;
    imLegL.castShadow = imLegR.castShadow = true;
    const setInst = (im, i, p, lx, ly, lz, rx = 0) => {
      const ca = Math.cos(p.ry), sa = Math.sin(p.ry);
      dummy.position.set(p.x + ca * lx + sa * lz, ly, p.z - sa * lx + ca * lz);
      dummy.rotation.set(0, p.ry, 0);
      if (rx) dummy.rotateX(rx);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
    };
    benchPts.forEach((p, i) => {
      // 3 distinct spaced seat planks with visible daylight slits
      setInst(imS1, i, p, 0, 0.46,  0.155, 0);
      setInst(imS2, i, p, 0, 0.455, 0.000, 0);
      setInst(imS3, i, p, 0, 0.46, -0.155, 0);
      // 2 tilted backrest planks with visible gap above seat
      setInst(imB1, i, p, 0, 0.67, -0.22, -1.36);
      setInst(imB2, i, p, 0, 0.83, -0.26, -1.36);
      // Cast-iron scrolled side frames, armrests & backrest stanchions
      setInst(imLegL, i, p,  0.74, 0.24, 0, 0);
      setInst(imLegR, i, p, -0.74, 0.24, 0, 0);
      setInst(imArmL, i, p,  0.86, 0.56, 0.02, 0);
      setInst(imArmR, i, p, -0.86, 0.56, 0.02, 0);
      setInst(imPostL, i, p,  0.74, 0.66, -0.23, -0.20);
      setInst(imPostR, i, p, -0.74, 0.66, -0.23, -0.20);
    });
    for (const im of [imS1, imS2, imS3, imB1, imB2, imLegL, imLegR, imArmL, imArmR, imPostL, imPostR]) {
      im.instanceMatrix.needsUpdate = true; g.add(im);
    }
  }

  // --- 4. PLACE DE LA CONCORDE OCTAGONAL BALUSTRADE & ROSTRAL COLUMNS + POINT ZÉRO NOTRE-DAME ---
  // Kept cleanly at r=8.9 around (218.5, 70.5) inside the r=9.8 Concorde plaza kerb so a full 7.3 m Quai des Tuileries boulevard separates Concorde from Pont de la Concorde!
  const concR = 8.9;
  const rostralGeo = { stone: [], iron: [], gold: [], globe: [] };
  for (let k = 0; k < 8; k++) {
    const a0 = (k / 8) * Math.PI * 2 + Math.PI / 8;
    const a1 = ((k + 1) / 8) * Math.PI * 2 + Math.PI / 8;
    const x0 = 218.5 + Math.cos(a0) * concR, z0 = 70.5 + Math.sin(a0) * concR;
    const x1 = 218.5 + Math.cos(a1) * concR, z1 = 70.5 + Math.sin(a1) * concR;
    // Skip openings on the Champs-Élysées / Rivoli / Bridge axes (k=0,2,4,6); build carved stone balustrades on diagonal sides!
    if (k % 2 === 1) {
      const L = Math.hypot(x1 - x0, z1 - z0);
      const bal = new THREE.Mesh(new THREE.BoxGeometry(L - 2.0, 0.86, 0.42), stoneWallMat);
      bal.position.set(0.5 * (x0 + x1), 0.46, 0.5 * (z0 + z1));
      bal.rotation.y = -Math.atan2(z1 - z0, x1 - x0);
      bal.castShadow = true; bal.receiveShadow = true;
      g.add(bal);
    }
    // Ornate Green-and-Gold Rostral Column ("Colonne Rostrale") at each octagon angle!
    // (art pass 1: a moulded stone pedestal - base, die, cornice - instead of a striped kerb-stone box; a banded cast-iron
    // shaft with two tiers of four gilded ship prows (rostra) and a lantern cage round the globe; one merged mesh per
    // material for all eight columns, so fewer draws than the four meshes per column before. Same 0.95 m footprint.)
    const rx = 218.5 + Math.cos(a0) * (concR - 0.95), rz = 70.5 + Math.sin(a0) * (concR - 0.95);
    const at = (geo, x, y, z, ry = 0) => { geo.rotateY(ry); geo.translate(x, y, z); return geo; };
    rostralGeo.stone.push(at(new THREE.BoxGeometry(1.12, 0.20, 1.12), rx, 0.10, rz));
    rostralGeo.stone.push(at(new THREE.BoxGeometry(0.95, 1.10, 0.95), rx, 0.75, rz));
    rostralGeo.stone.push(at(new THREE.BoxGeometry(1.08, 0.12, 1.08), rx, 1.36, rz));
    rostralGeo.stone.push(at(new THREE.BoxGeometry(0.80, 0.08, 0.80), rx, 1.46, rz));
    rostralGeo.iron.push(at(new THREE.CylinderGeometry(0.17, 0.25, 3.6, 10), rx, 3.1, rz));
    for (const by of [1.62, 2.55, 3.75, 4.78]) rostralGeo.gold.push(at(new THREE.CylinderGeometry(0.255 - (by - 1.3) * 0.022, 0.265 - (by - 1.3) * 0.022, 0.07, 10), rx, by, rz));
    for (const [ty, len] of [[2.95, 0.40], [4.05, 0.32]]) {
      for (let q = 0; q < 4; q++) {
        const pa = -a0 + q * Math.PI / 2;
        // a prow: a tapered beak pointing out with a small upturned ram, gilded
        const beak = new THREE.ConeGeometry(0.10, len, 6); beak.scale(1, 1, 0.7); beak.rotateZ(-Math.PI / 2);
        rostralGeo.gold.push(at(beak, rx + Math.cos(-pa) * (0.18 + len * 0.5), ty, rz + Math.sin(-pa) * (0.18 + len * 0.5), pa));
        const ram = new THREE.ConeGeometry(0.04, 0.14, 5); ram.rotateZ(-Math.PI / 2 - 0.6);
        rostralGeo.gold.push(at(ram, rx + Math.cos(-pa) * (0.18 + len), ty + 0.06, rz + Math.sin(-pa) * (0.18 + len), pa));
      }
    }
    // lantern: capital, cage posts, cap and finial round the globe
    rostralGeo.iron.push(at(new THREE.CylinderGeometry(0.30, 0.18, 0.18, 10), rx, 4.98, rz));
    for (let q = 0; q < 4; q++) {
      const pa = a0 + Math.PI / 4 + q * Math.PI / 2;
      rostralGeo.iron.push(at(new THREE.CylinderGeometry(0.022, 0.022, 0.62, 5), rx + Math.cos(pa) * 0.30, 5.33, rz + Math.sin(pa) * 0.30));
    }
    rostralGeo.iron.push(at(new THREE.ConeGeometry(0.36, 0.22, 10), rx, 5.75, rz));
    rostralGeo.gold.push(at(new THREE.ConeGeometry(0.05, 0.26, 6), rx, 5.98, rz));
    rostralGeo.globe.push(at(new THREE.SphereGeometry(0.26, 12, 8), rx, 5.34, rz));
  }
  for (const [k, mat] of [['stone', stoneWallMat], ['iron', greenIronMat], ['gold', goldMat], ['globe', marbleMat]]) {
    const geos = rostralGeo[k].map((ge) => (ge.index ? ge.toNonIndexed() : ge));
    for (const ge of geos) { for (const nm of Object.keys(ge.attributes)) if (!['position', 'normal', 'uv'].includes(nm)) ge.deleteAttribute(nm); }
    const merged = mergeGeometries(geos, false);
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, mat);
    mesh.name = `paris:concorde_rostral_${k}`;
    mesh.castShadow = k !== 'globe'; mesh.receiveShadow = true;
    g.add(mesh);
  }
  // Point Zéro des Routes de France bronze compass star medallion right before the realigned West Portal of Notre-Dame!
  const pzDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.0, 0.04, 16), goldMat);
  pzDisc.position.set(395.0, 0.076, 137.0);
  pzDisc.receiveShadow = true;
  g.add(pzDisc);

  // --- 4b. PLACE DE L'ÉTOILE CEREMONIAL BOLLARD-AND-CHAIN RING, ETERNAL FLAME & 8 CURVED GRANITE REFUGE ISLANDS ---
  const etoileRefugePts = [];
  const etoileBollardPts = [];
  const etoileCx = 50.0, etoileCz = 36.0;
  // Eternal Flame of the Unknown Soldier beneath the Grand Vault of the Arc de Triomphe (seated cleanly on y=0.197 plaza deck!)
  const etoileY = 0.197;
  const flamePlinth = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.68, 0.14, 12), darkIronMat);
  flamePlinth.position.set(etoileCx, etoileY + 0.07, etoileCz); g.add(flamePlinth);
  const flameRing = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.055, 6, 16), goldMat);
  flameRing.rotation.x = Math.PI / 2; flameRing.position.set(etoileCx, etoileY + 0.15, etoileCz); g.add(flameRing);
  const flameMat = new THREE.MeshBasicMaterial({ color: 0xffa634, name: 'paris:eternal_flame' });
  const flameCone = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.44, 8), flameMat);
  flameCone.position.set(etoileCx, etoileY + 0.37, etoileCz); g.add(flameCone);
  // Inner ceremonial ring of 12 bronze-capped granite bollards + linked wrought-iron chains at r = 10.6 m (open along Champs-Élysées / Grande-Armée axis!)
  const innerAngles = [];
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2 + 0.23; // aligned to Champs-Élysées 13.4° axis!
    // Leave wide ceremonial entrances on the Grand Vault axis (k = 0 & k = 6)
    if (k === 0 || k === 6) continue;
    innerAngles.push(a);
  }
  const cBolG = new THREE.CylinderGeometry(0.14, 0.19, 0.88, 10);
  const cCapG = new THREE.SphereGeometry(0.15, 8, 6);
  const cRingR = 10.6;
  for (let i = 0; i < innerAngles.length; i++) {
    const a = innerAngles[i];
    const bx = etoileCx + Math.cos(a) * cRingR;
    const bz = etoileCz + Math.sin(a) * cRingR;
    const bol = new THREE.Mesh(cBolG, stoneCurbMat);
    bol.position.set(bx, etoileY + 0.44, bz); bol.castShadow = true; g.add(bol);
    const cap = new THREE.Mesh(cCapG, goldMat);
    cap.position.set(bx, etoileY + 0.90, bz); g.add(cap);
    etoileBollardPts.push([bx, bz]);
    // Link adjacent bollards (except across the open Grand Vault entrances) with dark wrought-iron chain bars
    const nextIdx = (i + 1) % innerAngles.length;
    const aNext = innerAngles[nextIdx];
    const dAng = ((aNext - a) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
    if (dAng < 0.72) {
      const nx = etoileCx + Math.cos(aNext) * cRingR;
      const nz = etoileCz + Math.sin(aNext) * cRingR;
      const len = Math.hypot(nx - bx, nz - bz);
      const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, len, 6), darkIronMat);
      chain.position.set(0.5 * (bx + nx), etoileY + 0.68, 0.5 * (bz + nz));
      chain.rotation.z = Math.PI / 2;
      chain.rotation.y = -Math.atan2(nz - bz, nx - bx);
      g.add(chain);
    }
  }
  // 8 Curved Granite Refuge Curb Islands at r = 17.6 m strictly between the 8 radiating avenues (sculpted shrub beds + real slatted wooden benches, ZERO flat green boxes in 19!)
  const boxHedgeMat = new THREE.MeshStandardMaterial({ color: 0x354d2b, roughness: 0.92, name: 'paris:etoile_hedge' });
  const etoileBenchWood = new THREE.MeshStandardMaterial({ color: 0x624d36, roughness: 0.84, name: 'paris:etoile_bench_wood' });
  const etoileShrubGeo = new THREE.IcosahedronGeometry(0.42, 1);
  const etoileLampGlass = new THREE.MeshStandardMaterial({
    color: 0xeee6cc, emissive: 0x423820, emissiveIntensity: 0.30, roughness: 0.24, metalness: 0.1, name: 'paris:etoile_lamp_glass',
  });
  for (const degA of [33, 76, 124, 149, 216, 259, 304, 331]) {
    const a = (degA * Math.PI) / 180;
    const rx = etoileCx + Math.cos(a) * 17.6;
    const rz = etoileCz + Math.sin(a) * 17.6;
    const ig = new THREE.Group();
    ig.position.set(rx, etoileY, rz);
    ig.rotation.y = -a + Math.PI / 2; // tangent to circular plaza rim
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.22, 1.55), stoneCurbMat);
    plinth.position.y = 0.11; plinth.castShadow = true; plinth.receiveShadow = true; ig.add(plinth);
    // Molded stone planter rim with organic sculpted boxwood shrubs (replaces flat green rectangle!)
    const pRim = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.24, 0.88), stoneWallMat);
    pRim.position.y = 0.28; pRim.castShadow = true; ig.add(pRim);
    for (const sx of [-0.72, 0.0, 0.72]) {
      const sh = new THREE.Mesh(etoileShrubGeo, boxHedgeMat);
      sh.position.set(sx, 0.50, 0); sh.scale.set(1.0, 0.68, 0.85); sh.castShadow = true; ig.add(sh);
    }
    // Classic Parisian green Réverbère street lamp centered on each refuge island
    const lBase = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.17, 0.75, 8), greenIronMat);
    lBase.position.y = 0.58; lBase.castShadow = true; ig.add(lBase);
    const lPole = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.08, 3.1, 8), greenIronMat);
    lPole.position.y = 2.45; lPole.castShadow = true; ig.add(lPole);
    const lLan = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.13, 0.50, 6), etoileLampGlass);
    lLan.position.y = 4.20; ig.add(lLan);
    const lCap = new THREE.Mesh(new THREE.ConeGeometry(0.25, 0.24, 6), greenIronMat);
    lCap.position.y = 4.56; ig.add(lCap);
    // Flanking bollards at both ends of the refuge island
    for (const ox of [-1.65, 1.65]) {
      const bPost = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.095, 0.78, 8), darkIronMat);
      bPost.position.set(ox, 0.56, 0); bPost.castShadow = true; ig.add(bPost);
    }
    // Authentic slatted wooden & cast-iron Davioud bench on the inner plaza-facing side (distinct planks + iron legs!)
    for (const sz of [-1.14, -0.98, -0.82]) {
      const sl = new THREE.Mesh(new THREE.BoxGeometry(1.70, 0.05, 0.11), etoileBenchWood);
      sl.position.set(0, 0.46, sz); sl.castShadow = true; ig.add(sl);
    }
    for (const [sy, sz] of [[0.67, -0.73], [0.82, -0.70]]) {
      const bk = new THREE.Mesh(new THREE.BoxGeometry(1.70, 0.11, 0.05), etoileBenchWood);
      bk.position.set(0, sy, sz); bk.rotation.x = 0.20; bk.castShadow = true; ig.add(bk);
    }
    for (const ox of [-0.72, 0.72]) {
      const lg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.46, 0.48), darkIronMat);
      lg.position.set(ox, 0.23, -0.96); lg.castShadow = true; ig.add(lg);
      const ar = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.22, 0.42), darkIronMat);
      ar.position.set(ox * 1.14, 0.56, -0.96); ig.add(ar);
    }
    g.add(ig);
    etoileRefugePts.push([rx, rz]);
  }

  // --- 5. BUSTLING 1940s PARISIAN CAFÉ TERRACES (Round Marble Tables & Bentwood Chairs — strictly on real shopfront sidewalks!) ---
  const tablePts = [];
  const cafeZones = [
    // Café de la Seine west sidewalk terrace (cleanly outside GLB west facade x=278.75 & clear of Spy/Sniper paths!)
    [277.0, 134.0, Math.PI * 0.5, 3],
    // Left Bank Saint-Germain & Square du Bac bistrot terraces (tucked cleanly along real building frontages!)
    [291.5, 166.0, 0.18, 3],
    [244.0, 152.0, 0.22, 4],
    // 7th Arr., Rue Saint-Dominique & Quartier Latin sidewalk bistrots (clear of carriageways & building footprints!)
    [127.8, 149.2, 0.12, 3],
    [142.0, 160.0, 0.14, 3],
    [330.5, 176.4, 0.24, 3],
    [354.0, 184.0, 0.24, 4],
  ];
  for (const [cx, cz, ang, cnt] of cafeZones) {
    const ca = Math.cos(ang), sa = Math.sin(ang);
    for (let k = 0; k < cnt; k++) {
      tablePts.push({ x: cx + ca * (k * 1.45), z: cz + sa * (k * 1.45), ry: ang });
    }
  }
  if (tablePts.length) {
    const topG = new THREE.CylinderGeometry(0.38, 0.38, 0.06, 10);
    const legG = new THREE.CylinderGeometry(0.05, 0.18, 0.72, 6);
    const chG  = new THREE.BoxGeometry(0.36, 0.44, 0.36);
    const imT = new THREE.InstancedMesh(topG, marbleMat, tablePts.length);
    const imL = new THREE.InstancedMesh(legG, darkIronMat, tablePts.length);
    const imC1 = new THREE.InstancedMesh(chG, woodOakMat, tablePts.length);
    const imC2 = new THREE.InstancedMesh(chG, woodOakMat, tablePts.length);
    imT.castShadow = true;
    tablePts.forEach((p, i) => {
      const ca = Math.cos(p.ry), sa = Math.sin(p.ry);
      dummy.rotation.set(0, p.ry, 0); dummy.scale.set(1, 1, 1);
      dummy.position.set(p.x, 0.78, p.z); dummy.updateMatrix(); imT.setMatrixAt(i, dummy.matrix);
      dummy.position.set(p.x, 0.40, p.z); dummy.updateMatrix(); imL.setMatrixAt(i, dummy.matrix);
      dummy.position.set(p.x - sa * 0.56, 0.36, p.z + ca * 0.56); dummy.updateMatrix(); imC1.setMatrixAt(i, dummy.matrix);
      dummy.position.set(p.x + sa * 0.56, 0.36, p.z - ca * 0.56); dummy.updateMatrix(); imC2.setMatrixAt(i, dummy.matrix);
    });
    for (const im of [imT, imL, imC1, imC2]) { im.instanceMatrix.needsUpdate = true; g.add(im); }
  }

  // --- 6. VARIED 1940s OPEN-AIR MARKET STALLS (6 awning fabrics + 6 distinct Parisian goods displays — ZERO identical stall clones!) ---
  const marketStalls = [
    [122, 134, 0.08, 0], [126, 134.3, 0.08, 3], [130, 134.6, 0.08, 5],
    [340.0, 177.2, 0.24, 1], [343.6, 178.1, 0.24, 4], [347.2, 179.0, 0.24, 2],
    [252, 174, 0.24, 2], [256, 175.0, 0.24, 5], [260, 176.0, 0.24, 1],
    [362, 93.2, 0.34, 0], [366, 94.6, 0.34, 4], [370, 96.0, 0.34, 2],
    // Open-square market & flower stalls: Champ de Mars flank, Esplanade des Invalides, Louvre Forecourt, Concorde edge, Parvis Notre-Dame & Left Bank Squares!
    [94, 169,  0.56, 3], [98, 171.5, 0.56, 1],
    [159.0, 131.0, 1.52, 4], [159.5, 135.0, 1.52, 0], [204, 134, -1.52, 2], [204.5, 138.5, -1.52, 5],
    [296, 102, 0.18, 0], [298.8, 104.2, 0.18, 3],
    [390.5, 134.8, 0.24, 4],
    [386.6, 133.8, 0.22, 1], [388.8, 148.6, 0.24, 5], // Parvis Notre-Dame north-west & south-west flower/book stalls (clear of Kremer & Sniper LOS!)
    [401.5, 151.0, -0.31, 3], // Parvis Notre-Dame right-side flower & book stall (cleanly clear of Notre-Dame south buttresses!)
    [270.0, 133.5, 0.25, 5], [270.0, 171.5, 1.45, 1],
    // Round 14 stalls furnishing Eiffel approach, Conciergerie Square (12), Concorde NW, Quai Malaquais, Passy & Grenelle quays (16)!
    [94.0, 157.5, 0.56, 4], [71.0, 193.0, 0.56, 2],
    [193.5, 81.5, -0.20, 5],
    [324.0, 135.5, 0.20, 0], [33.0, 167.2, -0.96, 3], [58.0, 212.0, -1.00, 4],
    // Round 16 quay market stalls furnishing concorde bottom-right (Quai Anatole-France), 18 top quay (Quai des Tuileries) & 16 top-left (Quai de Passy)!
    [237.5, 117.8, 0.24, 1], [244.0, 119.5, 0.24, 5],
    [257.5,  94.4, 0.24, 2], [263.5,  95.4, 0.24, 0],
    [ 11.5, 194.5,-0.96, 4], [ 22.5, 181.5,-0.96, 1],
    // Round 17–19 market stalls furnishing Place Vauban / Invalides Dome South & bottom boulevard (tile 31) + Marais top-left/top-center (shot 15)!
    [155.5, 220.5, 0.14, 3], [160.5, 220.5, 0.14, 0],
    [170.5, 195.0, 0.08, 3],
    [151.0, 237.5, 0.08, 5], [162.5, 237.5, 0.08, 0],
    [170.5, 236.5, 0.08, 1], [176.5, 236.5, 0.08, 4], [181.5, 236.5, 0.08, 2], [186.0, 237.5, 0.08, 3],
    [362.0,  60.5, 0.24, 5], [367.5,  62.5, 0.24, 1], [379.0,  68.5, 0.24, 0], [384.5,  70.0, 0.24, 3],
  ];
  const awningOchre = new THREE.MeshStandardMaterial({ map: makeStripedAwningTexture('#9e7428', '#e6dcbe', 4), roughness: 0.88, name: 'paris:awning_ochre' });
  const awningTerra = new THREE.MeshStandardMaterial({ map: makeStripedAwningTexture('#8a3c2a', '#dfd4bc', 5), roughness: 0.88, name: 'paris:awning_terra' });
  const awningOlive = new THREE.MeshStandardMaterial({ map: makeStripedAwningTexture('#44543c', '#e4dcc4', 6), roughness: 0.88, name: 'paris:awning_olive' });
  const awningMats = [awningRed, awningGreen, awningBlue, awningOchre, awningTerra, awningOlive];

  // Rich procedural 256px canvas PBR textures for 1944 Parisian market goods & bouquinistes (ZERO flat untextured cubes!)
  const makeCanvasTex = (w, h, drawFn, repX = 1, repY = 1) => {
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    drawFn(cv.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repX, repY);
    t.anisotropy = 4;
    return t;
  };
  const makeWovenClothTex = (kind) => makeCanvasTex(256, 256, (ctx, w, h) => {
    if (kind === 'linen_check') {
      ctx.fillStyle = '#e5dcc6'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(138,44,38,0.42)';
      for (let i = 0; i < w; i += 32) { ctx.fillRect(i, 0, 14, h); ctx.fillRect(0, i, w, 14); }
      ctx.fillStyle = 'rgba(110,30,28,0.28)';
      for (let x = 0; x < w; x += 32) for (let y = 0; y < h; y += 32) ctx.fillRect(x, y, 14, 14);
    } else if (kind === 'breton') {
      ctx.fillStyle = '#e4dac4'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#253c59';
      for (let y = 0; y < h; y += 28) ctx.fillRect(0, y, w, 12);
    } else if (kind === 'plaid') {
      ctx.fillStyle = '#7c2b2a'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(34,62,44,0.65)';
      for (let i = 0; i < w; i += 48) { ctx.fillRect(i, 0, 18, h); ctx.fillRect(0, i, w, 18); }
      ctx.fillStyle = 'rgba(218,184,106,0.75)';
      for (let i = 8; i < w; i += 48) { ctx.fillRect(i, 0, 3, h); ctx.fillRect(0, i, w, 3); }
    } else if (kind === 'herringbone') {
      ctx.fillStyle = '#9c9280'; ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(64,58,48,0.45)'; ctx.lineWidth = 3;
      for (let x = 0; x < w; x += 24) {
        for (let y = -24; y < h + 24; y += 12) {
          ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 12, y + 8); ctx.lineTo(x + 24, y); ctx.stroke();
        }
      }
    } else {
      ctx.fillStyle = '#c8bd9e'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(72,88,68,0.45)';
      for (let x = 0; x < w; x += 24) ctx.fillRect(x, 0, 8, h);
      ctx.fillStyle = 'rgba(235,228,208,0.45)';
      for (let y = 0; y < h; y += 24) ctx.fillRect(0, y, w, 4);
    }
    // Fine woven thread grain overlay
    ctx.fillStyle = 'rgba(25,20,16,0.08)';
    for (let i = 0; i < w; i += 4) { ctx.fillRect(i, 0, 1, h); ctx.fillRect(0, i, w, 1); }
  });
  const makeOrganicTex = (kind) => makeCanvasTex(256, 256, (ctx, w, h) => {
    let s = kind.length * 917 + 13;
    const rnd = () => { s = (s * 16807) % 2147483647; return (s & 0xffff) / 65536; };
    if (kind === 'wicker') {
      ctx.fillStyle = '#9c7848'; ctx.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y += 16) {
        for (let x = 0; x < w; x += 32) {
          const ox = ((y / 16) % 2) * 16;
          ctx.fillStyle = '#b9935e'; ctx.fillRect((x + ox) % w, y + 2, 24, 11);
          ctx.fillStyle = '#73532d'; ctx.fillRect((x + ox + 24) % w, y + 1, 8, 13);
        }
        ctx.fillStyle = 'rgba(42,28,14,0.45)'; ctx.fillRect(0, y + 14, w, 2);
      }
      return;
    }
    if (kind === 'crust') {
      ctx.fillStyle = '#c28b42'; ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 420; i++) {
        ctx.fillStyle = rnd() > 0.45 ? 'rgba(138,76,22,0.22)' : 'rgba(238,224,196,0.25)';
        ctx.beginPath(); ctx.arc(rnd() * w, rnd() * h, 4 + rnd() * 14, 0, Math.PI * 2); ctx.fill();
      }
      ctx.strokeStyle = 'rgba(244,234,210,0.62)'; ctx.lineWidth = 8;
      for (let y = 26; y < h; y += 52) {
        ctx.beginPath(); ctx.moveTo(28, y + 10); ctx.quadraticCurveTo(w * 0.5, y - 14, w - 28, y + 8); ctx.stroke();
        ctx.strokeStyle = 'rgba(98,52,16,0.55)'; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(32, y + 14); ctx.quadraticCurveTo(w * 0.5, y - 8, w - 32, y + 12); ctx.stroke();
        ctx.strokeStyle = 'rgba(244,234,210,0.62)'; ctx.lineWidth = 8;
      }
      return;
    }
    if (kind === 'cheese') {
      ctx.fillStyle = '#e6d6a6'; ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 360; i++) {
        ctx.fillStyle = rnd() > 0.5 ? 'rgba(250,244,226,0.34)' : 'rgba(182,148,86,0.24)';
        ctx.beginPath(); ctx.arc(rnd() * w, rnd() * h, 3 + rnd() * 14, 0, Math.PI * 2); ctx.fill();
      }
      return;
    }
    if (kind === 'apple' || kind === 'orange' || kind === 'cabbage') {
      ctx.fillStyle = kind === 'apple' ? '#9e2820' : kind === 'orange' ? '#d47422' : '#4a7334';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 520; i++) {
        if (kind === 'apple') ctx.fillStyle = rnd() > 0.72 ? 'rgba(214,174,64,0.28)' : rnd() > 0.4 ? 'rgba(130,22,18,0.28)' : 'rgba(235,198,120,0.18)';
        else if (kind === 'orange') ctx.fillStyle = rnd() > 0.5 ? 'rgba(236,144,44,0.26)' : 'rgba(166,78,16,0.24)';
        else ctx.fillStyle = rnd() > 0.5 ? 'rgba(126,168,86,0.30)' : 'rgba(46,78,30,0.32)';
        ctx.beginPath(); ctx.arc(rnd() * w, rnd() * h, 2 + rnd() * 11, 0, Math.PI * 2); ctx.fill();
      }
      if (kind === 'cabbage') {
        ctx.strokeStyle = 'rgba(186,214,142,0.48)'; ctx.lineWidth = 3;
        for (let i = 0; i < 16; i++) {
          ctx.beginPath(); ctx.moveTo(rnd() * w, rnd() * h); ctx.quadraticCurveTo(rnd() * w, rnd() * h, rnd() * w, rnd() * h); ctx.stroke();
        }
      }
    }
  });
  const makeBookPageTex = () => makeCanvasTex(128, 128, (ctx, w, h) => {
    ctx.fillStyle = '#dfd2b2'; ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 3) {
      ctx.fillStyle = y % 6 === 0 ? 'rgba(112,92,62,0.42)' : 'rgba(246,238,218,0.38)';
      ctx.fillRect(0, y, w, 1.5);
    }
    ctx.fillStyle = 'rgba(80,64,42,0.25)'; ctx.fillRect(0, 0, w, 5); ctx.fillRect(0, h - 5, w, 5);
  });
  const makeOpenBookTex = () => makeCanvasTex(256, 192, (ctx, w, h) => {
    ctx.fillStyle = '#e8dcc0'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(92,74,52,0.28)'; ctx.fillRect(w * 0.485, 0, w * 0.03, h);
    ctx.fillStyle = '#4a3d30';
    for (let y = 22; y < h - 22; y += 9) {
      ctx.fillRect(20, y, w * 0.36 - (y % 18 === 0 ? 18 : 0), 3);
      if (y > 92) ctx.fillRect(w * 0.56, y, w * 0.34, 3);
    }
    ctx.strokeStyle = '#6c563e'; ctx.lineWidth = 2; ctx.strokeRect(w * 0.57, 22, w * 0.32, 60);
    ctx.fillStyle = 'rgba(128,104,76,0.38)'; ctx.fillRect(w * 0.61, 30, w * 0.24, 44);
  });
  const makeBookCoverTex = (hex) => makeCanvasTex(128, 128, (ctx, w, h) => {
    const col = new THREE.Color(hex);
    ctx.fillStyle = `#${col.getHexString()}`; ctx.fillRect(0, 0, w, h);
    // Subtle leather grain + gilded frame & title plaque
    ctx.fillStyle = 'rgba(18,14,12,0.16)';
    for (let i = 0; i < 240; i++) ctx.fillRect((i * 37) % w, (i * 53) % h, 3, 3);
    ctx.strokeStyle = 'rgba(218,186,108,0.68)'; ctx.lineWidth = 3;
    ctx.strokeRect(10, 10, w - 20, h - 20);
    ctx.fillStyle = 'rgba(218,186,108,0.55)'; ctx.fillRect(26, 28, w - 52, 8); ctx.fillRect(36, 44, w - 72, 5);
  });
  const makeBookSpineTex = (hex) => makeCanvasTex(128, 128, (ctx, w, h) => {
    const col = new THREE.Color(hex);
    ctx.fillStyle = `#${col.getHexString()}`; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(220,188,108,0.75)';
    for (const x of [16, 36, 90, 108]) ctx.fillRect(x, 0, 5, h);
    ctx.fillStyle = 'rgba(24,18,14,0.30)';
    for (const x of [21, 41, 95]) ctx.fillRect(x, 0, 3, h);
  });
  const makeVintagePrintTex = (variant) => makeCanvasTex(192, 240, (ctx, w, h) => {
    ctx.fillStyle = '#e5d8b8'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#5a4734'; ctx.lineWidth = 4; ctx.strokeRect(10, 10, w - 20, h - 20);
    ctx.strokeStyle = 'rgba(110,88,62,0.55)'; ctx.lineWidth = 1.5; ctx.strokeRect(18, 18, w - 36, h - 36);
    ctx.fillStyle = variant % 2 === 0 ? '#6e5238' : '#3e5262';
    ctx.fillRect(28, 32, w - 56, 128);
    ctx.fillStyle = '#dfd0b0';
    if (variant % 3 === 0) {
      // Sepia Notre-Dame / cathedral twin towers etching
      ctx.fillRect(36, 42, w - 72, 108);
      ctx.fillStyle = '#4e3c2c';
      ctx.fillRect(58, 62, 24, 82); ctx.fillRect(108, 62, 24, 82); ctx.fillRect(82, 92, 26, 52);
      ctx.beginPath(); ctx.arc(95, 114, 9, 0, Math.PI * 2); ctx.fillStyle = '#dfd0b0'; ctx.fill();
    } else if (variant % 3 === 1) {
      // Vintage Paris Seine map plate
      ctx.fillRect(36, 42, w - 72, 108);
      ctx.strokeStyle = '#4d677a'; ctx.lineWidth = 10;
      ctx.beginPath(); ctx.moveTo(36, 118); ctx.bezierCurveTo(75, 72, 120, 122, w - 36, 86); ctx.stroke();
      ctx.strokeStyle = 'rgba(92,70,48,0.5)'; ctx.lineWidth = 1.5;
      for (let k = 46; k < w - 40; k += 14) { ctx.beginPath(); ctx.moveTo(k, 44); ctx.lineTo(k, 148); ctx.stroke(); }
    } else {
      // Sepia Eiffel / botanical plate
      ctx.fillRect(36, 42, w - 72, 108);
      ctx.strokeStyle = '#523e2a'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(96, 52); ctx.lineTo(66, 144); ctx.moveTo(96, 52); ctx.lineTo(126, 144); ctx.stroke();
      ctx.fillStyle = '#523e2a'; ctx.fillRect(72, 108, 48, 6); ctx.fillRect(80, 86, 32, 5);
    }
    ctx.fillStyle = '#4a3828';
    ctx.fillRect(46, 174, w - 92, 6); ctx.fillRect(62, 188, w - 124, 4);
  });

  const stallClothMat  = new THREE.MeshStandardMaterial({ map: makeWovenClothTex('linen_check'), roughness: 0.90, name: 'paris:stall_linen_check' });
  const clothBretonMat = new THREE.MeshStandardMaterial({ map: makeWovenClothTex('breton'), roughness: 0.88, name: 'paris:stall_cloth_breton' });
  const clothPlaidMat  = new THREE.MeshStandardMaterial({ map: makeWovenClothTex('plaid'), roughness: 0.88, name: 'paris:stall_cloth_plaid' });
  const clothTweedMat  = new THREE.MeshStandardMaterial({ map: makeWovenClothTex('herringbone'), roughness: 0.90, name: 'paris:stall_cloth_tweed' });
  const clothSageMat   = new THREE.MeshStandardMaterial({ map: makeWovenClothTex('sage'), roughness: 0.88, name: 'paris:stall_cloth_sage' });
  const wickerBskMat   = new THREE.MeshStandardMaterial({ map: makeOrganicTex('wicker'), roughness: 0.90, name: 'paris:stall_wicker' });
  const appleMat       = new THREE.MeshStandardMaterial({ map: makeOrganicTex('apple'), roughness: 0.44, name: 'paris:stall_apples' });
  const orangeMat      = new THREE.MeshStandardMaterial({ map: makeOrganicTex('orange'), roughness: 0.62, name: 'paris:stall_oranges' });
  const cabbageMat     = new THREE.MeshStandardMaterial({ map: makeOrganicTex('cabbage'), roughness: 0.82, name: 'paris:stall_cabbages' });
  const breadCrustMat  = new THREE.MeshStandardMaterial({ map: makeOrganicTex('crust'), roughness: 0.82, name: 'paris:stall_bread' });
  const cheeseRindMat  = new THREE.MeshStandardMaterial({ map: makeOrganicTex('cheese'), roughness: 0.72, name: 'paris:stall_cheese' });
  const cheeseCutMat   = new THREE.MeshStandardMaterial({ color: 0xf2e4b8, roughness: 0.56, name: 'paris:stall_cheese_cut' });
  const foliageDarkMat = new THREE.MeshStandardMaterial({ color: 0x2d4e24, roughness: 0.86, name: 'paris:stall_foliage' });
  const bloomRoseMat   = new THREE.MeshStandardMaterial({ color: 0xb22e30, roughness: 0.76, name: 'paris:stall_roses' });
  const bloomMimosaMat = new THREE.MeshStandardMaterial({ color: 0xdca832, roughness: 0.80, name: 'paris:stall_mimosa' });
  const bloomLavMat    = new THREE.MeshStandardMaterial({ color: 0x765896, roughness: 0.82, name: 'paris:stall_lavender' });
  const bloomLilyMat   = new THREE.MeshStandardMaterial({ color: 0xe8e0cc, roughness: 0.78, name: 'paris:stall_lilies' });
  const bottleGrnMat   = new THREE.MeshStandardMaterial({ color: 0x1a3520, roughness: 0.24, metalness: 0.14, name: 'paris:stall_bottle' });
  const bottleFoilMat  = new THREE.MeshStandardMaterial({ color: 0x8e2220, roughness: 0.42, metalness: 0.25, name: 'paris:stall_foil' });
  const bottleLblMat   = new THREE.MeshStandardMaterial({ color: 0xe6dac0, roughness: 0.82, name: 'paris:stall_label' });
  const terraPotMat    = new THREE.MeshStandardMaterial({ color: 0xa45434, roughness: 0.86, name: 'paris:stall_pot' });
  const zincPailMat    = new THREE.MeshStandardMaterial({ color: 0x6f767c, roughness: 0.48, metalness: 0.65, name: 'paris:stall_zinc_pail' });
  const bookPageMat    = new THREE.MeshStandardMaterial({ map: makeBookPageTex(), roughness: 0.88, name: 'paris:book_pages' });
  const openBookMat    = new THREE.MeshStandardMaterial({ map: makeOpenBookTex(), roughness: 0.86, name: 'paris:book_open' });
  const bookCoverHexes = [0x7e2520, 0x223c5b, 0x284b34, 0x8a5e22, 0x5d2838, 0x3b4858];
  const bookMatSets = bookCoverHexes.map((hex, i) => {
    const cov = new THREE.MeshStandardMaterial({ map: makeBookCoverTex(hex), roughness: 0.76, name: `paris:book_cov_${i}` });
    const spn = new THREE.MeshStandardMaterial({ map: makeBookSpineTex(hex), roughness: 0.74, name: `paris:book_spn_${i}` });
    return [bookPageMat, spn, cov, cov, bookPageMat, bookPageMat];
  });
  const printMats = [0, 1, 2].map((v) => new THREE.MeshStandardMaterial({ map: makeVintagePrintTex(v), roughness: 0.84, name: `paris:vintage_print_${v}` }));

  // Shared detailed goods geometries
  const fruitGeo    = new THREE.SphereGeometry(0.068, 7, 6);
  const cabbageGeo  = new THREE.IcosahedronGeometry(0.092, 1);
  const bloomGeo    = new THREE.DodecahedronGeometry(0.055, 0);
  const leafBushGeo = new THREE.DodecahedronGeometry(0.145, 1);
  const baguetteGeo = new THREE.CapsuleGeometry(0.044, 0.44, 4, 7);
  const bouleGeo    = new THREE.SphereGeometry(0.14, 9, 7);
  const cheeseGeo   = new THREE.CylinderGeometry(0.22, 0.22, 0.11, 14, 1, false, 0, Math.PI * 1.65);
  const cheeseWdgGeo = new THREE.CylinderGeometry(0.21, 0.21, 0.105, 5, 1, false, 0, Math.PI * 0.32);
  const bottleBodyGeo = new THREE.CylinderGeometry(0.042, 0.045, 0.20, 8);
  const bottleShldGeo = new THREE.CylinderGeometry(0.017, 0.042, 0.06, 8);
  const bottleNeckGeo = new THREE.CylinderGeometry(0.016, 0.017, 0.08, 7);
  const bottleCapGeo  = new THREE.CylinderGeometry(0.017, 0.017, 0.032, 7);
  const bottleLblGeo  = new THREE.CylinderGeometry(0.047, 0.048, 0.075, 8, 1, true);
  const clothBoltGeo  = new THREE.CylinderGeometry(0.105, 0.105, 0.74, 12);
  const clothCoreGeo  = new THREE.CylinderGeometry(0.032, 0.032, 0.80, 8);

  const addBookStack = (parent, x, baseY, z, count, seed, yawBase = 0) => {
    let curY = baseY;
    for (let k = 0; k < count; k++) {
      const bw = 0.22 + ((seed + k * 3) % 3) * 0.032;
      const bd = 0.17 + ((seed + k * 5) % 3) * 0.028;
      const bh = 0.036 + ((seed + k) % 2) * 0.014;
      const bm = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), bookMatSets[(seed + k * 2) % bookMatSets.length]);
      bm.position.set(x + (((seed + k) % 3) - 1) * 0.012, curY + bh * 0.5, z + (((seed + k * 2) % 3) - 1) * 0.012);
      bm.rotation.y = yawBase + (((seed + k * 7) % 5) - 2) * 0.11;
      bm.castShadow = true;
      parent.add(bm);
      curY += bh + 0.010;
    }
  };
  const addOpenFolio = (parent, x, baseY, z, yaw = 0) => {
    const fg = new THREE.Group();
    fg.position.set(x, baseY + 0.024, z); fg.rotation.y = yaw;
    const baseCov = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.016, 0.24), bookMatSets[0][2]);
    fg.add(baseCov);
    const lPage = new THREE.Mesh(new THREE.BoxGeometry(0.165, 0.012, 0.22), openBookMat);
    lPage.position.set(-0.086, 0.032, 0); lPage.rotation.z = 0.10; fg.add(lPage);
    const rPage = new THREE.Mesh(new THREE.BoxGeometry(0.165, 0.012, 0.22), openBookMat);
    rPage.position.set(0.086, 0.032, 0); rPage.rotation.z = -0.10; fg.add(rPage);
    parent.add(fg);
  };
  const addFramedPrint = (parent, x, y, z, tiltX, rotZ, variant) => {
    const pg = new THREE.Group();
    pg.position.set(x, y, z); pg.rotation.x = tiltX; pg.rotation.z = rotZ;
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.38, 0.022), woodOakMat);
    pg.add(frame);
    const art = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.34), printMats[variant % printMats.length]);
    art.position.z = 0.026; pg.add(art);
    parent.add(pg);
  };

  marketStalls.forEach(([mx, mz, ry, ci], sIdx) => {
    const sg = new THREE.Group();
    sg.position.set(mx, 0.16, mz);
    sg.rotation.y = -ry + ((sIdx % 3) - 1) * 0.03;
    const wVar = 2.45 + (sIdx % 3) * 0.18;
    const hVar = 2.26 + ((sIdx + 1) % 3) * 0.09;
    const tbl = new THREE.Mesh(new THREE.BoxGeometry(wVar, 0.80, 1.12), woodOakMat);
    tbl.position.set(0, 0.41, 0); tbl.castShadow = true; tbl.receiveShadow = true; sg.add(tbl);
    if (sIdx % 2 === 1) {
      const cloth = new THREE.Mesh(new THREE.BoxGeometry(wVar + 0.06, 0.04, 1.18), stallClothMat);
      cloth.position.set(0, 0.842, 0); cloth.receiveShadow = true; sg.add(cloth);
      const apron = new THREE.Mesh(new THREE.BoxGeometry(wVar + 0.06, 0.22, 0.025), stallClothMat);
      apron.position.set(0, 0.70, 0.592); sg.add(apron);
    }
    for (const ox of [-wVar * 0.46, wVar * 0.46]) {
      for (const oz of [-0.48, 0.48]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.042, hVar, 6), woodOakMat);
        post.position.set(ox, hVar * 0.5, oz); sg.add(post);
      }
    }
    const roof = new THREE.Mesh(new THREE.BoxGeometry(wVar + 0.28, 0.08, 1.56), awningMats[ci % awningMats.length]);
    roof.position.set(0, hVar + 0.02, 0); roof.rotation.x = 0.18 + (sIdx % 3) * 0.03; roof.castShadow = true; sg.add(roof);
    const topY = sIdx % 2 === 1 ? 0.872 : 0.822;

    // 6 distinct richly shaped & textured Parisian goods displays (ZERO plain colored cubes!)
    const kind = sIdx % 6;
    if (kind === 0) {
      // Greengrocer: slatted oak produce crates heaped with individual apples, oranges & crinkled cabbages!
      const crateSpecs = [[-0.76, appleMat, fruitGeo, 8], [0.0, cabbageMat, cabbageGeo, 5], [0.76, orangeMat, fruitGeo, 8]];
      for (const [cx, gMat, gGeo, cnt] of crateSpecs) {
        const cg = new THREE.Group();
        cg.position.set(cx, topY, 0.04);
        const base = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.03, 0.50), woodOakMat);
        base.position.y = 0.015; cg.add(base);
        for (const sz of [-0.24, 0.24]) {
          for (const sy of [0.07, 0.16]) {
            const slat = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.055, 0.024), woodOakMat);
            slat.position.set(0, sy, sz); cg.add(slat);
          }
        }
        for (const sx of [-0.28, 0.28]) {
          const endB = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.20, 0.50), woodOakMat);
          endB.position.set(sx, 0.10, 0); cg.add(endB);
        }
        for (let fi = 0; fi < cnt; fi++) {
          const a = fi * 2.399;
          const r = fi === 0 ? 0 : 0.11 + (fi % 3) * 0.045;
          const it = new THREE.Mesh(gGeo, gMat);
          it.position.set(Math.cos(a) * r, 0.155 + (fi < 2 ? 0.065 : 0.01), Math.sin(a) * r * 0.85);
          it.rotation.set(fi * 0.7, fi * 1.1, fi * 0.5);
          it.castShadow = true; cg.add(it);
        }
        sg.add(cg);
      }
    } else if (kind === 1) {
      // Florist stall: rimmed terracotta pots & zinc pails overflowing with leafy multi-blossom bouquets!
      const flowerSpecs = [
        [-0.80, terraPotMat, bloomRoseMat], [-0.26, zincPailMat, bloomMimosaMat],
        [ 0.26, terraPotMat, bloomLavMat],  [ 0.80, zincPailMat, bloomLilyMat],
      ];
      for (let fi = 0; fi < flowerSpecs.length; fi++) {
        const [cx, pMat, fMat] = flowerSpecs[fi];
        const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.095, 0.24, 9), pMat);
        pot.position.set(cx, topY + 0.12, 0.05); pot.castShadow = true; sg.add(pot);
        const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.148, 0.142, 0.036, 9), pMat);
        rim.position.set(cx, topY + 0.23, 0.05); sg.add(rim);
        const bush = new THREE.Mesh(leafBushGeo, foliageDarkMat);
        bush.position.set(cx, topY + 0.30, 0.05); bush.scale.set(1.15, 0.85, 1.15); sg.add(bush);
        for (let b = 0; b < 7; b++) {
          const a = b * 1.05 + fi;
          const r = b === 0 ? 0.02 : 0.085 + (b % 2) * 0.04;
          const bl = new THREE.Mesh(bloomGeo, fMat);
          bl.position.set(cx + Math.cos(a) * r, topY + 0.37 + (b % 3) * 0.035, 0.05 + Math.sin(a) * r);
          bl.scale.setScalar(0.85 + (b % 3) * 0.18); sg.add(bl);
        }
      }
    } else if (kind === 2) {
      // Boulangerie: scored flour-dusted baguettes in woven wicker basket + crusty pain de campagne boules!
      const bsk = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.18, 0.30, 10), wickerBskMat);
      bsk.position.set(0.66, topY + 0.15, -0.06); bsk.castShadow = true; sg.add(bsk);
      for (const [bx, bz, rx, rz] of [[0.58, -0.04, 0.24, 0.16], [0.66, -0.10, -0.22, -0.12], [0.74, -0.02, 0.18, -0.22]]) {
        const bgLoaf = new THREE.Mesh(baguetteGeo, breadCrustMat);
        bgLoaf.position.set(bx, topY + 0.36, bz); bgLoaf.rotation.set(rx, 0.3, rz); bgLoaf.castShadow = true; sg.add(bgLoaf);
      }
      for (const [lx, lz, ly] of [[-0.68, 0.12, 0.048], [-0.52, 0.08, 0.048], [-0.60, 0.10, 0.115]]) {
        const loaf = new THREE.Mesh(baguetteGeo, breadCrustMat);
        loaf.rotation.set(Math.PI * 0.5, 0.0, 0.22);
        loaf.position.set(lx, topY + ly, lz); loaf.castShadow = true; sg.add(loaf);
      }
      for (const [mx2, mz2, sc] of [[0.02, 0.08, 1.05], [-0.14, -0.18, 0.90]]) {
        const miche = new THREE.Mesh(bouleGeo, breadCrustMat);
        miche.position.set(mx2, topY + 0.07, mz2); miche.scale.set(sc, sc * 0.56, sc); miche.castShadow = true; sg.add(miche);
      }
    } else if (kind === 3) {
      // Fabric & drapery merchant: woven-pattern cloth bolts on wooden cores + folded overhanging fabric drapes!
      const boltSpecs = [[-0.72, clothBretonMat], [-0.24, clothTweedMat], [0.24, clothPlaidMat], [0.72, clothSageMat]];
      for (let bi = 0; bi < boltSpecs.length; bi++) {
        const [cx, bMat] = boltSpecs[bi];
        const bolt = new THREE.Mesh(clothBoltGeo, bMat);
        bolt.rotation.x = Math.PI * 0.5; bolt.rotation.z = (bi % 2 === 0 ? 0.05 : -0.06);
        bolt.position.set(cx, topY + 0.105, 0.02); bolt.castShadow = true; sg.add(bolt);
        const core = new THREE.Mesh(clothCoreGeo, woodOakMat);
        core.rotation.copy(bolt.rotation); core.position.copy(bolt.position); sg.add(core);
        const drape = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.022, 0.34), bMat);
        drape.position.set(cx, topY + 0.012, 0.42); sg.add(drape);
      }
    } else if (kind === 4) {
      // Fromagerie & wine merchant: aged bloomy-rind cheese wheels with cut wedges on wood boards + Bordeaux wine bottles!
      for (const [cx, rot] of [[-0.74, 0.4], [-0.16, 1.8]]) {
        const board = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.026, 0.48), woodOakMat);
        board.position.set(cx, topY + 0.013, 0.06); sg.add(board);
        const wheel = new THREE.Mesh(cheeseGeo, cheeseRindMat);
        wheel.position.set(cx, topY + 0.08, 0.06); wheel.rotation.y = rot; wheel.castShadow = true; sg.add(wheel);
        const wedge = new THREE.Mesh(cheeseWdgGeo, cheeseCutMat);
        wedge.position.set(cx + 0.07, topY + 0.078, 0.14); wedge.rotation.y = rot + Math.PI * 1.66; sg.add(wedge);
      }
      for (let bi = 0; bi < 5; bi++) {
        const bx = 0.34 + (bi % 3) * 0.22 + (bi >= 3 ? 0.11 : 0);
        const bz = bi < 3 ? 0.12 : -0.14;
        const bg2 = new THREE.Group(); bg2.position.set(bx, topY, bz);
        const body = new THREE.Mesh(bottleBodyGeo, bottleGrnMat); body.position.y = 0.10; body.castShadow = true; bg2.add(body);
        const shld = new THREE.Mesh(bottleShldGeo, bottleGrnMat); shld.position.y = 0.23; bg2.add(shld);
        const neck = new THREE.Mesh(bottleNeckGeo, bottleGrnMat); neck.position.y = 0.30; bg2.add(neck);
        const cap  = new THREE.Mesh(bottleCapGeo, bottleFoilMat); cap.position.y  = 0.345; bg2.add(cap);
        const lbl  = new THREE.Mesh(bottleLblGeo, bottleLblMat);  lbl.position.y  = 0.12; bg2.add(lbl);
        sg.add(bg2);
      }
    } else {
      // Antique book & print seller: multi-volume staggered leather book stacks, open illustrated folio & framed Paris engravings!
      addBookStack(sg, -0.78, topY,  0.08, 4, sIdx + 1,  0.12);
      addBookStack(sg, -0.34, topY, -0.06, 3, sIdx + 3, -0.18);
      addOpenFolio(sg,  0.12, topY,  0.14, 0.08);
      addBookStack(sg,  0.64, topY,  0.06, 4, sIdx + 5, -0.10);
      addFramedPrint(sg, -0.46, topY + 0.19, -0.34, -0.26,  0.05, sIdx);
      addFramedPrint(sg,  0.42, topY + 0.19, -0.34, -0.26, -0.06, sIdx + 1);
    }
    g.add(sg);
  });

  // --- 7. ZERO STRAY BICYCLES (removed completely per Round 10 polish — clean Parisian sidewalks & Morris columns!) ---

  // --- 8. GERMAN OCCUPATION SANDBAG CHECKPOINTS, STRIPED DROP-ARM BARRIERS (SCHLAGBÄUME) & CZECH HEDGEHOGS ---
  const checkpoints = [
    [66.8, 170.5, 0.58],   // Pont d'Iéna Left Bank approach
    [112.5, 99.5, -0.26],  // Pont de l'Alma Right Bank approach (cleanly north of perpendicular Alma bridgehead!)
    [179.5, 115.5, -0.06], // Pont Alexandre III Esplanade approach
    [200.5, 86.2,  0.14],  // Quai des Tuileries west of Place de la Concorde (100% clear of SW Concorde fountain!)
    [144.0, 58.0,  0.23],  // Champs-Élysées / Ave Montaigne checkpoint
    [290.0, 75.5,  0.14],  // Rue de Rivoli east of Hôtel Meurice Kommandantur!
    [334.0, 82.8,  0.30],  // Rue de Rivoli north of Palais du Louvre!
    [318.0, 58.2,  0.22],  // Ave Friedland / Boulevard Haussmann Wehrmacht checkpoint!
    [354.0, 90.0,  0.34],  // Rue de Rivoli east of Louvre
    [82.0,  43.0,  0.23],  // Place de l'Étoile Champs-Élysées mouth
  ];
  for (const [cx, cz, ry] of checkpoints) {
    const cg = new THREE.Group();
    cg.position.set(cx, 0.04, cz);
    cg.rotation.y = -ry;
    // Left & right sandbag bunker arcs + sentry post box
    for (const sz of [-3.4, 3.4]) {
      for (let k = 0; k < 4; k++) {
        // (z-fighting fix 12-05: the bags overlap with their long faces in one plane: every other one ZF_STEP behind)
        const sb = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.38, 0.48 - (k % 2) * 2 * ZF_STEP), sandbagMat);
        sb.position.set(-0.6 + k * 0.42, 0.20 + (k % 2) * 0.30, sz);
        sb.castShadow = true; cg.add(sb);
      }
    }
    // Red-and-white striped Wehrmacht drop-arm barrier (Schlagbaum) pivoted open at 32° so vehicles/roads read alive!
    const pivot = new THREE.Mesh(new THREE.BoxGeometry(0.32, 1.15, 0.32), darkIronMat);
    pivot.position.set(0, 0.58, -3.2); pivot.castShadow = true; cg.add(pivot);
    const armGrp = new THREE.Group();
    armGrp.position.set(0, 1.02, -3.2);
    armGrp.rotation.x = -0.35; // raised slightly at angle
    for (let s = 0; s < 6; s++) {
      const seg = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.11, 0.92), s % 2 === 0 ? redStripeMat : whiteMat);
      seg.position.set(0, 0, 0.46 + s * 0.92);
      seg.castShadow = true; armGrp.add(seg);
    }
    cg.add(armGrp);
    // Grounded weathered-steel Czech hedgehog anti-tank obstacle flanking each side (bolted steel gusset + foot pads + sandbags — never a floating black X!)
    const hedgeSteelMat = new THREE.MeshStandardMaterial({ color: 0x625d56, roughness: 0.54, metalness: 0.62, name: 'paris:hedgehog_steel' });
    // (z-fighting fix 12-05: 2 × ZF_STEP taller than it was: its top lay in the plane of a Morris column's base ring at
    // the Louvre checkpoint, which stands into one of the hedgehogs)
    const hedgeGussetGeo = new THREE.BoxGeometry(0.28, 0.28 + 2 * ZF_STEP, 0.28);
    const hedgeFootGeo   = new THREE.BoxGeometry(0.24, 0.05, 0.24);
    for (const sz of [-2.4, 2.4]) {
      const hg = new THREE.Group();
      hg.position.set(1.1, 0.0, sz);
      for (const rot of [[0.62, 0, 0.52], [-0.62, 0.52, 0], [0, -0.62, -0.52]]) {
        const beam = new THREE.Mesh(new THREE.BoxGeometry(0.11, 1.48, 0.11), hedgeSteelMat);
        beam.position.set(0, 0.54, 0);
        beam.rotation.set(...rot);
        beam.castShadow = true; beam.receiveShadow = true;
        hg.add(beam);
      }
      const gus = new THREE.Mesh(hedgeGussetGeo, hedgeSteelMat);
      gus.position.set(0, 0.54, 0); gus.castShadow = true; hg.add(gus);
      for (const [fx, fz] of [[-0.36, -0.34], [0.38, -0.30], [0.02, 0.40]]) {
        const foot = new THREE.Mesh(hedgeFootGeo, hedgeSteelMat);
        foot.position.set(fx, 0.025, fz); foot.castShadow = true; foot.receiveShadow = true; hg.add(foot);
      }
      // Flanking stacked sandbags anchoring the anti-tank obstacle to the pavement
      for (const [bx, by, bz, br] of [[-0.45, 0.10, 0.12, 0.25], [-0.42, 0.24, 0.08, -0.15]]) {
        const sb = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.16, 0.30), sandbagMat);
        sb.position.set(bx, by, bz); sb.rotation.y = br; sb.castShadow = true; sb.receiveShadow = true; hg.add(sb);
      }
      cg.add(hg);
    }
    g.add(cg);
  }

  // --- 9. AUTHENTIC DARK-GREEN PARISIAN MORRIS ADVERTISING COLUMNS ("COLONNES MORRIS") — ZERO BARBER-POLE STRIPES! ---
  const makeMorrisPosterMat = () => {
    const c = document.createElement('canvas'); c.width = 512; c.height = 256;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#183324'; ctx.fillRect(0, 0, 512, 256); // rich dark Paris-green cast-iron frame
    // Subtle dark-green horizontal decorative iron moldings top & bottom
    ctx.fillStyle = '#102418'; ctx.fillRect(0, 0, 512, 24); ctx.fillRect(0, 232, 512, 24);
    const bills = [
      { bg: '#c4ba9e', hd: '#283844', ac: '#58382c' },
      { bg: '#bdb296', hd: '#22382c', ac: '#7a6234' },
      { bg: '#c8be9f', hd: '#3e2d2d', ac: '#2c3d4c' },
      { bg: '#b8ad90', hd: '#2d323c', ac: '#64462c' },
    ];
    for (let i = 0; i < 4; i++) {
      const px = 16 + i * 126, pw = 94;
      const b = bills[i];
      // Vintage 1940s Parisian theater/concert poster sheet neatly recessed inside wide dark-green iron pilasters
      ctx.fillStyle = b.bg; ctx.fillRect(px, 28, pw, 200);
      ctx.fillStyle = b.hd; ctx.fillRect(px + 6, 36, pw - 12, 28);
      ctx.fillStyle = b.ac; ctx.fillRect(px + 10, 74, pw - 20, 62);
      ctx.fillStyle = 'rgba(28,24,20,0.52)';
      for (let r = 0; r < 4; r++) ctx.fillRect(px + 10, 148 + r * 16, pw - 20 - (r % 2) * 14, 6);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    return new THREE.MeshStandardMaterial({ color: 0xffffff, map: tex, roughness: 0.76, metalness: 0.06, name: 'paris:morris_posters' });
  };
  const morrisPosterMat = makeMorrisPosterMat();
  const morrisPts = [
    [76, 49], [148, 66], [202, 74], [242, 70], [312, 76], [356, 88.5],
    [130, 142], [174, 122], [202, 152], [336, 164],
    [274, 131], [374, 162], [377.5, 142.8],
  ];
  for (const [mx, mz] of morrisPts) {
    const mg = new THREE.Group();
    mg.position.set(mx, 0.16, mz);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.62, 0.56, 10), greenIronMat);
    base.position.y = 0.28; base.castShadow = true; mg.add(base);
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.48, 2.35, 12), morrisPosterMat);
    drum.position.y = 1.70; drum.castShadow = true; mg.add(drum);
    const eave = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.76, 0.24, 10), greenIronMat);
    eave.position.y = 2.94; eave.castShadow = true; mg.add(eave);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.58, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), greenIronMat);
    dome.position.y = 3.04; dome.castShadow = true; mg.add(dome);
    const fin = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.52, 6), greenIronMat);
    fin.position.y = 3.80; mg.add(fin);
    g.add(mg);
  }

  // --- 9b. OCCUPIED GROSS-PARIS KOMMANDANTUR COURTYARD (Hôtel Meurice Motor Yard: Sentry Box, Sandbags, Munitions Crates & Hedgehogs!) ---
  const hqPropColliders = [];
  // Wooden Wehrmacht sentry post box ("Schilderhaus") flanking the south gate (clear of Spy gate entry at x=261 & e8 patrol!)
  const sBox = new THREE.Group();
  sBox.position.set(257.6, 0.18, 89.0);
  const sBody = new THREE.Mesh(new THREE.BoxGeometry(1.10, 2.25, 1.10), woodOakMat);
  sBody.position.y = 1.12; sBody.castShadow = true; sBox.add(sBody);
  const sRoof = new THREE.Mesh(new THREE.ConeGeometry(0.95, 0.62, 4), darkIronMat);
  sRoof.position.y = 2.52; sRoof.rotation.y = Math.PI / 4; sRoof.castShadow = true; sBox.add(sRoof);
  g.add(sBox);
  hqPropColliders.push([257.6, 89.0, 0.75]);
  // Corner curved sandbag guard posts + munitions crate stacks tucked cleanly against Kommandantur walls!
  const hqCrates = [
    [248.4, 88.0, 0.5], [271.6, 88.2, -0.5],
    [248.5, 79.4, 0.0], [255.2, 79.4, 0.1], [267.8, 79.4, -0.1], [272.4, 79.4, 0.0],
  ];
  for (const [hx, hz, hry] of hqCrates) {
    const hg = new THREE.Group();
    hg.position.set(hx, 0.18, hz);
    hg.rotation.y = hry;
    const c1 = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.78, 0.85), woodOakMat);
    c1.position.set(-0.25, 0.39, 0); c1.castShadow = true; hg.add(c1);
    const c2 = new THREE.Mesh(new THREE.BoxGeometry(0.90, 0.66, 0.72), sandbagMat);
    c2.position.set(0.48, 0.33, 0.15); c2.castShadow = true; hg.add(c2);
    const c3 = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.54, 0.68), greenIronMat);
    c3.position.set(0.05, 1.02, -0.05); c3.rotation.y = 0.22; c3.castShadow = true; hg.add(c3);
    g.add(hg);
    hqPropColliders.push([hx, hz, 0.95]);
  }
  // Flanking grounded weathered-steel Czech hedgehogs just outside the Kommandantur south gate piers (cleanly clear of x=261 gate opening!)
  {
    const hqSteelMat = new THREE.MeshStandardMaterial({ color: 0x625d56, roughness: 0.54, metalness: 0.62, name: 'paris:hq_hedgehog_steel' });
    for (const hx of [256.0, 265.6]) {
      const hg = new THREE.Group();
      hg.position.set(hx, 0.16, 90.4);
      for (const rot of [[0.62, 0, 0.52], [-0.62, 0.52, 0], [0, -0.62, -0.52]]) {
        const beam = new THREE.Mesh(new THREE.BoxGeometry(0.11, 1.38, 0.11), hqSteelMat);
        beam.position.set(0, 0.50, 0);
        beam.rotation.set(...rot);
        beam.castShadow = true; beam.receiveShadow = true;
        hg.add(beam);
      }
      const gus = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.26, 0.26), hqSteelMat);
      gus.position.set(0, 0.50, 0); gus.castShadow = true; hg.add(gus);
      g.add(hg);
      hqPropColliders.push([hx, 90.4, 0.70]);
    }
  }
  // Olive-canvas Wehrmacht field dispatch canopy + map table + radio crates inside NE Kommandantur courtyard (clear of Spy door & e9!)
  {
    const oliveMat = new THREE.MeshStandardMaterial({ color: 0x4b533e, roughness: 0.90, name: 'paris:hq_canvas' });
    const cg = new THREE.Group();
    cg.position.set(264.4, 0.18, 79.4);
    for (const ox of [-1.25, 1.25]) {
      for (const oz of [-0.65, 0.65]) {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.35, 6), darkIronMat);
        pole.position.set(ox, 1.18, oz); cg.add(pole);
      }
    }
    const tarp = new THREE.Mesh(new THREE.BoxGeometry(2.85, 0.08, 1.65), oliveMat);
    tarp.position.set(0, 2.34, 0); tarp.rotation.x = 0.14; tarp.castShadow = true; cg.add(tarp);
    const tbl = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.76, 0.88), woodOakMat);
    tbl.position.set(0, 0.38, 0); tbl.castShadow = true; cg.add(tbl);
    const mapSheet = new THREE.Mesh(new THREE.BoxGeometry(1.10, 0.03, 0.62), whiteMat);
    mapSheet.position.set(-0.1, 0.78, 0); cg.add(mapSheet);
    g.add(cg);
    hqPropColliders.push([264.4, 79.4, 1.15]);
    // Sandbag defensive post beside central partition wall (clear of Spy x=261 lane & e8 z=86.2!)
    const sbG = new THREE.Group();
    sbG.position.set(259.2, 0.18, 82.0);
    for (let k = 0; k < 4; k++) {
      // (z-fighting fix 12-05: overlapping bags with their side faces in one plane: every other one ZF_STEP inside)
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.68 - (k % 2) * 2 * ZF_STEP, 0.34, 0.44), sandbagMat);
      b.position.set(0, 0.18 + (k % 2) * 0.28, -0.55 + k * 0.36); b.castShadow = true; sbG.add(b);
    }
    g.add(sbG);
    hqPropColliders.push([259.2, 82.0, 0.68]);
    // Round 22 Kommandantur courtyard military dressing (shot 09 — fills bare gravel courtyard cleanly clear of Spy x=261 lane, e8 z=86.2 & e9!)
    const hqExtraStacks = [
      [271.2, 82.6,  0.35], // East inner-wall ammo & sandbag post
      [261.2, 79.4, -0.15], // North inner-wall field radio & supply crates beside canopy
      [254.2, 88.0,  0.20], // South-west truck-yard sandbagged supply barrels (100% clear of demo_truck, Spy & corner crates!)
    ];
    for (const [ex, ez, ery] of hqExtraStacks) {
      const eg = new THREE.Group();
      eg.position.set(ex, 0.18, ez);
      eg.rotation.y = ery;
      const b1 = new THREE.Mesh(new THREE.BoxGeometry(1.10, 0.72, 0.78), woodOakMat);
      b1.position.set(-0.22, 0.36, 0); b1.castShadow = true; eg.add(b1);
      const b2 = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.86, 10), greenIronMat);
      b2.position.set(0.48, 0.43, 0.12); b2.castShadow = true; eg.add(b2);
      const b3 = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.36, 0.48), sandbagMat);
      b3.position.set(0.05, 0.88, -0.04); b3.castShadow = true; eg.add(b3);
      g.add(eg);
      hqPropColliders.push([ex, ez, 0.92]);
    }
    // Twin courtyard wrought-iron lamp standards framing the Kommandantur motor yard (100% clear of Spy & all patrols!)
    for (const [lx, lz] of [[259.6, 88.6], [248.4, 83.8]]) {
      const lg = new THREE.Group();
      lg.position.set(lx, 0.18, lz);
      const pl = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.09, 3.1, 8), greenIronMat);
      pl.position.y = 1.55; pl.castShadow = true; lg.add(pl);
      const ln = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.12, 0.44, 6), etoileLampGlass);
      ln.position.y = 3.25; lg.add(ln);
      g.add(lg);
      hqPropColliders.push([lx, lz, 0.40]);
    }
    // NW truck-yard supply tarp + munitions stack (clear of demo_truck 253.8,84.2 & e10 250,83.5!)
    const nwG = new THREE.Group();
    nwG.position.set(251.8, 0.18, 80.1);
    const c1 = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.78, 1.0), oliveMat);
    c1.position.y = 0.39; c1.castShadow = true; nwG.add(c1);
    const c2 = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.56, 0.72), woodOakMat);
    c2.position.set(0.15, 1.05, 0); c2.rotation.y = 0.24; c2.castShadow = true; nwG.add(c2);
    g.add(nwG);
    hqPropColliders.push([251.8, 80.1, 0.90]);
  }
  // Parvis Notre-Dame Wehrmacht sandbag watch-post & supply crates (clear of Kremer 392.5,139..146.5 & Sniper!)
  {
    const npG = new THREE.Group();
    npG.position.set(383.2, 0.14, 136.5);
    npG.rotation.y = -0.28;
    for (let k = 0; k < 5; k++) {
      const a = (k - 2) * 0.38;
      // (z-fighting fix 12-05: neighbouring bags of a course overlap with their tops in one plane: every other one's
      // top ZF_STEP lower, its bottom where it was)
      const dr = (k % 2) * ZF_STEP;
      const b1 = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.34 - dr, 0.42), sandbagMat);
      b1.position.set(Math.sin(a) * 1.15, 0.18 - dr * 0.5, Math.cos(a) * 1.15); b1.rotation.y = a; b1.castShadow = true; npG.add(b1);
      const b2 = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.34 - dr, 0.42), sandbagMat);
      b2.position.set(Math.sin(a) * 1.15, 0.50 - dr * 0.5, Math.cos(a) * 1.15); b2.rotation.y = a + 0.08; b2.castShadow = true; npG.add(b2);
    }
    const nc = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.68, 0.76), woodOakMat);
    nc.position.set(0, 0.34, -0.2); nc.castShadow = true; npG.add(nc);
    g.add(npG);
    hqPropColliders.push([383.2, 136.5, 1.25]);
  }

  // --- 10. REAL 3D WWII MILITARY & 1940 PARIS CIVILIAN VEHICLES (Official Shadow Six Vehicle Library!) ---
  const vehiclePlacements = [
    // Champs-Élysées & Place de l'Étoile (German garrison convoy, parked staff cars & circulating star traffic!)
    ['sdkfz251_c',        72.0,  37.5,  0.23, 'grey'],
    ['citroen11',         36.5,  32.4,  1.83, 'grey'],
    ['horch901',          47.1,  49.7,  0.21, 'grey_top'],
    ['citroen11',         63.9,  34.1, -1.71, 'grey'],
    ['r75_sidecar',       51.9,  22.1, -3.00, 'grey'],
    ['opel_blitz_cargo', 112.0,  47.5,  0.23, 'grey'],
    ['horch901',         124.0,  50.5,  0.23, 'grey_top'],
    ['citroen11',        166.5,  66.2, -2.91, 'grey'],
    ['kubelwagen',       188.0,  66.0,  0.23, 'grey_top'],
    ['r75_sidecar',       79.0,  46.5,  0.23, 'grey'],
    // Place de la Concorde & Rue de Rivoli (staff cars, Opel Blitz convoy trucks, motorcycles & civilian Traction Avants!)
    ['horch901',         207.5,  60.8,  0.15, 'grey'],
    ['opel_blitz_cargo', 238.0,  71.5, -0.08, 'grey'],
    ['horch901',         276.5,  74.2,  0.12, 'grey_top'],
    ['citroen11',        294.0,  73.5,  0.14, 'grey'],
    ['opel_blitz_cargo', 316.0,  77.2,  0.22, 'grey'],
    ['kubelwagen',       328.0,  81.2,  0.28, 'grey_top'],
    ['opel_blitz_tanker',344.0,  83.5,  0.34, 'grey'],
    ['r75_sidecar',      360.5,  90.5,  0.34, 'grey'],
    ['citroen11',        376.5,  98.0,  0.34, 'grey'],
    ['citroen11',        396.0, 104.0,  0.30, 'grey'],
    // Ave Friedland / North Louvre boulevard convoy vehicles + Kommandantur & Parvis Notre-Dame vehicles!
    ['opel_blitz_cargo', 298.0,  53.5,  0.22, 'grey'],
    ['kubelwagen',       310.0,  56.5,  0.22, 'grey_top'],
    ['horch901',         334.0,  61.5,  0.22, 'grey_top'],
    ['citroen11',        348.0,  65.0,  0.22, 'grey'],
    ['opel_blitz_cargo', 362.0,  68.5,  0.22, 'grey'],
    ['horch901',         306.0,  76.0,  0.18, 'grey'],
    ['r75_sidecar',      269.6,  80.5, -0.35, 'grey'],
    ['opel_blitz_cargo', 243.0,  81.5,  0.08, 'grey'],
    ['kubelwagen',       383.5, 147.8,  0.25, 'grey_top'],
    ['opel_blitz_cargo', 388.2, 142.8,  0.30, 'grey'],
    // Esplanade des Invalides & Champ de Mars perimeter (parked neatly along EAST curb so e_inv1 west-lane patrol is 100% clear!)
    ['opel_blitz_cargo', 186.2, 134.0,  1.52, 'grey'],
    ['opel_blitz_cargo', 186.8, 148.0,  1.52, 'grey'],
    ['kubelwagen',       186.8, 162.0,  1.52, 'grey'],
    ['horch901',         109.2, 176.8,  0.56, 'grey_top'],
    ['citroen11',         90.0, 206.0,  0.56, 'grey'],
    ['r75_sidecar',      128.0, 188.0,  0.56, 'grey'],
    // Left Bank: 7th Arr., Blvd Saint-Germain & Quartier Latin (parked neatly at curbs, clear of all tactical routes!)
    ['citroen11',        140.0, 143.5,  0.06, 'grey'],
    ['citroen11',        244.0, 135.0,  0.28, 'grey'],
    ['kubelwagen',       222.0, 128.0,  0.28, 'grey'],
    ['citroen11',        332.0, 165.2,  0.24, 'grey'],
    ['citroen11',        274.0, 187.5,  0.12, 'grey'],
    ['r75_sidecar',      378.0, 172.0,  0.22, 'grey'],
    ['citroen11',         44.0,  88.0,  1.72, 'grey'],
    // Additional period occupied-Paris street traffic populating Marais/Rivoli East (shot 15), Grenelle SW (shot 16) & Saint-Germain (shot 11)!
    ['opel_blitz_cargo', 385.0,  74.8,  0.24, 'grey'],
    ['citroen11',        404.0,  79.5,  0.24, 'grey'],
    ['horch901',         416.0, 111.0,  0.30, 'grey_top'],
    ['r75_sidecar',      369.5,  72.5,  0.24, 'grey'],
    ['citroen11',         54.0, 198.5, -1.02, 'grey'],
    ['horch901',          62.0, 182.5,  0.56, 'grey_top'],
    ['r75_sidecar',       46.5, 212.0, -1.02, 'grey'],
    ['citroen11',         14.0, 188.0, -0.96, 'grey'],
    ['citroen11',        276.0, 145.0,  0.22, 'grey'],
    ['r75_sidecar',      264.5, 141.5,  0.28, 'grey'],
    // Round 13 & 14 traffic + kerbside parked cars furnishing Champs-Élysées (02), Marais/Rivoli East (15), Trocadéro (03), Eiffel, Invalides (06), Concorde, Conciergerie (12), Quays (10, 11, 16)!
    ['citroen11',         55.5, 143.2, -0.95, 'grey'],
    ['horch901',         206.5, 118.5, -0.06, 'grey_top'],
    ['citroen11',         98.0,  49.8,  0.23, 'grey'],
    ['horch901',         118.0,  53.5,  0.23, 'grey_top'],
    ['opel_blitz_cargo', 162.0,  61.5,  0.23, 'grey'],
    ['citroen11',        129.0, 119.0, -0.14, 'grey'],
    ['citroen11',        326.0, 162.0,  0.24, 'grey'],
    // Champs-Élysées (shot 02) kerbside parked cars & two-way boulevard traffic!
    ['citroen11',         86.0,  41.5,  0.23, 'grey'],
    ['horch901',         104.0,  45.5,  0.23, 'grey_top'],
    ['citroen11',        130.5,  51.5,  0.23, 'grey'],
    ['r75_sidecar',      142.0,  54.5,  0.23, 'grey'],
    ['citroen11',         92.0,  51.5,  3.37, 'grey'],
    ['opel_blitz_cargo', 110.5,  52.8,  3.37, 'grey'],
    ['citroen11',        134.0,  61.0,  3.37, 'grey'],
    ['horch901',         154.0,  65.5,  3.37, 'grey_top'],
    ['citroen11',        176.5,  68.0,  3.37, 'grey'],
    ['r75_sidecar',      180.0,  62.5,  0.23, 'grey'],
    // Marais / Rue de Rivoli & Ave Friedland East (shot 15) kerbside parked cars & lively traffic!
    ['citroen11',        358.0,  71.5,  0.24, 'grey'],
    ['horch901',         376.0,  72.0,  3.38, 'grey_top'],
    ['citroen11',        394.0,  76.5,  0.24, 'grey'],
    ['opel_blitz_cargo', 416.0,  82.0,  3.38, 'grey'],
    ['r75_sidecar',      364.5,  84.5,  0.30, 'grey'],
    ['citroen11',        384.0,  92.0,  3.44, 'grey'],
    ['horch901',         368.0, 100.5,  0.30, 'grey_top'],
    ['citroen11',        387.5, 102.5,  3.44, 'grey'],
    ['r75_sidecar',      424.0, 112.0,  0.30, 'grey'],
    // Bare-apron & quay vehicles: Eiffel approach, Conciergerie Square (12), Invalides center (06), Concorde flanks, Quai du Louvre (10), Quai Malaquais, Grenelle & Passy (16)!
    ['citroen11',         83.0, 149.0,  0.56, 'grey'],
    ['horch901',          62.5, 191.5,  0.56, 'grey_top'],
    ['citroen11',        369.5, 136.5, -0.18, 'grey'],
    ['horch901',         182.8, 158.0, -0.08, 'grey_top'],
    ['citroen11',        190.0,  74.0,  0.22, 'grey'],
    ['horch901',         198.0,  62.0,  3.36, 'grey_top'],
    ['citroen11',        246.0,  76.0,  0.20, 'grey'],
    ['r75_sidecar',      236.5,  65.5,  3.34, 'grey'],
    ['citroen11',        222.0, 117.5, -0.18, 'grey'],
    ['citroen11',        316.0, 110.0, -0.18, 'grey'],
    ['horch901',         332.0, 112.0,  2.96, 'grey_top'],
    ['citroen11',        316.5, 134.8, -0.20, 'grey'],
    ['r75_sidecar',      336.0, 139.5,  2.94, 'grey'],
    ['citroen11',         27.5, 176.5, -0.96, 'grey'],
    ['citroen11',         66.0, 198.0, -1.00, 'grey'],
    ['horch901',          75.0, 204.0,  2.14, 'grey_top'],
    // Round 17–19 vehicles furnishing Place Vauban / Invalides Dome South (tile 31), west Esplanade (tile 22) & Marais top-left (15)!
    ['citroen11',        164.5, 224.0,  0.12, 'grey'],
    ['horch901',         179.0, 206.6, -0.08, 'grey_top'],
    ['citroen11',        172.0, 190.5,  1.48, 'grey'],
    ['citroen11',        143.0, 226.5,  0.14, 'grey'],
    ['citroen11',        151.0, 142.0,  0.14, 'grey'],
    ['citroen11',        189.0, 236.0,  0.10, 'grey'],
    ['citroen11',        353.0,  55.0,  0.22, 'grey'],
    ['horch901',         371.5,  64.5,  0.22, 'grey_top'],
    // ALL 8 SEINE BRIDGES POPULATED IN BOTH DIRECTIONS (exact flat arch crown height, staggered outer curbs with full OBB collision so commandos path cleanly around every bridge vehicle!)
    // 1) Pont d'Iéna (shot 03)
    ['citroen11',         54.50, 162.98,  0.593, 'grey',     3.90],
    ['horch901',          61.25, 162.46,  3.735, 'grey_top', 3.90],
    // 2) Pont de l'Alma (shot 05)
    ['citroen11',        113.20, 109.75,  1.309, 'grey',     4.18],
    ['horch901',         118.70, 114.07,  4.451, 'grey_top', 4.18],
    // 3) Pont Alexandre III (m15-concorde, 06)
    ['horch901',         175.10,  98.25,  1.501, 'grey_top', 4.00],
    ['citroen11',        179.68, 103.45,  4.643, 'grey',     4.00],
    // 4) Pont de la Concorde (shot 07 underpass & 08!)
    ['citroen11',        211.91,  95.26,  1.641, 'grey',     4.02],
    ['horch901',         215.71, 101.04,  4.782, 'grey_top', 4.02],
    // 5) Pont Royal (shots 11, 17, 18 — single staff car parked clear of central arch parapet silhouette & quay waypoints!)
    ['horch901',         280.46, 117.21,  4.939, 'grey_top', 3.90],
    // 6) Pont Neuf (shot 12!)
    ['citroen11',        352.17, 122.42,  1.780, 'grey',     4.58],
    ['opel_blitz_cargo', 355.35, 128.62,  4.922, 'grey',     4.58],
    ['r75_sidecar',      350.16, 131.91,  1.780, 'grey',     4.58],
    // 7) Pont au Change (shot 13!)
    ['r75_sidecar',      391.72, 117.10,  1.833, 'grey',     2.86],
    // 14 Moored wooden river skiffs ("rowboat") cleanly floating in open Seine water (>= 1.0 m oar-tip clearance from every concrete quay wall & clear of barges!)
    ['rowboat',           95.5, 115.2, -0.48, 'wood'],
    ['rowboat',          146.3,  99.2, -0.09, 'wood'],
    ['rowboat',          195.8, 104.2, -0.07, 'wood'],
    ['rowboat',          261.2, 105.2,  0.26, 'wood'],
    ['rowboat',          323.6, 118.0,  0.12, 'wood'],
    ['rowboat',          376.0, 116.8, -0.24, 'wood'],
    ['rowboat',           48.0, 184.5, -1.04, 'wood'],
    ['rowboat',          127.6, 114.2, -0.27, 'wood'],
    ['rowboat',          294.2, 121.0,  0.17, 'wood'],
    ['rowboat',          423.6, 167.2,  0.32, 'wood'],
    // Round 15 extra moored skiffs along Petit Bras (m15-notre-dame), Passy (16) & Cours Albert 1er (05)!
    ['rowboat',          382.0, 152.5,  0.40, 'wood'],
    ['rowboat',          417.6, 165.4,  0.32, 'wood'],
    ['rowboat',           14.2, 215.2, -0.86, 'wood'],
    ['rowboat',          101.4, 112.2, -0.48, 'wood'],
    // Round 15 kerbside parked 1940s cars along Quai de Montebello (m15-notre-dame), Quai de Passy (16) & Cours Albert 1er (05)!
    ['citroen11',        366.0, 158.0,  0.42, 'grey'],
    ['horch901',         416.0, 182.5,  0.30, 'grey_top'],
    ['citroen11',          6.0, 206.0, -0.96, 'grey'],
    ['horch901',          32.0, 172.0, -0.96, 'grey_top'],
    ['citroen11',         94.0, 100.0, -0.40, 'grey'],
    ['horch901',         136.0,  88.5, -0.20, 'grey_top'],
    ['citroen11',        152.0,  86.5, -0.14, 'grey'],
    // Round 16 parked car furnishing concorde bottom-right (Quai Anatole-France)!
    ['citroen11',        243.5, 123.5,  0.24, 'grey'],
  ];
  if (vehicleLibraryReady()) {
    world.staticDryHulls = world.staticDryHulls || [];
    // Shared crisp front-fascia detail materials for Opel Blitz trucks (readable grille, glass headlights, chrome bezels, WH plate even in street shadow!)
    const blitzGrilleTex = makeCanvasTex(128, 128, (ctx, w, h) => {
      ctx.fillStyle = '#24272a'; ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#9aa0a6'; ctx.lineWidth = 5; ctx.strokeRect(4, 4, w - 8, h - 8);
      for (let y = 14; y < h - 14; y += 9) {
        ctx.fillStyle = '#7e848c'; ctx.fillRect(10, y, w - 20, 4);
        ctx.fillStyle = '#141618'; ctx.fillRect(10, y + 4, w - 20, 4);
      }
      // Iconic Opel Blitz chrome diagonal badge across grille center
      ctx.strokeStyle = '#d4d8dc'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(w * 0.24, h * 0.52); ctx.lineTo(w * 0.56, h * 0.44); ctx.lineTo(w * 0.44, h * 0.56); ctx.lineTo(w * 0.76, h * 0.48); ctx.stroke();
    });
    const blitzPlateTex = makeCanvasTex(128, 36, (ctx, w, h) => {
      ctx.fillStyle = '#ddd8cc'; ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#1c1e20'; ctx.lineWidth = 3; ctx.strokeRect(2, 2, w - 4, h - 4);
      ctx.fillStyle = '#1a1c1e'; ctx.font = 'bold 20px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('WH 41892', w * 0.5, h * 0.53);
    });
    const blitzGrilleMat = new THREE.MeshStandardMaterial({ map: blitzGrilleTex, roughness: 0.42, metalness: 0.55, name: 'paris:blitz_grille' });
    const blitzChromeMat = new THREE.MeshStandardMaterial({ color: 0xbec4ca, roughness: 0.26, metalness: 0.78, name: 'paris:blitz_chrome' });
    const blitzLensMat   = new THREE.MeshStandardMaterial({ color: 0xeae6d8, emissive: 0x3a3628, emissiveIntensity: 0.45, roughness: 0.14, metalness: 0.18, name: 'paris:blitz_lens' });
    const blitzBumperMat = new THREE.MeshStandardMaterial({ color: 0x767c82, roughness: 0.52, metalness: 0.45, name: 'paris:blitz_bumper' });
    const blitzTipMat    = new THREE.MeshStandardMaterial({ color: 0xd8d4c8, roughness: 0.65, metalness: 0.05, name: 'paris:blitz_tip' });
    const blitzPlateMat  = new THREE.MeshStandardMaterial({ map: blitzPlateTex, roughness: 0.55, name: 'paris:blitz_plate' });
    const blitzClonedMats = new Map();
    const blitzReadyPromises = [];

    for (let i = 0; i < vehiclePlacements.length; i++) {
      const [asset, vx, vz, rotY, paint, deckY] = vehiclePlacements[i];
      if (!resolveVehicle(asset)) continue;
      const vis = createVehicleVisual(asset, { theater: 'temperate', seed: 1944 + i * 17, paint });
      if (!vis) continue;
      addVehicleReleaser(() => vis.dispose());
      const holder = new THREE.Group();
      // Empty moored wooden skiffs ride slightly lighter (+6 cm above WATER_LEVEL = -0.10) with their hull plan cut dry
      holder.position.set(vx, deckY != null ? deckY : (asset === 'rowboat' ? -0.04 : 0.04), vz);
      holder.rotation.y = Math.PI / 2 - rotY;
      holder.add(vis.object3d);

      // Keep shaded Opel Blitz trucks readable (run AFTER vis.ready resolves so GLB meshes are mounted!)
      if (asset === 'opel_blitz_cargo' || asset === 'opel_blitz_tanker') {
        const pBlitz = (vis.ready || Promise.resolve()).then(() => {
          vis.object3d.traverse((ch) => {
            if (!ch.isMesh || !ch.material || Array.isArray(ch.material)) return;
            const m = ch.material;
            const mn = m.name || '';
            if (/canvas|tarp|tire|tyre|rubber|glass|window/i.test(mn)) return;
            if (!blitzClonedMats.has(m.uuid)) {
              const cm = m.clone();
              if (/veh:black/i.test(mn)) {
                cm.color.setHex(0x4a5056);
                cm.roughness = 0.56;
              } else {
                // Dark Panzer-grey is baked in baseColorTexture; lift color + subtle map-tinted ambient fill so shaded hood/fenders stay crisp & readable!
                cm.color.setRGB(1.85, 1.92, 2.00);
                if (cm.map) {
                  cm.emissiveMap = cm.map;
                  cm.emissive = new THREE.Color(0x687078);
                  cm.emissiveIntensity = 0.48;
                }
                cm.roughness = 0.54;
              }
              cm.envMapIntensity = 1.75;
              blitzClonedMats.set(m.uuid, cm);
            }
            ch.material = blitzClonedMats.get(m.uuid);
          });
          // Measure bounds strictly in holder local space (independent of world position/rotation!)
          const bb = new THREE.Box3();
          const tmpV = new THREE.Vector3();
          holder.updateMatrixWorld(true);
          const invH = holder.matrixWorld.clone().invert();
          vis.object3d.traverse((ch) => {
            if (!ch.isMesh || !ch.geometry?.attributes?.position) return;
            if (!ch.geometry.boundingBox) ch.geometry.computeBoundingBox();
            const gbb = ch.geometry.boundingBox;
            const relM = invH.clone().multiply(ch.matrixWorld);
            for (const x of [gbb.min.x, gbb.max.x]) {
              for (const y of [gbb.min.y, gbb.max.y]) {
                for (const z of [gbb.min.z, gbb.max.z]) {
                  tmpV.set(x, y, z).applyMatrix4(relM);
                  bb.expandByPoint(tmpV);
                }
              }
            }
          });
          if (!bb.isEmpty()) {
            const fz = bb.max.z;
            const midX = 0.5 * (bb.min.x + bb.max.x);
            const halfW = 0.5 * (bb.max.x - bb.min.x);
            const fg = new THREE.Group();
            fg.name = 'paris:blitz_fascia';
            // Slatted chrome-framed radiator grille + Opel lightning emblem mounted cleanly on nose face
            const grille = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.78, 0.05), blitzGrilleMat);
            grille.position.set(midX, 1.24, fz - 0.02); fg.add(grille);
            // Twin round chrome-bezeled headlamps on front fenders
            for (const sgn of [-1, 1]) {
              const hx = midX + sgn * Math.min(0.76, halfW * 0.68);
              const shell = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.11, 0.18, 12), blitzChromeMat);
              shell.rotation.x = Math.PI * 0.5; shell.position.set(hx, 1.06, fz - 0.04); fg.add(shell);
              const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.03, 12), blitzLensMat);
              lens.rotation.x = Math.PI * 0.5; lens.position.set(hx, 1.06, fz + 0.055); fg.add(lens);
            }
            // Steel front bumper with white Wehrmacht blackout-convoy end tips + WH license plate cleanly proud of nose
            const bmpW = Math.min(2.04, halfW * 1.82);
            // (z-fighting fix 12-05: the white end tips' outer faces were flush with the bumper's ends: it is 2 × ZF_STEP shorter,
            // and its back face ZF_STEP in front of theirs, both lay on the nose plane)
            const bmp = new THREE.Mesh(new THREE.BoxGeometry(bmpW - 2 * ZF_STEP, 0.16, 0.10 - ZF_STEP), blitzBumperMat);
            bmp.position.set(midX, 0.60, fz + 0.05 + ZF_STEP * 0.5); fg.add(bmp);
            for (const sgn of [-1, 1]) {
              const tip = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.165, 0.11), blitzTipMat);
              tip.position.set(midX + sgn * (bmpW * 0.5 - 0.10), 0.60, fz + 0.055); fg.add(tip);
            }
            const plate = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.13, 0.03), blitzPlateMat);
            plate.position.set(midX, 0.61, fz + 0.115); fg.add(plate);
            holder.add(fg);
          }
        });
        blitzReadyPromises.push(pBlitz);
      }

      g.add(holder);
      if (asset === 'rowboat' && HULL_PLANS.rowboat) {
        world.staticDryHulls.push({ object3d: vis.object3d, plan: HULL_PLANS.rowboat });
      }
    }
    if (blitzReadyPromises.length) await Promise.all(blitzReadyPromises);
  }

  // --- 11. BLENDER HERO CITY PROPS: 8 Moored Seine Barges, 8 Newspaper Kiosks, 8 Concorde Statues + Charlemagne, 6 Horse Carts & 7 Wallace Fountains! ---
  const [bargeProto, kioskProto, statueProto, cartProto, wallaceProto] = await Promise.all([
    loadParisGLB('paris_barge.glb'),
    loadParisGLB('paris_kiosk.glb'),
    loadParisGLB('paris_statue_monument.glb'),
    loadParisGLB('paris_horse_cart.glb'),
    loadParisGLB('wallace_fountain.glb'),
  ]);
  const placeClone = (proto, x, y, z, rotY, scale = 1.0) => {
    const m = proto.clone(true);
    m.position.set(x, y, z);
    m.rotation.y = rotY;
    if (scale !== 1.0) m.scale.setScalar(scale);
    g.add(m);
  };

  // 13 Moored 1940s Parisian River Barges ("Péniches") cleanly moored off the stone quay walls (>= 0.35 m clearance from concrete wall face, open center channel!)
  const bargeCoords = [
    [ 40.0, 182.0,  0.96],  // SW Right Bank downstream of Pont d'Iéna
    [ 22.0, 206.0,  0.98],  // Far SW Right Bank downstream toward Grenelle
    [ 86.4, 118.4,  0.52],  // Right Bank upstream of Pont d'Iéna
    [ 98.0, 127.0,  0.56],  // Left Bank Quai Branly upstream of Pont d'Iéna
    [134.8, 100.3,  0.24],  // Right Bank between Pont de l'Alma & Pont Alexandre III
    [153.8, 109.2,  0.12],  // Left Bank opposite Grand Palais
    [195.0,  95.6,  0.08],  // Right Bank between Pont Alexandre III & Pont de la Concorde (shifted +2.2 m S so north gunwale sits cleanly in WATER)
    [252.4, 111.5, -0.24],  // Left Bank Quai Anatole-France
    [243.6, 100.2, -0.22],  // Right Bank Quai des Tuileries
    [309.7, 115.6, -0.18],  // Right Bank Quai du Louvre
    [330.3, 128.4, -0.22],  // Left Bank Quai Malaquais
    [370.1, 116.6,  0.22],  // Grand Bras north quay west of La Conciergerie
    [422.0, 126.5, -0.28],  // Grand Bras north quay beside Notre-Dame
  ];
  // Float barges at y = +0.02 (scale 0.78): keel at -0.41 (31 cm draft below WATER_LEVEL = -0.10), red antifouling belt cleanly at waterline
  for (const [bx, bz, ry] of bargeCoords) placeClone(bargeProto, bx, 0.02, bz, ry, 0.78);

  // 12 Parisian Octagonal Newspaper Kiosks ("Kiosques à Journaux") with varied dome/body patinas & 1944 poster wraps (ZERO identical kiosk clones!)
  const kioskPts = [
    [88.0, 49.0, 0.2], [150, 55.2, 0.2], [204, 80, 0.1], [238, 80, 0.0],
    [101.5, 171.5, 0.55], [174, 146, 0.0], [268, 146, 0.2], [358, 162, 0.25],
    [388.0, 81.5, 0.24], [58.0, 194.5, -1.0], [427.5, 157.5, -0.30], [36.5, 160.2, -1.02],
    [345.2, 114.2, -0.18], // Quai du Louvre east kiosk (furnishes shot 10!)
    [163.5, 206.5,  0.08], // Round 18 Place Vauban kiosk (tile 31!)
    [193.5, 235.5,  0.08], // Round 18 Invalides South / Breteuil kiosk (tile 31 bottom-right!)
    [395.0,  65.5,  0.22], // Round 18 Marais upper-center square kiosk (shot 15!)
  ];
  const kioskThemes = [
    { body: 0x1c3d2c, trim: 0x8f2c24, dome: 0x455852 }, // classic Paris racing-green + burgundy banner
    { body: 0x264438, trim: 0x2a466b, dome: 0x56645e }, // weathered verdigris-sage + French-blue poster wrap
    { body: 0x2f3b32, trim: 0x9c7228, dome: 0x3b4846 }, // dark charcoal-green + warm ochre poster band
    { body: 0x223828, trim: 0x6e4434, dome: 0x4c5e50 }, // deep bronze-green + terracotta trim
  ];
  kioskPts.forEach(([kx, kz, ry], ki) => {
    const m = kioskProto.clone(true);
    const th = kioskThemes[ki % kioskThemes.length];
    m.traverse((ch) => {
      if (!ch.isMesh || !ch.material) return;
      const nm = (ch.material.name || '').toLowerCase();
      if (nm.includes('green') || nm.includes('paris_green')) {
        ch.material = ch.material.clone(); ch.material.color.setHex(th.body);
      } else if (nm.includes('awning') || nm.includes('terracotta') || nm.includes('red')) {
        ch.material = ch.material.clone(); ch.material.color.setHex(th.trim);
      } else if (nm.includes('zinc') || nm.includes('roof') || nm.includes('lead')) {
        ch.material = ch.material.clone(); ch.material.color.setHex(th.dome);
      }
    });
    m.position.set(kx, 0.16, kz);
    m.rotation.y = ry;
    m.scale.setScalar(0.84 + (ki % 3) * 0.03);
    g.add(m);
  });

  // Diverse Textured 3D Antique Leather Book Stacks, Open Folios & Framed Sepia Paris Engravings across ALL Bouquiniste Stands!
  const bouqSpecs = [
    [260.0, 120.5, 16 * Math.PI / 180, false],
    [267.5, 122.4, 16 * Math.PI / 180, false],
    [296.8, 128.6, 16 * Math.PI / 180, false],
    [303.0, 130.0, 16 * Math.PI / 180, false],
    // Round 14 extra Quai du Louvre (shot 10!) & Quai Malaquais (m15-left-bank!) full green book-box stands with unique colorful books & prints!
    [314.0, 111.5,  10 * Math.PI / 180, true],
    [324.0, 113.0,  10 * Math.PI / 180, true],
    [336.0, 114.6,  10 * Math.PI / 180, true],
    [316.0, 130.5,  14 * Math.PI / 180, true],
    [330.0, 133.5,  14 * Math.PI / 180, true],
    // Round 15 Bouquiniste stands furnishing Quai de Montebello/St-Michel (m15-notre-dame bottom), Quai de Passy (16 top-left) & Cours Albert 1er (05 top)!
    [362.0, 150.0,  26 * Math.PI / 180, true],
    [376.0, 160.0,  22 * Math.PI / 180, true],
    [406.0, 173.5,  18 * Math.PI / 180, true],
    [422.0, 178.5,  18 * Math.PI / 180, true],
    [ 12.0, 204.0, -54 * Math.PI / 180, true],
    [ 28.0, 184.0, -54 * Math.PI / 180, true],
    [ 38.0, 170.0, -54 * Math.PI / 180, true],
    [ 90.0, 108.5, -24 * Math.PI / 180, true],
    [102.0, 102.5, -20 * Math.PI / 180, true],
    [132.0,  93.5, -12 * Math.PI / 180, true],
    [148.0,  91.0,  -8 * Math.PI / 180, true],
    // Round 16 Bouquiniste stands furnishing 07 left quay, concorde bottom-right (Quai Anatole-France), 18 top quay (Quai des Tuileries) & 16 top-left (Quai de Passy)!
    [206.5, 109.4,   4 * Math.PI / 180, true],
    [229.5, 113.5,  14 * Math.PI / 180, true],
    [241.0, 116.0,  14 * Math.PI / 180, true],
    [250.0, 118.2,  14 * Math.PI / 180, true],
    [255.0,  97.0,  14 * Math.PI / 180, true],
    [265.0,  99.6,  14 * Math.PI / 180, true],
    [ 18.5, 195.5, -54 * Math.PI / 180, true],
    // Round 18 Bouquiniste stand furnishing 17 top-right quay (Quai des Tuileries east of Pont Royal!)
    [291.0, 105.8,  14 * Math.PI / 180, true],
  ];
  const bouqBoxTex = makeCanvasTex(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#1b3f29'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(10,24,15,0.55)'; ctx.lineWidth = 4;
    ctx.strokeRect(8, 8, w - 16, h - 16);
    ctx.strokeStyle = 'rgba(72,116,84,0.28)'; ctx.lineWidth = 2;
    ctx.strokeRect(14, 14, w - 28, h - 28);
    // Subtle vertical panel seam & aged paint brush wear
    ctx.fillStyle = 'rgba(8,20,12,0.28)'; ctx.fillRect(w * 0.5 - 2, 12, 4, h - 24);
    for (let i = 0; i < 180; i++) {
      ctx.fillStyle = i % 3 === 0 ? 'rgba(92,74,48,0.12)' : 'rgba(14,32,20,0.14)';
      ctx.fillRect((i * 47) % w, (i * 71) % h, 6, 3);
    }
  });
  const bouqBoxMat = new THREE.MeshStandardMaterial({ map: bouqBoxTex, roughness: 0.68, metalness: 0.16, name: 'paris:bouq_box_green' });
  bouqSpecs.forEach(([bx, bz, rot, buildBox], bi) => {
    const bg = new THREE.Group();
    bg.position.set(bx, 0.0, bz);
    bg.rotation.y = -rot;
    if (buildBox) {
      for (const ox of [-0.95, 0.95]) {
        const body = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.96, 0.62), bouqBoxMat);
        body.position.set(ox, 0.48, 0); body.castShadow = true; body.receiveShadow = true; bg.add(body);
        const trim = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.032, 0.65), darkIronMat);
        trim.position.set(ox, 0.986, 0); bg.add(trim);
        const lid = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.56, 0.05), bouqBoxMat);
        lid.position.set(ox, 1.24, -0.30); lid.rotation.x = -0.22; lid.castShadow = true; bg.add(lid);
      }
    }
    // Two open green box compartments per stand: multi-book leather stacks, open folios & framed sepia Paris prints!
    for (let slot = 0; slot < 8; slot++) {
      const ox = -1.55 + slot * 0.44;
      const mod = (slot + bi) % 4;
      if (mod === 0) {
        addFramedPrint(bg, ox, 1.22, -0.14, -0.26, ((slot % 3) - 1) * 0.07, slot + bi);
      } else if (mod === 2 && slot % 2 === 0) {
        addOpenFolio(bg, ox, 1.01, 0.05, ((slot % 3) - 1) * 0.12);
      } else {
        const cnt = 2 + ((slot * 3 + bi) % 3);
        addBookStack(bg, ox, 1.01, 0.04, cnt, slot * 5 + bi, ((slot % 3) - 1) * 0.14);
      }
    }
    g.add(bg);
  });

  // Place de la Concorde: ALL 8 Monumental Seated French-City Statues on the octagonal perimeter (slimmed & pushed cleanly outward so obelisk & fountains breathe!)
  const statuePts = [];
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
    const sx = 218.5 + Math.cos(a) * (concR + 1.35);
    const sz = 70.5 + Math.sin(a) * (concR + 1.35);
    placeClone(statueProto, sx, 0.04, sz, -a + Math.PI / 2, 0.42);
    statuePts.push([sx, sz]);
  }
  // Charlemagne Monument on Parvis Notre-Dame SW terrace + Twin Esplanade des Invalides Entrance Plinths!
  placeClone(statueProto, 381.0, 0.04, 143.5, 0.31, 0.80);
  placeClone(statueProto, 174.0, 0.04, 168.0, 0.0,  0.66);
  placeClone(statueProto, 193.0, 0.04, 168.0, 0.0,  0.66);
  statuePts.push([381.0, 143.5], [174.0, 168.0], [193.0, 168.0]);

  // 15 Wooden 1940s Horse-Drawn Supply Carts ("Charrettes") on side-streets, plazas & quays — cleanly clear of blocks & routes!
  const cartPts = [
    [124, 144.8, 0.1], [250, 150, 0.25], [341, 166.5, 0.25],
    [352, 110, 0.2], [148, 116, 0.15], [70, 196, 0.56],
    [208.5, 82.5, 0.12], [186, 166, 1.48], [300.5, 106.5, -0.18], [383.5, 139.0, 0.25],
    // Extra carts furnishing Marais/Rivoli East (15), Grenelle SW (16), Saint-Germain (11), Concorde, Notre-Dame, Eiffel, Invalides & Passy!
    [378.0, 77.5, 0.22], [408.0, 106.5, 0.28], [58.0, 203.0, -0.95], [286.0, 150.0, 0.22], [405.0, 152.5, -0.30],
    [235.5, 86.0, -0.20], [318.0, 154.5, 0.24],
    [96.5, 149.5, 0.56], [179.0, 162.5, -0.08], [186.0, 78.5, -0.20], [16.0, 184.0, -0.96],
    // Round 18–19 carts furnishing Tile 31 bottom-left & bottom-right boulevard + Shot 15 Marais square!
    [146.5, 232.0, 0.14], [197.5, 237.0, 0.12], [400.5, 68.5, 0.24],
  ];
  for (const [cx, cz, ry] of cartPts) placeClone(cartProto, cx, 0.04, cz, ry, 0.92);

  // Additional Parisian Réverbère Street Lamps framing bare aprons (Eiffel plaza, Trocadéro, Concorde/Quai d'Orsay, Invalides central avenue, Conciergerie Square, Quai du Louvre & Parvis Notre-Dame!)
  const apronLampPts = [
    [65.5, 174.5], [75.5, 163.5], [86.5, 173.5], [76.5, 184.5],
    [40.5, 152.5], [39.5, 154.0], [45.5, 148.5], [47.5, 154.0],
    [194.5, 117.0], [204.0, 115.0], [231.5, 84.5], [239.0, 87.5],
    // (fix round: the Parvis lamp at the planter's end stood 0.2 m off it and read as rising out of its soil; 0.45 m on)
    [164.0, 122.0], [174.0, 134.0], [391.5, 145.5], [402.4, 149.6],
    // Round 14 lamp rows: Invalides central esplanade (06), Conciergerie Square (12), Quai du Louvre (10), Concorde NW & Grenelle/Passy quays (16)!
    [176.5, 124.0], [177.2, 138.0], [178.0, 152.0], [189.0, 124.0], [189.5, 138.0], [190.2, 152.0],
    [362.5, 134.0], [368.5, 134.5], [308.0, 108.5], [320.0, 110.2], [332.0, 112.0], [344.0, 113.8],
    [188.0, 68.0], [199.0, 74.0], [248.0, 84.0], [56.0, 196.0], [46.0, 212.0], [26.5, 179.0], [14.0, 192.0],
    // Round 15 quay lamps along Quai de Montebello (m15-notre-dame), Quai de Passy (16) & Cours Albert 1er (05)!
    [356.5, 148.0], [372.5, 158.0], [386.5, 166.5], [404.0, 173.5], [418.0, 178.5], [434.0, 183.5],
    [10.0, 207.5], [22.0, 192.5], [36.0, 173.0],
    [88.0, 109.5], [104.0, 102.0], [126.0, 95.5], [142.0, 92.0], [158.0, 89.5],
    // Round 16 quay lamps along 07 left quay, concorde bottom-right, 18 top quay & 16 top-left!
    [204.5, 110.5], [228.0, 113.0], [239.0, 116.2], [250.0, 119.5],
    [252.5,  97.0], [262.5,  99.5], [272.0, 102.0],
    [ 14.0, 200.5], [ 27.0, 183.5], [ 33.5, 175.0],
    // Round 17–19 lamps furnishing Place Vauban / Invalides Dome South (tile 31), west Esplanade (tile 22) & Marais top-left/top-center (shot 15)!
    [153.5, 217.5], [164.5, 206.5], [173.0, 198.5], [185.0, 198.5], [149.0, 144.5], [156.5, 145.5],
    [168.5, 188.5], [172.5, 194.0], [143.5, 235.5], [161.5, 237.5],
    [168.0, 234.5], [179.0, 235.5], [185.0, 234.5], [191.5, 234.0], [198.5, 234.5],
    [355.5,  58.0], [370.0,  65.5], [386.5,  69.5], [401.5,  73.0],
  ];
  for (const [lx, lz] of apronLampPts) {
    const lg = new THREE.Group();
    lg.position.set(lx, 0.08, lz);
    const bs = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.16, 0.72, 8), greenIronMat);
    bs.position.y = 0.36; bs.castShadow = true; lg.add(bs);
    const pl = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.075, 2.95, 8), greenIronMat);
    pl.position.y = 2.15; pl.castShadow = true; lg.add(pl);
    const ln = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.12, 0.46, 6), etoileLampGlass);
    ln.position.y = 3.82; lg.add(ln);
    const cp = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.22, 6), greenIronMat);
    cp.position.y = 4.16; lg.add(cp);
    g.add(lg);
  }

  // Additional open-square sandbag watch-posts & supply crate clusters (Concorde NW, Invalides, Louvre Forecourt, Champ de Mars)
  const crateG = new THREE.BoxGeometry(0.95, 0.72, 0.78);
  const sandG  = new THREE.BoxGeometry(0.86, 0.36, 0.46);
  const sandGLow = new THREE.BoxGeometry(0.86, 0.36 - ZF_STEP, 0.46);   // (every other bag of a course: see below)
  for (const [sx, sz, ry] of [
    [204.0, 65.0, 0.35], [233, 84, -0.2], [176, 166, 0.05], [190, 118, 0.05],
    [295.0, 99.5, 0.2], [348.5, 105.0, 0.25], [44, 160, 0.55], [122, 206, 0.56],
  ]) {
    const nest = new THREE.Group();
    nest.position.set(sx, 0.04, sz);
    nest.rotation.y = -ry;
    for (let k = 0; k < 5; k++) {
      const a = (k - 2) * 0.38;
      // (z-fighting fix 12-05: neighbouring bags of a course overlap with their tops in one plane: every other one's
      // top ZF_STEP lower, its bottom where it was)
      const dr = (k % 2) * ZF_STEP;
      const b1 = new THREE.Mesh(dr ? sandGLow : sandG, sandbagMat);
      b1.position.set(Math.sin(a) * 1.45, 0.18 - dr * 0.5, Math.cos(a) * 1.45);
      b1.rotation.y = a; b1.castShadow = true; nest.add(b1);
      const b2 = new THREE.Mesh(dr ? sandGLow : sandG, sandbagMat);
      b2.position.set(Math.sin(a) * 1.45, 0.52 - dr * 0.5, Math.cos(a) * 1.45);
      b2.rotation.y = a + 0.08; b2.castShadow = true; nest.add(b2);
    }
    const c1 = new THREE.Mesh(crateG, woodOakMat); c1.position.set(-0.4, 0.36, -0.2); c1.castShadow = true; nest.add(c1);
    const c2 = new THREE.Mesh(crateG, woodOakMat); c2.position.set(0.55, 0.36, -0.35); c2.rotation.y = 0.28; c2.castShadow = true; nest.add(c2);
    const c3 = new THREE.Mesh(crateG, woodOakMat); c3.position.set(0.05, 1.04, -0.28); c3.rotation.y = -0.18; c3.castShadow = true; nest.add(c3);
    g.add(nest);
  }

  // 8 Additional Wallace Fountains across Champ de Mars, Invalides, Concorde, Champs-Élysées, Marais, 7th Arr. & Square du Bac
  const wallacePts = [
    [96.5, 190.5], [174, 134], [201.5, 68.5], [136, 62], [352, 98], [142, 152], [326, 164.5], [279.8, 167.2],
  ];
  for (const [wx, wz] of wallacePts) placeClone(wallaceProto, wx, 0.16, wz, 0, 1.0);

  // --- 11b. ROUND 15 WORKING SEINE QUAYSIDE PROPS: Cargo Crates, Banded Oak Wine Barrels, Cast-Iron Mooring Bollards & 1940s Anglers ---
  // Furnishes the full length of Quai de Montebello/St-Michel (m15-notre-dame bottom), Quai de Passy (16 top-left) & Cours Albert 1er (05 top)!
  {
    const barrelMat = new THREE.MeshStandardMaterial({ color: 0x5c3c24, roughness: 0.86, name: 'paris:wine_barrel' });
    const tarpMat   = new THREE.MeshStandardMaterial({ color: 0x6f6856, roughness: 0.92, name: 'paris:cargo_tarp' });
    const barrelGeo = new THREE.CylinderGeometry(0.32, 0.30, 0.84, 10);
    const hoopBGeo  = new THREE.CylinderGeometry(0.335, 0.335, 0.05, 10);
    const quayCargoSpots = [
      // Quai de Montebello / St-Michel (m15-notre-dame bottom!)
      [354.0, 146.5, 0.44], [384.0, 164.5, 0.36], [414.0, 176.5, 0.30], [432.0, 182.0, 0.30],
      // Quai de Passy Right Bank (shot 16 top-left!)
      [  8.0, 210.0, -0.96], [ 20.0, 195.0, -0.96], [ 34.0, 176.0, -0.96],
      // Cours Albert 1er / Quai de New-York (shot 05 top!)
      [ 96.0, 105.5, -0.40], [124.0,  96.5, -0.22], [140.0,  92.5, -0.16], [156.0,  90.0, -0.12],
      // Round 16 cargo crates & wine barrels furnishing 07 left quay, concorde bottom-right, 18 top quay & 16 top-left!
      [202.0, 109.8,  0.06], [215.8, 110.2,  0.12], [234.5, 115.0,  0.24], [248.5, 121.0,  0.24],
      [250.5,  96.0,  0.24], [260.0,  98.4,  0.24], [270.0, 101.0,  0.24],
      [ 27.0, 184.5, -0.96],
      // Round 18 cargo cluster furnishing 17 top-right quay (Quai des Tuileries east of Pont Royal!)
      [289.2, 103.8,  0.22],
    ];
    for (const [qx, qz, qry] of quayCargoSpots) {
      const qg = new THREE.Group();
      qg.position.set(qx, 0.08, qz);
      qg.rotation.y = qry;
      const c1 = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.78, 0.84), woodOakMat);
      c1.position.set(-0.34, 0.39, 0); c1.castShadow = true; c1.receiveShadow = true; qg.add(c1);
      const c2 = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.56, 0.68), tarpMat);
      c2.position.set(-0.28, 1.04, -0.04); c2.rotation.y = 0.22; c2.castShadow = true; qg.add(c2);
      for (const [bx, bz] of [[0.52, -0.22], [0.56, 0.34]]) {
        const br = new THREE.Mesh(barrelGeo, barrelMat);
        br.position.set(bx, 0.42, bz); br.castShadow = true; qg.add(br);
        for (const hy of [0.22, 0.62]) {
          const hp = new THREE.Mesh(hoopBGeo, darkIronMat);
          hp.position.set(bx, hy, bz); qg.add(hp);
        }
      }
      g.add(qg);
      hqPropColliders.push([qx, qz, 0.90]);
    }

    // 44 Cast-iron Parisian mooring bollards ("bornes d'amarrage") spaced every ~8-10 m along the Seine quay parapets (block: 0)
    const bollPts = [];
    const addBollLine = (x0, z0, x1, z1, step = 9.0) => {
      const L = Math.hypot(x1 - x0, z1 - z0);
      const n = Math.max(2, Math.round(L / step));
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        bollPts.push([x0 + (x1 - x0) * t, z0 + (z1 - z0) * t]);
      }
    };
    addBollLine(352, 141, 376, 157, 8.5);
    addBollLine(378, 158, 405, 171, 8.5);
    addBollLine(407, 171.5, 438, 182, 8.5);
    addBollLine(4, 217, 46, 161, 9.5);
    addBollLine(82, 114, 108, 101, 9.0);
    addBollLine(122, 97, 168, 89.5, 9.5);
    // Round 16 mooring bollards along 07 left quay, concorde bottom-right & 18 top quay!
    addBollLine(196, 108.5, 211, 107.2, 7.5);
    addBollLine(226, 111.0, 254, 117.5, 7.5);
    addBollLine(250,  97.2, 274, 103.5, 7.5);
    addBollLine(285.5, 106.0, 294.0, 107.8, 4.2); // Round 18 bollards on 17 top-right quay!
    const bPostG = new THREE.CylinderGeometry(0.14, 0.19, 0.44, 8);
    const bCapG  = new THREE.SphereGeometry(0.16, 8, 6);
    const imBP = new THREE.InstancedMesh(bPostG, darkIronMat, bollPts.length);
    const imBC = new THREE.InstancedMesh(bCapG, darkIronMat, bollPts.length);
    imBP.castShadow = true;
    bollPts.forEach(([bx, bz], i) => {
      dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1);
      dummy.position.set(bx, 0.28, bz); dummy.updateMatrix(); imBP.setMatrixAt(i, dummy.matrix);
      dummy.position.set(bx, 0.50, bz); dummy.updateMatrix(); imBC.setMatrixAt(i, dummy.matrix);
    });
    imBP.instanceMatrix.needsUpdate = imBC.instanceMatrix.needsUpdate = true;
    g.add(imBP, imBC);

    // Seated 1940s Parisian Seine Anglers ("Pêcheurs à la ligne") — mounted via photorealistic MPFB2 characters below
    g.userData._anglerWickerMat = new THREE.MeshStandardMaterial({ color: 0xbda778, roughness: 0.86, name: 'paris:angler_wicker' });
    g.userData._anglerRodMat = new THREE.MeshStandardMaterial({ color: 0x8e7444, roughness: 0.78, name: 'paris:bamboo_rod' });
    g.userData._anglerSpots = [
      // Quai de Montebello facing north over Petit Bras (m15-notre-dame bottom!)
      [368.5, 152.5,  2.75], [381.0, 160.2,  2.80], [409.0, 171.8,  2.86], [428.5, 178.2,  2.86],
      // Quai de Passy facing SE over SW Seine (shot 16 top-left!)
      [ 14.5, 206.5, -0.60], [ 27.5, 189.0, -0.60],
      // Cours Albert 1er facing south over Seine (shot 05 top!)
      [ 92.5, 108.5,  0.35], [134.5,  94.8,  0.14], [150.5,  91.8,  0.10],
      // Round 16 anglers furnishing 07 left quay, concorde bottom-right, 18 top quay & 16 top-left!
      [204.0, 108.2,  3.06], [227.5, 111.8,  2.92], [239.0, 114.6,  2.92], [248.5, 117.0,  2.92],
      [257.5,  98.8, -0.24], [267.5, 101.4, -0.24],
      [  6.5, 214.0, -0.60], [ 36.0, 177.5, -0.60],
      // Round 18 angler furnishing 17 top-right quay (Quai des Tuileries east of Pont Royal!)
      [289.2, 106.4, -0.22],
    ];
  }

  // --- 12. 1940s OCCUPIED PARIS CIVILIAN PEDESTRIANS & STROLLING PAIRS (150+ vibrant figures, 1.80-2.00m heroic isometric scale, bright shot-18 1940s coat palette, block: 0!) ---
  const civSpots = [
    // Round 15 strolling pedestrians & couples along Quai de Montebello (m15-notre-dame), Quai de Passy (16) & Cours Albert 1er (05)!
    [359.5, 151.0,  0.4], [360.5, 151.6, -2.5], [373.0, 159.5,  0.3], [379.5, 162.5, -1.8],
    [390.5, 168.0,  0.6], [391.5, 168.4,  3.0], [402.5, 173.0, -0.4], [412.5, 176.8,  1.2],
    [420.0, 179.0,  0.5], [421.1, 179.4, -2.4], [430.5, 182.5, -0.6],
    [ 10.5, 205.5, -0.8], [ 18.0, 196.5,  0.5], [ 19.0, 195.8, -2.4], [ 30.5, 180.5,  0.9], [ 39.5, 168.5, -1.2],
    [ 89.0, 107.0,  0.3], [ 97.5, 103.5, -2.2], [106.0, 100.5,  0.4], [126.0,  94.5,  1.5],
    [134.0,  92.5, -0.5], [135.1,  92.2,  2.6], [146.5,  90.2,  0.2], [158.0,  88.5, -1.4],
    // Round 16 strolling pedestrians & couples furnishing 07 left quay, concorde bottom-right, 18 top quay & 16 top-left!
    [205.5, 111.5,  0.3], [206.5, 111.8, -2.6], [214.0, 111.8,  1.2], [228.5, 115.2, -0.5],
    [235.5, 117.2,  0.6], [236.5, 117.6, -2.3], [242.5, 118.2,  1.4], [247.5, 119.5, -0.8], [251.5, 120.5, 2.2],
    [253.5,  96.2,  0.4], [254.5,  96.6, -2.5], [259.5,  97.4,  1.6], [265.5,  98.8, -0.6], [266.5,  99.2, 2.5], [271.5, 100.4, -1.4],
    [  7.5, 208.5,  0.6], [ 14.5, 198.5, -2.1], [ 17.0, 193.5,  0.4], [ 23.0, 185.0, -1.2], [ 28.5, 179.0, 2.4], [ 34.0, 172.5, -0.5],
    // Round 17–19 strolling pedestrians furnishing Place Vauban / Invalides Dome South & bottom boulevard (tile 31), west Esplanade (22), Marais top-left (15) & Pont Royal NE quay (17)!
    [156.5, 207.5,  0.4], [157.5, 208.0, -2.5], [162.0, 216.5,  1.2], [159.0, 223.0, -0.6],
    [170.5, 192.5,  0.5], [169.5, 190.0, -2.0], [145.5, 229.5,  0.4], [153.5, 236.5, -1.8], [160.5, 236.0,  1.1],
    [174.5, 198.5,  0.5], [184.5, 199.5, -2.2], [174.0, 203.0,  1.6], [184.0, 202.5, -0.9],
    [167.5, 235.0,  0.3], [173.5, 235.5, -2.1], [182.5, 234.5,  0.8], [185.0, 234.0, -0.7], [188.0, 234.0, -1.6], [192.0, 236.5,  2.4], [196.5, 235.0,  2.2],
    [153.5, 148.5,  0.3], [155.5, 144.0, -2.1],
    [356.5,  56.5,  0.4], [360.0,  59.5, -2.4], [364.5,  61.5,  1.2], [367.5,  62.5, -0.8],
    [382.0,  69.5,  0.6], [387.5,  71.5, -2.2], [391.5,  70.0,  1.4], [397.5,  71.0, -0.5], [401.0,  71.5,  2.3],
    [287.0, 102.8,  0.5], [289.5, 103.8, -2.2],
    // Marais / Rue de Rivoli & Ave Friedland East (shot 15 — doubled sidewalk life!)
    [364.0, 91.2, 0.3], [365.1, 91.6, 3.1], [378.5, 95.5, 0.2], [386.0, 79.0, 2.8],
    [396.5, 81.5, -0.4], [397.4, 82.0, 2.2], [408.5, 102.0, 0.6], [352.0, 71.5, 1.4],
    [360.0, 75.5, 0.4], [361.1, 75.9, -2.5], [372.0, 75.0, 1.8], [381.0, 80.5, -0.6],
    [390.0, 75.0, 0.2], [400.2, 81.8, 2.9], [401.2, 82.2, -0.4], [412.0, 85.0, 1.2],
    [369.0, 97.5, -1.2], [380.2, 99.8, 0.8], [390.8, 104.5, 2.4], [405.0, 107.0, -0.5],
    // Grenelle SW Quays & Ave de Suffren + Right Bank Passy SW quay (shot 16 — lively quays!)
    [62.5, 189.0, -0.9], [63.4, 189.7, 2.1], [55.5, 199.5, 0.5], [61.5, 198.0, 1.8],
    [68.0, 186.5, -0.6], [50.0, 211.5, 0.8], [28.5, 180.5, 0.4], [25.0, 176.6, -2.5],
    [53.0, 204.0, 1.1], [61.0, 204.5, -1.8], [71.0, 200.0, 0.6], [19.0, 184.0, -0.5], [29.0, 169.0, 2.1],
    // Pont Royal / Blvd Saint-Germain / Square Voltaire / Street Detail (shots 11, 18, m15-street-detail, m15-marais-variety!)
    [262.0, 137.0, 0.4], [263.1, 137.4, 3.0], [271.5, 148.0, 1.2], [283.5, 152.5, -1.5],
    [256.5, 127.0, 0.2], [136.0, 142.5, 0.3], [137.1, 142.8, 3.1], [148.0, 145.5, -0.8],
    [131.5, 139.0, 1.4], [143.5, 143.5, -2.1], [126.5, 137.5, 0.5],
    [343.5, 176.5, 0.2], [344.5, 177.2, 2.7], [345.5, 177.6, -0.5],
    // Quai du Louvre (shot 10!), Quai Malaquais (m15-left-bank!) & Conciergerie Square (shot 12!)
    [310.0, 110.5, 0.4], [311.1, 110.9, -2.4], [322.0, 112.0, 1.6], [334.0, 113.5, -0.5], [343.0, 114.8, 2.1],
    [312.0, 131.5, -0.3], [322.0, 133.5, 2.2], [333.0, 136.0, 0.6],
    [364.5, 134.0, 0.5], [365.5, 134.5, -2.3], [369.0, 129.5, 1.4], [368.5, 134.0, -0.8], [374.5, 138.0, 2.6],
    [370.0, 108.2, 0.7], [374.5, 106.4, -2.1], [354.8, 151.8, -0.8],
    // Notre-Dame Parvis west facade promenade (shot 13!) & Square Jean-XXIII promenade (shot 14!)
    [386.5, 136.5, 0.4], [389.5, 136.8, -1.8], [391.5, 139.0, 1.2], [392.8, 144.8, -0.6],
    [390.8, 146.2, 2.2], [387.8, 146.0, 0.5], [394.5, 148.8, -1.4], [396.5, 146.5, 0.9],
    [393.5, 145.5, 0.6], [398.5, 148.0, -2.2], [399.5, 150.5, 1.1],
    [408.5, 152.5, 0.4], [409.5, 153.0, 3.2], [420.5, 156.5, -0.3], [429.0, 157.5, 1.6], [435.5, 149.0, 2.4],
    // Place de l'Étoile circular star promenade & radial avenue mouths (shot 01!)
    [69.5, 39.5, 1.4], [66.5, 47.5, 2.2], [59.5, 53.8, 2.8], [50.0, 56.0, 3.1],
    [40.2, 53.5, -2.5], [33.2, 46.5, -1.8], [30.2, 36.2, -1.2], [33.8, 25.8, -0.5],
    [41.2, 19.2, 0.3], [51.0, 16.5, 0.9], [60.8, 19.8, 1.6], [67.8, 27.8, 2.1],
    // Eiffel Tower Esplanade, Trocadéro Terrace (03), Champ de Mars (04, HUD), Invalides Central Esplanade (06), Concorde Surroundings & Champs-Élysées (02 — doubled!)
    [71.5, 180.5, 0.8], [82.0, 169.0, -2.4], [83.0, 169.8, 0.5], [88.0, 160.0, 1.4], [69.0, 185.0, -0.6],
    [41.2, 152.5, -0.8], [41.0, 156.5, 2.1], [48.0, 154.0, -1.5], [37.0, 157.0, 0.6],
    [94.0, 179.5, 0.5], [105.0, 188.5, -2.5], [116.5, 196.0, 0.6], [99.0, 183.5, -1.2], [111.0, 191.5, 2.1],
    [139.0, 128.5, 0.2], [144.5, 131.0, -1.8],
    [166.5, 125.0, 0.6], [171.5, 131.5, -2.2], [172.3, 131.8, 1.0],
    [179.5, 132.0, 0.4], [189.2, 134.0, -2.5], [179.5, 146.0, 1.1], [189.6, 147.0, -1.2], [181.0, 156.0, 0.8], [189.4, 162.0, -2.1],
    [196.5, 116.5, 0.2], [206.0, 115.0, -2.6], [232.0, 86.0, 0.5], [240.0, 85.0, -1.9],
    [191.0, 77.0, 0.4], [192.0, 77.6, -2.4], [201.0, 71.0, 1.6], [241.5, 84.5, -0.8], [245.5, 84.8, 2.2],
    [208.5, 78.5, 0.4], [209.5, 79.0, 3.1], [229.5, 75.5, -1.2],
    // Champs-Élysées west (shot 02!) sidewalks & promenades — lively boulevard!
    [82.5, 38.5, 0.3], [83.6, 38.9, -2.6], [94.0, 44.5, 0.2], [103.0, 42.5, 1.8], [109.0, 43.2, -2.8],
    [122.0, 52.0, 0.2], [123.1, 52.5, -2.4], [133.5, 48.8, 0.3], [140.0, 51.0, 2.5], [148.0, 58.0, -0.5],
    [156.0, 55.5, 1.2], [165.5, 59.0, -2.8], [172.0, 60.0, 0.4], [100.0, 55.0, -1.1], [128.0, 62.5, 0.8],
    [299.0, 99.5, 0.5], [299.8, 100.3, 2.9],
    // ALL 8 SEINE BRIDGE DECK SIDEWALKS POPULATED (exact scaled arch crown height per bridge!)
    // Pont d'Iéna (03)
    [ 56.78, 158.18, 0.593, 3.90], [ 59.43, 159.96, 3.735, 3.90], [ 62.66, 162.15, 0.593, 3.90],
    [ 53.92, 163.85, 3.735, 3.90], [ 57.40, 166.19, 0.593, 3.90],
    // Pont de l'Alma (05)
    [118.11, 107.81, 1.309, 4.18], [118.94, 110.90, 4.451, 4.18], [119.95, 114.67, 1.309, 4.18],
    [112.23, 110.21, 4.451, 4.18], [113.32, 114.27, 1.309, 4.18],
    // Pont Alexandre III (m15-concorde, 06)
    [180.29,  97.19, 1.501, 4.00], [180.51, 100.38, 4.643, 4.00], [180.79, 104.27, 1.501, 4.00],
    [174.06,  98.43, 4.643, 4.00], [174.36, 102.62, 1.501, 4.00],
    // Pont de la Concorde (07 underpass & 08!)
    [217.19,  94.93, 1.641, 4.02], [216.97,  98.12, 4.782, 4.02], [216.70, 102.01, 1.641, 4.02],
    [210.85,  95.29, 4.782, 4.02], [210.56,  99.48, 1.641, 4.02],
    // Pont Royal (11, 17, 18!)
    [282.88, 111.40, 1.798, 3.90], [282.16, 114.52, 4.939, 3.90], [281.28, 118.32, 1.798, 3.90],
    [276.56, 110.76, 4.939, 3.90], [275.62, 114.86, 1.798, 3.90],
    // Pont Neuf (12!)
    [357.33, 124.13, 1.780, 4.58], [356.66, 127.26, 4.922, 4.58], [355.85, 131.08, 1.780, 4.58],
    [351.00, 123.61, 4.922, 4.58], [350.13, 127.71, 1.780, 4.58],
    // Pont au Change & Pont au Double (13!)
    [396.58, 116.33, 1.833, 2.86], [395.60, 120.00, 4.974, 2.86], [391.09, 117.13, 1.833, 2.86],
    [396.00, 156.78, 1.850, 2.86], [394.96, 160.43, 4.992, 2.86], [390.49, 157.49, 1.850, 2.86],
  ];
  // Photorealistic MPFB2 walking civilians & seated anglers are mounted below once world.grid & colliders are stamped.

  // Register ALL living-city obstacle footprints on world._m15Colliders, stamp exact OBB/disc colliders onto world.grid,
  // AND register every solid in world.bodySolids so commandos & enemies physically path around and NEVER clip any vehicle,
  // bridge truck, planter, fountain, stall, café table, bouquiniste box, kiosk, cart, statue, bench, or tree!
  const VEHICLE_OBB_DIMS = {
    opel_blitz_cargo:  [6.3, 2.4],
    opel_blitz_tanker: [6.3, 2.4],
    sdkfz251_c:        [5.9, 2.2],
    horch901:          [4.9, 1.9],
    citroen11:         [4.8, 1.9],
    kubelwagen:        [3.8, 1.6],
    r75_sidecar:       [2.4, 1.7],
  };
  const colliders = [];
  for (const [rx, rz] of etoileRefugePts) colliders.push({ kind: 'refuge', x: rx, z: rz, r: 1.55, block: 2 });
  for (const [bx, bz] of etoileBollardPts) colliders.push({ kind: 'bollard', x: bx, z: bz, r: 0.35, block: 1 });
  for (const p of treePts) colliders.push({ kind: 'tree', x: p.x, z: p.z, r: 0.50, block: 2 });
  for (const p of benchPts) colliders.push({ kind: 'bench', x: p.x, z: p.z, r: 0.72, block: 1 });
  for (const [mx, mz, ry] of marketStalls) {
    colliders.push({ kind: 'stall', x: mx, z: mz, h: ry, hl: 1.38, hw: 0.62, r: 1.38, block: 2 });
  }
  for (const tp of tablePts) {
    colliders.push({ kind: 'cafe_table', x: tp.x, z: tp.z, r: 0.60, block: 1 });
  }
  for (const [bx, bz, rot, buildBox] of bouqSpecs) {
    if (!buildBox) continue; // bouq_1..4 are already solid STRUCTURES
    colliders.push({ kind: 'bouquiniste', x: bx, z: bz, h: rot, hl: 1.86, hw: 0.36, r: 1.86, block: 1 });
  }
  // Checkpoints have TWO flanking sandbag bunkers at ±3.4 m with an open carriageway in the center!
  for (const [cx, cz, ry] of checkpoints) {
    const ca = Math.cos(ry), sa = Math.sin(ry);
    for (const sgn of [-3.4, 3.4]) {
      colliders.push({ kind: 'checkpoint', x: cx - sa * sgn, z: cz + ca * sgn, r: 1.05, block: 1 });
    }
  }
  for (const [mx, mz] of morrisPts) colliders.push({ kind: 'morris', x: mx, z: mz, r: 0.68, block: 2 });
  // ALL street AND bridge-deck vehicles get exact rotated OBB collision (block: 2) on world.grid & world.bodySolids!
  // (pboat underpass ignores block on bridge cells via vehicle.js:863, and diving Marine uses grid.underpass first.)
  for (const [asset, vx, vz, rotY, , deckY] of vehiclePlacements) {
    if (asset === 'rowboat') {
      colliders.push({ kind: 'skiff', asset, x: vx, z: vz, r: 1.6, block: 0 });
      continue;
    }
    const [vl, vw] = VEHICLE_OBB_DIMS[asset] || [4.8, 1.9];
    colliders.push({
      kind: 'vehicle', asset, x: vx, z: vz, h: rotY, hl: vl / 2, hw: vw / 2,
      r: Math.hypot(vl / 2, vw / 2), onBridge: deckY != null, block: 2,
    });
  }
  for (const [bx, bz] of bargeCoords) colliders.push({ kind: 'barge', x: bx, z: bz, r: 4.2, block: 0 });
  for (const [kx, kz] of kioskPts) colliders.push({ kind: 'kiosk', x: kx, z: kz, r: 1.25, block: 2 });
  for (const [sx, sz] of statuePts) colliders.push({ kind: 'statue', x: sx, z: sz, r: 1.20, block: 2 });
  for (const [cx, cz] of cartPts) colliders.push({ kind: 'cart', x: cx, z: cz, r: 1.25, block: 1 });
  for (const [wx, wz] of wallacePts) colliders.push({ kind: 'wallace', x: wx, z: wz, r: 0.65, block: 2 });
  for (const [hx, hz, hr] of hqPropColliders) colliders.push({ kind: 'hq_prop', x: hx, z: hz, r: hr, block: 2 });
  // Place de la Concorde twin fountains + all octagonal park fountain basins + sculpted limestone planters & Trocadéro basin
  {
    const concA = -(13 * Math.PI) / 180;
    for (const sz of [-5.95, 5.95]) {
      colliders.push({
        kind: 'fountain',
        x: 218.5 + sz * Math.sin(concA),
        z: 70.5 + sz * Math.cos(concA),
        r: 2.65, block: 2,
      });
    }
  }
  for (const b of (world._m15FountainBasins || [])) {
    colliders.push({ kind: 'fountain', x: b.x, z: b.z, r: b.r + 0.32, block: 2 });
  }
  for (const s of (world._m15GroundSolids || [])) {
    colliders.push({ ...s, r: s.r ?? Math.hypot(s.hl, s.hw) });
  }
  world._m15Colliders = colliders;

  // Stamp REAL gameplay colliders onto world.grid AND world.bodySolids for all 123 Parisian city blocks + every vehicle, bridge vehicle, fountain, planter & prop!
  if (world.grid && !world._m15GridCollidersStamped) {
    world._m15GridCollidersStamped = true;
    for (const poly of PARIS_ILOT_POLYS) {
      world.grid.fillPoly(poly, 'block', 2);
    }
    const extraSolids = [];
    for (let idx = 0; idx < colliders.length; idx++) {
      const c = colliders[idx];
      if (!(c.block > 0)) continue;
      if (c.hl != null && c.hw != null) {
        world.grid.fillOrientedRect(c.x, c.z, c.hl * 2, c.hw * 2, c.h ?? 0, 'block', c.block);
        extraSolids.push({ owner: `m15:${c.kind}:${idx}`, R: { x: c.x, z: c.z, h: c.h ?? 0, hl: c.hl, hw: c.hw, top: c.block >= 2 ? 2.0 : 1.0 } });
      } else {
        world.grid.fillCircle(c.x, c.z, c.r, 'block', c.block);
        extraSolids.push({ owner: `m15:${c.kind}:${idx}`, R: { x: c.x, z: c.z, r: c.r, top: c.block >= 2 ? 2.0 : 1.0 } });
      }
    }
    const mergedSolids = [];
    for (const o of world.bodySolids?.list || []) {
      if (!o.gone && !String(o.owner || '').startsWith('m15:')) mergedSolids.push({ owner: o.owner, R: o.R });
    }
    mergedSolids.push(...extraSolids);
    setStaticSolids(world, mergedSolids);
    warmAvoidMasks(world);
  }

  world.scene.add(g);
  world._m15LivingCity = g;

  try {
    await buildParisRealCivilians(world, g, civSpots, g.userData._anglerSpots || [], {
      woodOakMat,
      wickerMat: g.userData._anglerWickerMat || woodOakMat,
      rodMat: g.userData._anglerRodMat || woodOakMat,
    });
  } catch (err) {
    console.warn('[m15] photorealistic civilian build failed', err);
  }
}

/** Mapping of mission structure id → Blender Paris GLB file + conformal scale adjustment. */
export const PARIS_GLB_SWAPS = [
  // 10 Hero Real-Paris Monuments at exact conformal WGS-84 positions (1 map m = 12.2 real Paris m)
  ['arc_de_triomphe',     'arc_de_triomphe.glb',        { scale: 0.92 }],
  ['trocadero_palace',    'trocadero_palace.glb',       {}],
  ['eiffel_tower',        'eiffel_tower.glb',           { scale: 0.90 }],
  ['ecole_militaire',     'ecole_militaire.glb',        {}],
  ['concorde_obelisk',    'concorde_obelisk.glb',       { scale: 1.0 }],
  ['kommandantur',        'haussmann_kommandantur.glb', { scale: 0.92 }],
  ['louvre_palace',       'louvre_palace.glb',          { scale: 1.04 }],
  ['invalides_dome',      'invalides_dome.glb',         { scale: 1.12 }],
  ['conciergerie',        'conciergerie.glb',           { scale: 0.78 }],
  ['notre_dame',          'notre_dame.glb',             { scale: 0.68 }],
  ['cafe_seine',          'haussmann_corner_cafe.glb',  { scale: 0.88 }],
  // 8 Real Parisian stone arch Seine bridges (exact bank-to-bank perpendicular spans, +1.5 m solid masonry abutments on BOTH quays!)
  ['pont_iena',           'pont_paris_3arch.glb',       { rotY: Math.PI / 2, scale: 0.800 }],
  ['pont_alma',           'pont_paris_3arch.glb',       { rotY: Math.PI / 2, scale: 0.860 }],
  ['pont_alexandre',      'pont_paris_3arch.glb',       { rotY: Math.PI / 2, scale: 0.810 }],
  ['pont_concorde',       'pont_paris_3arch.glb',       { rotY: Math.PI / 2, scale: 0.820 }],
  ['pont_cite',           'pont_paris_3arch.glb',       { rotY: Math.PI / 2, scale: 0.785 }],
  ['pont_neuf',           'pont_paris_3arch.glb',       { rotY: Math.PI / 2, scale: 0.975 }],
  ['pont_change',         'pont_paris_1arch.glb',       { rotY: Math.PI / 2, scale: 1.050 }],
  ['pont_double',         'pont_paris_1arch.glb',       { rotY: Math.PI / 2, scale: 1.080 }],
  // Iconic 1940s Paris street props
  ['metro_latin',         'metro_entrance.glb',         {}],
  ['wallace_1',           'wallace_fountain.glb',       {}],
  ['wallace_2',           'wallace_fountain.glb',       {}],
  ['bouq_1',              'bouquiniste_stall.glb',      {}],
  ['bouq_2',              'bouquiniste_stall.glb',      {}],
  ['bouq_3',              'bouquiniste_stall.glb',      {}],
  ['bouq_4',              'bouquiniste_stall.glb',      {}],
];

/**
 * Mount the 3 in-map bespoke Parisian city-block chunks + the outer horizon apron GLB & high-res weathered cobble pads.
 */
async function buildParisUrbanApron(world) {
  if (!HAS_DOM || !world?.scene) return;
  const group = new THREE.Group();
  group.name = 'm15:paris_urban_apron';

  const apronPBR = makeParisApronCobblePBR();
  const paveMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, ...apronPBR, normalScale: new THREE.Vector2(1.4, 1.4),
    roughness: 1.0, metalness: 0.04, name: 'paris:apron_cobble',
  });
  antiTile(paveMat, { kind: 'shift', macro: 1.5 });

  const addPad = (x0, x1, z0, z1, y = 0.01) => {
    const w = x1 - x0, d = z1 - z0;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), paveMat);
    m.rotation.x = -Math.PI / 2;
    m.position.set((x0 + x1) * 0.5, y, (z0 + z1) * 0.5);
    m.receiveShadow = true;
    group.add(m);
  };
  // North apron (z = -200..0.0) — strictly disjoint from West/East aprons so zero coplanar overlap!
  addPad(-200, 660, -200, 0.0);
  // South apron (z = 240.0..420) — split cleanly around SW Seine exit!
  addPad(28, 660, 240.0, 420);
  addPad(-200, -22, 240.0, 420);
  // West Right Bank apron (north of SW Seine exit, disjoint from North apron)
  addPad(-200, 0.0, 0.0, 226.0);
  const addPolyPad = (pts, y = 0.01) => {
    const sh = new THREE.Shape();
    pts.forEach(([px, pz], idx) => {
      if (idx === 0) sh.moveTo(px, -pz);
      else sh.lineTo(px, -pz);
    });
    sh.closePath();
    const geo = new THREE.ShapeGeometry(sh);
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 220, uv.getY(i) / 126);
    const m = new THREE.Mesh(geo, paveMat);
    m.rotation.x = -Math.PI / 2;
    m.position.y = y;
    m.receiveShadow = true;
    group.add(m);
  };
  // East Right Bank apron (strictly x >= 440, north of Grand Bras continuation [440,127]->[660,207]!)
  addPolyPad([[440.0, 0.0], [440.0, 126.8], [660.0, 206.5], [660.0, 0.0]]);
  // East Île de la Cité & Île Saint-Louis terrace (strictly x >= 440, zero protrusion into Square Jean-XXIII, leaving Grand Bras & Petit Bras FFT water open!)
  // (z-fighting fix 12-05: its south corner, past z = 240, lay in the South apron's plane: cut on the apron's edge)
  addPolyPad([[440.0, 137.4], [440.0, 168.6], [654.6, 240.0], [660.0, 240.0], [660.0, 210.8]]);
  // East Left Bank apron (strictly x >= 440, south of Petit Bras continuation [440,180]->[628.8,240], disjoint from South apron!)
  addPolyPad([[440.0, 180.4], [440.0, 240.0], [628.8, 240.0]]);

  // Horizon Parisian Boulevard Grid on outer apron (textured 1944 Parisian cobble carriageways & bitumen sidewalks — staggered Y per corridor so crossing boulevards NEVER Z-fight!)
  const roadApronMat = new THREE.MeshStandardMaterial({
    color: 0xb8b4ac, ...apronPBR, normalScale: new THREE.Vector2(1.2, 1.2), roughness: 0.92, metalness: 0.02, name: 'paris:apron_boulevard',
  });
  const walkApronMat = parisMaterial('paris_sidewalk_pave');
  let apronRoadIdx = 0;
  const addApronRoad = (x0, z0, x1, z1, rw = 9.0) => {
    const idx = apronRoadIdx++;
    const L = Math.hypot(x1 - x0, z1 - z0);
    const ang = -Math.atan2(z1 - z0, x1 - x0);
    const sw = new THREE.Mesh(new THREE.PlaneGeometry(L, rw + 4.4), walkApronMat);
    sw.rotation.x = -Math.PI / 2; sw.rotation.z = ang;
    sw.position.set(0.5 * (x0 + x1), 0.022 + idx * 0.0025, 0.5 * (z0 + z1));
    sw.receiveShadow = true; group.add(sw);
    const rd = new THREE.Mesh(new THREE.PlaneGeometry(L, rw), roadApronMat);
    rd.rotation.x = -Math.PI / 2; rd.rotation.z = ang;
    rd.position.set(0.5 * (x0 + x1), 0.068 + idx * 0.0025, 0.5 * (z0 + z1));
    rd.receiveShadow = true; group.add(rd);
  };
  // NE / North horizon Haussmann boulevard grid (top-right & north edge of m15-overview!)
  addApronRoad(310, -2, 580, 72, 9.6);
  addApronRoad(380, -70, 580, 16, 8.8);
  addApronRoad(440, 88, 580, 124, 8.6);
  addApronRoad(440, 120, 580, 158, 8.6);
  addApronRoad(220, -110, 480, -34, 9.2);
  addApronRoad(320, -140, 355, 2, 7.6);
  addApronRoad(420, -140, 465, 118, 8.2);
  addApronRoad(500, -120, 535, 130, 8.0);
  // North-West & South horizon avenue continuations
  addApronRoad(56, 0, 82, -135, 8.2);
  addApronRoad(155, -2, 185, -135, 7.8);
  addApronRoad(294, 240, 315, 365, 8.4);
  addApronRoad(185, 240, 198, 365, 8.4);
  addApronRoad(60, 275, 520, 345, 9.0);

  // Procedural zero-byte multi-story Parisian Haussmann window-bay & cornice facade materials for far-horizon apron blocks (breaks up flat low-poly skyline masses!)
  const farFacadeCache = new Map();
  const getFarSkylineFacadeMat = (origMat) => {
    const nm = (origMat?.name || '').toLowerCase();
    const tones = {
      stone_limestone: ['#d6cab2', '#b8ab92', 11],
      stone_pale:      ['#ddd4c0', '#beb4a0', 17],
      stone_warm:      ['#d2bf9e', '#b29e7e', 23],
      stone_aged:      ['#bfb49e', '#9c927e', 29],
      plaster_cream:   ['#d9ccb4', '#b8aa92', 31],
      plaster_grey:    ['#b8b3a8', '#969186', 37],
      plaster_ochre:   ['#cca878', '#a8865c', 41],
      plaster_rose:    ['#c4947c', '#9e725c', 43],
    };
    const key = Object.keys(tones).find((k) => nm.includes(k));
    if (!key) return origMat;
    if (farFacadeCache.has(key)) return farFacadeCache.get(key);
    const [baseHex, shadeHex, sd] = tones[key];
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 512;
    const g = cv.getContext('2d');
    const Rf = makeRng(1944600 + sd * 97);
    g.fillStyle = baseHex; g.fillRect(0, 0, 512, 512);
    // Subtle vertical building-bay & ashlar tone variation so wide blocks break into distinct Parisian facades!
    const nBays = 8;
    const bayW = 512 / nBays;
    for (let bx = 0; bx < nBays; bx++) {
      g.fillStyle = bx % 3 === 0 ? 'rgba(60,52,40,0.08)' : bx % 2 === 1 ? 'rgba(255,250,238,0.07)' : 'rgba(92,82,66,0.05)';
      g.fillRect(bx * bayW, 0, bayW, 512);
      // Subtle vertical party-wall / pilaster shadow line between neighboring Haussmann lots
      if (bx === 0 || bx === 4) {
        g.fillStyle = 'rgba(42,36,28,0.22)';
        g.fillRect(bx * bayW, 0, 4, 512);
      }
    }
    // 4 stories of crisp recessed tall French windows, dark shutters, balcony shadow bands & pale string-courses!
    const nFloors = 4;
    const flH = 512 / nFloors;
    for (let fy = 0; fy < nFloors; fy++) {
      const y0 = fy * flH;
      // Continuous pale limestone floor cornice + crisp shadow reveal underneath
      g.fillStyle = 'rgba(244,238,224,0.62)'; g.fillRect(0, y0 + 2, 512, 8);
      g.fillStyle = 'rgba(46,40,32,0.34)';    g.fillRect(0, y0 + 10, 512, 5);
      // 2nd & 4th floor wrought-iron filante balcony band
      if (fy === 1 || fy === 3) {
        g.fillStyle = 'rgba(28,32,36,0.52)';
        g.fillRect(0, y0 + flH - 22, 512, 14);
      }
      for (let bx = 0; bx < nBays; bx++) {
        const x0 = bx * bayW;
        const wx = x0 + 16, ww = bayW - 32;
        const wy = y0 + 24, wh = flH - 42;
        // Subtle open wooden shutters flanking alternating bays
        if ((bx + fy) % 2 === 0) {
          g.fillStyle = Rf() < 0.5 ? 'rgba(66,76,84,0.56)' : 'rgba(84,90,74,0.48)';
          g.fillRect(wx - 9, wy + 2, 8, wh - 2);
          g.fillRect(wx + ww + 1, wy + 2, 8, wh - 2);
        }
        // Deep shadowed window reveal & dark blue-grey Parisian glass with pale French mullion cross
        g.fillStyle = '#182430'; g.fillRect(wx, wy, ww, wh);
        g.fillStyle = Rf() < 0.25 ? '#3c4a56' : '#263848';
        g.fillRect(wx + 3, wy + 4, ww - 6, wh - 7);
        g.fillStyle = 'rgba(220,214,200,0.52)';
        g.fillRect(wx + ww * 0.5 - 1.5, wy + 2, 3, wh - 4);
        g.fillRect(wx + 2, wy + wh * 0.48, ww - 4, 2.5);
        // Pale stone window sill & lintel cap
        g.fillStyle = 'rgba(238,230,214,0.68)';
        g.fillRect(wx - 3, wy - 4, ww + 6, 4);
        g.fillRect(wx - 2, wy + wh, ww + 4, 4);
      }
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(0.32, 0.32);
    tex.anisotropy = 8;
    const fm = new THREE.MeshStandardMaterial({
      color: 0xffffff, map: tex, roughness: 0.90, metalness: 0.02, name: `paris:far_facade_${key}`,
    });
    farFacadeCache.set(key, fm);
    return fm;
  };

  // Load 3 in-map bespoke Parisian city-block chunks + 6 regional outer horizon apron chunks (in 3 clean batches to keep peak RAM low!)
  const chunkFiles = [
    'paris_ilots_west.glb', 'paris_ilots_central.glb', 'paris_ilots_east.glb',
    'paris_ilots_apron_nw.glb', 'paris_ilots_apron_ne.glb',
    'paris_ilots_apron_sw.glb', 'paris_ilots_apron_se.glb',
    'paris_ilots_apron_w.glb', 'paris_ilots_apron_e.glb',
  ];
  for (let b = 0; b < chunkFiles.length; b += 3) {
    const slice = chunkFiles.slice(b, b + 3);
    const meshes = await Promise.all(slice.map((f) => loadParisGLB(f)));
    for (let j = 0; j < meshes.length; j++) {
      const idx = b + j;
      const m = meshes[j];
      m.name = `paris:${slice[j].replace('.glb', '')}`;
      m.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = idx < 3; // In-map blocks cast crisp shadows; far-horizon apron uses full directional N·L shading & receives shadows for fast WebGL2!
        o.receiveShadow = true;
        if (idx >= 3 && o.material) {
          o.material = Array.isArray(o.material) ? o.material.map(getFarSkylineFacadeMat) : getFarSkylineFacadeMat(o.material);
        }
      });
      if (slice[j] === 'paris_ilots_east.glb') {
        // Replace the flat sticker shop-window decal at the Marais Charcuterie (r42-01) with a true 3D recessed vitrine showcase (0 GLB bytes!)
        m.updateMatrixWorld(true);
        const vA = new THREE.Vector3(), vB = new THREE.Vector3(), vC = new THREE.Vector3();
        const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), fn = new THREE.Vector3();
        let bestQuad = null, bestD2 = 16.0;
        m.traverse((o) => {
          if (!o.isMesh || !o.geometry?.attributes?.position) return;
          const mName = (o.material?.name || o.name || '').toLowerCase();
          if (!mName.includes('glass_shop')) return;
          const pos = o.geometry.attributes.position;
          const idxAttr = o.geometry.index;
          const count = idxAttr ? idxAttr.count : pos.count;
          const getV = (k, out) => out.fromBufferAttribute(pos, idxAttr ? idxAttr.getX(k) : k).applyMatrix4(o.matrixWorld);
          for (let ti = 0; ti + 5 < count; ti += 6) {
            // Check 2-triangle quad center & bounds nearest Charcuterie storefront (432.29, 1.12, 72.17)
            let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9, minZ = 1e9, maxZ = -1e9;
            for (let k = 0; k < 6; k++) {
              getV(ti + k, vA);
              if (vA.x < minX) minX = vA.x; if (vA.x > maxX) maxX = vA.x;
              if (vA.y < minY) minY = vA.y; if (vA.y > maxY) maxY = vA.y;
              if (vA.z < minZ) minZ = vA.z; if (vA.z > maxZ) maxZ = vA.z;
            }
            const cx = 0.5 * (minX + maxX), cy = 0.5 * (minY + maxY), cz = 0.5 * (minZ + maxZ);
            const d2 = (cx - 431.4) ** 2 + (cz - 72.6) ** 2;
            if (cy > 0.3 && cy < 2.2 && d2 < bestD2) {
              getV(ti, vA); getV(ti + 1, vB); getV(ti + 2, vC);
              e1.subVectors(vB, vA); e2.subVectors(vC, vA); fn.crossVectors(e1, e2).normalize();
              if (Math.abs(fn.y) < 0.3) {
                bestD2 = d2;
                bestQuad = {
                  cx, cy, cz,
                  vw: Math.hypot(maxX - minX, maxZ - minZ),
                  vh: maxY - minY,
                  nx: fn.x, nz: fn.z,
                };
              }
            }
          }
        });
        if (bestQuad) {
          const { cx, cy, cz, vw, vh, nx, nz } = bestQuad;
          const depth = 0.34;
          const vit = new THREE.Group();
          vit.name = 'paris:charcuterie_3d_vitrine';
          vit.position.set(cx, cy, cz);
          vit.rotation.y = Math.atan2(nx, nz);

          // Warm cream Parisian ceramic-tiled back wall with warm interior shop-lamp gradient!
          const tileCv = document.createElement('canvas'); tileCv.width = 256; tileCv.height = 256;
          const tg = tileCv.getContext('2d');
          const bg = tg.createRadialGradient(128, 72, 14, 128, 128, 175);
          bg.addColorStop(0.0, '#f4e6cc');
          bg.addColorStop(0.55, '#d8c29e');
          bg.addColorStop(1.0, '#8e7454');
          tg.fillStyle = bg; tg.fillRect(0, 0, 256, 256);
          tg.strokeStyle = 'rgba(92,74,56,0.34)'; tg.lineWidth = 2;
          for (let y = 0; y < 256; y += 20) {
            tg.beginPath(); tg.moveTo(0, y); tg.lineTo(256, y); tg.stroke();
            const off = ((y / 20) % 2) * 20;
            for (let x = off; x < 256; x += 40) { tg.beginPath(); tg.moveTo(x, y); tg.lineTo(x, y + 20); tg.stroke(); }
          }
          const tileTex = new THREE.CanvasTexture(tileCv); tileTex.colorSpace = THREE.SRGBColorSpace;
          const tileMat = new THREE.MeshStandardMaterial({
            color: 0xffffff, map: tileTex, emissiveMap: tileTex, emissive: 0xffe4b8, emissiveIntensity: 0.42, roughness: 0.52,
          });
          const frameMat   = new THREE.MeshStandardMaterial({ color: 0x3b2416, roughness: 0.62, metalness: 0.06 });
          const oakMat     = new THREE.MeshStandardMaterial({ color: 0x6a4728, roughness: 0.72, metalness: 0.04 });
          const marbleMat  = new THREE.MeshStandardMaterial({ color: 0xebe4d6, roughness: 0.28, metalness: 0.04, emissive: 0x302a22, emissiveIntensity: 0.16 });
          const brassMat   = new THREE.MeshStandardMaterial({ color: 0xc8a04a, roughness: 0.30, metalness: 0.78 });
          const plateMat   = new THREE.MeshStandardMaterial({ color: 0xf7f2e8, roughness: 0.22, metalness: 0.02, emissive: 0x26221c, emissiveIntensity: 0.14 });
          const crustMat   = new THREE.MeshStandardMaterial({ color: 0xb97a38, roughness: 0.78 });
          const pateMat    = new THREE.MeshStandardMaterial({ color: 0xa64438, roughness: 0.58 });
          const jambonMat  = new THREE.MeshStandardMaterial({ color: 0x7a2b22, roughness: 0.68 });
          const bottleGMat = new THREE.MeshStandardMaterial({ color: 0x224024, roughness: 0.18, metalness: 0.12 });
          const bottleAMat = new THREE.MeshStandardMaterial({ color: 0x563218, roughness: 0.22, metalness: 0.10 });
          const jarMat     = new THREE.MeshStandardMaterial({ color: 0xd4a45e, roughness: 0.32, metalness: 0.05 });
          const lidRedMat  = new THREE.MeshStandardMaterial({ color: 0x922620, roughness: 0.64 });
          const crockMat   = new THREE.MeshStandardMaterial({ color: 0xd8cab0, roughness: 0.42 });
          const herbMat    = new THREE.MeshStandardMaterial({ color: 0x34642c, roughness: 0.80 });

          // Outer mahogany showcase surround & warm tiled back/side/ceiling interior walls (extends +depth under awning!)
          const backWall = new THREE.Mesh(new THREE.PlaneGeometry(vw - 0.04, vh - 0.04), tileMat);
          backWall.position.set(0, 0, 0.02); vit.add(backWall);
          for (const sgn of [-1, 1]) {
            const sideW = new THREE.Mesh(new THREE.BoxGeometry(0.045, vh + 0.04, depth), frameMat);
            sideW.position.set(sgn * (vw * 0.5 - 0.01), 0, depth * 0.5); vit.add(sideW);
            const railH = new THREE.Mesh(new THREE.BoxGeometry(vw + 0.06, 0.055, depth + 0.02), frameMat);
            railH.position.set(0, sgn * (vh * 0.5), depth * 0.5); vit.add(railH);
          }

          // Polished white marble lower vitrine counter + brass front guard rail!
          const counterY = -vh * 0.5 + 0.18;
          const marble = new THREE.Mesh(new THREE.BoxGeometry(vw - 0.06, 0.045, depth - 0.05), marbleMat);
          marble.position.set(0, counterY, depth * 0.48); marble.receiveShadow = true; vit.add(marble);
          const plinth = new THREE.Mesh(new THREE.BoxGeometry(vw - 0.06, 0.16, depth - 0.06), frameMat);
          plinth.position.set(0, counterY - 0.10, depth * 0.46); vit.add(plinth);
          const bRail = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, vw - 0.14, 8), brassMat);
          bRail.rotation.z = Math.PI * 0.5; bRail.position.set(0, counterY + 0.075, depth - 0.06); vit.add(bRail);

          // 3 sculpted 3D oval porcelain platters on the marble counter with real 3D pâté en croûte, terrines & herbs!
          for (let pi = 0; pi < 3; pi++) {
            const px = (pi - 1) * (vw * 0.28);
            const platter = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.14, 0.018, 14), plateMat);
            platter.scale.set(1.22, 1.0, 0.72);
            platter.position.set(px, counterY + 0.032, depth * 0.54);
            vit.add(platter);
            if (pi === 1) {
              // Centerpiece glazed earthenware terrine + carved golden pastry crust & sliced pâté!
              const loaf = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.085, 0.11), crustMat);
              loaf.position.set(px, counterY + 0.080, depth * 0.54); vit.add(loaf);
              const slice = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.072, 0.095), pateMat);
              slice.position.set(px + 0.125, counterY + 0.072, depth * 0.56); slice.rotation.z = -0.35; vit.add(slice);
            } else {
              // Sculpted sliced pink charcuterie rosettes & cured meats on white porcelain!
              const roast = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.068, 0.15, 10), pi === 0 ? pateMat : crustMat);
              roast.rotation.z = Math.PI * 0.5;
              roast.position.set(px - 0.01, counterY + 0.076, depth * 0.54); vit.add(roast);
              for (let si = 0; si < 3; si++) {
                const sl = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.012, 10), pateMat);
                sl.rotation.z = 1.15; sl.position.set(px + 0.07 + si * 0.024, counterY + 0.064, depth * 0.56); vit.add(sl);
              }
            }
            const herb = new THREE.Mesh(new THREE.SphereGeometry(0.026, 6, 5), herbMat);
            herb.position.set(px - 0.10, counterY + 0.052, depth * 0.62); vit.add(herb);
          }

          // Two real 3D stocked oak shelves (bottles, preserve jars, ceramic mustard crocks & crusty golden loaves!)
          const shelfYs = [counterY + 0.42, counterY + 0.80];
          for (let si = 0; si < shelfYs.length; si++) {
            const sy = shelfYs[si];
            const sh = new THREE.Mesh(new THREE.BoxGeometry(vw - 0.08, 0.028, depth - 0.09), oakMat);
            sh.position.set(0, sy, depth * 0.42); vit.add(sh);
            const nItems = 7;
            for (let ki = 0; ki < nItems; ki++) {
              const ix = -vw * 0.39 + (ki / (nItems - 1)) * (vw * 0.78);
              const iz = depth * (0.34 + (ki % 2) * 0.16);
              const kind = (ki + si * 3) % 4;
              if (kind === 0) { // real 3D wine bottle with neck & cream label!
                const bMat = ki % 2 === 0 ? bottleGMat : bottleAMat;
                const body = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.034, 0.16, 10), bMat);
                body.position.set(ix, sy + 0.094, iz); vit.add(body);
                const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.016, 0.08, 8), bMat);
                neck.position.set(ix, sy + 0.20, iz); vit.add(neck);
                const lbl = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.06, 10), plateMat);
                lbl.position.set(ix, sy + 0.10, iz); vit.add(lbl);
              } else if (kind === 1) { // real 3D preserve jar with red cloth lid
                const jar = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.042, 0.11, 10), jarMat);
                jar.position.set(ix, sy + 0.068, iz); vit.add(jar);
                const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.046, 0.026, 10), lidRedMat);
                lid.position.set(ix, sy + 0.128, iz); vit.add(lid);
              } else if (kind === 2) { // golden crusty French pain boule
                const boule = new THREE.Mesh(new THREE.SphereGeometry(0.082, 10, 7), crustMat);
                boule.scale.set(1.25, 0.62, 0.88);
                boule.position.set(ix, sy + 0.056, iz); vit.add(boule);
              } else { // ceramic Dijon stoneware crock
                const crock = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.048, 0.125, 10), crockMat);
                crock.position.set(ix, sy + 0.076, iz); vit.add(crock);
                const band = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.022, 10), lidRedMat);
                band.position.set(ix, sy + 0.092, iz); vit.add(band);
              }
            }
          }

          // Hanging brass charcuterie rail near top with 5 real 3D hanging cured saucissons & smoked jambon!
          const hangY = vh * 0.5 - 0.14;
          const hRail = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.010, vw - 0.14, 8), brassMat);
          hRail.rotation.z = Math.PI * 0.5; hRail.position.set(0, hangY, depth * 0.58); vit.add(hRail);
          for (let hi = 0; hi < 5; hi++) {
            const hx = (hi - 2) * (vw * 0.17);
            const hLen = hi === 2 ? 0.24 : (0.16 + (hi % 2) * 0.05);
            const hRad = hi === 2 ? 0.056 : 0.032;
            const hook = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.06, 5), brassMat);
            hook.position.set(hx, hangY - 0.03, depth * 0.58); vit.add(hook);
            const sauc = new THREE.Mesh(new THREE.CylinderGeometry(hRad * 0.72, hRad, hLen, 10), hi % 2 === 0 ? jambonMat : pateMat);
            sauc.position.set(hx, hangY - 0.055 - hLen * 0.5, depth * 0.58); vit.add(sauc);
          }

          // Front 3D mahogany mullions + sleek glossy reflective translucent shop glass pane!
          const mullV = new THREE.Mesh(new THREE.BoxGeometry(0.036, vh - 0.04, 0.036), frameMat);
          mullV.position.set(0, 0, depth - 0.012); vit.add(mullV);
          const mullH = new THREE.Mesh(new THREE.BoxGeometry(vw - 0.04, 0.032, 0.036), frameMat);
          mullH.position.set(0, vh * 0.5 - 0.22, depth - 0.012); vit.add(mullH);

          // Procedural diagonal sky-and-street reflection sheen texture for front vitrine glass!
          const gCv = document.createElement('canvas'); gCv.width = 256; gCv.height = 256;
          const gg = gCv.getContext('2d');
          gg.fillStyle = 'rgba(164,198,224,0.16)'; gg.fillRect(0, 0, 256, 256);
          gg.save(); gg.translate(128, 128); gg.rotate(-0.52); gg.translate(-128, -128);
          for (const [ry, rh, al] of [[28, 42, 0.42], [116, 24, 0.26], [190, 34, 0.30]]) {
            const rg = gg.createLinearGradient(0, ry, 0, ry + rh);
            rg.addColorStop(0.0, 'rgba(220,240,255,0)');
            rg.addColorStop(0.5, `rgba(232,246,255,${al})`);
            rg.addColorStop(1.0, 'rgba(220,240,255,0)');
            gg.fillStyle = rg; gg.fillRect(-80, ry, 420, rh);
          }
          gg.restore();
          const glassTex = new THREE.CanvasTexture(gCv); glassTex.colorSpace = THREE.SRGBColorSpace;
          const frontGlassMat = new THREE.MeshStandardMaterial({
            color: 0xdff0ff, map: glassTex, transparent: true, opacity: 0.28,
            roughness: 0.08, metalness: 0.22, depthWrite: false, name: 'paris:charcuterie_front_glass',
          });
          const frontGlass = new THREE.Mesh(new THREE.PlaneGeometry(vw - 0.06, vh - 0.06), frontGlassMat);
          frontGlass.position.set(0, 0, depth + 0.004);
          frontGlass.renderOrder = 4;
          vit.add(frontGlass);

          group.add(vit);

          // Add carved oak lower door-panel moldings, brass door handle & brass kickplate onto the adjacent Charcuterie shop door (0 GLB bytes!)
          let bestDoor = null, bestDoorD2 = 20.0;
          m.traverse((o) => {
            if (!o.isMesh || !o.geometry?.attributes?.position) return;
            const mName = (o.material?.name || o.name || '').toLowerCase();
            if (!mName.includes('wood_oak')) return;
            const pos = o.geometry.attributes.position;
            const idxAttr = o.geometry.index;
            const count = idxAttr ? idxAttr.count : pos.count;
            const getV = (k, out) => out.fromBufferAttribute(pos, idxAttr ? idxAttr.getX(k) : k).applyMatrix4(o.matrixWorld);
            for (let ti = 0; ti + 5 < count; ti += 6) {
              let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9, minZ = 1e9, maxZ = -1e9;
              for (let k = 0; k < 6; k++) {
                getV(ti + k, vA);
                if (vA.x < minX) minX = vA.x; if (vA.x > maxX) maxX = vA.x;
                if (vA.y < minY) minY = vA.y; if (vA.y > maxY) maxY = vA.y;
                if (vA.z < minZ) minZ = vA.z; if (vA.z > maxZ) maxZ = vA.z;
              }
              const dcx = 0.5 * (minX + maxX), dcy = 0.5 * (minY + maxY), dcz = 0.5 * (minZ + maxZ);
              const dvw = Math.hypot(maxX - minX, maxZ - minZ), dvh = maxY - minY;
              const d2 = (dcx - 433.3) ** 2 + (dcz - 72.4) ** 2;
              if (dcy > 0.4 && dcy < 2.1 && dvw > 0.55 && dvw < 1.55 && dvh > 1.2 && d2 < bestDoorD2) {
                getV(ti, vA); getV(ti + 1, vB); getV(ti + 2, vC);
                e1.subVectors(vB, vA); e2.subVectors(vC, vA); fn.crossVectors(e1, e2).normalize();
                if (Math.abs(fn.y) < 0.3 && (fn.x * nx + fn.z * nz) > 0.7) {
                  bestDoorD2 = d2;
                  bestDoor = { cx: dcx, cy: dcy, cz: dcz, vw: dvw, vh: dvh, nx: fn.x, nz: fn.z };
                }
              }
            }
          });
          if (bestDoor) {
            const dg = new THREE.Group();
            dg.name = 'paris:charcuterie_door_trim';
            dg.position.set(bestDoor.cx, bestDoor.cy, bestDoor.cz);
            dg.rotation.y = Math.atan2(bestDoor.nx, bestDoor.nz);
            const dw = bestDoor.vw, dh = bestDoor.vh;
            // Rich grained French oak raised-panel canvas texture (kills flat brown slab look at r42-01 camera distance!)
            const dCv = document.createElement('canvas'); dCv.width = 256; dCv.height = 256;
            const dCtx = dCv.getContext('2d');
            dCtx.fillStyle = '#744c2a'; dCtx.fillRect(0, 0, 256, 256);
            const dR = makeRng(19440199);
            for (let i = 0; i < 420; i++) {
              const gx = dR() * 256, gy = dR() * 256, gh = 22 + dR() * 90;
              dCtx.fillStyle = dR() < 0.55 ? 'rgba(34,18,8,0.22)' : 'rgba(182,134,82,0.16)';
              dCtx.fillRect(gx, gy, 1.5 + dR() * 2.2, gh);
            }
            // Carved deeply beveled double-panel joinery border inside the oak slab!
            dCtx.strokeStyle = 'rgba(22,12,5,0.82)'; dCtx.lineWidth = 14; dCtx.strokeRect(14, 14, 228, 228);
            dCtx.strokeStyle = 'rgba(204,158,102,0.58)'; dCtx.lineWidth = 5; dCtx.strokeRect(24, 24, 208, 208);
            dCtx.strokeStyle = 'rgba(32,18,8,0.68)'; dCtx.lineWidth = 8; dCtx.strokeRect(42, 42, 172, 172);
            dCtx.strokeStyle = 'rgba(196,150,96,0.44)'; dCtx.lineWidth = 3; dCtx.strokeRect(49, 49, 158, 158);
            const dTex = new THREE.CanvasTexture(dCv); dTex.colorSpace = THREE.SRGBColorSpace;
            const carvedOakMat = new THREE.MeshStandardMaterial({
              color: 0xffffff, map: dTex, bumpMap: dTex, bumpScale: 0.012, roughness: 0.72, metalness: 0.04,
            });
            const trimWoodMat = new THREE.MeshStandardMaterial({ color: 0x8a5f38, roughness: 0.68, metalness: 0.04 });
            const brightBrassMat = new THREE.MeshStandardMaterial({
              color: 0xe6bf5c, roughness: 0.24, metalness: 0.82, emissive: 0x3e2d0b, emissiveIntensity: 0.26,
            });
            // Deep recessed dark-walnut shadow surround + bold raised-panel oak molding rails!
            const pw = dw * 0.76, ph = dh * 0.40, py = -dh * 0.22;
            const recessBg = new THREE.Mesh(new THREE.BoxGeometry(pw + 0.05, ph + 0.05, 0.014), frameMat);
            recessBg.position.set(0, py, 0.010); dg.add(recessBg);
            for (const sy of [-ph * 0.5, ph * 0.5]) {
              const bar = new THREE.Mesh(new THREE.BoxGeometry(pw, 0.044, 0.036), trimWoodMat);
              bar.position.set(0, py + sy, 0.020); dg.add(bar);
            }
            for (const sx of [-pw * 0.5, pw * 0.5]) {
              const bar = new THREE.Mesh(new THREE.BoxGeometry(0.044, ph, 0.036), trimWoodMat);
              bar.position.set(sx, py, 0.020); dg.add(bar);
            }
            // Grained carved raised oak panel catching warm light inside the shadow frame
            const inPan = new THREE.Mesh(new THREE.BoxGeometry(pw - 0.08, ph - 0.08, 0.024), carvedOakMat);
            inPan.position.set(0, py, 0.018); dg.add(inPan);
            // Clearly legible gleaming brass Parisian escutcheon backplate, projecting horizontal lever handle & bottom kickplate!
            const plate = new THREE.Mesh(new THREE.BoxGeometry(0.082, 0.26, 0.020), brightBrassMat);
            plate.position.set(-dw * 0.34, -dh * 0.01, 0.020); dg.add(plate);
            const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.055, 8), brightBrassMat);
            stem.rotation.x = Math.PI * 0.5;
            stem.position.set(-dw * 0.34, 0.02, 0.046); dg.add(stem);
            const lever = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.028, 0.024), brightBrassMat);
            lever.position.set(-dw * 0.34 + 0.055, 0.02, 0.068); dg.add(lever);
            const kick = new THREE.Mesh(new THREE.BoxGeometry(dw * 0.88, 0.17, 0.018), brightBrassMat);
            kick.position.set(0, -dh * 0.44, 0.018); dg.add(kick);
            group.add(dg);
          }
        }
      }
      group.add(m);
    }
  }

  world.scene.add(group);
  world._m15Apron = group;
}

/**
 * Let M15's Seine render through Shadow Six's real engine WaterSystem (spectral FFT ripples, GPU caustics,
 * Beer-Lambert refraction, real-time planar reflections, sun shadows, and dry-hull cutouts — identical to M03),
 * adding only subtle live RippleSim laps around bridge cutwater piers and moored barges.
 */
function buildParisWaterWakes(world) {
  if (!HAS_DOM || !world?.scene) return;
  const pierPoints = [
    [55.6, 159.4], [60.8, 166.0],
    [115.0, 106.8], [117.0, 117.4],
    [176.8, 95.8],  [177.8, 106.2],
    [213.4, 93.0],  [214.2, 103.6],
    [278.0, 109.2], [280.0, 119.2],
    [352.4, 121.4], [354.6, 132.4],
  ];
  // Soft horizontally-rippled dark stone bridge & pier reflection bands directly on the Seine water surface under all Seine bridges (0 GLB bytes!)
  if (world.structures) {
    const refTex = (() => {
      const w = 256, h = 256;
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      const ctx = cv.getContext('2d');
      ctx.clearRect(0, 0, w, h);
      // Soft dark ambient bridge shadow & rippled limestone reflection stretching outward from the bridge centerline
      for (let y = 0; y < h; y += 2) {
        const v = (y / h) * 2 - 1; // -1..+1 across river flow direction (upstream/downstream)
        const fall = Math.exp(-v * v * 3.2);
        const ripple = 0.72 + 0.28 * Math.sin(y * 0.42 + Math.sin(y * 0.13) * 2.4);
        // Dark under-arch reflection base across full bridge span
        ctx.fillStyle = `rgba(18,26,32,${(fall * ripple * 0.46).toFixed(3)})`;
        ctx.fillRect(0, y, w, 2);
        // Stronger warm-ochre/dark-stone vertical pier reflections at the 2 cutwater piers (~24% and ~76% along 3-arch bridge span)
        for (const pxFrac of [0.245, 0.755]) {
          const pw = w * 0.115;
          const x0 = w * pxFrac - pw * 0.5 + Math.sin(y * 0.35) * 3.5;
          const pFall = Math.exp(-v * v * 1.45);
          ctx.fillStyle = `rgba(34,30,24,${(pFall * ripple * 0.52).toFixed(3)})`;
          ctx.fillRect(x0, y, pw, 2);
        }
        // Subtle darker reflected vault crown shadow band right beneath the bridge footprint
        const coreFall = Math.exp(-v * v * 11.0);
        ctx.fillStyle = `rgba(12,18,24,${(coreFall * 0.34).toFixed(3)})`;
        ctx.fillRect(w * 0.08, y, w * 0.84, 2);
      }
      const t = new THREE.CanvasTexture(cv);
      t.colorSpace = THREE.SRGBColorSpace;
      return t;
    })();
    const refMat = new THREE.MeshBasicMaterial({
      map: refTex, transparent: true, opacity: 0.78, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      name: 'paris:bridge_water_reflection',
    });
    const refGrp = new THREE.Group();
    refGrp.name = 'm15:bridge_reflections';
    for (const [, rec] of world.structures.entries()) {
      const d = rec?.def;
      if (!d || d.type !== 'bridge' || (d.w || 0) < 16) continue;
      const m = new THREE.Mesh(new THREE.PlaneGeometry((d.w || 20) * 0.94, (d.d || 8.4) * 2.25), refMat);
      m.rotation.order = 'YXZ';
      m.rotation.x = -Math.PI / 2;
      m.rotation.y = -(d.rot || 0);
      m.position.set(d.x, -0.072, d.z);
      m.renderOrder = 2;
      refGrp.add(m);
    }
    world.scene.add(refGrp);
  }
  let acc = 0, rr = 0;
  if (world.onBelTick) {
    world.onBelTick((dt) => {
      const ws = world.water;
      if (!ws?.disturb) return;
      acc += (dt || 0.016);
      if (acc < 0.35) return;
      acc = 0;
      const [px, pz] = pierPoints[rr % pierPoints.length];
      rr++;
      ws.disturb(px, pz, 0.012, 1.1, 0.14);
    });
  }
}

/** Smoothstep camelback deck elevation for our 8 bespoke high-clearance arched Parisian stone bridges (so commandos walk cleanly OVER the arch while boats glide UNDER!). */
function installParisBridgeDecks(world) {
  if (!world?.structures || world._m15BridgeDecks) return;
  const decks = [];
  for (const [id, rec] of world.structures.entries()) {
    const d = rec?.def;
    if (!d || d.type !== 'bridge') continue;
    const is3 = (d.w || 0) >= 16;
    const rot = d.rot || 0;
    decks.push({
      id, x: d.x, z: d.z, hw: (d.w || 14) * 0.5, hd: (d.d || 7) * 0.5,
      c: Math.cos(rot), s: Math.sin(rot),
      top: is3 ? 3.86 : 2.80,
      ramp: is3 ? 4.8 : 3.2,
    });
  }
  if (!decks.length) return;
  world._m15BridgeDecks = decks;
  const deckH = (x, z) => {
    for (let i = 0; i < decks.length; i++) {
      const br = decks[i];
      const dx = x - br.x, dz = z - br.z;
      const u = dx * br.c + dz * br.s;
      const v = -dx * br.s + dz * br.c;
      if (Math.abs(u) <= br.hw && Math.abs(v) <= br.hd) {
        const k = Math.min(1, Math.max(0, (br.hw - Math.abs(u)) / br.ramp));
        return br.top * k * k * (3 - 2 * k);
      }
    }
    return null;
  };
  const baseGroundY = typeof world.groundY === 'function' ? world.groundY.bind(world) : () => 0;
  world.groundY = (x, z) => {
    const h = deckH(x, z);
    return h != null ? h : baseGroundY(x, z);
  };
  if (typeof world.lyingY === 'function') {
    const baseLyingY = world.lyingY.bind(world);
    world.lyingY = (x, z) => {
      const h = deckH(x, z);
      return h != null ? h : baseLyingY(x, z);
    };
  }
  // CRITICAL: Keep all watercraft (pboat) & swimming divers strictly AT WATER LEVEL (y = 0) so boats glide
  // CLEANLY UNDERNEATH the high-clearance hollow stone arches and NEVER lift onto the bridge deck!
  // Also swap pboat's flat boxy mesh with our bespoke 1944 Seine River Patrol Launch (paris_patrol_boat.glb,
  // max height 2.66 m -> 0.64 m arch clearance, red antifouling waterline hull, teak deck, mullioned wheelhouse)
  // + attach a crisp live Kelvin V-wake, bow-wave foam collar & dark hull-contact waterline shadow!
  const makePatrolWakeMesh = () => {
    if (!HAS_DOM) return null;
    const W = 512, H = 1024;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const ctx = c.getContext('2d');
    const Rw = makeRng(19440891);
    ctx.clearRect(0, 0, W, H);
    // Coordinate mapping: after rotateX(-PI/2) + position.z = -3.0, plane spans X = [-4.6, +4.6] (9.2m), Z = [-13.0, +7.0] (20.0m, -Z stern at canvas y=0, +Z bow at canvas y=H!)
    const sx = (x) => ((x + 4.6) / 9.2) * W;
    const sz = (z) => ((z + 13.0) / 20.0) * H;

    // 1) Crisp dark waterline contact shadow strictly hugging the pointed hull footprint so boat sits IN the water!
    const hullPts = [
      [0.0, 5.45], [0.55, 4.45], [1.18, 2.85], [1.46, 0.50], [1.42, -2.80], [1.14, -4.90],
      [-1.14, -4.90], [-1.42, -2.80], [-1.46, 0.50], [-1.18, 2.85], [-0.55, 4.45],
    ];
    ctx.save();
    ctx.shadowColor = 'rgba(4,12,22,0.85)';
    ctx.shadowBlur = 18;
    ctx.fillStyle = 'rgba(4,12,22,0.78)';
    ctx.beginPath();
    hullPts.forEach(([x, z], i) => { if (i === 0) ctx.moveTo(sx(x), sz(z)); else ctx.lineTo(sx(x), sz(z)); });
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // 2) Organic painterly bow-wave foam curls & feathery Kelvin V-wake ripples (100% soft droplets & curved wavelets — ZERO ruler lines, ZERO dashed strokes!)
    const softPuff = (xM, zM, rxPx, ryPx, rot, rgba0, rgba1) => {
      const px = sx(xM), py = sz(zM);
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(rot);
      const gr = ctx.createRadialGradient(0, 0, 0.5, 0, 0, Math.max(rxPx, ryPx));
      gr.addColorStop(0.0, rgba0);
      gr.addColorStop(0.55, rgba1);
      gr.addColorStop(1.0, 'rgba(210,232,244,0)');
      ctx.fillStyle = gr;
      ctx.scale(1.0, ryPx / Math.max(1, rxPx));
      ctx.beginPath(); ctx.arc(0, 0, rxPx, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    };
    for (const sgn of [-1, 1]) {
      // Feathered breaking bow-wave foam collar & Kelvin V-wake arm built from 75 organic overlapping foam wisps & dark wave-trough curls!
      for (let i = 0; i < 75; i++) {
        const t = i / 74;
        const z = 5.45 - t * 15.8 + (Rw() - 0.5) * 0.55;
        const baseX = sgn * (0.12 + Math.pow(t, 0.85) * 3.45);
        const jitterX = (Rw() - 0.5) * (0.18 + t * 0.72);
        const fade = Math.pow(1 - t, 1.25) * (0.55 + Rw() * 0.45);
        const rx = 4.5 + Rw() * (7 + t * 11);
        const ry = 9.0 + Rw() * (14 + t * 18);
        const ang = sgn * (0.24 + (Rw() - 0.5) * 0.14);
        // Sunlit organic froth puff on outer wave crest
        softPuff(baseX + jitterX, z, rx, ry, ang,
          `rgba(232,246,252,${(0.18 * fade).toFixed(3)})`,
          `rgba(210,232,244,${(0.07 * fade).toFixed(3)})`);
        // Subtle dark wave-trough shadow tucked slightly inboard of the crest
        if (i % 2 === 0) {
          softPuff(baseX - sgn * (0.26 + t * 0.25) + jitterX * 0.5, z - 0.25, rx * 1.1, ry * 1.15, ang,
            `rgba(6,18,30,${(0.18 * fade).toFixed(3)})`,
            `rgba(8,22,34,${(0.06 * fade).toFixed(3)})`);
        }
      }
      // Crisp sunlit white-water splash right where the pointed bow stem cuts the Seine!
      for (let k = 0; k < 18; k++) {
        const u = k / 17;
        const z = 5.55 - u * 2.2;
        const x = sgn * (0.04 + u * 1.18) + (Rw() - 0.5) * 0.16;
        softPuff(x, z, 3.5 + Rw() * 4.5, 6.5 + Rw() * 7.0, sgn * 0.34,
          `rgba(242,250,255,${(0.24 * (1 - u * 0.45)).toFixed(3)})`,
          `rgba(220,238,248,${(0.08 * (1 - u * 0.45)).toFixed(3)})`);
      }
    }

    // 3) Organic feathered churning stern propeller wash (180 layered soft radial turbulence puffs — ZERO hard rectangle or square pixels!)
    for (let i = 0; i < 180; i++) {
      const t = Math.pow(Rw(), 1.15);
      const z = -4.85 - t * 7.6;
      const spread = 0.55 + t * 0.95;
      const x = (Rw() - 0.5) * 2 * spread;
      const edgeFade = Math.max(0, 1 - Math.abs(x) / (spread + 0.15));
      const fade = (1 - t) * (0.4 + 0.6 * edgeFade);
      const rx = 5 + Rw() * (8 + t * 12);
      const ry = 8 + Rw() * (14 + t * 18);
      if (Rw() < 0.72) {
        softPuff(x, z, rx, ry, (Rw() - 0.5) * 0.3,
          `rgba(232,246,252,${(0.15 * fade).toFixed(3)})`,
          `rgba(212,234,244,${(0.05 * fade).toFixed(3)})`);
      } else {
        softPuff(x, z, rx * 1.1, ry * 1.1, (Rw() - 0.5) * 0.3,
          `rgba(8,22,36,${(0.16 * fade).toFixed(3)})`,
          `rgba(8,22,36,${(0.05 * fade).toFixed(3)})`);
      }
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const mat = new THREE.MeshBasicMaterial({
      map: tex, transparent: true, opacity: 0.76, depthWrite: false, depthTest: true,
      polygonOffset: true, polygonOffsetFactor: -2.0, polygonOffsetUnits: -5,
      name: 'paris:patrol_boat_wake',
    });
    const geo = new THREE.PlaneGeometry(9.2, 20.0);
    geo.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(0, 0.018, -3.0);
    m.layers.set(11);
    m.userData.waterIgnore = true;
    m.renderOrder = 5;
    m.name = 'paris:patrol_boat_wake_mesh';
    return m;
  };

  let patrolBoatProtoPromise = null;
  const upgradePatrolBoatVisual = (v) => {
    if (!HAS_DOM || !v?.object3d || v._m15PatrolUpgraded) return;
    v._m15PatrolUpgraded = true;
    if (!patrolBoatProtoPromise) patrolBoatProtoPromise = loadParisGLB('paris_patrol_boat.glb');
    const p = patrolBoatProtoPromise.then((proto) => {
      if (!proto || !v.object3d) return;
      // Hide old flat-grey boxy hull & tall bridge-clipping mast cleanly (leaves physics, seats & boarding untouched!)
      for (const ch of v.object3d.children) {
        if (ch.name !== 'paris:patrol_boat_custom') ch.visible = false;
      }
      const holder = new THREE.Group();
      holder.name = 'paris:patrol_boat_custom';
      const boatMesh = proto.clone(true);
      boatMesh.traverse((o) => {
        if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
      });
      holder.add(boatMesh);
      const wakeMesh = makePatrolWakeMesh();
      if (wakeMesh) {
        // Hide churning Kelvin V-wake & propeller wash while moored stationary; fade smoothly in when underway!
        const initAlpha = Math.max(0, Math.min(1, (Math.abs(v.speed || 0) - 0.15) / 1.8));
        wakeMesh.visible = initAlpha > 0.01;
        wakeMesh.material.opacity = 0.76 * initAlpha;
        v._m15WakeMesh = wakeMesh;
        holder.add(wakeMesh);
      }
      v.object3d.add(holder);
    }).catch((err) => console.warn('[m15-paris] patrol boat GLB swap failed:', err));
    world._m15PatrolBoatReady = p;
  };

  const pinWatercraft = () => {
    for (const v of (world.vehicles || [])) {
      if (v.vehicleType === 'patrolboat') upgradePatrolBoatVisual(v);
      if (v._m15WakeMesh) {
        const wakeAlpha = Math.max(0, Math.min(1, (Math.abs(v.speed || 0) - 0.15) / 1.8));
        v._m15WakeMesh.visible = wakeAlpha > 0.01;
        v._m15WakeMesh.material.opacity = 0.76 * wakeAlpha;
      }
      if (v._m15WaterPinned) continue;
      if (v.vehicleType === 'patrolboat' || v.vehicleType === 'boat' || v.vehicleType === 'raft') {
        v._m15WaterPinned = true;
        v._groundAt = () => 0;
        const origSync = v.syncTransform?.bind(v);
        if (origSync) {
          v.syncTransform = (alpha = 1) => {
            origSync(alpha);
            if (v.object3d) v.object3d.position.y = -0.05;
            if (v._m15WakeMesh) {
              const wakeAlpha = Math.max(0, Math.min(1, (Math.abs(v.speed || 0) - 0.15) / 1.8));
              v._m15WakeMesh.visible = wakeAlpha > 0.01;
              v._m15WakeMesh.material.opacity = 0.76 * wakeAlpha;
            }
          };
        }
        if (v.object3d) v.object3d.position.y = -0.05;
      }
    }
    for (const c of (world.commandos || [])) {
      if (c._m15SwimPinned) continue;
      c._m15SwimPinned = true;
      const origSync = c.syncTransform?.bind(c);
      if (origSync) {
        c.syncTransform = (alpha = 1) => {
          origSync(alpha);
          if ((c.swimming || c.diving) && c.object3d) c.object3d.position.y = c.diving ? -0.45 : -0.08;
        };
      }
    }
  };
  pinWatercraft();
  if (world.onBelTick) world.onBelTick(pinWatercraft);
}

/**
 * Live moving Parisian fountain water for BOTH Fontaines de la Concorde AND every park fountain basin
 * (Champ de Mars, Esplanade des Invalides, etc.):
 *   - Smooth 16-segment curved parabolic falling water streams with scrolling aerated droplet-streak alpha texture
 *   - Translucent flared waterfall sheet cascades pouring off sculpted bronze bowl lips
 *   - Soft feathery mist & splash spray clouds at crown jets, bowl rims & jet impact points
 *   - Animated expanding concentric surface ripples & frothy splash rings over mirror-reflective basin pools!
 */
function buildParisFountainFX(world) {
  if (!HAS_DOM || !world?.scene) return;
  const g = new THREE.Group();
  g.name = 'm15:fountain_fx';
  g.userData.waterIgnore = true;
  const R = makeRng(19440829);

  // 1) Procedural 256×512 glistening falling-water stream texture (scrolls along TubeGeometry U axis = flow direction!)
  const makeStreamTex = () => {
    const c = document.createElement('canvas'); c.width = 512; c.height = 128;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 512, 128);
    // Soft translucent sunlit silver-aqua core stream fading smoothly across circumference
    const bg = ctx.createLinearGradient(0, 0, 0, 128);
    bg.addColorStop(0.0, 'rgba(218,240,250,0.08)');
    bg.addColorStop(0.32, 'rgba(232,248,255,0.44)');
    bg.addColorStop(0.50, 'rgba(250,254,255,0.68)');
    bg.addColorStop(0.68, 'rgba(232,248,255,0.44)');
    bg.addColorStop(1.0, 'rgba(218,240,250,0.08)');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, 512, 128);
    // Aerated falling water streaks & glistening white-water droplet trails (tile seamlessly horizontally!)
    for (let i = 0; i < 140; i++) {
      const x = R() * 512, y = 14 + R() * 100;
      const len = 18 + R() * 54, h = 2 + R() * 6;
      const a = 0.24 + R() * 0.46;
      const sg = ctx.createLinearGradient(x, y, x + len, y);
      sg.addColorStop(0.0, 'rgba(255,255,255,0)');
      sg.addColorStop(0.45, `rgba(246,253,255,${a.toFixed(3)})`);
      sg.addColorStop(1.0, 'rgba(220,242,252,0)');
      ctx.fillStyle = sg;
      ctx.fillRect(x, y, len, h);
      if (x + len > 512) ctx.fillRect(x - 512, y, len, h);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(2.2, 1.0);
    return t;
  };

  // 2) Procedural 256×256 translucent overflowing waterfall curtain sheet (scrolls vertically along V!)
  const makeCascadeTex = () => {
    const c = document.createElement('canvas'); c.width = 256; c.height = 256;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 256, 256);
    for (let i = 0; i < 90; i++) {
      const x = R() * 256, w = 2 + R() * 7;
      const y = R() * 256, h = 28 + R() * 90;
      const a = 0.14 + R() * 0.34;
      const vg = ctx.createLinearGradient(0, y, 0, y + h);
      vg.addColorStop(0.0, 'rgba(240,250,255,0)');
      vg.addColorStop(0.35, `rgba(244,252,255,${a.toFixed(3)})`);
      vg.addColorStop(1.0, 'rgba(220,242,252,0)');
      ctx.fillStyle = vg;
      ctx.fillRect(x, y, w, h);
      if (y + h > 256) ctx.fillRect(x, y - 256, w, h);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(4.0, 1.5);
    return t;
  };

  // 3) Procedural 256×256 soft feathery mist & fine droplet spray cloud (ZERO hard circles or opaque blobs!)
  const makeMistTex = () => {
    const c = document.createElement('canvas'); c.width = 256; c.height = 256;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 256, 256);
    const rg = ctx.createRadialGradient(128, 128, 6, 128, 128, 122);
    rg.addColorStop(0.0, 'rgba(248,253,255,0.48)');
    rg.addColorStop(0.38, 'rgba(226,244,252,0.24)');
    rg.addColorStop(0.75, 'rgba(206,232,246,0.08)');
    rg.addColorStop(1.0, 'rgba(200,228,244,0)');
    ctx.fillStyle = rg; ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 65; i++) {
      const a = R() * Math.PI * 2, d = Math.sqrt(R()) * 98;
      const px = 128 + Math.cos(a) * d, py = 128 + Math.sin(a) * d, rr = 3 + R() * 14;
      const dg = ctx.createRadialGradient(px, py, 0.5, px, py, rr);
      dg.addColorStop(0, `rgba(255,255,255,${(0.18 + R() * 0.28).toFixed(3)})`);
      dg.addColorStop(1, 'rgba(240,250,255,0)');
      ctx.fillStyle = dg; ctx.beginPath(); ctx.arc(px, py, rr, 0, Math.PI * 2); ctx.fill();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };

  // 4) Procedural 256×256 frothy concentric surface ripple & splash ring texture!
  const makeRippleTex = () => {
    const c = document.createElement('canvas'); c.width = 256; c.height = 256;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 256, 256);
    for (const [rad, lw, alpha] of [[106, 7, 0.56], [82, 5, 0.34], [54, 4, 0.22]]) {
      ctx.strokeStyle = `rgba(232,247,255,${alpha})`;
      ctx.lineWidth = lw;
      ctx.beginPath(); ctx.arc(128, 128, rad, 0, Math.PI * 2); ctx.stroke();
    }
    // Delicate broken foam beads around the outer ripple crest
    for (let i = 0; i < 42; i++) {
      const a = (i / 42) * Math.PI * 2 + (R() - 0.5) * 0.14;
      const d = 104 + (R() - 0.5) * 10;
      const px = 128 + Math.cos(a) * d, py = 128 + Math.sin(a) * d;
      ctx.fillStyle = `rgba(248,254,255,${(0.20 + R() * 0.34).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(px, py, 2.5 + R() * 4.5, 0, Math.PI * 2); ctx.fill();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };

  const streamTex = makeStreamTex();
  const cascadeTex = makeCascadeTex();
  const mistTex = makeMistTex();
  const rippleTex = makeRippleTex();

  const streamMat = new THREE.MeshBasicMaterial({
    map: streamTex, color: 0xf4fbff, transparent: true, opacity: 0.88,
    depthWrite: false, side: THREE.DoubleSide, blending: THREE.NormalBlending, name: 'paris:fountain_stream',
  });
  const cascadeMat = new THREE.MeshBasicMaterial({
    // Keep overflowing sheet airy & delicate (0.16) so dark sculpted bronze bowls & river gods show through instead of a solid blue-white cone!
    map: cascadeTex, color: 0xeef9ff, transparent: true, opacity: 0.16,
    depthWrite: false, side: THREE.DoubleSide, name: 'paris:fountain_cascade',
  });
  const mistMat = new THREE.MeshBasicMaterial({
    map: mistTex, color: 0xf8fdff, transparent: true, opacity: 0.64,
    depthWrite: false, side: THREE.DoubleSide, name: 'paris:fountain_mist',
  });

  const animatedRipples = [];
  const animatedMists = [];
  const mistGeo = new THREE.PlaneGeometry(1.0, 1.0);
  const rippleGeo = new THREE.PlaneGeometry(1.0, 1.0);

  /** Add a smooth 16-segment parabolic falling water arc between p0, peak p1, and landing p2. */
  const addArc = (parent, p0, p1, p2, radius = 0.030) => {
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(...p0), new THREE.Vector3(...p1), new THREE.Vector3(...p2),
    );
    const geo = new THREE.TubeGeometry(curve, 16, radius, 6, false);
    const m = new THREE.Mesh(geo, streamMat);
    m.renderOrder = 6;
    parent.add(m);
  };

  /** Add crossed translucent mist spray puff (3 intersecting angled quads so it reads lush from every angle!). */
  const addMist = (parent, x, y, z, size, baseOpacity = 0.48) => {
    const mg = new THREE.Group();
    mg.position.set(x, y, z);
    for (let k = 0; k < 3; k++) {
      const q = new THREE.Mesh(mistGeo, mistMat);
      q.rotation.y = (k / 3) * Math.PI;
      q.rotation.x = k === 2 ? Math.PI * 0.42 : 0.18;
      q.scale.setScalar(size);
      q.renderOrder = 7;
      mg.add(q);
    }
    parent.add(mg);
    animatedMists.push({ obj: mg, baseScale: 1.0, phase: R() * Math.PI * 2, baseOpacity });
  };

  /** Add staggered expanding concentric surface ripple rings at a splash point on a water pool. */
  const addRipplePool = (parent, x, y, z, minR, maxR, count = 2) => {
    for (let k = 0; k < count; k++) {
      const rMat = new THREE.MeshBasicMaterial({
        map: rippleTex, color: 0xe6f7ff, transparent: true, opacity: 0.42,
        depthWrite: false, side: THREE.DoubleSide, name: 'paris:fountain_ripple',
      });
      const rm = new THREE.Mesh(rippleGeo, rMat);
      rm.rotation.x = -Math.PI / 2;
      rm.position.set(x, y + 0.004 * k, z);
      const phase = (k / count + R() * 0.25) % 1.0;
      const sc = minR + phase * (maxR - minR);
      rm.scale.set(sc, sc, 1);
      rMat.opacity = Math.sin(phase * Math.PI) * 0.48;
      rm.renderOrder = 5;
      parent.add(rm);
      animatedRipples.push({ mesh: rm, mat: rMat, minR, maxR, phase, speed: 0.28 + R() * 0.14 });
    }
  };

  // --- A. TWIN FONTAINES DE LA CONCORDE (exact transform match with concorde_obelisk structure!) ---
  const concRec = world.structures?.get?.('concorde_obelisk');
  const concGrp = new THREE.Group();
  concGrp.name = 'm15:concorde_fountains_fx';
  if (concRec?.object3d) {
    concGrp.position.copy(concRec.object3d.position);
    concGrp.rotation.copy(concRec.object3d.rotation);
  } else {
    concGrp.position.set(218.5, 0, 70.5);
    concGrp.rotation.y = -(13 * Math.PI) / 180;
  }
  concGrp.scale.setScalar(1.0);

  // Authentic Hittorff Fontaines de la Concorde running water:
  // Lacy, shimmering broken 360° overflowing waterfall ribbons ("nappes d'eau" — NEVER an opaque white plastic cone,
  // so dark patinated bronze bowls & gilded sculptures gleam clearly behind the water!), volumetric 3D star-fan crown geyser
  // ("gerbe centrale") breaking into sunlit droplets, airy feathered crossed-ribbon spray plumes (both inward-arcing outer Tritons
  // AND outward-arcing Sea-God dolphin jets), plus churning white-water splash collars & expanding surface ripples!
  const makeWaterfallVeilTex = () => {
    const c = document.createElement('canvas'); c.width = 512; c.height = 256;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 512, 256);
    // Frothy sunlit white rim crest at top lip (where water tumbles over the gilded bowl edge) & churned white plunge at bottom —
    // transparent gaps in the middle so the dark bronze & gold bowls read crisply through the cascading sheets!
    const topLip = ctx.createLinearGradient(0, 0, 0, 34);
    topLip.addColorStop(0.0, 'rgba(255,255,255,0.88)');
    topLip.addColorStop(0.45, 'rgba(232,248,255,0.44)');
    topLip.addColorStop(1.0, 'rgba(220,244,255,0.0)');
    ctx.fillStyle = topLip; ctx.fillRect(0, 0, 512, 34);
    const botPlunge = ctx.createLinearGradient(0, 198, 0, 256);
    botPlunge.addColorStop(0.0, 'rgba(236,250,255,0.0)');
    botPlunge.addColorStop(0.62, 'rgba(252,255,255,0.72)');
    botPlunge.addColorStop(1.0, 'rgba(255,255,255,0.04)');
    ctx.fillStyle = botPlunge; ctx.fillRect(0, 198, 512, 58);
    // Delicate sparse cascading water ribbons with ~70% clear air gaps so dark bronze & gilded bowls gleam clearly through!
    for (let i = 0; i < 24; i++) {
      const x = (i / 24) * 512 + (R() - 0.5) * 9;
      const rw = 1.6 + R() * 3.4;
      const a = 0.16 + R() * 0.30;
      const rg = ctx.createLinearGradient(x, 0, x + rw, 0);
      rg.addColorStop(0.0, 'rgba(224,246,255,0)');
      rg.addColorStop(0.42, `rgba(236,250,255,${(a * 0.75).toFixed(3)})`);
      rg.addColorStop(0.62, `rgba(255,255,255,${a.toFixed(3)})`);
      rg.addColorStop(1.0, 'rgba(218,244,255,0)');
      ctx.fillStyle = rg;
      ctx.fillRect(x, 4, rw, 246);
    }
    // Thin broken falling droplet streaks & fine sparkling beads (NEVER thick white vertical bars!)
    for (let i = 0; i < 110; i++) {
      const x = R() * 512, w = 0.8 + R() * 1.8;
      const y = R() * 256, h = 14 + R() * 48;
      const a = 0.20 + R() * 0.38;
      const sg = ctx.createLinearGradient(0, y, 0, y + h);
      sg.addColorStop(0.0, 'rgba(255,255,255,0)');
      sg.addColorStop(0.40, `rgba(255,255,255,${a.toFixed(3)})`);
      sg.addColorStop(1.0, 'rgba(220,244,255,0)');
      ctx.fillStyle = sg;
      ctx.fillRect(x, y, w, h);
      if (y + h > 256) ctx.fillRect(x, y - 256, w, h);
    }
    for (let i = 0; i < 190; i++) {
      const x = R() * 512, y = 14 + R() * 232, rad = 0.8 + R() * 1.8;
      ctx.fillStyle = `rgba(255,255,255,${(0.24 + R() * 0.42).toFixed(2)})`;
      ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.fill();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(3.2, 1.0);
    return t;
  };
  // Procedural 256×512 vertical sunlit broken crown-geyser spray card ("gerbe centrale"):
  // Delicate lacy translucent rising droplets & thin arching water filaments (ZERO dense white vertical streaks!)
  const makeGeyserFanTex = () => {
    const c = document.createElement('canvas'); c.width = 256; c.height = 512;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 256, 512);
    // Airy broken rising filaments (sparse & thin so sky + architecture show clearly through the spray!)
    for (let i = 0; i < 28; i++) {
      const spread = 8 + (i / 28) * 28;
      const x0 = 128 + (R() - 0.5) * 16;
      const x1 = 128 + (R() - 0.5) * spread * 2.5;
      const yTop = 58 + R() * 125;
      const g = ctx.createLinearGradient(0, 504, 0, yTop);
      g.addColorStop(0.0, 'rgba(235,249,255,0.06)');
      g.addColorStop(0.28, `rgba(255,255,255,${(0.18 + R() * 0.26).toFixed(2)})`);
      g.addColorStop(0.82, `rgba(248,254,255,${(0.14 + R() * 0.22).toFixed(2)})`);
      g.addColorStop(1.0, 'rgba(240,252,255,0)');
      ctx.strokeStyle = g;
      ctx.lineWidth = 0.8 + R() * 1.6;
      ctx.beginPath(); ctx.moveTo(x0, 504); ctx.quadraticCurveTo((x0 + x1) * 0.5, (504 + yTop) * 0.45, x1, yTop); ctx.stroke();
    }
    // Delicate broken arcing spray fronds breaking into fine sunlit droplets
    for (let i = 0; i < 26; i++) {
      const sgn = i % 2 === 0 ? 1 : -1;
      const yApex = 76 + R() * 125;
      const reach = 38 + R() * 82;
      const yEnd = yApex + 140 + R() * 210;
      const g = ctx.createLinearGradient(128, yApex, 128 + sgn * reach, yEnd);
      g.addColorStop(0.0, 'rgba(255,255,255,0.36)');
      g.addColorStop(0.55, 'rgba(242,252,255,0.20)');
      g.addColorStop(1.0, 'rgba(230,248,255,0)');
      ctx.strokeStyle = g;
      ctx.lineWidth = 0.7 + R() * 1.3;
      ctx.beginPath();
      ctx.moveTo(128 + (R() - 0.5) * 14, yApex + 16);
      ctx.quadraticCurveTo(128 + sgn * reach * 0.62, yApex - 14, 128 + sgn * reach, Math.min(500, yEnd));
      ctx.stroke();
    }
    // Fine sparkling sunlit mist beads & broken droplets
    for (let i = 0; i < 240; i++) {
      const t = R();
      const y = 44 + t * 440;
      const env = t < 0.25 ? (0.35 + t * 2.5) : (1.0 - (t - 0.25) * 0.48);
      const x = 128 + (R() - 0.5) * 204 * env;
      const rad = 0.8 + R() * 2.0;
      ctx.fillStyle = `rgba(255,255,255,${(0.18 + R() * 0.40).toFixed(2)})`;
      ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.fill();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  // Feathered sunlit frothy spray-plume ribbon texture (alpha strictly 0 at top & bottom edges -> ZERO dark outlines or wire tubes!)
  const makePlumeTex = () => {
    const c = document.createElement('canvas'); c.width = 512; c.height = 128;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 512, 128);
    // Sparkling aerated jet core near nozzle (x=0) dispersing into lacy sunlit white-water spray & mist droplets toward landing (x=512)
    for (let i = 0; i < 28; i++) {
      const yOff = (R() - 0.5) * 26;
      const yEnd = (R() - 0.5) * 86;
      const g = ctx.createLinearGradient(0, 64, 512, 64);
      g.addColorStop(0.0, 'rgba(246,253,255,0.62)');
      g.addColorStop(0.35, `rgba(255,255,255,${(0.36 + R() * 0.34).toFixed(2)})`);
      g.addColorStop(0.80, `rgba(242,252,255,${(0.18 + R() * 0.24).toFixed(2)})`);
      g.addColorStop(1.0, 'rgba(235,250,255,0)');
      ctx.strokeStyle = g;
      ctx.lineWidth = 1.6 + R() * 3.2;
      ctx.beginPath(); ctx.moveTo(0, 64 + yOff * 0.35); ctx.quadraticCurveTo(220, 64 + (yOff + yEnd) * 0.4, 512, 64 + yEnd); ctx.stroke();
    }
    for (let i = 0; i < 280; i++) {
      const u = R();
      const x = u * 500;
      const spread = 10 + u * 44;
      const y = 64 + (R() - 0.5) * 2 * spread;
      const rad = 1.2 + R() * (2.2 + u * 3.6);
      const a = (0.28 + R() * 0.52) * (1.0 - Math.abs(y - 64) / 62) * (1.0 - u * 0.38);
      if (a <= 0.02) continue;
      ctx.fillStyle = `rgba(255,255,255,${a.toFixed(3)})`;
      ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.fill();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.ClampToEdgeWrapping; t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  };
  // Dedicated airy broken-strand texture for the wide lower Concorde bowl curtain:
  // ~55% open transparent air gaps between shimmering falling water ribbons so dark bronze deities & gold bowls gleam clearly through (NEVER white plastic!)
  const makeLowerBrokenRibbonTex = () => {
    const c = document.createElement('canvas'); c.width = 512; c.height = 256;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 512, 256);
    const topLip = ctx.createLinearGradient(0, 0, 0, 26);
    topLip.addColorStop(0.0, 'rgba(255,255,255,0.72)');
    topLip.addColorStop(0.55, 'rgba(220,244,255,0.28)');
    topLip.addColorStop(1.0, 'rgba(210,240,252,0)');
    ctx.fillStyle = topLip; ctx.fillRect(0, 0, 512, 26);
    // Ultra-delicate separated lacy falling strands with ~75% clear gaps between them
    for (let i = 0; i < 18; i++) {
      const x = (i / 18) * 512 + (R() - 0.5) * 9;
      const rw = 1.4 + R() * 2.8;
      const a = 0.16 + R() * 0.28;
      const rg = ctx.createLinearGradient(x, 0, x + rw, 0);
      rg.addColorStop(0.0, 'rgba(215,244,255,0)');
      rg.addColorStop(0.45, `rgba(248,254,255,${a.toFixed(3)})`);
      rg.addColorStop(0.75, `rgba(205,238,252,${(a * 0.60).toFixed(3)})`);
      rg.addColorStop(1.0, 'rgba(205,238,252,0)');
      ctx.fillStyle = rg;
      ctx.fillRect(x, 4, rw, 244);
    }
    for (let i = 0; i < 120; i++) {
      const x = R() * 512, y = 16 + R() * 230, rad = 0.8 + R() * 1.6;
      ctx.fillStyle = `rgba(255,255,255,${(0.20 + R() * 0.36).toFixed(2)})`;
      ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.fill();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(3.6, 1.0);
    return t;
  };
  const waterfallVeilTex = makeWaterfallVeilTex();
  const lowerRibbonTex = makeLowerBrokenRibbonTex();
  const geyserFanTex = makeGeyserFanTex();
  const plumeTex = makePlumeTex();

  const veilMat = new THREE.MeshBasicMaterial({
    map: waterfallVeilTex, color: 0xe2f4ff, transparent: true, opacity: 0.17,
    depthWrite: false, side: THREE.FrontSide, name: 'paris:concorde_waterfall_veil',
  });
  const lowerVeilMat = new THREE.MeshBasicMaterial({
    // Ultra-delicate broken translucent water ribbons so dark bronze sculptures & gilded bowls shine clearly through!
    map: lowerRibbonTex, color: 0xd8f0ff, transparent: true, opacity: 0.13,
    depthWrite: false, side: THREE.FrontSide, name: 'paris:concorde_lower_waterfall_veil',
  });
  const geyserMat = new THREE.MeshBasicMaterial({
    map: geyserFanTex, color: 0xeef9ff, transparent: true, opacity: 0.30,
    depthWrite: false, side: THREE.DoubleSide, name: 'paris:concorde_geyser_fan',
  });
  const plumeMat = new THREE.MeshBasicMaterial({
    map: plumeTex, color: 0xe6f6ff, transparent: true, opacity: 0.25,
    depthWrite: false, side: THREE.DoubleSide, name: 'paris:concorde_spray_plume',
  });
  const concMistMat = new THREE.MeshBasicMaterial({
    map: mistTex, color: 0xeaf7ff, transparent: true, opacity: 0.15,
    depthWrite: false, side: THREE.DoubleSide, name: 'paris:concorde_whisper_mist',
  });

  /** Build a continuous 360° lacy parabolic overflowing water-curtain sheet ("nappe d'eau") spilling off a bronze bowl rim! */
  const addWaterfallCurtain = (parent, rTop, yTop, rBot, yBot, sz, bowOut = 0.14, mat = veilMat) => {
    const pts = [];
    const steps = 12;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const r = rTop + (rBot - rTop) * Math.pow(t, 0.62) + Math.sin(t * Math.PI) * bowOut;
      const y = yTop + (yBot - yTop) * Math.pow(t, 1.55);
      pts.push(new THREE.Vector2(r, y));
    }
    const geo = new THREE.LatheGeometry(pts, 28);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(0, 0, sz);
    m.renderOrder = 6;
    parent.add(m);
  };

  /** Build a true volumetric crossed-ribbon aerated spray plume (2 perpendicular soft-feathered spray strips sweeping the arc —
   *  ZERO skinny spaghetti tubes & ZERO dark-outlined solid cylinders!). */
  const addTaperedPlume = (parent, p0, p1, p2, wStart = 0.045, wEnd = 0.24) => {
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(...p0), new THREE.Vector3(...p1), new THREE.Vector3(...p2),
    );
    const segs = 16;
    const frames = curve.computeFrenetFrames(segs, false);
    const positions = [], uvs = [], indices = [];
    for (let plane = 0; plane < 2; plane++) {
      const baseV = positions.length / 3;
      for (let i = 0; i <= segs; i++) {
        const u = i / segs;
        const pt = curve.getPointAt(u);
        const hw = 0.5 * (wStart + (wEnd - wStart) * Math.pow(u, 1.15));
        const axis = plane === 0 ? frames.normals[i] : frames.binormals[i];
        positions.push(
          pt.x - axis.x * hw, pt.y - axis.y * hw, pt.z - axis.z * hw,
          pt.x + axis.x * hw, pt.y + axis.y * hw, pt.z + axis.z * hw,
        );
        uvs.push(u, 0, u, 1);
      }
      for (let i = 0; i < segs; i++) {
        const a = baseV + i * 2;
        const b = a + 1, c = a + 2, d = a + 3;
        indices.push(a, c, b, b, c, d);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    const m = new THREE.Mesh(geo, plumeMat);
    m.renderOrder = 6;
    parent.add(m);
  };

  const addConcMist = (parent, x, y, z, size) => {
    const mg = new THREE.Group();
    mg.position.set(x, y, z);
    for (let k = 0; k < 3; k++) {
      const q = new THREE.Mesh(mistGeo, concMistMat);
      q.rotation.y = (k / 3) * Math.PI + 0.4;
      q.rotation.x = k === 2 ? 0.36 : 0.20;
      q.scale.setScalar(size);
      q.renderOrder = 7;
      mg.add(q);
    }
    parent.add(mg);
    animatedMists.push({ obj: mg, baseScale: 1.0, phase: R() * Math.PI * 2, baseOpacity: 0.44 });
  };
  const addConcRipple = (parent, x, y, z, minR, maxR, count = 2) => {
    for (let k = 0; k < count; k++) {
      const rMat = new THREE.MeshBasicMaterial({
        map: rippleTex, color: 0xeaf8ff, transparent: true, opacity: 0.56,
        depthWrite: false, side: THREE.DoubleSide, name: 'paris:concorde_ripple',
      });
      const rm = new THREE.Mesh(rippleGeo, rMat);
      rm.rotation.x = -Math.PI / 2;
      rm.position.set(x, y + 0.004 * k, z);
      const phase = (k / count + R() * 0.25) % 1.0;
      const sc = minR + phase * (maxR - minR);
      rm.scale.set(sc, sc, 1);
      rMat.opacity = Math.sin(phase * Math.PI) * 0.58;
      rm.renderOrder = 5;
      parent.add(rm);
      animatedRipples.push({ mesh: rm, mat: rMat, minR, maxR, phase, speed: 0.26 + R() * 0.12 });
    }
  };

  const geyserCardGeo = new THREE.PlaneGeometry(1.55, 1.95);
  for (const sz of [-6.15, 6.15]) {
    // 1) Volumetric 3D star-fan central crown geyser ("gerbe centrale") rising above the gilded finial (y = 5.05..6.95 m!)
    //    6 intersecting lacy sunlit spray cards so sky shines cleanly through the airborne droplets — ZERO opaque white bell cone!
    const geyserGrp = new THREE.Group();
    geyserGrp.position.set(0, 5.95, sz);
    for (let k = 0; k < 6; k++) {
      const card = new THREE.Mesh(geyserCardGeo, geyserMat);
      card.rotation.y = (k / 6) * Math.PI;
      card.renderOrder = 7;
      geyserGrp.add(card);
    }
    concGrp.add(geyserGrp);
    addConcMist(concGrp, 0, 6.45, sz, 0.82);
    addConcMist(concGrp, 0, 4.86, sz, 1.15);

    // 2) Lacy shimmering 360° overflowing water curtain from upper gilded bowl (r=0.88, y=4.74) -> wide lower bronze bowl (r=1.22, y=3.06)!
    addWaterfallCurtain(concGrp, 0.88, 4.74, 1.22, 3.06, sz, 0.10);
    addConcMist(concGrp, 0, 3.16, sz, 1.65);

    // 3) Grand lacy shimmering 360° overflowing water curtain from lower gilded bowl (r=1.48, y=3.06) -> brimming stone pool (r=1.88, y=0.76)!
    //    Uses airier translucent lowerVeilMat so the dark bronze deities & gilded bowls gleam behind broken water strands (NEVER white plastic!)
    addWaterfallCurtain(concGrp, 1.48, 3.06, 1.88, 0.76, sz, 0.16, lowerVeilMat);
    // Frothy churning splash collar mist rings around where the grand water curtain strikes the stone pool!
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      addConcMist(concGrp, Math.cos(a) * 1.84, 0.90, sz + Math.sin(a) * 1.84, 0.86);
    }

    // 4) Iconic Fontaines de la Concorde 6 outer Triton spray plumes arcing INWARD & UPWARD into the wide lower bronze bowl!
    for (let k = 0; k < 6; k++) {
      const ta = (k / 6) * Math.PI * 2 + Math.PI / 6;
      const ca = Math.cos(ta), sa = Math.sin(ta);
      addTaperedPlume(concGrp,
        [ca * 1.68, 1.40, sz + sa * 1.68],
        [ca * 1.42, 3.68 + (k % 2) * 0.18, sz + sa * 1.42],
        [ca * 1.06, 3.06, sz + sa * 1.06],
        0.048, 0.25,
      );
      addConcMist(concGrp, ca * 1.08, 3.16, sz + sa * 1.08, 0.56);
    }

    // 5) 6 mid-tier Sea/River-God gilded dolphin plumes arcing gracefully OUTWARD into the brimming outer stone pool!
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const reach = 2.22 + (k % 2) * 0.10;
      const lx = ca * reach, lz = sz + sa * reach;
      addTaperedPlume(concGrp,
        [ca * 1.08, 1.76, sz + sa * 1.08],
        [ca * (reach * 0.74), 2.78 + (k % 2) * 0.12, sz + sa * (reach * 0.74)],
        [lx, 0.76, lz],
        0.048, 0.26,
      );
      addConcMist(concGrp, lx, 0.90, lz, 0.78);
      addConcRipple(concGrp, lx, 0.775, lz, 0.42, 1.28, 2);
    }
    // Concentric surface foam ripples across the brimming reflective Concorde pool!
    addConcRipple(concGrp, 0, 0.772, sz, 1.75, 4.70, 2);
  }
  g.add(concGrp);

  // --- B. ALL OCTAGONAL PARK GARDEN FOUNTAINS (Place Vauban Tile 31, Champ de Mars, Esplanade des Invalides, etc.) ---
  // Dedicated crisp bright stream material for park fountains so individual arcing jets read clearly at tile-31 scale (Concorde untouched!)
  const parkStreamMat = new THREE.MeshBasicMaterial({
    map: streamTex, color: 0xf6fcff, transparent: true, opacity: 0.84,
    depthWrite: false, side: THREE.DoubleSide, blending: THREE.NormalBlending, name: 'paris:park_fountain_stream',
  });
  const addParkArc = (parent, p0, p1, p2, radius = 0.028) => {
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(...p0), new THREE.Vector3(...p1), new THREE.Vector3(...p2),
    );
    const geo = new THREE.TubeGeometry(curve, 16, radius, 6, false);
    const m = new THREE.Mesh(geo, parkStreamMat);
    m.renderOrder = 6;
    parent.add(m);
  };
  for (const b of (world._m15FountainBasins || [])) {
    const bg = new THREE.Group();
    bg.position.set(b.x, 0, b.z);
    const jetH = Math.min(3.25, 2.55 + b.r * 0.28);
    const landR = b.r * 0.78;
    // Voluminous foaming central crown plume + continuous overflowing bronze-bowl water curtain + fanning spray plumes!
    addWaterfallCurtain(bg, b.bowlR, b.bowlY, b.bowlR + 0.36, b.poolY, 0, 0.08);
    addTaperedPlume(bg, [0, b.nozzleY, 0], [0.02, jetH + 0.16, 0.02], [0.0, jetH + 0.06, -0.02], 0.055, 0.26);
    addConcMist(bg, 0, jetH, 0, 0.65);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const lx = ca * landR, lz = sa * landR;
      addTaperedPlume(bg,
        [ca * 0.05, b.nozzleY, sa * 0.05],
        [ca * (landR * 0.56), jetH + 0.14, sa * (landR * 0.56)],
        [lx, b.poolY, lz],
        0.044, 0.21,
      );
      if (k % 2 === 0) {
        addConcMist(bg, lx, b.poolY + 0.16, lz, 0.52);
        addRipplePool(bg, lx, b.poolY + 0.018, lz, 0.32, 1.15, 2);
      }
    }
    addRipplePool(bg, 0, b.poolY + 0.015, 0, b.r * 0.68, b.r * 1.80, 2);
    g.add(bg);
  }

  // --- C. TROCADÉRO REFLECTING BASIN ("FONTAINES DE VARSOVIE" 10 VOLUMINOUS FANNING WATER CANNONS, MIST & RIPPLES!) ---
  if (world._m15TrocaderoBasin) {
    const tb = world._m15TrocaderoBasin;
    const tg = new THREE.Group();
    tg.position.set(tb.x, 0, tb.z);
    tg.rotation.y = tb.rotY;
    for (const ox of [-2.75, -1.40, 0.0, 1.40, 2.75]) {
      for (const oz of [-0.62, 0.62]) {
        const sgn = oz < 0 ? 1 : -1;
        const apexH = ox === 0 ? 2.68 : (Math.abs(ox) < 2.0 ? 2.38 : 2.05);
        const reachX = ox === 0 ? 0.0 : -Math.sign(ox) * 0.48;
        const landZ = -oz * 0.22 + sgn * 0.24;
        addTaperedPlume(tg,
          [ox, 0.48, oz],
          [ox + reachX * 0.55, apexH, oz * 0.25],
          [ox + reachX, tb.poolY, landZ],
          0.056, 0.26,
        );
        addConcMist(tg, ox + reachX * 0.5, apexH - 0.22, oz * 0.30, 0.58);
        addConcMist(tg, ox + reachX, tb.poolY + 0.16, landZ, 0.54);
        addRipplePool(tg, ox + reachX, tb.poolY + 0.016, landZ, 0.34, 1.25, 2);
      }
    }
    addRipplePool(tg, 0, tb.poolY + 0.014, 0, 1.15, 2.55, 2);
    g.add(tg);
  }

  world.scene.add(g);
  world._m15FountainFX = g;

  // Live continuous animation in onBelTick (flowing streams, cascading waterfall curtains, breathing mist, expanding ripples & shimmering pool normals!)
  if (world.onBelTick) {
    let fTime = 0;
    const poolMat = MAT_CACHE.get('fountain_water');
    world.onBelTick(() => {
      const dt = 0.05;
      fTime += dt;
      streamTex.offset.x = (streamTex.offset.x - dt * 1.65) % 1;
      cascadeTex.offset.y = (cascadeTex.offset.y + dt * 1.45) % 1;
      waterfallVeilTex.offset.y = (waterfallVeilTex.offset.y + dt * 1.55) % 1;
      lowerRibbonTex.offset.y = (lowerRibbonTex.offset.y + dt * 1.65) % 1;
      if (poolMat?.normalMap) {
        poolMat.normalMap.offset.x = (poolMat.normalMap.offset.x + dt * 0.08) % 1;
        poolMat.normalMap.offset.y = (poolMat.normalMap.offset.y + dt * 0.06) % 1;
      }
      for (let i = 0; i < animatedRipples.length; i++) {
        const r = animatedRipples[i];
        r.phase = (r.phase + dt * r.speed) % 1.0;
        const sc = r.minR + r.phase * (r.maxR - r.minR);
        r.mesh.scale.set(sc, sc, 1);
        r.mat.opacity = Math.sin(r.phase * Math.PI) * 0.48;
      }
      for (let i = 0; i < animatedMists.length; i++) {
        const m = animatedMists[i];
        const s = 0.90 + 0.14 * Math.sin(fTime * 3.4 + m.phase);
        m.obj.scale.setScalar(s);
      }
    });
  }
}

/**
 * Build / swap all Paris 3D visuals for m15. Returns a Promise that settles once every GLB is mounted.
 * Idempotent per world.
 */
export function buildM15ParisArt(world) {
  if (!world?.scene || world._m15ArtBuilt) return Promise.resolve();
  world._m15ArtBuilt = true;
  installParisBridgeDecks(world);
  const waits = [];
  for (const [id, file, opts] of PARIS_GLB_SWAPS) {
    const p = swapWithGLB(world, id, file, opts);
    if (p) waits.push(p);
  }
  for (const id of ['eiffel_pier_n', 'eiffel_pier_s', 'eiffel_pier_w', 'eiffel_pier_e']) {
    const o = world.structures?.get?.(id)?.object3d;
    if (o) o.visible = false;
  }
  // Close the far-east right-horizon ground gap (exact Wide Vista r42-04 sightline x_img=80-86% north of Seine!) by reusing existing Haussmann GLBs (0 new GLBs, 0 bytes!)
  const horizonClosures = [
    ['haussmann_block.glb', 478, 122,  0.14, 1.08],
    ['haussmann_tall.glb',  496, 132, -0.06, 1.12],
    ['haussmann_block.glb', 514, 142,  0.08, 1.15],
    ['haussmann_tall.glb',  534, 150,  0.12, 1.18],
    ['haussmann_block.glb', 554, 158, -0.04, 1.20],
    ['haussmann_tall.glb',  574, 166,  0.10, 1.22],
    ['haussmann_block.glb', 520, 124, -0.10, 1.14],
    ['haussmann_tall.glb',  548, 138,  0.06, 1.18],
  ];
  for (const [file, hx, hz, ry, sc] of horizonClosures) {
    waits.push(loadParisGLB(file).then((scene) => {
      if (!scene || !world.scene || world.disposed) return;
      scene.position.set(hx, 0, hz);
      scene.rotation.y = ry;
      scene.scale.setScalar(sc);
      scene.name = `m15:horizon_closure_${hx}_${hz}`;
      world.scene.add(scene);
    }));
  }
  buildBridgeCharges(world);
  buildParisGroundDressing(world);
  buildParisStreetDetail(world);
  buildParisWaterWakes(world);
  buildParisFountainFX(world);
  if (!world._m15SkyTex) world._m15SkyTex = makeParisSkyTexture();
  const livingReady = buildParisLivingCity(world);
  const apronReady = buildParisUrbanApron(world);
  const boatReady = world._m15PatrolBoatReady || Promise.resolve();
  waits.push(livingReady, apronReady, boatReady);
  const ef = world.structures?.get?.('eiffel_tower')?.object3d;
  if (ef) {
    const prev = ef.userData.artReady || Promise.resolve();
    ef.userData.artReady = Promise.all([prev, livingReady, apronReady, boatReady]);
  }
  return Promise.all(waits);
}
