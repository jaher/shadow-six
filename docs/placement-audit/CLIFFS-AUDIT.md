# Shadow Six Cliffs Art Audit (`cliffs-art-audit`)

Date: 2026-12-15  
Branch: `cliffs-art-audit` (branched off `origin/master` `237d9f54`)  
Scope: All 15 cliff-bearing missions across all three theaters (`m03, m04, m05, m07, e07` snow; `m08, m10, m11` desert; `m13, m14, m20, m21, e05, e08` coast/temperate; plus `e04` spoil heap check), audited geometrically (UV distortion, degenerate UVs, normals, face winding, sliver/overlap/z-fight invariants) and visually in real Headless Chromium (`preset="high"`, `1280×720`).

## Findings & Fixes

### 1. Snow-Theater Cliffs Upgraded from Broken Legacy `buildCliff` to Natural Bedded Granite (`m03, m04, m07, e07`)
- **Defect found:** `src/art/dressing.js` excluded `theater === 'snow'` from `buildNaturalCliff`, leaving all snow massifs on legacy `buildCliff` whose 4 mitred inset cap rings (`offsetPoly`) self-intersect and invert on narrow/curved polygons:
  - **`m04` (`cliff_hq`, `cliff_ne_w`, `cliff_ne_e`):** `cliff_hq` folded into double razor paper fins with a gaping white triangular side hole; `cliff_ne_w` had a continuous pitch-black inverted-normal slit running across the entire cliff rim.
  - **`m07` (`ridge_n`, `crags_e`, `cliff_n`, `spur_ne`):** coarse polygonal striated sawtooth snow caps with sharp geometric zigzag creases.
  - **`m03` (`rim_s`, `rim_e`, `abut_e`, `cliff_e`, `cliff_w`):** blocky mitered step shelves and flat smeared faces.
  - **`e07` (`spur_w`, `spur_e`, `e07:bore_rock`):** `spur_w`/`spur_e` had legacy caps and `e07:bore_rock` (in `src/art/e07-dressing.js`) used legacy `buildCliff` without `theater: 'snow'`, stabbing two giant dark zigzag vertical seam walls straight through the snow over the road tunnel.
- **Fixes:**
  - Enabled `buildNaturalCliff` for `theater: 'snow'` in `src/art/dressing.js` while keeping unthemed / `natural: false` calls on legacy and keeping `gameplayGeometry(drawn)` bit-for-bit identical to legacy `buildCliff` (zero gameplay, collision, LOS, or navgrid change).
  - Added cool Nordic/Alpine `SCARP_LOOKS.snow` palette in `src/art/rock-scarp.js`.
  - Added diagonal cross-section thickness batter clamping (`narrowW = 25th percentile of thick`) in `naturalCliffG` so narrow diagonal cliffs (`m04 cliff_hq`) never invert their offset polygon (dropping `cliff_hq` cap slivers from `125/334` to `< 5%` with zero overlaps or downward triangles).
  - Fixed a subtle cross-mission snow-shader bug in `capMaterial`, `scarpTopMaterial`, and `driftMaterial` (`src/art/rock-scarp.js`): Three.js `Material.clone()` copied `userData.snowCover = true` while dropping `addSnowCover`'s `onBeforeCompile`, causing `m07` cliff caps to render snowless when loaded after another snow mission. Deleting `m.userData.snowCover` on cloned materials ensures `coverPropsWithSnow` always re-patches snow cleanly.
  - Upgraded `e07:bore_rock` in `src/art/e07-dressing.js` (`buildTunnel`) to `theater: 'snow'`, `talus: false`, spanning `xA = TUNNEL.x0 - 5.5` to `xB = TUNNEL.x1 + 5.5` with `h: 9.3` and tapered flanks (`r: 4.2, h: 7.2`) so its snowy crown merges seamlessly over both `spur_w` and `spur_e`'s inner rims with zero vertical zigzag walls.

### 2. `e07` 30 m Alpine Ridge Face Anti-Tiling (`src/art/e07-dressing.js`)
- **Defect found:** `ridgeFaceMaterial()` built a fresh `MeshStandardMaterial` from `graniteFace` maps without calling `antiTile`, producing a visible repeating 4 m tile grid across the entire 30 m granite wall.
- **Fix:** Applied `antiTile(m, { kind: 'shift', rot: 0, grime: 0.35 })` before `addSnowCover` so strata remain horizontal with seamless non-repeating macro weathering.

