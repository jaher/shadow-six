import { PerspectiveCamera, OrthographicCamera, Vector3 } from 'three';
import { shotTargetHeight } from '../../src/abilities/common.js';
import { alignSight, sightPoint } from '../../src/render/shoulder-sight.js';
import { aimLensCamera } from '../../src/render/scope-magnifier.js';
import { ScopeShow } from '../../src/debug/walkthrough-scope.js';
import { CursorLayer } from '../../src/ui/cursor.js';
import { raiseOverCover } from '../../src/art/unit-model.js';
import { B, NavGrid } from '../../src/world/grid.js';
import { assert, near, test } from './lib.mjs';

const level = { groundY(x,z) { return .16*x - .055*z; } };
function setup(width=1280,height=720) {
  const unit = { role:'sniper', x:3, z:24, alive:true };
  const camera = new PerspectiveCamera(42,width/height,.04,150);
  camera.position.set(4,2.2,28);
  camera.lookAt(3,2,0);
  camera.setViewOffset(width,height,-width*.03,height*.07,width,height);
  camera.updateMatrixWorld();
  return {
    camera, shoulder:{unit,mix:1}, width,height,
    _origin:()=>({left:17,top:83}),
    contains:()=>true,
    worldToScreen(x,y,z) {
      const p = new Vector3(x,y,z).project(camera);
      return {x:17+(.5+.5*p.x)*width,y:83+(.5-.5*p.y)*height,visible:Math.abs(p.x)<1 && Math.abs(p.y)<1};
    },
  };
}

test('the barrel leads to the wire at each sight setting in portrait, desktop and an inset pane', () => {
  for (const [width,height] of [[1280,720],[844,710],[340,762],[347,300]]) {
    const eye = new PerspectiveCamera(47,1,.008,1.6);
    const pixel = (y,z) => {
      const p = new Vector3(0,y,z).project(eye);
      return [(1+p.x)*width/2,(1-p.y)*height/2];
    };
    for (const [u,v] of [[.08,.91],[.93,.12],[.5,.5]]) {
      const x=u*width, y=v*height;
      for (const range of [2.63,6,12,28.01,40.99,45]) for (const t of [0,.34,1,3.75]) {
        alignSight(eye,width,height,x,y,72,t,true,range);
        for (const [h,z] of [[.028,range],[.095,-.098]]) {
          const [dx,dy] = pixel(h,z);
          near(dx,x);
          near(dy,y);
        }
        const rear=pixel(.028,-.045), muzzle=pixel(.028,.83), front=pixel(.095,.245);
        for (const p of [front,muzzle,rear]) near(p[0],x);
        assert.ok(rear[1]>muzzle[1] && muzzle[1]>y && front[1]<y);
      }
    }
  }
});

test('the physical magnifier puts the actual hit under its wire across slope, stance, barrel and tanker', () => {
  for (const [w,h] of [[1280,720],[884,734],[375,720]]) {
    const v = setup(w,h);
    const lens = new PerspectiveCamera();
    for (const t of [{ kind:'enemy' }, { kind:'enemy',isLow:true }, { kind:'vehicle' }, { interactKind:'barrel' }]) {
      const a = { ...t, x:3, y:1.52, z:2 };
      const p = sightPoint(v,level,a);
      aimLensCamera(lens,v.camera,v,p.x,p.y,65);
      const target = new Vector3(a.x,level.groundY(a.x,a.z)+a.y+shotTargetHeight(a),a.z).project(lens);
      near(target.x,0);
      near(target.y,0);
    }
    assert.equal(sightPoint(v,level,{x:400,y:0,z:-7}),null);
    v.camera = new OrthographicCamera();
    assert.equal(sightPoint(v,level,{x:3,y:2,z:13}),null);
  }
});

test('live glass follows a valid moving mark without steering the pointer, a forbidden pick or overview', () => {
  const cc=setup(), source=cc.shoulder.unit, tgt={kind:'enemy',x:2.9,y:.7,z:1};
  const pos=Object.freeze({x:621,y:356,over:true});
  let blocked=false, calls=0;
  const input={targeting:{def:{},commando:source},resolveTarget(_d,x,y,c){
    assert.equal(x,pos.x); assert.equal(y,pos.y); assert.equal(c,source);
    calls++;
    return tgt;
  }};
  const game={cameraController:cc, input, world:level};
  const origin=globalThis.innerHeight;
  globalThis.innerHeight=720;
  try {
    const cur={pos,hud:{game},resolve:()=>({id:'scope',forbidden:blocked})};
    const read=()=>CursorLayer.prototype.lensState.call(cur);
    for (const x of [2.92,3.45]) {
      tgt.x=x;
      const point=sightPoint(cc,level,tgt), L=read();
      near(L.x,point.x); near(L.y,point.y);
      assert.equal(L.target,tgt);
    }
    blocked=true;
    assert.equal(read().x,pos.x);
    blocked=false;
    cc.shoulder.mix=.96;
    assert.equal(read().y,pos.y);
    cc.bulletCam={mix:.01};
    assert.equal(read(),null);
    assert.equal(calls,4);
  } finally {
    if (origin==null) delete globalThis.innerHeight;
    else globalThis.innerHeight=origin;
  }
});

test('a settled replay cue finishes on the same live point before firing at each speed', () => {
  for (const k of [1,.73,.55]) {
    const cc=setup(), target={kind:'enemy',x:3,y:.2,z:1};
    const wk={game:{cameraController:cc},pacer:{turbo:false}};
    const seg={kind:'first',target,from:{x:120,y:50},s0:0,T:k,sShot:1.5*k,seed:.5};
    const state={on:true,seg,wk,sniper:cc.shoulder.unit,world:level,s:1.45*k,k};
    const p=sightPoint(cc,level,target);
    const mark=ScopeShow.prototype.lens.call(state);
    near(mark.x,p.x); near(mark.y,p.y);
    assert.equal(mark.target,target);
    assert.equal(state.s,1.45*k);
  }
});

test('the prone bore clears a parapet from a knee and stays low across an open sightline', () => {
  const grid = new NavGrid(16,12);
  const unit = { x:2, z:5, y:0, world:{grid}, stance:'crawl', currentActionTarget:{x:14,z:5} };
  const k = 10*grid.cols+11;
  assert.equal(raiseOverCover(unit),false);
  grid.block[k]=B.LOW;
  assert.equal(raiseOverCover(unit),true);
  assert.equal(grid.sightLine(2,5,14,5,{eyeY:1.05,targetY:1.4,targetLow:true,lowCover:'height'}),true);
  assert.equal(grid.block[k],B.LOW);
  assert.equal(unit.stance,'crawl');
  grid.block[k]=B.FENCE;
  assert.equal(raiseOverCover(unit),false);
  grid.block[k]=B.LOW;
  unit.vehicle={};
  assert.equal(raiseOverCover(unit),false);
});
