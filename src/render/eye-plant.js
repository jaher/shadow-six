// A charge has exactly one owner. Sample the task before the camera sweep,
// then match the visible parcel to the transform the simulation hands over.
// Nothing in this module advances, cancels or creates an order.
import { MathUtils, Quaternion, Vector3 } from 'three';
import { chargeProp } from '../art/unit-anim-map.js';
import { placementPose, placementEye } from './eye-placement.js';

const { smoothstep: ease, lerp, clamp } = MathUtils;
const up = new Vector3(0,1,0);
const centre = new Vector3(0,-.01,.05);
const turn = new Quaternion().setFromAxisAngle(up,Math.PI);
const right = new Vector3(1,0,0), work = new Vector3();
const ray = new Vector3(), end = new Vector3(), inverse = new Quaternion();
const spot = () => ({ position: new Vector3(), quaternion: new Quaternion() });

// An early cancel next to an older charge is not a handoff. Key the
// synchronous event to the actual timed task, not to a map coordinate.
const releases = new WeakMap();
export function recordPlant({unit,bomb}) {
  if (unit?.currentAction && bomb) releases.set(unit.currentAction,{bomb,at:unit.world.time});
}

export class PlantGesture {
  constructor() {
    this.pose = spot();
    this.contact = spot();
    this.goal = new Vector3();
    this.clear();
  }
  clear() {
    this.task = this.bomb = this.item = null;
    this.pick = this.passed = false;
    this.bend = this.touch = this.open = this.away = 0;
    this.low = this.workPitch = 0;
    this.done = this.stowing = false;
  }

  sample(arm) {
    const u = arm.unit;
    if (!u || !arm.eye || !u.alive || u.downed || u.captured || u.vehicle || u.carrying || u.pendingTransport ||
        u._climb || u._ladder || u.buried || u.model?.overlay) {
      this.clear();
      return;
    }
    const task = u.currentAction, id = u.currentActionId;
    const now = arm.poseTime ?? u.world?.time ?? 0;
    if (task && task !== this.task && this.item) this.clear();
    const item = task && chargeProp(id, u.currentActionTarget);
    // In a bunker, the route, kneel and retreat are one long task. Use
    // only its hand interval, even if the save resumed halfway through.
    const local = item ? task.t - (task.handStart ?? 0) : -1;
    const duration = task?.handDuration ?? task?.dur;
    if (item && local >= 0 && local < duration - 1e-9 &&
        placementPose(this.pose,u,id,u.currentActionTarget)) {
      if (this.task !== task) {
        this.clear();
        const pick = id === 'takeCharge';
        const bomb = pick ? u.currentActionTarget : null;
        // Either short end can lead. Bias the ambiguous broadside case
        // towards the same end on the way back, even with a small orbit.
        const arc = Math.PI - (pick ? bomb.heading : u.heading) - arm.yaw;
        const side = Math.cos(arc);
        this.flip = pick && bomb === this.previous && Math.abs(side) < .22
          ? this.previousFlip : side < -.035;
        const angle = arc + (this.flip ? Math.PI : 0);
        this.angle = Math.atan2(Math.sin(angle),Math.cos(angle));
        this.item = item;
        this.pick = pick;
        this.task = task;
        this.bomb = bomb;
      }
      const lag = Math.max(0,(u.world?.time ?? now) - now);
      this.poseAt(clamp((local-lag)/duration,0,1),0);
    } else if (this.item) {
      if (!this.done) {
        this.done = true;
        this.returned = now;
        this.lastBend = this.bend;
        this.lastTouch = this.touch;
        this.lastOpen = this.open;
        this.lastAway = this.away;
        if (!this.pick) {
          const event = releases.get(this.task);
          if (event) {
            this.bomb = this.previous = event.bomb;
            this.previousFlip = this.flip;
            this.returned = event.at;
          }
        }
        this.passed = this.pick ? !!this.bomb?.taken : !!this.bomb;
      }
      const elapsed = Math.max(0, now-this.returned);
      const release = this.passed && !this.pick;
      const span = release ? .67 : .32;
      // Finish lowering before clearing the end selection. Otherwise
      // a broadside pickup can flip the dial 180° on its last frame.
      this.stowing = elapsed >= span;
      if (this.stowing && arm.held !== this.item) return this.clear();
      if (release) {
        this.poseAt(1,elapsed);
      } else if (this.pick && this.passed && this.task.t >= (this.task.handStart ?? 0) + (this.task.handDuration ?? this.task.dur) - 1e-9) {
        this.poseAt(1+elapsed/(this.task.handDuration ?? this.task.dur),0);
      } else {
        const k = 1-ease(elapsed,0,span);
        this.bend = this.lastBend*k;
        this.touch = this.lastTouch*k;
        this.open = lerp(this.pick && !this.passed ? 1 : 0,this.lastOpen,k);
        this.away = lerp(this.pick && !this.passed ? 1 : 0,this.lastAway,k);
      }
    }
  }
  poseAt(s, elapsed) {
    if (this.pick) {
      this.bend = ease(s,0,.48)*(1-ease(s,.62,1.18));
      this.touch = ease(s,.04,.42)*(1-ease(s,.67,1.18));
      this.open = 1-ease(s,.5,.685);
      this.away = 1-ease(s,.205,.486);
    } else {
      this.bend = ease(s,.055,.85)*(1-ease(elapsed,.08,.67));
      this.touch = ease(s,.30,.87);
      this.open = ease(s,.715,.98);
      this.away = ease(elapsed,0,.287);
    }
  }
  get carrying() {
    return this.pick ? !!this.bomb?.taken : !(this.done && this.passed);
  }
  get visible() {
    return this.item && !this.stowing && !(this.done && this.passed && !this.pick && this.away===1);
  }