### 3. `m05` Alpine Massif Scree Realism (`src/missions/scripts/m05-art.js`)
- **Defect found:** `screeBoulders()` placed 60 nearly identical boulders at uniform arc spacing along `resample(foot, n)`, creating an unmistakable single-file bead-necklace row beside the camp tents.
- **Fix:** Replaced uniform spacing with organic multi-size scree clusters (2–5 varied angular boulders grouped irregularly across varied apron depths, strictly inside the blocked foot line).

### 4. Coastal & Temperate Natural Cliff Rim-to-Cap Cohesion (`m13, m14, m20, m21, e05, e08`)
- **Defect found:** `gFace` used dark rim-top varnish vertex colours while `gCap` had no vertex colours and coarse `9 m` UVs, producing a harsh light-to-dark cutout seam along cliff rims (`m13 rocks_se`, `m14 rk_spit_s` / `ridge`, `e05 cliff_nw`).
- **Fixes in `src/art/rock-scarp.js`:**
  - Enabled `vertexColors: true` on `capMaterial(set)` and computed smooth `gCap` vertex colours bridging the face's rim colour (`52%` face / `48%` cap at rim vertices) into weathered `look.cap` interior variation.
  - Tightened cap UV tiling (`9 m → 6 m`, including `steepUV`) to match the `4.5 m` face texture density.
  - Softened `faceColour` varnish right at the top crest (`crestEase`) and synchronized `squeeze(x, z, y)` inside `simplifyRim` so face and cap rim vertices stay welded on tapered cliffs and notches.

### 5. Desert `terrainScarp` Degenerate Normals, Plateau Tone & Scree Polish (`m08, m10, m11`)
- **Defects found:**
  - Geometry audit uncovered **926 zero-length degenerate normals (`BADNORM`)** on `m11`'s `kit:scarp_top` (`678 + 171 + 77`) caused by zero-area triangles in `lipGeometry` along buried/plumb neighbour edges.
  - Walkable desert plateau tops (`kit:scarp_top` on `m08, m10, m11`) used raw `dressingMaterial('sand')`, reading as a dull pinkish-grey cutout against the warmer golden desert floor.
  - Single-station rim spikes poked up along `m10` shelf's rim; `debrisCone` gully fans (`m08 plateau`) read as smooth rounded grey mounds.
- **Fixes in `src/art/rock-scarp.js`:**
  - Filtered zero-area triangles in `lipGeometry` and normalized any collapsed vertex normals to `(0, 1, 0)` — **`m11` `BADNORM`: `926 → 0`**.
  - Added `scarpTopMaterial(set, theater)` with desert sand warmth matching `driftMaterial` (`1.16, 1.13, 1.04`).
  - Added 1-pass neighbor smoothing on free walkable `rim[]`/`drop[]` values to eliminate sharp triangular rim teeth while preserving corner overhang guards.
  - Upgraded `debrisCone` with jagged radial scree perturbation and rock-to-dust vertex colour grading.

### 6. M10 Ramp–Cliff Connection (`src/art/kit-terrain.js`, `src/art/rock-scarp.js`, `src/missions/scripts/m10.js`)
- **Defects found:**
  - M10's ramp meets the E–W airfield shelf rim (`z = 49.0`) at a 20° angle, leaving the east head corner (`75.35, 49.86`) dangling `0.86 m` in front of the cliff face with a 5 m-deep triangular chasm, while the west half of the shelf rim (`z = 49.0`) overhung the sloping west lane of the ramp.
  - The ramp sides were two flat vertical pale-beige `sandstone` planes (`terrainRamp`) clashing against the stratified dark-ochre `rockOchre~scarp` cliff face, and the road surface terminated in a hard rectangular step at the head.
