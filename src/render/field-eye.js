// Rigid millimetre-space hands and equipment in the active pane only.
// The scene borrows the live sun and sky. No extra world or render target.
import { setPointer } from '../art/charge-wrap.js';
import { EyeShears } from './eye-shears.js';
import { EyeThrow } from './eye-throw.js';
import { EyeStrike } from './eye-strike.js';
import { EyeActivator, prepareActivator, prepareDecoy } from './eye-decoy.js';
import { parcelGrasp } from './eye-palm.js';
import { prepareTrap, seatTrap, braceTrap } from './eye-trap.js';
import { braceParcel } from './eye-plant.js';
import { armLimit } from '../engine/shoulder.js';
import { shotTargetHeight } from '../abilities/common.js';
import * as THREE from 'three';
import { B, LOW_TOP } from '../world/grid.js';
import { CARRY_WEAPON, actionWeapon, chargeProp } from '../art/unit-anim-map.js';
import { forearm } from '../art/bare-grip.js';
import { eyeProp, releaseEyePart } from '../art/eye-props.js';
import { sightRifle } from '../art/field-arms.js';
import { displaySightHands } from '../art/sight-hands.js';
import { loadSightHands } from '../art/sight-bake.js';

// Read the same measured structure tops and overhead spans as the flight
// camera. A half-cell step catches thin eaves even on a near-vertical ray.
// Canopies and thin wire reduce light once, independent of path length.
function transmission(g,x,y,z,dx,dy,dz) {
  const count=Math.max(1,Math.min(96,Math.ceil(2*Math.max(Math.abs(dx),Math.abs(dy),Math.abs(dz))/g.cell)));
  const pad=.5*Math.abs(dy)/count;
  let through=1;
  for(let n=0;n<count;n++) {
    const t=(n+.5)/count, i=Math.floor((x+t*dx)/g.cell), j=Math.floor((z+t*dz)/g.cell);
    if(i<0 || j<0 || i>=g.cols || j>=g.rows) break;
    const k=j*g.cols+i, h=y+t*dy, base=g.elev[k], b=g.block[k];
    if(base>h) return 0;
    if(b) {
      const top=g.blockTop?.[k] || base+(b===B.LOW ? LOW_TOP : 2);
      if(h<top) {
        if(b!==B.FENCE) return 0;
        through=Math.min(through,.72);
      }
    }
    const d=g.dynamicBlock?.[k];
    if(d && h<base+(d===B.LOW ? LOW_TOP : 2.65)) return 0;
    if(g.overLo?.[k]<=h+pad && g.overHi[k]>=h-pad) return 0;
    if(g.softLo?.[k]<=h+pad && g.softHi[k]>=h-pad) through=Math.min(through,.63);
  }
  return through;
}

// Share one exposure while the same active arm passes into the optic.
const exposure=new WeakMap();
const coolRim=new THREE.Color(0xcfdfea);

