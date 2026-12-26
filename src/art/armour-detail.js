/** Secondary damage stays on the same draw and shadow caster as its plate. */
import { opening } from './armour-hatches.js';

const yAxis=[0,1,0], tau=2*Math.PI;

// Co-ordinates in the unpitched gun node. Do not move the node itself:
// the gun and sight sockets are also used by the simulation.
const tips = {
  panzer2_f_burnt: [.09,1.22,.034,.012],
  panzer3_j_burnt: [0,1.66,.053,.028],
  panzer3_l_burnt: [0,2.56,.046,.021],
  panzer4_f2_burnt: [0,2.5,.095,.037],
  panzer4_g_burnt: [0,2.5,.095,.037],
  sdkfz231_8rad_burnt: [.07,1.64,.034,.012],
};

export function droop(m,model,space) {
  const [x,end,r,bore]=tips[model];
  m.original(p=>p.z>.52 ? .49 : .7,null,space);
  // Surviving shoulder and raised ring, with a recessed blackened bore.
  m.turn([x,0,end],[0,0,1],[[-.016,r*.96,.45],[.004,r,.71],[.015,r*.93,.94],
    [.018,bore*1.27,.67],[.015,bore,.81],[.01,bore,.08],[.01,0,.025]],m.fine?32:10,.19,.68);
  // The trunnion has dropped against its stop, carrying the mantlet
  // with it. Rotate in the bind frame so the bore stays round.
  const a = .255, c=Math.cos(a), s=Math.sin(a);
  for(let i=0;i<m.p.length;i+=3) {
    const y=m.p[i+1], z=m.p[i+2];
    m.p[i+1]=c*y-s*z;
    m.p[i+2]=c*z+s*y;
  }
}

// Cable ends, a buckled return lip and the remains of a sprung seat
// frame. The bottom rails run under the row of burnt seat springs.
function seat(m,x,y,z,d) {
  const start=[x-.197,y,z], end=[x+.197,y,z+.028];
  for(const p of [start,end]){
    m.rod(p,[p[0],.562,p[2]-.06],.019,.49);
    m.rod(p,[p[0],p[1]+.405,p[2]-d*.082],.017,.54);
  }
  m.rod(start,end,.016);
  m.rod([x-.197,y+.41,z-d*.082],[x+.197,y+.415,z+.028-d*.082],.017);
  for(let i=0;i<5;i++) {
    const a=x-.156+.078*i;
    m.rod([a,y,z],[a+.013,y+.381,z-.11*d],.006,.54,6);
  }
  m.block(x,y-.01,z+d*.188,.215,.022,.2,.29,.038,.84);
}

export function interior(m) {
  m.block(0,.578,-.95,.528,.009,1.541,.21,.13,.69);
  for(const s of [-1,1]) {
    m.block(s*.36,.595,-.97,.021,.026,1.55,.59,.24);
    m.rod([s*.792,1.678,-2.73],[s*.792,1.678,.879],.018,.78);
    for(let j=0;j<4;j++) {
      const z=-2.38+j*.53;
      m.rod([s*.851,.792,z],[s*.77,1.414,z+.055],.014,.45);
      m.rod([s*.752,1.411,z+.057],[s*.898,1.38,z+.057],.011,.71);
      m.block(s*.758,.889,z,.115,.015,.26,.36,.1,.77);
    }
    if(m.fine) {
      seat(m,s*.342,.832,-.092,1);
      // A remaining upper rail with one bent end at the rear door.
      m.rod([s*.77,1.41,-2.32],[s*.77,1.41,-.74],.019,.58);
      m.rod([s*.77,1.41,-2.32],[s*.67,1.28,-2.64],.022,.59);
      for(let n=0;n<18;n++){
        const z=-2.652+.2*n;
        m.stud([s*.842,1.539,z],[s,.312,0],.014,.01);
      }
    }
  }
  if(!m.fine)return;
  for(let j=0;j<11;j++) {
    m.block(-.041,.592,-2.5+.206*j,.486,.015,.013,.56,.23);
  }
  // Charred dashboard, gauge rings and steering column.
  m.block(0,1.16,.646,.79,.122,.067,.37,.08,.77);
  for(const x of [.39,.278,.176,-.16]) {
    const radius=x===.39?.065:.04;
    m.turn([x,1.18,.583],[0,0,-1],[[0,radius,.44],[.014,radius,.91],[.014,radius*.8,.77],
      [.01,radius*.76,.19],[.01,0,.08]],20,.31);
  }
  const hub=[.362,1.244,.316];
  m.rod([.362,.787,.734],hub,.036,.54);
  m.turn(hub,[0,.626,-.78],[[0,.16,.37],[.008,.175,.68],[.026,.17,.72],[.026,.151,.71],[0,.155,.28],[0,.16,.37]],32,.09,.63);
  for(let i=0;i<3;i++){
    const a=i*tau/3;
    m.rod(hub,[.362+.163*Math.cos(a),1.25+.125*Math.sin(a),.309+.104*Math.sin(a)],.009,.6);
  }
  m.rod([.015,.585,.257],[.045,1.01,.203],.014,.43);
  m.stud([.045,1,.203],yAxis,.027,.044);
}

