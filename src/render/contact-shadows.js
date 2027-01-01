import { pavedPoint, walkingGround } from '../art/pavement/footing.js';
import * as THREE from 'three';
import { deviceGroundY } from '../art/device-ground.js';
import { waterColumn } from '../art/swim-pose.js';
import { wreckShadows } from '../art/wreck-fit.js';

const footprint = new THREE.Matrix4(), toe = new THREE.Vector3(), ankle = new THREE.Vector3();
const capacity = 64;

function paving(x,z) {
  return pavedPoint(this,x,z,this.terrain.surfaceAt(x,z));
}

/** Depth-tested decals in one draw. Only the squad needs them at map scale. */
export class ContactShadows extends THREE.InstancedMesh {
  constructor() {
    const plane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    plane.setAttribute('opacity', new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1)
      .setUsage(THREE.DynamicDrawUsage));
    const material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1,
      vertexShader: `
        attribute float opacity;
        varying vec3 disc;
        void main() {
          disc = vec3(uv * 2. - 1., opacity);
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.);
        }`,
      fragmentShader: `
        varying vec3 disc;
        void main() {
          float edge = max(0., 1. - dot(disc.xy,disc.xy));
          float falloff = mix(edge * edge, edge, smoothstep(.55, .82, disc.z));
          gl_FragColor = vec4(.009,.013,.024,disc.z * falloff);
        }`,
    });
    super(plane, material, capacity);
    this.name = 'Squad contact shadows';
    this.frustumCulled = false;
    this.count = 0;
    this.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  }

  _stamp(x, y, z, dx, dz, length, width, opacity, slope = 0, cross = 0) {
    if (this.count === capacity) return;
    footprint.set(
      dx * length, 0, -dz * width, x,
      slope * length, 1, cross * width, y,
      dz * length, 0, dx * width, z,
      0, 0, 0, 1);
    this.geometry.attributes.opacity.setX(this.count, opacity);
    this.setMatrixAt(this.count++, footprint);
  }

  _boot(world, pos, ball, foot, fade) {
    if (!ball || !foot) return;
    toe.setFromMatrixPosition(ball.matrixWorld);
    ankle.setFromMatrixPosition(foot.matrixWorld);
    const dx = toe.x - ankle.x, dz = toe.z - ankle.z, length = Math.hypot(dx, dz);
    if (length < .02 || Math.hypot(toe.x - pos.x, toe.z - pos.z) > 1) return;
    const ground = world.shelfRoadAt?.(pos.x, pos.z, pos.y) ?? walkingGround(world);
    const atToe = ground.call(world, toe.x, toe.z), atHeel = ground.call(world, ankle.x, ankle.z);
    const y = pos.y + atToe - ground.call(world, pos.x, pos.z);
    const weight = 1 - THREE.MathUtils.smoothstep(toe.y - y, .035, .23);
    if (!weight || Math.abs(atHeel - atToe) > .11) return;
    // Centre between the heel and toe. Follow the slope along the sole.
    this._stamp(toe.x - .34 * dx, y + .34 * (atHeel - atToe) + .012, toe.z - .34 * dz,
      dx / length, dz / length, .59, .34, .86 * weight * fade, (atToe - atHeel) / length);
  }

  // A man knocked backwards lands well behind the standing footprint.
  // Follow the load where the cloth compresses, using the same deck,
  // snow and step heights as the body. Both stamps share the boot batch.
  _pack(model, fade) {
    const pack = model.real?.inner?.uniform?.kit[0], ground = model._cgGround;
    if (!pack || !ground || !fade) return 0;
    const e = pack.matrixWorld.elements, length = Math.hypot(e[4],e[6]);
    if (length < .25) return 0;
    const dx = e[4]/length, dz = e[6]/length;
    const x = e[12]+.06*dx, z = e[14]+.06*dz, y = ground(x,z);
    const weight = THREE.MathUtils.smoothstep(model._pressedPack,0,.025)
      * (1 - THREE.MathUtils.smoothstep(e[13]-y,.29,.48));
    if (!weight) return 0;
    const a = ground(x-.19*dx,z-.19*dz), b = ground(x+.19*dx,z+.19*dz);
    const c = ground(x+.16*dz,z-.16*dx), d = ground(x-.16*dz,z+.16*dx);
    if (Math.max(a,b,c,d,y)-Math.min(a,b,c,d,y) > .17) return 0;
    const along = (b-a)/.38, across = (d-c)/.32;
    this._stamp(x,y+.013,z,dx,dz,.87,.74,.81*weight*fade,along,across);
    this._stamp(x-.34*dx,y-.34*along+.014,z-.34*dz,dx,dz,1.19,.79,.43*weight*fade,along,across);
    return weight;
  }

  // While bearing down on a spring the prone body's usual shadow
  // can miss both hands and feet. Follow the loaded joints, taking
  // two tangents under each patch. Don't cross a stair or a ledge.
  _support(world, start, end, t, radius, length, width, fade, ground = deviceGroundY, level = -Infinity) {
    if (!start || !end || !fade || this.count === capacity) return;
    const a=start.matrixWorld.elements, b=end.matrixWorld.elements;
    const u=b[12]-a[12], v=b[14]-a[14], d=Math.hypot(u,v);
    if (d<.012) return;
    const dx=u/d, dz=v/d;
    const x=a[12]+u*t, z=a[14]+v*t, y=ground.call(world,x,z);
    const h=a[13]+(b[13]-a[13])*t-y-radius;
    if (y<=level || h<-.064 || h>=.18) return;
    const w=1-THREE.MathUtils.smoothstep(h,.008,.18);
    const l=.33*length, r=.34*width;
    const front=ground.call(world,x+dx*l,z+dz*l);
    const back=ground.call(world,x-dx*l,z-dz*l);
    const left=ground.call(world,x-dz*r,z+dx*r);
    const right=ground.call(world,x+dz*r,z-dx*r);
    if (Math.max(Math.abs(front+back-2*y),Math.abs(left+right-2*y))>.035) return;
    if (level > -Infinity) fade *= THREE.MathUtils.smoothstep(y-level,0,.065);
    const spread=1.35-.35*w;
    this._stamp(x,y+.006,z,dx,dz,length*spread,width*spread,.79*w*fade,
      (front-back)/(2*l),(left-right)/(2*r));
  }

  // At snow level a boot with its toes in the air touches on the
  // heel alone. The shoulder camera can see the strip below an arm
  // too. Follow the final pose on both sides of a pickup/release,
  // even while the load origin is still on its carrier's shoulder.
  _lying(world, bones, k, back) {
    if (!bones || !(k > 0)) return;
    const reach = back ? .1 : .9;
    this._support(world, bones.foot_l, bones.ball_l, reach, .084, .39, .23, k);
    this._support(world, bones.foot_r, bones.ball_r, reach, .084, .39, .23, k);
    this._support(world, bones.lowerarm_l, bones.hand_l, .40, .051, .54, .26, .76 * k);
    this._support(world, bones.lowerarm_r, bones.hand_r, .40, .051, .54, .26, .76 * k);
    this._support(world, bones.pelvis, bones.spine_03, .35, .135, 1.39, .8, .86 * k);
    this._support(world, bones.spine_03, bones.Head, .94, .12, .43, .37, .72 * k);
    this._support(world, bones.calf_l, bones.foot_l, .33, .06, .78, .36, .65 * k);
    this._support(world, bones.calf_r, bones.foot_r, .33, .06, .78, .36, .65 * k);
  }

  _unit(world, unit, bootFade, fade = 1) {
    const pos = unit.object3d?.position;
    if (!pos || (!unit.alive && unit.state !== 'dead' && !unit.carriedBy) || unit.hidden || unit.buried || unit.vehicle || unit._ladder ||
        unit.underwater || !unit.object3d.visible) return;
    const rig = unit.model?.real?.inner?.bones;
    const column = waterColumn(world, pos.x, pos.z);
    if (column) {
      // Dry setts at the lip of a slip still have a water cell underneath.
      // Follow each load separately. Never paint a shadow on the water.
      if (bootFade && rig && !unit.carriedBy && world.mission?.id === 'm16' &&
          column.top > column.level && world.terrain?.surfaceAt) {
        const level = column.level;
        for (const side of ['l','r']) {
          const wrist = rig['hand_'+side], shin = rig['calf_'+side];
          this._support(world,rig['foot_'+side],rig['ball_'+side],.62,.071,.47,.24,bootFade,paving,level);
          this._support(world,shin,rig['foot_'+side],.06,.079,.39,.28,bootFade,paving,level);
          this._support(world,wrist,rig['middle_03_'+side],.48,.027,.31,.214,bootFade,paving,level);
          this._support(world,rig['lowerarm_'+side],wrist,.36,.054,.5,.24,bootFade,paving,level);
        }
        this._support(world,rig.pelvis,rig.spine_03,.49,.147,1.08,.66,bootFade,paving,level);
      }
      return;
    }
    const resting = !unit.carriedBy && unit.model?._pressedPack ? this._pack(unit.model, fade) : 0;
    if (bootFade && (!unit.alive || unit.ko || unit.downed) && !unit.model?._trapRest)
      this._lying(world, rig, bootFade, !unit.downed);
    if (unit.carriedBy) return;
    if (!unit.alive) {
      const rest=unit.model?._trapRest;
      if (rig && bootFade && rest && !rest.recoil) {
        const fadeIn=THREE.MathUtils.smoothstep(world.time-rest.death,.96,1.11);
        const k=bootFade*fadeIn*(rest.off==null ? 1 : 1-THREE.MathUtils.smoothstep(world.time-rest.death-rest.off,0,.16));
        this._support(world,rig.foot_l,rig.ball_l,.36,.07,.46,.23,k);
        this._support(world,rig.foot_r,rig.ball_r,.36,.07,.46,.23,k);
      }
      return;
    }
    const work=unit.model?._trapWork;
    if (rig && bootFade && work?.low && work.weight) {
      const k=bootFade*work.weight;
      this._support(world,rig.hand_l,rig.middle_03_l,.56,.026,.315,.209,k);
      this._support(world,rig.hand_r,rig.middle_03_r,.56,.026,.315,.209,k);
      this._support(world,rig.calf_l,rig.foot_l,.05,.073,.46,.29,k);
      this._support(world,rig.calf_r,rig.foot_r,.05,.073,.46,.29,k);
      this._support(world,rig.foot_l,rig.ball_leaf_l,.80,.055,.36,.225,k);
      this._support(world,rig.foot_r,rig.ball_leaf_r,.80,.055,.36,.225,k);
    }
    const dx = Math.cos(unit.heading), dz = Math.sin(unit.heading);
    const road = world.shelfRoadAt?.(pos.x, pos.z, pos.y);
    const slope = road ? road(pos.x+.5*dx, pos.z+.5*dz) - road(pos.x-.5*dx, pos.z-.5*dz) : 0;
    const cross = road ? road(pos.x-.5*dz, pos.z+.5*dx) - road(pos.x+.5*dz, pos.z-.5*dx) : 0;
    if (resting < 1) this._stamp(pos.x, pos.y + .018, pos.z, dx, dz, unit.isLow ? 1.85 : 1.05, .8, .52 * fade * (1-resting), slope, cross);
    const bones = bootFade && !unit.isLow && rig;
    if (bones && world.groundY) {
      this._boot(world, pos, bones.ball_l, bones.foot_l, bootFade);
      this._boot(world, pos, bones.ball_r, bones.foot_r, bootFade);
    }
  }

  // The contact socket itself rotates with the tyre. Its parent is the
  // hub. Use the axle column for steering and the surface under that hub
  // for height, independent of suspension travel, roll and wheel phase.
  _wheels(world, v, fade) {
    const model = v.model, ground = world.drawGroundY ?? world.groundY;
    if (!fade || !world.groundY || model?.visual?.meta?.group !== 'cars_moto' || model.visual.destroyed) return;
    const pos = v.object3d.position;
    const lift = pos.y - world.groundY(pos.x,pos.z);
    for (const k of model.contacts) {
      const hub = k.object?.parent;
      if (!hub || !k.width || !/^wheel_[fr][lr]$/.test(hub.name)) continue;
      const e = hub.matrixWorld.elements, x = e[12], z = e[14];
      const width = Math.hypot(e[0],e[2]);
      if (!width) continue;
      const dx = -e[2]/width, dz = e[0]/width;
      const front = ground.call(world,x+dx*.16,z+dz*.16);
      const back = ground.call(world,x-dx*.16,z-dz*.16);
      if (Math.abs(front-back) > .13) continue;
      const y = lift + .5*(front+back), gap = e[13] - hub.position.y*width - y;
      const shade = fade * (1 - THREE.MathUtils.smoothstep(Math.abs(gap),.065,.21));
      if (shade) this._stamp(x,y+.022,z,dx,dz,.63*width,k.width*width+.26,
        shade*.86,(front-back)/.32);
    }
  }

  // A low parcel has a broad contact on the ground, especially in
  // overcast snow where a distant sun shadow cannot convey its weight.
  _parcel(p, q, strength) {
    const edge=toe.set(0,0,1).applyQuaternion(q);
    const side=ankle.set(1,0,0).applyQuaternion(q);
    for (const i of [-1,0,1]) {
      this._stamp(p.x+i*.085*edge.x,p.y+.003+i*.085*edge.y,p.z+i*.085*edge.z,
        edge.x,edge.z,.297,.283,.7*strength,edge.y,-side.y);
    }
  }

  // The decoy stays upright, even on a bank. Fit the contact to the
  // terrain, not the base of the receiver. Split it into two overlapping
  // pads and a diffuse skirt in the existing boot draw.
  _radio(world, p, q, strength) {
    if (!strength) return;
    const side=ankle.set(1,0,0).applyQuaternion(q);
    const dx=side.x, dz=side.z;
    const a=deviceGroundY.call(world,p.x-.1*dx,p.z-.1*dz), b=deviceGroundY.call(world,p.x+.1*dx,p.z+.1*dz);
    const c=deviceGroundY.call(world,p.x+.1*dz,p.z-.1*dx), d=deviceGroundY.call(world,p.x-.1*dz,p.z+.1*dx);
    const y=deviceGroundY.call(world,p.x,p.z);
    if (Math.max(a,b,c,d,y)-Math.min(a,b,c,d,y)>.14) return;
    const xSlope=(b-a)/.2, zSlope=(d-c)/.2, surface=y+.011;
    for (let i=-.049;i<=.049;i+=.098) {
      this._stamp(p.x+i*dx,surface+i*xSlope,p.z+i*dz,dx,dz,.20,.173,.69*strength,xSlope,zSlope);
    }
    this._stamp(p.x,surface,p.z,dx,dz,.46,.39,.48*strength,xSlope,zSlope);
  }

  // A few narrow ellipses grounded separately. A spring can be in
  // loose soil while the pan is on the kerb. Let the end rise away
  // from a lower step rather than sticking a mark to an upper deck.
  _trap(world, p, turn, weight, carrier) {
    if (!weight) return;
    const dx=Math.cos(turn), dz=-Math.sin(turn);
    const y=deviceGroundY.call(world,p.x,p.z);
    const gap=p.y-y;
    if (gap<-.035 || gap>.42) return;
    const k=weight*(1-THREE.MathUtils.smoothstep(gap,.008,.156));
    if (k) {
      const a=deviceGroundY.call(world,p.x-.328*dx,p.z-.328*dz);
      const b=deviceGroundY.call(world,p.x+.328*dx,p.z+.328*dz);
      const c=deviceGroundY.call(world,p.x+.13*dz,p.z-.13*dx);
      const d=deviceGroundY.call(world,p.x-.13*dz,p.z+.13*dx);
      if (Math.abs(a+b-2*y)<.04 && Math.abs(a-b)<.086 && Math.abs(c-d)<.042) {
        this._stamp(p.x,y+.005,p.z,dx,dz,.56,.46,.42*k,(b-a)/.656,(d-c)/.26);
        this._stamp(p.x,y+.005,p.z,dx,dz,.6,.112,.75*k,(b-a)/.656,(d-c)/.26);
      }
      for (let i=-1; i<=1; i+=2) {
        const h=i===-1?a:b;
        if (Math.abs(h-y)>.036) continue;
        this._stamp(p.x+.328*dx*i,h+.005,p.z+.328*dz*i,dx,dz,.44,.116,.74*k,(h-y)*i/.328);
      }
    }
    // The loose toggle lands well before the pan. Use its actual
    // shaft, including the cant on a slope and the roll of the chain.
    const shaft=carrier?.userData.weight?.matrixWorld.elements;
    if (!shaft) return;
    const x=shaft[12], z=shaft[14], ground=deviceGroundY.call(world,x,z);
    const rise=shaft[13]-ground, width=Math.hypot(shaft[4],shaft[6]);
    if (width>.7 && rise>=-.01 && rise<.085) {
      const contact=weight*(1-THREE.MathUtils.smoothstep(rise,.022,.085));
      this._stamp(x,ground+.004,z,shaft[4]/width,shaft[6]/width,.201,.062,.82*contact,
        THREE.MathUtils.clamp(shaft[5]/width,-.08,.08));
    }
  }

  // Called after both rigs have settled. Track the visible hand load
  // across the slide, rather than marking the future click position.
  carryTrap(world, carrier, k) {
    const n = this.count;
    this._appendTrap(world, carrier, k);
    if (this.count !== n) this._upload();
  }

  _appendTrap(world, carrier, k) {
    const body=carrier?.userData.frame;
    if (!body || !carrier.visible || !k || this.count===capacity) return;
    const a=body.matrixWorld.elements;
    this._trap(world,toe.setFromMatrixPosition(body.matrixWorld),Math.atan2(-a[2],a[0]),k,carrier);
  }

  _upload() {
    this.geometry.attributes.opacity.needsUpdate = true;
    this.instanceMatrix.needsUpdate = true;
  }

  update(world, followed, blend = 1, gesture = null) {
    this.count = 0;
    if (!world) return;
    // The eye hides the operator's legs while bending over the charge.
    // Withdraw the isolated sole marks too. Keep the broad body shade,
    // nearby actors and the parcel on their own contact clocks.
    const heels = blend * (1 - THREE.MathUtils.smoothstep(gesture?.bend || 0, 0, .12));
    const focus = followed?.object3d?.position;
    for (const unit of world.commandos) {
      let close = unit === followed ? heels : 0;
      if (focus && unit !== followed && (unit.downed || !unit.alive) && unit.object3d)
        close = blend * (1 - THREE.MathUtils.smoothstep(unit.object3d.position.distanceToSquared(focus), 25, 49));
      this._unit(world, unit, close);
    }
    if (focus) {
      for (const b of world.interactables ?? []) {
        const radio=b.interactKind==='decoy' && b.alive && !b.removed;
        const trap=b.interactKind==='trap' && !b.removed;
        if ((!trap && !radio && (b.interactKind!=='bomb' || !b.placed)) || !b.object3d?.visible) continue;
        const { position, quaternion } = b.object3d;
        const d=position.distanceToSquared(focus);
        if (d>=36) continue;
        const k=blend*(1-THREE.MathUtils.smoothstep(d,16,36));
        if (trap) this._appendTrap(world,b.object3d,k);
        else if (radio) this._radio(world,position,quaternion,k);
        else this._parcel(position,quaternion,k);
      }
      if (gesture?.item && gesture.item!=='trap' && gesture.carrying && gesture.touch > .89) {
        const { position, quaternion } = gesture.pose;
        const k=THREE.MathUtils.smoothstep(gesture.touch,.89,.99);
        if (gesture.item==='decoy') {
          const land=THREE.MathUtils.smoothstep(gesture.open,.52,.915);
          this._radio(world,position,quaternion,blend*k*(.18+.82*land));
        } else this._parcel(position,quaternion,blend*k*(.23+.77*gesture.open));
      }
      for (const unit of world.enemies) {
        const d = unit.object3d?.position.distanceToSquared(focus);
        if (d < 18 * 18) this._unit(world, unit,
          blend * (1 - THREE.MathUtils.smoothstep(d, 5 * 5, 7 * 7)),
          blend * (1 - THREE.MathUtils.smoothstep(d, 14 * 14, 18 * 18)));
      }
      for (const v of world.vehicles) {
        const pos = v.object3d?.position;
        if (v.vehicleKind !== 'land' || !pos || !v.object3d.visible || v.hidden ||
            pos.distanceToSquared(focus) >= 24 * 24 || waterColumn(world, pos.x, pos.z)) continue;
        const [length, width] = v.def.size;
        this._stamp(pos.x, pos.y + .025, pos.z, Math.cos(v.heading), Math.sin(v.heading),
          length * 1.25, width * 1.45, .72 * blend * (1 - THREE.MathUtils.smoothstep(pos.distanceToSquared(focus), 400, 576)));
        this._wheels(world, v, blend * (1 - THREE.MathUtils.smoothstep(pos.distanceToSquared(focus), 144, 256)));
      }
    }
    const parked = wreckShadows(world);
    if (parked) for (const stamp of parked) this._stamp(...stamp);
    if (this.count) this._upload();
  }
}