// The main world already selects up to six live flash/fire lights. Compress
// their local energy into the existing rim and a small diffuse return. No
// new scene light, extra pass, depth readback or independent flash timer.
function eyeLight(stage,view,eye) {
  const {unit,eye:q=0,surveyLift=0,height=1.45}=view.shoulder;
  const world=unit.world, g=world?.grid, p=view.camera.position, rim=stage.rim;
  rim.color.copy(coolRim);
  rim.position.set(-.55,.4,1);
  rim.intensity=.48;
  if(!g?.block || !g.elev || !(g.cell>0)) return;
  // Scope alignment can place the view several metres behind the shooter.
  // Follow the shooter's body until the view actually reaches the eye.
  const x=unit.x+(p.x-unit.x)*q, z=unit.z+(p.z-unit.z)*q;
  const shoulder=(unit.y||0)+height;
  const y=shoulder+(p.y+surveyLift-shoulder)*q-.13;
  const s=stage.sunDir, a=18*s.x,b=18*s.y,c=18*s.z;
  const u=.18*s.z,v=-.18*s.x;
  const direct=(2*transmission(g,x,y,z,a,b,c)+transmission(g,x+u,y+.07,z+v,a,b,c)
    +transmission(g,x-u,y-.07,z-v,a,b,c))*.25;
  const sky=(transmission(g,x,y,z,4,3,0)+transmission(g,x,y,z,-4,3,0)
    +transmission(g,x,y,z,0,3,4)+transmission(g,x,y,z,0,3,-4)
    +transmission(g,x,y,z,0,6,0))*.2;
  // Ease cell transitions on the simulation clock. Never carry shade
  // between units, or integrate another step on a paused repaint.
  let f=exposure.get(view.shoulder);
  if(!f) exposure.set(view.shoulder,f={});
  const dt=world.time-f.at;
  if(!(dt>=0) || dt>.25 || Math.hypot(x-f.x,y-f.y,z-f.z)>1) {
    f.direct=direct; f.sky=sky;
  } else {
    const blend=1-Math.exp(-dt*25);
    f.direct+=(direct-f.direct)*blend;
    f.sky+=(sky-f.sky)*blend;
  }
  f.at=world.time; f.x=x; f.y=y; f.z=z;
  const ambient=.58+.42*f.sky;
  stage.sun.intensity*=.12+.88*f.direct;
  stage.fill.intensity*=ambient;
  stage.scene.environmentIntensity*=ambient;
  rim.intensity*=ambient*(.58+.42*f.direct);
  const lights=world.fx?.vfx?.lights?.lights;
  if(!lights?.length) return;
  let strength=0, light;
  for(const L of lights) {
    if(!(L.intensity>0 && L.distance>0)) continue;
    const dx=L.position.x-x,dy=L.position.y+surveyLift-y,dz=L.position.z-z;
    const d2=dx*dx+dy*dy+dz*dz, r=d2/(L.distance*L.distance);
    if(r>=1 || d2<1e-6) continue;
    const e=L.intensity*(1-r*r)**2/Math.max(.8,d2);
    if(e<=strength || e<.015) continue;
    const seen=e*transmission(g,x,y,z,dx,dy,dz);
    if(seen>strength) { strength=seen; light=L; }
  }
  if(!light) return;
  const pulse=strength/(7+.4*strength), t=pulse/(pulse+rim.intensity);
  const dir=stage.flashDir.set(light.position.x-x,light.position.y+surveyLift-y,light.position.z-z)
    .normalize().applyQuaternion(stage.inv).applyQuaternion(eye.quaternion);
  rim.position.normalize().lerp(dir,t);
  rim.color.lerp(light.color,t);
  rim.intensity+=pulse;
  const bounce=.18*pulse;
  const ground=stage.fill.groundColor;
  ground.r+=light.color.r*bounce;
  ground.g+=light.color.g*bounce;
  ground.b+=light.color.b*bounce;
}

export class EyeStage {
  constructor(R) {
    this.R = R;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(47,1,.008,1.6);
    this.ready = new THREE.PerspectiveCamera();
    this.camera.name = 'Zeroed rifle eye';
    this.sun = new THREE.DirectionalLight();
    this.fill = new THREE.HemisphereLight();
    this.rim = new THREE.DirectionalLight(0xcfdfea,.48);
    this.rim.position.set(-.55, .4, 1);
    this.scene.add(this.sun,this.fill,this.rim);
    this.sunDir = new THREE.Vector3();
    this.flashDir = new THREE.Vector3();
    this.pole = new THREE.Vector3();
    this.buffer = new THREE.Vector2();
    this.inv = new THREE.Quaternion();
    this.viewport = new THREE.Vector4();
    this.clip = new THREE.Vector4();
    this.rifle = null;
    this.dead = false;
  }

