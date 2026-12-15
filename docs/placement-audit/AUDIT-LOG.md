# Shadow Six — Asset Placement Audit Log

Branch: `assets-placement` (based on `origin/master` `3bf77e82`).
Before/after screenshot pairs are saved outside the repository under `~/placement-audit-screenshots/<mission>/<asset>-{before,after}.png` (max 1280px wide, same camera angle and lighting per pair; no images are committed to git).

> **Environment note:** This container provides Python 3.11 + Headless Chromium 156 (WebGL2 SwiftShader) and does not have `node`/`npm` installed, so `tools/ci/check.sh` (`npm run build` / `node tests/unit/run.mjs`) cannot be executed natively here; all 3D clip audits, geometric placement checks, visual browser renders, and full real-browser solution runs (`makeDriver` + `tools/solutions/<id>.solution.mjs`) are verified directly in Headless Chromium against the live game.

---

## M01 — Baptism of Fire (Sola, Norway)
- **Status:** Already reviewed & merged on `origin/master` (`3bf77e82`, `fix/placement-m01`). Re-verified via automated 3D + geometric audit: 0 unintended static clips, 0 floating props, 0 turret clips, 0 furniture/road/unit/vehicle/alignment issues. Left untouched.

## M02 — A Quiet Blow-Up (Stamsund, Norway)
- **Status:** Already reviewed & merged on `origin/master` (`931338b3`, `fix/placement-m02`). Re-verified via automated 3D + geometric audit (0 issues) and real-browser solution replay (`WIN`, `t=1200.87s`, `o1/o2: true`, 0 detections, 0 exposures). Left untouched.

---

## M03 — Reverse Engineering (Sysendam dam, Norway)
- **Assets checked:** 88 structures (including `M03_DRESSING`), 7 street furniture items, 1 vehicle, 34 enemies, 4 commandos, dam/stairs/bunker, power station, east camp, south-bank farm tun.
- **Problems found & fixed:**
  1. **Camp wooden lamp (`norway_wood`)** in `src/missions/m03_reverse_engineering.js`: stood at `(115, 64)` jammed directly behind `cabin_2`'s back wall/snowdrift and visually skewering the `spools` cable drum. Moved to `(122.8, 66.5)` (`rot: Math.PI`) on the east verge of the camp track between `camp_barr` and `well`, illuminating the lane.
     - Pair: `~/placement-audit-screenshots/m03/lamp-camp-before.png` / `lamp-camp-after.png`
  2. **Admin wall lamp (`wall_lamp`)** in `src/missions/m03_reverse_engineering.js`: mounted at `(19.05, 70)` on `st_admin`'s east wall where its hooded shade clipped the top south corner of the `fence_switch` electrical cabinet. Moved south along the wall to `z: 70.9`, clearly separated from the switch cabinet while still firmly attached to the east siding.
     - Pair: `~/placement-audit-screenshots/m03/wall-lamp-admin-before.png` / `wall-lamp-admin-after.png`
  3. **Cabin 1 firewood stack (`logs_cab1`)** in `src/art/m03-dressing.js`: sat at `(108, 58.1)` with its west endpost right against `cabin_1`'s front doorstep. Slid 1.4 m east to `(109.4, 58.1)` under the two front windows, leaving the doorstep open and staying clear of `e10`'s patrol line.
     - Pair: `~/placement-audit-screenshots/m03/logs-cab1-before.png` / `logs-cab1-after.png`
  4. **Cabin 3 firewood stack (`logs_cab3`)** in `src/art/m03-dressing.js`: sat at `(133, 67.1)` with its west endpost right against `cabin_3`'s front doorstep. Slid 1.4 m east to `(134.4, 67.1)` under the two front windows, leaving the doorstep open and keeping >3.5 m clearance from `e7` (`x=138`) and >5 m from `e11`.
     - Pair: `~/placement-audit-screenshots/m03/logs-cab3-before.png` / `logs-cab3-after.png`
- **Verification:**
  - Re-audit: 0 static clips, 0 floating props, 0 turret clips, 0 furniture/road/unit/vehicle/alignment issues, 0 page exceptions.
  - Browser solution (as-is, no recomputation needed):
    - Plain: `WIN`, `t=2704.35s`, `o1/o2/o3: true`, 0 detections, 0 exposures, `state=won`.
    - Jitter 1: `WIN`, `t=2774.10s`, `o1/o2/o3: true`, 0 detections, 0 exposures, `state=won`.
  - Visually verified all 4 before/after pairs in Headless Chromium (`medium` preset, 1280×720).

---

