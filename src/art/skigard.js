import * as THREE from 'three';
import { setGameplayGeometry } from '../engine/gameplay-geometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { sectionBatch, fenceFinish, addPowder } from './furniture/split-fence.js';
import { dressingMaterial, consolidate, rng, seedOf, boxUV } from './dressing.js';

/**
 * M3 art pass: the Norwegian roundpole fence (skigard) — pairs of upright stakes (staur) every ~1.5 m, tied with
 * withies (band) at four heights, and split poles (skier) leaning ~31° along the run, laid through each pair and
 * resting on the next, all the same way. Grey weathered timber; one merged mesh per material (two draws plus winter caps).
 * A see-through fence (`fence` type, B.FENCE footprint): a man cannot step through it, eyes see between the poles.
 * @param {number[][]} points polyline [x, z]
 * @param {{h?: number, id?: string}} o h = height of the top pole ends (default 1.25 m)
 * @returns {THREE.Group}
 */
export function buildSkigard(points, { h = 1.25, id = 'skigard' } = {}) {
  const g = new THREE.Group(); g.name = 'kit:fence:skigard';
  const R = rng(seedOf(id)), wood = dressingMaterial('logs'), band = dressingMaterial('beam');
  const stakeGeo = boxUV(new THREE.CylinderGeometry(0.04, 0.05, 1, 6), 1);
  const poleGeo = boxUV(new THREE.CylinderGeometry(0.035, 0.045, 1, 5), 1);
  const bandGeo = new THREE.TorusGeometry(0.1, 0.018, 4, 8);
  const add = (geo, mat, x, y, z, sy, rx = 0, ry = 0, rz = 0) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.scale.set(1, sy, 1); m.rotation.set(rx, ry, rz, 'YXZ');
    m.castShadow = true; m.receiveShadow = true; g.add(m); return m;
  };
  const lean = THREE.MathUtils.degToRad(40), run = h / Math.tan(lean); // horizontal reach of one pole
  for (let k = 0; k + 1 < points.length; k++) {
    const [ax, az] = points[k], [bx, bz] = points[k + 1], L = Math.hypot(bx - ax, bz - az);
    if (L < 0.5) continue;
    const ux = (bx - ax) / L, uz = (bz - az) / L, nx = -uz, nz = ux, yaw = Math.atan2(-uz, ux);
    const n = Math.max(1, Math.round(L / 1.5)), step = L / n;
    for (let i = 0; i <= n; i++) {
      if (k > 0 && i === 0) continue; // the joint's pair belongs to the previous run
      const t = i * step, x = ax + ux * t, z = az + uz * t, sh = h + 0.18 + R() * 0.12;
      for (const s of [-1, 1]) add(stakeGeo, wood, x + nx * s * 0.07, sh / 2 - 0.05, z + nz * s * 0.07, sh, (R() - 0.5) * 0.06, 0, s * 0.05);
      for (const y of [0.3, 0.72, h - 0.05]) add(bandGeo, band, x, y, z, 1, Math.PI / 2, yaw + Math.PI / 2, 0);
    }
    // the skier: from the ground at t up to the top of the pair ahead, one every ~0.32 m, all leaning the same way
    // (the run's first and last poles are cut short so nothing reaches past its end stakes)
    const lenPole = Math.hypot(run, h) + 0.2;
    for (let tm = 0.12; tm < L - 0.1; tm += 0.3 + R() * 0.06) {
      const reach = Math.min(1, (2 * Math.min(tm, L - tm)) / (Math.cos(lean) * lenPole)), side = (R() - 0.5) * 0.06;
      const x = ax + ux * tm + nx * side, z = az + uz * tm + nz * side, len = lenPole * reach;
      if (len < 0.4) continue;
      add(poleGeo, wood, x, (h / 2 + 0.02) * (tm < L / 2 ? reach : 1) + (tm < L / 2 ? 0 : (h / 2 + 0.02) * (1 - reach)), z, len, 0, yaw,
        -(Math.PI / 2 - lean) + (R() - 0.5) * 0.05);
    }
  }
  return roundPoles(consolidate(g), points, h, wood, id);
}

/** The old stake and tie clouds are still the measured geometry. The visible
 * poles are split along their length. Each one bears at a pair of uprights
 * and the withies run just below those crossings, including at cut ends. */
