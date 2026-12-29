// The mess tin, shelter sheet, carrier and cape each share one assembled mesh.
// Dimensions in millimetres, Y is the length of the folded shelter sheet.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { softBox } from '../../surface.js';
import { fibreMap, fibreShader } from '../../fibre-map.js';

const items = new Map();
let finish;
function material() {
  const m = new THREE.MeshStandardMaterial({vertexColors:true});
  m.onBeforeCompile = s => {
    s.uniforms.fibreMap = {value:fibreMap()};
    const frame = 'varying vec3 itemPos, itemNormal; varying float finishKind;\n';
    s.vertexShader = frame+'attribute float itemKind;\n'+s.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nitemPos=position; itemNormal=normal; finishKind=itemKind;');
    s.fragmentShader = frame+fibreShader+s.fragmentShader.replace('#include <normal_fragment_maps>',`
      #include <normal_fragment_maps>
      vec3 w=projectionWeight(itemNormal);
      vec4 marks=triplanarFibre(itemPos*6.6,w);
      float wear=marks.b-.5;
      float relief=marks.g-.5;
      if (finishKind<.5) {
        // Splinter-pattern greens and umber on rain-streaked canvas.
        vec2 st=vec2(itemPos.y,itemPos.x-.64*itemPos.z);
        float phase=24.*st.y+sin(32.*st.x)*.34;
        float stripe=.5+.5*cos(6.283185*phase)*(1.-smoothstep(.16,.45,fwidth(phase)));
        float green=smoothstep(.45,.56,marks.r+.26*stripe);
        float tan=smoothstep(.59,.71,marks.b+.13*(1.-stripe));
        diffuseColor.rgb*=mix(vec3(.80,.89,.78),vec3(1.22,.98,.77),tan);
        diffuseColor.rgb*=1.17-.39*green+.41*wear+.19*relief;
        roughnessFactor=.85+.17*wear;
      } else if (finishKind<1.5) {
        diffuseColor.rgb*=1.+.7*wear+.14*relief;
        roughnessFactor=.62+.19*wear;
      } else if (finishKind<2.5) {
        diffuseColor.rgb+=.073*marks.a;
        metalnessFactor=.53+.23*marks.r;
        roughnessFactor=.48+.34*wear;
      } else {
        float grain=texture2D(fibreMap,itemPos.xy*vec2(16.,2.)).r;
        diffuseColor.rgb*=.72+.5*grain+.24*wear;
        roughnessFactor=.67+.18*wear;
      }
      normal=bumped(normal,-vViewPosition,.00015*relief+.0002*wear);
    `);
  };
  return m;
}

