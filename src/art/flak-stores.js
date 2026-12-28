/** M21 rampart pallet and long gun-barrel cases. The original Geo
 * batches still define every measured triangle. Keep the same mesh
 * count and transforms, right down to the planks beneath the load. */
import { Freight, freightFinish } from './freight.js';
import { appendCases } from './freight-cases.js';

function latch(iron, x, y, z) {
  iron.board(x, y, z+.004, .042,.064,.008, 1,.70,true);
  iron.board(x, y+.014, z+.011, .048,.013,.006, 0,.91,true);
  iron.board(x, y-.011, z+.012, .016,.026,.008, 1,.63,true);
}

function pallet(load, w, d, cases) {
  const { timber, planks, iron } = load;
  const depth = d - .4, back = -d/2;
  for (const z of [back+.1, -.2, back+depth-.1]) {
    timber.board(0,.04,z, w,.08,.1, 0,.55);
  }
  // Nine original slats. Even spacing keeps the last one on the runners.
  for (let i = 0; i < 9; i++) planks.board((i-4)*(w-.17)/8,.095,-.2, .15,.03,depth, 2,.69+i%3*.08);
  // Fold the carrying handles into the ends of the boxes. The first
  // six lids now meet the second row without a handle piercing its base.
  for (let row = 0; row < 2; row++) for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) {
    const x = -w/2+.26+i*.46, y = .11+row*.275, z = back+.23+j*.34;
    cases.push({ x, y, z, w:.42, d:.30, h:.275, rot:0 });
    latch(iron, x, y+.185, z+.145);
  }
  // Spare magazines beside the pallet, pressed ribs and feed lips.
  for (let i = 0; i < 4; i++) {
    const x = -w/2+.235+i*.2, z = d/2-.19;
    iron.board(x,.156,z, .07,.312,.22, 1,.33,true);
    iron.board(x,.316,z, .075,.008,.226, 2,.6,true);
    for (const side of [-1,1]) for (const p of [-.055,0,.055]) {
      iron.board(x+.038*side,.157,z+p, .006,.265,.016, 1,.46,true);
    }
  }
}

function longCases(load, w, cases) {
  for (const side of [-1,1]) {
    load.timber.board(side*w*.3,.035,0, .1,.07,.6, 2,.61);
    const z = side*.15;
    cases.push({ x:0, y:.07, z, w:w-.05, d:.24, h:.23, rot:0 });
    for (const sign of [-1,1]) latch(load.iron, sign*w*.17, .218, z+.12-.01*(.24/.58));
  }
}

export function flakStores(group, o, rand, isPallet) {
  const load = { timber:new Freight(), paint:new Freight(), iron:new Freight() }, cases = [];
  if (isPallet) {
    load.planks = new Freight();
    pallet(load, o.w ?? 1.6, o.d ?? 1.2, cases);
  } else longCases(load, o.w ?? 1.8, cases);
  appendCases(load.paint, cases, rand);
  const c = Math.cos(o.rot ?? 0), s = Math.sin(o.rot ?? 0);
  for (const mesh of group.children) {
    const f = load[mesh.name.slice(mesh.name.lastIndexOf(':')+1)];
    for (let i = 0; i < f.p.length; i += 3) {
      for (const vec of [f.p, f.n]) {
        const x = vec[i], z = vec[i+2];
        vec[i] = c*x - s*z; vec[i+2] = s*x + c*z;
      }
      f.p[i] += o.x;
      f.p[i+2] += o.z;
      if (f === load.paint) {
        f.colour[i] *= .46;
        f.colour[i+1] *= .78;
        f.colour[i+2] *= .83;
      }
    }
    f.finish(mesh);
    mesh.material = freightFinish('fir');
  }
  return group;
}
