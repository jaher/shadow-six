// The third-person IK pass owns the wire, hand targets and clock. Read
// those same targets even when the commander's body is hidden at the eye.
import { MathUtils, Vector3, Quaternion, Matrix4 } from 'three';
import { B } from '../world/grid.js';
import { CONFIG } from '../config.js';
import { snipPoints } from '../art/wire-cut.js';

const { snips } = CONFIG.abilities.cutHole;
const stations = snipPoints(snips.length);
const { clamp, lerp, smoothstep: ease } = MathUtils;
const lastCut = new WeakMap();
const shockReturn = .38;

// A live wire pulls the hand back in .2 s. Let the operator straighten
// more gradually, including the first moments after the IK overlay ends.
export function settlingWire(arm) {
  const u = arm.unit, c = u.cutWire;
  if (c?.phase!=='shock' || !u.alive || u.downed || u.vehicle ||
      (u.currentActionId && u.currentActionId!=='cutters')) return false;
  const age = u.world.time - c.t0;
  const last = lastCut.get(arm);
  return age>=0 && age<shockReturn && last?.u===u && last.x===c.x && last.z===c.z &&
    last.at>=c.t0-.2 && last.at<=c.t0+1e-8;
}

// The order's opening is snapped to grid cells. On E04 that puts the
// bite 15 cm behind the weave and the last two cuts above the mesh.
// Resolve the visible plane once per action. Leave the body IK, hole,
// collision and clock alone. Other fence recipes retain the IK targets.
const fitted = new WeakMap();
function wireFrame(u) {
  const W = u._cutVis.W, c = u.cutWire;
  const panels = u.world.game?.mapHandle?.wire?.parts?.panels;
  if (!panels?.length) return W;
  if (fitted.has(c)) return fitted.get(c);
  let best = .35, frame = W;
  for (const p of panels) {
    if (!p.cuttable || p.top<1.5) continue;
    const dx=p.b[0]-p.a[0], dz=p.b[1]-p.a[1], len=Math.hypot(dx,dz);
    if (len<.7) continue;
    const tx=dx/len, tz=dz/len, side=W.nx*tz-W.nz*tx;
    if (Math.abs(side)<.9) continue;
    const d=(W.x-p.a[0])*tx + (W.z-p.a[1])*tz;
    if (d<.35 || d>len-.35) continue; // clear both uprights
    const x=p.a[0]+d*tx, z=p.a[1]+d*tz, distance=Math.hypot(x-W.x,z-W.z);
    if (distance>=best) continue;
    best = distance;
    const slope=(p.gb-p.ga)/len, left=Math.sign(side);
    const points = stations.map(({u,y})=>{
      // panelGeometry and weave in wire-obstacles.js. Either diagonal
      // crosses this vertical at 55 mm intervals. Seat on the nearer one.
      const s=(p.da??0)+d+left*u, h=Math.min(y,p.top-.03)-p.bottom;
      const a=.055*Math.round((h+s)/.055)-(h+s);
      const b=.055*Math.round((h-s)/.055)-(h-s);
      return {u,y:p.bottom+h+(Math.abs(a)<Math.abs(b)?a:b)+slope*left*u};
    });
    frame = {x,z,tx,tz,nx:tz*left,nz:-tx*left,gy:p.ga+d*slope,points};
  }
  fitted.set(c,frame);
  return frame;
}

function active(arm) {
  const u = arm?.unit, v = u?._cutVis;
  if (!arm?.eye || !u?.alive || u.downed || u.captured || u.vehicle || u.buried ||
      u._climb || u._ladder || u.carrying || u.pendingTransport ||
      !v?.hooked || !v.pose || !v.W || !u.cutWire ||
      (u.currentActionId && u.currentActionId !== 'cutters')) return null;
  return v;
}