// A folded cape on the chest strap. The flap curls back over the
// lower fold. Model its edge in the same closed skin, so even from
// behind there are no exposed ends or coincident strips to flicker.
function envelope() {
  const rim = [[0,1],[.56,1],[.85,.95],[.96,.74],[1,.03],[.97,-.73],[.85,-.94],[.56,-1],
    [0,-1],[-.56,-1],[-.85,-.94],[-.97,-.73],[-1,.03],[-.96,.74],[-.85,.95],[-.56,1]];
  // Height, half-width, back and front depths, edge wear.
  const rows = [
    [-37,41,5,4,1],[-35,46,10,8,1.13],[-31,49,13,11,1],[-15,50,14,12,1],
    [-6,49,14,11,.88],[-3,48,14,10,.56],[-2,49,14,13,.89],[0,50,14,14,1.24],
    [2,50,14,14,1],[21,50,15,14,1.05],[31,49,14,12,1],[35,46,11,9,1.17],[37,40,5,5,1]
  ];
  const p=[],uv=[],faces=[],n=rim.length;
  rows.forEach(([y,w,back,front],i)=>{
    for (const [x,z] of rim) {
      const sag=(1-x*x)*Math.max(0,z)*(1-Math.min(1,Math.abs(y)/30));
      p.push(x*w,y-2*sag,z*(z>0 ? front : back));
      uv.push(x*.5+.5,y/75+.5);
    }
    if (!i) return;
    for (let j=0;j<n;j++) {
      const a=(i-1)*n+j, b=(i-1)*n+(j+1)%n;
      faces.push(a,b,b+n,a,b+n,a+n);
    }
  });
  for (const top of [false,true]) {
    const center=p.length/3, start=top ? (rows.length-1)*n : 0;
    p.push(0,top ? 37.5 : -37.5,0);
    uv.push(.5,top ? 1 : 0);
    for (let j=0;j<n;j++) {
      const a=start+j,b=start+(j+1)%n;
      faces.push(center,top?a:b,top?b:a);
    }
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.setIndex(faces);
  g.computeVertexNormals();
  return {g,rows,n};
}

function build(kind) {
  const pieces=[];
  function add(g,tint,type) {
    const n=g.attributes.position.count,c=new THREE.Color(tint);
    const colors=new THREE.BufferAttribute(new Float32Array(3*n),3);
    for (let i=0;i<n;i++) colors.setXYZ(i,c.r,c.g,c.b);
    g.setAttribute('color',colors);
    g.setAttribute('itemKind',new THREE.Float32BufferAttribute(new Float32Array(n).fill(type),1));
    pieces.push(g);
  }
  const leather=0x49342a, iron=0x464b3c;
  const box=(w,h,d,r)=>softBox(w,h,d,r,0,1);
  const turn=(rows,sides=16)=>new THREE.LatheGeometry(rows.map(([x,y])=>new THREE.Vector2(x,y)),sides);
  if (kind==='gas_cape') {
    const {g,rows,n}=envelope();
    add(g,0x69684a,0);
    const color=g.attributes.color;
    rows.forEach((row,j)=>{
      for (let i=j*n;i<(j+1)*n;i++)
        color.setXYZ(i,color.getX(i)*row[4],color.getY(i)*row[4],color.getZ(i)*row[4]);
    });
    for (const x of [-29,29]) {
      add(new THREE.CylinderGeometry(3.1,3.9,2,10).rotateX(Math.PI/2).translate(x,7,14),iron,2);
    }
  } else if (kind==='zeltbahn') {
    const roll=turn([[0,-117],[20,-121],[36,-121],[41,-118],[43,-101],[40,-82],
      [45,-17],[43,58],[40,82],[43,107],[38,119],[19,121],[0,118]],20);
    // Soft ridges near the loose ends, cinched against two leather loops.
    const p=roll.attributes.position;
    for (let i=0;i<p.count;i++) {
      const a=Math.atan2(p.getX(i),p.getZ(i)),y=p.getY(i);
      const r=1+(.04*Math.sin(4*a+.025*y)+.018*Math.sin(7*a))*Math.min(1,Math.abs(Math.abs(y)-82)/22);
      p.setXYZ(i,p.getX(i)*r,y,p.getZ(i)*r);
    }
    roll.computeVertexNormals();
    // Lathe duplicates its UV seam. Projection has no seam, so average
    // the first and last meridians after the local canvas deformation.
    const n=roll.attributes.normal, axis=new THREE.Vector3(), last=p.count/21*20;
    for (let i=0;i<p.count/21;i++) {
      axis.fromBufferAttribute(n,i).add(new THREE.Vector3().fromBufferAttribute(n,i+last)).normalize();
      for (const j of [i,i+last]) n.setXYZ(j,axis.x,axis.y,axis.z);
    }
    add(roll,0x817952,0);
    for (const y of [-82,82]) {
      add(turn([[38,-8],[43,-7],[43,7],[38,8]],18).translate(0,y,0),leather,1);
      add(box(19,15,37,3).translate(0,y,48),leather,1);
    }
  } else if (kind==='mess_tin') {
    add(turn([[0,-47],[65,-47],[73,-39],[74,26],[77,29],[77,40],[71,45],[0,45]],18)
      .scale(1,1,.46),iron,2);
    add(box(15,99,136,5).rotateY(.32).translate(8,0,24),leather,1);
  } else {
    add(box(132,170,22,10),0x392c24,1);
    add(turn([[0,54],[13,54],[15,288],[16,314],[12,327],[0,327]],14),0x8b6038,3);
  }
  return mergeGeometries(pieces).scale(.001,.001,.001);
}

export function fieldItem(kind) {
  if (!items.has(kind)) items.set(kind,build(kind));
  const mesh = new THREE.Mesh(items.get(kind),finish ||= material());
  mesh.name='Pack '+kind;
  mesh.castShadow=mesh.receiveShadow=true;
  return mesh;
}
