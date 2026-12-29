import * as THREE from 'three';
import { EyeStage } from '../../src/render/field-eye.js';
import { B, NavGrid } from '../../src/world/grid.js';
import { LightPool, NLIGHTS } from '../../src/render/vfx/lights.js';
import { test, near, assert } from './lib.mjs';

function fixture() {
  const grid=new NavGrid(40,36), world={grid,time:1};
  const unit={x:10.25,z:10.25,y:0,world};
  const sun=new THREE.DirectionalLight(0xffeedc,3);
  sun.position.set(4,3,0);
  const hemi=new THREE.HemisphereLight(0xaccdef,0x716153,.7);
  const scene=new THREE.Scene();
  scene.environmentIntensity=1.3;
  const stage=new EyeStage({sun,hemi,scene});
  const sky=new THREE.Color();
  stage.glass={material:{uniforms:{uSky:{value:sky},uKey:{value:new THREE.Vector3()}}}};
  const camera=new THREE.PerspectiveCamera();
  camera.position.set(unit.x,1.6,unit.z);
  const view={camera,shoulder:{unit,eye:1}};
  const r={
    getViewport(){},getScissor(){},getScissorTest(){},getRenderTarget(){},
    setRenderTarget(){},setViewport(){},setScissor(){},setScissorTest(){},clearDepth(){},
    render(s,c){assert.equal(s,stage.scene);assert.equal(c,stage.camera);},
  };
  const paint=()=>stage.paint(r,view,stage.camera,1280,720);
  const cell=(i,j=20)=>grid.idx(i,j);
  return {stage,world,grid,view,paint,sky,cell};
}

test('the open-air weapon keeps world sun, sky and environment without adding lights',()=>{
  const {stage,paint,sky}=fixture();
  const {sun,hemi,scene}=stage.R;
  paint();
  near(stage.sun.intensity,sun.intensity);
  near(stage.fill.intensity,hemi.intensity);
  near(stage.scene.environmentIntensity,scene.environmentIntensity);
  near(stage.rim.intensity,.48);
  assert.ok(sky.equals(hemi.color.clone().multiplyScalar(hemi.intensity)));
  assert.equal(stage.scene.children.length,3);
  assert.equal(scene.children.length,0);
});

test('measured wall tops shade the weapon without darkening the world, changing aim or advancing on repaint',()=>{
  const {stage,paint,view,world,grid,cell}=fixture();
  grid.blockTop=new Float32Array(grid.size);
  const k=cell(23);
  grid.block[k]=B.HIGH;
  grid.blockTop[k]=2;
  const matrix=view.camera.projectionMatrix.clone();
  paint();
  near(stage.sun.intensity,3);
  grid.blockTop[k]=5;
  world.time+=1/30;
  paint();
  const partial=stage.sun.intensity;
  assert.ok(partial>.36 && partial<3);
  paint();
  near(stage.sun.intensity,partial);
  world.time+=1;
  paint();
  near(stage.sun.intensity,.36);
  assert.ok(stage.fill.intensity<.7 && stage.fill.intensity>.58*.7);
  assert.equal(stage.R.sun.intensity,3);
  assert.equal(stage.R.hemi.intensity,.7);
  assert.equal(stage.R.scene.environmentIntensity,1.3);
  assert.ok(matrix.equals(view.camera.projectionMatrix));
  grid.block[k]=B.NONE;
  view.shoulder={...view.shoulder};
  paint();
  near(stage.sun.intensity,3);
});

test('soft branches filter light, thin eaves block it and the scope samples the shooter rather than the trailing camera',()=>{
  const {stage,paint,view,world,grid,cell,sky}=fixture();
  view.shoulder.eye=0;
  view.camera.position.set(6,3,10.25);
  stage.R.sun.position.set(0,1,0);
  const row=new Map([[cell(20),[2.7,2.71]]]);
  grid.overStamp('branches',row,true);
  paint();
  near(stage.sun.intensity,3*(.12+.88*.63));
  const filtered=sky.b;
  grid.overStamp('roof',row);
  world.time+=.5;
  paint();
  near(stage.sun.intensity,.36);
  assert.ok(sky.b<filtered);
  grid.overStamp('branches',new Map(),true);
  grid.overStamp('roof',new Map());
  world.time+=.5;
  paint();
  near(stage.sun.intensity,3);
});

