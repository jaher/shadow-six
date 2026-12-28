// The shoulder eye is a second physical camera in weapon space. The visible
// scene is already on the canvas. Give the No. 4, hands and curved ocular a
// common depth buffer there, without retaining another full-frame target.
import * as THREE from 'three';
import { shotTargetHeight } from '../abilities/common.js';
import { sightRifle } from '../art/field-arms.js';
import { loadSightHands } from '../art/sight-bake.js';
import { displaySightHands } from '../art/sight-hands.js';

const handsURL = new URL('../../assets/characters/weapons/sight-hands.glb', import.meta.url);
const { clamp, radToDeg } = THREE.MathUtils;
const centre = new THREE.Vector3(0, .095, -.098);

// The magnification crop lives in the convex glass. Sample it by ray in
// display pixels so changing eye relief never shifts a shot off the reticle.
const glassVS = /* glsl */ `
varying vec3 vLensN;
varying vec3 vLook;
void main() {
  vec4 pos = modelViewMatrix * vec4(position, 1.);
  vLensN = normalMatrix * normal;
  vLook = -pos.xyz;
  gl_Position = projectionMatrix * pos;
}`;
const glassFS = /* glsl */ `
uniform sampler2D tLens;
uniform float uBad, uPx, uK;
uniform vec2 uC, uEye, uNoShot, uPupil;
uniform vec3 uSky;
varying vec3 vLensN;
varying vec3 vLook;
void main() {
  vec2 p = (gl_FragCoord.xy - uEye) / uPx;
  vec2 q = 2. * p;
  vec2 uv = uC + p * uK;
  float r = length(q);
  float f = clamp(dot(normalize(vLensN), normalize(vLook)), 0., 1.);
  vec3 color = texture2D(tLens, uv).rgb * vec3(.942,.995,1.023);
  color *= 1. - .64 * smoothstep(.57, 1.03, r);
  vec2 v = normalize(vLensN).xy;
  float glint = 1. - smoothstep(.04,.21, length((v - vec2(-.17,.16)) * vec2(.71,1.65)));
  // Blue magnesium-fluoride coating, weak internal reflection at the
  // beveled edge. Keep both reflections away from the aiming point.
  float bevel = smoothstep(.59, .93, r);
  vec2 arc = v-vec2(.113,-.19);
  float ghost = 1.-smoothstep(.02,.17,length(arc*vec2(1.38,.89)));
  color += uSky * (vec3(.084,.101,.135)*glint+.28*(1.-f)*(1.-f)
                  +vec3(.094,.053,.066)*ghost*bevel);
  color = mix(color, vec3(dot(color,vec3(.2126,.7152,.0722))), uNoShot.x*uBad);
  // Off axis, the field stop shades the side opposite the eye.
  float field = 1. - min(1.,1.3*length(uPupil))*smoothstep(.72,1.03,length(q-uPupil));
  color = mix(vec3(.009,.011,.015)+uSky*(.062*glint+.018*bevel),color,field);
  gl_FragColor = vec4(color,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb *= mix(1.,uNoShot.y,uBad);
  float aa = max(.001, 1.95 / uPx);
  vec2 a = abs(q);
  // Fine horizontal wires and a tapered lower post. Leave the tip open.
  float wire = max(.007, .55*aa);
  float thick = wire * mix(1.,2.8,smoothstep(.47,.55,a.x));
  float dx = a.y - thick;
  float dy = max(q.y+.025,a.x - min(2.4*wire,-q.y*.23));
  float sdf=min(max(dx,.026-a.x),dy);
  float outline=1.-smoothstep(.35*aa,1.35*aa,sdf);
  float ink=1.-smoothstep(-.50*aa,.50*aa,sdf);
  gl_FragColor.rgb=mix(gl_FragColor.rgb,vec3(.92,.87,.77),outline*.32*field);
  vec2 signPoint = q - vec2(.48, -.48);
  float stroke = abs(length(signPoint) - .106);
  float slash = max(abs(dot(signPoint,vec2(.707,.707))), length(signPoint) - .10);
  float blocked = 1.-smoothstep(.012,.012+aa,min(stroke,slash));
  gl_FragColor.rgb=mix(gl_FragColor.rgb,vec3(.051,.055,.047),max(ink,blocked*uBad)*.96*field);
}`;

export function atShoulder(view) {
  const s = view?.shoulder;
  return s?.mix === 1 && !s.leaving && s.unit?.role === 'sniper' && s.unit.alive !== false &&
    !view.bulletCam?.mix && !!view.camera?.isPerspectiveCamera;
}

// On an accepted shot the camera starts to shoulder the rifle before
// launch. Let an already mounted sight come down during that approach.
// Never compose one over the travelling bullet or the tactical camera.
export function loweringSight(view) {
  const s = view?.shoulder;
  return s?.mix === 1 && !s.leaving && s.unit?.role === 'sniper' && s.unit.alive !== false &&
    !!s.mount?.value && view.bulletCam?.aiming === s.unit && !!view.camera?.isPerspectiveCamera;
}

