# Shadow Six — `perf-great` Performance, Memory, Video-Mode & Cliff-Top Audit Report

Branch: `perf-great` (cut from `origin/master` `013e4a21`).
Hard graphics constraint: **bit-exact pixel-identical** rendering everywhere outside the intentionally upgraded cliff-top crests (zero LOD reduction, zero texture downscaling, zero shader/effect simplification, zero resolution/DPR reduction, zero collision/navigation/solution regressions).

## 1. Measurement Methodology & Settings

- **Harness:** Headless Chromium (WebGL2 SwiftShader), fixed `1280×720` viewport, `devicePixelRatio = 1`, graphics preset `high`, `?test=1`, `CONFIG.render.warmFrame = false` (matching `perf_bench.py` baseline), instrumented with `tools/perf/mem-probe.js`, `tools/perf/render-probe.js`, CDP `Runtime.getHeapUsage`, `performance.memory.usedJSHeapSize`, and Linux `/proc/<pid>/smaps_rollup` total PSS (renderer + GPU + browser processes).
- **Per-mission sequence:** Fresh browser session per mission → full mission load (`loadMs`) → 3 seconds of live simulation + fixed camera sweep (`stepAvgMs`, `renderP50Ms`, `callsAvg`, `trisAvg`) → forced GC → GPU VRAM (`gpuTotalMB = tex + buf + RT`), pinned `ImageBitmap`s (`bitmapsMB`), steady JS heap (`steadyHeapMB`), and peak JS heap / peak total PSS across load + play.
- **Video-mode transition benchmark:** Fresh mission load in `?test=1&debug=1` at `1280×720`, `preset='high'`, measuring click-to-playback-start latency and memory delta across three transitions: `c1` (fresh tick 0 → Video), `c2` (after 3 s live simulation → Video), and `c3` (repeat Video click / "Watch again").
- **Exact pixel-diff verification:** `1280×720`, `preset='high'`, deterministic seeded `Math.random` + `GTAOPass.pdNoiseTexture`, frozen `dt = 0` frame, compared pixel-for-pixel against a clean `origin/master` (`013e4a21`) reference worktree.

## 2. Summary of Optimizations & Improvements

### A. Pixel-Identical Memory Footprint (`982246bd`)
1. **Release idle `ImageBitmap`s & visible-only `TextureWarmer` (`src/engine/texture-memory.js`, `src/game.js`):** Track watched GLB textures (`WeakRef`), close un-uploaded `ImageBitmap`s on hidden LOD1/LOD2, staged ruins, and off-scene templates back to encoded `<img>` stand-ins after load while keeping visible meshes' `ImageBitmap`s intact until first GPU upload (guaranteeing bit-exact decoding), and skip hidden subtrees in `TextureWarmer.add()`.
2. **Evict superseded 512 px terrain `DataArrayTexture`s (`src/art/terrain/terrain.js`):** Remove replaced 512 px terrain arrays from `sessionCache` once 1024 px arrays swap in (-33.6 MB VRAM on snow/desert high).
3. **Skip unused vegetation atlas strips (`src/art/terrain/vegetation.js`):** Inspect placed species before loading `needles*` (28 MB) or `foliage*` (84 MB), binding a 1×1×1 dummy `DataArrayTexture` when a family is absent.
4. **Canonical-URL deduplication of shared library textures (`src/art/lib-textures.js`, `src/art/building-library.js`, `src/art/vehicle-library.js`):** Share one GPU texture across start-tier (`512`) and full-tier (`1k`) building/vehicle consumers while isolating cloned `KHR_texture_transform`/`texCoord > 0` consumers.
5. **Lazy-allocate decoy refraction render targets (`src/render/decoy-refraction.js`):** Keep `colorRT`/`depthRT` at 1×1 when idle (-11.1 MB VRAM at 720p / -25 MB at 1080p).
6. **Scope M15 Paris caches & drop raw GLB buffers (`src/art/m15-paris.js`):** Wire `keepEncodedImages` on Paris `GLTFLoader` and scope `PAINTED_IRON_SETS`, `MAT_CACHE`, and `GLB_CACHE` through `sessionCache`.

