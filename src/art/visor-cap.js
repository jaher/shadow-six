// The exported officer caps include a civilian transport uniform and a British
// service cap. Cut the cloth to the individual skull, in mm above eye height.
// Keep one skinned draw and the outfit's usual visibility and Head attachment.
import * as THREE from 'three';

const { sin, cos, PI, max, min, abs } = Math;

// Sample skin only. The ears and old hair shell overstate the size of the head.
// Fit once on the authored rest mesh, before smoothing, speech or idle motion.
export function measureCap(geometry, eyeY) {
  const { position, _mask: mask } = geometry.attributes;
  if (!mask) return null;
  let width = 0, top = 0, front = -Infinity, back = Infinity;
  for (let i = 0; i < position.count; i++) {
    if (mask.getX(i) < .5) continue;
    const y = (position.getY(i) - eyeY) * 1000;
    if (y < -9 || y > 155) continue;
    const x = abs(position.getX(i)) * 1000, z = position.getZ(i) * 1000;
    if (x > 105 || z < -75 || z > 185) continue;
    if (y > 14) width = max(width, x);
    if (y > 30) front = max(front, z);
    top = max(top, y);
    back = min(back, z);
  }
  if (!width || top < 70 || back >= front) return null;
  return { eyeY, rx: width + 5, rz: (front - back) / 2 + 6, centre: (front + back) / 2, top: top + 12 };
}

