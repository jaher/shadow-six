// A survivor borrows the death clip. Keep his slung stock on its
// leathers as he hits the ground and move it beside the roll before
// the weight comes down. Actual deaths keep the authored drop.
import { MathUtils, Matrix4, Vector3, BufferGeometry, BufferAttribute, Mesh, MeshStandardMaterial, DoubleSide, DynamicDrawUsage, Quaternion } from 'three';
import { clearSleeve } from './pack-ground.js';
import { packFrame } from './characters/pack-fit.js';
const { smoothstep, lerp } = MathUtils;
const v = new Vector3(), n = new Vector3(), at = new Vector3();
const out = new Vector3();
const hand = new Matrix4(), world = new Matrix4(), turn = new Matrix4();

export function restoreStock(model) {
  const c = model._kitCarry;
  if (!c?.active) return;
  c.weapon.position.copy(c.at);
  c.weapon.quaternion.copy(c.q);
  c.weapon.updateMatrixWorld(true);
  if (c.strap) c.strap.visible = false;
  if (c.revealed) c.weapon.visible = false;
  c.active = false;
}

// A single tangent misses the opposite end of the barrel on a crown
// or rut. Check a low point every 8 cm along the two sides of the stock.
const sections = new WeakMap();
const sample = new Float64Array(32), index = new Int32Array(32);

function support(pos,n) {
  const e = world.elements;
  const a = n.x*e[0] + n.y*e[1] + n.z*e[2];
  const b = n.x*e[4] + n.y*e[5] + n.z*e[6];
  const c = n.x*e[8] + n.y*e[9] + n.z*e[10];
  let slot = sections.get(pos);
  if (!slot) {
    slot = new Uint8Array(pos.count);
    for (let i=0; i<pos.count; i++) {
      slot[i] = 2*MathUtils.clamp(Math.floor((pos.getZ(i)+.4)/.08),0,15) + (pos.getY(i)>0 ? 1 : 0);
    }
    sections.set(pos,slot);
  }
  sample.fill(Infinity);
  for (let i=0; i<pos.count; i++) {
    const gap = a*pos.getX(i)+b*pos.getY(i)+c*pos.getZ(i);
    const j = slot[i];
    if (gap < sample[j]) { sample[j] = gap; index[j] = i; }
  }
}

function low(pos,n,ground) {
  support(pos,n);
  let best = Infinity;
  for (let i=0; i<sample.length; i++) if (sample[i] !== Infinity) {
    v.fromBufferAttribute(pos,index[i]).applyMatrix4(world);
    best = Math.min(best,v.y-ground(v.x,v.z));
  }
  return best;
}

// A camera switch can replace the stock between the pose and the draw.
// Clear both shapes once the close one exists. Never load it for this.
function stockLift(h,ground) {
  const w = h.weapon, p = h.portrait, main = w.geometry;
  const other = p?.held?.root===w ? p.held.base : p?.weapons?.get(w.name)?.geometry;
  let gap = low(main.attributes.position,n,ground);
  if (other && other!==main) gap = Math.min(gap,low(other.attributes.position,n,ground));
  return Math.max(0,.008-gap);
}

export function slungStock(h) {
  const w = h?.weapon;
  if (!w?.visible || !w.isMesh || h.aimW > .001 || w.parent !== h.bones?.spine_03) return false;
  return (h.info?.id === 'driver' && h.weaponName === 'thompson') ||
    (h.info?.id === 'sniper' && h.weaponName === 'no4_sniper');
}