// Sagged grenade guards. Work in the ring frame so the hinge feet meet
// the actual roof even when the authored leaf was twisted into the cabin.
export function scoutScreen(m,s) {
  const a = s<0 ? 1.25 : .43, c=Math.cos(a), t=Math.sin(a);
  const pt = (u,v) => [s*(.457-c*u),.51+t*u-.054*(v+.32)*u,v];
  for (const z of [-.226,.126]) {
    m.block(s*.457,.48,z,.022,.039,.029,.49,.16,.48);
    m.rod(pt(0,z-.053),pt(0,z+.053),.026,.67,12);
  }
  for (const z of [-.328,.302]) m.rod(pt(0,z),pt(.447,z),.018,.69);
  for (const u of [0,.447]) m.rod(pt(u,-.328),pt(u,.302),.015,.58);
  if (!m.fine) return;
  for (let i=1;i<7;i++) {
    const z = -.328+.09*i;
    if (i===5 && s<0) {
      m.rod(pt(0,z),pt(.19,z-.041),.006,.63,5);
      continue;
    }
    m.rod(pt(0,z),pt(.447,z),.005,.56,5);
  }
  for (let i=1;i<5;i++) m.rod(pt(.089*i,-.328),pt(.089*i,.302),.006,.65,5);
}

// An open turret basket inside the eight-wheeler's screens.
export function scoutWell(m,space) {
  const bore=opening(m,[0,.46,0],1,.4,16);
  m.original(p=>p.y>.31?.82:.56,bore,space);
  m.turn([0,.46,0],yAxis,[[-.017,.463,.62],[.009,.463,.73],[.018,.452,.88],[.018,.382,.81],
    [.011,.377,.83],[-.167,.377,.14],[-.182,.375,.06],[-.182,0,.057]],m.fine?40:16,.16,.24);
  if (m.fine) {
    for(let k=0;k<10;k++) {
      const a=k*tau/10;
      m.stud([.427*Math.cos(a),.477,.427*Math.sin(a)],yAxis,.015,.014);
    }
    m.rod([-.11,.384,-.37],[-.11,.384,.37],.016,.39);
  }
}

export function fixtures(m,type,w,h,end) {
  // Hinge leaves, handles and surviving tow shackles along the glacis.
  const narrow=type===2;
  const top=narrow?1.39:type===3?1.57:1.63;
  const nose=narrow?2:type===3?1.86:2.24;
  for(const s of [-1,1]) {
    const x=s*w;
    // Two lengths of salvaged stowage rail sit against the hull.
    for(let n=0;n<3;n++){
      const z=-1.54+1.146*n;
      m.rod([x+s*.04,h+.395,z],[x+s*.04,h+.395,z+.23],.012,.65);
      for(const u of [z,z+.23])m.rod([x,h+.353,u],[x+s*.04,h+.395,u],.012,.64);
    }
    const portX=s*w*.512;
    const z=nose-.27;
    // Welded lifting loops and their feet.
    for(const a of [-.078,.078]){
      m.stud([portX+a,top-.005,z],yAxis,.029,.023);
      m.rod([portX+a,top+.012,z],[portX+a,top+.076,z+.036],.014,.6);
    }
    m.rod([portX-.08,top+.075,z+.036],[portX+.08,top+.075,z+.036],.014,.81);
    // Upper reinforcing strip with broken bolt heads.
    const finish = Math.min(end,1.552);
    m.block(x,top-.115,.16,.009,.014,finish-.17,.46,.22,.54);
    for(let n=0;n<10;n++) {
      const p=[x+s*.01,top-.113,1.49-n*.292];
      if(n!==7)m.stud(p,[s,0,0],.017,.015);
    }
  }
}