export function visorCap(fit, head, id, close) {
  const tram = id === 'civ_tram_driver', british = id === 'colonel_bust';
  const army = !tram && !british, braid = army && !id.startsWith('sergeant');
  const { eyeY, rx, rz, centre, top } = fit;
  const steps = close ? 72 : 20;
  const pos = [], colors = [], finish = [], indices = [];
  const serge = new THREE.Color(tram ? 0x283754 : british ? 0x887451 : 0x586058);
  const band = new THREE.Color(tram ? 0x1d2942 : british ? 0x706143 : 0x233734);
  const peak = british ? serge : new THREE.Color(0x1d1b19);
  const brass = new THREE.Color(0xc49751), silver = new THREE.Color(0xc2bfb0);
  const cord = tram ? brass : british ? new THREE.Color(0x633d2b) : braid ? silver : peak;
  const piping = army ? silver : serge;
  const weight = tram ? .31 : british ? -.26 : .09;
  const base = (s,c) => 18 + 21*c + 3*s*weight;
  const lift = army ? 32 : british ? 28 : 24;
  const bandHeight = tram ? 31 : army ? 37 : 34;
  function point(x,y,z,dye,ao,gloss=0,metal=0,panel=0,twist=0) {
    // A head is squarer than an ellipse above the outer brows. Ease the
    // corners out without widening either temple or lengthening the peak.
    const u=x/rx, v=z/rz, bulge=min(1,(2*u*v)**2);
    const ease=bulge*max(0,min(1,(top-y)/50));
    pos.push(x*(1+.038*ease)*.001,eyeY+y*.001,(centre+z*(1+.057*ease))*.001);
    colors.push(dye.r*ao,dye.g*ao,dye.b*ao);
    finish.push(gloss,metal,panel,twist);
  }
  // Join two preceding cross sections. A single vertex closes a curved end.
  function join(start, n, last=false, reverse=false) {
    for (let i=0; i<n; i++) {
      const a=start+i, b=start+(i+1)%n;
      const c=last ? start+n : a+n, d=last ? c : b+n;
      if (reverse) {
        indices.push(a,c,b);
        if (!last) indices.push(b,c,d);
      } else {
        indices.push(a,b,c);
        if (!last) indices.push(b,d,c);
      }
    }
  }

  // Rolled lower edge, fitted band, welt, bloused crown and flat oval top.
  // The front stands proud on a military cap. The civilian crown lies flatter.
  const flare = tram ? .18 : british ? .207 : .234;
  const rows = [
    [0,-12,.17], [0,0,.34], [0,2,1], [1,-3,.87], [1,0,.69],
    [2,0,.39], [2,.19,.66], [2,.52,.94], [2,.79,.97], [2,1,.93],
    [3,1,1], [3,.92,.98], [3,.72,1], [3,.46,1], [3,.2,1], [3,0,1],
  ];
  if (close) {
    rows.splice(10,0,[2,1.016,.5],[2,1.04,1.26],[2,1.062,1.09],[2,1.084,.67]);
    rows.splice(9,0,[2,.92,.96]);
    rows.splice(7,0,[2,.32,.82]);
    rows.splice(4,0,[1,-2,.74],[1,-1.3,1.25],[1,-.7,.92]);
    rows.splice(2,0,[0,.48,.84],[0,1,.96]);
  }
  let prev;
  for (const [part,r,ao] of rows) {
    const start = pos.length/3;
    const end = part === 3 && !r;
    for (let i=0; i<(end ? 1 : steps); i++) {
      const t=i*2*PI/steps, c=cos(t), s=sin(t);
      const edge=base(s,c);
      const seam=edge+bandHeight;
      const drape=sin(5*t+.23)+.49*sin(9*t-1.25)+.22*sin(14*t);
      // The rear panel lies against the skull and falls to a soft welt.
      const pitch=army ? 4-max(0,top-121)*.65 : british ? 0 : -3;
      const nape=max(0,127-top)*(1-c)*.24;
      const h=max(seam+10,top-32+pitch+lift*c+5*s*weight+1.6*drape-(army?6:2)*s*s+nape);
      const fold=(.95*sin(6*t+.65)+.66*drape)*(army?2:1.5);
      const overX=rx*flare+fold;
      const overZ=rz*(flare-.044)+fold;
      let x=rx, z=rz, y, dye=band, shift=0;
      if (part<=1) {
        const hem=part===0;
        const bias=hem ? min(0,r) : r===-1.3 ? 2.4 : 1.4;
        x+=bias; z+=bias;
        y=hem ? edge+(r<0 ? 1.5 : r) : seam+r;
        if (!hem && r===-1.3) dye=piping;
      } else {
        dye=serge;
        if (part===2) {
          const rise=min(1,r);
          const f=sin(r*1.92)+.095*sin(PI*r)+.043*(r>1.016 && r<1.08);
          x+=1+overX*f; z+=1+overZ*f;
          y=seam+1+(h-seam-4)*rise+39*max(0,r-1)+fold*sin(2*PI*rise);
          shift=f*(army ? 7 : 1);
          if (r>1 && r<1.09) dye=piping;
        } else {
          x=(rx+overX*.79)*r; z=(rz+overZ*.79)*r;
          y=top+(h+2-top)*r**3.4+1.9*fold*r*(1-r);
          shift=r*(army ? 7 : 1);
        }
      }
      point(x*s,y,z*c+shift,dye,ao,0,0,part===2 && r<1 ? 1 : 0);
    }
    if (prev!==undefined) join(prev,steps,end);
    prev=start;
  }

  // A solid curved visor with a sewn rolled edge. Frontward (+Z) is the
  // second cross-section axis, so its top faces up in the wearer's frame.
  const visor = close ? [[0,1,.38],[.34,2,1],[.85,2,.95],[.93,1.6,.55],[.96,2,1],
    [.99,1.6,1.25],[1,.7,1.15],[1,-1,.87],[.99,-1.8,.6],[.93,-2,.5],[0,-1.5,.26]] :
    [[0,1,.48],[1,1,1],[1,-1,.76],[0,-1,.37]];
  for (let i=0; i<=steps/2; i++) {
    const q=i*4/steps-1, t=q*1.15, s=sin(t), c=cos(t);
    const reach=(tram ? 49 : 55)*cos(q*1.51);
    const start=pos.length/3;
    for (const [r,dy,ao] of visor) {
      const y=base(s,c)+3.7+dy-r*(reach*(tram ? .36 : .41)+3.7)-r*(1-r)*4;
      point(s*(rx+9*r),y,rz*c-6+r*(reach+6),peak,ao,british ? .17:.83);
    }
    if (i) join(start-visor.length,visor.length);
  }

  // Strap or braid held by two buttons on the lower band.
  const cordSteps=close ? 8 : 4, strands=braid ? 2 : 1;
  const cordRise=tram ? 1.85 : braid ? 2.6 : 5.1;
  for (let row=0; row<strands; row++) {
    for (let i=0; i<=steps/2; i++) {
      const t=(i*4/steps-1)*1.27, s=sin(t), c=cos(t);
      const start=pos.length/3;
      for (let j=0; j<cordSteps; j++) {
        const a=j*2*PI/cordSteps;
        const d=2.2+cos(a)*(tram || braid ? 1.8 : 1.33);
        point(s*(rx+d),base(s,c)+9+5*row+cordRise*sin(a),c*(rz+d),cord,.79+.21*sin(a),.55,
          tram || braid ? .63 : 0,0,tram || braid ? t*145+200+sin(a)*2 : 0);
      }
      if (i) join(start-cordSteps,cordSteps,false,true);
    }
  }
  // Small convex fittings. A wheel on the transport uniform and a simple
  // roundel on the field caps. The game deliberately uses generic insignia.
  function button(theta,y,r,dye,depth,spokes=false) {
    const s=sin(theta), c=cos(theta), n=close ? (spokes ? 48 : 20) : 6;
    const ox=(rx+depth)*s, oz=(rz+depth)*c;
    let a0;
    for (const [k,h,ao] of [[1,0,.44],[1,.61,.9],[.9,.9,1.14],[0,1,1]]) {
      const start=pos.length/3;
      for (let i=0; i<(k?n:1); i++) {
        const a=i*2*PI/n, radius=k*r*(spokes ? .4+.6*max(0,cos(a*8))**2 : 1);
        const u=radius*sin(a);
        point(ox+u*c+h*4*s,base(s,c)+y-radius*cos(a),oz-u*s+h*4*c,dye,ao,.54,.68);
      }
      if (a0!==undefined) join(a0,n,!k);
      a0=start;
    }
  }
  const insignia=army ? silver : brass;
  if (close) for (const sign of [-1,1]) button(sign*1.27,braid ? 11.5 : 9,5.7,insignia,3);
  const badge=bandHeight-11;
  button(0,badge,tram ? 8 : 9.4,insignia,.35);
  if (close) {
    button(0,badge,tram ? 6.2 : 7,tram ? band : new THREE.Color(0xeee3c9),2.1);
    if (tram || british) button(0,badge,tram ? 6.6 : 7.4,brass,2.9,true);
    button(0,badge,army ? 4 : 2.5,army ? new THREE.Color(0x8d3025) : brass,3.65);
  }
  const g = new THREE.BufferGeometry();
  g.setIndex(indices);
  g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  g.setAttribute('capFinish',new THREE.Float32BufferAttribute(finish,4));
  const bones=new Uint16Array(pos.length/3*4), weights=new Uint8Array(bones.length);
  for (let i=0; i<bones.length; i+=4) { bones[i]=head; weights[i]=1; }
  g.setAttribute('skinIndex',new THREE.BufferAttribute(bones,4));
  g.setAttribute('skinWeight',new THREE.BufferAttribute(weights,4));
  g.computeVertexNormals();
  return g;
}