function roundPoles(root, points, h, wood, id) {
  const grain = sectionBatch(), snow = sectionBatch(), ties = [];
  const R = rng(seedOf(id + ':laths'));
  const loops = new THREE.TorusGeometry(.09, .012, 6, 14);
  const timber = root.children.find(m => m.material === wood);
  const withies = root.children.find(m => m.material !== wood);
  if (!timber || !withies) return root;
  const tie = (x,y,z,tx,tz,rise) => {
    const g = loops.clone(), { position, uv } = g.attributes, tint = [];
    const v = .62+.34*R(), start = R();
    for (let i = 0; i < position.count; i++) {
      const a = uv.getX(i)*Math.PI*2, b = uv.getY(i)*Math.PI*2;
      const ca = Math.cos(a), sa = Math.sin(a), wire = .012*Math.cos(b);
      // A cord runs straight between the two staur and bends round
      // their far sides. Keep it in contact as the poles taper.
      const u = (.050+wire)*ca, w = -(.050+wire)*sa - .078*THREE.MathUtils.clamp(sa*3,-1,1);
      position.setXYZ(i,x+tx*u-tz*w,y+.012*Math.sin(b)+u*rise,z+tz*u+tx*w);
      // Use the derivative of the same curve for a continuous seam.
      const nx = ca*(Math.abs(sa)*3 < 1 ? 1+.078*3/(.050+wire) : 1);
      const m = Math.cos(b)/Math.hypot(nx,sa);
      // Incline the withy under its bearing. Shear the normal
      // by the inverse transpose of the same local transform.
      const dy = Math.sin(b), du = nx*m-rise*dy, dw = -sa*m;
      const inv = 1/Math.hypot(du,dy,dw);
      g.attributes.normal.setXYZ(i, (tx*du-tz*dw)*inv, dy*inv, (tz*du+tx*dw)*inv);
      uv.setXY(i, uv.getY(i)*.08, start+uv.getX(i)*.7);
      tint.push(v*.27,v*.20,v*.13);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(tint,3));
    ties.push(g);
  };
  for (let k = 1; k < points.length; k++) {
    const [ax,az] = points[k-1], [bx,bz] = points[k], L = Math.hypot(bx-ax,bz-az);
    if (L < .5) continue;
    const tx = (bx-ax)/L, tz = (bz-az)/L;
    const local = (u,v,w) => [ax+tx*u-tz*w, v, az+tz*u+tx*w];
    const count = Math.max(1, Math.round(L/1.5)), step = L/count;
    const crossing = Array.from({ length: count+1 }, () => []);
    // Each full pole spans one and a half bays. Three starts per
    // bay put four bearings at each pair and link every pair to the
    // next with at least one shared spar. Match the crossing heights
    // of both halves wherever the fence turns at a lashed joint.
    const slope = (h+.046)/(1.5*step);
    for (let n = -4; n < count*3; n++) {
      let start = (n+.22)*step/3, rise = slope;
      if (start > 0 && start+1.5*step < L) {
        start += (R()-.5)*.041;
        rise *= .982+.036*R();
      }
      const u0 = Math.max(0, start), u1 = Math.min(L, start+(h+.046)/rise);
      if (u1-u0 < .1) continue;
      const base = -.046+(u0-start)*rise;
      const sn = 1/Math.hypot(1,rise), cs = rise*sn, len = (u1-u0)/sn;
      const bearing = Math.min(count, Math.ceil(u0/step));
      for (let j = bearing; j <= count && j*step <= u1+.001; j++) {
        const y = base+(j*step-u0)*rise;
        if (y > .09 && (j || k===1)) crossing[j].push([y,rise]);
      }
      const rod = (x,y,z) => local(u0+cs*x+sn*y, base+cs*y-sn*x, z);
      const dry = .46+.24*R();
      grain.cut(rod, [[0,.046,.043,0,u0 ? .43 : .98],
        [len*.55,.041,.041,(R()-.5)*.008],[len,.034,.039,0,1.11]],
        [dry,dry*.81,dry*.64],R(),R(),true);
      if (len > .7 && R() < .63) {
        const mount = (x,y,z) => rod(x-.041+.011*y/len,y,z);
        const end = len-.06;
        snow.cut(mount, [[.034,.009,.014],[end*.45,.025,.036],[end*.87,.019,.028],[end,.007,.011]], [.89,.96,1],R(),R(),8);
      }
    }
    for (let i = k===1 ? 0 : 1; i <= count; i++) {
      const at = i*step;
      for (const side of [-1,1]) {
        const t = h+.087+R()*.13, tilt = (R()-.5)*.014;
        const post = (x,y,z) => local(at+x+tilt*y,y,z+.078*side);
        grain.cut(post,[[-.08,.048,.045,0,.4],[.21,.047,.044,0,.81],
          [t-.013,.041,.041],[t,.037,.038,0,1.17]], [.47,.36,.29],R(),R(),true);
        snow.cut(post,[[t-.005,.036,.042],[t+.016,.041,.043],[t+.043,.019,.018]], [.97,1,1],R(),R(),10);
      }
      for (const [y,rise] of crossing[i]) tie(ax+tx*at,y-.048,az+tz*at,tx,tz,rise);
    }
  }
  if (!ties.length) return root;
  for (const [m, next] of [[timber,grain.geometry()], [withies,mergeGeometries(ties)]]) {
    setGameplayGeometry(next,m.geometry);
    m.geometry = next;
    m.material = fenceFinish();
  }
  addPowder(root,snow);
  return root;
}
