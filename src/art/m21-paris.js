/**
 * BEL Bonus Mission (m21) "Paris Burning" — Paris August 1944 art module.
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
 * @module art/m21-paris
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from '../engine/glb-gzip.js';
import { dressingMaterial, dressingTextureSet } from './dressing.js';
import { antiTile } from './anti-tiling.js';
import { createVehicleVisual, vehicleLibraryReady, resolveVehicle } from './vehicle-library.js';
import { addVehicleReleaser } from './vehicle-model.js';
import { createVegetation } from './terrain/vegetation.js';
import { PARIS_ILOT_POLYS } from './m21-paris-ilots.js';
import { setStaticSolids, warmAvoidMasks } from '../world/body-clearance.js';

const HAS_DOM = typeof document !== 'undefined';
const PARIS_BASE = 'assets/models/buildings/paris/';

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

/** Procedural stained-glass rose window texture (512px) for Notre-Dame de Paris. */
function makeRoseWindowTexture() {
  if (!HAS_DOM) return null;
  const c = document.createElement('canvas');
  c.width = 512; c.height = 512;
  const g = c.getContext('2d');
  const cx = 256, cy = 256;
  g.fillStyle = '#120f18';
  g.fillRect(0, 0, 512, 512);
  const rings = [
    [236, '#182c66'], [208, '#881b2a'], [172, '#1d4474'], [136, '#b88424'],
    [100, '#204650'], [68, '#8e202e'], [36, '#d6a638'],
  ];
  for (const [r, col] of rings) {
    g.fillStyle = col;
    g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
  }
  const petals = 24;
  for (let i = 0; i < petals; i++) {
    const a = (i / petals) * Math.PI * 2;
    g.strokeStyle = '#0e0d12';
    g.lineWidth = 6.0;
    g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * 240, cy + Math.sin(a) * 240); g.stroke();
    g.fillStyle = i % 3 === 0 ? '#dca838' : i % 3 === 1 ? '#b42634' : '#2456a6';
    g.beginPath(); g.arc(cx + Math.cos(a + 0.13) * 184, cy + Math.sin(a + 0.13) * 184, 13, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(cx + Math.cos(a + 0.13) * 116, cy + Math.sin(a + 0.13) * 116, 10, 0, Math.PI * 2); g.fill();
  }
  for (const r of [236, 204, 164, 128, 88, 48]) {
    g.strokeStyle = '#0e0d12'; g.lineWidth = 6.5;
    g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke();
  }
  // Subtle aged dust & radial vignette
  const vg = g.createRadialGradient(cx, cy, 40, cx, cy, 250);
  vg.addColorStop(0, 'rgba(255,240,200,0.06)');
  vg.addColorStop(1, 'rgba(10,8,12,0.38)');
  g.fillStyle = vg;
  g.fillRect(0, 0, 512, 512);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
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
  // Shadowed vintage French serif lettering
  g.font = 'bold 66px Georgia, serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = 'rgba(0,0,0,0.38)';
  g.fillText(label, 515, 102);
  g.fillStyle = fg;
  g.fillText(label, 512, 98);
  // Subtle paint chips & wartime soot speckles
  for (let i = 0; i < 120; i++) {
    g.fillStyle = R() < 0.6 ? 'rgba(24,20,16,0.16)' : 'rgba(235,222,196,0.10)';
    g.fillRect(R() * 1024, R() * 192, 2 + R() * 8, 2 + R() * 5);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Procedural blue-and-gold astronomical clock dial (512px) for Tour de l'Horloge (Conciergerie). */
function makeClockTexture() {
  if (!HAS_DOM) return null;
  const c = document.createElement('canvas');
  c.width = 512; c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#15274a';
  g.fillRect(0, 0, 512, 512);
  g.strokeStyle = '#d4af46';
  g.lineWidth = 20;
  g.beginPath(); g.arc(256, 256, 216, 0, Math.PI * 2); g.stroke();
  g.lineWidth = 8;
  g.beginPath(); g.arc(256, 256, 164, 0, Math.PI * 2); g.stroke();
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    g.strokeStyle = '#e6c35a';
    g.lineWidth = 10;
    g.beginPath();
    g.moveTo(256 + Math.cos(a) * 168, 256 + Math.sin(a) * 168);
    g.lineTo(256 + Math.cos(a) * 208, 256 + Math.sin(a) * 208);
    g.stroke();
  }
  g.strokeStyle = '#f2d36b'; g.lineWidth = 14;
  g.beginPath(); g.moveTo(256, 256); g.lineTo(350, 304); g.stroke();
  g.lineWidth = 10;
  g.beginPath(); g.moveTo(256, 256); g.lineTo(328, 144); g.stroke();
  g.fillStyle = '#f2d36b';
  g.beginPath(); g.arc(256, 256, 20, 0, Math.PI * 2); g.fill();
  const t = new THREE.CanvasTexture(c);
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

  // Round 26: Authentic staggered flat-lock oxidized Parisian zinc & patinated copper sheets
  // (irregular multi-row patchwork + broad organic patina clouds — ZERO vertical barcode striping, ZERO vertical rain-smudge streaks!)
  const rowH = [128, 164, 118, 172, 136, 158, 148];
  let curY = 0;
  for (let r = 0; r < rowH.length; r++) {
    const rh = (r === rowH.length - 1) ? (S - curY) : rowH[r];
    const shift = Math.round(((r * 173 + seed * 47) % 240));
    let curX = -shift;
    while (curX < S) {
      const cw = 116 + Math.round(R() * 112);
      const delta = (R() - 0.5) * 0.11;
      gD.fillStyle = delta >= 0
        ? `rgba(210,218,226,${delta.toFixed(3)})`
        : `rgba(18,24,30,${(-delta).toFixed(3)})`;
      gD.fillRect(curX, curY, cw, rh);

      // Subtle warm/cool mineral oxidation tint per staggered sheet
      const tintPick = R();
      if (tintPick < 0.30)      gD.fillStyle = 'rgba(28,36,44,0.055)';
      else if (tintPick < 0.58) gD.fillStyle = 'rgba(180,190,198,0.045)';
      else if (tintPick < 0.80) gD.fillStyle = 'rgba(84,78,68,0.048)';
      else                      gD.fillStyle = 'rgba(56,74,68,0.045)';
      gD.fillRect(curX, curY, cw, rh);

      // Cohesive oxidized matte-satin zinc roughness per staggered sheet (no bright mirror stripes!)
      const rv = Math.round(172 + R() * 44);
      gR.fillStyle = `rgb(${rv},${rv},${rv})`;
      gR.fillRect(curX, curY, cw, rh);

      // Whisper-faint staggered flat-lock lap hairlines (never full-height vertical dark bars!)
      gD.fillStyle = seamDarkHex;  gD.globalAlpha = 0.08 + R() * 0.06; gD.fillRect(curX, curY + rh - 1.5, cw, 1.5);
      gD.fillStyle = seamLightHex; gD.globalAlpha = 0.06 + R() * 0.05; gD.fillRect(curX, curY, 1.5, rh);
      gD.globalAlpha = 1.0;

      // Subtle beveled lap normal (gentle relief, zero harsh ridges!)
      gN.fillStyle = 'rgb(128,118,252)'; gN.fillRect(curX, curY + rh - 1.5, cw, 1.5);
      gN.fillStyle = 'rgb(118,128,252)'; gN.fillRect(curX, curY, 1.5, rh);
      curX += cw;
    }
    curY += rh;
  }

  // Broad organic soot, oxidized pewter, pale mineral & subtle lichen mottling clouds (toroidal wrap -> zero seams or stripes!)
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
  for (let m = 0; m < 120; m++) {
    const mx = R() * S, my = R() * S, mr = 28 + R() * 92;
    const pick = R();
    const pb = patinaBoost;
    if (pick < 0.36)      wrapCloud(mx, my, mr, '22,26,32',    (0.07 + R() * 0.09) * pb);
    else if (pick < 0.70) wrapCloud(mx, my, mr, '182,192,202', (0.06 + R() * 0.08) * pb);
    else if (pick < 0.88) wrapCloud(mx, my, mr, '84,78,66',    (0.06 + R() * 0.07) * pb);
    else                  wrapCloud(mx, my, mr, '106,118,108', (0.05 + R() * 0.06) * pb);
  }
  // Fine isotropic weathered zinc micro-grain & oxide speckles
  for (let i = 0; i < 6000; i++) {
    const gx = R() * S, gy = R() * S;
    gD.fillStyle = R() < 0.5 ? 'rgba(20,24,30,0.06)' : 'rgba(204,214,224,0.05)';
    gD.fillRect(gx, gy, 1.5 + R() * 2.5, 1.5 + R() * 2.5);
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

  gD.fillStyle = '#242a34'; gD.fillRect(0, 0, S, S);
  gN.fillStyle = 'rgb(128,128,255)'; gN.fillRect(0, 0, S, S);
  gR.fillStyle = 'rgb(185,185,185)'; gR.fillRect(0, 0, S, S);

  // Irregular varied-height French Angers slate courses (breaks up regular horizontal corrugated striping on mansards!)
  const courseH = [66, 78, 62, 82, 70, 76, 64, 80, 72, 68, 78, 66, 74, 88];
  let curY = 0;
  for (let r = 0; r < courseH.length; r++) {
    const rh = (r === courseH.length - 1) ? (S - curY) : courseH[r];
    const y = curY;
    curY += rh;
    const shift = Math.round(((r * 97 + 31) % 130));
    let x = -shift;
    while (x < S) {
      const cw = 54 + Math.floor(R() * 28);
      const w = cw - 2;
      const h = rh - 1.5;
      // Wide organic individual Angers slate mineral hue (deep blue-slate, charcoal, pewter, warm mineral-grey)
      const base = 44 + Math.floor(R() * 44);
      const blue = 8 + Math.floor(R() * 16);
      const red = Math.floor((R() - 0.5) * 14);
      const sr = Math.max(24, Math.min(130, base + red));
      const sg = Math.max(28, Math.min(134, base + 4));
      const sb = Math.max(36, Math.min(150, base + blue));
      gD.fillStyle = `rgb(${sr},${sg},${sb})`;
      gD.fillRect(x + 1, y + 0.5, w, h);

      // Subtle organic slate mineral flecks (isotropic — zero vertical streaking on Louvre/mansard slopes!)
      for (let k = 0; k < 4; k++) {
        gD.fillStyle = R() < 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(8,10,14,0.045)';
        gD.fillRect(x + 4 + R() * Math.max(4, w - 8), y + 4 + R() * Math.max(4, h - 8), 4 + R() * 8, 3 + R() * 7);
      }
      // Whisper-soft course-overlap & slate joint (breaks up regular vertical/horizontal striping on Louvre 10 & ordinary mansards!)
      gD.fillStyle = `rgba(12,15,22,${(0.11 + R() * 0.08).toFixed(3)})`;
      gD.fillRect(x + 1, y + h - 1.5, w + 1, 2.0);
      gD.fillStyle = 'rgba(14,18,24,0.12)';
      gD.fillRect(x, y, 1.5, rh);

      // Gentle stepped normal bevels (NO harsh corrugated or vertical grooves!)
      gN.fillStyle = 'rgb(128,128,255)'; gN.fillRect(x + 2, y + 1, w - 3, h - 3);
      gN.fillStyle = 'rgb(128,116,252)'; gN.fillRect(x + 1, y + h - 2, w, 2.0);
      gN.fillStyle = 'rgb(118,128,252)'; gN.fillRect(x + 1, y + 1, 1.5, h);

      // Per-slate satin/matte roughness variation
      const rv = Math.round(140 + R() * 75);
      gR.fillStyle = `rgb(${rv},${rv},${rv})`;
      gR.fillRect(x + 1, y + 1, w, h);
      x += cw;
    }
  }

  // Broad 1940s rainwater soot, oxidized pewter & subtle moss/lichen mottling clouds (breaks up any linear regularity!)
  for (let i = 0; i < 80; i++) {
    const mx = R() * S, my = R() * S, mr = 24 + R() * 78;
    const gr = gD.createRadialGradient(mx, my, 3, mx, my, mr);
    const pick = R();
    gr.addColorStop(0, pick < 0.45 ? `rgba(18,22,28,${(0.14 + R() * 0.14).toFixed(2)})` : pick < 0.80 ? `rgba(122,134,148,${(0.10 + R() * 0.11).toFixed(2)})` : `rgba(104,116,100,${(0.09 + R() * 0.09).toFixed(2)})`);
    gr.addColorStop(1, 'rgba(18,22,28,0)');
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
function makeParisGlassTexture(tintHex = '#1a2a38', mode = 'dark') {
  if (!HAS_DOM) return null;
  const c = document.createElement('canvas');
  c.width = 512; c.height = 512;
  const g = c.getContext('2d');
  const R = makeRng(mode === 'warm' ? 194489 : mode === 'dormer' ? 194490 : 194488);
  g.fillStyle = tintHex;
  g.fillRect(0, 0, 512, 512);

  if (mode === 'warm') {
    // Sunlit Parisian apartment interior: warm cream lace-curtain glow & soft diagonal daylight sky sheen
    const gr = g.createLinearGradient(0, 0, 512, 512);
    gr.addColorStop(0.0, 'rgba(228,218,196,0.52)');
    gr.addColorStop(0.38, 'rgba(156,158,148,0.34)');
    gr.addColorStop(0.72, 'rgba(116,128,136,0.28)');
    gr.addColorStop(1.0, 'rgba(48,54,58,0.42)');
    g.fillStyle = gr; g.fillRect(0, 0, 512, 512);
    // Subtle soft sunlit drapery folds (seamless horizontal flow, no hard stripes)
    for (let x = 0; x < 512; x += 64) {
      const dg = g.createLinearGradient(x, 0, x + 64, 0);
      dg.addColorStop(0.0, 'rgba(240,232,212,0.16)');
      dg.addColorStop(0.5, 'rgba(180,170,150,0.04)');
      dg.addColorStop(1.0, 'rgba(240,232,212,0.16)');
      g.fillStyle = dg; g.fillRect(x, 0, 64, 512);
    }
  } else if (mode === 'dormer') {
    // Bright crisp daylight-sky reflecting mansard attic dormer glass (NEVER a dark void!)
    const gr = g.createLinearGradient(0, 0, 512, 512);
    gr.addColorStop(0.0, 'rgba(208,228,242,0.68)');
    gr.addColorStop(0.36, 'rgba(136,166,188,0.48)');
    gr.addColorStop(0.68, 'rgba(164,190,210,0.38)');
    gr.addColorStop(1.0, 'rgba(54,72,88,0.42)');
    g.fillStyle = gr; g.fillRect(0, 0, 512, 512);
  } else {
    // Deep cool Parisian interior glass catching crisp varied afternoon sky, cloud bands & warm stone reflections (NEVER flat uniform blue!)
    const gr = g.createLinearGradient(0, 0, 512, 512);
    gr.addColorStop(0.0, 'rgba(196,220,236,0.58)');
    gr.addColorStop(0.24, 'rgba(38,56,74,0.44)');
    gr.addColorStop(0.48, 'rgba(166,192,212,0.44)');
    gr.addColorStop(0.72, 'rgba(20,32,44,0.52)');
    gr.addColorStop(1.0, 'rgba(116,140,158,0.36)');
    g.fillStyle = gr; g.fillRect(0, 0, 512, 512);
  }

  // Soft diagonal Parisian cloud-reflection streaks & warm sandstone horizon bounce across the pane (reads crisply at ANY UV scale!)
  g.save();
  g.translate(256, 256); g.rotate(-0.55); g.translate(-256, -256);
  for (let i = 0; i < 6; i++) {
    const sy = 36 + i * 82;
    const sg = g.createLinearGradient(0, sy, 0, sy + 44);
    const isWarm = (i % 3 === 1 && mode !== 'dormer');
    const col = isWarm ? '212,198,176' : '226,240,250';
    sg.addColorStop(0.0, `rgba(${col},0)`);
    sg.addColorStop(0.5, `rgba(${col},${mode === 'dormer' ? '0.32' : isWarm ? '0.16' : '0.24'})`);
    sg.addColorStop(1.0, `rgba(${col},0)`);
    g.fillStyle = sg;
    g.fillRect(-120, sy, 760, 44);
  }
  g.restore();

  // Subtle organic antique blown-glass tonal variation
  for (let i = 0; i < 32; i++) {
    const x = R() * 512, y = R() * 512, rad = 22 + R() * 58;
    const vg = g.createRadialGradient(x, y, 2, x, y, rad);
    vg.addColorStop(0, R() < 0.55 ? 'rgba(20,30,40,0.08)' : 'rgba(210,228,240,0.08)');
    vg.addColorStop(1, 'rgba(20,30,40,0)');
    g.fillStyle = vg; g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill();
  }

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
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
    case 'eiffel_iron':
      m = tintedDressing('steel', 0xa28364, { roughness: 0.58, metalness: 0.34, normalScale: 1.35, macro: 1.5, name: key });
      break;
    case 'eiffel_dark':
      m = tintedDressing('steel', 0x765e47, { roughness: 0.62, metalness: 0.38, normalScale: 1.40, macro: 1.5, name: key });
      break;
    case 'eiffel_deck':
      m = tintedDressing('steel', 0x928470, { roughness: 0.74, metalness: 0.24, normalScale: 1.30, macro: 1.5, name: key });
      break;
    // Rich 10-tone weathered 1940 pre-Malraux Parisian facade palette (André Zucca Agfacolor coal-smoke patina!)
    case 'stone_limestone':
      m = tintedDressing('ashlar', 0xdfd3bc, { roughness: 0.87, metalness: 0.0, normalScale: 1.65, aoIntensity: 1.05, macro: 1.80, name: key });
      break;
    case 'stone_pale':
      m = tintedDressing('ashlar', 0xe9e0cd, { roughness: 0.83, metalness: 0.0, normalScale: 1.55, aoIntensity: 1.0, macro: 1.65, name: key });
      break;
    case 'stone_warm':
      m = tintedDressing('sandstone', 0xdcc49c, { roughness: 0.87, metalness: 0.0, normalScale: 1.65, aoIntensity: 1.05, macro: 1.80, name: key });
      break;
    case 'stone_aged':
      m = tintedDressing('ashlar', 0xaba292, { roughness: 0.93, metalness: 0.0, normalScale: 1.75, aoIntensity: 1.1, macro: 1.85, name: key });
      break;
    case 'stone_dark':
      m = tintedDressing('rubble', 0x726c62, { roughness: 0.95, metalness: 0.0, normalScale: 1.75, aoIntensity: 1.1, macro: 1.80, name: key });
      break;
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
    // Iconic 1940 Paris roofs: wide 7-tone weathered palette — hex-tiled isotropic patina with strong per-building world-space variation
    // and low grime (0.08) so antiTile's wall rain-streak shader NEVER paints vertical smudge stripes on steep mansard slopes (09, 10, 18, 01, 15, 16)!
    case 'roof_slate': {
      const pbr = makeSlateRoofPBR(19);
      m = new THREE.MeshStandardMaterial({
        color: 0xd0d8e4, ...pbr, normalScale: new THREE.Vector2(0.42, 0.42),
        roughness: 1.0, metalness: 0.08, name: `paris:${key}`,
      });
      if (HAS_DOM) antiTile(m, { kind: 'iso', rot: 0.18, macro: 1.55, grime: 0.08 });
      break;
    }
    case 'roof_zinc': {
      const pbr = makeZincRoofPBR('#556b7d', '#1c242c', '#9eb0be', 11);
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, ...pbr, normalScale: new THREE.Vector2(0.42, 0.42),
        roughness: 1.0, metalness: 0.24, name: `paris:${key}`,
      });
      if (HAS_DOM) antiTile(m, { kind: 'iso', rot: 0.22, macro: 1.60, grime: 0.08 });
      break;
    }
    case 'roof_zinc_mid': {
      const pbr = makeZincRoofPBR('#3d4c5c', '#182028', '#8092a0', 17);
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, ...pbr, normalScale: new THREE.Vector2(0.42, 0.42),
        roughness: 1.0, metalness: 0.24, name: `paris:${key}`,
      });
      if (HAS_DOM) antiTile(m, { kind: 'iso', rot: 0.22, macro: 1.60, grime: 0.08 });
      break;
    }
    case 'roof_zinc_pale': {
      // Weathered pale Parisian silver-zinc with richer oxidized pewter patina clouds (prevents washed-out flat grey in 01!)
      const pbr = makeZincRoofPBR('#85919b', '#343f48', '#c0ccd4', 23, 1.55);
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, ...pbr, normalScale: new THREE.Vector2(0.42, 0.42),
        roughness: 1.0, metalness: 0.22, name: `paris:${key}`,
      });
      if (HAS_DOM) antiTile(m, { kind: 'iso', rot: 0.22, macro: 1.75, grime: 0.10 });
      break;
    }
    case 'roof_zinc_warm': {
      const pbr = makeZincRoofPBR('#7e7361', '#342f28', '#b8ac9a', 29);
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, ...pbr, normalScale: new THREE.Vector2(0.40, 0.40),
        roughness: 1.0, metalness: 0.20, name: `paris:${key}`,
      });
      if (HAS_DOM) antiTile(m, { kind: 'iso', rot: 0.22, macro: 1.60, grime: 0.08 });
      break;
    }
    case 'roof_zinc_patina': {
      // Authentic oxidized greenish-verdigris Parisian copper/zinc patina (Kommandantur roof in 09 — smooth weathered patina, ZERO vertical smudge streaking!)
      const pbr = makeZincRoofPBR('#4c6e64', '#223630', '#86a69c', 47);
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, ...pbr, normalScale: new THREE.Vector2(0.40, 0.40),
        roughness: 1.0, metalness: 0.22, name: `paris:${key}`,
      });
      if (HAS_DOM) antiTile(m, { kind: 'iso', rot: 0.24, macro: 1.50, grime: 0.06 });
      break;
    }
    case 'roof_lead': {
      // Dedicated weathered silver-pewter Parisian cathedral lead-slate PBR (Round 21: irregular non-periodic lead sheets,
      // organic mottled silver/charcoal/lichen patina, whisper-subtle seams — ZERO periodic horizontal striping in 13 or 27!)
      if (HAS_DOM) {
        const S = 512;
        const cD = document.createElement('canvas'); cD.width = cD.height = S;
        const cN = document.createElement('canvas'); cN.width = cN.height = S;
        const cR = document.createElement('canvas'); cR.width = cR.height = S;
        const gD = cD.getContext('2d'), gN = cN.getContext('2d'), gR = cR.getContext('2d');
        const Rl = makeRng(19440837);
        gD.fillStyle = '#5d6976'; gD.fillRect(0, 0, S, S);
        gN.fillStyle = 'rgb(128,128,255)'; gN.fillRect(0, 0, S, S);
        gR.fillStyle = 'rgb(180,180,180)'; gR.fillRect(0, 0, S, S);
        // Irregular non-uniform lead-plate courses (varied row heights & varied sheet widths -> ZERO regular horizontal bands!)
        const rowHeights = [72, 96, 68, 104, 82, 90];
        let ry = 0;
        for (let r = 0; r < rowHeights.length; r++) {
          const rh = (r === rowHeights.length - 1) ? (S - ry) : rowHeights[r];
          const shift = Math.round(((r * 73 + 29) % 110));
          let rx = -shift;
          while (rx < S) {
            const cw = 64 + Math.round(Rl() * 54);
            const v = (Rl() - 0.5) * 26;
            const warm = (Rl() - 0.5) * 8;
            const cr = Math.round(92 + v + warm), cg = Math.round(103 + v), cb = Math.round(115 + v - warm * 0.5);
            gD.fillStyle = `rgb(${cr},${cg},${cb})`;
            gD.fillRect(rx, ry, cw, rh);
            const rv = Math.round(156 + Rl() * 56);
            gR.fillStyle = `rgb(${rv},${rv},${rv})`;
            gR.fillRect(rx, ry, cw, rh);
            // Whisper-subtle organic sheet joints (broken faint hairline — never bold horizontal bars!)
            gD.fillStyle = `rgba(34,42,50,${(0.10 + Rl() * 0.08).toFixed(3)})`;
            gD.fillRect(rx, ry + rh - 1, cw, 1);
            gD.fillStyle = `rgba(176,188,200,${(0.08 + Rl() * 0.06).toFixed(3)})`;
            gD.fillRect(rx, ry, 1, rh);
            gN.fillStyle = 'rgb(138,128,250)'; gN.fillRect(rx, ry, 1, rh);
            gN.fillStyle = 'rgb(128,118,250)'; gN.fillRect(rx, ry + rh - 1, cw, 1);
            rx += cw;
          }
          ry += rh;
        }
        // Subtle organic weathered pewter patina & mineral lichen washes (restrained alpha -> authentic cathedral lead, never blotchy camo!)
        for (let i = 0; i < 65; i++) {
          const x = Rl() * S, y = Rl() * S, rad = 32 + Rl() * 84;
          const pick = Rl();
          const a = (0.055 + Rl() * 0.065).toFixed(3);
          const col = pick < 0.36 ? `148,160,174` : pick < 0.72 ? `46,54,64` : pick < 0.88 ? `96,104,94` : `114,122,132`;
          for (const ox of [-S, 0, S]) {
            for (const oy of [-S, 0, S]) {
              if (x + ox + rad < 0 || x + ox - rad > S || y + oy + rad < 0 || y + oy - rad > S) continue;
              const gr = gD.createRadialGradient(x + ox, y + oy, 4, x + ox, y + oy, rad);
              gr.addColorStop(0, `rgba(${col},${a})`);
              gr.addColorStop(1, `rgba(${col},0)`);
              gD.fillStyle = gr; gD.beginPath(); gD.arc(x + ox, y + oy, rad, 0, Math.PI * 2); gD.fill();
            }
          }
        }
        // Fine mineral slate speckle & subtle rainwater patina grain
        for (let i = 0; i < 1600; i++) {
          const x = Rl() * S, y = Rl() * S, sz = 1 + Rl() * 2.5;
          gD.fillStyle = Rl() < 0.5 ? 'rgba(36,42,50,0.09)' : 'rgba(174,186,198,0.08)';
          gD.fillRect(x, y, sz, sz);
        }
        const map = new THREE.CanvasTexture(cD); map.colorSpace = THREE.SRGBColorSpace;
        const normalMap = new THREE.CanvasTexture(cN);
        const roughnessMap = new THREE.CanvasTexture(cR);
        for (const t of [map, normalMap, roughnessMap]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; }
        m = new THREE.MeshStandardMaterial({
          color: 0xffffff, map, normalMap, roughnessMap, normalScale: new THREE.Vector2(0.42, 0.42),
          roughness: 0.90, metalness: 0.20, name: `paris:${key}`,
        });
        antiTile(m, { kind: 'iso', macro: 1.25 });
      } else {
        m = new THREE.MeshStandardMaterial({ color: 0x5d6976, roughness: 0.86, metalness: 0.20, name: `paris:${key}` });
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
    // 1940s weathered Parisian shopfronts, doors, shutters & 1024px striped canvas awnings
    case 'shop_green':
      m = tintedDressing('weatherboard', 0x35694b, { roughness: 0.68, metalness: 0.06, normalScale: 1.35, macro: 1.4, name: key });
      break;
    case 'shop_burgundy':
      m = tintedDressing('weatherboard', 0x9c3438, { roughness: 0.70, metalness: 0.05, normalScale: 1.35, macro: 1.4, name: key });
      break;
    case 'shop_navy':
      m = tintedDressing('weatherboard', 0x375274, { roughness: 0.68, metalness: 0.06, normalScale: 1.35, macro: 1.4, name: key });
      break;
    case 'shop_cream':
      m = tintedDressing('weatherboard', 0xe0d4bc, { roughness: 0.74, metalness: 0.02, normalScale: 1.35, macro: 1.45, name: key });
      break;
    case 'awning_cream':
      m = tintedDressing('canvas', 0xe2cfa9, { roughness: 0.90, metalness: 0.0, normalScale: 1.35, macro: 1.5, name: key });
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
    // High-res 1940s weathered French enameled/painted shopfront signboards
    case 'sign_boulangerie':
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, map: makeShopSignTexture('#1b402d', '#ebd294', '#cca85e', 'BOULANGERIE · PATISSERIE', 1),
        roughness: 0.52, metalness: 0.08, name: 'paris:sign_boulangerie',
      });
      break;
    case 'sign_cafe':
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, map: makeShopSignTexture('#681c1e', '#edd492', '#cfb060', 'CAFE · TABAC · VINS', 2),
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
        color: 0xffffff, map: makeShopSignTexture('#742222', '#eee4cc', '#d0bc8c', 'CHARCUTERIE · ALIMENTATION', 4),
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
        color: 0xffffff, map: makeShopSignTexture('#222834', '#e6cb84', '#c8a24e', 'HOTEL · RESTAURANT', 6),
        roughness: 0.52, metalness: 0.10, name: 'paris:sign_hotel',
      });
      break;
    case 'shutter_blue':
      m = tintedDressing('weatherboard', 0x6e8ca2, { roughness: 0.80, metalness: 0.0, normalScale: 1.35, macro: 1.4, name: key });
      break;
    case 'shutter_cream':
      m = tintedDressing('weatherboard', 0xded4be, { roughness: 0.82, metalness: 0.0, normalScale: 1.35, macro: 1.4, name: key });
      break;
    case 'shutter_charcoal':
      m = tintedDressing('weatherboard', 0x424a54, { roughness: 0.80, metalness: 0.04, normalScale: 1.35, macro: 1.4, name: key });
      break;
    // Glass: stained-glass rose, Gothic lancets, reflective weathered Haussmann casements
    case 'glass_rose':
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, map: makeRoseWindowTexture(), roughness: 0.25, metalness: 0.1,
        emissive: 0x221c38, emissiveIntensity: 0.45, name: 'paris:glass_rose',
      });
      break;
    case 'glass_lancet':
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, map: makeParisGlassTexture('#243848', 'dark'), roughness: 0.16, metalness: 0.28,
        emissive: 0x0d1822, emissiveIntensity: 0.18, name: 'paris:glass_lancet',
      });
      break;
    case 'glass_dark':
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, map: makeParisGlassTexture('#1b2d3c', 'dark'), roughness: 0.10, metalness: 0.36,
        emissive: 0x0d1924, emissiveIntensity: 0.16, name: 'paris:glass_dark',
      });
      break;
    case 'glass_warm':
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, map: makeParisGlassTexture('#56554b', 'warm'), roughness: 0.14, metalness: 0.24,
        emissive: 0x2a241a, emissiveIntensity: 0.24, name: 'paris:glass_warm',
      });
      break;
    case 'glass_dormer':
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, map: makeParisGlassTexture('#435e74', 'dormer'), roughness: 0.09, metalness: 0.38,
        emissive: 0x1b2b38, emissiveIntensity: 0.28, name: 'paris:glass_dormer',
      });
      break;
    // Wood, shutters, ironwork, Parisian street green, terracotta chimney pots, gilt
    case 'wood_oak':
      m = tintedDressing('door', 0x5c4029, { roughness: 0.82, metalness: 0.0, normalScale: 1.45, macro: 1.4, name: key });
      break;
    case 'wood_shutter':
      m = tintedDressing('weatherboard', 0x5c725e, { roughness: 0.80, metalness: 0.0, normalScale: 1.35, macro: 1.4, name: key });
      break;
    case 'iron_wrought':
      m = tintedDressing('castIron', 0x282b2b, { roughness: 0.48, metalness: 0.78, noAntiTile: true, name: key });
      break;
    case 'paris_green':
      m = tintedDressing('steel', 0x204832, { roughness: 0.56, metalness: 0.34, normalScale: 1.25, macro: 1.3, name: key });
      break;
    case 'terracotta':
      m = tintedDressing('roofTerracotta', 0xc26e48, { roughness: 0.86, metalness: 0.0, normalScale: 1.45, macro: 1.5, name: key });
      break;
    case 'gold_gilt':
      m = new THREE.MeshStandardMaterial({ color: 0xc9a344, roughness: 0.40, metalness: 0.72, name: `paris:${key}` });
      break;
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
      // High-res Rose Aswan Granite with 3 engraved Egyptian hieroglyphic cartouche columns!
      const c = document.createElement('canvas'); c.width = 512; c.height = 1024;
      const g = c.getContext('2d');
      const Ro = makeRng(194495);
      const gr = g.createLinearGradient(0, 0, 512, 1024);
      gr.addColorStop(0, '#c89b88'); gr.addColorStop(0.5, '#be8e7b'); gr.addColorStop(1, '#ae7f6c');
      g.fillStyle = gr; g.fillRect(0, 0, 512, 1024);
      // Granite mineral speckle (pink feldspar + dark mica + quartz)
      for (let i = 0; i < 6000; i++) {
        g.fillStyle = Ro() < 0.45 ? 'rgba(65,45,38,0.22)' : 'rgba(240,208,192,0.20)';
        g.fillRect(Ro() * 512, Ro() * 1024, 2 + Ro() * 3, 2 + Ro() * 3);
      }
      // 3 crisp vertical engraved hieroglyphic register columns with cartouche ovals
      g.strokeStyle = 'rgba(54,32,24,0.68)'; g.fillStyle = 'rgba(54,32,24,0.64)';
      g.lineWidth = 4;
      for (const cx of [128, 256, 384]) {
        g.beginPath(); g.moveTo(cx - 46, 24); g.lineTo(cx - 46, 1000); g.moveTo(cx + 46, 24); g.lineTo(cx + 46, 1000); g.stroke();
        for (let y = 52; y < 970; y += 44) {
          const kind = Math.floor(Ro() * 5);
          if (kind === 0) { // royal cartouche oval
            g.beginPath(); g.ellipse(cx, y + 10, 26, 14, 0, 0, Math.PI * 2); g.stroke();
            g.fillRect(cx - 12, y + 7, 24, 6);
          } else if (kind === 1) { // solar disc & scarab/wings
            g.beginPath(); g.arc(cx, y + 8, 9, 0, Math.PI * 2); g.fill();
            g.fillRect(cx - 28, y + 20, 56, 5);
          } else if (kind === 2) { // bird/ibis + ankhs
            g.fillRect(cx - 22, y + 4, 18, 18); g.fillRect(cx + 6, y + 2, 14, 22);
            g.fillRect(cx - 26, y + 26, 52, 4);
          } else if (kind === 3) { // twin horizontal waves (Nile hieroglyph)
            g.fillRect(cx - 30, y + 6, 60, 5); g.fillRect(cx - 24, y + 16, 48, 5); g.fillRect(cx - 28, y + 26, 56, 4);
          } else { // vertical reed plumes
            for (const ox of [-20, -6, 8, 22]) g.fillRect(cx + ox - 3, y + 2, 6, 26);
          }
        }
      }
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.anisotropy = 8;
      m = new THREE.MeshStandardMaterial({ color: 0xffffff, map: tex, roughness: 0.68, metalness: 0.04, name: 'paris:obelisk_granite' });
      break;
    }
    case 'fountain_water': {
      // Deep mirror-reflective Parisian fountain pool with sky reflections, underwater caustic shimmer & organic water ripple normal map (ZERO static bullseye rings!)
      const S = 512;
      const c = document.createElement('canvas'); c.width = c.height = S;
      const g = c.getContext('2d');
      const cn = document.createElement('canvas'); cn.width = cn.height = S;
      const gn = cn.getContext('2d');
      const Rw = makeRng(1944991);
      const gr = g.createRadialGradient(256, 256, 12, 256, 256, 256);
      gr.addColorStop(0.0, '#1c4d5b'); gr.addColorStop(0.42, '#143c4c'); gr.addColorStop(0.78, '#0f2f3e'); gr.addColorStop(1.0, '#163f4e');
      g.fillStyle = gr; g.fillRect(0, 0, S, S);
      // Soft diagonal sky & cloud reflection across the mirror water surface
      const sheen = g.createLinearGradient(0, 0, S, S);
      sheen.addColorStop(0.0, 'rgba(182,218,236,0.34)');
      sheen.addColorStop(0.32, 'rgba(92,148,172,0.12)');
      sheen.addColorStop(0.62, 'rgba(196,228,244,0.26)');
      sheen.addColorStop(1.0, 'rgba(20,56,72,0.08)');
      g.fillStyle = sheen; g.fillRect(0, 0, S, S);
      // Organic underwater sunlit caustic dapples & micro-wave glints
      gn.fillStyle = 'rgb(128,128,255)'; gn.fillRect(0, 0, S, S);
      for (let i = 0; i < 160; i++) {
        const rx = Rw() * S, ry = Rw() * S, rr = 8 + Rw() * 26;
        const cg = g.createRadialGradient(rx, ry, 1, rx, ry, rr);
        cg.addColorStop(0, Rw() < 0.6 ? 'rgba(185,228,242,0.16)' : 'rgba(12,34,46,0.18)');
        cg.addColorStop(1, 'rgba(20,60,76,0)');
        g.fillStyle = cg; g.beginPath(); g.arc(rx, ry, rr, 0, Math.PI * 2); g.fill();
        // Matching soft normal-map ripple bumps so specular sunlight sparkles across the basin!
        const nx = 96 + Math.floor(Rw() * 64), ny = 96 + Math.floor(Rw() * 64);
        gn.fillStyle = `rgba(${nx},${ny},235,0.45)`;
        gn.beginPath(); gn.ellipse(rx, ry, rr * 0.9, rr * 0.42, Rw() * Math.PI, 0, Math.PI * 2); gn.fill();
      }
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      const nor = new THREE.CanvasTexture(cn);
      nor.wrapS = nor.wrapT = THREE.RepeatWrapping;
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, map: tex, normalMap: nor, normalScale: new THREE.Vector2(0.85, 0.85),
        roughness: 0.04, metalness: 0.64, emissive: 0x0c222e, emissiveIntensity: 0.14,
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
      m = tintedDressing('ashlar', 0xede5d2, { roughness: 0.74, metalness: 0.02, normalScale: 1.35, macro: 1.3, name: key });
      break;
    case 'clock_blue':
      m = new THREE.MeshStandardMaterial({
        color: 0xffffff, map: makeClockTexture(), roughness: 0.35, metalness: 0.2,
        emissive: 0x182544, emissiveIntensity: 0.35, name: 'paris:clock_blue',
      });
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
  MAT_CACHE.set(key, m);
  return m;
}

