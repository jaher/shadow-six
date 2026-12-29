// Handheld controls for the two instant orders. The guarded red switch
// and telescoping whip follow the project's decoyActivator icon. Keep
// the Sapper's timber, brass bindings and black crossbar on a smaller
// housing that fits the same hand. All dimensions below are mm.
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { fibreMap, fibreShader } from './fibre-map.js';
import { softBox } from './surface.js';

function finish() {
  const mat=new T.MeshStandardMaterial({name:'Control enamel and fittings',vertexColors:true});
  mat.customProgramCacheKey=()=>'control-fittings';
  mat.onBeforeCompile=shader=>{
    shader.uniforms.fibreMap={value:fibreMap()};
    const frame='varying vec3 keyP, keyN; varying vec2 keyFinish;\n';
    shader.vertexShader=frame+'attribute vec2 finish;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      keyP=position;
      keyN=normal;
      keyFinish=finish;`);
    shader.fragmentShader=frame+fibreShader+shader.fragmentShader.replace('#include <normal_fragment_maps>',`
      #include <normal_fragment_maps>
      vec3 w=projectionWeight(keyN);
      float wood=1.-step(-.5,keyFinish.x);
      vec4 patina=triplanarFibre(keyP*mix(vec3(.021),vec3(.052,.004,.036),wood),w);
      float roundover=1.-max(max(abs(keyN.x),abs(keyN.y)),abs(keyN.z));
      float wear=clamp(.48*smoothstep(.1,.64,patina.a)+roundover*smoothstep(.43,.8,patina.b),0.,.65);
      diffuseColor.rgb*=.78+.44*patina.b+wood*(patina.r-.44);
      diffuseColor.rgb+=wear*vec3(.23,.19,.145);
      metalnessFactor=clamp(keyFinish.x+.28*wear,0.,1.);
      roughnessFactor=clamp(keyFinish.y+.2*(patina.b-.5)-.21*wear,.21,.85);
      normal=bumped(normal,-vViewPosition,.000083*(patina.b+wood*patina.r-patina.a));`);
  };
  return mat;
}

export function activator(sapper) {
  const group=new T.Group(), parts=[], mat=finish();
  const brass=[0xb79454,.77,.36], chrome=[0xb2b2ac,.84,.29], steel=[0x5d6061,.78,.43];
  const black=[0x241f1c,.06,.32], red=[0xad2418,.05,.29];
  const half=Math.PI/2;
  function add(g,[hex,metal,rough],x,y,z) {
    const c=new T.Color(hex), n=g.attributes.position.count;
    const rgb=new Float32Array(n*3),finish=new Float32Array(n*2);
    for(let i=0;i<n;i++) {
      c.toArray(rgb,3*i);
      finish[2*i]=metal;
      finish[2*i+1]=rough;
    }
    g.setAttribute('color',new T.BufferAttribute(rgb,3));
    g.setAttribute('finish',new T.BufferAttribute(finish,2));
    parts.push(g.translate(x,y,z));
  }
  function batch(name) {
    const mesh=new T.Mesh(mergeGeometries(parts),mat);
    mesh.name=name;
    for(const part of parts) part.dispose();
    parts.length=0;
    group.add(mesh);
    return mesh;
  }
  const stud=(r,h,n=16)=>new T.CylinderGeometry(r,r,h,n).rotateX(half);
  const bar=(r,h)=>new T.CylinderGeometry(r,r,h,16).rotateZ(half);
  const ball=r=>new T.SphereGeometry(r,16,10);
  const block=(w,h,d,r)=>softBox(w,h,d,r,0,1);

  // Keep the palm on the case. The raised plate clears the pad as
  // the thumb travels under the switch, away from the grip face.
  add(softBox(55,96,20.6,4.5,0,3),sapper ? [0x825634,-1,.46] : [0x747450,.18,.57],0,4,0);
  add(block(43,56,1,.46),sapper ? steel : brass,0,13,-10.57);
  add(block(56,4,21.2,1),sapper ? brass : steel,0,44,0);
  add(block(55.6,3,20.8,1),steel,0,-38,0);
  for(const x of [-17.8,17.8])for(const y of [-11,37]){
    add(stud(1.93,1),chrome,x,y,-11.28);
    add(new T.BoxGeometry(2.85,.45,.23).rotateZ(.08*x+.07*y),black,x,y,-11.82);
  }
  // Bear on the outer thumb pad. A centred rocker touches the nail at
  // every position. Recess the outer lug to seat it on the enamel case.
  const x=17.8, y=13.5;
  add(stud(6.6,2,6),sapper ? brass : chrome,x,y,-11.9);
  add(new T.TorusGeometry(3.5,.73,6,22),black,x,y,-12.96);
  add(stud(6,1.8),steel,-10,25,-11.65);
  add(new T.TorusGeometry(4.6,1.1,7,24),chrome,-10,25,-12.64);
  if (sapper) {
    for (const side of [-1,1]) {
      add(new T.CylinderGeometry(3.6,3.6,8,16),brass,16*side,55,0);
      add(new T.CylinderGeometry(5,5,3,6),brass,16*side,59,0);
    }
    add(block(15,3,2,.85),black,0,50,-9);
    add(bar(1.4,13),brass,x,y+13.2,-12.1);
  } else {
    // Two lugs guard the switch without closing over the thumb.
    for(const side of [-1,1]) add(block(2.4,10,5.8,1),chrome,x+side*8,y+7.2,-12.7);
    add(bar(1.2,16),chrome,x,y+11.2,-14.3);
    add(new T.CylinderGeometry(5,5.7,8,18),brass,16,55,1);
    let height=59;
    for(const [r,h] of [[2.8,28],[2.1,30],[1.45,31]]){
      add(new T.CylinderGeometry(r,r,h,16),chrome,16,height+h*.5,1);
      height+=h;
      add(new T.CylinderGeometry(r+.4,r+.4,1.7,16),steel,16,height-.85,1);
    }
    add(ball(3.6),chrome,16,height+1,1);
  }
  batch('control_case');
  add(stud(1.73,10),chrome,0,0,-5);
  add(ball(4.25),sapper ? black : red,0,0,-10.4);
  if(sapper) add(bar(2.55,10),black,2.2,0,-10.4);
  const key=batch('control_key');
  key.position.set(x,y,-12.4);
  const lamp=new T.Mesh(ball(3.7),new T.MeshStandardMaterial({
    color:0x640d05,emissive:0xff3818,emissiveIntensity:0,roughness:.27
  }));
  lamp.name='control_lamp';
  lamp.position.set(-10,25,-12.1);
  group.add(lamp);
  group.scale.setScalar(.001);
  return {group,key,lamp};
}