### B. Pixel-Identical Load-Time, Draw-Call & CPU Latency (`fe3ca604`)
1. **Eliminate speculative BC7 tier-2 shader compile (`src/engine/gpu-compress.js`):** Defer encoder compile in `prewarm()` until `_calibrate()` selects a tier.
2. **Layer-isolated vehicle GPU warm-up (`src/art/vehicle-model.js`, `src/game.js`):** Isolate `warmVehicleArt` renders onto `WARM_LAYER` (vehicles, wrecks, LODs, lights, shadow cameras only) with 1 pass instead of re-rendering the entire scene twice per part; skip perspective-only `mirrorWarm` on ortho cameras; honor `skipFrames` when `warmFrame === false`.
3. **Static draw-call merging on M15 Paris & M12 Tunis (`src/art/m15-paris.js`, `src/missions/scripts/m12.js`):** Merge Seine quay embankment chains (~350 → 8 calls), collapse Bancs Davioud (11 → 3 `InstancedMesh`es), add `addDepthMerge()` on `m15:living_city`, and merge M12 `buildArcades()` into 3 static meshes (-68 calls on `m12`, -61 calls on `m15`).
4. **Zero-allocation per-frame hot paths (`src/engine/renderer.js`, `src/engine/gtao-alpha.js`, `src/world/world.js`, `src/game.js`):** Reuse `_shadowView` in `fitShadowToView()`, iterative stack walk skipping leaf `isBone` nodes in `AlphaAwareGTAOPass._renderNormals()`, cached `_belSubs` snapshot in `World.runBelTicks()`, zero-alloc `Game._lossCondition()`.

### C. Debug Mode "Video" Incremental Solution Playback (`5718e30e`)
- Added `Game.resetMissionInPlace()` and `DebugMode._prepareForPlayback()` to reuse the already-loaded mission scene, terrain, water, buildings, textures, shaders, and spatial chunks on **Video** (`startWalkthrough`) and **SOL** (`startReplay`) clicks instead of tearing down and reloading the mission.
- Captures an immutable tick-0 snapshot, listener baselines, and `world` own-key set (`_t0WorldKeys`) at load end; fast-paths pristine tick-0 clicks (guarded by `world._dirtyT0`), deterministically restores tick > 0 simulation/VFX/RNG/set-pieces/marks/blood/trails while stripping solution-stamped ad-hoc `world` properties (`sneakTurns`, `_m19Car*`), caches solution/walkthrough modules, and falls back cleanly to a warm reload on `_irreversibleVisual` mutations or difficulty/def-option changes.

### D. Cliff-Top Crest Transition Audit Across All 29 Missions (`98c33c8f`)
- Audited all 29 missions: 12 have no cliffs, 3 have crisp architectural masonry/spoil structures left authentic (`m12, e02, e04`), and all **14 natural cliff missions** (`m03, m04, m05, m07, m08, m10, m11, m13, m14, m20, m21, e05, e07, e08`) were upgraded visual-only (`emptyGameplay`) with rounded eroded crests, welded rim normals, color feathering, and (on `m05` Blind Justice) a wind-packed alpine snow cornice + sparse stratified granite caprock ledges.

## 3. Full 29-Mission Before / After Table

### 29-Mission Averages

| Metric | Baseline (`013e4a21`) | After (`perf-great`) | Delta | % Change |
|---|---:|---:|---:|---:|
| Mission Load Time (s) | 62.4 | 25.9 | -36.6 | -58.5% |
| Peak JS Heap (MB) | 581.4 | 584.8 | +3.4 | +0.6% |
| Steady JS Heap (MB) | 137.5 | 134.8 | -2.7 | -2.0% |
| GPU Total VRAM (MB) | 948.8 | 862.2 | -86.6 | -9.1% |
| GPU Textures (MB) | 854.2 | 776.5 | -77.7 | -9.1% |
| GPU Buffers (MB) | 83.4 | 74.5 | -8.9 | -10.7% |
| Pinned `ImageBitmap`s (MB) | 168.9 | 70.5 | -98.4 | -58.3% |
| Peak Process PSS (MB) | 2775.4 | 2603.1 | -172.3 | -6.2% |
| Shader Programs | 145.8 | 120.0 | -25.7 | -17.6% |
| Draw Calls (avg) | 407.3 | 403.0 | -4.3 | -1.1% |