// Shoulder calls this before the ordinary clearance sweep. Track the
// vertical run of the cut rather than darting after every strand. Looking
// away releases the pitch assist, without changing either orbit input.
export function cutView(arm, lens, root, pitch, room) {
  const u = arm.unit, c = u.cutWire, v = active(arm);
  const shock = settlingWire(arm);
  if (!v && !shock) return pitch;
  let last = lastCut.get(arm);
  const W = shock ? last.frame : wireFrame(u);
  const align = W.nx * Math.sin(arm.yaw) + W.nz * Math.cos(arm.yaw);
  const age = u.world.time - c.t0;
  let t = age;
  if (c.phase==='cut') {
    if (last?.cut!==c) {
      last = {u,cut:c,x:c.x,z:c.z,frame:W};
      lastCut.set(arm,last);
    }
    last.t=t;
    last.at=u.world.time;
    last.weight=v.pose.w;
  } else if (c.phase==='done') t=c.dur;
  else t=last?.u===u ? last.t : 0;
  const weight = shock ? last.weight*(1-ease(age,0,shockReturn)) : v.pose.w;
  const k = ease(arm.eye,.65,1) * Math.min(weight,ease(t,.1,.62)) * ease(align,.20,.89);
  if (!k) return pitch;
  const rise = ease(t,1.02,1.50);
  const standOff = lerp(.57,.65,rise);
  const dx = W.x + standOff*W.nx - root.x, dz = W.z + standOff*W.nz - root.z;
  const limit = Math.min(1,room / Math.max(.001,Math.hypot(dx,dz)));
  lens.x = lerp(lens.x,root.x+limit*dx,k);
  lens.z = lerp(lens.z,root.z+limit*dz,k);
  lens.y = lerp(lens.y,root.y+lerp(.98,1.50,rise),k);
  // Ease the look up through the rise. Let the arm lead on the two
  // high cuts, then bring the view back as the wire parts.
  const below = .605 - .43*ease(t,.48,1.04) - .052*ease(t,1.05,1.48)
    - .42*ease(t,1.43,1.93) + .41*ease(t,2.14,2.83);
  const reach = Math.max(.35,Math.hypot(lens.x-W.x,lens.z-W.z));
  return lerp(pitch, Math.atan2(below+root.y-W.gy,reach), k);
}

// The packed tool has one steel mesh, including both branches and the
// centre cheek. Prepare a single displacement field for the open grip.
// Keep the existing vertex attributes and draws, no skinned mesh, no
// shader variant. In the bake the grip is in mm and the tool in metres.
function stroke(mesh, fingers) {
  const p = mesh.geometry.attributes.position;
  const base = p.array.slice(), shift = new Float32Array(base.length);
  for (let i=0; i<base.length; i+=3) {
    const x=base[i], z=base[i+2];
    if (fingers) {
      const bend = (2*ease(x,-17,17)-1)*(1-ease(Math.abs(x),31,63))*(1-ease(-z,140,178));
      shift[i] = bend*(100-z)*.031;
      continue;
    }
    // +100 mm hinge. The fixed cheek ends at 118 mm, the first
    // fully exposed jaw ring at 125 mm. Keep all pins on their grips.
    const angle = Math.sign(x)*(z>.1249 ? .054 : z<.087 ? -.031 : 0);
    if (!angle) continue;
    const ca = Math.cos(angle)-1, sa = Math.sin(angle);
    shift[i] = ca*x + sa*(z-.10);
    shift[i+2] = ca*(z-.10) - sa*x;
  }
  return { p, base, shift };
}

function setStroke({p,base,shift}, open) {
  if (!open) p.array.set(base);
  else for (let i=0; i<base.length; i++) p.array[i] = base[i]+open*shift[i];
  p.needsUpdate = true;
}

// Axis of the closing edges relative to the gripping hand. Keep the
// wrist below the nip and the heel of the forearm outside the pane.
const overhand = new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(
  new Vector3(.13,.2,-.55),new Vector3(),new Vector3(0,1,0)));
const belowPane = new Vector3(0,-1,.56).normalize();
// From nip to centre of the last cuff ring (metres, eye-wire_cutters.glb).
const sleeve = new Vector3(-.226,.091,-.639);
const length = sleeve.length();
sleeve.normalize().applyQuaternion(overhand.clone().invert());

export class EyeShears {
  constructor() {
    this.normal = new Vector3();
    this.point = new Vector3();
    this.local = new Vector3();
    this.arm = null;
    this.axis = new Vector3();
    this.ready = new Vector3();
    this.inverse = new Quaternion();
    this.angle = new Quaternion();
  }

