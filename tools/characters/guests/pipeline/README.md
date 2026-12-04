# SHADOW SIX character pipeline

Character spec JSON → Blender 4.2 + MPFB 2.0.8 (CC0 MakeHuman assets) → GLB skinned to the Quaternius UAL skeleton, with one atlas, LOD0/1/2 and a hideable headgear mesh. A shared `anims.glb` holds every clip for that skeleton, and `weapons.glb` holds the props and their sockets.

Proven end to end on the Green Beret (`specs/greenberet.json`) and a German rifleman (`specs/german_rifleman.json`), plus 10 seeded enemy variants (`specs/gen/`).

Paths below are relative to `scratchpad/chars/pipeline/`. `$S` is the scratchpad.

## Commands
| Step | Command | Output |
|---|---|---|
| Build one character (about 10–15 s) | `tools/bl.sh blender/build_char.py specs/<id>.json ../out` | `../out/<id>.glb` (final), `<id>.report.json`, `<id>_{albedo,normal}.jpg`, `<id>_orm.jpg`, `<id>_alpha.png`, `<id>.blend`, `<id>.raw.glb` |
| Build many (4 in parallel) | `tools/build_many.sh ../out/gen specs/gen/*.json` | one GLB and log per spec |
| Enemy variant specs | `python3 tools/enemy_spec.py --type rifleman --variants 16 --out specs/gen` | Types: rifleman, trooper, sergeant, officer, mg, afrika, winter, crew |
| Weapons and props | `tools/bl.sh blender/build_weapons.py ../out` | `../out/weapons.glb` (15 props, 1 material, 300 KB) |
| Animation library | `node web/serve.mjs 8793 &` then `node tools/run_page.mjs web/jobs/build_anims.js /tmp/x` | `../out/anims.glb` (61 clips, 2.85 MB) and `anims.json` |
| Review renders | `JOB_ARGS='{"chars":[{"url":"/chars/out/<id>.glb","name":"x","weapon":"kar98k"}],"weapons":"/chars/out/weapons.glb","views":["heads","turn","game1x","game2x","strip"],"clips":["walk"]}' node tools/run_page.mjs web/jobs/review.js ../review/final/v 1600 900` | PNGs: head close-ups (front/side/¾), 8-view turnaround, orthographic game camera (pitch 40°, 40 and 80 px/m), animation frame strips |
| Headgear gallery and fit test | `tools/bl.sh blender/test_headgear.py specs/<id>.json <outprefix> m35,beret,...` | `<outprefix>_<type>_{f,s}.png` and `_fit.json` |
| Offline rebind only | `python3 tools/rebind.py raw.glb out.glb [--extras x.json] [--no-quantize]` | GLB on the UAL skeleton, KHR_mesh_quantization |

- `tools/bl.sh` sets `BLENDER_USER_RESOURCES=$S/realism/characters/bl_user`, where MPFB is enabled.
- The server is `web/serve.mjs`, port 8793. It serves `/vendor/` (three r186), `/ex/` (three examples) and `/` (the scratchpad). A `POST /save?path=` writes under `chars/`.

## Spec format (`specs/greenberet.json` is the reference)
```jsonc
{ "id": "greenberet",
  "body": { "age_years": 34, "muscle": 0.95, "weight": 0.72, "proportions": 0.8, "height_m": 2.0,   // bible §0.4: age = 0.5+(y-25)/130; height calibrated on the measured mesh
            "modifiers": { "head/head-square": 0.6, "nose/nose-hump-decr": 0.4, "cheek/cheek-bones-incr": 0.5, "eyebrows/eyebrows-trans-down-up": -0.3 } },
            // any MPFB target: file name, bare name (+ sign picks incr/decr, up/down, in/out…), or bipolar category; l-/r- sides auto-added
  "skin": { "base": "middleage_caucasian_male", "tint": [1.06,0.97,0.93], "ruddy": 0.35, "stubble": 0.25 },
  "brows": { "asset": "eyebrow010", "color": [0.09,0.06,0.045] },
  "hair": { "style": "crop|none", "color": [0.11,0.075,0.05], "length": 0.006 },
  "facial_hair": "none|moustache|beard", "glasses": false,
  "outfit": "heer_m40|heer_m36|dak|winter_smock|panzer|officer_heer|british_bd|british_smock|commando_sleeveless|commando_jumper|wetsuit|civilian_tweed",
  "outfit_opts": { "tunic": [r,g,b], "trousers": [...], "boots": [...], "camo_cols": [[...]], "shorts": true, "rolled": true },   // sRGB 0..1
  "kit": ["belt","belt_web","ystraps","braces","ammo_pouches","bread_bag","canteen","gasmask_can","bayonet","holster_r","decoy_radio","shovel_back","pick_belt","knife_sheath_chest","no_details"],
  "headgear": { "type": "m35|mk3|pith|beret|watch_cap|comforter|officer_cap|field_cap|dak_cap|camo_cap|flat_cap|side_cap",
                "color": [...], "camo": [[...]], "badge": true, "drape_deg": 22, "pulled": "right",
                "offset": { "up": 0, "fwd": 0, "pitch_deg": 0, "roll_deg": 0, "yaw_deg": 0, "scale": 1 } },   // per-character overrides
  "weapon": { "primary": "kar98k" },
  "budget": { "lod0": 12000, "lod1": 5000, "lod2": 2000 }, "atlas_size": 1024 }
```

## Blender modules (`blender/`)
| Module | Role | Key functions |
|---|---|---|
| `body.py` | MPFB human | `calibrated_body(spec)` (height-macro calibration), `resolve_target(name, v)`, `finalize_body(human, spec)`: rig `game_engine`, skin, low-poly eyes, brows, lashes, bakes shape keys, grounds the mesh, refits the rig |
| `measure.py` | Landmarks | `measure(human, rig, parts)`: crotch, belt, knee, brow line, eye top and centres, crown, ears, nape, skull slices, bone heads/tails |
| `shell.py` | Garment engine | `make_shell(ctx, name, face_pred, offset_fn, smooth, shape_fn, cuts=[(co, n[, sel])])`: body-surface shell with inherited skin weights, anatomy smoothing with push-out, plane-cut hems and rim fold. Also `slice_convexify`, `delete_covered` |
| `uniform.py` + `outfits.py` | Period garments | `top(hem, sleeves, collar, open_v)`, `legs(bottom, style)`, `boots(style=jack/riding/ankle/lace_high/shoe/flippers)`, `gaiters`, `fullsuit`; presets in `outfits.build_outfit` |
| `kit.py` | Insignia and kit | Pleated pockets, buttons, shoulder straps, collar tabs (no swastikas or eagles), belts, Y-straps and braces, and the belt-hung items (`Kit.hang(deg, drop, builder)`), `glasses` |
| `headfit.py` + `headgear.py` | Headgear fit | See the next section |
| `skin.py` | Face look | Masks (beard, flush), skin tint, stubble, ruddiness, crop `hair_cap` (smoothed hairline), `facial_hair` (moustache ≥ 3.4 cm half-width; a toothbrush shape is impossible by construction) |
| `bake.py` | Budget pass | `strip_helpers`, `join`, `atlas_uv` (face ×2.2 texel boost), `bake_atlas` (Cycles GPU: diffuse×AO, normal, roughness → albedo JPEG, normal JPEG, ORM), `make_lod`, `_mask` attribute (skin/cloth) |
| `build_weapons.py` | Weapon props | Part DSL (`W().box/.cyl/.sock`) for kar98k, mp40, mg34, mg42, luger, walther_p38, colt1911, no4_sniper, thompson, knife, harpoon_gun, syringe, time_bomb, remote_bomb, stick_grenade. Sockets: `grip_r`, `grip_l`, `butt`, `muzzle`, `sling_f`, `sling_b`, `tip`, `scope`, `bipod`. Weapon space: +Z muzzle, +Y up, origin = right grip |

## Headgear fit guarantee (`headfit.py`)
1. The skull is measured from the finished mesh: a polar table of the scalp, ears and hair radius per 10° and per cm; the brow top from the brow mesh; the eye top and centres; ear top and bottom; nape (ear bottom minus 8 mm).
2. Each headgear is built radially around those measurements.
   - The rim follows `rim_profile(front, side, back)`, with the front at brow + 10–16 mm.
   - Caps get a band that hugs the skull at req + 5 mm.
   - Visors start at the band front and have their tip clamped at or above eye-top + 8 mm.
3. Per-character `offset` overrides are applied, then everything is pushed out of the head and hair surface by 4–6 mm.
4. Verification: rays from the top of each eyeball (yaw −25…25°, elevation 0/5/10°) must not hit the headgear, and the lowest front edge must be at or above the brow line. On a failure the headgear is lifted 2 mm at a time, up to 3 cm. The result goes in `report.headgear_fit`.
5. Current results: all 10 types report `eyes_clear` on both test heads (`review/headgear_fit_report.json`). The front edge sits 10–30 mm above the brow.

## Runtime (web/, ES modules, three r186)
```js
import { loadCharacter, loadAnimLibrary, createHumanoid, lodFor, patchShading } from './charkit.js';
import { loadWeapons, equip, twoBoneIK, HOLD } from './weapons.js';
import { assignVariants, instanceJitter } from './variety.js';
const lib = await loadAnimLibrary('out/anims.glb');            // clips by game name; meta: loop, duration, groundSpeed (m/s)
const tpl = await loadCharacter('out/greenberet.glb');         // meshes LOD0, LOD0_alpha, LOD1, LOD2, headgear; scene.userData.shadowSix
const h = createHumanoid(tpl, lib);                            // h.object, h.bones, h.parts, h.mixer
h.setAnim('walk', { speed: 1.4 });                             // foot-slide fix: timeScale = speed / (groundSpeed * pelvisRatio)
h.setAnim('die', { loop: false });  h.update(dt);
h.autoLOD(pxPerMetre);   h.show('headgear', false);  h.setColors({ tint: [1,1,1] });  h.setDisguise(bool);
const W = await loadWeapons('out/weapons.glb'); equip(h, W, 'kar98k');   // re-solved on every setAnim
// holds: aim / lowready (right palm grip, forward = shoulder->palms, LEFT-HAND two-bone IK to grip_l each frame),
//        sling (right shoulder, muzzle up), back (crawl/swim/carry), drop (die/dead/surrender), hand (pistol/knife/syringe/bombs)
```

- **Clip names** (61): idle walk run sprint walk_formal crouch_idle crouch_walk crawl crawl_idle swim swim_idle dive aim aim_up aim_down shoot rifle_shoot reload pistol_idle kneel_shoot punch jab stab syringe throw plant use pickup open climb lower_ladder carry_idle carry_walk carry_barrel drag die dead hit hit_head knockback surrender handsup_held salute wave look_around talk phone fold_arms yes no drive sit sit_enter sit_exit push dig bury chop stand_up roll torch.
- **Clip sources:**
  - UAL1/UAL2, CC0.
  - the prone set (`crawl*`, `crawl_idle*`, `prone_*`, `go_prone`, `get_up`, `die_prone`, `dead_prone`): authored keyframes in `tools/characters/prone/` (see `docs/crawl-animation.md`).
  - Keyed with the `poses.js` DSL: surrender, handsup_held, salute, wave, look_around, stab, syringe, kneel_shoot, drag, lower_ladder, carry_idle, rifle_shoot, dive, dead.
- **Adding a clip:** add one `K(name, {base, upper, keys:[{t, base_t, dirs:{bone:[x,y,z]}, spine, head, pelvisY}]})` in `authoredClips`, then rerun `build_anims.js`.

## Measured results (proof characters)
| | Green Beret | German rifleman |
|---|---|---|
| LOD0 + headgear + brows (tris) | 11 306 + 352 + 192 = **11 850** | 11 030 + 628 + 192 = **11 850** |
| LOD1 / LOD2 (tris) | 5 000 / 2 000 | 5 000 / 2 000 |
| Materials | 2 (atlas, alpha brows) | 2 |
| GLB size (anims excluded) | **1.15 MB** | **1.17 MB** |
| Build time | 9.4 s | 11.5 s |

- **Rebind accuracy:** joint error at most 6e-16 m.
- **Variant GLBs:** 1.17–1.19 MB each.
- **Review images** in `../review/`: `heads_closeup.jpg`, `turnaround.jpg`, `game_1x_crop_1to1.jpg`, `game_2x.jpg`, `strips_{greenberet,german}.jpg`, `headgear_fit_gallery.jpg`, `tmp/faces_sheet.jpg` (enemy variety).

## Known limits and next steps
- **Garments** are body shells (perfect fit, inherited weights), not cloth-simulated. There are no wrinkle normal maps yet; baked AO carries the folds.
- **Animations:**
  - `crawl` groundSpeed is 0.14 m/s: the hands, not the feet, drive it, so tune the crawl speed in-game.
  - `anims.glb` is 2.85 MB. Sharing time accessors, or meshopt compression, would shrink it.
  - UAL pistol poses stand in for rifle aim; the left-hand IK fixes the support hand.
- **Weapons** are low-poly primitive props, fine at game zoom and crude at close zoom. The CC-BY Kar98k (`models.md`) could replace them, keeping the sockets.
- **Not yet built:**
  - A disguise outfit in the same GLB (`setDisguise` toggles `outfit*` / `disguise*` parts once built).
  - The diver's rebreather, the Sapper's satchel, grenades on the chest.
  - Per-instance cloth tint in the shader.
- **Faces:** the 16 archetypes run at ×1.4 strength with ±0.25 jitter. They read as different people at close zoom, but share one MakeHuman skin texture per age band. Skin decals (scars, wrinkles) are the next variety lever.

## Licences
- MakeHuman/MPFB system assets: CC0. Only system assets are used, and MPFB (GPL) code is not shipped.
- Quaternius UAL1/UAL2: CC0.
- ambientCG Fabric030, Fabric045, Rubber004: CC0.
- All geometry generators, keyed clips, crawl, IK, headgear, weapons and uniforms are project code (CC0).
- No swastikas, SS runes or death's heads anywhere. Insignia are plain collar tabs and shoulder straps, and cap badges are plain roundels.

## Guests runtime (rework guests r1)
- `web/guestkit.js`: `loadGuestLib()` = `commandos_b/out/anims.glb` (rework gaits, crawl v2, prone death) + `guests/out/guest_anims.glb` overlay (guest clips win);
  `createGuest(tpl, lib, {id})` wraps `charkit.createHumanoid` (charkit/ground/synth/weapons copied from commandos_b; previous guests copies in `web/orig_r1/`).
  - speed picks the gait: walk -> walk | walk_fast, run -> run_slow | run | run_fast, tied_walk -> tied_walk | tied_walk_fast.
  - `setTied(bool)`: idle/walk/run -> tied_idle/tied_walk (run capped at 2.3 m/s). `setFollowing(bool)`: idle/walk -> follow_idle/follow_walk (M17 single file).
  - M17 guests (Gilbert + 4) cannot crawl: crawl/crawl_idle -> crouch_walk/crouch_idle.
  - stand -> crawl plays go_prone first; crawl -> stand plays get_up; die while running -> die_run_{0,25,50,75} (nearest run phase),
    forward fall, root moved 1.3 m on completion -> dead_prone. Posture changes fade 0.35 s.
  - clips with meta.travel / travelYaw / next (die_run*, board_boat, board_truck, board_car): at the end guestkit moves/turns the root and plays `next` with no fade.
- `web/ground.js` (guests copy): toe/boot penetration raised by the full depth; `footLift()` = constant pelvis lift for standing/gait clips (STAND_CLIPS).
- `web/guest_synth.js` (poseClip / overlay), `web/guest_board.js` (boarding), `web/jobs/build_guest_anims.js` (all guest clips).
- Build: `PORT=8851 node tools/run_page.mjs web/jobs/build_guest_anims.js ../rw/bld` ; sidecars: `python3 ../tools_sidecar.py`.
- Verify: `cd ../rw && JOB_ARGS='{"ids":[...guests]}' node run.mjs job_anim.js final` (copy of chars/anim_check on guestkit; summ.py), strips `job_strip.js` + `sheet.py`, game view `job_game.js`.

## LIGHTS OUT guests (2026-11)
Tonino Esposito (`tonino`, key 7) and Grethe Holm "Lark" (`grethe`, key 8; `grethe_aux` = her grey signals-auxiliary
uniform, worn from e06 on: manifest `roles.grethe.uniform`, humanoid-real `wearsUniform`). Same pipeline, same budgets as
the six: LOD0 ≤ 12 000 tris with the headgear and the alpha card, LOD1 5 000, LOD2 2 000, two materials (1024 atlas with
the face texel boost, alpha brows).