/** Load and cache a Blender-authored Paris GLB with Shadow Six PBR materials applied. */
function loadParisGLB(file) {
  if (!HAS_DOM) return Promise.resolve(new THREE.Group());
  if (GLB_CACHE.has(file)) return GLB_CACHE.get(file).then((g) => g.clone(true));
  const p = new Promise((resolve, reject) => {
    getLoader().load(`${PARIS_BASE}${file}`, (gltf) => {
      const root = gltf.scene || new THREE.Group();
      root.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = true;
        o.receiveShadow = true;
        if (Array.isArray(o.material)) o.material = o.material.map((m) => parisMaterial(m?.name));
        else o.material = parisMaterial(o.material?.name);
      });
      resolve(root);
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
    console.warn(`[m21-paris] failed loading ${file} for ${id}:`, err);
    for (const c of o.children) c.visible = true;
  });
  o.userData.artReady = ready;
  return ready;
}

/** Visual demolition charges wired along the Pont Royal bridge parapets (extinguished when o1 completes). */
function buildBridgeCharges(world) {
  const g = new THREE.Group();
  g.name = 'm21:bridge_charges';
  const boxMat = new THREE.MeshStandardMaterial({ color: 0x4b533b, roughness: 0.75 });
  const wireMat = new THREE.MeshStandardMaterial({ color: 0x2a2420, roughness: 0.9 });
  const lampMat = new THREE.MeshStandardMaterial({ color: 0xaa1812, emissive: 0xff2211, emissiveIntensity: 2.0 });
  const lamps = [];
  for (const [cx, cz] of [[275.0, 110.2], [282.0, 111.4], [274.2, 117.2], [281.2, 118.4]]) {
    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.35, 0.65), boxMat);
    pack.position.set(cx, 2.75, cz);
    pack.castShadow = true;
    g.add(pack);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), lampMat);
    lamp.position.set(cx, 3.00, cz);
    g.add(lamp);
    lamps.push(lamp);
  }
  const cable = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.04, 12), wireMat);
  cable.position.set(274.6, 2.60, 114.2);
  g.add(cable);
  g.userData.lamps = lamps;
  g.userData.lampMat = lampMat;
  world.scene.add(g);
  world._m21Charges = g;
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
  g.name = 'm21:ground_dressing';
  const R = makeRng(19440822);

  // --- 0. WHOLE-MAP 2048×1200 MACRO PAINTERLY 1944 GROUND-TONE & PARK-MEADOW OVERLAY (y = 0.015, strictly dry land!) ---
  // Breaks up mipmap flattening at 320m wide angles (m21-overview, m21-eiffel-tower, m21-notre-dame) with district-scale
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
      for (let k = 0; k < 95; k++) {
        const a = Rm() * Math.PI * 2, d = Math.sqrt(Rm()) * 0.92;
        const ox = Math.cos(a) * rpx * d, oy = Math.sin(a) * rpz * d;
        const brx = (0.06 + Rm() * 0.20) * Math.min(rpx, rpz);
        const bry = brx * (0.55 + Rm() * 0.75);
        const rotB = Rm() * Math.PI;
        ctx.save(); ctx.translate(ox, oy); ctx.rotate(rotB); ctx.scale(1, bry / brx);
        const mg = ctx.createRadialGradient(0, 0, 2, 0, 0, brx);
        const pk = Rm();
        if (pk < 0.30)      mg.addColorStop(0, `rgba(26,46,18,${(0.36 + Rm() * 0.28).toFixed(2)})`);   // deep canopy shade / damp moss
        else if (pk < 0.60) mg.addColorStop(0, `rgba(94,122,50,${(0.32 + Rm() * 0.26).toFixed(2)})`);  // sunlit meadow olive
        else if (pk < 0.80) mg.addColorStop(0, `rgba(138,128,66,${(0.32 + Rm() * 0.24).toFixed(2)})`); // dry late-August straw
        else                mg.addColorStop(0, `rgba(116,96,64,${(0.38 + Rm() * 0.28).toFixed(2)})`);  // worn wartime bare-earth patch
        mg.addColorStop(1, 'rgba(54,76,36,0)');
        ctx.fillStyle = mg;
        ctx.beginPath(); ctx.arc(0, 0, brx, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
      // Subtle organic meandering foot-worn dirt trails breaking up large uncurbed lawns (especially 02!)
      for (let t = 0; t < 4; t++) {
        let tx = (Rm() - 0.5) * rpx * 1.1, ty = (Rm() - 0.5) * rpz * 1.1;
        let ta = Rm() * Math.PI * 2;
        for (let s = 0; s < 8; s++) {
          ta += (Rm() - 0.5) * 0.65;
          tx += Math.cos(ta) * (10 + Rm() * 14);
          ty += Math.sin(ta) * (10 + Rm() * 14);
          const tr = 8 + Rm() * 14;
          const tg = ctx.createRadialGradient(tx, ty, 1, tx, ty, tr);
          tg.addColorStop(0, `rgba(118,98,66,${(0.24 + Rm() * 0.18).toFixed(2)})`);
          tg.addColorStop(1, 'rgba(118,98,66,0)');
          ctx.fillStyle = tg;
          ctx.beginPath(); ctx.arc(tx, ty, tr, 0, Math.PI * 2); ctx.fill();
        }
      }
      // Rich dense organic grass-tuft, clover & soil grain (eliminates flat smooth green fill at 1:1 in 02 & 04!)
      for (let s = 0; s < 4200; s++) {
        const a = Rm() * Math.PI * 2, d = Math.sqrt(Rm()) * 0.94;
        const ox = Math.cos(a) * rpx * d, oy = Math.sin(a) * rpz * d;
        const pk = Rm();
        ctx.fillStyle = pk < 0.36 ? 'rgba(16,34,10,0.44)' : pk < 0.68 ? 'rgba(112,142,60,0.40)' : pk < 0.86 ? 'rgba(156,142,76,0.38)' : 'rgba(102,84,54,0.40)';
        ctx.fillRect(ox, oy, 1.4 + Rm() * 2.4, 1.4 + Rm() * 2.4);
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
    for (let i = 0; i < 6500; i++) {
      const nx = Math.round(96 + Rmn() * 64), ny = Math.round(96 + Rmn() * 64);
      gMn.fillStyle = `rgb(${nx},${ny},235)`;
      gMn.fillRect(Rmn() * 256, Rmn() * 256, 1.5 + Rmn() * 2.0, 1.5 + Rmn() * 2.0);
    }
    const macroNrm = new THREE.CanvasTexture(cMn);
    macroNrm.wrapS = macroNrm.wrapT = THREE.RepeatWrapping;
    macroNrm.repeat.set(96, 56);
    const macroMat = new THREE.MeshStandardMaterial({
      color: 0xffffff, map: macroTex, normalMap: macroNrm, normalScale: new THREE.Vector2(0.55, 0.55),
      transparent: true, opacity: 0.97, roughness: 0.95, metalness: 0.0,
      // Share exact engine pavement-material polygonOffsetFactor (-2.0) so macro ground (y=0.014) ALWAYS sits
      // cleanly above base pavement (0.007) and cleanly BELOW kerbed roads (0.035) with ZERO Z-fighting at any pitch!
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2.0, polygonOffsetUnits: -1,
      name: 'paris:macro_ground_tone',
    });
    const macroGeo = new THREE.PlaneGeometry(x1 - x0, z1 - z0, 260, 150);
    macroGeo.rotateX(-Math.PI / 2);
    const macroPlane = new THREE.Mesh(macroGeo, macroMat);
    macroPlane.position.set(0.5 * (x0 + x1), 0.0, 0.5 * (z0 + z1));
    macroPlane.receiveShadow = true;
    macroPlane.renderOrder = 1;
    g.add(macroPlane);
    g.userData._macroDrape = { mesh: macroPlane, cx: 0.5 * (x0 + x1), cz: 0.5 * (z0 + z1) };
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
  const bloomRedMat = new THREE.MeshStandardMaterial({ color: 0xbf3830, roughness: 0.86, name: 'paris:bloom_red' });
  const bloomGoldMat = new THREE.MeshStandardMaterial({ color: 0xdca732, roughness: 0.86, name: 'paris:bloom_gold' });
  const bloomCobaltMat = new THREE.MeshStandardMaterial({ color: 0x3b64a4, roughness: 0.86, name: 'paris:bloom_cobalt' });
  const bloomRosePinkMat = new THREE.MeshStandardMaterial({ color: 0xc88890, roughness: 0.86, name: 'paris:bloom_rose_pink' });
  const hoopGeo = new THREE.TorusGeometry(0.28, 0.025, 5, 8, Math.PI);
  const urnPedGeo = new THREE.BoxGeometry(0.56, 0.44, 0.56);
  const urnBowlGeo = new THREE.CylinderGeometry(0.32, 0.16, 0.46, 10);
  const urnTopGeo = new THREE.SphereGeometry(0.28, 8, 6);
  const topiaryGeo = new THREE.ConeGeometry(0.42, 1.15, 8);
  const bloomClusterGeo = new THREE.DodecahedronGeometry(0.22, 0);

  const gravelPBR = makeParisStabiliseGravelPBR();
  const gravelPathMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, ...gravelPBR, normalScale: new THREE.Vector2(1.15, 1.15),
    roughness: 0.96, metalness: 0.0,
    polygonOffset: true, polygonOffsetFactor: -2.0, polygonOffsetUnits: -1,
    name: 'paris:gravel_path',
  });
  const bloomLavMat   = new THREE.MeshStandardMaterial({ color: 0x866da4, roughness: 0.86, name: 'paris:bloom_lavender' });
  const bloomWhiteMat = new THREE.MeshStandardMaterial({ color: 0xdedad0, roughness: 0.86, name: 'paris:bloom_white' });
  const basinWaterMat = parisMaterial('fountain_water');
  const bronzeFntMat  = parisMaterial('paris_green');
  const darkIronFntMat = parisMaterial('iron_wrought');
  world._m21FountainBasins = [];

  const lawnDrapeList = [];
  const addCurbLawnBay = (cx, cz, w, d, rotY, withHoops = true, ornate = false, variant = 0) => {
    const grp = new THREE.Group();
    grp.position.set(cx, 0.0, cz);
    grp.rotation.y = rotY;
    const th = 0.44, h = 0.46; // top at +0.22, bottom skirt at -0.24 so edges never float on terrain undulation!
    const mk = (bw, bd, ox, oz) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(bw, h, bd), curbMat);
      m.position.set(ox, -0.01, oz);
      m.castShadow = true; m.receiveShadow = true;
      grp.add(m);
    };
    mk(w, th, 0, -d * 0.5);
    mk(w, th, 0,  d * 0.5);
    mk(th, d, -w * 0.5, 0);
    mk(th, d,  w * 0.5, 0);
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
        dm.position.set(sx, 0.162 + k * 0.0025, sz);
        dm.receiveShadow = true;
        grp.add(dm);
      }
    }
    lawnDrapeList.push({ grp, cx, cz, w, d, rotY });
    // Low Parisian dark-green wrought-iron lawn hoop railings ("arceaux de pelouse") lining perimeter!
    if (withHoops) {
      for (const sz of [-d * 0.5 + 0.36, d * 0.5 - 0.36]) {
        for (let ox = -w * 0.5 + 1.0; ox <= w * 0.5 - 1.0; ox += 1.45) {
          const hp = new THREE.Mesh(hoopGeo, ironHoopMat);
          hp.position.set(ox, 0.146, sz);
          grp.add(hp);
        }
      }
      for (const sx of [-w * 0.5 + 0.36, w * 0.5 - 0.36]) {
        for (let oz = -d * 0.5 + 1.0; oz <= d * 0.5 - 1.0; oz += 1.45) {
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
    const bloomLavMat = new THREE.MeshStandardMaterial({ color: 0x7c6896, roughness: 0.88, name: 'paris:bloom_lav' });
    const leafDarkMat = new THREE.MeshStandardMaterial({ color: 0x2a4020, roughness: 0.90, name: 'paris:leaf_dark' });
    const add3DFlowerClumps = (fx, fz, radX, radZ, bMat, count = 16, seedOff = 1) => {
      const Rf = makeRng(Math.floor(cx * 31 + cz * 17 + seedOff * 97));
      // Raised dark-green foliage cushion base + lush multi-height 3D blossom domes (kills flat dotted-rectangle look at distance!)
      for (let k = 0; k < count; k++) {
        const a = (k / count) * Math.PI * 2 + Rf() * 0.35;
        const rr = (k % 3 === 0 ? 0.25 : 0.62) * (0.72 + Rf() * 0.38);
        const px = fx + Math.cos(a) * radX * rr;
        const pz = fz + Math.sin(a) * radZ * rr;
        const leaf = new THREE.Mesh(bloomClusterGeo, k % 2 === 0 ? boxwoodMat : leafDarkMat);
        const ls = 0.75 + Rf() * 0.65;
        leaf.position.set(px, 0.28 + Rf() * 0.08, pz);
        leaf.scale.set(ls * 1.35, ls * 0.68, ls * 1.35);
        leaf.castShadow = true; leaf.receiveShadow = true; grp.add(leaf);
        const bl = new THREE.Mesh(bloomClusterGeo, bMat);
        const bs = 0.55 + Rf() * 0.55;
        bl.position.set(px + (Rf() - 0.5) * 0.16, 0.38 + Rf() * 0.14, pz + (Rf() - 0.5) * 0.16);
        bl.scale.set(bs * 1.15, bs * 0.72, bs * 1.15);
        bl.castShadow = true; grp.add(bl);
      }
    };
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
        const soilMat1 = new THREE.MeshStandardMaterial({ color: 0x3b2e22, roughness: 0.96, name: 'paris:garden_soil_oct' });
        const segs = 8;
        const sideL = 2 * (rad + 0.16) * Math.tan(Math.PI / segs) + 0.10;
        for (let k = 0; k < segs; k++) {
          const a = ((k + 0.5) / segs) * Math.PI * 2;
          const curb = new THREE.Mesh(new THREE.BoxGeometry(sideL, 0.26, 0.28), paleStoneMat);
          curb.position.set(Math.cos(a) * (rad + 0.12), 0.22, Math.sin(a) * (rad + 0.12));
          curb.rotation.y = -a + Math.PI * 0.5;
          curb.castShadow = true; curb.receiveShadow = true; grp.add(curb);
        }
        const fSoil = new THREE.Mesh(new THREE.CylinderGeometry(rad * 0.94, rad * 1.02, 0.22, 8), soilMat1);
        fSoil.position.set(0, 0.20, 0); fSoil.rotation.y = Math.PI / 8; fSoil.receiveShadow = true; grp.add(fSoil);
        // Sculpted 3D rounded boxwood & dark-foliage border shrubs breaking up the octagonal rim!
        const R1 = makeRng(Math.round(cx * 31 + cz * 17) + 101);
        for (let k = 0; k < 14; k++) {
          const a = (k / 14) * Math.PI * 2 + (R1() - 0.5) * 0.22;
          const rr = rad * (0.62 + R1() * 0.30);
          const sh = new THREE.Mesh(urnTopGeo, k % 3 === 0 ? leafDarkMat : boxwoodMat);
          sh.position.set(Math.cos(a) * rr, 0.34 + R1() * 0.10, Math.sin(a) * rr);
          const sc = 0.72 + R1() * 0.58;
          sh.scale.set(sc * 1.15, sc * 0.65, sc * 1.05);
          sh.castShadow = true; grp.add(sh);
        }
        // Dense multi-height 3D crimson-rose, blush-pink & ivory-white flower clusters crowning the raised soil bed!
        add3DFlowerClumps(0, 0, rad * 0.84, rad * 0.84, bloomRedMat, 16, 1);
        add3DFlowerClumps(0, 0, rad * 0.66, rad * 0.66, bloomRosePinkMat, 12, 11);
        add3DFlowerClumps(0, 0, rad * 0.48, rad * 0.48, bloomWhiteMat, 8, 21);
        addUrn(0, 0, 0.98);
        const lLen = Math.min(2.6, w * 0.24), lDep = Math.min(1.8, d * 0.24);
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            addHedge(lLen, 0.42, sx * (w * 0.5 - 0.85 - lLen * 0.5), sz * (d * 0.5 - 0.85), 0.38);
            addHedge(0.42, lDep, sx * (w * 0.5 - 0.85), sz * (d * 0.5 - 0.85 - lDep * 0.5), 0.38);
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
        const soilMat3 = new THREE.MeshStandardMaterial({ color: 0x3b2e22, roughness: 0.96, name: 'paris:garden_soil_m3' });
        const fRim = new THREE.Mesh(new THREE.CylinderGeometry(rad + 0.24, rad + 0.28, 0.22, 18), paleStoneMat);
        fRim.position.set(fx, 0.19, fz); fRim.castShadow = true; fRim.receiveShadow = true; grp.add(fRim);
        const fBed = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad, 0.24, 18), soilMat3);
        fBed.position.set(fx, 0.20, fz); fBed.receiveShadow = true; grp.add(fBed);
        const R3 = makeRng(Math.round(cx * 29 + cz * 19) + 303);
        for (let k = 0; k < 10; k++) {
          const a = (k / 10) * Math.PI * 2 + (R3() - 0.5) * 0.25;
          const rr = rad * (0.58 + R3() * 0.32);
          const sh = new THREE.Mesh(urnTopGeo, k % 2 === 0 ? boxwoodMat : leafDarkMat);
          sh.position.set(fx + Math.cos(a) * rr, 0.34 + R3() * 0.08, fz + Math.sin(a) * rr);
          const sc = 0.65 + R3() * 0.45;
          sh.scale.set(sc * 1.15, sc * 0.62, sc * 1.05);
          sh.castShadow = true; grp.add(sh);
        }
        add3DFlowerClumps(fx, fz, rad * 0.85, rad * 0.85, bloomGoldMat, 14, 3);
        add3DFlowerClumps(fx, fz, rad * 0.58, rad * 0.58, bloomWhiteMat, 8, 13);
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
          const wall = new THREE.Mesh(new THREE.BoxGeometry(sideL, 0.30, 0.34), paleStoneMat);
          wall.position.set(Math.cos(a) * (bRad + 0.12), 0.27, Math.sin(a) * (bRad + 0.12));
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
        world._m21FountainBasins.push({ x: cx, z: cz, r: bRad, poolY: 0.37, bowlY: 1.30, bowlR: 0.68, nozzleY: 1.64 });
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
        const soilMat = new THREE.MeshStandardMaterial({ color: 0x3b2e22, roughness: 0.96, name: 'paris:garden_soil' });
        const fRim = new THREE.Mesh(new THREE.BoxGeometry(dSize + 0.42, 0.22, dSize + 0.42), paleStoneMat);
        fRim.position.set(0, 0.17, 0); fRim.rotation.y = Math.PI * 0.25; fRim.castShadow = true; fRim.receiveShadow = true; grp.add(fRim);
        const fSoil = new THREE.Mesh(new THREE.BoxGeometry(dSize - 0.06, 0.25, dSize - 0.06), soilMat);
        fSoil.position.set(0, 0.185, 0); fSoil.rotation.y = Math.PI * 0.25; fSoil.receiveShadow = true; grp.add(fSoil);
        // Sculpted 3D mounded leafy shrub border breaking up the geometric edges organically
        const R5 = makeRng(Math.round(cx * 31 + cz * 17) + 505);
        for (let k = 0; k < 14; k++) {
          const a = (k / 14) * Math.PI * 2 + (R5() - 0.5) * 0.22;
          const rr = dSize * (0.34 + R5() * 0.18);
          const sh = new THREE.Mesh(urnTopGeo, boxwoodMat);
          sh.position.set(Math.cos(a) * rr, 0.34 + R5() * 0.08, Math.sin(a) * rr);
          const sc = 0.72 + R5() * 0.55;
          sh.scale.set(sc * 1.15, sc * 0.62, sc * 1.05);
          sh.castShadow = true; grp.add(sh);
        }
        // Dense multi-height 3D marigold, ivory-hydrangea & dusty-rose flower clusters crowning the raised soil bed!
        add3DFlowerClumps(0, 0, dSize * 0.42, dSize * 0.42, bloomGoldMat, 16, 5);
        add3DFlowerClumps(0, 0, dSize * 0.34, dSize * 0.34, bloomWhiteMat, 10, 15);
        add3DFlowerClumps(0, 0, dSize * 0.26, dSize * 0.26, bloomRosePinkMat, 8, 25);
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
        const fBed = new THREE.Mesh(new THREE.BoxGeometry(bw, 0.16, bd), flowerWhiteMat);
        fBed.position.set(w * 0.22, 0.185, -d * 0.12); fBed.receiveShadow = true; grp.add(fBed);
        add3DFlowerClumps(w * 0.22 - bw * 0.18, -d * 0.12, bw * 0.30, bd * 0.42, bloomWhiteMat, 10, 6);
        add3DFlowerClumps(w * 0.22 + bw * 0.18, -d * 0.12, bw * 0.30, bd * 0.42, bloomRosePinkMat, 10, 16);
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
        const fRect = new THREE.Mesh(new THREE.BoxGeometry(bw, 0.16, bd), flowerCobaltMat);
        fRect.position.set(ox, 0.185, oz); fRect.receiveShadow = true; grp.add(fRect);
        add3DFlowerClumps(ox - bw * 0.16, oz, bw * 0.32, bd * 0.42, bloomCobaltMat, 10, 7);
        add3DFlowerClumps(ox + bw * 0.20, oz, bw * 0.28, bd * 0.40, bloomWhiteMat, 8, 17);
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
  const addLawnTracked = (cx, cz, w, d, rotY, withHoops = true, ornate = false, variant = 0) => {
    addCurbLawnBay(cx, cz, w, d, rotY, withHoops, ornate, variant);
    lawnBoxes.push({ cx, cz, hw: w * 0.5 + 1.2, hd: d * 0.5 + 1.2, c: Math.cos(-rotY), s: Math.sin(-rotY) });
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
    const groundSolids = (world._m21GroundSolids = []);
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
    const gSol = world._m21GroundSolids || (world._m21GroundSolids = []);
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
    world._m21TrocaderoBasin = { x: 41.2, z: 152.8, rotY: -1.02, poolY: 0.28 };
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
  // Sculpted Limestone Planters furnishing bare Quai d'Orsay (m21-concorde bottom-left), Parvis Notre-Dame (13) & Invalides South Portico (tile 31)!
  const planterSolids = world._m21GroundSolids || (world._m21GroundSolids = []);
  for (const [px, pz, ry, pw, pd] of [
    [194.0, 114.5, -0.06, 4.2, 1.6], [203.0, 112.5, -0.06, 4.2, 1.6],
    [400.5, 149.0, -0.31, 2.4, 1.4], [397.0, 147.0, -0.31, 2.4, 1.4],
    [173.0, 195.0, -0.08, 3.4, 1.4], [185.0, 195.0, -0.08, 3.4, 1.4],
    // Round 23 planters furnishing the bare north & SW plazas in 12-pont-neuf-conciergerie!
    [374.6, 108.4, -0.22, 3.2, 1.4], [357.2, 105.2, -0.22, 2.8, 1.4],
    [353.5, 154.0,  0.42, 3.2, 1.4],
  ]) {
    planterSolids.push({ kind: 'planter', x: px, z: pz, h: -ry, hl: pw / 2, hw: pd / 2, block: 1 });
    const pg = new THREE.Group();
    pg.position.set(px, 0.0, pz); pg.rotation.y = ry;
    const cb = new THREE.Mesh(new THREE.BoxGeometry(pw, 0.32, pd), paleStoneMat);
    cb.position.y = 0.18; cb.castShadow = true; cb.receiveShadow = true; pg.add(cb);
    // Sculpted 3D foliage mounds + varied-height floral clusters inside each stone planter (never a flat green box!)
    const soil = new THREE.Mesh(new THREE.BoxGeometry(pw - 0.32, 0.30, pd - 0.32), new THREE.MeshStandardMaterial({ color: 0x3b2e22, roughness: 0.96 }));
    soil.position.y = 0.22; pg.add(soil);
    const nMounds = Math.max(3, Math.round(pw * 1.4));
    for (let k = 0; k < nMounds; k++) {
      const tx = ((k + 0.5) / nMounds - 0.5) * (pw - 0.56);
      const tz = ((k % 2) * 2 - 1) * (pd * 0.14);
      const sh = new THREE.Mesh(urnTopGeo, boxwoodMat);
      sh.position.set(tx, 0.44 + (k % 2) * 0.05, tz);
      sh.scale.set(0.95, 0.62, 0.85); sh.castShadow = true; pg.add(sh);
      const bMat = (k % 3 === 0) ? bloomWhiteMat : (px > 300 ? bloomRedMat : bloomGoldMat);
      const bm = new THREE.Mesh(bloomClusterGeo, bMat);
      bm.position.set(tx * 0.92, 0.64 + (k % 3) * 0.05, -tz * 0.6);
      bm.scale.set(0.82, 0.62, 0.82); bm.castShadow = true; pg.add(bm);
    }
    g.add(pg);
  }
  // Esplanade des Invalides: 4 WIDE completely distinct Parisian garden parterres (fountain court, diamond marigold, shade meadow, topiary grove!)
  const invSpecs = [[169.0, 128.0, 4], [196.5, 128.0, 5], [169.0, 152.5, 2], [196.5, 152.5, 7]];
  for (const [bx, bz, vIdx] of invSpecs) {
    addLawnTracked(bx, bz, 15.0, 21.0, -0.08, true, true, vIdx);
  }
  // Champs-Élysées planted green promenade verges (flanking the iconic double plane-tree allées!)
  const ceAng = -Math.atan2(76 - 36, 219 - 50);
  for (const [vx, vz] of [
    [106, 42.2], [142, 50.8], [178, 59.2],
    [102, 56.2], [138, 64.8], [174, 73.2],
  ]) {
    addLawnTracked(vx, vz, 20.0, 2.8, ceAng, false, false, 0);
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
  // 3) Eiffel Tower NW & SW approach formal green flanking parterres (m21-eiffel-tower, HUD & 16 — SW uses plain shade meadow v=2 so ZERO repeated flowerbeds!)
  addLawnTracked(89.5, 155.5, 8.4, 4.4, cdmAng, true, true, 5);
  addLawnTracked(67.5, 189.0, 7.8, 4.2, cdmAng, true, true, 2);
  // 4) Place de la Concorde surroundings: Cours la Reine NW & Quai d'Orsay SW manicured boxwood & shade medians (m21-concorde!)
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
  addLawnTracked(124.0,  86.0, 14.0, 5.4, -0.20, true, true, 0);
  addLawnTracked(144.0,  81.5, 16.0, 6.4, -0.15, true, true, 2);
  addLawnTracked(182.0,  79.5, 12.0, 5.4, -0.10, true, true, 0);
  addLawnTracked(153.5, 124.0, 10.0, 6.0, -0.05, true, true, 2);
  addLawnTracked( 98.0, 145.0, 13.0, 5.6, -0.42, true, true, 2);
  addLawnTracked(115.0, 134.0, 11.0, 4.8, -0.22, true, true, 0);
  addLawnTracked(364.0, 107.0, 10.0, 4.6, -0.22, true, true, 2);
  world._m21LawnBoxes = lawnBoxes;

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
        pos.setY(i, Math.max(0.012, h + 0.016));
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
      lb.grp.position.y = Math.max(0.0, maxH + 0.01);
    }
  };
  world._m21DrapeFn = drapeGroundToTerrain;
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
  world._m21GroundDressing = g;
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
  g.name = 'm21:street_detail';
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
  const lampGlassMat = new THREE.MeshStandardMaterial({
    color: 0xeae2c8, emissive: 0x3a321e, emissiveIntensity: 0.25, roughness: 0.25, metalness: 0.1, name: 'paris:lamp_glass',
  });

  // Render instanced classic Parisian Réverbères (base + fluted column + glass lantern + cap)
  if (lampPts.length) {
    const baseG = new THREE.CylinderGeometry(0.11, 0.17, 0.75, 8);
    const poleG = new THREE.CylinderGeometry(0.055, 0.08, 3.1, 8);
    const lanternG = new THREE.CylinderGeometry(0.19, 0.13, 0.48, 6);
    const capG = new THREE.ConeGeometry(0.24, 0.24, 6);
    const imB = new THREE.InstancedMesh(baseG, greenIronMat, lampPts.length);
    const imP = new THREE.InstancedMesh(poleG, greenIronMat, lampPts.length);
    const imL = new THREE.InstancedMesh(lanternG, lampGlassMat, lampPts.length);
    const imC = new THREE.InstancedMesh(capG, greenIronMat, lampPts.length);
    imB.castShadow = imP.castShadow = true;
    lampPts.forEach((p, i) => {
      dummy.rotation.set(0, p.ang, 0); dummy.scale.set(1, 1, 1);
      dummy.position.set(p.x, 0.44, p.z); dummy.updateMatrix(); imB.setMatrixAt(i, dummy.matrix);
      dummy.position.set(p.x, 2.30, p.z); dummy.updateMatrix(); imP.setMatrixAt(i, dummy.matrix);
      dummy.position.set(p.x, 4.05, p.z); dummy.updateMatrix(); imL.setMatrixAt(i, dummy.matrix);
      dummy.position.set(p.x, 4.40, p.z); dummy.updateMatrix(); imC.setMatrixAt(i, dummy.matrix);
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
    const drG = new THREE.BoxGeometry(0.76, 0.035, 0.36);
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
  world._m21StreetDetail = g;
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
  g.name = 'm21:living_city';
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
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, z0] = pts[i], [x1, z1] = pts[i + 1];
      const dx = x1 - x0, dz = z1 - z0;
      const L = Math.hypot(dx, dz);
      if (L < 1.5) continue;
      const steps = Math.max(1, Math.ceil(L / 2.2));
      const segL = L / steps;
      const ang = -Math.atan2(dz, dx);
      // Outward normal pointing strictly toward the Seine water channel (left-hand normal of (dx,dz) is (-dz/L, dx/L))
      const wnx = (-dz / L) * waterSide, wnz = (dx / L) * waterSide;
      for (let s = 0; s < steps; s++) {
        const t = (s + 0.5) / steps;
        const mx = x0 + dx * t, mz = z0 + dz * t;
        const isGap = nearQuayGap(mx, mz);
        // Thick solid cool-grey Parisian granite embankment wall dropping straight into deep Seine water (-2.2 .. +0.26 m) — ZERO sandy tan bank!
        const wall = new THREE.Mesh(new THREE.BoxGeometry(segL + 0.25, 2.46, 2.50), quayGraniteMat);
        wall.position.set(mx + wnx * 0.72, -0.97, mz + wnz * 0.72);
        wall.rotation.y = ang;
        wall.castShadow = true; wall.receiveShadow = true;
        g.add(wall);
        // Submerged cool-grey granite riverside footing sitting cleanly UNDERWATER (top y=-0.34 m -> ZERO stark dark stripe at the waterline!)
        if (!isGap && waterSide !== 0) {
          const foot = new THREE.Mesh(new THREE.BoxGeometry(segL + 0.35, 1.90, 2.60), quayGraniteMat);
          foot.position.set(mx + wnx * 1.95, -1.29, mz + wnz * 1.95);
          foot.rotation.y = ang;
          foot.receiveShadow = true;
          g.add(foot);
        }
        // Cool weathered grey granite overhanging quay coping stone (+0.24 .. +0.34 m) covering dry-side curb joint seamlessly
        const cope = new THREE.Mesh(new THREE.BoxGeometry(segL + 0.22, 0.12, 1.75), quayGraniteMat);
        cope.position.set(mx + wnx * 0.12, 0.29, mz + wnz * 0.12);
        cope.rotation.y = ang;
        cope.receiveShadow = true;
        g.add(cope);
        // Low Parisian cool-grey granite quay parapet (+0.34 .. +0.92 m) stopping CRISP & FLUSH at all 16 bridgeheads & 3 water-steps!
        if (withParapet && !isGap) {
          const par = new THREE.Mesh(new THREE.BoxGeometry(segL + 0.08, 0.56, 0.48), quayGraniteMat);
          par.position.set(mx, 0.63, mz);
          par.rotation.y = ang;
          par.castShadow = true; par.receiveShadow = true;
          g.add(par);
        }
      }
    }
  };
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
  addTreeLine(76, 35.5, 202, 65.5, 11.5);
  addTreeLine(73, 49.0, 198, 79.0, 11.5);
  // Ave Foch, Ave Kléber, Ave Marceau, Ave Friedland
  addTreeLine(26, 33.5, 6, 36.8, 10.0);
  addTreeLine(26, 46.5, 6, 49.8, 10.0);
  addTreeLine(41, 64, 34, 128, 13.0);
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
    // Left Bank Square du Bac & Grenelle SW Quai Branly / Ave de Suffren promenade + Right Bank Passy SW quay (strictly dry land, shot 16!)
    [273.5, 166.5], [277.5, 183.0], [292.0, 174.0],
    [61.0, 187.5], [51.5, 203.0], [44.0, 216.5], [64.0, 194.0], [56.0, 207.0],
    [20.0, 182.0], [28.0, 170.0], [10.0, 196.0],
    // Marais / Rue de Rivoli & Ave Friedland East boulevard trees (shot 15!)
    [354.0, 74.5], [372.0, 78.5], [392.0, 84.0], [412.0, 82.0], [398.0, 108.5], [418.0, 114.0],
    // Round 14 trees furnishing Conciergerie Square (12), Quai du Louvre (10), Eiffel approaches & Concorde flanks!
    [362.0, 130.5], [373.5, 135.5], [312.0, 108.0], [328.0, 110.0], [344.0, 112.0],
    [94.5, 151.0], [72.0, 196.0], [186.5, 72.5], [204.5, 65.5],
    // Round 17–18 trees furnishing Place Vauban / Invalides Dome South (tile 31), west Esplanade (tile 22) & Marais top-left/top-center (shot 15)!
    [154.0, 208.0], [164.0, 218.0], [172.5, 203.5], [185.0, 203.5], [152.0, 149.0],
    [165.0, 234.5], [186.5, 234.0], [195.0, 236.0],
    [358.0,  57.5], [365.5,  64.0], [388.5,  72.5], [399.5,  74.0],
  ]) {
    treePts.push({ x: tx, z: tz, s: 0.78 + R() * 0.44, ry: R() * Math.PI * 2 });
  }

  if (treePts.length) {
    // --- EXACT ANALYTIC TREE-VS-BUILDING CANOPY CLEARANCE GUARD (Round 25 — ZERO trunk or canopy ever crosses ANY building!) ---
    const bldgPolys = [...PARIS_ILOT_POLYS];
    if (world.structures) {
      for (const rec of world.structures.values()) {
        const d = rec?.def;
        if (!d || d.type === 'bridge' || d.type === 'prop' || d.type === 'wall' || d.type === 'crates') continue;
        if (!Number.isFinite(d.x) || !Number.isFinite(d.z) || !Number.isFinite(d.w) || !Number.isFinite(d.d)) continue;
        const rot = d.rot || 0, c = Math.cos(rot), s = Math.sin(rot);
        // Add +0.65m margin for projecting roof eaves, balconies & cornices
        const hw = d.w * 0.5 + 0.65, hd = d.d * 0.5 + 0.65;
        bldgPolys.push([
          [d.x + (-hw) * c - (-hd) * s, d.z + (-hw) * s + (-hd) * c],
          [d.x + ( hw) * c - (-hd) * s, d.z + ( hw) * s + (-hd) * c],
          [d.x + ( hw) * c - ( hd) * s, d.z + ( hw) * s + ( hd) * c],
          [d.x + (-hw) * c - ( hd) * s, d.z + (-hw) * s + ( hd) * c],
        ]);
      }
    }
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
    // Round 25: ALL remaining trees uniquely generated (maxUnique: 200), asymmetric open-branched parisCrown silhouettes,
    // thinned Notre-Dame framing, AND mathematically guaranteed ZERO trunk or canopy clipping into ANY building wall or roof!
    const parisSpecies = [
      'oak', 'plane', 'horse_chestnut', 'poplar', 'oak',
      'fir', 'plane', 'beech', 'horse_chestnut', 'spruce',
      'oak', 'plane', 'poplar', 'horse_chestnut', 'beech',
    ];
    const riverSpecies = ['plane', 'oak', 'horse_chestnut', 'poplar', 'fir', 'beech'];
    const clearedTreePts = [];
    const vegPlacements = [];
    for (let idx = 0; idx < treePts.length; idx++) {
      const p = treePts[idx];
      const nearRiver = Math.abs(p.z - 115) < 26 || (p.x < 95 && p.z > 145 && p.z < 220);
      let sp = nearRiver
        ? riverSpecies[(idx * 3 + 1) % riverSpecies.length]
        : parisSpecies[(idx * 5 + 2) % parisSpecies.length];
      const nb = nearestBuilding(p.x, p.z);
      // Enforce strict canopy clearance: drop any tree < 3.4m from a facade; switch 3.4..6.0m boulevard trees to slender columnar poplar!
      if (nb.dist < 3.4) continue;
      if (nb.dist < 6.0 && sp !== 'poplar') {
        if (nb.dist >= 4.2 && (sp === 'fir' || sp === 'spruce')) {
          // Slender conifer fits cleanly at >= 4.2m
        } else {
          sp = 'poplar';
        }
      }
      const spScale = sp === 'poplar' ? 0.64
        : sp === 'fir' ? 0.64
        : sp === 'spruce' ? 0.58
        : sp === 'oak' ? 0.72
        : sp === 'plane' ? 0.58
        : sp === 'horse_chestnut' ? 0.56
        : 0.64;
      // Wide organic height & silhouette contrast (modestly scaled in Square Jean-XXIII so Notre-Dame dominates!)
      let jitter = (0.74 + ((idx * 17 + 3) % 11) * 0.046) * (p.x > 405 && p.z > 135 ? 0.72 : 1.0);
      // Extra scale clamp when 6.0..7.4m from a facade so even the widest outer branch lobe stays cleanly off the building!
      if (sp !== 'poplar' && nb.dist < 7.4) jitter = Math.min(jitter, 0.84);
      const flatDir = (sp !== 'fir' && sp !== 'spruce' && sp !== 'poplar' && nb.dist < 8.5) ? [nb.dx, nb.dz] : null;
      clearedTreePts.push(p);
      vegPlacements.push({
        species: sp,
        seed: 194400 + idx * 137,
        x: p.x,
        y: -0.08,
        z: p.z,
        scale: spScale * jitter,
        visual: true,
        parisCrown: (sp !== 'fir' && sp !== 'spruce'),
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
        season: { autumn: 0.0, dull: 0.04 },
      });
      const cam = world.camera || (typeof window !== 'undefined' ? window.shadowSix?.camera : null);
      veg.update(0.016, cam);
      world._m21Vegetation = veg;
      if (world.onBelTick) {
        world.onBelTick(() => veg.update(0.05, world.camera || (typeof window !== 'undefined' ? window.shadowSix?.camera : null)));
      }
    } catch (err) {
      console.warn('[m21-paris] official createVegetation failed:', err);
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
    [390, 134, 0.25], [398, 136, 0.25], [386, 146, -2.9], [399, 150, -2.9],
    [295, 96, 0.18], [301, 97, 0.18], [295, 108, -2.95], [301, 109, -2.95],
    [38, 152, -1.02], [44, 158, -1.02], [48, 150, 2.12],
    [136, 121.5, 0.14], [146, 122.8, 0.14], [136, 132.5, -3.0], [146, 133.8, -3.0],
    [426, 145.5, -0.31], [434, 148.0, -0.31],
    // Left Bank Square Voltaire & Square du Bac benches + Eiffel, Trocadéro, Invalides Fountain Court, Concorde & Parvis Notre-Dame!
    [257.5, 134.2, -0.26], [261.0, 126.8, -0.26 + Math.PI],
    [280.4, 172.0, -1.45], [280.8, 177.5, -1.45],
    [68.5, 181.5, -cdmAng + Math.PI * 0.5], [85.5, 169.5, -cdmAng - Math.PI * 0.5],
    [39.5, 159.0, -1.02], [47.5, 152.5, 2.12],
    [164.5, 128.0, 1.50], [173.5, 128.0, -1.64], [169.0, 122.0, 0.0], [169.0, 134.0, Math.PI],
    [198.5, 114.0, -0.06], [231.5, 89.5, -0.20], [399.0, 145.5, -0.31], [395.5, 148.5, -0.31],
    // Round 14 benches furnishing Conciergerie Square (12), Invalides central esplanade (06), Quai du Louvre (10), Quai Malaquais, Concorde flanks & Grenelle/Passy Quays (16)!
    [364.0, 134.5, -0.18], [371.0, 134.5, -0.18], [367.5, 128.5, 2.96],
    [176.0, 136.0, 1.50], [186.5, 140.0, -1.64], [180.0, 152.0, 1.50], [186.0, 152.0, -1.64],
    [314.0, 108.5, -0.18], [326.0, 110.2, -0.18], [338.0, 112.0, -0.18],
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
    const rx = 218.5 + Math.cos(a0) * (concR - 0.95), rz = 70.5 + Math.sin(a0) * (concR - 0.95);
    const ped = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.4, 0.95), stoneCurbMat);
    ped.position.set(rx, 0.70, rz); ped.castShadow = true; g.add(ped);
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 3.6, 8), greenIronMat);
    col.position.set(rx, 3.1, rz); col.castShadow = true; g.add(col);
    const prow = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.24, 0.22), goldMat);
    prow.position.set(rx, 3.4, rz); prow.rotation.y = -a0; g.add(prow);
    const globe = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 6), marbleMat);
    globe.position.set(rx, 5.1, rz); g.add(globe);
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

  // --- 5. BUSTLING 1940s PARISIAN CAFÉ TERRACES (Round Marble Tables & Bentwood Chairs!) ---
  const tablePts = [];
  const cafeZones = [
    // Café de la Seine (strictly along west & south terrace rim, clear of Green Beret/Spy path!)
    [279.6, 134.5, 0, 3], [279.6, 138.0, 0, 2],
    // Left Bank Square Voltaire & Saint-Germain bistrot terraces!
    [262.0, 139.0, 0.24, 3], [291.5, 166.0, 0.18, 3],
    // 7th Arr., Rue Saint-Dominique, Saint-Germain & Quartier Latin street bistrots!
    [131, 146, 0.12, 4], [142, 160, 0.14, 3], [244, 152, 0.22, 4], [258, 168, 0.22, 4],
    [332, 174, 0.24, 4], [354, 184, 0.24, 4], [322, 68, 0.22, 4], [156, 48, 0.22, 4],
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
    [336, 178, 0.24, 1], [340, 179.0, 0.24, 4], [344, 180.0, 0.24, 2],
    [252, 174, 0.24, 2], [256, 175.0, 0.24, 5], [260, 176.0, 0.24, 1],
    [362, 93.2, 0.34, 0], [366, 94.6, 0.34, 4], [370, 96.0, 0.34, 2],
    // Open-square market & flower stalls: Champ de Mars flank, Esplanade des Invalides, Louvre Forecourt, Concorde edge, Parvis Notre-Dame & Left Bank Squares!
    [94, 169,  0.56, 3], [98, 171.5, 0.56, 1],
    [159.0, 131.0, 1.52, 4], [159.5, 135.0, 1.52, 0], [204, 134, -1.52, 2], [204.5, 138.5, -1.52, 5],
    [296, 102, 0.18, 0], [300, 102.8, 0.18, 3],
    [384.0, 131.8, 0.24, 1], [388.0, 133.0, 0.24, 4], [392.0, 134.0, 0.24, 2],
    [403.5, 146.5, -0.31, 3], // Parvis Notre-Dame right-side flower & book stall (furnishes shot 13!)
    [270.0, 133.5, 0.25, 5], [270.0, 171.5, 1.45, 1],
    // Round 14 stalls furnishing Eiffel approach, Conciergerie Square (12), Concorde NW, Quai Malaquais, Passy & Grenelle quays (16)!
    [94.0, 157.5, 0.56, 4], [71.0, 193.0, 0.56, 2],
    [373.5, 130.0, -0.18, 1], [193.5, 81.5, -0.20, 5],
    [324.0, 135.5, 0.20, 0], [31.0, 166.0, -0.96, 3], [58.0, 212.0, -1.00, 4],
    // Round 16 quay market stalls furnishing concorde bottom-right (Quai Anatole-France), 18 top quay (Quai des Tuileries) & 16 top-left (Quai de Passy)!
    [237.5, 117.8, 0.24, 1], [244.0, 119.5, 0.24, 5],
    [257.5,  96.8, 0.24, 2], [263.5,  97.8, 0.24, 0],
    [ 11.5, 194.5,-0.96, 4], [ 25.0, 177.5,-0.96, 1],
    // Round 17–19 market stalls furnishing Place Vauban / Invalides Dome South & bottom boulevard (tile 31) + Marais top-left/top-center (shot 15)!
    [155.5, 220.5, 0.14, 3], [160.5, 220.5, 0.14, 0],
    [172.0, 195.0, 0.08, 3],
    [151.0, 237.5, 0.08, 5], [162.5, 237.5, 0.08, 0],
    [170.5, 236.5, 0.08, 1], [176.5, 236.5, 0.08, 4], [181.5, 236.5, 0.08, 2], [186.0, 237.5, 0.08, 3],
    [362.0,  60.5, 0.24, 5], [367.5,  62.5, 0.24, 1], [379.0,  68.5, 0.24, 0], [384.5,  70.0, 0.24, 3],
  ];
  const awningOchre = new THREE.MeshStandardMaterial({ map: makeStripedAwningTexture('#9e7428', '#e6dcbe', 4), roughness: 0.88, name: 'paris:awning_ochre' });
  const awningTerra = new THREE.MeshStandardMaterial({ map: makeStripedAwningTexture('#8a3c2a', '#dfd4bc', 5), roughness: 0.88, name: 'paris:awning_terra' });
  const awningOlive = new THREE.MeshStandardMaterial({ map: makeStripedAwningTexture('#44543c', '#e4dcc4', 6), roughness: 0.88, name: 'paris:awning_olive' });
  const awningMats = [awningRed, awningGreen, awningBlue, awningOchre, awningTerra, awningOlive];
  const stallClothMat = new THREE.MeshStandardMaterial({ color: 0xe2d8c2, roughness: 0.90, name: 'paris:stall_linen' });
  const produceRedMat = new THREE.MeshStandardMaterial({ color: 0xa62e26, roughness: 0.78, name: 'paris:stall_apples' });
  const produceGrnMat = new THREE.MeshStandardMaterial({ color: 0x456e32, roughness: 0.84, name: 'paris:stall_greens' });
  const produceGldMat = new THREE.MeshStandardMaterial({ color: 0xc99a44, roughness: 0.82, name: 'paris:stall_bread' });
  const produceLavMat = new THREE.MeshStandardMaterial({ color: 0x7b5c96, roughness: 0.84, name: 'paris:stall_flowers' });
  const produceBluMat = new THREE.MeshStandardMaterial({ color: 0x2c486b, roughness: 0.82, name: 'paris:stall_cloth_b' });
  const bottleGrnMat  = new THREE.MeshStandardMaterial({ color: 0x1d3b22, roughness: 0.28, metalness: 0.15, name: 'paris:stall_bottle' });
  const terraPotMat   = new THREE.MeshStandardMaterial({ color: 0x9c5234, roughness: 0.88, name: 'paris:stall_pot' });
  const moundGeo      = new THREE.SphereGeometry(0.24, 7, 5);
  marketStalls.forEach(([mx, mz, ry, ci], sIdx) => {
    const sg = new THREE.Group();
    sg.position.set(mx, 0.16, mz);
    sg.rotation.y = -ry + ((sIdx % 3) - 1) * 0.03;
    const wVar = 2.45 + (sIdx % 3) * 0.18;
    const hVar = 2.26 + ((sIdx + 1) % 3) * 0.09;
    const tbl = new THREE.Mesh(new THREE.BoxGeometry(wVar, 0.80, 1.12), sIdx % 2 === 0 ? woodOakMat : sandbagMat);
    tbl.position.set(0, 0.41, 0); tbl.castShadow = true; sg.add(tbl);
    if (sIdx % 2 === 1) {
      const cloth = new THREE.Mesh(new THREE.BoxGeometry(wVar + 0.06, 0.06, 1.18), stallClothMat);
      cloth.position.set(0, 0.83, 0); sg.add(cloth);
    }
    for (const ox of [-wVar * 0.46, wVar * 0.46]) {
      for (const oz of [-0.48, 0.48]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.042, hVar, 6), woodOakMat);
        post.position.set(ox, hVar * 0.5, oz); sg.add(post);
      }
    }
    const roof = new THREE.Mesh(new THREE.BoxGeometry(wVar + 0.28, 0.08, 1.56), awningMats[ci % awningMats.length]);
    roof.position.set(0, hVar + 0.02, 0); roof.rotation.x = 0.18 + (sIdx % 3) * 0.03; roof.castShadow = true; sg.add(roof);
    // 6 distinct Parisian goods displays so adjacent stalls NEVER look identical!
    const kind = sIdx % 6;
    if (kind === 0) {
      // Fruit & vegetable baskets (crimson apples, leafy greens, golden pears)
      for (const [cx, gMat] of [[-0.74, produceRedMat], [0.0, produceGrnMat], [0.74, produceGldMat]]) {
        const cr = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.24, 0.52), woodOakMat);
        cr.position.set(cx, 0.94, 0.04); sg.add(cr);
        const md = new THREE.Mesh(moundGeo, gMat);
        md.position.set(cx, 1.08, 0.04); md.scale.set(1.15, 0.62, 1.0); sg.add(md);
      }
    } else if (kind === 1) {
      // Florist stall: terracotta pots with crimson, gold & lavender bouquets!
      for (const [cx, fMat] of [[-0.78, produceRedMat], [-0.26, produceGldMat], [0.26, produceLavMat], [0.78, produceRedMat]]) {
        const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.10, 0.24, 7), terraPotMat);
        pot.position.set(cx, 0.95, 0.06); sg.add(pot);
        const fl = new THREE.Mesh(moundGeo, fMat);
        fl.position.set(cx, 1.14, 0.06); fl.scale.set(0.88, 0.78, 0.88); sg.add(fl);
      }
    } else if (kind === 2) {
      // Boulangerie: golden baguettes & round miche loaves on pale linen!
      for (const cx of [-0.62, 0.0, 0.62]) {
        const loaf = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.58, 6), produceGldMat);
        loaf.rotation.x = Math.PI * 0.5; loaf.rotation.z = 0.25;
        loaf.position.set(cx, 0.90, 0.04); sg.add(loaf);
      }
      const miche = new THREE.Mesh(moundGeo, produceGldMat);
      miche.position.set(-0.32, 0.92, -0.18); miche.scale.set(1.1, 0.55, 1.1); sg.add(miche);
      const bsk = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.28, 0.48), sandbagMat);
      bsk.position.set(0.45, 0.96, -0.10); sg.add(bsk);
    } else if (kind === 3) {
      // Fabric & drapery merchant: colorful rolled French cloth bolts!
      for (const [cx, bMat] of [[-0.68, produceBluMat], [-0.22, stallClothMat], [0.24, produceRedMat], [0.70, produceGldMat]]) {
        const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.76, 8), bMat);
        bolt.rotation.x = Math.PI * 0.5; bolt.position.set(cx, 0.94, 0.02); sg.add(bolt);
      }
    } else if (kind === 4) {
      // Fromagerie & wine merchant: golden cheese wheels + dark-green wine bottles!
      for (const cx of [-0.65, -0.12]) {
        const ch = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.14, 10), produceGldMat);
        ch.position.set(cx, 0.91, 0.05); sg.add(ch);
      }
      for (const cx of [0.36, 0.54, 0.72, 0.90]) {
        const bt = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.055, 0.34, 6), bottleGrnMat);
        bt.position.set(cx, 1.00, 0.04); sg.add(bt);
      }
    } else {
      // Antique book & print seller: colorful stacked folios & angled print boards!
      for (const [cx, bMat] of [[-0.70, produceRedMat], [-0.24, produceBluMat], [0.24, stallClothMat], [0.72, produceGldMat]]) {
        const st = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.16 + (cx > 0 ? 0.08 : 0), 0.44), bMat);
        st.position.set(cx, 0.92, 0.05); st.rotation.y = cx * 0.3; sg.add(st);
      }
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
        const sb = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.38, 0.48), sandbagMat);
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
    // Steel Czech hedgehog anti-tank obstacle flanking each side
    for (const sz of [-2.4, 2.4]) {
      for (const rot of [[0.6, 0, 0.5], [-0.6, 0.5, 0], [0, -0.6, -0.5]]) {
        const beam = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.45, 0.12), darkIronMat);
        beam.position.set(1.1, 0.55, sz);
        beam.rotation.set(...rot);
        cg.add(beam);
      }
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
  // Flanking steel Czech hedgehogs just outside the Kommandantur south gate piers (cleanly clear of x=261 gate opening!)
  for (const hx of [256.0, 265.6]) {
    for (const rot of [[0.6, 0, 0.5], [-0.6, 0.5, 0], [0, -0.6, -0.5]]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.11, 1.35, 0.11), darkIronMat);
      beam.position.set(hx, 0.68, 90.4);
      beam.rotation.set(...rot);
      g.add(beam);
    }
    hqPropColliders.push([hx, 90.4, 0.70]);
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
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.34, 0.44), sandbagMat);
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
      const b1 = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.34, 0.42), sandbagMat);
      b1.position.set(Math.sin(a) * 1.15, 0.18, Math.cos(a) * 1.15); b1.rotation.y = a; b1.castShadow = true; npG.add(b1);
      const b2 = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.34, 0.42), sandbagMat);
      b2.position.set(Math.sin(a) * 1.15, 0.50, Math.cos(a) * 1.15); b2.rotation.y = a + 0.08; b2.castShadow = true; npG.add(b2);
    }
    const nc = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.68, 0.76), woodOakMat);
    nc.position.set(0, 0.34, -0.2); nc.castShadow = true; npG.add(nc);
    g.add(npG);
    hqPropColliders.push([383.2, 136.5, 1.25]);
  }

  // --- 10. REAL 3D WWII MILITARY & 1940 PARIS CIVILIAN VEHICLES (Official Shadow Six Vehicle Library!) ---
  const vehiclePlacements = [
    // Champs-Élysées & Place de l'Étoile (German garrison convoy & parked staff cars!)
    ['sdkfz251_c',        72.0,  37.5,  0.23, 'grey'],
    ['opel_blitz_cargo', 112.0,  47.5,  0.23, 'grey'],
    ['horch901',         124.0,  50.5,  0.23, 'grey_top'],
    ['citroen11',        158.0,  64.5, -2.91, 'grey'],
    ['kubelwagen',       188.0,  66.0,  0.23, 'grey_top'],
    ['r75_sidecar',       79.0,  46.5,  0.23, 'grey'],
    // Place de la Concorde & Rue de Rivoli (staff cars, Opel Blitz convoy trucks, motorcycles & civilian Traction Avants!)
    ['horch901',         207.5,  60.8,  0.15, 'grey'],
    ['opel_blitz_cargo', 238.0,  71.5, -0.08, 'grey'],
    ['horch901',         274.5,  70.5,  0.12, 'grey_top'],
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
    ['kubelwagen',       387.5, 136.5,  0.25, 'grey_top'],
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
    ['opel_blitz_cargo', 382.0,  74.0,  0.24, 'grey'],
    ['citroen11',        404.0,  79.5,  0.24, 'grey'],
    ['horch901',         416.0, 111.0,  0.30, 'grey_top'],
    ['r75_sidecar',      372.0,  73.5,  0.24, 'grey'],
    ['citroen11',         54.0, 198.5, -1.02, 'grey'],
    ['horch901',          62.0, 182.5,  0.56, 'grey_top'],
    ['r75_sidecar',       46.5, 212.0, -1.02, 'grey'],
    ['citroen11',         14.0, 188.0, -0.96, 'grey'],
    ['citroen11',        276.0, 145.0,  0.22, 'grey'],
    ['r75_sidecar',      264.5, 141.5,  0.28, 'grey'],
    // Round 13 & 14 traffic + kerbside parked cars furnishing Champs-Élysées (02), Marais/Rivoli East (15), Trocadéro (03), Eiffel, Invalides (06), Concorde, Conciergerie (12), Quays (10, 11, 16)!
    ['citroen11',         46.5, 145.5, -1.02, 'grey'],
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
    ['r75_sidecar',      362.0,  86.5,  0.30, 'grey'],
    ['citroen11',        384.0,  92.0,  3.44, 'grey'],
    ['horch901',         368.0, 100.5,  0.30, 'grey_top'],
    ['citroen11',        387.5, 102.5,  3.44, 'grey'],
    ['r75_sidecar',      424.0, 112.0,  0.30, 'grey'],
    // Bare-apron & quay vehicles: Eiffel approach, Conciergerie Square (12), Invalides center (06), Concorde flanks, Quai du Louvre (10), Quai Malaquais, Grenelle & Passy (16)!
    ['citroen11',         86.0, 152.0,  0.56, 'grey'],
    ['horch901',          66.0, 189.0,  0.56, 'grey_top'],
    ['citroen11',        369.5, 136.5, -0.18, 'grey'],
    ['horch901',         182.8, 158.0, -0.08, 'grey_top'],
    ['citroen11',        190.0,  74.0,  0.22, 'grey'],
    ['horch901',         198.0,  62.0,  3.36, 'grey_top'],
    ['citroen11',        246.0,  76.0,  0.20, 'grey'],
    ['r75_sidecar',      236.5,  65.5,  3.34, 'grey'],
    ['citroen11',        222.0, 117.5, -0.18, 'grey'],
    ['citroen11',        316.0, 108.5, -0.18, 'grey'],
    ['horch901',         332.0, 110.5,  2.96, 'grey_top'],
    ['citroen11',        314.0, 134.0, -0.20, 'grey'],
    ['r75_sidecar',      336.0, 139.5,  2.94, 'grey'],
    ['citroen11',         26.0, 174.0, -0.96, 'grey'],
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
    // 3) Pont Alexandre III (m21-concorde, 06)
    ['horch901',         175.10,  98.25,  1.501, 'grey_top', 4.00],
    ['citroen11',        179.68, 103.45,  4.643, 'grey',     4.00],
    // 4) Pont de la Concorde (shot 07 underpass & 08!)
    ['citroen11',        211.91,  95.26,  1.641, 'grey',     4.02],
    ['horch901',         215.71, 101.04,  4.782, 'grey_top', 4.02],
    // 5) Pont Royal (shots 11, 17, 18!)
    ['citroen11',        277.61, 110.90,  1.798, 'grey',     3.90],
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
    // Round 15 extra moored skiffs along Petit Bras (m21-notre-dame), Passy (16) & Cours Albert 1er (05)!
    ['rowboat',          382.0, 152.5,  0.40, 'wood'],
    ['rowboat',          417.6, 165.4,  0.32, 'wood'],
    ['rowboat',           14.2, 215.2, -0.86, 'wood'],
    ['rowboat',          101.4, 112.2, -0.48, 'wood'],
    // Round 15 kerbside parked 1940s cars along Quai de Montebello (m21-notre-dame), Quai de Passy (16) & Cours Albert 1er (05)!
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
    for (let i = 0; i < vehiclePlacements.length; i++) {
      const [asset, vx, vz, rotY, paint, deckY] = vehiclePlacements[i];
      if (!resolveVehicle(asset)) continue;
      const vis = createVehicleVisual(asset, { theater: 'temperate', seed: 1944 + i * 17, paint });
      if (!vis) continue;
      addVehicleReleaser(() => vis.dispose());
      const holder = new THREE.Group();
      holder.position.set(vx, deckY != null ? deckY : (asset === 'rowboat' ? -0.10 : 0.04), vz);
      holder.rotation.y = Math.PI / 2 - rotY;
      holder.add(vis.object3d);
      g.add(holder);
    }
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
    [195.0,  93.4,  0.08],  // Right Bank between Pont Alexandre III & Pont de la Concorde
    [252.4, 111.5, -0.24],  // Left Bank Quai Anatole-France
    [243.6, 100.2, -0.22],  // Right Bank Quai des Tuileries
    [309.7, 115.6, -0.18],  // Right Bank Quai du Louvre
    [330.3, 128.4, -0.22],  // Left Bank Quai Malaquais
    [370.1, 116.6,  0.22],  // Grand Bras north quay west of La Conciergerie
    [422.0, 126.5, -0.28],  // Grand Bras north quay beside Notre-Dame
  ];
  for (const [bx, bz, ry] of bargeCoords) placeClone(bargeProto, bx, -0.08, bz, ry, 0.78);

  // 12 Parisian Octagonal Newspaper Kiosks ("Kiosques à Journaux") with varied dome/body patinas & 1944 poster wraps (ZERO identical kiosk clones!)
  const kioskPts = [
    [88.0, 49.0, 0.2], [150, 55.2, 0.2], [204, 80, 0.1], [238, 80, 0.0],
    [101.5, 171.5, 0.55], [174, 146, 0.0], [268, 146, 0.2], [358, 162, 0.25],
    [388.0, 81.5, 0.24], [58.0, 194.5, -1.0], [427.5, 157.5, -0.30], [34.5, 159.0, -1.02],
    [340.0, 112.0, -0.18], // Quai du Louvre east kiosk (furnishes shot 10!)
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

  // Diverse Colorful 3D Antique Books, Yellowed Engravings, Vintage Paris Maps & Leather Folios inside ALL 4 Quai Voltaire Bouquiniste Green Boxes (kills identical book-box clones in shot 18!)
  const bouqPalettes = [
    [0x8f2822, 0xd8cba8, 0x254062, 0xb58632],
    [0x2b5038, 0xe4d9bc, 0x7a3428, 0x3a5272],
    [0x9e6a26, 0x6c2838, 0xdccfa8, 0x2e4a52],
    [0x3c4b68, 0x9c3b28, 0xe0d6b8, 0x627042],
  ];
  const bouqSpecs = [
    [260.0, 120.5, 16 * Math.PI / 180, false],
    [267.5, 122.4, 16 * Math.PI / 180, false],
    [294.0, 128.0, 16 * Math.PI / 180, false],
    [303.0, 130.0, 16 * Math.PI / 180, false],
    // Round 14 extra Quai du Louvre (shot 10!) & Quai Malaquais (m21-left-bank!) full green book-box stands with unique colorful books & prints!
    [314.0, 111.5,  10 * Math.PI / 180, true],
    [324.0, 113.0,  10 * Math.PI / 180, true],
    [336.0, 114.6,  10 * Math.PI / 180, true],
    [316.0, 130.5,  14 * Math.PI / 180, true],
    [330.0, 133.5,  14 * Math.PI / 180, true],
    // Round 15 Bouquiniste stands furnishing Quai de Montebello/St-Michel (m21-notre-dame bottom), Quai de Passy (16 top-left) & Cours Albert 1er (05 top)!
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
    [287.5, 105.0,  14 * Math.PI / 180, true],
  ];
  const bouqBoxMat = new THREE.MeshStandardMaterial({ color: 0x1a3e28, roughness: 0.72, metalness: 0.12, name: 'paris:bouq_box_green' });
  bouqSpecs.forEach(([bx, bz, rot, buildBox], bi) => {
    const bg = new THREE.Group();
    bg.position.set(bx, 0.0, bz);
    bg.rotation.y = -rot;
    if (buildBox) {
      for (const ox of [-0.95, 0.95]) {
        const body = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.96, 0.62), bouqBoxMat);
        body.position.set(ox, 0.48, 0); body.castShadow = true; body.receiveShadow = true; bg.add(body);
        const lid = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.56, 0.06), bouqBoxMat);
        lid.position.set(ox, 1.18, -0.28); lid.rotation.x = -0.22; lid.castShadow = true; bg.add(lid);
      }
    }
    const pal = bouqPalettes[bi % bouqPalettes.length];
    const bMats = pal.map((hex, k) => new THREE.MeshStandardMaterial({ color: hex, roughness: 0.80, name: `paris:bouq_item_${bi}_${k}` }));
    // Two open green box compartments per stand: vary book stacks, tilted print folios, vintage maps & posters!
    for (let slot = 0; slot < 8; slot++) {
      const ox = -1.55 + slot * 0.44;
      const mat = bMats[(slot + bi) % bMats.length];
      if ((slot + bi) % 3 === 0) {
        // Propped vintage Parisian engraving / antique map board leaning against the open green lid!
        const print = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.36, 0.03), mat);
        print.position.set(ox, 1.18, -0.14); print.rotation.x = -0.28; print.rotation.z = ((slot % 3) - 1) * 0.08;
        bg.add(print);
      } else {
        // Distinct leather-bound book stack at varied height & angle inside the open tray
        const h = 0.10 + ((slot * 3 + bi) % 4) * 0.045;
        const bk = new THREE.Mesh(new THREE.BoxGeometry(0.30, h, 0.28), mat);
        bk.position.set(ox, 0.96 + h * 0.5, 0.04); bk.rotation.y = ((slot % 3) - 1) * 0.16;
        bg.add(bk);
      }
    }
    g.add(bg);
  });

  // Place de la Concorde: ALL 8 Monumental Seated French-City Statues on the octagonal perimeter!
  const statuePts = [];
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
    const sx = 218.5 + Math.cos(a) * (concR + 0.35);
    const sz = 70.5 + Math.sin(a) * (concR + 0.35);
    placeClone(statueProto, sx, 0.04, sz, -a + Math.PI / 2, 0.66);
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
    [208.5, 82.5, 0.12], [186, 166, 1.48], [305, 105, -0.18], [385, 139, 0.25],
    // Extra carts furnishing Marais/Rivoli East (15), Grenelle SW (16), Saint-Germain (11), Concorde, Notre-Dame, Eiffel, Invalides & Passy!
    [378.0, 77.5, 0.22], [408.0, 106.5, 0.28], [58.0, 203.0, -0.95], [286.0, 150.0, 0.22], [412.5, 150.5, -0.30],
    [235.5, 86.0, -0.20], [318.0, 154.5, 0.24],
    [96.5, 149.5, 0.56], [179.0, 162.5, -0.08], [186.0, 78.5, -0.20], [16.0, 184.0, -0.96],
    // Round 18–19 carts furnishing Tile 31 bottom-left & bottom-right boulevard + Shot 15 Marais square!
    [146.5, 232.0, 0.14], [197.5, 237.0, 0.12], [400.5, 68.5, 0.24],
  ];
  for (const [cx, cz, ry] of cartPts) placeClone(cartProto, cx, 0.04, cz, ry, 0.92);

  // Additional Parisian Réverbère Street Lamps framing bare aprons (Eiffel plaza, Trocadéro, Concorde/Quai d'Orsay, Invalides central avenue, Conciergerie Square, Quai du Louvre & Parvis Notre-Dame!)
  const apronLampPts = [
    [65.5, 174.5], [75.5, 163.5], [86.5, 173.5], [76.5, 184.5],
    [32.5, 144.0], [39.5, 154.0], [42.0, 144.5], [47.5, 154.0],
    [194.5, 117.0], [204.0, 115.0], [231.5, 84.5], [239.0, 87.5],
    [164.0, 122.0], [174.0, 134.0], [397.5, 143.5], [402.0, 149.5],
    // Round 14 lamp rows: Invalides central esplanade (06), Conciergerie Square (12), Quai du Louvre (10), Concorde NW & Grenelle/Passy quays (16)!
    [176.5, 124.0], [177.2, 138.0], [178.0, 152.0], [189.0, 124.0], [189.5, 138.0], [190.2, 152.0],
    [362.5, 134.0], [372.5, 131.5], [308.0, 108.5], [320.0, 110.2], [332.0, 112.0], [344.0, 113.8],
    [188.0, 68.0], [199.0, 74.0], [248.0, 84.0], [56.0, 196.0], [46.0, 212.0], [24.0, 176.0], [14.0, 192.0],
    // Round 15 quay lamps along Quai de Montebello (m21-notre-dame), Quai de Passy (16) & Cours Albert 1er (05)!
    [356.5, 148.0], [372.5, 158.0], [386.5, 166.5], [404.0, 173.5], [418.0, 178.5], [434.0, 183.5],
    [10.0, 207.5], [22.0, 192.5], [36.0, 173.0],
    [88.0, 109.5], [104.0, 102.0], [126.0, 95.5], [142.0, 92.0], [158.0, 89.5],
    // Round 16 quay lamps along 07 left quay, concorde bottom-right, 18 top quay & 16 top-left!
    [204.5, 110.5], [228.0, 113.0], [239.0, 116.2], [250.0, 119.5],
    [252.5,  97.0], [262.5,  99.5], [272.0, 102.0],
    [ 14.0, 200.5], [ 27.0, 183.5], [ 33.5, 175.0],
    // Round 17–19 lamps furnishing Place Vauban / Invalides Dome South (tile 31), west Esplanade (tile 22) & Marais top-left/top-center (shot 15)!
    [153.5, 217.5], [164.5, 206.5], [173.0, 198.5], [185.0, 198.5], [149.0, 144.5], [156.5, 145.5],
    [168.5, 188.5], [175.0, 193.5], [143.5, 235.5], [161.5, 237.5],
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
  for (const [sx, sz, ry] of [
    [204.0, 65.0, 0.35], [233, 84, -0.2], [176, 166, 0.05], [190, 118, 0.05],
    [298, 92, 0.2], [344, 102, 0.25], [44, 160, 0.55], [122, 206, 0.56],
  ]) {
    const nest = new THREE.Group();
    nest.position.set(sx, 0.04, sz);
    nest.rotation.y = -ry;
    for (let k = 0; k < 5; k++) {
      const a = (k - 2) * 0.38;
      const b1 = new THREE.Mesh(sandG, sandbagMat);
      b1.position.set(Math.sin(a) * 1.45, 0.18, Math.cos(a) * 1.45);
      b1.rotation.y = a; b1.castShadow = true; nest.add(b1);
      const b2 = new THREE.Mesh(sandG, sandbagMat);
      b2.position.set(Math.sin(a) * 1.45, 0.52, Math.cos(a) * 1.45);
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
  // Furnishes the full length of Quai de Montebello/St-Michel (m21-notre-dame bottom), Quai de Passy (16 top-left) & Cours Albert 1er (05 top)!
  {
    const barrelMat = new THREE.MeshStandardMaterial({ color: 0x5c3c24, roughness: 0.86, name: 'paris:wine_barrel' });
    const tarpMat   = new THREE.MeshStandardMaterial({ color: 0x6f6856, roughness: 0.92, name: 'paris:cargo_tarp' });
    const barrelGeo = new THREE.CylinderGeometry(0.32, 0.30, 0.84, 10);
    const hoopBGeo  = new THREE.CylinderGeometry(0.335, 0.335, 0.05, 10);
    const quayCargoSpots = [
      // Quai de Montebello / St-Michel (m21-notre-dame bottom!)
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
      [285.5, 103.5,  0.22],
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

    // 9 Seated/standing 1940s Parisian Seine Anglers ("Pêcheurs à la ligne") with angled bamboo fishing rods out over the water (block: 0!)
    const anglerSkin = new THREE.MeshStandardMaterial({ color: 0xe6be9e, roughness: 0.72, name: 'paris:angler_skin' });
    const anglerCoats = [0x6e849c, 0xa8926a, 0x5c7258, 0x986454, 0xc4b692].map((hex, i) =>
      new THREE.MeshStandardMaterial({ color: hex, roughness: 0.84, name: `paris:angler_coat_${i}` }));
    const anglerHatMat = new THREE.MeshStandardMaterial({ color: 0xd4c290, roughness: 0.86, name: 'paris:angler_straw' });
    const rodMat = new THREE.MeshStandardMaterial({ color: 0x8e7444, roughness: 0.78, name: 'paris:bamboo_rod' });
    const anglerSpots = [
      // Quai de Montebello facing north over Petit Bras (m21-notre-dame bottom!)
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
    anglerSpots.forEach(([ax, az, ry], ai) => {
      const ag = new THREE.Group();
      ag.position.set(ax, 0.14, az);
      ag.rotation.y = ry;
      const cMat = anglerCoats[ai % anglerCoats.length];
      // Folding wooden fishing stool & wicker creel basket beside angler
      const stool = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.44, 0.36), woodOakMat);
      stool.position.set(0, 0.22, -0.06); stool.castShadow = true; ag.add(stool);
      const creel = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.32, 0.26), anglerHatMat);
      creel.position.set(0.44, 0.16, -0.04); creel.castShadow = true; ag.add(creel);
      // Seated angler torso, legs, head & straw boater/beret
      const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.17, 0.64, 8), cMat);
      torso.position.set(0, 0.74, -0.02); torso.castShadow = true; ag.add(torso);
      const legs = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.22, 0.48), darkIronMat);
      legs.position.set(0, 0.48, 0.20); ag.add(legs);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.125, 8, 6), anglerSkin);
      head.position.set(0, 1.18, 0.02); head.castShadow = true; ag.add(head);
      const hat = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.21, 0.06, 10), anglerHatMat);
      hat.position.set(0, 1.28, 0.02); ag.add(hat);
      // Slender 2.9 m bamboo fishing rod angled cleanly out over the Seine waterline!
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.028, 2.9, 5), rodMat);
      rod.position.set(0.14, 1.28, 1.28);
      rod.rotation.x = 1.24;
      rod.castShadow = true;
      ag.add(rod);
      g.add(ag);
    });
  }

  // --- 12. 1940s OCCUPIED PARIS CIVILIAN PEDESTRIANS & STROLLING PAIRS (150+ vibrant figures, 1.80-2.00m heroic isometric scale, bright shot-18 1940s coat palette, block: 0!) ---
  const civSpots = [
    // Round 15 strolling pedestrians & couples along Quai de Montebello (m21-notre-dame), Quai de Passy (16) & Cours Albert 1er (05)!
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
    [170.5, 192.5,  0.5], [174.5, 190.0, -2.0], [145.5, 229.5,  0.4], [153.5, 236.5, -1.8], [160.5, 236.0,  1.1],
    [174.5, 198.5,  0.5], [184.5, 199.5, -2.2], [174.0, 203.0,  1.6], [184.0, 202.5, -0.9],
    [167.5, 235.0,  0.3], [173.5, 235.5, -2.1], [182.5, 234.5,  0.8], [186.5, 235.5, -0.7], [188.0, 234.0, -1.6], [192.0, 236.5,  2.4], [196.5, 235.0,  2.2],
    [153.5, 148.5,  0.3], [155.5, 144.0, -2.1],
    [356.5,  56.5,  0.4], [360.0,  59.5, -2.4], [364.5,  61.5,  1.2], [369.0,  63.5, -0.8],
    [382.0,  69.5,  0.6], [387.5,  71.5, -2.2], [391.5,  70.0,  1.4], [397.5,  71.0, -0.5], [401.0,  71.5,  2.3],
    [287.0, 102.8,  0.5], [289.5, 103.8, -2.2],
    // Marais / Rue de Rivoli & Ave Friedland East (shot 15 — doubled sidewalk life!)
    [364.0, 91.2, 0.3], [365.1, 91.6, 3.1], [378.5, 95.5, 0.2], [386.0, 79.0, 2.8],
    [396.5, 81.5, -0.4], [397.4, 82.0, 2.2], [408.5, 102.0, 0.6], [352.0, 71.5, 1.4],
    [360.0, 75.5, 0.4], [361.1, 75.9, -2.5], [372.0, 75.0, 1.8], [381.0, 80.5, -0.6],
    [390.0, 75.0, 0.2], [402.0, 79.5, 2.9], [403.0, 80.0, -0.4], [412.0, 85.0, 1.2],
    [369.0, 97.5, -1.2], [379.0, 99.0, 0.8], [389.0, 102.0, 2.4], [405.0, 107.0, -0.5],
    // Grenelle SW Quays & Ave de Suffren + Right Bank Passy SW quay (shot 16 — lively quays!)
    [62.5, 189.0, -0.9], [63.4, 189.7, 2.1], [55.5, 199.5, 0.5], [61.5, 198.0, 1.8],
    [68.0, 186.5, -0.6], [50.0, 211.5, 0.8], [24.0, 176.0, 0.4], [25.0, 176.6, -2.5],
    [53.0, 204.0, 1.1], [63.0, 206.0, -1.8], [71.0, 200.0, 0.6], [19.0, 184.0, -0.5], [29.0, 169.0, 2.1],
    // Pont Royal / Blvd Saint-Germain / Square Voltaire / Street Detail (shots 11, 18, m21-street-detail, m21-marais-variety!)
    [262.0, 137.0, 0.4], [263.1, 137.4, 3.0], [271.5, 148.0, 1.2], [283.5, 152.5, -1.5],
    [256.5, 127.0, 0.2], [136.0, 142.5, 0.3], [137.1, 142.8, 3.1], [148.0, 145.5, -0.8],
    [131.5, 139.0, 1.4], [143.5, 143.5, -2.1], [126.5, 137.5, 0.5],
    [343.5, 176.5, 0.2], [344.5, 177.2, 2.7], [345.5, 177.6, -0.5],
    // Quai du Louvre (shot 10!), Quai Malaquais (m21-left-bank!) & Conciergerie Square (shot 12!)
    [310.0, 110.5, 0.4], [311.1, 110.9, -2.4], [322.0, 112.0, 1.6], [334.0, 113.5, -0.5], [343.0, 114.8, 2.1],
    [312.0, 131.5, -0.3], [322.0, 133.5, 2.2], [333.0, 136.0, 0.6],
    [364.5, 134.0, 0.5], [365.5, 134.5, -2.3], [369.0, 129.5, 1.4], [372.5, 133.0, -0.8], [375.0, 136.0, 2.6],
    [370.0, 108.2, 0.7], [374.5, 106.4, -2.1], [354.8, 151.8, -0.8],
    // Notre-Dame Parvis right side (shot 13!) & Square Jean-XXIII promenade (shot 14!)
    [395.5, 145.0, 0.6], [398.5, 148.0, -2.2], [401.5, 143.5, 1.1],
    [408.5, 152.5, 0.4], [409.5, 153.0, 3.2], [420.5, 153.5, -0.3], [429.0, 155.5, 1.6], [435.5, 149.0, 2.4],
    // Eiffel Tower Esplanade, Trocadéro Terrace (03), Champ de Mars (04, HUD), Invalides Central Esplanade (06), Concorde Surroundings & Champs-Élysées (02 — doubled!)
    [71.5, 180.5, 0.8], [82.0, 169.0, -2.4], [83.0, 169.8, 0.5], [88.0, 160.0, 1.4], [69.0, 185.0, -0.6],
    [37.2, 150.2, -0.8], [41.0, 156.5, 2.1], [48.0, 154.0, -1.5], [37.0, 157.0, 0.6],
    [94.0, 179.5, 0.5], [105.0, 188.5, -2.5], [116.5, 196.0, 0.6], [99.0, 183.5, -1.2], [111.0, 191.5, 2.1],
    [139.0, 128.5, 0.2], [144.5, 131.0, -1.8],
    [166.5, 125.0, 0.6], [171.5, 131.5, -2.2], [172.3, 131.8, 1.0],
    [179.5, 132.0, 0.4], [186.0, 134.0, -2.5], [179.5, 146.0, 1.1], [186.5, 147.0, -1.2], [181.0, 156.0, 0.8], [185.5, 162.0, -2.1],
    [196.5, 116.5, 0.2], [206.0, 115.0, -2.6], [232.0, 86.0, 0.5], [240.0, 85.0, -1.9],
    [191.0, 77.0, 0.4], [192.0, 77.6, -2.4], [201.0, 71.0, 1.6], [244.0, 81.5, -0.8], [249.0, 85.0, 2.2],
    [208.5, 78.5, 0.4], [209.5, 79.0, 3.1], [229.5, 75.5, -1.2],
    // Champs-Élysées west (shot 02!) sidewalks & promenades — lively boulevard!
    [84.0, 39.5, 0.3], [85.1, 39.9, -2.6], [94.0, 44.5, 0.2], [103.0, 42.5, 1.8], [110.0, 46.5, -2.8],
    [122.0, 52.0, 0.2], [123.1, 52.5, -2.4], [132.0, 51.5, 0.3], [140.0, 51.0, 2.5], [148.0, 58.0, -0.5],
    [156.0, 55.5, 1.2], [164.0, 62.5, -2.8], [172.0, 60.0, 0.4], [100.0, 55.0, -1.1], [128.0, 62.5, 0.8],
    [301.0, 99.0, 0.5], [302.0, 99.6, 2.9],
    // ALL 8 SEINE BRIDGE DECK SIDEWALKS POPULATED (exact scaled arch crown height per bridge!)
    // Pont d'Iéna (03)
    [ 56.78, 158.18, 0.593, 3.90], [ 59.43, 159.96, 3.735, 3.90], [ 62.66, 162.15, 0.593, 3.90],
    [ 53.92, 163.85, 3.735, 3.90], [ 57.40, 166.19, 0.593, 3.90],
    // Pont de l'Alma (05)
    [118.11, 107.81, 1.309, 4.18], [118.94, 110.90, 4.451, 4.18], [119.95, 114.67, 1.309, 4.18],
    [112.23, 110.21, 4.451, 4.18], [113.32, 114.27, 1.309, 4.18],
    // Pont Alexandre III (m21-concorde, 06)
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
  // Bright sunlit 1940s Parisian coat palette (extending shot 18's readable crimson/sage/camel/cream/blue wardrobe to EVERY shot — ZERO dark anonymous blobs!)
  const coatColors = [
    0xb23b32, // Parisian crimson / brick-red coat (reads vividly in shadows!)
    0xc8a874, // sunlit camel trench coat
    0x6c8e58, // bright sage-moss wool coat (shot 18 benchmark!)
    0xd8cbb0, // warm cream/ivory belted raincoat
    0x547ca8, // French sky-navy wool coat
    0xbc8244, // warm autumn ochre tweed coat
    0xa45868, // dusty rose-burgundy Parisian dress coat
    0x948c7e, // light heather-grey tailored wool coat
  ];
  const trouserColors = [0x4a4a52, 0x5c5246, 0x445264, 0x625a4e];
  const hatColors     = [0x6e4a32, 0x9e3630, 0x3a4d66, 0xb89c6c, 0x564e44];
  const skinMat  = new THREE.MeshStandardMaterial({ color: 0xe6c4a4, roughness: 0.78, name: 'paris:civ_skin' });
  const shirtMat = new THREE.MeshStandardMaterial({ color: 0xf4ece0, roughness: 0.82, name: 'paris:civ_shirt' });
  const shoeMat  = new THREE.MeshStandardMaterial({ color: 0x26201c, roughness: 0.78, name: 'paris:civ_shoe' });
  const bagMat   = new THREE.MeshStandardMaterial({ color: 0x6a3e24, roughness: 0.70, name: 'paris:civ_bag' });
  const hairMat  = new THREE.MeshStandardMaterial({ color: 0x3b2a1c, roughness: 0.86, name: 'paris:civ_hair' });
  const coatMats = coatColors.map((hex, i) => new THREE.MeshStandardMaterial({ color: hex, roughness: 0.82, name: `paris:civ_coat_${i}` }));
  const legMats  = trouserColors.map((hex, i) => new THREE.MeshStandardMaterial({ color: hex, roughness: 0.86, name: `paris:civ_leg_${i}` }));
  const hatMats  = hatColors.map((hex, i) => new THREE.MeshStandardMaterial({ color: hex, roughness: 0.82, name: `paris:civ_hat_${i}` }));
  const thighGeo    = new THREE.CylinderGeometry(0.072, 0.060, 0.42, 7);
  const calfGeo     = new THREE.CylinderGeometry(0.058, 0.044, 0.40, 7);
  const shoeGeo     = new THREE.BoxGeometry(0.105, 0.068, 0.21);
  const coatUpGeo   = new THREE.CylinderGeometry(0.195, 0.155, 0.42, 9);
  const coatLoGeo   = new THREE.CylinderGeometry(0.155, 0.27, 0.44, 9);
  const beltGeo     = new THREE.CylinderGeometry(0.165, 0.165, 0.058, 9);
  const shoulderGeo = new THREE.BoxGeometry(0.45, 0.13, 0.20);
  const collarGeo   = new THREE.CylinderGeometry(0.118, 0.148, 0.10, 8);
  const uArmGeo     = new THREE.CylinderGeometry(0.056, 0.046, 0.30, 6);
  const fArmGeo     = new THREE.CylinderGeometry(0.046, 0.038, 0.28, 6);
  const handGeo     = new THREE.SphereGeometry(0.045, 6, 5);
  const headGeo     = new THREE.SphereGeometry(0.122, 9, 7);
  const brimGeo     = new THREE.CylinderGeometry(0.19, 0.195, 0.028, 9);
  const crownGeo    = new THREE.CylinderGeometry(0.11, 0.128, 0.09, 9);
  const bagGeo      = new THREE.BoxGeometry(0.10, 0.26, 0.30);
  civSpots.forEach((spot, idx) => {
    const [px, pz, ry, deckY] = spot;
    const cg = new THREE.Group();
    const isWoman = idx % 2 === 1;
    const hScale = (isWoman ? 1.04 : 1.12) + ((idx * 7) % 5 - 2) * 0.028; // heroic 1.80m - 2.02m readable street-detail presence!
    cg.position.set(px, deckY != null ? deckY : 0.14, pz);
    cg.rotation.y = ry;
    cg.scale.set(hScale, hScale, hScale);
    const cMat = coatMats[idx % coatMats.length];
    const lMat = isWoman ? skinMat : legMats[idx % legMats.length];
    const hMat = hatMats[idx % hatMats.length];
    const stride = ((idx % 3) - 1) * 0.095;
    // Two clearly separated articulated legs (thigh + calf + shoes) with natural walking stride!
    for (const sgn of [-1, 1]) {
      const th = new THREE.Mesh(thighGeo, isWoman ? cMat : lMat);
      th.position.set(sgn * 0.092, 0.62, sgn * stride * 0.5);
      th.rotation.x = -sgn * stride * 1.4; th.castShadow = true; cg.add(th);
      const cf = new THREE.Mesh(calfGeo, lMat);
      cf.position.set(sgn * 0.092, 0.26, sgn * stride);
      cf.rotation.x = sgn * stride * 0.6; cf.castShadow = true; cg.add(cf);
      const sh = new THREE.Mesh(shoeGeo, shoeMat);
      sh.position.set(sgn * 0.092, 0.035, sgn * stride + 0.04); cg.add(sh);
    }
    // Tailored pinched-waist 1940s overcoat / flared A-line dress skirt + dark belt + pale collar/scarf!
    const lo = new THREE.Mesh(coatLoGeo, cMat);
    lo.position.y = isWoman ? 0.80 : 0.86;
    lo.scale.set(isWoman ? 1.12 : 0.96, 1.0, isWoman ? 0.82 : 0.72);
    lo.castShadow = true; cg.add(lo);
    const up = new THREE.Mesh(coatUpGeo, cMat);
    up.position.y = 1.21;
    up.scale.set(isWoman ? 0.90 : 1.04, 1.0, 0.72);
    up.castShadow = true; cg.add(up);
    const belt = new THREE.Mesh(beltGeo, bagMat);
    belt.position.y = 1.01; belt.scale.set(isWoman ? 0.94 : 1.02, 1.0, 0.75); cg.add(belt);
    const shYoke = new THREE.Mesh(shoulderGeo, cMat);
    shYoke.position.y = 1.38; shYoke.scale.set(isWoman ? 0.88 : 1.04, 1.0, 1.0); shYoke.castShadow = true; cg.add(shYoke);
    const collar = new THREE.Mesh(collarGeo, shirtMat);
    collar.position.set(0, 1.44, 0.02); cg.add(collar);
    // Two bent articulated arms with hands + leather briefcase/handbag prop!
    for (const sgn of [-1, 1]) {
      const armX = sgn * (isWoman ? 0.20 : 0.235);
      const ua = new THREE.Mesh(uArmGeo, cMat);
      ua.position.set(armX, 1.24, -sgn * stride * 0.5);
      ua.rotation.z = sgn * 0.14; ua.rotation.x = sgn * stride * 1.4; ua.castShadow = true; cg.add(ua);
      const fa = new THREE.Mesh(fArmGeo, cMat);
      fa.position.set(armX + sgn * 0.03, 0.99, -sgn * stride * 0.7 + 0.05);
      fa.rotation.x = -0.35 + sgn * stride * 0.8; fa.castShadow = true; cg.add(fa);
      const hd = new THREE.Mesh(handGeo, skinMat);
      hd.position.set(armX + sgn * 0.035, 0.84, -sgn * stride * 0.7 + 0.11); cg.add(hd);
      if (sgn === 1 && idx % 3 !== 2) {
        const bag = new THREE.Mesh(bagGeo, bagMat);
        bag.position.set(armX + 0.07, 0.70, -stride * 0.6 + 0.10);
        bag.scale.setScalar(isWoman ? 0.78 : 1.08); bag.castShadow = true; cg.add(bag);
      }
    }
    // Realistic head, hair & tilted 1940s fedora / beret / cloche hat
    const head = new THREE.Mesh(headGeo, skinMat);
    head.position.y = 1.56; head.castShadow = true; cg.add(head);
    const hair = new THREE.Mesh(headGeo, hairMat);
    hair.position.set(0, 1.57, -0.035); hair.scale.set(1.04, 0.95, 1.04); cg.add(hair);
    const hatG = new THREE.Group();
    hatG.position.y = 1.65;
    hatG.rotation.z = ((idx % 3) - 1) * 0.12;
    hatG.rotation.x = -0.06;
    if (idx % 3 === 1) {
      // Classic French beret
      const br = new THREE.Mesh(brimGeo, hMat); br.scale.set(0.86, 1.8, 0.86); hatG.add(br);
    } else {
      hatG.add(new THREE.Mesh(brimGeo, hMat));
      const cr = new THREE.Mesh(crownGeo, hMat); cr.position.y = 0.048; hatG.add(cr);
    }
    cg.add(hatG);
    g.add(cg);
  });

  // Register ALL living-city obstacle footprints on world._m21Colliders, stamp exact OBB/disc colliders onto world.grid,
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
  for (const b of (world._m21FountainBasins || [])) {
    colliders.push({ kind: 'fountain', x: b.x, z: b.z, r: b.r + 0.32, block: 2 });
  }
  for (const s of (world._m21GroundSolids || [])) {
    colliders.push({ ...s, r: s.r ?? Math.hypot(s.hl, s.hw) });
  }
  world._m21Colliders = colliders;

  // Stamp REAL gameplay colliders onto world.grid AND world.bodySolids for all 123 Parisian city blocks + every vehicle, bridge vehicle, fountain, planter & prop!
  if (world.grid && !world._m21GridCollidersStamped) {
    world._m21GridCollidersStamped = true;
    for (const poly of PARIS_ILOT_POLYS) {
      world.grid.fillPoly(poly, 'block', 2);
    }
    const extraSolids = [];
    for (let idx = 0; idx < colliders.length; idx++) {
      const c = colliders[idx];
      if (!(c.block > 0)) continue;
      if (c.hl != null && c.hw != null) {
        world.grid.fillOrientedRect(c.x, c.z, c.hl * 2, c.hw * 2, c.h ?? 0, 'block', c.block);
        extraSolids.push({ owner: `m21:${c.kind}:${idx}`, R: { x: c.x, z: c.z, h: c.h ?? 0, hl: c.hl, hw: c.hw, top: c.block >= 2 ? 2.0 : 1.0 } });
      } else {
        world.grid.fillCircle(c.x, c.z, c.r, 'block', c.block);
        extraSolids.push({ owner: `m21:${c.kind}:${idx}`, R: { x: c.x, z: c.z, r: c.r, top: c.block >= 2 ? 2.0 : 1.0 } });
      }
    }
    const mergedSolids = [];
    for (const o of world.bodySolids?.list || []) {
      if (!o.gone && !String(o.owner || '').startsWith('m21:')) mergedSolids.push({ owner: o.owner, R: o.R });
    }
    mergedSolids.push(...extraSolids);
    setStaticSolids(world, mergedSolids);
    warmAvoidMasks(world);
  }

  world.scene.add(g);
  world._m21LivingCity = g;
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
  ['louvre_palace',       'louvre_palace.glb',          { scale: 1.15 }],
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
  group.name = 'm21:paris_urban_apron';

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
  // East Right Bank apron (north of Grand Bras — strictly north of z = 126 bank & disjoint from North apron!)
  addPad(440.0, 660, 0.0, 126.0);
  // East Île de la Cité & Île Saint-Louis paved stone terrace (continuous weathered Parisian cobble apron past Notre-Dame!)
  const eastIsle = new THREE.Mesh(new THREE.PlaneGeometry(175, 34), paveMat);
  eastIsle.rotation.x = -Math.PI / 2;
  eastIsle.rotation.z = -0.30;
  eastIsle.position.set(522.0, 0.052, 178.0);
  eastIsle.receiveShadow = true;
  group.add(eastIsle);
  // East Left Bank apron (south of Petit Bras, disjoint from South apron)
  addPad(440.0, 660, 178.0, 240.0);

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
  // NE / North horizon Haussmann boulevard grid (top-right & north edge of m21-overview!)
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
      });
      group.add(m);
    }
  }

  world.scene.add(group);
  world._m21Apron = group;
}