  sample(arm, _dt) {
    const v = active(arm);
    if (!v) { this.arm = null; return null; }
    const { pose } = v, r = pose.R;
    const c = arm.unit.cutWire;
    const t = arm.unit.world.time - c.t0;
    if (c.phase!=='cut') {
      // On abort the third-person clip drops to the bottom strand.
      // Retract from the last visible cut instead of snapping there.
      if (this.arm!==arm || this.site!==c) {
        const own = this.arm===arm && this.site?.phase==='cut';
        this.from = own ? this.touch : 0;
        this.aperture = own ? this.open : 0;
      }
      this.touch = this.from*pose.w;
      this.open = lerp(this.aperture,1,ease(t,.01,.11))*pose.w;
      this.pull = c.phase==='shock' ? ease(t,0,.07)*pose.w : 0;
    } else {
      this.reach(wireFrame(arm.unit),r,t,pose);
    }
    this.arm = arm;
    this.site = c;
    return 'wire_cutters';
  }

  reach(W,r,t,pose) {
    // The IK target is 15 mm in front of the wire at each snip.
    // Seat the hollow behind the moving tips on the wire itself.
    const path=W.points??stations;
    let u=r.u, y=W.points?.[0].y??r.y, out=Math.max(0,r.out-.015);
    if (W.points) out*=.22; // crouching leaves only a few cm of free reach
    if (t>snips[0]) {
      // The full-body IK settles .12 s early and holds .06 s after each
      // bite. Through the eye this puts the whole crossing in just three
      // or four frames. Take the same arc over the free time on each side
      // of the squeeze. Leave the exact snip and its position unchanged.
      let i=1;
      while (i<snips.length-1 && t>snips[i]) i++;
      const a=path[i-1], b=path[i];
      const k=ease(t,snips[i-1]+.022,snips[i]-.022);
      const left = W.nx*W.tz-W.nz*W.tx>=0 ? 1 : -1;
      u=left*lerp(a.u,b.u,k);
      y=lerp(a.y,b.y,k);
      out=.05*Math.sin(Math.PI*k);
    }
    this.point.set(W.x+W.tx*u+W.nx*out,W.gy+y,W.z+W.tz*u+W.nz*out);
    this.touch = ease(t,.12,.55)*(1-ease(t,2.17,2.59));
    this.open = (1-ease(pose.squeeze,.03,.76))*pose.w;
    this.pull = 0;
  }

  nearby(u,camera) {
    const w=u.world, wire=w?.game?.mapHandle?.wire, panels=wire?.parts?.panels;
    if (!panels?.length) return null;
    const {x,z}=camera.position, g=w.grid;
    if (this.panels===panels && g?.version===this.version &&
        Math.abs(x-this.x)<.15 && Math.abs(z-this.z)<.15) return this.panel;
    this.panels=panels;
    this.x=x;
    this.z=z;
    this.version=g?.version;
    this.panel=null;
    // The held pose can persist over a long walk. Only inspect the
    // actual panels when one of the adjacent grid cells is a fence.
    if (g?.blockAt && g.cell>0) {
      const cell=g.cell, r=Math.ceil(1/cell);
      let near=false;
      for (let i=-r;i<=r && !near;i++) for (let j=-r;j<=r;j++) {
        if (g.blockAt(x+i*cell,z+j*cell)===B.FENCE) { near=true; break; }
      }
      if (!near) return null;
    }
    let best=1;
    for (const p of panels) {
      if (!p.cuttable || camera.position.y>Math.max(p.ga,p.gb)+p.top+.4) continue;
      const dx=p.b[0]-p.a[0], dz=p.b[1]-p.a[1], len=Math.hypot(dx,dz);
      if (len<.01) continue;
      const tx=dx/len, tz=dz/len;
      const d=(x-p.a[0])*tx+(z-p.a[1])*tz;
      if (d<-.16 || d>len+.16) continue;
      const side=(x-p.a[0])*tz-(z-p.a[1])*tx;
      if (Math.abs(side)>=best) continue;
      if (wire.holes?.get(p.runKey)?.some(h=>Math.abs(h.d-p.da-d)<.48)) continue;
      best=Math.abs(side);
      this.panel={x:p.a[0],z:p.a[1],nx:tz*Math.sign(side),nz:-tx*Math.sign(side)};
    }
    return this.panel;
  }

