import { assert, test } from './lib.mjs';
import { sightArea, sightLabel } from '../../src/ui/sight-labels.js';
import { Messages } from '../../src/ui/messages.js';
import { Tooltips } from '../../src/ui/tooltip.js';
import { opticRadius } from '../../src/render/scope-magnifier.js';

function box(left, top, width, height) {
  return { getBoundingClientRect: () => ({left, top, right:left+width, bottom:top+height, width, height}) };
}
function scene(w,h,pane=[0,0,w,h],touch=false,packLeft=false) {
  const [left,top,width,height]=pane;
  const v={width,height,_origin:()=>({left,top}),shoulder:{eye:1}};
  const hud={game:{cameraController:v},topbar:{root:box(0,0,w,71)},messages:{line:box(308,78,665,56)},
    right:box(w-54,71,54,354),notebook:{root:box(w-52,77,48,309)},bottom:box(packLeft?0:w-334,h-224,334,224),
    knapsack:{},touch:touch?{menu:box(10,h-62,52,52),cancel:box(10,h-122,52,52),
      rotL:box(10,h-182,52,52),rotR:box(70,h-182,52,52)}:null};
  return {hud,v,area:()=>sightArea(hud,w,h)};
}
function verify(a,p,L,r) {
  assert.ok(p && p.left >= a.left && p.right <= a.right && p.top >= a.top && p.bottom <= a.bottom);
  const x=Math.max(0,p.left-L.x,L.x-p.right), y=Math.max(0,p.top-L.y,L.y-p.bottom);
  assert.ok(Math.hypot(x,y)>r*1.48+3.99);
  for (const q of a.busy) assert.ok(p.right+4<=q.left || p.bottom+4<=q.top || p.left>=q.right+4 || p.top>=q.bottom+4);
}

test('M02 accepted mark keeps its range above the shoulder sight, clear of the eye rim and active hint',()=>{
  const {v,area}=scene(1280,720), L=Object.freeze({x:710.29,y:389.14});
  for (const eye of [0,.5,1]) {
    v.shoulder.eye=eye;
    const r=opticRadius(v,66.96), a=area(), p=sightLabel(a,L,r,27,14);
    verify(a,p,L,r);
    if (!eye) assert.equal(p.bottom,L.y-1.54*r);
    const q=sightLabel({...a,range:p},L,r,96,24,true);
    verify({...a,busy:[...a.busy,p]},q,L,r);
  }
});

test('568 × 320 touch sight dismisses only the movement hint and keeps the distance centred',()=>{
  const {hud,area}=scene(568,320);
  hud.topbar.root=box(0,0,568,47);
  hud.bottom=box(338,171,230,149);
  const line=hud.messages.line=box(142,52,284,52);
  const msg={line,hud,marks:[],tags:[],until:4};
  hud.clock=1;
  hud.cursor={sightArea:null};
  line.dataset={kind:'camera-hint'};
  line.hidden=false;
  Messages.prototype.update.call(msg);
  assert.equal(line.hidden,false);
  const L={x:284,y:131.915}, r=35.52;
  for (const kind of ['camera-hint','alert','info']) {
    line.dataset.kind=kind;
    line.hidden=false;
    const a=hud.cursor.sightArea=area();
    Messages.prototype.update.call(msg);
    const p=sightLabel(a,L,r,23,12);
    verify(a,p,L,r);
    assert.equal(line.hidden,kind==='camera-hint');
    if (line.hidden) {
      assert.equal(p.left+p.right,2*L.x);
      assert.ok(p.bottom<L.y-r);
    } else {
      assert.ok(a.busy.some(b=>b.left===142 && b.top===52));
    }
  }
});

test('Fold scope labels clear touch controls, portraits, notebook and either bag corner even at a pane edge',()=>{
  for (const packLeft of [false,true]) for (const pane of [[0,0,884,734],[27,95,497,331]]) {
    const {hud,v,area}=scene(884,734,pane,true,packLeft);
    hud.messages.line=box(20,78,786,64);
    const r=opticRadius(v,65.77);
    for (const [u,t] of [[.10,.12],[.92,.18],[.52,.48],[.75,.86],[.99,.025],[.05,.95]]) {
      const a=area(), L={x:pane[0]+u*v.width,y:pane[1]+t*v.height};
      const p=sightLabel(a,L,r,103,14);
      verify(a,p,L,r);
      const q=sightLabel({...a,range:p},L,r,98,25,true);
      verify({...a,busy:[...a.busy,p]},q,L,r);
    }
  }
  assert.equal(sightLabel({left:11,top:21,right:79,bottom:89,busy:[]},{x:45,y:55},38,58,15),null);
});

test('a visible hover tag follows a moving sight, even if the pointer and the entity do not change',()=>{
  const {v,area}=scene(1280,720);
  const a=area(); a.radius=opticRadius(v,66.96);
  const cur={sightArea:a}, entity={};
  const box={hidden:true,style:{},classList:{toggle(){}},offsetWidth:83,offsetHeight:24};
  const tip={probe:()=>({key:entity,text:'SOLDIER'}),box,hud:{cursor:cur},x:450,y:310};
  const step=dt=>Tooltips.prototype.update.call(tip,dt);
  step(0);step(.2);assert.ok(box.hidden);
  for (const x of [545,1160]) {
    const L=cur._lens={x,y:380};
    step(1);
    assert.equal(box.hidden,false); assert.equal(box.style.visibility,'');
    const l=parseFloat(box.style.left), t=parseFloat(box.style.top);
    verify(a,{left:l,top:t,right:l+83,bottom:t+24},L,a.radius);
    assert.equal(l>x,x===545);
  }
});
