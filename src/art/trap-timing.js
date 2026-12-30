// All times are seconds after the trip tick. The last stride and heel
// release belong to the pose, even if a display frame spans several ticks.
export function panPressure({sample, pad, land}) {
  // The fitted sole rides 3.1 mm above the metal. If the gap exceeds
  // 4.5 mm allow half the 18 ms settling ramp before striking the pan.
  // Offscreen rigs can skip this measurement altogether.
  return sample == null ? land - .003 : sample + (pad > .0014 ? .009 : 0);
}

export function endStop(boot,age,jaw) {
  // A throttled model may never show the frame where the heel clears.
  const t=boot.snapAge ?? .391;
  return age>=t && (jaw>=.33 || age>=t+.04);
}
