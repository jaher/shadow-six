// Four cast-iron props on the Sapper's original spine mount. Shape the
// recesses in the casting, keeping smooth normals around the raised blocks.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { fibreMap, fibreShader } from './fibre-map.js';

export function chestKit(parent,matrix) {
  const parts=[];
  const {sin,cos,PI} = Math;
  const profile=[
    [0,-50],[14,-50],[16,-48],[15,-45],[20,-43],[23,-39],[25,-34],[25,-31],
    [22,-30],[25,-29],[27,-26],[29,-19],[30,-12],[29,-9],[26,-8],[29,-7],
    [30,-3],[30,8],[29,12],[26,13],[29,14],[29,18],[26,26],[24,30],
    [20,31],[23,32],[22,36],[18,41],[13,44],[10,45],[0,45],
  ];
  const dark = 0x424437, paint = 0x595c40, steel = 0x686757;
  const places=[[87,1163,201,.37],[138,1103,169,.86]];
  for (const s of [-1,1]) for (const [x,y,z,angle] of places) {
    function add(g,hex,factor) {
      const n=g.attributes.position.count, col=new THREE.Color(hex), rgb=[];
      for (let i=0; i<n; i++) {
        const ao=factor?.[i] ?? 1;
        rgb.push(col.r*ao,col.g*ao,col.b*ao);
      }
      g.setAttribute('color',new THREE.Float32BufferAttribute(rgb,3));
      parts.push(g.rotateY(s*angle).translate(s*x,y,z));
    }
    const body = new THREE.LatheGeometry(profile.map(([r,h])=>new THREE.Vector2(r,h)),64);
    const p=body.attributes.position, shade=[];
    for (let i=0; i<p.count; i++) {
      const t=(i%profile.length), lane=Math.floor(i/profile.length)%8;
      const gap = lane===0 ? 1 : lane===1||lane===7 ? .12 : 0;
      const f=1-.10*gap;
      p.setXYZ(i,p.getX(i)*f,p.getY(i),p.getZ(i)*f);
      shade.push((1-.61*gap)*([8,14,19,24].includes(t) ? .28 : 1)*(.79+.22*p.getZ(i)/30));
    }
    body.computeVertexNormals();
    add(body,paint,shade);
    const boss = [[0,40],[11,40],[11,45],[10,48],[12,49],[12,53],[10,55],[0,55]];
    add(new THREE.LatheGeometry(boss.map(p=>new THREE.Vector2(...p)),28),dark);
    add(new THREE.TorusGeometry(11,1.25,8,28).translate(-10,39,16),steel);
    add(new THREE.CylinderGeometry(4,4,16,18).rotateX(PI*.5).translate(-6,48,6),steel);
    const strap = [[-7,54,0],[8,55,0],[21,51,0],[33,28,1],[35,4,1],[30,-17,1]];
    const path=new THREE.CatmullRomCurve3(strap.map(p=>new THREE.Vector3(...p)));
    add(new THREE.TubeGeometry(path,24,2.3,10).scale(1,1,2.6),steel);
    // Recessed brass band.
    add(new THREE.TorusGeometry(26.6,1.38,8,36).rotateX(PI*.5).translate(0,13,0),0x91713c);
  }
  const g = mergeGeometries(parts).scale(.001,.001,.001);
  const mat=new THREE.MeshStandardMaterial({vertexColors:true});
  mat.customProgramCacheKey=()=>'cast-chest-kit';
  mat.onBeforeCompile = sh => {
    sh.uniforms.fibreMap = { value:fibreMap() };
    const varyings = 'varying vec3 kitPos, kitNormal;\n';
    sh.vertexShader=varyings+sh.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nkitPos = position; kitNormal = normal;');
    sh.fragmentShader=fibreShader+varyings+sh.fragmentShader.replace('#include <normal_fragment_maps>', `
      #include <normal_fragment_maps>
      vec4 nick = triplanarFibre(kitPos*33.,projectionWeight(kitNormal));
      float scuff = smoothstep(.16,.64,nick.a);
      diffuseColor.rgb *= .4+1.2*nick.b;
      diffuseColor.rgb += vec3(.23,.21,.147)*scuff;
      metalnessFactor = .19+.69*scuff;
      roughnessFactor = .47+.32*nick.b-.26*scuff;
      normal = bumped(normal,-vViewPosition,.00032*(nick.b-.5)-.00021*scuff);
    `);
  };
  const mesh=new THREE.Mesh(g,mat);
  matrix.decompose(mesh.position,mesh.quaternion,mesh.scale);
  mesh.name='Cast iron chest kit';
  mesh.userData.noXray=true;
  mesh.receiveShadow=true;
  parent.add(mesh);
  return mesh;
}