> **Note on isolated per-frame CPU timings:** Because the 29-mission sweep runs 4 Chromium SwiftShader instances in parallel on shared CPU cores, per-frame timings carry ~10–15% CPU contention variance; single-instance isolated spot checks confirmed real CPU latency reductions (`m12` sim step `1.84 → 0.79 ms` `-57%`, `m15` sim step `1.32 → 0.70 ms` `-47%`, `m15` render CPU p50 `75.3 → 55.8 ms` `-26%`).

### Top 3 Heaviest Missions & Memory Drivers

| Rank | Mission | Peak PSS (Before → After) | Peak JS Heap (Before → After) | GPU VRAM (Before → After) | Load Time (Before → After) | Primary Drivers |
|---:|---|---:|---:|---:|---:|---|
| 1 | `m15` | 4667.6 → **4449.9 MB** (-217.7) | 1446.8 → **1336.4 MB** (-110.4) | 1481.2 → **1431.8 MB** (-49.4) | 77.3 → **54.4 s** | 9.39M tris of Haussmann Paris city blocks (`paris_urban_apron`), 444 MB GPU geometry buffers, 436 textures, 1,755 geometries |
| 2 | `m04` | 3314.4 → **3164.9 MB** (-149.5) | 821.7 → **785.3 MB** (-36.4) | 1122.1 → **978.4 MB** (-143.7) | 70.0 → **23.5 s** | Snow terrain/vegetation arrays, railway bridge + rolling stock, 1,344 geometries (146 MB buffers), 330 textures |
| 3 | `m07` | 3284.5 → **3161.4 MB** (-123.1) | 680.6 → **670.8 MB** (-9.8) | 1105.9 → **1002.3 MB** (-103.6) | 81.6 → **30.5 s** | Concrete U-boat pens + Type VIIC U-boats, 397 textures, snow-theater terrain/cliff assets, 865 geometries |

### Per-Mission Breakdown (All 29 Missions)