- **Fixes (visual-only, `emptyGameplay`, zero navgrid/collision/LOS change):**
  - Extended `wornRampTop` / `terrainRamp` (`src/art/kit-terrain.js`) with optional `noSides` and `headApron` (`{ len, skirt, y, cliffZ }`): keeps the road crest level across its full width until clearing `cliffZ`, bridges the oblique east chasm completely onto the shelf, and feathers an alpha-blended ragged sand apron (with extended wheel ruts) seamlessly into the airfield shelf lorry tracks.
  - Added `scarpRampEmbankment` (`src/art/rock-scarp.js`): sculpted, battered, horizontally-stratified `rockOchre` causeway walls flaring into natural wing buttresses along both sides of the escarpment, bedded talus stones (`bedOnGround`), and organic wind-blown desert sand drifts (`kit:scarp_drift` receiving the terrain shader via `groundOnDrifts`), plumb below `y = 0.3 m` (zero ground z-fighting).
  - Wired both into `src/missions/scripts/m10.js` with desert shelf sand tone `[1.16, 1.13, 1.04]` matching `scarpTopMaterial`.
  - Verified: `rock-scarp` 11/11 (incl. new `scarpRampEmbankment` z-fight/visual-only test), `art-m10` 10/10, `zfight` 27/27, `zfight-ground` 3/3, `navcache-print` 3/3, `collision-integrity` 3/3; M10 real-browser solution as-is WIN `1263.57 s` (`o1/o2/o4: true`, `0/0`).
  - Local before/after pairs: `~/placement-audit-screenshots/m10/ramp-cliff-{front,head,east,west}-{before,after}.png`, `~/placement-audit-screenshots/m10/cliff-shelf-{before,after}.png`.

## Verification

### Unit Tests (195/195 GREEN in Chromium V8 runner)
- `rock-scarp.test.mjs`: **10/10** (expanded to cover snow cliffs `m03/m04/m07/e07` gameplay identity, cap-sheet sliver/overlap/winding checks, plumb-foot zero ground z-fight, `lipGeometry` unit normals, and `capMaterial` `snowCover` clone-flag clearing)
- `m03-dam-abutments.test.mjs`: **11/11**
- `art-m04.test.mjs`: **14/14**
- `art-m05.test.mjs`: **14/14**
- `e07-snow.test.mjs`: **12/12**
- `review-int2.test.mjs`: **4/4**
- `zfight.test.mjs`: **27/27**
- `zfight-ground.test.mjs`: **3/3**
- `navcache-print.test.mjs`: **3/3** (all 16 committed navcaches unchanged & valid)
- `collision-integrity.test.mjs`: **3/3**
- `art-m03, m07, m08, m10, m11, m13, m14, m20, m21`, `e05-cold-iron`, `e08-dawn`: **94/94**

### End-to-End Browser Solutions (All As-Is, Zero Regressions)
- `m03`: WIN `2704.35 s` (`o1/o2/o3: true`, `0/0`)
- `m04`: WIN `2115.53 s` (`o1/o2/o3: true`, `0/0`)
- `m05`: WIN `946.45 s` (`o1/o2/o3: true`, `0/0`)
- `e07`: WIN `705.53 s` (`o1..o5 + o1b: true`, `0/0`)
- `m11`: WIN `1012.25 s` (`o_rigs/o_escape: true`, `0/0`)
- `m13`: WIN `3264.02 s` (`o_ship/o_fuel/o_buoy: true`, `0/0`)
- `e05`: WIN `1046.35 s` (`o1..o5: true`, `0/0`)

### Local Before/After Screenshot Pairs (`~/placement-audit-screenshots/`, never committed)
- `m03/cliff-rim-s-{before,after}.png`, `m03/cliff-e-{before,after}.png`
- `m04/cliff-hq-{before,after}.png`, `m04/cliff-ne-{before,after}.png`
- `m05/cliff-massif-scree-{before,after}.png`
- `m07/cliff-ridge-n-{before,after}.png`, `m07/cliff-crags-e-{before,after}.png`
- `e07/cliff-ridge-face-{before,after}.png`, `e07/cliff-spur-tunnel-{before,after}.png`
- `m08/cliff-plateau-{before,after}.png`
- `m10/cliff-shelf-{before,after}.png`
- `m11/cliff-quarry-rim-{before,after}.png`
- `m13/cliff-rocks-se-{before,after}.png`
- `m14/cliff-spit-s-{before,after}.png`
- `e05/cliff-nw-{before,after}.png`