  // Keep the original orbit. Step back from the mark at high incidence
  // instead of whipping the view 180° when the order is behind the player.
  lower(lens, arm, root, pitch, low, reach) {
    const k = this.bend * ease(arm.eye,.58,1);
    const p = this.pose.position;
    this.yaw = arm.yaw + this.angle*.58*k;
    const sx = Math.sin(this.yaw), sz = Math.cos(this.yaw);
    const a = lerp(.204,.244,low);
    const x = p.x + sx*a - root.x, z = p.z + sz*a - root.z;
    const d = Math.max(.001,Math.hypot(x,z));
    const scale = Math.min(1,reach/d);
    const y = (root.y ?? 0) + lerp(.602,.46,low);
    this.low = low;
    this.goal.set(root.x+x*scale,y,root.z+z*scale);
    lens.lerp(this.goal,k);
    this.workPitch = Math.atan2(y-p.y-.122, a);
    return lerp(pitch, this.workPitch, k);
  }
  seat(eye, camera, part) {
    const c = placementEye(this.contact,camera,this.pose);
    const k = this.touch;
    if (this.flip) {
      c.position.sub(centre).applyQuaternion(turn).add(centre);
      c.quaternion.premultiply(turn);
      part.weapon.quaternion.copy(turn);
      part.weapon.position.z=.1;
    }
    // A camera lerp swings straight through the package. Blend the ray
    // to the palm separately from the turn of the wrists around it.
    ray.subVectors(centre,eye.position).applyQuaternion(inverse.copy(eye.quaternion).invert());
    end.subVectors(centre,c.position).applyQuaternion(inverse.copy(c.quaternion).invert());
    // The eye may still be on the opposite side of the mark.
    // Approach with the wrist angle and reach of the lowered pose.
    // Restore the measured endpoint before the fingers release.
    const path = 1-k*k*k*k;
    if (path) {
      const pitch = Math.asin(clamp(camera.matrixWorld.elements[9],-1,1));
      c.quaternion.multiply(inverse.setFromAxisAngle(right,path*(pitch-this.workPitch)));
      end.lerp(work.set(0,-.073,lerp(-.48,-.415,this.low)),path);
    }
    ray.lerp(end,k);
    ray.y += .18*k*(1-k);
    eye.quaternion.slerp(c.quaternion,k);
    eye.position.copy(centre).sub(ray.applyQuaternion(eye.quaternion));
    // Descend only while the palms are braced on the short ends.
    // The reverse stroke closes the hands before the weight comes up.
    eye.position.y -= .080*ease(k,.05,.77)*(1-ease(this.open,.61,.915));
    part.palms.set(ease(k,.05,.74),this.open,this.away);
    part.weapon.visible = this.carrying;
  }
}