| Mission | Load s (B→A) | Peak Heap MB (B→A) | Steady Heap MB (B→A) | GPU Total MB (B→A) | Bitmaps MB (B→A) | Peak PSS MB (B→A) | Calls (B→A) | Progs (B→A) | Tris (A) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `m01` | 61.2→13.4 | 457.1→458.5 | 97.8→93.9 | 944.3→848.1 | 50.0→12.7 | 2428.8→2316.1 | 197→197 | 155→117 | 1,138,049 |
| `m02` | 59.3→20.1 | 430.3→407.7 | 98.6→96.9 | 802.2→775.5 | 84.5→0.2 | 2387.2→2308.2 | 514→514 | 158→134 | 1,269,472 |
| `m03` | 68.2→26.6 | 575.0→543.3 | 116.9→115.8 | 918.1→843.4 | 194.1→119.2 | 2783.3→2589.3 | 243→242 | 166→141 | 1,614,892 |
| `m04` | 70.0→23.5 | 821.7→785.3 | 162.5→157.5 | 1122.1→978.4 | 232.3→133.0 | 3314.4→3164.9 | 337→337 | 180→146 | 2,883,716 |
| `m05` | 60.0→24.0 | 505.0→506.1 | 133.1→132.1 | 877.8→846.4 | 80.3→20.6 | 2473.9→2592.4 | 341→345 | 144→127 | 1,015,055 |
| `m06` | 73.1→28.5 | 511.2→462.8 | 118.1→115.5 | 1088.8→1004.4 | 145.4→20.2 | 2835.2→2542.7 | 464→464 | 151→115 | 2,945,909 |
| `m07` | 81.6→30.5 | 680.6→670.8 | 166.0→162.1 | 1105.9→1002.3 | 232.2→99.1 | 3284.5→3161.4 | 413→413 | 179→153 | 2,562,521 |
| `m08` | 65.2→24.0 | 509.4→586.5 | 166.0→163.4 | 855.9→804.7 | 84.4→22.3 | 2473.5→2504.6 | 291→291 | 138→117 | 2,035,615 |
| `m09` | 55.5→32.0 | 457.7→469.4 | 109.8→107.3 | 874.8→781.8 | 146.9→52.0 | 2435.0→2326.0 | 306→304 | 132→109 | 2,124,982 |
| `m10` | 117.9→67.2 | 639.1→573.8 | 165.4→159.4 | 925.5→794.5 | 144.7→96.2 | 2705.5→2524.1 | 253→254 | 144→107 | 2,713,878 |
| `m11` | 63.0→26.8 | 620.8→638.2 | 164.6→161.9 | 977.3→895.8 | 166.3→78.4 | 2800.0→2685.6 | 273→273 | 136→116 | 1,971,232 |
| `m12` | 62.5→19.6 | 517.2→508.5 | 123.8→119.4 | 888.5→839.4 | 107.2→11.9 | 2507.7→2366.1 | 542→474 | 133→111 | 1,311,104 |
| `m13` | 53.0→29.8 | 429.8→435.5 | 111.1→108.5 | 814.8→741.1 | 70.2→40.2 | 2240.4→2160.4 | 293→293 | 142→116 | 1,143,963 |
| `m14` | 51.7→19.0 | 639.3→608.7 | 142.8→140.9 | 847.5→768.3 | 163.2→106.6 | 2719.2→2532.8 | 292→292 | 144→121 | 3,265,064 |
| `m15` | 77.3→54.4 | 1446.8→1336.4 | 237.3→233.7 | 1481.2→1431.8 | 121.4→47.1 | 4667.6→4449.9 | 1309→1248 | 152→131 | 9,388,914 |
| `m16` | 59.2→22.1 | 544.0→568.3 | 137.6→132.8 | 985.6→858.2 | 160.4→72.9 | 2789.4→2466.0 | 443→443 | 143→123 | 1,898,701 |
| `m17` | 71.6→21.0 | 604.3→661.6 | 143.8→139.9 | 914.7→784.8 | 334.7→222.3 | 2881.4→2702.1 | 274→274 | 146→123 | 4,035,451 |
| `m18` | 65.6→23.5 | 556.3→546.3 | 136.6→132.4 | 1114.1→1049.7 | 119.9→33.7 | 3064.0→3022.6 | 483→483 | 154→125 | 3,340,760 |
| `m19` | 73.5→21.8 | 629.4→669.3 | 160.2→154.4 | 1091.4→858.3 | 307.1→249.8 | 3176.6→2913.1 | 280→281 | 149→122 | 3,147,331 |
| `m20` | 68.8→19.4 | 543.7→583.1 | 154.9→150.3 | 1101.8→1008.1 | 214.0→78.9 | 3116.2→2858.7 | 611→611 | 150→121 | 3,196,457 |
| `m21` | 59.3→29.1 | 603.9→624.7 | 165.6→162.6 | 1094.8→924.8 | 245.4→115.5 | 3145.5→2805.4 | 618→618 | 152→132 | 2,776,574 |
| `e01` | 46.0→11.2 | 498.5→492.0 | 95.6→94.6 | 744.2→704.1 | 147.4→19.9 | 2285.7→2074.5 | 404→404 | 120→92 | 3,218,622 |
| `e02` | 60.6→21.0 | 402.3→475.9 | 139.7→137.4 | 686.7→533.5 | 61.0→49.0 | 2054.4→1750.2 | 435→435 | 130→85 | 2,807,809 |
| `e03` | 40.7→29.6 | 495.7→507.4 | 102.2→101.1 | 809.0→797.6 | 149.6→61.4 | 2441.5→2318.2 | 378→378 | 138→114 | 4,011,528 |
| `e04` | 56.6→18.6 | 535.0→523.1 | 116.6→115.9 | 878.2→817.5 | 186.4→68.6 | 2688.6→2562.7 | 400→400 | 148→122 | 3,816,703 |
| `e05` | 35.7→23.1 | 447.0→448.5 | 102.6→103.1 | 736.6→693.7 | 203.4→23.8 | 2236.1→2028.9 | 463→463 | 110→101 | 3,338,080 |
| `e06` | 46.3→22.0 | 556.4→576.8 | 126.0→124.3 | 990.5→899.4 | 240.5→107.6 | 2882.9→2600.9 | 334→334 | 137→124 | 1,275,008 |
| `e07` | 51.7→23.4 | 576.2→618.7 | 136.9→135.4 | 1028.4→947.6 | 194.3→41.0 | 2926.5→2649.2 | 267→267 | 145→116 | 1,154,040 |
| `e08` | 55.8→25.5 | 627.8→672.2 | 156.4→156.3 | 814.8→771.5 | 309.5→40.0 | 2741.8→2511.7 | 355→355 | 151→120 | 4,583,888 |

