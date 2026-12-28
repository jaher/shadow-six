// Turned linen collars on rigs cut back to a sparse, saw-toothed shirt
// opening. Measure in the same rest frame as the neck, then skin the roll
// with the weights of the local anatomy so the collar bends with the throat.
import * as THREE from 'three';
import { dressCollar } from './dress-collar.js';
import { fibreMap, fibreShader } from './fibre-map.js';

const shirts={
  spy:0xccc7bb, spy_disguise:0xccc7bb, prisoner_oldman:0xbba98c,
  prisoner_worker:0x958c75, prisoner_clerk:0xb2a689, informer:0xb8a88d,
  gilbert:0xada28b, civ_tram_driver:0xcbbd9e, mcrae:0xbeb091,
};
const {sin,cos,abs,PI,max,min}=Math;
const ramp=THREE.MathUtils.smoothstep;

// Restrict the fit to the neck. A loose collar follows the neck and the
// clavicles, never the jaw above or a coat, strap or tie outside it.
function skinFit(g,eyeY) {
  const {position:p,_mask:m,skinIndex:b,skinWeight:w}=g.attributes;
  const points=[];
  for (let i=0;i<p.count;i++) {
    const d=eyeY-p.getY(i);
    if (d<.102 || d>.222 || m.getX(i)<.5 || abs(p.getX(i))>.124 || p.getZ(i)>.111) continue;
    points.push({i,x:p.getX(i),y:p.getY(i),z:p.getZ(i)});
  }
  if (points.length<12) return;
  const sum=new Map();
  return (x,y,z,index,weights)=>{
    sum.clear();
    for (const a of points) {
      const r=(a.x-x)**2+(a.y-y)**2+(a.z-z)**2;
      if (r>.0064) continue;
      const f=(1-r/.0064)**3/(.00032+r)**2;
      for (let k=0;k<4;k++) {
        const j=b.getComponent(a.i,k),v=f*w.getComponent(a.i,k);
        if (v>0) sum.set(j,(sum.get(j)||0)+v);
      }
    }
    const best=Array.from(sum).sort((a,b)=>b[1]-a[1]).slice(0,4);
    const total=best.reduce((s,a)=>s+a[1],0);
    if (!total) return false;
    for (let k=0;k<4;k++) {
      index.push(best[k]?.[0]||0);
      weights.push((best[k]?.[1]||0)/total);
    }
    return true;
  };
}

// Clear the facing in the *private near mesh* only. The original coarse
// collar and the flat tie knot otherwise poke through when the head turns.
function tuck(g,id,eyeY) {
  const {position:p,_mask:m}=g.attributes;
  const spy=id.startsWith('spy');
  for (let i=0;i<p.count;i++) {
    const down=1000*(eyeY-p.getY(i)), x=p.getX(i),z=p.getZ(i);
    if (down<94 || down>224 || abs(x)>.16) continue;
    if (m.getX(i)>.5) {
      const a=(spy ? ramp(down,104,122) : ramp(down,124,145))*(1-ramp(down,177,219));
      p.setXYZ(i,x*(1-.096*a),p.getY(i),z-a*.014*ramp(z,.047,.085));
    } else if (m.getY(i)>.5 && (spy || id==='mcrae')) {
      const shirt=spy ? (1-ramp(abs(x),.07,.103))*(1-ramp(down,155,173))
        : (1-ramp(down,128,149));
      const tie=(1-ramp(abs(x),.019,.036))*(1-ramp(down,189,217))*ramp(z,.064,.095);
      const a=max(shirt,tie);
      p.setXYZ(i,x*(1-.52*a),p.getY(i)-.036*a,z*(1-.69*a));
    }
  }
}