export function parcelGrasp(part) {
  const mat=part.gloves.material, shade=mat.onBeforeCompile;
  const controls = part.palms = new Vector3();
  mat.customProgramCacheKey = ()=>'carry-palm-release';
  mat.onBeforeCompile = function(shader,renderer) {
    shade.call(this,shader,renderer);
    shader.uniforms.settle = { value:controls };
    shader.vertexShader = 'uniform vec3 settle;\n'+shader.vertexShader
      // Baked palm occlusion includes the parcel. Return diffuse sky
      // gradually as the fingers slide free. Keep the folds under the cuff.
      .replace('openSky=faceDir.w;',`
        float sky = cloth.w < .08 ? .86*smoothstep(.15,.79,settle.y) : 0.;
        openSky=mix(faceDir.w, .76+.24*faceDir.w,sky);
      `)
      .replace('#include <defaultnormal_vertex>',`
        float side = sign(position.x);
        float loose = settle.y + side*.08*settle.y*(1.-settle.y)*(1.-smoothstep(.25,.48,settle.y));
        float pull = settle.z - side*.52*settle.z*(1.-settle.z);
        vec3 base = vec3(116.*side,-40.,-93.);
        float arm = dot(position-base,vec3(.39*side,-.37,-.84));
        float elbow = smoothstep(-28.,45.,arm);
        float land = smoothstep(.61,.915,settle.y);
        float freeHand = smoothstep(.915,1.,settle.y);
        float turn = .725*land + .275*freeHand;
        float leave = smoothstep(.0,.6,pull);
        float roll = side*(.73+1.01*leave)*turn*(1.-.9*smoothstep(-14.,158.,arm));
        float palm = smoothstep(-49.,-21.,position.z);
        // Keep the thumb pad together, bending through its web. The
        // palm faces the viewer while the weight passes to the ground.
        float thumb = (1.-smoothstep(-41.,-20.,position.z))*smoothstep(-18.,16.,position.y);
        float cup = .30*turn*thumb;
        float load = .35*turn + .47*leave;
        float curl = -.67*load*smoothstep(0.,89.,position.z);
        mat2 brace = mat2(cos(cup),sin(cup),-sin(cup),cos(cup));
        mat2 release = mat2(cos(curl),sin(curl),-sin(curl),cos(curl));
        float pitch = (1.03*settle.x-.22*pull)*elbow;
        mat2 hinge = mat2(cos(pitch),sin(pitch),-sin(pitch),cos(pitch));
        mat2 twist = mat2(cos(roll),sin(roll),-sin(roll),cos(roll));
        objectNormal.yz = release*brace*objectNormal.yz;
        objectNormal.xy = twist*objectNormal.xy;
        objectNormal.yz = hinge*objectNormal.yz;
        #include <defaultnormal_vertex>`)
      .replace('#include <begin_vertex>',`
        #include <begin_vertex>
        vec2 c = vec2(-26.,-61.);
        transformed.yz = brace*(transformed.yz-c)+c;
        vec2 knuckle = vec2(-19.,16.);
        transformed.yz = release*(transformed.yz-knuckle)+knuckle;
        transformed.x += (transformed.x - side*111.)*palm*pull*.17;
        transformed -= base;
        transformed.xy = twist*transformed.xy;
        transformed.yz = hinge*transformed.yz;
        transformed += base;
        // Slide under the straps, rounding the padded lower corner.
        // The hand keeps light pressure on the side as the wrist turns.
        float slide = smoothstep(0.,.48,loose);
        float strap = .79*smoothstep(.01,.06,slide)*(1.-smoothstep(.445,.60,slide));
        float edge = 1.5707963*smoothstep(.46,.63,settle.y);
        float span = 82.*slide + 13.*sin(edge) + (11.9-4.2*land)*land;
        float rise = 14.*(1.-cos(edge)) - strap + 62.*land;
        transformed += vec3(side*(span + 6.3*freeHand + 22.*leave),
          rise + 28.*freeHand + 83.*pull,-23.*slide - 5.*freeHand - 446.*pull);
`);
  };
}

// With the head only 305 mm off the ground, the standing carry would
// sink through the floor during the draw and the return. Tuck the
// elbows and bring the whole parcel closer until the actual reach
// takes over. Match the idle and stowed pose on both sides of the task.
export function braceParcel(eye,part,arm) {
  const low=arm.prone || 0;
  if (!low) return;
  const task = arm.plant?.item === arm.held ? arm.plant : null;
  const reach = task?.touch || 0, look = arm.eyePitch || 0;
  const bend = task?.bend || 0, fold = arm.guard || 0;
  const tuck = low*(1-ease(reach,.225,.75));
  const hold = low*(1-bend)*(1-ease(reach,.75,1));
  const down = 1-arm.raise;
  // Bring the aerial in from the right. Bend the elbow just enough
  // to keep the back of the sleeve well outside the lens.
  const elbow = .65-.185*ease(look,.15,.55)*ease(down,.055,.26);
  part.palms.x = Math.max(part.palms.x, low*ease(elbow,.05,.74));
  const extend = ease(reach,.02,.24);
  const side = lerp(.055,.16,extend)*ease(look,.27,.80);
  ray.set(.333*down-side,.14+.27*down,.155).applyQuaternion(eye.quaternion);
  eye.position.addScaledVector(ray,-tuck);

  // Let the player look down past the parcel. At a steep angle
  // bring the package toward the chest as in the ordinary wall pose.
  const near = lerp(.078,.128,ease(reach,.02,.15))*ease(look,1,1.45);
  const draw = lerp(.056,.023,extend)*ease(look,.42,1.17);
  eye.rotateX(-Math.max(0,look-.12)*hold+near*(1-fold)*tuck);
  const reachBack = (task?.away || 0)*hold*ease(-look,.3,1.05);
  eye.translateY(-.042*fold*tuck-.15*reachBack);
  // Leave room for the cuff during the crouch. This term vanishes
  // when either stance settles and never changes the contact pose.
  const crouch = .345*(1-low)*ease(look,.5,1.3);
  eye.translateZ(-draw*hold-(.016*fold+crouch)*tuck);
  // At steep pitch slide the load back along the ground under the
  // gaze, keeping the aerial to one side. Do not sink the sleeves
  // by moving vertically through the view plane.
  const slide = hold*ease(look,.65,1.4)*(1-ease(down,.05,1))*(1-.34*fold);
  if (slide) {
    const pitch = lerp(look,task?.workPitch ?? look,bend);
    const travel = slide*lerp(.29,.245,extend);
    ray.set(-slide*lerp(.168,.212,extend)*ease(look,.7,1.32),travel*Math.sin(pitch),-travel*Math.cos(pitch));
    eye.position.add(ray.applyQuaternion(eye.quaternion));
  }
}