/**
 * Enhance M21's live Seine WaterSystem with bolder Parisian river reflections, rippling current motion,
 * sun sheen & continuous GPU ripples around all moored barges, skiffs & bridge cutwater piers,
 * PLUS crisp FX_LAYER (layer 11) surface foam wakes & silvery sky-reflection current streaks!
 */
function buildParisWaterWakes(world) {
  if (!HAS_DOM || !world?.scene) return;
  const FX_LAYER = 11;
  const g = new THREE.Group();
  g.name = 'm21:seine_wakes';
  g.userData.waterIgnore = true;

  // 1) Crisp waterline hull-contact shadow & subtle river ripple texture (ZERO big pale blurred cloud blobs!)
  const makeWakeTex = (kind) => {
    const W = 512, H = 256;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const ctx = c.getContext('2d');
    const R = makeRng(kind === 'barge' ? 194488 : 194489);
    ctx.clearRect(0, 0, W, H);

    if (kind === 'barge') {
      // Crisp dark ambient-occlusion waterline shadow tightly hugging the barge/skiff hull perimeter (ZERO dashed lines or pale cloud!)
      ctx.save();
      ctx.translate(W * 0.50, H * 0.50);
      const sh = ctx.createRadialGradient(0, 0, 24, 0, 0, W * 0.42);
      sh.addColorStop(0.0, 'rgba(5,14,24,0.72)');
      sh.addColorStop(0.68, 'rgba(7,18,30,0.48)');
      sh.addColorStop(0.86, 'rgba(10,24,36,0.14)');
      sh.addColorStop(1.0, 'rgba(10,24,36,0)');
      ctx.fillStyle = sh;
      ctx.scale(1.0, 0.34);
      ctx.beginPath(); ctx.arc(0, 0, W * 0.42, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      // Subtle organic soft foam flecks right along the hull waterline contact edge
      for (let i = 0; i < 64; i++) {
        const a = (i / 64) * Math.PI * 2 + (R() - 0.5) * 0.14;
        const px = W * 0.50 + Math.cos(a) * W * (0.37 + (R() - 0.5) * 0.03);
        const py = H * 0.50 + Math.sin(a) * H * (0.28 + (R() - 0.5) * 0.03);
        const rx = 4 + R() * 9, ry = 2 + R() * 4;
        const fg = ctx.createRadialGradient(px, py, 0.5, px, py, rx);
        fg.addColorStop(0, `rgba(218,236,246,${(0.10 + R() * 0.14).toFixed(3)})`);
        fg.addColorStop(1, 'rgba(218,236,246,0)');
        ctx.fillStyle = fg;
        ctx.beginPath(); ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
      }
    } else {
      // Subtle organic dark cutwater eddy strictly behind stone piers (ZERO pale cloud or geometric strokes!)
      const ed = ctx.createRadialGradient(W * 0.48, H * 0.50, 6, W * 0.48, H * 0.50, W * 0.38);
      ed.addColorStop(0.0, 'rgba(6,18,30,0.52)');
      ed.addColorStop(0.62, 'rgba(8,22,34,0.20)');
      ed.addColorStop(1.0, 'rgba(8,22,34,0)');
      ctx.fillStyle = ed;
      ctx.save(); ctx.scale(1.0, 0.36); ctx.beginPath(); ctx.arc(W * 0.48, H * 1.38, W * 0.38, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      for (let i = 0; i < 36; i++) {
        const t = R();
        const x = W * (0.16 + t * 0.56);
        const y = H * 0.50 + (R() - 0.5) * H * (0.14 + (1 - t) * 0.28);
        const rx = 5 + R() * 10, ry = 2 + R() * 4;
        const fg = ctx.createRadialGradient(x, y, 0.5, x, y, rx);
        fg.addColorStop(0, `rgba(210,232,244,${(0.08 + R() * 0.12).toFixed(3)})`);
        fg.addColorStop(1, 'rgba(210,232,244,0)');
        ctx.fillStyle = fg;
        ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
      }
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  };

  const bargeWakeMat = new THREE.MeshBasicMaterial({
    map: makeWakeTex('barge'), transparent: true, opacity: 0.56, depthWrite: false, depthTest: true,
    polygonOffset: true, polygonOffsetFactor: -2.0, polygonOffsetUnits: -4, name: 'paris:wake_barge',
  });
  const pierWakeMat = new THREE.MeshBasicMaterial({
    map: makeWakeTex('pier'), transparent: true, opacity: 0.34, depthWrite: false, depthTest: true,
    polygonOffset: true, polygonOffsetFactor: -2.0, polygonOffsetUnits: -4, name: 'paris:wake_pier',
  });

  const addWaterQuad = (mat, x, z, sx, sz, rotY, y = -0.014) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(sx, sz), mat);
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = rotY;
    m.position.set(x, y, z);
    m.layers.set(FX_LAYER);
    m.userData.waterIgnore = true;
    m.renderOrder = 4;
    g.add(m);
  };

  // Crisp hull waterline contact shadows & subtle ripples hugging moored barges & skiffs ONLY!
  const bargeWakes = [
    [ 40.0, 182.0,  0.96, 15.2, 4.2],
    [ 22.0, 206.0,  0.98, 15.2, 4.2],
    [ 86.4, 118.4,  0.52, 15.2, 4.2],
    [ 98.0, 127.0,  0.56, 15.2, 4.2],
    [134.8, 100.3,  0.24, 15.2, 4.2],
    [153.8, 109.2,  0.12, 15.2, 4.2],
    [195.0,  93.4,  0.08, 15.2, 4.2],
    [243.6, 100.2, -0.22, 15.2, 4.2],
    [252.4, 111.5, -0.24, 15.2, 4.2],
    [309.7, 115.6, -0.18, 15.2, 4.2],
    [330.3, 128.4, -0.22, 15.2, 4.2],
    [370.1, 116.6,  0.22, 14.0, 3.8],
    [422.0, 126.5, -0.28, 14.0, 3.8],
    // Moored wooden skiffs (synced 1:1 with cleared rowboat placements!)
    [ 95.5, 115.2,  0.48, 5.4, 2.0], [146.3,  99.2,  0.09, 5.4, 2.0], [195.8, 104.2,  0.07, 5.4, 2.0],
    [261.2, 105.2, -0.26, 5.4, 2.0], [323.6, 118.0, -0.12, 5.4, 2.0], [376.0, 116.8,  0.24, 5.4, 2.0],
    [382.0, 152.5, -0.40, 5.4, 2.0], [417.6, 165.4, -0.32, 5.4, 2.0], [ 14.2, 215.2,  0.86, 5.4, 2.0], [101.4, 112.2, 0.48, 5.4, 2.0],
  ];
  for (const [bx, bz, ry, sx, sz] of bargeWakes) {
    addWaterQuad(bargeWakeMat, bx, bz, sx, sz, ry, -0.024);
  }

  // Tight downstream eddies strictly behind bridge stone cutwater piers (NEVER in mid-arch navigation channel!)
  const pierWakes = [
    [55.6, 159.4, 0.96], [60.8, 166.0, 0.96],
    [115.0, 106.8, 0.26], [117.0, 117.4, 0.26],
    [176.8, 95.8, 0.10],  [177.8, 106.2, 0.10],
    [213.4, 93.0, 0.05],  [214.2, 103.6, 0.05],
    [278.0, 109.2, -0.22], [280.0, 119.2, -0.22],
    [352.4, 121.4, -0.20], [354.6, 132.4, -0.20],
  ];
  for (const [px, pz, ry] of pierWakes) {
    addWaterQuad(pierWakeMat, px, pz, 4.4, 1.4, ry, -0.016);
  }

  // --- ROUND 25 ANIMATED GLSL PBR SEINE RIVER SHADER (y = -0.032, FX_LAYER = 11) ---
  // True physically-based animated river water replacing static flat paint:
  //   • Dual-phase flow-map advection with varying current speed (faster mid-channel thalweg, slower eddies near quays)
  //   • Multi-octave non-parallel 3D wave normals, drifting wind-gust chop & sparkling sunlit capillary ripples
  //   • Real Schlick Fresnel moving sky + drifting cloud reflections & wave-refracted quay / monument / bridge reflections
  //   • Depth-based Parisian Seine colour absorption (deep blue-green mid-channel -> lighter translucent olive-teal at banks & steps)
  //   • Animated downstream foam & wakes behind bridge cutwater piers, moored barges, quay walls & the live patrol boat!
  {
    const W = 2048, H = 1024;
    const x0 = -20, x1 = 460, z0 = 75, z1 = 250;
    const wx = (x) => ((x - x0) / (x1 - x0)) * W;
    const wz = (z) => ((z - z0) / (z1 - z0)) * H;
    const scX = W / (x1 - x0), scZ = H / (z1 - z0);
    const Rr = makeRng(19440825);

    // Helper: clip any 2D canvas strictly to the 3 exact Seine water polygons (+ SW/East horizon river extensions)
    const clipToSeine = (ctx) => {
      ctx.beginPath();
      for (const poly of SEINE_WATER_POLYS) {
        poly.forEach(([x, z], idx) => { if (idx === 0) ctx.moveTo(wx(x), wz(z)); else ctx.lineTo(wx(x), wz(z)); });
        ctx.closePath();
      }
      ctx.moveTo(wx(-20), wz(250)); ctx.lineTo(wx(6), wz(220)); ctx.lineTo(wx(28), wz(236)); ctx.lineTo(wx(14), wz(250)); ctx.closePath();
      ctx.moveTo(wx(438), wz(126)); ctx.lineTo(wx(460), wz(134)); ctx.lineTo(wx(460), wz(144)); ctx.lineTo(wx(438), wz(138)); ctx.closePath();
      ctx.moveTo(wx(438), wz(168)); ctx.lineTo(wx(460), wz(176)); ctx.lineTo(wx(460), wz(188)); ctx.lineTo(wx(438), wz(181)); ctx.closePath();
      ctx.clip();
    };

    // Exact centerline splines (ordered EAST -> WEST = true downstream flow of the Seine through Paris!)
    const mainDown = [
      [353, 126.5], [311, 120.0], [281, 114.5], [251, 106.5], [214, 97.5],
      [178, 100.5], [144, 104], [108, 113], [82, 128], [59.5, 164.5], [39.5, 195.5], [13.5, 227.5], [-10, 246],
    ];
    const grandDown = [[455, 137.0], [417, 124.0], [384, 115.0], [352, 122.5]];
    const petitDown = [[455, 180.5], [403, 162.5], [374, 149.5], [351, 133.5]];

    // 1) DATA MAP (R=flowDirX, G=flowDirZ, B=depthMask 0=shallow..1=deep mid-channel, A=waterMask)
    const cData = document.createElement('canvas'); cData.width = W; cData.height = H;
    const gD = cData.getContext('2d');
    gD.clearRect(0, 0, W, H);
    gD.save();
    clipToSeine(gD);
    // Base shallow water fill (default downstream west-southwest tangent + shallow bank depth B=0.14)
    gD.fillStyle = 'rgba(28,158,36,1.0)';
    gD.fillRect(0, 0, W, H);
    // Paint exact local downstream flow tangent (R, G) + smooth concentric channel depth (B: 0.25 near banks -> 1.0 mid-channel thalweg!)
    const paintFlowDepth = (pts, halfW) => {
      const bands = [
        [2.25, 0.20], [1.72, 0.42], [1.30, 0.64], [0.92, 0.84], [0.56, 0.96], [0.30, 1.00],
      ];
      for (const [wMul, dVal] of bands) {
        const bByte = Math.round(dVal * 255);
        gD.lineCap = 'round';
        gD.lineJoin = 'round';
        gD.lineWidth = halfW * wMul * scX;
        for (let i = 0; i < pts.length - 1; i++) {
          const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
          const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz) || 1;
          const fx = dx / L, fz = dz / L;
          const rByte = Math.round((fx * 0.5 + 0.5) * 255);
          const gByte = Math.round((fz * 0.5 + 0.5) * 255);
          gD.strokeStyle = `rgba(${rByte},${gByte},${bByte},1.0)`;
          gD.beginPath();
          gD.moveTo(wx(ax), wz(az));
          gD.lineTo(wx(bx), wz(bz));
          gD.stroke();
        }
      }
    };
    paintFlowDepth(mainDown, 7.6);
    paintFlowDepth(grandDown, 4.4);
    paintFlowDepth(petitDown, 4.4);
    // Shallow stone water-steps zones (Quai d'Orsay, Concorde dock, Square du Vert-Galant — lighter clearer shallow water!)
    for (const [sx, sz, rad] of [[222, 106.5, 5.2], [226, 92.2, 5.2], [356, 128.0, 4.5]]) {
      const gr = gD.createRadialGradient(wx(sx), wz(sz), 2, wx(sx), wz(sz), rad * scX);
      gr.addColorStop(0.0, 'rgba(30,132,14,0.88)');
      gr.addColorStop(1.0, 'rgba(30,132,14,0)');
      gD.fillStyle = gr;
      gD.beginPath(); gD.arc(wx(sx), wz(sz), rad * scX, 0, Math.PI * 2); gD.fill();
    }
    gD.restore();

    // 2) ARCHITECTURAL REFLECTION & BRIDGE-SHADOW MAP (RGB = quay/monument reflections ONLY, A = sunVis 1=sunlit..0.12=bridge shadow!)
    const cRefl = document.createElement('canvas'); cRefl.width = W; cRefl.height = H;
    const gR = cRefl.getContext('2d');
    gR.clearRect(0, 0, W, H);
    gR.save();
    clipToSeine(gR);
    // Neutral base (zero painted reflection tint, full sunlight alpha=1.0)
    gR.fillStyle = 'rgba(0,0,0,1.0)';
    gR.fillRect(0, 0, W, H);
    // Warm limestone, slate & foliage embankment reflections softly hugging both stone quays (ZERO center stripes!)
    const strokeRefl = (pts, offsetM, widthM, rgba) => {
      gR.strokeStyle = rgba;
      gR.lineWidth = widthM * scX;
      gR.lineCap = 'round';
      gR.lineJoin = 'round';
      gR.beginPath();
      for (let i = 0; i < pts.length - 1; i++) {
        const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
        const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz) || 1;
        const nx = -dz / L, nz = dx / L;
        if (i === 0) gR.moveTo(wx(ax + nx * offsetM), wz(az + nz * offsetM));
        gR.lineTo(wx(bx + nx * offsetM), wz(bz + nz * offsetM));
      }
      gR.stroke();
    };
    for (const [sp, hw] of [[mainDown, 7.6], [grandDown, 4.4], [petitDown, 4.4]]) {
      strokeRefl(sp,  hw * 0.92, hw * 0.56, 'rgba(92,88,74,0.48)');
      strokeRefl(sp, -hw * 0.92, hw * 0.56, 'rgba(66,74,64,0.42)');
    }
    // Iconic monument reflections (Eiffel Tower iron lattice NW into Seine, Louvre limestone & Notre-Dame towers)
    gR.save();
    gR.translate(wx(64.0), wz(156.0));
    gR.rotate(-0.62);
    for (let k = 0; k < 20; k++) {
      const t = k / 19;
      const rx = (26 - t * 18) * (scX / 4.2);
      const yOff = -t * 54;
      const gr = gR.createRadialGradient(0, yOff, 1, 0, yOff, Math.max(4, rx));
      const a = (0.45 * (1 - t * 0.5)).toFixed(3);
      gr.addColorStop(0.0, `rgba(68,54,40,${a})`);
      gr.addColorStop(1.0, 'rgba(68,54,40,0)');
      gR.fillStyle = gr;
      gR.beginPath(); gR.ellipse(0, yOff, Math.max(4, rx), 3.6, 0, 0, Math.PI * 2); gR.fill();
    }
    gR.restore();
    for (const [rxm, rzm, ang, rw, rd, col] of [
      [324, 118, 0.18, 34, 6.2, 'rgba(132,122,98,0.42)'],
      [412, 125, 0.28, 24, 5.0, 'rgba(116,108,88,0.44)'],
      [374, 118, -0.18, 20, 4.6, 'rgba(90,94,98,0.40)'],
    ]) {
      gR.save(); gR.translate(wx(rxm), wz(rzm)); gR.rotate(ang);
      const gr = gR.createRadialGradient(0, 0, 4, 0, 0, rw * 0.5 * scX);
      gr.addColorStop(0, col); gr.addColorStop(1, 'rgba(90,94,98,0)');
      gR.fillStyle = gr; gR.beginPath(); gR.ellipse(0, 0, rw * 0.5 * scX, rd * 0.5 * scZ, 0, 0, Math.PI * 2); gR.fill();
      gR.restore();
    }
    // Bridge arch shadow mask punched into Alpha channel (destination-out -> lower A = deep bridge shadow, ZERO milky glare in 07!)
    gR.globalCompositeOperation = 'destination-out';
    for (const [bx, bz, ang, bw, bd] of [
      [ 58.0, 162.8,  0.59, 24.0, 15.5], [116.0, 112.1,  1.31, 25.0, 16.0],
      [177.4, 101.0,  1.50, 24.0, 16.5], [213.8,  98.3,  1.64, 25.0, 18.5],
      [279.0, 114.2,  1.80, 24.0, 16.0], [353.5, 127.0,  1.78, 27.0, 17.0],
      [393.6, 117.6,  1.83, 17.5, 13.0], [393.0, 158.0,  1.85, 17.5, 13.0],
    ]) {
      gR.save();
      gR.translate(wx(bx), wz(bz));
      gR.rotate(ang);
      const rx = bw * 0.5 * scX, ry = bd * 0.5 * scZ;
      const bg = gR.createRadialGradient(0, 0, Math.min(rx, ry) * 0.12, 0, 0, Math.max(rx, ry));
      bg.addColorStop(0.0, 'rgba(0,0,0,0.88)');
      bg.addColorStop(0.55, 'rgba(0,0,0,0.58)');
      bg.addColorStop(0.84, 'rgba(0,0,0,0.22)');
      bg.addColorStop(1.0, 'rgba(0,0,0,0)');
      gR.fillStyle = bg;
      gR.beginPath(); gR.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2); gR.fill();
      gR.restore();
    }
    gR.globalCompositeOperation = 'source-over';
    gR.restore();

    // 3) PIER & BARGE DOWNSTREAM WAKE / FOAM MASK (R = animated downstream wake trail, G = contact foam ring)
    const cWake = document.createElement('canvas'); cWake.width = 1024; cWake.height = 512;
    const gW = cWake.getContext('2d');
    const wxW = (x) => ((x - x0) / (x1 - x0)) * 1024;
    const wzW = (z) => ((z - z0) / (z1 - z0)) * 512;
    const sW = 1024 / (x1 - x0);
    gW.fillStyle = '#000000';
    gW.fillRect(0, 0, 1024, 512);
    // Downstream wake plumes behind all 12 bridge cutwater piers
    for (const [px, pz, ry] of pierWakes) {
      gW.save();
      gW.translate(wxW(px), wzW(pz));
      gW.rotate(-ry);
      // Elongated downstream V-eddy plume in Red channel
      const gr = gW.createRadialGradient(-2.6 * sW, 0, 0.5, -2.6 * sW, 0, 5.2 * sW);
      gr.addColorStop(0.0, 'rgba(255,40,0,0.88)');
      gr.addColorStop(0.55, 'rgba(200,15,0,0.42)');
      gr.addColorStop(1.0, 'rgba(0,0,0,0)');
      gW.fillStyle = gr;
      gW.beginPath(); gW.ellipse(-2.4 * sW, 0, 5.0 * sW, 1.45 * sW, 0, 0, Math.PI * 2); gW.fill();
      // Tight white contact collar right on the stone pier nose in Green channel
      const cg = gW.createRadialGradient(0.4 * sW, 0, 0.4, 0.4 * sW, 0, 1.8 * sW);
      cg.addColorStop(0.0, 'rgba(180,255,0,0.85)');
      cg.addColorStop(1.0, 'rgba(0,0,0,0)');
      gW.fillStyle = cg;
      gW.beginPath(); gW.ellipse(0.4 * sW, 0, 1.7 * sW, 1.15 * sW, 0, 0, Math.PI * 2); gW.fill();
      gW.restore();
    }
    // Gentle bow/stern hull ripples & downstream foam tails around moored barges
    for (const [bx, bz, ry, sx, sz] of bargeWakes) {
      if (sx < 10) continue;
      gW.save();
      gW.translate(wxW(bx), wzW(bz));
      gW.rotate(-ry);
      const gr = gW.createRadialGradient(-sx * 0.35 * sW, 0, 1, -sx * 0.35 * sW, 0, sx * 0.72 * sW);
      gr.addColorStop(0.0, 'rgba(180,140,0,0.52)');
      gr.addColorStop(0.65, 'rgba(120,60,0,0.22)');
      gr.addColorStop(1.0, 'rgba(0,0,0,0)');
      gW.fillStyle = gr;
      gW.beginPath(); gW.ellipse(-sx * 0.25 * sW, 0, sx * 0.72 * sW, sz * 0.62 * sW, 0, 0, Math.PI * 2); gW.fill();
      gW.restore();
    }

    const riverDataTex = new THREE.CanvasTexture(cData);
    riverDataTex.colorSpace = THREE.NoColorSpace;
    riverDataTex.anisotropy = 4;
    const riverReflTex = new THREE.CanvasTexture(cRefl);
    riverReflTex.colorSpace = THREE.NoColorSpace;
    riverReflTex.anisotropy = 8;
    const riverWakeTex = new THREE.CanvasTexture(cWake);
    riverWakeTex.colorSpace = THREE.NoColorSpace;
    riverWakeTex.anisotropy = 4;

    const seineUniforms = {
      uTime:      { value: 0.0 },
      uDataTex:   { value: riverDataTex },
      uReflTex:   { value: riverReflTex },
      uWakeTex:   { value: riverWakeTex },
      uBoatPos:   { value: new THREE.Vector2(229.0, 95.8) },
      uBoatDir:   { value: new THREE.Vector2(-1.0, 0.0) },
      uBoatSpeed: { value: 0.35 },
      uSunDir:    { value: new THREE.Vector3(-0.663, 0.588, -0.464).normalize() },
      uViewDir:   { value: new THREE.Vector3(0.20, 0.64, 0.74).normalize() },
    };

    const riverMat = new THREE.ShaderMaterial({
      name: 'paris:seine_pbr_water_shader',
      uniforms: seineUniforms,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      polygonOffset: true,
      polygonOffsetFactor: -2.0,
      polygonOffsetUnits: -2,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vWorldPos;
        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform float uTime;
        uniform sampler2D uDataTex;
        uniform sampler2D uReflTex;
        uniform sampler2D uWakeTex;
        uniform vec2 uBoatPos;
        uniform vec2 uBoatDir;
        uniform float uBoatSpeed;
        uniform vec3 uSunDir;
        uniform vec3 uViewDir;

        varying vec2 vUv;
        varying vec3 vWorldPos;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float vnoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = hash21(i);
          float b = hash21(i + vec2(1.0, 0.0));
          float c = hash21(i + vec2(0.0, 1.0));
          float d = hash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }

        float fbm2(vec2 p) {
          float v = 0.62 * vnoise(p);
          p = mat2(0.80, 0.60, -0.60, 0.80) * p * 2.06 + vec2(11.3, 7.9);
          v += 0.38 * vnoise(p);
          return v;
        }

        // Analytic value noise returning vec3(value, d/dx, d/dz) in ONE fast pass (10x faster than 4x finite-diff FBM!)
        vec3 noised(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          vec2 du = 6.0 * f * (1.0 - f);
          float a = hash21(i);
          float b = hash21(i + vec2(1.0, 0.0));
          float c = hash21(i + vec2(0.0, 1.0));
          float d = hash21(i + vec2(1.0, 1.0));
          float val = a + (b - a) * u.x + (c - a) * u.y + (a - b - c + d) * u.x * u.y;
          vec2 grad = du * vec2((b - a) + (a - b - c + d) * u.y, (c - a) + (a - b - c + d) * u.x);
          return vec3(val, grad);
        }

        // Single-pass analytic 3D river wave gradient (dH/dx, dH/dz): domain-warped organic non-periodic chop + subtle background swells (ZERO regular whitecaps!)
        vec2 waveGrad(vec2 wp, vec2 fDir, vec2 fRight, float spd, float gust) {
          float t = uTime * (0.72 + 0.52 * spd);
          float s = dot(wp, fDir), n = dot(wp, fRight);
          // Restrained non-parallel background swells (reduced 65% so periodic crests NEVER align into regular foamy ovals in 14/17!)
          float gs = 0.0, gn = 0.0;
          float c1 = cos(s * 0.78 + n * 0.59 - t * 1.15) * 0.085;
          gs += c1 * 0.78; gn += c1 * 0.59;
          float c2 = cos(s * 1.37 - n * 1.13 - t * 1.72 + 1.4) * 0.068;
          gs += c2 * 1.37; gn -= c2 * 1.13;
          float c3 = cos(-s * 1.83 + n * 2.41 - t * 2.15 + 0.7) * 0.045;
          gs -= c3 * 1.83; gn += c3 * 2.41;

          // Domain-warped dual-phase flow-advected 3-octave organic noise ripples (truly irregular liquid chop at EVERY angle!)
          float p0 = fract(uTime * 0.14);
          float p1 = fract(uTime * 0.14 + 0.5);
          float bl = abs(2.0 * p0 - 1.0);
          float wWarp = (vnoise(wp * 0.13 - fDir * (uTime * 0.25)) - 0.5) * 2.6;
          vec2 q0 = vec2(s - p0 * 5.0 * spd + wWarp * 0.55, n + wWarp);
          vec2 q1 = vec2(s - p1 * 5.0 * spd - wWarp * 0.45, n - wWarp * 0.85);
          vec3 n0 = noised(q0 * 0.62) * (0.64 + 0.68 * gust)
                  + noised(mat2(0.80, 0.60, -0.60, 0.80) * q0 * 1.62 + vec2(4.7, -3.1)) * (0.42 + 0.50 * gust)
                  + noised(mat2(0.60, -0.80, 0.80, 0.60) * q0 * 3.55 + vec2(-2.9, 8.4)) * (0.22 + 0.30 * gust);
          vec3 n1 = noised(q1 * 0.62 + vec2(7.3, 2.9)) * (0.64 + 0.68 * gust)
                  + noised(mat2(0.80, 0.60, -0.60, 0.80) * q1 * 1.62 + vec2(11.1, 6.4)) * (0.42 + 0.50 * gust)
                  + noised(mat2(0.60, -0.80, 0.80, 0.60) * q1 * 3.55 + vec2(5.2, -6.1)) * (0.22 + 0.30 * gust);
          vec2 ng = mix(n0.yz, n1.yz, bl);
          gs += ng.x; gn += ng.y;
          // Transform local river-space gradient (gs, gn) back to world XZ
          return fDir * gs + fRight * gn;
        }

        void main() {
          vec4 dMap = texture2D(uDataTex, vUv);
          float mask = dMap.a;
          if (mask < 0.02) discard;

          vec2 flowDir = (dMap.rg - 0.5) * 2.0;
          float flen = length(flowDir);
          flowDir = flen > 0.05 ? (flowDir / flen) : vec2(-0.92, 0.39);
          vec2 flowRight = vec2(-flowDir.y, flowDir.x);

          // Channel depth (0.0 at quay walls/steps -> 1.0 mid-channel thalweg) + varying current speed!
          float depth = clamp(dMap.b, 0.0, 1.0);
          float curSpd = mix(0.28, 1.08, pow(depth, 0.72));

          vec2 wp = vWorldPos.xz;
          float camDist = length(cameraPosition - vWorldPos);
          float distFade = clamp(1.0 / (1.0 + camDist * 0.0036), 0.30, 1.0);

          // Drifting open-air wind-gust field (alternates glassy calm reaches & lively wind-rippled chop patches!)
          float gust = smoothstep(0.24, 0.78, fbm2(wp * 0.028 - flowDir * uTime * 0.06 + vec2(uTime * 0.025, -uTime * 0.018)));

          // Single-pass analytic 3D perturbed surface normal (organic liquid ripples at EVERY zoom!)
          vec2 grad = waveGrad(wp, flowDir, flowRight, curSpd, gust);
          float bumpAmp = (0.145 + 0.135 * gust) * distFade;
          vec3 N = normalize(vec3(-grad.x * bumpAmp, 1.0, -grad.y * bumpAmp));

          // Wave-distorted architectural reflections & bridge-arch shadow visibility
          vec2 reflUv = clamp(vUv + N.xz * 0.0060, vec2(0.001), vec2(0.999));
          vec4 rMap = texture2D(uReflTex, reflUv);
          float sunVis = clamp(rMap.a, 0.14, 1.0);

          // 1) Linear-space Depth-based Parisian Seine colour — deep rich blue-green mid-channel, subtly lighter translucent olive-teal
          //    right along stone quays & water-steps, with strong domain-warped meandering current swirls (ZERO straight pale bands in 16!)
          float eddy1 = fbm2(wp * 0.044 - flowDir * (uTime * 0.22 * curSpd));
          float eddy2 = vnoise(wp * 0.110 - flowDir * (uTime * 0.42 * curSpd) + vec2(eddy1 * 2.8, -eddy1 * 2.1));
          float meander = sin(wp.x * 0.048 + wp.y * 0.036 + eddy1 * 3.1 - uTime * 0.14) * 0.18;
          float organicDepth = clamp(depth + (eddy1 - 0.5) * 0.64 + (eddy2 - 0.5) * 0.34 + meander, 0.0, 1.0);
          float bankAO = smoothstep(0.0, 0.10, depth);
          vec3 shallowCol = vec3(0.020, 0.068, 0.076); // subtly lighter translucent Parisian green-teal near steps & banks (no pale band!)
          vec3 deepCol    = vec3(0.009, 0.042, 0.059); // deep slate-emerald mid-channel thalweg
          vec3 waterBody  = mix(shallowCol, deepCol, smoothstep(0.02, 0.52, organicDepth));
          waterBody *= mix(0.66, 1.38, eddy1 * 0.58 + eddy2 * 0.42);
          waterBody *= mix(0.56, 1.0, bankAO);

          // 2) True Orthographic-Safe Schlick Fresnel + Moving Sky/Cloud & Wave-Distorted Quay/Monument Reflections
          vec3 V = normalize(uViewDir);
          vec3 R = reflect(-V, N);
          float NoV = max(dot(N, V), 0.0);
          float fresnel = clamp(0.042 + 0.66 * pow(1.0 - NoV, 3.2), 0.042, 0.70);

          // Rich late-afternoon Parisian sky + drifting soft clouds (gated cleanly by obliqueness so top-down 17 has ZERO foamy cloud blobs!)
          float skyT = clamp(R.y * 1.35 + 0.08, 0.0, 1.0);
          vec3 skyCol = mix(vec3(0.16, 0.28, 0.36), vec3(0.05, 0.12, 0.21), skyT);
          vec2 cloudP = (R.xz / max(R.y + 0.36, 0.36)) * 0.42 + wp * 0.007 + vec2(uTime * 0.018, -uTime * 0.011);
          float clouds = smoothstep(0.42, 0.84, fbm2(cloudP));
          float obliqueMask = smoothstep(0.22, 0.72, 1.0 - NoV);
          skyCol = mix(skyCol, vec3(0.32, 0.40, 0.46), clouds * 0.34 * obliqueMask * sunVis);
          // Subtle 3D wave-facet shading contrast so organic moving ripples read naturally without foamy whitecaps!
          float waveSlope = clamp(dot(N, normalize(vec3(0.50, 0.74, 0.44))) * 0.5 + 0.5, 0.0, 1.0);
          skyCol *= mix(0.62, 1.30, waveSlope);
          vec3 archLinear = rMap.rgb * rMap.rgb;
          float reflStr = clamp(length(rMap.rgb) * 1.35, 0.0, 0.66);
          vec3 envRefl = mix(skyCol, archLinear * 1.12, reflStr);
          envRefl *= mix(0.16, 1.0, sunVis);

          vec3 col = mix(waterBody, envRefl, fresnel * mix(0.44, 0.72, sunVis));

          // 3) Crisp, Sparse, Irregular Liquid Sunlit Sparkles (ZERO regular chunky whitecap ovals in 14 or 17!)
          vec3 H = normalize(uSunDir + V);
          float NoH = max(dot(N, H), 0.0);
          float rough = mix(0.065, 0.16, gust);
          float a2 = rough * rough;
          float dDen = (NoH * NoH) * (a2 - 1.0) + 1.0;
          float ggx = min(0.075, (a2 / (3.14159 * dDen * dDen + 0.0001)) * 0.007);
          float sparkleBreakup = smoothstep(0.35, 0.82, vnoise(wp * 2.8 - flowDir * (uTime * 1.8 * curSpd) + vec2(eddy2 * 3.0, -eddy1 * 2.5)));
          float glint = min(0.16, pow(NoH, 420.0) * (0.35 + 0.75 * gust) * sparkleBreakup) * distFade;
          vec3 sunCol = vec3(1.0, 0.94, 0.82);
          col += sunCol * min(0.20, ggx + glint) * sunVis * smoothstep(0.05, 0.22, depth);

          // 4) Animated Foam & Wake Lines (bridge piers, quay walls, moored barges & live patrol boat!)
          vec4 wMap = texture2D(uWakeTex, vUv);
          float foamNoise = fbm2(wp * 0.92 - flowDir * (uTime * 1.35 * curSpd));
          float foamFine  = vnoise(wp * 2.5 - flowDir * (uTime * 2.1 * curSpd));
          float pierWake = wMap.r * smoothstep(0.32, 0.70, foamNoise * 0.68 + foamFine * 0.32);
          float contactFoam = wMap.g * smoothstep(0.26, 0.66, foamNoise);
          float quayEdge = (1.0 - smoothstep(0.01, 0.11, depth)) * smoothstep(0.46, 0.80, foamNoise * 0.65 + foamFine * 0.35);
          float boatWake = 0.0;
          vec2 relB = wp - uBoatPos;
          float bAlong = dot(relB, uBoatDir);
          float bLat   = abs(dot(relB, vec2(-uBoatDir.y, uBoatDir.x)));
          if (bAlong < 2.0 && bAlong > -16.0 && bLat < 5.5) {
            float behind = max(0.0, -bAlong + 1.0);
            float armDist = abs(bLat - (0.68 + behind * 0.22));
            float vArm = exp(-armDist * armDist * 3.8) * smoothstep(16.0, 2.0, behind);
            float sternChurn = exp(-bLat * bLat * 1.35) * smoothstep(9.0, 0.4, behind) * 0.55;
            float wakeRipple = smoothstep(0.30, 0.74, fbm2(vec2(behind * 1.1 - uTime * 2.8, bLat * 1.6)));
            boatWake = (vArm * 0.74 + sternChurn) * wakeRipple * clamp(uBoatSpeed, 0.22, 1.0);
          }

          float totalFoam = clamp(pierWake * 0.74 + contactFoam * 0.60 + quayEdge * 0.24 + boatWake * 0.72, 0.0, 0.82);
          vec3 foamCol = mix(vec3(0.28, 0.36, 0.42), vec3(0.64, 0.70, 0.74), sunVis);
          col = mix(col, foamCol, totalFoam);
          col *= mix(0.44, 1.0, sunVis);

          // Output true LINEAR HDR colour (LateFxPass feeds directly into UnrealBloomPass + OutputPass ACES/sRGB!)
          gl_FragColor = vec4(col, mask * 0.98);
        }
      `,
    });

    const riverMesh = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0), riverMat);
    riverMesh.rotation.x = -Math.PI / 2;
    riverMesh.position.set(0.5 * (x0 + x1), -0.032, 0.5 * (z0 + z1));
    riverMesh.layers.set(FX_LAYER);
    riverMesh.userData.waterIgnore = true;
    riverMesh.renderOrder = 3;
    let lastBoatX = 229.0, lastBoatZ = 95.8;
    const _camFwd = new THREE.Vector3();
    const syncSeineShader = (_renderer, _scene, camera) => {
      const ws = world.water;
      if (ws?.bodies?.length) {
        for (const b of ws.bodies) if (b?.mesh?.visible) b.mesh.visible = false;
      }
      if (camera?.getWorldDirection) {
        camera.getWorldDirection(_camFwd);
        seineUniforms.uViewDir.value.set(-_camFwd.x, -_camFwd.y, -_camFwd.z).normalize();
      }
      const tVal = (typeof window !== 'undefined' && typeof window.__m21WaterTime === 'number')
        ? window.__m21WaterTime
        : (world.time || 0) + 12.4;
      seineUniforms.uTime.value = tVal;
      const pb = world.vehicles?.find?.((v) => v.id === 'pboat' || v.tag === 'pboat' || v.vehicleType === 'patrolboat');
      if (pb) {
        const bx = pb.x ?? pb.object3d?.position?.x ?? 229.0;
        const bz = pb.z ?? pb.object3d?.position?.z ?? 95.8;
        const dx = bx - lastBoatX, dz = bz - lastBoatZ;
        const stepD = Math.hypot(dx, dz);
        if (stepD > 0.01 && stepD < 4.0) {
          seineUniforms.uBoatDir.value.set(dx / stepD, dz / stepD);
          seineUniforms.uBoatSpeed.value = Math.min(1.0, 0.35 + stepD * 3.0);
        } else {
          const rot = pb.rot ?? pb.facing ?? Math.PI;
          seineUniforms.uBoatDir.value.set(Math.cos(rot), Math.sin(rot));
          seineUniforms.uBoatSpeed.value = 0.28;
        }
        seineUniforms.uBoatPos.value.set(bx, bz);
        lastBoatX = bx; lastBoatZ = bz;
      }
    };
    riverMesh.onBeforeRender = syncSeineShader;
    if (world.onBelTick) world.onBelTick(syncSeineShader);
    world._m21SeineUniforms = seineUniforms;
    g.add(riverMesh);
  }

  world.scene.add(g);
  world._m21SeineWakes = g;

  // 2) Hide M21's default WaterSystem surface meshes (keeping WaterSystem physics/sampling/swimming 100% live!)
  //    so our bespoke animated GLSL PBR Seine shader renders cleanly everywhere without WaterSystem's y=0.0 wave crests
  //    poking through or blowing out white in the SW reach (overview), Petit Bras (14), or lower-left reach (16)!
  const applyWaterTuning = () => {
    const ws = world.water;
    if (!ws || !ws.bodies?.length || ws._m21Tuned) return false;
    ws._m21Tuned = true;
    for (const b of ws.bodies) {
      if (b?.mesh) b.mesh.visible = false;
    }
    return true;
  };
  if (!applyWaterTuning() && world.onBelTick) {
    world.onBelTick(() => {
      applyWaterTuning();
    });
  }
}

/** Smoothstep camelback deck elevation for our 8 bespoke high-clearance arched Parisian stone bridges (so commandos walk cleanly OVER the arch while boats glide UNDER!). */
function installParisBridgeDecks(world) {
  if (!world?.structures || world._m21BridgeDecks) return;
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
  world._m21BridgeDecks = decks;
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
    if (!HAS_DOM || !v?.object3d || v._m21PatrolUpgraded) return;
    v._m21PatrolUpgraded = true;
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
      if (wakeMesh) holder.add(wakeMesh);
      v.object3d.add(holder);
    }).catch((err) => console.warn('[m21-paris] patrol boat GLB swap failed:', err));
    world._m21PatrolBoatReady = p;
  };

  const pinWatercraft = () => {
    for (const v of (world.vehicles || [])) {
      if (v.vehicleType === 'patrolboat') upgradePatrolBoatVisual(v);
      if (v._m21WaterPinned) continue;
      if (v.vehicleType === 'patrolboat' || v.vehicleType === 'boat' || v.vehicleType === 'raft') {
        v._m21WaterPinned = true;
        v._groundAt = () => 0;
        const origSync = v.syncTransform?.bind(v);
        if (origSync) {
          v.syncTransform = (alpha = 1) => {
            origSync(alpha);
            if (v.object3d) v.object3d.position.y = -0.05;
          };
        }
        if (v.object3d) v.object3d.position.y = -0.05;
      }
    }
    for (const c of (world.commandos || [])) {
      if (c._m21SwimPinned) continue;
      c._m21SwimPinned = true;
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
  g.name = 'm21:fountain_fx';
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
  concGrp.name = 'm21:concorde_fountains_fx';
  if (concRec?.object3d) {
    concGrp.position.copy(concRec.object3d.position);
    concGrp.rotation.copy(concRec.object3d.rotation);
  } else {
    concGrp.position.set(218.5, 0, 70.5);
    concGrp.rotation.y = -(13 * Math.PI) / 180;
  }
  concGrp.scale.setScalar(1.0);

  // Dedicated gossamer transparent jet & whisper-mist materials for Fontaines de la Concorde
  // (Round 20: ZERO solid cones AND ZERO opaque white cauliflower pom-poms — crisp individual arcing jets with clear visible gaps!)
  const concStreamMat = new THREE.MeshBasicMaterial({
    map: streamTex, color: 0xeaf6ff, transparent: true, opacity: 0.54,
    depthWrite: false, side: THREE.DoubleSide, blending: THREE.NormalBlending, name: 'paris:concorde_gossamer_stream',
  });
  const concMistMat = new THREE.MeshBasicMaterial({
    map: mistTex, color: 0xf4fbff, transparent: true, opacity: 0.14,
    depthWrite: false, side: THREE.DoubleSide, name: 'paris:concorde_whisper_mist',
  });
  const addConcArc = (parent, p0, p1, p2, radius = 0.013) => {
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(...p0), new THREE.Vector3(...p1), new THREE.Vector3(...p2),
    );
    const geo = new THREE.TubeGeometry(curve, 16, radius, 5, false);
    const m = new THREE.Mesh(geo, concStreamMat);
    m.renderOrder = 6;
    parent.add(m);
  };
  const addConcMist = (parent, x, y, z, size) => {
    const mg = new THREE.Group();
    mg.position.set(x, y, z);
    for (let k = 0; k < 2; k++) {
      const q = new THREE.Mesh(mistGeo, concMistMat);
      q.rotation.y = (k / 2) * Math.PI + 0.4;
      q.rotation.x = 0.22;
      q.scale.setScalar(size);
      q.renderOrder = 7;
      mg.add(q);
    }
    parent.add(mg);
    animatedMists.push({ obj: mg, baseScale: 1.0, phase: R() * Math.PI * 2, baseOpacity: 0.14 });
  };
  const addConcRipple = (parent, x, y, z, minR, maxR, count = 2) => {
    for (let k = 0; k < count; k++) {
      const rMat = new THREE.MeshBasicMaterial({
        map: rippleTex, color: 0xdff4ff, transparent: true, opacity: 0.24,
        depthWrite: false, side: THREE.DoubleSide, name: 'paris:concorde_ripple',
      });
      const rm = new THREE.Mesh(rippleGeo, rMat);
      rm.rotation.x = -Math.PI / 2;
      rm.position.set(x, y + 0.004 * k, z);
      const phase = (k / count + R() * 0.25) % 1.0;
      const sc = minR + phase * (maxR - minR);
      rm.scale.set(sc, sc, 1);
      rMat.opacity = Math.sin(phase * Math.PI) * 0.26;
      rm.renderOrder = 5;
      parent.add(rm);
      animatedRipples.push({ mesh: rm, mat: rMat, minR, maxR, phase, speed: 0.26 + R() * 0.12 });
    }
  };

  for (const sz of [-5.95, 5.95]) {
    // 1) Slender vertical crown plume + 6 distinct wide-gapped arching crown threads (dark bronze crown & bowl clearly visible!)
    addConcArc(concGrp, [0, 3.76, sz], [0.02, 4.62, sz], [0.0, 4.58, sz + 0.02], 0.017);
    addConcMist(concGrp, 0, 4.52, sz, 0.40);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2 + 0.12;
      const ca = Math.cos(a), sa = Math.sin(a);
      const hj = 4.38 + (k % 2) * 0.14;
      addConcArc(concGrp,
        [ca * 0.04, 3.80, sz + sa * 0.04],
        [ca * 0.34, hj, sz + sa * 0.34],
        [ca * 0.56, 3.44, sz + sa * 0.56],
        0.013,
      );
    }

    // 2) 6 distinct slender water threads spilling cleanly from upper bronze bowl -> lower bowl (wide visible gaps!)
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2 + 0.42;
      const ca = Math.cos(a), sa = Math.sin(a);
      const outR = 0.90 + (k % 2) * 0.08;
      addConcArc(concGrp,
        [ca * 0.58, 3.42, sz + sa * 0.58],
        [ca * (outR * 0.90), 3.06 + (k % 2) * 0.10, sz + sa * (outR * 0.90)],
        [ca * outR, 2.36, sz + sa * outR],
        0.013,
      );
    }

    // 3) 8 individual falling streams from lower bronze bowl -> dark mirror basin (clear space between every arc!)
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 + 0.18;
      const ca = Math.cos(a), sa = Math.sin(a);
      const land = 1.50 + (k % 2) * 0.16;
      const lx = ca * land, lz = sz + sa * land;
      addConcArc(concGrp,
        [ca * 1.04, 2.34, sz + sa * 1.04],
        [ca * (land * 0.90), 1.78 + (k % 2) * 0.10, sz + sa * (land * 0.90)],
        [lx, 0.59, lz],
        0.012,
      );
      if (k % 2 === 0) addConcMist(concGrp, lx, 0.68, lz, 0.32);
    }

    // 4) 8 tall, wide-arching individual river-god water jets shooting across the dark basin with crisp visible gaps + delicate splash ripples!
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 + 0.05;
      const ca = Math.cos(a), sa = Math.sin(a);
      const reach = 2.02 + (k % 2) * 0.18;
      const lx = ca * reach, lz = sz + sa * reach;
      addConcArc(concGrp,
        [ca * 0.78, 1.54, sz + sa * 0.78],
        [ca * (reach * 0.68), 2.46 + (k % 2) * 0.14, sz + sa * (reach * 0.68)],
        [lx, 0.59, lz],
        0.015,
      );
      addConcMist(concGrp, lx, 0.68, lz, 0.36);
      addConcRipple(concGrp, lx, 0.605, lz, 0.28, 0.96, 2);
    }
    // Subtle concentric surface ripples across the dark mirror Concorde basin (keeps dark water gleaming!)
    addConcRipple(concGrp, 0, 0.602, sz, 1.35, 3.95, 2);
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
  for (const b of (world._m21FountainBasins || [])) {
    const bg = new THREE.Group();
    bg.position.set(b.x, 0, b.z);
    const jetH = Math.min(3.25, 2.55 + b.r * 0.28);
    const landR = b.r * 0.78;
    // Sparkling tall central vertical plume + subtle crown mist
    addParkArc(bg, [0, b.nozzleY, 0], [0.02, jetH + 0.18, 0.02], [0.0, jetH + 0.08, -0.02], 0.036);
    addConcMist(bg, 0, jetH, 0, 0.42);
    // 8 crisp individual parabolic falling water arcs from crown nozzle -> main octagonal basin (clearly legible at Tile 31 scale!)
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const lx = ca * landR, lz = sa * landR;
      addParkArc(bg,
        [ca * 0.04, b.nozzleY, sa * 0.04],
        [ca * (landR * 0.56), jetH + 0.18, sa * (landR * 0.56)],
        [lx, b.poolY, lz],
        0.028,
      );
      if (k % 2 === 0) {
        addConcMist(bg, lx, b.poolY + 0.16, lz, 0.38);
        addRipplePool(bg, lx, b.poolY + 0.018, lz, 0.30, 1.05, 2);
      }
    }
    // 6 fine individual threads spilling cleanly off the bronze upper bowl lip into the octagonal pool
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2 + 0.26;
      const ca = Math.cos(a), sa = Math.sin(a);
      addParkArc(bg,
        [ca * b.bowlR, b.bowlY, sa * b.bowlR],
        [ca * (b.bowlR + 0.20), b.bowlY - 0.22, sa * (b.bowlR + 0.20)],
        [ca * (b.bowlR + 0.32), b.poolY, sa * (b.bowlR + 0.32)],
        0.018,
      );
    }
    addRipplePool(bg, 0, b.poolY + 0.015, 0, b.r * 0.68, b.r * 1.80, 2);
    g.add(bg);
  }

  // --- C. TROCADÉRO REFLECTING BASIN ("FONTAINES DE VARSOVIE" 10 CRISP WATER CANNONS, MIST & RIPPLES, shot 03!) ---
  if (world._m21TrocaderoBasin) {
    const tb = world._m21TrocaderoBasin;
    const tg = new THREE.Group();
    tg.position.set(tb.x, 0, tb.z);
    tg.rotation.y = tb.rotY;
    for (const ox of [-2.75, -1.40, 0.0, 1.40, 2.75]) {
      for (const oz of [-0.62, 0.62]) {
        const sgn = oz < 0 ? 1 : -1;
        const apexH = ox === 0 ? 2.68 : (Math.abs(ox) < 2.0 ? 2.38 : 2.05);
        const reachX = ox === 0 ? 0.0 : -Math.sign(ox) * 0.48;
        const landZ = -oz * 0.22 + sgn * 0.24;
        // Crisp bright Fontaines de Varsovie water-cannon plume (clearly legible at 03's full-frame scale!) + whisper-mist + splash ripples!
        addParkArc(tg,
          [ox, 0.48, oz],
          [ox + reachX * 0.55, apexH, oz * 0.25],
          [ox + reachX, tb.poolY, landZ],
          0.032,
        );
        addConcMist(tg, ox + reachX * 0.5, apexH - 0.22, oz * 0.30, 0.42);
        addConcMist(tg, ox + reachX, tb.poolY + 0.16, landZ, 0.40);
        addRipplePool(tg, ox + reachX, tb.poolY + 0.016, landZ, 0.34, 1.25, 2);
      }
    }
    // Central basin broad ripple shimmer so the whole pool reads as live moving water
    addRipplePool(tg, 0, tb.poolY + 0.014, 0, 1.15, 2.55, 2);
    g.add(tg);
  }

  world.scene.add(g);
  world._m21FountainFX = g;

  // Live continuous animation in onBelTick (flowing streams, cascading sheets, breathing mist, expanding ripples & shimmering pool normals!)
  if (world.onBelTick) {
    let fTime = 0;
    const poolMat = MAT_CACHE.get('fountain_water');
    world.onBelTick(() => {
      const dt = 0.05;
      fTime += dt;
      streamTex.offset.x = (streamTex.offset.x - dt * 1.65) % 1;
      cascadeTex.offset.y = (cascadeTex.offset.y + dt * 1.45) % 1;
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
 * Build / swap all Paris 3D visuals for m21. Returns a Promise that settles once every GLB is mounted.
 * Idempotent per world.
 */
export function buildM21ParisArt(world) {
  if (!world?.scene || world._m21ArtBuilt) return Promise.resolve();
  world._m21ArtBuilt = true;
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
  buildBridgeCharges(world);
  buildParisGroundDressing(world);
  buildParisStreetDetail(world);
  buildParisWaterWakes(world);
  buildParisFountainFX(world);
  const livingReady = buildParisLivingCity(world);
  const apronReady = buildParisUrbanApron(world);
  const boatReady = world._m21PatrolBoatReady || Promise.resolve();
  waits.push(livingReady, apronReady, boatReady);
  const ef = world.structures?.get?.('eiffel_tower')?.object3d;
  if (ef) {
    const prev = ef.userData.artReady || Promise.resolve();
    ef.userData.artReady = Promise.all([prev, livingReady, apronReady, boatReady]);
  }
  return Promise.all(waits);
}