  paint(r,view,eye,w,h) {
    const u = this.glass?.material.uniforms;
    const climate = view.shoulder.unit.model?.real?.inner?.portrait?.weather;
    if (this.hands && climate) this.hands.material.userData.weather.copy(climate);
    // Rotate the mission sun into weapon space. The environment texture
    // and exposure belong to the level and are never cloned here.
    const {sun,hemi,scene} = this.R;
    const inv = this.inv.copy(view.camera.quaternion).invert();
    this.sunDir.subVectors(sun.position,sun.target.position).normalize();
    this.sun.position.copy(this.sunDir).applyQuaternion(inv).applyQuaternion(eye.quaternion);
    this.sun.color.copy(sun.color);
    this.sun.intensity = sun.intensity;
    this.fill.color.copy(hemi.color);
    this.fill.groundColor.copy(hemi.groundColor);
    this.fill.intensity = hemi.intensity;
    this.scene.environment = scene.environment;
    this.scene.environmentIntensity = scene.environmentIntensity;
    eyeLight(this,view,eye);
    if (u) {
      u.uSky.value.copy(hemi.color).multiplyScalar(this.fill.intensity);
      u.uKey.value.copy(this.sunDir).applyQuaternion(inv).multiplyScalar(Math.min(1.6,this.sun.intensity*.54));
    }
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
}

// Select presentation from the active order and what the soldier can
// actually carry. Do not equip a prop, wake a hidden unit or order a shot.
const personal = {
  lee_enfield:'leeEnfield', no4_sniper:'sniperRifle', thompson:'smg', harpoon_gun:'harpoon',
  colt1911:'pistol', walther_p38:'pistol', beretta:'beretta',
  knife:'knife', syringe:'lethalInjection', wire_cutters:'wireCutters',
  time_bomb:'timeBomb', remote_bomb:'remoteBomb', mills_bomb:'grenade',
  stone:'stones', cig_pack:'cigarettes', decoy:'decoy', trap:'bearTrap'
};
const props = { trap:'trap', decoyDrop:'decoy', cutters:'wire_cutters', grenade:'mills_bomb', stone:'stone', cigarettes:'cig_pack' };
const parcel = item => item==='time_bomb' || item==='remote_bomb' || item==='decoy' || item==='trap';
const remote = item => item==='decoy_activator' || item==='detonator';
const guns = new Set(['lee_enfield','no4_sniper','thompson','harpoon_gun','colt1911','walther_p38','beretta']);

export function heldItem(u) {
  if (!u?.alive || u.downed || u.captured || u.buried || u.vehicle ||
      u.carrying || u.pendingTransport || u._climb || u._ladder || u.model?.overlay) return null;
  const action = u.currentActionId || u.pendingAbility?.def?.id || u.readyTool;
  // The recovery walk starts with empty hands. A bunker task also
  // includes the return leg after the charge is already on the floor.
  if ((u.scripted && chargeProp(action)) || (!u.currentAction && action === 'takeCharge')) return null;
  const item = action === 'rifle' ? 'lee_enfield' : props[action] || chargeProp(action,u.currentActionId ? u.currentActionTarget : u.pendingAbility?.target) ||
    (action ? actionWeapon(u.role,action) : CARRY_WEAPON[u.role]);
  if (!item || !personal[item]) return null;
  if (!u.inventory || u.has(personal[item]) || action === 'takeCharge') return item;
  // A Driver can lack his Thompson in the mission inventory, or the
  // Sniper can have expended his last round.
  return !action && u.has('pistol') ? actionWeapon(u.role,'pistol') : null;
}

const sleeve = {
  driver:0x374427, diver:0x161d29, spy:0x45473c, grethe:0x747988,
  tonino:0x514437, sapper:0x514330, sniper:0x344029
};
function fitKey(item,u) {
  return item && u.role === 'greenberet' ? item+'-bare' : item;
}

const assets = new URL('../../assets/characters/weapons/',import.meta.url);
const {smoothstep} = THREE.MathUtils;
const eased = t => t*t*(3-2*t);

// Aim in view space. Turn about the wrist before adjusting the eye so
// the stock stays attached at the edges of a wide pane. The accepted
// shot uses its actual world target (the same height as the shot event).
const front = new THREE.Vector3(0,0,-1);
const aim = new THREE.Vector3(), turn = new THREE.Quaternion();
const bottom = new THREE.Vector3();
export function cuffEdges(g) {
  // These are the free edges of the last sleeve rings, in sight space.
  // Read once at load. Never guess which forearm is visible from yaw.
  const {position,cloth} = g.attributes;
  const out=[];
  for (let i=0;i<position.count;i++) {
    if (cloth.getZ(i)>345 && cloth.getW(i)>0)
      out.push(new THREE.Vector3().fromBufferAttribute(position,i).multiplyScalar(.001));
  }
  return out;
}

export function aimField(eye,item,x,y,range,edges) {
  const spear = item==='harpoon_gun', iron=item==='lee_enfield';
  const long = spear || iron || item==='thompson';
  const rail = spear ? .127 : iron ? .079 : long ? .101 : .058;
  const axis = spear ? .058 : iron ? .0585 : long ? .030 : .024;
  const seat = spear ? .338 : long ? .433 : .534;
  const anchor = Math.min(long ? .177 : .243,.235/Math.max(.01,Math.hypot(x,y)));
  eye.position.set(-x*anchor,rail+anchor*y,-seat);
  // Set the view-space zero at the chosen pixel. A subject can be
  // inside the physical length of the gun. Keep the barrel forward.
  const far = Math.max(8,range);
  turn.setFromUnitVectors(aim.set(x,y,-1).normalize(),front);
  for (let i=0;i<3;i++) {
    eye.lookAt(0,axis,far);
    eye.quaternion.multiply(turn);
    if (!edges || i===2) break;
    // Signed separation to the lower frustum plane. Tuck the elbows
    // just enough to enclose the sleeves, retaining the same zero.
    bottom.set(0,1,-.56).applyQuaternion(eye.quaternion);
    let h = -Infinity;
    for (const point of edges) h = Math.max(h,point.dot(bottom));
    const delta = h - eye.position.dot(bottom) + .012;
    if (delta<=0) break;
    eye.position.y+=delta/Math.max(.25,bottom.y*(1-1/far));
  }
}

export class FieldCarry extends EyeStage {
  constructor(R) {
    super(R);
    this.parts = new Map();
    this.strike = new EyeStrike();
    this.throwing = new EyeThrow();
    this.cutting = new EyeShears();
    this.activator = new EyeActivator();
    this.current = null;
    this.level = 0;
    this.aim = 0;
    this.host = null;
  }