| Part | Where |
|---|---|
| Specs | `../specs/{tonino,grethe,grethe_aux}.json` (period clothes, no insignia; notes in each spec) |
| Outfits | `blender/guest_outfits.py`: `civ_boy_naples` (Tonino: outgrown V-neck jumper over a collarless shirt, too-big short trousers, bare shins, oversized army ankle boots), `civ_coat_cph` (Grethe: petrol-blue knee coat over blouse and slipover, slacks for cycling, flat lace-ups), `nh_aux` (grey jacket, skirt, lisle stockings, black shoes) |
| Kit | `blender/kit_g.py` `extra_lo()`: `rope_belt`, `stone_pouch`, `cig_packs_waist`, `elbow_patches`, `neck_rag` (Tonino: a loose loop that settles where the neck, trapezius and collar hold it up, soft rolled section, two-lobe knot, flat ragged ends); `coat_details` (with `outfit_opts.lapel_style: shawl`: one rolled shawl collar instead of projected lapel flaps), `coat_belt`, `handbag` (the strap is the coat cut by the plane through the bag and the right shoulder), `wristwatch_l`, `aux_details` (Grethe) |
| Headgear | `blender/guest_hg.py`: `flat_cap_soft` (Tonino: crescent peak, the crown sewn onto it half way out), `kerchief` (Grethe: a dome cast onto head and hair and smoothed like cloth, folds gathered into a two-lobe knot at the nape, tails and the hanging corner; cornflower cotton with a lighter check via `headgear.check`, loose over the crown with pleats
running into the knot (`loft`, `pleats`, `hem_roll`), its corner, left and right tails stacked with real gaps), `side_cap_aux` (uniform: a folded boat seated on the hair along a built-in tilt, dipped crest, turned-up curtain with a front scallop). `headgear.tuck_hair` squashes the hair under the band (`tuck_hair()`), `headgear.clearance` sets the push-out |
| Hair, skin | `blender/guest_skin.py`: `hair_mop` (short back and sides, `edge_taper`) + `fringe_sheet()` after the cap (`hair.fringe.style: sheet`: one sheet of hair with thickness from under the band, clumped locks with split tips; `fringe_curls()` is the older bead row) (Tonino); `hair_rolled` (`hair.twist`: strands wound round the front roll, `roll_points`/`roll_end_min` keep its ends on the hairline; `front_roll: false` for the aux, swept back under the cap; `bun_style: chignon`; `temple_cut`: no sideburn wedge; `keep_hairline` + `hairline_iters`: a smooth hairline the decimation keeps), matte strand bump + clump colour; `eyes_g()` (`eyes.texture` from MakeHuman's eye set, lifted sclera, `no_ao` so the bake leaves the eyeballs out of the socket AO); `masks4` (lip tint, healed scrapes), bare-leg street dust |
| Clips | `../lo_clips/build_lo_clips.mjs`: `idle_tonino`, `throw_stone` (an over-arm street throw, 0.95 s: wind-up, step, release at 0.41 s = the sim's `THROW_TIME`, follow-through; the unit plays it out to the end), `idle_grethe`, `smalltalk`, `smalltalk_idle`, `run_lark` (a civilian run for both Larks: shorter stride, upright, no skirt tent), `walk_lark` (a civilian walk for both Larks at the six's walking speed: 0.75 m steps at 176/min instead of walk_fast's 0.84 m at 158, small arm swing, narrow track, upright) → `assets/characters/anims/guest_anims.glb` (see its header) |
| Layers | `blender/layers.py` (spec `layers`), run after the outfit and the kit: every garment / kit part is pushed out of the layers under it to `gap` (2.4 mm) where it runs along them (`RANK`: blouse < slipover < skirt < coat < collar, details, belt, patches < buckle, straps, rag), and an under-layer's faces that an outer garment covers with a margin all round are deleted. Kit pieces stack their own layers with gaps (the rag's knot bands, the kerchief's corner and tails, elbow patches 2.4 mm off a 5x5 grid) |
| Review | `../lo_clips/review.mjs` renders through the game runtime (turnaround, heads, game zooms, clip strips); `../lo_clips/zfight.mjs` checks for z-fighting (below) |

- Specs set `clean_edges: true` (shell.py `CLEAN_EDGES`): garment rims fold straight onto the skin, decimation keeps the
  open edges, inner layers get clean V planes and reach under the outer neckline (verify-r1's "spiky collars").
  Close-up rules added after the r5 review (all under `clean_edges`): the V predicate only drops faces well inside the V
  so the trim planes cut every V edge straight (no staircase of notches); a stand collar's neck faces run 3 cm down the
  neck base like its torso band (no slits); the collar band and the body's neck band keep their density through the
  decimations (`make_shell(keep_pred=...)`, `_keep` group in the budget step), so no long chord cuts inside the neck and
  lets the skin show through the collar in the posed mesh.
- Builds are deterministic: a face's dominant bone breaks ties in name order and the V bisect gets its elements in index
  order (before, a hash-ordered tie or set gave a different slipover every run). Two `SHADOW_GEO_ONLY` runs give identical
  meshes.
- Headgear hooks: verts in the bmesh int layer `nopush` keep their place through `push_radial` (the kerchief's hem rows,
  which the push used to flip up over the front roll); a builder can leave `o['_post'](bm)` to run after the push (the
  side cap moves its curtain clear of the wall it covers).
- Quick look without the bake: `SHADOW_GEO_ONLY=1 tools/bl.sh blender/build_char.py ...` saves `<id>_geo.blend` after the
  geometry stage (procedural materials) for Cycles close-ups.
- Build one at a time (Cycles bakes never in parallel; `SHADOW_BAKE_DEVICE=CPU` when the shared GPU is under VRAM
  pressure, it fails bakes silently): `tools/bl.sh blender/build_char.py ../specs/<id>.json <out>`.
- Ship: `GUESTS_OUT=<out> GUESTS_ONLY=<id> python3 ../tools_sidecar.py`, copy `<id>.glb`, `<id>.sidecar.json`,
  `<id>.spec.json` into `assets/characters/guests/`, then `tools/perf/glb_meshopt.mjs`, `glb_posfilter.mjs` and
  `glb_gzip.mjs` on the GLBs (the sidecar's `bytes` is the size before meshopt, as for the other guests).
- Z-fighting (user 2026-11-18: "Make sure there is no z-fighting in the geometry"): `node ../lo_clips/zfight.mjs <prefix>
  '{"chars":[{"label":"lark","role":"grethe"}],"poses":[["idle",0.4],["walk",0.3]],"views":["z1","z2","close","head","lod1","lod2"]}'`
  (CHROME exported) renders each pose and view through the game runtime three ways: A at the game's ortho camera, B at
  the same projection from another distance and depth range (a coplanar pair flips with the depth values), C with a
  sub-degree turn scaled so nothing moves more than ~1.5 px; plus D, a front-face depth peel that maps where the second
  surface lies within `gapMm` (0.3) of the first. Dense / area counts separate patches from 1 px contact lines. r7 on
  all three guests (idle, walk, run, throw / small talk; z1, z2, close, head, LOD1, LOD2; 312 cases): A/B dense 0,
  jitter dense 0, the largest near-coplanar patch 51 px at 2.6 px/mm (a walk crease of Lark's coat skirt; no flip).
- Budgets after r7: Tonino 10 982 + 676 + 192 = 11 850; Lark 11 063 + 736 + 192 = 11 991 (the body at its 3 800 floor:
  `outfit_opts.shoes_tris`, `coat_tris`, `coat_skirt_segs` pay for the hairline); aux 10 865 + 792 + 192 = 11 849.
- Close-up details r7: the eyeballs keep MakeHuman's own UV island at `eyes.atlas_boost` times the texels (smart project
  had squeezed them into slivers: blank pale eyes); the face (chin to brow, plus the forehead to the hairline) and the
  ears keep their density through the body collapse (a folded triangle at Tonino's mouth corner, a pale facet down Lark's
  forehead, a spiked ear).
- Portraits, voices and the knapsack watch are separate: `docs/talking-portraits.md` §10, `tools/audio/guests_lo/voices.py`,
  `tools/blender/icons/models/tools.py` (`wristwatch`, the id stays `lipstick`).

### r8 (verify-r3 round): skirts, layers, heads

- **Skirt rig** (`blender/skirt_rig.py`, runtime `src/art/characters/guests/skirt-rig.js`, spec `skirt_rig: true`): twelve
  `skirt_NN` spoke bones under the pelvis, hinged between the hips. Skirts and coat skirts are weighted to the two spokes
  either side of each vertex below the hinge, and to the pelvis above it. At run time the front spoke follows the more
  forward thigh, the back spoke the more backward one, and the sides follow their own leg (with slack, gain and spread).
  Linear blend skinning cannot keep a closed skirt outside two scissoring legs. `rebind.py` carries the spokes over to the
  UAL skeleton. Kit on a skirt rides on it: `follow_skirt` per vertex, or rigid for a bag. The aux jacket's hips ride on
  the skirt they lie on, and its buttons ride on the jacket as whole pieces (`follow_islands`).
- **Layers** (`blender/layers.py`):
  - `tuck` pulls a lower garment in under an outer one instead of pushing the outer one out.
  - `fit_under` (guest_outfits) brings the aux skirt's waistband under the jacket, keeping it inside the jacket's hem.
  - `clearance` leaves rim folds and inward-facing hem folds alone, so it never turns a fold inside out. It spreads each
    push over two rings, so the cloth drapes instead of leaving a lone spike.
  - `reseat` lifts sewn-on pieces back onto their garment as whole islands.
  - `GAP_EXTRA` gives pieces that ride on a skirt extra cloth thickness.
- **Neck** (Lark):
  - The shawl collar follows the coat's own neckline edge (`coat_neck_edge`).
  - `blouse_collar: none` gives a plain round neck at the base of the neck, above the slipover's V.
  - Inner layers keep their neck faces inside the V, so the neckline plane cuts them in one straight line.
- **Heads**:
  - The front roll follows a smoothed hairline (`roll_smooth`), not the scalp group's staircase.
  - The scalp under the hair takes the hair colour (`skin.scalp_tint`), so no light strip shows between hair and cap.
  - The aux chignon loop tucks its end under its start (`bun_segs`, `bun_groove`, `bun_n`).
  - The nape tufts are broad.
  - Tonino's peak is one closed, cloth-covered solid (`closed_peak`, `peak_thick`, `cloth_peak`, `seat`), and his fringe
    locks have volume (`fringe.bulge`).
  - The kerchief check is triplanar (`check_triplanar`), so it no longer smears over the crown.
- **Hands**: `keep_hands` (0.5) keeps the hand vertices out of the body decimation. A build stops if the hands fall
  under `min_hand_tris` (700).
- **Hurt portraits** (`tools/portraits/guests_lo/talk.py`, `PAIN_VERSION` r8): the flinch is a grimace with lids
  squeezed, brows knitted and teeth clenched behind stretched lips, the corners pulled down. It is no longer a pout.

### r9 (verify-r4 round): shared cloth transforms, no hidden coplanar layers

- **Spokes pivot on the cloth** (`skirt_rig.pivot_on_cloth`): each spoke's head sits on the skirt at the hinge height in
  its own direction, so the cloth swings out from the hip instead of climbing `R x turn` into the layer above it.
- **Aux skirt under the jacket** (`weight_skirt(rigid_top=...)`, `ride_skirt(above=...)`): the skirt is on its spokes
  alone up to its top, the jacket takes exactly the same weights from there down (pruned to the 4 glTF influences), so in
  the band where they overlap both are one rigid turn - no blend bends the two tessellations apart. The hidden band sits
  9 mm under the jacket (4.5 mm at the hem, no stand-off from the deleted skin) and is trimmed per angle to 3.5 cm over
  the jacket's hem line (`cut_above_hem`).
- **Runtime** (`src/art/characters/guests/skirt-rig.js`): leg points near the hinge line move a spoke OUT (`shiftNeed`,
  up to 7 cm) where turning cannot clear them (the throw's lunge); pushes spread onto the neighbours (`spreadShift`) so
  the ring bends round, not at one spoke. Unit-tested in `tests/unit/guest-skirt-rig.test.mjs`.
- **Lark**: slacks cut 13 cm above the coat hem (`cut_above`), coat front a real overlap step, pockets 4.2 mm proud on a
  finer grid (6 x 5) with 7.4 mm flaps, belt a 3.4 mm band 3 mm off the coat with buckle, tongue and loops; the bag's
  flap starts 4 mm inside the body (its back face lay exactly on the body's).
- **Tonino**: an even slight grin (`mouth-corner-puller` 0.2), mouth and chin held in the body collapse
  (`keep_mouth` 0.9 down to 13.5 cm under the eyes), a softer shorter fringe under the cap, packs side by side with a
  9 mm gap.
- **Aux cap** 48 stations x 10 rows (was 36 x 7); blouses at a quarter of the canvas weave's contrast.
- **Checks**: `../lo_clips/layercheck.mjs` (CPU-skinned rays: an inner layer outside the outer one, per clip) and
  `../lo_clips/zfight.mjs` with `partsImg` (per-face part ids via `bake.part_map`; white = gap < 0.3 mm) and
  `pairsArea` (per part pair, only 2-D patches, not contact lines).

### r10 (verify-r5 round): two-bone skirts, lasted shoes, no hidden coplanar layers

- **Waist** (Lark, `guest_outfits.py`): one waist line - the bodice ends under the belt, the coat skirt starts 1 cm below
  it; belt, loops, tongue, buckle and the band under them ride rigid on the pelvis like the skirt's top, the belt 4.5 mm
  off the coat (`belt_off`). No A/B or jitter flicker at the belt in any pose (verify-r5 #1/#17 was blocking).
- **Two-bone spokes** (`skirt_rig.py`, `src/art/characters/guests/skirt-rig.js`): every spoke has a lower bone at the
  knee line (`KNEE_FRAC` 55 % of the skirt's depth, +-5 cm blend). The runtime solves the knee line K and the hem E of
  each spoke as points (a few PBD rounds): out of fitted leg capsules (per leg and sample, scaled so no rest cloth point
  is inside: `capFit`) and the seat, above the ground, no longer than their cloth, ring neighbours no further apart than
  the cloth; gravity turns the bones towards the world's down (`gravUpper` / `gravLower`), so crouch_walk drapes, crawl
  lies flat and the die squat hangs (r9: rigid discs and cones, #6/#15/#23).
- **Reach containment** (r9's shift/push, now in 2n directions - a half-way direction moves both spokes by
  cos(180/n)): leg points near the hinge line shift the spoke out (two-bone cap `maxShift2` 0.2 m), deeper ones turn
  it; then a hard rule (`turnOut`, keeps the bone's length: a shortened bone turned out reads as a disc) holds K and E
  at least that far out. Gated by `wC`: upright over the legs only - lying, sitting (both thighs far forward) or
  squatting (both thighs forward and spread) leave the cloth to the capsules (containment there stood it up in tents and
  lampshades). Unit-tested (`tests/unit/guest-skirt-rig.test.mjs`: capsules, ground, ring, bone clamps, `turnOut`,
  `smoothstep01`).
- **Front snap** (`skirt_rig.spoke_weights`): within 12 deg of the front the cloth is on spoke 0 alone, so both edges
  of the coat's front opening move as one (blended across spokes 0/1 and 11/0 the opening gaped in the throw).
- **Footwear** (`footwear.py`, new): shoes lofted over a last - sections across the foot from heel to past the toes,
  flat-bottomed, round-topped, every foot vertex inside, the toe box closing round 14 mm past the longest toe (r9's
  shell offset from the foot shrink-wrapped every toe: #7/#15/#22). Tonino's ankle boots add a shaft two sizes too big.
  Lark's slacks break 9 mm wide over the shoe (`slacks_flare`), the aux stockings run into the shoe and up the thigh
  to a hand under the hip line (`stocking_top` 0.29: in the die squat and the crouch walk the thighs come out from
  under the skirt, where the skin had been deleted).
- **Layers**: kit pieces that lay within 0.3 mm of the cloth moved off it by real thickness - the bag's flap 2 mm off
  its body and its clasp 2 mm proud, the watch case 6 mm off the wrist, Tonino's cigarette band 2 mm over the packs;
  pocket details and the bag strap ride the coat's own weights through its blend band (`ride_skirt_cloth(above=)`,
  `follow_skirt(below=)` read the skirt's `skirt_above`).
- **Tonino**: the fringe is a 16-column sheet whose 9 locks each end in a pair of four-sided, 4-ring curls, 3 more part
  way down and 4 at the temples (`curl_segs`, `curl_rings`); 1772 fringe tris in r10's first build pushed the body to
  its 3800 floor and the bare knee's crease folded inside out in the walk (25 dense A/B pixels at the back of the knee):
  at 1284 the body keeps 4264 and the crease is clean (3-sided curls saved more but read as paper scraps up close; 4064
  body tris brought the crease back).
- **Portraits** (`tools/portraits/guests_lo/recolour_coat.py`, new): Lark's still re-tinted to the model's petrol-teal
  coat (sRGB 0.17/0.39/0.46 at the photo's own shading) with a faint lighter check on the kerchief (#13), and her whole
  talking set re-rendered from it (`talk.py`, shipped with `ship.py`: 22 clips, pain and downed stills).
- **Harness** (`../lo_clips/review.mjs`, #16/#24): a one-pixel `readPixels` after every render waits for the GPU, and
  every shot is checked afterwards (each figure must cover what it covers drawn alone) or taken again.
- **Checks**: branch sweep (`../lo_clips/zfight.mjs`, 3 guests x 7 poses x 5 views x 4 yaws): dense A/B 48 -> 0,
  dense jitter 0, gap < 0.3 mm dense 24853 -> 8214, area 7843 -> 1272; `tools/art/zfight.mjs --sandbox b00 --units
  tonino,grethe,grethe_aux`: 0 flicker findings at zoom 1/2/8, 8 latent coplanar contacts (layered cloth 0.5-2.5 mm
  apart - shirt/slipover/coat at the V, the strap over the coat - none flickering). Budgets: Lark 11031 + 736 + 192,
  aux 10370 + 1344 + 192, Tonino 10715 + 942 + 192 (cap 12000).
- **Known limits**: at the throw's release (t 0.45-0.65 of `throw_stone`, about 0.2 s) the lunging knee rises to the
  hinge line, where Lark's coat still hangs on the pelvis above the spokes' blend band: the slacks show through the
  coat's front under the belt by up to a few cm at close zoom (`skirtpoke`-style polar probes miss it: the cloth there
  is mostly pelvis-weighted). Tried and kept off: raising the band 4 cm (`coat_skirt_above` 0.055) cleared only the
  first frames, a 0.32 m shift cap could not move the pelvis-weighted cloth, and both tore the pocket flaps against the
  coat in the run (the flaps take the weights at their own positions while the coat interpolates its own across its
  rows). Uniform missions (e06, e08) show Lark's own HUD still (the talking sets are per character).

## r11 (verify-r6)

- Lark's own clips (`lo_clips/build_lo_clips.mjs`): `throw_lark`, `die_lark` (knees give, kneels, falls forward onto
  her front, legs together) + `dead_lark`, `crawl_lark` / `crawl_idle_lark`; `guestkit` LARK_ALIAS + `ownDie` (no
  `die_run` stumble for her).
- Aux skirt band: edge-sampled hem line (`guest_outfits.torso_samples` / `hem_fn`), 3 cm band 15 mm under the jacket,
  the band takes the jacket's own weights straight out from it (`skirt_rig.band_follow_jacket`), the jacket rides pure
  spokes to just under the hinge; stockings 21 cm over the knee.
- Skirt rig lying: upper bones keep their rest turn (`lyingUpperHold`), `legGapLying`, unthinned leg capsules.
- Specs: Tonino's cap cream tweed with a 36-segment crown and denser curls; both Larks' hair auburn-chestnut.

## r12 (verify-r7)

- Lark's own knees-together crouch (`crouch_walk_lark` / `crouch_idle_lark`, lo_clips `CR`) for both Larks; the aux
  tosses with square hips (`throw_lark_aux`: the source throw's pelvis tilt read as a raised thigh to her narrow skirt
  and swung the peplum out into a faceted blob); both Larks hold the cigarette pack in a closed grip (`gripCurl`).
- Skirt rig (`src/art/characters/guests/skirt-rig.js`, per guest from `guestkit` GUESTS[id].skirt):
  - the aux skirt lying keeps its standing shape (SNUG_LYING) and the legs push it; `hemOwn` (the hem hangs from the
    knee line - no lampshade in the crouch); kneeling (die_lark 0.45-0.85 s) `pushAlong` with `pushAlongMax` 3 cm (a
    longer along-spoke move ballooned the skirt round her knees) and `kneelShinGap` 6 cm over the calves lying back;
  - `levelOver` / `kneel` / `chordPush` only with the body upright: lying (crawl, the fall's end, the corpse) the old
    radial capsule push - the over-the-top rule for level legs had flipped the coat's side panels into points;
  - the civilian Lark keeps the r11 leg capsules (`capMinVerts` 0) and takes `kneelShinGap` 6 cm.
- Cloth back faces shaded (`charkit.patchShading`, `material.userData.s6Back` = GUESTS[id].backShade 0.42, LIGHTS OUT
  guests only, program key `s6shade_b…`): the inside of a skirt or coat seen up its hem is in shadow, not lit like the
  outside (it read as a pale glassy sheet in the crawl).
- Heads: Tonino's fringe a hair sheet 14 mm down between the locks with 18 small curls at different heights (no
  forehead between curls), warmer dark brown; the aux scalp: `scalp_under_shell` (after the budget collapse, head
  verts the shell should cover moved 2.5 mm under it - the pink fleck at the side cap's edge) and `scalp_under_hair`
  `near` 4 mm (the temples no longer take the hair colour as smudges); `guest_hg.tuck_hair` keeps tucked hair 1.5 mm
  outside the skin.
- Portraits: the uniformed Lark has her own talking set (`assets/portraits/grethe_aux/`, `OUTFIT_CHAR` /
  `UNIFORM_CHAR` / `charForUnit` / `charForSpawn` in `src/ui/talking-portraits.js`; e06+ or `outfit: 'uniform'`).
- Probes (commandos-shots/expansion/guests/r12/tools): `pokegpu.mjs` (rig + aux overrides), `rv2.mjs` (review renders
  with rig / aux overrides, `front`, `backDark`), `poke_full.sh`, `poke_lark.sh`, `kneel_var.sh`, `art_run.sh`
  (the verifier's close views).
- r12b (the r12 z-fight sweep, 66 dense A/B pixels in 7 of the verify-r7 cases where r11 had none - all fixed):
  - `skirt_tube` folded hem: the facing's top stays `hem_gap` (4 mm) inside the shell at its own height - the A-line
    shell narrows going up, and 5 mm in from the hem ring had left it ~1.4 mm under the shell; lying in dead_lark the
    coat's hem shell and facing met and flipped;
  - `gripCurl` turns every finger joint about its own hinge (the knuckle line squared to that bone) - about the
    shared knuckle line the splayed ring finger also twisted, and its middle crease flipped by the head;
  - Tonino: `keep_thighs` 0.25 (bare thighs held in the body collapse - his skin from the knee up to the shorts is
    thigh-weighted, went unheld and met the held calf in a few long triangles that folded at the knee in the walk) and
    `body_floor` 3975 (LOD0 11 994); `rag_weight_smooth` 8 (`kit_g.smooth_weights`: the neck rag's skin weights evened
    out over its own edges - lying dead with the head tipped back, each band section turned over at the nape because
    its crest took more neck than its underside);
  - probes: `abprobe.mjs` (which surfaces flip between the zfight A and B renders, per dense pixel: part, facing,
    triangle), `foldcount.mjs` (triangles turned over against their dominant bone), `foldprobe.mjs`.

## r13 (verify-r8)

- Held props IN the palm and the hand closed round them (`src/art/characters/guests/weapons.js`): `palmFrame` (its
  normal out of the palm: r12 took along x across on the right hand, the BACK of the hand - #21's pack on the knuckles,
  Tonino's stone sunk in the back of his hand), PROP_OPTS `palm` / `lay` ('flat' pack on the palm, 'cup' stone in its
  hollow) / `grip`; `solveGrip` closes each finger from the bind pose as far as it goes without passing into the prop's
  box (knuckle, then middle + end joints, then the end joint; every joint about its own hinge) and swings the thumb over
  it; `applyGrip` blends it over the clip's fingers while the prop shows (GRIP_IN 0.08 s, GRIP_OUT 0.07 s after the
  release). The r12 baked `gripCurl` of `throw_lark` / `throw_lark_aux` is gone. Tonino throws his packs with his own
  street throw (`throw_tonino`, guestkit alias, PLAY_OUT). Unit test `tests/unit/guest-grip.test.mjs`.
- Tonino (#3): age 15 with a boy's face (rounder cheeks, shorter nose, larger eyes, rounder head), a real curly hair
  mass (`hair.curl_tex`: Voronoi curl crowns and crevices baked into the atlas; `fringe` 12 rounded locks, no tip
  curls), the cap pitched up off the brow (front edge 3.5 cm over it); no `mouth-corner-puller` (on his young male mouth
  it opened both lip corners into pockets of the dark wet inner mouth); `keep_hands` 0.56, `keep_ears` 0.85.
- Larks (#5/#6): `curl_tex`, `hair.lumps` (rounded clumps, stronger at the sides), `hair.edge_taper` (a soft hairline);
  the civilian front roll lumpier, twisted and 2 cm lower (`hair.lower`); the uniform Lark a small side-set front roll
  under the side cap (`hair.front_roll`) and the hairline 12 mm lower; softer faces, grey-blue eyes, warmer skin.
- Aux pumps (#4, `footwear.shoe_pair2` style 'pump'): a low throat over the instep, an almond toe, a Cuban heel
  (`heel_shape`, rings shrinking to a top-lift set back), the topline blended round the back, the counter's edge drawn
  in (`counter_hug`), walls 3 cm over the cut (`wall_over`); `contain_interp`: each foot / stocking vertex is checked
  against the section lofted at its own place between two stations (the 13 mm per-station band had grown the heel's last
  section to 29 mm behind a 24 mm one - the flat 'counter tab'). The `info` log prints the heel's half-widths.
- Minors: `guest_outfits.crease_shade` (the shorts' crotch darkened and its specular / sheen occluded through
  `_mask.z` - bake.py, charkit: Tonino's crawl 'gusset sheet'); `guest_skin.wrist_even` (MakeHuman's lighter hand UV
  island evened to the forearm at the wrist seam - a face-corner colour attribute on the hand island).
- Z-fight (lark walk 0.3 hip, abDense 4): the handbag flap (`kit_g._bag_flap`) a 3 mm L-section slab 1.6 mm off the
  bag, the clasp on it; Lark's belt 5.5 mm off the coat (`belt_off`).
- r13b (the r13 jitter sweep: 9 dense A/B pixels on Tonino's neck rag and Lark's belt / tongue rims, none of them a
  surface lying on another): the lens section of a kit band ends in a knife edge where its crown and its underside meet,
  so seen edge-on the two tie in depth and the double-sided material drew the dark lining (s6Back) on some rim pixels.
  `spec.solid_kit`: the bake marks every closed, non-skin island wound outward throughout (each edge's two loops
  opposite, positive signed volume; others stay double-sided and are logged) `_mask.x = -1`
  (`bake.material_class_mask(solid)`); `tools/rebind.py` carries the flag in the mask's spare 4th byte (`w = 1`: the
  [0,1] quantisation clipped x = -1 to 0, so the first r13b ship had no effect) and the LIGHTS OUT shader discards back
  faces where `w > 0.5` (`charkit.patchShading`, s6Back branch; an unquantised float mask is padded to 4 at load,
  `charkit.padMask`). Tonino's rag 1 mm further off the neck (`rag_lift` 3.5 mm: the throw's follow-through, head
  back). The Lark's kerchief knot (`guest_hg`, lathe lobes wound inward, band pieces' end caps against their sides) is
  re-wound outward after it is built: from outside it showed back faces, which the s6Back shade drew nearly black.
- r13c (the r13 ear close-ups: a silver strip down the front of every ear, Tonino's ear front notched dark, pinholes in
  the Larks' conchas): the skin where the ear joins the head belonged to neither the `ears` group nor the face band, so
  the body collapse laid a few 2-4 cm2 triangles across it that folded over the held ear and faced against their own
  vertex normals (the renderer lit them from behind, through the flipped normal-map frame: foil). `build_char` now holds
  a ring round the ears like the ears (`spec.keep_ear_ring`, 18 mm; Tonino 12 mm), and `shell.unfold_collapse` (run
  after `scalp_under_shell`, which can fold an ear's top too) relaxes any triangle still facing against its own vertices'
  normals (a fin of two triangles closed like a book opens out) and winds back what stays folded. Fold faces per LOD0
  (face normal against its corner normals): Tonino 6 -> 0, Lark 7 -> 1, auxiliary 5 -> 1 (the one left on each Lark is
  a 15 mm2 crease between two fingers at dot -0.08, not a fold).
  `shell.unfold_collapse` after the body collapse winds back the few triangles it turns over (facing against the
  pre-collapse surface and their neighbours: Tonino's left ear bowl caught the light like foil).

## r14 (verify-r9)

- Props show only once the hand has closed on them (#1, BLOCKING; `src/art/characters/guests/weapons.js`): r13 placed
  the pack / stone at the clip's first frame, sunk in the skirt or the trouser leg at t 0 and lying on an open hand at
  t 0.03. `PROP_OPTS.showAt` (seconds, per clip: the pack 0.09 s into `throw_lark` / `throw_lark_aux`, 0.11 s into
  `throw_tonino`; the stone 0.11 s into `throw_stone`) - the moment the hand has left the hip - and `propPhase(opts, clip,
  t, dur)` (exported, pure) returns `{show, grip}`: the grip closes over `[0, showAt]` (smoothstep) so the prop appears in
  an already closed hand, and opens over GRIP_OUT after the release (`hideAfterBy`). Probe
  (`r14/tools/propclear.mjs`: the prop's box against every LOD0 triangle not on the right hand / forearm, CPU-skinned,
  cold and from idle / walk with the game's 0.2 s fade): min visible clearance 65.8 mm. Unit test
  `guest-grip: propPhase ...`.
- Body collapse (#2, #3): `keep_eyes` (the eye openings, 2 cm round each eyeball, in front of it), `keep_lips` (the
  MakeHuman lips group + 8 mm), `keep_face_w`, `collapse_symmetry` (Decimate `use_symmetry` X: the MakeHuman body is
  mirror-symmetric, so the mouth and the eyes collapse the same on both sides - Tonino's lopsided pinched mouth was a
  one-sided collapse), `body_floor` 4600 (Larks) / 4700 (Tonino). A spec that starves the hands fails the build
  (`min_hand_tris`, 700): Tonino's first r14 try gave the face 4 200 triangles and the hands 78; `keep_hands` 0.7 and the
  eyes / lips holds at 0.9 / 1.0 give hands 876, head 2 650. Larks: hands ~1 100, head ~3 250.
- The neck crease (#5): the neck between the collar band and the jaw was unheld and collapsed to 5-6 cm slivers, one
  folded over (dihedral 100-118 deg) - the atlas AO drew the fold as a dark diagonal line from under the ear to the
  collar. `keep_neck` (0.45, never lowering a stronger hold) and `relax_folds` (`shell.relax_folds`: any edge between the
  neck base and 4.5 cm under the eyes whose faces turn more than 50 deg is eased toward its neighbours and back onto the
  pre-collapse surface, ears and lips excluded).
- Cloth over the bust (#3, #4): every garment grew from the body surface, so it followed the bust into the cleavage and
  under it and came to points over the nipples ("shrink-wrapped", "breast-like mounds" on Tonino's jersey).
  `guest_outfits.drape_chest` (spec `drape_chest`) drapes the body's front before any garment is grown: rows take their
  upper convex envelope (the cloth spans the cleavage), columns below their apex their envelope over height (the cloth
  falls straight to the belt), the apex is rounded, and `flatten` pulls the mound back toward the chord (Larks 0.15,
  Tonino 0.7). That skin is under the clothes and deleted at the end.
- A woman's face matching the portrait (#3): `head/head-age-incr` 0.25, fuller cheeks and lips, a softer chin, eyes no
  larger than life, a lower forehead; `skin.face_paint` (`guest_skin.face_paint` / `tweak_skin_5`, attribute `masks5`):
  a pencilled lash line on the upper lid, the lids within 7 mm of the eyeball evened to skin (MakeHuman's texture paints
  the eye openings a wet red - the "red-rimmed eyes"), rouge on the cheeks; rose lips; the upper lash cards kept as
  alpha geometry (`lashes_mesh: 'upper'`, the lower ones dropped).
- The portrait's 1940s sides (#3): `hair.side_waves` (`guest_skin._side_waves`): a sheet per side from under the shell's
  edge down over the top half of the ear (its top pressed toward the head first, `_press_ears`, so the hair lies close),
  swept back as it falls, carrying set waves and clumps, ending in three twisted curls of different sizes and heights
  about level with the lobe; the lobe below the curls keeps its shape.
- The civilian front roll (#4): `hair.roll_pieces` - three curls of different sizes along the hairline (a barrel curl
  swept up on her right, a softer wave mid-front, a small curl at her left temple) instead of one tube; 3 strand ridges
  on 15 ring vertices (5 ridges on 12 had drawn a zig-zag of flat facets), ends tapered into the hair.
- Tonino's fringe (#2): `fringe.lock_shape: 'round'` (half-round lobes wide enough to overlap: V notches instead of
  square ones), `tip_thin` / `tip_tuck` (the locks thin out and turn in to the forehead: no flat-cut block edge), 13
  locks on 52 columns.
- Feet: aux pumps (`footwear.shoe_pair2` pump) with an almond toe (`toe_zone` 36 mm, `toe_pow` 1.25, `toe_point`), a
  counter 4.6 cm over the insole (`top_back` 0.078), the throat cut at the vamp's crest (`throat_lift` 0), a thinner
  rim; `spec.cover_feet` deletes the skin of the feet and ankles under the shoes and trouser legs (collapsed ankle-skin
  triangles could poke out between the hem and the upper; the hem's pale flakes themselves were the shoe's counter, see
  `layers.drape` below); Tonino's boot keeps
  1.5 mm of skin inside the shaft's top (`shoe_last.shaft_skin`; 8 mm pushed out through the back of the collar as the
  ankle flexed) and the shaft is never smoothed inside the heel cord (`shaft_hold_max`).
- Single-sided rim strips (the r14 z-fight sweep, Tonino throw_stone 0.25: 2 dense A/B pixels at the right side of his
  neck): a garment's rim strip (`shell.make_shell` folds the open border back onto the skin) sat 82 deg off the jumper's
  surface; in the throw's wind-up the shoulder row swung down onto it (4 deg apart) and the strip's back face tied with
  the jumper's front. `make_shell` now marks the strip's far row (`rim_end`); with spec `rim_back`
  (`bake.material_class_mask`) those vertices are flagged like a solid kit island (`_mask.x = -1`, rebind's 4th byte), and
  the LIGHTS OUT shader drops a back-facing fragment wherever the interpolated flag is above 0.02 - the strip's back face
  only ever looks into the closed space under the cloth, and the surface row it folds from keeps both faces.
- Cloth over a rounded under-piece (`layers.drape`, spec `layers.drape: [[outer, inner]]`): the civilian Lark's slacks are
  a coarse shell whose flat facets cut through the shoe's counter between their vertices (the verifier's "pale flakes at
  the trouser hem"), which the vertex-by-vertex `clearance` cannot see. Every shoe vertex is projected onto the slacks;
  where it lies outside (or under 2.5 mm beneath) a slacks face it projects into - never past the face's edge (below the
  hem the shoe is meant to show) and never a rim face - that face is pushed out until the leather is 2.5 mm under it.

## r16 (verify-r10)

- Tonino's fringe as pillow locks (#2, BLOCKING; `guest_skin.fringe_tufts`, spec `hair.fringe.style: 'tufts'`): one
  sheet cut into columns of different lengths always ended in a staircase of square tabs. Each lock is now its own height
  field over the head's cylinder (angle, height): a tongue-shaped outline, widest under the cap's band, narrowing down its
  length into a SEMICIRCLE end that turns aside like a curl (`sweep_deg`, `turn_pow`, a share of `hook` locks turning
  further), a half-ellipse cross-section whose rim is knife-thin on what lies under it (no wall, step or tab anywhere on
  the outline), thinning (`thin`) and tucking in (`tip_gap`) toward the tip; built in layers, each draped over the skin
  and the locks before it (rays to the head's axis, then an envelope, `drape`) with a real gap (`gap`, never under
  0.8 mm), kept `cap_clear` inside the cap. 13 locks + 4 strays, 1 938 triangles.
- Cloth over the chest (#2 Tonino's "breast-like" jersey, #4 the auxiliary's "shrink-wrapped" jacket and the coat's
  bodice "apex point"): `guest_outfits.drape_chest` method `field` - the front of the torso as a polar cloth field
  (convex hull per height, an envelope, blur, `flatten` toward the chord: Tonino 0.75, Larks 0.15) instead of rows and
  columns, so the cloth drapes from the top of the bust and falls straight below it with no apex; the move is scaled
  down by the vertex's arm weight squared (the armpit no longer drags with the chest) and diffused 4 rings over the
  visible edges (the r15 try's sawtooth at the front of the armpit).
- The civilian Lark's front (#5: "three smooth faceted tubes, sausage links"): no tube - `hair.front_roll: false` and a
  `tufts` fringe of 10 set waves rooted under the kerchief's edge, swept sideways from a parting over her left brow
  (`part_deg` 20: locks either side of it turn away from it), close lengths (33-47 mm) so no lock drops onto the
  forehead, no hooks at the temples (`hook_span` 0.6) and the end locks lying along the temple (`end_sweep_fade`).
  `fringe_tufts` now searches the cap's lower edge from the cap's own top down (a kerchief's front edge sits above
  crown - 1 cm, where the search used to start, and every front ray missed it). The locks fill the edge of the
  kerchief, so no dark sliver shows there.
- The Larks' faces (#5, "young/androgynous" next to the ~30-year-old portrait): a heart-shaped face (head-
  invertedtriangular 0.45, chin width / bones down, fuller and higher cheeks), a smaller mouth with fuller lips and a drawn
  cupid's bow, a narrower nose, faint laugh lines and lower lids, age 30; thin arched brows (MakeHuman `eyebrow010`
  instead of the thick straight `eyebrow001`) a little lighter; warmer, rosier skin and lips.
- The auxiliary's side cap (#6, "a crumpled grey lump, a sawtooth notch torn into the back edge"): the band followed every
  lump of the set hair under it and the push out of the hair dented the cap at each curl. Spec `headgear`:
  `band_smooth` 45 deg (the hair's radius averaged round the ring) never under `hair_allow` 6 mm over the skull,
  `band_passes` 3, `push_hair: false` (the cap is pushed out of the skin only; `tuck_hair` presses the hair in under it),
  `wrinkle` 0.3 mm, `even_curtain` (the turn-up one height round the stern on crown ends that stand higher, `end_h`
  0.72, instead of dipping into a V that the crown poked through), `curtain_smooth` 3 (each station's whole turn-up moves
  out together by a push smoothed round the ring: its lip stays one line).
- Minors: the hand island of the skin texture measured against the forearm (`skin.wrist_even.auto`: texels 6-35 mm
  either side of the wrist seam, linear light; Lark x(0.95, 0.86, 0.81) left, x(0.91, 0.83, 0.77) right) and applied to the
  whole hand (`whole`) - the r13 guess darkened only a 5 cm band at the seam the wrong way round and drew a line;
  Tonino's boots get real laces (kit `laces_loose`) and a 5.2 mm welt; the aux pump's counter 12 mm lower and drawn in
  round the heel (`top_back` 0.066, `counter_hug` 0.006); the stone in `weapons_b.glb` a smooth pebble
  (`tools/characters/guests/smooth_stone.mjs`: a subdivided icosphere with low lumps in the old one's extents, its UVs
  inside the largest UV triangle of the old stone's own islands; every other prop byte-identical after decoding).
- The aux's field drape starts AT the belt (`drape_chest.z_lo` 0, faded in over 3.5 cm above it; the Lark keeps 2 cm
  under her belt). Started 2 cm under the belt, its diffusion pushed the top rows of the jacket's peplum (free of the skirt
  rig) a few mm out and the hem the rig lifts in the run folded onto them (35 dense A/B pixels, run t0.1 y45); started
  1.5 cm above it, the jacket kept a kink at the waist that the forearm met in the small talk (230 dense near-contact
  pixels per view). At the belt line both are gone and the throw t0.33 contact patch r9 and r14 had (220 dense, 200 area
  per view) drops to 16-54 dense, 0 area.
- Z-fight (r16 ship, 780 jitter cases as verify-r9/r10, `lo_clips/zfight.mjs`): A/B 5685 (dense 0), jitter 572 (dense
  0), gap<0.3 mm 96143, dense 20286 (r14 28174, r9 11120), area 2226 (r14 7742, r9 3212); master `tools/art/zfight.mjs
  --sandbox b00`: 0 findings. By view: body views dense 6121 (r9 5933), head views 14165 (r9 5187, r14 20027; Tonino's
  head 1297 -> 146 with the new fringe). What is left over r9 is LINES (`dense` counts every pixel with 8 flagged in its
  5x5, so a 2 px contact line counts in full): where the Larks' r14 side-wave sheets come out from under the hair shell,
  round the bun and the curls (`r15/media/near-contact-heads-r16.jpg`). Built without the side waves (a probe, not
  shipped) the Larks' idle/walk head views fall from 2252 dense to 330, but the side waves are what verify-r9 #5 asked
  for (the portraits' set waves over the ears), so they stay; their contact is crossing lines, not near-coplanar layers
  (gapArea at the heads 987 vs r9's 1727; A/B and jitter dense 0).

## r17 (verify-r11)

- Idles without limb clipping (#1/#1b, BLOCKING; `lo_clips/build_lo_clips.mjs`): the Larks' idles (`idle_grethe`,
  `smalltalk`, `smalltalk_idle`, `crouch_idle_lark`, and an `_aux` set measured on the uniform's own bag) lay the left
  hand on her own handbag - the bag frame measured on the skirt-rig spoke that carries it, in the pelvis-carried frame
  (`data/bag_tracks.json`), the hand target carried by the pelvis (`guest_synth.handToPelvis`), palm and fingers
  oriented, curl and thumb relaxed - and turn the right arm 6 deg off the skirt; Tonino's `idle_tonino` stands with his
  fists on his hips (targets carried by spine_02). Authored in two passes: the r16 body on the UAL rig, then the arm on
  the guest's own skeleton (`lo_clips/guestrig.mjs`: the GLB's joints and the runtime's pelvis retarget, so a hand laid
  on the bag stays on it in the game). Walks, crouch walk and throw keep the left hand outside the bag
  (`keepOutOfBag`, own `walk_lark_aux` / `crouch_walk_lark_aux`); Tonino walks `walk_tonino` / `walk_fast_tonino`
  (left arm 5.5 deg out of his stone pouch; charkit VARIANTS by speed) and crouches `crouch_idle_tonino` (right arm 6
  deg out: the six's crouch idle put his thumb 19 mm into his bare thigh). `lo_clips/limbclear.mjs` (forearm/hand vs
  body and kit on the game runtime, CPU skinned rays): 0 samples with a limb clip over idle, smalltalk,
  smalltalk_idle, crouch_idle, walk and crouch_walk for all three.
- The civilian Lark's front (#2): `guest_skin.front_waves` - one sheet of set hair between the hairline and the
  kerchief's edge (a height field over the head's cylinder, 41 x 16): it rises out of the hairline (`root_s`: no lip
  standing off the forehead), swells a third of the way up, is swept from a side parting in slanted set waves
  (`waves`, `crest_pow` narrows the crests), tucks under the kerchief (never out through it), and fades to nothing at
  both ends, diving under the side hair (`end_fade`, `end_dive`: no cut end, no "jagged shard"). Its own material
  (`_wave_mat`): combed strands along the sweep with a strand bump and clumps. Its UVs are written in the hair's own UV
  layer (an extra 'flow' layer left the joined hair's 'UVMap' at zero on the sheet: zero-area islands that crashed the
  Cycles bake).
- Thorns and flecks (#2/#3): the side-wave curls and the rolled twist end in rounded domed caps (`round_ends`,
  `round_end`: no needle tips at the ears and temples); the civilian's scalp under the side hair takes the hair colour
  (`skin.scalp_under_hair`), and the "pink fleck at the temple" - the top of the ear 1-2 mm out through the side hair -
  is gone: `skin.press_under_hair` presses every skin vertex at the sides of the head (|x| > 55 mm, up to 15 mm over
  the ear) that lies outside the hair 1.5 mm under it, before and after the body's collapse (64 + 2 vertices).
- Seams (#4 "jagged light shard patches", the armpit sawtooth; #5's jersey line): 6 px of bake margin at 2048 was 1.5
  px in the 512 atlas the game loads first, so the JPEG blocks and the texture filter at every island's edge took in the
  black between islands. `atlas.bake_margin` 32 with `ADJACENT_FACES` fill for the colour passes (`EXTEND` for the
  tangent normals): no black is left near an island (Tonino's atlas: 0.7 % near-black texels).
- The aux's watch (#4 "a strap spike out of the wrist"): strap and case ride on the wrist skin's weights
  (`outfit_opts.watch_skinned`), 1.2 mm off it, 1.7 mm thick.
- Tonino's jersey (#5 "a stiff flat placket flap standing proud"): the collapse fanned long triangles from one corner
  of the V and the skinned idle folded them into a flap. `uniform.top(dense=, sym=)`: the upper front round the V is
  graded part way out of the collapse (`jumper_dense` 0.6, fading over 8 cm below the V and 6 cm to the sides) and the
  collapse is mirror-symmetric; 1800 tris.
- Tonino's boots (#6 "lace ends through the sole, laces like scratched wire"): `kit_g._flat_laces` (`lace_style:
  flat`) - flat 3.4 x 1.1 mm cotton laces in a faded tan, bar-laced across the instep in front of the boot's opening
  (rays through the opening found the insole: the first pair is searched on the upper, 7 mm clear of the rim), each
  bar sinking into its eyelets; the undone top pair's ends found on the leather by rays from outside (down over the
  instep, sideways over the side) and stopped 12 mm over the sole; no painted rungs.
- Tonino's fringe (#7 "a row of even glossy drips"): 15 locks + 6 strays in clumps and gaps (`pos_jit`), lengths x0.62-1.25,
  widths x0.65-1.4, roots up to 6 mm apart, 60 % hooked late along the lock (25-80 deg), rounder ends, bumpier and
  rougher.
- The aux's garrison cap (#8 "a flat ring, no crease, no peaks, a tab at the back"): `guest_hg.build_side_cap_aux` -
  the crest rises to a peak at the bow and at the stern (`peaks`), the panels fold into a crease under it (`crease`),
  the crest rounds off at both ends (`crest_round_end`) and the stern stands as high as the turn-up it carries
  (`end_h_back`: the turn-up runs round the back at one height, no V and no tab). The hair is pressed deeper under the
  crown than at the band (`tuck_crown_inset`), and after the body's collapse any skin vertex out through the cap goes
  back under it (`headgear.tuck_body`: the collapse had closed the hole under the cap with a vertex 2 cm up, a pink
  triangle on top of the cap).
- Faces (residual "younger than the portraits"): both Larks age 33, head-age 0.6, cheek volume 0.15, cheekbones 0.35,
  eyes not enlarged, laugh lines 0.35, lower lids 0.2, chin 0.2.
- Z-fight (r17 ship, the 780 jitter cases of verify-r9..r11, `lo_clips/zfight.mjs`): A/B 5968 (dense 0), jitter 586
  (dense 0), gap<0.3 mm 111287, dense 32100, area 8140 (r16 20286 / 2226); master `tools/art/zfight.mjs --sandbox
  b00`: 0 findings. The rise is the civilian Lark's head views (area 6328 of 8140, dense 17864: hair_cap on hair_cap):
  the new front sheet crossing into the side hair and the hair shell at its ends and its roots - lines of hair on hair
  in one material, no flicker in either test. A shallow crossing laid a wide band of the two surfaces within 0.3 mm of
  each other (area 12340 at the first r17 ship); the sheet now holds its gap until the last stretch of each end
  (`dive_e` 0.12) and of its roots (`root_gap_s` 0.45) and then crosses steeply.
- Tests: unit 2973/0 (guest 39/0, lights-out 22/0); GPU bcd-sandbox, bcd-saveload, touch-game-pixel7 pass;
  characters-perf (40 enemies + the six, no guest in it) failed once at 6.80 ms with the host at load 15.9 (other
  lanes' headless runs) and passed twice right after (4.30, 4.50 ms; limit 4.5).


## r18 (verify-r12)

- Thorns at the top of the ear (#1, both Larks; `guest_skin._side_waves`): the first side-wave curl thinned with the
  sheet's front fade to 30 % of its radius - a 2 cm cone ending in a point at the temple. A curl now keeps most of its
  girth (`curl_min` 0.8), its first end tapers over `curl_taper` sections and buries into the head (`curl_bury`), and
  the open end of a rolled curl is two rings of strand lobes turning in to a dimpled centre (no dome, no point). The
  wave sheet keeps `shell_gap` (1.2 mm) from the hair under it, checked at its vertices and at 4 x 4 samples per quad
  (a 1-2 cm quad crossing the shell at a few degrees drew a dark drip above the ear).
- Hair tips through the kerchief (#2; `guest_hg`, `bake` face layer `keepuv`): the atlas smart-projected the crown's
  triangle fan into islands meeting at the pole, and their baked seams drew a dark star on the crown (the "two hair
  tips" with the head bowed in the throws). The dome is one island with polar UVs from its own (column, row) grid, kept
  by the atlas; the rolled hem under the edge stays smart-projected.
- The aux's garrison cap (#3; `guest_hg.build_garrison_cap`, headgear `style: garrison`): r9-r17 paired band vertex k
  with S-k of a tilted, off-centre ring, so the crest went back and forth from one station to the next (the sawtooth)
  and a 5 cm crown over a 14 cm band read as a dish from above. The cap is built in its own tilted frame at
  cosine-spaced fore-and-aft stations (one left and one right band point per station), one straight crest with rounded
  peaks at bow and stern and quarter-ellipse ends, the panels pinched in to the fold (a narrow boat from above, an
  upright tapering cap from the front, as in her portrait), a turn-up 3 mm proud with a rounded lip and a shallow
  scallop at the front fold - in the same grey serge as her jacket (`serge`).
- The civilian's front (#4; `guest_skin.front_waves`, `guest_skin.temple_rolls`): the set waves deeper and finer
  (61 x 13, `waves` [0.007, 2.6, 40], `crest_pow` 2.2) and her portrait's barrel curl at the temple: a strip rolled
  1.75 turns whose body runs back under the kerchief's edge (whatever would stand outside the cloth is held inside it),
  its open end a dimpled curl, its UVs in the hair's own layer.
- The watch in the throw (#5, both Larks; `kit_g.extra_lo`): the strap was sized on rays that met MakeHuman's tights
  helper (a sleeve 5-12 mm outside the skin, deleted later): a ring standing off the wrist with the case dangling. The
  rays now meet the visible skin (`ctx.bvh`, `watch_skin_rays`), the radius per angle smoothed over 20 segments; the
  case on the back of the wrist (the side away from the palm, from the thumb's direction), a lady's 18 mm case.
- The aux's jacket and skirt (#6; `materials.serge_fabric`): the wool image's normal map at 0.6 and its blotchy colour
  over a 10 cm box projection baked as "crumpled foil". Serge now: the wool image as a faint grain (normal 0.12, colour
  contrast 0.3) and a little sheen (twill ribs 2.6 mm apart are finer than the atlas texel and baked into a moire, so
  none); the bust drape field wider and smoother (sigma 30 mm, allow 20 mm, 4 blur passes): no nub at the apex.
- Tonino in the crawl (#7; `kit_g.neck_rag`): the rag's ends hung 5-7 cm down the jumper and cut across the forearm that
  lies under his chest; `rag_tail_scale` 0.45 keeps them on the collar bone (knot at 28 deg).
- The civilian's coat in the crawl (#8; `skirt-rig.js`, guestkit `groundUnder`): lying face down, the front panels were
  pushed out round her thighs and stood beside her hips as flat pale flaps. Lying, a spoke whose outward way points
  into the ground lies between her and the ground: `pushOutOfCapsuleOver(..., under)` leaves it under the leg (lifted
  onto the ground plane at most) instead of over the top, and the final containment pass can no longer push its knee
  line and hem below the ground. Unit test `skirt rig r18`; the aux (unchanged) still uses the r12b settings.
- Front-wave ends (#9, latent gap): the civilian's head views from area 6328 / dense 17864 (r17) to the numbers below.
- Minors: Tonino's fringe (21 locks + 9 strays, narrower, hooked late with a stronger turn - comma curls, not drips);
  his fists (`hand_tris`, `build_char`): held at 0.9 in the body's collapse the hands kept 1240 triangles, and their
  short fingertip edges were the cheap ones (the hold's penalty grows with an edge's length), so from the side and from
  behind on his hips the curled fingertips read as faceted crystals. The hands are now locked in the body's collapse
  (`keep_hands` 1.0: a vertex at weight 1 is never collapsed) and then collapsed on their own with everything else
  locked - the flat palm and back of the hand go first, the fingers keep their rings - to 2800 triangles for the two;
  the body floor rose by what the hands gained (5100 -> 6660), so the face, the limbs and the rest are the same collapse
  as before (worst neck fold 51.7 deg, as r17), LOD0 15429 -> 17013. The forearm next to the hand is held on a ramp
  0.8 -> 0.4 over 4 cm (`keep_wrist`: against a forearm at 0.4 the dense hand's wrist folded into a pale diagonal
  crease in the idle); his jersey's knit normal at 0.3 (`jumper_nrm`: at 0.6 it baked into blotchy moire lumps);
  his cigarette packs 6.5 mm into the belt line (front faces 1.9 mm or more clear of the shorts); the aux's pumps
  (throat 0.05, almond toe `toe_point` 0.5, Louis heel 8 rings, 12 stations x 10 sections: 14 x 12 crumpled the vamp).
- The aux's bag (`kit_g` `bag_cy`): limbclear found her left fingertips 12-14 mm inside the bag in idle, small talk,
  small-talk idle and crouch idle. The bag hangs where a ray from the torso's centre line meets the coat at 80 deg, and
  that line (the mean of the jacket's vertices at the belt) moved 2.9 cm back when the jacket front lost two vertices
  there (the bust fix): the bag turned and hung 3.4 cm further back, under the hand the idles lay on it. `bag_cy`
  -0.042 pins the line the r17 hand poses were measured on (limbclear 0 again).
- Z-fight (r18 ship, the 780 jitter cases of verify-r9..r12, `lo_clips/zfight.mjs`): A/B 5923 (dense 22), jitter 573
  (dense 0), gap<0.3 mm 113791, dense 25169, area 3378 (r17 111287 / 32100 / 8140); master `tools/art/zfight.mjs
  --sandbox b00`: 0 findings; `limbclear.mjs`: 0 samples with a limb clip (idle, smalltalk, smalltalk_idle,
  crouch_idle, walk, crouch_walk; all three). The civilian's head views went from area 6328 / dense 17864 to 1336 /
  8840. The 22 dense A/B pixels are one view per Lark (die at 0.9 s, chest view from 135 deg): the skin of the left
  wrist folding onto itself where the falling hand bends back under the cuff (body on body, one material). It was
  there in r17 (10 px, not dense) half hidden by the old watch, a ring standing 12 mm off the wrist; the strap now lies
  on the skin. The aux's head views rose (area 902 -> 1485) with her new front sheet and cap: the wave sheets' crossing
  lines and two small loops at the cap's edge (hair on hair); Tonino's head views (area 0 -> 168) a V where his rag
  knot's bands cross since the knot turned to 28 deg. None of them flips in the A/B or the jitter test.
- Tests: unit 2974/0 (guest 40/0, lights-out 22/0, characters-int2 6/0); GPU bcd-sandbox, characters-perf (2.60 ms),
  bcd-saveload, touch-game-pixel7 pass. LOD0 triangles r17 -> r18: Tonino 14021 -> 17013 (fringe curls, fists), the
  civilian 13965 -> 15617 (waves, temple rolls), the aux 13570 -> 14788 and her cap 1344 -> 1824; LOD1/LOD2 unchanged.

## r19 (verify-r13)

- The wrist in the fall (#1, BLOCKING, both Larks; `lo_clips/build_lo_clips.mjs` `limitWrists`): the A/B z-fight at die
  0.9 s (chest view from 135 deg) was the skin of the left wrist folding onto itself - the keyed fall bent the hand
  back 95-110 deg against the forearm and linear blend skinning folded the wrist's ring of skin through itself, under
  the cuff and the new strap. `die_lark` and `dead_lark` now clamp each hand's swing from its rest pose to 50 deg after
  the untwist (`WRIST_MAX`; `lo_clips/wristangles.mjs` lists every clip's wrist swing); the hand lies on the ground a
  little less bent. Only those two clips changed in `guest_anims.glb` (the other 53 decode identical, meshopt included).
- The aux's side wave under the cap band (#2, latent gap; `guest_skin.front_waves` `cull_under`, `true_gap`): the hair
  shell's faces that lie hidden under the front sheet are deleted (`cull_under`: every corner, the centre and the edge
  midpoints covered, rays from the head's axis) and the sheet keeps a true 3-D gap from what is under it (`true_gap`
  1.2 mm, pushed out radially where a sloped surface met it closer than the horizontal test saw).
- The civilian's front (#3; `guest_skin.front_waves` `flow`, `_wave_mat`, `guest_skin.soft_roll`): the sheet carries a
  `hairflow` attribute (along the wave, across it, how high on the crest) and its material combs strands along the
  waves, lighter on the crests and dark in the grooves (baked into the albedo; the atlas gives the sheet 2.2 x the
  texels, `waves_boost`), the S waves themselves follow the flow lines from her side parting (`flow`: period 16 mm,
  amplitude 3.2 mm, wandering phase and period), the hairline wanders, the ends thin out into the shell
  (`end_style` 'thin') and the hair under the kerchief's edge is tucked and filled to the hem (`soft_tuck`,
  `fill_brim`; the face-sampled containment keeps the sheet's top rows inside the cloth - the brown line along the hem
  is gone). The shell under the sheet is cut away where the sheet covers it (`footprint_cull`). The r18 rolled-strip
  barrel curl at her temple ("a pasted cinnamon roll") is now `soft_roll`: a soft tube along a curved path at her right
  temple, swelling then tapering, with shallow lobes winding round it, a dimpled domed front end and its back end held
  under the kerchief, sunk half into the hair.
- The aux's shoes (#4; `footwear.shoe_pair2`, `guest_outfits._shoes`, `kit_g.shoe_laces`): her r13-r18 pumps read as
  slippers. She now wears laced 1943 service shoes: an oxford last (style 'oxford') with the pump's smooth back
  topline and domed ends (`smooth_back`, `dome`), a round toe (`toe_zone` 28 mm, `toe_pow` 2), a 3 cm stacked Cuban
  heel, the vamp sized by the instep alone (`vamp_instep`: a station ahead of the shin no longer takes the shin into its
  slice) and a toe box free of the hidden bare toes and of her stocking under the closed vamp (`free_ahead`: those skin
  verts are deleted with the covered foot, the stocking's foot is cut away there - the toes' splay made the r18 spade
  toe; r19b: only the foot slab under the vamp - stocking verts below the ankle + 12 mm - the first r19 cut had no
  height and opened strips down the front of her knees and thighs, 395 000 px of stocking seen from inside in the
  jitter sweep). Four flat cotton laces across the instep from the front of the opening (`lace_from_open`: the rays at the ankle
  went down the opening onto the insole), the gap between the facings painted dark under them (`lace_paint` 'gap'),
  the opening's turned edge a dark tan lining (`lining`) instead of a black void.
- The aux's peplum (#5; `guest_outfits.short_hem_rim`, `hang_strict`, `jacket_dense`, `build_char` `ride_blend`): the
  rim strip of the short jacket hem now turns in 3 mm under the hem's edge (no pale frill in front of it), the cloth
  under the waist hangs straight out to the cloth above it (`hang_strict`: the r18 hem edge sat 3.8 cm recessed in a
  pouch), the jacket's collapse keeps more triangles below the belt (2600, weight 1.0 over the 17 cm under the belt),
  and the peplum blends from riding on the skirt spokes back to the body over 9 cm instead of 6 (a 6 cm band sheared in
  the crouch). The crumpled frill and the pouch are gone at all three of the verifier's
  times. Left: in the throw's follow-through (0.55) and the crouch walk (0.4) the band where the peplum goes from riding
  the skirt spokes back to the body still folds into a lighter shelf just under the waist, its top edge uneven. The
  spokes pivot at the hinge (z 0.862) and any vertex above the hinge that keeps some spoke weight moves inward as the
  spoke swings out; with linear-blend skinning no weighting of that band neither folds above the hinge nor lets the
  skirt through the jacket below it (the blend moved wholly under the hinge opened holes onto the inside of the skirt
  in the crouch walk; edge loops along the crease and a finer band only moved the sawtooth). The structural remedy is a
  cloth belt on the hinge line carried rigidly by the pelvis, as the civilian coat's belt (r10) - next round.
- Tonino's fringe (#6; `guest_skin.fringe_tufts`, `tonino.json` hair.fringe): the r18 fringe was 21 small hooked
  locks 5 mm thick with lumps and dark curl crevices in a row under the peak - each one a shiny bean. Now 15 larger, flat
  locks (14-24 mm wide, 16-32 mm long, 3 mm thick, round ends, less hooked) and 5 strays, overlapping, at irregular
  heights - some falling long onto the forehead as in his portrait - with the lumps and the curl texture's crevices
  softened (cells 11 mm, crevice 0.1, bump 0.35) and a combed-strand material along each lock (`flow`: the locks carry
  the `hairflow` attribute; atlas `waves_boost` 2.0). Fewer, bigger locks cost fewer triangles (2300 for the fringe).
- The strap in the crawl (#7, both Larks; `kit_g.refit_watch`, `outfit_opts.watch_refit`): the strap was fitted to the
  full-resolution skin and the budget collapse moved the wrist's skin under it (up to 5-7 mm). After the collapse the
  strap is refitted to the collapsed skin: its vertices binned by angle round the arm and by edge (each edge of the
  strap on its own), set to the skin's radius there plus 0.9 mm (outer face 1.5 mm further out), smoothed round the
  ring, the case moved with it and the weights transferred again (crawl: 3.0 mm at the most, 2.4 mm of it the strap).
- The aux's bag (r19b, `kit_g` `bag_out`, found by limbclear on the first r19 ship: in crouch_walk t 0.234 her left
  index fingertip 2.01 mm inside the bag's outer face, the tolerance 2.0 - the denser jacket waist turned the bag 2 deg
  and the body collapse moved the fingertip): the bag stands 9.5 mm off the coat instead of 12 (it clears the cloth
  behind it by 11 mm at the least); the fingertip is clear, the thumb rests 1.0 mm on the bag (r18: 0.95 mm).
- Z-fight (r19 ship, the 1080 jitter cases of verify-r13, `lo_clips/zfight.mjs`): A/B dense 22 -> 0 (Lark 8 -> 0, aux 14 -> 0:
  the die 0.9 wrist), jitter dense 0 -> 0, gap < 0.3 mm dense 35 448 -> 22 693, gap area 4 771 -> 2 941 (aux 2 235 -> 512:
  head y30 0 in 17 of the 18 poses, 32 in run 0.1 from the bag strap; Lark 2 277 -> 2 172; Tonino 259 -> 257). Left in
  the aux: gap area 15-106 in six views where the bag strap lies on the jacket over the shoulder (run 0.1, smalltalk,
  crouch walk - A/B and jitter 0 there; the r18 strap showed 27 000 px of its back faces in the sweep, 2 now) and 41 at the
  peplum's fold in throw 0.41 (#5). Master sweep (`tools/art/zfight.mjs --sandbox b00`, 3 units x 11 clips): 0 findings,
  0 unallowed; latent coplanar contacts 22 -> 27 (aux 5 -> 10, spots of 6-51 px: four new where her stocking meets the
  oxford's opening at the ankle, one at the jacket's waist in the walk).
- Tests: unit guest 40/0, lights-out 22/0, characters 6/0, the full suite 2 974/0; GPU bcd-sandbox,
  characters-perf, bcd-saveload and touch-game-pixel7 pass; limbclear 0 samples (the aux's thumb rests 1.0 mm on her bag
  in the crouch walk, inside the 2 mm contact tolerance); LOD0 tris r18 -> r19: Lark 15 617 -> 15 757, aux 14 788 -> 16 337
  (the denser peplum and the laced shoes), Tonino 17 013 -> 16 163.

## r20 (verify-r14)

- The aux's peplum (#5; `build_char` ride weights, `skirt_rig` hinge pivot, `skirt-rig.js` `restRelative`/`capReach`,
  guestkit `grethe_aux.skirt`): r9-r19 kept the jacket on the skirt spokes alone up to 8 cm over the hinge line. A spoke
  pivots on the cloth AT the hinge, so turning out it moved the cloth under the hinge out and the cloth over it in - the
  jacket folded into a shelf on the hinge line in every pose the skirt flares (the idle's front spoke stood 25 deg out:
  the pale sawtooth band). Now the jacket takes exactly the skirt's own weights where it lies over it (pure pelvis over
  the hinge, the skirt's pelvis -> spokes blend under it) with a softer ramp of its own (`ride_above` 0.05,
  `ride_ramp` 0.12: on the stiff ramp the hem rose in a V with the front spoke), and the skirt band under it follows the
  jacket. Her skirt's top lies 6 cm under the hinge line (hidden under the jacket), so `skirt_rig` found no cloth at the
  hinge and every spoke pivoted on the body's axis - a spoke's turn lifted the cloth at her hips by R x turn; the radius
  is now taken at the skirt's top band. On the runtime: a narrow skirt's leg reach stands past its cloth radius at bind
  (the thighs' fronts beside the flat panel between them) by up to 2.6 cm, so the containment turned the front spokes
  24 deg out standing still and 61 deg in the walk (a lampshade); with `restRelative` a leg point is pushed out only by
  how much nearer it comes than at bind, and with `capReach` the leg samples by the hinge (whose thigh skin is deleted
  under the skirt) take their reach from the leg capsule, so the thighs shift the spokes out from the hip down
  (`legPts` 0.15 / 0.25, `needSpread` 0.9, `gain` 0.4, `legGap` 12 mm). The band, the notch and flap at the front waist
  and the shelf in the throw and the crouch walk are gone; her skirt no longer flares into a bell in the walk.
- Her bag and left hand (found by limbclear on the first r20 ship: idle, small talk, crouch idle and walk, her left
  fingertips 2-4.5 mm inside the bag): standing, the spokes no longer turn out, so the bag riding on them hangs 4.6 cm
  lower and 1 cm further out than the r17 frames the bag-hand clips were solved on. The aux frames are re-measured on
  the r20 runtime (`lo_clips` `BAGS.aux`, its own crouch frame, each moved out by the most the bag's face comes toward
  the hand in the loop: 2.3 mm standing, 2.7 mm talking, 1.0 mm crouching) and `data/bag_tracks.json` holds new
  walk / crouch walk / throw tracks. The walk and the crouch walk are not periodic in the clip on the runtime (the skirt
  rig solves each frame from where the last one left it: successive loops differ by up to 4 cm, the bag turning as
  well as moving), so four successive loops are kept (`#1`..`#3`) and `keepOutOfBags` moves the wrist by a vector in
  the pelvis's carried frame until every loop's bag is clear (peak 142 mm walking, 152 mm in the crouch walk - one
  push along one loop's normal had left the pinky 7 mm inside another loop's bag). In `guest_anims.glb` only the seven
  aux bag-hand clips are rewritten (and Tonino's two prone deaths added); the civilian's frames and tracks are hers
  from r17.
- The aux's shoes (#4; `kit_g.oxford_facings`, `kit_g.shoe_laces`, `footwear` heel): laced service oxfords - two
  leather facings with a real thickness over the vamp (their bottom sheet sunk into it), a tongue under the gap between
  them rising past the opening's front as a rounded tab, four laces lying on the facings from the top of the facings
  down through japanned eyelets (rings 0.5 mm proud), the quarter's seam from each facing's foot down the side to the
  welt and a toe cap stitched across the toe (ribbons on the leather sunk at their ends). The Cuban heel's outline is a
  Catmull-Rom curve through the sole's stations resampled at `heel_samples` 9 a side (cosine-spaced, denser round the
  back) in `heel_rings` 5, drawn in 3 % under the seat plate, the plate standing straight down to it, the breast and
  the top-lift on their own vertices (hard edges): no blocky prism, no box on a box.
- Tonino (#6; `guest_skin.fringe_tufts`, `guest_hg.build_flat_cap_soft`): the fringe is 18 shorter locks (7-19 mm long,
  12-20 mm wide, less hooked, rounder smaller ends) and 6 strays - no single big flat lock on the brow, no row of even
  scalloped curls under the brim. The cap's side: the panel's rim rolls over in three rows of a quarter round
  (`edge_roll` 25/55/90 deg) and the side falls to the band in five rows along an eased curve (`side_rows`) instead of
  one 4 mm step and two flat facets; 56 segments round. `req_smooth` 10 deg: the band, the free rim and the side rows
  follow the mean of the head's radius over +-10 deg (fit.req is a step function of the angle over 10 deg bins: one
  band vertex whose window caught a curl tucked under the cap later stood 12 mm out of its neighbours - a spike under
  the cap's left side in the front views).
- Tonino's prone death (verify-r14's note; `lo_clips` `handOffCap`, charkit `clipOverride`): dying from the crawl
  (die/dead -> die_prone/dead_prone) the six's prone death laid his left hand on his cap with the fingers 37 mm into it.
  His own takes `die_prone_tonino` / `dead_prone_tonino` keep the hand 16.5 cm from the middle of his head (the
  forearm re-solved where it comes nearer), played under the library names (guestkit `clipOverride`, charkit `clip()`:
  the name keeps everything keyed on it - prone set, grounding, weapon drop - and only the motion is his).
- Hair minors: the civilian's temple roll is the front waves' own end curling under at her right temple (`soft_roll`:
  1.3 cm long, R 11.5 mm, half buried in the waves, nine strand bundles, a dimpled front) instead of a 4 cm tube lying
  on them; the waves' lower edge rises out of the skin without a lip and wanders more; their tuck under the kerchief
  stays 3 mm (at 4.5 mm the top row ran up inside the kerchief's folded front hem and out through its top). The aux's
  side hair is the shell carried on down from its border to the curls (`side_waves.stitch`: rows welded to the border,
  blended from its radius onto the side waves' envelope, kept 2.5 mm off the body; the ears pressed under it) - one
  surface from the crown to the curls, no shelf and no sheet edge; `headgear.tuck_band` pulls a hair vertex standing
  out past the garrison cap band's lower edge 1.5 mm in under it (a dark tooth over the band since r19).
- Z-fight (the 1080 jitter cases of verify-r14, `lo_clips/zfight.mjs`): A/B 8 131 -> 7 462 (dense 0 -> 0), jitter
  980 -> 995 (dense 0 -> 0), gap < 0.3 mm 128 427 -> 110 583 (dense 22 693 -> 16 866), gap area 2 941 -> 2 930. Master sweep
  (`tools/art/zfight.mjs --sandbox b00`, 3 units x 11 clips): 0 findings, 0 unallowed.
- limbclear: the standing clips 0 samples (the first r20 ship had 24, all the aux's left fingertips in her bag); the
  prone path (crawl -> die -> dead, the verifier's order) 51 samples (verify-r14: 65): Tonino's left hand in the die and
  the dead 0 (37 mm into his cap before). Left as in r19 and hidden under the body: the crawl's thumbs under the chest,
  the die_prone right hand at 0.58 s (all three) and the civilian's dead right hand on her coat's hem.
- Tests: unit guest 40/0, lights-out 22/0, characters 6/0, the full suite 2 974/0; GPU bcd-sandbox, characters-perf
  (3.20 ms), bcd-saveload and touch-game-pixel7 pass. LOD0 tris r19 -> r20: Lark 15 757 -> 15 757, aux 16 337 -> 18 978
  (the oxfords' facings, tongue, laces, eyelets and seams, the stitched side hair), Tonino 16 163 -> 16 599 (the
  fringe's 18 locks and 6 strays); his cap 1 206 -> 2 166 (56 segments, the edge roll and the side rows).

## r21 (verify-r15)

- The aux's peplum in the crouch walk (#1, BLOCKING; `skirt_rig.add_peplum` / `ride_peplum` / `pivot_peplum`,
  `skirt-rig.js` `drivePeplum`, guestkit `grethe_aux.skirt` `pepHang*`/`pepSpread*`, spec `layers.ride_mode: peplum`):
  r20's jacket below the hinge rode the skirt's spokes, which pivot on the skirt's cloth 7 cm behind the jacket's front
  (the jacket hangs straight from the bust, the skirt follows her lower belly) - a spoke turning out swung the jacket's
  front up and out about a pivot inside her, and the crouch tips her pelvis 12-17 deg back, so the front rose 3.5 cm
  like a lid and its corners stood off as pointed wings through the whole cycle. The jacket now has its own ring of
  bones `skirt_NN_p`, pivoting on the jacket's cloth at the hinge height. Each frame a bone turns between its hang (the
  pelvis's tilt undone toward the world's down by `pepHang` 1, at most `pepHangMax` 0.44 rad; none lying) and its skirt
  spoke's turn, by the least share `lam` on a 1/16 grid that keeps the jacket's check points (its inner surface over
  the skirt's top band, half-way and at its hem, plus its hem against the skirt 3 cm below) `pepGap` 4 mm outside the
  skirt along the skirt's turned normal (never more than the rest gap allows); where the two lie within 1.5-4 cm at
  rest (the sides, the back) it rides the skirt as before; the share is spread round the ring (`pepSpread` 0.75 to the
  neighbours, `pepSpread2` 0.5 two away) and only ever raised, re-checked. The hem itself (`guest_outfits.hem_fair`,
  spec `jacket_hem_fair`): its lowest 2.5 cm go in to the radius of the cloth just over it at their own angle (+0.12/m
  A-line flare, never nearer the skin than 6 mm) - `hang_strict` let the lowest row out alone (it now reads the
  neighbour bins one row up) and the turned hem split that lip into a double tip. The skirt's band under the jacket
  follows the jacket again from 1.2 cm above the jacket's hem up (`layers.band_follow`, blending back onto the skirt's
  spokes over 1 cm): on the spokes alone it surfaced through the jacket as a dark speck at the hips wherever the two
  turned differently. Measured on the shipped GLB (`tests/unit/guest-peplum.test.mjs`, crouch walk, the front +-30 deg,
  14 times x 36 directions): the hem rises at most 1.75 cm off its rest height and stays 3.8 mm or more outside the
  skirt (with the peplum bones at rest and the drive off the same front sinks 10.6 cm into it - the negative control).
- The aux's heel (#2; `footwear` `heel_breast_rake` 3 mm, `heel_back_in` 4 mm, `heel_side_taper` 0.86, `heel_stack`
  5, `stack_groove` 0.3 mm x `stack_groove_h` 1 mm, `cap_rings` 3, `sole_color`): the top-lift is the seat's outline
  remapped - its breast 3 mm behind the seat's front (the shrink toward one point raked it back ~35 deg into a wedge
  running on from the waist), its back 4 mm inside the seat, its sides 86 % of the seat's width - an upright block
  with the open arch in front; five stacked lifts with a shallow groove at each lift's top, in dark brown leather. The
  counter's end closes in three rings of a quarter ellipse and a short fan (one fan of long triangles read as facets
  meeting in a crease from behind).
- Tonino's cap (#3; `guest_hg` `rest_on_peak` 1.8 mm, `peak_blend` [24, 4] deg, `peak_blend_smooth`): the crown rows
  under the rim went from tucked under the peak to free over 18 deg with a linear weight, all squeezed to the peak's top
  - a 2 mm sliver of crown folded down onto the peak's tapered corner, the pale blade at yaw 280-340. They now rest on
  the peak's top wherever the peak is under them and blend free over 28 deg with a smoothstep: one surface from the rim
  down to the band.
- Hair (#4; `guest_skin._hairline_taper` `rim`, `_side_waves` `front_jag`, `_side_zbot` `back_drop`, `_hair_mat`
  `ao_floor`, `bake.bake_atlas`): Tonino's lower outline at the sides and back (below the ear's top + 3 cm, more than
  55 deg off the front) wanders up and down by up to 6 mm in broad uneven tufts (two sines, 9 and 17 per turn) - never
  pulled down over an ear, where the line only notches up (a 31-per-turn term made one-vertex thorns at the ear); his
  hair shell has 900 tris (720). The civilian Lark's side hair under the kerchief was an 11 x 6 sheet - a few big flat
  facets with one straight front edge from the shell to the curls: it is 19 x 12, with deeper set waves (4.2 mm, 3.4
  across) and clumps, and its front edge reaches forward in uneven locks (`front_jag` up to 6 deg, 1.3 waves down the
  side; only forward - backward it bared the skin under the shell at the temple); her lower outline is tufted too
  (`rim_jag` 5 mm). The aux's stitched side hair ended its curl line behind the ear 1-1.3 cm above the shell's own
  nape border - a ledge of curls over a lower edge: `side_waves.back_drop` [0.45, 0.011] brings the curl line down by
  1.1 cm from u 0.45 to the back end onto the nape line, and the nape's thinner fade blends in over 2 cm of height and
  3 cm fore-and-aft (it switched on at one height: a step round the back). All three: the hair's AO floor is 0.7
  (`hair.ao_floor`; the bake gives a flagged material floor + (1 - floor) x AO instead of 0.55 + 0.45 x AO) - under the
  kerchief and the cap the hair was baked near black.
- Z-fight (the 1080 jitter cases of verify-r14/r15, `lo_clips/zfight.mjs`): A/B 7 462 -> 7 519 (dense 0 -> 0), jitter
  995 -> 970 (dense 0 -> 0), gap < 0.3 mm 110 583 -> 102 973 (dense 16 866 -> 12 452), gap area 2 930 -> 1 627; the
  verifier's extra sweep (prone deaths + six poses x 4 yaws, 480 cases): A/B dense 0, jitter dense 142 (verify-r15: 152
  on 360) - the same three occlusion silhouettes as r20 (the civilian lying dead, Tonino's prone death head view), no
  layer flicker. Master sweep (`tools/art/zfight.mjs --sandbox b00`, 3 units x 11 clips): 0 findings, 0 unallowed.
- limbclear: the standing clips 0 samples; the prone path 51 (as r20).
- Tests: unit guest 43/0 (with `guest-peplum`), lights-out 22/0, characters 6/0, the full suite 2 977/0; GPU
  bcd-sandbox, characters-perf (2.40 ms), bcd-saveload and touch-game-pixel7 pass. LOD0 tris r20 -> r21: Lark
  15 757 -> 16 358 (the 19 x 12 side sheets), aux 18 978 -> 20 137 (the stacked heels and their rounded counters: shoes
  1 648 -> 2 661), Tonino 16 599 -> 16 629 (his hair shell 900 tris); his cap 2 166 (unchanged).

## r22 (verify-r16)

- The aux's peplum in the crouch walk (#1, BLOCKING; `skirt_rig.add_peplum_q` / `split_peplum_q` / `pivot_peplum_q`,
  `skirt-rig.js` `drivePeplum`, guestkit `grethe_aux.skirt` `pepDroop` 0.7 / `pepDroopMax` 0.8, spec
  `outfit_opts.peplum_soften` + `peplum_q`): r21's jacket below the hinge was one rigid plate per peplum bone - where
  the thighs lifted the plate its lower edge stayed straight and its front corner stuck out 2.5-4.6 cm past the skirt
  as a flat pointed wing. A second ring of hem bones `skirt_NN_q` (one per peplum bone, pivoting on the jacket's cloth
  at the hem band's top) carries the hem band: each frame it droops off its plate toward the world's down (`pepDroop`
  of the turn between them, at most `pepDroopMax` rad, none lying) by the largest share on an 8-step grid that keeps
  the band clear of the skirt, so the edge rolls over instead of standing out; the skirt's band hidden under the jacket
  rides the same bones. The cloth itself (`guest_outfits.peplum_soften`): soft vertical folds, the front corner rounded
  and the hem edge curled in. r22b: the soften's 9 mm front lift raises the skirt tube's top 8 mm (its top follows the
  jacket's highest hem point) and with it the rig's top-band pivots (up to 1 cm out): the crouch-walk drive is tuned on
  that skirt (with the r21 skirt under the softened jacket, `outfit_opts.skirt_top_pre_soften`, the skirt came 7 mm out
  through the front hem - guest-peplum.test), but lying face down in die_prone the stockings came through its back
  panel in patches. The aux lies with 12 mm over the leg capsules (guestkit `legGapLying` 0.012, SNUG_LYING's 6 mm):
  die_prone 0.9-1.2 clean (stocking points outside the skirt 44-48 -> 0-3; r21 10-11), dead_prone at r21's level.
  `tests/unit/guest-peplum.test.mjs` now measures the corner in the side view through the
  crouch walk at the game's speed: it projects at most 1.3 cm past the skirt and the cloth round it lies 3.3 mm (median)
  off a plane (the r21 rig, the negative control: 4.5 cm, 2.2 mm - a flat wing; without the droop 2.0 cm).
- The aux's heels (#2; `footwear.shoe_pair2` `shank_hold` 0.5, `waist_narrow` 0.35 at `waist_peak` 0.6 (`waist_pow`
  0.4), `waist_pinch` 2.0 over the upper's lowest `waist_pinch_h` 7 mm, `waist_dark`, `waist_stations` 4): the sole's
  shank fell from the heel seat to the ball in a straight ramp under a full-width waist, so from behind the medial
  side (the "left shoe" at y80-100 is her right shoe, turned out 40 deg in the idle and seen 41 deg behind its inner
  side from ground level) it read as a wedge filling the arch. The shank now holds the seat's height half way to the
  ball and then curves down (an S, on four extra sole stations), the waist narrows to 35 % of the tread at 60 % of the
  way, the upper's floor is pinched in with it (her stocking drawn in 1.5 mm inside the pinched wall where it would
  show through), and the waist's underside is the upper's black leather: an upright heel breast with an open arch in
  front of it on both sides of both shoes (bind-pose silhouette gap under the shank 17.7 % -> 49-52 %; side views 99 %
  / 86 % open).
- The vamp seams (#2; `kit_g.oxford_facings` `seam_bead`, `seam_step` 1.8 mm, `seam_sink`, `seam_end`, `seam_nseg` 4):
  the quarter seams and the toe cap were box strips laid between 9 / 15 samples 6-7 mm apart - across the upper's
  1.5-2 cm facets each chord ran under the facet ridges, so the seam showed only in pieces (a vertical dark "cut" mid
  vamp, a notch at the toe). They are rounded beads now (a half ellipse 1.8 mm across, 0.3 mm proud, smooth-shaded:
  a lit crown, no dark walls) on samples every 1.8 mm, every step that crosses a ridge bisected to 0.4 mm so a row sits
  on the ridge, their ends sinking under the leather over 4 mm: continuous stitched lines over the toe and down the
  quarters. r22b: a bead only 0.3 mm proud lay wholly within the z-fight sweep's 0.3 mm near-coincidence band (its
  whole crown flagged in the dead pose's feet, gapArea 0 -> 41): the crown is 0.5 mm proud on a fuller profile
  (`seam_prof` 0.5: height ~ sin^0.5, steep flanks), the edges 0.35 mm under the leather and the ends dive 0.8 mm under
  it (`seam_end_depth`), so only a thin line at each flank and at each end passes through the band.
- Hair (#4): the aux's nape ended in her shell's tufted sheet edge with the side curls' back ends stepping down from
  it - a ring of flaps. It is rolled under now (`guest_skin._nape_roll`, spec `hair.nape_roll`: a twisted roll 6.5 mm
  thick from 130 deg round the back to 230, along the shell's border, wandering 1.5 mm, its ends sinking into the
  hair under the last side curls; the nape tufts 2 mm); her chignon's middle was a low dome 3 mm under the coil - a
  dark pit: a second, tighter coil twisted the other way rises in it with a lumpy knot over it (`hair.bun_fill`), the
  outer coil's strand grooves are deeper (`bun_groove` 0.2); her shell keeps its full resolution (688 tris) and the
  curl texture more contrast (`curl_tex` crevice 0.42, crown 1.6, bump 0.9). Tonino's lower outline (`hair.rim_soft`
  [3, 4]): the scalp group's border has a vertex every ~1 cm, so r21's tufts were polylines of a few straight segments
  - triangular teeth at the nape; the rim zone's border is cut into four first, a finer uneven term added, and the tips
  rounded along the border. The pale streak at his ear root (`relax_folds.temples`): the body collapse left a sharp
  vertical fold in the skin just in front of each ear, above the face band the fold relaxation covered; the same
  relaxation now runs over the ears' height on the sides of the head (58 verts, the ears' own rims kept).
- Z-fight: `lo_clips/zfight.mjs` has a `feet` view (1.6 px/mm from 6 deg above the ground, aimed between the feet).
  r22c, two new near-coincident patches from the sweeps: (a) the aux lying on her back, the pointed foot opens the
  shoe's throat and the sweep saw the facings' buried bottom sheet 0.4 mm over the tongue's (`tongue_lift` 0.5 -
  `tongue_t` 1.6 mm), inside the 0.3 mm band where the instep's curve pinched it (dead hem / feet y45, gapArea 41 / 73):
  `oxford.sink` 2 mm (0.7) - 169 stacked facing / tongue triangles in the bind pose -> 16, both cases 0 (the foot lies
  >= 7 mm under the leather there); (b) the nape roll's inner half is sunk through the shell into the skin, and the roll
  was rigid on the head while the shell border it lies on inherits the skin's head + neck weights, so with the head
  tipped back its sunk half came out through the neck skin (crouch_idle head y120, roll against skin 19 px in the jitter
  sweep; a head sweep of 11 clips x 7 yaws found it at crouch_idle y120-y180 and die 0.9 y150-y180, also with the
  weights blended per vertex or as one averaged set). `hair.nape_roll.skin_weights` (`guest_skin._nape_roll_weights`):
  the roll is its own object, given the shell's weights (`geo.transfer_weights`) averaged per ring position (2 deg bins,
  smoothed over +-6 deg) so each cross-section moves as one piece - the shell's per-vertex weights taken as they were
  kinked the tube into steps in the run - blending back to rigid head over its two ends under the side curls. Hair
  against skin in the aux head views (11 clips x 7 yaws): 0; the run / walk / throw nape views as r22b.
- Sweeps (`lo_clips/zfight.mjs`, the 1080 jitter cases of verify-r14..r16): A/B 7 519 -> 7 609 (dense 0 -> 0), jitter
  970 -> 979 (dense 0 -> 0), gap < 0.3 mm 102 973 -> 106 368 (dense 12 452 -> 12 395), gap area 1 627 -> 1 610, hair
  against skin 0. The prone / extra sweep (360 cases): A/B dense 0, jitter dense 142 -> 144 - the same occlusion
  silhouettes (the civilian lying dead prone, hip / hem y0 7 + 7; Tonino's prone death head y0 128 -> 130), gap area
  789 -> 664. The new shoes / heads sweep (feet, head and hem views, 5 poses x 8 yaws + 5 head yaws, 315 cases): A/B
  dense 0, jitter dense 0, gap area 580. Master sweep (`tools/art/zfight.mjs --sandbox b00`, 3 units x 11 clips): 0
  findings, 0 unallowed, 0 flicker clusters; latent coplanar contacts 31 -> 27.
- limbclear: the standing clips 0 samples; the prone path 67 (r21's GLBs on the same clips: 65). The two new samples are
  the aux's right fingertips under her chest in the crawl (t 0.08 and 0.65, 9.6 / 5.7 mm into the jacket between chest
  and ground, out of sight). Her LOD0 torso and arms are r21's; the crawl is placed by `prone-fit.js` on the lowest LOD2
  torso vertex, and with the r22 jacket every hand-under-chest sample of the crawl (r21: 42-89 mm, the hand pressed under
  the body) deepens alike by 11-13 mm - the fit lies her ~1 cm lower.
- Tests: unit guest 44/0 (`guest-peplum` 4/0), lights-out 22/0, characters 6/0, the full suite 2 978/0; GPU bcd-sandbox,
  characters-perf (3.00 ms; 3.90 ms with other agents' renders running - the test spawns no guests, its baseline frame
  rose alike 4.3 -> 5.6 ms), bcd-saveload and touch-game-pixel7 pass.
- LOD0 tris r21 -> r22: aux 20 137 -> 24 309 (the seam beads ~2.9k, the nape roll and the bun's inner coil and knot
  ~1.3k), Tonino 16 629 -> 16 808 (the denser nape border); the Lark unchanged.

## r23 (verify-r17)

- Tonino's face (#1/#9/#16, REGRESSION; spec `relax_folds.temples` `ahead` 4.5 cm / `eye_clear` 3.5 cm): r22's temple
  fold relaxation took every skin vertex more than 4.5 cm off the midline between the ears' heights - the outer eye
  corner too - and left a lit ridge where the relaxed cheek met the held eye ring: a pale streak down from each eye. It
  now stops 4.5 cm in front of the ear's centre and 3.5 cm from each eyeball; the ear-root fold it was for stays relaxed.
- Tonino's ear root (#2/#12/#17; `build_char` `keep_hairline_skin`, `guest_hg.trim_hair(band=)` / spec
  `headgear.trim_band`): behind the top of his left ear the body collapse sank the scalp under the hair's notch into the
  hollow under the cap (a pyramid 2-3 cm inside the skull), so the cap's lining showed between the curls and the ear,
  and the hair ended at the band's very edge (a pale notch). The head skin the hair and cap leave uncovered is held in
  the collapse with the 15 mm under their edge (0.65, fading), the scalp within 4.5 cm of the hair's edge lightly
  (`scalp_w` 0.3), and the hair runs 12 mm up under the band; `body_floor` 6 700 pays for it (the limbs keep r22's 886).
- Tonino's nape (#5/#13/#20; `guest_skin._hairline_taper`, spec `hair.rim_clumps`): the lower outline was two sines of
  fixed period - one even scallop after another. It is drawn as curl clumps at random spacings (11-22 deg), each its own
  width and drop, joined by a smooth maximum (soft hollows), with a narrow stray curl now and then.
- The aux's medial seams (#3/#10/#18; `kit_g.oxford_facings`: `oxford.seam_color`, `quarter_th`, `quarter_back`,
  `cap_curve`, `seam_floor`, `seam_end`; `kit.Kit.finish(weights=<object>)`): on her inner side - away from the light -
  the 0.5 mm black beads showed only where the upper turns up into the light, as dark cuts, and the quarter seam ended
  3 cm over the ground. The beads are their own piece (`kit_shoe_seams`): the lapped edge a shade lighter than the
  panels, on the shoe's own weights (interpolated over its nearest face); the quarter seam runs on round the side to the
  welt and the toe cap's sweeps back along the sides, both 8.5 mm over the ground. `shoe_last.waist_dark` 'under' stains
  the waist's tread alone (with its chamfers blacked the waist drew a black stripe from the ball up to the breast).
  r23b: in the upper's sheen the beads still drew near-black lines - a bead's atlas island is ~2 texels across and half
  of it lies under the leather (sunk flanks, flat underside: AO 0), so its crown baked at AO ~0 (0.53 after the floor,
  against 0.8-0.94 on the upper). `oxford.seam_ao_floor` 0.85 (the material's `ao_floor`, as the hair's) and
  `seam_rough` 0.3: a burnished lapped edge with a fine highlight along its crown, a shade lighter than the leather in
  shade. Same geometry as before (LOD0 positions identical), textures only.
- The aux's peplum (#4/#11/#19; `skirt_rig.band_follow_jacket` spec `layers.band_follow` lift 0 / below 8 mm,
  `guest_outfits.fit_under(body_cut=)` spec `skirt_body_cut`, `skirt_tube(top_rows=)` spec `skirt_top_rows`): the run's
  shard at the curled front hem was the skirt's band hidden under the jacket - half on the skirt's spokes in the 1.2 cm
  under the jacket's hem, pushed out through it by the thigh. The band rides the jacket's weights down to the hem, takes
  its full hidden gap over the hips too (its top 12 mm had been held 3 mm off the body where the jacket hugs it: in the
  run's side views it came out in dark slivers, also in r22's own renders) and has three more rings over its top 4.5 cm
  so it bends with the jacket. The pale strip with a rainbow tint: small grey skirt islands beside skin and stocking
  islands in the atlas, blotched by Blender's 4:2:0 JPEG - `bake.bake_atlas(jpeg=)` (spec `atlas.jpeg`) writes the
  atlas 4:4:4 at quality 90 through the system Python (PIL) and reads it back so the glTF embeds the same bytes (the
  normal map's X/Y no longer subsampled either); `atlas.ao_samples` 64 for both guests. Found alongside: at run 0.4-0.45
  her stockings' level top swung up with the hip under the peplum and through it (a tan shard; 14-20 mm in r22) - the
  top is tilted 3 cm lower at the front of the thigh (`uniform.legs(top_drop=)`, spec `stocking_top_drop`) - and their
  20-vertex calves gave the skirt rig thin leg capsules (the trailing calf through the back hem at walk 0.085):
  `stocking_tris` 1 100. `tests/unit/guest-peplum.test.mjs` measures the skirt as its whole piece (with the band on
  the jacket's bones the skirt-weighted vertices alone left no skirt over the hem's height).
  `lo_clips/layercheck.mjs` tunic / skirt / stockings over run, walk, crouch_walk, throw and idle (12/12/14/8/4
  samples): r22 37 samples through (worst 20 mm), r23 2 - the stockings under the band beneath the jacket.
- The aux's hair (#5/#13/#20; `guest_skin._nape_roll` `path_smooth`, `turn_len`, `full_amp` / `full_smooth`
  (`_twist_tube`), `_chignon` `turns` / `knot_segs` / `knot_noise`): the nape roll followed the shell's 3-4 mm lumps
  every 2-3 cm - straight pieces meeting at kinks - between the last side curls' blunt ends, and its 33 rings of 10
  sides under three strands turning once in 26 mm swelled and pinched ring by ring. It is one roll from behind one ear to
  behind the other (th 112, 84 rings of 14 sides, its line smoothed, one turn in 55 mm, a gentle swell); each side keeps
  two curls ending above it. The chignon: 48 rings of 18 sides (24 x 11), 4 turns (6), grooves 0.13, a smoother swell, a
  16-sided knot with 0.5 mm lumps - no facet edges catching the light.
- The crawl's limbclear (#14; `prone-fit.js` `tpl.proneTrunkClear`, guestkit `grethe_aux.proneTrunkClear` 0): prone-fit
  lays a body by its lowest torso vertex 1 cm into the ground; with the r22 jacket (its hem band on the hem bones, out of
  the torso set) that is her chest, 1.1-1.3 cm under r21's, and her right fingertips went 6-10 mm into the jacket under
  it in two more frames. Her trunk lies at the ground instead: aux prone samples 18 -> 15 (r21 16).
- `lo_clips/review.mjs` dbg 'uv': every mesh drawn with a texture encoding its own atlas texel (a pixel of the shot names
  the texel it shows - how the strip and the slivers above were traced to their faces).
- Sweeps (`lo_clips/zfight.mjs`, the 1080 jitter cases of verify-r14..r17): A/B 7 609 -> 7 673 (dense 0 -> 0), jitter
  979 -> 991 (dense 0 -> 0), gap < 0.3 mm 106 368 -> 105 734 (dense 12 395 -> 12 369), gap area 1 610 -> 1 620. The prone
  / extra sweep (360 cases): A/B dense 0, jitter dense 144 -> 135 - the same occlusion silhouettes (the civilian lying
  dead prone, hip / hem y0 7 + 7; Tonino's prone death head y0 130 -> 121). Shoes / heads (315 cases): A/B dense 0,
  jitter dense 0, gap area 580 -> 596. Master sweep (`tools/art/zfight.mjs --sandbox b00`, 3 units x 11 clips): 0
  findings, 0 unallowed, 0 flicker clusters; latent coplanar contacts 27 -> 31 (Tonino's walk, run, throw_stone and dead
  now list theirs, 4.2-7.5 px against the 4 px cut; a CPU scan of his posed LOD0 at the sweep's times finds r22's
  coplanar pairs and no new ones - boot sole / lining, lace crossings, the cigarette band, the scarf folds, the
  hairline: the r23 head changes add none).
- limbclear: the standing clips 0 samples; the prone path 67 -> 64 (aux 18 -> 15).
- Tests: unit guest 44/0 (`guest-peplum` 4/0), lights-out 22/0, characters 6/0, the full suite 2 978/0; GPU bcd-sandbox,
  characters-perf (character cost 2.50 ms), bcd-saveload and touch-game-pixel7 pass.
- LOD0 tris r22 -> r23: aux 24 309 -> 29 840 (the one-piece nape roll 84 x 14 and the chignon 48 x 18 ~2.9k, the seam
  piece's longer runs, stockings 1 100, the skirt's top rows), Tonino 16 808 -> 17 044 (the scalp held under the cap's
  edge, the clumped nape outline); the Lark unchanged.

## r24 (verify-r18)

- The pale slivers round Tonino's hair (#1/#8 behind his right ear, REGRESSION; #2/#9 along the nape outline;
  `bake.snap_tiny_islands`, spec `atlas.snap_tiny`): `smart_project` cut the hair rim's steep border triangles - the
  shell's lower edge dropping its last 0.6 mm onto the skin, slivers 5-9 mm long and a fraction of a mm wide - off as
  islands of their own, ~1 px2 of the 1024 atlas after the density pass. `pack_islands` dropped them into the gutters
  between other islands, the bake never covered a texel centre with them, and the margin fill painted them whatever lay
  beside them (the cap's beige weave, the neck's skin): a pale line at the hair's edge wherever the packing put them -
  r22's packing happened to put them on dark texels, so the "regression" was the packing. Every island under `px2` px2
  or thinner than `w_px` px (2 x area / perimeter) now takes the texel of the nearest surface point on a real island of
  its own material (all its corners, half a texel inside that face; zero UV area, so it bakes nothing): Tonino 3 px2 /
  0.75 px (334 faces). `review.mjs` dbg 'uv' renders traced each sliver to its texel. Optional per-material thresholds
  (`mats`) and a reach (`max_dist`): the aux's hair takes 10 px2 / 2 px within 4 mm (#5/#12 below).
- The hairline over Tonino's ears (#3/#10, a hard dark triangular notch; `guest_skin._hairline_taper` spec
  `hair.rim_clumps.ear` {amp, half, smooth}): over the ears the clump profile was only allowed to cut *up* (never down
  over the ear) - wherever a clump's hollow fell there it left a V cut up toward the cap band. Over the ears the profile
  now runs at 0.3 of its depth both ways (down to the ear's top only beyond 2 cm of its centre), every point laid on the
  skin with the ears removed (a border point near the full-resolution helix no longer snaps onto it and draws a dark fan)
  and the zone rounded by 8 passes of its own: a soft, slightly irregular trimmed edge.
- Tonino's ears and both guests' eye openings (#6; `build_char` `keep_ears` 1.0 / `keep_ear_ring_w` 0.6,
  `keep_eyes` 1.0): the body collapse took the pinna down to a diamond of ~20 triangles (keep 0.6) and the lids to a
  hexagonal opening (keep 0.9 still let their loops go). The ears and the lids keep MakeHuman's loops (weight 1 is never
  collapsed); the 18 mm ring round each ear keeps 0.6 (held whole it starved the limbs: 886 -> 112 triangles and folds
  of 179.9 deg). `body_floor` pays for them so every other region keeps its r23 density: Tonino 6 700 -> 9 700 (head
  2 746 -> 5 738, limbs 886 -> 890, hands 2 800), the aux 4 600 -> 6 300 (head 3 294 -> 4 902, hands 1 148 -> 1 228, limbs
  132 -> 144).
- The aux's toe cap on her inner side (#4/#11; `kit_g.oxford_facings` `oxford.cap_floor`, `seam_ends_bisect`): the cap's
  bead stopped at `seam_floor` 8.5 mm - over the toe the welt's top is 4-5 mm up and the upper turns in to it from 8 mm
  down, so with its 3 mm sunk end the bead left 5-6 mm of plain leather over the welt, which on the big toe's upright
  inner wall read as a seam stopping short. The cap has its own floor (`cap_floor` 5.5 mm, down in the crease): the bead
  runs into the welt on both sides (seam end to sole edge in the shoe y90 / y270 views: 5.8 / 5.2 mm -> 2.9 / 2.1 mm).
  Every run's ends are found by bisection between its last sample on the leather and the first one off it (they had
  stopped up to 1/14 of the sweep short). (Tried and dropped: running the inner quarter seam past its sweep's end - it
  then lay along the waist's rim for 3 cm, the line r22 had to remove.)
- The aux's hair behind the ears and the nape roll's ends (#5/#12; `atlas.snap_tiny.mats.hair`, `guest_skin._twist_tube`
  `cap_rings` / `end_min` / `cap_len`, spec `hair.nape_roll` taper 10, cap_rings 3, end_min 0.3, sink_k 2.0,
  `hair.side_waves` curl_segs 12, curl_taper 5, curl_cap_rings 3): the pale rectangular patches were sub-texel hair
  islands baked from the gutter (as Tonino's slivers); the hair's 2-10 px2 islands behind the ears (lighter or darker
  blocks with hard edges against the shell round them) take their neighbours' texels too. The roll and the side curls
  ended in a flat fan at full radius - a faceted cylinder cap: they now thin over their last 10 / 5 rings to 0.3 of their
  radius and close in a three-ring dome.
- Tonino's jumper at the elbow in the crawl (found by this round's own sweep: `tonino_crawl0p2_chest_y135`, 2 dense
  A/B px; spec `outfit_opts.jumper_elbow_dense` {w 0.6, r0 0.05, r1 0.09}, `jumper_tris` 1800 -> 2250): the sleeve folded
  flat on itself at the side of the left elbow - two coplanar faces sharing an edge, one seen from behind (reproduced
  offline in the game's own skinning to 0.0005 mm). The geometry was r23's (8 flagged, non-dense px there); the
  re-packed atlas only raised the two islands' texel contrast. MakeHuman's weights jump from ~0.25 to 1.0 forearm over
  the 2.5 cm round the joint, and the jumper's collapse had taken the sleeve round the elbow down to 6 cm triangles that
  span the whole jump: at the crawl's 133 deg of flexion one turned over its shared edge onto its neighbour (the skin
  under it, held denser, never folds). The jumper's dense zone (the V's grading, `shell.make_shell` `dense_fn`) now
  also holds the sleeve within 5 cm of each elbow joint out of the collapse, falling off to 9 cm, so the sleeve keeps the
  body's own density there and bends with the skin. The held elbows take ~420 more triangles and the jumper's target
  450 more, so the rest of it keeps r23's density (at 2100 the upper back fell from 194 to 159 triangles and showed long
  dark facets). In the game renderer the crawl's chest and 4 px/mm forearm views (t 0 / 0.2 / 0.6 / 0.75
  x 4 yaws) go from 196 dense A/B px to 0 and show less of the sleeve's inside (back-facing px 28 056 -> 25 879).
  (Tried and dropped: re-weighting the elbow - a straight forearm-weight ramp 8 cm up the upper arm on the body before
  the garments grow from it hid the fold from the sampled views, but in the idle it lifted the elbow patch's top edge
  into a hook and in the death pose it folded the upper sleeve into a dark slit; 12-14 cm ramps caved the crook in.)
- Sweeps (`lo_clips/zfight.mjs`, the 1080 jitter cases of verify-r14..r18): A/B 7 673 -> 7 542 (dense 0 -> 0; this
  round's first pass had 2 at the crawl's elbow, above), jitter 991 -> 1 003 (dense 0 -> 0), gap < 0.3 mm 105 734 ->
  102 761 (dense 12 369 -> 10 721), gap area 1 620 -> 1 539. The prone / extra sweep (360 cases): A/B dense 0, jitter
  dense 135 -> 134 - the same occlusion silhouettes (the civilian lying dead prone, hip / hem y0 7 + 7; Tonino's prone
  death head y0 121 -> 120), gap area 345 -> 325. Shoes / heads (315 cases): A/B dense 0, jitter dense 0, gap area
  596 -> 521. Master sweep (`tools/art/zfight.mjs --sandbox b00`, 3 units x 11 clips): 0 findings, 0 unallowed, 0
  flicker clusters; latent coplanar contacts 31 -> 31.
- limbclear: the standing clips 0 samples; the prone path 64 (as r23).
- Tests: unit guest 44/0 (`guest-peplum` 4/0), lights-out 22/0, characters 6/0, the full suite 2 978/0; GPU bcd-sandbox,
  bcd-saveload and touch-game-pixel7 pass. characters-perf (40 m01 enemies and the six commandos - no guest in it; no
  `src/` or `tests/` file changed this round) measured 5.0-6.8 ms against its 4.5 ms cut while another lane's
  12-process headless sweep held all eight P-cores (load ~13): the same draw calls as r23's 2.50 ms pass (324 / 127)
  with the JS update per frame doubled on identical code (1.21 -> 2.51 ms) - a loaded host; re-run on a calm one.
- LOD0 tris r23 -> r24: aux 29 840 -> 33 006 (the lids held whole ~1.6k, the roll's taper and domes and the curls'
  rounded tips ~1.2k, the hands and limbs a little over r23's), Tonino 17 044 -> 20 491 (ears and lids whole ~3k, the
  jumper's elbows ~450); the Lark unchanged. GLBs: aux 637 -> 666 KB, Tonino 498 -> 530 KB.

## r25 (verify-r19)

- The civilian Lark's eye openings (#1/#6/#12; spec `keep_eyes` 0.9 -> 1.0, `body_floor` 4 600 -> 6 500): r24 held the lid
  loops whole for Tonino and the aux only. The civilian's spec still let the body collapse take her lids down to an
  8-segment polygon with the white of the eye showing past the lids in a spike at the outer corner (eyez y0 / y20). Her
  lids now keep MakeHuman's loops too: an almond opening with the lid rim, as the aux's. The floor pays for them, so
  every other region keeps at least its r24 density (head 3 270 -> 5 010 triangles, hands 1 072 -> 1 220, bare limbs
  128 -> 140).
- The Larks' ear lobes (#2/#7/#13, "hard 6-8-sided flat-shaded wedges below the hair"; `build_char` `keep_ears` 1.0,
  `keep_ear_ring_w` 0.6 and the new `keep_ears_covered` {w 0.6, band 4 mm, reach 3 cm} on both Grethe specs): the
  collapse took the pinna down to a few flat triangles (keep 0.6) and only the lobe shows below the side hair. Held
  whole everywhere (Tonino's r24 recipe), the upper ear came out through the side hair in spikes: under the hair it is
  pressed flat against the head (`guest_skin._press_ears`) and pressed again after the collapse, and its folded rim
  stood out at the hair's edge. So the ear is held whole only where it is seen: each ear vertex whose level ray out from
  the head's axis meets no hair within 3 cm, kept only where it hangs together with the bottom of its ear (a vertex
  glimpsed between two curls up in the pressed part, held whole among collapsed neighbours, drew a fold of long
  triangles across the bowl), plus the hidden vertices within 4 mm of a seen one, so the loops run on a little under the
  hair's edge. The rest of the ear keeps 0.6. Lark: 44 seen + 14 in the band held whole, 568 at 0.6; aux: 35 + 12, 579.
- Three old faults hidden under the hair came out at its edge as dark spikes once the lobe was held whole; each is
  fixed at its source:
  - `skin.press_under_hair.horizontal` (`guest_hg.tuck_hair` `horizontal`): the press rays run level out from the
    head's axis at each vertex's own height. From a point inside the skull above the ears, the ray to a lobe below the
    side hair passed through the curls, and the lobe was dragged up under them into a crumpled wedge.
  - `skin.scalp_under_shell_facing` 0.2 (`skin.scalp_under_shell` `facing`): only skin facing out from the head's
    middle is moved in under the shell. The back of an ear held whole faces the head: its "inward" ray ran out to the
    hair and the vertex was pushed out through the hair.
  - `hair.side_waves.press_follow` {dz 0, ramp 12 mm, smooth 16}: the ear's press starts at the curl line's own height
    at each vertex's angle round the head (the line runs `slant` higher in front, so at the front of the ear a band of
    ear in plain sight below the hair was pressed flat too), and the pressed part is ironed out by 16 neighbour-average
    passes, each vertex moving by half its press weight (pressed ray by ray, rim and bowl crossed in folds). The lobe
    below the curl line (weight 0) keeps its own shape.
- The hair shell's edge over the ear (#2/#13, "a ruler-straight horizontal cut with a sharp corner above the ear"): the
  first side curl started at u 0.07 and, short (8 rings) and tapering along its whole length, lay sunk up to 7.6 mm
  into the head under the side hair's full-thickness lower edge for ~2 cm in front of the ear - that edge, and its
  corner where the sideburn's swept edge meets the curl line, showed. `side_waves.curls[0]` now starts at u 0 and
  takes its own options as a 5th entry ({n: rings per unit u, taper_first: rings over which its front end tapers and
  sinks}; Lark {30, 3}, aux {30, 2}), with `curl_cap_rings` 3 on the civilian and `curl_front_fade` 0.05 on the aux
  (the curl comes out onto the lower edge right at the corner): the curl runs along the edge to the sideburn in full
  girth and ends there in a rounded, tapering dome - no straight cut, no corner. The civilian also takes the aux's r24
  `atlas.snap_tiny` (the curls' smaller UV islands take their neighbours' texels).
- Checked in the game renderer at the verifier's own lists (verify-r19 cl1-cl13, 1 556 close views of the two Larks,
  hands, the review heads/turns/strips and the lineup): eyez y0/y20/y45/y315/y340 a clean almond with the lid rim on
  both; hairlow y90/y270, earz idle/run y60-y300 and earhi y60-y300 a whole rounded lobe under a curl that runs to the
  corner; rv head_front no pale flaps at the jaw corners. Away from the head every view is within 0.3 % of r24's
  pixels (hems, peplum, crawl, shoes, hands); the elbows and fingers move by up to 1.3 % (denser hands and limbs).
- Sweeps (`lo_clips/zfight.mjs`, the 1080 jitter cases of verify-r14..r19): A/B 7 542 -> 7 569 (dense 0 -> 0), jitter
  1 003 -> 1 000 (dense 0 -> 0), gap < 0.3 mm 102 761 -> 107 032 (dense 10 721 -> 11 733: the longer first curl's seam
  along the shell and the whole ears' edges in the head views - thin intersection lines, none A/B or jitter dense),
  gap area 1 539 -> 1 519. The prone / extra sweep (360 cases): A/B dense 0; jitter dense 134 -> 143, the same known
  prone occlusion silhouettes (Tonino's prone death head y0 120 as before; the civilian lying dead prone hip y0 7 -> 6,
  hem y0 7 -> 17 - the kerchief's edge over the tip of the now whole ear, seen from straight behind: a silhouette line
  where she lies face down, A/B dense 0 and gap dense 0 there); gap area 325 -> 342. Shoes / heads (315 cases): A/B
  dense 0, jitter dense 0, gap area 521 -> 541. Master sweep (`tools/art/zfight.mjs --sandbox b00`, 3 units x 11
  clips): 0 findings, 0 unallowed, 0 flicker clusters; latent coplanar contacts 31 -> 32 (the aux's walk now lists the
  within-mesh contacts her other ten clips list - 55 triangles of cloth layers and the hand at the hip, within 1 mm,
  no flicker).
- limbclear: the standing clips 0 samples; the prone path 64 (as r23 / r24).
- Tests: unit guest 44/0 (`guest-peplum` 4/0), lights-out 22/0, characters 6/0, the full suite 2 978/0; GPU bcd-sandbox,
  bcd-saveload, touch-game-pixel7, touch-game-iphone14 and portraits-card pass.
- Timing (#4/#9/#15; verify-r19 measured characters-perf 5.10 ms, the flinch 259 ms and the talk 216 ms on a loaded
  host): none of these tests loads a guest (characters-perf is 6 commandos + 40 enemies on m01, 324 / 127 draw calls
  as in r23 / r24) and r25 changes no src/ or tests/ file, so their times follow the host. At 21:15, with other lanes'
  headless sweeps (16 processes) and 59 Chrome processes running (load 11-15), they failed as in verify-r19:
  characters-perf 7.20 / 7.40 ms, flinch 176 / 197 ms, talk 207 / 209 ms, portraits.test 1 of 2. At 21:51, with the GPU
  idle and only another lane's niced headless sweep on 6 of the 24 cores (load 7-8), all four passed at the first
  attempt: characters-perf 3.30 ms (update 1.74 ms; limits 4.5 / 2.5), portraits-pain flinch 107 ms (limit 150),
  portraits-talk 137 ms (limit 200), portraits.test pass.
- LOD0 tris r24 -> r25: Lark 16 358 -> 19 158 (lids and lobes whole ~1.7k, the hands and limbs over their r24 density,
  the longer curls), aux 33 006 -> 33 648. GLBs: Lark 518 -> 538 KB, aux 666 -> 667 KB.

## r26 (verify-r20)

- The Larks' ear lobes at close ear zoom (#1, "the civilian Lark's right lobe still shows a polygon outline: 5-6
  straight segments, a pointed bottom vertex, flat lighter facets on the upper-left plane"; the aux's the same pointed
  bottom, milder): held whole in r25, the lobe kept MakeHuman's own resolution - about six edges round its rim and one
  vertex at its bottom where the rim turns ~60 deg - and at the close ear zoom (8 cm across 1 200 px) every edge is a
  straight 2-3 mm segment and every face a flat facet. `keep_ears_covered.subdiv` 2 (`shell.loop_subdivide_region`,
  new): after the body collapse and every post-collapse step (the presses, the unfold, the fold relaxation) the faces
  whose three vertices are in the patch are Loop-subdivided twice in place - each triangle into four, the new edge
  points at 3/8 (a + b) + 1/8 (c + d), every old vertex inside the patch eased by Loop's beta - and the hair press runs
  once more. The rim becomes a smooth curve, the bottom vertex is eased into it and the facets into one rounded surface.
  The patch's border stays put: its border vertices are fixed and its border edges are not split (the patch's own faces
  along it take the split patterns; split at a border midpoint, a coarse collapsed triangle outside the patch became a
  fan of slivers that all took its normal - a pale comb along the border).
- The patch: the seen part of each ear, the hidden ear within `subdiv_band` 4 mm of it, and the head skin within
  `subdiv_ring` 10 mm of the seen lobe, held whole as well. Collapsed with the ring round the ears (`keep_ear_ring_w`
  0.6), the skin the lobe hangs from was a strip of long slivers from the lobe's bottom up behind it to the hair: with
  the lobe alone subdivided, its border with that strip stayed one straight edge down the back of the rounded lobe with
  a corner at the bottom (earz run y260/y280, idle y290). Lark 113 -> 1 603 faces, aux 92 -> 1 282.
- `keep_ears_covered.band` 4 -> 8 mm: the covered ear just above the seen part is held whole for 8 mm - at 0.6 the
  collapse left a 167 deg fold there that read as a pale wedge at the lobe's front-top under the curl's end. The
  subdivision itself stays at 4 mm of the covered ear: subdividing more of the pressed ear drew its folds out into 179
  deg creases.
- body_floor 6 500 -> 6 620 (Lark), 6 600 -> 6 700 (aux): the held ring and the wider band take their triangles from the
  head before the collapse; the floor rises with them so the hands and the bare limbs keep at least their r25 density
  (Lark hands 1 228 / limbs 144 triangles, r25 1 220 / 140; aux 1 320 / 164, r25 1 316 / 164).
- Tried and dropped: holding the ring round the ears whole near the lobe without subdividing (the wedge's fold lies in
  the ear group, the ring changes nothing there); subdivision bands of 8 / 12 mm (179 deg creases from the pressed ear);
  feathered weights at the patch's edge (no visible gain); MakeHuman's ear-lobe-incr / ear-shape-round targets (they
  move the curls' fit and add a crease); a 6 mm head-skin ring (the strip's upper half stayed, a straight edge from
  mid-lobe to the hair at y290 / y310).
- Checked in the game renderer at the verifier's own lists (verify-r20 cl1-cl13: 1 672 close views of the two Larks, 72
  hand views, 49 review heads / turns / strips and the lineup, 1 796 pairs against verify-r20's r25 renders): earz idle
  / run y60-y300 and earhi y60-y300 show a rounded lobe with a U-shaped bottom on both Larks. There are no straight
  segments, no pointed vertex and no flat lighter facet, and the lobe joins the head skin behind it in a soft curve. Its
  back rim catches the light as a thin highlight at earhi y250, like the helix of Tonino's ear (the reference). Away
  from the ears every view is within 0.6 % of r25's pixels (hands 0.16 %, review views 0.09 %, lineup 0), except the
  civilian's crawl.
- The civilian's crawl views (c3 crwrist, c13 elbow / crawl; up to 51 % of the pixels of a close wrist view) changed
  because her left forearm lies differently. `src/art/characters/prone-fit.js` fits the crawl clip per character on the
  LOD2 mesh (the trunk's and the forearm's lowest vertices re-aim the elbow), and LOD2 is decimated from the new LOD0.
  The skeleton and the clip are unchanged, and the render is deterministic. The forearm now keeps further from the head:
  the nearest left forearm / hand vertex to the head over the crawl cycle is 17.1 mm away (r25 8.4 mm; the aux is
  unchanged). limbclear counts the same crawl samples as in r25 (7 of 16 on each side; the known prone path).
- Sweeps (`lo_clips/zfight.mjs`, verify-r14..r20's 1 080 jitter cases): A/B 7 569 -> 7 602 (dense 0 -> 0), jitter 1 000
  -> 1 010 (dense 0 -> 0), gap < 0.3 mm 107 032 -> 106 956 (dense 11 733 -> 11 720), gap area 1 519 -> 1 526. No case is
  denser than in r25. The prone / extra sweep (360 cases): A/B 2 645 -> 2 637 (dense 0), jitter dense 143 -> 143 (the
  same known prone occlusion silhouettes, case for case), gap area 342 -> 326. Shoes / heads (315 cases): A/B dense 0,
  jitter dense 0, gap area 541 -> 541. Master sweep (`tools/art/zfight.mjs --sandbox b00`, 3 units x 11 clips): 0
  findings, 0 unallowed, 0 flicker clusters; latent coplanar contacts 32 -> 32.
- limbclear: the standing clips 0 samples; the prone path 64 (as r23-r25).
- Tests: unit guest 44/0 (`guest-peplum` 4/0), lights-out 22/0, characters 6/0, the full suite 2 978/0; GPU bcd-sandbox,
  bcd-saveload, touch-game-pixel7, touch-game-iphone14 and portraits-card pass.
- Timing (verify-r20 #2: characters-perf, the portraits-pain flinch and portraits-talk failed under host load 12-15):
  none of these tests loads a guest (m01 with the base commandos only) and r26 changes no src/ or tests/ file, so their
  times follow the host. Run on a calm host (00:10-00:22: load 2.4-4.5, one other headless process, GPU 16-75 %), back
  to back with master (01f0cb6a9, a scratch worktree), three rounds each, all 24 runs pass: characters-perf 3.40 / 3.40
  / 3.60 ms (update 1.58 / 1.57 / 1.70; limits 4.5 / 2.5), master 3.30 / 3.40 / 2.40 ms (1.67 / 1.54 / 1.34);
  portraits-pain flinch 46 / 40 / 41 ms, master 100 / 50 / 62 ms (limit 150); portraits-talk 169 / 82 / 82 ms, master
  138 / 147 / 105 ms (limit 200); portraits.test 3 of 3 on both.
- LOD0 tris r25 -> r26: Lark 19 158 -> 20 770 (the lobe patches +1 490, the held ring and band; the hands and limbs keep
  their r25 density), aux 33 648 -> 34 940. GLBs: Lark 538 -> 552 KB, aux 667 -> 679 KB.

## r27 (verify-r21)

- The lobe-to-hair junction (#1/#4/#6, blocking, a regression of r26 on the civilian Lark's right lobe where it goes
  under the curl: a separate pale fin along the lobe's back edge at earhi y240-y260, a stair-step notch at y270, the
  lobe's top corner as a sharp beak toward the hair at y280/y290, and a doubled edge - two dark lines with a pale strip
  - down the lobe's back at earz y240; r25 had one clean edge. The aux, #2/#5/#7: a milder pointed tip at the lobe's
  top-front at y280/y290 and thin pale creases across the upper lobe). Horizontal cross-sections of the head through
  the lobe (z 1.526-1.536 m) showed a closed self-intersecting loop at the lobe's back root just under the curl: the
  surface crossed itself there. The loop is in neither the pre-collapse mesh nor r25. The verts on it were four verts
  of the ear band held whole round the seen lobe (r26 widened that band 4 -> 8 mm), moved 1.2-1.5 mm from their
  pre-collapse places while their neighbours were not. `skin.scalp_under_shell` (r12) runs after the collapse and
  pushes every head vertex the hair shell covers in along its own normal until the shell is 2.5 mm outside it. Under
  the curl's edge it moved those held verts but not their neighbours, so the back of the lobe folded over itself: the
  fin is the folded strip catching the light, the notch is where it crosses the hair's edge, and the beak is the
  lobe's top corner left standing out of the fold. A build with that pass off had no loop.
- `keep_ears_covered.shell_skip` (new; `skin.scalp_under_shell(skip=)`): the verts held whole round the seen lobes
  (the seen part, the 8 mm band and the head-skin ring) are left out of that pass. They were never collapsed, so no
  decimated triangle of them can stand out through the shell, and `press_under_hair` presses them under the hair on
  its own (three passes). build_char keeps them in a temporary `_lobe_whole` group, removed with `_lobe` after the
  subdivision. The pass now moves 60 -> 28 head verts on the civilian and 40 -> 26 on the aux.
- `keep_ears_covered.subdiv_band` 4 -> 8 mm: the subdivision patch takes the whole held band, so no held strip is left
  at MakeHuman's resolution between the patch and the collapsed skin. r26 had dropped the 8 / 12 mm bands for their
  179 deg creases, which came from the same fold. With the shell skip, the worst dihedral near the right lobe is 142
  deg (r26 151). Near the left lobe it is 175 deg (r26 174): the ear's own fold under the curls, in every build.
- `keep_ears_covered.subdiv_ramp` 3 mm (new; `shell.loop_subdivide_region(ramp=)`): the smoothing fades in from the
  patch border. Each vertex and each new edge point moves w of the way from its linear (flat) place to its Loop
  place, with w a smoothstep of its distance from the border along the patch's edges (0 on the border, 1 from 3 mm
  in). Without the ramp (fold fixed, ramp off), earz y240 still showed two lines down the lobe's back. With the
  border fixed, the first rows inside it were pulled in ~1 mm on the lobe's curved back, and the strip of faces
  between them stood at its own angle and caught the light as a second edge. A grey + wireframe render in the game
  renderer showed the crowded strip.
- Tried and dropped (each left the loop, because the fold is made by the scalp pass, not by the presses or the
  relaxation): a soft, order-preserving clamp in `guest_hg.tuck_hair` instead of the hard one; keeping the patch out
  of `relax_folds`; `press_under_hair.after` off; the 8 mm band with the ramp but without the shell skip.
- Diagnosis aids kept: `SHADOW_LOBE_DEBUG=<dir>` makes build_char save the ear vertex classes (`_dbg_seen` /
  `_dbg_whole` / `_dbg_ring` groups, removed before the subdivision), `m` (`<id>_m.json`) and the pre-subdivision
  scene (`<id>_prelobe.blend`), and marks the patch's faces with a `_lobe_patch` face attribute. `review.mjs` takes
  `dbg: 'wire' | 'greywire'`, which overlays each skinned mesh's triangles (same skeleton) in the game renderer, the
  second without the colour and normal maps.
- The character build is not bit-reproducible: two builds of the same spec with the same code (r26's code too) differ
  by a few LOD vertices and by texture-bake noise. Every check here is on the shipped build.
- Checked in the game renderer at the verifier's own lists (verify-r21 cl1-cl13: 1 672 close views of the two Larks, 72
  hand views, 49 review heads / turns / strips and the lineup; 1 796 pairs against verify-r21's r26 renders). At earhi
  y240-y300 and earz idle / run y240-y300 the civilian's right lobe meets the curl in one clean edge: no fin, no notch,
  no beak, and one line down the lobe's back. The rounded U bottom is kept. The aux's lobe top is round at y280 / y290,
  with no tip and no pale creases across the upper lobe. The left lobes look as in r26. Away from the ears (104 views)
  and the civilian's crawl, every view is within 0.44 % of r26's pixels (texture-bake noise; hands, review views and
  lineup 0).
- The civilian's crawl views (33: c1 / c2 / c3 / c4 / c5 / c13 crawl and wrist views) changed again, because her crawl
  pose moves with the mesh. `src/art/characters/prone-fit.js` fits the clip on LOD2, and LOD2 is decimated from the new
  LOD0 (as in r26). The nearest left forearm / hand vertex to the head over the cycle is now 9.1 mm, where the hand
  passes under the chin at t 0.53 s (r26 17.1 mm, r25 8.4 mm; the aux 19.9 mm, unchanged). There is no contact in the
  renders, and limbclear counts the same samples.
- Sweeps (`lo_clips/zfight.mjs`, verify-r14..r21's 1 080 jitter cases): A/B 7 602 -> 7 602 (dense 0 -> 0), jitter 1 010
  -> 997 (dense 0 -> 0), gap < 0.3 mm 106 956 -> 107 014 (dense 11 720 -> 11 720), gap area 1 526 -> 1 526. Every
  case's dense counts are r26's. The prone / extra sweep (360 cases): A/B 2 637 -> 2 614 (dense 0), jitter dense
  143 -> 143 (the same known prone occlusion silhouettes, case for case), gap area 326 -> 326. One case's thin gap grew:
  die_prone 1.2 head y180, gap dense 13 -> 22 px, 'body > body'. That is the lobe's root seen edge-on from behind,
  within 0.3 mm of the neck skin under the curl. The case has no A/B or jitter pixel and no gap area, and close renders
  of that pose (y165-y195, pitch 8 / 30) show the lobe clean under the curl. Shoes / heads (315 cases): A/B dense 0,
  jitter dense 0, gap area 541 -> 541. Master sweep (`tools/art/zfight.mjs --sandbox b00`, 3 units x 11 clips): 0
  findings, 0 unallowed, 0 flicker clusters; latent coplanar contacts 32 -> 32.
- limbclear: the standing clips 0 samples; the prone path 64 (as r23-r26).
- Tests: unit guest 44/0 (`guest-peplum` 4/0), lights-out 22/0, characters 6/0, the full suite 2 978/0; GPU bcd-sandbox,
  bcd-saveload, touch-game-pixel7, touch-game-iphone14 and portraits-card pass.
- Timing: characters-perf failed in the GPU run at host load 11, during another lane's eight-way headless sweep (4.90 ms
  against the 4.5 ms limit; update 2.26 ms against 2.5). The test loads no guest (m01, base commandos only), and r27
  changes no src/ or tests/ file. Back to back with master (01f0cb6a9, a scratch worktree) under the same load (8.9-11),
  8 runs each: the branch 4.70 ms mean (4.2-5.2; update 2.12), master 4.78 ms (4.3-6.8; update 2.10). At that load both
  straddle the limit (the branch passes 3 of 8, master 5 of 8). r26's calm-host runs on the same code (load 2.4-4.5)
  were 3.40-3.60 ms.
- LOD0 tris r26 -> r27: Lark 20 770 -> 21 520 (patch 113 -> 167 faces before the subdivision, 1 603 -> 2 407 after),
  aux 34 940 -> 35 730 (92 -> 147, 1 282 -> 2 127). Hands and bare limbs keep r26's density (Lark 1 228 / 144, aux
  1 320 / 164). GLBs: Lark 552 -> 559 KB, aux 679 -> 685 KB.