export function neckband(geometry,id,eyeY) {
  if (!geometry.attributes.skinIndex) return;
  const dress = dressCollar(geometry,eyeY,id);
  if (dress) return facing(dress,0xffffff);
  if (!shirts[id]) return;
  const fit=skinFit(geometry,eyeY);
  if (!fit) return;
  const pos=[],uv=[],tint=[],bones=[],weights=[],tri=[];
  const spy=id.startsWith('spy');
  // Depth / stand-off in mm, from inside the facing over the rolled
  // top, returning under the coat. Last value is contact at the fold.
  const rows=[[8,-23,.37],[2,-9,.59],[0,-4,.76],[1,0,.95],[4,3,1],
    [9,4,1],[17,4,.93],[23,5,.90],[27,6,.96],[30,6,1],[32,4,.95],
    [33,0,.47],[37,-1,.62],[46,2,.88],[58,1,.84],[68,-5,.74],[75,-18,.54]];
  // These two costume meshes omit the neck below the mandible. Bring
  // the inside stand up under the jaw so no background shows on turns.
  if (spy) rows.splice(0,1,[-38,-18,.34],[-30,-7,.50],[-16,-2,.69],[-3,-3,.72],[4,-7,.52]);
  const cuts=64, stride=cuts+1;
  for (let j=0;j<rows.length;j++) {
    const [d,h,ao]=rows[j], k=d/71;
    for (let i=0;i<=cuts;i++) {
      const theta=2*PI*(i/cuts-.5),s=sin(theta),c=cos(theta);
      const front=max(0,c), flap=THREE.MathUtils.smoothstep(front,.74,1);
      const top=113+(spy?20:24)*front+6*s*s+1.6*sin(theta*3);
      const tip=(1-ramp(abs(abs(theta)-.57),0,.53))*ramp(d,0,30)*(1-ramp(d,32,72));
      const down=top+d*(.86+.25*front)+flap*3*sin(5*theta)+.83*cos(6*theta+k*4)+tip*(spy?17:8);
      const corrugation=1.1*cos(9*theta+k*3)+.71*sin(13*theta-k*2);
      const offset=h+corrugation+flap*(spy?6:2)+tip*4;
      const width=(spy?69:67)+offset+max(0,k)**2*34;
      const depth=66+offset+11*k-4*front*k+min(0,c)*7;
      const x=s*width*.001, y=eyeY-down*.001, z=(21+c*depth)*.001;
      if (!fit(x,y,z,bones,weights)) return;
      pos.push(x,y,z);
      tint.push(ao,ao,ao);
      uv.push(i/cuts,d);
      const a=stride*j+i;
      if (i&&j) tri.push(a-stride-1,a-1,a-stride,a-stride,a-1,a);
    }
  }
  if (spy) {
    const start=pos.length/3;
    // Walnut-sized knot, with a dimple at the neck of the blade. Drop
    // the lower end back beneath the existing tie on the chest.
    const tie=[[132,8,3,101],[135,16,9,103],[139,18,13,104],[143,18,14,104],
      [151,16,14,105],[159,12,10,106],[162,10,8,106],[164,9,4,105],
      [166,10,6,106],[174,13,5,107],[192,18,5,107],[208,21,5,109],[221,18,3,105]];
    const n=24;
    for (let j=0;j<tie.length;j++) {
      const [down,r,d,z]=tie[j];
      for (let i=0;i<=n;i++) {
        const a=(i/n-.5)*2*PI;
        const x=r*sin(a),y=eyeY-.001*down;
        const near=z+d*cos(a)-2.6*(1-ramp(abs(x),0,6))*ramp(j,5,8)*(1-ramp(j,8,11));
        if (!fit(x*.001,y,.089,bones,weights)) return;
        pos.push(x*.001,y,near*.001);
        tint.push(.023,.034,.057);
        uv.push(i/n*.21,down);
        const k=start+(n+1)*j+i;
        if (i&&j) tri.push(k-n-2,k-1,k-n-1,k-n-1,k-1,k);
      }
    }
  }
  const g=new THREE.BufferGeometry();
  for (const [name,array,size] of [['position',pos,3],['uv',uv,2],['color',tint,3],['skinWeight',weights,4]])
    g.setAttribute(name,new THREE.Float32BufferAttribute(array,size));
  g.setAttribute('skinIndex',new THREE.Uint16BufferAttribute(bones,4));
  g.setIndex(tri);
  g.computeVertexNormals();
  // The seam is behind the neck. Match both end normals across the UV split.
  const n=g.attributes.normal,v=new THREE.Vector3(),u=v.clone();
  for (let i=0;i<rows.length*stride;i+=stride) {
    v.fromBufferAttribute(n,i).add(u.fromBufferAttribute(n,i+cuts)).normalize();
    for (const a of [i,i+cuts]) n.setXYZ(a,v.x,v.y,v.z);
  }
  tuck(geometry,id,eyeY);
  return facing(g,shirts[id]);
}

function facing(g,color) {
  const material=new THREE.MeshStandardMaterial({color,vertexColors:true,roughness:.86});
  material.onBeforeCompile=sh=>{
    sh.uniforms.fibreMap={value:fibreMap()};
    sh.vertexShader='varying vec2 collarUV;\n'+sh.vertexShader.replace('#include <uv_vertex>','#include <uv_vertex>\ncollarUV=uv;');
    sh.fragmentShader='varying vec2 collarUV;\n'+fibreShader+sh.fragmentShader.replace('#include <normal_fragment_maps>',`
      #include <normal_fragment_maps>
      vec4 twill=texture2D(fibreMap,collarUV*vec2(14.,.031));
      vec2 d=abs(collarUV-vec2(.5,5.));
      float width=length(fwidth(collarUV*vec2(430.,1.)));
      float piping=(1.-smoothstep(.55,1.32,min(d.y,abs(d.y-22.))))*step(0.,collarUV.y);
      float thread=piping*smoothstep(.13,.26,abs(fract(collarUV.x*138.)-.5))
        *(1.-smoothstep(.74,2.8,width));
      diffuseColor.rgb*=.46+.38*twill.g+.47*twill.b-.23*piping+.31*thread;
      roughnessFactor+=.17*(twill.g-.5)-.12*thread;
      normal=bumped(normal,-vViewPosition,.00023*twill.g+.00038*thread-.00032*piping);
      if (collarUV.y < -90.) {
        metalnessFactor=.76+.21*twill.g;
        roughnessFactor=.31+.26*twill.b;
      }
    `);
  };
  return {
    attach(mesh) {
      const stand=new THREE.SkinnedMesh(g,material);
      stand.name='Shirt facing';
      stand.bind(mesh.skeleton,mesh.bindMatrix);
      stand.receiveShadow=mesh.receiveShadow;
      mesh.add(stand);
      return stand;
    },
    dispose() {
      g.dispose();
      material.dispose();
    },
  };
}