// One low-resolution shell per source geometry, shared by all squad members.
// The high-resolution shell is only allocated when a cap is seen close up.
const patterns = new WeakMap();
export function fitVisors(h, id, crowdFinish) {
  if (!h.info?.eyeL || !h.parts || h.visor) return;
  for (const prefix of ['', 'disguise:']) {
    const cap=h.parts[prefix+'headgear'], body=h.parts[prefix+'LOD0'];
    if (!cap?.isSkinnedMesh || !body || (!prefix && h.info.headgear?.type!=='officer_cap')) continue;
    const head=cap.skeleton.bones.findIndex(b=>b.name==='Head');
    if (head<0) continue;
    const source=cap.geometry;
    let set=patterns.get(source);
    if (!set) {
      const fit=measureCap(body.geometry,h.info.eyeL[2]);
      if (!fit) continue;
      const wearer=prefix ? 'spy_disguise' : id;
      const shell=visorCap(fit,head,wearer,false);
      const material=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.78});
      set={ shell, material, count:0, detail:()=>visorCap(fit,head,wearer,true) };
      patterns.set(source,set);
    }
    set.count++;
    const old=cap.material;
    cap.geometry=set.shell;
    cap.material=set.material;
    h.visor={ cap, detail:set.detail, dispose() {
      h.visor=null;
      cap.geometry=source;
      cap.material=old;
      if (--set.count===0) {
        set.close?.geometry.dispose();
        set.close?.material.dispose();
        set.shell.dispose();
        set.material.dispose();
        patterns.delete(source);
      }
    } };
    // Walking and seated townsfolk use the same wardrobe, with no individual
    // weather or pose uniforms. Keep one close shell through repeated passes
    // down a street. The squad has its own portrait material per character.
    if (crowdFinish) h.visor.setClose = near => {
      if (near) set.close ??= { geometry:set.detail(), material:crowdFinish(set.material) };
      cap.geometry = near ? set.close.geometry : set.shell;
      cap.material = near ? set.close.material : set.material;
    };
    break;
  }
}