  prepare(item,fit) {
    if (!item || item === 'no4_sniper' || this.parts.has(fit)) return;
    const part = {};
    this.parts.set(fit, part);
    // Both charges share a seating surface. Fit it once, draw the
    // timer or the radio and detonator from the live prop library.
    const key = parcel(item) ? 'time_bomb' : remote(item) ? 'cig_pack' : item;
    part.loading = loadSightHands(new URL('eye-'+key+'.glb',assets).href).then(({hands,gun,landmarks}) => {
      if (this.dead) { hands.dispose(); gun.dispose(); return; }
      if (remote(item)) prepareActivator(part,hands,gun,landmarks,item);
      else if (item==='trap') prepareTrap(part,hands,gun,landmarks);
      else if (item==='decoy') prepareDecoy(part,hands,gun,landmarks);
      else {
        if (item !== fit) forearm(hands);
        if (guns.has(item)) part.edges=cuffEdges(hands);
        part.weapon = eyeProp(item,gun) || sightRifle(gun,item);
        part.gloves = displaySightHands(null,hands,landmarks);
        part.gloves.scale.setScalar(.001);
        if (item==='time_bomb' || item==='remote_bomb') {
          parcelGrasp(part);
          part.weapon.getObjectByName('Bound parcel').receiveShadow=true;
          part.gloves.receiveShadow=true;
        }
      }
      part.motion = new THREE.Group();
      part.motion.add(part.weapon,part.gloves);
      part.motion.visible = false;
      this.scene.add(part.motion);
    }).catch(e => { if (!this.dead) console.warn('[eye] retaining field pose',e); });
  }

  // A charge enters the real scene at the eye. Give its world shaders
  // the length of the zoom to link on drivers with background compiles.
  prime(arm, camera) {
    const u = arm.unit, { renderer:gl, scene } = this.R;
    if (!arm.wantEye || !scene || !u.inventory || !gl?.compile) return;
    if (u.role!=='sapper') return;
    if (u.has('timeBomb')) this.link(arm,camera,'time_bomb',scene);
    else if (u.has('remoteBomb')) this.link(arm,camera,'remote_bomb',scene);
  }