export function recoverStock(model,ground) {
  const h = model.real.inner, id = h.info.id, weapon = h.weapon;
  const smg = id === 'driver' && h.weaponName === 'thompson';
  const retained = model._br?.stowed && model._br.clip === 'die';
  if (!ground || !weapon?.isMesh || (!retained && !weapon.visible) || weapon.parent !== h.bones.spine_03 ||
      (!smg && !(id === 'sniper' && h.weaponName === 'no4_sniper'))) return false;
  let c = model._kitCarry;
  if (!c || c.weapon !== weapon) {
    if (c) disposeStock(model);
    c = model._kitCarry = {weapon, frame:packFrame(h,id), at:new Vector3(), q:new Quaternion()};
  }
  const back = weapon.parent;
  back.updateWorldMatrix(true,false);
  world.multiplyMatrices(back.matrixWorld,c.frame);
  at.setFromMatrixPosition(world);
  const height = at.y-ground(at.x,at.z);
  // A falling shoulder crosses the last 50 cm in only a few frames.
  // Pay out the sling sooner on the way down. 'plant' fades to zero
  // before the standing clip starts, including at low render rates.
  const glide = retained ? model._br.plant : 0, releaseHeight = .55 + .43*glide;
  if (height >= releaseHeight && !retained) return false;
  c.active = true;
  c.at.copy(weapon.position);
  c.q.copy(weapon.quaternion);
  c.revealed = !weapon.visible;
  weapon.visible = true;
  if (height >= releaseHeight) return true;
  const {x,z} = at;
  n.set(ground(x-.18,z)-ground(x+.18,z),.36,ground(x,z-.18)-ground(x,z+.18)).normalize();
  const cross = out.setFromMatrixColumn(world,0).normalize().dot(n);
  const up = v.setFromMatrixColumn(world,1).normalize().dot(n);
  const front = v.setFromMatrixColumn(world,2).normalize().dot(n);
  const swing = 1-smoothstep(height,.32+.175*glide,releaseHeight);
  const rise = smoothstep(up,.02,.75), release = smoothstep(height,.27,.38);
  weapon.updateMatrix();
  hand.copy(c.frame).invert().multiply(weapon.matrix);
  at.setFromMatrixPosition(hand);
  // The drum and the long cheekpiece need different paths around the
  // side pocket. Keep the barrel almost level as he starts to sit.
  const side = lerp(smg ? .271 : .264-.059*rise,.255,glide);
  const draw = -.158+(smg ? 0 : .027*smoothstep(up,.027,.129))-(smg ? .078 : .125)*rise-.152*release;
  const depth = lerp(draw,-.218-.114*smoothstep(up,.08,.78),glide);
  const bank = smg ? 0 : smoothstep(model._pressedPack,.245,.413)*smoothstep(up,.14,.44)*(1-smoothstep(up,.56,.79))*(1-glide);
  const tip = smg ? .315 : .315-.125*smoothstep(height,.245,.274);
  at.x = lerp(at.x,side,swing);
  at.y += swing*(.084+rise*(smg ? .26 : .345)*(1-glide)+.06*bank);
  at.z = lerp(at.z,depth,swing)-.072*Math.sqrt(swing)*(1-swing);
  if (bank || glide) hand.premultiply(turn.makeRotationZ(.21*glide*swing-.15*bank));
  hand.premultiply(turn.makeRotationX(-(1-release)*Math.min(tip,Math.atan2(up,front)))).setPosition(at);
  const frontY = world.elements[9];
  world.multiply(hand);
  let lift = stockLift(h,ground);
  // Project the drum or sight bells and turret onto the transverse
  // axis of the pack. The lower pocket extends 127 mm. A shift
  // tangent to the slope keeps the butt down while clearing the roll.
  if (swing > .5 && front > -.14) {
    const e = hand.elements;
    const overhang = smg ?
      .032*Math.abs(e[0])+.134*e[4]-.155*e[8] :
      .024*Math.abs(e[0])+Math.max(-.118*e[4]+.12*e[8],-.13*e[4]-.13*e[8],-.118*e[4]-.27*e[8]);
    const gap = at.x+out.y*lift-overhang;
    // Once behind the roll the drum must be free to swing back in,
    // or it drags the muzzle across the bracing hand.
    const behind = at.z+frontY*lift+.236-.172*(model._pressedPack || 0);
    const sway = smg ? smoothstep(behind,-.018,.015) : 1;
    const shift = Math.max(0,.134-gap)*sway*smoothstep(swing,.5,.93)*smoothstep(front,-.14,.45);
    if (shift) {
      out.addScaledVector(n,-cross).multiplyScalar(shift/Math.max(.5,1-cross*cross));
      world.elements[12] += out.x;
      world.elements[13] += out.y;
      world.elements[14] += out.z;
      lift = stockLift(h,ground);
    }
  }
  world.elements[13] += lift;
  hand.copy(back.matrixWorld).invert().multiply(world).decompose(weapon.position,weapon.quaternion,v);
  weapon.updateMatrixWorld(true);
  if (model._br?.stowed) clearSleeve(model,c.frame,weapon,swing);
  connect(c,model._pressedPack,ground,swing,smg);
  return true;
}

// A rounded welt with a pressed line inboard of each burnished edge.
// Across, depth, and colour multiplier relative to the pack's leather.
const section = [
  [-1,-.42,.64],[-.97,-.86,.94],[-.88,-1,1.57],[-.77,-.86,.65],[-.67,-1,1.10],
  [ .67,-1,1.1],[ .77,-.86,.65],[ .88,-1,1.57],[ .97,-.86,.94],[1,-.42,.64],
  [1,.42,.64],[.97,.86,.94],[.88,1,1.57],[.77,.86,.65],[.67,1,1.10],
  [-.67,1,1.1],[-.77,.86,.65],[-.88,1,1.57],[-.97,.86,.94],[-1,.42,.64],
];
const cuts = [.078,.21,.38,.57,.73,.86,.953];
const rows = cuts.length+3, cols = section.length, belt = rows*cols;
// Tangent of the outline at each point. Each ring uses the same
// section. Reuse its normals in the local frame instead of accumulating
// all 720 face normals as either bend straightens.
const profile = section.map((_,i)=>{
  const a = section[(i+cols-1)%cols], b = section[(i+1)%cols];
  return { dx:a[0]-b[0], dy:b[1]-a[1], x:0, y:0 };
});
const line = Array.from({length:rows},()=>new Vector3());
const delta = new Vector3(), edge = new Vector3(), thick = new Vector3();