  // Before a bite the low carry can extend past a fence that stops a
  // crawling lens just 22 cm away. Tuck the tool back towards the chest
  // while keeping the jaws steady on screen. Once extended, the nip
  // itself owns contact.
  tuck(eye,camera,W) {
    const {x,z}=camera.position;
    const d=(x-W.x)*W.nx+(z-W.z)*W.nz;
    if (d>=.78 || d<=0) return;
    const n=this.normal.set(W.nx,0,W.nz).transformDirection(camera.matrixWorldInverse);
    const p=this.ready.set(0,0,.162).sub(eye.position)
      .applyQuaternion(this.inverse.copy(eye.quaternion).invert());
    const projected=-p.dot(n);
    if (projected<=Math.max(.01,d-.045)) return;
    const fraction=clamp((d-.045)/projected,.22,1);
    p.multiplyScalar(fraction);
    const k=1-fraction;
    // Turn the grips along the fence. On a rightward look, fold less
    // so the elbow stays on the near side when the wrist comes back.
    p.x-=.118*k*k;
    p.y+=.059*k*k;
    p.addScaledVector(n,Math.max(0,.036-d-p.dot(n)));
    eye.rotateY(-clamp(.98+1.59*n.x,-.88,1.4)*k);
    eye.rotateX(-.16*k);
    eye.position.copy(p).applyQuaternion(eye.quaternion).negate();
    eye.position.z+=.162;
  }

  seat(arm,part,eye,camera) {
    if (!this.arm || this.arm!==arm) {
      if (arm?.held==='wire_cutters' && arm.unit) {
        const panel=this.nearby(arm.unit,camera);
        if (panel) this.tuck(eye,camera,panel);
      }
      return;
    }
    if (this.mesh !== part.weapon) {
      this.metal = stroke(part.weapon,false);
      this.grip = stroke(part.gloves,true);
      this.mesh = part.weapon;
    }
    setStroke(this.metal,this.open);
    setStroke(this.grip,this.open);
    this.bound = part;
    const p = this.local.copy(this.point).applyMatrix4(camera.matrixWorldInverse);
    const depth = -p.z;
    const side = Math.abs(p.x)/Math.max(depth,.01);
    const W = wireFrame(arm.unit);
    const facing = W.nx*Math.sin(arm.yaw) + W.nz*Math.cos(arm.yaw);
    // Let the elbow come back before an oblique view can expose the cuff.
    const contact = this.touch * ease(arm.raise,.44,.94) * ease(facing,.66,.91) *
      (1-ease(side,.98,1.6)) * ease(depth,.16,.38) * (1-ease(p.length(),1.04,1.37));
    if (contact<1 && W.points && this.site.phase!=='done') this.tuck(eye,camera,W);
    if (contact) {
      // Keep the actual depth through the bite. The elbow trails the
      // wrist to the right instead of diving through the lens on the
      // cross-body cut. Rotate about the nip throughout the blend.
      this.ready.set(0,0,.162).sub(eye.position)
        .applyQuaternion(this.inverse.copy(eye.quaternion).invert());
      // Keep the wrist at a reachable depth in cramped or oblique views.
      p.multiplyScalar(clamp(depth,.50,.92)/depth);
      // Delay the vertical reach until the hand can follow the bite
      // without disappearing under the lower rim.
      if (this.touch<1) p.y=Math.max(p.y,-.067-.264*ease(this.touch,.78,1));
      if (W.points && contact<1) {
        const {x,z}=camera.position, d=(x-W.x)*W.nx+(z-W.z)*W.nz;
        const n=this.normal.set(W.nx,0,W.nz).transformDirection(camera.matrixWorldInverse);
        p.addScaledVector(n,Math.max(0,.044*(1-contact)-d-p.dot(n)));
      }
      this.axis.set(.245-.85*p.x,-clamp(.225+1.4*p.y-.34*Math.min(0,p.x),.065,.65),.48).normalize();
      // Keep the whole open end below the lower frustum plane. Tilt the
      // elbow just enough to clear the rim without shifting the bite.
      const lower = clamp((.102-p.dot(belowPane))/length,0,.995);
      const along = this.axis.dot(belowPane);
      if (along<lower) {
        this.axis.addScaledVector(belowPane,-along).setLength(Math.sqrt(1-lower*lower))
          .addScaledVector(belowPane,lower);
      }
      this.angle.setFromUnitVectors(this.axis,sleeve).premultiply(overhand);
      eye.quaternion.slerp(this.angle,contact);
      p.lerp(this.ready,1-contact).applyQuaternion(eye.quaternion).negate();
      p.z += .162;
      eye.position.copy(p);
    }
    // Keep the shocked hand in view as the camera also recoils.
    if (this.pull) eye.rotateX(.105*this.pull);
  }

  restore(part) {
    if (!part || this.bound!==part) return;
    setStroke(this.metal,0);
    setStroke(this.grip,0);
    this.bound = null;
  }
}