  // Q and B are timed but I and A are instant. Have the small control
  // ready before the order so the thumb can travel in time with the cue.
  primeControl(arm,camera) {
    const u=arm.unit, { renderer:gl, scene }=this.R;
    if (!arm.wantEye || !scene || !u.inventory || !gl?.compile) return;
    if (u.role==='greenberet' && (u.has('decoy') || u.has('decoyActivator'))) {
      this.link(arm,camera,'decoy',scene);
      this.link(arm,camera,'decoy_activator',this.scene);
    }
    if (u.role==='sapper' && u.has('bearTrap')) this.link(arm,camera,'trap',scene);
    if (u.role==='sapper' && (u.has('detonator') || u.has('remoteBomb')))
      this.link(arm,camera,'detonator',this.scene);
  }

  link(arm,camera,item,scene) {
    const fit=fitKey(item,arm.unit);
    if (this.parts.has(fit)) return;
    this.prepare(item,fit);
    const part = this.parts.get(fit);
    part.loading.then(() => {
      if (this.dead || !part.motion || arm !== this.host || !arm.wantEye) return;
      // Compile for the current HDR world pass, not the sRGB canvas.
      // A resize or quality switch can replace the composer during I/O.
      const gl = this.R.renderer;
      // On first zoom the eye has not been painted yet. Compile with
      // the actual reflection probe to avoid linking a second program
      // on the two frames in which the switch has to respond.
      if (scene===this.scene) scene.environment=this.R.scene.environment;
      const buffer = scene!==this.scene && this.R.composer?.readBuffer;
      if (gl.getRenderTarget()) return;
      try {
        if (buffer) gl.setRenderTarget(buffer);
        gl.compile(part.motion,camera,scene);
      } finally { if (buffer) gl.setRenderTarget(null); }
    }).catch(e => console.warn('[eye] deferred parcel compilation',e));
  }

  fire(view,unit,to,type) {
    if (!unit || view?.shoulder !== this.host || this.host?.unit !== unit ||
        this.host.eye<1 || !guns.has(this.current)) return null;
    const now = unit.world.time;
    if (this.flash!==now) {
      this.flash=now;
      this.impact=type==='smg' ? null : to;
    }
    // For the local view only, project the accepted shot's muzzle
    // back through the field lens. The spark and smoke now leave
    // the visible barrel. The five fan rays share this same origin.
    const part = this.parts.get(fitKey(this.current,unit));
    if (!part?.motion || this.level<.99 || this.aim<.95 ||
        this.guard>.5 || this.host.eyePitch>.55 || view.bulletCam?.mix) return null;
    const eye=this.camera, r=this.R.renderer;
    this.point(view,eye,this.host,view.width,view.height,r.domElement.getBoundingClientRect(),0,part);
    eye.updateMatrixWorld();
    const iron = this.current==='lee_enfield', smg=this.current==='thompson';
    const end = iron ? .83 : smg ? .48 : this.current==='beretta' ? .132 : .17;
    return new THREE.Vector3(0,iron ? .028 : smg ? .030 : .024,end)
      .applyMatrix4(eye.matrixWorldInverse).applyMatrix4(view.camera.matrixWorld);
  }

  point(view,eye,arm,width,height,bounds,age,part) {
    const u = arm.unit, world=u.world;
    const hit = age < .16 && this.impact;
    const target = hit || u.currentActionTarget;
    const pos = world?.game?.hud?.cursor?.pos;
    let x=0, y=0, range=22;
    if (target && target!==u && Number.isFinite(target.x) && Number.isFinite(target.z)) {
      const tx=target.x, tz=target.z;
      const ty=hit ? hit.y : (world.groundY?.(tx,tz) || 0) + (target.y || 0) +
        (target.kind ? shotTargetHeight(target) : .05);
      const point=view.worldToView(tx,ty,tz);
      if (point.visible) {
        x=point.x-width*.5;
        y=height*.5-point.y;
        range=Math.max(.85,view.camera.position.distanceTo(aim.set(tx,ty,tz)));
      }
    } else if (pos?.over && view.contains(pos.x,pos.y)) {
      x=pos.x-bounds.left-(view.rect?.x||0)-width*.5;
      y=height*.5+(view.rect?.y||0)+bounds.top-pos.y;
    }
    aimField(eye,arm.held,1.12*x/height,1.12*y/height,range,part.edges);
  }

