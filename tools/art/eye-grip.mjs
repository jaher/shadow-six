// Offline landmarks in weapon-local millimetres. Side arms leave one
// hand free to plant the elbow. Long guns seat both hands.
import { Vector3 } from 'three';
import { press, makeEyeHands, shoulderGrip } from './sight-fit.mjs';
import { grasp } from '../../src/art/field-grip.js';
const v=(...p)=>new Vector3(...p);

export function hold(name) {
  const harpoon=name==='harpoon_gun', sub=name==='thompson';
  return {
    one: !harpoon && !sub,
    grasp(side) {
      if (side==='l') {
        if (sub) {
          const digit=(y,z)=>[[34,y,z],[5,y-3,z+14],[-20,y-3,z+6],[-24,y-1,z-17]];
          return {wrist:v(71,-72,165),paths:[digit(-24,259),digit(-51,262),digit(-70,262),digit(-90,265),
            [[39,-46,209],[21,-35,204],[-6,-30,206],[-24,-34,221]]]};
        }
        const h=shoulderGrip(side);
        if (harpoon) {
          h.wrist.z-=35;
          for (const path of h.paths) for (const pt of path) pt[2]-=35;
        }
        return h;
      }
      if (sub) {
        const wrap=(y,z)=>[[-27,y,z],[-3,y-3,z+14],[21,y-2,z+6],[23,y,z-16]];
        return {wrist:v(-42,-53,-88),paths:[
          [[-33,-19,23],[-26,-19,51],[-8,-20,53],[9,-19,40]],
          wrap(-46,14),wrap(-66,9),wrap(-86,5),
          [[-24,-33,-53],[0,-36,-41],[20,-30,-25],[22,-22,3]]]};
      }
      // A pistol rests in the web between index and thumb. Bring the
      // heel across the rear and curl the fingertips onto the far panel.
      // The Marine needs space for the long tail behind the same grip.
      const wrap=(y,z,depth)=>[[-31,y,z],[2,y-3,z+12],[22,y-2,z+4],[24,y,z-depth]];
      return {wrist:harpoon ? v(-42,-48,-88) : v(-14,-52,-87), paths:[
        [[-30,-9,24],[-25,-10,49],[-9,-10,58],[8,-11,46]],
        wrap(-38,27,harpoon?17:28),
        wrap(harpoon?-59:-57.5,24,harpoon?17:28),
        wrap(harpoon?-80:-77,17,harpoon?17:24),
        harpoon
          ? [[-17,-26,-55],[10,-25,-47],[24,-24,-25],[25,-12,5]]
          : [[-6,-11,-50],[13,-11,-42],[24,-15,-22],[25,-7,16]]
      ]};
    },
    elbow:side=>side==='l' ? v(193,-228,-42) : (harpoon || sub) ? v(-182,-186,-323) : v(-108,-172,-352),
    seat(p) {
      if (sub) {
        press(p,0,26,56,22,24,130,4);
        if (p.z>135) {
          const t=1-Math.min(1,Math.max(0,(95+p.y)/37));
          const u=Math.min(1,Math.max(0,(36+p.y)/26));
          press(p,0,-57,240+2*t,15+t*3.6+u,71,19.15+t*7.6+u*9,14+t*2);
          press(p,0,-62,125,26.4,64,64,26);
          press(p,0,-62,125,24.5,63.9,63.9,8);
          press(p,0,0,242,17,12,35,7);
        } else {
          const base=1-Math.min(1,Math.max(0,(76+p.y)/27));
          press(p,0,-48,-1,13.17+base*.84,55,19.3,9.3,.218);
          press(p,0,-69,-11,15,3.25,3.25,3.2);
          press(p,0,-31,21,5,7,4,4);
          press(p,0,-11,-56,15,15,34,10);
          press(p,0,-35,45,5,2,20,2);
          press(p,0,-17,35.7,4.1,11,2.4,2.4,.27);
        }
      } else if(harpoon && p.z>180) {
        press(p,0,4,307,18,24,82.5,15);
        press(p,0,30,324,17,17,324,17);
        for (const x of [-14,14]) press(p,x,48,362,5,5,284,5);
      } else {
        if (!harpoon) {
          // The heel cups the backstrap. Its long triangles need a
          // clearance envelope down past the magazine, otherwise their
          // chords cut the lower corner while the vertices clear it.
          // Fade the allowance out before the four finger pads.
          const fade=d=>Math.max(0,Math.min(d,1));
          const rim=1.75*fade((10-p.z)/12)*fade((16-p.y)/14)*fade((8-p.x)/13);
          if (rim>0) {
            press(p,0,-41,0,15.95+rim,78,22.2+rim,4+rim*.5,.218);
            press(p,0,-88,-11,14.5+rim,3+rim,23+rim,2+rim);
          }
        }
        press(p,0,-41,0,15.95,48,21.7,4,.218);
        press(p,0,-88,-11,14.5,3,23,2);
        press(p,0,-27,41,4.5,2.8,20,2.5,-.12);
        press(p,0,-8,37,5,10,4.1,4,.12);
        if (harpoon) {
          press(p,0,0,-119,15.5,17.5,126.5,14);
          press(p,0,30,324,17,17,324,17);
        } else {
          press(p,0,7,50,13,8,79,4);
          press(p,0,21,47,14.5,12.5,77,5);
        }
      }
    }
  };
}

export function gripFor(mesh,name) {
  const fit=hold(name);
  return makeEyeHands(mesh,fit);
}