// Keep the mouse hit test and order on their original pixels. Once the game
// accepts a target, the rifle aims at the very same point as fireBullet and
// WorldFx._drawShot. Pick heights can be half a metre below that point.
export function sightPoint(view, world, target, follow = false) {
  if (!target || !(atShoulder(view) || (follow && loweringSight(view)))) return null;
  const { x, z } = target;
  const y = (world?.groundY?.(x,z) || 0) + (target.y || 0) + shotTargetHeight(target);
  const p = view.worldToScreen(x,y,z);
  return p.visible ? p : null;
}

// In the weapon's metre frame +Z runs down the bore, 67 mm below the
// glass. The eye, ocular pole and zero on the bore must be collinear.
// Let eye relief change with stance and breathing, never lateral aim.
export function alignSight(camera, width, height, x, y, radius, t, sway, range, lateral = 0, pass = 0) {
  const dx = clamp(x / width - .5, -.5, .5);
  const dy = clamp(y / height - .5, -.5, .5);
  const breath = sway ? Math.sin(t * 1.6) : 0;
  const relief = .206 + dx*.078 + dy*.027 + .004*breath;
  const slope = range > 0 ? (centre.y-.028)/(Math.max(1,range)-centre.z) : 0;
  // On firing, crane over the scope, then travel along the fore-end.
  // Keep the distant zero on the original wire as the sight itself
  // passes below the eye. The flight camera takes over at the flash.
  const rise = THREE.MathUtils.smoothstep(pass,0,.52);
  camera.position.set(.08*lateral, centre.y + relief*slope + .008*lateral + .108*rise,
    centre.z - relief - .065*lateral + 1.03*pass*pass);
  if (pass) camera.lookAt(0,.028,Math.max(1,range));
  else camera.lookAt(centre);
  if (lateral) camera.rotateZ(-lateral*.16);
  camera.updateMatrixWorld();
  // Centre the reticle with an asymmetric frustum, not by rotating the
  // weapon across the face or projecting a plane over the world.
  const distance = pass ? Math.hypot(relief,relief*slope) : camera.position.distanceTo(centre);
  const focal = radius * distance / .0166;
  camera.fov = radToDeg(2 * Math.atan(.5 * height / focal));
  camera.setViewOffset(width, height, width*.5-x, height*.5-y, width, height);
  return camera;
}

export class ShoulderSight {
  constructor(R) {
    this.R = R;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(47,1,.008,1.6);
    this.camera.name = 'Zeroed rifle eye';
    this.sun = new THREE.DirectionalLight();
    this.fill = new THREE.HemisphereLight();
    this.rim = new THREE.DirectionalLight(0xcfdfea,.48);
    this.rim.position.set(-.55, .4, 1);
    this.scene.add(this.sun,this.fill,this.rim);
    this.sunDir = new THREE.Vector3();
    this.pole = new THREE.Vector3();
    this.buffer = new THREE.Vector2();
    this.inv = new THREE.Quaternion();
    this.viewport = new THREE.Vector4();
    this.clip = new THREE.Vector4();
    this.rifle = null;
    this.dead = false;
  }

  prepare(unit, uniforms) {
    const base = unit?.model?.real?.inner?.parts?.LOD0;
    if (this.pending || this.dead || !base?.skeleton) return;
    this.setGlass(uniforms);
    this.pending = loadSightHands(handsURL.href).then(({hands,gun}) => {
      if (this.dead) { hands.dispose(); gun.dispose(); return; }
      this.rifle = sightRifle(gun);
      this.hands = displaySightHands(base,hands);
      this.hands.scale.setScalar(.001);
      this.scene.add(this.rifle,this.hands);
    }).catch(error => {
      // Keep the working optic on a transient stream failure.
      if (!this.dead) {
        console.warn('[sight] baked pose unavailable', error);
        this.rifle = sightRifle();
        this.scene.add(this.rifle);
      }
    }).then(() => {
      if (this.dead) return;
      // Start the three weapon programs during the dolly. An offscreen
      // magnified world and its depth textures are not needed until aim.
      const {renderer,scene} = this.R;
      this.scene.environment = scene.environment;
      return renderer.compileAsync?.(this.scene,this.camera);
    }).catch(error => {
      if (!this.dead) console.warn('[sight] deferred shader link', error);
    });
  }

