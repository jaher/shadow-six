// The two public slips at the central basin. Measure down each slope
// from the *street* edge of S1 and S2, not from the rasterized wet cells.
const smooth = (a,b,x) => {
  const t = Math.min(1, Math.max(0,(x-a)/(b-a)));
  return t*t*(3-2*t);
};
const run = Math.hypot(14.5,4.2), sin = 4.2/run, cos = 14.5/run;

export function landing(x,z) {
  if (x > 43 && x < 55 && z > 104 && z < 125) {
    const dx = 53.6-x, dz = z-108.3;
    const d = dx*cos-dz*sin, u = dx*sin+dz*cos;
    const w = smooth(-1.2,-.28,u+.22*d) * smooth(run+.78,run-.16,u) *
      smooth(-.6,-.19,d) * smooth(4.64,3.6,d);
    if (w) return { d, u, w, grade:.73, nx:-cos, nz:-sin };
  }
  if (x > 24 && x < 33 && z > 97 && z < 106) {
    const u = x-26, d = z-98.2-u*.14;
    const w = smooth(-.31,.55,u) * smooth(5.31,4.45,u) *
      smooth(-.62,-.23,d) * smooth(6.42,5.52,d);
    if (w) return { d, u, w, grade:.24, nx:-.14, nz:1 };
  }
  return null;
}

export function slipGrade(x,z,old) {
  const ramp = landing(x,z);
  if (!ramp) return old;
  const { d, w, grade } = ramp;
  // A rubbed lip, a run of setts and a soft toe below the mud line.
  const r = Math.max(0,d)*grade;
  const bed = -(r*smooth(-.19,.19,r)*(1-smooth(1.04,1.37,r))+1.255*smooth(1.04,1.37,r));
  return old + (bed-old)*w;
}
