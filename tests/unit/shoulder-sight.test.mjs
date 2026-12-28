import * as THREE from 'three';
import { ShoulderSight, alignSight, atShoulder } from '../../src/render/shoulder-sight.js';
import { sightRifle } from '../../src/art/field-arms.js';
import { test, near, assert } from './lib.mjs';

const met = () => ({
  camera: new THREE.PerspectiveCamera(),
  shoulder: { unit:{role:'sniper',alive:true}, mix:1 },
});

test('the eyepiece belongs exclusively to the living Sniper in a settled shoulder view', () => {
  const view = met();
  assert.equal(atShoulder(view),true);
  for (const other of [null,{}, {camera:view.camera}, {...view,camera:new THREE.OrthographicCamera()},
    {...view,bulletCam:{mix: .01}}, ...[ {mix:.9999},{leaving:true},{unit:null},
      {unit:{role:'driver'}},{unit:{role:'sniper',alive:false}},
    ].map(p=>({...view,shoulder:{...view.shoulder,...p}}))]) {
    assert.equal(atShoulder(other),false);
    // No geometry, render or GL access before the view guard.
    assert.equal(ShoulderSight.prototype.draw.call(null,null,other),false);
  }
});

test('the convex glass pole projects to the pointer on desktop, fold and inset screens', () => {
  const cam = new THREE.PerspectiveCamera(47,1,.008,1.6);
  for (const [w,h] of [[1280,720],[345,818],[720,674],[881,354]]) {
    for (const [fx,fy] of [[0,0],[.1,.8],[.5,.5],[.91,.06],[1,1]]) {
      for (const t of [0,1.58,5]) {
        const x=fx*w,y=fy*h;
        alignSight(cam,w,h,x,y,49,t,true);
        const p=new THREE.Vector3(0,.095,-.098).project(cam);
        near((p.x+1)*w/2,x);
        near((1-p.y)*h/2,y);
        assert.ok(Math.abs(p.z)<1);
      }
    }
  }
});

test('receiver has parallax behind the bezel and breathing can be turned off', () => {
  const cam = new THREE.PerspectiveCamera(47,1,.008,1.6);
  const image=(x,t,sway)=>{
    alignSight(cam,1280,720,x,360,62,t,sway);
    const bolt=new THREE.Vector3(-.055,.042,.019).project(cam);
    return [(1+bolt.x)*640-x,(1-bolt.y)*360-360];
  };
  const [a,b]=image(320,0,false);
  assert.deepEqual(image(320,42,false),[a,b]);
  assert.ok(Math.abs(image(960,0,false)[0]-a)>5);
  assert.ok(Math.hypot(...image(320,1,true).map((n,i)=>n-[a,b][i]))>.4);
});

test('a depth-tested, curved live lens sits inside the hollow retaining ring', () => {
  const sight=new ShoulderSight({});
  const uniforms={ tLens:{value:'world'}, uBad:{value:0}, uC:{value:null}, uPx:{value:0}, uK:{value:1} };
  sight.setGlass(uniforms);
  sight.rifle=sightRifle();
  const {glass,rifle,camera}=sight;
  assert.equal(glass.material.uniforms.tLens,uniforms.tLens);
  assert.equal(rifle.material.isMeshStandardMaterial,true);
  for (const m of [glass,rifle]) {
    assert.ok(m.isMesh && m.material.depthWrite && m.material.depthTest && !m.material.transparent);
    m.geometry.computeBoundingBox();
    const size=m.geometry.boundingBox.getSize(new THREE.Vector3());
    assert.ok(size.z>(m===glass?.007:1.12));
  }
  for(const x of [24,640,1256]) {
    alignSight(camera,1280,720,x,360,62,0,false);
    const pick=(dx,dy)=>{
      const ray=new THREE.Raycaster();
      ray.setFromCamera({x:(x+dx)/640-1,y:dy/360},camera);
      return ray.intersectObjects([glass,rifle],false)[0]?.object;
    };
    assert.equal(pick(0,0)?.uuid,glass.uuid);
    for(const [cx,cy] of [[1,0],[0,1],[-1,0],[0,-1]]) {
      assert.equal(pick(45*cx,45*cy)?.uuid,glass.uuid);
      assert.equal(pick(74*cx,74*cy)?.uuid,rifle.uuid);
    }
  }
  sight.dispose();
  assert.equal(sight.scene.children.length,0);
});

test('no detached glass while the hand pose streams or after teardown', () => {
  const sight=new ShoulderSight({});
  sight.pending=new Promise(()=>{});
  assert.equal(sight.draw(null,met()),false);
  sight.dispose();
  assert.equal(sight.draw(null,met()),false);
});

test('the active split view alone receives the gun and depth clear, even if a render throws', () => {
  const sight=new ShoulderSight({sun:new THREE.DirectionalLight(),hemi:new THREE.HemisphereLight(),scene:new THREE.Scene()});
  const f=x=>({value:x});
  const u={ tLens:f(null), uBad:f(0), uC:f(null), uPx:f(0), uK:f(1) };
  sight.setGlass(u);
  sight.rifle=sightRifle();
  const v={...met(), rect:{x:375,y:0,w:375,h:300}};
  const vp=new THREE.Vector4(1,2,370,296),sc=new THREE.Vector4(0,1,375,299);
  const original={};
  const r={
    autoClear:true, clipped:false, active:original, rect:sc.clone(), window:vp.clone(),
    domElement:{getBoundingClientRect:()=>({width:750,height:600,left:12,top:72})},
    getDrawingBufferSize:size=>size.set(1125,900),
    getViewport(out){return out.copy(this.window);},
    setViewport(...a){a[0].isVector4?this.window.copy(a[0]):this.window.set(...a);},
    getScissor(out){return out.copy(this.rect);},
    setScissor(...a){a[0].isVector4?this.rect.copy(a[0]):this.rect.set(...a);},
    getScissorTest(){return this.clipped;},
    setScissorTest(state){this.clipped=state;},
    getRenderTarget(){return this.active;},
    setRenderTarget(rt){this.active=rt;},
    clearDepth(){
      assert.ok(this.clipped);
      assert.deepEqual(this.rect.toArray(),[375,300,375,300]);
      assert.equal(this.active,null);
    },
    render(){
      assert.deepEqual(sight.glass.material.uniforms.uEye.value.toArray(),[750,600]);
      assert.equal(u.uPx.value,135);
      throw Error('offscreen fault');
    }
  };
  assert.throws(()=>sight.draw(r,v,{x:512,y:272,sway:false},45,u),/offscreen fault/);
  assert.ok(r.autoClear && !r.clipped);
  assert.ok(r.window.equals(vp) && r.rect.equals(sc));
  assert.equal(r.active,original);
  sight.dispose();
});
