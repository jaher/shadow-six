/** Weathered boards on the headquarters enclosure and broken garden walls. */
import * as THREE from 'three';
import { setGameplayGeometry } from '../../engine/gameplay-geometry.js';
import { sectionBatch, fenceFinish, addPowder, driftRail } from './split-fence.js';

/**
 * Keep the authored faces for collision and measurement. The picking, door
 * gap and the ground a patrol can reach stay the same. Crooked board ends
 * on a damaged run stay well above the upper rail. No new playable gaps.
 */
export function dressYardFence(root, points, h, broken, winter) {
  if (!root.children.length) return root;
  const planks = sectionBatch(), braces = broken ? planks : sectionBatch(), rails = broken ? planks : sectionBatch();
  const snow = winter && sectionBatch();
  const tone = broken ? [.89,.81,.66] : [.55,.50,.43];
  let state = (points[0][0]*311901 + points[0][1]*17797) >>> 0;
  const rand = () => ((state = (Math.imul(1664525, state) + 1013904223) >>> 0)/4294967296);
  for (let k = 1; k < points.length; k++) {
    const [ax,az] = points[k-1], [bx,bz] = points[k], L = Math.hypot(bx-ax,bz-az);
    if (L < .01) continue;
    const tx = (bx-ax)/L, tz = (bz-az)/L;
    const here = (u,v,w) => [ax+tx*u-tz*w, v, az+tz*u+tx*w];
    const n = Math.max(1, Math.round(L/.19)), pitch = L/n, bays = Math.max(1, Math.round(L/2.4));
    const heights = [.4, h-.435];
    for (let i = 0; i < n; i++) {
      const x = (i+.5)*pitch, width = pitch*.5-.0014;
      const weather = .78+.48*rand();
      const tint = tone.map(c => c*weather);
      const t = broken ? h-.014-.075*rand() : h-.043;
      const face = (u,v,w) => here(x+u, v, w-.0345);
      const cut = [[-.105,width,.021,0,.38],[.22,width,.021,0,.73]];
      if (broken && rand()<.43) {
        // A shortened, splintered shoulder towards the garden passage.
        const shoulder = .55+.4*rand(), shift = (rand()>.5 ? 1 : -1) * width*(1-shoulder);
        cut.push([t-.072,width,.021], [t-.016,width*shoulder,.020,shift,1.27]);
      } else cut.push([t,width,.021]);
      planks.cut(face, cut, tint, rand(), rand());
    }
    for (let i = k === 1 ? 0 : 1; i <= bays; i++) {
      const u = i*L/bays, top = broken ? h-.04*rand() : h-.036;
      // Exposed ends meet the segment bounds. Boards touch one face
      // of the bearer, posts the other, the joint concealed inside.
      const post = (x,y,z) => here(u+x, y, z+.100);
      braces.cut(post, [[-.116,.071,.061,0,.4],[.25,.071,.061,0,.64],[top,.068,.06]], tone, rand(), rand());
      if (!broken && i%2 && i<bays) {
        const rise = .6*h, span = .666, len = Math.hypot(rise,span), cs = rise/len, sn = span/len;
        const raker = (x,y,z) => here(u+x, cs*y+sn*z, .764-sn*y+cs*z);
        braces.cut(raker, [[-.137,.051,.045,0,.34],[.19,.051,.045,0,.62],[len-.036,.049,.045]], tone, rand(), rand());
      }
    }
    for (const y of heights) {
      const rail = (u,v,w) => here(v,y-u,w+.013);
      rails.cut(rail, [[0,.062,.032],[L,.062,.032]], tone, rand(), rand());
    }
    if (broken) continue;
    const cap = (u,v,w) => here(v,h-.02-u,w+.028);
    rails.cut(cap, [[-.05,.026,.127],[L+.05,.026,.127]], tone, rand(), rand());
    if (snow) driftRail(snow, (u,v,w) => cap(u-.044,v-.05,w), L+.1, .122, ax, az);
  }
  const draws = broken ? [planks] : [planks,braces,rails];
  draws.forEach((batch,i) => {
    const mesh = root.children[i], refined = batch.geometry();
    setGameplayGeometry(refined, mesh.geometry);
    mesh.geometry = refined;
    mesh.material = fenceFinish();
  });
  if (snow) addPowder(root, snow);
  return root;
}

/** One segment in M16 retains a local box transform if the old wall
 * builder could not merge it. Register the box in its own frame. */
export function dressGardenWall(root, points, h) {
  const only = root.children[0];
  dressYardFence(root, points, h, true, false);
  if (only) {
    only.updateMatrix();
    only.geometry.applyMatrix4(new THREE.Matrix4().copy(only.matrix).invert());
  }
  return root;
}

/** E07's two short guards sit on the sun deck. Their gameplay fences
 * are separate. Turn the posts once at the corner and fit balusters
 * between them rather than driving duplicate posts through the boards. */
export function terraceGuards(root, runs) {
  const wood = sectionBatch(), snow = sectionBatch(), tone = [.56,.41,.31];
  for (const points of runs) {
    for (let k = 1; k < points.length; k++) {
      const [x,z] = points[k-1], [bx,bz] = points[k];
      const L = Math.hypot(bx-x,bz-z), tx = (bx-x)/L, tz = (bz-z)/L;
      const at = (d,y,w) => [x+tx*d-tz*w,y,z+tz*d+tx*w];
      const n = Math.ceil(L/1.4), span = L/n;
      for (let i = k===1 ? 0 : 1; i <= n; i++) {
        const beam = (u,v,w) => at(span*i+u,v,w);
        wood.cut(beam, [[.046,.068,.068,0,.45],[.13,.07,.07],[.88,.066,.066],
          [.97,.069,.069],[1.044,.071,.071],[1.062,.058,.058]], tone, x+z*.18,i*.723);
        snow.cut(beam, [[1.046,.065,.066],[1.077,.077,.077],[1.1,.066,.068],[1.118,.037,.042]], [.93,.98,1],x,i,true);
      }
      for (let i = 0; i<n; i++) {
        const len = span-.12;
        const rail = (u,v,w) => at(i*span+.06+v,.97-u,w);
        wood.cut(rail,[[0,.05,.05],[len,.05,.05]],tone,z,x+i*.47);
        wood.cut((u,v,w) => rail(u+.81,v,w),[[0,.04,.04],[len,.04,.04]],tone,z,x+i*.31);
        driftRail(snow, (u,v,w) => rail(u-.069,v,w),len,.053,x+i,z);
        const count = Math.round(len/.18);
        for (let j = 0; j<count; j++) {
          const t = i*span+.06+len*(j+.5)/count;
          const warm = .96+.13*Math.sin(t*88+x*5);
          wood.cut((u,v,w) => at(t+u,v,w), [
            [.189,.053,.026,0,.62],[.29,.052,.025],[.52,.038,.025],[.58,.055,.026],
            [.66,.036,.025],[.85,.051,.025],[.93,.052,.025,0,.67],
          ], tone.map(v => v*warm), t*2.7,z+t*.78);
        }
      }
    }
  }
  const mesh = new THREE.Mesh(wood.geometry(),fenceFinish());
  mesh.name = 'terrace:balusters';
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.userData.clip = false;
  root.add(mesh);
  addPowder(root,snow);
}
