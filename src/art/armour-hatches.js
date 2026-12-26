/** Cut the roof rather than painting a black circle on it. Clip only
 * triangles touching the opening. At each plane emit the outside and
 * pass just the inside polygon to the next plane. */
export function opening(m,centre,axis,radius,n) {
  const p = m.p, u = (axis+1)%3, v = (axis+2)%3;
  const planes = [];
  for (let k=0;k<n;k++) {
    const a=2*Math.PI*k/n;
    planes.push([Math.cos(a),Math.sin(a)]);
  }
  return (a,b,c) => {
    const t = [a,b,c];
    for (const j of [u,v]) {
      const x = p[3*a+j], y = p[3*b+j], z = p[3*c+j];
      if (Math.min(x,y,z)>centre[j]+radius*1.1 || Math.max(x,y,z)<centre[j]-radius*1.1) return false;
    }
    if (t.some(i=>Math.abs(p[3*i+axis]-centre[axis])>.016)) return false;
    let poly = t;
    for (const [x,y] of planes) {
      const inside=[], outside=[];
      const sd = i => x*(p[i*3+u]-centre[u]) + y*(p[i*3+v]-centre[v])-radius;
      let j=poly.at(-1), f=sd(j);
      for (const i of poly) {
        const d = sd(i);
        if ((f>0)!==(d>0)) {
          const t=f/(f-d), at = k => p[3*j+k]*(1-t)+p[3*i+k]*t;
          const cut=m.add(at(0),at(1),at(2),.46,.16,.29);
          inside.push(cut);
          outside.push(cut);
        }
        (d>0?outside:inside).push(i);
        j=i; f=d;
      }
      for (let i=2;i<outside.length;i++) m.tri.push(outside[0],outside[i-1],outside[i]);
      if(inside.length<3) break;
      poly=inside;
    }
    return true;
  };
}

const up=[0,1,0], tau=2*Math.PI;
// Commander position relative to each model's tilted turret ring,
// roof plane, top of collar, clear radius.
const collars = {
  2: [-.04,-.28,.48,.632,.192],
  3: [0,-.49,.6,.844,.239],
  4: [0,-.56,.64,.89,.246],
};

function well(m,type) {
  const [x,z,deck,y,r]=collars[type], h=y-deck;
  const bore = opening(m,[x,deck,z],1,r*1.05,16);
  m.original(null,(i,j,k)=>{
    // Remove the old solid cupola, its vision blocks and top disc.
    if ([i,j,k].every(l=>m.p[3*l+1]>deck-.008 && Math.hypot(m.p[3*l]-x,m.p[3*l+2]-z)<r+.173)
      && [i,j,k].some(l=>m.p[3*l+1]>deck+.008)) return true;
    return bore(i,j,k);
  },m.mesh.parent.matrixWorld);
  const at=[x,y,z];
  const rim=m.fine?[
    [-h-.012,r+.103,.26],[-h+.012,r+.103,.79],[-h+.023,r+.098,.97],[-h+.03,r+.07,.51],
    [-.048,r+.065,.71],[-.041,r+.066,.39],[-.037,r+.086,.86],[-.007,r+.088,.79],
    [0,r+.078,.98],[0,r+.045,.67],[.004,r+.04,.97],[.004,r+.032,.97],
    [-.01,r+.027,.34],[-.01,r+.013,.52],[0,r+.007,.83],[-.003,r,.96],[-.027,r-.002,.55],
    [-.059,r,.18],[-.067,r-.013,.43],[-.09,r-.013,.25],[-h-.156,r+.016,.049],
  ]:[[-h-.012,r+.089,.52],[-.01,r+.074,.78],[0,r,.94],[-.077,r,.18],[-h-.156,r+.016,.049]];
  m.turn(at,up,[...rim,[-h-.164,0,.031]],m.fine?52:16,.13,.16);
  if (!m.fine) return;
  for(let i=0;i<16;i++){
    const angle=i*tau/16, c=Math.cos(angle), s=Math.sin(angle);
    m.stud([x+c*(r+.057),y,z+s*(r+.057)],up,.01,.009);
    if (i%3===1) {
      const start = m.p.length;
      m.block(0,-h*.54,r+.065,.077,.027,.019,.67,.29);
      m.block(0,-h*.54,r+.085,.057,.01,.006,.093,.14);
      for (let j=start;j<m.p.length;j+=3) {
        const u=m.p[j], v=m.p[j+2];
        m.p[j]=x+u*s+v*c;
        m.p[j+1]+=y;
        m.p[j+2]=z-u*c+v*s;
      }
      m.rod([x+c*r*.78,y-h-.079,z+s*r*.78],[x+c*r,y-.034,z+s*r],.012,.4);
    }
  }
  // Latch rail and a coiled cable just visible through the well.
  for(const k of [-1,1])m.rod([x-.17,y-h-.068,z+k*r*.47],[x+.17,y-h-.068,z+k*r*.47],.014,.34);
  for(let j=0;j<11;j++) {
    const pt=i=>[x+r*.83*Math.cos(.26*i),y-h-.021+.021*Math.sin(.58*i),z+r*.83*Math.sin(.26*i)];
    m.rod(pt(j),pt(j+1),.008,.52);
  }
}

// Two half lids blown back on different hinge angles. Make a rim and
// inset panel on each side, with hinge pins still through the clevis.
function lid(m,type,s) {
  const [x,z,,y,r]=collars[type];
  const angle = s===1 ? 1.97 : 1.31, c=Math.cos(angle), t=Math.sin(angle);
  const at=(u,v,w)=>[x+s*(r+.018-c*u+t*w), y+.019+t*u+c*w, z+s*v];
  const section = (inset,w) => {
    const edge=[];
    const steps=m.fine ? 24 : 9;
    for(let k=0;k<=steps;k++){
      const a=Math.PI*k/steps;
      edge.push(at(r+.018-(r+.013-inset)*Math.sin(a),(r+.013-inset)*Math.cos(a),w));
    }
    return edge;
  };
  m.extrusion(section(0,-.014),section(0,.014),.73,.25,.21);
  m.rod(at(0,-.084,0),at(0,.084,0),.023,.78,15);
  if (!m.fine) return;
  m.extrusion(section(.023,-.021),section(.023,.021),.56,.08,.26);
  for(const k of [-1,1]) {
    m.rod(at(0,.041*k,0),at(0,.074*k,0),.031,.6,16);
    m.rod(at(.147,.069*k,-.018),at(.147,.069*k,-.058),.012,.54);
    m.stud(at(.062,.083*k,.019),[t*s,c,0],.013,.011);
    m.block(x+s*(r+.025),y-.014,z+k*.06,.022,.037,.025,.65,.28);
  }
  for(const h of [-.058,.054]){
    m.rod(at(.147,-.069,h),at(.147,.069,h),.012,.7);
    if(h>0)for(const k of [-1,1])m.rod(at(.147,.069*k,.018),at(.147,.069*k,h),.012,.64);
  }
}

export function tankHatch(m,type,name) {
  if (!collars[type]) return false;
  if (name==='turret') well(m,type);
  else if (name.startsWith('hatch_cmdr_')) lid(m,type,name.endsWith('L') ? 1 : -1);
  else return false;
  return true;
}