function webbing(back,frame) {
  const g = new BufferGeometry(), faces = [];
  const pos = new BufferAttribute(new Float32Array(6*belt),3).setUsage(DynamicDrawUsage);
  const colour = new BufferAttribute(new Float32Array(6*belt),3);
  for (let i=0; i<belt*2; i++) {
    const j = i%cols===cols-1 ? i-cols+1 : i+1;
    if (i%belt >= cols) faces.push(i-cols,j-cols,i,j-cols,j,i);
    const tint = section[i%cols][2];
    colour.setXYZ(i,tint,tint,tint);
  }
  g.setAttribute('position',pos);
  g.setAttribute('normal',new BufferAttribute(new Float32Array(6*belt),3).setUsage(DynamicDrawUsage));
  g.setAttribute('color',colour);
  g.setIndex(faces);
  const strap = new Mesh(g,new MeshStandardMaterial({color:0x654630,roughness:.66,vertexColors:true,side:DoubleSide}));
  strap.name = 'Stock stays';
  strap.userData.noXray = true;
  strap.receiveShadow = true;
  strap.frustumCulled = false;
  frame.decompose(strap.position,strap.quaternion,strap.scale);
  back.add(strap);
  return strap;
}

function connect(c,fold,ground,swing,smg) {
  const strap = c.strap ||= webbing(c.weapon.parent,c.frame);
  strap.visible = true;
  const {position:pos,normal} = strap.geometry.attributes;
  hand.copy(c.frame).invert().multiply(c.weapon.matrix);
  const rear = -.277+.221*fold;
  world.multiplyMatrices(c.weapon.parent.matrixWorld,c.frame);
  const e = world.elements;
  n.set(e[1],e[5],e[9]).normalize();
  // Narrow the fold against its pad as it seats.
  const width = .0105*lerp(.06,1,smoothstep(swing,0,.13));
  const depth = Math.min(width*.4,.002-.0015*fold);
  for (const p of profile) {
    const x = p.dy*depth, y = p.dx*width;
    const scale = 1/Math.sqrt(x*x+y*y);
    p.x = x*scale;
    p.y = y*scale;
  }
  let i = 0;
  for (const upper of [true,false]) {
    const y = upper ? .192 : -.002;
    line[0].set(-.096,y,-.241+.177*fold);
    line[1].set(-.096+.028*smoothstep(swing,0,.38),y,rear);
    const end = line[rows-1];
    // The grooved Thompson fore-end narrows at the rear stay. Seat it
    // inside the walnut on both the close and the tactical model.
    end.set(0,upper ? .021 : smg ? -.003 : -.017,upper ? .057 : -.076).applyMatrix4(hand);
    // Lead around the roll before bending towards the swivel.
    for (let k=0; k<cuts.length; k++) {
      const t = cuts[k], bow = 4*t*(1-t);
      const r = line[k+2].lerpVectors(line[1],end,t);
      r.y += (upper ? -.009 : .007)*bow;
      r.z = lerp(rear,end.z,end.z<rear ? t : smoothstep(t,.54,1))-.008*bow;
    }
    edge.set(0,1,0);
    for (let j=0; j<rows; j++) {
      delta.subVectors(line[Math.min(j+1,rows-1)],line[Math.max(j-1,0)]).normalize();
      edge.projectOnPlane(delta).normalize();
      thick.crossVectors(delta,edge);
      // Four corners bound the rounded section on the local slope.
      let gap = Infinity;
      if (j) for (let k=0; k<4; k++) {
        v.copy(line[j]).addScaledVector(edge,k&1 ? width : -width).addScaledVector(thick,k&2 ? depth : -depth);
        v.applyMatrix4(world);
        gap = Math.min(gap,v.y-ground(v.x,v.z));
      }
      const lift = Math.max(0,.0007-gap);
      for (let k=0; k<cols; k++) {
        v.copy(line[j]).addScaledVector(edge,width*section[k][0]).addScaledVector(thick,depth*section[k][1]).addScaledVector(n,lift);
        pos.setXYZ(i,v.x,v.y,v.z);
        const p = profile[k];
        normal.setXYZ(i++,edge.x*p.x+thick.x*p.y,edge.y*p.x+thick.y*p.y,edge.z*p.x+thick.z*p.y);
      }
    }
  }
  pos.needsUpdate = true;
  normal.needsUpdate = true;
  strap.updateMatrixWorld(true);
}

export function disposeStock(model) {
  const strap = model._kitCarry?.strap;
  if (strap) {
    strap.removeFromParent();
    strap.geometry.dispose();
    strap.material.dispose();
  }
  model._kitCarry = undefined;
}