## 4. Bit-Exact Pixel-Diff Verification (Zero Graphics Quality Change)

Verified against pristine `origin/master` (`013e4a21`) after all memory and latency optimizations (Commits 1–2, prior to the intentional cliff-top art upgrade):

| Mission | Viewport | Changed Pixels | % Changed | Max Channel Diff | PSNR | Local Screenshot Pair |
|---|---|---:|---:|---:|---:|---|
| `m01` | 1280×720 | 0 / 921,600 | 0.00000% | 0 | ∞ (exact) | `~/placement-audit-screenshots/perf/m01-{before,after}.png` |
| `m08` | 1280×720 | 0 / 921,600 | 0.00000% | 0 | ∞ (exact) | `~/placement-audit-screenshots/perf/m08-{before,after}.png` |
| `m12` | 1280×720 | 0 / 921,600 | 0.00000% | 0 | ∞ (exact) | `~/placement-audit-screenshots/perf/m12-{before,after}.png` |
| `m15` | 1280×720 | 842 / 921,600 | 0.09136% | 31 | 74.45 dB | `~/placement-audit-screenshots/perf/m15-{before,after}.png` |

(`m15`'s 0.09% / 74.45 dB difference is solely two 20-px animated Seine boat wake strips advancing on wall-clock time; all buildings, merged quays, and merged benches had 0 changed pixels.)

## 5. Debug Mode "Video" Incremental Playback — Before / After

All transitions verified with `reusedScene: true` (100% of clicks) and real-browser end-to-end solution playback to **WIN (`0` detections, `0` exposures)** on `m01`, `m05`, and `m11` after 3 s live play → Video → abort at tick 0 → repeat in-place reset, plus `_irreversibleVisual` warm-reload fallback.

| Mission | Baseline `c1` Fresh (ms / +Heap) | Baseline `c2` After 3 s Play (ms / +Heap) | Baseline `c3` Repeat (ms / +Heap) | Incremental `startWalkthrough` (Click-to-Start / Heap Δ / PSS Δ) | Speedup |
|---|---:|---:|---:|---|---:|
| `m01` | 37,947 ms (+393 MB) | 20,825 ms (+384 MB) | 9,513 ms (+305 MB) | `c1`: **116.5 ms** (+19.3 MB) · `c2` (`bench_video`): **45.6 ms** · `c3`: **9.1 ms** (+0.0 MB, +3.7 MB PSS) | **326× – 1,045×** |
| `m05` | 52,347 ms (+405 MB) | 28,833 ms (+364 MB) | 10,132 ms (+364 MB) | `c1`: **138.8 ms** (+18.3 MB) · `c2` (`bench_video`): **110.1 ms** · `c3`: **17.1 ms** (+0.0 MB, +8.0 MB PSS) | **262× – 593×** |
| `m11` | 58,856 ms (+538 MB) | 28,568 ms (+510 MB) | 14,077 ms (+672 MB) | `c1`: **187.3 ms** (+21.9 MB) · warm `c2`: **182.6 ms** · warm `c3`: **60.6 ms** | **156× – 314×** |
| `m15` | 61,787 ms (+1581 MB) | 74,714 ms (+1362 MB) | 50,751 ms (+1617 MB) | `c2` (after 3 s play): **222.7 ms** (+4.0 MB heap, -0.8 MB PSS); 100% scene reuse | **335×** |

> Note: When `warmFrame = false` (benchmark harness mode), whichever first walkthrough frame pans into previously unrendered regions compiles SwiftShader WebGL programs once; in normal play (`warmFrame = true`), shaders are already warm at load end so every click runs in **9–223 ms**.

## 6. Cliff-Top Crest Transition Audit (All 29 Missions)

- **12 non-cliff missions:** `m01, m02, m06, m09, m15, m16, m17, m18, m19, e01, e03, e06`.
- **3 architectural masonry/spoil structures (kept authentic):** `m12` (mosque platform), `e02` (tufa retaining wall/balustrade), `e04` (spoil heap).
- **14 natural cliff missions upgraded (visual-only, zero collision/nav/solution regressions):**
  - `m05` Blind Justice: wind-packed alpine snow cornice (`m05:massif_cornice`) + sparse stratified granite caprock ledges (`m05:massif_crest_rock`) + softened upper `massifFace` normals.
  - `m08, m10, m11` (`terrainScarpG`): 5-row cosine-rounded eroded `lipGeometry` + vertex-colored sand-to-caprock feathering (`scarpTopMaterial`) + upper-strata sand-dusting + welded rim normals + merged crest spall stones (0 extra draw calls).
  - `m03, m04, m07, m13, m14, m20, m21, e05, e07, e08` (`naturalCliffG`): thickness-clamped rounded upper crest roll-back (preserving flush dam abutments on `m03`), cap-tone color feathering, and position-matched welded rim normals across `gFace`/`gCap` (0 extra draw calls, 0 degenerate normals).

### Local Before/After Screenshot Pairs (Never Committed/Pushed)

Stored locally in `~/placement-audit-screenshots/cliff-tops/` (host `~/.antigravity-shadow-six-assets-home/placement-audit-screenshots/cliff-tops/`):

- `e05_cliff_nw-before.png` / `e05_cliff_nw-after.png`
- `e05_cliff_w1-before.png` / `e05_cliff_w1-after.png`
- `e07_ridge_face-before.png` / `e07_ridge_face-after.png`
- `e07_spur_w-before.png` / `e07_spur_w-after.png`
- `e08_bluff-before.png` / `e08_bluff-after.png`
- `m03_cliff_e-before.png` / `m03_cliff_e-after.png`
- `m03_rim_s-before.png` / `m03_rim_s-after.png`
- `m04_cliff_hq-before.png` / `m04_cliff_hq-after.png`
- `m04_cliff_ne-before.png` / `m04_cliff_ne-after.png`
- `m05_massif-before.png` / `m05_massif-after.png`
- `m05_summit_rim-before.png` / `m05_summit_rim-after.png`
- `m07_crags_e-before.png` / `m07_crags_e-after.png`
- `m07_ridge_n-before.png` / `m07_ridge_n-after.png`
- `m08_plateau-before.png` / `m08_plateau-after.png`
- `m08_wadi_drop-before.png` / `m08_wadi_drop-after.png`
- `m10_shelf-before.png` / `m10_shelf-after.png`
- `m11_mesa_se-before.png` / `m11_mesa_se-after.png`
- `m11_quarry_rim-before.png` / `m11_quarry_rim-after.png`
- `m13_rocks_se-before.png` / `m13_rocks_se-after.png`
- `m14_ridge-before.png` / `m14_ridge-after.png`
- `m14_spit_s-before.png` / `m14_spit_s-after.png`
- `m20_cliff_w-before.png` / `m20_cliff_w-after.png`
- `m21_crag-before.png` / `m21_crag-after.png`

