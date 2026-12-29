// Rigid millimetre-space hands and equipment in the active pane only.
// The scene borrows the live sun and sky. No extra world or render target.
import { armLimit } from '../engine/shoulder.js';
import { shotTargetHeight } from '../abilities/common.js';
import * as THREE from 'three';
import { CARRY_WEAPON, actionWeapon, chargeProp } from '../art/unit-anim-map.js';
import { forearm } from '../art/bare-grip.js';
import { eyeProp, releaseEyePart } from '../art/eye-props.js';
import { sightRifle } from '../art/field-arms.js';
import { displaySightHands } from '../art/sight-hands.js';
import { loadSightHands } from '../art/sight-bake.js';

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
    this.sunDir.subVectors(sun.position,sun.target.position).normalize()
      .applyQuaternion(inv).applyQuaternion(eye.quaternion);
    this.sun.position.copy(this.sunDir);
    this.sun.color.copy(sun.color);
    this.sun.intensity = sun.intensity;
    this.fill.color.copy(hemi.color);
    this.fill.groundColor.copy(hemi.groundColor);
    this.fill.intensity = hemi.intensity;
    u?.uSky.value.copy(hemi.color).multiplyScalar(hemi.intensity);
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
}

// Select presentation from the active order and what the soldier can
// actually carry. Do not equip a prop, wake a hidden unit or order a shot.
const personal = {
  lee_enfield:'leeEnfield', no4_sniper:'sniperRifle', thompson:'smg', harpoon_gun:'harpoon',
  colt1911:'pistol', walther_p38:'pistol', beretta:'beretta',
  knife:'knife', syringe:'lethalInjection', wire_cutters:'wireCutters',
  time_bomb:'timeBomb', remote_bomb:'remoteBomb', mills_bomb:'grenade',
  stone:'stones', cig_pack:'cigarettes'
};
const props = { cutters:'wire_cutters', grenade:'mills_bomb', stone:'stone', cigarettes:'cig_pack' };
const guns = new Set(['lee_enfield','no4_sniper','thompson','harpoon_gun','colt1911','walther_p38','beretta']);

export function heldItem(u) {
  if (!u?.alive || u.downed || u.captured || u.buried || u.vehicle ||
      u.carrying || u.pendingTransport || u._climb || u._ladder || u.model?.overlay) return null;
  const action = u.currentActionId || u.pendingAbility?.def?.id || u.readyTool;
  const item = action === 'rifle' ? 'lee_enfield' : props[action] || chargeProp(action,u.currentActionTarget) ||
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

// Keep the visual action on its own simulation clock. The order and its
// contact event both predate this draw and never wait for a model load.
function handleTool(eye,u,item) {
  const task = u.currentAction, id = u.currentActionId;
  if (!task || !id) return;
  const t = Math.min(1, task.t / task.dur);
  if (item===chargeProp(id,u.currentActionTarget)) {
    if (!Number.isFinite(t)) return;
    const plant = smoothstep(id==='takeCharge' ? 1-t : t,.17,.94);
    eye.position.z -= plant*.146;
    eye.rotateX(plant*.65);
    eye.rotateZ(.115*Math.sin(plant*Math.PI));
  } else if (item===props[id] && id!=='cutters') {
    if (!Number.isFinite(t)) return;
    const back=smoothstep(t,.03,.58), thrust=smoothstep(t,.48,.96);
    eye.position.z+=.052*back-.24*thrust;
    eye.rotateZ(.29*(back-thrust));
    eye.rotateY(.24*back-.39*thrust);
    eye.rotateX(-.14*back-.62*thrust);
  } else if (id==='knife' || id==='syringe') {
    const scene = id==='knife' ? u.world.knifeKills : u.world.spyActs;
    const hold = scene?.find(a=>a.a===u);
    const reach = (hold?.T ?? hold)?.hit;
    const dt = reach ? u.world.time - hold.t0 - reach : -Math.abs((u._animOverride?.t ?? 0)-.32);
    const jab = smoothstep(dt,-.24,.02)*(1-smoothstep(dt,.03,.30));
    eye.position.z-=.16*jab;
    eye.rotateY(-.20*jab);
    eye.rotateX(-.095*jab);
  }
}

export class FieldCarry extends EyeStage {
  constructor(R) {
    super(R);
    this.parts = new Map();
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
    const key = item === 'remote_bomb' ? 'time_bomb' : item;
    part.loading = loadSightHands(new URL('eye-'+key+'.glb',assets).href).then(({hands,gun,landmarks}) => {
      if (this.dead) { hands.dispose(); gun.dispose(); return; }
      if (item !== fit) forearm(hands);
      if (guns.has(item)) part.edges=cuffEdges(hands);
      part.weapon = eyeProp(item,gun) || sightRifle(gun,item);
      part.gloves = displaySightHands(null,hands,landmarks);
      part.gloves.scale.setScalar(.001);
      part.motion = new THREE.Group();
      part.motion.add(part.weapon,part.gloves);
      part.motion.visible = false;
      this.scene.add(part.motion);
    }).catch(e => { if (!this.dead) console.warn('[eye] retaining field pose',e); });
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
    const want = heldItem(u);
    const key = fitKey(want,u);
    if (arm.wantEye || arm.eye) this.prepare(want,key);
    const ready = want === 'no4_sniper' ? no4 : this.parts.get(key)?.motion;
    const toss = u.currentAction && props[u.currentActionId] && u.currentActionId!=='cutters' &&
      u.currentAction.t / u.currentAction.dur >= .81;
    const target = !toss && !view.bulletCam?.mix && arm.eye > 0 && ready ? want : null;
    if (this.current !== target) {
      this.level = Math.max(0,this.level-dt/(toss ? .063 : .115));
      if (!this.level) this.current=target;
    }
    if (this.current && this.current===target) this.level=Math.min(1,this.level+dt/.204);
    const up = guns.has(want) && !!(u.currentActionId || u.readyTool);
    this.aim = THREE.MathUtils.clamp(this.aim+(up ? dt : -dt)/.21,0,1);
    arm.held = this.current;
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

  draw(view) {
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
    } else if (arm.held==='time_bomb' || arm.held==='remote_bomb') {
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
    if (tool) handleTool(eye,u,arm.held);
    if (!tool && age<.19 && !u.world.game?.hud?.kit?.reducedMotion) {
      const kick=smoothstep(age,0,.023)*(1-smoothstep(age,.023,.19));
      eye.position.z+=.019*kick;
      eye.rotateX((long ? -.021 : -.048)*kick);
    }
    const drop = Math.max(.56*arm.guard*(1-k),smoothstep(arm.eyePitch,.55,1.28)*.78);
    eye.rotateX((1-arm.raise)*.83 + drop);
    eye.updateMatrixWorld();
    eye.fov = 2*Math.atan(.56*h/height)*180/Math.PI;
    eye.setViewOffset(w,h,(w-width)*.5-(a?.x??0),(h-height)*.5-(a?.y??0),w,h);
    this.hands = part.gloves;
    this.hands.material.userData.serge.setHex(sleeve[u.role] || 0x45492e);
    part.motion.visible = true;
    try { return this.paint(r,view,eye,w,h); }
    finally { part.motion.visible=false; }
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
