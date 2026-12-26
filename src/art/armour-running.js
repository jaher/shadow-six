/** Running gear of a stripped hull. Positive Z is forward. All paths are
 * in the stationary model's axes, including the links lying on the ground. */
import * as THREE from 'three';

const tau = Math.PI*2;
const line = (a,b,t) => a+(b-a)*t;
const floor = -.027;

// Top return supports, front and rear centres (z, height, pitch radius),
// contact span, belt centre and width, remaining radius of a road wheel.
const layouts = {
  2: [[1.15,.5,-.15,-.8], [2.08,.57,.306], [-1.84,.47,.267], [1.48,-1.12], .99,.31,.265,.748],
  3: [[1.46,.08,-1.29], [2.34,.77,.366], [-2.26,.59,.274], [1.78,-1.62], 1.26,.402,.255,.9],
  4: [[1.51,.56,-.39,-1.34], [2.60,.75,.364], [-2.34,.57,.314], [1.96,-1.41], 1.22,.402,.23,.9],
  251: [[.48,-.44,-1.36], [.92,.46,.286], [-2.35,.48,.278], [.48,-1.82], .8,.29,.249,.56],
};

// Support the upper run at the actual rollers. At the back of the torn
// run the chain comes off the idler and lies unevenly in the dirt.
function centreline(type, broken) {
  const [rollers,front,rear,[f,b],,,r,h] = layouts[type];
  const points = [];
  const low = floor+.033;
  const point = (z,y) => points.push(new THREE.Vector2(z,y));
  function arc([z,y,r],a,b) {
    const count=Math.ceil((b-a)*10);
    for (let k=0;k<=count;k++) {
      const angle=line(a,b,k/count);
      point(z+r*Math.cos(angle),y+r*Math.sin(angle));
    }
  }
  function tangent([z,y,radius],at) {
    const dy = y-low-r-.024, dz = Math.abs(z-at);
    return Math.atan2(dy,dz)-Math.asin((radius-r-.024)/Math.hypot(dy,dz));
  }
  if (broken) {
    point(rear[0]-.39,low);
    point(rear[0]-.19,low+.037);
    point(rear[0]+.04,low);
  }
  const a = tangent(front,f), e = tangent(rear,b);
  arc([b,low+r+.024,r+.024],broken ? -tau/4 : -tau/4-e,-tau/4+.001);
  point((f+b)*.5,low);
  arc([f,low+r+.024,r+.024],-tau/4,-tau/4+a);
  arc(front,a-tau/4,tau/4+.33);
  let prev=front[0]-.15, top=front[1]+front[2]-.02;
  for (const z of rollers) {
    point((prev+z)*.5,(h+top)*.5-(type===251 ? .008 : .054));
    point(z,h);
    top=h;
    prev=z;
  }
  if (broken) {
    // Bent links droop inside the rear mudguard, clear of the axle.
    point(prev-.19,h-.013);
    const half = type===251;
    point(b-.16,half ? .47 : .65);
    point(b-.25,half ? .37 : .46);
    point(b-.27,half ? .24 : .28);
  } else {
    point((rear[0]+prev)*.5,(h+rear[1]+rear[2])*.5-.031);
    arc(rear,tau/4-.12,.75*tau-e);
    points.push(points[0].clone());
  }
  return points;
}

function track(m, type, side) {
  const broken = side<0;
  const [,,rear,,x,w] = layouts[type];
  const p=centreline(type,broken), d=[0];
  for (let k=1;k<p.length;k++) d.push(d[k-1]+p[k].distanceTo(p[k-1]));
  const n = Math.round(d.at(-1)/(m.fine ? (type===2 ? .098 : .122) : .179));
  const joints = [];
  for (let i=0,j=1;i<=n;i++) {
    const s = d.at(-1)*i/n;
    while (d[j]<s && j<d.length-1) ++j;
    const {x:z,y} = p[j-1].clone().lerp(p[j],(s-d[j-1])/(d[j]-d[j-1]));
    const yaw = broken ? Math.max(0,rear[0]+.41-z)*.19 : 0;
    joints.push([side*(x+yaw),y,z]);
  }
  for (let i=0;i<n;i++) {
    const [x,y,z] = joints[i], [xx,yy,zz] = joints[i+1];
    const dy=yy-y, dz=zz-z, dx=xx-x, len=Math.hypot(dy,dz), t=dy/len, s=dz/len;
    const section = a => {
      function at(k,h) {
        return [x+a+k*dx,y+k*dy-h*s,z+k*dz+h*t];
      }
      return m.fine ? [at(0,-.022),at(1,-.022),at(1,.011),at(.62,.014),at(.55,.033),at(.37,.033),at(.31,.014),at(0,.011)]
        : [at(0,-.022),at(1,-.022),at(1,.033),at(0,.033)];
    };
    const dark = .39 + .19*Math.sin(i*18.42)**2;
    m.extrusion(section(-w*.5),section(w*.5),dark,.47,.42);
    if (!m.fine) continue;
    // Pivot boss and its smaller polished pin end.
    const dir=[side,0,0];
    m.turn([x+side*w*.479,y,z],dir,[[0,.027,.22],[.023,.025,.79],[.023,.012,.22],[.029,0,.76]],6,.39);
  }
  if (broken && m.fine) {
    // A shed shoe and its dislodged pin, level with the last grouser
    // even when the wreck rolls onto its side or sinks into the ice.
    const z=rear[0]-.12, u=-x-w-.105, a=.53;
    const pt = (k,h,s) => [u+k*Math.cos(a)-s*Math.sin(a),floor+h,z+k*Math.sin(a)+s*Math.cos(a)];
    const section = k => [[0,-.05],[.038,-.05],[.038,.05],[0,.05]].map(([h,s])=>pt(k,h,s));
    m.extrusion(section(-w*.5),section(w*.5),.49,.53,.64);
    m.rod(pt(-w*.49,.04,.029),pt(w*.39,.04,.029),.021,.65);
    m.rod(pt(-w*.43,.018,.092),pt(w*.35,.018,.157),.018,.58);
    for (const k of [-.32,.32]) m.stud(pt(w*k,.037,-.022),[0,1,0],.016,.016);
  }
}

