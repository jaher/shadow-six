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
  2. **SW shore pine (`SW_BANK` pine #6)** in `src/missions/m04_restore_pride.js`: authored at `(56, 101)` inside the fjord water (`T.WATER`). Moved onto dry snow behind the SW shore boulders at `(52.5, 106.5)`.
     - Pair: `~/placement-audit-screenshots/m04/pine-water-before.png` / `pine-water-after.png`
- **Verification:**
  - Browser solution (as-is, no recomputation needed): `WIN`, `t=2115.53s`, `o1/o2/o3: true`, 0 detections, 0 exposures, `state=won`.
  - Visually verified both before/after pairs in Headless Chromium (`medium` preset, 1280×720).

---

## M05 — Blind Justice (Herdla, Norway)
- **Assets checked:** 160 structures (including `DRESSING`, `M05_DRESSING`, `M05_SUMMIT`), 10 street furniture items, 2 vehicles (cablecar + truck), 26 enemies, 2 commandos, village cabins, lower & upper cablecar stations, summit radar & barracks, south stone hut & mined field.
- **Problems found & fixed:**
  1. **Lower station sign (`SEILBAHN ZUTRITT VERBOTEN`) & wooden lamp (`norway_wood`)** in `src/missions/m05_blind_justice.js`: the sign at `(26.1, 81)` clipped directly into `lower_station`'s west roof eave on the edge of the beaten boot track, and the lamp at `(26.5, 89.4)` stood inside the beaten boot track. Moved the sign 2.8 m west to `(23.3, 81.2)` and the lamp 1.7 m west to `(24.8, 89.4)` (`rot: 0°`, arm reaching east over the boot track).
     - Pair: `~/placement-audit-screenshots/m05/lower-station-sign-lamp-before.png` / `lower-station-sign-lamp-after.png`
  2. **South stone hut (`h8`) lamp (`norway_wood`)** in `src/missions/m05_blind_justice.js`: stood at `(43.2, 109.3)` (`rot: -90°`) with its north-pointing arm clipping `h8`'s SE roof eave. Moved slightly SE to `(43.8, 109.8)` and rotated to `0°` (arm reaching east over the path).
     - Pair: `~/placement-audit-screenshots/m05/h8-lamp-before.png` / `h8-lamp-after.png`
  3. **Summit radar lamp (`norway_wood`)** in `src/missions/m05_blind_justice.js`: stood at `(97.5, 34)` (`y: 16`, `rot: 180°`) with its west-pointing arm reaching over the radar railing and clipping the radar operator cabin. Moved 1.7 m east to `(99.2, 34.5)` (`rot: 90°`) between the radar platform and `radar_hut`.
     - Pair: `~/placement-audit-screenshots/m05/radar-lamp-before.png` / `radar-lamp-after.png`
- **Verification:**
  - Browser solution (as-is, no recomputation needed): `WIN`, `t=946.45s`, `o1/o2/o3: true`, 0 detections, 0 exposures, `state=won`.
  - Visually verified all 3 before/after pairs in Headless Chromium (`medium` preset, 1280×720).

---

## M06 — Menace of the Leopold (Masi, Norway)
- **Assets checked:** 125 structures (including `M06_ART2`, Leopold railway gun, rail line, chapel, central barracks, HQ, ruins & towers), 6 street furniture items, 1 vehicle, 37 enemies, 3 commandos.
- **Problems found & fixed:**
  1. **Central barracks (`barr_c`) wooden lamp (`norway_wood`)** in `src/missions/m06_menace_of_the_leopold.js`: stood at `(51.2, 46.0)` with `rot: 0°` (arm pointing east), so its arm and white lampshade poked directly into `barr_c`'s green roof eave. Moved 0.8 m west to `(50.4, 46.0)` and rotated `180°` so the arm extends cleanly west over the yard.
     - Pair: `~/placement-audit-screenshots/m06/lamp-barr-c-before.png` / `lamp-barr-c-after.png`
- **Verification:**
  - Browser solution (as-is, no recomputation needed): `WIN`, `t=2169.82s`, `o1/o2: true`, 0 detections, 0 exposures, `state=won`.
  - Visually verified before/after pair in Headless Chromium (`medium` preset, 1280×720).

---

## M09 — A Courtesy Call (North Africa)
- **Assets checked:** 74 structures (including `M09_DRESSING`), 7 raw / 10 expanded street furniture items, 4 vehicles, 18 enemies, 5 commandos, tank shed, command post, comms hut, perimeter walls, NE road telegraph line.
- **Problems found & fixed:**
  1. **Tank shed floodlight (`floodlight`)** in `src/missions/m09_a_courtesy_call.js`: stood at `(30.5, 12.5)` right against and clipping the SE roof corner of `shed`. Moved 1.8 m east into the open yard at `(32.3, 12.5)`.
     - Pair: `~/placement-audit-screenshots/m09/flood-shed-before.png` / `flood-shed-after.png`
  2. **Comms hut telegraph end pole (`telegraph`)** in `src/missions/m09_a_courtesy_call.js`: stood at `(66.1, 76.1)` jammed into `comms`'s NW roof eave right beside its roof antenna. Moved 1.8 m NW into open sand at `(64.6, 74.8)`.
     - Pair: `~/placement-audit-screenshots/m09/telegraph-comms-before.png` / `telegraph-comms-after.png`
- **Verification:**
  - Browser solution (as-is, no recomputation needed): `WIN`, `t=765.72s`, all objectives `true`, 0 detections, 0 exposures, `state=won`.
  - Visually verified both before/after pairs in Headless Chromium (`medium` preset, 1280×720).