## M04 — Restore Pride (Norway)
- **Assets checked:** 235 structures (including `DRESSING`), 9 raw / 12 expanded street furniture items, 8 vehicles, 59 enemies, 5 commandos, HQ villa, pier stair/shed, arch & gatehouses, level crossing, SW shore & derelict rail yard.
- **Problems found & fixed:**
  1. **Pier shed wooden lamp (`norway_wood`)** in `src/missions/m04_restore_pride.js`: stood at `(55.3, 56.6)` (`rot: -90°`), directly in front of `shed_pier`'s doorway with its arm clipping straight into `shed_pier`'s front roof eave. Moved to `(52.5, 57.5)` (`rot: 180°`), standing cleanly beside the pier stair head and lighting the jetty approach.
     - Pair: `~/placement-audit-screenshots/m04/pier-lamp-before.png` / `pier-lamp-after.png`
  2. **SW shore pine (`SW_BANK` pine #6) — reverted**: originally moved from `(56, 101)` to `(52.5, 106.5)` in `ba98d8d0`, then reverted back to `(56, 101)` because `(56, 101)` is an intentional dropped-in-water regression fixture asserted by `tests/unit/veg-water.test.mjs` (the engine already drops it at load time so nothing renders in the water).
- **Verification:**
  - Unit tests: `veg-water.test.mjs` 7/7, `art-m04.test.mjs` 14/14, `line-extras.test.mjs` 12/12.
  - Browser solution (as-is, no recomputation needed): `WIN`, `t=2115.53s`, `o1/o2/o3: true`, 0 detections, 0 exposures, `state=won`.
  - Visually verified `pier-lamp` before/after pair in Headless Chromium (`medium` preset, 1280×720).
  - Navcache note: `m04` `NavGrid` is unchanged (`block: false` visual-only move); `m04.print.json` `rec.data` requires `node tools/solutions/navcache.mjs m04` on Node 24 (not installed in container).

---

## M05 — Blind Justice (Herdla, Norway)
- **Assets checked:** 160 structures (including `DRESSING`, `M05_DRESSING`, `M05_SUMMIT`), 10 street furniture items, 2 vehicles (cablecar + truck), 26 enemies, 2 commandos, village cabins, lower & upper cablecar stations, summit radar & barracks, south stone hut & mined field.
- **Problems found & fixed:**
  1. **Lower station sign (`SEILBAHN ZUTRITT VERBOTEN`) & wooden lamp (`norway_wood`) — user-ordered revert**: moved in `6ce29b4a`, then reverted per user review (`"The post was in the right spot"`, also restoring `tests/unit/line-extras.test.mjs` boot-track clearance): `SEILBAHN` sign back at `(26.1, 81)` `rot: deg(-30)` and lower-station lamp back at `(26.5, 89.4)` `rot: deg(45)`.
     - Pair (current vs restored): `~/placement-audit-screenshots/m05/lower-station-revert-before.png` / `lower-station-revert-after.png`
  2. **South stone hut (`h8`) lamp (`norway_wood`)** in `src/missions/m05_blind_justice.js`: stood at `(43.2, 109.3)` (`rot: -90°`) with its north-pointing arm clipping `h8`'s SE roof eave. Moved slightly SE to `(43.8, 109.8)` and rotated to `0°` (arm reaching east over the path).
     - Pair: `~/placement-audit-screenshots/m05/h8-lamp-before.png` / `h8-lamp-after.png`
  3. **Summit radar lamp (`norway_wood`)** in `src/missions/m05_blind_justice.js`: stood at `(97.5, 34)` (`y: 16`, `rot: 180°`) with its west-pointing arm reaching over the radar railing and clipping the radar operator cabin. Moved 1.7 m east to `(99.2, 34.5)` (`rot: 90°`) between the radar platform and `radar_hut`.
     - Pair: `~/placement-audit-screenshots/m05/radar-lamp-before.png` / `radar-lamp-after.png`
  4. **Summit Würzburg radar dish (`radar_dish_a_snow`) dark stain** in `src/art/building-fixups.js`: the `snow_bowl` sub-mesh inside `kit:snow` had inverted front-sheet winding so Cycles baked 0.0 black AO onto its visible face, creating a large dark blotch across the lower half of the dish. Added load-time fixup `dropRadarSnowBowl` (`fixRadarDish` in `applyAssetFixups`, all 3 LODs) to strip the two broken `snow_bowl` sheets while keeping all emplacement/steps/turntable/cabin/feed snow and leaving size, position, orientation, collision, and GLB binary (`snow-winding.test.mjs`) unchanged. Checked all other missions: only M05 (`radar_dish_a_snow`) and M09 (`radar_dish_a`, verified clean with no `snow_bowl`) use Würzburg dishes.
     - Pair: `~/placement-audit-screenshots/m05/radar-dish-before.png` / `radar-dish-after.png`
- **Verification:**
  - Unit tests: `art-m05.test.mjs` 14/14 (includes new 3-LOD `radar_dish_a_snow` test), `line-extras.test.mjs` 12/12.
  - Browser solution (as-is, no recomputation needed): `WIN`, `t=946.45s`, `o1/o2/o3: true`, 0 detections, 0 exposures, `state=won`.
  - Visually verified all before/after pairs in Headless Chromium.

---

## M06 — Menace of the Leopold (Masi, Norway)
- **Assets checked:** 125 structures (including `M06_ART2`, Leopold railway gun, rail line, chapel, central barracks, HQ, ruins & towers), 6 street furniture items, 1 vehicle, 37 enemies, 3 commandos.
- **Problems found & fixed:**
  1. **Central barracks (`barr_c`) wooden lamp (`norway_wood`)** in `src/missions/m06_menace_of_the_leopold.js`: stood at `(51.2, 46.0)` with `rot: 0°` (arm pointing east), so its arm and white lampshade poked directly into `barr_c`'s green roof eave. Moved 0.8 m west to `(50.4, 46.0)` and rotated `180°` so the arm extends cleanly west over the yard.
     - Pair: `~/placement-audit-screenshots/m06/lamp-barr-c-before.png` / `lamp-barr-c-after.png`
- **Verification:**
  - Unit tests: `art-m06.test.mjs` 9/9, `line-extras.test.mjs` 12/12.
  - Browser solution (as-is, no recomputation needed): `WIN`, `t=2169.82s`, `o1/o2: true`, 0 detections, 0 exposures, `state=won`.
  - Visually verified before/after pair in Headless Chromium (`medium` preset, 1280×720).

---

## M07 — Chase of the Wolves (Norway)
- **Assets checked:** U-boat pens, quay & slipway, inner & outer security walls/gates, village cabins (`h_1`–`h_6`, `h_big`), beach telegraph line, parked vehicles & halftracks, all street furniture.
- **Problems found & fixed:**
  1. **Village wooden lamps (`norway_wood`)** in `src/missions/m07_chase_of_the_wolves.js`: rotated `(109, 79.6)` from `0°` to `180°` (cleared `h_1` eave) and moved `(127.5, 78.8) rot 0°` to `(127.6, 79.7) rot 90°` (cleared `h_2` corner).
     - Pair: `~/placement-audit-screenshots/m07/village-lamps-before.png` / `village-lamps-after.png`
  2. **Inner gate lamp (`norway_wood`)** in `src/missions/m07_chase_of_the_wolves.js`: moved `(33, 71.8) rot 45°` to `(32.3, 72.5) rot 225°` so pole and arm stand clear of `w_inner`'s barbed wire and illuminate the sentry box/driveway.
     - Pair: `~/placement-audit-screenshots/m07/gate-lamp-before.png` / `gate-lamp-after.png`
  3. **Quay harbour lamp #2 (`harbour`)** in `src/missions/m07_chase_of_the_wolves.js`: rose directly through the parked halftrack at `(26.9, 121.4)`. Moved SE along the quay bollard line to `(32.1, 126.1)`, clear of the halftrack and snow ruts.
     - Pair: `~/placement-audit-screenshots/m07/quay-lamp-halftrack-before.png` / `quay-lamp-halftrack-after.png`
  4. **Beach telegraph end pole (`telegraph`)** in `src/missions/m07_chase_of_the_wolves.js`: clipped `h_5`'s SE corner at `(133, 103)`. Moved into open snow at `(132.5, 104.8)`.
     - Pair: `~/placement-audit-screenshots/m07/telegraph-h5-before.png` / `telegraph-h5-after.png`
- **Verification:**
  - Unit tests: `art-m07.test.mjs` 14/14, `line-extras.test.mjs` 12/12, `power-lines.test.mjs` 6/6.
  - Browser solution (as-is, no recomputation needed): `WIN`, `t=2238.1s`, `o1/o2/o3: true`, 0 detections, 0 exposures, `state=won`.
  - Visually verified all 4 before/after pairs in Headless Chromium.
  - Navcache note: `m07` `NavGrid` is unchanged (`block: false` visual-only moves); `m07.print.json` `rec.data` requires `node tools/solutions/navcache.mjs m07` on Node 24.

---

## M08 — Pyrotechnics (North Africa)
- **Assets checked:** Fuel depot & elevated steel tank catwalks, camp buildings, airfield/yard structures, vehicles, street furniture.
- **Problems found & fixed:**
  1. **Fuel-tank floodlight (`floodlight`)** in `src/missions/m08_pyrotechnics.js`: stood at `(63, 58.5)` piercing straight through the fuel tank platform's steel catwalk grating and railing. Moved NW into open sand at `(61.5, 57.2)`.
     - Pair: `~/placement-audit-screenshots/m08/flood-tank-before.png` / `flood-tank-after.png`
- **Verification:**
  - Unit tests: `art-m08.test.mjs` 7/7.
  - Browser solution (as-is, no recomputation needed): `WIN`, `t=6410.57s`, all 5 objectives `true`, 0 detections, 0 exposures, `state=won`.
  - Visually verified before/after pair in Headless Chromium.

---

## M09 — A Courtesy Call (North Africa)
- **Assets checked:** 74 structures (including `M09_DRESSING`), 7 raw / 10 expanded street furniture items, 4 vehicles, 18 enemies, 5 commandos, tank shed, command post, comms hut, Würzburg dish aerial, perimeter walls, NE road & courtyard telegraph lines.
- **Problems found & fixed:**
  1. **Tank shed floodlight (`floodlight`)** in `src/missions/m09_a_courtesy_call.js`: stood at `(30.5, 12.5)` right against and clipping the SE roof corner of `shed`. Moved 1.8 m east into the open yard at `(32.3, 12.5)`.
     - Pair: `~/placement-audit-screenshots/m09/flood-shed-before.png` / `flood-shed-after.png`
  2. **Comms hut telegraph end pole (`telegraph`)** in `src/missions/m09_a_courtesy_call.js`: stood at `(66.1, 76.1)` jammed into `comms`'s NW roof eave right beside its roof antenna. Moved 1.8 m NW into open sand at `(64.6, 74.8)`.
     - Pair: `~/placement-audit-screenshots/m09/telegraph-comms-before.png` / `telegraph-comms-after.png`
  3. **Telegraph service-drop cables into `comms` hut and `cp` command post** (`src/art/dressing.js` `buildWallInsulators`, `src/world/roads.js`, `src/art/furniture/index.js`, `src/missions/m09_a_courtesy_call.js`): added 4 catenary-sagging dark cables from the courtyard end pole `(64.6, 74.8)` crossarm/insulators to a wall-mounted 4-insulator rack on `comms` hut's West gable `(66.48, 81.4, y=2.30)` directly above its electrical junction box (under the eave, zero roof/antenna clipping), plus 4 drop cables from pole `(58.2, 62.6)` onto `cp` command post's South wall `(61.3, 62.0, y=3.35)`. Visual only (`block: false`, no collision/nav change), wired through `cable-attach.js` so `measureCableEnds()` verifies ≤ 2 cm end accuracy.
     - Pair: `~/placement-audit-screenshots/m09/telegraph-cables-before.png` / `telegraph-cables-after.png`
- **Verification:**
  - Unit tests: `art-m09.test.mjs` 10/10, `power-lines.test.mjs` 6/6, `pavement.test.mjs` 21/21, `road-paint.test.mjs` 13/13.
  - Browser solution (as-is, no recomputation needed): `WIN`, `t=765.72s`, all objectives `true`, 0 detections, 0 exposures, `state=won`.
  - Visually verified all 3 before/after pairs in Headless Chromium.

---

## M10 — Operation Icarus (El Agheila, Libya)
- **Assets checked:** Airfield plateau (y=5), ramp, barbed-wire belts & hedgehogs, N camp gate (`gate_n_art`), barracks, tent yard, gantry & concrete apron, telegraph poles, all street furniture.
- **Problems found & fixed:**
  1. **Barracks floodlight (`floodlight`)** in `src/missions/m10_operation_icarus.js`: stood at `(79.6, 118.8)` piercing straight through `barracks`'s west roof eave beside its porch. Moved 1.8 m SW onto the open concrete apron at `(77.8, 120.2)`.
     - Pair: `~/placement-audit-screenshots/m10/flood-barracks-before.png` / `flood-barracks-after.png`
  2. **North gate Wehrmacht sign (`LAGER AGHEILA`)** in `src/missions/m10_operation_icarus.js`: stood at `(35.6, 137.4)` completely buried inside `gate_n_art`'s open wooden gate leaf. Moved onto the open road verge outside the N gate at `(34.2, 134.5)`.
     - Pair: `~/placement-audit-screenshots/m10/sign-gate-n-before.png` / `sign-gate-n-after.png`
- **Verification:**
  - Unit tests: `art-m10.test.mjs` 10/10, `collision-integrity.test.mjs` 3/3.
  - Browser solution (as-is, no recomputation needed): `WIN`, `t=1263.57s`, `o1/o2/o4: true` (`o3` optional), 0 detections, 0 exposures, `state=won`.
  - Visually verified both before/after pairs in Headless Chromium.

---

## M11 — In the Soup (Marada, Libya)
- **Assets checked:** South tent camp, `barracks_sw`, `house_a`, `house_w`, `water_tower`, oil rigs & pump yard, ramp & upper plateau (y=6), perimeter stone walls, telegraph lines, all street furniture.
- **Problems found & fixed:**
  1. **Barracks floodlight (`floodlight`)** in `src/missions/m11_in_the_soup.js`: stood at `(43, 116.3)` embedded inside stone wall `wall_s1` behind `barracks_sw`. Moved SE into the open sand courtyard at `(45.0, 119.0)`.
     - Pair: `~/placement-audit-screenshots/m11/flood-barracks-sw-before.png` / `flood-barracks-sw-after.png`
  2. **Gate 1 fingerpost (`MARADA 3 km`)** in `src/missions/m11_in_the_soup.js`: stood at `(15.2, 59.6)` stabbed through the sloped ramp embankment beside `wall_w1`. Moved E onto flat sand beside the ramp foot at `(18.0, 58.5)` `rot: deg(-45)`.
     - Pair: `~/placement-audit-screenshots/m11/fingerpost-wall-w1-before.png` / `fingerpost-wall-w1-after.png`
- **Verification:**
  - Unit tests: `art-m11.test.mjs` 7/7, `collision-integrity.test.mjs` 3/3.
  - Browser solution (as-is, no recomputation needed): `WIN`, `t=1012.25s`, `o_rigs/o_escape: true`, 0 detections, 0 exposures, `state=won`.
  - Visually verified both before/after pairs in Headless Chromium.

---

## M12 — Up on the Roof (Tunis)
- **Assets checked:** Medina roofs, quay harbour lamps, lifebuoy, vehicles, stairs (incl. `S6`), all street furniture.
- **Findings:**
  - Visually verified quay harbour lamps and lifebuoy cleanly seated on the diagonal quay — no asset placement edits needed.
  - Collision fix already landed in commit `8759d435` (`src/entities/stair-walk.js`: `S6` approach/exit wall crossing).
- **Verification:**
  - Unit tests: `art-m12.test.mjs` 7/7, `collision-integrity.test.mjs` 3/3.
  - Browser solution (as-is): `WIN`, `t=982.37s`, 0 detections, 0 exposures, `state=won`.

---

## M13 — David and Goliath (Le Havre)
- **Assets checked:** Harbour piers, dry dock, battleship, midget sub (in water by design), buildings, vehicles, street furniture.
- **Findings:** Clean — zero placement defects.
- **Verification:**
  - Unit tests: `art-m13.test.mjs` 4/4, `collision-integrity.test.mjs` 3/3.
  - Browser solution (as-is): `WIN`, `t=3264.15s`, 0 detections, 0 exposures, `state=won`.

---

## M14 — D-Day Kick-Off (Normandy)
- **Assets checked:** Casemates `g1`–`g4`, beach obstacles, barbed-wire belts, MG nests, ridge, barracks, telegraph line, street furniture.
- **Problems found & fixed:**
  1. **Telegraph-pole floodlight (`floodlight`)** in `src/missions/m14_d_day_kick_off.js`: stood at `(47.5, 101.2)` crowding the telegraph pole. Moved south into open ground at `(48.0, 105.5)` (`block: false`).
     - Pair: `~/placement-audit-screenshots/m14/flood-telegraph-before.png` / `flood-telegraph-after.png`
  2. **Casemate `g1` Wehrmacht sign (`BTTR. LA RIVIERE`)** in `src/missions/m14_d_day_kick_off.js`: stood at `(53.6, 116.6)` buried inside casemate `g1`'s north concrete corner. Moved NW onto open ground at `(52.0, 113.2)` (`block: false`).
     - Pair: `~/placement-audit-screenshots/m14/sign-g1-before.png` / `sign-g1-after.png`
- **Verification:**
  - Unit tests: `art-m14.test.mjs` 4/4, `tests/missions/m14.test.mjs` 26/26, `collision-integrity.test.mjs` 3/3.
  - Visually verified both before/after pairs in Headless Chromium.
  - A/B verified M14 furniture moves have zero gameplay impact (`2996.92s` bit-for-bit identical to `origin/master` when paired with master `unit.js`).

---

## M15 — Paris Burning (Paris)
- **Assets checked:** Seine bridges (Pont de la Cité, Pont Neuf, etc.), Louvre courtyard & lamps, quays, barricades, vehicles, street furniture. Historical Paris geography preserved.
- **Problems found & fixed:**
  1. **Pont de la Cité Czech hedgehog (`hh_1`)** in `src/missions/m15_paris_burning.js`: sat at `(275.0, 123.5)` clipping into the bridge ramp foot. Moved onto flat cobblestones beside `sb_bridge_sw` at `(272.6, 126.2)`. (Louvre lamps visually verified clean — left untouched.)
     - Pair: `~/placement-audit-screenshots/m15/hh1-pont-cite-before.png` / `hh1-pont-cite-after.png`
- **Verification:**
  - Unit tests: `m15-quays.test.mjs` 4/4, `collision-integrity.test.mjs` 3/3.
  - Browser solution (as-is, no recomputation needed): `WIN`, `t=732.08s`, all 5 objectives `true`, 0 detections, 0 exposures, `state=won`.
  - Visually verified before/after pair in Headless Chromium.

---

## M16 — The End of the Butcher (France)
- **Assets checked:** Town square, canal & parapets (`parapet_w2_n`), burned-out house (`ruins_nw`), benches, street signs, vehicles, street furniture.
- **Findings:** Visually verified `bench` by `parapet_w2_n` and street `sign` by `ruins_nw` clean (rotated AABB false positives) — zero placement edits needed.
- **Verification:**
  - Unit tests: `art-m16.test.mjs` 5/5, `collision-integrity.test.mjs` 3/3.
  - Browser solution (as-is): `WIN`, `t=5549.32s`, `o1/o2/o3: true`, 0 detections, 0 exposures, `state=won`.

---

## M17 — Stop Wildfire (Maas, Belgium)
- **Assets checked:** Maas steel truss bridge & pillboxes, station & railway, NE road milestone `(182.4, 77.7)` by `blk_n` (visually verified clean on grass verge), NW town square monument & surrounding houses (`nw_h1`–`nw_h3`, `nw_grey`), burnt car wreck in shallows (intentional), all street furniture.
- **Problems found & fixed:**
  1. **NW town square lamp (`paris_single`)** in `src/missions/m17_stop_wildfire.js`: stood at `(26.2, 6.2)` buried inside `nw_h3`'s roof (only lantern cap poking through). Moved onto the open NE cobblestone square at `(25.2, 0.9)` (`block: false`).
  2. **NW town square benches (`bench` ×2)** in `src/missions/m17_stop_wildfire.js`: west bench `(19.6, 4.2)` clipped halfway into `nw_h2`'s east brick wall, and east bench `(25.6, 2.4)` clipped halfway into `nw_h3`'s NW roof. Moved onto open cobblestones around the monument fountain at `(20.2, 1.3)` `rot -45°` and `(22.3, 5.5)` `rot 180°` (`block: false`).
     - Pair: `~/placement-audit-screenshots/m17/nw-square-before.png` / `nw-square-after.png`
- **Verification:**
  - Unit tests: `art-m17.test.mjs` 11/11, `tests/missions/m17.test.mjs` 20/20, `collision-integrity.test.mjs` 3/3.
  - Browser solution (as-is, no recomputation needed): `WIN`, `t=1204.8s`, `o1/o2: true`, 0 detections, 0 exposures, `state=won`.
  - Visually verified before/after pair in Headless Chromium.

---

## M18 — Before Dawn (Alsace, France)
- **Assets checked:** Prison camp perimeter walls & gate (`wall_w`, `pave_gate`), `HALT! SPERRGEBIET` sign `(66, 166.5)` (visually verified standing cleanly in open grass ~2 m S of `wall_w`; diagonal AABB false positive), sliding bridge & gorge, pillbox, telegraph poles, all street furniture.
- **Findings:** Visually verified clean — zero placement edits needed.
- **Verification:**
  - Unit tests: `art-m18.test.mjs` 16/16, `tests/missions/m18.test.mjs` 27/27, `navcache-print.test.mjs` 3/3, `collision-integrity.test.mjs` 3/3.
  - Browser solution (as-is): `WIN`, `t=2921.7s`, `o1/o2: true`, 0 detections, 0 exposures, `state=won`.

---

## M19 — The Force of Circumstance (Maas, Belgium)
- **Assets checked:** NW town square (`nw_h1`–`nw_h3`, `red_house`, `monument`), NE `paris_single` lamp `(25.6, 0.8)` (visually verified standing cleanly in the open NE cobblestones), Maas bridge & islands, burnt car wreck (intentional), vehicles, street furniture.
- **Problems found & fixed:**
  1. **NW town square bench (`bench`)** in `src/missions/m19_the_force_of_circumstance.js`: stood at `(19.6, 4.2)` buried inside `nw_h2`'s east brick wall. Moved onto the open NW cobblestones facing the fountain at `(20.2, 1.3)` `rot -45°` (`block: false`).
     - Pair: `~/placement-audit-screenshots/m19/nw-square-bench-before.png` / `nw-square-bench-after.png`
- **Verification:**
  - Unit tests: `art-m19.test.mjs` 11/11, `tests/missions/m19.test.mjs` 21/21, `collision-integrity.test.mjs` 3/3.
  - Browser solution (as-is, no recomputation needed): `WIN`, `t=1933.95s`, `o1/o2: true`, 0 detections, 0 exposures, `state=won`.
  - Visually verified before/after pair in Headless Chromium.

---

## M20 — Frustrate Retaliation (Peenemünde / Rocket Site)
- **Assets checked:** V2 launch pads & bunkers, mine railway, `floodlight` `(133, 31.6)`, Wehrmacht warning signs, `nest_17` MG nest, perimeter fences, all street furniture & vehicles.
- **Findings:** Visually verified clean — zero placement edits needed.
- **Verification:**
  - Unit tests: `art-m20.test.mjs` 6/6, `tests/missions/m20.test.mjs` 25/25, `navcache-print.test.mjs` 3/3, `collision-integrity.test.mjs` 3/3.
  - Browser solution (as-is): `WIN`, `t=2266.43s`, `o1/o2: true`, 0 detections, 0 exposures, `state=won`.

---

## M21 — Operation Valhalla (Black Forest Castle)
- **Assets checked:** Castle keeps, towers (`t_ne`, etc.), barracks (`bk_e`), houses (`h_s2`), V2 bunker, courtyard stairs (`S_sw`, `S_ne1` — collision fixed in `8759d435`), `MUNITIONSLAGER` sign `(113.2, 106.6)`, `sl_n` searchlight, lamps, SW bench (all clean), warning signs, vehicles.
- **Problems found & fixed:**
  1. **`RAUCHEN VERBOTEN` sign** in `src/missions/m21_operation_valhalla.js`: stood at `(101.8, 45.5)` buried in `t_ne` turret wall. Moved to `(100.2, 46.8)` (`block: false`).
     - Pair: `~/placement-audit-screenshots/m21/sign-v2a-before.png` / `sign-v2a-after.png`
  2. **`ACHTUNG! FEINDBEOBACHTUNG` sign** in `src/missions/m21_operation_valhalla.js`: stood at `(70.2, 107.8)` buried inside `h_s2`. Moved to `(68.6, 105.0)` `rot -30°` (`block: false`).
     - Pair: `~/placement-audit-screenshots/m21/sign-hs2-before.png` / `sign-hs2-after.png`
  3. **`KFZ-PARK` sign** in `src/missions/m21_operation_valhalla.js`: stood at `(121.6, 58.4)` buried inside `bk_e`'s wall/roof. Moved onto the open cobblestones in front of the vehicle bay at `(116.0, 61.2)` (`block: false`).
     - Pair: `~/placement-audit-screenshots/m21/sign-bke-before.png` / `sign-bke-after.png`
- **Navcache:** Regenerated `tools/solutions/navcache/m21.{json,print.json}` in real Chromium (`CHANGED: extras` only; NavGrid identical).
- **Verification:**
  - Unit tests: `art-m21` 6/6, `m21-art` 7/7, `m21-castle` 19/19, `m21-lanes` 5/5, `tests/missions/m21` 23/23, `navcache-print` 3/3, `collision-integrity` 3/3.
  - Browser solution (as-is, no recomputation needed): `WIN`, `t=5049.75s`, `o1/o2/o3: true`, 0 detections, 0 exposures, `state=won`.
  - Visually verified all 3 before/after pairs in Headless Chromium.

---

## E01 — LIGHTS OUT 1 (Mediterranean Dry Stone)
- **Assets checked:** Chapel, farmyard buildings, dry-stone walls, olive & fig trees (`t3` olive tree visually verified clean), checkpoint gate, vehicles, street furniture.
- **Problems found & fixed:**
  1. **Chapel fig tree (`FIGS[0]`)** in `src/art/e01-dressing.js`: stood at `[39, 95]` with its crown punching ~1.5 m into `chapel`'s west masonry wall. Moved west onto open ground at `[37.2, 94.0]`.
     - Pair: `~/placement-audit-screenshots/e01/chapel-fig-before.png` / `chapel-fig-after.png`
- **Navcache:** Regenerated `tools/solutions/navcache/e01.{json,print.json}` in real Chromium (`block`, `owner`, `softHi`/`softLo`, `stamps.over`, `extras`, `ground` updated for the moved trunk).
- **Verification:**
  - Unit tests: `e01-kit` 3/3, `tests/missions/e01` 7/7, `navcache-print` 3/3, `collision-integrity` 3/3.
  - Browser solution (as-is, no recomputation needed): `WIN`, `t=1179.4s`, `o1`–`o4: true`, 0 detections, 0 exposures, `state=won`.
  - Visually verified before/after pair in Headless Chromium.

---

## E02 — LIGHTS OUT 2 & E03 — LIGHTS OUT 3
- **E02:** Checked village avenue, Scalinata, belfry, courtyard, MG sandbag barricade (`a1` behind sandbags visually verified intentional & clean), street furniture. Zero placement edits needed.
  - Unit tests: `tests/missions/e02` 6/6, `navcache-print` 3/3, `collision-integrity` 3/3.
  - Browser solution (as-is): `WIN`, `t=1457.17s`, `o1`–`o4: true`, 0 detections, 0 exposures, `state=won`.
- **E03:** Checked Elbe landing, manor lawn, radio mast, buildings, trees, street furniture. Clean — zero placement edits needed.
  - Unit tests: `e03-kit` 6/6, `tests/missions/e03` 15/15, `navcache-print` 3/3, `collision-integrity` 3/3.
  - Browser solution (as-is): `WIN`, `t=1048.82s`, `o1`–`o3: true`, 0 detections, 0 exposures, `state=won`.

---

## E04 — Black Rain (LIGHTS OUT 4, Puits Sainte-Barbe Colliery)
- **Assets checked:** Spoil heap & incline, headframe, winding engine house (`engine_house`), lamp room (`lamp_room`), chief's office (`office`), pit gate boom & sentry box, coal wagons, tramway, pithead baths, all street furniture & dressing.
- **Problems found & fixed:**
  1. **`wall_bracket` lamp** in `src/art/e04-dressing.js`: floated in mid-air at `(149.7, 43.6)` in the open yard between `lamp_room` and `office`. Moved to `(147.6, 39.65)` `rot 90°` (`block: false`), flush on `lamp_room`'s bare south timber wall east of the dock crates.
     - Pair: `~/placement-audit-screenshots/e04/wall-lamp-before.png` / `wall-lamp-after.png`
  2. **Engine-house `platform` lamp** in `src/art/e04-dressing.js`: stood at `(102.6, 45.0)` buried inside `engine_house`'s west wall/eave. Moved into the open yard at `(99.8, 45.0)` `rot 180°` (`block: false`) with its arm facing west away from the roof eave.
     - Pair: `~/placement-audit-screenshots/e04/eng-lamp-before.png` / `eng-lamp-after.png`
  3. **`PUITS STE-BARBE` sign** in `src/art/e04-dressing.js`: stood at `(30.4, 47.6)` intersecting the barrier boom's north hinge post. Moved to `(28.0, 47.2)` `rot -90°` (`block: false`) on the north road verge west of the gate.
     - Pair: `~/placement-audit-screenshots/e04/gate-sign-before.png` / `gate-sign-after.png`
- **Navcache:** Refreshed `tools/solutions/navcache/e04.{json,print.json}` in real Chromium (`content unchanged`).
- **Verification:**
  - Unit tests: `tests/missions/e04` 7/7, `navcache-print` 3/3, `collision-integrity` 3/3.
  - Browser solution (as-is, no recomputation needed): `WIN`, `t=1082.83s`, `o1`–`o4: true`, 0 detections, 0 exposures, `state=won`.
  - Visually verified all 3 before/after pairs in Headless Chromium.

---

## E05 — Cold Iron (LIGHTS OUT 5)
- **Assets checked:** Harbour magazine, radio casemate, castle gatehouse (`guardroom` / `ramp_sw` — visually verified intentional masonry bond), bridge, Gestapo office, commandant's house, street furniture.
- **Findings:** Visually verified clean — zero placement edits needed.
- **Verification:**
  - Unit tests: `e05-cold-iron` 25/25, `navcache-print` 3/3, `collision-integrity` 3/3.
  - Browser solution (as-is): `WIN`, `t=1046.35s`, `o1`–`o5: true`, 0 detections, 0 exposures, `state=won`.

---

## E06 — Thin Ice (LIGHTS OUT 6, Frozen Harbour)
- **Assets checked:** Frozen harbour basin & quay, link-span & cabin, goods shed, shunting engine & tracks, crate stacks (`crates_yard`), harbour lamps, village houses, sea-ice mines.
- **Problems found & fixed:**
  1. **Quay `harbour` lamp** in `src/missions/expansion/e06_thin_ice.js`: stood at `[130, 73.6]` growing straight out of the middle of `crates_yard`. Moved east onto open quay stone at `[133.2, 73.6]` (`block: false`).
     - Pair: `~/placement-audit-screenshots/e06/harbour-lamp-before.png` / `harbour-lamp-after.png`
- **Navcache:** Regenerated both `tools/solutions/navcache/e06.{json,print.json}` and `e06.easy.{json,print.json}` in real Chromium (`CHANGED: extras` only; NavGrid identical).
- **Verification:**
  - Unit tests: `line-extras-e06` 3/3, `e06-engine` 3/3, `tests/missions/e06` 12/12, `navcache-print` 3/3, `collision-integrity` 3/3.
  - Browser solution (as-is, no recomputation needed): `WIN`, `t=1278.75s`, `o1`–`o3: true`, 0 detections, 0 exposures, `state=won`.
  - Visually verified before/after pair in Headless Chromium.

---

## E07 — LIGHTS OUT 7 & E08 — LIGHTS OUT 8
- **E07:** Checked ridge, snow slopes, lower station, `norway_wood` lamp `(82.6, 128.4)` (visually verified standing cleanly in snow beside the lower station), cornice, street furniture. Zero placement edits needed.
  - Unit tests: `e07-snow` 12/12, `tests/missions/e07` 12/12, `navcache-print` 3/3, `collision-integrity` 3/3.
  - Browser solution (as-is): `WIN`, `t=705.53s`, `o1`–`o5 + o1b: true`, 0 detections, 0 exposures, `state=won`.
- **E08:** Checked coastal bluff, flak drum, coal quay, ramp & stairs, flying boat, `willow_1 (3, 145)` (visually verified already stepped onto dry beach above waterline by `veg-water`), street furniture. Zero placement edits needed.
  - Unit tests: `e08-dawn` 7/7, `tests/missions/e08` 14/14, `veg-water` 7/7, `navcache-print` 3/3, `collision-integrity` 3/3.
  - Browser solution (as-is): `WIN`, `t=1689.67s`, `o1`–`o6: true`, 0 detections, 0 exposures, `state=won`.

---

## Audit Summary (All 29 Missions Complete)
- **Scope covered:** All 29 playable missions (`m01`–`m21` BEL + `e01`–`e08` LIGHTS OUT), including engine-wide collision integrity (`stair-walk.js`, `unit.js`, `collision-integrity.test.mjs`), cross-arch `missionPrint` float normalization (`headless.mjs`), and all 16 committed navcaches (`navcache-print.test.mjs` 3/3 green).
- **Screenshots:** All before/after pairs saved locally outside git under `~/placement-audit-screenshots/<mission>/` (zero image files committed to the repository).