  update(view, dt, no4) {
    const arm = view.shoulder, u = arm?.unit;
    if (!u || this.host !== arm) {
      this.current = null;
      this.host = u ? arm : null;
      this.flash = -Infinity;
      this.impact = null;
      this.guard = 0;
      this.level = this.aim = this.travel = this.stride = 0;
      if (!u) return;
      this.prevX = u.x;
      this.prevZ = u.z;
    }
    if (!arm.wantEye && !arm.eye) {
      this.host = this.current = arm.held = null;
      arm.raise = 0;
      return;
    }
    const strike = this.strike.sample(arm,dt);
    const thrown = this.throwing.sample(arm,dt);
    const cutting = this.cutting.sample(arm,dt);
    // Sample the recoveries too. A new timed command wins selection
    // immediately, while the outgoing fingers still finish their motion.
    const action = u.currentActionId;
    const press = this.activator.sample(arm);
    let want;
    if (press) want = press;
    else if (arm.plant?.item && !(action && arm.plant.done)) want = arm.plant.visible ? arm.plant.item : null;
    else if (!action) want = strike || thrown || cutting || heldItem(u);
    else if (action === 'cutters' && cutting) want = cutting;
    else if (action === strike) want = strike;
    else if (thrown && props[action] === thrown) want = thrown;
    else want = heldItem(u);
    if (thrown && this.throwing.inWorld && want===thrown) want=null;
    const key = fitKey(want,u);
    this.prime(arm,view.camera);
    this.primeControl(arm,view.camera);
    if (arm.wantEye || arm.eye) this.prepare(want,key);
    const ready = want === 'no4_sniper' ? no4 : this.parts.get(key)?.motion;
    const target = !view.bulletCam?.mix && arm.eye > 0 && ready ? want : null;
    if (this.current !== target) {
      this.level = Math.max(0,this.level-dt/(press ? .042 : .115));
      if (!this.level) this.current=target;
    }
    if (this.current && this.current===target) this.level=Math.min(1,this.level+dt/(press ? .081 : .204));
    const up = guns.has(want) && !!(u.currentActionId || u.readyTool);
    this.aim = THREE.MathUtils.clamp(this.aim+(up ? dt : -dt)/.21,0,1);
    arm.held = this.current;
    // Assign by the *drawn* item. A spent grenade or pressed syringe
    // must not briefly refill between the release and the next draw.
    this.gesture = remote(this.current) ? this.activator
      : this.current === 'knife' || this.current === 'syringe' ? this.strike
      : this.current === 'wire_cutters' ? this.cutting
      : this.current && this.current === this.throwing.def?.item && this.throwing.arm === arm
        ? this.throwing : null;
    arm.raise = eased(this.level)*smoothstep(arm.eye,.47,1);
    // Distance along the route drives the gait. Repainting a paused
    // pose can't wind a crawl stroke or change the sight line.
    const metres = Math.hypot(u.x-this.prevX,u.z-this.prevZ);
    if (dt > 0) {
      this.prevX = u.x;
      this.prevZ = u.z;
      if (metres < 1.5) this.travel+=metres;
      this.stride+=(Math.min(1,metres/(dt*.44))-this.stride)*(1-Math.exp(-dt*14));
    }
    const low = 1-smoothstep(arm.height,.79,1.17);
    const still = !!u.world?.game?.hud?.kit?.reducedMotion;
    const k = still ? 0 : (1-eased(this.aim))*this.stride;
    arm.swayX = (.009+.027*low) * Math.sin(this.travel*5.1) * k;
    arm.swayY = (.007+.018*low) * Math.cos(this.travel*10.2) * k;
    arm.swayZ = (.004+.042*low) * Math.sin(this.travel*5.1-.7) * k;
    arm.roll = (.034+.119*low) * Math.sin(this.travel*5.1+.28) * k;
    // Fold in the muzzle in tight quarters using the camera's own
    // continuous surface sweep. Never move the lens or the pick ray.
    let fold=0;
    if (arm.eye && arm.held && view.camera?.isPerspectiveCamera && u.world?.grid) {
      const {x,y,z}=view.camera.position;
      const d=view.camera.matrixWorld.elements;
      const cap=armLimit(u.world.grid,x,z,-d[8],-d[10],y + (arm.surveyLift || 0),-d[9]);
      fold=1-smoothstep(cap,.05,.68);
    }
    this.guard+=(fold-this.guard)*(1-Math.exp(-dt*22));
    arm.guard = this.guard;
    arm.prone = low;
  }