  setGlass(uniforms) {
    if (this.glass) return;
    const g = new THREE.SphereGeometry(.01865,64,28);
    g.scale(1,1,.214);
    g.translate(0,.095,-.094);
    const material = new THREE.ShaderMaterial({
      uniforms: { tLens:uniforms.tLens, uBad:uniforms.uBad, uC:uniforms.uC,
        uK:uniforms.uK, uPx:uniforms.uPx, uNoShot:uniforms.uNoShot, uEye:{value:new THREE.Vector2()},
        uSky:{value:new THREE.Color()}, uPupil:{value:new THREE.Vector2()} },
      vertexShader:glassVS, fragmentShader:glassFS, toneMapped:true,
    });
    this.glass = new THREE.Mesh(g,material);
    this.glass.name = 'No4:live ocular';
    this.scene.add(this.glass);
  }

  draw(r, view, s, radius, uniforms) {
    if (!atShoulder(view) && !loweringSight(view)) return false;
    this.prepare(view.shoulder.unit,uniforms);
    // The live glass must never float unattached while the pose streams.
    if (!this.rifle || this.dead) return false;
    const climate = view.shoulder.unit.model?.real?.inner?.portrait?.weather;
    if (this.hands && climate) this.hands.material.userData.weather.copy(climate);
    const b = r.domElement.getBoundingClientRect();
    const w = b.width, h = b.height, x = s.x-b.left, y = s.y-b.top;
    if (!(w>0 && h>0)) return false;
    // Cant the assembly over the right shoulder, then seat the cheek.
    // Only the projection changes. Hands, wood, glass and action stay
    // in the same metre frame, including on a reversed raise.
    const pane = view.rect;
    const mount = view.shoulder.mount;
    const pass = mount?.over ? 1 - mount.t : 0;
    const off = pass ? 0 : 1 - (mount?.ocular ?? 1);
    const lateral = off*(1.48-.48*off);
    const width = pane?.w ?? w, bottom = pane ? pane.y + pane.h : h;
    const cx = x + Math.min(width*.22, radius*4.6)*off + (width*.65 + (pane?.x??0) - x)*off*off;
    const cy = y + (bottom + radius*2.45 - y) * off;
    const aperture = radius*(1 - .38*off);
    const eye = alignSight(this.camera,w,h,cx,cy,aperture,s.time||0,s.sway,s.range,lateral,pass);
    const u = this.glass.material.uniforms;
    const px = r.getDrawingBufferSize(this.buffer);
    u.uEye.value.set(cx*px.x/w,(h-cy)*px.y/h);
    u.uPupil.value.set(-5.2*lateral,.62*lateral);
    u.uPx.value = 2 * aperture * px.y / h;
    if (pass) {
      const p = this.pole.copy(centre).project(eye);
      const depth = centre.z - eye.position.z;
      u.uEye.value.set((1+p.x)*px.x*.5,(1+p.y)*px.y*.5);
      u.uPx.value *= (centre.z - eye.position.z + 1.03*pass*pass) / Math.max(.05,depth);
      u.uPupil.value.y = -9*THREE.MathUtils.smoothstep(pass,0,.52);
    }
    // Rotate the mission sun into weapon space. The environment texture
    // and exposure belong to the level and are never cloned here.
    const {sun,hemi,scene} = this.R;
    const inv = this.inv.copy(view.camera.quaternion).invert();
    this.sunDir.subVectors(sun.position,sun.target.position).normalize()
      .applyQuaternion(inv).applyQuaternion(eye.quaternion);
    this.sun.position.copy(this.sunDir);
    this.sun.color.copy(sun.color);
    this.sun.intensity = sun.intensity;
    this.fill.color.copy(hemi.color);
    this.fill.groundColor.copy(hemi.groundColor);
    this.fill.intensity = hemi.intensity;
    u.uSky.value.copy(hemi.color).multiplyScalar(hemi.intensity);
    this.scene.environment = scene.environment;
    this.scene.environmentIntensity = scene.environmentIntensity;
    this.scene.environmentRotation.setFromQuaternion(inv.premultiply(eye.quaternion));
    r.getViewport(this.viewport);
    r.getScissor(this.clip);
    const auto = r.autoClear, scissor = r.getScissorTest(), target = r.getRenderTarget();
    try {
      r.setRenderTarget(null);
      // The projection uses the full canvas to keep the aim point in CSS
      // coordinates. Restrict both clearDepth and the gun to its own pane.
      const a = view.rect;
      r.setViewport(0,0,w,h);
      if (a) r.setScissor(a.x,h-a.y-a.h,a.w,a.h);
      r.setScissorTest(!!a);
      r.autoClear = false;
      r.clearDepth();
      r.render(this.scene,eye);
    } finally {
      r.setViewport(this.viewport);
      r.setScissor(this.clip);
      r.setScissorTest(scissor);
      if (target) r.setRenderTarget(target);
      r.autoClear = auto;
    }
    return true;
  }

  dispose() {
    this.dead = true;
    for (const m of [this.glass,this.hands,this.rifle]) {
      m?.geometry.dispose();
      m?.material.dispose();
    }
    this.scene.environment = null;
    this.scene.clear();
  }
}