// Recessed dished rim. Keep the centre inside the lip, with the last
// wheel tilted in towards the hull and a separate bright bearing cap.
function hub(m, origin, axis, r, width, broken, open) {
  const shade = broken ? .49 : .76;
  const rings=m.fine ? [
    [-.93,.72,.31],[-.96,.95,.53],[-.87,1,.82],[-.76,1,.71],[-.72,.934,.44],
    [.73,.934,.47],[.79,.986,.64],[.91,1,.96],[.97,.956,.98],[.95,.895,.64],
    [.8,.869,.24],[.11,.832,.17],[.09,.68,.23],[.25,.62,shade],[.35,.57,.95],
    [.34,.51,.62],[.25,.47,.45],[.25,.37,shade],[.4,.3,.52],[.75,.29,.8],[.83,.24,.96],[.83,0,shade],
  // Retain the full radius at *both* lips. The buckled rim touches
  // on its inner edge. Trimming just 5% there lifts the axle by 17 mm.
  ]:[[-.98,0,.4],[-.87,1,.54],[.91,1,.74],[.96,.84,.84],[.19,.7,.37],[.23,.33,.55],[.69,0,.73]];
  if (open && m.fine) rings.splice(11,3,[.13,.812,.12],[.165,.64,.26]);
  m.turn(origin,axis,rings.map(([d,t,s])=>[d*width,t*r,s]),m.fine ? (open ? 40 : 32) : 14,.26,broken ? .85 : .23);
  if (!m.fine) return;
  const [x,y,z]=origin;
  for(let i=0;i<8;i++){
    const cos=Math.cos(tau*i/8),sin=Math.sin(tau*i/8);
    const place = (f,d) => [x+d*width*axis[0]-(axis[1]*cos+axis[2]*sin)*axis[0]*r*f,
      y+r*f*cos+axis[1]*d*width, z+r*f*sin+axis[2]*d*width];
    m.stud(place(.429,.24),axis,.049*r,.044*r,.68);
    if(open) {
      const v=place(.714,.108);
      m.turn(v,axis,[[-.07*r,.108*r,.1],[.13*r,.118*r,.73],[.13*r,.088*r,.37],
        [.116*r,0,.04]],9,.12,.28);
    }
  }
}

export function runningGear(m, type, name) {
  const side = name.includes('R') ? -1 : 1;
  if (name.startsWith('track_')) {
    track(m,type,side);
    return true;
  }
  const centre = m.mesh.parent.matrixWorld.elements.slice(12,15);
  const [x,y,z] = centre;
  const dir=[side,0,0];
  if (/^wheel_/.test(name)) {
    const car = type===231 || /^wheel_F/.test(name);
    const r=car ? (type===231 ? .32 : .367) : layouts[type][6];
    const width=car ? .124 : type===251 ? .069 : type===2 ? .085 : .141;
    const number = Number(name.at(-1));
    const buckled = side<0 && (car ? type===251 || number===2 : number===3);
    const tilt = buckled ? .24 : -.019;
    const axis=[side*Math.cos(tilt),Math.sin(tilt),0];
    const level = floor + r*Math.cos(tilt)+width*Math.abs(axis[1]) + (car ? 0 : .055);
    const at = [x+(buckled ? side*.047 : 0),level,z];
    hub(m,at,axis,r,width,buckled,car||type===251);
    if(m.fine) m.rod([side*.42,y+.042,z-.145],at,car ? .069 : .056,.3);
    return true;
  }
  if (/^roller_/.test(name)) {
    const r=type===2 ? .074 : .105;
    m.turn([x,layouts[type][7]-r-.022,z],dir,[[-.105,0,.24],[-.096,r,.36],[.08,r,.58],[.084,.79*r,.75],
      [.061,.72*r,.28],[.067,0,.47]],m.fine ? 18 : 9,.21);
    return true;
  }
  if (/^(idler|sprocket)_/.test(name)) {
    const drive=name.startsWith('sprocket');
    const [c,h,r]=layouts[type][drive ? 1 : 2], w=layouts[type][5]*.4;
    const origin=[x,h,c];
    m.turn(origin,dir,[[-w,0,.36],[-w,r-.028,.46],[w*.91,r-.033,.6],[w,.81*r,.95],
      [w,.76*r,.77],[w*.19,r*.7,.2],[w*.27,r*.42,.27],[w*.82,r*.34,.66],[w*.98,r*.26,.83],[w*.98,0,.76]],
    m.fine ? 36 : 14,.27,.22);
    if(m.fine)for(let i=0;i<(drive ? 16 : 10);i++) {
      const a=tau*i/(drive ? 16 : 10), co=Math.cos(a), si=Math.sin(a);
      m.stud([x+side*w*.245,h+r*.536*co,c+r*.536*si],dir,.022,.018);
      if(drive) {
        const tooth = d => [[.86,-.071],[.99,-.039],[.99,.039],[.86,.071]].map(([t,s])=>
          [x+d,h+r*(co*t-si*s),c+r*(si*t+co*s)]);
        m.extrusion(tooth(-w),tooth(w),.64,.49);
      }
    }
    return true;
  }
  return false;
}