  // At the floor the two projection slopes match exactly. Use the
  // world's depth, shadows, atmospheric lighting and grade for both
  // sides of the transfer. Keep other views on the regular eye stage.
  ground(view,scene) {
    const arm=view.shoulder;
    if (arm?.eye!==1 || !parcel(arm.held)) return;
    return this.draw(view,scene);
  }

  reset(part) {
    part.motion.visible=false;
    if (part.palms) {
      part.weapon.visible=true;
      if (part.trap) {
        part.weapon.position.set(0,0,0);
        part.guide.set(0,0,0,0);
      } else part.weapon.position.z=0;
      part.weapon.quaternion.identity();
      part.palms.set(0,0,0);
    }
  }

  stow(part) {
    this.reset(part);
    this.scene.add(part.motion);
    part.motion.matrix.identity();
    part.motion.matrixAutoUpdate=true;
  }

  draw(view,scene=null) {
    const arm = view.shoulder;
    if (!arm?.raise || !arm.held || view.bulletCam?.mix || !view.camera?.isPerspectiveCamera || this.dead) return;
    const part = this.parts.get(fitKey(arm.held,arm.unit));
    if (!part?.motion) return;
    const r=this.R.renderer, eye=this.camera, u=arm.unit;
    const bounds=r.domElement.getBoundingClientRect();
    const {width:w,height:h}=bounds;
    const a=view.rect, width=a?.w??w, height=a?.h??h;
    if (!w || !h) return;
    const ready = this.ready;
    const long = arm.held==='lee_enfield' || arm.held==='harpoon_gun' || arm.held==='thompson';
    const tool = !guns.has(arm.held);
    const k = tool ? 0 : eased(this.aim);
    const t = u.world?.time || 0;
    const life = Math.sin(t*1.51)*.0022;
    if (long) {
      ready.position.set(.211,.194 + life,-.501);
      ready.lookAt(-.046,.277,1.04);
      ready.rotateZ(-.139);
    } else if (arm.held==='knife') {
      ready.position.set(.274,.234+life,-.254);
      ready.lookAt(-.042,-.094,.636);
      ready.rotateZ(.225);
    } else if (arm.held==='syringe') {
      ready.position.set(.227,-.293+life,-.158);
      ready.lookAt(-.048,.583,.238);
      ready.rotateZ(-.109);
    } else if (remote(arm.held)) {
      ready.position.set(.135,.093+life,-.337);
      ready.lookAt(.115,-.062,.553);
      ready.rotateZ(.105);
    } else if (arm.held==='decoy') {
      ready.position.set(.123,.343+life,-.399);
      ready.lookAt(.002,.047,.434);
      ready.rotateZ(.048);
    } else if (parcel(arm.held)) {
      ready.position.set(.168,.476+life,-.425);
      ready.lookAt(.046,.016,.455);
      ready.rotateZ(.124);
    } else if (arm.held==='mills_bomb') {
      ready.position.set(.219,.176+life,-.312);
      ready.lookAt(-.028,-.110,.614);
      ready.rotateZ(.226);
    } else if (arm.held==='stone') {
      ready.position.set(.107,.222+life,-.313);
      ready.lookAt(.168,-.27,.555);
      ready.rotateZ(.227);
    } else if (arm.held==='cig_pack') {
      ready.position.set(.156,.131+life,-.379);
      ready.lookAt(.130,-.087,.597);
      ready.rotateZ(.359);
    } else if (arm.held==='wire_cutters') {
      ready.position.set(.248,.244+life,-.451);
      ready.lookAt(.056,-.079,.475);
      ready.rotateZ(.188);
    } else {
      ready.position.set(.226,.137+life,-.407);
      ready.lookAt(-.219,.217,1.04);
      ready.rotateZ(-.131);
    }
    const age = t - this.flash;
    if (k) this.point(view,eye,arm,width,height,bounds,age,part);
    eye.position.lerp(ready.position,1-k);
    eye.quaternion.slerp(ready.quaternion,1-k);
    eye.position.x+=arm.swayX;
    eye.position.y+=arm.swayY;
    eye.position.z+=arm.swayZ;
    eye.rotateZ(arm.roll);
    const plant = arm.plant?.item===arm.held ? arm.plant : null;
    const gesture = !plant && tool ? this.gesture : null;
    if (!tool && age<.19 && !u.world.game?.hud?.kit?.reducedMotion) {
      const kick=smoothstep(age,0,.023)*(1-smoothstep(age,.023,.19));
      eye.position.z+=.019*kick;
      eye.rotateX((long ? -.021 : -.048)*kick);
    }
    const crowd = arm.guard * (1-k);
    const drop = tool ? .125*crowd + .1*smoothstep(arm.eyePitch,.70,1.35)
      : Math.max(.56*crowd,smoothstep(arm.eyePitch,.55,1.28)*.78);
    if (tool && crowd) eye.position.z += .042*crowd;
    eye.rotateX((1-arm.raise)*.83 + drop);
    if (arm.held==='time_bomb') {
      const hand = plant?.pick && plant.carrying && plant.bomb.object3d?.getObjectByName('watch_hand');
      setPointer(part.weapon,hand ? hand.rotation.y-Math.PI/2 : 0);
    }
    let inWorld=false;
    try {
      if (part.trap) {
        seatTrap(part,plant,u);
        braceTrap(eye,part,arm,view.camera);
        // Another parcel may already own the pose during the switch.
        if (!plant && arm.plant?.item) part.weapon.visible=false;
      } else {
        if (plant) plant.seat(eye,view.camera,part);
        else gesture?.seat(arm,part,eye,view.camera);
        if (part.palms) braceParcel(eye,part,arm);
      }
      eye.updateMatrixWorld();
      eye.fov = 2*Math.atan(.56*h/height)*180/Math.PI;
      eye.setViewOffset(w,h,(w-width)*.5-(a?.x??0),(h-height)*.5-(a?.y??0),w,h);
      this.hands = part.gloves;
      this.hands.material.userData.serge.setHex(sleeve[u.role] || 0x45492e);
      part.motion.visible = true;
      if (scene) {
        const motion=part.motion;
        const weather=u.model?.real?.inner?.portrait?.weather;
        if (weather) this.hands.material.userData.weather.copy(weather);
        motion.matrixAutoUpdate=false;
        motion.matrix.multiplyMatrices(view.camera.matrixWorld,eye.matrixWorldInverse);
        scene.add(motion);
        motion.updateMatrixWorld(true);
        inWorld=true;
        return part;
      }
      return this.paint(r,view,eye,w,h);
    } finally {
      // A parcel borrowed by the main scene lives until stow().
      // In the eye pass never leave a flexed hand on the shared prop.
      if (!inWorld) {
        gesture?.restore(part);
        this.reset(part);
      }
    }
  }

  dispose() {
    this.dead = true;
    for (const part of this.parts.values()) {
      releaseEyePart(part.gloves);
      releaseEyePart(part.weapon);
    }
    this.parts.clear();
    this.scene.clear();
    this.scene.environment = this.host = this.hands = null;
  }
}