test('a live flash warms the grip in its own frame and cannot bleed through a measured wall or persist',()=>{
  const {world,paint,stage,grid,view,cell}=fixture();
  const uniform=()=>({value:Array.from({length:NLIGHTS},()=>new THREE.Vector4())});
  const lights=new LightPool(stage.R.scene,{uLightPos:uniform(),uLightCol:uniform()});
  world.fx={vfx:{lights}};
  const position=new THREE.Vector3(10.25,1.47,8.25);
  lights.add({pos:position,color:new THREE.Color(1,.6,.24),t0:1,dur:.08,radius:2,fn:t=>60*Math.exp(-42*t)});
  lights.update(1);
  stage.camera.rotation.y=Math.PI/2;
  view.camera.rotation.y=Math.PI/2;
  paint();
  const high=stage.rim.intensity;
  assert.ok(high>.48 && high<3);
  assert.ok(stage.rim.position.z<0 && stage.rim.color.r>stage.rim.color.b);
  // The pulse belongs to the grip. It must never turn the sun in the glass.
  near(stage.glass.material.uniforms.uKey.value.z,1.28);
  assert.ok(stage.fill.groundColor.r>stage.R.hemi.groundColor.r);
  assert.equal(lights.lights[0].intensity,60);
  assert.ok(position.equals(lights.lights[0].position));
  lights.update(1.04);
  paint();
  assert.ok(stage.rim.intensity<high && stage.rim.intensity>.48);
  grid.block[cell(20,18)]=B.HIGH;
  paint();
  near(stage.rim.intensity,.48);
  assert.ok(stage.fill.groundColor.equals(stage.R.hemi.groundColor));
  grid.block[cell(20,18)]=B.NONE;
  lights.update(1.09);
  paint();
  near(stage.rim.intensity,.48);
  assert.ok(stage.rim.position.equals(new THREE.Vector3(-.55,.4,1)));
  assert.equal(stage.scene.children.length,3);
  lights.dispose();
});

test('height bands clear a prone ray in a hollow and respond to moving trucks without touching the grid',()=>{
  const {world,grid,stage,paint,view,cell}=fixture();
  view.camera.position.y=.145;
  view.shoulder.surveyLift=.16;
  stage.R.sun.position.set(1,.08,0);
  const k=cell(23);
  const version=grid.version;
  paint();
  near(stage.sun.intensity,3);
  grid.dynamicBlock[k]=B.HIGH;
  world.time+=.5;
  paint();
  near(stage.sun.intensity,.36);
  view.camera.position.y=1.6;
  view.shoulder.surveyLift=0;
  grid.dynamicBlock[k]=B.LOW;
  world.time+=.5;
  paint();
  near(stage.sun.intensity,3);
  assert.equal(grid.version,version);
  assert.equal(grid.dynamicBlock[k],B.LOW);
  assert.equal(world._ownerH,undefined);
});

test('the live ocular reflects mission light in eye space and follows shelter',()=>{
  const {stage,paint,view,grid,cell,world}=fixture();
  const key=stage.glass.material.uniforms.uKey.value;
  paint();
  near(key.x,1.28); near(key.y,.96); near(key.z,0);
  view.camera.rotation.y=Math.PI/2;
  paint();
  near(key.x,0); near(key.y,.96); near(key.z,1.28);
  grid.blockTop=new Float32Array(grid.size);
  grid.block[cell(23)]=B.HIGH;
  grid.blockTop[cell(23)]=5;
  world.time+=1;
  paint();
  assert.ok(key.length() < .26);
  near(stage.R.sun.intensity,3);
});
