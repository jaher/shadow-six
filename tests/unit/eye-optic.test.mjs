// The physical eyepiece, the finite-range bore and the cropped world
// have to agree on one ray throughout the reversible shoulder zoom.
import { PerspectiveCamera, Scene, Vector2, Vector3 } from 'three';
import { EYE_POWER } from '../../src/engine/rifle-mount.js';
import { ScopeMagnifier, SCOPE, opticRadius } from '../../src/render/scope-magnifier.js';
import { alignSight, blockedQuadrant } from '../../src/render/shoulder-sight.js';
import { test, near, assert } from './lib.mjs';

function fixture(width,height) {
  const main=new PerspectiveCamera(58.5,width/height,.08,116);
  main.position.set(33,5,41);
  main.rotation.set(-.16,.47,0,'YXZ');
  main.updateMatrixWorld(true);
  const render={ scene:new Scene(), renderer:{ getPixelRatio:()=>2 }, presetName:'low' };
  const lens=new ScopeMagnifier(render);
  const origin={left:49,top:31};
  const view={width,height,camera:main,_origin:()=>origin,shoulder:{eye:0}};
  lens._renderWorld=()=>0;
  lens._composite=()=>{};
  return {lens,render,view,main,origin};
}

test('Eye relief preserves the aim ray and scale at the centre and pane edges',()=>{
  const gun=new PerspectiveCamera(47,1,.008,1.6);
  assert.equal(opticRadius({},46),46);
  for (const [width,height] of [[1280,720],[884,734],[390,844],[270,312]]) {
    const {lens,view,main,origin}=fixture(width,height);
    for (const offset of [true,false]) {
      if (offset) main.setViewOffset(width*1.7,height*1.75,width*.17,height*.37,width,height);
      else main.clearViewOffset();
      for (const [fx,fy] of [[.03,.12],[.5,.5],[.93,.9]]) {
        const x=width*fx, y=height*fy;
        const aim={x:x+origin.left,y:y+origin.top,radius:48,time:1.7};
        for (const t of [0,.1,.73,1,.46,0]) {
          view.shoulder.eye=t;
          lens.frame(aim,{view});
          const radius=opticRadius(view,48);
          near(radius,48+t*(Math.max(48,.218*Math.min(width,height))-48));
          const power=2+(EYE_POWER-2)*t;
          near(lens.uniforms.uK.value,1/(1+SCOPE.margin*(1-t)+SCOPE.eyeMargin*t));
          for (const distance of [1,5.5,17,35]) {
            alignSight(gun,width,height,x,y,radius,aim.time,true,distance,0,0,t);
            for (const point of [new Vector3(0,.095,-.098),new Vector3(0,.028,distance)]) {
              point.project(gun);
              near((point.x+1)*width/2,x);
              near((1-point.y)*height/2,y);
            }
            for (const [a,b] of [[0,0],[.27,-.61],[-.34,.15]]) {
              const point=new Vector3(2*(x+a*radius/power)/width-1,1-2*(y+b*radius/power)/height,0)
                .applyMatrix4(main.projectionMatrixInverse);
              point.multiplyScalar(-distance/point.z).applyMatrix4(main.matrixWorld).project(lens.camera);
              near(point.x,a);
              near(point.y,-b);
            }
          }
        }
      }
    }
    lens.dispose();
  }
});

test('The Low lens keeps a single target pair on repeated reversals and releases it on resize',()=>{
  const {lens,view,render}=fixture(884,734);
  const aim={x:471,y:388,radius:44};
  view.shoulder.eye=1;
  lens.frame(aim,{view});
  const {rtA,rtB}=lens;
  assert.equal(lens.size,512);
  let disposed=0;
  for (const rt of [rtA,rtB]) rt.addEventListener('dispose',()=>disposed++);
  for (let i=0;i<15;i++) for (const eye of [.87,.5,.25,0,.04,.7,1]) {
    render.renderer.getPixelRatio=()=>eye>.5 ? 1.5 : 1;
    view.shoulder.eye=eye;
    lens.frame(aim,{view});
    assert.equal(lens.rtA,rtA);
    assert.equal(lens.rtB,rtB);
  }
  assert.equal(disposed,0);
  view.width=300;
  aim.x=153;
  view.shoulder.eye=0;
  lens.frame(aim,{view});
  assert.equal(disposed,2);
  assert.ok(lens.size<512);
  lens.dispose();
});

test('No-shot marker clears the Fold bag and respects a split pane and offset canvas',()=>{
  const out=new Vector2(), canvas={left:55,top:32};
  const area={left:55,top:32,right:939,bottom:766,busy:[{left:705,right:939,top:635,bottom:766}]};
  blockedQuadrant(out,null,813,631,160,884,734,area,canvas);
  assert.deepEqual(out.toArray(),[-.48,.48]);
  blockedQuadrant(out,null,665,546,160,884,734,area,canvas);
  assert.deepEqual(out.toArray(),[-.48,-.48]);
  blockedQuadrant(out,{x:385,y:96,w:300,h:273},643,331,62,1280,720);
  assert.deepEqual(out.toArray(),[-.48,.48]);
  blockedQuadrant(out,null,413,220,155,884,734,area,canvas);
  assert.deepEqual(out.toArray(),[.48,-.48]);
});
