/** Battle damage on the shared burnt templates. The intact tanks, their
 * crew rigs, ground probes and obstacles keep the authored meshes. */
import * as THREE from 'three';
import { Plate } from './armour-plate.js';
import { runningGear } from './armour-running.js';
import { opening, tankHatch } from './armour-hatches.js';
import { droop, fixtures, interior, scoutScreen, scoutWell } from './armour-detail.js';

const shell = {
  panzer2_f_burnt: 2,
  panzer3_j_burnt: 3,
  panzer3_l_burnt: 3,
  panzer4_f2_burnt: 4,
  panzer4_g_burnt: 4,
  sdkfz231_8rad_burnt: 231,
  sdkfz251_c_burnt: 251,
};
export const armourWreck = model => Object.hasOwn(shell,model);

// Half beam at the side plate, walkway height and edge, longitudinal limits.
const rails = {
  2: [.93,.815,1.15,-2.035,1.915],
  3: [1.17,.965,1.485,-2.495,2.255],
  4: [1.14,.965,1.45,-2.49,2.51],
  251: [.975,.845,1.09,-2.67,.95],
};
const clamp = THREE.MathUtils.clamp;

function breach(m,at,sign,r) {
  // The dark bore goes *through* the side plate. Irregular lobes
  // taper back to unbroken paint around the rolled exit lip.
  const [x,y,z] = at, sides=m.fine ? 32 : 12;
  const core=m.add(x-sign*.162,y,z,.016);
  const rings=[[-.151,.93,.084],[-.013,.927,.15],[.014,.965,.31],
    [.035,1.07,.93],[.029,1.21,.89],[.006,1.41,.34],[-.003,1.71,.39]];
  for(let k=0;k<rings.length;k++) {
    const [h,d,light]=rings[k];
    const base=m.p.length/3;
    for(let j=0;j<sides;j++) {
      const a=j*2*Math.PI/sides, t=Math.sin(a*7)+Math.cos(a*4+.43)*.55;
      const q = d*r*(1+(k>=3 ? .115 : .023)*t);
      const rise = k===3 ? h+.013*t : h;
      m.add(x+sign*rise,y+Math.cos(a)*q,z+sign*Math.sin(a)*q,light,k===3 ? .95 : .21,.61);
      const b=base+j,c=base+(j+1)%sides;
      if (k) m.quad(b-sides,b,c,c-sides);
      else m.tri.push(core,b,c);
    }
  }
}

function hull(m,type) {
  const [w,h,out,start,end] = rails[type];
  const ht=type===251;
  const hit=[-w,h+.281,type===4 ? -.9 : -.36];
  const r=type===2 ? .083 : .109;
  const cut=ht ? null : opening(m,hit,0,r,16);
  m.original(p=>{
    const outside = Math.abs(p.x);
    if (outside>w-.02 && p.y<h+.053 && p.y>h-.061) {
      // Kink the outer seam upwards over the final drive. Keep the
      // narrow inner edge seated against the hull.
      const bend=clamp((p.z-end+.63)*1.67,0,1);
      const fold=clamp((outside-w)/(out-w),0,1);
      p.y += (.06+.22*fold)*bend - (p.z<start+.14 && p.x<0 ? .112*fold : 0);
      p.z -= .071*fold*bend;
    }
    return p.y<h-.04 ? .34 : p.y>1.47 ? .83 : .71;
  },cut);
  if(ht) interior(m);
  else breach(m,hit,-1,r);
  if(!m.fine)return;
  if(!ht)fixtures(m,type,w,h,end);
  for(const s of [-1,1]){
    // Fasteners and the narrow angle supporting the running board.
    if(!ht) {
      for(let i=0;i<=16;i++) {
        const z=-1.93+3.39*i/16;
        m.stud([w*s,h+.087,z],[s,0,0],.018,.012);
      }
      m.block(s*w,h+.048,-.23,.013,.014,1.69,.54,.29);
    }
    for(let j=0;j<5;j++) {
      const z=-1.65+.58*j;
      if(ht && z>.53)continue;
      m.block(s*(w+out)*.5,h+.012,z,(out-w)*.499,.012,.014,.58,.2);
      m.stud([s*(out-.057),h+.02,z],[0,1,0],.014,.011);
    }
  }
}

export function armourDamage(root,model,fine) {
  if(!armourWreck(model)) return;
  const type = shell[model];
  const turret = root.getObjectByName('turret');
  const material = new THREE.MeshStandardMaterial({name:'veh:armourShell',vertexColors:true});
  root.updateMatrixWorld(true);
  root.traverse(o=>{
    if (!o.isMesh) return;
    const name = o.parent.name;
    const m=new Plate(o,fine);
    let space;
    if (name==='hull' && rails[type]) hull(m,type);
    else if (name==='gun') {
      space=o.parent.matrixWorld;
      droop(m,model,space);
    } else if (type===231 && name==='turret') {
      space=turret.matrixWorld;
      scoutWell(m,space);
    } else if (type===231 && name.startsWith('hatch_screen_')) {
      space=turret.matrixWorld;
      scoutScreen(m,name.endsWith('L') ? 1 : -1);
    } else if (tankHatch(m,type,name)) space=turret.matrixWorld;
    else if (!runningGear(m,type,name)) m.original();
    m.install(material,space);
  });
}
