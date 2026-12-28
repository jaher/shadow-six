/**
 * Sniper scope 2× magnifier (design-spec §5.3): with the rifle armed, the glass shows a live 2× view centred on the
 * shot destination (the pointer for a free or blocked shot) in the shoulder sight only. The reticle is always near-black (never
 * red/green, user request 2026-09-30): a valid shot gets a subtle neutral highlight and the range; no shot gets a dark
 * circle-and-slash mark, greyed "NO SHOT" text and a dimmed, desaturated glass. Zoom 0.5 / 1 / 2 and the yaw options,
 * the hover name tag outside the ring, and the frame budget measured in real frames.
 * Saves tests/out/sniper-scope-{valid,invalid,zoom05,zoom1}.png.
 */
/** Lens placement in device pixels: luminance on rings at 0.85 R (inside the vignetted glass) and the free sky quadrant at 1.85 R (beyond the metal and clear of the stock),
 *  with the lens and without (assembly hidden for one frame). */
async function placement(page) {
  return page.evaluate(() => {
    const G = window.__game.game, r = G.renderer.renderer, gl = r.getContext(), inp = G.input, L = G.hud.cursor._lens;
    const pr = r.getPixelRatio(), c = r.domElement.getBoundingClientRect(), px = new Uint8Array(4);
    const ring = (k) => {
      let s = 0;
      for (let i = 0; i < 24; i++) {
        // readPixels starts at the bottom. Positive sine reaches the
        // clear sky above the rim. Below the rim is the bolt handle.
        const a = k>1 ? .3+(i/24)*1.06 : (i / 24) * Math.PI * 2;
        gl.readPixels(Math.round((L.x - c.left + Math.cos(a) * L.radius * k) * pr), Math.round((c.height - (L.y - c.top) + Math.sin(a) * L.radius * k) * pr), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        s += (px[0] + px[1] + px[2]) / 3;
      }
      return s / 24;
    };
    G.render(0, 1);
    const on = { inner: ring(0.85), outer: ring(1.85), drawn: G.scopeMagnifier.stats.drawn, size: G.scopeMagnifier.stats.size, pr, radius: L.radius };
    // The rifle now physically lowers after cancel. Compare at an
    // identical eye position with just that draw removed for one frame.
    const sight = G.scopeMagnifier.sight.scene;
    let off;
    sight.visible = false;
    try {
      G.render(0, 1);
      off = { inner:ring(.85), outer:ring(1.85) };
    } finally { sight.visible = true; }
    return { on, off };
  });
}

/** Load M2 and put the sniper within reach of an enemy with a clear shot (a test stage, not a sim). */
export async function stage(page, t) {
  const setup = await page.evaluate(async () => {
    const g = window.__game;
    await g.loadMission('m02');
    g.start();
    const G = g.game, w = G.world;
    const sn = w.commandos.find((c) => c.role === 'sniper');
    // nearest standing enemy in the open: the sniper is put 6.5 m from him with a clear line (a test stage, not a sim)
    const en = w.enemies.filter((e) => e.alive && !e.vehicle && !e.covered).sort((a, b) => Math.hypot(a.x - sn.x, a.z - sn.z) - Math.hypot(b.x - sn.x, b.z - sn.z));
    return { sn: sn.id, enemies: en.slice(0, 12).map((e) => ({ id: e.id, x: e.x, z: e.z })), snp: { x: sn.x, z: sn.z } };
  });
  t.log(JSON.stringify(setup).slice(0, 400));

  // stage: put the sniper 5.5–6.5 m from an enemy where the rifle has a clear shot
  const aim = await page.evaluate(async ({ sid, cands }) => {
    const g = window.__game, G = g.game, w = G.world, inp = G.input;
    const sn = w.entities.find((e) => e.id === sid);
    window.__openArm=(x,z,a)=>{
      const dx=Math.cos(a),dz=Math.sin(a);
      for(let off=0;off<=4;off+=.25)for(const side of [-.5,0,.5]) {
        const u=x+dx*off+dz*side,v=z+dz*off-dx*side;
        if(!w.grid.walkableAt(u,v)||w.grid.elevAt(u,v)>1)return false;
      }
      return true;
    };
    g.select([sid]);
    g.setZoom(1);
    for (const c of cands) {
      const en = w.entities.find((e) => e.id === c.id);
      for (const d of [6.5, 6, 5.5]) {
        for (let k = 0; k < 12; k++) {
          const a = (k / 12) * Math.PI * 2;
          const x = en.x + Math.cos(a) * d, z = en.z + Math.sin(a) * d;
          if (!window.__openArm(x,z,a)) continue;
          sn.x = x; sn.z = z;
          if (sn.prevX !== undefined) { sn.prevX = x; sn.prevZ = z; }
          g.centerOn((en.x + x) / 2, (en.z + z) / 2);
          g.render();
          if (!inp.targeting && !inp.beginTargeting('sniper')) return { err: 'no targeting' };
          const p = G.cameraController.worldToScreen(en.x, (en.y || 0) + 0.9, en.z);
          inp._updateTargetCursor(p.x, p.y);
          if (inp.cursor !== 'forbidden') return { id: en.id, x: p.x, y: p.y, cursor: inp.cursor, d, sx: x, sz: z };
        }
      }
    }
    return { err: 'no valid target', cursor: inp.cursor };
  }, { sid: setup.sn, cands: setup.enemies });
  t.log('aim ' + JSON.stringify(aim));
  if(!aim.err){
    await page.evaluate(installOpticSampler);
    await shoulderStage(page,t,setup,aim);
  }
  return { setup, aim };
}

/** Aim with the actual wheel transition. Preserve a tactical control and
 * record the first fully settled shoulder view, including touch staging. */
async function shoulderStage(page, t, setup, aim) {
  const a = await page.evaluate(async ({sid, id}) => {
    const g=window.__game, G=g.game, v=G.cameraController, inp=G.input;
    const man=key=>G.world.entities.find(e=>e.id===key);
    const sn=man(sid), en=man(id);
    const {shotTargetHeight} = await import('/src/abilities/common.js');
    // Independent of CursorLayer and the glass uniforms. The soldier's
    // pick point can be well below the end of the shot.
    window.__strikePixel = e => v.worldToScreen(e.x,
      G.world.groundY(e.x,e.z) + (e.y||0) + shotTargetHeight(e), e.z);
    const cur=G.hud.cursor;
    const draw=(dt=0)=>{G.render(dt,1);G.hud.update(0);};
    const pick=e=>v.worldToScreen(e.x,(e.y||0)+.9,e.z);
    const isSight=()=>!!(G.scopeMagnifier?.stats.drawn || cur._lens || cur.root.classList.contains('lens') || cur.root.dataset.cursor==='scope');
    g.centerOn(en.x,en.z); draw();
    const p=pick(en);
    cur.setAim(p.x,p.y); inp._updateTargetCursor(p.x,p.y);
    draw();
    const tactical={clean:!isSight(),cold:!G.scopeMagnifier, point:p};
    window.__lookAtTarget=(e)=>{
      const arm=v.shoulder;
      const d=Math.hypot(sn.x-e.x,sn.z-e.z);
      arm.yaw=Math.atan2(sn.x-e.x,sn.z-e.z);
      arm.pitch=Math.atan2((sn.y||0)+arm.height-(e.y||0)-.9,d);
      arm.boom=null;
      draw();
      // The shoulder arm has a lateral standoff. Centre the measured
      // target once, then leave the player and the camera fully live.
      arm.yaw+=Math.asin(.16*arm.boom/d);
      draw();
      return pick(e);
    };
    // The retreat must be on the map, on foot, with space for the boom.
    // Extending a short sightline from the quayside can put it in the sea.
    window.__farArm=()=>{
      for(let i=0;i<48;i++){
        const a=i*Math.PI/24,x=en.x+60*Math.cos(a),z=en.z+60*Math.sin(a);
        if(!window.__openArm(x,z,a))continue;
        sn.x=sn.prevX=x;sn.z=sn.prevZ=z;
        const q=window.__lookAtTarget(en);
        if(inp.resolveTarget(inp.targeting.def,q.x,q.y,sn)===en && inp.targetCursorAt(q.x,q.y)==='forbidden')return q;
      }
      throw Error('No clear 60 m staging point for '+en.id);
    };
    v.setZoom(2);v.zoomStep(1);
    let during=0;
    for(let k=0;k<15 && v.shoulder?.mix<1;k++){
      draw(.05);if(v.shoulder?.mix<1&&isSight())during++;
    }
    if(!v.shoulder||v.shoulder.mix!==1)throw Error('Sniper did not reach shoulder');
    const q=window.__lookAtTarget(en);
    inp._updateTargetCursor(q.x,q.y);
    cur.setAim(q.x,q.y);
    draw();
    await G.scopeMagnifier.sight.pending;
    draw();
    const rise = [];
    for (let n=0; n<13; n++) {
      draw(1/30);
      const eye = G.scopeMagnifier.sight;
      rise.push([v.shoulder.mount.value, eye.camera.position.x, isSight()]);
    }
    const held = pick(en);
    inp._updateTargetCursor(held.x,held.y);
    cur.setAim(held.x,held.y);
    draw();
    return {point:held,rise,reduce:!!G.hud.kit?.reducedMotion,boom:v.shoulder.boom, tactical, during, populated:!!G.scopeMagnifier.sight.hands?.isMesh, cursor:inp.cursor};
  },{sid:setup.sn,id:aim.id});
  t.log('wheel control '+JSON.stringify(a));
  t(a.tactical.clean && a.tactical.cold,'tactical targeting draws no scope, reticle, hands or extra lens pass');
  t(a.during===0,'no optic during transition');
  t(a.rise.at(-1)[0]===1 && a.rise.at(-1)[1]===0 && a.rise.at(-1)[2],'eye seats on the physical axis');
  if(!a.reduce){
    t(a.rise.some(([m,x,on])=>m>.1 && m<.9 && x>.005 && on),'camera starts beside the physical tube');
    t(a.rise.every(([m],i)=>!i || m>=a.rise[i-1][0]),'continuous mount before the shot');
  }
  t(a.populated && a.cursor!=='forbidden','real shoulder rig and clear shot');
  Object.assign(aim,a.point);
}

/** Inspect the actual colour buffer, in device pixels, along both wires.
 * Mounts and stock cover part of the image below and left of the rim. */
function installOpticSampler(){
  window.__sampleOptic=G=>{
    const S=G.scopeMagnifier?.sight, r=G.renderer.renderer, L=G.hud.cursor._lens;
    if (!L || !G.scopeMagnifier.stats.drawn) return null;
    const gl=r.getContext(), u=S.glass.material.uniforms;
    const c=r.domElement.getBoundingClientRect(), pr=r.getPixelRatio(), b=new Uint8Array(4);
    const [cx,cy]=u.uEye.value.toArray(), radius=u.uPx.value*.5;
    const point=(u,v,window=1)=>{
      let total=Infinity,rgb='';
      for(let i=-window;i<=window;i++)for(let j=-window;j<=window;j++){
        gl.readPixels(Math.floor(cx+radius*u)+i,Math.floor(cy+radius*v)+j,1,1,gl.RGBA,gl.UNSIGNED_BYTE,b);
        if (b[0]+b[1]+b[2]<total){total=b[0]+b[1]+b[2];rgb='rgb('+b[0]+', '+b[1]+', '+b[2]+')';}
      }
      return {rgb,lum:total/3};
    };
    const ink=[point(.64,0),point(-.64,0),point(0,-.69)].map(a=>a.rgb);
    const lensX=c.left+cx/pr,lensY=c.bottom-cy/pr;
    // Project the actual retaining lip. Its image shortens horizontally
    // as the eye moves off axis. Its optical axis stays on the aim point.
    const axis=S.camera.position.clone(), lip=S.rifle.geometry.getAttribute('position');
    let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
    for(let i=0;i<lip.count;i++){
      const p=axis.fromBufferAttribute(lip,i);
      if(p.z<-.1012 && p.z>=-.1026 && Math.abs(Math.hypot(p.x,p.y-.095)-.0226)<.00025){
        p.project(S.camera);
        minX=Math.min(minX,p.x);maxX=Math.max(maxX,p.x);
        minY=Math.min(minY,p.y);maxY=Math.max(maxY,p.y);
      }
    }
    axis.set(0,.095,-.098).project(S.camera);
    const ring={cx:c.left+.5*c.width*(axis.x+1),cy:c.top+.5*c.height*(1-axis.y),
      w:(maxX-minX)*c.width*.5,h:(maxY-minY)*c.height*.5};
    const ret={cx:lensX,cy:lensY,w:2*radius/pr,h:2*radius/pr};
    return {ink,mark:u.uBad.value===1,ring,ret,radius:L.radius,
      body:S.rifle?.geometry?.index.count,grip:S.hands?.geometry?.index.count, convex:S.glass?.geometry?.type,
      markInk:point(.48,-.48).lum,
      solid:S.scene.children.filter(x=>x.isMesh&&x.material.depthTest&&x.material.depthWrite&&!x.material.transparent).length};
  };
}

/** Eight drawn frames with the lens up: was the kit batches' root ever culled by the lens, and did its highlight draw
 *  every visible mesh of the target (kit and gun on the layers, one draw each)? */
function kitInLens(page) {
  return page.evaluate(() => {
    const G = window.__game.game, M = G.scopeMagnifier, r = G.renderer.renderer;
    const o = { renders: 0, kitRootCulled: 0, target: null, want: 0, kit: 0, off: 0, calls: 0 }, hide = M._hideOutside, hl = M._highlight;
    M._hideOutside = function (scene) { hide.call(this, scene); o.renders++; if (this._hid.some((x) => x.userData.lensKeep)) o.kitRootCulled++; };
    M._highlight = function (rr, root) {
      let want = 0, kit = 0, off = 0;
      root.traverseVisible((x) => { if (x.isMesh && x.material) { want++; if (x.userData.kitBatched) { kit++; if (!x.layers.test(this.camera.layers)) off++; } } });
      const c0 = r.info.render.calls;
      hl.call(this, rr, root);
      Object.assign(o, { want, kit, off, calls: r.info.render.calls - c0 });
    };
    try { for (let i = 0; i < 8; i++) G.render(0, 1); } finally { M._hideOutside = hide; M._highlight = hl; }
    o.target = M.stats.target;
    return o;
  });
}
function kitChecks(t, k, label) {
  t(k.renders > 0, `${label}: the lens rendered (${k.renders} renders in 8 frames)`);
  t.equal(k.kitRootCulled, 0, `${label}: the kit batches' root never culled by the lens`);
  t(k.kit > 0, `${label}: the target carries batched kit (${k.kit} meshes)`);
  t(k.off === 0 && k.calls === k.want, `${label}: the highlight draws all ${k.want} of his meshes, kit and gun included (${k.calls} draws, ${k.off} off the layers)`);
}

const rgb = (c) => (String(c).match(/[\d.]+/g) || [255, 255, 255]).slice(0, 3).map(Number);
const lum = (c) => { const [r, g, b] = rgb(c); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const chroma = (c) => { const v = rgb(c); return Math.max(...v) - Math.min(...v); };
const dark = (c) => lum(c) < 40 && chroma(c) < 24; // near-black, untinted

export default async function sniperScope(page, t) {
  const { setup, aim } = await stage(page, t);
  t(!aim.err, 'staged a valid sniper shot: ' + JSON.stringify(aim));
  const frames = (n = 3) => page.evaluate((k) => new Promise((res) => { let i = 0; const f = () => (++i >= k ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
  const lens = () => page.evaluate(() => {
    const G = window.__game.game, cur = G.hud.cursor, M = G.scopeMagnifier;
    G.render(0,1);
    const L = cur.lens, eye=window.__sampleOptic(G);
    return {
      drawn: !!M?.stats.drawn, target: M?.stats.target ?? null, size: M?.stats.size || 0, ms: M?.stats.ms || 0,
      lensClass: cur.root.classList.contains('lens'), bad: cur.root.classList.contains('bad'), cursor: cur.root.dataset.cursor,
      text: L?.rng.textContent || '', ringShown: !!L && !L.root.hidden && getComputedStyle(L.root).display !== 'none',
      sprHidden: getComputedStyle(cur.sprite).display === 'none',
      ink: eye?.ink||[], noShotMark: eye?.mark, eye,
      rngColor: L ? getComputedStyle(L.rng).color : '',
    };
  });

  // --- valid target: dark reticle, the enemy subtly highlighted, range read-out
  await page.mouse.move(aim.x - 30, aim.y - 30);
  await page.mouse.move(aim.x, aim.y, { steps: 3 });
  await frames(4);
  const v = await lens();
  t.log('valid ' + JSON.stringify(v));
  t(v.drawn, 'magnifier drawn while the scope is up');
  t.equal(v.cursor, 'scope', 'scope cursor');
  t(v.eye?.solid===3 && v.eye.grip>50000 && v.eye.body>75000 && v.eye.convex==='SphereGeometry','three opaque depth-tested surfaces: glass, arms and rifle');
  t(v.lensClass && v.ringShown && v.sprHidden, 'clear ring + reticle replace the opaque scope sprite');
  t(!v.bad, 'valid shot: not the no-shot state');
  t(v.ink.length > 0 && v.ink.every(dark), `reticle near-black on a valid shot (${v.ink.join(' ')})`);
  t(!v.noShotMark, 'no "no shot" mark on a valid shot');
  t(chroma(v.rngColor) < 24, `range text neutral, not tinted (${v.rngColor})`);
  t.equal(v.target, aim.id, 'the enemy under the cursor is highlighted');
  t(/^\d+ m$/.test(v.text), `range read-out "${v.text}"`);

  // --- the Germans' kit and guns are drawn batched across the platoon in a drawn frame (art/kit-batch.js): the glass
  // still shows the target's rifle and kit, glowing with him (his own meshes in the world and highlight passes), and
  // never culls the batches' root by stale bounds
  const k1 = await kitInLens(page);
  t.log('kit in lens ' + JSON.stringify(k1));
  kitChecks(t, k1, 'first target');

  // --- a second target 60+ m from the first, a few lens frames later (the sniper moved, the view with him): bounds the
  // lens cached for the batches' root at the first (world-space instances under an unmoving root) must not cull his kit
  const far = await page.evaluate(({ sid, cands, skip }) => {
    const g = window.__game, G = g.game, w = G.world, inp = G.input, sn = w.entities.find((e) => e.id === sid);
    const first = w.entities.find((e) => e.id === skip);
    for (const c of cands) {
      const en = w.entities.find((e) => e.id === c.id);
      if (!en || c.id === skip || Math.hypot(en.x - first.x, en.z - first.z) < 60) continue;
      for (const d of [6.5, 6, 5.5]) for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2, x = en.x + Math.cos(a) * d, z = en.z + Math.sin(a) * d;
        if (!window.__openArm(x,z,a)) continue;
        sn.x = x; sn.z = z; if (sn.prevX !== undefined) { sn.prevX = x; sn.prevZ = z; }
        window.__lookAtTarget(en);
        if (!inp.targeting && !inp.beginTargeting('sniper')) return { err: 'no targeting' };
        const p = G.cameraController.worldToScreen(en.x, (en.y || 0) + 0.9, en.z);
        inp._updateTargetCursor(p.x, p.y);
        if (inp.cursor !== 'forbidden') return { id: en.id, x: p.x, y: p.y, dist: Math.round(Math.hypot(en.x - first.x, en.z - first.z)) };
      }
    }
    return { err: 'no second target 60+ m away' };
  }, { sid: setup.sn, cands: setup.enemies, skip: aim.id });
  t.log('second target ' + JSON.stringify(far));
  t(!far.err, 'staged a second valid shot 60+ m from the first: ' + JSON.stringify(far));
  if (!far.err) {
    await page.mouse.move(far.x - 30, far.y - 30);
    await page.mouse.move(far.x, far.y, { steps: 3 });
    const k2 = await kitInLens(page);
    t.log('kit in lens (second target) ' + JSON.stringify(k2));
    t.equal(k2.target, far.id, 'the second enemy is the lens target');
    kitChecks(t, k2, 'second target');
  }
  // back to the first target (sniper where the stage put him, view on both, cursor on the enemy) for the checks below
  const back = await page.evaluate(({ sid, id, sx, sz }) => {
    const g = window.__game, G = g.game, w = G.world, inp = G.input, sn = w.entities.find((e) => e.id === sid), en = w.entities.find((e) => e.id === id);
    sn.x = sx; sn.z = sz; if (sn.prevX !== undefined) { sn.prevX = sx; sn.prevZ = sz; }
    window.__lookAtTarget(en);
    if (!inp.targeting) inp.beginTargeting('sniper');
    const p = G.cameraController.worldToScreen(en.x, (en.y || 0) + 0.9, en.z);
    inp._updateTargetCursor(p.x, p.y);
    return { x: p.x, y: p.y, cursor: inp.cursor };
  }, { sid: setup.sn, id: aim.id, sx: aim.sx, sz: aim.sz });
  t(back.cursor !== 'forbidden', 'back on the first target: valid shot ' + JSON.stringify(back));
  aim.x = back.x; aim.y = back.y;
  await page.mouse.move(aim.x - 30, aim.y - 30);
  await page.mouse.move(aim.x, aim.y, { steps: 3 });
  await frames(4);
  t.equal((await lens()).target, aim.id, 'the first enemy is the lens target again');

  // lens pixels straight from the canvas, right after a frame: mean RGB on a ring at half the glass radius
  // hover name tag (tooltip) sits outside the 88-px scope ring while the lens is up
  const tagShown = await page.waitForFunction(() => !!window.__game.game.hud.tooltips?.visibleText, null, { timeout: 4000 }).then(() => true, () => false);
  const tag = await page.evaluate(() => {
    const H = window.__game.game.hud, L = H.cursor._lens, bx = H.tooltips?.box, r = bx?.getBoundingClientRect();
    if (!r || bx.hidden) return null;
    const nx = Math.max(r.left, Math.min(L.x, r.right)), ny = Math.max(r.top, Math.min(L.y, r.bottom));
    return { text: bx.textContent, gap: Math.hypot(nx - L.x, ny - L.y), ring: L.radius*1.43 };
  });
  t.log('tag ' + JSON.stringify({ tagShown, tag }));
  await t.shot('sniper-scope-valid');
  t(tagShown && tag, 'enemy hover name tag shown under the scope');
  if (tag) t(tag.gap > tag.ring, `name tag "${tag.text}" outside the scope ring (${tag.gap.toFixed(1)} px > ${tag.ring.toFixed(1)} px)`);

  const lensPixels = (clear = false) => page.evaluate((clear) => {
    const G = window.__game.game, r = G.renderer.renderer, gl = r.getContext(), L = G.hud.cursor._lens;
    // Moving 60 m in perspective changes the background completely. Compare
    // the same image with just the no-shot dimming and mark switched off.
    const M=G.scopeMagnifier, draw=M._composite;
    if(clear) M._composite=(r,s,radius,view)=>draw.call(M,r,{...s,bad:false},radius,view);
    try { G.render(0,1); } finally { M._composite=draw; }
    const pr = r.getPixelRatio(), c = r.domElement.getBoundingClientRect();
    const px = new Uint8Array(4);
    let R = 0, Gs = 0, B = 0, n = 0;
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      const x = Math.round((L.x - c.left + Math.cos(a) * L.radius * 0.55) * pr), y = Math.round((c.height - (L.y - c.top) + Math.sin(a) * L.radius * 0.55) * pr);
      gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      R += px[0]; Gs += px[1]; B += px[2]; n++;
    }
    return { r: R / n, g: Gs / n, b: B / n };
  }, clear);
  const validPixels = await lensPixels();

  // --- no shot (the enemy beyond the rifle's reach): dark reticle, no-shot mark, greyed NO SHOT, dimmed glass, no highlight
  const invalidPoint=await page.evaluate(()=>window.__farArm());
  await page.mouse.move(invalidPoint.x + 1, invalidPoint.y);
  await page.mouse.move(invalidPoint.x, invalidPoint.y);
  await frames(4);
  const b = await lens();
  t.log('invalid ' + JSON.stringify(b));
  await t.shot('sniper-scope-invalid');
  t(b.drawn && b.lensClass, 'magnifier still drawn on an invalid target');
  t(b.bad, 'invalid: no-shot state');
  t(b.ink.length > 0 && b.ink.every(dark), `reticle still near-black with no shot (${b.ink.join(' ')})`);
  t(b.noShotMark && b.eye.markInk<40, 'dark "no shot" mark shown in the glass');
  t(chroma(b.rngColor) < 24 && lum(b.rngColor) < lum(v.rngColor) - 40, `NO SHOT text greyed (${v.rngColor} → ${b.rngColor})`);
  t.equal(b.target, null, 'no highlight without a shot');
  t(/^NO SHOT · \d+ m$/.test(b.text), `NO SHOT read-out "${b.text}"`);
  const pv = await lensPixels(true), pb = await lensPixels();
  const Y = (p) => 0.2126 * p.r + 0.7152 * p.g + 0.0722 * p.b, red = (p) => p.r / Math.max(1, (p.g + p.b) / 2);
  t.log('pixels ' + JSON.stringify({ pv, pb }));
  t(Y(pb) < Y(pv) * 0.9, `glass dims with no shot (${Y(pv).toFixed(1)} → ${Y(pb).toFixed(1)})`);
  t(red(pb) < red(pv) * 1.1, `no red cast on the glass (${red(pv).toFixed(2)} → ${red(pb).toFixed(2)})`);
  t(validPixels.r + validPixels.g + validPixels.b > 30, 'the glass shows the world (not black)');

  // back in reach for the zoom / yaw passes
  await page.evaluate(({ sid, x, z }) => { const sn = window.__game.game.world.entities.find((e) => e.id === sid); sn.x = sn.prevX = x; sn.z = sn.prevZ = z; }, { sid: setup.sn, x: aim.sx, z: aim.sz });
  const view = async (zoom, yaw, shot) => {
    const p = await page.evaluate(({ id, sx, sz, zoom, yaw }) => {
      const g = window.__game, G = g.game, en = G.world.entities.find((e) => e.id === id);
      const view=G.cameraController,cur=G.hud.cursor;
      view.zoomStep(-1);
      for(let k=0;k<16 && view.shoulder;k++)G.render(.05,1);
      G.cameraRig.setYaw(yaw);
      g.setZoom(zoom);g.centerOn(en.x,en.z);G.render(0,1);
      const p=view.worldToScreen(en.x,(en.y||0)+.9,en.z);
      cur.setAim(p.x,p.y);G.render(0,1);G.hud.update(0);
      if(view.shoulder || G.scopeMagnifier.stats.drawn || cur._lens || cur.current==='scope')
        throw Error('tactical zoom '+zoom+' exposes a lens '+JSON.stringify([view.shoulder?.mix,G.scopeMagnifier.stats.drawn,!!cur._lens,cur.current]));
      // The off-axis aperture must track the same target after re-entry
      // from each tactical zoom and yaw.
      view.setZoom(2);view.zoomStep(1);
      for(let k=0;k<15 && view.shoulder?.mix<1;k++)G.render(.05,1);
      const q=window.__lookAtTarget(en);
      cur.setAim(q.x,q.y);
      for (let i=0;i<14;i++) G.render(1/30,1);
      if (view.shoulder.mount.value!==1) throw Error('failed to raise the rifle after zoom');
      return view.worldToScreen(en.x,(en.y||0)+.9,en.z);
    }, { id: aim.id, sx: aim.sx, sz: aim.sz, zoom, yaw });
    await page.mouse.move(p.x + 2, p.y + 2);
    await page.mouse.move(p.x, p.y);
    await frames(4);
    const st = await lens();
    // The input stays on the pick point. The glass and the visible
    // camera converge on the exact shot destination and span 2×.
    const geo = await page.evaluate(({ id, p }) => {
      const G = window.__game.game, M = G.scopeMagnifier, cc = G.cameraController, L = G.hud.cursor._lens;
      const {x,y} = window.__strikePixel(G.world.entities.find(e=>e.id===id));
      const pointer = G.hud.cursor.pos;
      const c=cc.camera, V=M.camera.position.constructor;
      // Compare points at equal clip depth to test the actual projection.
      const point=u=>new V(2*u/cc.width-1,1-2*y/cc.height,.99).unproject(c).project(M.camera);
      const a=point(x), b=point(x+L.radius/2);
      return { cx:a.x, cy:a.y, span:b.x-a.x, wire:Math.hypot(L.x-x,L.y-y),
        pick:Math.hypot(pointer.x-p.x,pointer.y-p.y), offset:Math.hypot(x-p.x,y-p.y) };
    }, {id:aim.id,p});
    if (shot) await t.shot(shot);
    t.log(`zoom ${zoom} yaw ${yaw} ` + JSON.stringify({ st, geo, at: [Math.round(p.x), Math.round(p.y)] }));
    t(st.drawn && !st.bad && st.target === aim.id, `zoom ${zoom} yaw ${yaw}: valid, target highlighted`);
    t(geo.pick < 1.42 && geo.offset > 5, 'the pointer stays at the distinct lower pick point');
    t(geo.wire < .01, 'the wire centres on the shot to subpixel precision');
    t(Math.abs(geo.cx) < 0.08 && Math.abs(geo.cy) < 0.08, `zoom ${zoom} yaw ${yaw}: centred on the hit (${geo.cx.toFixed(3)}, ${geo.cy.toFixed(3)})`);
    t(Math.abs(geo.span - 1) < 0.01, `zoom ${zoom} yaw ${yaw}: 2× (rim at ${geo.span.toFixed(3)})`);
  };
  await view(0.5, 15, 'sniper-scope-zoom05');
  await view(1, 0, 'sniper-scope-zoom1');
  await view(2, 45, null);
  await view(1, 15, null);

  // --- the glass shows what the frame shows (water included): lens centre vs the plain frame at the cursor
  const match = async (gx, gz, label) => {
    const p = await page.evaluate(({ gx, gz }) => {
      const g = window.__game, G = g.game;
      const sn=G.input.targeting.commando;
      sn.x=sn.prevX=gx;sn.z=sn.prevZ=gz+5;
      window.__lookAtTarget({x:gx,y:-.9,z:gz});
      return G.cameraController.worldToScreen(gx, 0, gz);
    }, { gx, gz });
    await page.mouse.move(p.x + 1, p.y);
    await page.mouse.move(p.x, p.y);
    await frames(3);
    const m = await page.evaluate(({ x, y }) => {
      const G = window.__game.game, r = G.renderer.renderer, gl = r.getContext(), inp = G.input, cur = G.hud.cursor;
      const pr = r.getPixelRatio(), c = r.domElement.getBoundingClientRect();
      const read = () => {
        const px = new Uint8Array(4 * 25);
        gl.readPixels(Math.round((x - c.left) * pr) - 2, Math.round((c.height - (y - c.top)) * pr) - 2, 5, 5, gl.RGBA, gl.UNSIGNED_BYTE, px);
        const s = [0, 0, 0];
        for (let i = 0; i < 25; i++) for (let k = 0; k < 3; k++) s[k] += px[i * 4 + k] / 25;
        return s;
      };
      G.render(0, 1);
      // redraw the glass without the no-shot dimming or the sway, for a like-for-like pixel compare
      const st = { ...cur.lensState(), bad: false, sway: false, target: null };
      G.scopeMagnifier.frame(st, { view: G.cameraController, camera: G.renderer.camera, water: G.world.water?.system });
      const lens = read();
      const drawn = G.scopeMagnifier.stats.drawn;
      const sight = G.scopeMagnifier.sight.scene;
      let frame;
      sight.visible = false;
      try { G.render(0,1); frame = read(); } finally { sight.visible = true; }
      return { lens, frame, drawn };
    }, p);
    const d = Math.hypot(m.lens[0] - m.frame[0], m.lens[1] - m.frame[1], m.lens[2] - m.frame[2]);
    t.log(`${label} ` + JSON.stringify(m) + ` d=${d.toFixed(1)}`);
    t(m.drawn, `${label}: lens drawn`);
    return d;
  };
  const wet = await page.evaluate(({ x, z }) => {
    const W = window.__game.game.world.water;
    let best = null;
    for (let r = 2; r < 60 && !best; r += 2) for (let k = 0; k < 24 && !best; k++) {
      const a = (k / 24) * Math.PI * 2, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      if ((W?.depthAt?.(px, pz) || 0) > 0.8) best = { x: px, z: pz };
    }
    return best;
  }, { x: aim.sx, z: aim.sz });
  t(!!wet, 'found river water near the stage');
  if (wet) {
    const dw = await match(wet.x, wet.z, 'water');
    t(dw < 60, `water: lens matches the frame (Δ ${dw.toFixed(1)})`);
  }

  const again=await page.evaluate(({id,sx,sz})=>{
    const G=window.__game.game, sn=G.input.targeting.commando;
    sn.x=sn.prevX=sx;sn.z=sn.prevZ=sz;
    return window.__lookAtTarget(G.world.entities.find(e=>e.id===id));
  },aim);
  await page.mouse.move(again.x+2,again.y);
  await page.mouse.move(again.x,again.y);
  await frames(4);
  // --- the glass sits over the hit in device pixels (vignette inside, untouched frame outside)
  const pl = await placement(page);
  t.log('placement ' + JSON.stringify(pl));
  t(pl.on.inner < pl.off.inner - 3, 'lens drawn inside the glass circle (vignette)');
  t(Math.abs(pl.on.outer - pl.off.outer) < 2, 'frame untouched outside the glass');

  // --- a reused lens image (render over budget: the last image shifted under the cursor) shows what a fresh render
  // shows: same pixels in the glass after a 6 × 4 px cursor move, and a fresh render once the move leaves the margin
  const reuse = await page.evaluate(() => {
    const G = window.__game.game, M = G.scopeMagnifier, cur = G.hud.cursor, r = G.renderer.renderer, gl = r.getContext();
    const ctx = { view: G.cameraController, camera: G.renderer.camera, water: G.world.water?.system };
    const pr = r.getPixelRatio(), c = r.domElement.getBoundingClientRect();
    G.render(0, 1);
    const a = { ...cur.lensState(), sway: false };
    const grid = (s) => { // 7 × 7 samples over the inner glass (r < 0.55 R)
      const out = [], px = new Uint8Array(4);
      for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) {
        const x = s.x + (i / 3) * s.radius * 0.38, y = s.y + (j / 3) * s.radius * 0.38;
        gl.readPixels(Math.round((x - c.left) * pr), Math.round((c.height - (y - c.top)) * pr), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        out.push(px[0], px[1], px[2]);
      }
      return out;
    };
    M._img.ok = false;
    M.frame(a, ctx); // fresh image at a
    const pA = grid({ ...a, x: a.x + 6, y: a.y + 4 }); // control: the glass at a, read where b's will be
    const ema = M._ema, emaR = M._emaReuse;
    M._ema = 5; M._emaReuse = 0; M._age = 0; // a render "costs 5 ms": reuse
    const b = { ...a, x: a.x + 6, y: a.y + 4 };
    M.frame(b, ctx);
    const reused = M.stats.reusedNow, pReuse = grid(b);
    M._img.ok = false;
    M.frame(b, ctx);
    const fresh = !M.stats.reusedNow, pFresh = grid(b);
    M._age = 0;
    const far = { ...a, x: a.x + 30, y: a.y };
    M.frame(far, ctx); // past the margin: rendered, even over budget
    const farFresh = !M.stats.reusedNow;
    M._ema = ema; M._emaReuse = emaR;
    const diff = (p, q) => { let d = 0; for (let i = 0; i < p.length; i++) d += Math.abs(p[i] - q[i]); return d / p.length; };
    return { reused, fresh, farFresh, diff: diff(pReuse, pFresh), control: diff(pA, pFresh) };
  });
  t.log('reuse ' + JSON.stringify(reuse));
  t(reuse.reused && reuse.fresh, 'over budget the lens image is reused for a small cursor move');
  t(reuse.diff < 4, `the reused, shifted image matches a fresh render (mean |Δ| ${reuse.diff.toFixed(2)} / 255)`);
  t(reuse.control > reuse.diff + 2, `… and the move is visible in the glass (unshifted: mean |Δ| ${reuse.control.toFixed(2)})`);
  t(reuse.farFresh, 'a move past the image margin renders afresh');

  // --- budget, measured in 60 real frames (rAF-driven game frames with the scope up, not a tight loop): the lens's own
  // CPU time per frame (stats.ms, MEAN over every frame: a frame that reuses the last lens image costs only the
  // composite, one that renders costs the full pass, so the mean is the amortised cost) must stay under the 0.5 ms
  // budget (design-spec §5.3). Its GPU time (timer queries, median) is checked against the main frame render's.
  const perf = await page.evaluate(async () => {
    const G = window.__game.game, M = G.scopeMagnifier, rig = G.cameraRig, gl = G.renderer.renderer.getContext();
    const raf = () => new Promise((r) => requestAnimationFrame(r));
    const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    const T = { lens: [], full: [], main: [], gLens: [], gMain: [] }, pend = [];
    let renders = 0, reused = 0;
    const timed = (fn, key, cpuKey) => (...a) => {
      const q = ext ? gl.createQuery() : null;
      if (q) gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
      const t0 = performance.now();
      try { return fn(...a); } finally {
        if (cpuKey) T[cpuKey].push(performance.now() - t0);
        if (q) { gl.endQuery(ext.TIME_ELAPSED_EXT); pend.push([q, key]); }
      }
    };
    const oRig = rig.render, oScope = G._scopeFrame;
    rig.render = timed(oRig.bind(rig), 'gMain', 'main');
    G._scopeFrame = timed(oScope.bind(G), 'gLens', null);
    const poll = () => {
      for (let i = pend.length - 1; i >= 0; i--) {
        const [q, k] = pend[i];
        if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) continue;
        if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) T[k].push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
        gl.deleteQuery(q);
        pend.splice(i, 1);
      }
    };
    try {
      for (let i = 0; i < 5; i++) await raf();
      const r0 = M.stats.renders, u0 = M.stats.reused;
      for (let i = 0; i < 60; i++) {
        await raf();
        if (M.stats.drawn) { T.lens.push(M.stats.ms); if (!M.stats.reusedNow) T.full.push(M.stats.renderMs); }
        if (ext) poll();
      }
      renders = M.stats.renders - r0; reused = M.stats.reused - u0;
      for (let k = 0; ext && pend.length && k < 20; k++) { await raf(); poll(); }
    } finally { rig.render = oRig; G._scopeFrame = oScope; }
    const med = (a) => { const b = [...a].sort((x, y) => x - y); return b.length ? b[b.length >> 1] : null; };
    const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
    const r = { frames: T.lens.length, lens: mean(T.lens), lensMedian: med(T.lens), render: med(T.full), renders, reused, ema: M._ema, main: med(T.main), gLens: med(T.gLens), gMain: med(T.gMain), gN: Math.min(T.gLens.length, T.gMain.length), calls: M.stats.calls, size: M.stats.size };
    r.cpuRatio = r.lens / r.main;
    r.gpuRatio = r.gN >= 8 ? r.gLens / r.gMain : null;
    return r;
  });
  t.log('perf (real frames, ms; lens = mean, others medians) ' + JSON.stringify(perf));
  t(perf.frames >= 50, `lens drawn in ${perf.frames}/60 real frames`);
  t(perf.renders >= perf.frames / 4 - 1, `the glass is re-rendered at least every fourth frame (${perf.renders} renders, ${perf.reused} reuses)`);
  t(perf.lens < 0.5, `lens CPU ${perf.lens.toFixed(2)} ms a frame, amortised (one render ${perf.render?.toFixed(2)} ms, ${perf.renders}/${perf.frames} frames) < 0.5 ms budget`);
  t(perf.cpuRatio < 0.35, `lens CPU ${perf.lens.toFixed(2)} ms = ${(perf.cpuRatio * 100).toFixed(0)}% of the main render's ${perf.main.toFixed(2)} ms (< 35%)`);
  if (perf.gpuRatio != null) t(perf.gpuRatio < 0.5, `lens GPU ${perf.gLens.toFixed(2)} ms = ${(perf.gpuRatio * 100).toFixed(0)}% of the main render's ${perf.gMain.toFixed(2)} ms (< 50%)`);

  // --- scope away: no lens, nothing rendered, the plain cursor back
  const off = await page.evaluate(() => {
    const G = window.__game.game;
    G.input.cancelTargeting();
    const f0 = G.scopeMagnifier.stats.frames;
    G.render(0, 1);
    G.hud.update(0);
    return { drawn: G.scopeMagnifier.stats.drawn, frames: G.scopeMagnifier.stats.frames - f0, lens: G.hud.cursor.root.classList.contains('lens') };
  });
  t(!off.drawn && off.frames === 0 && !off.lens, 'no magnifier once the rifle is put away');
  const lowered = await page.evaluate(() => {
    const G=window.__game.game, v=G.cameraController, m=G.scopeMagnifier;
    const n=m.stats.frames;
    const trail=[];
    for(let i=0;i<13;i++) {
      G.render(1/30,1);
      trail.push(v.shoulder.mount.value);
    }
    return { trail, off:!m.stats.rifle && !m.stats.drawn, extra:m.stats.frames-n };
  });
  t(lowered.off && !lowered.extra && lowered.trail.at(-1)===0,'cancel lowers the rig without another lens pass');
  t(lowered.trail.every((m,i)=>!i || m<=lowered.trail[i-1]),'smooth release');

  // --- HiDPI / big screen: 1920×1080 CSS at DPR 2 (HUD scale 2): target sized to glass × canvas pixel ratio, placed right
  await page.evaluate(() => window.__game.game.stop()); // the first page is done: stop its loop so it does not compete with the second
  const h = t.harness, p2 = await h.newPage({ width: 1920, height: 1080 }, { deviceScaleFactor: 2 });
  try {
    await h.openGame(p2);
    const s2 = await stage(p2, t);
    t(!s2.aim.err, 'HiDPI: staged a valid shot');
    await p2.mouse.move(s2.aim.x - 20, s2.aim.y);
    await p2.mouse.move(s2.aim.x, s2.aim.y, { steps: 2 });
    await p2.evaluate(() => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res))));
    const q = await placement(p2);
    const want = await p2.evaluate(async ({ radius, pr }) => (await import('/src/render/scope-magnifier.js')).lensTargetSize(radius, pr), { radius: q.on.radius, pr: q.on.pr });
    t.log('hidpi ' + JSON.stringify({ q, want }));
    t(q.on.drawn, 'HiDPI: lens drawn');
    t.equal(q.on.size, want, `HiDPI: lens target ${q.on.size} px for glass r ${q.on.radius} CSS px at pixel ratio ${q.on.pr}`);
    t(q.on.inner < q.off.inner - 3 && Math.abs(q.on.outer - q.off.outer) < 2, 'HiDPI: glass placed over the hit in device pixels');
    const errs = h.errors(p2);
    t.equal(errs.length, 0, 'HiDPI page: no errors ' + errs.join(' | '));
  } finally {
    await p2.close().catch(() => {});
  }
}
